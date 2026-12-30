import assert from 'node:assert/strict';
import { parseCSV, parseOFX, parseAmount } from '../app/js/parse.js';
import { categorize, merchantKey } from '../app/js/categorize.js';
assert.equal(parseAmount('-1.234,56'), -1234.56);
assert.equal(parseAmount('1,234.56'), 1234.56);
const r = parseCSV('Data;Descrizione;Importo\n05/03/2025;PAGAMENTO POS CONAD;-23,40\n01/03/2025;ACCREDITO STIPENDIO;1.800,00\n');
assert.deepEqual(r.map(x => [x.date, x.amount]), [['2025-03-05', -23.4], ['2025-03-01', 1800]]);
const r2 = parseCSV('Data,Descrizione,Dare,Avere\n2025-03-05,Netflix,12.99,\n2025-03-06,Bonifico,,50.00');
assert.deepEqual(r2.map(x => x.amount), [-12.99, 50]);
const o = parseOFX('<OFX><STMTTRN><DTPOSTED>20250305120000<TRNAMT>-9.90<NAME>SPOTIFY</STMTTRN>');
assert.deepEqual(o, [{ date: '2025-03-05', amount: -9.9, description: 'SPOTIFY' }]);
assert.equal(categorize(r[0]), 'Alimentari e supermercati');
assert.equal(categorize(r[1]), 'Stipendio');
assert.equal(categorize({ description: 'XYZ SRL ROMA', amount: -5 }, { [merchantKey('XYZ SRL ROMA')]: 'Tempo libero' }), 'Tempo libero');
console.log('ok');
import { parseRows } from '../app/js/parse.js';
const b = parseRows([['Data valuta','Data','Parola chiave','Movimento','Importo','Valuta'],['11/12/2026','14/12/2026','Lidl   milano','Pagamento con carta','-44.02','EUR']]);
assert.deepEqual(b, [{ date: '2026-12-11', amount: -44.02, description: 'Lidl milano Pagamento con carta', name: 'Lidl' }]);
assert.equal(categorize(b[0]), 'Alimentari e supermercati');
console.log('ok rows');
import { periodOf, shiftMonth, filterTx, splitTx, budgetStatus, trendSeries, compareMonths, leftAfterFixed, toCSV, parseTags } from '../app/js/logic.js';
assert.equal(periodOf('2026-03-05', 1), '2026-03');
assert.equal(periodOf('2026-03-05', 27), '2026-02');
assert.equal(periodOf('2026-03-27', 27), '2026-03');
assert.equal(periodOf('2026-01-05', 27), '2025-12');
assert.equal(shiftMonth('2026-01', -1), '2025-12');
const T = [
  { date: '2026-03-02', amount: -20, description: 'CONAD', name: 'Conad', category: 'Alimentari e supermercati', tags: ['casa'] },
  { date: '2026-03-03', amount: 1500, description: 'STIPENDIO', name: 'Stipendio', category: 'Stipendio' },
  { date: '2026-03-04', amount: -200, description: 'GIROCONTO', name: 'Giroconto', category: 'Contanti e servizi bancari', type: 'transfer' },
  { date: '2026-02-02', amount: -20, description: 'CONAD', name: 'Conad', category: 'Alimentari e supermercati' },
];
assert.equal(filterTx(T, {}).length, 4);
assert.equal(filterTx(T, { type: 'expense' }).length, 2);
assert.equal(filterTx(T, { type: 'transfer' }).length, 1);
assert.equal(filterTx(T, { category: 'Alimentari e supermercati', tag: 'casa' }).length, 1);
assert.equal(filterTx(T, { q: 'conad' }).length, 2);
const sp = splitTx(T[0], 8, 'Shopping', 'id2');
assert.deepEqual(sp.map(x => x.amount), [-12, -8]);
assert.equal(sp[1].category, 'Shopping');
assert.equal(splitTx(T[0], 20, 'Shopping', 'id3'), null);
assert.equal(budgetStatus(50, 100).level, 'ok');
assert.equal(budgetStatus(85, 100).level, 'warn');
assert.equal(budgetStatus(120, 100).level, 'over');
assert.equal(budgetStatus(120, 100).left, -20);
const ts = trendSeries(T, '2026-03', 2);
assert.deepEqual(ts.map(x => [x.month, x.earned, x.spent]), [['2026-02', 0, 20], ['2026-03', 1500, 20]]);
const cmp = compareMonths({ earned: 1500, spent: 40, byCat: { 'Alimentari e supermercati': 40 } }, { earned: 1000, spent: 20, byCat: { 'Alimentari e supermercati': 20 } });
assert.equal(cmp.spentDeltaPct, 100);
assert.deepEqual(cmp.topIncrease, { category: 'Alimentari e supermercati', delta: 20 });
assert.equal(leftAfterFixed(1500, 900, 200), 400);
assert.deepEqual(parseTags(' Viaggio, casa ,viaggio '), ['viaggio', 'casa']);
assert.ok(toCSV(T).includes('02/03/2026'));
console.log('ok logic');
// Categorizzazione intelligente: merchantKey pulito, regole utente e nuove regole italiane
assert.equal(merchantKey('PAGAMENTO POS CONAD'), 'conad');
assert.equal(merchantKey('Sumup *trattoria Pagamento con carta'), 'trattoria');
assert.equal(merchantKey({ name: 'Apple one', description: 'Bonifico ricevuto Apple one' }), 'apple one');
assert.equal(categorize({ name: 'Trattoria da Mario', description: 'Trattoria da Mario Pagamento con carta', amount: -1 }), 'Ristoranti e bar');
assert.equal(categorize({ name: 'Apple one', description: 'Bonifico ricevuto Apple one', amount: 13 }), 'Tempo libero');
assert.equal(categorize({ name: 'Triscala srls', description: 'Triscala srls', amount: -15 }, {}, [{ pattern: 'triscala', category: 'Ristoranti e bar' }]), 'Ristoranti e bar');
assert.equal(categorize({ name: 'Y.due srl', description: 'Y.due srl Pagamento con carta', amount: -40 }, { 'due': 'Shopping' }), 'Shopping');
console.log('ok smart-categorize');
// Conti: migrazione, saldo per conto, saldo totale e filtro accountId
import { ensureAccounts, accountBalance, totalBalance } from '../app/js/logic.js';
const mig = ensureAccounts([{ id: '1', amount: -50 }, { id: '2', amount: 200 }], []);
assert.equal(mig.accounts.length, 1);
assert.equal(mig.tx[0].accountId, 'default');
assert.equal(accountBalance(mig.accounts[0], mig.tx), 150);
const accs = [{ id: 'bank', name: 'Banca', initialBalance: 1000 }, { id: 'cash', name: 'Contanti', initialBalance: 50 }];
const tAcc = [{ id: '1', amount: -100, accountId: 'bank' }, { id: '2', amount: 20, accountId: 'cash' }];
assert.equal(accountBalance(accs[0], tAcc), 900);
assert.equal(totalBalance(accs, tAcc), 970);
assert.equal(filterTx(tAcc, { accountId: 'cash' }).length, 1);
console.log('ok accounts');
// PR 2: campi movimento, formatListAmount, dayTotal, excludeFromStats, filtri estesi
import { isExcluded, normalizeTx, formatListAmount, dayTotal } from '../app/js/logic.js';
assert.equal(formatListAmount(-26), '−26,00€');
assert.equal(formatListAmount(1416), '+1.416,00€');
const nt = normalizeTx({ id: 'x1', amount: -15, date: '2026-12-11' });
assert.deepEqual([nt.currency, nt.note, nt.starred, nt.excludeFromStats, nt.seen, nt.isRecurring], ['EUR', '', false, false, true, false]);
const dList = [
  { id: '1', date: '2026-12-11', amount: -30, name: 'Cena', note: 'con Luca', starred: true, seen: false },
  { id: '2', date: '2026-12-11', amount: 10, name: 'Rimborso', isRecurring: true },
  { id: '3', date: '2026-12-11', amount: -200, name: 'Alimentari e supermercati rimborsabile', excludeFromStats: true, accountId: 'bank' },
  { id: '4', date: '2026-12-11', amount: -500, name: 'Giroconto', type: 'transfer', accountId: 'bank' },
];
assert.equal(isExcluded(dList[0]), false);
assert.equal(isExcluded(dList[2]), true);
assert.equal(isExcluded(dList[3]), true);
assert.equal(dayTotal(dList), -20);
assert.equal(dayTotal([dList[2], dList[3]]), null);
// excludeFromStats esclude dalle statistiche ma NON dal saldo del conto
assert.equal(accountBalance({ id: 'bank', initialBalance: 1000 }, [dList[2], dList[3]]), 300);
assert.equal(trendSeries([{ date: '2026-12-11', amount: -40 }, dList[2]], '2026-12', 1)[0].spent, 40);
assert.equal(filterTx(dList, { starred: true }).length, 1);
assert.equal(filterTx(dList, { unseen: true }).length, 1);
assert.equal(filterTx(dList, { type: 'recurring' }).length, 1);
assert.equal(filterTx(dList, { type: 'excluded' }).length, 1);
assert.equal(filterTx(dList, { q: 'luca' }).length, 1);
console.log('ok pr2');
// v0.13.0: mapBankTx, dedupe per bankId, ensureBankAccount e soglia auto-sync 6h
import { mapBankTx, mergeBankTransactions, ensureBankAccount, shouldAutoSyncBank } from '../app/js/logic.js';
const btx = mapBankTx({ id: 'eb_991', date: '2026-12-12', description: 'Pagamento con carta Lidl 4553', amount: -34.2 });
assert.equal(btx.bankId, 'eb_991');
assert.equal(btx.seen, false);
assert.equal(btx.accountId, 'bank');
assert.equal(btx.amount, -34.2);
assert.equal(btx.name, 'Lidl 4553');
assert.equal(mapBankTx({ id: '', date: '2026-12-12', amount: -5 }), null);

// Dedupe: stesso id due volte nello stesso feed + seconda sync -> un solo movimento, nessuna rimozione
const feed = [
  { id: 'tx_1', date: '2026-12-10', description: 'Pagamento con carta Conad', amount: -19.5 },
  { id: 'tx_1', date: '2026-12-10', description: 'Pagamento con carta Conad', amount: -19.5 },
  { id: 'tx_2', date: '2026-12-11', description: 'Accredito stipendio', amount: 1450 },
];
const preExisting = [{ id: 'loc1', date: '2026-12-01', amount: -10, name: 'Caffe', accountId: 'bank' }];
const m1 = mergeBankTransactions(preExisting, feed, { accountId: 'bank', categorizeFn: t => categorize(t) });
assert.equal(m1.added.length, 2);
assert.equal(m1.tx.length, 3);
assert.equal(m1.added[0].category, 'Alimentari e supermercati');
assert.equal(m1.added[1].category, 'Stipendio');
assert.equal(m1.added[0].seen, false);

const m2 = mergeBankTransactions(m1.tx, [{ id: 'tx_1', date: '2026-12-10', description: 'Conad', amount: -19.5 }], { accountId: 'bank' });
assert.equal(m2.added.length, 0);
assert.equal(m2.tx.length, 3);

const bankEns = ensureBankAccount([{ id: 'default', name: 'Conto principale', type: 'bank', initialBalance: 0 }]);
assert.equal(bankEns.changed, true);
assert.equal(bankEns.account.name, 'Conto bancario');
assert.equal(ensureBankAccount([], 'Banca Esempio').account.name, 'Banca Esempio');
assert.equal(ensureBankAccount(bankEns.accounts).changed, false);

const now = Date.parse('2026-12-13T22:00:00Z');
assert.equal(shouldAutoSyncBank('', now), true);
assert.equal(shouldAutoSyncBank('2026-12-13T18:00:00Z', now), false); // 4h < 6h
assert.equal(shouldAutoSyncBank('2026-12-13T15:59:00Z', now), true);  // > 6h
console.log('ok bank-sync');

// --- Nomi banca in italiano (hotfix 0.13.1) ---
const bank1 = mapBankTx({ id: 'b1', date: '2026-12-10', description: 'PAGO CON TARJETA EN SUPERMERCADOS // PAGO CON TARJETA // LIDL 4553 MILANO IT LIDL 4553', amount: -20 }, { accountId: 'bank' });
assert.equal(bank1.name, 'Lidl 4553');
const bank2 = mapBankTx({ id: 'b2', date: '2026-12-10', description: 'ABONO DE NOMINA POR TRANSFERENCIA // INGRESO POR NÓMINA O PENSIÓN // ACME S P A ROSSI MARIO ACME S P A', amount: 1400 }, { accountId: 'bank' });
assert.equal(bank2.name, 'Stipendio · Acme');
assert.equal(categorize({ name: bank2.name, description: bank2.description, amount: 1400 }), 'Stipendio');
const bank3 = mapBankTx({ id: 'b3', date: '2026-12-10', description: 'ADEUDO A SU CARGO // PAGO DE ADEUDO DIRECTO SEPA // N 2026314000746599 eBay S.a.r.l. eBay S.a.r.l.', amount: -30 }, { accountId: 'bank' });
assert.equal(bank3.name, 'Addebito SEPA · eBay S.a.r.l.');
const mRaw = mergeBankTransactions(
  [{ id: 'x1', bankId: 'b1', date: '2026-12-10', amount: -20, name: 'PAGO CON TARJETA EN SUPERMERCADOS // PAGO CON TARJETA // LIDL 4553 MILANO IT LIDL 4553', description: 'PAGO CON TARJETA EN SUPERMERCADOS // PAGO CON TARJETA // LIDL 4553 MILANO IT LIDL 4553', category: 'Alimentari e supermercati', accountId: 'bank' }],
  [{ id: 'b1', date: '2026-12-10', description: 'PAGO CON TARJETA EN SUPERMERCADOS // PAGO CON TARJETA // LIDL 4553 MILANO IT LIDL 4553', amount: -20 }],
  { accountId: 'bank' });
assert.equal(mRaw.tx[0].name, 'Lidl 4553');
assert.equal(mRaw.added.length, 0);
console.log('ok bank-names');


// PR 3: etichette categorie, totali per etichetta, obiettivi %, budget entità, stato ricorrenti
import { labelForCategory, CATEGORY_LABELS } from '../app/js/categorize.js';
import { monthLabelTotals, splitTargets, budgetSpent, recurringStatus } from '../app/js/logic.js';
assert.equal(CATEGORY_LABELS['Bollette e utenze'], 'necessita');
assert.equal(CATEGORY_LABELS['Tempo libero'], 'desideri');
assert.equal(labelForCategory('Alimentari e supermercati'), 'necessita');
assert.equal(labelForCategory('Shopping'), 'desideri');
assert.equal(labelForCategory('Altro'), null);
assert.equal(labelForCategory('Contanti e servizi bancari'), 'desideri');
assert.equal(labelForCategory('Stipendio'), null);
assert.equal(labelForCategory('Alimentari e supermercati', { 'Alimentari e supermercati': 'desideri' }), 'desideri');
assert.equal(labelForCategory('Alimentari e supermercati', { 'Alimentari e supermercati': '' }), null);
const LT = [
  { date: '2026-03-02', amount: 2000, name: 'Stipendio', category: 'Stipendio' },
  { date: '2026-03-03', amount: -100, name: 'Enel', category: 'Bollette e utenze' },
  { date: '2026-03-04', amount: -50, name: 'Conad', category: 'Alimentari e supermercati' },
  { date: '2026-03-05', amount: -30, name: 'Netflix', category: 'Tempo libero' },
  { date: '2026-03-06', amount: -70, name: 'Bonifico amico', category: 'Altro' },
  { date: '2026-03-07', amount: -999, name: 'Giroconto', category: 'Contanti e servizi bancari', type: 'transfer' },
  { date: '2026-02-07', amount: -40, name: 'Conad', category: 'Alimentari e supermercati' },
];
const lt = monthLabelTotals(LT, '2026-03');
assert.deepEqual(lt.labels, { necessita: 150, desideri: 30 });
assert.equal(lt.unlabeled, 70);
assert.equal(lt.income, 2000);
assert.equal(lt.spent, 250);
assert.equal(lt.saved, 1750);
assert.deepEqual(splitTargets(2000, { save: 20, fixed: 50, fun: 30 }), { save: 400, fixed: 1000, fun: 600 });
assert.deepEqual(splitTargets(1000), { save: 200, fixed: 500, fun: 300 });
const budEnt = { id: 'b1', nome: 'Casa', categorie: ['Bollette e utenze', 'Casa'], limit: 300, alert: 80 };
assert.equal(budgetSpent(budEnt, LT, '2026-03'), 100);
assert.equal(budgetSpent(budEnt, LT, '2026-02'), 0);
const recN = { id: 'r1', nome: 'Netflix', categoria: 'Tempo libero', amount: -15.99, giorno: 9, accountId: 'default', attiva: true };
const stP = recurringStatus(recN, [{ date: '2026-03-09', amount: -15.49, name: 'Netflix', category: 'Tempo libero' }], '2026-03');
assert.equal(stP.paid, true);
assert.equal(stP.expectedDate, '2026-03-09');
assert.equal(recurringStatus(recN, LT, '2026-03').paid, false); // in LT Netflix è -30: fuori tolleranza ±1
assert.equal(recurringStatus({ ...recN, giorno: 31 }, [], '2026-02').expectedDate, '2026-02-28');
assert.equal(recurringStatus({ ...recN, attiva: false }, [{ date: '2026-03-09', amount: -15.99, name: 'Netflix', category: 'Tempo libero' }], '2026-03').paid, false);
console.log('ok pr3');

// Restyle 0.15: umore della mascotte dagli aggregati del mese
import { mascotMood } from '../app/js/logic.js';
assert.equal(mascotMood({ saved: 500, saveGoal: 400, budgetsOver: 0 }), 'contenta');
assert.equal(mascotMood({ saved: 400, saveGoal: 400, budgetsOver: 0 }), 'contenta');
assert.equal(mascotMood({ saved: 100, saveGoal: 400, budgetsOver: 0 }), 'neutra');
assert.equal(mascotMood({ saved: 0, saveGoal: 0, budgetsOver: 0 }), 'neutra');
assert.equal(mascotMood({}), 'neutra');
assert.equal(mascotMood({ saved: 900, saveGoal: 400, budgetsOver: 1 }), 'in-rosso');
assert.equal(mascotMood({ saved: -50, saveGoal: 400, budgetsOver: 0 }), 'in-rosso');
console.log('ok mascot');

