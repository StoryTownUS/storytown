/* ═══════════════════════════════════════════════════════════════════════
   Story Town — Centralized Locale Keywords
   
   Single source of truth for all locale-sensitive keyword data used by
   deterministic parsers across the engine. When adding a new language,
   update ONLY this file.
   
   Architecture note: This is Step 1 toward a language-agnostic engine.
   Currently supports EN + ES. The centralized data structure makes it
   trivial to add future languages without touching any parser logic.
   ═══════════════════════════════════════════════════════════════════════ */

/* ─── Interior Location Keywords (substring match) ─── */
export const INTERIOR_KEYWORDS = [
    // English
    'kitchen', 'office', 'room', 'apartment', 'house', 'bar',
    'restaurant', 'lobby', 'hall', 'studio', 'bathroom', 'bedroom',
    'living room', 'classroom', 'hospital', 'church', 'store',
    'shop', 'warehouse', 'basement', 'attic', 'elevator',
    'corridor', 'hallway', 'garage', 'closet', 'library',
    // Spanish
    'cocina', 'oficina', 'habitación', 'apartamento', 'casa',
    'restaurante', 'vestíbulo', 'salón', 'estudio', 'baño',
    'dormitorio', 'sala', 'aula', 'iglesia', 'tienda',
    'almacén', 'sótano', 'ático', 'ascensor', 'pasillo',
    'garaje', 'biblioteca', 'recámara', 'cuarto',
    // Full-word (LLMs sometimes spell these out instead of INT./EXT.)
    'interior',
];

export const EXTERIOR_KEYWORDS = [
    // English
    'street', 'park', 'beach', 'rooftop', 'garden', 'highway',
    'parking', 'alley', 'field', 'forest', 'road',
    // Spanish
    'calle', 'parque', 'playa', 'azotea', 'jardín', 'autopista',
    'estacionamiento', 'callejón', 'campo', 'bosque', 'carretera',
    'camino', 'plaza', 'terraza', 'puerto', 'muelle',
    // Full-word
    'exterior',
];

/* ─── Time-of-Day Groups (canonical grouping for continuity checks) ─── */
export const TIME_GROUPS: Record<string, string> = {
    // English
    night: 'NIGHT', evening: 'NIGHT', nighttime: 'NIGHT', dusk: 'NIGHT',
    twilight: 'NIGHT', 'after dark': 'NIGHT', 'late evening': 'NIGHT',
    morning: 'MORNING', dawn: 'MORNING', sunrise: 'MORNING',
    'early morning': 'MORNING', daybreak: 'MORNING', 'first light': 'MORNING',
    day: 'DAY', daytime: 'DAY', midday: 'DAY', noon: 'DAY', afternoon: 'DAY',
    'golden hour': 'GOLDEN', sunset: 'GOLDEN', 'magic hour': 'GOLDEN',
    'late afternoon': 'GOLDEN',
    // Spanish
    noche: 'NIGHT', atardecer: 'NIGHT', anochecer: 'NIGHT',
    madrugada: 'NIGHT', 'crepúsculo': 'NIGHT',
    'mañana': 'MORNING', amanecer: 'MORNING', alba: 'MORNING',
    'día': 'DAY', 'mediodía': 'DAY', tarde: 'DAY',
    'hora dorada': 'GOLDEN', 'hora mágica': 'GOLDEN',
};

/* ─── Time-of-Day Keywords for scene heading parsing ─── */
export const TIME_HEADING_KEYWORDS = new Set([
    // English
    'DAY', 'NIGHT', 'DAWN', 'DUSK', 'MORNING', 'EVENING',
    'SUNSET', 'SUNRISE', 'LATER', 'CONTINUOUS', 'SAME',
    // Spanish
    'DÍA', 'NOCHE', 'AMANECER', 'ATARDECER', 'MAÑANA',
    'TARDE', 'CONTINUO', 'DESPUÉS',
]);

/* ─── Time-of-day stripping regex for normalizeLocationName ─── */
export const TIME_STRIP_REGEX =
    /\s*[-–—.]\s*(DAY|NIGHT|DAWN|DUSK|CONTINUOUS|LATER|MORNING|EVENING|SUNSET|GOLDEN\s*HOUR|DÍA|NOCHE|AMANECER|ATARDECER|MAÑANA|TARDE|CONTINUO|DESPUÉS).*$/i;

