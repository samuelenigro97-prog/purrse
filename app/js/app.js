import { parseFile } from './parse.js';
import { categorize, merchantKey, CATEGORIES, CATEGORY_LABELS, LABEL_NAMES, labelForCategory, migrateCategoryName } from './categorize.js';
import { classifyWithGemini } from './ai.js';
import { icon, badge } from './icons.js';
import {
  isTransfer, isExcluded, isRefund, sectionMovements, normalizeTx, formatListAmount, dayTotal,
  periodOf, filterTx, splitTx, budgetStatus, trendSeries, compareMonths,
  leftAfterFixed, toCSV, parseTags, ACCOUNT_TYPES, ensureAccounts,
  accountBalance, totalBalance, ensureBankAccount, mapBankTx,
  mergeBankTransactions, shouldAutoSyncBank, monthLabelTotals, splitTargets,
  labelSavingsRate, savingsEnvelope, ndBarMetrics, spendBarTone, savingsGoalSteps, numUp,
  migrateLabelOverrides, migrateContantiLabelOverride,
  budgetSpent, recurringStatus, mascotMood,
  similarMerchantTxs, applySimilarCategorySelection, applyLearnedRules, migratePaypalRegali20261224, migrateGoogleAiProTempoLibero20261228, applyRecurringDetection,
  subscriptions, forecastMonthEnd, categoryAverages,
  CYCLE_START_DAY, cycleRange, cycleBudget, budgetShare, cumulativeCycleSeries,
  smartAlerts, alertKey, dismissAlerts, bulkSetCategory, bulkMarkSeen, serializeFilter, deserializeFilter,
  makeTransferPair, removeTxWithPeer, transferPeerOf,
  goalProgress, applyGoalContribution, normalizeRecurrent,
  catSection, shouldEnableHealthGate, matchReceipt, cmpTxRecentFirst,
} from './logic.js';

// URL del backend banca (vedi cartella backend/ nel repo): vuoto = percorso
// /bank sullo stesso dominio dell’app, la configurazione consigliata (app e
// backend dietro lo stesso reverse proxy). Si imposta da Account > Banca e
// resta salvato solo in locale (localStorage.bankUrl).
function bankBase() {
  const u = (store.bankUrl || '').trim().replace(/\/+$/, '');
  return u || '/bank';
}
// Token di accesso al backend: MAI nel codice. Ordine di lettura: costante
// locale (vuota), impostazione salvata in locale, file app/bank-token.json
// opzionale (non versionato, comodo in deploy locale).
const BANK_TOKEN = '';

const load = (k, d) => JSON.parse(localStorage.getItem(k) || d);
const normBudgets = b => Object.fromEntries(Object.entries(b || {}).map(([k, v]) => [k, typeof v === 'number' ? { limit: v, alert: 80 } : { limit: v.limit || 0, alert: v.alert || 80 }]));
const store = {
  get tx() { return load('tx', '[]'); }, set tx(v) { localStorage.setItem('tx', JSON.stringify(v)); },
  get learned() { return load('learned', '{}'); }, set learned(v) { localStorage.setItem('learned', JSON.stringify(v)); },
  get budgets() { return normBudgets(load('budgets', '{}')); }, set budgets(v) { localStorage.setItem('budgets', JSON.stringify(v)); },
  get budgetPlans() { return load('budgetPlans', '[]'); }, set budgetPlans(v) { localStorage.setItem('budgetPlans', JSON.stringify(v)); },
  get savedFilters() { return load('savedFilters', '[]'); }, set savedFilters(v) { localStorage.setItem('savedFilters', JSON.stringify(v)); },
  get dismissedAlerts() { return load('dismissedAlerts', '[]'); }, set dismissedAlerts(v) { localStorage.setItem('dismissedAlerts', JSON.stringify(v)); },
  get recurrents() { return load('recurrents', '[]'); }, set recurrents(v) { localStorage.setItem('recurrents', JSON.stringify(v)); },
  get goals() { return load('goals', '[]'); }, set goals(v) { localStorage.setItem('goals', JSON.stringify(v)); },
  get customCats() { return load('customCats', '{}'); }, set customCats(v) { localStorage.setItem('customCats', JSON.stringify(v)); },
  get settings() { return load('settings', '{"startDay":1}'); }, set settings(v) { localStorage.setItem('settings', JSON.stringify(v)); },
  get assets() { return load('assets', '[]'); }, set assets(v) { localStorage.setItem('assets', JSON.stringify(v)); },
  get accounts() { return load('accounts', '[]'); }, set accounts(v) { localStorage.setItem('accounts', JSON.stringify(v)); },
  get rules() { return load('rules', '[]'); }, set rules(v) { localStorage.setItem('rules', JSON.stringify(v)); },
  get receipts() { return load('receipts', '[]'); }, set receipts(v) { localStorage.setItem('receipts', JSON.stringify(v)); },
  get aiKey() { return localStorage.getItem('aiKey') || ''; }, set aiKey(v) { v ? localStorage.setItem('aiKey', v) : localStorage.removeItem('aiKey'); },
  get aiAuto() { return localStorage.getItem('aiAuto') !== '0'; }, set aiAuto(v) { localStorage.setItem('aiAuto', v ? '1' : '0'); },
  get bankToken() { return localStorage.getItem('bankToken') || ''; }, set bankToken(v) { v ? localStorage.setItem('bankToken', v) : localStorage.removeItem('bankToken'); },
  get bankUrl() { return localStorage.getItem('bankUrl') || ''; }, set bankUrl(v) { v ? localStorage.setItem('bankUrl', v) : localStorage.removeItem('bankUrl'); },
  get lastBankSync() { return localStorage.getItem('lastBankSync') || ''; }, set lastBankSync(v) { v ? localStorage.setItem('lastBankSync', v) : localStorage.removeItem('lastBankSync'); },
  get bankMigrated() { return localStorage.getItem('bankMigrated') === '1'; }, set bankMigrated(v) { v ? localStorage.setItem('bankMigrated', '1') : localStorage.removeItem('bankMigrated'); },
  get fixPaypalRegali20261224() { return localStorage.getItem('fixPaypalRegali20261224') === '1'; }, set fixPaypalRegali20261224(v) { v ? localStorage.setItem('fixPaypalRegali20261224', '1') : localStorage.removeItem('fixPaypalRegali20261224'); },
  get fixGoogleAiPro20261228() { return localStorage.getItem('fixGoogleAiPro20261228') === '1'; }, set fixGoogleAiPro20261228(v) { v ? localStorage.setItem('fixGoogleAiPro20261228', '1') : localStorage.removeItem('fixGoogleAiPro20261228'); },
};
// Dati demo (solo copia pubblica Purrse): alla primissima apertura, quando
// lo storage dei movimenti non e' mai stato scritto, l'app si popola di un
// set di movimenti SIMULATI e del tutto generici — date calcolate sul ciclo
// stipendio corrente (inizio il giorno 10) e sui due cicli precedenti — cosi'
// la vetrina mostra Dashboard, saldo, «Puoi spendere ancora» e grafici in
// funzione. Se il visitatore ha gia' dati suoi, o li ha cancellati tutti
// (la chiave 'tx' esiste e vale '[]'), il seed NON scatta e non tocca nulla.
if (localStorage.getItem('tx') === null) {
  const pad2 = n => String(n).padStart(2, '0');
  const fmtD = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const nowD = new Date(); nowD.setHours(12, 0, 0, 0);
  const todayStr = fmtD(nowD);
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const addMonths = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };
  // Inizio del ciclo corrente: il giorno 10 piu' recente (oggi incluso).
  let cycStart = new Date(nowD.getFullYear(), nowD.getMonth(), CYCLE_START_DAY);
  if (nowD.getDate() < CYCLE_START_DAY) cycStart = addMonths(cycStart, -1);
  const demoTx = [];
  const pushDemo = (date, name, amount, category, opts = {}) => {
    if (date > todayStr) return; // mai movimenti futuri
    const id = crypto.randomUUID();
    demoTx.push(normalizeTx({
      id, key: 'demo-' + id, date, amount, name,
      description: opts.desc || name, category,
      accountId: opts.accountId || 'default', currency: 'EUR',
      tags: [], note: '', starred: false,
      isRecurring: Boolean(opts.recurring),
      excludeFromStats: false, catManual: false,
      recManual: Boolean(opts.recurring), seen: true,
      ...(opts.extra || {}),
    }));
  };
  // Tre cicli: i due precedenti (storia per grafici e confronti) e il corrente.
  for (let k = 2; k >= 0; k--) {
    const cs = addMonths(cycStart, -k); // inizio ciclo (giorno 10)
    const D = n => fmtD(addDays(cs, n));
    const dayOf = dom => fmtD(new Date(cs.getFullYear(), cs.getMonth(), dom)); // giorno del mese del periodo
    const nextDayOf = dom => fmtD(new Date(cs.getFullYear(), cs.getMonth() + 1, dom)); // giorno del mese dopo (stesso ciclo)
    const v = k === 2 ? 0 : k === 1 ? 1 : 2; // indice variazioni importi
    pushDemo(D(0), 'Stipendio Azienda', 1650, 'Stipendio', { desc: 'Stipendio mensile — Azienda', recurring: true });
    pushDemo(D(1), 'Affitto mensile', -750, 'Casa', { desc: 'Canone di locazione mensile', recurring: true });
    pushDemo(D(1), 'Abbonamento mezzi pubblici', -39, 'Trasporti', { recurring: true });
    pushDemo(D(2), 'Supermercato', [-84.30, -78.60, -86.40][v], 'Alimentari e supermercati', { desc: 'Spesa settimanale' });
    pushDemo(D(3), 'Rifornimento carburante', [-48.50, -55.20, -52.00][v], 'Trasporti');
    pushDemo(D(4), 'Bar e colazioni', [-6.20, -8.10, -6.80][v], 'Ristoranti e bar');
    pushDemo(D(5), 'Supermercato', [-57.25, -61.90, -54.17][v], 'Alimentari e supermercati', { desc: 'Spesa settimanale' });
    pushDemo(D(6), 'Cena in pizzeria', [-38.00, -45.50, -42.50][v], 'Ristoranti e bar');
    pushDemo(dayOf(15), 'Musica Premium', -10.99, 'Tempo libero', { recurring: true });
    pushDemo(dayOf(27), 'Fibra Internet Casa', -24.99, 'Bollette e utenze', { recurring: true });
    pushDemo(dayOf(28), 'Offerta Mobile', -14.99, 'Bollette e utenze', { recurring: true });
    pushDemo(nextDayOf(1), 'Palestra FitClub', -29.99, 'Tempo libero', { recurring: true });
    pushDemo(nextDayOf(2), 'Abbonamento Streaming', -12.99, 'Tempo libero', { recurring: true });
    if (k === 2) {
      pushDemo(D(6), 'Bolletta energia elettrica', -71.20, 'Bollette e utenze');
      pushDemo(D(9), 'Abbigliamento', -64.99, 'Shopping');
      pushDemo(D(12), 'Weekend fuori città', -189.00, 'Viaggi', { desc: 'Due notti fuori città' });
    }
    if (k === 1) {
      pushDemo(D(7), 'Scarpe da corsa', -39.99, 'Shopping');
      pushDemo(D(13), 'Rimborso spese anticipate', 120, 'Altre entrate');
      const tid = crypto.randomUUID(), outId = crypto.randomUUID(), inId = crypto.randomUUID();
      pushDemo(D(14), 'Accantonamento risparmio', -200, 'Contanti e servizi bancari', { extra: { type: 'transfer', transferId: tid, transferPeer: inId, id: outId, key: 'demo-' + outId } });
      pushDemo(D(14), 'Accantonamento risparmio', 200, 'Contanti e servizi bancari', { accountId: 'risparmio', extra: { type: 'transfer', transferId: tid, transferPeer: outId, id: inId, key: 'demo-' + inId } });
    }
    if (k === 0) {
      pushDemo(D(5), 'Regalo di compleanno', -59.99, 'Shopping');
      pushDemo(D(6), 'Bolletta energia elettrica', -68.35, 'Bollette e utenze');
      pushDemo(D(7), 'Farmacia', -23.60, 'Salute e benessere');
      pushDemo(D(8), 'Supermercato', -92.63, 'Alimentari e supermercati', { desc: 'Spesa settimanale' });
      pushDemo(D(8), 'Cashback carta', 12.50, 'Altre entrate');
      pushDemo(D(9), 'Amazon', -49.80, 'Shopping', { desc: 'AMZN Mktp IT — ordine demo' });
    }
  }
  demoTx.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  store.accounts = [
    { id: 'default', name: 'Conto principale', type: 'bank', initialBalance: 0, currency: 'EUR' },
    { id: 'risparmio', name: 'Conto risparmio', type: 'savings', initialBalance: 1200, currency: 'EUR' },
  ];
  store.tx = demoTx;
  try {
    if (!store.receipts.length) {
      store.receipts = [{
        id: 'demo-receipt-1',
        source: 'amazon',
        kind: 'shipment',
        date: fmtD(addDays(cycStart, 9)),
        subject: 'Spedito: "Esempio dimostrativo"',
        amount: 49.80,
        items: ['Articolo dimostrativo A', 'Articolo dimostrativo B'],
        seller: 'Amazon.it',
        orderId: '000-0000000-0000000',
      }];
    }
  } catch {}
  store.recurrents = [
    { id: crypto.randomUUID(), nome: 'Affitto mensile', amount: -750, categoria: 'Casa', giorno: 11, cadence: 'monthly', accountId: 'default', attiva: true },
    { id: crypto.randomUUID(), nome: 'Fibra Internet Casa', amount: -24.99, categoria: 'Bollette e utenze', giorno: 27, cadence: 'monthly', accountId: 'default', attiva: true },
    { id: crypto.randomUUID(), nome: 'Offerta Mobile', amount: -14.99, categoria: 'Bollette e utenze', giorno: 28, cadence: 'monthly', accountId: 'default', attiva: true },
    { id: crypto.randomUUID(), nome: 'Musica Premium', amount: -10.99, categoria: 'Tempo libero', giorno: 15, cadence: 'monthly', accountId: 'default', attiva: true },
    { id: crypto.randomUUID(), nome: 'Palestra FitClub', amount: -29.99, categoria: 'Tempo libero', giorno: 1, cadence: 'monthly', accountId: 'default', attiva: true },
    { id: crypto.randomUUID(), nome: 'Abbonamento Streaming', amount: -12.99, categoria: 'Tempo libero', giorno: 2, cadence: 'monthly', accountId: 'default', attiva: true },
  ];
  const sDemo = store.settings;
  if (!sDemo.salaryPayer) store.settings = { ...sDemo, salaryPayer: 'Azienda' };
}
Object.assign(CATEGORIES, store.customCats);
// Migrazione PR 3: i vecchi budget per singola categoria diventano budget-entita'
if (localStorage.getItem('budgetPlans') === null) {
  store.budgetPlans = Object.entries(store.budgets).map(([c, v]) => ({ id: crypto.randomUUID(), nome: c, categorie: [c], limit: v.limit || 0, alert: v.alert || 80 }));
}
// Migrazione etichette (semplificazione Necessità & Desideri): gli override
// salvati col vecchio blocco "Obblighi" confluiscono in "Necessità".
{ const s = store.settings, mig = migrateLabelOverrides(s.labelOverrides || {}); if (JSON.stringify(mig) !== JSON.stringify(s.labelOverrides || {})) store.settings = { ...s, labelOverrides: mig }; }

// Migrazione categorie (v0.25): i vecchi nomi categoria di movimenti,
// regole apprese, regole utente, budget, piani budget, ricorrenti, filtri
// salvati e override etichette vengono rimappati sul nuovo set di
// categorie. Le categorie personalizzate (customCats) non si toccano.
// Gira una volta.
if (!store.settings.catSetV25) {
  const mapCat = migrateCategoryName;
  store.tx = store.tx.map(t => (t && mapCat(t.category) !== t.category) ? { ...t, category: mapCat(t.category) } : t);
  store.learned = Object.fromEntries(Object.entries(store.learned).map(([k, v]) => [k, mapCat(v)]));
  store.rules = store.rules.map(r => (r && mapCat(r.category) !== r.category) ? { ...r, category: mapCat(r.category) } : r);
  const mergedBudgets = {};
  for (const [c, v] of Object.entries(load('budgets', '{}'))) {
    const nc = mapCat(c), nv = typeof v === 'number' ? v : (v?.limit || 0);
    mergedBudgets[nc] = Math.max(mergedBudgets[nc] || 0, nv);
  }
  if (Object.keys(mergedBudgets).length) localStorage.setItem('budgets', JSON.stringify(mergedBudgets));
  store.budgetPlans = store.budgetPlans.map(b => b ? { ...b, nome: mapCat(b.nome), categorie: [...new Set((b.categorie || []).map(mapCat))] } : b);
  store.recurrents = store.recurrents.map(r => (r && mapCat(r.categoria) !== r.categoria) ? { ...r, categoria: mapCat(r.categoria) } : r);
  store.savedFilters = store.savedFilters.map(f => {
    if (!f) return f;
    try { const d = deserializeFilter(f.filter || f); if (d.category && mapCat(d.category) !== d.category) return { ...f, filter: { ...d, category: mapCat(d.category) } }; } catch { /* filtro illeggibile: intatto */ }
    return f;
  });
  const s = store.settings, ov = s.labelOverrides || {}, nov = {};
  for (const [c, v] of Object.entries(ov)) { const nc = mapCat(c); if (!(nc in nov)) nov[nc] = v; }
  store.settings = { ...s, labelOverrides: nov, catSetV25: 1 };
}

// Migrazione una tantum: «Contanti e servizi bancari» passa a Desideri;
// rimuove l'eventuale override salvato col vecchio default 'necessita'
// cosi' vale il nuovo default. Gira una sola volta, preservando future
// scelte manuali nell'editor.
if (!store.settings.labelContantiDesideriV2827) {
  const s = store.settings;
  store.settings = { ...s, labelOverrides: migrateContantiLabelOverride(s.labelOverrides || {}), labelContantiDesideriV2827: 1 };
}

// Migrazione automatica: ogni movimento appartiene sempre a un conto
{ const m = ensureAccounts(store.tx, store.accounts); if (m.changed) { store.accounts = m.accounts; store.tx = m.tx; } }

// Migrazione una tantum (24/12/2026): sposta in Shopping le uscite PayPal
// finite in Regali (tranne -128,00 EUR del 2026-12-22) e cancella le regole
// apprese PayPal->Regali e Unieuro->Regali prima di riapplicare le regole.
migratePaypalRegali20261224(store);
migrateGoogleAiProTempoLibero20261228(store);

// v0.16: a ogni caricamento le regole apprese si riapplicano ai movimenti
// non categorizzati a mano e gli abbonamenti vengono rilevati dallo
// storico. Le scelte manuali (catManual/recManual) vincono sempre.
{ const lr = applyLearnedRules(store.tx, store.learned); const rr = applyRecurringDetection(lr.tx); if (lr.changed || rr.marked) store.tx = rr.tx; }