// Semplificazione Necessità & Desideri: migrazione delle etichette legacy.
// Il vecchio blocco "Obblighi" confluisce in "Necessità"; "Nessuna" (stringa
// vuota) resta invariata; i valori sconosciuti vengono scartati.
import { migrateLabelOverrides } from '../app/js/logic.js';
import { LABEL_NAMES } from '../app/js/categorize.js';
assert.deepEqual(migrateLabelOverrides({ 'Bollette e utenze': 'obblighi' }), { 'Bollette e utenze': 'necessita' });
assert.deepEqual(migrateLabelOverrides({ Casa: 'Obblighi', 'Alimentari e supermercati': 'Necessità', 'Tempo libero': 'Desideri' }), { Casa: 'necessita', 'Alimentari e supermercati': 'necessita', 'Tempo libero': 'desideri' });
assert.deepEqual(migrateLabelOverrides({ 'Alimentari e supermercati': 'necessita', Shopping: 'desideri', Bonifici: '' }), { 'Alimentari e supermercati': 'necessita', Shopping: 'desideri', Bonifici: '' });
assert.deepEqual(migrateLabelOverrides({ 'Alimentari e supermercati': 'valore-sconosciuto' }), {});
assert.deepEqual(migrateLabelOverrides(), {});
assert.deepEqual(migrateLabelOverrides(null), {});
assert.equal(labelForCategory('Bollette e utenze', migrateLabelOverrides({ 'Bollette e utenze': 'obblighi' })), 'necessita');
assert.equal(labelForCategory('Casa', migrateLabelOverrides({ Casa: 'obblighi' })), 'necessita');
// I totali mensili normalizzano da soli gli override legacy: la Alimentari e supermercati con
// override "Obblighi" finisce nelle Necessità insieme alle Bollette e utenze.
const ltMig = monthLabelTotals(LT, '2026-03', { 'Alimentari e supermercati': 'obblighi' });
assert.deepEqual(ltMig.labels, { necessita: 150, desideri: 30 });
assert.equal(ltMig.unlabeled, 70);
// Del vecchio vocabolario non resta traccia nelle mappe delle etichette.
assert.equal(Object.values(CATEGORY_LABELS).includes('obblighi'), false);
assert.deepEqual(Object.keys(LABEL_NAMES).sort(), ['desideri', 'necessita']);
console.log('ok label-migration');


// v0.28.1: audit completo del catalogo categorie. «Regali» esisteva
// solo in CATEGORY_LABELS e nella mappa di migrazione, ma NON in
// CATEGORIES: non era selezionabile dal picker. Ora è una categoria
// completa (icona gift, sottotitolo, colore), la migrazione NON la
// rimappa più in Altro e la sua etichetta resta 'necessita' (conta
// nelle Necessità). «Fitness» non esisteva in nessuna mappa: creata
// ex novo (etichetta prima 'necessita' come Salute e benessere, poi
// corretta da 21/12 -> 'desideri', fix v0.28.4), icona
// bicicletta disegnata nel set interno, riquadro arancione.
import { CATEGORIES, migrateCategoryName } from '../app/js/categorize.js';
assert.ok(CATEGORIES['Regali']);
assert.equal(CATEGORIES['Regali'].icon, 'gift');
assert.equal(CATEGORIES['Regali'].sub, 'Regali e doni');
assert.equal(migrateCategoryName('Regali'), 'Regali');
assert.equal(CATEGORIES['Shopping'].icon, 'bag');
assert.equal(labelForCategory('Shopping'), 'desideri');
assert.equal(labelForCategory('Regali'), 'necessita');
assert.ok(CATEGORIES['Fitness']);
assert.equal(CATEGORIES['Fitness'].icon, 'bike'); // v0.28.7: bicicletta Bilance, non piu' il manubrio
assert.equal(CATEGORIES['Fitness'].sub, 'Palestra, sport, attrezzatura');
assert.equal(labelForCategory('Fitness'), 'desideri'); // correzione 21/12: Fitness e' Desideri
assert.equal(labelForCategory('Salute e benessere'), 'necessita'); // Salute resta Necessita': si sposta solo Fitness
// Completezza: ogni categoria del picker ha icona, colore, gruppo e
// sottotitolo; nessuna chiave della mappa di migrazione è una
// categoria viva (niente alias/doppioni nel picker).
for (const [name, c] of Object.entries(CATEGORIES)) {
  assert.ok(c.icon && c.color && c.group && c.sub, 'categoria incompleta: ' + name);
}
for (const alias of Object.keys(CATEGORY_MIGRATION_V25)) {
  assert.equal(CATEGORIES[alias], undefined, 'alias nel picker: ' + alias);
}
// Flussi: Regali e Alimentari nelle Necessità; Fitness nei Desideri
// (correzione 21/12, v0.28.4: Fitness non va piu' in Necessità).
const ltRF = monthLabelTotals([
  { date: '2026-03-05', amount: -50, category: 'Regali' },
  { date: '2026-03-06', amount: -30, category: 'Fitness' },
  { date: '2026-03-07', amount: -45, category: 'Alimentari e supermercati' },
], '2026-03');
assert.deepEqual(ltRF.labels, { necessita: 95, desideri: 30 });
console.log('ok catalogo-categorie-0281');

// v0.16: apprendimento — la regola vale per i movimenti futuri (categorize)
// e si applica subito a quelli esistenti simili; la scelta manuale vince
// sempre e i trasferimenti non vengono mai toccati.
import { learnRule, applyLearnedRules, detectRecurringIds, applyRecurringDetection } from '../app/js/logic.js';
const learned16 = learnRule({}, { name: 'Triscala srls', description: 'Triscala srls Pagamento con carta', amount: -15 }, 'Ristoranti e bar');
assert.deepEqual(learned16, { triscala: 'Ristoranti e bar' });
assert.equal(categorize({ name: 'Triscala srls', description: 'Triscala srls', amount: -20 }, learned16), 'Ristoranti e bar');
const ex16 = [
  { id: 'a', date: '2026-03-01', amount: -15, name: 'Triscala srls', description: 'Triscala srls', category: 'Altro' },
  { id: 'b', date: '2026-03-02', amount: -15, name: 'Triscala srls', description: 'Triscala srls', category: 'Shopping', catManual: true },
  { id: 'c', date: '2026-03-03', amount: -15, name: 'Triscala srls', description: 'Triscala srls', category: 'Contanti e servizi bancari', type: 'transfer' },
];
const ap16 = applyLearnedRules(ex16, learned16);
assert.equal(ap16.tx[0].category, 'Ristoranti e bar');
assert.equal(ap16.tx[1].category, 'Shopping'); // manuale: vince sempre
assert.equal(ap16.tx[2].category, 'Contanti e servizi bancari'); // trasferimento: mai toccato
assert.equal(ap16.changed, 1);
assert.equal(ex16[0].category, 'Altro'); // input non mutato
assert.deepEqual([normalizeTx({ id: 'z' }).catManual, normalizeTx({ id: 'z' }).recManual], [false, false]);
const sp16 = splitTx({ date: '2026-03-02', amount: -20, description: 'CONAD', name: 'Conad', category: 'Alimentari e supermercati' }, 8, 'Shopping', 'idR');
assert.equal(sp16[1].category, 'Shopping');
assert.equal(sp16[1].catManual, true); // categoria della seconda parte scelta dall'utente
console.log('ok learning');

// v0.16: rilevamento abbonamenti/ricorrenze — stessa origine, stesso importo
// (tolleranza +/-1 euro), intervalli regolari settimanali o mensili.
const subM = ['2026-09-12', '2026-10-12', '2026-11-12', '2026-12-12'].map((d, i) => ({ id: 'n' + i, date: d, amount: -12.99, name: 'Netflix', description: 'Netflix', category: 'Tempo libero' }));
const detM = applyRecurringDetection(subM);
assert.equal(detM.marked, 4);
assert.ok(detM.tx.every(t => t.isRecurring));
assert.deepEqual([...detectRecurringIds(subM)].sort(), ['n0', 'n1', 'n2', 'n3']);
const subW = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].map((d, i) => ({ id: 'w' + i, date: d, amount: -7.5, name: 'Palestra', description: 'Palestra', category: 'Tempo libero' }));
assert.equal(applyRecurringDetection(subW).marked, 4);
const irr = ['2026-11-02', '2026-11-05', '2026-11-20', '2026-12-01'].map((d, i) => ({ id: 'i' + i, date: d, amount: -7.5, name: 'Palestra', description: 'Palestra', category: 'Tempo libero' }));
assert.equal(applyRecurringDetection(irr).marked, 0); // intervalli irregolari
const diffAmt = ['2026-09-12', '2026-10-12', '2026-11-12'].map((d, i) => ({ id: 'd' + i, date: d, amount: [-10, -25, -10][i], name: 'Netflix', description: 'Netflix', category: 'Tempo libero' }));
assert.equal(applyRecurringDetection(diffAmt).marked, 0); // importi troppo diversi
const twoOnly = subM.slice(0, 2).map(t => ({ ...t, id: 't' + t.id }));
assert.equal(applyRecurringDetection(twoOnly).marked, 0); // servono almeno 3 addebiti
const manOff = subM.map(t => ({ ...t, id: 'm' + t.id, isRecurring: false, recManual: true }));
const moRes = applyRecurringDetection(manOff);
assert.equal(moRes.marked, 0);
assert.ok(moRes.tx.every(t => t.isRecurring === false)); // toggle manuale OFF mai sovrascritto
const manOn = [{ id: 'solo', date: '2026-12-01', amount: -9.99, name: 'Spotify', description: 'Spotify', category: 'Tempo libero', isRecurring: true, recManual: true }];
assert.equal(applyRecurringDetection(manOn).tx[0].isRecurring, true); // ne' smarcato ne' contato
console.log('ok recurring-detect');

// v0.16: nomi puliti — l'addebito SEPA di PayPal diventa "PayPal", la carta
// Netflix diventa "Netflix"; i nomi verbosi gia' importati si ripuliscono
// alla sincronizzazione successiva. eBay resta com'era (test bank-names).
const pp16 = mapBankTx({ id: 'b9', date: '2026-12-10', description: 'ADEUDO A SU CARGO // PAGO DE ADEUDO DIRECTO SEPA // N 2026348000681790 PayPal Europe S.a.r.l. et Cie S.C.A', amount: -13.98 }, { accountId: 'bank' });
assert.equal(pp16.name, 'PayPal');
const nf16 = mapBankTx({ id: 'b10', date: '2026-12-10', description: 'PAGO CON TARJETA EN SUSCRIPCIONES // PAGO CON TARJETA // NETFLIX.COM', amount: -12.99 }, { accountId: 'bank' });
assert.equal(nf16.name, 'Netflix');
const mPp = mergeBankTransactions(
  [{ id: 'x9', bankId: 'b9', date: '2026-12-10', amount: -13.98, name: 'Addebito SEPA · PayPal Europe S.a.r.l. et Cie S.C.A', description: 'ADEUDO A SU CARGO // PAGO DE ADEUDO DIRECTO SEPA // N 2026348000681790 PayPal Europe S.a.r.l. et Cie S.C.A', category: 'Shopping', accountId: 'bank' }],
  [{ id: 'b9', date: '2026-12-10', description: 'ADEUDO A SU CARGO // PAGO DE ADEUDO DIRECTO SEPA // N 2026348000681790 PayPal Europe S.a.r.l. et Cie S.C.A', amount: -13.98 }],
  { accountId: 'bank' });
assert.equal(mPp.tx[0].name, 'PayPal');
assert.equal(mPp.added.length, 0);
console.log('ok bank-names-016');

// v0.18: rimborsi a scalare — un'entrata assegnata a una categoria con
// etichetta scala dal totale speso di quell'etichetta e NON conta come
// entrata nelle statistiche; senza etichetta le sezioni restano intatte;
// in un'altra etichetta non scala questa. Il saldo del conto non cambia:
// il rimborso resta un'entrata contabile.
import { isRefund, sectionMovements } from '../app/js/logic.js';
const RT = [
  { id: 'r1', date: '2026-03-02', amount: 2000, name: 'Stipendio', category: 'Stipendio' },
  { id: 'r2', date: '2026-03-03', amount: -200, name: 'Shopping vario', category: 'Shopping' },
  { id: 'r3', date: '2026-03-10', amount: 20, name: 'Rimborso negozio', category: 'Shopping' },
  { id: 'r4', date: '2026-03-05', amount: -100, name: 'Enel', category: 'Bollette e utenze' },
  { id: 'r5', date: '2026-03-11', amount: 500, name: 'Bonifico ricevuto', category: 'Altro' },
  { id: 'r6', date: '2026-03-12', amount: -70, name: 'Bonifico amico', category: 'Altro' },
  { id: 'r7', date: '2026-03-13', amount: 30, name: 'Rimborso bolletta', category: 'Bollette e utenze', type: 'transfer' },
];
const rt = monthLabelTotals(RT, '2026-03');
assert.deepEqual(rt.labels, { necessita: 100, desideri: 180 }); // Desideri: 200 spesi - 20 di rimborso
assert.equal(rt.unlabeled, 70);
assert.equal(rt.income, 2500); // stipendio + bonifico senza etichetta; il rimborso NON è entrata
assert.equal(rt.spent, 350);   // 370 di uscite - 20 di rimborso
assert.equal(rt.saved, 2150);
assert.equal(isRefund(RT[2]), true);   // entrata Shopping (Desideri)
assert.equal(isRefund(RT[4]), false);  // Altro: nessuna etichetta
assert.equal(isRefund(RT[6]), false);  // trasferimento interno
assert.equal(isRefund(RT[1]), false);  // uscita, non entrata
// Il rimborso resta un'entrata per il saldo del conto (contabilità invariata)
assert.equal(accountBalance({ id: 'default', initialBalance: 0 }, RT.map(t => ({ ...t, accountId: 'default' }))), 2180);
// Rimborsi oltre la spesa della stessa categoria: il rimborso netta solo
// fino al tetto della spesa; per categorie Desideri l'eccedenza va nel
// canale sales (budget Desideri), non in income, e il bucket non va mai negativo.
const rtOver = monthLabelTotals([
  { date: '2026-03-03', amount: -50, name: 'Netflix', category: 'Tempo libero' },
  { date: '2026-03-10', amount: 80, name: 'Rimborso', category: 'Tempo libero' },
], '2026-03');
assert.equal(rtOver.labels.desideri, 0);
assert.equal(rtOver.spent, 0);
assert.equal(rtOver.income, 0);
assert.equal(rtOver.sales, 30); // 80 - 50 nettati: eccedenza Desideri nel canale sales
assert.equal(rtOver.saved, 0);
// Rimborso in una categoria senza spesa nel periodo: tetto zero, quindi
// non netta nulla ed è entrata piena; l'altra etichetta resta intatta.
const rtOther = monthLabelTotals([
  { date: '2026-03-03', amount: -200, name: 'Shopping vario', category: 'Shopping' },
  { date: '2026-03-10', amount: 20, name: 'Rimborso farmacia', category: 'Salute e benessere' },
], '2026-03');
assert.deepEqual(rtOther.labels, { necessita: 0, desideri: 200 });
assert.equal(rtOther.income, 20);
assert.equal(rtOther.spent, 200);
// Override utente che toglie l'etichetta: il "rimborso" torna entrata piena
const rtOv = monthLabelTotals(RT, '2026-03', { Shopping: '' });
assert.deepEqual(rtOv.labels, { necessita: 100, desideri: 0 });
assert.equal(rtOv.unlabeled, 270);
assert.equal(rtOv.income, 2520);
assert.equal(rtOv.spent, 370);
// Anche budget entità e andamento mensile usano i totali netti
assert.equal(budgetSpent({ categorie: ['Shopping'] }, RT, '2026-03'), 180);
const rtTrend = trendSeries(RT, '2026-03', 1);
assert.deepEqual([rtTrend[0].earned, rtTrend[0].spent], [2500, 350]);
console.log('ok refunds-net');

// v0.18: drill-down — i movimenti che compongono il totale di una sezione
// o di una categoria sono esattamente quelli del mese selezionato, e la
// loro somma netta è il totale mostrato.
const idsOf = list => list.map(t => t.id).sort();
assert.deepEqual(idsOf(sectionMovements(RT, '2026-03', { label: 'desideri' })), ['r2', 'r3']); // spesa + suo rimborso
assert.deepEqual(idsOf(sectionMovements(RT, '2026-03', { label: 'necessita' })), ['r4']);      // il trasferimento r7 resta fuori
assert.deepEqual(idsOf(sectionMovements(RT, '2026-03', { label: null })), ['r6']);             // senza etichetta: solo uscite
assert.deepEqual(idsOf(sectionMovements(RT, '2026-03', { category: 'Shopping' })), ['r2', 'r3']);
assert.deepEqual(idsOf(sectionMovements(RT, '2026-03', { category: 'Altro' })), ['r6']);    // l'entrata senza etichetta non compone il totale categoria
assert.deepEqual(idsOf(sectionMovements(RT, '2026-02', { label: 'desideri' })), []);
const netOf = list => -list.reduce((s, t) => s + t.amount, 0);
assert.equal(netOf(sectionMovements(RT, '2026-03', { label: 'desideri' })), rt.labels.desideri);
assert.equal(netOf(sectionMovements(RT, '2026-03', { label: null })), rt.unlabeled);
assert.equal(netOf(sectionMovements(RT, '2026-03', { category: 'Shopping' })), 180);
console.log('ok drill-down');

