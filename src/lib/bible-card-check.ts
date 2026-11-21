/* ═══════════════════════════════════════════════════════════════
   Bible card check — Step 4b (owner 2026-11-16). Live: Amanda's card said age 30s, look "Gorgeous. Mascara smeared…";
   the AD's portrait words said "A woman in her fifties… dark hair greying at the temples" and the picture followed.
   The card wins: words added to a character picture (the AD's note, a button's note) may only ADD what the card leaves
   empty. Words that contradict a FILLED card field (age range, gender, hair / eye colour) are refused with ONE plain
   message before any picture is asked for (no spend). PURE — the client door (bible-picture.ts) and the server
   route (/api/bible-auto-roll, every button) call the same function.
   ═══════════════════════════════════════════════════════════════ */

export interface CardFacts { name: string; age?: string; gender?: string; look?: string; wardrobe?: string }

const DECADES: Record<string, number> = { twent: 20, thirt: 30, fort: 40, fift: 50, sixt: 60, sevent: 70, eight: 80, ninet: 90 };

/** Every age range the words state: "30s", "mid-thirties", "in her fifties", "52-year-old", "aged 52", "teenage". */
export function agesIn(text: string): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    const t = text.toLowerCase();
    for (const m of t.matchAll(/\b(\d{2})\s*['’]?s\b/g)) out.push([+m[1], +m[1] + 9]);
    for (const m of t.matchAll(/\b(twent|thirt|fort|fift|sixt|sevent|eight|ninet)(?:ies|y-something|y something)\b/g)) out.push([DECADES[m[1]], DECADES[m[1]] + 9]);
    if (/\bteen(?:age|ager|agers|s)\b/.test(t)) out.push([13, 19]);
    for (const m of t.matchAll(/\b(\d{1,2})[- ]?(?:year|yr)s?[- ]?old\b|\baged?\s+(\d{1,2})\b/g)) { const n = +(m[1] ?? m[2]); out.push([n, n]); }
    return out;
}

const FEMALE = /\b(woman|women|girl|lady|female|mother|actress|she)\b/i;
const MALE = /\b(man|men|boy|gentleman|male|father|actor|he)\b/i;
/** 'f' | 'm' | null from a card's gender field. */
function genderOf(g?: string): 'f' | 'm' | null {
    const s = (g ?? '').trim().toLowerCase();
    if (/^(f|female|woman|girl|she)\b/.test(s)) return 'f';
    if (/^(m|male|man|boy|he)\b/.test(s)) return 'm';
    return null;
}
/** The person the words describe ("A woman in her fifties…"): the noun of the opening phrase, else none. */
function genderSaid(text: string): 'f' | 'm' | null {
    const m = text.match(/\b(?:an?|the)\s+(?:[\w-]+\s+){0,3}?(woman|girl|lady|female|man|boy|gentleman|male)\b/i);
    if (!m) return null;
    return FEMALE.test(m[1]) ? 'f' : MALE.test(m[1]) ? 'm' : null;
}

/** Colour families: two words in one family never contradict ("dark" ~ "brown"). */
const HAIR_FAMILIES: string[][] = [['black', 'dark', 'brown', 'brunette', 'chestnut', 'raven'], ['blonde', 'blond', 'golden', 'fair', 'platinum', 'sandy'],
    ['red', 'auburn', 'ginger', 'redhead', 'copper'], ['grey', 'gray', 'greying', 'graying', 'silver', 'white', 'salt-and-pepper']];
const EYE_FAMILIES: string[][] = [['blue', 'grey', 'gray'], ['green', 'hazel'], ['brown', 'dark', 'black', 'amber']];
const familyOf = (fams: string[][], w: string) => fams.findIndex((f) => f.includes(w));
function coloursIn(text: string, fams: string[][], noun: 'hair' | 'eye'): Set<number> {
    const out = new Set<number>();
    const words = fams.flat().map((w) => w.replace(/-/g, '[- ]')).join('|');
    const re = noun === 'hair'
        ? new RegExp(`\\b(${words})(?:[- ]haired|\\s+(?:[\\w-]+\\s+)?hair)\\b|\\b(blonde|blond|brunette|redhead)\\b|\\bhair\\s+(?:is\\s+|going\\s+|turning\\s+)?(${words})\\b`, 'gi')
        : new RegExp(`\\b(${words})[- ]eyed\\b|\\b(${words})\\s+eyes\\b`, 'gi');
    for (const m of text.matchAll(re)) {
        const w = (m[1] ?? m[2] ?? m[3] ?? '').toLowerCase().replace(/\s/g, '-');
        const f = familyOf(fams, w);
        if (f >= 0) out.add(f);
    }
    return out;
}

/**
 * The plain reason `added` contradicts the card, or null (it only adds — or the card leaves that field empty).
 * Checked: age range (the card's age, else ages its look states), gender, hair colour, eye colour.
 */
export function contradictsCard(card: CardFacts, added: string | undefined): string | null {
    const text = (added ?? '').trim();
    if (!text) return null;
    const clash: string[] = [];
    const cardAges = agesIn(card.age ?? '').length ? agesIn(card.age ?? '') : agesIn(card.look ?? '');
    const saidAges = agesIn(text);
    if (cardAges.length && saidAges.length && !saidAges.some(([a, b]) => cardAges.some(([c, d]) => a <= d && c <= b))) {
        clash.push(`the card says age ${card.age?.trim() || cardAges.map(([a]) => `${a}s`).join('/')}, the words say ${text.match(/\b(?:in (?:his|her|their) )?(?:\d{2}\s*['’]?s|\w+ies|\d{1,2}[- ]?years?[- ]?old|aged? \d{1,2}|teenage\w*)\b/i)?.[0] ?? 'another age'}`);
    }
    const g = genderOf(card.gender), said = genderSaid(text);
    if (g && said && g !== said) clash.push(`the card says ${card.gender!.trim()}, the words describe a ${said === 'f' ? 'woman' : 'man'}`);
    for (const [noun, fams] of [['hair', HAIR_FAMILIES], ['eye', EYE_FAMILIES]] as const) {
        const had = coloursIn(`${card.look ?? ''} ${card.wardrobe ?? ''}`, fams, noun);
        const now = coloursIn(text, fams, noun);
        if (had.size && now.size && ![...now].some((f) => had.has(f))) clash.push(`the card names a different ${noun} colour`);
    }
    if (!clash.length) return null;
    return `Those words contradict ${card.name}'s Story Bible card (${clash.join('; ')}). The card wins — nothing was made. ` +
        `Change the card first if ${card.name} should look different, or describe only what the card leaves empty.`;
}
