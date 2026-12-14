// Logica pura e testabile (niente DOM, niente localStorage): periodi, filtri,
// divisione movimenti, stato budget, andamenti e confronti tra mesi, export.
// Usata da app.js e coperta da tests/test.mjs.

import { labelForCategory, merchantKey } from './categorize.js';

export const isTransfer = t => t && t.type === 'transfer';

// Escluso dalle statistiche (trasferimenti interni oppure flag esplicito del movimento).
// Continua comunque a contare nel saldo del conto.
export const isExcluded = t => Boolean(t && (isTransfer(t) || t.excludeFromStats));

// Normalizza i campi del movimento introdotti in PR 2 mantenendo compatibilità coi dati preesistenti.
export function normalizeTx(t, fallbackCurrency = 'EUR') {
  return {
    ...t,
    currency: String(t?.currency || fallbackCurrency || 'EUR'),
    tags: Array.isArray(t?.tags) ? t.tags : [],
    note: String(t?.note ?? ''),
    starred: Boolean(t?.starred),
    excludeFromStats: Boolean(t?.excludeFromStats),
    seen: t?.seen !== false,
    isRecurring: Boolean(t?.isRecurring),
  };
}

// Formattazione importo in lista/dettaglio: uscite con − (U+2212), entrate senza segno +.
export function formatListAmount(n, d = 2) {
  const v = Number(n) || 0;
  const abs = Math.abs(v).toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
  return `${v < 0 ? '−' : ''}${abs}€`;
}

// Totale contabile di un giorno in Dashboard: somma i soli movimenti non esclusi dalle statistiche.
// Restituisce null se il giorno contiene solo trasferimenti o movimenti esclusi.
export function dayTotal(list) {
  const counted = (list || []).filter(t => !isExcluded(t));
  if (!counted.length) return null;
  return counted.reduce((s, t) => s + (Number(t.amount) || 0), 0);
}

export const ACCOUNT_TYPES = {
  bank: 'Conto corrente',
  cash: 'Contanti',
  savings: 'Risparmio',
  card: 'Carta',
};

export const DEFAULT_ACCOUNT = { id: 'default', name: 'Conto principale', type: 'bank', initialBalance: 0, currency: 'EUR' };

// Garantisce almeno un conto e assegna un accountId ai movimenti che non ce l'hanno.
export function ensureAccounts(txs, accounts) {
  const accs = Array.isArray(accounts) && accounts.length ? accounts : [{ ...DEFAULT_ACCOUNT }];
  const fallbackId = accs[0].id;
  const ids = new Set(accs.map(a => a.id));
  let changed = !Array.isArray(accounts) || !accounts.length;
  const nextTx = (txs || []).map(t => {
    if (t.accountId && ids.has(t.accountId)) return t;
    changed = true;
    return { ...t, accountId: fallbackId };
  });
  return { accounts: accs, tx: nextTx, changed };
}

// Saldo corrente di un conto: saldo iniziale + somma di tutti i movimenti del conto (trasferimenti inclusi).
export function accountBalance(account, txs) {
  const init = Number(account?.initialBalance) || 0;
  return init + (txs || []).filter(t => t.accountId === account.id).reduce((s, t) => s + (Number(t.amount) || 0), 0);
}

export const totalBalance = (accounts, txs) => (accounts || []).reduce((s, a) => s + accountBalance(a, txs), 0);

// Mese "contabile" di una data: con startDay > 1 (es. giorno dello stipendio)
// i giorni prima di startDay appartengono al periodo del mese precedente.
export function periodOf(date, startDay = 1) {
  const y = +date.slice(0, 4), m = +date.slice(5, 7), d = +date.slice(8, 10);
  if (!startDay || startDay <= 1 || d >= startDay) return date.slice(0, 7);
  const prev = new Date(y, m - 2, 15);
  return prev.toISOString().slice(0, 7);
}

export function shiftMonth(m, d) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1 + d, 15).toISOString().slice(0, 7);
}