// v0.19: vista abbonamenti — aggregazione per esercente, prossimo rinnovo,
// totali mensile/annuale ed equivalente mensile dei settimanali.
import { subscriptions, forecastMonthEnd, categoryAverages } from "../app/js/logic.js";
const subTx = [
  { id: "s1", date: "2026-10-12", amount: -12.99, name: "Netflix", description: "Netflix", category: "Tempo libero", isRecurring: true },
  { id: "s2", date: "2026-11-12", amount: -12.99, name: "Netflix", description: "Netflix", category: "Tempo libero", isRecurring: true },
  { id: "s3", date: "2026-12-12", amount: -12.99, name: "Netflix", description: "Netflix", category: "Tempo libero", isRecurring: true },
  { id: "s4", date: "2026-11-23", amount: -10, name: "Palestra", description: "Palestra", category: "Tempo libero", isRecurring: true },
  { id: "s5", date: "2026-11-30", amount: -10, name: "Palestra", description: "Palestra", category: "Tempo libero", isRecurring: true },
  { id: "s6", date: "2026-12-07", amount: -10, name: "Palestra", description: "Palestra", category: "Tempo libero", isRecurring: true },
  { id: "s7", date: "2026-12-14", amount: -10, name: "Palestra", description: "Palestra", category: "Tempo libero", isRecurring: true },
  { id: "s8", date: "2026-12-01", amount: -50, name: "Conad", description: "Conad", category: "Alimentari e supermercati" },
];
const subs19 = subscriptions(subTx, [], "2026-12-15");
assert.equal(subs19.items.length, 2);
const nf19 = subs19.items.find(x => x.name === "Netflix");
assert.equal(nf19.cadence, "mensile");
assert.equal(nf19.lastDate, "2026-12-12");
assert.equal(nf19.nextDate, "2027-01-12");
assert.equal(Math.round(nf19.monthlyEquivalent * 100), 1299);
const gym19 = subs19.items.find(x => x.name === "Palestra");
assert.equal(gym19.cadence, "settimanale");
assert.equal(gym19.nextDate, "2026-12-21");
assert.equal(Math.round(gym19.monthlyEquivalent * 100), Math.round(10 * 52 / 12 * 100));
assert.equal(subs19.items[0].name, "Palestra"); // ordinati per prossimo rinnovo
assert.equal(Math.round(subs19.totalMonthly * 100), Math.round((12.99 + 10 * 52 / 12) * 100));
assert.equal(Math.round(subs19.totalAnnual * 100), Math.round(subs19.totalMonthly * 12 * 100));
assert.equal(subs19.totaleMensile, subs19.totalMonthly);
// Ricorrente-entita attiva non rappresentata: entra con prossimo addebito dal giorno del mese; quella gia rappresentata no.
const subsRec = subscriptions(subTx, [
  { id: "r1", nome: "Affitto", categoria: "Casa", amount: -600, giorno: 20, accountId: "default", attiva: true },
  { id: "r2", nome: "Netflix", categoria: "Tempo libero", amount: -12.99, giorno: 12, accountId: "default", attiva: true },
  { id: "r3", nome: "Vecchio", categoria: "Casa", amount: -100, giorno: 5, accountId: "default", attiva: false },
], "2026-12-15");
assert.equal(subsRec.items.length, 3);
const aff19 = subsRec.items.find(x => x.name === "Affitto");
assert.equal(aff19.nextDate, "2026-12-20");
assert.equal(aff19.cadence, "mensile");
assert.equal(Math.round(subsRec.totalMonthly * 100), Math.round((600 + 12.99 + 10 * 52 / 12) * 100));
console.log("ok subscriptions");

// v0.19: previsione fine mese — saldo + ricorrenti residue - proiezione variabile.
const fcTx = [
  { id: "f0", date: "2026-11-01", amount: 1000, name: "Stipendio", description: "Stipendio", category: "Stipendio", accountId: "default" },
  { id: "f1", date: "2026-12-02", amount: -150, name: "Conad", description: "Conad", category: "Alimentari e supermercati", accountId: "default" },
  { id: "f2", date: "2026-12-05", amount: -150, name: "Conad", description: "Conad", category: "Alimentari e supermercati", accountId: "default" },
  { id: "f3", date: "2026-10-12", amount: -12.99, name: "Netflix", description: "Netflix", category: "Tempo libero", isRecurring: true, accountId: "default" },
  { id: "f4", date: "2026-11-12", amount: -12.99, name: "Netflix", description: "Netflix", category: "Tempo libero", isRecurring: true, accountId: "default" },
  { id: "f5", date: "2026-12-12", amount: -12.99, name: "Netflix", description: "Netflix", category: "Tempo libero", isRecurring: true, accountId: "default" },
];
const fcRecs = [
  { id: "fr1", nome: "Affitto", categoria: "Casa", amount: -600, giorno: 20, accountId: "default", attiva: true },
  { id: "fr2", nome: "Stipendio Acme", categoria: "Stipendio", amount: 1000, giorno: 27, accountId: "default", attiva: true },
];
const fc = forecastMonthEnd(fcTx, fcRecs, "2026-12-15", [{ id: "default", name: "Conto", initialBalance: 0 }]);
assert.equal(Math.round(fc.balance * 100), Math.round((1000 - 300 - 38.97) * 100));
assert.equal(fc.expectedOut, 600); // affitto non ancora pagato; Netflix gia addebitato il 12, prossimo a gennaio
assert.equal(fc.expectedIncome, 1000);
assert.equal(fc.daysRemaining, 16);
assert.equal(Math.round(fc.dailyAvg * 100), 2000); // 300 euro variabili in 15 giorni
assert.equal(Math.round(fc.projectedVariable * 100), 32000);
assert.equal(Math.round(fc.forecast * 100), Math.round((fc.balance + 1000 - 600 - 320) * 100));
assert.equal(fc.safeToSpend, 0); // solo restante Desideri (28/12/2026) — qui entrate di dicembre 0, obiettivo 0, restante 0
assert.equal(Math.round(fc.dailyQuota * 100), Math.round(fc.safeToSpend / 16 * 100));
assert.equal(fc.saldoPrevisto, fc.forecast);
console.log("ok forecast");

// v0.26.1 regressione (segnalata il 17/12/2026): il saldo include i cicli
// precedenti, il "puoi spendere ancora" no. Dal 28/12/2026 conta solo
// il restante del budget Desideri del ciclo (sostituisce la somma Nec+Des v0.28.2).
const fcOld = forecastMonthEnd([
  { id: "o1", date: "2026-11-05", amount: 5000, name: "Stipendio", description: "Stipendio", category: "Stipendio", accountId: "default" },
  { id: "o2", date: "2026-12-02", amount: 100, name: "Vendita", description: "Vendita", category: "Altro", accountId: "default" },
  { id: "o3", date: "2026-12-03", amount: -30, name: "Conad", description: "Conad", category: "Alimentari e supermercati", accountId: "default" },
], [], "2026-12-15", [{ id: "default", name: "Conto", initialBalance: 0 }]);
assert.equal(Math.round(fcOld.balance * 100), 507000);
assert.equal(Math.round(fcOld.safeToSpend * 100), 3000); // solo restante Desideri: obiettivo 30 - spesi 0 = 30 (il restante Nec 20 non conta); il saldo resta 5.070
console.log("ok safeToSpend ciclo");

// v0.19: medie per categoria — media mensile netta, rimborsi a scalare.
const avgTx = [
  { date: "2026-12-03", amount: -120, name: "Conad", category: "Alimentari e supermercati" },
  { date: "2026-11-03", amount: -60, name: "Conad", category: "Alimentari e supermercati" },
  { date: "2026-12-04", amount: -200, name: "Shopping vario", category: "Shopping" },
  { date: "2026-12-10", amount: 20, name: "Rimborso negozio", category: "Shopping" },
  { date: "2026-06-03", amount: -999, name: "Conad vecchio", category: "Alimentari e supermercati" },
];
const avgs = categoryAverages(avgTx, "2026-12", 6);
assert.equal(avgs["Alimentari e supermercati"], 30); // (120+60)/6, il movimento di giugno e fuori finestra
assert.equal(avgs["Shopping"], 30); // (200-20 di rimborso)/6
assert.equal(categoryAverages(avgTx, "2026-12", 3)["Alimentari e supermercati"], 60);
console.log("ok category-averages");

// v0.20: avvisi automatici — rinnovo entro 7 giorni presente, a 10 giorni assente.
import { smartAlerts, bulkSetCategory, bulkMarkSeen, serializeFilter, deserializeFilter, normalizeSavedFilters } from "../app/js/logic.js";
const recAffitto = [{ id: "a1", nome: "Affitto", categoria: "Casa", amount: -600, giorno: 20, accountId: "default", attiva: true }];
const alRenew = smartAlerts([], recAffitto, [], "2026-12-15");
assert.equal(alRenew.length, 1);
assert.equal(alRenew[0].type, "renewal");
assert.equal(alRenew[0].name, "Affitto");
assert.equal(alRenew[0].date, "2026-12-20");
assert.equal(alRenew[0].amount, -600);
assert.equal(alRenew[0].days, 5);
const recLontano = [{ id: "a2", nome: "Affitto", categoria: "Casa", amount: -600, giorno: 25, accountId: "default", attiva: true }];
assert.equal(smartAlerts([], recLontano, [], "2026-12-15").filter(a => a.type === "renewal").length, 0); // 10 giorni: fuori finestra
// Confine: esattamente 7 giorni entra, 8 no.
const rec7 = [{ id: "a3", nome: "Affitto", categoria: "Casa", amount: -600, giorno: 22, accountId: "default", attiva: true }];
assert.equal(smartAlerts([], rec7, [], "2026-12-15").filter(a => a.type === "renewal").length, 1);
const rec8 = [{ id: "a4", nome: "Affitto", categoria: "Casa", amount: -600, giorno: 23, accountId: "default", attiva: true }];
assert.equal(smartAlerts([], rec8, [], "2026-12-15").filter(a => a.type === "renewal").length, 0);
console.log("ok smart-alerts-renewal");

// v0.20: movimento insolito (oltre il doppio della media categoria e oltre 50 euro, ultimi 30 giorni) e movimento grande.
const unTx = [
  { id: "u0", date: "2026-09-10", amount: -30, name: "Conad", description: "Conad", category: "Alimentari e supermercati" },
  { id: "u1", date: "2026-10-10", amount: -30, name: "Conad", description: "Conad", category: "Alimentari e supermercati" },
  { id: "u2", date: "2026-11-10", amount: -30, name: "Conad", description: "Conad", category: "Alimentari e supermercati" },
  { id: "u3", date: "2026-12-10", amount: -80, name: "Conad maxi", description: "Conad maxi", category: "Alimentari e supermercati" },
  { id: "u4", date: "2026-12-11", amount: -40, name: "Conad", description: "Conad", category: "Alimentari e supermercati" },
  { id: "u5", date: "2026-09-05", amount: -200, name: "Enel", description: "Enel", category: "Casa" },
  { id: "u6", date: "2026-10-05", amount: -200, name: "Enel", description: "Enel", category: "Casa" },
  { id: "u7", date: "2026-11-05", amount: -200, name: "Enel", description: "Enel", category: "Casa" },
  { id: "u8", date: "2026-12-09", amount: -120, name: "Enel", description: "Enel", category: "Casa" },
  { id: "u9", date: "2026-06-20", amount: -90, name: "Conad vecchio", description: "Conad vecchio", category: "Alimentari e supermercati" },
];
const alUn = smartAlerts(unTx, [], [], "2026-12-15");
const unusual = alUn.filter(a => a.type === "unusual");
assert.equal(unusual.length, 1);
assert.equal(unusual[0].id, "u3"); // 80 > 2 * media Alimentari e supermercati e > 50, entro 30 giorni
assert.equal(alUn.some(a => a.id === "u4"), false); // 40 euro: sotto la soglia assoluta di 50
assert.equal(alUn.some(a => a.id === "u8"), false); // 120 ma sotto il doppio della media Casa
assert.equal(alUn.some(a => a.id === "u9"), false); // fuori dalla finestra di 30 giorni
const largeTx = [
  { id: "g1", date: "2026-12-12", amount: -600, name: "TV nuova", description: "TV nuova", category: "Elettronica" },
  { id: "g2", date: "2026-12-12", amount: -700, name: "Affitto", description: "Affitto", category: "Casa", isRecurring: true },
  { id: "g3", date: "2026-12-12", amount: -499, name: "Telefono", description: "Telefono", category: "Elettronica" },
  { id: "g4", date: "2026-11-01", amount: -900, name: "Vecchio acquisto", description: "Vecchio acquisto", category: "Elettronica" },
];
const alLarge = smartAlerts(largeTx, [], [], "2026-12-15");
const large = alLarge.filter(a => a.type === "large");
assert.equal(large.length, 1);
assert.equal(large[0].id, "g1"); // >= 500, ultimi 30 giorni, non ricorrente
assert.equal(alLarge.some(a => a.id === "g2"), false); // ricorrente: niente avviso grande
assert.equal(alLarge.some(a => a.id === "g3"), false); // 499 < 500
assert.equal(alLarge.some(a => a.id === "g4"), false); // fuori dai 30 giorni
assert.deepEqual(smartAlerts([], [], [], "2026-12-15"), []);
console.log("ok smart-alerts-amounts");

// v0.20: categorizzazione in blocco — solo i selezionati, catManual impostato, altri intatti, input non mutato.
const bulkTx = [
  { id: "b1", date: "2026-12-01", amount: -10, name: "A", category: "Altro" },
  { id: "b2", date: "2026-12-02", amount: -20, name: "B", category: "Altro" },
  { id: "b3", date: "2026-12-03", amount: -30, name: "C", category: "Alimentari e supermercati" },
];
const bulkOut = bulkSetCategory(bulkTx, ["b1", "b3"], "Shopping");
assert.equal(bulkOut[0].category, "Shopping");
assert.equal(bulkOut[0].catManual, true);
assert.equal(bulkOut[2].category, "Shopping");
assert.equal(bulkOut[2].catManual, true);
assert.equal(bulkOut[1], bulkTx[1]); // non selezionato: stesso oggetto, intatto
assert.equal(bulkTx[0].category, "Altro"); // input non mutato
assert.equal(bulkTx[0].catManual, undefined);
assert.deepEqual(bulkSetCategory(bulkTx, [], "Shopping").map(t => t.category), ["Altro", "Altro", "Alimentari e supermercati"]);
const seenOut = bulkMarkSeen([{ id: "s1", seen: false }, { id: "s2", seen: false }], ["s2"]);
assert.deepEqual(seenOut.map(t => t.seen), [false, true]);
console.log("ok bulk-category");

// v0.20: filtro salvato — round-trip di serializzazione e applicazione in filterTx identica all'originale.
const fOrig = { q: "conad", type: "expense", category: "Alimentari e supermercati", tag: "casa", starred: true, unseen: false };
const fSaved = serializeFilter(fOrig);
const fRound = deserializeFilter(JSON.parse(JSON.stringify(fSaved)));
assert.deepEqual(fRound, { q: "conad", type: "expense", category: "Alimentari e supermercati", tag: "casa", accountId: "", starred: true, unseen: false });
assert.deepEqual(deserializeFilter(JSON.stringify(fSaved)), fRound); // anche da stringa JSON
const fList = [
  { id: "f1", date: "2026-03-02", amount: -20, name: "Conad", description: "CONAD", category: "Alimentari e supermercati", tags: ["casa"], starred: true },
  { id: "f2", date: "2026-03-03", amount: -25, name: "Conad", description: "CONAD", category: "Alimentari e supermercati", tags: ["casa"], starred: false },
  { id: "f3", date: "2026-03-04", amount: -20, name: "Conad", description: "CONAD", category: "Shopping", tags: ["casa"], starred: true },
  { id: "f4", date: "2026-03-05", amount: 900, name: "Conad stipendio", description: "CONAD", category: "Alimentari e supermercati", tags: ["casa"], starred: true },
];
assert.deepEqual(filterTx(fList, fRound).map(t => t.id), filterTx(fList, fOrig).map(t => t.id));
assert.deepEqual(filterTx(fList, fRound).map(t => t.id), ["f1"]);
assert.deepEqual(deserializeFilter("non-json"), serializeFilter({}));
assert.deepEqual(normalizeSavedFilters([{ id: "x", name: " Solo spese casa ", filter: fSaved }, { name: "" }, null]).map(x => [x.id, x.name]), [["x", "Solo spese casa"]]);
assert.deepEqual(normalizeSavedFilters("nope"), []);
console.log("ok saved-filters");

// v0.21: trasferimenti accoppiati tra conti — coppia collegata, saldi per
// conto e totale invariato, esclusione dalle statistiche, cancellazione accoppiata.
import { makeTransferPair, removeTxWithPeer, transferPeerOf, goalProgress, applyGoalContribution, normalizeGoal, normalizeRecurrent } from "../app/js/logic.js";
{
  let n = 0; const gen = () => "tp" + (++n);
  const pair = makeTransferPair({ date: "2026-12-10", amount: 250, name: "Giroconto", fromAccountId: "a1", toAccountId: "a2" }, gen);
  assert.equal(pair.length, 2);
  assert.deepEqual(pair.map(x => x.amount), [-250, 250]);
  assert.equal(pair[0].type, "transfer"); assert.equal(pair[1].type, "transfer");
  assert.ok(pair[0].transferId); assert.equal(pair[0].transferId, pair[1].transferId);
  assert.equal(pair[0].transferPeer, pair[1].id); assert.equal(pair[1].transferPeer, pair[0].id);
  assert.equal(pair[0].date, pair[1].date);
  assert.equal(transferPeerOf(pair, pair[0]).id, pair[1].id);
  assert.equal(normalizeTx(pair[0]).transferId, pair[0].transferId);
  const accs21 = [{ id: "a1", name: "A", initialBalance: 1000 }, { id: "a2", name: "B", initialBalance: 100 }];
  assert.equal(accountBalance(accs21[0], pair), 750);
  assert.equal(accountBalance(accs21[1], pair), 350);
  assert.equal(totalBalance(accs21, pair), 1100); // totale invariato
  assert.ok(pair.every(t => isExcluded(t)));
  assert.equal(dayTotal(pair), null); // fuori dalle statistiche
  assert.deepEqual(trendSeries(pair, "2026-12", 1).map(x => [x.earned, x.spent]), [[0, 0]]);
  assert.equal(makeTransferPair({ date: "2026-12-10", amount: 10, fromAccountId: "a1", toAccountId: "a1" }, gen), null);
  const withSingle = [...pair, { id: "single1", date: "2026-12-01", amount: -40, name: "Vecchio giroconto", type: "transfer", accountId: "a1" }];
  assert.deepEqual(removeTxWithPeer(withSingle, pair[0].id).map(t => t.id), ["single1"]); // gemello cancellato insieme
  assert.deepEqual(removeTxWithPeer(withSingle, "single1").map(t => t.id), pair.map(t => t.id)); // singolo preesistente: solo lui
  console.log("ok transfer-pair");
}

// v0.21: obiettivi nominativi — progresso, contributi, residuo, target 0.
{
  const g = { id: "g1", nome: "Viaggio", target: 1000, saved: 250, createdAt: "2026-12-01" };
  const pr = goalProgress(g);
  assert.equal(pr.pct, 25); assert.equal(pr.remaining, 750); assert.equal(pr.residuo, 750); assert.equal(pr.complete, false);
  assert.equal(goalProgress({ target: 100, saved: 150 }).pct, 100);
  assert.equal(goalProgress({ target: 100, saved: 150 }).remaining, 0);
  assert.equal(goalProgress({ target: 100, saved: 150 }).complete, true);
  const zero = goalProgress({ target: 0, saved: 0 });
  assert.equal(zero.pct, 0); assert.equal(zero.remaining, 0); // niente divisioni per zero
  assert.equal(applyGoalContribution(g, 100).saved, 350);
  assert.equal(applyGoalContribution(g, -50).saved, 200);
  assert.equal(applyGoalContribution(g, -9999).saved, 0); // mai sotto zero
  assert.equal(g.saved, 250); // input non mutato
  assert.deepEqual(normalizeGoal({ nome: "X" }), { id: "", nome: "X", target: 0, saved: 0, createdAt: "" });
  console.log("ok goals");
}