// Ciclo stipendio fisso (v0.22): il "mese" di Purrse va dal giorno 10 al
// 9 del mese successivo, ancorato allo stipendio. Nessuna impostazione:
// la costante è CYCLE_START_DAY in logic.js e vale per tutte le schermate
// (Panoramica, Dashboard, Pianificazione, drill-down), così i totali
// ripartono insieme a ogni stipendio.
const startDay = () => CYCLE_START_DAY;
// Tema (restyle 0.15): 'auto' segue il sistema via prefers-color-scheme,
// 'light'/'dark' forzano la scelta con data-theme su <html> (CSS in style.css).
const themePref = () => store.settings.theme || 'auto';
const applyTheme = () => { const t = themePref(); if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; };
const $ = s => document.querySelector(s);
const num = (n, d = 2) => Math.abs(n).toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
const eur = (n, d = 2) => `${n < 0 ? '−' : ''}${num(n, d)}€`;
const sgn = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${num(n)}€`;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const cat = c => CATEGORIES[c] || CATEGORIES.Altro;
const fmtAmt = n => num(n, 2);
const toNum = s => parseFloat(String(s ?? '').trim().replace(/\./g, '').replace(',', '.'));
const fullDate = d => new Date(d + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = d => d && /^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : String(d || '');

// Mese iniziale: l'ultimo periodo con movimenti, oppure il periodo corrente
const latestPeriod = () => {
  const dates = store.tx.map(t => t.date).filter(Boolean).sort();
  return dates.length ? periodOf(dates[dates.length - 1], startDay()) : periodOf(new Date().toISOString().slice(0, 10), startDay());
};

// Dashboard ('dash') come schermata di apertura
const S = {
  tab: 'dash',
  month: latestPeriod(),
  q: '',
  fType: 'all',
  fCat: '',
  fTag: '',
  fStar: false,
  fUnseen: false,
  accountId: '',
  stack: [],
  draft: null,
  splitDraft: null,
  noteDraft: '',
  tagDraft: [],
  accDraft: null,
  bpDraft: null,
  recDraft: null,
  goalDraft: null,
  ndErr: '',
  selectMode: false,
  selectedIds: [],
  savingFilter: false,
  catConfirm: null,
  bank: { state: 'idle', linked: false, bank: '', linkedAt: '', lastFetch: '', txCount: null, syncing: false, msg: '', confirmMigrate: false },
};

const pushScreen = sc => { S.stack.push(sc); render(); scrollTo(0, 0); };
const popScreen = () => { S.stack.pop(); render(); };
const curScreen = () => S.stack[S.stack.length - 1] || null;

const accById = id => store.accounts.find(a => a.id === id) || store.accounts[0];
const accOptions = sel => store.accounts.map(a => `<option value="${esc(a.id)}"${a.id === sel ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
const catOptions = sel => Object.keys(CATEGORIES).map(c => `<option${c === sel ? ' selected' : ''}>${c}</option>`).join('');
const scopedTx = () => S.accountId ? store.tx.filter(t => t.accountId === S.accountId) : store.tx;
const inMonth = m => scopedTx().filter(t => periodOf(t.date, startDay()) === m);
const monthLabel = m => cap(new Date(m + '-15').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }));
const shiftM = (m, d) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1 + d, 15).toISOString().slice(0, 7); };

// Statistiche: trasferimenti interni e movimenti con excludeFromStats sono esclusi.
// Totali netti: i rimborsi (entrate con etichetta) non contano come entrate
// e scalano dal totale speso, come in monthLabelTotals.
const stats = m => {
  const all = inMonth(m), tx = all.filter(t => !isExcluded(t));
  const ov = labelOverrides();
  const refunds = tx.filter(t => isRefund(t, ov)).reduce((s, t) => s + t.amount, 0);
  const earned = tx.filter(t => t.amount > 0 && !isRefund(t, ov)).reduce((s, t) => s + t.amount, 0);
  const spent = tx.filter(t => t.amount < 0).reduce((s, t) => s - t.amount, 0) - refunds;
  return { tx, earned, spent, rate: earned > 0 ? (earned - spent) / earned : 0 };
};
// Totale netto per categoria: uscite meno i rimborsi della stessa categoria.
const spentBy = tx => {
  const by = {};
  tx.filter(t => !isExcluded(t)).forEach(t => {
    const a = Number(t.amount) || 0;
    if (a < 0) by[t.category] = (by[t.category] || 0) - a;
    else if (a > 0 && isRefund(t, labelOverrides())) by[t.category] = (by[t.category] || 0) - a;
  });
  return Object.entries(by).sort((a, b) => b[1] - a[1]);
};
const download = (name, text, type = 'text/plain') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

const nav = () => `<div>${[['dash', 'Dashboard', 'dash'], ['overview', 'Panoramica', 'ring'], ['plan', 'Pianificazione', 'plan'], ['account', 'Account', 'user']]
  .map(([k, l, i]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${icon(i, 24)}<span>${l}</span></button>`).join('')}</div>`;

const brandHead = title => `<div class="top"><h1>${title}</h1><span class="brandmark"><span class="bico"><img src="icons/purrse-mascot.webp" alt=""></span>purrse</span></div>`;

// Mascotte Purrse: la moneta d'oro con la zampa (icons/purrse-mascot.webp).
// L'umore del mese arriva da mascotMood in logic.js e cambia la classe sul
// contenitore: la CSS regola oscillazione e filtro in base all'umore.
const mascotImg = (mood = 'neutra', size = 64) =>
  `<span class="mascot mood-${mood}" role="img" aria-label="Mascotte Purrse"><img src="icons/purrse-mascot.webp" width="${size}" height="${size}" alt=""></span>`;

// Umore del mese per la mascotte: obiettivo di risparmio di Necessità &
// Desideri (ndData) + numero di budget in stato 'over' (budgetStatus).
const monthMood = nd => mascotMood({
  saved: nd.totals.saved,
  saveGoal: nd.targets.save,
  budgetsOver: store.budgetPlans.filter(b => budgetStatus(budgetSpent(b, scopedTx(), S.month, startDay()), b.limit, b.alert || 80).level === 'over').length,
});
const MOOD_TXT = { contenta: 'Alla grande!', neutra: 'In equilibrio', 'in-rosso': 'In riserva…' };

// Filtri globali in alto: barra unica titolo + conto + mese
const topChips = (title = '') => {
  const accName = S.accountId ? (accById(S.accountId)?.name || 'Conto') : 'Tutti i conti';
  return `<div class="topbar">
    <span class="tb-title">${esc(title)}</span>
    <button class="tb-acc" data-pickacc="1">${icon('wallet', 16)} <span>${esc(accName)}</span> <span class="tb-caret">▾</span></button>
    <span class="tb-month">
      <button class="tb-nav" data-m="-1" aria-label="Mese precedente">‹</button>
      <button class="tb-mname" data-pickmonth="1">${monthLabel(S.month)}</button>
      <button class="tb-nav" data-m="1" aria-label="Mese successivo">›</button>
    </span>
  </div>`;
};

function ring(segs, color) {
  const R = 44, C = 2 * Math.PI * R, tot = segs.reduce((s, x) => s + x[1], 0) || 1; let off = 0;
  const arcs = color ? `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${color}" stroke-width="10"/>` :
    segs.map(([c, v]) => { const len = v / tot * C, gap = segs.length > 1 ? 1.2 : 0, a = `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${cat(c).color}" stroke-width="10" stroke-dasharray="${Math.max(len - gap, .1)} ${C}" stroke-dashoffset="${-off}"/>`; off += len; return a; }).join('');
  return `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" fill="none" stroke="#8883" stroke-width="10" ${segs.length ? 'opacity="0"' : ''}/>${arcs}</svg>`;
}

/* ---------- Dashboard (schermata di apertura: card singole per movimento) ---------- */
const TYPE_LABELS = {
  all: 'Tipo',
  expense: 'Solo spese',
  income: 'Solo entrate',
  transfer: 'Trasferimenti',
  recurring: 'Ricorrenti',
  excluded: 'Esclusi stat.',
};

function txSubtitle(t) {
  const parts = [];
  if (isTransfer(t)) parts.push('Trasferimento interno');
  else if (t.excludeFromStats) parts.push(`${cat(t.category).sub} · Escluso`);
  else parts.push(cat(t.category).sub);
  if (t.isRecurring) parts.push('Ricorrente');
  if ((t.tags || []).length) parts.push(t.tags.map(x => '#' + x).join(' '));
  return parts.join(' · ');
}

// Hero conto (v0.26): carta gradiente con saldo grande e, sotto una
// riga divisoria, «Puoi spendere ancora» ben visibile DENTRO la stessa
// carta (fino alla v0.25 era una card separata sotto: la vecchia
// spendableCard è confluita qui, la Previsione fine ciclo resta la card
// di dettaglio separata). Il tocco apre lo stesso selettore conti della
// chip in alto.
const acctCard = () => {
  const a = S.accountId ? accById(S.accountId) : null;
  const bal = a ? accountBalance(a, store.tx) : totalBalance(store.accounts, store.tx);
  let spend = '';
  if (store.tx.length) {
    const today = new Date().toISOString().slice(0, 10);
    const accs = S.accountId ? [accById(S.accountId)] : store.accounts;
    const txs = S.accountId ? scopedTx() : store.tx;
    const fc = forecastMonthEnd(txs, store.recurrents, today, accs, labelOverrides(), CYCLE_START_DAY, splitPct());
    spend = `<div class="spendrow"><div class="slab">Puoi spendere ancora</div><div class="samt">${eur(fc.safeToSpend)}</div><div class="ssub">fino al ${fullDate(fc.cycleEnd)} · ≈ ${eur(fc.dailyQuota)} al giorno</div></div>`;
  }
  return `<button class="acctcard" data-pickacc="1" aria-label="Cambia conto"><span class="herologo" aria-hidden="true"><img src="icons/purrse-mascot.webp" alt="">purrse</span><div class="bal">${eur(bal)}</div><div class="pillrow"><span class="sub">${a ? esc(ACCOUNT_TYPES[a.type] || 'Conto') : 'Saldo totale'}</span></div>${spend}</button>`;
};

// Illustrazione obiettivo (v0.26): la mascotte Purrse in grande nella
// banda superiore della card obiettivo.
const goalArt = () => `<img src="icons/purrse-mascot.webp" width="104" height="104" alt="">`;

// Card obiettivo risparmio (v0.26): banda con la mascotte in alto,
// importo risparmiato grande, pill con l'umore del mese, traguardi a
// check/lucchetto (25/50/75/100% dell'obiettivo) sopra la barra di
// progresso e distanza dal prossimo obiettivo. L'obiettivo è quello di
// Necessità & Desideri. Il tocco apre Pianificazione.
const goalCard = () => {
  const nd = ndData(), mood = monthMood(nd), target = nd.targets.save, saved = Math.max(0, nd.savedReal); // clamp solo grafico
  const today = new Date().toISOString().slice(0, 10);
  const gs = savingsGoalSteps(scopedTx(), S.month, target, today, labelOverrides(), startDay());
  const miles = gs.steps.map((hit, i, arr) => {
    const line = i < arr.length - 1 ? `<span class="mline${hit ? ' hit' : ''}"></span>` : '';
    return `<span class="mile${hit ? ' hit' : ''}">${icon(hit ? 'check' : 'lock', 13)}</span>${line}`;
  }).join('');
  const next = target <= 0 ? 'Obiettivo da impostare in Necessità &amp; Desideri'
    : gs.goalReached ? 'Obiettivo raggiunto!'
    : gs.onTrack ? `Step ${gs.litCount} di 4 · in linea con la quota della settimana ${gs.currentWeek}`
    : `Step ${gs.litCount} di 4 · sotto la quota della settimana ${gs.currentWeek} (${num(gs.quotas[gs.currentWeek - 1], 0)}€)`;
  return `<button class="goalcard" data-tab="plan"><span class="gart">${goalArt()}</span><span class="ginfo"><span class="gamt">${num(saved, 0)}€</span><span class="glabel">Risparmio di ${monthLabel(S.month).toLowerCase()} · obiettivo ${num(target, 0)}€</span>${gs.goalReached ? `<span class="gpill">${MOOD_TXT[mood]}</span>` : ''}<span class="miles">${miles}</span><span class="gnext">${next}</span></span></button>`;
};

// Card Previsione fine ciclo (v0.19, orizzonte ciclo da v0.22, sola
// consultazione): saldo previsto alla fine del ciclo stipendio (il 9,
// giorno prima del prossimo stipendio) e quanto si puo ancora spendere,
// dalla funzione pura forecastMonthEnd su conti/movimenti del filtro
// conto attivo.
const forecastCard = () => {
  const today = new Date().toISOString().slice(0, 10);
  const accs = S.accountId ? [accById(S.accountId)] : store.accounts;
  const txs = S.accountId ? scopedTx() : store.tx;
  const fc = forecastMonthEnd(txs, store.recurrents, today, accs, labelOverrides(), CYCLE_START_DAY);
  return `<div class="card"><h3 style="font-weight:500;margin-bottom:6px">Previsione fine ciclo</h3>
  <p class="hint">Saldo previsto al ${fullDate(fc.cycleEnd)}: <b class="${fc.forecast < 0 ? 'over' : ''}">${eur(fc.forecast)}</b></p></div>`;
};

// Sezione Avvisi (v0.20, sola consultazione): avvisi automatici calcolati
// da smartAlerts() in logic.js — rinnovi entro 7 giorni, spese insolite e
// movimenti grandi. Nessuna configurazione; se non ci sono avvisi la
// sezione non appare. Gli avvisi budget restano in Pianificazione.
const alertsCard = () => {
  const today = new Date().toISOString().slice(0, 10);
  const alerts = dismissAlerts(smartAlerts(scopedTx(), store.recurrents, store.budgetPlans, today, labelOverrides(), startDay()), store.dismissedAlerts);
  if (!alerts.length) return '';
  const line = a => {
    const x = `<button type="button" class="alertx" data-dismissalert="${esc(alertKey(a))}" aria-label="Chiudi avviso">✕</button>`;
    if (a.type === 'renewal') return `<p class="hint alertline"><span>\u{1F514} <b>${esc(a.name)}</b>: rinnovo il ${esc(a.date)} · ${eur(a.amount)}</span>${x}</p>`;
    if (a.type === 'large') return `<p class="hint alertline"><span>\u26A0\uFE0F <b>${esc(a.name)}</b>: movimento grande ${eur(a.amount)} · ${esc(a.date)}</span>${x}</p>`;
    return `<p class="hint alertline"><span>\u26A0\uFE0F <b>${esc(a.name)}</b>: spesa insolita ${eur(a.amount)} (${esc(a.category)}) · ${esc(a.date)}</span>${x}</p>`;
  };
  return `<div class="card"><h3 style="font-weight:500;margin-bottom:6px">Avvisi</h3>${alerts.map(line).join('')}</div>`;
};

// Blocchi per giorno in stile Dashboard: intestazione con la data e il
// totale del giorno, poi una card per movimento (tocco → dettaglio).
// Usati dalla Dashboard e dal drill-down di sezioni/categorie, così le
// due liste sono identiche. L'elenco va passato già ordinato per data.
function txDayBlocks(tx) {
  const days = {};
  tx.forEach(t => (days[t.date] ||= []).push(t));
  return Object.entries(days).map(([d, list]) => {
    const tot = dayTotal(list);
    const dayLabel = cap(new Date(d + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }));
    const cards = list.map(t => {
      const tr = isTransfer(t), muted = isExcluded(t);
      const tile = tr ? badge('swap', '#8282a8', 38) : badge(cat(t.category).icon, cat(t.category).color, 38);
      const unseenDot = t.seen === false ? '<span class="unseen-dot" title="Non visto"></span>' : '';
      const starMark = t.starred ? ` <span style="color:var(--amber)" aria-label="Preferito">★</span>` : '';
      const selMode = S.selectMode, isSel = selMode && S.selectedIds.includes(t.id);
      return `<button class="txcard ${muted ? 'muted' : ''}${isSel ? ' selected' : ''}" ${selMode ? `data-selecttx="${esc(t.id)}"` : `data-tx="${esc(t.id)}"`}>
        ${selMode ? `<span class="selbox" aria-hidden="true">${isSel ? '\u2611' : '\u2610'}</span>` : ''}${tile}
        <span class="n"><span>${unseenDot}${esc(t.name || t.description)}${starMark}</span><small>${esc(txSubtitle(t))}</small></span>
        <span class="a${t.amount > 0 ? ' inc' : ''}">${formatListAmount(t.amount)}</span>
      </button>`;
    }).join('');
    return `<div class="day"><span>${dayLabel}</span><span>${tot === null ? '' : formatListAmount(tot)}</span></div>${cards}`;
  }).join('');
}

function dash() {
  const allTags = [...new Set(store.tx.flatMap(t => t.tags || []))].sort();
  const hasFilters = S.q || S.fType !== 'all' || S.fCat || S.fTag || S.fStar || S.fUnseen;
  const tx = filterTx(inMonth(S.month), {
    q: S.q, type: S.fType, category: S.fCat, tag: S.fTag, starred: S.fStar, unseen: S.fUnseen,
  }).sort(cmpTxRecentFirst);


  const savedFilters = Array.isArray(store.savedFilters) ? store.savedFilters : [];
  const bulkBar = S.selectMode ? `<div class="bulkbar"><span><b>${S.selectedIds.length}</b> selezionati</span><button class="fchip" data-bulkcat="1">Categoria</button><button class="fchip" data-bulkseen="1">Segna come visti</button><button class="fchip" data-selectexit="1">Esci</button></div>` : '';

  const emptyMsg = !store.tx.length
    ? `<div class="empty">${mascotImg('neutra', 76)}<br>Nessun movimento salvato.<br>Premi <b>+</b> in basso per inserirne uno oppure vai su <b>Account → Importa</b> per caricare il file della banca.</div>`
    : '<div class="empty">Nessun movimento in questo periodo con i filtri attivi.</div>';

  const dayBlocks = txDayBlocks(tx);

  return `${topChips('Dashboard')}${acctCard()}${store.tx.length ? goalCard() : ''}${store.tx.length ? forecastCard() : ''}${store.tx.length ? alertsCard() : ''}
    <input class="search" id="q" placeholder="Cerca movimenti, tag o note" value="${esc(S.q)}">
    
    
    ${dayBlocks || emptyMsg}
    <button class="fab" data-add="1" aria-label="Nuovo movimento">${icon('plus', 28)}</button>`;
}

/* ---------- Panoramica ---------- */
function trendCard() {
  // Il grafico resta per MESI SOLARI (startDay 1 esplicito): è un trend
  // storico, non un totale del ciclo — diversamente da tutto il resto
  // della Panoramica, che segue il ciclo stipendio.
  const series = trendSeries(scopedTx(), S.month, 6, 1, labelOverrides());
  if (!series.some(x => x.earned || x.spent)) return '';
  const max = Math.max(1, ...series.flatMap(x => [x.earned, x.spent]));
  return `<div class="card"><div class="sec" style="margin:0 0 6px"><span style="font-size:17px;color:var(--t)">Andamento ultimi 6 mesi</span><span><span class="pos">■</span> entrate · <span class="over">■</span> uscite</span></div>
  <div class="bars">${series.map(x => `<div><span>${num(x.spent, 0)}</span><div class="pair"><i style="height:${x.earned / max * 100}%;background:var(--cyan)"></i><i style="height:${x.spent / max * 100}%;background:var(--pink)"></i></div><span>${new Date(x.month + '-15').toLocaleDateString('it-IT', { month: 'short' }).replace('.', '')}</span></div>`).join('')}</div></div>`;
}

