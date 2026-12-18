import { parseAmount, parseDate } from './parse.js';

// Import PDF lato client (pdf.js vendorizzato in js/vendor/): estrae le righe
// di testo dall'estratto conto e le interpreta come movimenti.

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// Righe da saltare: intestazioni/pie di pagina e righe di saldo del PDF.
const SKIP = /^(pagina|estratto conto|saldo (iniziale|finale|contabile)|totale (movimenti|generale)|iban|intestatario|www\.|bbva)/i;
const HEADER_ROW = /^data\b.*(descrizione|importo)|^descrizione\b.*importo/i;
// Importo in formato italiano (1.234,56 / -44,02) o con punto decimale (44.02).
const AMT_RE = /-?\d{1,3}(?:\.\d{3})+,\d{2}|-?\d+,\d{2}|-?\d+\.\d{2}/g;

// items di pdf.js ({str, x, y}) -> righe di testo in ordine di lettura.
export function linesFromItems(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  let cur = null, curY = null;
  for (const it of sorted) {
    if (curY === null || Math.abs(it.y - curY) > 2.5) { cur = []; lines.push(cur); curY = it.y; }
    cur.push(it);
  }
  return lines.map(l => clean(l.sort((a, b) => a.x - b.x).map(i => i.str).join(' '))).filter(Boolean);
}

// Righe di testo -> movimenti. Formato atteso per riga:
// [Data] [Data valuta] Descrizione ... Importo [Saldo]
export function parsePdfLines(lines) {
  const res = [];
  for (const raw of lines) {
    const line = clean(raw);
    if (!line || SKIP.test(line) || HEADER_ROW.test(line)) continue;
    const dm = line.match(/^(\d{1,2}\/\d{1,2}\/\d{2,4})\s+(?:(\d{1,2}\/\d{1,2}\/\d{2,4})\s+)?(.*)$/);
    if (!dm) {
      // Riga senza data: possibile continuazione della descrizione precedente.
      if (res.length && line.length < 120 && !/-?\d[\d.]*,\d{2}/.test(line)) {
        const last = res[res.length - 1];
        last.description = clean(last.description + ' ' + line);
        last.name = last.description;
      }
      continue;
    }
    const date = parseDate(dm[1]);
    if (!date) continue;
    const rest = dm[3];
    if (SKIP.test(rest)) continue;
    const amounts = [...rest.matchAll(AMT_RE)];
    if (!amounts.length) continue;
    let amt = amounts[amounts.length - 1];
    // Se la riga finisce con due importi attaccati, l'ultimo e' il saldo progressivo.
    if (amounts.length >= 2) {
      const prev = amounts[amounts.length - 2];
      const between = rest.slice(prev.index + prev[0].length, amt.index).trim();
      const after = rest.slice(amt.index + amt[0].length).replace(/€|EUR/gi, '').trim();
      if (!between && !after) amt = prev;
    }
    const amount = parseAmount(amt[0]);
    const description = clean(rest.slice(0, amt.index).replace(/€|EUR\s*$/gi, ''));
    if (isNaN(amount) || !description) continue;
    res.push({ date, amount, description, name: description });
  }
  return res;
}

export function parsePdfText(text) {
  return parsePdfLines(text.split(/\r?\n/));
}

export async function parsePDF(buf) {
  const pdfjs = await import('./vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items.filter(i => i.str && i.str.trim())
      .map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5] }));
    lines.push(...linesFromItems(items));
  }
  const res = parsePdfLines(lines);
  if (!res.length) throw new Error('Nessun movimento riconosciuto nel PDF');
  return res;
}