// v0.21: ricorrenti una-tantum — stato nel mese giusto, matching movimento,
// scaduta nel suo mese, mai nei mesi successivi; subscriptions e forecast.
{
  const once = { id: "o1", nome: "Assicurazione", categoria: "Trasporti", amount: -300, giorno: 20, accountId: "default", attiva: true, cadence: "once", date: "2026-12-20" };
  const stA = recurringStatus(once, [], "2026-12");
  assert.equal(stA.paid, false); assert.equal(stA.applicable, true); assert.equal(stA.expectedDate, "2026-12-20"); assert.equal(stA.cadence, "once");
  const payTx = [{ id: "p1", date: "2026-12-19", amount: -300.5, name: "Assicurazione", category: "Trasporti" }];
  assert.equal(recurringStatus(once, payTx, "2026-12").paid, true); // stesso matching delle mensili (tolleranza 1 euro)
  assert.equal(recurringStatus(once, payTx, "2026-12").tx.id, "p1");
  assert.equal(recurringStatus(once, [], "2027-01").applicable, false); // non ricompare il mese dopo
  assert.equal(recurringStatus(once, [], "2026-11").applicable, false); // ne' prima del suo mese
  const old = { ...once, id: "o2", date: "2026-01-10" };
  assert.equal(recurringStatus(old, [], "2026-01").overdue, true); // dopo la data, senza movimento: scaduta nel suo mese
  // Migrazione: senza cadence vale monthly, comportamento invariato.
  assert.equal(normalizeRecurrent({ nome: "Affitto" }).cadence, "monthly");
  const stM = recurringStatus({ id: "m1", nome: "Affitto", categoria: "Casa", amount: -600, giorno: 5, attiva: true }, [], "2026-12");
  assert.equal(stM.cadence, "monthly"); assert.equal(stM.applicable, true); assert.equal(stM.expectedDate, "2026-12-05");
  // subscriptions: presente nel mese giusto, assente il mese dopo.
  const subOnce = subscriptions([], [once], "2026-12-15");
  const itOnce = subOnce.items.find(x => x.name === "Assicurazione");
  assert.ok(itOnce); assert.equal(itOnce.nextDate, "2026-12-20"); assert.equal(itOnce.cadence, "una-tantum");
  assert.equal(subscriptions([], [once], "2027-01-15").items.find(x => x.name === "Assicurazione"), undefined);
  // forecast: conta nel mese della data, non nei successivi.
  const fcOnce = forecastMonthEnd([], [once], "2026-12-15", [{ id: "default", name: "Conto", initialBalance: 1000 }]);
  assert.equal(fcOnce.expectedOut, 300);
  const fcNext = forecastMonthEnd([], [once], "2027-01-15", [{ id: "default", name: "Conto", initialBalance: 1000 }]);
  assert.equal(fcNext.expectedOut, 0);
  const fcPaid = forecastMonthEnd(payTx, [once], "2026-12-15", [{ id: "default", name: "Conto", initialBalance: 1000 }]);
  assert.equal(fcPaid.expectedOut, 0); // gia pagata: non si conta due volte
  console.log("ok recurrent-once");
}

// v0.22: ciclo stipendio (10 → 9), budget dagli accrediti del datore
// di lavoro, percentuali sul budget, previsione a fine ciclo.
import { CYCLE_START_DAY, cycleRange, isEmployerCredit, cycleBudget, budgetShare } from '../app/js/logic.js';
assert.equal(CYCLE_START_DAY, 10);
assert.equal(periodOf('2026-12-09', CYCLE_START_DAY), '2026-11'); // prima dello stipendio: ciclo precedente
assert.equal(periodOf('2026-12-10', CYCLE_START_DAY), '2026-12'); // giorno dello stipendio: ciclo nuovo
assert.equal(periodOf('2027-01-09', CYCLE_START_DAY), '2026-12'); // ultimo giorno del ciclo
assert.equal(periodOf('2027-01-10', CYCLE_START_DAY), '2027-01');
assert.deepEqual(cycleRange('2026-12', 10), { start: '2026-12-10', end: '2027-01-09' });
assert.deepEqual(cycleRange('2026-12', 1), { start: '2026-12-01', end: '2026-12-31' });
assert.deepEqual(cycleRange('2026-02', 10), { start: '2026-02-10', end: '2026-03-09' });
console.log('ok cycle-range');

// Riconoscimento del pagatore su descrizioni realistiche del feed bancario.
const NOMINA_ACME = 'ABONO DE NOMINA POR TRANSFERENCIA // INGRESO POR NÓMINA O PENSIÓN // ACME S P A ROSSI MARIO ACME S P A';
const salaryDec = { id: 'u1', date: '2026-12-10', amount: 1416, name: 'Stipendio · Acme', description: NOMINA_ACME, category: 'Stipendio' };
assert.equal(isEmployerCredit(salaryDec, 'acme'), true);
assert.equal(isEmployerCredit(salaryDec), false); // nessun pagatore predefinito: va configurato
assert.equal(isEmployerCredit({ ...salaryDec, name: 'Movimento' }, 'acme'), true); // basta la descrizione grezza
assert.equal(isEmployerCredit({ ...salaryDec, name: 'Accredito', description: 'BONIFICO // ACME SPA' }, 'acme'), true);
assert.equal(isEmployerCredit({ id: 'u2', date: '2026-12-12', amount: -59.99, name: 'Acme', description: 'PAGO CON TARJETA EN ELECTR // ACME MILANO IT', category: 'Shopping' }, 'acme'), false); // acquisto dal datore: è un'uscita, non stipendio
assert.equal(isEmployerCredit({ id: 'u3', date: '2026-12-11', amount: 45.74, name: 'Cashback', description: 'CASHBACK // CASHBACK', category: 'Altre entrate' }, 'acme'), false);
assert.equal(isEmployerCredit({ ...salaryDec, type: 'transfer' }, 'acme'), false);
console.log('ok employer-credit');

// Budget del ciclo: confini 10–9, accredito extra a metà ciclo (tredicesima) dentro, stipendi fuori ciclo fuori.
const budgetTx = [
  { id: 'b0', date: '2026-12-09', amount: 1400, name: 'Stipendio · Acme', description: NOMINA_ACME, category: 'Stipendio' },
  salaryDec,
  { id: 'b2', date: '2026-12-17', amount: 1250, name: 'Stipendio · Acme', description: NOMINA_ACME, category: 'Stipendio' },
  { id: 'b3', date: '2027-01-09', amount: 100, name: 'Stipendio · Acme', description: NOMINA_ACME, category: 'Stipendio' },
  { id: 'b4', date: '2027-01-10', amount: 1500, name: 'Stipendio · Acme', description: NOMINA_ACME, category: 'Stipendio' },
  { id: 'b5', date: '2026-12-20', amount: -50, name: 'Conad', description: 'Conad', category: 'Alimentari e supermercati' },
];
assert.equal(cycleBudget(budgetTx, '2026-12', {}, CYCLE_START_DAY, 'acme'), 1416 + 1250 + 100);
assert.equal(cycleBudget(budgetTx, '2026-11', {}, CYCLE_START_DAY, 'acme'), 1400);
assert.equal(cycleBudget(budgetTx, '2027-01', {}, CYCLE_START_DAY, 'acme'), 1500);
assert.equal(cycleBudget([], '2026-12'), 0);
assert.equal(cycleBudget(budgetTx, '2026-12'), 0); // senza pagatore configurato: nessun budget
assert.equal(budgetShare(354, 1416), 25);
assert.equal(budgetShare(0, 1416), 0);
assert.equal(budgetShare(10, 0), null);
console.log('ok cycle-budget');

// Totali Necessità/Desideri e drill-down categoria seguono la stessa finestra del ciclo.
const cycTx = [
  { id: 'c1', date: '2026-12-09', amount: -30, name: 'Conad', description: 'Conad', category: 'Alimentari e supermercati' },
  { id: 'c2', date: '2026-12-10', amount: -40, name: 'Conad', description: 'Conad', category: 'Alimentari e supermercati' },
  { id: 'c3', date: '2027-01-09', amount: -10, name: 'Conad', description: 'Conad', category: 'Alimentari e supermercati' },
  salaryDec,
];
const ndCyc = monthLabelTotals(cycTx, '2026-12', {}, CYCLE_START_DAY);
assert.equal(ndCyc.labels.necessita, 50); // 40 + 10: il movimento del 9 dicembre è del ciclo prima
assert.equal(ndCyc.income, 1416);
assert.deepEqual(sectionMovements(cycTx, '2026-12', { category: 'Alimentari e supermercati' }, {}, CYCLE_START_DAY).map(t => t.id), ['c2', 'c3']);
console.log('ok cycle-totals');

// Previsione a fine ciclo (startDay 10): orizzonte al 9 gennaio, ricorrenti attese dentro la finestra.
const fcCycle = forecastMonthEnd(fcTx, fcRecs, '2026-12-20', [{ id: 'default', name: 'Conto', initialBalance: 0 }], {}, CYCLE_START_DAY);
assert.equal(fcCycle.cycleStart, '2026-12-10');
assert.equal(fcCycle.cycleEnd, '2027-01-09');
assert.equal(fcCycle.daysRemaining, 20); // dal 20 dicembre al 9 gennaio
assert.equal(fcCycle.expectedOut, 600); // affitto giorno 20 non ancora pagato
assert.equal(fcCycle.expectedIncome, 1000); // stipendio ricorrente giorno 27 atteso il 27 dicembre
console.log('ok forecast-cycle');

// v0.25: categorie — set completo di 14 categorie, colori tutti
// distinti, icone presenti, mappa di migrazione completa sulle nuove.
import { CATEGORY_MIGRATION_V25 } from '../app/js/categorize.js';
const CATS_V25 = ['Stipendio', 'Altre entrate', 'Alimentari e supermercati', 'Ristoranti e bar', 'Shopping', 'Regali', 'Tempo libero', 'Casa', 'Bollette e utenze', 'Trasporti', 'Salute e benessere', 'Fitness', 'Viaggi', 'Educazione e formazione', 'Contanti e servizi bancari', 'Altro'];
assert.deepEqual(Object.keys(CATEGORIES), CATS_V25);
assert.equal(new Set(CATS_V25.map(c => CATEGORIES[c].color)).size, CATS_V25.length);
for (const c of CATS_V25) { assert.ok(CATEGORIES[c].icon && CATEGORIES[c].sub, c); }
for (const [oldName, newName] of Object.entries(CATEGORY_MIGRATION_V25)) {
  assert.ok(CATEGORIES[newName], newName);
  assert.equal(migrateCategoryName(oldName), newName);
}
assert.equal(migrateCategoryName('Casa'), 'Casa'); // invariata
assert.equal(migrateCategoryName('Trasporti'), 'Trasporti'); // invariata
assert.equal(categorize({ name: 'Booking.com', description: 'Booking.com hotel', amount: -120 }), 'Viaggi');
assert.equal(categorize({ name: 'Farmacia', description: 'Farmacia comunale', amount: -10 }), 'Salute e benessere');
assert.equal(categorize({ name: 'Prelievo', description: 'Prelievo bancomat', amount: -100 }), 'Contanti e servizi bancari');
assert.equal(categorize({ name: 'Netflix', description: 'Netflix', amount: -12.99 }), 'Tempo libero');
assert.equal(labelForCategory('Viaggi'), 'desideri');
assert.equal(labelForCategory('Educazione e formazione'), 'necessita');
assert.equal(labelForCategory('Altre entrate'), null);
console.log('ok bank-categories');

// v0.27: fix Necessità & Desideri — gli accrediti con categoria di spesa
// NON sono rimborsi illimitati. Caso reale: stipendio e bonifici finiti in
// categorie Desideri producevano bucket Desideri -866,33 e "risparmiati"
// 1.469,58 su entrate di 828,40. Ora: tetto per categoria, eccedenza =
// entrata vera, quadratura esatta.
import { refundAllocations } from '../app/js/logic.js';
const ND27 = [
  { id: 'n1', date: '2026-12-10', amount: 828.40, name: 'Altre entrate', category: 'Altre entrate' },
  { id: 'n2', date: '2026-12-11', amount: -225.15, name: 'Spesa necessita', category: 'Alimentari e supermercati' },
  { id: 'n3', date: '2026-12-12', amount: -100, name: 'Acquisto shop', category: 'Shopping' },
  { id: 'n4', date: '2026-12-13', amount: 866.33, name: 'Accredito vario', category: 'Shopping' },
  { id: 'n5', date: '2026-12-14', amount: -50, name: 'Netflix', category: 'Tempo libero' },
  { id: 'n6', date: '2026-12-15', amount: -70, name: 'Bonifico amico', category: 'Altro' },
];
const nd27 = monthLabelTotals(ND27, '2026-12');
// L'accredito Shopping netta solo la spesa Shopping (100): bucket a zero,
// mai negativo; i restanti 766,33 (categoria Desideri) vanno nel canale sales.
assert.equal(nd27.labels.desideri, 50); // solo Tempo libero: Shopping nettato a 0
assert.equal(nd27.labels.necessita, 225.15);
assert.equal(nd27.unlabeled, 70);
assert.equal(Math.round(nd27.income * 100), 82840); // base X = solo Altre entrate
assert.equal(Math.round(nd27.sales * 100), 76633);  // eccedenza Shopping (Desideri) in sales
assert.equal(Math.round(nd27.spent * 100), 34515);  // 225,15 + 50 + 70 (Shopping nettato via)
// Risparmio effettivo = income - spent, mai oltre le entrate
assert.equal(Math.round(nd27.saved * 100), Math.round((828.40 - 345.15) * 100));
assert.ok(nd27.saved <= 828.40);
// Quadratura: Necessità + Desideri + Senza etichetta + Risparmio = X
assert.equal(Math.round((nd27.labels.necessita + nd27.labels.desideri + nd27.unlabeled + nd27.saved) * 100), Math.round(nd27.income * 100));
// Allocazioni: quota nettata per movimento, FIFO per data nella categoria
const alloc27 = refundAllocations(ND27, '2026-12');
assert.equal(alloc27.get(ND27[3]), 100);
assert.equal(alloc27.get(ND27[0]), undefined);
// Drill-down Desideri: uscite + accredito con quota nettata; l'accredito
// senza quota (tetto zero) resta fuori dal drill-down della sua sezione.
assert.deepEqual(idsOf(sectionMovements(ND27, '2026-12', { label: 'desideri' })), ['n3', 'n4', 'n5']);
const ND27b = [
  { id: 'm1', date: '2026-12-12', amount: -200, name: 'Acquisto shop', category: 'Shopping' },
  { id: 'm2', date: '2026-12-13', amount: 500, name: 'Stipendio errato', category: 'Tempo libero' },
];
assert.deepEqual(idsOf(sectionMovements(ND27b, '2026-12', { label: 'desideri' })), ['m1']);
assert.deepEqual(idsOf(sectionMovements(ND27b, '2026-12', { category: 'Tempo libero' })), []);
const nd27b = monthLabelTotals(ND27b, '2026-12');
assert.equal(nd27b.labels.desideri, 200);
assert.equal(nd27b.income, 0);
assert.equal(nd27b.sales, 500);
// Regali → Necessità: bucket delle spese obbligatorie.
assert.equal(labelForCategory('Regali'), 'necessita');
assert.equal(CATEGORY_LABELS['Regali'], 'necessita');
console.log('ok nd-fix-027');

// v0.27.1: blocco Risparmio positivo sopra obiettivo, tasso del grafico
// (v0.28: la card non usa più savingsNote — sostituita dalla busta,
// blocco nd-busta-028 in fondo; qui restano i contratti degli helper.)
// club allineato al motore N&D, colori barra spesa per soglie.
import { labelSavingsRate, savingsNote, spendBarTone } from '../app/js/logic.js';
// Dicembre di riferimento: risparmiati 1.469,58 su entrate X 1.768,66 →
// il grafico deve dire 83%, non 177% (base vecchia).
const DEC271 = [
  { id: 'd1', date: '2026-12-10', amount: 1768.66, name: 'Entrate ciclo', category: 'Altre entrate' },
  { id: 'd2', date: '2026-12-12', amount: -299.08, name: 'Spese varie', category: 'Altro' },
];
const dec271 = monthLabelTotals(DEC271, '2026-12');
assert.equal(Math.round(dec271.saved * 100), 146958);
assert.equal(Math.round(labelSavingsRate(DEC271, '2026-12') * 100), 83);
// Stesso motore: il tasso è saved/income di monthLabelTotals, sempre.
assert.equal(labelSavingsRate(ND27, '2026-12'), nd27.saved / nd27.income);
assert.equal(labelSavingsRate([], '2026-12'), 0);
// Risparmio sopra obiettivo = successo (verde), non sforamento.
const snOver = savingsNote(1469.58, 353.73);
assert.equal(snOver.state, 'over');
assert.equal(snOver.left, -1115.85);
const snUnder = savingsNote(200, 353.73);
assert.equal(snUnder.state, 'under');
assert.equal(snUnder.left, 153.73);
assert.equal(savingsNote(353.73, 353.73).state, 'exact');
// Soglie colore barra spesa: <50 verde, 50–84 giallo, ≥85 rosso.
assert.equal(spendBarTone(0), 'green');
assert.equal(spendBarTone(49), 'green');
assert.equal(spendBarTone(50), 'yellow');
assert.equal(spendBarTone(84), 'yellow');
assert.equal(spendBarTone(85), 'red');
assert.equal(spendBarTone(100), 'red');
assert.equal(spendBarTone(137), 'red');
console.log('ok nd-fix-0271');