function compareCard() {
  const prev = shiftM(S.month, -1), p = stats(prev);
  if (!p.tx.length) return '';
  const cur = stats(S.month);
  const cmp = compareMonths({ earned: cur.earned, spent: cur.spent, byCat: Object.fromEntries(spentBy(cur.tx)) }, { earned: p.earned, spent: p.spent, byCat: Object.fromEntries(spentBy(p.tx)) });
  const pctTxt = v => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v))}%`;
  return `<div class="card"><h3 style="font-weight:500;margin-bottom:6px">Rispetto a ${monthLabel(prev)}</h3>
  <p class="hint">Spese: <b class="${cmp.spentDeltaPct > 0 ? 'over' : 'under'}">${pctTxt(cmp.spentDeltaPct)}</b> · Entrate: <b>${pctTxt(cmp.earnedDeltaPct)}</b></p>
  ${cmp.topIncrease ? `<p class="hint" style="margin-top:4px">Aumento maggiore: <b>${esc(cmp.topIncrease.category)}</b>, ${eur(cmp.topIncrease.delta)} in più del mese prima.</p>` : ''}</div>`;
}

function overview() {
  if (!store.tx.length) return `${topChips('Panoramica')}<div class="empty">Nessun movimento.<br>Vai su <b>Account → Importa</b> per caricare il file della banca.</div>`;
  const { tx, earned, spent, rate } = stats(S.month), cats = spentBy(tx);
  const catAvgs = categoryAverages(scopedTx(), S.month, 6, labelOverrides(), startDay());
  // Budget del ciclo (v0.22): somma degli accrediti del datore di lavoro
  // nel ciclo (pagatore configurato in Account → Impostazioni). Le
  // percentuali delle categorie sono quote di questo budget; se nel
  // ciclo non c'è ancora nessun accredito del datore, niente percentuali.
  const budget = cycleBudget(scopedTx(), S.month, labelOverrides(), CYCLE_START_DAY, salaryPayer());
  const range = cycleRange(S.month, CYCLE_START_DAY);
  const club = rate >= .1 ? Math.floor(rate * 10) * 10 : 0;
  let streak = 0; for (let m = S.month; stats(m).tx.length && stats(m).rate >= .1; m = shiftM(m, -1)) streak++;
  // TUTTE le categorie (v0.22), anche senza movimenti nel ciclo (0,00 € e
  // 0%): prima quelle con un totale nel ciclo (ordine di spentBy,
  // decrescente), poi le altre nell'ordine dell'elenco categorie.
  const present = new Set(cats.map(([c]) => c));
  const rows = [['Entrate', earned, true],
    ...cats.map(([c, v]) => [c, v, false]),
    ...Object.keys(CATEGORIES).filter(c => !present.has(c)).map(c => [c, 0, false])];
  return `${topChips('Panoramica')}
  <p class="hint" style="margin:0 2px 10px">Ciclo stipendio: ${fullDate(range.start)} – ${fullDate(range.end)}</p>
  <div class="rings">
    <div class="ringbox">${ring(cats.filter(([, v]) => v > 0), '')}<div class="ringc"><span class="s">−</span><b>${num(spent, 0)}€</b><small>spesi</small></div></div>
    <div class="ringbox" style="filter:drop-shadow(0 0 8px #2e86c855)">${ring([['Stipendio', 1]], '#2e86c8')}<div class="ringc"><span class="s">+</span><b>${num(earned, 0)}€</b><small>guadagnati</small></div></div>
  </div>
  <div class="card total">Totale: <b class="${earned - spent >= 0 ? '' : 'over'}">${sgn(earned - spent)}</b></div>
  <button class="card rate" data-tab="plan"><span class="bd"><span>${icon('award', 17)}${club}%</span><span>${icon('fire', 17)}${streak}</span></span><span>Tasso di risparmio</span><b>${Math.round(rate * 100)}%</b></button>
  ${compareCard()}${trendCard()}
  <div class="sec"><span>Categoria</span><span>${budget > 0 ? `Budget del ciclo: ${num(budget, 0)}€` : 'Budget del ciclo: —'}</span></div>
  <div class="list">${rows.map(([c, v, inc]) => {
    // Importo e percentuale INSIEME (v0.22): la % è la quota della
    // categoria sul budget del ciclo (accrediti del datore). Per le Entrate
    // niente percentuale: sotto il nome c'è il dettaglio del budget.
    if (inc) return `<div class="row">${badge('briefcase', '#2e86c8', 40)}<span class="n"><span>${c}</span>${budget > 0 ? `<small>di cui ${num(budget)}€ di stipendio</small>` : ''}</span><span class="a">+${num(v)}€</span></div>`;
    const share = budgetShare(v, budget);
    const small = [share !== null ? `${Math.round(share)}% del budget` : '', catAvgs[c] !== undefined ? `≈ ${num(catAvgs[c])}€/mese` : '', 'Elenco acquisti'].filter(Boolean).join(' · ');
    return `<button class="row" data-catdetail="${esc(c)}">${badge(cat(c).icon, cat(c).color, 40)}<span class="n"><span>${esc(c)}</span>${small ? `<small>${small}</small>` : ''}</span><span class="a">${v < 0 ? '+' : '−'}${num(v)}€</span><span aria-hidden="true" style="color:var(--m);font-size:20px">›</span></button>`;
  }).join('')}</div>`;
}

/* ---------- Pianificazione: risparmi, budget, ricorrenti ---------- */
/* ---------- Pianificazione: Necessità & Desideri (PR 3) ---------- */
const splitPct = () => {
  const p = store.settings.splitPct || {};
  const n = (x, d) => (x === undefined || x === null || Number.isNaN(+x)) ? d : +x;
  return { save: n(p.save, 20), fixed: n(p.fixed, 50), fun: n(p.fun, 30) };
};
const labelOverrides = () => store.settings.labelOverrides || {};

// Pagatore dello stipendio configurato dall'utente (Account →
// Impostazioni): gli accrediti da questo nome formano il budget del
// ciclo (v0.22). Vuoto = nessun budget automatico.
const salaryPayer = () => String(store.settings.salaryPayer || '').trim().toLowerCase();

// Dati della schermata Necessità & Desideri per il mese corrente: totali per
// etichetta, obiettivi in euro dalle percentuali e risparmio reale.
const ndData = () => {
  const totals = monthLabelTotals(scopedTx(), S.month, labelOverrides(), startDay());
  const targets = splitTargets(totals.income, splitPct(), totals.sales);
  const bars = ndBarMetrics(totals, targets);
  return {
    totals, targets,
    necSpent: totals.labels.necessita,
    desSpent: totals.labels.desideri,
    // v0.27: segno vero (entrate − uscite del ciclo): niente clamp qui,
    // chi disegna barre/percentuali limita localmente la sola grafica.
    savedReal: totals.saved,
    // v0.28 / v0.28.18: busta Risparmio ed erosione a cascata del debito
    // (prima Necessità, poi Risparmio per la sola eccedenza + non etichettate).
    envelope: bars.env,
    bars,
  };
};

// Blocco con barra obiettivo/reale (barra di avanzamento budget).
// Con drill ('necessita' | 'desideri') il blocco diventa un pulsante:
// il tocco apre l'elenco dei movimenti che compongono l'importo.
function ndBlock(title, real, target, color, realNote, overNote, drill, base, kind = 'spend', env = null, bar = null) {
  // Importi sempre con i centesimi e differenza calcolata sui valori
  // mostrati (prima arrotondati al centesimo): niente arrotondamenti
  // nascosti tra obiettivo visualizzato e scostamento.
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const shownReal = r2(real), shownTarget = r2(target);
  // Barra sempre valida 0–100% (v0.27): un reale negativo non deve
  // produrre una width invalida che la CSS rende come barra piena.
  const pctRaw = shownTarget > 0 ? shownReal / shownTarget * 100 : 0;
  let p = bar ? bar.leftPct : Math.max(0, Math.min(100, pctRaw));
  const debtPct = bar ? bar.debtPct : 0;
  const debtAmount = bar ? r2(bar.debtAmount) : 0;
  const debtReserve = kind === 'spend' && drill === 'necessita' && env ? r2(env.debtNec) : 0;
  const left = r2(shownTarget - shownReal - debtReserve);
  // Segno vero sull'importo reale (il risparmio può essere negativo);
  // accanto a obiettivo e reale la % sulla base X (entrate del ciclo).
  const snum = v => numUp(v); // v0.28.2: numUp è già consapevole del segno
  const pctOf = v => (Number(base) || 0) > 0 ? ` · ${Math.round(v / base * 100)}%` : '';
  // Colore barra (v0.27.1): per le SPESE dipende dal riempimento reale
  // (verde <50%, giallo 50–84%, rosso ≥85%, anche oltre il 100%); per il
  // RISPARMIO resta il suo verde: riempirla è l'obiettivo, non un rischio.
  let barColor = kind === 'save' ? color
    : { green: 'var(--g)', yellow: 'var(--amber)', red: 'var(--r)' }[spendBarTone(pctRaw)];
  // Barra Risparmio (v0.28.2 -> v0.28.18): il colore segue la quota
  // SCALATA della busta (drawn% = scalati/obiettivo), stesse soglie delle
  // barre spesa — verde <50%, gialla 50–84%, rossa ≥85%. La parte mangiata
  // entra da destra come segmento rosso (var(--r)); se over > 0 la sinistra
  // è 0% e il segmento rosso da destra copre il 100%.
  if (kind === 'save' && env) {
    const drawnPct = shownTarget > 0 ? r2(env.drawn) / shownTarget * 100 : 0;
    barColor = { green: 'var(--g)', yellow: 'var(--amber)', red: 'var(--r)' }[spendBarTone(drawnPct)];
    if (!bar && r2(env.over) > 0) p = 100;
  }
  // Dicitura di scostamento: le spese sforate restano rosa con «oltre
  // il budget». Per il Risparmio (modello a busta, env) dalla v0.28.1
  // il formato è UNIFICATO con gli altri blocchi — a sinistra gli
  // scalati con la loro % sulla busta, a destra i restanti; niente
  // diciture speciali. Se la busta è sforata oltre: sinistra rosa
  // «oltre la busta di Z» e «0,00€ restanti».
  let subRow;
  if (kind === 'save' && env) {
    const drawn = r2(env.drawn), over = r2(env.over);
    const pctDrawn = shownTarget > 0 ? Math.round(drawn / shownTarget * 100) : 0;
    subRow = over > 0
      ? `<div class="s"><span class="over">${numUp(drawn)}€ scalati · oltre la busta di ${numUp(over)}€</span><span>${numUp(0)}€ restanti</span></div>`
      : `<div class="s"><span>${numUp(drawn)}€ scalati · ${pctDrawn}%</span><span class="under">${numUp(shownReal)}€ restanti</span></div>`;
  } else {
    const noteSpan = `<span class="${left < 0 ? 'over' : 'under'}">${numUp(left)}€ ${left < 0 ? overNote : 'restanti'}</span>`;
    subRow = `<div class="s"><span>${snum(shownReal)}€ ${realNote}${pctOf(shownReal)}</span>${noteSpan}</div>`;
  }
  let debtLabel = '';
  if (debtPct > 0 && debtAmount > 0) {
    if (kind === 'save' && env) {
      const ds = r2(env.debtSave), unl = r2(env.unlabeled);
      debtLabel = ds > 0 && unl > 0
        ? `Debito da sforamento: ${numUp(ds)} € · non etichettate: ${numUp(unl)} € (totale ${numUp(debtAmount)} €)`
        : ds > 0
          ? `Debito da sforamento: ${numUp(ds)} €`
          : `Spese non etichettate: ${numUp(unl)} €`;
    } else {
      debtLabel = `Debito da sforamento: ${numUp(debtAmount)} €`;
    }
  }
  const fmtPct = v => +Number(v || 0).toFixed(2);
  const isFull = p > 0 && debtPct > 0 && (p + debtPct) >= 99.99;
  const debtSeg = debtPct > 0
    ? `<i class="debt" style="width:${fmtPct(debtPct)}%" title="${esc(debtLabel)}" aria-label="${esc(debtLabel)}"></i>`
    : '';
  const inner = `<div class="h"><span>${title}</span><b>${numUp(shownTarget)}€${pctOf(shownTarget)}</b></div><div class="bar${isFull ? ' full' : ''}"><i style="width:${fmtPct(p)}%;background:${barColor}"></i>${debtSeg}</div>
  ${subRow}`;
  return drill
    ? `<button class="brow" data-labeldetail="${drill}">${inner}</button>`
    : `<div class="brow${kind === 'save' ? ' saveblock' : ''}" style="cursor:default">${inner}</div>`;
}

// v0.28: la riga «Senza etichetta» non si mostra più nella card: quelle
// spese restano nei conti interni e scalano la busta Risparmio.
const ndBlocks = nd => `
  ${ndBlock('Risparmio', nd.envelope.remaining, nd.targets.save, 'var(--g)', 'risparmiati', 'oltre l’obiettivo', null, nd.totals.income, 'save', nd.envelope, nd.bars.save)}
  ${ndBlock('Necessità', nd.necSpent, nd.targets.fixed, 'var(--cyan)', 'spesi', 'oltre il budget', 'necessita', nd.totals.income, 'spend', nd.envelope, nd.bars.necessita)}
  ${ndBlock('Desideri', nd.desSpent, nd.targets.fun, 'var(--pink)', 'spesi', 'oltre il budget', 'desideri', nd.totals.income, 'spend', null, nd.bars.desideri)}`;

function savingsClub() {
  const months = [...new Set(store.tx.map(t => periodOf(t.date, startDay())))].sort().filter(m => m <= S.month).slice(-10);
  // Tasso con lo stesso motore della sezione Necessità & Desideri
  // (v0.27.1: monthLabelTotals via labelSavingsRate, base X corretta):
  // prima stats() usava la base vecchia e dicembre usciva 177% invece
  // del ~83% coerente con la card sotto. Periodo e grafica invariati.
  const ndRate = m => labelSavingsRate(scopedTx(), m, labelOverrides(), startDay());
  const rates = months.map(m => [m, Math.max(0, ndRate(m))]), max = Math.max(.01, ...rates.map(r => r[1]));
  const rate = ndRate(S.month), club = rate >= .1 ? Math.floor(rate * 10) * 10 : 0;
  let streak = 0; for (let m = S.month; inMonth(m).length && ndRate(m) >= .1; m = shiftM(m, -1)) streak++;
  return `<div class="card"><div class="club"><div><h3>Il tuo club<br>del risparmio</h3><div class="rate" style="margin-top:10px;padding:0"><span class="bd"><span>${icon('award', 17)}${club}%</span><span>${icon('fire', 17)}${streak} ${streak === 1 ? 'mese' : 'mesi'}</span></span></div></div>
    <div class="medal">${club}<small>% club</small></div></div></div>
  <div class="card"><div class="bars">${rates.map(([m, r]) => `<div>${Math.round(r * 100)}%<i style="height:${r / max * 100 * .72}%"></i><span>${new Date(m + '-15').toLocaleDateString('it-IT', { month: 'short' }).replace('.', '')}</span></div>`).join('')}</div></div>`;
}

// Sezione Abbonamenti (v0.19, sola consultazione): totali mensile/annuale
// ed elenco per prossimo rinnovo, dalla funzione pura subscriptions().
function subsSection() {
  const today = new Date().toISOString().slice(0, 10);
  const subs = subscriptions(scopedTx(), store.recurrents, today);
  const items = subs.items.filter(x => x.amount < 0);
  if (!items.length) return `<div class="card"><p class="hint">Nessun abbonamento rilevato: Purrse li riconosce da solo dai movimenti ricorrenti.</p></div>`;
  return `<div class="card"><div class="bhero"><div><b>${num(subs.totalMonthly)}€</b><small>al mese</small></div><div style="text-align:right"><b>${num(subs.totalAnnual)}€</b><small>all'anno</small></div></div>
  <div class="list bare">${items.map(x => `<div class="row">${badge(cat(x.category || 'Tempo libero').icon, cat(x.category || 'Tempo libero').color, 40)}<span class="n"><span>${esc(x.name)}</span><small>${esc(x.cadence)} · prossimo: ${fullDate(x.nextDate)}</small></span><span class="a">${eur(Math.abs(x.amount))}</span></div>`).join('')}</div></div>`;
}

// Sezione Categorie di Pianificazione (v0.24): come in Panoramica, ogni
// categoria del ciclo corrente rimanda all'elenco dei suoi singoli
// acquisti/movimenti (data, nome ripulito, importo) tramite lo stesso
// drill-down sectionMovements (data-catdetail → sectionListScreen),
// stessa sorgente dati (scopedTx/stats sul ciclo) e stesso periodo.
function planCategories() {
  const cats = spentBy(stats(S.month).tx);
  if (!cats.length) return '<div class="card"><p class="hint">Nessun acquisto in questo ciclo: quando arrivano i movimenti, qui trovi l\'elenco degli acquisti per categoria.</p></div>';
  return `<div class="list">${cats.map(([c, v]) => `<button class="row" data-catdetail="${esc(c)}">${badge(cat(c).icon, cat(c).color, 40)}<span class="n"><span>${esc(c)}</span><small>Elenco acquisti del ciclo</small></span><span class="a">${v < 0 ? '+' : '−'}${num(v)}€</span><span aria-hidden="true" style="color:var(--m);font-size:20px">›</span></button>`).join('')}</div>`;
}

function plan() {
  const nd = ndData();
  const ndSection = `<div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Necessità &amp; Desideri</span></div>
  <div class="card"><div class="bhero"><div style="margin-left:auto;text-align:right"><b>${numUp(nd.totals.income)}€</b><small>entrate del mese</small></div></div>
  <div class="list bare">${ndBlocks(nd)}</div>
  <button class="btn sec2" data-ndset="1">Modifica</button></div>`;

  // Budget come entità (PR 3): nome, una o più categorie, importo mensile, soglia di avviso
  const plans = store.budgetPlans, spentOf = b => budgetSpent(b, scopedTx(), S.month, startDay());
  const totalB = plans.reduce((s, b) => s + (Number(b.limit) || 0), 0), totalS = plans.reduce((s, b) => s + spentOf(b), 0), pctB = totalB ? Math.min(100, Math.round(totalS / totalB * 100)) : 0;
  const R = 44, C = 2 * Math.PI * R;
  const budCats = new Set(plans.flatMap(b => b.categorie || []));
  const cum = cumulativeCycleSeries(scopedTx(), [...budCats], S.month, startDay());
  const mx = Math.max(totalB, ...cum, 1), pts = cum.map((v, i) => `${cum.length > 1 ? i / (cum.length - 1) * 300 : 0},${100 - v / mx * 90}`).join(' ');
  const alerts = plans.map(b => ({ b, s: spentOf(b), st: budgetStatus(spentOf(b), b.limit, b.alert || 80) })).filter(x => x.st.level !== 'ok');
  const alertBox = alerts.length ? `<div class="card alertbox">${alerts.map(x => `<p class="hint" style="margin:2px 0"><b class="over">Budget ${esc(x.b.nome)}:</b> ${x.st.level === 'over' ? `superato di ${eur(-x.st.left)}` : `hai usato il ${Math.round(x.st.pct)}% (soglia di avviso ${x.b.alert || 80}%)`} · ${num(x.s)}€ spesi su ${num(x.b.limit, 0)}€.</p>`).join('')}</div>` : '';
  const budgets = plans.length ? `<div class="card"><div class="bhero"><div><b>${num(totalS)}€</b><small>spesi</small></div>
    <div class="mini"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" fill="none" stroke="#8883" stroke-width="10"/><circle cx="50" cy="50" r="${R}" fill="none" stroke="${totalS > totalB ? '#ff2e88' : '#7c3aed'}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C * pctB / 100} ${C}"/></svg><span>${pctB}%</span></div>
    <div style="text-align:right"><b>${num(totalB, 0)}€</b><small>budget totale</small></div></div>
    <svg viewBox="0 0 300 110" style="width:100%;margin-top:12px"><line x1="0" x2="300" y1="${100 - totalB / mx * 90}" y2="${100 - totalB / mx * 90}" stroke="#7c3aed" stroke-dasharray="4 5"/><polygon points="0,110 ${pts} 300,110" fill="#7c3aed" opacity=".12"/><polyline points="${pts}" fill="none" stroke="#7c3aed" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg></div>
    <div class="list bare">${plans.map(b => { const s = spentOf(b), st = budgetStatus(s, b.limit, b.alert || 80), left = st.left, p = Math.min(100, st.pct), c = { green: 'var(--g)', yellow: 'var(--amber)', red: 'var(--r)' }[spendBarTone(st.pct)];
      const first = (b.categorie || [])[0] || 'Altro', extra = (b.categorie || []).length > 1 ? ` +${b.categorie.length - 1}` : '';
      return `<button class="brow" data-budplan="${esc(b.id)}"><div class="h">${badge(cat(first).icon, cat(first).color, 34)}<span>${esc(b.nome)}${extra}</span><b>${num(b.limit, 0)}€</b></div><div class="bar" style="${left < 0 ? 'background:var(--rl)' : ''}"><i style="width:${p}%;background:${c}"></i></div>
      <div class="s"><span>${num(s)}€ spesi</span><span class="${left < 0 ? 'over' : 'under'}">${num(left)}€ ${left < 0 ? 'oltre il budget' : 'sotto il budget'}</span></div></button>`; }).join('')}</div>` : '';
  // Sezione Budget (v0.24): mostrata solo se esistono budget reali.
  // Da vuota mostrava il blocco manuale «Nessun budget…» sotto
  // Necessità & Desideri attivi: contraddittorio, perché il budget
  // dell'app è quello automatico di Necessità & Desideri. Via il blocco
  // vuoto; con budget reali la sezione resta com'era.
  const budgetSection = plans.length ? `<div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Budget</span><b data-addbudplan="1">+ Aggiungi</b></div>${alertBox}${budgets}` : '';

  // Ricorrenti come entità (PR 3): lo stato "pagata" si deduce dai movimenti reali
  const recs = store.recurrents.filter(r => r.attiva !== false);
  // Una-tantum: recurringStatus le rende applicable solo nel mese della loro data.
  const sts = recs.map(r => ({ r, st: recurringStatus(r, scopedTx(), S.month, startDay()) })).filter(x => x.st.applicable !== false);
  const paid = sts.filter(x => x.st.paid && x.r.amount < 0).reduce((s, x) => s - x.r.amount, 0);
  const toPay = sts.filter(x => !x.st.paid && x.r.amount < 0).reduce((s, x) => s - x.r.amount, 0);
  const pctR = paid + toPay > 0 ? Math.round(paid / (paid + toPay) * 100) : 0;
  const balNow = S.accountId ? accountBalance(accById(S.accountId), store.tx) : totalBalance(store.accounts, store.tx);
  const groups = {}; sts.forEach(x => (groups[cat(x.r.categoria).group] ||= []).push(x));
  const recur = sts.length ? `<div class="card"><div class="bhero"><div><b>${num(paid)}€</b><small>già pagati</small></div>
    <div class="mini"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" fill="none" stroke="#8883" stroke-width="10"/><circle cx="50" cy="50" r="${R}" fill="none" stroke="#7c3aed" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C * pctR / 100} ${C}"/></svg><span>${pctR}%</span></div>
    <div style="text-align:right"><b>${num(toPay)}€</b><small>da pagare</small></div></div>
    <div class="ndnote"><span>Saldo dopo le ricorrenti</span><span><b style="color:var(--t)">${eur(balNow - toPay)}</b></span></div></div>` +
    Object.entries(groups).map(([g, l]) => { const gt = l.reduce((s, x) => s - Math.min(0, x.r.amount), 0), gp = l.filter(x => x.st.paid).reduce((s, x) => s - Math.min(0, x.r.amount), 0); return `<div class="sec"><span>${g}</span><span>${num(gp)}/${num(gt)}€</span></div><div class="list">${l.sort((a, b) => a.st.expectedDate.localeCompare(b.st.expectedDate)).map(x => `<button class="row" data-rec="${esc(x.r.id)}">${badge(cat(x.r.categoria).icon, cat(x.r.categoria).color, 44)}<span class="n"><span>${esc(x.r.nome)}</span><small>${x.st.cadence === 'once' ? `Una-tantum · ${x.st.paid ? 'Pagata' : x.st.overdue ? 'Scaduta' : 'Prevista'}: ${fullDate(x.st.expectedDate)}` : `${x.st.paid ? 'Pagata: ' : 'Previsto: '}${+x.st.expectedDate.slice(8)} ${new Date(S.month + '-15').toLocaleDateString('it-IT', { month: 'long' })}`}</small></span><span class="a">${formatListAmount(x.r.amount)}</span>${x.st.paid ? `<span class="chk">${icon('check', 20)}</span>` : ''}</button>`).join('')}</div>`; }).join('')
    : '<div class="card"><p class="hint">Nessuna ricorrente. Aggiungi affitto, abbonamenti e bollette fisse: Purrse deduce da solo se risultano già pagate dai movimenti del mese.</p></div>';
  // Obiettivi di risparmio nominativi (v0.21): sola consultazione qui,
  // contributi manuali dall'editor dell'obiettivo. Non sono movimenti.
  const goalList = Array.isArray(store.goals) ? store.goals : [];
  const goalsSec = goalList.length ? `<div class="card"><div class="list bare">${goalList.map(g => { const pr = goalProgress(g); return `<button class="brow" data-goal="${esc(g.id)}"><div class="h"><span>${esc(g.nome)}</span><b>${num(pr.target, 0)}€</b></div><div class="bar"><i style="width:${pr.pct}%;background:#7c3aed"></i></div><div class="s"><span>${num(pr.saved)}€ salvati</span><span>${Math.round(pr.pct)}% · restano ${num(pr.remaining)}€</span></div></button>`; }).join('')}</div></div>` : '<div class="card"><p class="hint">Nessun obiettivo. Creane uno: nome e importo, poi aggiungi i risparmi a mano quando vuoi.</p></div>';
  return `${topChips('Pianificazione')}${savingsClub()}
  ${ndSection}
  <div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Categorie</span></div>${planCategories()}
  ${budgetSection}
  <div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Ricorrenti</span><b data-addrec="1">+ Aggiungi</b></div>${recur}
  <div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Obiettivi</span><b data-addgoal="1">+ Aggiungi</b></div>${goalsSec}
  <div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Abbonamenti</span></div>${subsSection()}`;
}

/* ---------- Account ---------- */
const PALETTE = ['#6e349c', '#00e5ff', '#ff2e88', '#32d97b', '#ffb020', '#acbf07', '#4a6ee0', '#00a47c'];

function fmtSyncTime(iso) {
  if (!iso) return 'Mai';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Mai';
  return d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function bankCard() {
  const bk = S.bank;
  if (bk.state === 'idle') fetchBankStatus();
  let statusLine = 'Verifica collegamento...';
  if (bk.state === 'unreachable') statusLine = 'Server non raggiungibile';
  else if (bk.state === 'unauth') statusLine = 'Token backend mancante o non valido';
  else if (bk.state === 'ok') statusLine = bk.linked ? `Conto collegato: ${bk.bank || 'Banca'}` : 'Nessun conto collegato';

  const lastSync = fmtSyncTime(bk.lastFetch || store.lastBankSync);
  const countRow = bk.state === 'ok' && bk.txCount !== null
    ? `<div class="kvrow"><span class="kl">Movimenti banca</span><span class="kv"><span>${bk.txCount}</span></span></div>`
    : '';
  const tokenInput = `<div style="margin-top:10px"><input id="bk-url" type="url" placeholder="URL backend (vuoto = /bank su questo dominio)" value="${esc(store.bankUrl)}"><input id="bk-token" type="password" placeholder="Token backend (X-Bank-Token)" value="${esc(store.bankToken)}"><button class="btn sec2" id="bk-savetoken">Salva configurazione</button></div>`;

  return `<div class="card"><h3 style="font-weight:500;margin-bottom:6px">Banca</h3>
  <div class="list" style="box-shadow:none;border:0;padding:0;margin:0">
    <div class="kvrow"><span class="kl">Stato</span><span class="kv"><span>${esc(statusLine)}</span></span></div>
    <div class="kvrow"><span class="kl">Ultima sincronizzazione</span><span class="kv"><span>${esc(lastSync)}</span></span></div>
    ${countRow}
  </div>
  ${tokenInput}
  <button class="btn" id="bank-sync"${bk.syncing ? ' disabled' : ''}>${bk.syncing ? 'Sincronizzazione in corso...' : 'Sincronizza ora'}</button>
  ${bk.msg ? `<p class="hint" id="bank-msg" style="margin-top:10px">${esc(bk.msg)}</p>` : ''}</div>`;
}

function migrationModal() {
  if (!S.bank.confirmMigrate) return '';
  return `<div class="modal-bg" role="dialog" aria-modal="true" aria-labelledby="mig-title">
    <div class="modal-box">
      <h3 id="mig-title">Passaggio al conto collegato</h3>
      <p>Da ora Purrse userà solo i movimenti del conto ufficiale collegato. I dati attuali verranno rimossi e sostituiti dai movimenti della banca. Confermi?</p>
      <div class="modal-acts">
        <button class="btn sec2" data-bankmig="cancel">Annulla</button>
        <button class="btn" data-bankmig="confirm">Conferma</button>
      </div>
    </div>
  </div>`;
}

function catConfirmNoteText(selCount, total) {
  if (selCount === 0) return 'Nessun movimento selezionato.';
  if (selCount === total) return `Tutti selezionati (${total}/${total}): verrà salvata anche la regola per i futuri movimenti.`;
  return `${selCount} di ${total} selezionati: nessuna regola automatica verrà creata.`;
}

function catConfirmModal() {
  const cc = S.catConfirm;
  if (!cc) return '';
  const selectedSet = new Set(cc.selectedIds || []);
  const total = cc.items.length;
  const selCount = cc.items.filter(it => selectedSet.has(it.id)).length;
  const merch = cc.merchant ? ` ${esc(cc.merchant)}` : '';
  const rows = cc.items.map(it => {
    const checked = selectedSet.has(it.id);
    return `<label class="sim-row">
      <input type="checkbox" class="sim-chk" data-catconfirm-toggle="${esc(it.id)}"${checked ? ' checked' : ''}>
      <span class="sim-info">
        <span class="sim-name">${esc(it.name)}</span>
        <span class="sim-meta">${esc(shortDate(it.date))} · ${esc(it.category)}</span>
      </span>
      <span class="sim-amt${it.amount > 0 ? ' inc' : ''}">${esc(formatListAmount(it.amount))}</span>
    </label>`;
  }).join('');
  return `<div class="modal-bg" role="dialog" aria-modal="true" aria-labelledby="catc-title">
    <div class="modal-box modal-sim">
      <h3 id="catc-title">Movimenti simili</h3>
      <p class="sim-lead">Scegli a quali altri movimenti${merch} applicare "${esc(cc.category)}":</p>
      <div class="sim-list" role="group" aria-label="Elenco movimenti simili">${rows}</div>
      <p class="sim-note" id="catc-note">${esc(catConfirmNoteText(selCount, total))}</p>
      <div class="modal-acts">
        <button class="btn sec2" data-catconfirm="only">Solo questo</button>
        <button class="btn" data-catconfirm="selected"${selCount === 0 ? ' disabled' : ''}>Applica ai selezionati</button>
      </div>
    </div>
  </div>`;
}

// Logo della banca collegata (v0.28.2): mappa nome banca (minuscolo,
// come arriva dallo status del backend) -> asset locale. In Purrse la
// mappa è VUOTA di proposito: nessun logo reale di banca nel bundle
// pubblico; chi la usa può aggiungere il proprio asset in
// icons/banks/<banca>.svg e registrarlo qui. Senza asset: badge
// generico attuale.
const BANK_LOGOS = {};
const bankLogoTile = a => {
  const src = BANK_LOGOS[String((S.bank && S.bank.bank) || '').trim().toLowerCase()];
  return src ? `<span class="banklogo"><img src="${src}" alt="${esc(S.bank.bank || 'Banca')}"></span>` : badge('wallet', '#6e349c', 38);
};

function account() {
  const accs = store.accounts, saldo = totalBalance(accs, store.tx), assetsTot = store.assets.reduce((s, a) => s + a.value, 0);
  const impAcc = S.accountId || accs[0]?.id || 'default';
  return `${brandHead('Account')}
  ${bankCard()}
  <div class="card"><div class="bhero" style="margin-bottom:8px"><h3 style="font-weight:500">Conti</h3><b>${eur(saldo)}</b></div>
  <div class="list" style="box-shadow:none;padding:0;margin-bottom:8px">${accs.map(a => { const bal = accountBalance(a, store.tx); return `<button class="row" data-editacc="${esc(a.id)}">${a.id === 'bank' ? bankLogoTile(a) : badge(a.type === 'cash' ? 'money' : 'wallet', '#6e349c', 38)}<span class="n"><span>${esc(a.name)}</span><small>${ACCOUNT_TYPES[a.type] || 'Conto'}</small></span><span class="a">${eur(bal)}</span></button>`; }).join('')}</div>
  <button class="btn sec2" data-addacc="1">+ Aggiungi conto</button></div>
  <div class="card"><h3 style="font-weight:500;margin-bottom:6px">Importa movimenti</h3>
  <p class="hint">Dall'home banking esporta i movimenti (XLSX, CSV, OFX o PDF, anche l'estratto conto) e caricali qui. I duplicati vengono ignorati e i dati restano solo su questo dispositivo.</p>
  <select id="imp-acc" style="margin-top:8px">${accOptions(impAcc)}</select>
  <input id="file" type="file" multiple hidden><button class="btn" id="pick">Scegli file</button><p class="hint" id="msg" style="margin-top:10px"></p></div>
  <div class="card"><h3 style="font-weight:500;margin-bottom:6px">Patrimonio</h3>
  <p class="hint">Saldo totale dei conti: <b>${eur(saldo)}</b>. Aggiungi a mano beni e debiti che non passano dai conti (casa, investimenti, prestiti) per vedere il patrimonio netto.</p>
  <div class="list" style="box-shadow:none;padding:0;margin:8px 0 0">${store.assets.map(a => `<div class="row"><span class="n"><span>${esc(a.name)}</span></span><span class="a ${a.value < 0 ? 'over' : ''}">${eur(a.value)}</span><button class="iconbtn" data-delasset="${a.id}" aria-label="Elimina voce">✕</button></div>`).join('')}</div>
  <div class="bhero" style="margin-top:8px"><span>Patrimonio netto</span><b>${eur(saldo + assetsTot)}</b></div>
  <input id="a-name" placeholder="Nome (es. Casa, Fondo pensione, Mutuo)"><input id="a-amt" inputmode="decimal" placeholder="Valore (€, negativo se è un debito)"><button class="btn sec2" id="add-asset">Aggiungi voce</button></div>
  <div class="card"><h3 style="font-weight:500;margin-bottom:6px">Impostazioni</h3>
  <p class="hint">Il mese di Purrse segue lo stipendio: ogni ciclo inizia il giorno <b>10</b> e finisce il 9 del mese dopo. Totali, categorie e budget ripartono a ogni stipendio; lo storico resta tutto, non si cancella niente.</p>
  <div class="sec" style="margin:14px 0 8px"><span>Tema</span></div>
  <div class="seg" style="margin-bottom:6px"><button class="${themePref() === 'auto' ? 'on' : ''}" data-theme="auto">Auto</button><button class="${themePref() === 'light' ? 'on' : ''}" data-theme="light">Chiaro</button><button class="${themePref() === 'dark' ? 'on' : ''}" data-theme="dark">Scuro</button></div>
  <p class="hint" style="margin-bottom:10px">Auto segue il tema del telefono: chiaro di giorno, scuro di notte.</p>
  <div class="sec" style="margin:14px 0 8px"><span>Pagatore dello stipendio</span></div>
  <p class="hint" style="margin-bottom:8px">Nome del datore di lavoro come compare nei movimenti della banca: gli accrediti da quel pagatore formano il budget del ciclo e le percentuali in Panoramica. Resta salvato solo su questo dispositivo.</p>
  <input id="set-payer" type="text" placeholder="Es. Azienda S.p.A." value="${esc(store.settings.salaryPayer || '')}">
  <button class="btn sec2" id="save-payer">Salva pagatore</button>
  </div>
  <div class="card"><h3 style="font-weight:500;margin-bottom:6px">Utilità</h3>
  <button class="kvrow act" id="exp-csv"><span class="kl">Esporta movimenti (CSV)</span></button>
  <button class="kvrow act" id="exp-json"><span class="kl">Scarica backup completo (JSON)</span></button>
  <input id="bk-file" type="file" accept=".json,application/json" hidden><button class="kvrow act" id="imp-json"><span class="kl">Ripristina da backup</span></button>
  <button class="kvrow act" id="recat"><span class="kl">Ricalcola categorie</span></button>
  <button class="kvrow act danger" id="wipe"><span class="kl">Cancella tutti i dati</span></button></div>
  <p class="hint" style="text-align:center;margin-top:18px">${store.tx.length} movimenti salvati</p>`;
}

/* ---------- Schermate intere PR 2: Dettaglio sola lettura, Modifica/Nuovo a righe, Selettori ---------- */
function txDetailScreen(id) {
  const raw = store.tx.find(x => x.id === id);
  if (!raw) { S.stack.pop(); return dash(); }
  const acc = accById(raw.accountId);
  const t = normalizeTx(raw, acc?.currency || 'EUR');
  const tr = isTransfer(t);
  const sec = catSection(t.category, labelOverrides());
  const heroTile = tr ? badge('swap', '#8282a8', 64) : badge(cat(t.category).icon, cat(t.category).color, 64);
  const rec = matchReceipt(t, store.receipts);
  const recCard = rec ? (() => {
    const e = rec.entry || {};
    const conf = rec.confidence === 'esatto' ? 'Esatto' : 'Probabile';
    const rows = [];
    if (e.seller) rows.push(`<p style="font-size:15px;line-height:1.45;margin:0 0 4px"><b>Venditore:</b> ${esc(e.seller)}</p>`);
    const items = Array.isArray(e.items) ? e.items.filter(Boolean) : [];
    if (items.length) rows.push(`<p style="font-size:15px;line-height:1.45;margin:0 0 4px"><b>Articoli:</b> ${items.map(x => esc(x)).join(' · ')}</p>`);
    if (e.orderId) rows.push(`<p style="font-size:15px;line-height:1.45;margin:0 0 4px"><b>Ordine:</b> ${esc(e.orderId)}</p>`);
    const mailMeta = [e.subject ? esc(e.subject) : '', e.date ? esc(shortDate(e.date)) : ''].filter(Boolean).join(' · ');
    if (mailMeta) rows.push(`<p style="font-size:13px;line-height:1.45;margin:4px 0 0;color:var(--m)">Email: ${mailMeta}</p>`);
    return `<div class="card"><div class="sec" style="margin:0 0 6px"><span>Dalla ricevuta email</span><b>${esc(conf)}</b></div>${rows.join('')}</div>`;
  })() : '';

  const pills = [];
  if (t.starred) pills.push('★ Preferito');
  if (t.isRecurring) pills.push('Ricorrente');
  if (tr) pills.push('Trasferimento interno');
  if (t.excludeFromStats) pills.push('Escluso dalle statistiche');
  if (!t.seen) pills.push('Non visto');
  (t.tags || []).forEach(tg => pills.push('#' + tg));

  return `<div class="subbar">
    <button class="tbtn" data-back="1">${icon('back', 22)} Indietro</button>
    <span class="stitle">Dettaglio</span>
    <div class="racts">
      <button class="iconbtn" data-txact="star" data-id="${esc(t.id)}" aria-label="Stella" style="color:${t.starred ? 'var(--amber)' : 'var(--m)'}">${icon(t.starred ? 'star' : 'starOff', 22)}</button>
      <button class="tbtn" data-edittx="${esc(t.id)}">Modifica</button>
    </div>
  </div>
  <div class="dhero">
    ${heroTile}
    <div class="dname">${esc(t.name || t.description)}</div>
    <div class="damt${t.amount > 0 ? ' inc' : ''}">${formatListAmount(t.amount)}</div>
    ${pills.length ? `<div class="dpills">${pills.map(p => `<span class="dpill">${esc(p)}</span>`).join('')}</div>` : ''}
  </div>

  <div class="kvlist">
    <div class="kvrow"><span class="kl">Valuta</span><span class="kv"><span>${esc(t.currency)}</span></span></div>
    <div class="kvrow"><span class="kl">Data</span><span class="kv"><span>${fullDate(t.date)}</span></span></div>
    ${tr
      ? `<div class="kvrow"><span class="kl">Categoria</span><span class="kv">${badge('swap', '#8282a8', 26)}<span>Trasferimento interno</span></span></div>`
      : `<button class="kvrow act" data-pickdetailcat="${esc(t.id)}"><span class="kl">Categoria</span><span class="kv">${badge(cat(t.category).icon, cat(t.category).color, 26)}<span>${esc(t.category)}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <div class="kvrow"><span class="kl">Sezione</span><span class="kv"><span class="labchip ${sec.key || 'unassigned'}">${esc(sec.label)}</span></span></div>`}
    <div class="kvrow"><span class="kl">Wallet</span><span class="kv">${badge(acc?.type === 'cash' ? 'money' : 'wallet', '#6e349c', 26)}<span>${esc(acc?.name || 'Conto')}</span></span></div>
    <div class="kvrow"><span class="kl">Dettagli grezzi</span><span class="kv raw"><span>${esc(t.description || t.name || '')}</span></span></div>
  </div>

  ${recCard}
  ${t.note ? `<div class="card"><div class="sec" style="margin:0 0 6px"><span>Nota</span></div><p style="font-size:15px;line-height:1.45;white-space:pre-wrap">${esc(t.note)}</p></div>` : ''}
  ${t.receipt ? `<div class="card"><div class="sec" style="margin:0 0 6px"><span>Scontrino allegato</span><b data-delreceipt="${esc(t.id)}">Rimuovi</b></div><img class="receipt" src="${t.receipt}" alt="Scontrino"></div>` : ''}

  <div class="sec"><span>Azioni</span></div>
  <div class="kvlist">
    <button class="kvrow act" data-txact="recurring" data-id="${esc(t.id)}"><span class="kl">${icon('repeat', 20)} Ricorrente</span><span class="kv"><span class="sw ${t.isRecurring ? 'on' : ''}"></span></span></button>
    <button class="kvrow act" id="add-receipt" data-id="${esc(t.id)}"><span class="kl">${icon('receipt', 20)} Scontrino</span><span class="kv"><span>${t.receipt ? 'Sostituisci foto' : 'Aggiungi foto'}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <button class="kvrow act" data-opennotes="tx" data-id="${esc(t.id)}"><span class="kl">${icon('note', 20)} Nota</span><span class="kv"><span>${esc(t.note ? t.note.slice(0, 26) : 'Aggiungi')}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <button class="kvrow act" data-opentags="tx" data-id="${esc(t.id)}"><span class="kl">${icon('tag', 20)} Tag</span><span class="kv"><span>${esc((t.tags || []).length ? t.tags.map(x => '#' + x).join(', ') : 'Aggiungi')}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <button class="kvrow act" data-txact="star" data-id="${esc(t.id)}"><span class="kl">${icon(t.starred ? 'star' : 'starOff', 20)} Stella</span><span class="kv"><span class="sw ${t.starred ? 'on' : ''}"></span></span></button>
    <button class="kvrow act" data-txact="exclude" data-id="${esc(t.id)}"><span class="kl">${icon('ban', 20)} Escludi dalle statistiche</span><span class="kv"><span class="sw ${t.excludeFromStats ? 'on' : ''}"></span></span></button>
    <button class="kvrow act" data-txact="seen" data-id="${esc(t.id)}"><span class="kl">${icon('eye', 20)} Movimento visto</span><span class="kv"><span class="sw ${t.seen ? 'on' : ''}"></span></span></button>
    <button class="kvrow act" data-txact="transfer" data-id="${esc(t.id)}"><span class="kl">${icon('swap', 20)} Trasferimento interno</span><span class="kv"><span class="sw ${tr ? 'on' : ''}"></span></span></button>
    <button class="kvrow act" data-opensplit="${esc(t.id)}"><span class="kl">${icon('split', 20)} Dividi movimento</span><span class="kv"><span class="chev">${icon('chev', 20)}</span></span></button>
    <button class="kvrow danger" data-del="${esc(t.id)}"><span class="kl">${icon('trash', 20)} Elimina movimento</span><span class="kv"></span></button>
  </div>
  <input id="rc-file" type="file" accept="image/*" hidden>`;
}

function openTxForm(txId) {
  if (txId) {
    const raw = store.tx.find(x => x.id === txId);
    if (!raw) return;
    const acc = accById(raw.accountId);
    const t = normalizeTx(raw, acc?.currency || 'EUR');
    const peer = transferPeerOf(store.tx, t);
    S.draft = {
      mode: 'edit',
      id: t.id,
      kind: isTransfer(t) ? 'transfer' : t.amount < 0 ? 'expense' : 'income',
      isTransfer: isTransfer(t),
      destAccountId: peer ? (t.amount < 0 ? peer.accountId : t.accountId) : '',
      transferPeerId: peer?.id || '',
      amountStr: fmtAmt(Math.abs(t.amount)),
      name: t.name || t.description,
      date: t.date,
      category: t.category,
      accountId: peer && t.amount >= 0 ? peer.accountId : t.accountId || acc?.id || 'default',
      tags: [...t.tags],
      note: t.note,
      starred: t.starred,
      isRecurring: t.isRecurring,
      excludeFromStats: t.excludeFromStats,
      catTouched: true,
      err: '',
    };
  } else {
    const defAcc = accById(S.accountId || store.accounts[0]?.id);
    S.draft = {
      mode: 'new',
      id: null,
      kind: 'expense',
      isTransfer: false,
      destAccountId: '',
      transferPeerId: '',
      amountStr: '',
      name: '',
      date: new Date().toISOString().slice(0, 10),
      category: 'Altro',
      accountId: defAcc?.id || 'default',
      tags: [],
      note: '',
      starred: false,
      isRecurring: false,
      excludeFromStats: false,
      catTouched: false,
      err: '',
    };
  }
  pushScreen({ type: 'txForm' });
}

function txFormScreen() {
  const d = S.draft;
  if (!d) { S.stack.pop(); return dash(); }
  const acc = accById(d.accountId);
  return `<div class="subbar">
    <button class="tbtn" data-back="1">Annulla</button>
    <span class="stitle">${d.mode === 'edit' ? 'Modifica movimento' : 'Nuovo movimento'}</span>
    <button class="tbtn save" id="df-save">Salva</button>
  </div>
  <div class="seg">
    <button class="${d.kind === 'expense' ? 'on' : ''}" data-dfkind="expense">Spesa −</button>
    <button class="${d.kind === 'income' ? 'on' : ''}" data-dfkind="income">Entrata +</button>
    <button class="${d.kind === 'transfer' ? 'on' : ''}" data-dfkind="transfer">Trasferimento</button>
  </div>
  <div class="kvlist">
    <label class="kvrow act" for="df-name"><span class="kl">Nome</span><span class="kv"><input class="inline" id="df-name" placeholder="Esercente o descrizione" value="${esc(d.name)}"></span></label>
  </div>
  <div class="amthero">
    ${d.kind === 'expense' ? '<span class="asign">−</span>' : ''}
    <input id="df-amt" inputmode="decimal" placeholder="0,00" value="${esc(d.amountStr)}" aria-label="Importo">
    <span class="acur">€</span>
  </div>
  <div class="formerr" id="df-err">${esc(d.err || '')}</div>

  <div class="kvlist">
    <button class="kvrow act" data-pickdate="1"><span class="kl">Data</span><span class="kv"><span>${fullDate(d.date)}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    ${d.kind === 'transfer'
      ? `<button class="kvrow act" data-pickdraft="dest"><span class="kl">Conto destinazione</span><span class="kv">${badge('wallet', '#6e349c', 26)}<span>${esc(accById(d.destAccountId)?.name || 'Scegli conto')}</span><span class="chev">${icon('chev', 20)}</span></span></button>`
      : `<button class="kvrow act" data-pickdraft="cat"><span class="kl">Categoria</span><span class="kv"><span id="df-catbadge">${badge(cat(d.category).icon, cat(d.category).color, 26)}</span><span id="df-catlbl">${esc(d.category)}</span><span class="chev">${icon('chev', 20)}</span></span></button>`}
    <button class="kvrow act" data-pickdraft="acc"><span class="kl">${d.kind === 'transfer' ? 'Conto origine' : 'Conto'}</span><span class="kv">${badge(acc?.type === 'cash' ? 'money' : 'wallet', '#6e349c', 26)}<span>${esc(acc?.name || 'Conto')}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <button class="kvrow act" data-opentags="draft"><span class="kl">Tag</span><span class="kv"><span>${esc(d.tags.length ? d.tags.map(x => '#' + x).join(', ') : 'Nessuno')}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <button class="kvrow act" data-opennotes="draft"><span class="kl">Nota</span><span class="kv"><span>${esc(d.note ? d.note.slice(0, 26) : 'Aggiungi')}</span><span class="chev">${icon('chev', 20)}</span></span></button>
  </div>

  <div class="kvlist">
    <button class="kvrow act" data-dftoggle="isRecurring"><span class="kl">${icon('repeat', 20)} Ricorrente</span><span class="kv"><span class="sw ${d.isRecurring ? 'on' : ''}"></span></span></button>
    <button class="kvrow act" data-dftoggle="starred"><span class="kl">${icon(d.starred ? 'star' : 'starOff', 20)} Stella</span><span class="kv"><span class="sw ${d.starred ? 'on' : ''}"></span></span></button>
    <button class="kvrow act" data-dftoggle="excludeFromStats"><span class="kl">${icon('ban', 20)} Escludi dalle statistiche</span><span class="kv"><span class="sw ${d.excludeFromStats ? 'on' : ''}"></span></span></button>
  </div>`;
}

function pickerScreen(sc) {
  let rows = '';
  const q = (sc.q || '').trim().toLowerCase();
  if (sc.target === 'globalAcc' || sc.target === 'draftAcc' || sc.target === 'recAcc' || sc.target === 'draftDestAcc') {
    const cur = sc.target === 'globalAcc' ? S.accountId : sc.target === 'recAcc' ? S.recDraft?.accountId : sc.target === 'draftDestAcc' ? S.draft?.destAccountId : S.draft?.accountId;
    const allRow = sc.target === 'globalAcc'
      ? `<button class="row" data-pickval="">${badge('wallet', '#6e349c', 38)}<span class="n"><span>Tutti i conti</span><small>${eur(totalBalance(store.accounts, store.tx))}</small></span>${!cur ? `<span class="chk">${icon('check')}</span>` : ''}</button>`
      : '';
    rows = allRow + store.accounts.map(a => `<button class="row" data-pickval="${esc(a.id)}">${badge(a.type === 'cash' ? 'money' : 'wallet', '#6e349c', 38)}<span class="n"><span>${esc(a.name)}</span><small>${ACCOUNT_TYPES[a.type] || 'Conto'} · ${eur(accountBalance(a, store.tx))}</small></span>${cur === a.id ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  } else if (sc.target === 'globalMonth') {
    const set = new Set([S.month, periodOf(new Date().toISOString().slice(0, 10), startDay()), ...store.tx.map(t => periodOf(t.date, startDay()))]);
    const months = [...set].sort().reverse();
    rows = months.map(m => `<button class="row" data-pickval="${m}">${badge('plan', '#6e349c', 36)}<span class="n"><span>${monthLabel(m)}</span></span>${S.month === m ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  } else if (sc.target === 'draftCat' || sc.target === 'filterCat' || sc.target === 'splitCat' || sc.target === 'recCat' || sc.target === 'detailCat' || sc.target === 'bulkCat') {
    const cur = sc.target === 'draftCat' ? S.draft?.category : sc.target === 'splitCat' ? S.splitDraft?.category : sc.target === 'recCat' ? S.recDraft?.categoria : sc.target === 'detailCat' ? store.tx.find(x => x.id === sc.txId)?.category : sc.target === 'bulkCat' ? '' : S.fCat;
    const allOpt = sc.target === 'filterCat'
      ? `<button class="row" data-pickval=""><span class="n"><span>Tutte le categorie</span></span>${!cur ? `<span class="chk">${icon('check')}</span>` : ''}</button>`
      : '';
    const ov = labelOverrides();
    const cats = Object.keys(CATEGORIES).filter(c => !q || c.toLowerCase().includes(q) || (cat(c).sub || '').toLowerCase().includes(q) || catSection(c, ov).label.toLowerCase().includes(q));
    rows = allOpt + cats.map(c => {
      const sec = catSection(c, ov);
      return `<button class="row" data-pickval="${esc(c)}">${badge(cat(c).icon, cat(c).color, 38)}<span class="n"><span class="catrow-head"><span class="catrow-name">${esc(c)}</span><span class="labchip ${sec.key || 'unassigned'}">${esc(sec.label)}</span></span><small>${esc(cat(c).sub)}</small></span>${cur === c ? `<span class="chk">${icon('check')}</span>` : ''}</button>`;
    }).join('');
  } else if (sc.target === 'filterType') {
    rows = Object.entries(TYPE_LABELS).map(([k, l]) => `<button class="row" data-pickval="${k}"><span class="n"><span>${esc(k === 'all' ? 'Tutti i tipi' : l)}</span></span>${S.fType === k ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  } else if (sc.target === 'filterTag') {
    const allTags = [...new Set(store.tx.flatMap(t => t.tags || []))].sort();
    rows = `<button class="row" data-pickval=""><span class="n"><span>Tutti i tag</span></span>${!S.fTag ? `<span class="chk">${icon('check')}</span>` : ''}</button>` +
      allTags.map(tg => `<button class="row" data-pickval="${esc(tg)}"><span class="n"><span>#${esc(tg)}</span></span>${S.fTag === tg ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  }
  const hasSearch = sc.target === 'draftCat' || sc.target === 'filterCat' || sc.target === 'splitCat' || sc.target === 'recCat' || sc.target === 'detailCat' || sc.target === 'bulkCat';
  return `<div class="subbar"><button class="tbtn" data-back="1">${icon('back', 22)} Indietro</button><span class="stitle">${esc(sc.title)}</span><span style="width:68px"></span></div>
  ${hasSearch ? `<input class="search" id="pk-q" placeholder="Cerca categoria" value="${esc(sc.q || '')}">` : ''}
  <div class="list">${rows || '<p class="hint" style="padding:14px 0">Nessun risultato.</p>'}</div>`;
}

function datePickerScreen(sc) {
  const sel = S.draft?.date || new Date().toISOString().slice(0, 10);
  const ym = sc.ym || sel.slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const firstDow = (new Date(y, m - 1, 1).getDay() + 6) % 7; // 0 = Lun
  const today = new Date().toISOString().slice(0, 10);
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push('<span></span>');
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${ym}-${String(d).padStart(2, '0')}`;
    cells.push(`<button class="${iso === sel ? 'sel' : ''} ${iso === today ? 'tod' : ''}" data-setdate="${iso}">${d}</button>`);
  }
  return `<div class="subbar"><button class="tbtn" data-back="1">${icon('back', 22)} Indietro</button><span class="stitle">Data</span><button class="tbtn" data-setdate="${today}">Oggi</button></div>
  <div class="card">
    <div class="calhead"><button class="chip nav" data-calm="-1">‹</button><b>${monthLabel(ym)}</b><button class="chip nav" data-calm="1">›</button></div>
    <div class="calgrid">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(w => `<span class="wd">${w}</span>`).join('')}${cells.join('')}</div>
  </div>`;
}

function noteEditorScreen(sc) {
  return `<div class="subbar"><button class="tbtn" data-back="1">Annulla</button><span class="stitle">Nota</span><button class="tbtn save" data-savenote="${esc(sc.target)}" data-id="${esc(sc.id || '')}">Salva</button></div>
  <textarea class="notearea" id="nt-text" placeholder="Scrivi una nota per questo movimento">${esc(S.noteDraft)}</textarea>`;
}

function tagsEditorScreen(sc) {
  const known = [...new Set([...store.tx.flatMap(t => t.tags || []), ...S.tagDraft])].sort();
  return `<div class="subbar"><button class="tbtn" data-back="1">Annulla</button><span class="stitle">Tag</span><button class="tbtn save" data-savetags="${esc(sc.target)}" data-id="${esc(sc.id || '')}">Salva</button></div>
  <div class="kvlist">
    <div class="kvrow act"><span class="kl">Nuovo tag</span><span class="kv"><input class="inline" id="tg-new" placeholder="es. viaggio, lavoro"></span><button class="tbtn" id="tg-add" style="border:0;background:none;color:var(--p);font-weight:600;padding:4px 8px">Aggiungi</button></div>
  </div>
  ${known.length ? `<div class="sec"><span>Seleziona tag</span></div><div class="list">${known.map(tg => { const on = S.tagDraft.includes(tg); return `<button class="row" data-toggletag="${esc(tg)}"><span class="n"><span>#${esc(tg)}</span></span>${on ? `<span class="chk">${icon('check')}</span>` : ''}</button>`; }).join('')}</div>` : '<p class="hint" style="text-align:center;margin-top:16px">Nessun tag ancora creato.</p>'}`;
}

function txSplitScreen() {
  const sp = S.splitDraft;
  const t = sp && store.tx.find(x => x.id === sp.id);
  if (!t) { S.stack.pop(); return dash(); }
  return `<div class="subbar"><button class="tbtn" data-back="1">Annulla</button><span class="stitle">Dividi movimento</span><button class="tbtn save" id="sp-save">Dividi</button></div>
  <p class="hint" style="text-align:center;margin-bottom:4px">Totale originale: <b>${formatListAmount(t.amount)}</b> (${esc(t.category)})</p>
  <div class="amthero">
    ${t.amount < 0 ? '<span class="asign">−</span>' : ''}
    <input id="sp-amt" inputmode="decimal" placeholder="0,00" value="${esc(sp.amountStr)}" aria-label="Importo seconda parte">
    <span class="acur">€</span>
  </div>
  <div class="formerr">${esc(sp.err || '')}</div>
  <div class="kvlist">
    <button class="kvrow act" data-picksplitcat="1"><span class="kl">Categoria seconda parte</span><span class="kv">${badge(cat(sp.category).icon, cat(sp.category).color, 26)}<span>${esc(sp.category)}</span><span class="chev">${icon('chev', 20)}</span></span></button>
  </div>`;
}

function accEditScreen() {
  const d = S.accDraft;
  if (!d) { S.stack.pop(); return account(); }
  return `<div class="subbar"><button class="tbtn" data-back="1">Annulla</button><span class="stitle">${d.id ? 'Modifica conto' : 'Nuovo conto'}</span><button class="tbtn save" id="ac-save">Salva</button></div>
  <div class="formerr">${esc(d.err || '')}</div>
  <div class="kvlist">
    <label class="kvrow act" for="ac-name"><span class="kl">Nome</span><span class="kv"><input class="inline" id="ac-name" placeholder="es. Conto corrente, Contanti" value="${esc(d.name)}"></span></label>
    <div class="kvrow act"><span class="kl">Tipo</span><span class="kv" style="gap:6px;flex-wrap:wrap">${Object.entries(ACCOUNT_TYPES).map(([k, l]) => `<button class="fchip ${d.type === k ? 'on' : ''}" data-acctype="${k}">${esc(l)}</button>`).join('')}</span></div>
    <label class="kvrow act" for="ac-init"><span class="kl">Saldo iniziale (€)</span><span class="kv"><input class="inline" id="ac-init" inputmode="decimal" placeholder="0,00" value="${esc(d.initStr)}"></span></label>
  </div>
  ${d.id && store.accounts.length > 1 ? `<button class="btn danger" data-delacc="${esc(d.id)}">Elimina conto</button>` : ''}`;
}

/* ---------- Drill-down: movimenti che compongono un totale (v0.18) ---------- */
// Elenco in stile Dashboard (gruppi per giorno, tocco → dettaglio) dei
// movimenti del mese selezionato che compongono l'importo di una sezione
// Necessità & Desideri o di una categoria di Panoramica, con il totale
// netto in testa: la somma netta dell'elenco è il totale da cui si arriva.
function sectionListScreen(sc) {
  const list = sectionMovements(scopedTx(), S.month, sc.sel, labelOverrides(), startDay())
    .sort(cmpTxRecentFirst);
  const net = -list.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  return `<div class="subbar"><button class="tbtn" data-back="1">${icon('back', 22)} Indietro</button><span class="stitle">${esc(sc.title)}</span><span style="width:68px"></span></div>
  <div class="card total">Totale netto di ${monthLabel(S.month).toLowerCase()}: <b>${eur(net)}</b></div>
  ${list.length ? txDayBlocks(list) : '<div class="empty">Nessun movimento in questa sezione nel mese selezionato.</div>'}`;
}

/* ---------- Schermata Necessità & Desideri (PR 3) ---------- */
function ndScreen() {
  const nd = ndData();
  return `<div class="subbar"><button class="tbtn" data-back="1">${icon('back', 22)} Indietro</button><span class="stitle">Necessità &amp; Desideri</span><span style="width:68px"></span></div>
  <div class="card"><div class="ndhead">${mascotImg(monthMood(nd), 60)}<div class="bhero"><div style="margin-left:auto;text-align:right"><b>${numUp(nd.totals.income)}€</b><small>entrate di ${monthLabel(S.month).toLowerCase()}</small></div></div></div>
  <div class="list bare">${ndBlocks(nd)}</div>
  <p class="hint" style="margin-top:8px">Le entrate si dividono tra Risparmio, Necessità, Desideri e spese senza etichetta; i trasferimenti interni non contano.</p>
  <button class="btn sec2" data-ndset="1">Modifica</button></div>`;
}

/* ---------- Impostazioni di Necessità & Desideri: percentuali ed etichette ---------- */
function ndSettingsScreen() {
  const pct = splitPct(), ov = labelOverrides();
  const sum = pct.save + pct.fixed + pct.fun;
  const expCats = Object.keys(CATEGORIES).filter(c => cat(c).group !== 'Entrate');
  const labOpts = [['', 'Nessuna'], ['necessita', 'Necessità'], ['desideri', 'Desideri']];
  return `<div class="subbar"><button class="tbtn" data-back="1">${icon('back', 22)} Indietro</button><span class="stitle">Impostazioni — Percentuali e categorie</span><span style="width:68px"></span></div>
  <div class="sec"><span>Percentuali sulle entrate</span></div>
  <div class="kvlist">
    <label class="kvrow act" for="nd-p-save"><span class="kl">Risparmio (%)</span><span class="kv"><input class="inline" id="nd-p-save" inputmode="numeric" value="${pct.save}"></span></label>
    <label class="kvrow act" for="nd-p-fixed"><span class="kl">Necessità (%)</span><span class="kv"><input class="inline" id="nd-p-fixed" inputmode="numeric" value="${pct.fixed}"></span></label>
    <label class="kvrow act" for="nd-p-fun"><span class="kl">Desideri (%)</span><span class="kv"><input class="inline" id="nd-p-fun" inputmode="numeric" value="${pct.fun}"></span></label>
  </div>
  <div class="formerr">${esc(S.ndErr || '')}</div>
  <p class="hint" style="text-align:center">Somma attuale: <b>${sum}%</b> — deve fare 100.</p>
  <button class="btn" data-ndsave="1">Salva percentuali</button>
  <div class="sec"><span>Etichette categorie</span></div>
  <div class="kvlist">
    ${expCats.map(c => `<div class="kvrow"><span class="kl">${badge(cat(c).icon, cat(c).color, 26)}<span style="color:var(--t)">${esc(c)}</span></span><span class="kv"><select class="inline" data-labfor="${esc(c)}">${labOpts.map(([v, l]) => `<option value="${v}"${(labelForCategory(c, ov) || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></span></div>`).join('')}
  </div>
  <p class="hint">L'etichetta decide in quale blocco finisce ogni categoria: Necessità, Desideri oppure Nessuna (fuori dai blocchi). Il Risparmio è calcolato dalle entrate, non è un'etichetta.</p>`;
}

/* ---------- Budget entità: editor (PR 3) ---------- */
function budPlanEditScreen() {
  const d = S.bpDraft;
  if (!d) { S.stack.pop(); return plan(); }
  const cats = Object.keys(CATEGORIES).filter(c => cat(c).group !== 'Entrate');
  return `<div class="subbar"><button class="tbtn" data-back="1">Annulla</button><span class="stitle">${d.id ? 'Modifica budget' : 'Nuovo budget'}</span><button class="tbtn save" id="bp-save">Salva</button></div>
  <div class="kvlist">
    <label class="kvrow act" for="bp-name"><span class="kl">Nome</span><span class="kv"><input class="inline" id="bp-name" placeholder="es. Casa e bollette" value="${esc(d.nome)}"></span></label>
  </div>
  <div class="amthero"><input id="bp-amt" inputmode="decimal" placeholder="0" value="${esc(d.limitStr)}" aria-label="Importo mensile"><span class="acur">€</span></div>
  <div class="formerr">${esc(d.err || '')}</div>
  <div class="kvlist">
    <label class="kvrow act" for="bp-alert"><span class="kl">Soglia avviso (%)</span><span class="kv"><input class="inline" id="bp-alert" inputmode="numeric" placeholder="80" value="${esc(d.alertStr)}"></span></label>
  </div>
  <div class="sec"><span>Categorie incluse</span></div>
  <div class="list">${cats.map(c => { const on = d.categorie.includes(c); return `<button class="row" data-bpcat="${esc(c)}">${badge(cat(c).icon, cat(c).color, 38)}<span class="n"><span>${esc(c)}</span><small>${esc(cat(c).sub)}</small></span>${on ? `<span class="chk">${icon('check')}</span>` : ''}</button>`; }).join('')}</div>
  ${d.id ? `<button class="btn danger" data-delbp="${esc(d.id)}">Elimina budget</button>` : ''}`;
}

/* ---------- Obiettivi di risparmio: editor (v0.21) ---------- */
// Editor semplice come budget/ricorrenti: nome + importo target alla
// creazione; dal dettaglio, contributi manuali +/- che aggiornano solo
// saved dell'obiettivo (non sono movimenti: conti e statistiche intatti).
function goalEditScreen() {
  const d = S.goalDraft;
  if (!d) { S.stack.pop(); return plan(); }
  const g = d.id ? store.goals.find(x => x.id === d.id) : null;
  const prog = g ? goalProgress(g) : null;
  return `<div class="subbar"><button class="tbtn" data-back="1">Annulla</button><span class="stitle">${d.id ? 'Obiettivo' : 'Nuovo obiettivo'}</span><button class="tbtn save" id="goal-save">Salva</button></div>
  <div class="kvlist">
    <label class="kvrow act" for="goal-name"><span class="kl">Nome</span><span class="kv"><input class="inline" id="goal-name" placeholder="es. Macchina, Viaggio" value="${esc(d.nome)}"></span></label>
  </div>
  <div class="amthero"><input id="goal-target" inputmode="decimal" placeholder="0" value="${esc(d.targetStr)}" aria-label="Importo obiettivo"><span class="acur">€</span></div>
  <div class="formerr">${esc(d.err || '')}</div>
  ${prog ? `<div class="card"><div class="bhero"><div><b>${num(prog.saved)}€</b><small>salvati</small></div><div style="text-align:right"><b>${num(prog.remaining)}€</b><small>restano</small></div></div>
  <div class="bar"><i style="width:${prog.pct}%;background:#7c3aed"></i></div>
  <p class="hint" style="margin-top:8px">${Math.round(prog.pct)}% dell'obiettivo</p></div>
  <div class="kvlist">
    <label class="kvrow act" for="goal-contrib"><span class="kl">Importo (€)</span><span class="kv"><input class="inline" id="goal-contrib" inputmode="decimal" placeholder="0,00" value="${esc(d.contribStr)}"></span></label>
  </div>
  <button class="btn" data-goaladd="1">+ Aggiungi</button>
  <button class="btn sec2" data-goalsub="1">− Togli</button>` : ''}
  ${d.id ? `<button class="btn danger" data-delgoal="${esc(d.id)}">Elimina obiettivo</button>` : ''}`;
}

/* ---------- Ricorrenti entità: editor (PR 3) ---------- */
function recEditScreen() {
  const d = S.recDraft;
  if (!d) { S.stack.pop(); return plan(); }
  const acc = accById(d.accountId);
  return `<div class="subbar"><button class="tbtn" data-back="1">Annulla</button><span class="stitle">${d.id ? 'Modifica ricorrente' : 'Nuova ricorrente'}</span><button class="tbtn save" id="rc-save">Salva</button></div>
  <div class="seg">
    <button class="${d.kind === 'expense' ? 'on' : ''}" data-rckind="expense">Spesa −</button>
    <button class="${d.kind === 'income' ? 'on' : ''}" data-rckind="income">Entrata +</button>
  </div>
  <div class="seg">
    <button class="${d.cadence !== 'once' ? 'on' : ''}" data-rccadence="monthly">Mensile</button>
    <button class="${d.cadence === 'once' ? 'on' : ''}" data-rccadence="once">Una-tantum</button>
  </div>
  <div class="kvlist">
    <label class="kvrow act" for="rc-name"><span class="kl">Nome</span><span class="kv"><input class="inline" id="rc-name" placeholder="es. Netflix, Affitto" value="${esc(d.nome)}"></span></label>
  </div>
  <div class="amthero">${d.kind === 'expense' ? '<span class="asign">−</span>' : ''}<input id="rc-amt" inputmode="decimal" placeholder="0,00" value="${esc(d.amountStr)}" aria-label="Importo"><span class="acur">€</span></div>
  <div class="formerr">${esc(d.err || '')}</div>
  <div class="kvlist">
    <button class="kvrow act" data-pickrec="cat"><span class="kl">Categoria</span><span class="kv">${badge(cat(d.categoria).icon, cat(d.categoria).color, 26)}<span>${esc(d.categoria)}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    ${d.cadence === 'once'
      ? `<label class="kvrow act" for="rc-date"><span class="kl">Data</span><span class="kv"><input class="inline" id="rc-date" type="date" value="${esc(d.dateStr || '')}"></span></label>`
      : `<label class="kvrow act" for="rc-day"><span class="kl">Giorno del mese</span><span class="kv"><input class="inline" id="rc-day" inputmode="numeric" placeholder="1-31" value="${esc(d.giornoStr)}"></span></label>`}
    <button class="kvrow act" data-pickrec="acc"><span class="kl">Conto</span><span class="kv">${badge(acc?.type === 'cash' ? 'money' : 'wallet', '#6e349c', 26)}<span>${esc(acc?.name || 'Conto')}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <button class="kvrow act" data-rctoggle="1"><span class="kl">${icon('repeat', 20)} Attiva</span><span class="kv"><span class="sw ${d.attiva ? 'on' : ''}"></span></span></button>
  </div>
  ${d.id ? `<button class="btn danger" data-delrec="${esc(d.id)}">Elimina ricorrente</button>` : ''}`;
}

/* ---------- Sincronizzazione automatica banca (/bank) ---------- */
let bankTokenProbed = false;
async function resolveBankToken() {
  if (BANK_TOKEN) return BANK_TOKEN;
  if (store.bankToken) return store.bankToken;
  if (!bankTokenProbed && /^https?:$/.test(location.protocol)) {
    bankTokenProbed = true;
    try {
      const r = await fetch('bank-token.json', { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        const tok = String(j?.token || j?.api_token || '').trim();
        if (tok) { store.bankToken = tok; return tok; }
      }
    } catch {}
  }
  return '';
}

const BANK_STATUS_TIMEOUT_MS = 15000;
const BANK_TX_TIMEOUT_MS = 180000;
const HEALTH_TIMEOUT_MS = 6000;
const HEALTH_GATE_ACTIVE = shouldEnableHealthGate(location.hostname);

async function pingMacHealth() {
  const tok = BANK_TOKEN || store.bankToken;
  const headers = tok ? { 'X-Bank-Token': tok } : {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(`${bankBase()}/status`, { headers, cache: 'no-store', signal: ctrl.signal });
    return Boolean(res && res.ok);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let healthInFlight = null;

function healthKeyGuard(e) {
  const ov = document.getElementById('mac-health-overlay');
  if (!ov) return;
  if (e.key === 'Escape' || !ov.contains(document.activeElement)) {
    if (e.key !== 'Tab') e.preventDefault();
    e.stopPropagation();
  }
}

function showMacHealthOverlay() {
  if (document.getElementById('mac-health-overlay')) return;
  const el = document.createElement('div');
  el.id = 'mac-health-overlay';
  el.className = 'health-overlay';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'mac-health-title');
  el.innerHTML = `<div class="health-card">
    <div class="health-icon" aria-hidden="true">${icon('ban', 28)}</div>
    <h2 id="mac-health-title">Connessione al Mac assente</h2>
    <p>Purrse non raggiunge il Mac: di solito è Tailscale spento sul telefono. Accendilo e riprova.</p>
    <div class="health-acts">
      <a class="btn" href="tailscale://" target="_self">Apri Tailscale</a>
      <button type="button" class="btn sec2" id="mac-health-retry">Riprova</button>
    </div>
  </div>`;
  el.querySelector('#mac-health-retry').addEventListener('click', () => {
    runHealthCheck({ triggerAutoSync: true });
  });
  document.body.appendChild(el);
  document.body.classList.add('health-locked');
  window.addEventListener('keydown', healthKeyGuard, true);
}

function hideMacHealthOverlay() {
  const el = document.getElementById('mac-health-overlay');
  if (!el) return false;
  el.remove();
  document.body.classList.remove('health-locked');
  window.removeEventListener('keydown', healthKeyGuard, true);
  return true;
}

function maybeAutoSyncBank() {
  if ((store.bankMigrated || store.tx.length === 0) && shouldAutoSyncBank(store.lastBankSync)) {
    syncBank({ force: false, silent: true, wipeLocalFirst: false }).catch(() => {});
  }
}

async function runHealthCheck({ triggerAutoSync = false } = {}) {
  if (!HEALTH_GATE_ACTIVE) return true;
  if (healthInFlight) return healthInFlight;
  const retryBtn = document.getElementById('mac-health-retry');
  if (retryBtn) { retryBtn.disabled = true; retryBtn.textContent = 'Verifica in corso…'; }
  healthInFlight = (async () => {
    const ok = await pingMacHealth();
    if (ok) {
      const wasShown = hideMacHealthOverlay();
      if (triggerAutoSync || wasShown) maybeAutoSyncBank();
    } else {
      showMacHealthOverlay();
      const btn = document.getElementById('mac-health-retry');
      if (btn) { btn.disabled = false; btn.textContent = 'Riprova'; }
    }
    return ok;
  })().finally(() => { healthInFlight = null; });
  return healthInFlight;
}

async function bankFetch(path, timeoutMs = BANK_STATUS_TIMEOUT_MS) {
  const tok = await resolveBankToken();
  const headers = tok ? { 'X-Bank-Token': tok } : {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(`${bankBase()}${path}`, { headers, cache: 'no-store', signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBankStatus() {
  if (S.bank.state === 'loading') return;
  S.bank.state = 'loading';
  try {
    const res = await bankFetch('/status', BANK_STATUS_TIMEOUT_MS);
    if (res.status === 401) {
      S.bank.state = 'unauth';
    } else if (!res.ok) {
      S.bank.state = 'unreachable';
    } else {
      const data = await res.json();
      if (data && data.ok) {
        S.bank.state = 'ok';
        S.bank.linked = Boolean(data.linked);
        S.bank.bank = data.bank || 'Banca';
        S.bank.linkedAt = data.linked_at || '';
        S.bank.lastFetch = data.last_fetch || '';
        S.bank.txCount = typeof data.tx_count === 'number' ? data.tx_count : null;
      } else {
        S.bank.state = 'unreachable';
      }
    }
  } catch {
    S.bank.state = 'unreachable';
  }
  if (S.tab === 'account' && !curScreen()) render();
}

async function fetchBankReceipts() {
  try {
    const res = await bankFetch('/receipts', BANK_STATUS_TIMEOUT_MS);
    if (!res || !res.ok) return;
    const data = await res.json().catch(() => null);
    if (data && data.ok && Array.isArray(data.entries)) store.receipts = data.entries;
  } catch { /* best effort: il dettaglio mostra solo cio che ha gia */ }
}

function applyBankTransactions(data, { wipeLocalFirst = false, silent = false } = {}) {
  // Assicura l'esistenza del conto collegato (in migrazione rimuove il placeholder vuoto 'Conto principale')
  const baseAccounts = wipeLocalFirst
    ? store.accounts.filter(a => !(a.id === 'default' && a.name === 'Conto principale' && !(Number(a.initialBalance) || 0)))
    : store.accounts;
  const ens = ensureBankAccount(baseAccounts, S.bank.bank);
  if (ens.changed || baseAccounts.length !== store.accounts.length) store.accounts = ens.accounts;
  const bankAcc = ens.account;
  if (wipeLocalFirst && S.accountId === 'default') S.accountId = '';

  const baseTx = wipeLocalFirst ? [] : store.tx;
  const merged = mergeBankTransactions(baseTx, data.transactions, {
    accountId: bankAcc.id,
    currency: bankAcc.currency || 'EUR',
    idGen: () => crypto.randomUUID(),
    categorizeFn: m => categorize(m, store.learned, store.rules),
  });

  { const lr = applyLearnedRules(merged.tx, store.learned); store.tx = applyRecurringDetection(lr.tx).tx; }
  store.bankMigrated = true;
  const syncedAt = data.fetched_at || (data.in_progress ? store.lastBankSync : new Date().toISOString());
  if (syncedAt) store.lastBankSync = syncedAt;
  S.bank.state = 'ok';
  S.bank.linked = true;
  S.bank.lastFetch = data.fetched_at || S.bank.lastFetch || store.lastBankSync;
  S.bank.txCount = data.transactions.length;

  if (merged.added.length || wipeLocalFirst) S.month = latestPeriod();
  if (!silent) {
    if (data.in_progress) {
      S.bank.msg = merged.added.length
        ? `Sincronizzazione già in corso sul server: caricati ${merged.added.length} movimenti dalla cache.`
        : 'Sincronizzazione con la banca già in corso sul server: dati in cache già aggiornati.';
    } else {
      S.bank.msg = wipeLocalFirst
        ? `Migrazione completata: ${merged.added.length} movimenti sincronizzati dal conto collegato.`
        : merged.added.length
          ? `${merged.added.length} nuovi movimenti sincronizzati.`
          : 'Conto già aggiornato, nessun nuovo movimento.';
    }
  }
  fetchBankReceipts();
}

async function recoverForcedBankSync(prevLastFetch, { wipeLocalFirst = false, silent = false } = {}) {
  try {
    const stRes = await bankFetch('/status', BANK_STATUS_TIMEOUT_MS);
    if (stRes.status === 401) {
      S.bank.state = 'unauth';
      if (!silent) S.bank.msg = 'Token backend mancante o non valido.';
      return;
    }
    const stData = await stRes.json().catch(() => null);
    if (!stRes.ok || !stData || !stData.ok) {
      S.bank.state = 'unreachable';
      if (!silent) S.bank.msg = 'Server non raggiungibile';
      return;
    }
    S.bank.state = 'ok';
    S.bank.linked = Boolean(stData.linked);
    S.bank.bank = stData.bank || S.bank.bank || 'Banca';
    S.bank.linkedAt = stData.linked_at || S.bank.linkedAt || '';
    S.bank.txCount = typeof stData.tx_count === 'number' ? stData.tx_count : S.bank.txCount;
    const newLastFetch = stData.last_fetch || '';
    if (newLastFetch) S.bank.lastFetch = newLastFetch;

    if (newLastFetch && newLastFetch !== prevLastFetch) {
      const cacheRes = await bankFetch('/transactions', BANK_TX_TIMEOUT_MS);
      if (cacheRes.status === 401) {
        S.bank.state = 'unauth';
        if (!silent) S.bank.msg = 'Token backend mancante o non valido.';
        return;
      }
      const cacheData = await cacheRes.json().catch(() => null);
      if (cacheRes.ok && cacheData && cacheData.ok && Array.isArray(cacheData.transactions)) {
        applyBankTransactions(cacheData, { wipeLocalFirst, silent });
        return;
      }
      if (!silent) S.bank.msg = cacheData?.error || 'Sincronizzazione completata sul server: riprova per leggere i nuovi movimenti.';
      return;
    }

    if (!silent) S.bank.msg = 'Sincronizzazione ancora in corso sul server. Riprova tra qualche minuto.';
  } catch {
    S.bank.state = 'unreachable';
    if (!silent) S.bank.msg = 'Server non raggiungibile';
  }
}

async function syncBank({ force = false, silent = false, wipeLocalFirst = false } = {}) {
  if (S.bank.syncing) return;
  S.bank.syncing = true;
  const prevLastFetch = S.bank.lastFetch || store.lastBankSync || '';
  if (!silent) { S.bank.msg = ''; render(); }
  try {
    const res = await bankFetch(`/transactions${force ? '?force=1' : ''}`, BANK_TX_TIMEOUT_MS);
    if (res.status === 401) {
      S.bank.state = 'unauth';
      if (!silent) S.bank.msg = 'Token backend mancante o non valido.';
      return;
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok || !Array.isArray(data.transactions)) {
      if (force && !res.ok && !data?.error) {
        await recoverForcedBankSync(prevLastFetch, { wipeLocalFirst, silent });
        return;
      }
      if (!silent) S.bank.msg = data?.error || 'Server non raggiungibile';
      if (!res.ok && !data?.error) S.bank.state = 'unreachable';
      return;
    }

    applyBankTransactions(data, { wipeLocalFirst, silent });
  } catch {
    if (force) {
      await recoverForcedBankSync(prevLastFetch, { wipeLocalFirst, silent });
    } else {
      S.bank.state = 'unreachable';
      if (!silent) S.bank.msg = 'Server non raggiungibile';
    }
  } finally {
    S.bank.syncing = false;
    if (!silent || S.tab === 'account' || S.tab === 'dash') render();
  }
}

function requestManualBankSync() {
  if (S.bank.syncing) return;
  if (store.tx.length > 0 && !store.bankMigrated) {
    S.bank.confirmMigrate = true;
    render();
    return;
  }
  syncBank({ force: true, silent: false, wipeLocalFirst: false });
}

/* ---------- Import e classificazione AI ---------- */
async function doImport(files) {
  const have = store.tx, byKey = new Map(have.map(t => [t.key, t])); let added = 0, err = '';
  const targetAcc = $('#imp-acc')?.value || S.accountId || store.accounts[0]?.id || 'default';
  const acc = accById(targetAcc);
  for (const f of files) {
    try {
      const dup = {};
      for (const t of await parseFile(f)) {
        const base = `${targetAcc}|${t.date}|${t.amount}|${t.description}`, key = `${base}#${dup[base] = (dup[base] || 0) + 1}`;
        const legacyKey = `${t.date}|${t.amount}|${t.description}#${dup[base]}`;
        const old = byKey.get(key) || byKey.get(legacyKey); if (old) { old.name ||= t.name; continue; }
        const n = normalizeTx({
          ...t,
          accountId: targetAcc,
          currency: acc?.currency || 'EUR',
          seen: false,
          key,
          id: crypto.randomUUID(),
          category: categorize(t, store.learned, store.rules),
        }, acc?.currency || 'EUR');
        have.push(n); byKey.set(key, n); added++;
      }
    } catch (e) { err += `${f.name}: ${e.message}. `; }
  }
  { const lr = applyLearnedRules(have, store.learned); store.tx = applyRecurringDetection(lr.tx).tx; }
  if (added) S.month = periodOf(have.map(t => t.date).sort().pop(), startDay());
  $('#msg').textContent = `${added} nuovi movimenti importati. ${err}`;
}

