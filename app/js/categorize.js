// Categorie (v0.25): set di 14 categorie con colori pastello dedicati —
// cerchio colorato con glifo semplice. Il glifo diventa blu notte
// automatico sui fondi chiari (vedi icons.js).
// colore, icona (vedi icons.js), gruppo per la sezione "Ricorrenti", sottotitolo mostrato sotto il movimento
// v0.28.7: revisione completa delle icone contro gli screenshot
// dell'app originale Bilance (21/12 01:22): dove l'originale
// e' visibile, glifo e colore del riquadro sono i suoi (Fitness =
// bicicletta Bilance, non il manubrio della v0.28.3).
export const CATEGORIES = {
  'Stipendio':                { color: '#e8890c', icon: 'briefcase', group: 'Entrate', sub: 'Stipendio e redditi' },
  'Altre entrate':            { color: '#9c3ec4', icon: 'candles', group: 'Entrate', sub: 'Interessi, cashback, bonus' },
  'Alimentari e supermercati': { color: '#57b52e', icon: 'cartb', group: 'Altro', sub: 'Supermercato e alimentari' },
  'Ristoranti e bar':         { color: '#3fa34d', icon: 'forkcup', group: 'Altro', sub: 'Mangiare fuori, delivery' },
  'Shopping':                 { color: '#8ec9ee', icon: 'bag', group: 'Altro', sub: 'Acquisti, abbigliamento' },
  'Regali':                   { color: '#d291bc', icon: 'gift', group: 'Altro', sub: 'Regali e doni' },
  'Tempo libero':             { color: '#1aa6e4', icon: 'cheer', group: 'Tempo libero', sub: 'Svago, cultura, abbonamenti' },
  'Casa':                     { color: '#8fae12', icon: 'home', group: 'Bollette e utenze', sub: 'Affitto, mutuo, casa' },
  'Bollette e utenze':        { color: '#9db31a', icon: 'bulb', group: 'Bollette e utenze', sub: 'Luce, gas, telefono' },
  'Trasporti':                { color: '#7183c6', icon: 'buscar', group: 'Trasporti', sub: 'Carburante, mezzi' },
  'Salute e benessere':       { color: '#f5821f', icon: 'figure', group: 'Altro', sub: 'Farmacia, salute, cura di sé' },
  'Fitness':                  { color: '#f07f13', icon: 'bike', group: 'Altro', sub: 'Palestra, sport, attrezzatura' },
  'Viaggi':                   { color: '#4fb0c6', icon: 'plane', group: 'Altro', sub: 'Voli, hotel, vacanze' },
  'Educazione e formazione':  { color: '#f2705c', icon: 'school', group: 'Altro', sub: 'Scuola, università, corsi' },
  'Contanti e servizi bancari': { color: '#2690d1', icon: 'bankb', group: 'Altro', sub: 'Prelievi, bonifici, banca' },
  'Altro':                    { color: '#b0b7c3', icon: 'dots', group: 'Altro', sub: 'Non categorizzato' },
};

// Migrazione v0.25: vecchie categorie -> categorie attuali. Le
// categorie invariate (Stipendio, Casa, Trasporti, Shopping, Altro)
// non compaiono: restano com'erano.
// 'Regali' NON è rimappata: dalla v0.28.1 è di nuovo una categoria
// vera del catalogo (picker + etichetta Necessità), quindi i vecchi
// movimenti Regali restano Regali e non finiscono in Altro.
export const CATEGORY_MIGRATION_V25 = {
  'Bonus e interessi': 'Altre entrate',
  'Bollette': 'Bollette e utenze',
  'Spesa': 'Alimentari e supermercati',
  'Ristoranti': 'Ristoranti e bar',
  'Abbonamenti': 'Tempo libero',
  'Svago': 'Tempo libero',
  'Salute': 'Salute e benessere',
  'Cura persona': 'Salute e benessere',
  'Contanti': 'Contanti e servizi bancari',
  'Bonifici': 'Contanti e servizi bancari',
};

export const migrateCategoryName = name => CATEGORY_MIGRATION_V25[name] || name;

// Keyword sportive (v0.28.5): erano nella regola Tempo libero, ora
// hanno la loro categoria Fitness (etichetta Desideri). Solo le
// keyword già esistenti, nessuna aggiunta.
const FITNESS_RE = /palestra|gym|virgin active|mcfit|fitactive|piscina|padel|calcetto/;

