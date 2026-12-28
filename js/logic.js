// Logica pura e testabile (niente DOM, niente localStorage): periodi, filtri,
// divisione movimenti, stato budget, andamenti e confronti tra mesi, export.
// Usata da app.js e coperta da tests/test.mjs.

import { CATEGORIES, LABEL_NAMES, labelForCategory, merchantKey, isSalaryText, isFitnessText, isSaleText, isOwnTransferText, isGoogleAiProPaypalDebit } from './categorize.js';

export const isTransfer = t => t && t.type === 'transfer';

// Escluso dalle statistiche (trasferimenti interni, giroconti/cambi conto tra
// conti propri oppure flag esplicito del movimento). Continua comunque a
// contare nel saldo del conto.
export const isExcluded = t => Boolean(t && (isTransfer(t) || t.excludeFromStats || isOwnTransferText(t)));

// Rimborso: movimento in entrata (positivo, non escluso) la cui categoria ha
// un'etichetta (Necessità/Desideri). Nelle statistiche di spesa NON conta
// come entrata: scala dal totale speso della sua etichetta/categoria
// (es. 200 € di Desideri e rimborso da 20 € → totale Desideri 180 €).
// Resta un'entrata per il saldo del conto: accountBalance non lo tratta
// in modo speciale.
export function isRefund(t, overrides = {}) {
  if (!t || isExcluded(t) || (Number(t.amount) || 0) <= 0) return false;
  if (isSaleText(t)) return false;
  return Boolean(labelForCategory(t.category, migrateLabelOverrides(overrides)));
}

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
    catManual: Boolean(t?.catManual),
    recManual: Boolean(t?.recManual),
    transferId: t?.transferId ? String(t.transferId) : '',
    transferPeer: t?.transferPeer ? String(t.transferPeer) : '',
  };
}