async function runAIClassify() {
  const msg = $('#ai-msg') || $('#msg');
  if (!store.aiKey) { if (msg) msg.textContent = 'Inserisci prima la Gemini API Key.'; return; }
  const tx = store.tx;
  const uniq = new Map();
  for (const t of tx) {
    if (t.category !== 'Altro' || isTransfer(t)) continue;
    const k = merchantKey(t);
    if (k && !uniq.has(k)) uniq.set(k, { key: k, name: t.name || t.description, amount: t.amount });
  }
  if (!uniq.size) { if (msg) msg.textContent = 'Nessun movimento sconosciuto da classificare.'; return; }
  if (msg) msg.textContent = `Classificazione AI in corso (${uniq.size} esercenti)...`;
  try {
    const res = await classifyWithGemini([...uniq.values()], Object.keys(CATEGORIES), store.aiKey);
    const count = Object.keys(res).length;
    if (count) {
      const l = { ...store.learned, ...res };
      store.learned = l;
      store.tx = tx.map(t => t.category === 'Altro' && !isTransfer(t) && !t.catManual ? { ...t, category: categorize(t, l, store.rules) } : t);
      render();
    }
    const m2 = $('#ai-msg') || $('#msg');
    if (m2) m2.textContent = count ? `AI ha classificato ${count} esercenti e li ha memorizzati.` : 'Nessun esercente classificato con certezza.';
  } catch (e) {
    const m2 = $('#ai-msg') || $('#msg');
    if (m2) m2.textContent = e.message;
  }
}

