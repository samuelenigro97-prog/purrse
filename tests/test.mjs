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
assert.equal(categorize(r[0]), 'Spesa');
assert.equal(categorize(r[1]), 'Stipendio');
assert.equal(categorize({ description: 'XYZ SRL ROMA', amount: -5 }, { [merchantKey('XYZ SRL ROMA')]: 'Svago' }), 'Svago');
console.log('ok');
import { parseRows } from '../app/js/parse.js';
const b = parseRows([['Data valuta','Data','Parola chiave','Movimento','Importo','Valuta'],['11/12/2026','14/12/2026','Lidl   milano','Pagamento con carta','-44.02','EUR']]);
assert.deepEqual(b, [{ date: '2026-12-11', amount: -44.02, description: 'Lidl milano Pagamento con carta', name: 'Lidl' }]);
assert.equal(categorize(b[0]), 'Spesa');
console.log('ok rows');
import { periodOf, shiftMonth, filterTx, splitTx, budgetStatus, trendSeries, compareMonths, leftAfterFixed, toCSV, parseTags } from '../app/js/logic.js';
assert.equal(periodOf('2026-03-05', 1), '2026-03');
assert.equal(periodOf('2026-03-05', 27), '2026-02');
assert.equal(periodOf('2026-03-27', 27), '2026-03');
assert.equal(periodOf('2026-01-05', 27), '2025-12');
assert.equal(shiftMonth('2026-01', -1), '2025-12');
const T = [
  { date: '2026-03-02', amount: -20, description: 'CONAD', name: 'Conad', category: 'Spesa', tags: ['casa'] },
  { date: '2026-03-03', amount: 1500, description: 'STIPENDIO', name: 'Stipendio', category: 'Stipendio' },
  { date: '2026-03-04', amount: -200, description: 'GIROCONTO', name: 'Giroconto', category: 'Bonifici', type: 'transfer' },
  { date: '2026-02-02', amount: -20, description: 'CONAD', name: 'Conad', category: 'Spesa' },
];
assert.equal(filterTx(T, {}).length, 4);
assert.equal(filterTx(T, { type: 'expense' }).length, 2);
assert.equal(filterTx(T, { type: 'transfer' }).length, 1);
assert.equal(filterTx(T, { category: 'Spesa', tag: 'casa' }).length, 1);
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
const cmp = compareMonths({ earned: 1500, spent: 40, byCat: { Spesa: 40 } }, { earned: 1000, spent: 20, byCat: { Spesa: 20 } });
assert.equal(cmp.spentDeltaPct, 100);
assert.deepEqual(cmp.topIncrease, { category: 'Spesa', delta: 20 });
assert.equal(leftAfterFixed(1500, 900, 200), 400);
assert.deepEqual(parseTags(' Viaggio, casa ,viaggio '), ['viaggio', 'casa']);
assert.ok(toCSV(T).includes('02/03/2026'));
console.log('ok logic');
// Categorizzazione intelligente: merchantKey pulito, regole utente e nuove regole italiane
assert.equal(merchantKey('PAGAMENTO POS CONAD'), 'conad');
assert.equal(merchantKey('Sumup *pizzeria sole Pagamento con carta'), 'pizzeria sole');
assert.equal(merchantKey({ name: 'Apple one', description: 'Bonifico ricevuto Apple one' }), 'apple one');
assert.equal(categorize({ name: 'Bar centrale s.p.a.', description: 'Bar centrale s.p.a. Pagamento con carta', amount: -1 }), 'Ristoranti');
assert.equal(categorize({ name: 'Apple one', description: 'Bonifico ricevuto Apple one', amount: 13 }), 'Abbonamenti');
assert.equal(categorize({ name: 'Forno antico srls', description: 'Forno antico srls', amount: -15 }, {}, [{ pattern: 'forno antico', category: 'Ristoranti' }]), 'Ristoranti');
assert.equal(categorize({ name: 'A.due srl', description: 'A.due srl Pagamento con carta', amount: -40 }, { 'due': 'Shopping' }), 'Shopping');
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
assert.equal(formatListAmount(1416), '1.416,00€');
const nt = normalizeTx({ id: 'x1', amount: -15, date: '2026-12-11' });
assert.deepEqual([nt.currency, nt.note, nt.starred, nt.excludeFromStats, nt.seen, nt.isRecurring], ['EUR', '', false, false, true, false]);
const dList = [
  { id: '1', date: '2026-12-11', amount: -30, name: 'Cena', note: 'con amici', starred: true, seen: false },
  { id: '2', date: '2026-12-11', amount: 10, name: 'Rimborso', isRecurring: true },
  { id: '3', date: '2026-12-11', amount: -200, name: 'Spesa rimborsabile', excludeFromStats: true, accountId: 'bank' },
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
assert.equal(filterTx(dList, { q: 'amici' }).length, 1);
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
assert.equal(m1.added[0].category, 'Spesa');
assert.equal(m1.added[1].category, 'Stipendio');
assert.equal(m1.added[0].seen, false);

const m2 = mergeBankTransactions(m1.tx, [{ id: 'tx_1', date: '2026-12-10', description: 'Conad', amount: -19.5 }], { accountId: 'bank' });
assert.equal(m2.added.length, 0);
assert.equal(m2.tx.length, 3);

const bankEns = ensureBankAccount([{ id: 'default', name: 'Conto principale', type: 'bank', initialBalance: 0 }]);
assert.equal(bankEns.changed, true);
assert.equal(bankEns.account.name, 'Conto bancario');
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
  [{ id: 'x1', bankId: 'b1', date: '2026-12-10', amount: -20, name: 'PAGO CON TARJETA EN SUPERMERCADOS // PAGO CON TARJETA // LIDL 4553 MILANO IT LIDL 4553', description: 'PAGO CON TARJETA EN SUPERMERCADOS // PAGO CON TARJETA // LIDL 4553 MILANO IT LIDL 4553', category: 'Spesa', accountId: 'bank' }],
  [{ id: 'b1', date: '2026-12-10', description: 'PAGO CON TARJETA EN SUPERMERCADOS // PAGO CON TARJETA // LIDL 4553 MILANO IT LIDL 4553', amount: -20 }],
  { accountId: 'bank' });