// Filtri della Dashboard: testo (nome/descrizione/categoria/tag/nota), tipo,
// categoria, singolo tag, conto, preferiti (stella) e non visti.
export function filterTx(list, { q = '', type = 'all', category = '', tag = '', accountId = '', starred = false, unseen = false } = {}) {
  const s = q.trim().toLowerCase();
  return list.filter(t => {
    if (accountId && t.accountId !== accountId) return false;
    if (starred && !t.starred) return false;
    if (unseen && t.seen !== false) return false;
    if (type === 'expense' && (t.amount >= 0 || isTransfer(t))) return false;
    if (type === 'income' && (t.amount <= 0 || isTransfer(t))) return false;
    if (type === 'transfer' && !isTransfer(t)) return false;
    if (type === 'recurring' && !t.isRecurring) return false;
    if (type === 'excluded' && !t.excludeFromStats) return false;
    if (category && t.category !== category) return false;
    if (tag && !(t.tags || []).includes(tag)) return false;
    if (s) {
      const hay = `${t.name || ''} ${t.description || ''} ${t.category || ''} ${(t.tags || []).join(' ')} ${t.note || ''}`.toLowerCase();
      if (!hay.includes(s)) return false;
    }
    return true;
  });
}

export const parseTags = s => [...new Set(String(s || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean))];

// Divide un movimento in due: la prima parte resta sul movimento originale
// (stessa categoria), la seconda diventa un movimento nuovo con la sua
// categoria. Restituisce [originale, nuovo] o null se la parte non è valida.
export function splitTx(t, partAmount, category, newId) {
  const part = Math.abs(partAmount);
  if (!part || part >= Math.abs(t.amount)) return null;
  const sign = t.amount < 0 ? -1 : 1;
  const first = { ...t, amount: sign * (Math.abs(t.amount) - part) };
  const second = { ...t, id: newId, key: 'split-' + newId, amount: sign * part, category: category || t.category };
  delete second.receipt;
  return [first, second];
}

// Stato di un budget: percentuale usata, residuo e livello di avviso
// ('ok' sotto la soglia, 'warn' alla soglia di avviso, 'over' oltre il limite).
export function budgetStatus(spent, limit, alertPct = 80) {
  if (!limit || limit <= 0) return { pct: 0, left: 0, level: 'ok' };
  const pct = spent / limit * 100;
  return { pct, left: limit - spent, level: spent > limit ? 'over' : pct >= alertPct ? 'warn' : 'ok' };
}

// Serie degli ultimi n mesi (incluso endMonth): entrate e uscite per mese,
// trasferimenti interni e movimenti esclusi dalle statistiche ignorati.
export function trendSeries(txs, endMonth, n = 6, startDay = 1) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = shiftMonth(endMonth, -i);
    const list = txs.filter(t => !isExcluded(t) && periodOf(t.date, startDay) === m);
    out.push({
      month: m,
      earned: list.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0),
      spent: list.filter(t => t.amount < 0).reduce((s, t) => s - t.amount, 0),
    });
  }
  return out;
}

// Confronto tra due mesi: variazione % di entrate/uscite e categoria di spesa
// con l'aumento più grande in valore assoluto.
export function compareMonths(cur, prev) {
  const delta = (a, b) => b > 0 ? (a - b) / b * 100 : (a > 0 ? 100 : 0);
  let topIncrease = null;
  for (const [c, v] of Object.entries(cur.byCat || {})) {
    const d = v - ((prev.byCat || {})[c] || 0);
    if (d > 0 && (!topIncrease || d > topIncrease.delta)) topIncrease = { category: c, delta: d };
  }
  return {
    spentDeltaPct: delta(cur.spent, prev.spent),
    earnedDeltaPct: delta(cur.earned, prev.earned),
    topIncrease,
  };
}

// Quanto resta nel mese dopo le spese già fatte e i pagamenti ricorrenti
// ancora previsti (toPay: somma positiva degli importi da pagare).
export const leftAfterFixed = (earned, spent, toPay) => earned - spent - toPay;