/* ─── Clothing Keywords (for bible-collector character extraction) ─── */
export const CLOTHING_KEYWORDS = [
    // English
    'jacket', 'coat', 'shirt', 'blouse', 'dress', 'suit', 'uniform',
    'scrubs', 'apron', 'vest', 'sweater', 'hoodie', 'jeans', 'pants',
    'skirt', 'boots', 'sneakers', 'shoes', 'sandals', 'hat', 'cap',
    'glasses', 'sunglasses', 'scarf', 'gloves', 'windbreaker',
    // Spanish
    'chaqueta', 'abrigo', 'camisa', 'blusa', 'vestido', 'traje',
    'uniforme', 'mandil', 'delantal', 'chaleco', 'suéter', 'sudadera',
    'pantalones', 'falda', 'botas', 'tenis', 'zapatos', 'sandalias',
    'sombrero', 'gorra', 'lentes', 'gafas', 'bufanda', 'guantes',
];

/* ─── Distinguishing Trait Patterns (for bible-collector) ─── */
export const TRAIT_PATTERNS: RegExp[] = [
    /\b(scar\w*|cicatriz\w*|tattoo\w*|tatuaje\w*|piercing\w*|freckle\w*|pecas?|wrinkle\w*|arrugas?|beard\w*|barba|mustache|bigote)\b/gi,
    /\b(olive|dark|fair|pale|brown|tan|morena?|clara?|oscura?)\s+(skin|piel)\b/gi,
    /\b(tired|exhausted|weathered|confident|nervous|cansad[ao]|agotad[ao]|segur[ao]|nervios[ao])\s+(eyes|expression|face|look|ojos|expresión|cara|mirada)\b/gi,
    /\b(ring|necklace|bracelet|watch|earring\w*|anillo|collar|pulsera|reloj|arete\w*)\b/gi,
];

/* ─── Pronouns for entity extractor pronoun resolution ─── */
export const PRONOUNS_MALE = new Set([
    'he', 'his', 'him', 'himself',
    'él',
]);
export const PRONOUNS_FEMALE = new Set([
    'she', 'her', 'herself', 'hers',
    'ella',
]);

/* ─── Action Verb Intent Map (entity extractor) ─── */
export type ActionIntent =
    | 'aggressive' | 'passive' | 'emotional'
    | 'movement' | 'communication' | 'interaction'
    | 'neutral';