// Propone l'elenco dei movimenti simili dello stesso commerciante con categoria
// diversa (ordinati per vicinanza di importo, tutti spuntati di default):
// senza conferma esplicita non viene creata nessuna regola e nessun altro
// movimento viene toccato.
function queueCategoryConfirm(txList, t, c) {
  const others = similarMerchantTxs(txList, t, c);
  if (!others.length) { S.catConfirm = null; return; }
  const merchant = String(t.name || merchantKey(t) || '').trim();
  const items = others.map(x => ({
    id: x.id,
    date: x.date,
    name: x.name || x.description || merchant || 'Movimento',
    amount: Number(x.amount) || 0,
    category: x.category || 'Altro',
  }));
  const ids = items.map(x => x.id);
  S.catConfirm = { tx: t, category: c, merchant, items, ids, selectedIds: [...ids] };
}

// Cambio categoria manuale: si applica SOLO a questa transazione (catManual).
// Nessuna regola viene creata o aggiornata in silenzio, nessuna riapplicazione
// automatica agli altri movimenti.
function applyCategory(tx, t, c) {
  const updated = { ...t, category: c, catManual: true };
  const nextTx = tx.map(x => x.id === t.id ? updated : x);
  store.tx = nextTx;
  queueCategoryConfirm(nextTx, updated, c);
}