const RULES = [
  ['Stipendio', /stipendio|emolument|salary|payroll|busta paga|tredicesima|quattordicesima|nomina|nómina/],
  ['Altre entrate', /interessi|cashback|bonus|promozione commerciale|rimborso fiscale|dividendo|bonificación|promoción|comisiones|liquidación|liquidacion/],
  ['Salute e benessere', /capelli|parrucch|barber|estetic|nails|beauty|profumeria|sephora|douglas|kiko|acqua\s*&\s*sapone|tigota/],
  ['Tempo libero', /netflix|spotify|disney|prime video|amazon prime|apple\.com\/bill|apple\s*one|icloud|youtube|dazn|now tv|sky |google one|chatgpt|openai|claude|anthropic|cursor|github|cloudflare|torbox|microsoft\s*365|adobe|playstation plus|xbox|nintendo online|timvision|chili/],
  ['Alimentari e supermercati', /conad|coop|esselunga|carrefour|lidl|eurospin|md\b|pam\b|aldi|penny|despar|interspar|eurospar|iper|supermerc|famila|tigros|il gigante|bennet|crai|sigma|deco|decò|ard discount|todis|naturasi|alimentari|macelleria|panificio|fruttivendolo|pescheria|salumeria|forno\b/],
  ['Ristoranti e bar', /ristorant|pizzeria|trattoria|osteria|bar\b|tabacchi|distributori automatic|pizza|bruschetta|gusto|mood|caffe|caffè|cafe|pasticceria|gelateria|paninoteca|pub\b|birreria|enoteca|mcdonald|burger|kfc|poke|kebab|sushi|deliveroo|glovo|just eat|uber eats|starbucks|autogrill|roadhouse|old wild west/],
  ['Viaggi', /booking\.com|airbnb|hotel|b&b|agriturismo|ryanair|easyjet|ita airways|wizz|vueling|volotea|lufthansa|airbnb|expedia|lastminute|volagratis|skyscanner|hostel|resort|villaggio turistico/],
  ['Trasporti', /trenitalia|italo|atm\b|atac|anm\b|gtt\b|uber\b|taxi|freenow|telepass|unipolmove|autostrad|eni\b|q8|ip\b|tamoil|esso|shell|totalerg|petroli|benzin|carburant|distributore|flixbus|parcheggio|easypark|mycicero|officina|gommista|autolavaggio|bollo auto|assicurazione auto/],
  ['Bollette e utenze', /enel|eni plenitude|edison|a2a|hera|iren|acea|sorgenia|illumia|wekiwi|e\.on|tim\b|vodafone|wind|windtre|iliad|fastweb|ho\.\s*mobile|very mobile|kena|poste mobile|sky wifi|aruba|bolletta|luce|gas\b|tari\b|acqua\b/],
  ['Casa', /affitto|condomin|mutuo|ikea|leroy\s*merlin|brico|obi\b|tecno|ferramenta|canone locazione|arredamento|mondo convenienza|maison du monde|kasanova/],
  ['Salute e benessere', /farmacia|parafarmacia|medic|clinica|ospedale|dentist|odontoiatr|ottic|salmoiraghi|asl\b|analisi|laboratorio|fisioterap|psicolog|oculist|ticket sanitario/],
  ['Educazione e formazione', /universit|tasse universitarie|scuola|udemy|coursera|skillshare|masterclass|corso di formazione|formazione professionale/],
  ['Shopping', /gift\s*card|giftcard|buono\s+regalo/],
  ['Shopping', /amazon|amzn|klarna|whop|zalando|zara|h&m|bershka|pull&bear|stradivarius|ovs\b|primark|uniqlo|nike|adidas|decathlon|mediaworld|euronics|trony|expert\b|shein|temu|aliexpress|ebay|vinted|subito|apple store|feltrinelli|mondadori|paypal/],
  ['Fitness', FITNESS_RE],
  ['Tempo libero', /cinema|uci\b|the space|teatro|ticketone|vivaticket|dice\b|steam|playstation|nintendo|xbox|museo|concert/],
  ['Contanti e servizi bancari', /prelievo|bancomat|atm prel|cash|bonifico|sepa|giroconto|transferencia|bon\.|revolut|satispay|wise|n26|postepay|commissione|canone conto|imposta di bollo|spese conto/],
];

