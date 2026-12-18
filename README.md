# Purrse

![Versione](https://img.shields.io/badge/versione-0.26.3-6e349c)

**Demo viva:** [samuelenigro97-prog.github.io/purrse](https://samuelenigro97-prog.github.io/purrse/) - si apre nel browser e funziona con dati locali, senza backend.

**Purrse** è un'app di finanza personale che gira interamente a casa tua:
una PWA (Progressive Web App) in JavaScript vanilla, senza build e senza
server di terze parti, con un piccolo backend opzionale in Python che
collega il tuo conto bancario tramite **Enable Banking** (Open Banking /
PSD2). I dati vivono solo nel browser del tuo dispositivo e, per la parte
banca, sul tuo computer: nessuna telemetria, nessun account cloud,
nessuna pubblicità.

![Mascotte Purrse](app/icons/purrse-mascot.webp)

## Funzioni

- **Conti**: più conti (banca, contanti, carte…), saldi per conto e saldo
  totale, conto predefinito per i nuovi movimenti.
- **Movimenti**: lista raggruppata per giorno con ricerca, filtri (tipo,
  categoria, tag, conto, preferiti, non visti), modifica completa,
  divisione di un movimento in due, note e movimenti ricorrenti marcati.
  Le entrate si distinguono a colpo d'occhio: importo con segno `+`.
- **Categorie automatiche**: set di 14 categorie con colori dedicati,
  regole a parole chiave in italiano, regole personali e apprendimento
  dalle tue correzioni; classificazione AI opzionale (Gemini, con la
  tua chiave, solo nomi esercente). Le categorie vecchie vengono
  migrate automaticamente al nuovo set al primo avvio.
- **Etichette Necessità & Desideri**: ogni categoria ha un'etichetta
  (Obblighi, Necessità, Desideri) e la schermata omonima divide le
  entrate del mese tra risparmio, spese fisse e spese a piacere, con
  percentuali obiettivo impostabili.
- **Budget**: budget-entità su una o più categorie, con speso, residuo e
  avviso all'80%.
- **Ricorrenti**: spese e entrate ricorrenti con giorno del mese, stato
  "già pagata" dedotto dai movimenti reali e "saldo dopo le ricorrenti".
- **Panoramica**: anelli entrate/uscite, andamento 6 mesi, confronto col
  mese precedente, "resta dopo le spese fisse", mese contabile dal
  giorno dello stipendio, patrimonio netto manuale. Ogni categoria è
  apribile: vedi l'elenco degli acquisti che la compongono (drill-down,
  anche in Pianificazione).
- **Ciclo stipendio e budget automatico**: il ciclo va dal giorno 10 al
  9 del mese dopo. Se configuri il nome del tuo datore di lavoro
  (Account → Impostazioni → Pagatore dello stipendio), gli accrediti di
  stipendio — tredicesima e quattordicesima incluse — formano da soli
  il budget del ciclo, e Panoramica mostra la quota di ogni categoria
  su quel budget.
- **Home**: carta del conto con saldo in evidenza e «Puoi spendere
  ancora»: quanto puoi spendere da qui a fine ciclo al netto del ciclo
  corrente, delle ricorrenti attese e di quelle dovute — non il saldo
  pieno. Sotto, la previsione di fine ciclo.
- **Import/Export**: CSV, OFX, XLSX ed estratti conto PDF; export CSV e
  backup completo in JSON.
- **Sync banca** (opzionale): movimenti letti dal tuo conto via Enable
  Banking, nomi esercente ripuliti e tradotti, unione ai dati esistenti
  **solo in aggiunta** (mai rimozioni, mai duplicati).

## Installazione dell'app

L'app è un sito statico: servila con qualsiasi server HTTP.

```bash
cd app
python3 -m http.server 8080
# apri http://localhost:8080
```

Per installarla come PWA sul telefono serve HTTPS (o `localhost`):
mettila dietro al tuo reverse proxy preferito (Caddy, nginx, Tailscale
Serve, Cloudflare Tunnel…) insieme al backend, sullo **stesso dominio**:
l'app si aspetta il backend sotto il percorso `/bank` (configurabile,
vedi sotto).

I dati dell'app stanno nel `localStorage` del browser: fai ogni tanto un
backup da Account → Esporta backup (JSON).

## Collegare il conto bancario

Il collegamento usa **Enable Banking**: è gratuito per i propri conti
personali, ma richiede un backend (la firma delle richieste usa una
chiave privata che non può stare nel browser). Il backend è
`backend/server.py`, solo libreria standard Python 3 + il comando
`openssl` per firmare i JWT.

### 1. Crea l'account e l'applicazione Enable Banking