// Export CSV dei movimenti (separatore ;, importi con la virgola, come i file
// che l'app sa importare: un export si può reimportare).
export function toCSV(txs) {
  const cell = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['Data', 'Descrizione', 'Categoria', 'Tag', 'Importo'].join(';')];
  for (const t of [...txs].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([t.date.split('-').reverse().join('/'), cell(t.name || t.description), cell(t.category), cell((t.tags || []).join(', ')), String(t.amount).replace('.', ',')].join(';'));
  }
  return rows.join('\n');
}

/* ---------- Sincronizzazione Open Banking (Enable Banking) ---------- */

// Trova o crea il conto corrente collegato alla banca a cui assegnare i
// movimenti sincronizzati. bankName e' il nome della banca restituito dal
// backend (configurazione aspsp_name); se assente usa un nome generico.
export function ensureBankAccount(accounts, bankName = '') {
  const list = Array.isArray(accounts) ? [...accounts] : [];
  const wanted = String(bankName || '').trim().toLowerCase();
  const found = list.find(a => a && (a.id === 'bank' || (wanted && String(a.name || '').trim().toLowerCase() === wanted)));
  if (found) return { accounts: list, account: found, changed: false };
  const created = { id: 'bank', name: String(bankName || '').trim() || 'Conto bancario', type: 'bank', initialBalance: 0, currency: 'EUR' };
  list.push(created);
  return { accounts: list, account: created, changed: true };
}