// v0.28: modello a BUSTA per il Risparmio della card Necessità &
// Desideri: la busta parte dall'obiettivo e scende SOLO di sforamenti
// Necessità/Desideri oltre i loro obiettivi e delle spese senza
// etichetta per intero. Header della card e blocco Risparmio mostrano
// il restante della busta (savingsEnvelope.remaining), non più il
// netto reale.
import { savingsEnvelope } from '../app/js/logic.js';
const PCT28 = { save: 20, fixed: 50, fun: 30 };
const envOf28 = txs => {
  const t = monthLabelTotals(txs, '2026-12');
  return { t, env: savingsEnvelope(t, splitTargets(t.income, PCT28)) };
};
// Caso di riferimento: entrate 1.768,66; Necessità 225,15 su 884,33 e
// Desideri 73,93 su 530,60, entrambi SOTTO budget; senza etichetta 0
// → busta intatta a 353,73, anche se il netto reale (1.469,58) supera
// l'obiettivo: la busta non si gonfia col netto, scende solo con gli
// sforamenti.
const REAL28 = [
  { id: 'r1', date: '2026-12-10', amount: 1768.66, name: 'Entrate ciclo', category: 'Altre entrate' },
  { id: 'r2', date: '2026-12-12', amount: -225.15, name: 'Spesa', category: 'Alimentari e supermercati' },
  { id: 'r3', date: '2026-12-13', amount: -50, name: 'Svago', category: 'Tempo libero' },
  { id: 'r4', date: '2026-12-14', amount: -23.93, name: 'Acquisto', category: 'Shopping' },
];
const real28 = envOf28(REAL28);
assert.equal(Math.round(real28.t.saved * 100), 146958); // netto reale invariato
assert.equal(real28.env.target, 353.73);
assert.equal(real28.env.drawn, 0);
assert.equal(real28.env.remaining, 353.73); // = header «risparmiati finora»
assert.equal(real28.env.over, 0);
// Sforamento Desideri di 100 con Necessità a 0/500 → dalla v0.28.18 il debito
// entra prima nella Necessità (D_nec=100, D_ris=0), il Risparmio resta intatto.
const over28 = envOf28([
  { id: 'o1', date: '2026-12-10', amount: 1000, name: 'Entrate', category: 'Altre entrate' },
  { id: 'o2', date: '2026-12-12', amount: -400, name: 'Svago', category: 'Tempo libero' }, // obiettivo Des 300
]);
assert.equal(over28.env.overDes, 100);
assert.equal(over28.env.debtNec, 100);
assert.equal(over28.env.debtSave, 0);
assert.equal(over28.env.drawn, 0);
assert.equal(over28.env.remaining, 200); // busta intatta: debito assorbito da Necessità
assert.equal(over28.env.necRemaining, 400); // 500 - 0 - 100
// Senza etichetta 50 → attinge alla busta per intero.
const unl28 = envOf28([
  { id: 'u1', date: '2026-12-10', amount: 1000, name: 'Entrate', category: 'Altre entrate' },
  { id: 'u2', date: '2026-12-12', amount: -50, name: 'Bonifico', category: 'Altro' },
]);
assert.equal(unl28.env.unlabeled, 50);
assert.equal(unl28.env.drawn, 50);
assert.equal(unl28.env.remaining, 150);
// Sforamenti oltre la busta → restante 0 e over = sforato oltre la busta.
const out28 = envOf28([
  { id: 'e1', date: '2026-12-10', amount: 1000, name: 'Entrate', category: 'Altre entrate' },
  { id: 'e2', date: '2026-12-12', amount: -550, name: 'Svago', category: 'Tempo libero' }, // sfora Des di 250, busta 200
  { id: 'e3', date: '2026-12-13', amount: -600, name: 'Spesa', category: 'Alimentari e supermercati' }, // sfora Nec di 100
]);
assert.equal(out28.env.drawn, 350);
assert.equal(out28.env.remaining, 0);
assert.equal(out28.env.over, 150);
console.log('ok nd-busta-028');

// v0.28.1: card N&D unificata — via il doppione "risparmiati" negli
// header (card e schermata), blocco Risparmio nello stesso formato
// degli altri blocchi (scalati/restanti), niente più "Busta intatta".
import { readFileSync } from 'node:fs';
const appSrc0281 = readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
assert.equal(appSrc0281.includes('risparmiati finora'), false);
assert.equal(appSrc0281.includes('<small>risparmiati</small>'), false);
assert.equal(appSrc0281.includes('Busta intatta'), false);
assert.ok(appSrc0281.includes('${numUp(drawn)}€ scalati · oltre la busta di'));
assert.ok(appSrc0281.includes('${numUp(drawn)}€ scalati · ${pctDrawn}%'));
assert.ok(appSrc0281.includes('spendBarTone(drawnPct)'));
assert.ok(appSrc0281.includes("kind === 'save' ? ' saveblock' : ''"));
const iconsSrc0281 = readFileSync(new URL('../app/js/icons.js', import.meta.url), 'utf8');
assert.ok(iconsSrc0281.includes('bike:')); // v0.28.7: il glifo Fitness e' la bicicletta Bilance
console.log('ok nd-unificata-0281');

// v0.28.1: FORECAST — i «rimborsi» nella spesa variabile hanno il
// tetto per categoria (refundAllocations), come in monthLabelTotals
// dalla v0.27. Bug reale 21/12: stipendio finito in Shopping (regola
// appresa) contato come rimborso integrale -> variabile negativa ->
// media giornaliera 0 -> spesa proiettata 0 -> «saldo previsto»
// UGUALE al saldo attuale (2.437,14), impossibile con 20 giorni di
// spesa davanti. (forecastMonthEnd è già importata al blocco PR 3.)
const FC_BUG = [
  { id: 's1', date: '2026-12-10', amount: 1416, name: 'Stipendio', category: 'Shopping' },
  { id: 's2', date: '2026-12-11', amount: -100, name: 'Acquisto', category: 'Shopping' },
  { id: 's3', date: '2026-12-12', amount: -200, name: 'Spesa', category: 'Alimentari e supermercati' },
  { id: 's4', date: '2026-12-13', amount: -50, name: 'Svago', category: 'Tempo libero' },
  { id: 's5', date: '2026-12-14', amount: -300, name: 'Affitto', category: 'Casa' },
];
const fcBug = forecastMonthEnd(FC_BUG, [], '2026-12-20', [], {}, 10);
assert.equal(fcBug.expectedIncome, 0);
assert.equal(fcBug.balance, 766);
assert.ok(fcBug.projectedVariable > 0);
assert.ok(fcBug.forecast < fcBug.balance);
// Numeri esatti: variabile = 650 lorde - 100 di accredito con tetto
// (cap = spesa Shopping del ciclo) = 550; media 550/11 giorni;
// proiezione su 20 giorni restanti = 1.000; previsione 766 - 1.000.
assert.equal(Math.round(fcBug.dailyAvg * 100), 5000);
assert.equal(Math.round(fcBug.projectedVariable), 1000);
assert.equal(Math.round(fcBug.forecast), -234);
// Invariante di sanità permanente: senza entrate attese nel resto del
// ciclo e con spesa proiettata > 0, la previsione è SEMPRE sotto il
// saldo attuale.
const FC_ONLY_OUT = [
  { id: 'o1', date: '2026-12-11', amount: -90, name: 'Spesa', category: 'Alimentari e supermercati' },
  { id: 'o2', date: '2026-12-12', amount: -60, name: 'Bus', category: 'Trasporti' },
  { id: 'o3', date: '2026-12-13', amount: -30, name: 'Caffè', category: 'Ristoranti e bar' },
];
const fcOut = forecastMonthEnd(FC_ONLY_OUT, [], '2026-12-20', [], {}, 10);
assert.equal(fcOut.expectedIncome, 0);
assert.ok(fcOut.projectedVariable > 0);
assert.ok(fcOut.forecast < fcOut.balance);
// Ricorrente positiva FUORI finestra (una-tantum nel ciclo
// successivo): non entra nelle entrate attese.
const fcOutside = forecastMonthEnd(FC_ONLY_OUT, [
  { id: 'rp1', nome: 'Regalo nonna', categoria: 'Altre entrate', amount: 200, attiva: true, cadence: 'once', date: '2027-01-15' },
], '2026-12-20', [], {}, 10);
assert.equal(fcOutside.expectedIncome, 0);
// Rimborso vero entro il tetto: scala la spesa variabile (e solo di
// quello): -30 di proiezione su 11 giorni trascorsi x 20 restanti.
const FC_REF_BASE = [
  { id: 't1', date: '2026-12-11', amount: -100, name: 'Acquisto', category: 'Shopping' },
  { id: 't2', date: '2026-12-12', amount: -200, name: 'Spesa', category: 'Alimentari e supermercati' },
  { id: 't3', date: '2026-12-13', amount: -300, name: 'Affitto', category: 'Casa' },
];
const fcNoRef = forecastMonthEnd(FC_REF_BASE, [], '2026-12-20', [], {}, 10);
const fcRef = forecastMonthEnd([...FC_REF_BASE, { id: 't4', date: '2026-12-14', amount: 30, name: 'Reso', category: 'Shopping' }], [], '2026-12-20', [], {}, 10);
assert.ok(fcRef.projectedVariable < fcNoRef.projectedVariable);
assert.equal(Math.round((fcNoRef.projectedVariable - fcRef.projectedVariable) * 100), Math.round(30 / 11 * 20 * 100));
console.log('ok forecast-0281');

// v0.28.2 -> aggiornamento 28/12/2026: «PUOI SPENDERE ANCORA» = solo il
// RESTANTE del budget Desideri del ciclo (sostituisce la somma Nec+Des
// della v0.28.2): replica dei totali reali della card N&D.
const SP_REAL = [
  { id: 'p1', date: '2026-12-10', amount: 1768.66, name: 'Entrate ciclo', category: 'Altre entrate' },
  { id: 'p2', date: '2026-12-12', amount: -225.15, name: 'Spesa', category: 'Alimentari e supermercati' },
  { id: 'p3', date: '2026-12-13', amount: -50, name: 'Svago', category: 'Tempo libero' },
  { id: 'p4', date: '2026-12-14', amount: -23.93, name: 'Acquisto', category: 'Shopping' },
];
const fcSpend = forecastMonthEnd(SP_REAL, [], '2026-12-20', [], {}, 10, {});
assert.equal(Math.round(fcSpend.safeToSpend * 100), 45667); // solo restante Desideri: 530,60 - 73,93 = 456,67 (Necessità 659,18 non conta)
assert.equal(Math.round(fcSpend.dailyQuota * 100), Math.round(456.67 / 20 * 100)); // quota giornaliera sui giorni restanti
// Un Desideri sforato contribuisce 0 (mai negativo), anche se Necessità ha ancora margine.
const fcOver2 = forecastMonthEnd([
  { id: 'p5', date: '2026-12-10', amount: 1000, name: 'Entrate', category: 'Altre entrate' },
  { id: 'p6', date: '2026-12-12', amount: -400, name: 'Svago', category: 'Tempo libero' },
  { id: 'p7', date: '2026-12-13', amount: -100, name: 'Spesa', category: 'Alimentari e supermercati' },
], [], '2026-12-20', [], {}, 10, {});
assert.equal(Math.round(fcOver2.safeToSpend * 100), 0); // Desideri 400 > 300 (desRemaining = -100 -> 0); il restante Necessità (300) non conta
console.log('ok spendable-0282');

// v0.28.2: regola dura stipendio (dati generici) — vince su regole
// apprese e personalizzate; la categoria Stipendio non ha etichetta.
import { categorize as categorizeHard, isSalaryText } from '../app/js/categorize.js';
import { applyLearnedRules as applyLR2 } from '../app/js/logic.js';
const SAL_TX = { name: 'Datore', description: 'ACCREDITO STIPENDIO MENSILE', amount: 1416, category: 'Altro' };
assert.equal(isSalaryText(SAL_TX), true);
assert.equal(categorizeHard(SAL_TX, { datore: 'Shopping' }), 'Stipendio');
assert.equal(categorizeHard(SAL_TX, {}, [{ match: 'datore', category: 'Shopping' }]), 'Stipendio');
assert.equal(categorizeHard({ name: 'Azienda', description: 'TREDICESIMA MENSILITA', amount: 800 }), 'Stipendio');
assert.equal(labelForCategory('Stipendio'), null);
assert.equal(labelForCategory('Altre entrate'), null);
const lrIn = [{ id: 's1', date: '2026-12-10', amount: 1416, name: 'Datore', description: 'ACCREDITO STIPENDIO', category: 'Shopping' },
              { id: 's2', date: '2026-12-11', amount: -30, name: 'Supermercato', description: 'Supermercato', category: 'Tempo libero' }];
const lrOut = applyLR2(lrIn, { datore: 'Shopping', supermercato: 'Alimentari e supermercati' });
assert.equal(lrOut.changed, 2);
assert.equal(lrOut.tx[0].category, 'Stipendio');
assert.equal(lrOut.tx[1].category, 'Alimentari e supermercati');
const salTotals = monthLabelTotals(lrOut.tx, '2026-12');
assert.equal(Math.round(salTotals.income * 100), 141600);
assert.deepEqual(sectionMovements(lrOut.tx, '2026-12', 'necessita'), []);
assert.deepEqual(sectionMovements(lrOut.tx, '2026-12', 'desideri'), []);
console.log('ok stipendio-duro-0282');

// v0.28.2: step settimanali dell'obiettivo risparmio.
import { savingsGoalSteps } from '../app/js/logic.js';
const gsTxs = [
  { date: '2026-12-10', amount: 1000, name: 'Stipendio', category: 'Stipendio' },
  { date: '2026-12-12', amount: -100, name: 'Spesa', category: 'Casa' },
  { date: '2026-12-20', amount: -50, name: 'Spesa', category: 'Casa' },
];
const gs1 = savingsGoalSteps(gsTxs, '2026-12', 400, '2026-12-21', {}, 10);
assert.deepEqual(gs1.steps, [true, false, false, false]);
assert.equal(gs1.litCount, 1);
assert.equal(gs1.stage, 1);
assert.equal(gs1.currentWeek, 2);
assert.equal(gs1.concludedWeeks, 1);
assert.equal(gs1.onTrack, true);
assert.equal(gs1.goalReached, false);
const gs2 = savingsGoalSteps([...gsTxs, { date: '2026-12-21', amount: -850, name: 'Maxi spesa', category: 'Casa' }], '2026-12', 400, '2026-12-21', {}, 10);
assert.deepEqual(gs2.steps, [false, false, false, false]);
assert.equal(gs2.onTrack, false);
const gs3 = savingsGoalSteps(gsTxs, '2026-12', 400, '2026-12-18', {}, 10);
assert.equal(gs3.steps[0], true);
assert.equal(gs3.concludedWeeks, 1);
const gs4 = savingsGoalSteps(gsTxs, '2026-12', 400, '2027-01-15', {}, 10);
assert.equal(gs4.cycleConcluded, true);
assert.deepEqual(gs4.steps, [true, true, true, true]);
assert.equal(gs4.goalReached, true);
console.log('ok goal-steps-0282');

// v0.28.2: markup — via i filtri dalla Dashboard, header N&D a destra,
// meccanismo logo banca SENZA asset reali nel bundle pubblico.
assert.equal(appSrc0281.includes('const filterBar'), false);
assert.equal(appSrc0281.includes('const savedBar'), false);
assert.equal(appSrc0281.includes('BANK_LOGOS'), true);
assert.equal(appSrc0281.includes('bankLogoTile'), true);
assert.equal(appSrc0281.split('margin-left:auto;text-align:right').length - 1, 2);
const swSrc0282 = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
assert.equal(swSrc0282.includes('banks/'), false);
const goalSeg = appSrc0281.slice(appSrc0281.indexOf('const goalCard'), appSrc0281.indexOf('const forecastCard'));
assert.equal(goalSeg.includes('class="bar"'), false);
assert.ok(goalSeg.includes('savingsGoalSteps'));
assert.ok(goalSeg.includes('goalArt()'));
console.log('ok dashboard-0282');

// v0.28.2: numUp — importi card N&D all'euro superiore, interi puri.
import { numUp } from '../app/js/logic.js';
assert.equal(numUp(1009.98), '1.010');
assert.equal(numUp(584.83), '585');
assert.equal(numUp(250), '250');
assert.equal(numUp(250.00), '250');
assert.equal(numUp(0), '0');
assert.equal(numUp(353.73), '354');
assert.equal(numUp(1768.66), '1.769');
assert.equal(numUp(-0.4), '−1');
console.log('ok numup-0282');

// v0.28.5: le keyword sportive escono dalla regola Tempo libero e
// hanno la loro regola Fitness (vince su Tempo libero). Solo le
// keyword già esistenti: palestra, gym, virgin active, mcfit,
// fitactive, piscina, padel, calcetto.
for (const kw of ['Palestra', 'Gym', 'Virgin Active', 'McFit', 'FitActive', 'Piscina comunale', 'Padel club', 'Calcetto']) {
  assert.equal(categorize({ name: kw, description: kw, amount: -30 }), 'Fitness', kw);
}
// Il resto dello svago resta Tempo libero.
assert.equal(categorize({ name: 'Cinema', description: 'Cinema', amount: -9 }), 'Tempo libero');
assert.equal(categorize({ name: 'Steam', description: 'Steam', amount: -20 }), 'Tempo libero');
// Movimenti già salvati: chi stava in Tempo libero con keyword
// sportiva passa a Fitness da solo (guardia in applyLearnedRules);
// manuale e trasferimento intoccati, cinema resta Tempo libero.
const fitOld = applyLearnedRules([
  { id: 'f1', date: '2026-12-01', amount: -30, name: 'Palestra', description: 'Palestra', category: 'Tempo libero' },
  { id: 'f2', date: '2026-12-01', amount: -30, name: 'McFit', description: 'McFit', category: 'Tempo libero', catManual: true },
  { id: 'f3', date: '2026-12-01', amount: -30, name: 'Gym', description: 'Gym', category: 'Tempo libero', type: 'transfer' },
  { id: 'f4', date: '2026-12-01', amount: -9, name: 'Cinema', description: 'Cinema', category: 'Tempo libero' },
  { id: 'f5', date: '2026-12-01', amount: -30, name: 'Piscina', description: 'Piscina', category: 'Shopping' },
], {});
assert.equal(fitOld.tx[0].category, 'Fitness');
assert.equal(fitOld.tx[1].category, 'Tempo libero'); // catManual vince sempre
assert.equal(fitOld.tx[2].category, 'Tempo libero'); // trasferimento intoccato
assert.equal(fitOld.tx[3].category, 'Tempo libero');
assert.equal(fitOld.tx[4].category, 'Shopping'); // solo Tempo libero viene spostato
assert.equal(fitOld.changed, 1);
console.log('ok fitness-rules-0285');

// v0.28.6: serie cumulata budget lungo il ciclo, in ordine cronologico
// vero: i giorni del mese successivo vengono dopo quelli del mese di
// inizio ciclo, non prima.
import { cumulativeCycleSeries } from '../app/js/logic.js';
const chartTx = [
  { date: '2026-12-20', amount: -50, category: 'Shopping' },
  { date: '2027-01-05', amount: -30, category: 'Shopping' },
  { date: '2026-11-20', amount: -999, category: 'Shopping' },
  { date: '2026-12-15', amount: -77, category: 'Viaggi' },
];
const cs = cumulativeCycleSeries(chartTx, ['Shopping'], '2026-12', 10);
assert.equal(cs.length, 31); // ciclo 10 dic -> 9 gen
assert.equal(cs[4], 0); // 14 dic: la spesa del 5 gen non compare ancora
assert.equal(cs[10], 50); // 20 dic
assert.equal(cs[26], 80); // 5 gen, dopo la spesa di dicembre
assert.equal(cs[30], 80); // fine ciclo: niente ciclo precedente ne altre categorie
console.log('ok chart-cycle-0286');

