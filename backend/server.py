#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Backend Enable Banking per Purrse (solo libreria standard Python).

Endpoint (in produzione il server viene di norma esposto sotto il
prefisso /bank da un reverse proxy sullo stesso dominio dell'app):
  GET /bank/health       -> {"ok": true}
  GET /bank/start        -> avvia il consenso Enable Banking (redirect 302
                            alla banca).
  GET /bank/callback     -> riceve il code dopo il consenso, crea la
                            sessione Enable Banking, salva sessione/conti
                            in state.json (0600) e mostra una pagina HTML
                            "Conto collegato".
  GET /bank/status       -> stato del collegamento (richiede il token):
                            {ok, linked, bank, linked_at, last_fetch,
                            tx_count}
  GET /bank/transactions -> movimenti del conto collegato normalizzati:
                            {ok, cached, fetched_at, transactions:
                            [{id, date, description, amount}]}
                            Richiede l'header X-Bank-Token. I movimenti
                            sono serviti da una cache su file (TTL 6 ore,
                            in linea col limite Enable Banking di ~4
                            letture al giorno); ?force=1 forza una
                            lettura fresca dalla banca.
  GET /bank/receipts     -> indice ricevute email (richiede il token):
                            {ok, generated_at, entries: [...]}
                            Legge receipts.json nella stessa cartella.

Credenziali: config.json nella stessa cartella (application_id, percorso
del .pem, api_token). Firma JWT RS256 delegata a `openssl`.
Il server ascolta solo su 127.0.0.1.
"""

import base64
import hashlib
import html
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(BASE_DIR, "config.json")
STATE_PATH = os.path.join(BASE_DIR, "state.json")
CACHE_PATH = os.path.join(BASE_DIR, "cache.json")
API_BASE = "https://api.enablebanking.com"
HOST = "127.0.0.1"
PORT = 8790
CACHE_TTL_SECS = 6 * 3600
_FETCH_LOCK = threading.Lock()

NOT_CONFIGURED_MSG = (
    "Backend non configurato: mancano Application ID e chiave privata "
    "(.pem) di Enable Banking. Vedi la sezione \"Collegare il conto\""
    " del README principale e backend/config.example.json."
)


# ---------------------------------------------------------------------------
# Configurazione, stato e cache
# ---------------------------------------------------------------------------

def load_config():
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception as exc:
        print("config.json non leggibile: %s" % exc, file=sys.stderr)
        return {}


def is_configured(cfg):
    app_id = (cfg.get("application_id") or "").strip()
    pem_path = cfg.get("pem_path") or ""
    return bool(app_id) and bool(pem_path) and os.path.isfile(pem_path)


def load_state():
    try:
        with open(STATE_PATH, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return {}


def save_state(state):
    tmp_path = STATE_PATH + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        json.dump(state, fh, indent=2)
    os.chmod(tmp_path, 0o600)
    os.replace(tmp_path, STATE_PATH)


def load_cache():
    try:
        with open(CACHE_PATH, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return {}


def save_cache(transactions):
    payload = {
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fetched_epoch": int(time.time()),
        "transactions": transactions,
    }
    tmp_path = CACHE_PATH + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False)
    os.chmod(tmp_path, 0o600)
    os.replace(tmp_path, CACHE_PATH)
    return payload


def token_ok(cfg, headers):
    expected = (cfg.get("api_token") or "").strip()
    if not expected:
        return True  # token non configurato: nessun controllo (retrocompat.)
    return headers.get("X-Bank-Token") == expected


# ---------------------------------------------------------------------------
# JWT RS256 firmato con openssl + chiamate API Enable Banking
# ---------------------------------------------------------------------------

def b64url(data):
    if isinstance(data, str):
        data = data.encode("utf-8")
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def make_jwt(cfg):
    now = int(time.time())
    header = {"alg": "RS256", "typ": "JWT", "kid": cfg["application_id"]}
    payload = {
        "iss": "enablebanking.com",
        "aud": "api.enablebanking.com",
        "iat": now,
        "exp": now + 3600,
    }
    signing_input = (
        b64url(json.dumps(header, separators=(",", ":")))
        + "."
        + b64url(json.dumps(payload, separators=(",", ":")))
    )
    proc = subprocess.run(
        [cfg.get("openssl_path") or shutil.which("openssl") or "/usr/bin/openssl",
         "dgst", "-sha256", "-sign", cfg["pem_path"]],
        input=signing_input.encode("ascii"),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=True,
        timeout=30,
    )
    return signing_input + "." + b64url(proc.stdout)


def api_call(cfg, method, path, body=None):
    """Ritorna (status, risposta JSON come dict)."""
    headers = {"Authorization": "Bearer " + make_jwt(cfg)}
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(
        API_BASE + path, data=data, headers=headers, method=method
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", "replace")
        try:
            parsed = json.loads(raw) if raw else {}
        except Exception:
            parsed = {"raw": raw}
        return exc.code, parsed


# ---------------------------------------------------------------------------
# Normalizzazione movimenti (formato importazione Purrse)
# ---------------------------------------------------------------------------

def normalize_transaction(tx):
    date = tx.get("transaction_date") or tx.get("booking_date") or ""
    parts = []
    remittance = tx.get("remittance_information")
    if isinstance(remittance, list):
        parts.extend(str(x) for x in remittance if x)
    elif remittance:
        parts.append(str(remittance))
    for role in ("creditor", "debtor"):
        party = tx.get(role)
        if isinstance(party, dict) and party.get("name"):
            parts.append(str(party["name"]))
    description = " ".join(parts).strip() or "Movimento"
    amount_obj = tx.get("transaction_amount") or {}
    try:
        amount = float(amount_obj.get("amount", 0))
    except (TypeError, ValueError):
        amount = 0.0
    indicator = (tx.get("credit_debit_indicator") or "").upper()
    if indicator == "DBIT":
        amount = -abs(amount)
    elif indicator == "CRDT":
        amount = abs(amount)
    amount = round(amount, 2)
    tx_id = tx.get("entry_reference") or tx.get("transaction_id")
    if not tx_id:
        seed = "%s|%.2f|%s" % (date, amount, description)
        tx_id = "h_" + hashlib.sha1(seed.encode("utf-8")).hexdigest()[:16]
    return {"id": str(tx_id), "date": date, "description": description,
            "amount": amount}


# ---------------------------------------------------------------------------
# Pagina HTML di ritorno
# ---------------------------------------------------------------------------

def result_page(title, message, app_url):
    return (
        '<!DOCTYPE html>\n<html lang="it"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        "<title>" + title + "</title><style>"
        "body{font-family:-apple-system,system-ui,sans-serif;background:#0b0b0d;"
        "color:#f2f2f2;display:flex;min-height:100vh;align-items:center;"
        "justify-content:center;margin:0}"
        ".card{background:#1d1d21;border-radius:18px;padding:32px;"
        "max-width:420px;text-align:center}"
        "a.btn{display:inline-block;margin-top:18px;background:#7b2fd6;"
        "color:#fff;padding:12px 22px;border-radius:12px;"
        "text-decoration:none;font-weight:600}"
        "</style></head><body><div class=\"card\"><h1>" + title + "</h1>"
        "<p>" + message + "</p>"
        '<a class="btn" href="' + app_url + '">Torna a Purrse</a>'
        "</div></body></html>"
    )


# ---------------------------------------------------------------------------
# Handler HTTP
# ---------------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = "PurrseBank/2.0"

    def log_message(self, fmt, *args):
        # Mai loggare la query string: /callback porta il code di consenso.
        clean = (self.path or "").split("?", 1)[0]
        sys.stderr.write(
            "%s - %s %s\n" % (self.address_string(), self.command, clean)
        )

    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_html(self, html_text, status=200):
        body = html_text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query = urllib.parse.parse_qs(parsed.query)
        try:
            if path in ("/bank/health", "/health"):
                self.send_json({"ok": True})
            elif path in ("/bank/start", "/start"):
                self.handle_start()
            elif path in ("/bank/callback", "/callback"):
                self.handle_callback(query)
            elif path in ("/bank/status", "/status"):
                self.handle_status()
            elif path in ("/bank/transactions", "/transactions"):
                force = (query.get("force") or ["0"])[0] == "1"
                self.handle_transactions(force)
            elif path in ("/bank/receipts", "/receipts"):
                self.handle_receipts()
            elif path in ("/bank", "/"):
                cfg = load_config()
                self.send_json({
                    "ok": True,
                    "service": "purrse-bank",
                    "configured": is_configured(cfg),
                })
            else:
                self.send_json(
                    {"ok": False, "error": "percorso non trovato"}, status=404
                )
        except Exception as exc:
            print("errore handler: %r" % exc, file=sys.stderr)
            self.send_json(
                {"ok": False, "error": "errore interno: %s" % exc}, status=500
            )

    # -- endpoint ----------------------------------------------------------

    def require_token(self, cfg):
        if token_ok(cfg, self.headers):
            return True
        self.send_json(
            {"ok": False, "error": "token mancante o non valido"}, status=401
        )
        return False

    def handle_status(self):
        cfg = load_config()
        if not self.require_token(cfg):
            return
        state = load_state()
        cache = load_cache()
        linked = bool(state.get("session_id") and state.get("accounts"))
        self.send_json({
            "ok": True,
            "linked": linked,
            "bank": cfg.get("aspsp_name") or "",
            "linked_at": state.get("linked_at"),
            "last_fetch": cache.get("fetched_at"),
            "tx_count": len(cache.get("transactions") or []),
        })

    def handle_receipts(self):
        cfg = load_config()
        if not self.require_token(cfg):
            return
        receipts_path = os.path.join(
            os.path.dirname(os.path.abspath(__file__)), "receipts.json"
        )
        try:
            with open(receipts_path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, dict) and isinstance(data.get("entries"), list):
                self.send_json({
                    "ok": True,
                    "generated_at": data.get("generatedAt"),
                    "entries": data["entries"],
                })
                return
        except Exception:
            pass
        self.send_json({"ok": True, "generated_at": None, "entries": []})

    def handle_start(self):
        cfg = load_config()
        if not is_configured(cfg):
            self.send_json({
                "ok": False,
                "configured": False,
                "error": NOT_CONFIGURED_MSG,
            })
            return
        valid_until = (
            datetime.now(timezone.utc) + timedelta(days=180)
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        body = {
            "access": {"valid_until": valid_until},
            "aspsp": {
                "name": cfg.get("aspsp_name") or "",
                "country": cfg.get("aspsp_country") or "IT",
            },
            "state": "purrse-%d" % int(time.time()),
            "redirect_url": cfg.get("redirect_url") or "",
            "psu_type": "personal",
        }
        status, resp = api_call(cfg, "POST", "/auth", body)
        url = resp.get("url") if isinstance(resp, dict) else None
        if status in (200, 201) and url:
            self.send_response(302)
            self.send_header("Location", url)
            self.end_headers()
        else:
            self.send_json({
                "ok": False,
                "error": "Enable Banking ha rifiutato l'avvio del consenso",
                "status": status,
                "detail": resp,
            }, status=502)

    def handle_callback(self, query):
        cfg = load_config()
        app_url = cfg.get("app_url") or "/"
        error = (query.get("error") or [None])[0]
        code = (query.get("code") or [None])[0]
        if error:
            self.send_html(result_page(
                "Collegamento non riuscito",
                "La banca o Enable Banking hanno restituito un errore: "
                + html.escape(error),
                app_url,
            ))
            return
        if not is_configured(cfg):
            self.send_html(result_page(
                "Backend non configurato",
                "Mancano ancora Application ID e chiave privata (.pem) "
                "di Enable Banking: il collegamento va completato dopo "
                "la registrazione.",
                app_url,
            ))
            return
        if not code:
            self.send_html(result_page(
                "Collegamento non riuscito",
                "Manca il codice di autorizzazione nella risposta "
                "della banca.",
                app_url,
            ))
            return
        status, resp = api_call(cfg, "POST", "/sessions", {"code": code})
        if status in (200, 201) and isinstance(resp, dict) \
                and resp.get("session_id"):
            accounts = []
            for acc in resp.get("accounts") or []:
                if isinstance(acc, dict) and acc.get("uid"):
                    accounts.append(acc["uid"])
                elif isinstance(acc, str):
                    accounts.append(acc)
            save_state({
                "session_id": resp["session_id"],
                "accounts": accounts,
                "linked_at": datetime.now(timezone.utc).strftime(
                    "%Y-%m-%dT%H:%M:%SZ"
                ),
            })
            self.send_html(result_page(
                "Conto collegato",
                "Collegamento con la banca riuscito. Puoi tornare a "
                "Purrse: i movimenti verranno letti da questo backend.",
                app_url,
            ))
        else:
            self.send_html(result_page(
                "Collegamento non riuscito",
                "Enable Banking non ha creato la sessione (codice %s). "
                "Riprova dal collegamento in Purrse." % status,
                app_url,
            ))

    def handle_transactions(self, force=False):
        cfg = load_config()
        if not self.require_token(cfg):
            return
        if not is_configured(cfg):
            self.send_json({
                "ok": False,
                "configured": False,
                "error": NOT_CONFIGURED_MSG,
            })
            return
        cache = load_cache()
        if not force and cache.get("transactions") is not None:
            age = int(time.time()) - int(cache.get("fetched_epoch") or 0)
            if age < CACHE_TTL_SECS:
                self.send_json({
                    "ok": True,
                    "cached": True,
                    "fetched_at": cache.get("fetched_at"),
                    "transactions": cache["transactions"],
                })
                return
        state = load_state()
        accounts = state.get("accounts") or []
        if not state.get("session_id") or not accounts:
            self.send_json({
                "ok": False,
                "linked": False,
                "error": "Nessun conto collegato: apri /bank/start e "
                         "completa il consenso in banca",
            })
            return
        if not _FETCH_LOCK.acquire(blocking=False):
            # Un fetch verso Enable Banking e' gia' in corso: rispondi subito
            # con la cache corrente senza avviarne un secondo.
            cache = load_cache()
            self.send_json({
                "ok": True,
                "cached": True,
                "in_progress": True,
                "fetched_at": cache.get("fetched_at"),
                "transactions": cache.get("transactions") or [],
            })
            return
        try:
            out = []
            for uid in accounts:
                base = "/accounts/%s/transactions" % urllib.parse.quote(
                    uid, safe=""
                )
                continuation = None
                for _ in range(10):  # segue la paginazione, tetto prudente
                    path = base
                    if continuation:
                        path += "?continuation_key=" + urllib.parse.quote(
                            continuation, safe=""
                        )
                    status, resp = api_call(cfg, "GET", path)
                    if status != 200 or not isinstance(resp, dict):
                        self.send_json({
                            "ok": False,
                            "error": "Errore Enable Banking nella lettura "
                                     "dei movimenti",
                            "status": status,
                            "detail": resp,
                        }, status=502)
                        return
                    for tx in resp.get("transactions") or []:
                        out.append(normalize_transaction(tx))
                    continuation = resp.get("continuation_key")
                    if not continuation:
                        break
            out.sort(key=lambda t: t["date"])
            saved = save_cache(out)
            self.send_json({
                "ok": True,
                "cached": False,
                "fetched_at": saved["fetched_at"],
                "transactions": out,
            })
        finally:
            _FETCH_LOCK.release()


def main():
    cfg = load_config()
    host = cfg.get("host") or HOST
    try:
        port = int(cfg.get("port") or PORT)
    except (TypeError, ValueError):
        port = PORT
    server = ThreadingHTTPServer((host, port), Handler)
    print(
        "purrse-bank in ascolto su http://%s:%d" % (host, port),
        file=sys.stderr,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
