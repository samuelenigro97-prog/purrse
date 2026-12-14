import { parseFile } from './parse.js';
import { categorize, merchantKey, CATEGORIES, CATEGORY_LABELS, LABEL_NAMES, labelForCategory } from './categorize.js';
import { classifyWithGemini } from './ai.js';
import { icon, badge } from './icons.js';
import {
  isTransfer, isExcluded, normalizeTx, formatListAmount, dayTotal,
  periodOf, filterTx, splitTx, budgetStatus, trendSeries, compareMonths,
  leftAfterFixed, toCSV, parseTags, ACCOUNT_TYPES, ensureAccounts,
  accountBalance, totalBalance, ensureBankAccount, mapBankTx,
  mergeBankTransactions, shouldAutoSyncBank, monthLabelTotals, splitTargets,
  budgetSpent, recurringStatus,
} from './logic.js';

// URL del backend banca (vedi cartella backend/ nel repo): vuoto = percorso
// /bank sullo stesso dominio dell'app, la configurazione consigliata (app e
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
  get recurrents() { return load('recurrents', '[]'); }, set recurrents(v) { localStorage.setItem('recurrents', JSON.stringify(v)); },
  get customCats() { return load('customCats', '{}'); }, set customCats(v) { localStorage.setItem('customCats', JSON.stringify(v)); },
  get settings() { return load('settings', '{"startDay":1}'); }, set settings(v) { localStorage.setItem('settings', JSON.stringify(v)); },
  get assets() { return load('assets', '[]'); }, set assets(v) { localStorage.setItem('assets', JSON.stringify(v)); },
  get accounts() { return load('accounts', '[]'); }, set accounts(v) { localStorage.setItem('accounts', JSON.stringify(v)); },
  get rules() { return load('rules', '[]'); }, set rules(v) { localStorage.setItem('rules', JSON.stringify(v)); },
  get aiKey() { return localStorage.getItem('aiKey') || ''; }, set aiKey(v) { v ? localStorage.setItem('aiKey', v) : localStorage.removeItem('aiKey'); },
  get aiAuto() { return localStorage.getItem('aiAuto') !== '0'; }, set aiAuto(v) { localStorage.setItem('aiAuto', v ? '1' : '0'); },
  get sound() { return localStorage.getItem('sound') !== '0'; }, set sound(v) { localStorage.setItem('sound', v ? '1' : '0'); },
  get bankToken() { return localStorage.getItem('bankToken') || ''; }, set bankToken(v) { v ? localStorage.setItem('bankToken', v) : localStorage.removeItem('bankToken'); },
  get bankUrl() { return localStorage.getItem('bankUrl') || ''; }, set bankUrl(v) { v ? localStorage.setItem('bankUrl', v) : localStorage.removeItem('bankUrl'); },
  get lastBankSync() { return localStorage.getItem('lastBankSync') || ''; }, set lastBankSync(v) { v ? localStorage.setItem('lastBankSync', v) : localStorage.removeItem('lastBankSync'); },
  get bankMigrated() { return localStorage.getItem('bankMigrated') === '1'; }, set bankMigrated(v) { v ? localStorage.setItem('bankMigrated', '1') : localStorage.removeItem('bankMigrated'); },
};
Object.assign(CATEGORIES, store.customCats);
// Migrazione PR 3: i vecchi budget per singola categoria diventano budget-entita'
if (localStorage.getItem('budgetPlans') === null) {
  store.budgetPlans = Object.entries(store.budgets).map(([c, v]) => ({ id: crypto.randomUUID(), nome: c, categorie: [c], limit: v.limit || 0, alert: v.alert || 80 }));
}
// Migrazione automatica: ogni movimento appartiene sempre a un conto
{ const m = ensureAccounts(store.tx, store.accounts); if (m.changed) { store.accounts = m.accounts; store.tx = m.tx; } }

const startDay = () => store.settings.startDay || 1;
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

// Mese iniziale: l'ultimo periodo con movimenti, oppure il periodo corrente
const latestPeriod = () => {
  const dates = store.tx.map(t => t.date).filter(Boolean).sort();
  return dates.length ? periodOf(dates[dates.length - 1], startDay()) : periodOf(new Date().toISOString().slice(0, 10), startDay());
};