// v0.28.7: revisione icone categoria contro gli screenshot Bilance
// originali (21/12 01:22). Fitness = bicicletta Bilance (non
// piu' il manubrio della 0.28.3); glifi nuovi nel set interno e
// colori riquadro allineati agli originali dove visibili.
const iconsSrc0287 = readFileSync(new URL('../app/js/icons.js', import.meta.url), 'utf8');
for (const k of ['bike', 'forkcup', 'bulb', 'figure', 'cheer', 'bankb', 'cartb', 'candles', 'buscar']) assert.ok(iconsSrc0287.includes(k + ':'), 'glifo Bilance mancante: ' + k);
assert.equal(iconsSrc0287.includes('dumbbell:'), false);
const EXPECTED0287 = {
  'Stipendio': ['briefcase', '#e8890c'],
  'Altre entrate': ['candles', '#9c3ec4'],
  'Alimentari e supermercati': ['cartb', '#57b52e'],
  'Ristoranti e bar': ['forkcup', '#3fa34d'],
  'Shopping': ['bag', '#8ec9ee'],
  'Regali': ['gift', '#d291bc'],
  'Tempo libero': ['cheer', '#1aa6e4'],
  'Casa': ['home', '#8fae12'],
  'Bollette e utenze': ['bulb', '#9db31a'],
  'Trasporti': ['buscar', '#7183c6'],
  'Salute e benessere': ['figure', '#f5821f'],
  'Fitness': ['bike', '#f07f13'],
  'Viaggi': ['plane', '#4fb0c6'],
  'Educazione e formazione': ['school', '#f2705c'],
  'Contanti e servizi bancari': ['bankb', '#2690d1'],
  'Altro': ['dots', '#b0b7c3'],
};
for (const [c, pair] of Object.entries(EXPECTED0287)) {
  assert.equal(CATEGORIES[c].icon, pair[0], 'icona ' + c);
  assert.equal(CATEGORIES[c].color, pair[1], 'colore ' + c);
}
console.log('ok icone-bilance-0287');

// v0.28.10: avvisi chiudibili — chiave stabile e chiusura persistente.
// Scenario richiesto: avviso visibile → chiusura → rigenerazione dagli
// stessi dati (reload/risincronizzazione) → l'avviso chiuso NON riappare,
// gli altri sì; chiudendoli tutti, nessun avviso visibile.
import { alertKey, dismissAlerts } from "../app/js/logic.js";
const disTx = [
  { id: "d0", date: "2026-09-10", amount: -30, name: "Conad", description: "Conad", category: "Alimentari e supermercati" },
  { id: "d1", date: "2026-10-10", amount: -30, name: "Conad", description: "Conad", category: "Alimentari e supermercati" },
  { id: "d2", date: "2026-11-10", amount: -30, name: "Conad", description: "Conad", category: "Alimentari e supermercati" },
  { id: "d3", date: "2026-12-10", amount: -80, name: "Conad maxi", description: "Conad maxi", category: "Alimentari e supermercati" },
  { id: "d4", date: "2026-12-12", amount: -600, name: "TV nuova", description: "TV nuova", category: "Elettronica" },
];
const disAll = smartAlerts(disTx, [], [], "2026-12-15");
assert.equal(disAll.length, 2); // unusual d3 + large d4
const unKey = alertKey(disAll.find(a => a.type === "unusual"));
const lgKey = alertKey(disAll.find(a => a.type === "large"));
assert.equal(unKey, "unusual:d3"); // chiave = tipo + id movimento (stabile alla risync)
assert.equal(lgKey, "large:d4");
assert.notEqual(unKey, lgKey);
// Chiuso l'insolito: rigenerando dagli stessi dati non riappare, il grande resta.
const afterOne = dismissAlerts(smartAlerts(disTx, [], [], "2026-12-15"), [unKey]);
assert.equal(afterOne.length, 1);
assert.equal(afterOne[0].type, "large");
// Chiusi entrambi: nessun avviso visibile.
assert.deepEqual(dismissAlerts(smartAlerts(disTx, [], [], "2026-12-15"), [unKey, lgKey]), []);
// Rinnovo: chiave legata a nome+data; il rinnovo del mese dopo e' un avviso nuovo.
assert.equal(alertKey({ type: "renewal", name: "Netflix", nextDate: "2026-12-20" }), "renewal:Netflix|2026-12-20");
assert.notEqual(
  alertKey({ type: "renewal", name: "Netflix", nextDate: "2026-12-20" }),
  alertKey({ type: "renewal", name: "Netflix", nextDate: "2027-01-20" })
);
// Nessuna chiusura: tutto visibile; argomento mancante tollerato.
assert.equal(dismissAlerts(disAll, []).length, 2);
assert.equal(dismissAlerts(disAll).length, 2);
console.log("ok alerts-dismiss");

// v0.28.16: bankFetch timeout differenziato (15s /status, >=180s /transactions)
// e recupero automatico da timeout su sync forzato via /status + /transactions cache.
const appSrc02816 = readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
assert.ok(appSrc02816.includes('const BANK_STATUS_TIMEOUT_MS = 15000;'));
assert.ok(appSrc02816.includes('const BANK_TX_TIMEOUT_MS = 180000;'));
assert.ok(appSrc02816.includes('async function bankFetch(path, timeoutMs = BANK_STATUS_TIMEOUT_MS)'));
assert.ok(appSrc02816.includes("bankFetch('/status', BANK_STATUS_TIMEOUT_MS)"));
assert.ok(appSrc02816.includes("bankFetch(`/transactions${force ? '?force=1' : ''}`, BANK_TX_TIMEOUT_MS)"));
assert.ok(appSrc02816.includes("bankFetch('/transactions', BANK_TX_TIMEOUT_MS)"));
assert.ok(appSrc02816.includes('async function recoverForcedBankSync('));
const bankSrvSrc = readFileSync(new URL('../backend/server.py', import.meta.url), 'utf8');
assert.ok(bankSrvSrc.includes('_FETCH_LOCK = threading.Lock()'));
assert.ok(bankSrvSrc.includes('_FETCH_LOCK.acquire(blocking=False)'));
assert.ok(bankSrvSrc.includes('"cached": True'));
assert.ok(bankSrvSrc.includes('_FETCH_LOCK.release()'));
console.log("ok bank-sync-timeout-02816");

// v0.28.17: Modifica A — sezione N&D visibile per ogni categoria (riusa mappa esistente)
// e Modifica B — gate schermata di blocco connessione al Mac attivo solo su *.ts.net.
import { catSection, shouldEnableHealthGate } from '../app/js/logic.js';
assert.deepEqual(catSection('Casa'), { key: 'necessita', label: 'Necessità' });
assert.deepEqual(catSection('Alimentari e supermercati'), { key: 'necessita', label: 'Necessità' });
assert.deepEqual(catSection('Shopping'), { key: 'desideri', label: 'Desideri' });
assert.deepEqual(catSection('Ristoranti e bar'), { key: 'desideri', label: 'Desideri' });
assert.deepEqual(catSection('Stipendio'), { key: 'entrate', label: 'Entrate' });
assert.deepEqual(catSection('Altro'), { key: null, label: 'Da assegnare' });
assert.deepEqual(catSection('uncategorized'), { key: null, label: 'Da assegnare' });
assert.deepEqual(catSection(''), { key: null, label: 'Da assegnare' });
assert.deepEqual(catSection('Shopping', { Shopping: 'necessita' }), { key: 'necessita', label: 'Necessità' });
assert.deepEqual(catSection('Casa', { Casa: 'obblighi' }), { key: 'necessita', label: 'Necessità' });
assert.deepEqual(catSection('Shopping', { Shopping: '' }), { key: null, label: 'Da assegnare' });
assert.equal(shouldEnableHealthGate('mio-mac.tail12345.ts.net'), true);
assert.equal(shouldEnableHealthGate('MIO-MAC.tail12345.ts.net'), true);
assert.equal(shouldEnableHealthGate('esempio.github.io'), false);
assert.equal(shouldEnableHealthGate('127.0.0.1'), false);
assert.equal(shouldEnableHealthGate('localhost'), false);
assert.equal(shouldEnableHealthGate(''), false);
assert.equal(shouldEnableHealthGate('.ts.net'), false);
assert.equal(shouldEnableHealthGate('foo.ts.net.evil.com'), false);
const appSrc02817 = readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
assert.ok(appSrc02817.includes('<span class="kl">Sezione</span>'));
assert.ok(appSrc02817.includes('catSection(c, ov)'));
assert.ok(appSrc02817.includes('const HEALTH_TIMEOUT_MS = 6000;'));
assert.ok(appSrc02817.includes('shouldEnableHealthGate(location.hostname)'));
assert.ok(appSrc02817.includes('Connessione al Mac assente'));
assert.ok(appSrc02817.includes('href="tailscale://" target="_self"'));
assert.ok(appSrc02817.includes('id="mac-health-retry"'));
const swSrc02817 = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
assert.match(swSrc02817, /const V = 'v\d+'/);
console.log("ok nd-section-and-health-gate-02817");

// v0.28.18: erosione a cascata del debito su Necessità & Desideri
// (prima Necessità, Risparmio per ultimo; barre + numeri coerenti).
import { ndBarMetrics } from '../app/js/logic.js';
// (1) Desideri 943/690 (D=253), Necessità spesa 200 su budget 1000 ->
// D_nec=253, D_ris=0: rosso Necessità 25,3%, Risparmio intatto (rosso solo
// da eventuali non etichettate), restante Necessità 547.
{
  const totals1 = { labels: { necessita: 200, desideri: 943 }, unlabeled: 0 };
  const targets1 = { save: 460, fixed: 1000, fun: 690 };
  const m1 = ndBarMetrics(totals1, targets1);
  assert.equal(m1.env.debt, 253);
  assert.equal(m1.env.necFree, 800);
  assert.equal(m1.env.debtNec, 253);
  assert.equal(m1.env.debtSave, 0);
  assert.equal(m1.env.necRemaining, 547);
  assert.equal(m1.env.desRemaining, -253);
  assert.equal(m1.env.drawn, 0);
  assert.equal(m1.env.remaining, 460);
  assert.equal(m1.necessita.leftPct, 20);
  assert.equal(Math.round(m1.necessita.debtPct * 10), 253); // 25,3%
  assert.ok(m1.necessita.leftPct + m1.necessita.debtPct <= 100);
  assert.equal(m1.save.leftPct, 100);
  assert.equal(m1.save.debtPct, 0);
  assert.equal(m1.desideri.debtPct, 0);
  // Con non etichettate = 46: Risparmio ha rosso SOLO da non etichettate (10%).
  const m1u = ndBarMetrics({ ...totals1, unlabeled: 46 }, targets1);
  assert.equal(m1u.env.debtNec, 253);
  assert.equal(m1u.env.debtSave, 0);
  assert.equal(m1u.env.drawn, 46);
  assert.equal(m1u.env.remaining, 414);
  assert.equal(m1u.save.leftPct, 90);
  assert.equal(m1u.save.debtPct, 10);
}
// (2) Stesso D=253, Necessità spesa 950 su 1000 -> spazioLibero 50:
// D_nec=50, D_ris=203: barra Necessità piena (95% + 5%), Risparmio cala
// di 203 (+ non etichettate).
{
  const totals2 = { labels: { necessita: 950, desideri: 943 }, unlabeled: 0 };
  const targets2 = { save: 460, fixed: 1000, fun: 690 };
  const m2 = ndBarMetrics(totals2, targets2);
  assert.equal(m2.env.debt, 253);
  assert.equal(m2.env.necFree, 50);
  assert.equal(m2.env.debtNec, 50);
  assert.equal(m2.env.debtSave, 203);
  assert.equal(m2.env.necRemaining, 0);
  assert.equal(m2.env.drawn, 203);
  assert.equal(m2.env.remaining, 257);
  assert.equal(m2.necessita.leftPct, 95);
  assert.equal(m2.necessita.debtPct, 5);
  assert.equal(m2.necessita.leftPct + m2.necessita.debtPct, 100);
  assert.equal(Math.round((m2.save.leftPct + m2.save.debtPct) * 100), 10000);
  assert.equal(Math.round(m2.save.debtPct * 100), Math.round(203 / 460 * 10000));
  // Con non etichettate = 50: Risparmio cala di 203 + 50 = 253.
  const m2u = ndBarMetrics({ ...totals2, unlabeled: 50 }, targets2);
  assert.equal(m2u.env.drawn, 253);
  assert.equal(m2u.env.remaining, 207);
}
// (3) D=0 -> nessun rosso su Necessità; Risparmio cala solo delle non etichettate.
{
  const m3 = ndBarMetrics(
    { labels: { necessita: 300, desideri: 200 }, unlabeled: 40 },
    { save: 400, fixed: 1000, fun: 600 }
  );
  assert.equal(m3.env.debt, 0);
  assert.equal(m3.env.debtNec, 0);
  assert.equal(m3.env.debtSave, 0);
  assert.equal(m3.necessita.debtPct, 0);
  assert.equal(m3.env.necRemaining, 700);
  assert.equal(m3.env.drawn, 40);
  assert.equal(m3.env.remaining, 360);
  assert.equal(m3.save.leftPct, 90);
  assert.equal(m3.save.debtPct, 10);
  // Con 0 non etichettate: nessun rosso neanche sul Risparmio.
  const m3clean = ndBarMetrics(
    { labels: { necessita: 300, desideri: 200 }, unlabeled: 0 },
    { save: 400, fixed: 1000, fun: 600 }
  );
  assert.equal(m3clean.save.debtPct, 0);
  assert.equal(m3clean.save.leftPct, 100);
}
// (4) Sforo della Necessità stessa (spesa 1100/1000, Desideri in budget):
// D=100, spazioLibero 0 -> D_nec=0, D_ris=100.
{
  const m4 = ndBarMetrics(
    { labels: { necessita: 1100, desideri: 200 }, unlabeled: 0 },
    { save: 400, fixed: 1000, fun: 600 }
  );
  assert.equal(m4.env.debt, 100);
  assert.equal(m4.env.necFree, 0);
  assert.equal(m4.env.debtNec, 0);
  assert.equal(m4.env.debtSave, 100);
  assert.equal(m4.env.necRemaining, -100);
  assert.equal(m4.env.desRemaining, 400);
  assert.equal(m4.env.drawn, 100);
  assert.equal(m4.env.remaining, 300);
  assert.equal(m4.necessita.leftPct, 100);
  assert.equal(m4.necessita.debtPct, 0);
  assert.equal(m4.save.leftPct, 75);
  assert.equal(m4.save.debtPct, 25);
}
// Coerenza «Puoi spendere ancora» in forecastMonthEnd (aggiornamento 28/12/2026):
// entrate 2000 (50/30/20 -> Nec 1000, Des 600, Ris 400); Des 850 (D=250), Nec 200 ->
// D_nec=250, D_ris=0, restante Nec = 550, restante Des = -250 -> safeToSpend = 0
// (conta solo il restante Desideri, minimo 0).
{
  const fcCasc = forecastMonthEnd([
    { id: 'c1', date: '2026-12-10', amount: 2000, name: 'Entrate', category: 'Altre entrate' },
    { id: 'c2', date: '2026-12-12', amount: -200, name: 'Spesa', category: 'Alimentari e supermercati' },
    { id: 'c3', date: '2026-12-13', amount: -850, name: 'Svago', category: 'Tempo libero' },
  ], [], '2026-12-20', [], {}, 10, {});
  assert.equal(Math.round(fcCasc.safeToSpend * 100), 0);
}
// Verifica markup barre, CSS segmento rosso a destra e service worker v54.
const appSrc02818 = readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
assert.ok(appSrc02818.includes('ndBarMetrics(totals, targets)'));
assert.ok(appSrc02818.includes('class="debt"'));
assert.ok(appSrc02818.includes('Debito da sforamento:'));
assert.ok(appSrc02818.includes('title="${esc(debtLabel)}" aria-label="${esc(debtLabel)}"'));
const cssSrc02818 = readFileSync(new URL('../app/style.css', import.meta.url), 'utf8');
assert.ok(cssSrc02818.includes('.bar i.debt{position:absolute;top:0;right:0;background:var(--r)}'));
const swSrc02818 = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
assert.match(swSrc02818, /const V = 'v\d+'/);
console.log("ok nd-debito-cascata-02818");