assert.equal(mRaw.tx[0].name, 'Lidl 4553');
assert.equal(mRaw.added.length, 0);
console.log('ok bank-names');


// PR 3: etichette categorie, totali per etichetta, obiettivi %, budget entità, stato ricorrenti
import { labelForCategory, CATEGORY_LABELS } from '../app/js/categorize.js';
import { monthLabelTotals, splitTargets, budgetSpent, recurringStatus } from '../app/js/logic.js';
assert.equal(CATEGORY_LABELS['Bollette'], 'obblighi');
assert.equal(CATEGORY_LABELS['Cura persona'], 'desideri');
assert.equal(labelForCategory('Spesa'), 'necessita');
assert.equal(labelForCategory('Shopping'), 'desideri');
assert.equal(labelForCategory('Bonifici'), null);
assert.equal(labelForCategory('Stipendio'), null);
assert.equal(labelForCategory('Spesa', { Spesa: 'desideri' }), 'desideri');
assert.equal(labelForCategory('Spesa', { Spesa: '' }), null);
const LT = [
  { date: '2026-03-02', amount: 2000, name: 'Stipendio', category: 'Stipendio' },
  { date: '2026-03-03', amount: -100, name: 'Enel', category: 'Bollette' },
  { date: '2026-03-04', amount: -50, name: 'Conad', category: 'Spesa' },
  { date: '2026-03-05', amount: -30, name: 'Netflix', category: 'Abbonamenti' },
  { date: '2026-03-06', amount: -70, name: 'Bonifico amico', category: 'Bonifici' },
  { date: '2026-03-07', amount: -999, name: 'Giroconto', category: 'Bonifici', type: 'transfer' },
  { date: '2026-02-07', amount: -40, name: 'Conad', category: 'Spesa' },
];
const lt = monthLabelTotals(LT, '2026-03');
assert.deepEqual(lt.labels, { obblighi: 100, necessita: 50, desideri: 30 });
assert.equal(lt.unlabeled, 70);
assert.equal(lt.income, 2000);
assert.equal(lt.spent, 250);
assert.equal(lt.saved, 1750);
assert.deepEqual(splitTargets(2000, { save: 20, fixed: 50, fun: 30 }), { save: 400, fixed: 1000, fun: 600 });
assert.deepEqual(splitTargets(1000), { save: 200, fixed: 500, fun: 300 });
const budEnt = { id: 'b1', nome: 'Casa', categorie: ['Bollette', 'Casa'], limit: 300, alert: 80 };
assert.equal(budgetSpent(budEnt, LT, '2026-03'), 100);
assert.equal(budgetSpent(budEnt, LT, '2026-02'), 0);
const recN = { id: 'r1', nome: 'Netflix', categoria: 'Abbonamenti', amount: -15.99, giorno: 9, accountId: 'default', attiva: true };
const stP = recurringStatus(recN, [{ date: '2026-03-09', amount: -15.49, name: 'Netflix', category: 'Abbonamenti' }], '2026-03');
assert.equal(stP.paid, true);
assert.equal(stP.expectedDate, '2026-03-09');
assert.equal(recurringStatus(recN, LT, '2026-03').paid, false); // in LT Netflix è -30: fuori tolleranza ±1
assert.equal(recurringStatus({ ...recN, giorno: 31 }, [], '2026-02').expectedDate, '2026-02-28');
assert.equal(recurringStatus({ ...recN, attiva: false }, [{ date: '2026-03-09', amount: -15.99, name: 'Netflix', category: 'Abbonamenti' }], '2026-03').paid, false);
console.log('ok pr3');