// Dashboard ('dash') come schermata di apertura
const S = {
  tab: 'dash',
  month: latestPeriod(),
  byPct: false,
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
  ndErr: '',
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

// Statistiche: trasferimenti interni e movimenti con excludeFromStats sono esclusi
const stats = m => {
  const all = inMonth(m), tx = all.filter(t => !isExcluded(t));
  const earned = tx.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const spent = tx.filter(t => t.amount < 0).reduce((s, t) => s - t.amount, 0);
  return { tx, earned, spent, rate: earned > 0 ? (earned - spent) / earned : 0 };
};
const spentBy = tx => {
  const by = {};
  tx.filter(t => t.amount < 0 && !isExcluded(t)).forEach(t => by[t.category] = (by[t.category] || 0) - t.amount);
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

// Filtri globali in alto: chip wallet globale («Tutti i conti») + chip periodo
const topChips = () => {
  const accName = S.accountId ? (accById(S.accountId)?.name || 'Conto') : 'Tutti i conti';
  return `<div class="chips">
    <button class="chip" data-pickacc="1">${icon('wallet', 16)} ${esc(accName)}</button>
    <button class="chip nav" data-m="-1" aria-label="Mese precedente">‹</button>
    <button class="chip" data-pickmonth="1">${icon('plan', 16)} ${monthLabel(S.month)}</button>
    <button class="chip nav" data-m="1" aria-label="Mese successivo">›</button>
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

function dash() {
  const allTags = [...new Set(store.tx.flatMap(t => t.tags || []))].sort();
  const hasFilters = S.q || S.fType !== 'all' || S.fCat || S.fTag || S.fStar || S.fUnseen;
  const tx = filterTx(inMonth(S.month), {
    q: S.q, type: S.fType, category: S.fCat, tag: S.fTag, starred: S.fStar, unseen: S.fUnseen,
  }).sort((a, b) => b.date.localeCompare(a.date));
  const days = {};
  tx.forEach(t => (days[t.date] ||= []).push(t));

  const filterBar = `<div class="fchips">
    <button class="fchip ${S.fType !== 'all' ? 'on' : ''}" data-pickfilter="type">${esc(TYPE_LABELS[S.fType] || 'Tipo')}</button>
    <button class="fchip ${S.fCat ? 'on' : ''}" data-pickfilter="cat">${esc(S.fCat || 'Categoria')}</button>
    ${allTags.length ? `<button class="fchip ${S.fTag ? 'on' : ''}" data-pickfilter="tag">${esc(S.fTag ? '#' + S.fTag : 'Tag')}</button>` : ''}
    <button class="fchip ${S.fStar ? 'on' : ''}" data-togglestarfilter="1">${icon(S.fStar ? 'star' : 'starOff', 15)} Preferiti</button>
    <button class="fchip ${S.fUnseen ? 'on' : ''}" data-toggleunseenfilter="1">Non visti</button>
    ${hasFilters ? `<button class="fchip" data-clearfilters="1">Azzera</button>` : ''}
  </div>`;

  const emptyMsg = !store.tx.length
    ? '<div class="empty">Nessun movimento salvato.<br>Premi <b>+</b> in basso per inserirne uno oppure vai su <b>Account → Importa</b> per caricare il file della banca.</div>'
    : '<div class="empty">Nessun movimento in questo periodo con i filtri attivi.</div>';

  const dayBlocks = Object.entries(days).map(([d, list]) => {
    const tot = dayTotal(list);
    const dayLabel = cap(new Date(d + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }));
    const cards = list.map(t => {
      const tr = isTransfer(t), muted = isExcluded(t);
      const tile = tr ? badge('swap', '#8282a8', 44) : badge(cat(t.category).icon, cat(t.category).color, 44);
      const unseenDot = t.seen === false ? '<span class="unseen-dot" title="Non visto"></span>' : '';
      const starMark = t.starred ? ` <span style="color:var(--amber)" aria-label="Preferito">★</span>` : '';
      const lb = !tr && t.amount < 0 ? labelForCategory(t.category, labelOverrides()) : null;
      const labChip = lb ? ` <span class="labchip ${lb}">${LABEL_NAMES[lb]}</span>` : '';
      return `<button class="txcard ${muted ? 'muted' : ''}" data-tx="${esc(t.id)}">
        ${tile}
        <span class="n"><span>${unseenDot}${esc(t.name || t.description)}${starMark}</span><small>${esc(txSubtitle(t))}${labChip}</small></span>
        <span class="a">${formatListAmount(t.amount)}</span>
      </button>`;
    }).join('');
    return `<div class="day"><span>${dayLabel}</span><span>${tot === null ? '' : formatListAmount(tot)}</span></div>${cards}`;
  }).join('');

  return `${brandHead('Dashboard')}${topChips()}
    <input class="search" id="q" placeholder="Cerca movimenti, tag o note" value="${esc(S.q)}">
    ${filterBar}
    ${dayBlocks || emptyMsg}
    <button class="fab" data-add="1" aria-label="Nuovo movimento">${icon('plus', 28)}</button>`;
}

/* ---------- Panoramica ---------- */
function trendCard() {
  const series = trendSeries(scopedTx(), S.month, 6, startDay());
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
  if (!store.tx.length) return `${brandHead('Panoramica')}<div class="empty">Nessun movimento.<br>Vai su <b>Account → Importa</b> per caricare il file della banca.</div>`;
  const { tx, earned, spent, rate } = stats(S.month), cats = spentBy(tx);
  const club = rate >= .1 ? Math.floor(rate * 10) * 10 : 0;
  let streak = 0; for (let m = S.month; stats(m).tx.length && stats(m).rate >= .1; m = shiftM(m, -1)) streak++;
  const rows = [['Entrate', earned, true], ...cats.map(([c, v]) => [c, v, false])];
  if (S.byPct) rows.sort((a, b) => b[1] - a[1]);
  return `${brandHead('Panoramica')}${topChips()}
  <div class="rings">
    <div class="ringbox">${ring(cats, '')}<div class="ringc"><span class="s">−</span><b>${num(spent, 0)}€</b><small>spesi</small></div></div>
    <div class="ringbox" style="filter:drop-shadow(0 0 8px #f7a10355)">${ring([['Stipendio', 1]], '#f7a103')}<div class="ringc"><span class="s">+</span><b>${num(earned, 0)}€</b><small>guadagnati</small></div></div>
  </div>
  <div class="card total">Totale: <b class="${earned - spent >= 0 ? '' : 'over'}">${sgn(earned - spent)}</b></div>
  <button class="card rate" data-tab="plan"><span class="bd"><span>${icon('award', 17)}${club}%</span><span>${icon('fire', 17)}${streak}</span></span><span>Tasso di risparmio</span><b>${Math.round(rate * 100)}%</b></button>
  ${compareCard()}${trendCard()}
  <div class="sec"><span>Categoria</span><span><span data-pct="1" style="${S.byPct ? 'color:var(--p)' : ''};cursor:pointer">%</span> / <b data-pct="0" style="${S.byPct ? 'color:var(--m)' : ''}">Importo</b></span></div>
  <div class="list">${rows.map(([c, v, inc]) => `<div class="row">${inc ? badge('briefcase', '#f7a103', 40) : badge(cat(c).icon, cat(c).color, 40)}
    <span class="n"><span>${c}</span></span><span class="a">${S.byPct ? Math.round(v / (inc ? earned : spent || 1) * 100) + '%' : (inc ? '+' : '−') + num(v) + '€'}</span></div>`).join('')}</div>`;
}

/* ---------- Pianificazione: risparmi, budget, ricorrenti ---------- */
/* ---------- Pianificazione: Necessità & Desideri (PR 3) ---------- */
const splitPct = () => {
  const p = store.settings.splitPct || {};
  const n = (x, d) => (x === undefined || x === null || Number.isNaN(+x)) ? d : +x;
  return { save: n(p.save, 20), fixed: n(p.fixed, 50), fun: n(p.fun, 30) };
};
const labelOverrides = () => store.settings.labelOverrides || {};

// Dati della schermata Necessità & Desideri per il mese corrente: totali per
// etichetta, obiettivi in euro dalle percentuali e risparmio reale.
const ndData = () => {
  const totals = monthLabelTotals(scopedTx(), S.month, labelOverrides(), startDay());
  const targets = splitTargets(totals.income, splitPct());
  return {
    totals, targets,
    fixedSpent: totals.labels.obblighi + totals.labels.necessita,
    funSpent: totals.labels.desideri,
    savedReal: Math.max(0, totals.saved),
  };
};

// Blocco con barra obiettivo/reale (barra di avanzamento budget).
function ndBlock(title, real, target, color, realNote, overNote) {
  const p = target > 0 ? Math.min(100, real / target * 100) : 0;
  const left = target - real;
  return `<div class="brow" style="cursor:default"><div class="h"><span>${title}</span><b>${num(target, 0)}€</b></div><div class="bar"><i style="width:${p}%;background:${color}"></i></div>
  <div class="s"><span>${num(real)}€ ${realNote}</span><span class="${left < 0 ? 'over' : 'under'}">${num(left)}€ ${left < 0 ? overNote : 'restanti'}</span></div></div>`;
}

const ndBlocks = nd => `
  ${ndBlock('Risparmio', nd.savedReal, nd.targets.save, 'var(--g)', 'risparmiati', 'oltre l’obiettivo')}
  ${ndBlock('Spese fisse', nd.fixedSpent, nd.targets.fixed, 'var(--cyan)', 'spesi', 'oltre il budget')}
  ${ndBlock('Spese a piacere', nd.funSpent, nd.targets.fun, 'var(--pink)', 'spesi', 'oltre il budget')}
  <div class="ndnote"><span>Senza etichetta (Bonifici, Altro)</span><span>${num(nd.totals.unlabeled)}€</span></div>`;

function savingsClub() {
  const months = [...new Set(store.tx.map(t => periodOf(t.date, startDay())))].sort().filter(m => m <= S.month).slice(-10);
  const rates = months.map(m => [m, Math.max(0, stats(m).rate)]), max = Math.max(.01, ...rates.map(r => r[1]));
  const { rate } = stats(S.month), club = rate >= .1 ? Math.floor(rate * 10) * 10 : 0;
  let streak = 0; for (let m = S.month; stats(m).tx.length && stats(m).rate >= .1; m = shiftM(m, -1)) streak++;
  return `<div class="card"><div class="club"><div><h3>Il tuo club<br>del risparmio</h3><div class="rate" style="margin-top:10px;padding:0"><span class="bd"><span>${icon('award', 17)}${club}%</span><span>${icon('fire', 17)}${streak} ${streak === 1 ? 'mese' : 'mesi'}</span></span></div></div>
    <div class="medal">${club}<small>% club</small></div></div></div>
  <div class="card"><div class="bars">${rates.map(([m, r]) => `<div>${Math.round(r * 100)}%<i style="height:${r / max * 100 * .72}%"></i><span>${new Date(m + '-15').toLocaleDateString('it-IT', { month: 'short' }).replace('.', '')}</span></div>`).join('')}</div></div>`;
}

function plan() {
  const nd = ndData();
  const ndSection = `<div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Necessità &amp; Desideri</span><b data-nd="1">Gestisci</b></div>
  <div class="card"><div class="bhero"><div><b>${num(nd.totals.income)}€</b><small>entrate del mese</small></div><div style="text-align:right"><b>${num(nd.savedReal)}€</b><small>risparmiati finora</small></div></div>
  <div class="list bare">${ndBlocks(nd)}</div>
  <button class="btn sec2" data-nd="1">Percentuali ed etichette</button></div>`;

  // Budget come entità (PR 3): nome, una o più categorie, importo mensile, soglia di avviso
  const plans = store.budgetPlans, spentOf = b => budgetSpent(b, scopedTx(), S.month, startDay());
  const totalB = plans.reduce((s, b) => s + (Number(b.limit) || 0), 0), totalS = plans.reduce((s, b) => s + spentOf(b), 0), pctB = totalB ? Math.min(100, Math.round(totalS / totalB * 100)) : 0;
  const R = 44, C = 2 * Math.PI * R;
  const budCats = new Set(plans.flatMap(b => b.categorie || []));
  const days = new Date(+S.month.slice(0, 4), +S.month.slice(5), 0).getDate(), cum = Array(days + 1).fill(0);
  scopedTx().filter(t => t.amount < 0 && !isExcluded(t) && periodOf(t.date, startDay()) === S.month && budCats.has(t.category)).forEach(t => cum[+t.date.slice(8)] -= t.amount);
  for (let i = 1; i <= days; i++) cum[i] += cum[i - 1];
  const mx = Math.max(totalB, ...cum, 1), pts = cum.slice(1).map((v, i) => `${i / (days - 1) * 300},${100 - v / mx * 90}`).join(' ');
  const alerts = plans.map(b => ({ b, s: spentOf(b), st: budgetStatus(spentOf(b), b.limit, b.alert || 80) })).filter(x => x.st.level !== 'ok');
  const alertBox = alerts.length ? `<div class="card alertbox">${alerts.map(x => `<p class="hint" style="margin:2px 0"><b class="over">Budget ${esc(x.b.nome)}:</b> ${x.st.level === 'over' ? `superato di ${eur(-x.st.left)}` : `hai usato il ${Math.round(x.st.pct)}% (soglia di avviso ${x.b.alert || 80}%)`} · ${num(x.s)}€ spesi su ${num(x.b.limit, 0)}€.</p>`).join('')}</div>` : '';
  const budgets = plans.length ? `<div class="card"><div class="bhero"><div><b>${num(totalS)}€</b><small>spesi</small></div>
    <div class="mini"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" fill="none" stroke="#8883" stroke-width="10"/><circle cx="50" cy="50" r="${R}" fill="none" stroke="${totalS > totalB ? '#ff2e88' : '#00e5ff'}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C * pctB / 100} ${C}"/></svg><span>${pctB}%</span></div>
    <div style="text-align:right"><b>${num(totalB, 0)}€</b><small>budget totale</small></div></div>
    <svg viewBox="0 0 300 110" style="width:100%;margin-top:12px"><line x1="0" x2="300" y1="${100 - totalB / mx * 90}" y2="${100 - totalB / mx * 90}" stroke="#00e5ff" stroke-dasharray="4 5"/><polygon points="0,110 ${pts} 300,110" fill="#00e5ff" opacity=".12"/><polyline points="${pts}" fill="none" stroke="#00e5ff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg></div>
    <div class="list bare">${plans.map(b => { const s = spentOf(b), st = budgetStatus(s, b.limit, b.alert || 80), left = st.left, p = Math.min(100, st.pct), c = left < 0 ? '#ff2e88' : st.level === 'warn' ? '#ffb020' : '#00e5ff';
      const first = (b.categorie || [])[0] || 'Altro', extra = (b.categorie || []).length > 1 ? ` +${b.categorie.length - 1}` : '';
      return `<button class="brow" data-budplan="${esc(b.id)}"><div class="h">${badge(cat(first).icon, cat(first).color, 34)}<span>${esc(b.nome)}${extra}</span><b>${num(b.limit, 0)}€</b></div><div class="bar" style="${left < 0 ? 'background:var(--rl)' : ''}"><i style="width:${p}%;background:${c}"></i></div>
      <div class="s"><span>${num(s)}€ spesi</span><span class="${left < 0 ? 'over' : 'under'}">${num(left)}€ ${left < 0 ? 'oltre il budget' : 'sotto il budget'}</span></div></button>`; }).join('')}</div>` : '<div class="card"><p class="hint">Nessun budget. Aggiungine uno per tenere sotto controllo una o più categorie.</p></div>';

  // Ricorrenti come entità (PR 3): lo stato "pagata" si deduce dai movimenti reali
  const recs = store.recurrents.filter(r => r.attiva !== false);
  const sts = recs.map(r => ({ r, st: recurringStatus(r, scopedTx(), S.month, startDay()) }));
  const paid = sts.filter(x => x.st.paid && x.r.amount < 0).reduce((s, x) => s - x.r.amount, 0);
  const toPay = sts.filter(x => !x.st.paid && x.r.amount < 0).reduce((s, x) => s - x.r.amount, 0);
  const pctR = paid + toPay > 0 ? Math.round(paid / (paid + toPay) * 100) : 0;
  const balNow = S.accountId ? accountBalance(accById(S.accountId), store.tx) : totalBalance(store.accounts, store.tx);
  const groups = {}; sts.forEach(x => (groups[cat(x.r.categoria).group] ||= []).push(x));
  const recur = sts.length ? `<div class="card"><div class="bhero"><div><b>${num(paid)}€</b><small>già pagati</small></div>
    <div class="mini"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" fill="none" stroke="#8883" stroke-width="10"/><circle cx="50" cy="50" r="${R}" fill="none" stroke="#00e5ff" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C * pctR / 100} ${C}"/></svg><span>${pctR}%</span></div>
    <div style="text-align:right"><b>${num(toPay)}€</b><small>da pagare</small></div></div>
    <div class="ndnote"><span>Saldo dopo le ricorrenti</span><span><b style="color:var(--t)">${eur(balNow - toPay)}</b></span></div></div>` +
    Object.entries(groups).map(([g, l]) => { const gt = l.reduce((s, x) => s - Math.min(0, x.r.amount), 0), gp = l.filter(x => x.st.paid).reduce((s, x) => s - Math.min(0, x.r.amount), 0); return `<div class="sec"><span>${g}</span><span>${num(gp)}/${num(gt)}€</span></div><div class="list">${l.sort((a, b) => a.st.expectedDate.localeCompare(b.st.expectedDate)).map(x => `<button class="row" data-rec="${esc(x.r.id)}">${badge(cat(x.r.categoria).icon, cat(x.r.categoria).color, 44)}<span class="n"><span>${esc(x.r.nome)}</span><small>${x.st.paid ? 'Pagata: ' : 'Previsto: '}${+x.st.expectedDate.slice(8)} ${new Date(S.month + '-15').toLocaleDateString('it-IT', { month: 'long' })}</small></span><span class="a">${formatListAmount(x.r.amount)}</span>${x.st.paid ? `<span class="chk">${icon('check', 20)}</span>` : ''}</button>`).join('')}</div>`; }).join('')
    : '<div class="card"><p class="hint">Nessuna ricorrente. Aggiungi affitto, abbonamenti e bollette fisse: Purrse deduce da solo se risultano già pagate dai movimenti del mese.</p></div>';
  return `${brandHead('Pianificazione')}${topChips()}${savingsClub()}
  ${ndSection}
  <div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Budget</span><b data-addbudplan="1">+ Aggiungi</b></div>${alertBox}${budgets}
  <div class="sec"><span style="font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--t)">Ricorrenti</span><b data-addrec="1">+ Aggiungi</b></div>${recur}`;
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

  const lastSync = fmtSyncTime(store.lastBankSync || bk.lastFetch);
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

function account() {
  const accs = store.accounts, saldo = totalBalance(accs, store.tx), assetsTot = store.assets.reduce((s, a) => s + a.value, 0);
  const impAcc = S.accountId || accs[0]?.id || 'default';
  return `${brandHead('Account')}
  ${bankCard()}
  <div class="card"><div class="bhero" style="margin-bottom:8px"><h3 style="font-weight:500">Conti</h3><b>${eur(saldo)}</b></div>
  <div class="list" style="box-shadow:none;padding:0;margin-bottom:8px">${accs.map(a => { const bal = accountBalance(a, store.tx); return `<button class="row" data-editacc="${esc(a.id)}">${badge(a.type === 'cash' ? 'money' : 'wallet', '#6e349c', 38)}<span class="n"><span>${esc(a.name)}</span><small>${ACCOUNT_TYPES[a.type] || 'Conto'}</small></span><span class="a">${eur(bal)}</span></button>`; }).join('')}</div>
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
  <p class="hint">Giorno di inizio del mese (per esempio il giorno dello stipendio): i movimenti prima di quel giorno contano nel mese precedente.</p>
  <select id="s-day">${Array.from({ length: 28 }, (_, i) => i + 1).map(d => `<option value="${d}"${d === startDay() ? ' selected' : ''}>Il mese inizia il giorno ${d}</option>`).join('')}</select>
  <button class="kvrow act" data-togglesound="1" role="switch" aria-checked="${store.sound}"><span class="kl">Suono di avvio</span><span class="kv"><span class="sw ${store.sound ? 'on' : ''}"></span></span></button></div>
  <div class="card"><h3 style="font-weight:500;margin-bottom:6px">Categorizzazione intelligente</h3>
  <p class="hint">Le correzioni manuali e le regole qui sotto valgono subito e offline. Per gli esercenti sconosciuti in "Altro" puoi attivare Gemini AI (chiave salvata solo su questo dispositivo).</p>
  <input id="ai-key" type="password" placeholder="Gemini API Key (facoltativa)" value="${esc(store.aiKey)}">
  <label class="row" style="padding:6px 0;border:0;gap:10px;cursor:pointer"><input id="ai-auto" type="checkbox"${store.aiAuto ? ' checked' : ''} style="width:auto;margin:0"><span class="n" style="font-size:14px">Classifica automaticamente dopo l'import</span></label>
  <button class="btn sec2" id="ai-run">Classifica ${store.tx.filter(t => t.category === 'Altro' && !isTransfer(t)).length} movimenti in "Altro" con AI</button>
  <p class="hint" id="ai-msg" style="margin-top:8px"></p>
  <h4 style="font-weight:500;margin:14px 0 6px;font-size:15px">Regole personalizzate</h4>
  <div class="list" style="box-shadow:none;padding:0;margin-bottom:8px">${store.rules.map((r, i) => `<div class="row"><span class="n"><span>"${esc(r.pattern)}" → <b>${esc(r.category)}</b></span></span><button class="iconbtn" data-delrule="${i}" aria-label="Elimina regola">✕</button></div>`).join('') || '<p class="hint">Nessuna regola personalizzata.</p>'}</div>
  <input id="r-pat" placeholder="Se contiene (es. amazon, palestra)"><select id="r-cat">${catOptions('Shopping')}</select><button class="btn sec2" id="add-rule">Aggiungi regola</button></div>
  <div class="card"><h3 style="font-weight:500;margin-bottom:6px">Categorie personalizzate</h3>
  <div class="list" style="box-shadow:none;padding:0;margin-bottom:8px">${Object.keys(store.customCats).map(c => `<div class="row">${badge('dots', store.customCats[c].color, 34)}<span class="n"><span>${esc(c)}</span></span><button class="iconbtn" data-delcat="${esc(c)}" aria-label="Elimina categoria">✕</button></div>`).join('') || '<p class="hint">Nessuna categoria personalizzata.</p>'}</div>
  <input id="c-name" placeholder="Nome della categoria"><select id="c-color">${PALETTE.map(c => `<option value="${c}">${c}</option>`).join('')}</select><button class="btn sec2" id="add-cat">Crea categoria</button></div>
  <div class="card"><h3 style="font-weight:500;margin-bottom:6px">Esporta e backup</h3>
  <button class="btn sec2" id="exp-csv">Esporta movimenti (CSV)</button><button class="btn sec2" id="exp-json">Scarica backup completo (JSON)</button>
  <input id="bk-file" type="file" accept=".json,application/json" hidden><button class="btn sec2" id="imp-json">Ripristina da backup</button></div>
  <div class="card"><h3 style="font-weight:500;margin-bottom:6px">Dati</h3><button class="btn sec2" id="recat">Ricalcola categorie</button><button class="btn danger" id="wipe">Cancella tutti i dati</button></div>
  <p class="hint" style="text-align:center;margin-top:18px">${store.tx.length} movimenti salvati</p>`;
}

/* ---------- Schermate intere PR 2: Dettaglio sola lettura, Modifica/Nuovo a righe, Selettori ---------- */
function txDetailScreen(id) {
  const raw = store.tx.find(x => x.id === id);
  if (!raw) { S.stack.pop(); return dash(); }
  const acc = accById(raw.accountId);
  const t = normalizeTx(raw, acc?.currency || 'EUR');
  const tr = isTransfer(t);
  const heroTile = tr ? badge('swap', '#8282a8', 64) : badge(cat(t.category).icon, cat(t.category).color, 64);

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
    <div class="damt">${formatListAmount(t.amount)}</div>
    ${pills.length ? `<div class="dpills">${pills.map(p => `<span class="dpill">${esc(p)}</span>`).join('')}</div>` : ''}
  </div>

  <div class="kvlist">
    <div class="kvrow"><span class="kl">Valuta</span><span class="kv"><span>${esc(t.currency)}</span></span></div>
    <div class="kvrow"><span class="kl">Data</span><span class="kv"><span>${fullDate(t.date)}</span></span></div>
    <div class="kvrow"><span class="kl">Categoria</span><span class="kv">${tr ? badge('swap', '#8282a8', 26) : badge(cat(t.category).icon, cat(t.category).color, 26)}<span>${esc(tr ? 'Trasferimento interno' : t.category)}</span></span></div>
    <div class="kvrow"><span class="kl">Wallet</span><span class="kv">${badge(acc?.type === 'cash' ? 'money' : 'wallet', '#6e349c', 26)}<span>${esc(acc?.name || 'Conto')}</span></span></div>
    <div class="kvrow"><span class="kl">Dettagli grezzi</span><span class="kv raw"><span>${esc(t.description || t.name || '')}</span></span></div>
  </div>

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
    S.draft = {
      mode: 'edit',
      id: t.id,
      kind: t.amount < 0 ? 'expense' : 'income',
      isTransfer: isTransfer(t),
      amountStr: fmtAmt(Math.abs(t.amount)),
      name: t.name || t.description,
      date: t.date,
      category: t.category,
      accountId: t.accountId || acc?.id || 'default',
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
    <button class="kvrow act" data-pickdraft="cat"><span class="kl">Categoria</span><span class="kv"><span id="df-catbadge">${badge(cat(d.category).icon, cat(d.category).color, 26)}</span><span id="df-catlbl">${esc(d.category)}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <button class="kvrow act" data-pickdraft="acc"><span class="kl">Conto</span><span class="kv">${badge(acc?.type === 'cash' ? 'money' : 'wallet', '#6e349c', 26)}<span>${esc(acc?.name || 'Conto')}</span><span class="chev">${icon('chev', 20)}</span></span></button>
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
  if (sc.target === 'globalAcc' || sc.target === 'draftAcc' || sc.target === 'recAcc') {
    const cur = sc.target === 'globalAcc' ? S.accountId : sc.target === 'recAcc' ? S.recDraft?.accountId : S.draft?.accountId;
    const allRow = sc.target === 'globalAcc'
      ? `<button class="row" data-pickval="">${badge('wallet', '#6e349c', 38)}<span class="n"><span>Tutti i conti</span><small>${eur(totalBalance(store.accounts, store.tx))}</small></span>${!cur ? `<span class="chk">${icon('check')}</span>` : ''}</button>`
      : '';
    rows = allRow + store.accounts.map(a => `<button class="row" data-pickval="${esc(a.id)}">${badge(a.type === 'cash' ? 'money' : 'wallet', '#6e349c', 38)}<span class="n"><span>${esc(a.name)}</span><small>${ACCOUNT_TYPES[a.type] || 'Conto'} · ${eur(accountBalance(a, store.tx))}</small></span>${cur === a.id ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  } else if (sc.target === 'globalMonth') {
    const set = new Set([S.month, periodOf(new Date().toISOString().slice(0, 10), startDay()), ...store.tx.map(t => periodOf(t.date, startDay()))]);
    const months = [...set].sort().reverse();
    rows = months.map(m => `<button class="row" data-pickval="${m}">${badge('plan', '#6e349c', 36)}<span class="n"><span>${monthLabel(m)}</span></span>${S.month === m ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  } else if (sc.target === 'draftCat' || sc.target === 'filterCat' || sc.target === 'splitCat' || sc.target === 'recCat') {
    const cur = sc.target === 'draftCat' ? S.draft?.category : sc.target === 'splitCat' ? S.splitDraft?.category : sc.target === 'recCat' ? S.recDraft?.categoria : S.fCat;
    const allOpt = sc.target === 'filterCat'
      ? `<button class="row" data-pickval=""><span class="n"><span>Tutte le categorie</span></span>${!cur ? `<span class="chk">${icon('check')}</span>` : ''}</button>`
      : '';
    const cats = Object.keys(CATEGORIES).filter(c => !q || c.toLowerCase().includes(q) || (cat(c).sub || '').toLowerCase().includes(q));
    rows = allOpt + cats.map(c => `<button class="row" data-pickval="${esc(c)}">${badge(cat(c).icon, cat(c).color, 38)}<span class="n"><span>${esc(c)}</span><small>${esc(cat(c).sub)}</small></span>${cur === c ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  } else if (sc.target === 'filterType') {
    rows = Object.entries(TYPE_LABELS).map(([k, l]) => `<button class="row" data-pickval="${k}"><span class="n"><span>${esc(k === 'all' ? 'Tutti i tipi' : l)}</span></span>${S.fType === k ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  } else if (sc.target === 'filterTag') {
    const allTags = [...new Set(store.tx.flatMap(t => t.tags || []))].sort();
    rows = `<button class="row" data-pickval=""><span class="n"><span>Tutti i tag</span></span>${!S.fTag ? `<span class="chk">${icon('check')}</span>` : ''}</button>` +
      allTags.map(tg => `<button class="row" data-pickval="${esc(tg)}"><span class="n"><span>#${esc(tg)}</span></span>${S.fTag === tg ? `<span class="chk">${icon('check')}</span>` : ''}</button>`).join('');
  }
  const hasSearch = sc.target === 'draftCat' || sc.target === 'filterCat' || sc.target === 'splitCat' || sc.target === 'recCat';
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

/* ---------- Schermata Necessità & Desideri (PR 3) ---------- */
function ndScreen() {
  const nd = ndData(), pct = splitPct(), ov = labelOverrides();
  const sum = pct.save + pct.fixed + pct.fun;
  const expCats = Object.keys(CATEGORIES).filter(c => cat(c).group !== 'Entrate');
  const labOpts = [['', 'Nessuna'], ['obblighi', 'Obblighi'], ['necessita', 'Necessità'], ['desideri', 'Desideri']];
  return `<div class="subbar"><button class="tbtn" data-back="1">${icon('back', 22)} Indietro</button><span class="stitle">Necessità &amp; Desideri</span><span style="width:68px"></span></div>
  <div class="card"><div class="bhero"><div><b>${num(nd.totals.income)}€</b><small>entrate di ${monthLabel(S.month).toLowerCase()}</small></div><div style="text-align:right"><b>${num(nd.savedReal)}€</b><small>risparmiati</small></div></div>
  <div class="list bare">${ndBlocks(nd)}</div>
  <p class="hint" style="margin-top:8px">Entrate = risparmio reale + spese fisse + spese a piacere + senza etichetta. I trasferimenti interni non contano.</p></div>
  <div class="sec"><span>Percentuali sulle entrate</span></div>
  <div class="kvlist">
    <label class="kvrow act" for="nd-p-save"><span class="kl">Risparmio (%)</span><span class="kv"><input class="inline" id="nd-p-save" inputmode="numeric" value="${pct.save}"></span></label>
    <label class="kvrow act" for="nd-p-fixed"><span class="kl">Spese fisse (%)</span><span class="kv"><input class="inline" id="nd-p-fixed" inputmode="numeric" value="${pct.fixed}"></span></label>
    <label class="kvrow act" for="nd-p-fun"><span class="kl">Spese a piacere (%)</span><span class="kv"><input class="inline" id="nd-p-fun" inputmode="numeric" value="${pct.fun}"></span></label>
  </div>
  <div class="formerr">${esc(S.ndErr || '')}</div>
  <p class="hint" style="text-align:center">Somma attuale: <b>${sum}%</b> — deve fare 100.</p>
  <button class="btn" data-ndsave="1">Salva percentuali</button>
  <div class="sec"><span>Etichette categorie</span></div>
  <div class="kvlist">
    ${expCats.map(c => `<div class="kvrow"><span class="kl">${badge(cat(c).icon, cat(c).color, 26)}<span style="color:var(--t)">${esc(c)}</span></span><span class="kv"><select class="inline" data-labfor="${esc(c)}">${labOpts.map(([v, l]) => `<option value="${v}"${(labelForCategory(c, ov) || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></span></div>`).join('')}
  </div>
  <p class="hint">L'etichetta decide in quale blocco finisce ogni categoria: Obblighi + Necessità formano le spese fisse, Desideri le spese a piacere.</p>`;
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
  <div class="kvlist">
    <label class="kvrow act" for="rc-name"><span class="kl">Nome</span><span class="kv"><input class="inline" id="rc-name" placeholder="es. Netflix, Affitto" value="${esc(d.nome)}"></span></label>
  </div>
  <div class="amthero">${d.kind === 'expense' ? '<span class="asign">−</span>' : ''}<input id="rc-amt" inputmode="decimal" placeholder="0,00" value="${esc(d.amountStr)}" aria-label="Importo"><span class="acur">€</span></div>
  <div class="formerr">${esc(d.err || '')}</div>
  <div class="kvlist">
    <button class="kvrow act" data-pickrec="cat"><span class="kl">Categoria</span><span class="kv">${badge(cat(d.categoria).icon, cat(d.categoria).color, 26)}<span>${esc(d.categoria)}</span><span class="chev">${icon('chev', 20)}</span></span></button>
    <label class="kvrow act" for="rc-day"><span class="kl">Giorno del mese</span><span class="kv"><input class="inline" id="rc-day" inputmode="numeric" placeholder="1-31" value="${esc(d.giornoStr)}"></span></label>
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

async function bankFetch(path) {
  const tok = await resolveBankToken();
  const headers = tok ? { 'X-Bank-Token': tok } : {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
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
    const res = await bankFetch('/status');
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

async function syncBank({ force = false, silent = false, wipeLocalFirst = false } = {}) {
  if (S.bank.syncing) return;
  S.bank.syncing = true;
  if (!silent) { S.bank.msg = ''; render(); }
  try {
    const res = await bankFetch(`/transactions${force ? '?force=1' : ''}`);
    if (res.status === 401) {
      S.bank.state = 'unauth';
      if (!silent) S.bank.msg = 'Token backend mancante o non valido.';
      return;
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok || !Array.isArray(data.transactions)) {
      if (!silent) S.bank.msg = data?.error || 'Server non raggiungibile';
      if (!res.ok && !data?.error) S.bank.state = 'unreachable';
      return;
    }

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

    store.tx = merged.tx;
    store.bankMigrated = true;
    store.lastBankSync = new Date().toISOString();
    S.bank.state = 'ok';
    S.bank.linked = true;
    S.bank.lastFetch = data.fetched_at || store.lastBankSync;
    S.bank.txCount = data.transactions.length;

    if (merged.added.length || wipeLocalFirst) S.month = latestPeriod();
    if (!silent) {
      S.bank.msg = wipeLocalFirst
        ? `Migrazione completata: ${merged.added.length} movimenti sincronizzati dal conto collegato.`
        : merged.added.length
          ? `${merged.added.length} nuovi movimenti sincronizzati.`
          : 'Conto già aggiornato, nessun nuovo movimento.';
    }

    if (merged.added.some(t => t.category === 'Altro') && store.aiKey && store.aiAuto) {
      await runAIClassify().catch(() => {});
    }
  } catch {
    S.bank.state = 'unreachable';
    if (!silent) S.bank.msg = 'Server non raggiungibile';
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
  store.tx = have;
  if (added) S.month = periodOf(have.map(t => t.date).sort().pop(), startDay());
  $('#msg').textContent = `${added} nuovi movimenti importati. ${err}`;
  if (added && store.aiKey && store.aiAuto) await runAIClassify();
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
      store.tx = tx.map(t => t.category === 'Altro' && !isTransfer(t) ? { ...t, category: categorize(t, l, store.rules) } : t);
      render();
    }
    const m2 = $('#ai-msg') || $('#msg');
    if (m2) m2.textContent = count ? `AI ha classificato ${count} esercenti e li ha memorizzati.` : 'Nessun esercente classificato con certezza.';
  } catch (e) {
    const m2 = $('#ai-msg') || $('#msg');
    if (m2) m2.textContent = e.message;
  }
}

// Cambio categoria con apprendimento per tutti i movimenti dello stesso esercente
function applyCategory(tx, t, c) {
  const l = store.learned, k = merchantKey(t);
  if (k) { l[k] = c; store.learned = l; tx.filter(x => merchantKey(x) === k).forEach(x => x.category = c); } else t.category = c;
  store.tx = tx;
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
      seen: true,
    }, acc?.currency || 'EUR');
    store.tx = [...store.tx, t];
    S.month = periodOf(t.date, startDay());
  } else {
    const tx = store.tx, t = tx.find(x => x.id === d.id);
    if (t) {
      t.name = d.name.trim() || t.description;
      t.amount = signed;
      t.date = d.date;
      t.accountId = acc?.id || t.accountId;
      t.currency = acc?.currency || t.currency || 'EUR';
      t.tags = [...d.tags];
      t.note = d.note;
      t.starred = d.starred;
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
    $('#view').innerHTML = { overview, dash, plan, account }[S.tab]() + migrationModal();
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
    nd: ndScreen,
    budPlanEdit: budPlanEditScreen,
    recEdit: recEditScreen,
  };
  $('#view').innerHTML = (views[sc.type] || dash)() + migrationModal();
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (S.bank.confirmMigrate) { e.preventDefault(); S.bank.confirmMigrate = false; render(); }
    else if (S.stack.length) { e.preventDefault(); popScreen(); }
  }
});

document.addEventListener('click', e => {
  const b = e.target.closest('button, [data-pct]');
  if (!b) return;
  const d = b.dataset || {};

  if (d.back) { popScreen(); }
  else if (d.tab) { S.stack = []; S.tab = d.tab; render(); scrollTo(0, 0); }
  else if (d.m) { S.month = shiftM(S.month, +d.m); render(); }
  else if (d.pct !== undefined) { S.byPct = d.pct === '1'; render(); }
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
  else if (d.tx) {
    const tx = store.tx, t = tx.find(x => x.id === d.tx);
    if (t && t.seen === false) { t.seen = true; store.tx = tx; }
    pushScreen({ type: 'txDetail', id: d.tx });
  }
  else if (d.edittx) openTxForm(d.edittx);
  else if (d.add) openTxForm(null);
  else if (d.dfkind && S.draft) { S.draft.kind = d.dfkind; render(); }
  else if (d.dftoggle && S.draft) { S.draft[d.dftoggle] = !S.draft[d.dftoggle]; render(); }
  else if (d.pickdraft && S.draft) {
    pushScreen(d.pickdraft === 'cat'
      ? { type: 'picker', title: 'Categoria', target: 'draftCat', q: '' }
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
    else if (sc.target === 'draftCat' && S.draft) { S.draft.category = v; S.draft.catTouched = true; }
    else if (sc.target === 'splitCat' && S.splitDraft) S.splitDraft.category = v;
    else if (sc.target === 'recCat' && S.recDraft) S.recDraft.categoria = v;
    else if (sc.target === 'recAcc' && S.recDraft) S.recDraft.accountId = v;
    else if (sc.target === 'filterType') S.fType = v;
    else if (sc.target === 'filterCat') S.fCat = v;
    else if (sc.target === 'filterTag') S.fTag = v;
    popScreen();
  }
  else if (d.txact) {
    const tx = store.tx, t = tx.find(x => x.id === d.id);
    if (!t) return;
    if (d.txact === 'star') t.starred = !t.starred;
    else if (d.txact === 'recurring') t.isRecurring = !t.isRecurring;
    else if (d.txact === 'exclude') t.excludeFromStats = !t.excludeFromStats;
    else if (d.txact === 'seen') t.seen = t.seen === false;
    else if (d.txact === 'transfer') { if (isTransfer(t)) delete t.type; else t.type = 'transfer'; }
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
    store.tx = store.tx.filter(t => t.id !== d.del);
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
  else if (d.nd) { S.ndErr = ''; pushScreen({ type: 'nd' }); }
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
  else if (d.addrec) { S.recDraft = { id: null, nome: '', kind: 'expense', amountStr: '', giornoStr: '1', categoria: 'Bollette', accountId: S.accountId || store.accounts[0]?.id || 'default', attiva: true, err: '' }; pushScreen({ type: 'recEdit' }); }
  else if (d.rec) {
    const r = store.recurrents.find(x => x.id === d.rec);
    if (r) { S.recDraft = { id: r.id, nome: r.nome, kind: r.amount < 0 ? 'expense' : 'income', amountStr: fmtAmt(Math.abs(r.amount)), giornoStr: String(r.giorno), categoria: r.categoria, accountId: r.accountId || store.accounts[0]?.id || 'default', attiva: r.attiva !== false, err: '' }; pushScreen({ type: 'recEdit' }); }
  }
  else if (d.rckind && S.recDraft) { S.recDraft.kind = d.rckind; render(); }
  else if (d.rctoggle && S.recDraft) { S.recDraft.attiva = !S.recDraft.attiva; render(); }
  else if (d.pickrec && S.recDraft) pushScreen(d.pickrec === 'cat' ? { type: 'picker', title: 'Categoria', target: 'recCat', q: '' } : { type: 'picker', title: 'Conto', target: 'recAcc' });
  else if (b.id === 'rc-save' && S.recDraft) {
    const nome = S.recDraft.nome.trim(), a = toNum(S.recDraft.amountStr), g = Math.min(31, Math.max(1, parseInt(S.recDraft.giornoStr) || 0));
    if (!nome) { S.recDraft.err = 'Inserisci il nome della ricorrente'; render(); return; }
    if (isNaN(a) || a <= 0) { S.recDraft.err = 'Inserisci un importo maggiore di zero'; render(); return; }
    if (!g) { S.recDraft.err = 'Inserisci il giorno del mese (1-31)'; render(); return; }
    const amount = (S.recDraft.kind === 'expense' ? -1 : 1) * Math.abs(a);
    const recs = store.recurrents;
    if (S.recDraft.id) { const x = recs.find(p => p.id === S.recDraft.id); if (x) { x.nome = nome; x.amount = amount; x.giorno = g; x.categoria = S.recDraft.categoria; x.accountId = S.recDraft.accountId; x.attiva = S.recDraft.attiva; } }
    else recs.push({ id: crypto.randomUUID(), nome, categoria: S.recDraft.categoria, amount, giorno: g, accountId: S.recDraft.accountId, attiva: S.recDraft.attiva });
    store.recurrents = recs; S.recDraft = null; popScreen();
  }
  else if (d.delrec) { store.recurrents = store.recurrents.filter(x => x.id !== d.delrec); S.recDraft = null; popScreen(); }
  else if (b.id === 'bank-sync') requestManualBankSync();
  else if (d.bankmig === 'cancel') { S.bank.confirmMigrate = false; render(); }
  else if (d.bankmig === 'confirm') { S.bank.confirmMigrate = false; syncBank({ force: true, silent: false, wipeLocalFirst: true }); }
  else if (b.id === 'bk-savetoken') { store.bankUrl = ($('#bk-url')?.value || '').trim(); store.bankToken = ($('#bk-token')?.value || '').trim(); S.bank.state = 'idle'; S.bank.msg = ''; render(); }
  else if (b.id === 'pick') $('#file').click();
  else if (b.id === 'exp-csv') download(`movimenti-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(store.tx), 'text/csv');
  else if (b.id === 'exp-json') download(`purrse-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ tx: store.tx, accounts: store.accounts, learned: store.learned, rules: store.rules, budgets: store.budgets, budgetPlans: store.budgetPlans, recurrents: store.recurrents, customCats: store.customCats, settings: store.settings, assets: store.assets, lastBankSync: store.lastBankSync, bankMigrated: store.bankMigrated }, null, 1), 'application/json');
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
    store.tx = store.tx.map(t => t.key?.startsWith('manual-') ? t : { ...t, category: categorize(t, store.learned, rules) });
    render();
  }
  else if (d.delrule !== undefined) { store.rules = store.rules.filter((_, i) => i !== +d.delrule); render(); }
  else if (d.togglesound) { store.sound = !store.sound; render(); }
  else if (b.id === 'recat') { store.tx = store.tx.map(t => t.key?.startsWith('manual-') ? t : { ...t, category: categorize(t, store.learned, store.rules) }); $('#msg').textContent = 'Categorie aggiornate.'; }
  else if (b.id === 'wipe' && confirm('Cancellare tutti i dati?')) { store.tx = []; store.accounts = []; store.learned = {}; store.rules = []; store.budgets = {}; store.budgetPlans = []; store.recurrents = []; store.customCats = {}; store.assets = []; store.settings = { startDay: 1 }; store.lastBankSync = ''; store.bankMigrated = false; const m = ensureAccounts([], []); store.accounts = m.accounts; S.accountId = ''; render(); }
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
});

document.addEventListener('change', e => {
  if (e.target.dataset && e.target.dataset.labfor) {
    const c = e.target.dataset.labfor, v = e.target.value;
    const ov = { ...labelOverrides() };
    if (!v || v === (CATEGORY_LABELS[c] || '')) delete ov[c]; else ov[c] = v;
    store.settings = { ...store.settings, labelOverrides: ov };
    render();
  }
  else if (e.target.id === 'file') doImport([...e.target.files]);
  else if (e.target.id === 's-day') { store.settings = { ...store.settings, startDay: +e.target.value }; render(); }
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
        store.budgetPlans = data.budgetPlans || []; store.recurrents = data.recurrents || [];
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

render();

// Auto-sync silenziosa all'avvio se l'ultima sincronizzazione ha piu' di 6 ore
// (non parte in silenzio se esistono movimenti locali non ancora migrati: quelli richiedono conferma esplicita).
if ((store.bankMigrated || store.tx.length === 0) && shouldAutoSyncBank(store.lastBankSync)) {
  syncBank({ force: false, silent: true, wipeLocalFirst: false }).catch(() => {});
}

// Motivetto di avvio: suona una sola volta per apertura alla prima interazione utente (compatibile con iOS).
window.addEventListener('pointerdown', () => {
  if (!store.sound) return;
  const a = new Audio('audio/purrse-jingle.wav');
  a.play().catch(() => {});
}, { once: true, capture: true });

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