// --- Nomi leggibili per i movimenti bancari (feed via Enable Banking) ---
// Le descrizioni arrivano in spagnolo, tipo:
// "PAGO CON TARJETA EN SUPERMERCADOS // PAGO CON TARJETA // LIDL 4553  MILANO  IT LIDL 4553"
// Qui le trasformiamo in nomi brevi in italiano, riconoscibili a colpo d'occhio.
function titleCaseWords(s) {
  return String(s).split(/\s+/).filter(Boolean).map(w => {
    if (!/^[A-ZÀ-Þ][A-ZÀ-Þ0-9.'*\/-]*$/.test(w)) return w; // gia' misto (eBay, PayPal): non toccare
    return w.charAt(0) + w.slice(1).toLowerCase();
  }).join(' ');
}

function merchantFromSegment(seg) {
  const toks = String(seg).split(/\s+/).filter(Boolean);
  if (!toks.length) return '';
  // Il nome si ripete alla fine del segmento: "LIDL 4553 MILANO IT LIDL 4553"
  for (let k = Math.floor(toks.length / 2); k >= 1; k--) {
    if (toks.slice(0, k).join(' ') === toks.slice(toks.length - k).join(' ')) return toks.slice(0, k).join(' ');
  }
  // Altrimenti il segmento chiude con "CITTA CC": "BLANCO PETROLI MODICA IT"
  if (toks.length > 2 && /^[A-Z]{2}$/.test(toks[toks.length - 1])) return toks.slice(0, toks.length - 2).join(' ');
  return toks.join(' ');
}

const BANK_SECTORS = [
  [/SUPERMERCADOS/, 'Supermercato'],
  [/RESTAURANTES|CAFETERIAS/, 'Ristorante'],
  [/GASOLINERAS/, 'Benzinaio'],
  [/FARMACIA|MEDICINA|SANIDAD/, 'Farmacia'],
  [/MODA|CALZADO/, 'Abbigliamento'],
  [/HOGAR|MUEBLES|ELECTR/, 'Casa ed elettrodomestici'],
  [/COMPRAS A DISTANCIA|SUSCRIPCIONES/, 'Acquisto online'],
  [/SERVICIOS VARIOS/, 'Servizi'],
  [/COMERCIOS/, 'Negozio'],
];

function cleanBankMerchantName(desc) {
  const s = String(desc ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return 'Movimento';
  const parts = s.split('//').map(x => x.trim()).filter(Boolean);
  const head = (parts[0] || '').toUpperCase();
  const tail = parts.length > 1 ? parts[parts.length - 1] : '';

  if (/PAGO CON TARJETA|CARGO POR COMPRA/.test(head)) {
    const m = merchantFromSegment(tail);
    if (m) return titleCaseWords(m);
    for (const [re, label] of BANK_SECTORS) if (re.test(head)) return label;
    return 'Pagamento carta';
  }
  if (/NOMINA|NÓMINA/.test(head)) {
    const m = merchantFromSegment(tail).split(/\s+/).filter(w => w.length > 1).join(' ');
    return m ? 'Stipendio · ' + titleCaseWords(m) : 'Stipendio';
  }
  if (/TRANSFERENCIA/.test(head)) {
    let toks = tail.split(/\s+/).filter(Boolean);
    while (toks.length && /[0-9]/.test(toks[0]) && /[./]/.test(toks[0])) toks.shift(); // codici tipo PP.3808.PP/YYR...
    const joined = toks.join(' ');
    if (/paypal/i.test(joined)) return 'Bonifico · PayPal';
    if (/ebay/i.test(joined)) return 'Bonifico · eBay';
    const who = titleCaseWords(toks.slice(0, 4).join(' '));
    return who ? 'Bonifico · ' + who : 'Bonifico';
  }
  if (/ADEUDO/.test(head)) {
    const rest = tail.replace(/^N\s+\d+\s*/i, '');
    const m = merchantFromSegment(rest);
    return m ? 'Addebito SEPA · ' + titleCaseWords(m) : 'Addebito SEPA';
  }
  if (/BONIFICACI/.test(head)) return /INVITO/.test(tail.toUpperCase()) ? 'Bonus invito' : 'Bonus';
  if (/CASHBACK/.test(head)) return 'Cashback';
  if (/LIQUIDACION|INTERESES|COMISIONES/.test(head)) return 'Interessi e commissioni';
  const stripped = s.replace(/^(pagamento\s+(con\s+carta|pos)|addebito\s+diretto|bonifico\s+(sepa\s+)?(ricevuto|eseguito|disposto))\s*[:\-]?\s*/i, '').trim();
  return stripped.length >= 2 ? stripped : s;
}

// Converte un movimento del backend /bank/transactions ({id, date, description, amount})
// in un movimento Purrse con bankId = tx.id e seen = false.
export function mapBankTx(raw, { accountId = 'bank', currency = 'EUR', category = 'Altro', idGen } = {}) {
  const bankId = String(raw?.id ?? '').trim();
  const date = String(raw?.date ?? '').trim().slice(0, 10);
  const amount = Number(raw?.amount);
  if (!bankId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(amount)) return null;
  const description = String(raw?.description ?? '').replace(/\s+/g, ' ').trim() || 'Movimento';
  const name = String(raw?.name ?? '').trim() || cleanBankMerchantName(description);
  const id = typeof idGen === 'function' ? idGen() : `bank-${bankId}`;
  return normalizeTx({
    id,
    key: `bank:${bankId}`,
    bankId,
    date,
    amount,
    description,
    name,
    accountId,
    currency,
    category,
    seen: false,
  }, currency);
}

// Unisce il feed della banca ai movimenti esistenti: SOLO aggiunte, dedupe su bankId, mai rimozioni.
export function mergeBankTransactions(existingTxs, bankFeed, opts = {}) {
  const base = Array.isArray(existingTxs) ? existingTxs : [];
  const feedById = new Map((bankFeed || []).map(r => [String(r?.id ?? '').trim(), r]));
  const refreshed = base.map(t => {
    if (!t?.bankId || !feedById.has(t.bankId)) return t;
    if (!/^(PAGO CON TARJETA|TRANSFERENCIAS|ABONO DE NOMINA|ADEUDO A SU CARGO|CARGO POR COMPRA|BONIFICACI|LIQUIDACION|CASHBACK)/i.test(String(t.name || ''))) return t;
    const name = cleanBankMerchantName(feedById.get(t.bankId)?.description || t.description || '');
    return name && name !== t.name ? { ...t, name } : t;
  });
  const seenIds = new Set(refreshed.map(t => t?.bankId).filter(Boolean));
  const added = [];
  for (const raw of (bankFeed || [])) {
    const bid = String(raw?.id ?? '').trim();
    if (!bid || seenIds.has(bid)) continue;
    const mapped = mapBankTx(raw, opts);
    if (!mapped) continue;
    seenIds.add(mapped.bankId);
    if (typeof opts.categorizeFn === 'function') mapped.category = opts.categorizeFn(mapped);
    added.push(mapped);
  }
  return { tx: [...refreshed, ...added], added };
}

// Ritorna true se l'auto-sync all'avvio deve partire (nessuna sync precedente o piu' vecchia di 6 ore).
export function shouldAutoSyncBank(lastSyncIso, nowMs = Date.now(), ttlMs = 6 * 3600 * 1000) {
  if (!lastSyncIso) return true;
  const ts = Date.parse(lastSyncIso);
  if (Number.isNaN(ts)) return true;
  return (nowMs - ts) > ttlMs;
}


/* ---------- PR 3: etichette, budget entità, ricorrenti ---------- */

// Totali del mese divisi per etichetta (Obblighi/Necessità/Desideri), uscite
// senza etichetta a parte ed entrate: trasferimenti interni e movimenti
// esclusi dalle statistiche restano fuori da tutto.
// Identità: income = saved + obblighi + necessita + desideri + unlabeled.
export function monthLabelTotals(txs, month, overrides = {}, startDay = 1) {
  const labels = { obblighi: 0, necessita: 0, desideri: 0 };
  let unlabeled = 0, income = 0, spent = 0;
  for (const t of txs || []) {
    if (!t || isExcluded(t) || periodOf(t.date, startDay) !== month) continue;
    const a = Number(t.amount) || 0;
    if (a > 0) income += a;
    else if (a < 0) {
      spent += -a;
      const l = labelForCategory(t.category, overrides);
      if (l && labels[l] !== undefined) labels[l] += -a;
      else unlabeled += -a;
    }
  }
  return { labels, unlabeled, income, spent, saved: income - spent };
}

// Obiettivi in euro dalle percentuali sulle entrate (default 20/50/30).
export function splitTargets(income, pct = {}) {
  const n = (x, d) => (x === undefined || x === null || Number.isNaN(+x)) ? d : +x;
  const save = n(pct.save, 20), fixed = n(pct.fixed, 50), fun = n(pct.fun, 30);
  const inc = Number(income) || 0;
  return { save: inc * save / 100, fixed: inc * fixed / 100, fun: inc * fun / 100 };
}

// Speso nel mese per un budget-entità: somma delle uscite (segno positivo)
// dei movimenti non esclusi la cui categoria è tra quelle del budget.
export function budgetSpent(budget, txs, month, startDay = 1) {
  const cats = new Set(budget?.categorie || []);
  return (txs || [])
    .filter(t => t && !isExcluded(t) && (Number(t.amount) || 0) < 0 && cats.has(t.category) && periodOf(t.date, startDay) === month)
    .reduce((s, t) => s - t.amount, 0);
}

// Stato di una ricorrente nel mese: "pagata" se esiste un movimento reale con
// stessa categoria, importo entro ±1 € e stesso esercente (merchantKey sul
// nome). La data prevista è il giorno della ricorrente, limitato ai giorni
// del mese. Se la ricorrente è disattivata, paid resta false.
export function recurringStatus(rec, txs, month, startDay = 1) {
  const dim = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate();
  const day = Math.min(Math.max(1, Number(rec?.giorno) || 1), dim);
  const expectedDate = `${month}-${String(day).padStart(2, '0')}`;
  const amount = Number(rec?.amount) || 0;
  if (!rec || rec.attiva === false) return { paid: false, tx: null, expectedDate, amount };
  const key = merchantKey(rec.nome || '');
  const match = (txs || []).find(t => {
    if (!t || isExcluded(t) || periodOf(t.date, startDay) !== month) return false;
    if (t.category !== rec.categoria) return false;
    if (Math.abs((Number(t.amount) || 0) - amount) > 1) return false;
    return !key || merchantKey(t) === key;
  });
  return { paid: Boolean(match), tx: match || null, expectedDate, amount };
}