// v0.28.19: mai piu' apprendimento automatico al cambio categoria manuale —
// si propone conferma esplicita solo se esistono altri movimenti dello stesso
// commerciante con categoria diversa.
import { similarMerchantTxs } from '../app/js/logic.js';
{
  // (a) Tre movimenti PayPal con categorie diverse, cambio uno in Regali ->
  // interessati = gli altri due (es. Prozis e Unieuro Modica pagati via PayPal).
  const pp1 = { id: 'pp1', date: '2026-12-10', amount: -25, name: 'PayPal', description: 'PayPal Regalo', category: 'Altro' };
  const pp2 = { id: 'pp2', date: '2026-12-12', amount: -73.96, name: 'PayPal', description: 'PayPal Prozis', category: 'Alimentari e supermercati' };
  const pp3 = { id: 'pp3', date: '2026-12-14', amount: -33.42, name: 'PayPal', description: 'PayPal Unieuro Modica', category: 'Shopping' };
  const otherMerch = { id: 'ot1', date: '2026-12-15', amount: -12, name: 'Conad', description: 'Conad', category: 'Alimentari e supermercati' };
  const affected = similarMerchantTxs([pp1, pp2, pp3, otherMerch], pp1, 'Regali');
  // Ordinamento per vicinanza di importo a pp1 (-25): pp3 (-33.42, diff 8.42) prima di pp2 (-73.96, diff 48.96).
  assert.deepEqual(affected.map(x => x.id), ['pp3', 'pp2']);

  // (b) Nessun altro movimento dello stesso commerciante -> lista vuota (niente dialogo).
  const lone = { id: 'ln1', date: '2026-12-16', amount: -19, name: 'Libreria Feltrinelli', description: 'Libreria Feltrinelli', category: 'Shopping' };
  assert.deepEqual(similarMerchantTxs([pp1, pp2, lone], lone, 'Regali'), []);

  // (c) Movimenti dello stesso commerciante gia' con la stessa nuova categoria -> non conteggiati.
  const ppAlready = { id: 'pp4', date: '2026-12-17', amount: -15, name: 'PayPal', description: 'PayPal Regalo 2', category: 'Regali' };
  const affectedWithSame = similarMerchantTxs([pp1, pp2, ppAlready], pp1, 'Regali');
  assert.deepEqual(affectedWithSame.map(x => x.id), ['pp2']);
  assert.deepEqual(similarMerchantTxs([pp1, ppAlready], pp1, 'Regali'), []);

  // Movimenti gia' manuali (catManual) e trasferimenti non vengono mai inclusi.
  const ppManual = { id: 'pp5', date: '2026-12-18', amount: -40, name: 'PayPal', description: 'PayPal Manuale', category: 'Shopping', catManual: true };
  const ppTransfer = { id: 'pp6', date: '2026-12-19', amount: -50, name: 'PayPal', description: 'PayPal', category: 'Contanti e servizi bancari', type: 'transfer' };
  assert.deepEqual(similarMerchantTxs([pp1, pp2, ppManual, ppTransfer], pp1, 'Regali').map(x => x.id), ['pp2']);

  // Verifica nel codice di app.js: applyCategory NON chiama piu' learnRule ne'
  // applyLearnedRules; l'apprendimento avviene solo tramite conferma esplicita.
  const appSrc02819 = readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
  const applyStart = appSrc02819.indexOf('function applyCategory(');
  const confirmStart = appSrc02819.indexOf('function confirmApplyCategorySelected(');
  assert.ok(applyStart > 0 && confirmStart > applyStart);
  const applyBody = appSrc02819.slice(applyStart, confirmStart);
  assert.equal(applyBody.includes('learnRule('), false);
  assert.equal(applyBody.includes('applyLearnedRules('), false);
  assert.ok(applyBody.includes('queueCategoryConfirm('));
  const confirmBody = appSrc02819.slice(confirmStart, appSrc02819.indexOf('function saveTxDraft('));
  assert.ok(confirmBody.includes('applySimilarCategorySelection('));
  assert.equal((appSrc02819.match(/\blearnRule\(/g) || []).length, 0);
  assert.ok(appSrc02819.includes('data-catconfirm="only">Solo questo</button>'));
  assert.ok(appSrc02819.includes('data-catconfirm="selected"'));
  const swSrc02819 = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
  assert.match(swSrc02819, /const V = 'v\d+'/);
}
console.log("ok no-auto-category-rules-02819");

// v0.28.20 Parte 1: migrazione una tantum PayPal Regali -> Shopping (eccezione
// -128,00 EUR del 2026-12-22) e rimozione regole apprese PayPal/Unieuro -> Regali.
import { migratePaypalRegali20261224 } from '../app/js/logic.js';
{
  const simStore = {
    tx: [
      { id: 'pp-73', date: '2026-12-12', amount: -73.96, name: 'PayPal', description: 'ADEUDO // PAYPAL', category: 'Regali' },
      { id: 'pp-13', date: '2026-12-18', amount: -13.98, name: 'PayPal', description: 'ADEUDO // PAYPAL', category: 'Regali' },
      { id: 'pp-128', date: '2026-12-22', amount: -128.00, name: 'PayPal', description: 'ADEUDO // PAYPAL', category: 'Regali' },
      { id: 'un-33', date: '2026-12-15', amount: -33.42, name: 'Unieuro', description: 'PAGO CON TARJETA // UNIEURO', category: 'Regali' },
      // Casi di contorno: PayPal -128 in data diversa -> Shopping; entrata PayPal -> non toccata;
      // PayPal in categoria diversa da Regali -> non toccata.
      { id: 'pp-128-other', date: '2026-12-10', amount: -128.00, name: 'PayPal', description: 'PayPal altro giorno', category: 'Regali' },
      { id: 'pp-in', date: '2026-12-20', amount: 25.00, name: 'PayPal', description: 'Rimborso PayPal', category: 'Regali' },
      { id: 'pp-othercat', date: '2026-12-19', amount: -19.99, name: 'PayPal', description: 'PayPal', category: 'Tempo libero' },
    ],
    learned: {
      ...learnRule({}, { name: 'PayPal' }, 'Regali'),
      ...learnRule({}, { name: 'Unieuro' }, 'Regali'),
      conad: 'Alimentari e supermercati',
      feltrinelli: 'Regali',
      amazon: 'Shopping',
    },
    fixPaypalRegali20261224: false,
  };

  const r1 = migratePaypalRegali20261224(simStore);
  assert.equal(r1.ran, true);
  assert.equal(r1.txFixed, 3);
  assert.equal(r1.rulesRemoved, 2);
  assert.equal(simStore.fixPaypalRegali20261224, true);

  const byId = Object.fromEntries(simStore.tx.map(t => [t.id, t]));
  assert.equal(byId['pp-73'].category, 'Shopping');
  assert.equal(byId['pp-73'].catManual, true);
  assert.equal(byId['pp-13'].category, 'Shopping');
  assert.equal(byId['pp-13'].catManual, true);
  assert.equal(byId['pp-128'].category, 'Regali');
  assert.equal(byId['pp-128'].catManual, undefined);
  assert.equal(byId['un-33'].category, 'Regali');
  assert.equal(byId['pp-128-other'].category, 'Shopping');
  assert.equal(byId['pp-128-other'].catManual, true);
  assert.equal(byId['pp-in'].category, 'Regali');
  assert.equal(byId['pp-othercat'].category, 'Tempo libero');

  // Entrambe le regole PayPal->Regali e Unieuro->Regali sono sparite; le altre intatte.
  assert.equal('paypal' in simStore.learned, false);
  assert.equal('unieuro' in simStore.learned, false);
  assert.equal(simStore.learned.conad, 'Alimentari e supermercati');
  assert.equal(simStore.learned.feltrinelli, 'Regali');
  assert.equal(simStore.learned.amazon, 'Shopping');

  // Anche riapplicando regole apprese (e un eventuale sync) i PayPal riparati restano Shopping.
  const afterRules = applyLearnedRules(simStore.tx, { paypal: 'Altro' });
  const afterById = Object.fromEntries(afterRules.tx.map(t => [t.id, t]));
  assert.equal(afterById['pp-73'].category, 'Shopping');
  assert.equal(afterById['pp-13'].category, 'Shopping');

  // Seconda esecuzione: flag gia' impostato -> non tocca nulla nemmeno se compaiono nuovi dati.
  simStore.tx.push({ id: 'pp-later', date: '2026-12-25', amount: -10, name: 'PayPal', description: 'PayPal', category: 'Regali' });
  simStore.learned.paypal = 'Regali';
  const r2 = migratePaypalRegali20261224(simStore);
  assert.deepEqual(r2, { ran: false, txFixed: 0, rulesRemoved: 0 });
  assert.equal(simStore.tx.find(t => t.id === 'pp-later').category, 'Regali');
  assert.equal(simStore.learned.paypal, 'Regali');

  // Store vuoto/demo: nessuna modifica ma il flag viene comunque impostato.
  const emptyStore = { tx: [{ id: 'd1', date: '2026-12-12', amount: -50, name: 'Supermercato', category: 'Alimentari e supermercati' }], learned: {}, fixPaypalRegali20261224: false };
  const rEmpty = migratePaypalRegali20261224(emptyStore);
  assert.deepEqual(rEmpty, { ran: true, txFixed: 0, rulesRemoved: 0 });
  assert.equal(emptyStore.fixPaypalRegali20261224, true);

  // Verifica wiring in app.js: flag in store e chiamata PRIMA di applyLearnedRules.
  const appSrcMig = readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
  assert.ok(appSrcMig.includes('get fixPaypalRegali20261224()'));
  const migPos = appSrcMig.indexOf('migratePaypalRegali20261224(store)');
  const lrPos = appSrcMig.indexOf('applyLearnedRules(store.tx, store.learned)');
  assert.ok(migPos > 0 && lrPos > migPos);
}
console.log("ok paypal-regali-migration-20261224");

// v0.28.20 Parte 2: dialogo «movimenti simili» a elenco con ordinamento per
// vicinanza di importo e creazione regola SOLO quando tutti sono selezionati.
import { shouldLearnSimilarRule, applySimilarCategorySelection } from '../app/js/logic.js';
{
  const ref = { id: 'p0', date: '2026-12-22', amount: -25.00, name: 'PayPal', description: 'PayPal', category: 'Regali' };
  const cFar = { id: 'p1', date: '2026-12-12', amount: -128.00, name: 'PayPal', description: 'PayPal', category: 'Shopping' };
  const cMid = { id: 'p2', date: '2026-12-14', amount: -73.96, name: 'PayPal', description: 'PayPal', category: 'Shopping' };
  const cNear = { id: 'p3', date: '2026-12-16', amount: -26.50, name: 'PayPal', description: 'PayPal', category: 'Shopping' };
  const cClose = { id: 'p4', date: '2026-12-18', amount: -13.98, name: 'PayPal', description: 'PayPal', category: 'Shopping' };
  const cTieOld = { id: 'p5', date: '2026-12-01', amount: -23.50, name: 'PayPal', description: 'PayPal', category: 'Shopping' }; // diff 1.50 come p3, ma piu' vecchio
  const allTxs = [ref, cFar, cMid, cTieOld, cNear, cClose];

  const cands = similarMerchantTxs(allTxs, ref, 'Regali');
  // Distanze da -25.00: p3 (1.50, 2026-12-16), p5 (1.50, 2026-12-01), p4 (11.02), p2 (48.96), p1 (103.00).
  assert.deepEqual(cands.map(x => x.id), ['p3', 'p5', 'p4', 'p2', 'p1']);

  // Condizione di creazione regola: tutti selezionati -> true; parziale/vuoto/duplicati -> false.
  const candIds = ['p3', 'p4', 'p2'];
  assert.equal(shouldLearnSimilarRule(candIds, ['p3', 'p4', 'p2']), true);
  assert.equal(shouldLearnSimilarRule(candIds, ['p3', 'p4']), false);
  assert.equal(shouldLearnSimilarRule(candIds, ['p3', 'p3', 'p3']), false);
  assert.equal(shouldLearnSimilarRule(candIds, []), false);
  assert.equal(shouldLearnSimilarRule([], []), false);

  // Applicazione con TUTTI selezionati -> categoria applicata a tutti + regola creata.
  const baseTxs = [ref, cNear, cClose, cMid];
  const full = applySimilarCategorySelection({
    txs: baseTxs,
    learned: { conad: 'Alimentari e supermercati' },
    tx: ref,
    category: 'Regali',
    candidateIds: ['p3', 'p4', 'p2'],
    selectedIds: ['p3', 'p4', 'p2'],
  });
  assert.equal(full.ruleLearned, true);
  assert.equal(full.appliedCount, 3);
  assert.equal(full.learned.paypal, 'Regali');
  assert.equal(full.learned.conad, 'Alimentari e supermercati');
  assert.deepEqual(full.tx.filter(x => x.id !== 'p0').map(x => x.category), ['Regali', 'Regali', 'Regali']);

  // Applicazione con selezione PARZIALE -> solo gli spuntati cambiano (catManual: true), NESSUNA regola creata.
  const partial = applySimilarCategorySelection({
    txs: baseTxs,
    learned: { conad: 'Alimentari e supermercati' },
    tx: ref,
    category: 'Regali',
    candidateIds: ['p3', 'p4', 'p2'],
    selectedIds: ['p3', 'p4'],
  });
  assert.equal(partial.ruleLearned, false);
  assert.equal(partial.appliedCount, 2);
  assert.equal('paypal' in partial.learned, false);
  assert.equal(partial.learned.conad, 'Alimentari e supermercati');
  const pById = Object.fromEntries(partial.tx.map(x => [x.id, x]));
  assert.equal(pById.p3.category, 'Regali');
  assert.equal(pById.p3.catManual, true);
  assert.equal(pById.p4.category, 'Regali');
  assert.equal(pById.p4.catManual, true);
  assert.equal(pById.p2.category, 'Shopping');
  assert.equal(pById.p2.catManual, undefined);

  // Selezione vuota -> nessuna modifica, nessuna regola.
  const none = applySimilarCategorySelection({
    txs: baseTxs,
    learned: {},
    tx: ref,
    category: 'Regali',
    candidateIds: ['p3', 'p4', 'p2'],
    selectedIds: [],
  });
  assert.equal(none.ruleLearned, false);
  assert.equal(none.appliedCount, 0);
  assert.deepEqual(none.learned, {});

  // Controllo UI dialogo, CSS mobile e Service Worker v56.
  const appSrc02820 = readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
  assert.ok(appSrc02820.includes('data-catconfirm-toggle='));
  assert.ok(appSrc02820.includes('data-catconfirm="only">Solo questo</button>'));
  assert.ok(appSrc02820.includes('>Applica ai selezionati</button>'));
  const cssSrc02820 = readFileSync(new URL('../app/style.css', import.meta.url), 'utf8');
  assert.ok(cssSrc02820.includes('.sim-list{') && cssSrc02820.includes('overflow-y:auto'));
  assert.ok(cssSrc02820.includes('.sim-chk{width:24px;height:24px'));
  const swSrc02820 = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
  assert.match(swSrc02820, /const V = 'v\d+'/);
}
console.log("ok similar-picker-02820");

// v0.28.23: accrediti da vendita marketplace (Vinted, eBay, Subito,
// Mercatino Musicale, bonifici/prelievi PayPal) vanno al 100% nel budget
// Desideri: fuori da income e mai trattati come rimborsi.
import { isSaleText } from '../app/js/categorize.js';
{
  // splitTargets: sales si somma intera solo al target Desideri (fun).
  assert.deepEqual(splitTargets(2000, { save: 20, fixed: 50, fun: 30 }, 100), { save: 400, fixed: 1000, fun: 700 });

  // Riconoscimento vendite vs rimborsi PayPal su carta / uscite.
  const vintedSale = { id: 'vs1', date: '2026-12-14', amount: 37, name: 'MGP Vinted', description: 'MGP Vinted', category: 'Shopping', accountId: 'default' };
  const paypalWithdraw = { id: 'vs2', date: '2026-12-15', amount: 50, name: 'Bonifico · PayPal', description: 'TRANSFERENCIA // PAYPAL', category: 'Shopping', accountId: 'default' };
  const paypalCardRefund = { id: 'vs3', date: '2026-12-16', amount: 20, name: 'PayPal', description: 'PAGO CON TARJETA // PAYPAL', category: 'Shopping', accountId: 'default' };
  const vintedBuy = { id: 'vs4', date: '2026-12-16', amount: -37, name: 'Vinted', description: 'Vinted', category: 'Shopping', accountId: 'default' };
  assert.equal(isSaleText(vintedSale), true);
  assert.equal(isSaleText(paypalWithdraw), true);
  assert.equal(isSaleText(paypalCardRefund), false);
  assert.equal(isSaleText(vintedBuy), false);
  assert.equal(isRefund(vintedSale), false);
  assert.equal(isRefund(paypalWithdraw), false);
  assert.equal(isRefund(paypalCardRefund), true);

  // monthLabelTotals: MGP Vinted +37 in Shopping NON netta Desideri e NON
  // entra in income (sales = 37); rimborso generico Shopping continua a nettare.
  const saleTxs = [
    { id: 'st1', date: '2026-12-10', amount: 2000, name: 'Stipendio', description: 'Stipendio', category: 'Stipendio', accountId: 'default' },
    { id: 'st2', date: '2026-12-12', amount: -100, name: 'Negozio', description: 'Negozio', category: 'Shopping', accountId: 'default' },
    vintedSale,
    { id: 'st3', date: '2026-12-15', amount: 20, name: 'Rimborso negozio', description: 'Rimborso negozio', category: 'Shopping', accountId: 'default' },
  ];
  const stTotals = monthLabelTotals(saleTxs, '2026-12', {}, 10);
  assert.equal(stTotals.labels.desideri, 80); // 100 - 20 rimborso vero; +37 Vinted non netta
  assert.equal(stTotals.income, 2000);        // +37 Vinted fuori da income
  assert.equal(stTotals.sales, 37);
  assert.equal(stTotals.spent, 80);

  // forecastMonthEnd: con accredito vendita nel ciclo safeToSpend cresce
  // dell'intero importo della vendita rispetto allo scenario senza vendita.
  const baseTxs = [
    { id: 'fc1', date: '2026-12-10', amount: 2000, name: 'Stipendio', description: 'Stipendio', category: 'Stipendio', accountId: 'default' },
    { id: 'fc2', date: '2026-12-12', amount: -100, name: 'Negozio', description: 'Negozio', category: 'Shopping', accountId: 'default' },
  ];
  const fcNoSale = forecastMonthEnd(baseTxs, [], '2026-12-20', [{ id: 'default', name: 'Conto', initialBalance: 0 }], {}, 10);
  const fcWithSale = forecastMonthEnd([...baseTxs, vintedSale], [], '2026-12-20', [{ id: 'default', name: 'Conto', initialBalance: 0 }], {}, 10);
  assert.equal(Math.round(fcNoSale.safeToSpend * 100), 50000);   // 30% di 2000 = 600; 600 - 100 = 500
  assert.equal(Math.round(fcWithSale.safeToSpend * 100), 53700); // 600 + 37 - 100 = 537
  assert.equal(Math.round((fcWithSale.safeToSpend - fcNoSale.safeToSpend) * 100), 3700);
}
console.log("ok marketplace-sales-desideri-02823");

// v0.28.24: abbinamento movimento <-> ricevuta email (triangolazione Gmail)
import { receiptSourceFor, matchReceipt } from '../app/js/logic.js';
{
  const eAmzOrder = { id: 'r-amz-1', source: 'amazon', kind: 'order', date: '2026-12-23', subject: 'Ordine Amazon', amount: 42.90, items: ['Cavo USB-C'], seller: 'Amazon.it', orderId: '404-111-222' };
  const txAmz = { id: 't1', date: '2026-12-24', amount: -42.90, name: 'Amazon', description: 'AMZN Mktp IT' };
  const m1 = matchReceipt(txAmz, [eAmzOrder]);
  assert.ok(m1);
  assert.equal(m1.confidence, 'esatto');
  assert.equal(m1.entry.id, 'r-amz-1');

  // eBay payoutId: match esatto indipendente dalla data
  const eEbayPayout = { id: 'r-ebay-1', source: 'ebay', kind: 'payout', date: '2026-11-01', subject: 'Pagamento inviato', amount: 35.43, items: ['Articolo venduto'], seller: 'eBay', payoutId: '7939109836' };
  const txEbay = { id: 't2', date: '2026-12-24', amount: 35.43, name: 'Bonifico · eBay', description: 'TRANSFERENCIA // P.7939109836 EBAY' };
  const m2 = matchReceipt(txEbay, [eEbayPayout]);
  assert.ok(m2);
  assert.equal(m2.confidence, 'esatto');
  assert.equal(m2.entry.id, 'r-ebay-1');

  // Due entries amazon stesso importo entro ±2 giorni -> probabile (vince spedizione a parita' di distanza)
  const eAmzShip = { id: 'r-amz-2', source: 'amazon', kind: 'shipment', date: '2026-12-23', subject: 'Spedito: Cavo USB-C', amount: 42.90, items: ['Cavo USB-C'], seller: 'Amazon.it', orderId: '404-111-222' };
  const m3 = matchReceipt(txAmz, [eAmzOrder, eAmzShip]);
  assert.ok(m3);
  assert.equal(m3.confidence, 'probabile');
  assert.equal(m3.entry.id, 'r-amz-2');

  // Entry a 5 giorni di distanza -> probabile; a 10 giorni -> null
  const eAmz5d = { ...eAmzOrder, id: 'r-amz-5d', date: '2026-12-19' };
  const m4 = matchReceipt(txAmz, [eAmz5d]);
  assert.ok(m4);
  assert.equal(m4.confidence, 'probabile');
  assert.equal(m4.entry.id, 'r-amz-5d');

  const eAmz10d = { ...eAmzOrder, id: 'r-amz-10d', date: '2026-12-14' };
  assert.equal(matchReceipt(txAmz, [eAmz10d]), null);

  // Movimento senza famiglia (es. Lidl) -> null
  const txLidl = { id: 't3', date: '2026-12-24', amount: -42.90, name: 'Lidl 4553', description: 'LIDL 4553 MILANO' };
  assert.equal(receiptSourceFor(txLidl), null);
  assert.equal(matchReceipt(txLidl, [eAmzOrder]), null);
}
console.log("ok match-receipt-02824");

// v0.28.26 (Purrse v0.28.25): addebito SEPA PayPal Google AI Pro -> Tempo libero
import { isGoogleAiProPaypalDebit } from '../app/js/categorize.js';
import { migrateGoogleAiProTempoLibero20261228 } from '../app/js/logic.js';
{
  const descSepa = 'ADEUDO A SU CARGO // PAGO DE ADEUDO DIRECTO SEPA // N 2026336003213159 PayPal Europe S.a.r.l. et Cie S.C.A PayPal Europe S.a.r.l. et Cie S.C.A';
  const tx549 = { id: 'g1', date: '2026-12-03', amount: -5.49, name: '', description: descSepa };
  assert.equal(isGoogleAiProPaypalDebit(tx549), true);
  assert.equal(categorize(tx549, {}, []), 'Tempo libero');
  // vince anche su una regola appresa avvelenata sulla chiave generica PayPal
  assert.equal(categorize(tx549, { 'adeudo cargo pago': 'Shopping' }, []), 'Tempo libero');

  const tx3032 = { id: 'g2', date: '2026-11-17', amount: -30.32, name: '', description: descSepa };
  assert.equal(isGoogleAiProPaypalDebit(tx3032), false);
  assert.equal(categorize(tx3032, {}, []), 'Shopping');

  // stesso importo ma pagamento con carta (non SEPA): la regola non aggancia
  const txCard = { id: 'g3', date: '2026-12-03', amount: -5.49, name: 'PayPal', description: 'PAGO CON TARJETA // PAYPAL *QUALCOSA' };
  assert.equal(isGoogleAiProPaypalDebit(txCard), false);
  // accredito con stesso importo: mai
  assert.equal(isGoogleAiProPaypalDebit({ id: 'g4', date: '2026-12-03', amount: 5.49, name: '', description: descSepa }), false);

  // migrazione una tantum sul movimento gia' salvato
  const st = {
    fixGoogleAiPro20261228: false,
    tx: [
      { id: 'g1', date: '2026-12-03', amount: -5.49, name: '', description: descSepa, category: 'Shopping' },
      { id: 'g2', date: '2026-11-17', amount: -30.32, name: '', description: descSepa, category: 'Shopping' },
    ],
    learned: {},
  };
  const mig = migrateGoogleAiProTempoLibero20261228(st);
  assert.equal(mig.ran, true);
  assert.equal(mig.txFixed, 1);
  assert.equal(st.tx[0].category, 'Tempo libero');
  assert.equal(st.tx[0].catManual, true);
  assert.equal(st.tx[1].category, 'Shopping');
  assert.equal(st.fixGoogleAiPro20261228, true);
  assert.equal(migrateGoogleAiProTempoLibero20261228(st).ran, false);
}
console.log("ok google-ai-pro-02826");

// v0.28.26: «Contanti e servizi bancari» passa a Desideri, routing generico
// degli accrediti per sezione (Desideri -> sales), esclusione giroconto/cambio conto
import { isOwnTransferText } from '../app/js/categorize.js';
import { migrateContantiLabelOverride } from '../app/js/logic.js';
{
  // 1. Etichetta default 'desideri'; override esplicito 'necessita' vince.
  assert.equal(labelForCategory('Contanti e servizi bancari'), 'desideri');
  assert.equal(labelForCategory('Contanti e servizi bancari', { 'Contanti e servizi bancari': 'necessita' }), 'necessita');

  // 2. Accredito generico in 'Contanti e servizi bancari' senza uscite nella categoria -> sales, NON income.
  const noOut = monthLabelTotals([
    { id: 'cd1', date: '2026-12-10', amount: 2000, name: 'Stipendio', category: 'Stipendio' },
    { id: 'cd2', date: '2026-12-12', amount: 100, name: 'Bonifico ricevuto', category: 'Contanti e servizi bancari' },
  ], '2026-12', {}, 10);
  assert.equal(noOut.income, 2000);
  assert.equal(noOut.sales, 100);
  assert.equal(noOut.labels.desideri, 0);

  // 3. Accredito in 'Contanti e servizi bancari' con uscita piu' piccola nella stessa categoria/ciclo:
  // la quota fino all'uscita netta (labels.desideri ridotto), l'eccedenza va in sales.
  const withSmallOut = monthLabelTotals([
    { id: 'cd3', date: '2026-12-10', amount: 2000, name: 'Stipendio', category: 'Stipendio' },
    { id: 'cd4', date: '2026-12-11', amount: -40, name: 'Prelievo ATM', category: 'Contanti e servizi bancari' },
    { id: 'cd5', date: '2026-12-12', amount: -30, name: 'Amazon', category: 'Shopping' },
    { id: 'cd6', date: '2026-12-13', amount: 100, name: 'Bonifico amico', category: 'Contanti e servizi bancari' },
  ], '2026-12', {}, 10);
  assert.equal(withSmallOut.labels.desideri, 30); // 40 nettati a 0, resta solo Shopping 30
  assert.equal(withSmallOut.spent, 30);
  assert.equal(withSmallOut.sales, 60);           // eccedenza 100 - 40 in sales
  assert.equal(withSmallOut.income, 2000);

  // 4. Rimborso in categoria Desideri (Shopping) interamente coperto dalla spesa: netta come oggi, sales invariato.
  const fullCov = monthLabelTotals([
    { id: 'cd7', date: '2026-12-10', amount: 2000, name: 'Stipendio', category: 'Stipendio' },
    { id: 'cd8', date: '2026-12-11', amount: -120, name: 'Negozio', category: 'Shopping' },
    { id: 'cd9', date: '2026-12-12', amount: 30, name: 'Rimborso negozio', category: 'Shopping' },
  ], '2026-12', {}, 10);
  assert.equal(fullCov.labels.desideri, 90);
  assert.equal(fullCov.sales, 0);
  assert.equal(fullCov.income, 2000);

  // 5. Eccedenza di un accredito in categoria Necessita' (Alimentari e supermercati): va in income, non in sales.
  const necExc = monthLabelTotals([
    { id: 'cd10', date: '2026-12-10', amount: 2000, name: 'Stipendio', category: 'Stipendio' },
    { id: 'cd11', date: '2026-12-11', amount: -40, name: 'Conad', category: 'Alimentari e supermercati' },
    { id: 'cd12', date: '2026-12-12', amount: 100, name: 'Rimborso spesa', category: 'Alimentari e supermercati' },
  ], '2026-12', {}, 10);
  assert.equal(necExc.labels.necessita, 0);
  assert.equal(necExc.income, 2060);
  assert.equal(necExc.sales, 0);

  // 6. Vendita Vinted (isSaleText) in Shopping: sales una sola volta, nessun doppio conteggio.
  const vintedOnce = monthLabelTotals([
    { id: 'cd13', date: '2026-12-10', amount: 2000, name: 'Stipendio', category: 'Stipendio' },
    { id: 'cd14', date: '2026-12-12', amount: 45, name: 'MGP Vinted', description: 'MGP Vinted', category: 'Shopping' },
  ], '2026-12', {}, 10);
  assert.equal(vintedOnce.sales, 45);
  assert.equal(vintedOnce.income, 2000);

  // 7. Giroconto e Cambio conto: isExcluded true; esclusi da monthLabelTotals ma contano in accountBalance.
  const txGiro = { id: 'cd15', date: '2026-12-12', amount: -50, name: 'Bonifico', description: 'Giroconto verso conto risparmio', category: 'Contanti e servizi bancari', accountId: 'default' };
  const txCambio = { id: 'cd16', date: '2026-12-13', amount: 725, name: 'Accredito', description: 'Cambio conto da altra banca', category: 'Contanti e servizi bancari', accountId: 'default' };
  assert.equal(isOwnTransferText(txGiro), true);
  assert.equal(isOwnTransferText(txCambio), true);
  assert.equal(isExcluded(txGiro), true);
  assert.equal(isExcluded(txCambio), true);
  const ownTot = monthLabelTotals([
    { id: 'cd17', date: '2026-12-10', amount: 2000, name: 'Stipendio', category: 'Stipendio', accountId: 'default' },
    txCambio,
    txGiro,
  ], '2026-12', {}, 10);
  assert.equal(ownTot.income, 2000);
  assert.equal(ownTot.sales, 0);
  assert.equal(ownTot.labels.necessita, 0);
  assert.equal(ownTot.labels.desideri, 0);
  assert.equal(ownTot.unlabeled, 0);
  assert.equal(accountBalance({ id: 'default', initialBalance: 0 }, [txCambio, txGiro]), 675);

  // 8. migrateContantiLabelOverride: rimuove la chiave solo se 'necessita'; conserva 'desideri', '' e le altre chiavi.
  const ovNec = { 'Contanti e servizi bancari': 'necessita', 'Shopping': 'necessita' };
  const migNec = migrateContantiLabelOverride(ovNec);
  assert.deepEqual(migNec, { 'Shopping': 'necessita' });
  assert.equal(ovNec['Contanti e servizi bancari'], 'necessita'); // pura: non muta l'input
  assert.deepEqual(migrateContantiLabelOverride({ 'Contanti e servizi bancari': 'desideri', 'Casa': 'necessita' }), { 'Contanti e servizi bancari': 'desideri', 'Casa': 'necessita' });
  assert.deepEqual(migrateContantiLabelOverride({ 'Contanti e servizi bancari': '', 'Casa': 'necessita' }), { 'Contanti e servizi bancari': '', 'Casa': 'necessita' });

  // 9. forecastMonthEnd: stipendio 2000 + accredito 'Bonifico ricevuto' +100 in 'Contanti e servizi bancari' -> safeToSpend 700 vs 600.
  const baseFc = [{ id: 'cd18', date: '2026-12-10', amount: 2000, name: 'Stipendio', category: 'Stipendio', accountId: 'default' }];
  const credFc = { id: 'cd19', date: '2026-12-14', amount: 100, name: 'Bonifico ricevuto', description: 'Bonifico ricevuto', category: 'Contanti e servizi bancari', accountId: 'default' };
  const accFc = [{ id: 'default', name: 'Conto', initialBalance: 0 }];
  const fcWithout = forecastMonthEnd(baseFc, [], '2026-12-20', accFc, {}, 10);
  const fcWith = forecastMonthEnd([...baseFc, credFc], [], '2026-12-20', accFc, {}, 10);
  assert.equal(Math.round(fcWithout.safeToSpend * 100), 60000);
  assert.equal(Math.round(fcWith.safeToSpend * 100), 70000);
}
console.log("ok contanti-desideri-02826");

// v0.28.27: ordinamento movimenti intra-giorno dal più recente al più vecchio
import { cmpTxRecentFirst } from '../app/js/logic.js';
{
  // Caso reale 28/12/2026: 6 movimenti in ordine "vecchio prima" (come li mostrava l'app).
  const day28 = [
    { id: '140000073702407641261227234333025705', name: 'Fastweb', amount: -57.08, date: '2026-12-28' },
    { id: '140000073711761930261228100729569061', name: 'Farmacia', amount: -8.30, date: '2026-12-28' },
    { id: '140000073712288672261228104641603145', name: 'Capelli', amount: -18.00, date: '2026-12-28' },
    { id: '140000073712501195261228110128580866', name: 'Bar', amount: -2.50, date: '2026-12-28' },
    { id: '140000073715472947261228120913838877', name: 'Vinted', amount: 37.00, date: '2026-12-28' },
    { id: '140000073717784740261228152804373611', name: 'Amazon', amount: -49.56, date: '2026-12-28' },
  ];
  const sorted = [...day28].sort(cmpTxRecentFirst);
  assert.deepEqual(sorted.map(t => t.amount), [-49.56, 37.00, -2.50, -18.00, -8.30, -57.08]);

  // Anche con movimenti mappati dal sync bancario (id UUID, id bancario in bankId).
  let uSeq = 0;
  const mappedDay28 = day28.map(r => mapBankTx(
    { id: r.id, date: r.date, description: r.name, amount: r.amount },
    { accountId: 'bank', idGen: () => `00000000-0000-4000-8000-00000000000${++uSeq}` },
  ));
  assert.deepEqual([...mappedDay28].sort(cmpTxRecentFirst).map(t => t.amount), [-49.56, 37.00, -2.50, -18.00, -8.30, -57.08]);

  // Giorni diversi: 2026-12-29 con id piccolo precede 2026-12-28 anche con id bancario enorme.
  const newerDay = { id: '1', date: '2026-12-29', amount: -5.00 };
  const olderDay = { id: '999999999999999999999999999999999999', date: '2026-12-28', amount: -10.00 };
  assert.ok(cmpTxRecentFirst(newerDay, olderDay) < 0);
  assert.ok(cmpTxRecentFirst(olderDay, newerDay) > 0);
  assert.deepEqual([olderDay, newerDay].sort(cmpTxRecentFirst).map(t => t.date), ['2026-12-29', '2026-12-28']);

  // Id manuali (UUID) stessa data: 0 in entrambe le direzioni (ordine stabile preservato).
  const m1 = { id: '550e8400-e29b-41d4-a716-446655440000', date: '2026-12-28', amount: -12.00 };
  const m2 = { id: '6ba7b810-9dad-11d1-80b4-00c04fd430c8', date: '2026-12-28', amount: -24.00 };
  assert.equal(cmpTxRecentFirst(m1, m2), 0);
  assert.equal(cmpTxRecentFirst(m2, m1), 0);
  assert.deepEqual([m1, m2].sort(cmpTxRecentFirst).map(t => t.id), [m1.id, m2.id]);
  assert.deepEqual([m2, m1].sort(cmpTxRecentFirst).map(t => t.id), [m2.id, m1.id]);

  // Confronto misto (UUID vs id numerico / bankId numerico) a parità di data: 0 in entrambe le direzioni.
  assert.equal(cmpTxRecentFirst(m1, day28[0]), 0);
  assert.equal(cmpTxRecentFirst(day28[0], m1), 0);
  assert.equal(cmpTxRecentFirst(m1, mappedDay28[0]), 0);
  assert.equal(cmpTxRecentFirst(mappedDay28[0], m1), 0);

  // Stesso id numerico e stessa data: 0.
  assert.equal(cmpTxRecentFirst(day28[0], { ...day28[0] }), 0);
}
console.log("ok sort-recent-first-02827");

// v0.28.28 + v0.28.29: barra unica titolo/conto/mese in topChips(title), logo libero in acctCard() e CSS .topbar / .herologo
{
  const appSrc = readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
  const cssSrc = readFileSync(new URL('../app/style.css', import.meta.url), 'utf8');
  const swSrc = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
  const mTop = appSrc.match(/const topChips = \(title = ''\) => \{[\s\S]*?\n\};/);
  assert.ok(mTop, 'topChips(title) presente in app.js');
  const topFn = mTop[0];
  assert.ok(topFn.includes('<div class="topbar">'));
  assert.ok(topFn.includes('<span class="tb-title">${esc(title)}</span>'));
  assert.ok(topFn.includes('<button class="tb-acc" data-pickacc="1">'));
  assert.ok(topFn.includes("icon('wallet', 16)"));
  assert.ok(topFn.includes('<span class="tb-caret">▾</span>'));
  assert.ok(topFn.includes('<span class="tb-month">'));
  assert.ok(topFn.includes('<button class="tb-nav" data-m="-1" aria-label="Mese precedente">‹</button>'));
  assert.ok(topFn.includes('<button class="tb-mname" data-pickmonth="1">${monthLabel(S.month)}</button>'));
  assert.ok(topFn.includes('<button class="tb-nav" data-m="1" aria-label="Mese successivo">›</button>'));
  assert.ok(!topFn.includes("icon('plan'"));
  assert.ok(!appSrc.includes('class="chips"'));
  assert.ok(!appSrc.includes('class="mnav"'));
  assert.ok(appSrc.includes("topChips('Dashboard')"));
  assert.ok(appSrc.includes("topChips('Panoramica')"));
  assert.ok(appSrc.includes("topChips('Pianificazione')"));
  assert.ok(!appSrc.includes("brandHead('Dashboard')"));
  assert.ok(!appSrc.includes("brandHead('Panoramica')"));
  assert.ok(!appSrc.includes("brandHead('Pianificazione')"));
  assert.ok(appSrc.includes('const brandHead ='), 'brandHead resta definito');
  assert.ok(appSrc.includes("brandHead('Account')"), 'Account mantiene brandHead');
  const mAcct = appSrc.match(/const acctCard = \(\) => \{[\s\S]*?\n\};/);
  assert.ok(mAcct, 'acctCard presente in app.js');
  assert.ok(mAcct[0].includes('<span class="herologo" aria-hidden="true"><img src="icons/purrse-mascot.webp" alt="">purrse</span>'));
  assert.ok(!mAcct[0].includes('bico'), 'nessun cerchio .bico in acctCard');
  assert.ok(cssSrc.includes('.topbar{') && cssSrc.includes('.tb-title{') && cssSrc.includes('.tb-acc{') && cssSrc.includes('.tb-caret{') && cssSrc.includes('.tb-month{') && cssSrc.includes('.tb-nav{') && cssSrc.includes('.tb-mname{'));
  assert.ok(cssSrc.includes('.acctcard .herologo{') && cssSrc.includes('pointer-events:none'));
  assert.ok(!cssSrc.includes('.chips{') && !cssSrc.includes('.mnav{'));
  assert.ok(cssSrc.includes('.chip.nav{'), '.chip.nav preservata per calhead');
  assert.match(swSrc, /const V = 'v\d+'/);
}
console.log("ok topbar-header-02829");
