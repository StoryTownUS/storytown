/* ═══════════════════════════════════════════════════════════════
   ONE NAME RULE (owner 2026-11-16: "one entry per character / prop / location, whatever the spelling").
   Every door that creates or matches a Story Bible entry or a scene heading uses this — never its own cleaning.
   Lock: src/__tests__/script-coherence/one-entry.test.ts.

     foldNameChars(s)            ’‘`´ʼ → '   “” → "   every unicode dash → -   any run of spaces → one space
     entityNameKey(kind, name)   the match key: folded, lower case, (V.O.)/(O.S.)/(CONT'D) off (characters),
                                 INT./EXT. + time of day + a leading "the" off (locations), "the" off (props)
     entityAutoId(kind, name)    the 'auto-<key>' id a script-made entry gets (spaces → -)
     findEntryByName(...)        the existing entry with the same key (old ids keep working: matched by NAME key,
                                 so a saved `auto-amanda’s-living-room` is found for "AMANDA'S LIVING ROOM")
   PURE: no store, no React.
   ═══════════════════════════════════════════════════════════════ */

import { normalizeCharacterName } from '@/lib/screenplay-utils';
import { TIME_HEADING_KEYWORDS } from '@/engine/locale-keywords';

const HEADING_PREFIX = /^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\/E\.?|INT\.|EXT\.|EST\.)\s*/i;
/** " - DAY", " - NIGHT (LATER)", " - MOMENTS LATER" … at the end of a heading (only after a dash). */
const TIME_TAIL = new RegExp(`\\s*-\\s*(?:MOMENTS\\s+)?(?:${[...TIME_HEADING_KEYWORDS, 'GOLDEN HOUR'].join('|')})\\b.*$`, 'i');

export type EntityNameKind = 'character' | 'location' | 'object' | 'prop' | string;

/** Typography only: quotes, dashes, spaces. Keeps case and words. */
export function foldNameChars(s: string): string {
    return String(s ?? '')
        .replace(/[‘’‚‛`´ʼ′]/g, "'")
        .replace(/[“”„‟″]/g, '"')
        .replace(/[‐-―−﹘﹣－]/g, '-')
        .replace(/[\s ]+/g, ' ')
        .trim();
}

/** THE match key of a Bible entry name (see the file header). '' for an empty name. */
export function entityNameKey(kind: EntityNameKind, name: string): string {
    let n = foldNameChars(name);
    if (kind === 'character') n = normalizeCharacterName(n);
    if (kind === 'location') n = n.replace(HEADING_PREFIX, '').replace(TIME_TAIL, '');
    if (kind !== 'character') n = n.replace(/^the\s+/i, '');
    return n.replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The id a script-made entry gets: 'auto-' + the key, spaces → '-'. */
export function entityAutoId(kind: EntityNameKind, name: string): string {
    return `auto-${entityNameKey(kind, name).replace(/\s+/g, '-')}`;
}

/** The entry of this kind whose name has the same key (prop and object are one kind). */
export function findEntryByName<E extends { type: string; name: string }>(entities: readonly E[], kind: EntityNameKind, name: string): E | undefined {
    const want = entityNameKey(kind, name);
    if (!want) return undefined;
    const same = (t: string) => t === kind || ((t === 'object' || t === 'prop') && (kind === 'object' || kind === 'prop'));
    return entities.find((e) => same(e.type) && entityNameKey(kind, e.name) === want);
}

/** "New Character" / "New Location" / "New Prop" — the Bible's blank add, not a name (two of them may exist). */
export function isPlaceholderEntryName(name: string): boolean {
    return /^\s*(new|untitled)\s+(character|location|place|prop|object)\s*$/i.test(name ?? '');
}

/* ── G1 (Klotho rerun 3, 2026-11-17): THE ONE way the AD finds a Story Bible card from what was said ──
   The card's id, its name in any case / spelling (the ONE name key above), "the conductor", "CONDUCTOR's card",
   "card auto-x". Several fit → a plain refusal listing their NAMES (never ids); none → the names there are. */
/** `choices` (ad-lookup-2): set when the words fit SEVERAL cards — the lookup asks the director which. */
export type BibleCardFind<E> = { entry: E } | { refusal: string; choices?: readonly E[] };
/** The words a director (or the brain) puts round a card's name: "the card of", "'s card", "Bible card". */
function cardNameWords(raw: string): string[] {
    const bare = raw
        .replace(/^(?:the\s+)?(?:story\s+)?(?:bible\s+)?card\s+(?:(?:of|for)\s+)?/i, '')
        .replace(/'s(?:\s+(?:story\s+)?(?:bible\s+)?card)?$/i, '')
        .replace(/\s+(?:story\s+)?(?:bible\s+)?card$/i, '')
        .trim();
    return [...new Set([raw, bare, bare.replace(/^the\s+/i, '')])].filter(Boolean);
}
export function findBibleCard<E extends { id: string; type: string; name: string }>(
    entities: readonly E[], ref: unknown, opts: { kinds?: readonly string[] } = {},
): BibleCardFind<E> {
    // a project LoRA (type 'lora') is never a story card — found only when a caller asks for kinds: ['lora'] (owner 2026-11-19)
    const pool = opts.kinds ? entities.filter((e) => opts.kinds!.includes(e.type)) : entities.filter((e) => e.type !== 'lora');
    const kind = (t: string) => (t === 'object' ? 'prop' : t === 'location' ? 'place' : t);
    const names = (list: readonly E[]) => list.map((e) => `${e.name} (${kind(e.type)})`).join(', ');
    const raw = foldNameChars(String(ref ?? ''));
    const what = opts.kinds?.length === 1 && opts.kinds[0] === 'character' ? 'person' : 'card';
    if (!raw) return { refusal: `Say which Story Bible ${what} by its name. ${pool.length ? `The ${what}s: ${names(pool)}.` : 'The Story Bible has none yet.'}` };
    const one = (hits: E[]): BibleCardFind<E> | null => {
        const uniq = [...new Map(hits.map((e) => [e.id, e])).values()];
        if (uniq.length === 1) return { entry: uniq[0] };
        if (uniq.length > 1) return { choices: uniq, refusal: `"${raw}" could be ${uniq.map((e) => `${e.name} (${kind(e.type)})`).join(' or ')} — say which by its full name. Nothing was done.` };
        return null;
    };
    for (const w of cardNameWords(raw)) {
        const lw = w.toLowerCase();
        const hit = one(pool.filter((e) => e.id === w || e.id.toLowerCase() === lw || entityAutoId(e.type, e.name) === lw
            || (!!entityNameKey(e.type, w) && entityNameKey(e.type, w) === entityNameKey(e.type, e.name))));
        if (hit) return hit;
    }
    // A piece of the name ("the hall" → "Large Glorious Symphony Hall"): every asked word is a whole word of the name.
    const words = (s: string) => entityNameKey('object', s).split(/[\s-]+/).filter(Boolean);
    const asked = words(cardNameWords(raw).at(-1)!);
    const part = one(pool.filter((e) => asked.length > 0 && asked.every((w) => words(e.name).includes(w))));
    if (part) return part;
    return { refusal: `There is no Story Bible ${what} "${raw}". ${pool.length ? `The ${what}s: ${names(pool)}.` : 'The Story Bible has none yet.'} Nothing was done.` };
}
