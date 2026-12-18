// Classificazione automatica tramite Gemini API (opzionale, client-side, API key salvata solo in locale)
// Invia solo nomi esercente unici (senza IBAN, date o saldi) e il segno dell'importo.

const MODEL = 'gemini-3.5-flash-lite';

export async function classifyWithGemini(items, categories, apiKey) {
  if (!apiKey?.trim()) throw new Error('Inserisci prima una Gemini API Key.');
  if (!items.length) return {};

  const catList = categories.filter(c => c !== 'Altro');
  const prompt = [
    'Sei un assistente di finanza personale italiano. Classifica ogni esercente/movimento bancario nella categoria più adatta.',
    `Categorie consentite (usa ESATTAMENTE uno di questi nomi, oppure "Altro" solo se davvero impossibile da dedurre): ${catList.join(', ')}, Altro.`,
    'Rispondi SOLO con un oggetto JSON valido che mappa ogni "key" alla categoria scelta, es: {"chiave": "Categoria"}.',
    'Movimenti da classificare:',
    JSON.stringify(items.map(x => ({ key: x.key, nome: x.name, tipo: x.amount > 0 ? 'entrata' : 'uscita' }))),
  ].join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Errore Gemini (${res.status}): ${errText.slice(0, 140) || res.statusText}`);
  }

  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Risposta AI non valida (JSON non leggibile).');
  }

  const allowed = new Set([...catList, 'Altro']);
  const out = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v === 'string' && allowed.has(v) && v !== 'Altro') out[k] = v;
  }
  return out;
}