// Conferma esplicita «Applica ai selezionati»: applica la categoria SOLO ai
// movimenti spuntati e crea/aggiorna la regola commerciante -> categoria SOLO
// se tutti i candidati proposti sono stati selezionati.
function confirmApplyCategorySelected() {
  const cc = S.catConfirm;
  S.catConfirm = null;
  if (!cc) { render(); return; }
  const res = applySimilarCategorySelection({
    txs: store.tx,
    learned: store.learned,
    tx: cc.tx,
    category: cc.category,
    candidateIds: cc.ids,
    selectedIds: cc.selectedIds,
  });
  if (res.ruleLearned) store.learned = res.learned;
  if (res.appliedCount > 0) store.tx = res.tx;
  render();
}

function saveTxDraft() {
  const d = S.draft;
  if (!d) return;
  const a = toNum(d.amountStr);
  if (isNaN(a) || a <= 0) {
    d.err = 'Inserisci un importo valido maggiore di zero';
    render();
    $('#df-amt')?.focus();
    return;
  }
  const signed = (d.kind === 'expense' ? -1 : 1) * Math.abs(a);
  const acc = accById(d.accountId);
  if (d.kind === 'transfer') {
    // Trasferimento accoppiato (v0.21): servono origine e destinazione diverse.
    const destId = d.destAccountId || '';
    const cleanName = d.name.trim() || 'Trasferimento';
    if (d.mode === 'edit') {
      const tx = store.tx, t = tx.find(x => x.id === d.id);
      const peer = t ? transferPeerOf(tx, t) : null;
      if (peer) {
        if (!destId || destId === (acc?.id || '')) { d.err = 'Scegli un conto di destinazione diverso dall\'origine'; render(); return; }
        const origin = t.amount < 0 ? t : peer, dest = t.amount < 0 ? peer : t;
        for (const x of [origin, dest]) { x.name = cleanName; x.description = cleanName; x.date = d.date; x.tags = [...d.tags]; x.note = d.note; x.type = 'transfer'; }
        origin.amount = -Math.abs(a); origin.accountId = acc?.id || origin.accountId;
        dest.amount = Math.abs(a); dest.accountId = destId;
        store.tx = tx;
      } else if (t && destId && destId !== (acc?.id || '')) {
        // Singolo preesistente + destinazione scelta: diventa una coppia.
        const pair = makeTransferPair({ date: d.date, amount: Math.abs(a), name: cleanName, fromAccountId: acc?.id || t.accountId, toAccountId: destId, currency: acc?.currency || 'EUR', tags: d.tags, note: d.note }, () => crypto.randomUUID());
        if (!pair) { d.err = 'Trasferimento non valido'; render(); return; }
        const inn = pair[1];
        t.amount = -Math.abs(a); t.date = d.date; t.name = cleanName; t.description = cleanName; t.accountId = acc?.id || t.accountId; t.type = 'transfer'; t.transferId = inn.transferId; t.transferPeer = inn.id; inn.transferPeer = t.id;
        store.tx = [...tx, inn];
      } else if (t) {
        // Singolo senza destinazione: resta com'era (segno invariato).
        t.name = cleanName; t.date = d.date; t.accountId = acc?.id || t.accountId; t.tags = [...d.tags]; t.note = d.note; t.amount = (t.amount < 0 ? -1 : 1) * Math.abs(a); t.type = 'transfer';
        store.tx = tx;
      }
      S.month = periodOf(d.date, startDay());
    } else {
      if (!destId || destId === (acc?.id || '')) { d.err = 'Scegli un conto di destinazione diverso dall\'origine'; render(); return; }
      const pair = makeTransferPair({ date: d.date, amount: Math.abs(a), name: cleanName, fromAccountId: acc?.id || 'default', toAccountId: destId, currency: acc?.currency || 'EUR', tags: d.tags, note: d.note }, () => crypto.randomUUID());
      if (!pair) { d.err = 'Trasferimento non valido'; render(); return; }
      store.tx = [...store.tx, ...pair];
      S.month = periodOf(d.date, startDay());
    }
    S.draft = null;
    popScreen();
    return;
  }
  if (d.mode === 'new') {
    const cleanName = d.name.trim() || 'Movimento manuale';
    const t = normalizeTx({
      id: crypto.randomUUID(),
      key: 'manual-' + crypto.randomUUID(),
      date: d.date,
      amount: signed,
      name: cleanName,
      description: cleanName,
      category: d.category,
      accountId: acc?.id || 'default',
      currency: acc?.currency || 'EUR',
      tags: d.tags,
      note: d.note,
      starred: d.starred,
      isRecurring: d.isRecurring,
      excludeFromStats: d.excludeFromStats,
      catManual: true,
      recManual: true,
      seen: true,
    }, acc?.currency || 'EUR');
    const nextTx = [...store.tx, t];
    store.tx = nextTx;
    S.month = periodOf(t.date, startDay());
    if (d.catTouched) queueCategoryConfirm(nextTx, t, t.category);
  } else {
    const tx = store.tx, t = tx.find(x => x.id === d.id);
    if (t) {
      if (isTransfer(t) && t.transferId) { const peer = transferPeerOf(tx, t); if (peer) { delete peer.type; delete peer.transferId; delete peer.transferPeer; } delete t.transferId; delete t.transferPeer; }
      t.name = d.name.trim() || t.description;
      t.amount = signed;
      t.date = d.date;
      t.accountId = acc?.id || t.accountId;
      t.currency = acc?.currency || t.currency || 'EUR';
      t.tags = [...d.tags];
      t.note = d.note;
      t.starred = d.starred;
      if (t.isRecurring !== d.isRecurring) t.recManual = true;
      t.isRecurring = d.isRecurring;
      t.excludeFromStats = d.excludeFromStats;
      if (d.category !== t.category) applyCategory(tx, t, d.category);
      else store.tx = tx;
    }
  }
  S.draft = null;
  popScreen();
}

