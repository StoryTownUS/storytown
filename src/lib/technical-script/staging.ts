/* ═══════════════════════════════════════════════════════════════
   WHERE EACH PERSON IS AND WHAT THEY DO, LINE BY LINE (shot plan Step 5, owner 2026-12-02) — the pure half.
   The read answers it ("under the covers" = in the bed, lying); THIS checks it. An item that fails is dropped and named,
   never the whole read. The director's own (`by: 'hand'`) always stays. LOCKS "STAGING IS READ, CHECKED AND KEPT".
   ═══════════════════════════════════════════════════════════════ */
import type { PlaceRelation, TechLine, TechPresence, TechStaging } from '@/lib/schema';
import { entityNameKey } from '@/lib/entity-name-key';
import { movementOf } from '@/lib/set3d/movements';
import { fold } from './tech-script';

/** "How" in the line's menu and the AD's `how`, in film words. */
export const DOES_CHOICES: ReadonlyArray<{ id: NonNullable<TechStaging['does']>; label: string }> = [
    { id: 'stands', label: 'Stands' }, { id: 'sits', label: 'Sits' }, { id: 'lies', label: 'Lies' }, { id: 'enters', label: 'Comes in' },
    { id: 'leaves', label: 'Goes out' }, { id: 'moves', label: 'Moves there' }, { id: 'stays', label: 'Stays' },
];
export const RELATIONS: readonly PlaceRelation[] = ['at', 'in', 'on', 'under', 'behind', 'beside', 'through'];
const DOES = DOES_CHOICES.map((c) => c.id) as readonly string[];
const key = (n: string) => entityNameKey('character', n.replace(/^the\s+/i, ''));

/** One raw item of the AI's list, as it came (the check names what is wrong with it). */
export function readStaging(raw: unknown): TechStaging {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const p = o.place && typeof o.place === 'object' ? o.place as Record<string, unknown> : null;
    return {
        who: str(o.who),
        ...(str(o.does) ? { does: str(o.does) as TechStaging['does'] } : {}),
        ...(p ? { place: { noun: str(p.noun).replace(/^(?:the|an?)\s+/i, ''), relation: str(p.relation) as PlaceRelation, ...(p.inferred === true ? { inferred: true as const } : {}) } } : {}),
        ...(str(o.action) ? { action: str(o.action) } : {}),
        quote: str(o.quote),
    };
}

/** What is wrong with the place / how themselves (the same lists for the AI, the menu and the AD), or null. */
export function stagingWordsProblem(s: Pick<TechStaging, 'does' | 'place' | 'action'>, people: readonly string[] = []): string | null {
    if (s.does && !DOES.includes(s.does)) return `"${s.does}" is not one of: ${DOES.join(', ')}`;
    if (s.place) {
        if (!s.place.noun.trim()) return 'the place has no name';
        if (!RELATIONS.includes(s.place.relation)) return `"${s.place.relation}" is not one of: ${RELATIONS.join(', ')}`;
        if (people.some((n) => key(n) === key(s.place!.noun))) return `"${s.place.noun}" is a person, not a place`;
    }
    if (s.action && !movementOf(s.action)) return `"${s.action}" is not a movement we have`;
    return null;
}

/** THE CHECK of one item of the AI's answer against its line (names, not ids) — plain words, or null = good. */
export function stagingProblem(s: TechStaging, line: { text: string; speaker?: string; presence?: Record<string, TechPresence> }, people: readonly string[]): string | null {
    const st = Object.entries(line.presence ?? {}).find(([n]) => key(n) === key(s.who))?.[1];
    if (!s.who) return 'it names nobody';
    if (!(st === 'present' || (!st && line.speaker && key(line.speaker) === key(s.who)))) return 'they are not present on this line';
    if (!s.quote || !fold(line.text).includes(fold(s.quote))) return `"${s.quote}" is not in the line`;
    if (!s.does && !s.place && !s.action) return 'it says neither where nor how';
    return stagingWordsProblem(s, people);
}

/** "in the bed", "by the window", "at the door". */
export function placeWordsOf(p: NonNullable<TechStaging['place']>): string {
    return `${p.relation === 'at' && /\bwindows?$/i.test(p.noun) ? 'by' : p.relation} the ${p.noun}`;
}
export const POSTURE: Partial<Record<NonNullable<TechStaging['does']>, string>> = { lies: 'lying', sits: 'sitting' };

/** "in the bed, lying" · "comes in through the window" · '' = nothing said. */
export function stagingWords(s: Pick<TechStaging, 'does' | 'place'>): string {
    const where = s.place ? placeWordsOf(s.place) : '';
    if (s.does === 'enters' || s.does === 'leaves') return `${s.does === 'enters' ? 'comes in' : 'goes out'}${where ? ` ${where}` : ''}`;
    if (s.does === 'moves') return where ? `moves to ${where}`.replace('to at ', 'to ').replace('to through ', 'through ') : 'moves';
    return [where, s.does ? { lies: 'lying', sits: 'sitting', stands: 'standing', stays: 'stays' }[s.does] : ''].filter(Boolean).join(', ');
}

/** "in the bed" / "by the window" (the AD's words) → a place, or null. */
export function placeOfWords(words: string): NonNullable<TechStaging['place']> | null {
    const m = /^\s*(at|in|on|under|behind|beside|through|by|near|next to)\s+(?:the\s+|an?\s+)?(\S.*?)\s*$/i.exec(words);
    if (!m) return null;
    const rel = m[1].toLowerCase();
    return { noun: m[2], relation: RELATIONS.includes(rel as PlaceRelation) ? rel as PlaceRelation : 'beside' };
}

/** A line's staging after its words changed: the AI's stays only while its quote is still there; the director's stays. */
export function fitStaging(items: readonly TechStaging[] | undefined, text: string): { staging?: TechStaging[] } {
    const out = (items ?? []).flatMap((s) => (s.quote && fold(text).includes(fold(s.quote)) ? [s] : s.by === 'hand' ? [{ ...s, quote: text }] : []));
    return out.length ? { staging: out } : {};
}

/** Any line with new staging (none = no field at all, so an old line stays as it was). */
export function withStaging<T extends { staging?: TechStaging[] }>(t: T, staging: { staging?: TechStaging[] }): T {
    const { staging: _old, ...rest } = t;
    void _old;
    return { ...rest, ...staging } as T;
}

/** A re-read keeps what the director set by hand on a line (staging; who is on it): on the same line, else on the new
 *  line that holds its words. */
export function keepHand(before: readonly TechLine[], made: readonly TechLine[]): TechLine[] {
    const had = new Set(before.map((t) => t.id)), there = new Set(made.map((t) => t.id));
    return made.map((t) => {
        const old = before.filter((o) => (o.staging?.some((s) => s.by === 'hand') || o.presenceByHand)
            && (o.id === t.id || (!there.has(o.id) && !had.has(t.id) && fold(t.text).includes(fold(o.text)))));
        return old.reduce((x, o) => {
            const presence = { ...x.presence };
            for (const [id, st] of Object.entries(o.presenceByHand ?? {})) if (st) presence[id] = st; else delete presence[id];
            const hand = (o.staging ?? []).filter((s) => s.by === 'hand');
            const rest = (x.staging ?? []).filter((s) => !hand.some((h) => h.who === s.who));
            return { ...withStaging(x, fitStaging([...rest, ...hand], x.text)), presence, ...(o.presenceByHand ? { presenceByHand: { ...x.presenceByHand, ...o.presenceByHand } } : {}) };
        }, t);
    });
}
