// colore, icona (vedi icons.js), gruppo per la sezione "Ricorrenti", sottotitolo mostrato sotto il movimento
export const CATEGORIES = {
  'Stipendio':         { color: '#f5a50a', icon: 'briefcase', group: 'Entrate', sub: 'Stipendio e redditi' },
  'Bonus e interessi': { color: '#f5a50a', icon: 'trend', group: 'Entrate', sub: 'Interessi, cashback, bonus' },
  'Casa':              { color: '#a8c010', icon: 'home', group: 'Bollette e utenze', sub: 'Affitto, mutuo, casa' },
  'Bollette':          { color: '#a8c010', icon: 'bolt', group: 'Bollette e utenze', sub: 'Luce, gas, telefono' },
  'Spesa':             { color: '#4cba3c', icon: 'cart', group: 'Altro', sub: 'Spesa alimentare' },
  'Ristoranti':        { color: '#4cba3c', icon: 'food', group: 'Altro', sub: 'Mangiare fuori, delivery' },
  'Trasporti':         { color: '#4a6ee0', icon: 'car', group: 'Trasporti', sub: 'Carburante, mezzi' },
  'Abbonamenti':       { color: '#1ca7ec', icon: 'tv', group: 'Abbonamenti', sub: 'TV, film, streaming' },
  'Svago':             { color: '#1ca7ec', icon: 'person', group: 'Altro', sub: 'Cultura, eventi, sport' },
  'Salute':            { color: '#e8834a', icon: 'health', group: 'Altro', sub: 'Farmacia, salute' },
  'Cura persona':      { color: '#e8834a', icon: 'person', group: 'Altro', sub: 'Parrucchiere, estetica' },
  'Shopping':          { color: '#00a47c', icon: 'bag', group: 'Altro', sub: 'Acquisti, abbigliamento' },
  'Contanti':          { color: '#c85a5a', icon: 'money', group: 'Altro', sub: 'Prelievi' },
  'Bonifici':          { color: '#7a7aa8', icon: 'swap', group: 'Altro', sub: 'Trasferimenti' },
  'Altro':             { color: '#9a9aa6', icon: 'dots', group: 'Altro', sub: 'Non categorizzato' },
};

const RULES = [
  ['Stipendio', /stipendio|emolument|salary|payroll|busta paga|tredicesima|quattordicesima|nomina|nómina/],
  ['Bonus e interessi', /interessi|cashback|bonus|promozione commerciale|rimborso fiscale|dividendo|bonificación|promoción|comisiones|liquidación|liquidacion/],
  ['Cura persona', /capelli|parrucch|barber|estetic|nails|beauty|profumeria|sephora|douglas|kiko|acqua\s*&\s*sapone|tigota/],
  ['Abbonamenti', /netflix|spotify|disney|prime video|amazon prime|apple\.com\/bill|apple\s*one|icloud|youtube|dazn|now tv|sky |google one|chatgpt|openai|claude|anthropic|cursor|github|cloudflare|torbox|microsoft\s*365|adobe|playstation plus|xbox|nintendo online|timvision|chili/],
  ['Spesa', /conad|coop|esselunga|carrefour|lidl|eurospin|md\b|pam\b|aldi|penny|despar|interspar|eurospar|iper|supermerc|famila|tigros|il gigante|bennet|crai|sigma|deco|decò|ard discount|todis|naturasi|alimentari|macelleria|panificio|fruttivendolo|pescheria|salumeria|forno\b/],
  ['Ristoranti', /ristorant|pizzeria|trattoria|osteria|bar\b|tabacchi|distributori automatic|pizza|bruschetta|gusto|mood|caffe|caffè|cafe|pasticceria|gelateria|paninoteca|pub\b|birreria|enoteca|mcdonald|burger|kfc|poke|kebab|sushi|deliveroo|glovo|just eat|uber eats|starbucks|autogrill|roadhouse|old wild west/],
  ['Trasporti', /trenitalia|italo|atm\b|atac|anm\b|gtt\b|uber\b|taxi|freenow|telepass|unipolmove|autostrad|eni\b|q8|ip\b|tamoil|esso|shell|totalerg|petroli|benzin|carburant|distributore|flixbus|ryanair|easyjet|ita airways|wizz|vueling|volotea|lufthansa|parcheggio|easypark|mycicero|officina|gommista|autolavaggio|bollo auto|assicurazione auto/],
  ['Bollette', /enel|eni plenitude|edison|a2a|hera|iren|acea|sorgenia|illumia|wekiwi|e\.on|tim\b|vodafone|wind|windtre|iliad|fastweb|ho\.\s*mobile|very mobile|kena|poste mobile|sky wifi|aruba|bolletta|luce|gas\b|tari\b|acqua\b/],
  ['Casa', /affitto|condomin|mutuo|ikea|leroy\s*merlin|brico|obi\b|tecno|ferramenta|canone locazione|arredamento|mondo convenienza|maison du monde|kasanova/],
  ['Salute', /farmacia|parafarmacia|medic|clinica|ospedale|dentist|odontoiatr|ottic|salmoiraghi|asl\b|analisi|laboratorio|fisioterap|psicolog|oculist|ticket sanitario/],
  ['Shopping', /amazon|amzn|klarna|whop|zalando|zara|h&m|bershka|pull&bear|stradivarius|ovs\b|primark|uniqlo|nike|adidas|decathlon|mediaworld|euronics|trony|expert\b|shein|temu|aliexpress|ebay|vinted|subito|apple store|feltrinelli|mondadori|paypal/],
  ['Svago', /cinema|uci\b|the space|teatro|ticketone|vivaticket|dice\b|steam|playstation|nintendo|xbox|palestra|gym|virgin active|mcfit|fitactive|piscina|padel|calcetto|museo|concert|booking\.com|airbnb|hotel|b&b|agriturismo/],
  ['Contanti', /prelievo|bancomat|atm prel|cash/],
  ['Bonifici', /bonifico|sepa|giroconto|transferencia|bon\.|revolut|satispay|wise|n26|postepay/],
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

export function categorize(t, learned = {}, customRules = []) {
  const name = String(t?.name || '');
  const desc = String(t?.description || '');
  const full = `${name} ${desc}`.toLowerCase();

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

  // 3. Regole integrate
  if (t.amount > 0 && /stipendio|emolument|salary|payroll|nomina|nómina/.test(full)) return 'Stipendio';
  for (const [cat, re] of RULES) {
    if (re.test(full)) return cat;
  }

  return 'Altro';
}

// Etichette delle categorie (PR 3, stile MoneyMatter): ogni categoria di spesa
// appartiene a un blocco tra Obblighi, Necessità e Desideri. Le entrate
// (Stipendio, Bonus e interessi) e le categorie senza voce qui non hanno etichetta.
export const CATEGORY_LABELS = {
  'Bollette': 'obblighi',
  'Casa': 'obblighi',
  'Spesa': 'necessita',
  'Trasporti': 'necessita',
  'Salute': 'necessita',
  'Contanti': 'necessita',
  'Ristoranti': 'desideri',
  'Abbonamenti': 'desideri',
  'Svago': 'desideri',
  'Shopping': 'desideri',
  'Cura persona': 'desideri',
};

export const LABEL_NAMES = { obblighi: 'Obblighi', necessita: 'Necessità', desideri: 'Desideri' };

// Etichetta effettiva di una categoria: vince l'override utente (stringa vuota
// negli override = etichetta rimossa), altrimenti il mapping di default.
export function labelForCategory(category, overrides = {}) {
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, category)) return overrides[category] || null;
  return CATEGORY_LABELS[category] || null;
}