function render() {
  const sc = curScreen();
  document.body.classList.toggle('subscreen', Boolean(sc));
  $('#nav').innerHTML = sc ? '' : nav();
  if (!sc) {
    $('#view').innerHTML = { overview, dash, plan, account }[S.tab]() + migrationModal() + catConfirmModal();
    return;
  }
  const views = {
    txDetail: () => txDetailScreen(sc.id),
    txForm: txFormScreen,
    picker: () => pickerScreen(sc),
    datePicker: () => datePickerScreen(sc),
    noteEditor: () => noteEditorScreen(sc),
    tagsEditor: () => tagsEditorScreen(sc),
    txSplit: txSplitScreen,
    accEdit: accEditScreen,
    sectionList: () => sectionListScreen(sc),
    nd: ndScreen,
    ndset: ndSettingsScreen,
    budPlanEdit: budPlanEditScreen,
    recEdit: recEditScreen,
    goalEdit: goalEditScreen,
  };
  $('#view').innerHTML = (views[sc.type] || dash)() + migrationModal() + catConfirmModal();
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (S.catConfirm) { e.preventDefault(); S.catConfirm = null; render(); }
    else if (S.bank.confirmMigrate) { e.preventDefault(); S.bank.confirmMigrate = false; render(); }
    else if (S.stack.length) { e.preventDefault(); popScreen(); }
  }
});