1. Registrati su [enablebanking.com](https://enablebanking.com) e accedi
   alla console.
2. Crea una nuova applicazione con queste caratteristiche:
   - **Ambiente: Production**
   - **Tipo: Restricted** (accesso solo ai tuoi conti)
   - **Servizio: Account Information**
3. Come **Redirect URL** registra l'indirizzo pubblico del callback del
   tuo backend, cioè `https://tuo-dominio.example/bank/callback`
   (deve coincidere con `redirect_url` nella configurazione del backend).
4. Scarica la **chiave privata** (file `.pem`) generata per
   l'applicazione e prendi nota dell'**Application ID**.

### 2. Configura il backend

```bash
cd backend
cp config.example.json config.json
```

Modifica `config.json` con i tuoi valori:

| Campo | Significato |
|---|---|
| `application_id` | L'Application ID della tua app Enable Banking |
| `pem_path` | Percorso della chiave privata `.pem` (mettila accanto al backend e **non condividerla mai**) |
| `api_token` | Un token a tua scelta, lungo e casuale: protegge gli endpoint del backend |
| `aspsp_name` | Nome della tua banca come lo chiama Enable Banking (es. `BBVA`, `Intesa Sanpaolo`…) |
| `aspsp_country` | Paese della banca, es. `IT` |
| `redirect_url` | Lo stesso Redirect URL registrato nella console Enable Banking |
| `app_url` | L'indirizzo pubblico dell'app (per il pulsante "Torna a Purrse") |
| `host` / `port` | Ascolto del backend (default `127.0.0.1:8790`: lascialo così e pubblicalo col reverse proxy) |

`config.json`, la chiave `.pem`, `state.json` e `cache.json` contengono
segreti e dati tuoi: sono già nel `.gitignore`, non versionarli mai.

### 3. Avvia il backend

```bash
cd backend
python3 server.py
# verifica: curl http://127.0.0.1:8790/bank/health  ->  {"ok": true}
```

Espoonilo sullo stesso dominio dell'app con percorso `/bank`, per
esempio con Caddy:

```
tuo-dominio.example {
    handle /bank/* {
        reverse_proxy 127.0.0.1:8790
    }
    handle {
        root * /percorso/dell/app
        file_server
    }
}
```

(Se invece pubblichi il backend su un dominio diverso, puoi indicare
l'URL completo nell'app, vedi il passo 5.)

### 4. Autorizza la tua banca

Apri nel browser `https://tuo-dominio.example/bank/start`: verrai
mandato alla tua banca per il consenso (SCA). Al ritorno il backend
salva la sessione in `state.json` (permessi `0600`) e da quel momento
può leggere i movimenti del conto collegato.

### 5. Collega l'app al backend

In Purrse vai in **Account → Banca**:

- **URL backend**: lascialo vuoto se app e backend sono sullo stesso
  dominio (usa `/bank`); altrimenti incolla l'URL completo del backend
  (es. `https://tuo-dominio.example/bank`).
- **Token backend**: lo stesso `api_token` scelto in `config.json`.
- Premi **Sincronizza ora**: alla prima sincronizzazione l'app ti
  chiederà se migrare i dati locali sui movimenti della banca.

Da quel momento la sincronizzazione parte da sola all'apertura
dell'app, al massimo ogni 6 ore; "Sincronizza ora" forza una lettura
fresca.

### Limiti da conoscere

- Un'applicazione Enable Banking **Restricted** può collegare **solo i
  conti del proprietario** dell'applicazione: è pensata per uso
  personale, non per dare il servizio ad altri.
- Enable Banking consente circa **4 letture al giorno** per conto: il
  backend usa una cache su file di 6 ore e l'app sincronizza al massimo
  ogni 6 ore, in linea col limite.
- Il consenso bancario dura circa **180 giorni**: alla scadenza ripeti
  il passo 4 (apri di nuovo `/bank/start` e autorizza).
- Sono supportati i conti resi disponibili dalla tua banca via Enable
  Banking (di norma il conto corrente; non sempre carte e conti di
  altre tipologie).

## Sicurezza e privacy

- I movimenti e le impostazioni dell'app restano nel **tuo** browser
  (`localStorage`); stato, cache e chiave del backend restano sul
  **tuo** computer.
- Il backend ascolta solo su `127.0.0.1` e va esposto solo tramite il
  tuo reverse proxy; gli endpoint con i movimenti richiedono l'header
  `X-Bank-Token`.
- Nessuna telemetria, nessun servizio esterno, a parte Enable Banking
  (per la sync, se la attivi) e — solo se la configuri tu — l'API
  Gemini per la classificazione AI (riceve solo nomi esercente e segno
  dell'importo).
- La chiave privata Enable Banking non deve mai finire in un repo, in
  una chat o in uno screenshot.

## Sviluppo

```bash
node tests/test.mjs   # test della logica pura (app/js/logic.js, categorize.js, parse.js)
```

Struttura del repo:

```
app/          la PWA (index.html, js/, style.css, sw.js, manifest)
backend/      backend Enable Banking (server.py, config.example.json)
tests/        test Node della logica pura
```

## Licenza

MIT — vedi [LICENSE](LICENSE).