// Prefissi e parole di rumore bancario da ignorare nella chiave esercente
const NOISE = new Set([
  'pagamento', 'carta', 'pos', 'addebito', 'accredito', 'bonifico', 'ricevuto',
  'eseguito', 'disposto', 'sepa', 'ist', 'istantaneo', 'sumup', 'izettle', 'zettle',
  'nexi', 'paypal', 'klarna', 'europe', 'sarl', 'cie', 'sca', 'srl', 'srls', 'snc',
  'spa', 'sas', 'di', 'dei', 'del', 'della', 'dello', 'delle', 'degli', 'con', 'per',
  'altro', 'italia', 'italy', 'luxembourg', 'paris', 'cork', 'dublin', 'london',
  'piva', 'iva', 'codice', 'numero', 'rif',
]);

function normalizeText(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/p\.?\s*iva/gi, ' ')
    .replace(/n[°º]\s*\d+/gi, ' ')
    .replace(/[^a-zà-ú0-9 ]/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Chiave stabile per "imparare" dalle correzioni: pulisce il rumore bancario e prende fino a 3 parole significative
export function merchantKey(input) {
  const raw = typeof input === 'string'
    ? input
    : (input?.name || input?.description || '');
  const words = normalizeText(raw)
    .split(/\s+/)
    .filter(w => w.length > 2 && !NOISE.has(w));
  if (words.length) return words.slice(0, 3).join(' ');
  // Fallback se tutte le parole erano rumore (es. "Bonifico ricevuto")
  return normalizeText(raw).split(/\s+/).filter(w => w.length > 2).slice(0, 2).join(' ');
}

// Causali/descrizioni da stipendio: pensione esclusa, sono i termini
// con cui le banche (IT/ES) descrivono l'accredito dello stipendio.
const SALARY_TEXT_RE = /stipendio|emolument|salary|payroll|busta paga|nomina|nómina|tredicesima|quattordicesima/;

// Accredito da stipendio? (importo positivo + causale da stipendio).
// Usato dalla regola dura qui sotto e da logic.js per proteggere gli
// accrediti stipendio dalle regole apprese.
export const isSalaryText = t => (Number(t?.amount) || 0) > 0
  && SALARY_TEXT_RE.test(`${t?.name || ''} ${t?.description || ''}`.toLowerCase());

// Movimento sportivo secondo le keyword Fitness qui sopra. Usato da
// logic.js per spostare in Fitness i movimenti già salvati in Tempo
// libero (solo non manuali, mai trasferimenti).
export const isFitnessText = t => FITNESS_RE.test(`${t?.name || ''} ${t?.description || ''}`.toLowerCase());

// Accrediti da vendita marketplace (v0.28.24): bonifici in entrata dai
// pagatori delle vendite (Vinted, eBay, Subito, Mercatino Musicale) e
// prelievi del saldo PayPal (bonifico PayPal in entrata). Un rimborso
// PayPal su carta NON ha marcatori di bonifico e resta un rimborso.
const SALE_TEXT_RE = /vinted|ebay|subito|mercatino\s+musicale/;
const PAYPAL_CREDIT_RE = /transferencia|bonifico|accredito|withdrawal|prelievo/;
export const isSaleText = t => {
  if ((Number(t?.amount) || 0) <= 0) return false;
  const text = `${t?.name || ""} ${t?.description || ""}`.toLowerCase();
  if (SALE_TEXT_RE.test(text)) return true;
  return /paypal/.test(text) && PAYPAL_CREDIT_RE.test(text);
};

// Giroconto e cambio conto sono per definizione bancaria movimenti tra
// conti dello stesso intestatario (trasferimenti interni, non entrate/
// uscite reali): esclusi dalle statistiche via isExcluded, ma conteggiati
// nel saldo del conto.
export const isOwnTransferText = t => /giroconto|cambio\s+conto/.test((String(t?.name || '') + ' ' + String(t?.description || '')).toLowerCase());

// Addebito SEPA PayPal dell'abbonamento Google AI Pro (Google One),
// 5,49 EUR/mese: identificato il 28/12/2026 tramite la ricevuta
// Google Play del 02/12/2026. Le descrizioni bancarie degli addebiti
// diretti SEPA PayPal sono tutte identiche ("ADEUDO A SU CARGO //
// PAGO DE ADEUDO DIRECTO SEPA // N <riferimento> PayPal Europe...")
// e il riferimento cambia a ogni addebito: ne' la chiave esercente
// ("adeudo cargo pago", generica per tutti gli addebiti PayPal) ne'
// una regola testuale possono distinguerlo dagli altri addebiti
// PayPal. L'unico tratto stabile e' l'importo esatto
// dell'abbonamento. Limite noto: un altro addebito SEPA PayPal da
// esattamente 5,49 EUR verrebbe classificato «Tempo libero»; se
// Google cambia il prezzo, la regola smette di agganciare e il
// movimento torna alla regola generica PayPal (Shopping).
export const isGoogleAiProPaypalDebit = t => {
  if (Math.round((Number(t?.amount) || 0) * 100) !== -549) return false;
  const text = `${t?.name || ''} ${t?.description || ''}`.toLowerCase();
  return /paypal/.test(text) && /(adeudo|sepa|addebito)/.test(text);
};

export function categorize(t, learned = {}, customRules = []) {
  const name = String(t?.name || '');
  const desc = String(t?.description || '');
  const full = `${name} ${desc}`.toLowerCase();

  // 0. REGOLA DURA (v0.28.2): un accredito da stipendio è SEMPRE
  // «Stipendio» — vince su regole personalizzate e apprese. Lo
  // stipendio non è una spesa: una regola appresa avvelenata (es.
  // l'esercente del datore appreso come Shopping da un acquisto in
  // negozio) non deve mai spostarlo in una categoria di spesa.
  if (isSalaryText(t)) return 'Stipendio';

  // 0b. REGOLA DURA (28/12/2026): l'addebito SEPA PayPal da 5,49 EUR
  // e' l'abbonamento Google AI Pro identificato da ricevuta: sempre
  // «Tempo libero». Vince su regole personalizzate e apprese per lo
  // stesso motivo dello stipendio qui sopra: la sua chiave esercente
  // e' quella generica di tutti gli addebiti diretti PayPal.
  if (isGoogleAiProPaypalDebit(t)) return 'Tempo libero';

  // 1. Regole personalizzate dell'utente (massima priorità)
  for (const r of customRules) {
    if (!r?.pattern || !r?.category) continue;
    if (full.includes(String(r.pattern).toLowerCase())) return r.category;
  }

  // 2. Memoria appresa (chiave pulita su oggetto + fallback su descrizione per retrocompatibilità)
  const kObj = merchantKey(t);
  if (kObj && learned[kObj]) return learned[kObj];
  const kDesc = merchantKey(desc);
  if (kDesc && learned[kDesc]) return learned[kDesc];

  // 3. Regole integrate (gli accrediti da stipendio sono già usciti
  // alla regola dura, punto 0).
  for (const [cat, re] of RULES) {
    if (re.test(full)) return cat;
  }

  return 'Altro';
}

// Etichette delle categorie (PR 3): ogni categoria di spesa
// appartiene a un blocco tra Necessità e Desideri. Le entrate
// (Stipendio, Altre entrate) e le categorie senza voce qui non hanno etichetta.
export const CATEGORY_LABELS = {
  'Bollette e utenze': 'necessita',
  'Casa': 'necessita',
  'Alimentari e supermercati': 'necessita',
  'Trasporti': 'necessita',
  'Salute e benessere': 'necessita',
  'Fitness': 'desideri',
  'Contanti e servizi bancari': 'desideri',
  'Educazione e formazione': 'necessita',
  'Regali': 'necessita',
  'Ristoranti e bar': 'desideri',
  'Tempo libero': 'desideri',
  'Shopping': 'desideri',
  'Viaggi': 'desideri',
};

export const LABEL_NAMES = { necessita: 'Necessità', desideri: 'Desideri' };

// Etichetta effettiva di una categoria: vince l'override utente (stringa vuota
// negli override = etichetta rimossa), altrimenti il mapping di default.
// Innesto DISATTIVATO per un futuro fallback LLM: la categorizzazione
// v0.16 e' interamente deterministica (regole integrate + regole utente +
// apprendimento dalle correzioni) e funziona offline a costo zero.
// Un eventuale fallback esterno potra' essere agganciato qui, fuori dalle
// priorita' di categorize(); finche' vale null non viene mai invocato.
export const LLM_FALLBACK = null;

export function labelForCategory(category, overrides = {}) {
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, category)) return overrides[category] || null;
  return CATEGORY_LABELS[category] || null;
}