export const INTENT_MAP: Record<string, ActionIntent> = {
    // ── English ──
    // Aggressive
    storms: 'aggressive', throws: 'aggressive', slams: 'aggressive', punches: 'aggressive',
    kicks: 'aggressive', strikes: 'aggressive', shoves: 'aggressive', hurls: 'aggressive',
    smashes: 'aggressive', rips: 'aggressive', yanks: 'aggressive', charges: 'aggressive',
    lunges: 'aggressive', attacks: 'aggressive', hits: 'aggressive', breaks: 'aggressive',
    shoots: 'aggressive', confronts: 'aggressive', accuses: 'aggressive',
    // Passive
    sits: 'passive', stands: 'passive', waits: 'passive', watches: 'passive', stares: 'passive',
    gazes: 'passive', observes: 'passive', listens: 'passive', remains: 'passive',
    stays: 'passive', lingers: 'passive', pauses: 'passive', freezes: 'passive',
    hesitates: 'passive', contemplates: 'passive', considers: 'passive',
    ignores: 'passive', glares: 'passive', faces: 'passive',
    // Emotional
    cries: 'emotional', laughs: 'emotional', trembles: 'emotional', sighs: 'emotional',
    sobs: 'emotional', weeps: 'emotional', smiles: 'emotional', frowns: 'emotional',
    gasps: 'emotional', winces: 'emotional', flinches: 'emotional', shivers: 'emotional',
    screams: 'emotional', shrieks: 'emotional', groans: 'emotional', moans: 'emotional',
    denies: 'emotional',
    // Movement
    walks: 'movement', runs: 'movement', enters: 'movement', exits: 'movement',
    crosses: 'movement', approaches: 'movement', retreats: 'movement', leaves: 'movement',
    arrives: 'movement', steps: 'movement', moves: 'movement', rushes: 'movement',
    hurries: 'movement', stumbles: 'movement', staggers: 'movement', climbs: 'movement',
    descends: 'movement', races: 'movement', sprints: 'movement', crawls: 'movement',
    rides: 'movement', drives: 'movement', flies: 'movement', paces: 'movement',
    // Communication
    speaks: 'communication', whispers: 'communication', shouts: 'communication',
    yells: 'communication', mutters: 'communication', gestures: 'communication',
    signals: 'communication', nods: 'communication', waves: 'communication',
    points: 'communication', calls: 'communication', announces: 'communication',
    // Interaction
    grabs: 'interaction', holds: 'interaction', touches: 'interaction', pushes: 'interaction',
    pulls: 'interaction', picks: 'interaction', drops: 'interaction', lifts: 'interaction',
    places: 'interaction', sets: 'interaction', opens: 'interaction', closes: 'interaction',
    takes: 'interaction', gives: 'interaction', hands: 'interaction', catches: 'interaction',
    reaches: 'interaction', adjusts: 'interaction', tosses: 'interaction',
    buries: 'interaction', digs: 'interaction',

    // ── Spanish (top 50 filmmaking verbs) ──
    // Aggressive
    golpea: 'aggressive', empuja: 'aggressive', lanza: 'aggressive',
    destroza: 'aggressive', rompe: 'aggressive', patea: 'aggressive',
    ataca: 'aggressive', confronta: 'aggressive', acusa: 'aggressive',
    arranca: 'aggressive', azota: 'aggressive',
    // Passive
    observa: 'passive', mira: 'passive', espera: 'passive',
    contempla: 'passive', permanece: 'passive', ignora: 'passive',
    vigila: 'passive', escucha: 'passive',
    // Emotional
    llora: 'emotional', 'ríe': 'emotional', tiembla: 'emotional',
    suspira: 'emotional', 'sonríe': 'emotional', grita: 'emotional',
    gime: 'emotional', solloza: 'emotional',
    // Movement
    camina: 'movement', corre: 'movement', entra: 'movement',
    sale: 'movement', cruza: 'movement', sube: 'movement',
    baja: 'movement', avanza: 'movement', retrocede: 'movement',
    huye: 'movement', maneja: 'movement', conduce: 'movement',
    tropieza: 'movement', salta: 'movement',
    // Communication
    habla: 'communication', susurra: 'communication',
    'señala': 'communication', asiente: 'communication',
    anuncia: 'communication', murmura: 'communication',
    // Interaction
    agarra: 'interaction', toma: 'interaction', suelta: 'interaction',
    abre: 'interaction', cierra: 'interaction', levanta: 'interaction',
    coloca: 'interaction', entrega: 'interaction', alcanza: 'interaction',
    ajusta: 'interaction', recoge: 'interaction',
};

/* ─── Action Verb Regex (for entity extractor line parsing) ─── */
// Matches any verb from INTENT_MAP (English + Spanish)
export const ACTION_VERB_RE = new RegExp(
    '\\b(' + Object.keys(INTENT_MAP).map(v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b',
    'i',
);

/* ─── Stop Words (for prop extraction — combined EN + ES) ─── */
export const STOP_WORDS = new Set([
    // English
    'the', 'a', 'an', 'in', 'on', 'at', 'to', 'of', 'and', 'or', 'but',
    'is', 'are', 'was', 'were', 'has', 'had', 'have', 'it', 'its',
    'this', 'that', 'with', 'from', 'for', 'by', 'up', 'out', 'off',
    'into', 'over', 'then', 'them', 'they', 'their', 'there', 'here',
    'back', 'down', 'away', 'around', 'through', 'across', 'toward',
    'towards', 'against', 'about', 'after', 'before', 'behind',
    'between', 'under', 'above', 'below', 'along', 'beyond', 'during',
    'until', 'upon', 'within', 'without', 'not', 'all', 'each', 'every',
    'both', 'few', 'more', 'most', 'other', 'some', 'such', 'no',
    'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just', 'now',
    'still', 'already', 'even', 'also',
    // Spanish
    'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas',
    'de', 'del', 'en', 'con', 'por', 'para', 'sin', 'sobre',
    'entre', 'hacia', 'desde', 'hasta', 'tras', 'ante',
    'que', 'como', 'pero', 'más', 'muy', 'ya', 'aún',
    'este', 'esta', 'estos', 'estas', 'ese', 'esa',
    'aquí', 'allí', 'ahí', 'donde', 'cuando', 'quien',
    'todo', 'cada', 'otro', 'otra', 'mismo', 'misma',
    'también', 'solo', 'después', 'antes', 'ahora', 'luego',
    'su', 'sus', 'nos', 'les',
]);
