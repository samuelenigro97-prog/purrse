// Lettore XLSX minimale (solo prima scheda, solo valori): zip + DecompressionStream, nessuna dipendenza.
const dec = new TextDecoder();

async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let e = u8.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('File XLSX non valido');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  const files = {};
  for (let i = 0; i < n; i++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + el + cl;
    if (!/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(name)) continue;
    const ds = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    const raw = u8.subarray(ds, ds + csize);
    files[name] = method === 0 ? dec.decode(raw)
      : dec.decode(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  return files;
}

const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const colIdx = ref => [...ref.replace(/\d+/g, '')].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

export async function xlsxToRows(buf) {
  const f = await unzip(buf);
  const sheetKey = Object.keys(f).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0])[0];
  const sheet = sheetKey && f[sheetKey];
  if (!sheet) throw new Error('Foglio non trovato');
  const ss = [...(f['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => unesc([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')));
  const rows = [];
  for (const r of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /r="([A-Z]+\d+)"/.exec(c[1])[1], t = /t="(\w+)"/.exec(c[1])?.[1], body = c[2] || '';
      const val = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      row[colIdx(ref)] = t === 's' ? ss[+val] : t === 'inlineStr' ? unesc([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')) : val !== undefined ? unesc(val) : '';
    }
    rows.push(Array.from(row, x => x ?? ''));
  }
  return rows;
}