// Formattazione importo in lista/dettaglio: uscite con − (U+2212), entrate con +.
export function formatListAmount(n, d = 2) {
  const v = Number(n) || 0;
  const abs = Math.abs(v).toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
  return `${v < 0 ? '−' : v > 0 ? '+' : ''}${abs}€`;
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

/* ---------- v0.21: trasferimenti accoppiati tra conti ---------- */
// Coppia di movimenti collegati per un trasferimento tra due conti:
// uscita (-X) dal conto origine ed entrata (+X) sul conto destinazione,
// stesso importo assoluto, stessa data, type 'transfer' (quindi esclusi
// dalle statistiche via isTransfer/isExcluded, ma conteggiati nei saldi
// per conto: origine -X, destinazione +X, totale invariato). I due
// movimenti condividono transferId e ognuno punta al gemello con
// transferPeer. idGen e' iniettabile per i test; in app passa crypto.randomUUID.
export function makeTransferPair(input = {}, idGen) {
  const gen = typeof idGen === 'function' ? idGen : (input.idGen || null);
  let seq = 0;
  const nid = () => gen ? String(gen()) : `transfer-${Date.now()}-${++seq}`;
  const fromId = input.fromAccountId || input.accountId || '';
  const toId = input.toAccountId || input.destAccountId || input.toId || '';
  const abs = Math.abs(Number(input.amount) || 0);
  if (!fromId || !toId || fromId === toId || !(abs > 0)) return null;
  const transferId = input.transferId ? String(input.transferId) : nid();
  const outId = nid(), inId = nid();
  const base = {
    date: String(input.date || new Date().toISOString().slice(0, 10)),
    name: String(input.name || 'Trasferimento'),
    description: String(input.description || input.name || 'Trasferimento'),
    category: input.category || 'Contanti e servizi bancari',
    currency: String(input.currency || 'EUR'),
    tags: Array.isArray(input.tags) ? [...input.tags] : [],
    note: String(input.note || ''),
    type: 'transfer',
    transferId,
    seen: true,
    catManual: true,
  };
  const out = normalizeTx({ ...base, id: outId, key: 'manual-' + outId, amount: -abs, accountId: fromId, transferPeer: inId }, base.currency);
  const inn = normalizeTx({ ...base, id: inId, key: 'manual-' + inId, amount: abs, accountId: toId, transferPeer: outId }, base.currency);
  return [out, inn];
}

// Rimozione accoppiata (pura): cancellare un gemello cancella anche
// l'altro (stesso transferId o transferPeer). Un trasferimento singolo
// preesistente (senza transferId) si cancella da solo, come prima.
export function removeTxWithPeer(txs, id) {
  const list = txs || [];
  const t = list.find(x => x && x.id === id);
  if (!t) return [...list];
  if (!t.transferId && !t.transferPeer) return list.filter(x => x.id !== id);
  return list.filter(x => x && x.id !== id
    && !(t.transferId && x.transferId === t.transferId)
    && !(t.transferPeer && x.id === t.transferPeer)
    && !(x.transferPeer && x.transferPeer === id));
}
export const deleteTxPair = removeTxWithPeer;

// Gemello di un movimento accoppiato, o null per i singoli.
export function transferPeerOf(txs, t) {
  if (!t) return null;
  return (txs || []).find(x => x && x.id !== t.id
    && ((t.transferPeer && x.id === t.transferPeer) || (t.transferId && x.transferId === t.transferId))) || null;
}

/* ---------- v0.21: obiettivi di risparmio nominativi ---------- */
// Entita' autonoma {id, nome, target, saved, createdAt}: i contributi
// manuali aggiornano solo saved, NON sono movimenti (non toccano conti
// ne' statistiche).
export function normalizeGoal(g = {}) {
  return {
    id: String(g.id || ''),
    nome: String(g.nome || g.name || 'Obiettivo'),
    target: Math.max(0, Number(g.target) || 0),
    saved: Math.max(0, Number(g.saved) || 0),
    createdAt: String(g.createdAt || ''),
  };
}

// Progresso (puro): percentuale e residuo. Target 0 -> pct 0 e residuo 0
// (niente divisioni per zero); pct non supera 100.
export function goalProgress(goal) {
  const g = normalizeGoal(goal || {});
  const remaining = Math.max(0, g.target - g.saved);
  const pct = g.target > 0 ? Math.min(100, Math.max(0, g.saved / g.target * 100)) : 0;
  return { pct, percent: pct, saved: g.saved, target: g.target, remaining, residuo: remaining, complete: g.target > 0 && g.saved >= g.target };
}

// Contributo manuale (puro): delta positivo aggiunge, negativo toglie;
// saved non scende sotto zero.
export function applyGoalContribution(goal, delta) {
  const g = normalizeGoal(goal || {});
  return { ...g, saved: Math.max(0, g.saved + (Number(delta) || 0)) };
}
export const goalContribution = applyGoalContribution;

/* ---------- v0.21: cadenza ricorrenti (mensile / una-tantum) ---------- */
// Migrazione implicita: senza cadence una ricorrente vale 'monthly'.
// Una 'once' ha date 'YYYY-MM-DD' ed e' prevista solo in quel mese.
export function normalizeRecurrent(rec = {}) {
  const cadence = rec?.cadence === 'once' ? 'once' : 'monthly';
  return { ...rec, cadence, date: cadence === 'once' ? String(rec?.date || '') : (rec?.date ? String(rec.date) : null) };
}
export const recurrentCadence = rec => (rec?.cadence === 'once' ? 'once' : 'monthly');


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

/* ---------- v0.22: ciclo stipendio e budget dagli accrediti del datore ---------- */

// Giorno di inizio del ciclo mensile: il giorno dello stipendio. Fisso nel
// codice (nessuna impostazione): il ciclo va dal 10 del mese al 9 del mese
// successivo e i totali ripartono a ogni stipendio, senza cancellare lo
// storico (si sposta solo la finestra di aggregazione di periodOf).
export const CYCLE_START_DAY = 10;

// Pagatore dello stipendio: gli accrediti il cui nome o descrizione lo
// contengono sono reddito da lavoro e compongono il budget del ciclo.
// Nessun pagatore predefinito: l'app passa quello configurato dall'utente
// nelle impostazioni (Account); vuoto = nessun budget automatico.
export const SALARY_PAYER = '';

// Date di inizio e fine (entrambe incluse) del ciclo identificato da una
// chiave periodo di periodOf: con startDay 10 la chiave '2026-12' copre
// 2026-12-10 → 2027-01-09; con startDay 1 è il mese solare.
export function cycleRange(period, startDay = CYCLE_START_DAY) {
  const sd = Math.min(28, Math.max(1, Number(startDay) || 1));
  const pad = n => String(n).padStart(2, '0');
  const start = `${period}-${pad(sd)}`;
  const nextStart = `${shiftMonth(period, 1)}-${pad(sd)}`;
  return { start, end: fmtDay(parseDay(nextStart) - 86400000) };
}

// Accredito del datore di lavoro: entrata effettiva (mai trasferimenti o
// movimenti esclusi dalle statistiche) il cui nome pulito o descrizione
// grezza contiene il pagatore. Le USCITE verso lo stesso nome (acquisti
// in negozio) non contano: serve amount > 0.
export function isEmployerCredit(t, payer = SALARY_PAYER) {
  if (!t || isExcluded(t) || (Number(t.amount) || 0) <= 0) return false;
  const p = String(payer || '').trim().toLowerCase();
  if (!p) return false;
  return `${t.name || ''} ${t.description || ''}`.toLowerCase().includes(p);
}

// Budget del ciclo: somma degli accrediti del datore nel periodo. Un
// accredito extra a metà ciclo (tredicesima a dicembre, quattordicesima
// a luglio) si somma agli altri e budget, percentuali e previsione si
// ricalcolano da soli alla sincronizzazione successiva. I rimborsi
// (entrate con etichetta) restano fuori, come dalle entrate di stats().
export function cycleBudget(txs, period, overrides = {}, startDay = CYCLE_START_DAY, payer = SALARY_PAYER) {
  let sum = 0;
  for (const t of txs || []) {
    if (!t || periodOf(t.date, startDay) !== period) continue;
    if (!isEmployerCredit(t, payer) || isRefund(t, overrides)) continue;
    sum += Number(t.amount) || 0;
  }
  return sum;
}

// Quota percentuale di un importo sul budget del ciclo: null se il budget
// non c'è (nessun accredito del datore nel ciclo), così la UI non mostra
// percentuali senza senso.
export function budgetShare(amount, budget) {
  const b = Number(budget) || 0;
  if (!(b > 0)) return null;
  return (Number(amount) || 0) / b * 100;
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
  const second = { ...t, id: newId, key: 'split-' + newId, amount: sign * part, category: category || t.category, catManual: true };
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
// Totali netti: i rimborsi (isRefund) non contano come entrate e scalano
// dalle uscite del mese.
export function trendSeries(txs, endMonth, n = 6, startDay = 1, overrides = {}) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = shiftMonth(endMonth, -i);
    const list = txs.filter(t => !isExcluded(t) && periodOf(t.date, startDay) === m);
    const refunds = list.filter(t => isRefund(t, overrides)).reduce((s, t) => s + t.amount, 0);
    out.push({
      month: m,
      earned: list.filter(t => t.amount > 0 && !isRefund(t, overrides)).reduce((s, t) => s + t.amount, 0),
      spent: list.filter(t => t.amount < 0).reduce((s, t) => s - t.amount, 0) - refunds,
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
  // Altrimenti il segmento chiude con "CITTA CC": "BLANCO PETROLI MILANO IT"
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

// Marchi noti: dalla descrizione grezza al nome pulito da mostrare in
// lista (es. l'addebito SEPA di PayPal diventa semplicemente "PayPal").
// eBay resta fuori di proposito: il suo addebito esce gia' leggibile
// come "Addebito SEPA - eBay S.a.r.l." dall'estrazione esercente.
const KNOWN_MERCHANTS = [
  [/paypal/i, 'PayPal'],
  [/netflix/i, 'Netflix'],
  [/spotify/i, 'Spotify'],
  [/amazon|amzn/i, 'Amazon'],
  [/apple\.com\/bill|apple\.com/i, 'Apple'],
  [/dazn/i, 'DAZN'],
  [/disney/i, 'Disney+'],
];

function knownMerchant(s) {
  for (const [re, name] of KNOWN_MERCHANTS) if (re.test(s)) return name;
  return '';
}

function cleanBankMerchantName(desc) {
  const s = String(desc ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return 'Movimento';
  const parts = s.split('//').map(x => x.trim()).filter(Boolean);
  const head = (parts[0] || '').toUpperCase();
  const tail = parts.length > 1 ? parts[parts.length - 1] : '';

  if (/PAGO CON TARJETA|CARGO POR COMPRA/.test(head)) {
    const known = knownMerchant(s);
    if (known) return known;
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
    const known = knownMerchant(s);
    if (known) return known;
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
    if (!/^(PAGO CON TARJETA|TRANSFERENCIAS|ABONO DE NOMINA|ADEUDO A SU CARGO|Addebito SEPA|CARGO POR COMPRA|BONIFICACI|LIQUIDACION|CASHBACK)/i.test(String(t.name || ''))) return t;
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

// Migrazione etichette (semplificazione "Necessità & Desideri"): il vecchio
// blocco "Obblighi" è confluito in "Necessità". Converte gli override salvati
// dalle versioni precedenti: Obblighi → Necessità, Necessità → Necessità,
// Desideri → Desideri, Nessuna (stringa vuota) invariata. Accetta sia le
// chiavi interne ('obblighi', 'necessita', 'desideri') sia i nomi mostrati
// a schermo; i valori sconosciuti vengono scartati.
export function migrateLabelOverrides(overrides = {}) {
  const map = {
    obblighi: 'necessita', Obblighi: 'necessita',
    necessita: 'necessita', 'Necessità': 'necessita',
    desideri: 'desideri', Desideri: 'desideri',
    '': '', Nessuna: '',
  };
  const out = {};
  for (const [cat, v] of Object.entries(overrides || {})) {
    if (Object.prototype.hasOwnProperty.call(map, v)) out[cat] = map[v];
  }
  return out;
}

// Migrazione una tantum override etichetta «Contanti e servizi bancari»:
// se negli override salvati la chiave vale 'necessita' (il vecchio default),
// la rimuove cosi' vale il nuovo default Desideri. Qualsiasi altro valore
// ('desideri', '') e tutte le altre chiavi restano intatti.
export function migrateContantiLabelOverride(overrides = {}) {
  const out = { ...(overrides || {}) };
  if (out['Contanti e servizi bancari'] === 'necessita') {
    delete out['Contanti e servizi bancari'];
  }
  return out;
}

// Rimborsi veri del periodo (v0.27): un accredito con etichetta (isRefund)
// netta il totale speso SOLO fino alla spesa della SUA categoria nello
// stesso periodo — oltre quel tetto non è un rimborso ma un'entrata vera
// (es. uno stipendio finito per sbaglio in «Shopping» non può azzerare i
// Desideri né gonfiare il risparmio: netta al massimo la spesa Shopping
// del periodo, il resto è entrata). Gli accrediti si consumano in ordine
// di data (FIFO) contro il tetto di categoria. Restituisce una Map dal
// movimento alla quota nettata (0 o assente = nessuna quota).
export function refundAllocations(txs, month, overrides = {}, startDay = 1) {
  const ov = migrateLabelOverrides(overrides);
  const inPeriod = (txs || []).filter(t => t && !isExcluded(t) && periodOf(t.date, startDay) === month);
  const capByCat = new Map();
  for (const t of inPeriod) {
    const a = Number(t.amount) || 0;
    if (a < 0) capByCat.set(t.category, (capByCat.get(t.category) || 0) + (-a));
  }
  const allocs = new Map();
  const refunds = inPeriod.filter(t => isRefund(t, ov))
    .sort((x, y) => String(x.date).localeCompare(String(y.date)));
  for (const t of refunds) {
    const cap = capByCat.get(t.category) || 0;
    const alloc = Math.min(cap, Number(t.amount) || 0);
    if (alloc > 0) { allocs.set(t, alloc); capByCat.set(t.category, cap - alloc); }
  }
  return allocs;
}

// Totali del mese divisi per etichetta (Necessità/Desideri), uscite
// senza etichetta a parte ed entrate: trasferimenti interni, giroconti/cambi
// conto tra conti propri e movimenti esclusi dalle statistiche restano fuori
// da tutto. Gli override passati vengono prima normalizzati con
// migrateLabelOverrides, così i dati salvati dalle versioni precedenti
// (blocco "Obblighi") contano già come Necessità anche senza una migrazione
// esplicita a monte.
// Regola generica guidata dall'etichetta per gli accrediti (a > 0):
// - Vendite marketplace (isSaleText): sempre intere nel canale sales (budget
//   Desideri), fuori dalla base income e mai conteggiate due volte.
// - Accredito con quota nettata (alloc > 0 da refundAllocations): netta
//   labels[l] e spent fino al tetto della sua categoria (mai sotto zero);
//   l'eventuale eccedenza (a - alloc) va nel canale sales se l'etichetta
//   effettiva della categoria è 'desideri', altrimenti in income.
// - Accredito senza quota nettata (alloc = 0): va nel canale sales se
//   l'etichetta effettiva della categoria è 'desideri', altrimenti in income
//   (categorie Necessità o senza etichetta invariate).
// Identità: income = saved + necessita + desideri + unlabeled.
export function monthLabelTotals(txs, month, overrides = {}, startDay = 1) {
  const ov = migrateLabelOverrides(overrides);
  const allocs = refundAllocations(txs, month, ov, startDay);
  const labels = { necessita: 0, desideri: 0 };
  let unlabeled = 0, income = 0, spent = 0, sales = 0;
  for (const t of txs || []) {
    if (!t || isExcluded(t) || periodOf(t.date, startDay) !== month) continue;
    const a = Number(t.amount) || 0;
    if (a < 0) {
      spent += -a;
      const l = labelForCategory(t.category, ov);
      if (l && labels[l] !== undefined) labels[l] += -a;
      else unlabeled += -a;
    } else if (a > 0) {
      const alloc = allocs.get(t) || 0;
      const l = labelForCategory(t.category, ov);
      if (isSaleText(t)) {
        sales += a;
      } else if (alloc > 0) {
        if (l && labels[l] !== undefined) { labels[l] -= alloc; spent -= alloc; }
        const excess = a - alloc;
        if (l === 'desideri') sales += excess;
        else income += excess;
      } else if (l === 'desideri') {
        sales += a;
      } else {
        income += a;
      }
    }
  }
  return { labels, unlabeled, income, spent, sales, saved: income - spent };
}

// Movimenti che compongono un totale del mese (drill-down): dalle sezioni
// Necessità & Desideri di Pianificazione e dalle righe categoria di
// Panoramica. sel.label: 'necessita' | 'desideri' | null (senza etichetta);
// sel.category: nome della categoria. Per etichette e categorie compongono
// il totale netto le uscite e i soli rimborsi veri (v0.27: accrediti con
// quota nettata > 0 in refundAllocations); un accredito generico finito in
// una categoria di spesa (es. stipendio in «Shopping») NON compone il
// totale: è entrata, non rimborso. Per "senza etichetta" solo le uscite,
// come il totale mostrato. Trasferimenti ed esclusi dalle statistiche
// restano fuori, come nei totali.
export function sectionMovements(txs, month, sel = {}, overrides = {}, startDay = 1) {
  const ov = migrateLabelOverrides(overrides);
  const allocs = refundAllocations(txs, month, ov, startDay);
  return (txs || []).filter(t => {
    if (!t || isExcluded(t) || periodOf(t.date, startDay) !== month) return false;
    const a = Number(t.amount) || 0;
    const nettato = (allocs.get(t) || 0) > 0;
    if (sel.category) {
      if (t.category !== sel.category) return false;
      return a < 0 || nettato;
    }
    const l = labelForCategory(t.category, ov);
    if (sel.label) return l === sel.label && (a < 0 || nettato);
    return !l && a < 0;
  });
}

// Tasso di risparmio del periodo con lo stesso motore di Necessità &
// Desideri (v0.27.1): risparmiato / entrate X di monthLabelTotals. Lo usa
// il grafico mensile del club del risparmio in Pianificazione, così il
// grafico e la sezione sotto non raccontano più due basi diverse (prima
// il grafico usava stats(): dicembre usciva 177% invece di ~83%).
export function labelSavingsRate(txs, month, overrides = {}, startDay = 1) {
  const t = monthLabelTotals(txs, month, overrides, startDay);
  return t.income > 0 ? t.saved / t.income : 0;
}

// Stato del blocco Risparmio rispetto all'obiettivo (v0.27.1): superare
// l'obiettivo di risparmio è un SUCCESSO, non uno sforamento.
// left > 0 manca ancora, left < 0 obiettivo superato, left = 0 esatto.
// Dalla v0.28 la card Necessità & Desideri usa il modello a busta
// (savingsEnvelope qui sotto); questo helper resta per compatibilità.
export function savingsNote(saved, target) {
  const left = Math.round(((Number(target) || 0) - (Number(saved) || 0)) * 100) / 100;
  return { left, state: left < 0 ? 'over' : left > 0 ? 'under' : 'exact' };
}

// Busta Risparmio ed erosione a cascata del debito (v0.28 -> v0.28.18):
// lo sforamento complessivo D = max(0, spesoDesideri - budgetDesideri) +
// max(0, spesoNecessita - budgetNecessita) intacca PRIMA lo spazio libero
// della busta Necessità (debtNec = D_nec = min(D, spazioLiberoNec)), riducendo
// il restante Necessità (necRemaining = budgetNecessita - spesoNecessita - D_nec).
// Sul Risparmio trabocca SOLO l'eccedenza che non entra più nella Necessità
// (debtSave = D_ris = D - D_nec), oltre alle spese non etichettate per intero
// (regola invariata). Se lo scalato (drawn = D_ris + unlabeled) supera la busta,
// remaining è 0 e over indica l'eccedenza oltre la busta.
export function savingsEnvelope(totals, targets) {
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const target = r2(targets && targets.save);
  const fixedTarget = r2(targets && targets.fixed);
  const funTarget = r2(targets && targets.fun);
  const necSpent = r2(totals && totals.labels && totals.labels.necessita);
  const desSpent = r2(totals && totals.labels && totals.labels.desideri);
  const overNec = r2(Math.max(0, necSpent - fixedTarget));
  const overDes = r2(Math.max(0, desSpent - funTarget));
  const unlabeled = r2(totals && totals.unlabeled);
  const debt = r2(overDes + overNec);
  const necFree = r2(Math.max(0, fixedTarget - necSpent));
  const debtNec = r2(Math.min(debt, necFree));
  const debtSave = r2(debt - debtNec);
  const drawn = r2(debtSave + unlabeled);
  const necRemaining = r2(fixedTarget - necSpent - debtNec);
  const desRemaining = r2(funTarget - desSpent);
  return {
    target, drawn, overNec, overDes, unlabeled,
    debt, necFree, debtNec, debtSave,
    necRemaining, desRemaining,
    remaining: r2(Math.max(0, target - drawn)),
    over: r2(Math.max(0, drawn - target)),
  };
}

// Quote percentuali (0-100) delle barre Necessità & Desideri con segmento
// rosso di debito ancorato a destra (v0.28.18):
// - Necessità: da sinistra speso/budget, da destra D_nec/budget (somma <= 100).
// - Risparmio: da sinistra rimanente/busta, da destra (unlabeled + D_ris)/busta (somma <= 100).
// - Desideri: invariata (nessun segmento rosso a destra).
export function ndBarMetrics(totals, targets) {
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const env = savingsEnvelope(totals, targets);
  const clamp = v => Math.max(0, Math.min(100, v));
  const saveTarget = r2(targets && targets.save);
  const fixedTarget = r2(targets && targets.fixed);
  const funTarget = r2(targets && targets.fun);
  const necSpent = r2(totals && totals.labels && totals.labels.necessita);
  const desSpent = r2(totals && totals.labels && totals.labels.desideri);

  const necLeftPct = fixedTarget > 0 ? clamp(necSpent / fixedTarget * 100) : 0;
  const necDebtPct = fixedTarget > 0 && env.debtNec > 0 ? clamp(Math.min(100 - necLeftPct, env.debtNec / fixedTarget * 100)) : 0;

  const saveLeftPct = saveTarget > 0 ? clamp(env.remaining / saveTarget * 100) : 0;
  const saveDebtPct = saveTarget > 0 && env.drawn > 0 ? clamp(Math.min(100 - saveLeftPct, env.drawn / saveTarget * 100)) : 0;

  const desLeftPct = funTarget > 0 ? clamp(desSpent / funTarget * 100) : 0;

  return {
    env,
    save: { leftPct: saveLeftPct, debtPct: saveDebtPct, debtAmount: env.drawn },
    necessita: { leftPct: necLeftPct, debtPct: necDebtPct, debtAmount: env.debtNec },
    desideri: { leftPct: desLeftPct, debtPct: 0, debtAmount: 0 },
  };
}

// Formattazione importi della card Necessità & Desideri (v0.28.2,
// scelta dell'utente): sempre arrotondati all'euro SUPERIORE e senza
// decimali (1.009,98 -> «1.010», 584,83 -> «585», 250,00 -> «250»,
// 0 -> «0»). Solo visualizzazione, dedicata a quella card: calcoli e
// percentuali restano sui valori esatti al centesimo; eur() e le
// altre schermate non cambiano.
export function numUp(v) {
  const n = Number(v) || 0;
  const up = Math.ceil(Math.abs(n) - 1e-9);
  // Separatore delle migliaia con punto, formato IT deterministico
  // (niente toLocaleString: deve rendere uguale ovunque).
  const grouped = String(up).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '−' : '') + grouped;
}

// Step settimanali della card obiettivo risparmio (v0.28.2, modello
// di utente): il ciclo è diviso in 4 settimane (confini: inizio
// ciclo +7, +14, +21 giorni e fine ciclo). Lo step k si accende SOLO
// quando: la sua settimana è conclusa, il risparmio a fine di quella
// settimana (ricostruito dai movimenti del ciclo fino al confine)
// era >= quota proporzionale (obiettivo × k/4), E il risparmio
// attuale è ancora >= quella quota — se scende sotto, lo step si
// spegne («mantenendo il risparmio»). Gli step sono a prefisso: lo
// step k vale solo se valgono tutti i precedenti. Il risparmio a una
// data è la somma con segno dei movimenti del ciclo (la stessa
// misura di monthLabelTotals.saved sul periodo parziale).
export function savingsGoalSteps(txs, month, target, today, overrides = {}, startDay = 1) {
  const range = cycleRange(month, startDay);
  const DAY = 86400000;
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const now = todayStr(today);
  const cutoffs = [7, 14, 21].map(d => fmtDay(parseDay(range.start) + d * DAY));
  cutoffs.push(fmtDay(parseDay(range.end) + DAY)); // confine esclusivo di fine ciclo
  const inCycle = (txs || []).filter(t => t && !isExcluded(t) && periodOf(t.date, startDay) === month);
  const savedBefore = c => r2(inCycle.filter(t => t.date < c).reduce((s, t) => s + (Number(t.amount) || 0), 0));
  const savedNow = r2(inCycle.filter(t => t.date <= now).reduce((s, t) => s + (Number(t.amount) || 0), 0));
  const tgt = r2(target);
  const quotas = [1, 2, 3, 4].map(k => r2(tgt * k / 4));
  const steps = [];
  let lit = 0;
  for (let k = 1; k <= 4; k++) {
    const ok = tgt > 0 && now >= cutoffs[k - 1] && savedBefore(cutoffs[k - 1]) >= quotas[k - 1] && savedNow >= quotas[k - 1];
    steps.push(Boolean(ok && lit === k - 1));
    if (steps[k - 1]) lit = k;
  }
  const concludedWeeks = cutoffs.filter(c => now >= c).length;
  const currentWeek = Math.min(4, concludedWeeks + 1);
  const cycleConcluded = now > range.end;
  return {
    steps, litCount: lit, stage: lit,
    currentWeek, concludedWeeks, cycleConcluded,
    onTrack: tgt > 0 && savedNow >= r2(tgt * concludedWeeks / 4),
    goalReached: cycleConcluded && lit === 4,
    savedNow, quotas, cutoffs, cycleEnd: range.end,
  };
}

// Serie cumulata della spesa delle categorie date lungo il CICLO, in
// ordine cronologico vero (v0.28.6): un punto per ogni giorno del ciclo,
// dal primo all'ultimo. Prima il grafico dei budget in Pianificazione
// indicizzava per giorno del mese solare e, con i cicli a cavallo di
// due mesi, i giorni 1-9 del mese successivo finivano disegnati (e
// sommati nella cumulata) PRIMA dei giorni 10-31 del mese di inizio.
export function cumulativeCycleSeries(txs, categories, period, startDay = 1) {
  const range = cycleRange(period, startDay);
  const DAY = 86400000;
  const cats = new Set(categories || []);
  const byDay = {};
  for (const t of txs || []) {
    if (!t || isExcluded(t) || !cats.has(t.category)) continue;
    if (periodOf(t.date, startDay) !== period) continue;
    const d = String(t.date).slice(0, 10);
    byDay[d] = (byDay[d] || 0) - (Number(t.amount) || 0);
  }
  const n = Math.round((parseDay(range.end) - parseDay(range.start)) / DAY) + 1;
  const out = [];
  let run = 0;
  for (let i = 0; i < n; i++) { run += byDay[fmtDay(parseDay(range.start) + i * DAY)] || 0; out.push(run); }
  return out;
}

// Colore della barra di un blocco SPESA in base al riempimento reale
// (v0.27.1): verde sotto il 50% dell'obiettivo, giallo dal 50% all'84%,
// rosso dall'85% in su, anche oltre il 100%.
// La barra Risparmio è esclusa: resta verde, riempirla è l'obiettivo.
export function spendBarTone(pct) {
  const p = Number(pct) || 0;
  return p >= 85 ? 'red' : p >= 50 ? 'yellow' : 'green';
}

// Obiettivi in euro dalle percentuali sulle entrate (default 20/50/30);
// le vendite marketplace (sales) si sommano intere al solo budget Desideri.
export function splitTargets(income, pct = {}, sales = 0) {
  const n = (x, d) => (x === undefined || x === null || Number.isNaN(+x)) ? d : +x;
  const save = n(pct.save, 20), fixed = n(pct.fixed, 50), fun = n(pct.fun, 30);
  const inc = Number(income) || 0;
  return { save: inc * save / 100, fixed: inc * fixed / 100, fun: inc * fun / 100 + (Number(sales) || 0) };
}

// Speso netto nel mese per un budget-entità: somma con segno dei movimenti
// non esclusi la cui categoria è tra quelle del budget — le uscite sommano,
// i rimborsi (entrate in quelle categorie) scalano.
export function budgetSpent(budget, txs, month, startDay = 1) {
  const cats = new Set(budget?.categorie || []);
  return (txs || [])
    .filter(t => t && !isExcluded(t) && cats.has(t.category) && periodOf(t.date, startDay) === month)
    .reduce((s, t) => s - (Number(t.amount) || 0), 0);
}

// Stato di una ricorrente nel mese: "pagata" se esiste un movimento reale con
// stessa categoria, importo entro ±1 € e stesso esercente (merchantKey sul
// nome). La data prevista è il giorno della ricorrente, limitato ai giorni
// del mese. Se la ricorrente è disattivata, paid resta false.
export function recurringStatus(rec, txs, month, startDay = 1) {
  const cadence = recurrentCadence(rec);
  const amount = Number(rec?.amount) || 0;
  // Una-tantum (v0.21): prevista solo nel mese della sua date. Negli altri
  // mesi applicable=false: i consumatori la ignorano (non si ripresenta
  // nei mesi successivi). Nel suo mese, dopo la data e senza movimento
  // corrispondente, resta visibile come scaduta (overdue).
  if (cadence === 'once') {
    const expectedDate = String(rec?.date || '');
    const applicable = Boolean(expectedDate) && expectedDate.slice(0, 7) === month;
    if (!rec || rec.attiva === false || !applicable) return { paid: false, tx: null, expectedDate, amount, cadence, applicable: false, overdue: false };
    const key = merchantKey(rec.nome || '');
    const match = (txs || []).find(t => {
      if (!t || isExcluded(t) || periodOf(t.date, startDay) !== month) return false;
      if (t.category !== rec.categoria) return false;
      if (Math.abs((Number(t.amount) || 0) - amount) > 1) return false;
      return !key || merchantKey(t) === key;
    });
    const overdue = !match && expectedDate < new Date().toISOString().slice(0, 10);
    return { paid: Boolean(match), tx: match || null, expectedDate, amount, cadence, applicable: true, overdue };
  }
  const dim = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate();
  const day = Math.min(Math.max(1, Number(rec?.giorno) || 1), dim);
  const expectedDate = `${month}-${String(day).padStart(2, '0')}`;
  if (!rec || rec.attiva === false) return { paid: false, tx: null, expectedDate, amount, cadence, applicable: true, overdue: false };
  const key = merchantKey(rec.nome || '');
  const match = (txs || []).find(t => {
    if (!t || isExcluded(t) || periodOf(t.date, startDay) !== month) return false;
    if (t.category !== rec.categoria) return false;
    if (Math.abs((Number(t.amount) || 0) - amount) > 1) return false;
    return !key || merchantKey(t) === key;
  });
  return { paid: Boolean(match), tx: match || null, expectedDate, amount, cadence, applicable: true, overdue: false };
}


/* ---------- Restyle 0.15: umore della mascotte ---------- */

// Umore della mascotte dagli aggregati del mese (funzione pura):
// 'in-rosso' se c'è almeno un budget sforato o se il risparmio è negativo;
// 'contenta' se l'obiettivo di risparmio è raggiunto senza budget sforati;
// 'neutra' in tutti gli altri casi (anche senza entrate o senza obiettivo).
export function mascotMood({ saved = 0, saveGoal = 0, budgetsOver = 0 } = {}) {
  const s = Number(saved) || 0, g = Number(saveGoal) || 0, over = Number(budgetsOver) || 0;
  if (over > 0 || s < 0) return 'in-rosso';
  if (g > 0 && s >= g) return 'contenta';
  return 'neutra';
}


/* ---------- v0.16: apprendimento categorie e ricorrenze automatiche ---------- */

// Nuova mappa "imparata" dopo una correzione manuale: chiave = origine
// normalizzata (merchantKey sul nome pulito, la stessa che categorize()
// consulta per prima), valore = categoria scelta dall'utente. Funzione pura:
// non modifica la mappa passata. Come la vecchia applyCategory in app.js,
// si memorizza solo la chiave dell'oggetto (nome/descrizione), non quella
// della descrizione grezza: per gli addebiti SEPA la descrizione bancaria
// produrrebbe chiavi generiche ("adeudo cargo pago") valide per tutti.
export function learnRule(learned, tx, category) {
  const out = { ...(learned || {}) };
  if (!tx || !category) return out;
  const k = merchantKey(tx);
  if (k) out[k] = category;
  return out;
}

// Altri movimenti che verrebbero toccati applicando una regola per `tx` ->
// `newCategory`: stessa chiave commerciante (merchantKey, la stessa usata da
// learnRule/applyLearnedRules) e categoria attuale diversa, escludendo il
// movimento modificato, i trasferimenti, i movimenti gia' categorizzati a mano
// (catManual) e gli accrediti da stipendio protetti dalla regola dura.
// Ordinamento: importo piu' vicino a quello del movimento appena modificato
// per primo (a parita' di distanza, data piu' recente prima).
export function similarMerchantTxs(txs, tx, newCategory) {
  if (!Array.isArray(txs) || !tx || !newCategory) return [];
  const key = merchantKey(tx);
  if (!key) return [];
  const refAmt = Number(tx.amount) || 0;
  return txs
    .filter(x => {
      if (!x || x.id === tx.id) return false;
      if (x.catManual || isTransfer(x)) return false;
      if (isSalaryText(x) || isEmployerCredit(x)) return false;
      if (x.category === newCategory) return false;
      return merchantKey(x) === key;
    })
    .sort((a, b) => {
      const da = Math.abs((Number(a.amount) || 0) - refAmt);
      const db = Math.abs((Number(b.amount) || 0) - refAmt);
      if (Math.abs(da - db) > 1e-9) return da - db;
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
}

// Condizione per creare/aggiornare la regola appresa (commerciante -> categoria)
// dopo il dialogo «movimenti simili»: SOLO se l'utente ha selezionato TUTTI i
// candidati mostrati (e c'e' almeno un candidato). Con selezione parziale o
// vuota NON si crea alcuna regola.
export function shouldLearnSimilarRule(candidateIds, selectedIds) {
  const cand = new Set(candidateIds || []);
  if (!cand.size) return false;
  const sel = new Set([...(selectedIds || [])].filter(id => cand.has(id)));
  return sel.size === cand.size;
}

// Applica la nuova categoria ai soli movimenti spuntati nel dialogo
// «movimenti simili» e crea/aggiorna la regola appresa SOLO se tutti i
// candidati sono stati selezionati (funzione pura). Con selezione parziale
// i movimenti scelti vengono marcati catManual cosi' eventuali regole
// preesistenti non li sovrascrivono al riavvio.
export function applySimilarCategorySelection({ txs, learned, tx, category, candidateIds, selectedIds }) {
  const cand = new Set(candidateIds || []);
  const sel = new Set([...(selectedIds || [])].filter(id => cand.has(id)));
  const ruleLearned = shouldLearnSimilarRule(candidateIds, selectedIds);
  const nextLearned = ruleLearned ? learnRule(learned, tx, category) : { ...(learned || {}) };
  const nextTx = (txs || []).map(x => {
    if (!x || !sel.has(x.id)) return x;
    return ruleLearned ? { ...x, category } : { ...x, category, catManual: true };
  });
  return { tx: nextTx, learned: nextLearned, appliedCount: sel.size, ruleLearned };
}

// Applica le regole apprese ai movimenti esistenti (al caricamento, dopo
// import/sync e quando nasce una regola nuova). Mai ai trasferimenti e mai
// ai movimenti con categoria scelta a mano: catManual vince sempre.
export function applyLearnedRules(txs, learned) {
  const rules = learned || {};
  let changed = 0;
  const tx = (txs || []).map(t => {
    if (!t || t.catManual || isTransfer(t)) return t;
    // REGOLA DURA (v0.28.2): gli accrediti da stipendio (causale da
    // stipendio o pagatore configurato) stanno SEMPRE in «Stipendio»:
    // le regole apprese non li toccano, e una categoria di spesa già
    // applicata da una regola avvelenata viene corretta qui, a ogni
    // caricamento — vale anche per i movimenti già presenti.
    if (isSalaryText(t) || isEmployerCredit(t)) {
      if (t.category !== 'Stipendio') { changed++; return { ...t, category: 'Stipendio' }; }
      return t;
    }
    // FITNESS (v0.28.5): i movimenti sportivi già salvati in Tempo
    // libero (dove finivano prima che Fitness esistesse) passano a
    // Fitness da soli, a ogni caricamento. Stessa guardia dello
    // stipendio qui sopra: catManual e trasferimenti sono già usciti
    // alla prima riga; qui si tocca SOLO chi sta in Tempo libero, così
    // una categoria diversa già assegnata non viene mai scavalcata.
    if (t.category === 'Tempo libero' && isFitnessText(t)) {
      changed++; return { ...t, category: 'Fitness' };
    }
    const k = merchantKey(t);
    const target = k ? rules[k] : '';
    if (target && target !== t.category) { changed++; return { ...t, category: target }; }
    return t;
  });
  return { tx, changed };
}

function isMerchantKeyFor(key, target) {
  const k = String(key || '').trim().toLowerCase();
  return k === target || k.startsWith(target + ' ');
}

// Migrazione UNA TANTUM (24/12/2026): riparazione PayPal Regali -> Shopping
// e rimozione delle due regole apprese PayPal -> Regali e Unieuro -> Regali.
// - Protetta dal flag `store.fixPaypalRegali20261224`: se gia' presente non fa
//   nulla; al termine del giro imposta sempre il flag con qualsiasi esito.
// - Ogni uscita PayPal attualmente in 'Regali' passa a 'Shopping' con
//   catManual: true, CON ECCEZIONE ASSOLUTA della transazione da -128,00 EUR
//   del 2026-12-22 (che resta 'Regali').
// - Cancella da `learned` solo le regole che puntano a 'Regali' per la chiave
//   esercente PayPal o Unieuro; non tocca nessun'altra regola ne' alcuna
//   transazione Unieuro.
export function migratePaypalRegali20261224(st) {
  if (!st || st.fixPaypalRegali20261224) return { ran: false, txFixed: 0, rulesRemoved: 0 };
  let txFixed = 0;
  const curTx = Array.isArray(st.tx) ? st.tx : [];
  const nextTx = curTx.map(t => {
    if (!t || isTransfer(t)) return t;
    const amt = Number(t.amount) || 0;
    if (amt >= 0) return t;
    if (t.category !== 'Regali') return t;
    const key = merchantKey(t);
    if (!isMerchantKeyFor(key, 'paypal')) return t;
    const date = String(t.date || '').slice(0, 10);
    if (date === '2026-12-22' && Math.round(amt * 100) === -12800) return t;
    txFixed++;
    return { ...t, category: 'Shopping', catManual: true };
  });
  if (txFixed > 0) st.tx = nextTx;

  let rulesRemoved = 0;
  const curLearned = (st.learned && typeof st.learned === 'object') ? st.learned : {};
  const nextLearned = {};
  for (const [k, cat] of Object.entries(curLearned)) {
    const nk = merchantKey(k);
    if (cat === 'Regali' && (isMerchantKeyFor(nk, 'paypal') || isMerchantKeyFor(nk, 'unieuro'))) {
      rulesRemoved++;
      continue;
    }
    nextLearned[k] = cat;
  }
  if (rulesRemoved > 0) st.learned = nextLearned;

  st.fixPaypalRegali20261224 = true;
  return { ran: true, txFixed, rulesRemoved };
}

// Migrazione UNA TANTUM (28/12/2026): il movimento gia' salvato
// dell'abbonamento Google AI Pro (addebito SEPA PayPal da -5,49 EUR,
// identificato dalla ricevuta Google Play del 02/12/2026) passa a
// «Tempo libero» con catManual: true. I futuri addebiti sono coperti
// dalla regola dura isGoogleAiProPaypalDebit in categorize().
// Protetta dal flag `store.fixGoogleAiPro20261228`, stessa forma
// della migrazione PayPal/Regali del 24/12 qui sopra.
export function migrateGoogleAiProTempoLibero20261228(st) {
  if (!st || st.fixGoogleAiPro20261228) return { ran: false, txFixed: 0 };
  let txFixed = 0;
  const curTx = Array.isArray(st.tx) ? st.tx : [];
  const nextTx = curTx.map(t => {
    if (!t || isTransfer(t)) return t;
    if (!isGoogleAiProPaypalDebit(t)) return t;
    if (t.category === 'Tempo libero') return t;
    txFixed++;
    return { ...t, category: 'Tempo libero', catManual: true };
  });
  if (txFixed > 0) st.tx = nextTx;
  st.fixGoogleAiPro20261228 = true;
  return { ran: true, txFixed };
}

// Famiglia di intervallo tra due addebiti consecutivi: 'W' settimanale
// (~7 o ~14 giorni), 'M' mensile (~1 o ~2 mesi), '' altro.
function gapFamily(g) {
  if ((g >= 6 && g <= 8) || (g >= 13 && g <= 15)) return 'W';
  if ((g >= 25 && g <= 35) || (g >= 55 && g <= 66)) return 'M';
  return '';
}

// Rileva gli abbonamenti/ricorrenze nello storico: stessa origine
// normalizzata, importo uguale entro +/-1 euro (stessa tolleranza di
// recurringStatus) e almeno 3 addebiti a intervalli regolari della stessa
// famiglia (settimanale o mensile). Solo uscite, mai trasferimenti.
// Restituisce l'insieme degli id da marcare come ricorrenti.
export function detectRecurringIds(txs) {
  const groups = new Map();
  for (const t of txs || []) {
    if (!t || isTransfer(t) || (Number(t.amount) || 0) >= 0) continue;
    const k = merchantKey(t);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const ids = new Set();
  const DAY = 86400000;
  for (const list of groups.values()) {
    if (list.length < 3) continue;
    // Cluster per importo simile: ordinati per importo assoluto, un
    // movimento entra nel primo cluster entro 1 euro dal suo riferimento.
    const sorted = [...list].sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount));
    const clusters = [];
    for (const t of sorted) {
      const c = clusters.find(c => Math.abs(Math.abs(t.amount) - c.ref) <= 1);
      if (c) c.items.push(t);
      else clusters.push({ ref: Math.abs(t.amount), items: [t] });
    }
    for (const c of clusters) {
      if (c.items.length < 3) continue;
      const byDate = [...c.items].sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const gaps = [];
      for (let i = 1; i < byDate.length; i++) gaps.push(Math.round((Date.parse(byDate[i].date) - Date.parse(byDate[i - 1].date)) / DAY));
      if (gaps.length < 2) continue;
      const fam = gapFamily(gaps[0]);
      if (fam && gaps.every(g => gapFamily(g) === fam)) byDate.forEach(t => ids.add(t.id));
    }
  }
  return ids;
}

// Marca come Ricorrente i movimenti rilevati da detectRecurringIds.
// Non smarca mai nulla e non tocca i movimenti il cui interruttore
// Ricorrente e' stato impostato a mano (recManual): la scelta manuale
// vince sempre, in entrambi i sensi.
export function applyRecurringDetection(txs) {
  const ids = detectRecurringIds(txs);
  let marked = 0;
  const tx = (txs || []).map(t => {
    if (t && ids.has(t.id) && !t.recManual && !t.isRecurring) { marked++; return { ...t, isRecurring: true }; }
    return t;
  });
  return { tx, marked };
}

/* ---------- v0.19: abbonamenti, previsione fine mese, medie categoria ---------- */

function parseDay(s) { const t = Date.parse(String(s || "").slice(0, 10) + "T12:00:00"); return Number.isNaN(t) ? null : t; }
function fmtDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
function medianNum(list) { if (!list.length) return 0; const a = [...list].sort((x, y) => x - y); const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
function todayStr(today) { if (!today) return new Date().toISOString().slice(0, 10); if (today instanceof Date) return today.toISOString().slice(0, 10); return String(today).slice(0, 10); }

// Vista abbonamenti (pura): aggrega i movimenti marcati ricorrenti per
// esercente e le ricorrenti-entita attive non gia rappresentate da quei
// movimenti. Importi delle uscite in valore assoluto nei totali; amount
// resta col segno del movimento/entita.
export function subscriptions(txs, recurrents, today) {
  const now = todayStr(today), DAY = 86400000;
  const groups = new Map();
  for (const t of txs || []) {
    if (!t || !t.isRecurring || isExcluded(t)) continue;
    const k = merchantKey(t); if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const items = [];
  for (const [k, list] of groups) {
    const byDate = [...list].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const last = byDate[byDate.length - 1];
    const gaps = [];
    for (let i = 1; i < byDate.length; i++) { const d = Math.round((parseDay(byDate[i].date) - parseDay(byDate[i - 1].date)) / DAY); if (d > 0) gaps.push(d); }
    const medGap = gaps.length ? medianNum(gaps) : 30;
    const fam = gaps.length ? gapFamily(Math.round(medGap)) : "";
    const cadence = fam === "W" ? "settimanale" : fam === "M" ? "mensile" : (medGap <= 10 ? "settimanale" : "mensile");
    const intervalDays = cadence === "settimanale" ? (medGap >= 13 ? 14 : 7) : Math.max(28, Math.min(31, Math.round(medGap) || 30));
    const amount = Number(last.amount) || 0;
    const lastMs = parseDay(last.date);
    const nextDate = lastMs === null ? now : fmtDay(lastMs + intervalDays * DAY);
    const monthlyEquivalent = cadence === "settimanale" ? Math.abs(amount) * 52 / 12 : Math.abs(amount);
    items.push({ key: k, name: last.name || last.description || k, nome: last.name || last.description || k, category: last.category || "", categoria: last.category || "", amount, importo: amount, cadence, cadenza: cadence, intervalDays, lastDate: last.date, ultimoAddebito: last.date, nextDate, prossimoRinnovo: nextDate, monthlyEquivalent, equivalenteMensile: monthlyEquivalent, count: byDate.length });
  }
  const represented = new Set(items.map(x => x.key));
  for (const r of recurrents || []) {
    if (!r || r.attiva === false) continue;
    const amt = Number(r.amount) || 0; if (amt >= 0) continue;
    const k = merchantKey(r.nome || ""); if (k && represented.has(k)) continue;
    // Una-tantum (v0.21): compare solo nel mese della sua data (anche se
    // gia scaduta e non pagata in quel mese), mai nei mesi successivi.
    if (recurrentCadence(r) === 'once') {
      const d = String(r.date || '');
      if (!d || d.slice(0, 7) !== now.slice(0, 7)) continue;
      items.push({ key: k, name: r.nome || "Ricorrente", nome: r.nome || "Ricorrente", category: r.categoria || "", categoria: r.categoria || "", amount: amt, importo: amt, cadence: "una-tantum", cadenza: "una-tantum", intervalDays: 0, lastDate: null, ultimoAddebito: null, nextDate: d, prossimoRinnovo: d, monthlyEquivalent: Math.abs(amt), equivalenteMensile: Math.abs(amt), count: 0, fromRecurrent: true, once: true });
      if (k) represented.add(k);
      continue;
    }
    const y = +now.slice(0, 4), mo = +now.slice(5, 7);
    const dim = new Date(y, mo, 0).getDate();
    const day = Math.min(Math.max(1, Number(r.giorno) || 1), dim);
    let cand = now.slice(0, 8) + String(day).padStart(2, "0");
    if (cand < now) { const nm = shiftMonth(now.slice(0, 7), 1); const ndim = new Date(+nm.slice(0, 4), +nm.slice(5), 0).getDate(); cand = nm + "-" + String(Math.min(day, ndim)).padStart(2, "0"); }
    items.push({ key: k, name: r.nome || "Ricorrente", nome: r.nome || "Ricorrente", category: r.categoria || "", categoria: r.categoria || "", amount: amt, importo: amt, cadence: "mensile", cadenza: "mensile", intervalDays: 30, lastDate: null, ultimoAddebito: null, nextDate: cand, prossimoRinnovo: cand, monthlyEquivalent: Math.abs(amt), equivalenteMensile: Math.abs(amt), count: 0, fromRecurrent: true });
    if (k) represented.add(k);
  }
  items.sort((a, b) => String(a.nextDate).localeCompare(String(b.nextDate)));
  const totalMonthly = items.filter(x => x.amount < 0).reduce((s, x) => s + x.monthlyEquivalent, 0);
  return { items, totalMonthly, totaleMensile: totalMonthly, totalAnnual: totalMonthly * 12, totaleAnnuale: totalMonthly * 12 };
}

// Medie mensili nette per categoria sugli ultimi months mesi (incluso
// refMonth): uscite meno rimborsi della stessa categoria, diviso months.
export function categoryAverages(txs, refMonth, months = 6, overrides = {}, startDay = 1) {
  const n = Math.max(1, Number(months) || 6), out = {};
  const win = new Set(); for (let i = 0; i < n; i++) win.add(shiftMonth(refMonth, -i));
  for (const t of txs || []) {
    if (!t || isExcluded(t) || !win.has(periodOf(t.date, startDay))) continue;
    const a = Number(t.amount) || 0, c = t.category || "Altro";
    if (a < 0) out[c] = (out[c] || 0) - a;
    else if (a > 0 && isRefund(t, overrides)) out[c] = (out[c] || 0) - a;
  }
  for (const c of Object.keys(out)) out[c] = out[c] / n;
  return out;
}

// Previsione fine periodo (pura): saldo attuale + ricorrenti residue
// attese del periodo - spesa variabile proiettata sui giorni restanti.
// Con startDay 1 il periodo è il mese solare (comportamento storico,
// identico); con startDay = CYCLE_START_DAY (v0.22) l'orizzonte è la
// fine del ciclo stipendio: il giorno prima del prossimo stipendio.
export function forecastMonthEnd(txs, recurrents, today, accounts, overrides = {}, startDay = 1, pct = {}) {
  const now = todayStr(today), month = periodOf(now, startDay);
  const range = cycleRange(month, startDay);
  const DAY = 86400000;
  const daysElapsed = Math.max(1, Math.round((parseDay(now) - parseDay(range.start)) / DAY) + 1);
  const daysRemaining = Math.max(0, Math.round((parseDay(range.end) - parseDay(now)) / DAY));
  const balance = Array.isArray(accounts) && accounts.length ? totalBalance(accounts, txs) : (txs || []).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  let expectedIncome = 0, expectedOut = 0;
  const subs = subscriptions(txs, [], now);
  for (const it of subs.items) {
    if (it.nextDate && it.nextDate > now && it.nextDate <= range.end) { if (it.amount > 0) expectedIncome += it.amount; else expectedOut += Math.abs(it.amount); }
  }
  const represented = new Set(subs.items.map(x => x.key));
  for (const r of recurrents || []) {
    if (!r || r.attiva === false) continue;
    const k = merchantKey(r.nome || ""); if (k && represented.has(k)) continue;
    const st = recurringStatus(r, txs, month, startDay);
    if (st.applicable === false) continue;
    if (!st.paid) {
      let exp = st.expectedDate;
      // Nel ciclo, una ricorrente mensile con giorno prima dell'inizio
      // ciclo cade stavolta nel mese solare successivo (es. giorno 5 con
      // ciclo dal 10: il 5 del mese dopo, dentro lo stesso ciclo): porta
      // la data attesa dentro la finestra. Con startDay 1 non cambia
      // nulla (la data attesa è già nel mese).
      if (startDay > 1 && recurrentCadence(r) !== 'once' && exp && exp < range.start) {
        let guard = 0;
        while (exp < range.start && guard++ < 3) {
          const nm = shiftMonth(exp.slice(0, 7), 1);
          const nd = new Date(+nm.slice(0, 4), +nm.slice(5), 0).getDate();
          exp = nm + "-" + String(Math.min(+exp.slice(8, 10), nd)).padStart(2, "0");
        }
      }
      if (startDay > 1 && exp && exp > range.end) continue;
      const a = Number(r.amount) || 0; if (a > 0) expectedIncome += a; else expectedOut += Math.abs(a);
    }
  }
  // Spesa variabile del periodo: uscite non ricorrenti meno i rimborsi
  // VERI, con lo stesso tetto per categoria di monthLabelTotals
  // (refundAllocations, v0.27): un accredito scala la spesa solo fino
  // alla spesa della sua categoria nel periodo. Senza tetto, un
  // accredito grosso con etichetta (es. lo stipendio finito in una
  // categoria di spesa da una regola appresa) contava come rimborso
  // integrale e azzerava la media giornaliera: spesa proiettata 0 e
  // «saldo previsto» uguale al saldo attuale (bug 21/12/2026).
  const variableOf = (list, m) => {
    const allocs = refundAllocations(txs, m, overrides, startDay);
    return list.reduce((s, t) => { if (!t || isExcluded(t) || t.isRecurring) return s; const a = Number(t.amount) || 0; if (a < 0) return s - a; if (a > 0) return s - (allocs.get(t) || 0); return s; }, 0);
  };
  const curList = (txs || []).filter(t => t && periodOf(t.date, startDay) === month && t.date <= now);
  const curVarCount = curList.filter(t => !isExcluded(t) && !t.isRecurring && (Number(t.amount) || 0) < 0).length;
  let dailyAvg = daysElapsed > 0 ? Math.max(0, variableOf(curList, month)) / daysElapsed : 0;
  if (daysElapsed < 7 || curVarCount < 3) {
    let tot = 0, days = 0;
    for (let i = 1; i <= 3; i++) { const m = shiftMonth(month, -i); const ml = (txs || []).filter(t => t && periodOf(t.date, startDay) === m); tot += Math.max(0, variableOf(ml, m)); const r = cycleRange(m, startDay); days += Math.round((parseDay(r.end) - parseDay(r.start)) / DAY) + 1; }
    if (days > 0 && tot > 0) dailyAvg = tot / days;
  }
  const projectedVariable = dailyAvg * daysRemaining;
  const availableAfterFixed = balance + expectedIncome - expectedOut;
  const forecast = availableAfterFixed - projectedVariable;
  // Netto del ciclo (somma con segno dei movimenti del periodo,
  // trasferimenti esclusi): resta esposto per compatibilità e per le
  // statistiche, ma NON è più il «puoi spendere ancora».
  let cycleNet = 0;
  for (const t of txs || []) {
    if (!t || isExcluded(t) || periodOf(t.date, startDay) !== month) continue;
    cycleNet += Number(t.amount) || 0;
  }
  // "Puoi spendere ancora" (aggiornamento 28/12/2026; sostituisce la
  // definizione v0.28.2 che sommava i restanti Nec+Des): conta solo
  // il restante del budget Desideri del ciclo, dagli stessi totali
  // della card Necessità & Desideri (monthLabelTotals + splitTargets
  // con le percentuali dell'utente; il budget Desideri include le vendite
  // del ciclo al 100%); un Desideri sforato (residuo
  // negativo) contribuisce 0, mai un valore negativo — stessa
  // convenzione di prima. La previsione fine ciclo qui sopra resta
  // il suo calcolo separato.
  const ndTotals = monthLabelTotals(txs, month, overrides, startDay);
  const ndTargets = splitTargets(ndTotals.income, pct, ndTotals.sales);
  const ndEnv = savingsEnvelope(ndTotals, ndTargets);
  const safeToSpend = Math.max(0, ndEnv.desRemaining);
  const dailyQuota = daysRemaining > 0 ? safeToSpend / daysRemaining : safeToSpend;
  return { month, cycleStart: range.start, cycleEnd: range.end, balance, saldo: balance, expectedIncome, entrateAttese: expectedIncome, expectedOut, usciteAttese: expectedOut, projectedVariable, spesaProiettata: projectedVariable, dailyAvg, mediaGiornaliera: dailyAvg, forecast, saldoPrevisto: forecast, cycleNet, nettoCiclo: cycleNet, safeToSpend, dailyQuota, quotaGiornaliera: dailyQuota, daysRemaining, giorniRestanti: daysRemaining };
}


/* ---------- v0.20: avvisi automatici, blocco, filtri salvati ---------- */

// Avvisi automatici (puri, nessuna configurazione, soglie fisse):
// (a) rinnovo abbonamento entro 7 giorni da subscriptions();
// (b) uscita insolita: singola uscita negli ultimi 30 giorni superiore al
//     doppio della media mensile della sua categoria (categoryAverages)
//     E superiore a 50 euro;
// (c) movimento grande: singola uscita >= 500 euro negli ultimi 30 giorni
//     non ricorrente. Un movimento genera al piu' un avviso: il tipo
//     "grande" ha precedenza su "insolito" (niente doppioni sulla stessa
//     riga). Gli avvisi budget NON sono duplicati qui: restano in plan().
export function smartAlerts(txs, recurrents = [], budgets = [], today, overrides = {}, startDay = 1) {
  if (typeof budgets === 'string' || budgets instanceof Date) { today = budgets; budgets = []; }
  const now = todayStr(today);
  const nowMs = parseDay(now);
  if (nowMs === null) return [];
  const DAY = 86400000;
  const alerts = [];
  const subs = subscriptions(txs, recurrents, now);
  for (const it of subs.items || []) {
    if (!it || !it.nextDate) continue;
    const amt = Number(it.amount) || 0;
    if (amt >= 0) continue;
    const ms = parseDay(it.nextDate);
    if (ms === null) continue;
    const diff = Math.round((ms - nowMs) / DAY);
    if (diff < 0 || diff > 7) continue;
    alerts.push({ type: 'renewal', name: it.name || it.nome || '', amount: amt, date: it.nextDate, nextDate: it.nextDate, days: diff, category: it.category || it.categoria || '' });
  }
  const avgs = categoryAverages(txs, now.slice(0, 7), 6, overrides, startDay);
  for (const t of txs || []) {
    if (!t || isExcluded(t)) continue;
    const a = Number(t.amount) || 0;
    if (a >= 0) continue;
    const ms = parseDay(t.date);
    if (ms === null) continue;
    const diff = (nowMs - ms) / DAY;
    if (diff < 0 || diff >= 30) continue;
    const amt = Math.abs(a);
    const name = t.name || t.description || '';
    if (amt >= 500) {
      if (!t.isRecurring) alerts.push({ type: 'large', id: t.id, name, amount: a, date: t.date, category: t.category || '' });
    } else {
      const avg = Number(avgs[t.category || 'Altro']) || 0;
      if (avg > 0 && amt > 2 * avg && amt > 50) {
        alerts.push({ type: 'unusual', id: t.id, name, amount: a, date: t.date, category: t.category || '', average: avg });
      }
    }
  }
  const order = { renewal: 0, large: 1, unusual: 2 };
  alerts.sort((x, y) => (order[x.type] - order[y.type]) || String(x.date).localeCompare(String(y.date)));
  return alerts;
}

// Chiave stabile di un avviso automatico (v0.28.10): usata per ricordare
// gli avvisi chiusi dall'utente. Per 'large'/'unusual' lega tipo e id
// del movimento; per 'renewal' lega nome e data del rinnovo, così il
// rinnovo del mese successivo (nextDate diversa) torna visibile.
export function alertKey(a) {
  if (!a) return '';
  if (a.type === 'renewal') return `renewal:${a.name || ''}|${a.nextDate || a.date || ''}`;
  return `${a.type || ''}:${a.id ?? ''}`;
}

// Filtra gli avvisi rimuovendo quelli la cui alertKey è nell'elenco
// delle chiavi chiuse (funzione pura).
export function dismissAlerts(alerts, dismissedKeys) {
  const dismissed = dismissedKeys instanceof Set
    ? dismissedKeys
    : new Set(Array.isArray(dismissedKeys) ? dismissedKeys : []);
  if (!dismissed.size) return [...(alerts || [])];
  return (alerts || []).filter(a => !dismissed.has(alertKey(a)));
}

// Categorizzazione in blocco (pura): applica la categoria SOLO ai movimenti
// con id in ids, marcandoli catManual. Non crea regole di apprendimento e
// non tocca nessun altro movimento (gli altri restano gli stessi oggetti).
export function bulkSetCategory(txs, ids, category) {
  const set = new Set(ids || []);
  if (!category || !set.size) return [...(txs || [])];
  return (txs || []).map(t => (t && set.has(t.id)) ? { ...t, category, catManual: true } : t);
}

// Segna come visti in blocco (pura): solo gli id selezionati.
export function bulkMarkSeen(txs, ids) {
  const set = new Set(ids || []);
  if (!set.size) return [...(txs || [])];
  return (txs || []).map(t => (t && set.has(t.id)) ? { ...t, seen: true } : t);
}

// Serializzazione dei parametri filtro di filterTx(): oggetto piatto e
// stabile, pronto per localStorage (JSON) e per il round-trip.
export function serializeFilter(f = {}) {
  return {
    q: String(f.q || ''),
    type: f.type || 'all',
    category: String(f.category || ''),
    tag: String(f.tag || ''),
    accountId: String(f.accountId || ''),
    starred: Boolean(f.starred),
    unseen: Boolean(f.unseen),
  };
}

// Inverso di serializeFilter(): accetta l'oggetto o la sua stringa JSON e
// restituisce parametri validi per filterTx(). Input sporco -> filtro vuoto.
export function deserializeFilter(raw = {}) {
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
    return serializeFilter(o);
  } catch { return serializeFilter({}); }
}
export const serializeFilterParams = serializeFilter;
export const parseSavedFilter = deserializeFilter;

// Normalizza l'elenco dei filtri salvati letto da localStorage:
// tiene solo voci con nome e parametri filtro validi.
export function normalizeSavedFilters(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(x => x && typeof x.name === 'string' && x.name.trim())
    .map(x => ({ id: String(x.id || x.name), name: x.name.trim(), filter: deserializeFilter(x.filter || x.params || x) }));
}

// Macro-sezione N&D di una categoria per la UI (Dettaglio e selettore categorie).
// Riusa direttamente labelForCategory + migrateLabelOverrides + LABEL_NAMES senza
// duplicare la mappa CATEGORY_LABELS né alterare la logica N&D esistente.
export function catSection(category, overrides = {}) {
  const c = String(category || '').trim();
  if (!c || c === 'uncategorized') return { key: null, label: 'Da assegnare' };
  const key = labelForCategory(c, migrateLabelOverrides(overrides));
  if (key && LABEL_NAMES[key]) return { key, label: LABEL_NAMES[key] };
  if (CATEGORIES[c]?.group === 'Entrate') return { key: 'entrate', label: 'Entrate' };
  return { key: null, label: 'Da assegnare' };
}

// Gate schermata di blocco connessione al Mac: attivo SOLO su host Tailscale (*.ts.net).
// Su github.io, localhost, 127.0.0.1 o qualsiasi altro host non si attiva mai.
export function shouldEnableHealthGate(hostname) {
  const h = String(hostname || '').trim().toLowerCase();
  return h.endsWith('.ts.net') && h.length > '.ts.net'.length;
}

// Famiglia della ricevuta email abbinabile a un movimento.
export function receiptSourceFor(t) {
  const text = `${t?.name || ''} ${t?.description || ''}`.toLowerCase();
  if (/amazon|amzn/.test(text)) return 'amazon';
  if (/paypal/.test(text)) return 'paypal';
  if (/ebay/.test(text)) return 'ebay';
  if (/vinted/.test(text)) return 'vinted';
  return null;
}

// Abbinamento movimento <-> ricevuta email (v0.28.25): stessa famiglia,
// stesso importo assoluto; finestra date ±2 giorni = esatto, fino a
// ±6 giorni o candidati multipli = probabile. Per i pagamenti eBay il
// payoutId presente nella descrizione bancaria dà un match esatto
// indipendente dalla data. A parità di distanza, per Amazon vince la
// spedizione (è lei che genera l'addebito) sull'ordine.
export function matchReceipt(t, entries = []) {
  if (!t || !Array.isArray(entries) || !entries.length) return null;
  const src = receiptSourceFor(t);
  if (!src) return null;
  const text = `${t.name || ''} ${t.description || ''}`;
  for (const e of entries) {
    if (e && e.source === 'ebay' && e.payoutId && text.includes(e.payoutId)) {
      return { entry: e, confidence: 'esatto' };
    }
  }
  const amt = Math.abs(Number(t.amount) || 0);
  const dayMs = parseDay(t.date);
  if (dayMs === null) return null;
  const DAY = 86400000;
  const cands = entries
    .filter(e => e && e.source === src && Math.abs((Number(e.amount) || 0) - amt) < 0.005)
    .map(e => {
      const ed = parseDay(e.date);
      return { e, diff: ed === null ? Infinity : Math.abs((ed - dayMs) / DAY) };
    })
    .filter(x => Number.isFinite(x.diff) && x.diff <= 6)
    .sort((a, b) => (a.diff - b.diff) || ((a.e.kind === 'shipment' ? 0 : 1) - (b.e.kind === 'shipment' ? 0 : 1)));
  if (!cands.length) return null;
  const ambiguous = cands.length > 1 && cands[1].diff <= 2;
  return { entry: cands[0].e, confidence: cands[0].diff <= 2 && !ambiguous ? 'esatto' : 'probabile' };
}

// Ordinamento movimenti per le liste (Dashboard e drill-down):
// - data decrescente (giorno più recente in cima);
// - a parità di data: se entrambi i movimenti hanno un identificativo
//   bancario interamente numerico (t.bankId, salvato dal sync Open
//   Banking anche quando t.id è un UUID, oppure t.id se numerico
//   direttamente), ordine numerico decrescente via BigInt (id più grande
//   = registrato dopo = più recente prima); se pari, 0;
// - in tutti gli altri casi (movimenti manuali UUID o confronti misti):
//   0, così il sort stabile del motore JS preserva l'ordine della fonte.
export function cmpTxRecentFirst(a, b) {
  const da = String(a?.date || ''), db = String(b?.date || '');
  if (da !== db) return db.localeCompare(da);
  const numId = t => {
    const bid = String(t?.bankId ?? '');
    if (/^\d+$/.test(bid)) return bid;
    const id = String(t?.id ?? '');
    return /^\d+$/.test(id) ? id : '';
  };
  const na = numId(a), nb = numId(b);
  if (na && nb) {
    const ba = BigInt(na), bb = BigInt(nb);
    return bb > ba ? 1 : bb < ba ? -1 : 0;
  }
  return 0;
}