document.addEventListener('click', e => {
  const b = e.target.closest('button, [data-pct]');
  if (!b) return;
  const d = b.dataset || {};

  if (d.back) { popScreen(); }
  else if (d.tab) { S.stack = []; S.tab = d.tab; S.selectMode = false; S.selectedIds = []; S.savingFilter = false; render(); scrollTo(0, 0); }
  else if (d.m) { S.month = shiftM(S.month, +d.m); render(); }
  else if (d.pickacc) pushScreen({ type: 'picker', title: 'Wallet', target: 'globalAcc' });
  else if (d.pickmonth) pushScreen({ type: 'picker', title: 'Periodo', target: 'globalMonth' });
  else if (d.pickfilter) {
    const map = { type: ['Tipo movimento', 'filterType'], cat: ['Categoria', 'filterCat'], tag: ['Tag', 'filterTag'] };
    const [title, target] = map[d.pickfilter];
    pushScreen({ type: 'picker', title, target, q: '' });
  }
  else if (d.togglestarfilter) { S.fStar = !S.fStar; render(); }
  else if (d.toggleunseenfilter) { S.fUnseen = !S.fUnseen; render(); }
  else if (d.clearfilters) { S.q = ''; S.fType = 'all'; S.fCat = ''; S.fTag = ''; S.fStar = false; S.fUnseen = false; render(); }
  else if (d.selectmode) { S.selectMode = true; render(); }
  else if (d.selectexit) { S.selectMode = false; S.selectedIds = []; render(); }
  else if (d.selecttx) { S.selectedIds = S.selectedIds.includes(d.selecttx) ? S.selectedIds.filter(x => x !== d.selecttx) : [...S.selectedIds, d.selecttx]; render(); }
  else if (d.bulkcat) { if (S.selectedIds.length) pushScreen({ type: 'picker', title: 'Categoria', target: 'bulkCat', q: '' }); }
  else if (d.bulkseen) { if (S.selectedIds.length) store.tx = bulkMarkSeen(store.tx, S.selectedIds); S.selectMode = false; S.selectedIds = []; render(); }
  else if (d.savefilter) { S.savingFilter = true; render(); }
  else if (d.savefiltercancel) { S.savingFilter = false; render(); }
  else if (d.savefilterconfirm) {
    const name = ($('#sf-name')?.value || '').trim();
    if (name) store.savedFilters = [...(Array.isArray(store.savedFilters) ? store.savedFilters : []), { id: crypto.randomUUID(), name, filter: serializeFilter({ q: S.q, type: S.fType, category: S.fCat, tag: S.fTag, starred: S.fStar, unseen: S.fUnseen }) }];
    S.savingFilter = false; render();
  }
  else if (d.applyfilter) {
    const f = (Array.isArray(store.savedFilters) ? store.savedFilters : []).find(x => x.id === d.applyfilter);
    if (f) { const p = deserializeFilter(f.filter); S.q = p.q; S.fType = p.type; S.fCat = p.category; S.fTag = p.tag; S.fStar = p.starred; S.fUnseen = p.unseen; }
    render();
  }
  else if (d.delfilter) { store.savedFilters = (Array.isArray(store.savedFilters) ? store.savedFilters : []).filter(x => x.id !== d.delfilter); render(); }
  else if (d.dismissalert) { const cur = Array.isArray(store.dismissedAlerts) ? store.dismissedAlerts : []; if (!cur.includes(d.dismissalert)) store.dismissedAlerts = [...cur, d.dismissalert]; render(); }
  else if (d.tx) {
    const tx = store.tx, t = tx.find(x => x.id === d.tx);
    if (t && t.seen === false) { t.seen = true; store.tx = tx; }
    pushScreen({ type: 'txDetail', id: d.tx });
  }
  else if (d.pickdetailcat) pushScreen({ type: 'picker', title: 'Categoria', target: 'detailCat', txId: d.pickdetailcat, q: '' });
  else if (d.edittx) openTxForm(d.edittx);
  else if (d.add) openTxForm(null);
  else if (d.dfkind && S.draft) { S.draft.kind = d.dfkind; render(); }
  else if (d.dftoggle && S.draft) { S.draft[d.dftoggle] = !S.draft[d.dftoggle]; render(); }
  else if (d.pickdraft && S.draft) {
    pushScreen(d.pickdraft === 'cat'
      ? { type: 'picker', title: 'Categoria', target: 'draftCat', q: '' }
      : d.pickdraft === 'dest'
        ? { type: 'picker', title: 'Conto destinazione', target: 'draftDestAcc' }
        : { type: 'picker', title: 'Wallet', target: 'draftAcc' });
  }
  else if (d.pickdate && S.draft) pushScreen({ type: 'datePicker', ym: S.draft.date.slice(0, 7) });
  else if (d.calm) { const sc = curScreen(); if (sc) { sc.ym = shiftM(sc.ym, +d.calm); render(); } }
  else if (d.setdate && S.draft) { S.draft.date = d.setdate; popScreen(); }
  else if (b.id === 'df-save') saveTxDraft();
  else if (d.pickval !== undefined) {
    const sc = curScreen();
    if (!sc) return;
    const v = d.pickval;
    if (sc.target === 'globalAcc') S.accountId = v;
    else if (sc.target === 'globalMonth') S.month = v;
    else if (sc.target === 'draftAcc' && S.draft) S.draft.accountId = v;
    else if (sc.target === 'draftDestAcc' && S.draft) S.draft.destAccountId = v;
    else if (sc.target === 'draftCat' && S.draft) { S.draft.category = v; S.draft.catTouched = true; }
    else if (sc.target === 'splitCat' && S.splitDraft) S.splitDraft.category = v;
    else if (sc.target === 'recCat' && S.recDraft) S.recDraft.categoria = v;
    else if (sc.target === 'recAcc' && S.recDraft) S.recDraft.accountId = v;
    else if (sc.target === 'filterType') S.fType = v;
    else if (sc.target === 'filterCat') S.fCat = v;
    else if (sc.target === 'filterTag') S.fTag = v;
    else if (sc.target === 'bulkCat') { if (v) { store.tx = bulkSetCategory(store.tx, S.selectedIds, v); S.selectMode = false; S.selectedIds = []; } }
    else if (sc.target === 'detailCat') { const tx = store.tx, t = tx.find(x => x.id === sc.txId); if (t && v && v !== t.category) applyCategory(tx, t, v); }
    popScreen();
  }
  else if (d.txact) {
    const tx = store.tx, t = tx.find(x => x.id === d.id);
    if (!t) return;
    if (d.txact === 'star') t.starred = !t.starred;
    else if (d.txact === 'recurring') { t.isRecurring = !t.isRecurring; t.recManual = true; }
    else if (d.txact === 'exclude') t.excludeFromStats = !t.excludeFromStats;
    else if (d.txact === 'seen') t.seen = t.seen === false;
    else if (d.txact === 'transfer') { if (isTransfer(t)) { const peer = transferPeerOf(tx, t); if (peer && t.transferId) { delete peer.type; delete peer.transferId; delete peer.transferPeer; delete t.transferId; delete t.transferPeer; } delete t.type; } else t.type = 'transfer'; }
    store.tx = tx;
    render();
  }
  else if (d.opennotes) {
    if (d.opennotes === 'draft' && S.draft) { S.noteDraft = S.draft.note || ''; pushScreen({ type: 'noteEditor', target: 'draft' }); }
    else { const t = store.tx.find(x => x.id === d.id); if (t) { S.noteDraft = t.note || ''; pushScreen({ type: 'noteEditor', target: 'tx', id: t.id }); } }
  }
  else if (d.savenote) {
    const val = ($('#nt-text')?.value || '').trim();
    if (d.savenote === 'draft' && S.draft) S.draft.note = val;
    else { const tx = store.tx, t = tx.find(x => x.id === d.id); if (t) { t.note = val; store.tx = tx; } }
    popScreen();
  }
  else if (d.opentags) {
    if (d.opentags === 'draft' && S.draft) { S.tagDraft = [...S.draft.tags]; pushScreen({ type: 'tagsEditor', target: 'draft' }); }
    else { const t = store.tx.find(x => x.id === d.id); if (t) { S.tagDraft = [...(t.tags || [])]; pushScreen({ type: 'tagsEditor', target: 'tx', id: t.id }); } }
  }
  else if (b.id === 'tg-add') {
    const added = parseTags($('#tg-new')?.value || '');
    if (added.length) { S.tagDraft = [...new Set([...S.tagDraft, ...added])]; render(); }
  }
  else if (d.toggletag) {
    S.tagDraft = S.tagDraft.includes(d.toggletag) ? S.tagDraft.filter(x => x !== d.toggletag) : [...S.tagDraft, d.toggletag];
    render();
  }
  else if (d.savetags) {
    const pending = parseTags($('#tg-new')?.value || '');
    const finalTags = [...new Set([...S.tagDraft, ...pending])];
    if (d.savetags === 'draft' && S.draft) S.draft.tags = finalTags;
    else { const tx = store.tx, t = tx.find(x => x.id === d.id); if (t) { t.tags = finalTags; store.tx = tx; } }
    popScreen();
  }
  else if (d.opensplit) {
    const t = store.tx.find(x => x.id === d.opensplit);
    if (t) { S.splitDraft = { id: t.id, amountStr: '', category: t.category, err: '' }; pushScreen({ type: 'txSplit' }); }
  }
  else if (d.picksplitcat) pushScreen({ type: 'picker', title: 'Categoria', target: 'splitCat', q: '' });
  else if (b.id === 'sp-save' && S.splitDraft) {
    const tx = store.tx, t = tx.find(x => x.id === S.splitDraft.id);
    const parts = t && splitTx(t, toNum(S.splitDraft.amountStr), S.splitDraft.category, crypto.randomUUID());
    if (!parts) { S.splitDraft.err = 'Inserisci un importo positivo inferiore al totale del movimento'; render(); return; }
    store.tx = [...tx.filter(x => x.id !== t.id), ...parts];
    S.splitDraft = null;
    popScreen();
  }
  else if (b.id === 'add-receipt') $('#rc-file')?.click();
  else if (d.delreceipt) { const tx = store.tx, t = tx.find(x => x.id === d.delreceipt); if (t) { delete t.receipt; store.tx = tx; render(); } }
  else if (d.del && confirm('Eliminare definitivamente questo movimento?')) {
    // Cancellazione accoppiata (v0.21): un gemello porta via anche l'altro.
    store.tx = removeTxWithPeer(store.tx, d.del);
    popScreen();
  }
  else if (d.addacc) { S.accDraft = { id: '', name: '', type: 'bank', initStr: '0', err: '' }; pushScreen({ type: 'accEdit' }); }
  else if (d.editacc) {
    const a = store.accounts.find(x => x.id === d.editacc);
    if (a) { S.accDraft = { id: a.id, name: a.name, type: a.type || 'bank', initStr: String(a.initialBalance || 0).replace('.', ','), err: '' }; pushScreen({ type: 'accEdit' }); }
  }
  else if (d.acctype && S.accDraft) { S.accDraft.type = d.acctype; render(); }
  else if (b.id === 'ac-save' && S.accDraft) {
    const name = S.accDraft.name.trim(), init = toNum(S.accDraft.initStr) || 0;
    if (!name) { S.accDraft.err = 'Inserisci il nome del conto'; render(); return; }
    const accs = store.accounts;
    if (S.accDraft.id) { const a = accs.find(x => x.id === S.accDraft.id); if (a) { a.name = name; a.type = S.accDraft.type; a.initialBalance = init; } }
    else accs.push({ id: crypto.randomUUID(), name, type: S.accDraft.type, initialBalance: init, currency: 'EUR' });
    store.accounts = accs; S.accDraft = null; popScreen();
  }
  else if (d.delacc && store.accounts.length > 1 && confirm('Eliminare questo conto? I suoi movimenti verranno spostati sul primo conto disponibile.')) {
    const accs = store.accounts.filter(a => a.id !== d.delacc), fallback = accs[0].id;
    store.accounts = accs;
    store.tx = store.tx.map(t => t.accountId === d.delacc ? { ...t, accountId: fallback } : t);
    if (S.accountId === d.delacc) S.accountId = '';
    S.accDraft = null; popScreen();
  }
  else if (d.labeldetail) pushScreen({ type: 'sectionList', title: d.labeldetail === 'unlabeled' ? 'Senza etichetta' : LABEL_NAMES[d.labeldetail], sel: { label: d.labeldetail === 'unlabeled' ? null : d.labeldetail } });
  else if (d.catdetail) pushScreen({ type: 'sectionList', title: d.catdetail, sel: { category: d.catdetail } });
  else if (d.nd) { S.ndErr = ''; pushScreen({ type: 'nd' }); }
  else if (d.ndset) { S.ndErr = ''; pushScreen({ type: 'ndset' }); }
  else if (d.ndsave) {
    const sv = Math.round(+($('#nd-p-save')?.value)), fx = Math.round(+($('#nd-p-fixed')?.value)), fn = Math.round(+($('#nd-p-fun')?.value));
    if ([sv, fx, fn].some(v => Number.isNaN(v) || v < 0) || sv + fx + fn !== 100) { S.ndErr = `La somma deve fare 100 (ora fa ${[sv, fx, fn].filter(v => !Number.isNaN(v)).reduce((a, b) => a + b, 0)}).`; render(); return; }
    S.ndErr = '';
    store.settings = { ...store.settings, splitPct: { save: sv, fixed: fx, fun: fn } };
    render();
  }
  else if (d.addbudplan) { S.bpDraft = { id: null, nome: '', limitStr: '', alertStr: '80', categorie: [], err: '' }; pushScreen({ type: 'budPlanEdit' }); }
  else if (d.budplan) {
    const b = store.budgetPlans.find(x => x.id === d.budplan);
    if (b) { S.bpDraft = { id: b.id, nome: b.nome, limitStr: String(b.limit).replace('.', ','), alertStr: String(b.alert || 80), categorie: [...(b.categorie || [])], err: '' }; pushScreen({ type: 'budPlanEdit' }); }
  }
  else if (d.bpcat && S.bpDraft) { S.bpDraft.categorie = S.bpDraft.categorie.includes(d.bpcat) ? S.bpDraft.categorie.filter(c => c !== d.bpcat) : [...S.bpDraft.categorie, d.bpcat]; render(); }
  else if (b.id === 'bp-save' && S.bpDraft) {
    const nome = S.bpDraft.nome.trim(), a = toNum(S.bpDraft.limitStr), al = Math.min(100, Math.max(1, parseInt(S.bpDraft.alertStr) || 80));
    if (!nome) { S.bpDraft.err = 'Inserisci il nome del budget'; render(); return; }
    if (isNaN(a) || a <= 0) { S.bpDraft.err = 'Inserisci un importo mensile maggiore di zero'; render(); return; }
    if (!S.bpDraft.categorie.length) { S.bpDraft.err = 'Scegli almeno una categoria'; render(); return; }
    const plans = store.budgetPlans;
    if (S.bpDraft.id) { const x = plans.find(p => p.id === S.bpDraft.id); if (x) { x.nome = nome; x.limit = a; x.alert = al; x.categorie = [...S.bpDraft.categorie]; } }
    else plans.push({ id: crypto.randomUUID(), nome, categorie: [...S.bpDraft.categorie], limit: a, alert: al });
    store.budgetPlans = plans; S.bpDraft = null; popScreen();
  }
  else if (d.delbp) { store.budgetPlans = store.budgetPlans.filter(x => x.id !== d.delbp); S.bpDraft = null; popScreen(); }
  else if (d.addrec) { S.recDraft = { id: null, nome: '', kind: 'expense', amountStr: '', giornoStr: '1', cadence: 'monthly', dateStr: new Date().toISOString().slice(0, 10), categoria: 'Bollette e utenze', accountId: S.accountId || store.accounts[0]?.id || 'default', attiva: true, err: '' }; pushScreen({ type: 'recEdit' }); }
  else if (d.rec) {
    const r = store.recurrents.find(x => x.id === d.rec);
    if (r) { S.recDraft = { id: r.id, nome: r.nome, kind: r.amount < 0 ? 'expense' : 'income', amountStr: fmtAmt(Math.abs(r.amount)), giornoStr: String(r.giorno || 1), cadence: normalizeRecurrent(r).cadence, dateStr: r.date || '', categoria: r.categoria, accountId: r.accountId || store.accounts[0]?.id || 'default', attiva: r.attiva !== false, err: '' }; pushScreen({ type: 'recEdit' }); }
  }
  else if (d.rckind && S.recDraft) { S.recDraft.kind = d.rckind; render(); }
  else if (d.rccadence && S.recDraft) { S.recDraft.cadence = d.rccadence; render(); }
  else if (d.rctoggle && S.recDraft) { S.recDraft.attiva = !S.recDraft.attiva; render(); }
  else if (d.pickrec && S.recDraft) pushScreen(d.pickrec === 'cat' ? { type: 'picker', title: 'Categoria', target: 'recCat', q: '' } : { type: 'picker', title: 'Conto', target: 'recAcc' });
  else if (b.id === 'rc-save' && S.recDraft) {
    const nome = S.recDraft.nome.trim(), a = toNum(S.recDraft.amountStr);
    const once = S.recDraft.cadence === 'once';
    const date = once ? String(S.recDraft.dateStr || '') : null;
    const g = once ? (+String(date).slice(8, 10) || 0) : Math.min(31, Math.max(1, parseInt(S.recDraft.giornoStr) || 0));
    if (!nome) { S.recDraft.err = 'Inserisci il nome della ricorrente'; render(); return; }
    if (isNaN(a) || a <= 0) { S.recDraft.err = 'Inserisci un importo maggiore di zero'; render(); return; }
    if (once && !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) { S.recDraft.err = 'Inserisci la data della spesa una-tantum'; render(); return; }
    if (!once && !g) { S.recDraft.err = 'Inserisci il giorno del mese (1-31)'; render(); return; }
    const amount = (S.recDraft.kind === 'expense' ? -1 : 1) * Math.abs(a);
    const recs = store.recurrents;
    if (S.recDraft.id) { const x = recs.find(p => p.id === S.recDraft.id); if (x) { x.nome = nome; x.amount = amount; x.giorno = g; x.categoria = S.recDraft.categoria; x.accountId = S.recDraft.accountId; x.attiva = S.recDraft.attiva; x.cadence = once ? 'once' : 'monthly'; x.date = date; } }
    else recs.push({ id: crypto.randomUUID(), nome, categoria: S.recDraft.categoria, amount, giorno: g, accountId: S.recDraft.accountId, attiva: S.recDraft.attiva, cadence: once ? 'once' : 'monthly', date });
    store.recurrents = recs; S.recDraft = null; popScreen();
  }
  else if (d.delrec) { store.recurrents = store.recurrents.filter(x => x.id !== d.delrec); S.recDraft = null; popScreen(); }
  else if (d.addgoal) { S.goalDraft = { id: null, nome: '', targetStr: '', contribStr: '', err: '' }; pushScreen({ type: 'goalEdit' }); }
  else if (d.goal) {
    const g = store.goals.find(x => x.id === d.goal);
    if (g) { S.goalDraft = { id: g.id, nome: g.nome, targetStr: String(g.target).replace('.', ','), contribStr: '', err: '' }; pushScreen({ type: 'goalEdit' }); }
  }
  else if (b.id === 'goal-save' && S.goalDraft) {
    const nome = S.goalDraft.nome.trim(), a = toNum(S.goalDraft.targetStr);
    if (!nome) { S.goalDraft.err = 'Inserisci il nome dell\'obiettivo'; render(); return; }
    if (isNaN(a) || a <= 0) { S.goalDraft.err = 'Inserisci un importo obiettivo maggiore di zero'; render(); return; }
    const goals = store.goals;
    if (S.goalDraft.id) { const x = goals.find(p => p.id === S.goalDraft.id); if (x) { x.nome = nome; x.target = a; } }
    else goals.push({ id: crypto.randomUUID(), nome, target: a, saved: 0, createdAt: new Date().toISOString().slice(0, 10) });
    store.goals = goals; S.goalDraft = null; popScreen();
  }
  else if ((d.goaladd || d.goalsub) && S.goalDraft?.id) {
    const a = toNum(S.goalDraft.contribStr);
    if (isNaN(a) || a <= 0) { S.goalDraft.err = 'Inserisci un importo maggiore di zero'; render(); return; }
    S.goalDraft.err = '';
    store.goals = store.goals.map(g => g.id === S.goalDraft.id ? applyGoalContribution(g, d.goaladd ? Math.abs(a) : -Math.abs(a)) : g);
    S.goalDraft.contribStr = '';
    render();
  }
  else if (d.delgoal) { store.goals = store.goals.filter(x => x.id !== d.delgoal); S.goalDraft = null; popScreen(); }
  else if (b.id === 'bank-sync') requestManualBankSync();
  else if (d.bankmig === 'cancel') { S.bank.confirmMigrate = false; render(); }
  else if (d.bankmig === 'confirm') { S.bank.confirmMigrate = false; syncBank({ force: true, silent: false, wipeLocalFirst: true }); }
  else if (d.catconfirm === 'only') { S.catConfirm = null; render(); }
  else if (d.catconfirm === 'selected') confirmApplyCategorySelected();
  else if (b.id === 'bk-savetoken') { store.bankUrl = ($('#bk-url')?.value || '').trim(); store.bankToken = ($('#bk-token')?.value || '').trim(); S.bank.state = 'idle'; S.bank.msg = ''; render(); }
  else if (b.id === 'save-payer') { store.settings = { ...store.settings, salaryPayer: ($('#set-payer')?.value || '').trim() }; render(); }
  else if (b.id === 'pick') $('#file').click();
  else if (b.id === 'exp-csv') download(`movimenti-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(store.tx), 'text/csv');
  else if (b.id === 'exp-json') download(`purrse-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ tx: store.tx, accounts: store.accounts, learned: store.learned, rules: store.rules, budgets: store.budgets, budgetPlans: store.budgetPlans, recurrents: store.recurrents, goals: store.goals, customCats: store.customCats, settings: store.settings, assets: store.assets, lastBankSync: store.lastBankSync, bankMigrated: store.bankMigrated }, null, 1), 'application/json');
  else if (b.id === 'imp-json') $('#bk-file').click();
  else if (b.id === 'add-asset') { const a = toNum($('#a-amt').value), n = $('#a-name').value.trim(); if (!n || isNaN(a)) return; store.assets = [...store.assets, { id: crypto.randomUUID(), name: n, value: a }]; render(); }
  else if (d.delasset) { store.assets = store.assets.filter(a => a.id !== d.delasset); render(); }
  else if (b.id === 'add-cat') {
    const n = $('#c-name').value.trim(); if (!n || CATEGORIES[n]) return;
    const cc = { ...store.customCats, [n]: { color: $('#c-color').value, icon: 'dots', group: 'Altro', sub: 'Categoria personalizzata' } };
    store.customCats = cc; Object.assign(CATEGORIES, cc); render();
  }
  else if (d.delcat) { const cc = { ...store.customCats }; delete cc[d.delcat]; store.customCats = cc; delete CATEGORIES[d.delcat]; render(); }
  else if (b.id === 'ai-run') runAIClassify();
  else if (b.id === 'add-rule') {
    const p = $('#r-pat').value.trim(), c = $('#r-cat').value;
    if (!p || !c) return;
    const rules = [...store.rules, { pattern: p, category: c }];
    store.rules = rules;
    store.tx = store.tx.map(t => (t.key?.startsWith('manual-') || t.catManual) ? t : { ...t, category: categorize(t, store.learned, rules) });
    render();
  }
  else if (d.delrule !== undefined) { store.rules = store.rules.filter((_, i) => i !== +d.delrule); render(); }
  else if (d.theme) { store.settings = { ...store.settings, theme: d.theme }; applyTheme(); render(); }
  else if (b.id === 'recat') { store.tx = store.tx.map(t => (t.key?.startsWith('manual-') || t.catManual) ? t : { ...t, category: categorize(t, store.learned, store.rules) }); $('#msg').textContent = 'Categorie aggiornate.'; }
  else if (b.id === 'wipe' && confirm('Cancellare tutti i dati?')) { store.tx = []; store.accounts = []; store.learned = {}; store.rules = []; store.budgets = {}; store.budgetPlans = []; store.recurrents = []; store.goals = []; store.customCats = {}; store.assets = []; store.settings = { startDay: 1 }; store.lastBankSync = ''; store.bankMigrated = false; const m = ensureAccounts([], []); store.accounts = m.accounts; S.accountId = ''; render(); }
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { S.q = t.value; const p = t.selectionStart; render(); const i = $('#q'); i.focus(); i.setSelectionRange(p, p); }
  else if (t.id === 'pk-q') { const sc = curScreen(); if (sc) { sc.q = t.value; const p = t.selectionStart; render(); const i = $('#pk-q'); i.focus(); i.setSelectionRange(p, p); } }
  else if (t.id === 'df-amt' && S.draft) { S.draft.amountStr = t.value; if (S.draft.err) { S.draft.err = ''; $('#df-err').textContent = ''; } }
  else if (t.id === 'df-name' && S.draft) {
    S.draft.name = t.value;
    if (S.draft.mode === 'new' && !S.draft.catTouched) {
      const sug = categorize({ name: t.value, description: t.value, amount: S.draft.kind === 'expense' ? -10 : 10 }, store.learned, store.rules);
      if (sug !== S.draft.category) {
        S.draft.category = sug;
        const lbl = $('#df-catlbl'), bdg = $('#df-catbadge');
        if (lbl) lbl.textContent = sug;
        if (bdg) bdg.innerHTML = badge(cat(sug).icon, cat(sug).color, 26);
      }
    }
  }
  else if (t.id === 'nt-text') S.noteDraft = t.value;
  else if (t.id === 'sp-amt' && S.splitDraft) S.splitDraft.amountStr = t.value;
  else if (t.id === 'ac-name' && S.accDraft) S.accDraft.name = t.value;
  else if (t.id === 'ac-init' && S.accDraft) S.accDraft.initStr = t.value;
  else if (t.id === 'bp-name' && S.bpDraft) S.bpDraft.nome = t.value;
  else if (t.id === 'bp-amt' && S.bpDraft) S.bpDraft.limitStr = t.value;
  else if (t.id === 'bp-alert' && S.bpDraft) S.bpDraft.alertStr = t.value;
  else if (t.id === 'rc-name' && S.recDraft) S.recDraft.nome = t.value;
  else if (t.id === 'rc-amt' && S.recDraft) S.recDraft.amountStr = t.value;
  else if (t.id === 'rc-day' && S.recDraft) S.recDraft.giornoStr = t.value;
  else if (t.id === 'rc-date' && S.recDraft) S.recDraft.dateStr = t.value;
  else if (t.id === 'goal-name' && S.goalDraft) S.goalDraft.nome = t.value;
  else if (t.id === 'goal-target' && S.goalDraft) S.goalDraft.targetStr = t.value;
  else if (t.id === 'goal-contrib' && S.goalDraft) S.goalDraft.contribStr = t.value;
});

document.addEventListener('change', e => {
  if (e.target.dataset && e.target.dataset.catconfirmToggle && S.catConfirm) {
    const id = e.target.dataset.catconfirmToggle;
    const set = new Set(S.catConfirm.selectedIds || []);
    if (e.target.checked) set.add(id); else set.delete(id);
    S.catConfirm.selectedIds = S.catConfirm.ids.filter(x => set.has(x));
    const selCount = S.catConfirm.selectedIds.length;
    const total = S.catConfirm.ids.length;
    const note = $('#catc-note');
    if (note) note.textContent = catConfirmNoteText(selCount, total);
    const applyBtn = $('[data-catconfirm="selected"]');
    if (applyBtn) applyBtn.disabled = selCount === 0;
  }
  else if (e.target.dataset && e.target.dataset.labfor) {
    const c = e.target.dataset.labfor, v = e.target.value;
    const ov = { ...labelOverrides() };
    if (!v || v === (CATEGORY_LABELS[c] || '')) delete ov[c]; else ov[c] = v;
    store.settings = { ...store.settings, labelOverrides: ov };
    render();
  }
  else if (e.target.id === 'file') doImport([...e.target.files]);
  else if (e.target.id === 'ai-key') { store.aiKey = e.target.value.trim(); }
  else if (e.target.id === 'ai-auto') { store.aiAuto = e.target.checked; }
  else if (e.target.id === 'bk-file') {
    e.target.files[0]?.text().then(txt => {
      try {
        const data = JSON.parse(txt);
        if (!Array.isArray(data.tx)) throw new Error('file non valido');
        const m = ensureAccounts(data.tx, data.accounts);
        store.tx = m.tx; store.accounts = m.accounts; store.learned = data.learned || {}; store.rules = data.rules || []; store.budgets = data.budgets || {};
        store.customCats = data.customCats || {}; Object.assign(CATEGORIES, store.customCats);
        store.settings = data.settings || { startDay: 1 }; store.assets = data.assets || [];
        store.budgetPlans = data.budgetPlans || []; store.recurrents = data.recurrents || []; store.goals = data.goals || [];
        if (data.lastBankSync) store.lastBankSync = data.lastBankSync;
        if (data.bankMigrated !== undefined) store.bankMigrated = Boolean(data.bankMigrated);
        S.month = periodOf(store.tx.map(t => t.date).sort().pop() || new Date().toISOString().slice(0, 10), startDay());
        render();
      } catch (err) { const m = $('#msg'); if (m) m.textContent = 'Backup non valido: ' + err.message; }
    });
  }
  else if (e.target.id === 'rc-file') {
    const f = e.target.files[0]; if (!f) return;
    const sc = curScreen();
    const id = sc?.type === 'txDetail' ? sc.id : null; if (!id) return;
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 900 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      const tx = store.tx, t = tx.find(x => x.id === id);
      if (t) { t.receipt = cv.toDataURL('image/jpeg', .72); store.tx = tx; render(); }
    };
    img.src = URL.createObjectURL(f);
  }
});

applyTheme();
render();

// Gate salute Mac (attivo SOLO su *.ts.net): verifica la raggiungibilita' del
// server all'avvio e a ogni ritorno in primo piano per evitare di mostrare dati
// locali vecchi quando Tailscale e' spento sul telefono. Su tutti gli altri host
// il comportamento resta invariato.
if (HEALTH_GATE_ACTIVE) {
  runHealthCheck({ triggerAutoSync: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') runHealthCheck({ triggerAutoSync: true });
  });
} else {
  // Auto-sync silenziosa all'avvio se l'ultima sincronizzazione ha piu' di 6 ore
  // (non parte in silenzio se esistono movimenti locali non ancora migrati: quelli richiedono conferma esplicita).
  maybeAutoSyncBank();
}

// Service worker solo sul web (http/https): nella versione desktop macOS
// l'app gira sul protocollo bilancio://, dove i service worker non sono supportati.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  const hadController = !!navigator.serviceWorker.controller;
  let updShown = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || updShown) return;
    updShown = true;
    const b = document.createElement('button');
    b.className = 'upd';
    b.textContent = 'Nuova versione disponibile · Tocca per aggiornare';
    b.addEventListener('click', () => location.reload());
    document.body.appendChild(b);
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    const check = () => reg.update().catch(() => {});
    check();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }).catch(() => {});
}
