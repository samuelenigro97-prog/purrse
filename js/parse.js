import { xlsxToRows } from './xlsx.js';

// Parsing di CSV, XLSX, OFX, HTML e PDF in movimenti { date: 'YYYY-MM-DD', amount: number, description: string }
export function parseAmount(s) {
  s = String(s ?? '').replace(/[€\s]/g, '');
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); } // (1.234,56) = negativo
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); } // 44,02- = negativo
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return neg ? -Math.abs(n) : n;
}

export function parseDate(s) {
  s = String(s ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  // Data seriale Excel (giorni dal 30/12/1899): alcuni export la salvano come numero
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = parseFloat(s);
    if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000).toISOString().slice(0, 10);
  }
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = s.match(/^(\d{4})(\d{2})(\d{2})/); // OFX
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function splitLine(line, d) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === d && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(x => x.trim());
}

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// Normalizza un'intestazione: minuscole, senza accenti, solo parole separate da spazi.
const normHeader = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Alias colonne (intestazioni normalizzate). La data ha una priorita': vince "data valuta".
const DATE_ALIASES = ['data valuta', 'data operazione', 'data contabile', 'data movimento', 'data', 'date'];
const AMOUNT_ALIASES = ['importo', 'amount', 'valore', 'importo movimento'];
const IN_ALIASES = ['avere', 'accrediti', 'accredito', 'entrate', 'entrata', 'credito', 'credit'];
const OUT_ALIASES = ['dare', 'addebiti', 'addebito', 'uscite', 'uscita', 'debito', 'debit'];
const DESC_ALIASES = ['descrizione', 'causale', 'movimento', 'parola chiave', 'dettagli', 'osservazioni', 'beneficiario', 'esercente', 'nominativo', 'memo', 'details', 'description'];

const matchAlias = (h, aliases) => aliases.some(a => h === a || h.startsWith(a + ' '));
const findCol = (hs, aliases) => hs.findIndex(h => matchAlias(h, aliases));

// Punteggio di una riga come candidata intestazione: servono data + importo (o dare/avere).
function headerInfo(cells) {
  const hs = cells.map(normHeader);
  let iDate = -1;
  for (const a of DATE_ALIASES) { const i = hs.findIndex(h => h === a || h.startsWith(a + ' ')); if (i >= 0) { iDate = i; break; } }
  const iAmt = findCol(hs, AMOUNT_ALIASES), iIn = findCol(hs, IN_ALIASES), iOut = findCol(hs, OUT_ALIASES);
  const iDescs = hs.map((h, i) => matchAlias(h, DESC_ALIASES) ? i : -1).filter(i => i >= 0);
  const score = (iDate >= 0 ? 3 : 0) + (iAmt >= 0 || iIn >= 0 || iOut >= 0 ? 3 : 0) + Math.min(iDescs.length, 2);
  return { score, iDate, iAmt, iIn, iOut, iDescs };
}

// rows: array di array di celle (stringhe). Salta le righe di preambolo e riconosce la testata.
export function parseRows(rows) {
  let hi = -1, info = null;
  for (let i = 0; i < Math.min(rows.length, 50); i++) {
    const inf = headerInfo(rows[i]);
    if (inf.score >= 6 && inf.iDate >= 0 && (!info || inf.score > info.score)) { hi = i; info = inf; if (inf.score >= 8) break; }
  }
  if (hi < 0) throw new Error('Colonne data/importo non riconosciute');
  const { iDate, iAmt, iIn, iOut, iDescs } = info;
  const res = [];
  for (const c of rows.slice(hi + 1)) {
    const date = parseDate(c[iDate]);
    const amount = iAmt >= 0 ? parseAmount(c[iAmt]) : (parseAmount(c[iIn]) || 0) - Math.abs(parseAmount(c[iOut]) || 0);
    if (!date || isNaN(amount)) continue;
    const cells = (iDescs.length ? iDescs.map(i => c[i]) : c.filter((_, i) => i !== iDate && i !== iAmt)).map(x => String(x ?? ''));
    const description = clean(cells.filter(Boolean).join(' '));
    // Nome breve: nell'export BBVA l'esercente è separato dalla città da spazi multipli
    const first = clean(cells[0].split(/\s{2,}/)[0]), second = clean(cells[1] || '');
    const name = second && !/^(pagamento con carta|altro|addebito n)/i.test(second) ? second : first;
    res.push({ date, amount, description, name: name || description });
  }
  return res;
}

export function parseCSV(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  let d = ';', best = 5;
  for (let i = 0; i < Math.min(lines.length, 50); i++)
    for (const cand of [';', '\t', ',']) {
      const sc = headerInfo(splitLine(lines[i], cand)).score;
      if (sc > best) { best = sc; d = cand; }
    }
  return parseRows(lines.map(l => splitLine(l, d)));
}

const unescHtml = s => s.replace(/&nbsp;/gi, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// Molti ".xls" scaricati dalle banche sono in realta' tabelle HTML.
export function parseHTMLTable(text) {
  const rows = [];
  for (const tr of text.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map(m => clean(unescHtml(m[1].replace(/<[^>]+>/g, ' '))));
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) throw new Error('Tabella non trovata nel file');
  return parseRows(rows);
}

export function parseOFX(text) {
  const res = [];
  for (const b of text.split(/<STMTTRN>/i).slice(1)) {
    const g = t => (b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i')) || [])[1]?.trim();
    const date = parseDate(g('DTPOSTED')), amount = parseAmount(g('TRNAMT'));
    if (!date || isNaN(amount)) continue;
    res.push({ date, amount, description: [g('NAME'), g('MEMO')].filter(Boolean).join(' ') });
  }
  return res;
}

// Riconosce il formato dal CONTENUTO, non dall'estensione: l'app BBVA scarica
// file chiamati ".excel" che in realta' sono XLSX (zip).
export async function parseFile(file) {
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);
  const isZip = u8[0] === 0x50 && u8[1] === 0x4B; // PK..
  const isPDF = u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46; // %PDF
  const isOLE = u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0; // vecchio .xls binario
  if (isPDF || /\.pdf$/i.test(file.name)) {
    const { parsePDF } = await import('./pdf.js');
    return parsePDF(buf);
  }
  if (isZip || /\.xlsx$/i.test(file.name)) return parseRows((await xlsxToRows(buf)).map(r => r.map(String)));
  const text = new TextDecoder().decode(buf);
  if (/<OFX>/i.test(text) || /\.(ofx|qfx)$/i.test(file.name)) return parseOFX(text);
  if (/<table[\s>]/i.test(text) || /<html[\s>]/i.test(text)) return parseHTMLTable(text);
  if (isOLE) throw new Error('File .xls in formato binario non supportato: esporta come .xlsx, CSV o PDF');
  return parseCSV(text);
}
