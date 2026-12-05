/* ═══════════════════════════════════════════════════════════════
   Coverage: WHERE THE SCREENPLAY PUTS EACH PERSON (owner rule 2026-10-30)
   ───────────────────────────────────────────────────────────────
   "Whatever the screenplay says is the rule, and then the user can deviate. If a screenplay comes in,
    the AD must do what the screenplay says. If a user overrides that then it's okay."

   scriptStaging(actionLines, people, plan) → for each person the screenplay PLACES, the spot on THIS room's
   floor plan, built ONLY from the action lines' words + the room's own pieces/openings:

     "in the middle of the diner"              → the room's middle
     "Behind the counter, SAL…"                → the far side of the counter (away from the room's middle)
     "On a counter stool, DEKE…"               → a free stool ("counter" only describes the stool)
     "In a red booth by the window, WALT and JUNE" → the booth nearest the windows, the two sit across the table
     "…She watches the front door."            → facing = toward the front door

   The FIRST sentence that names a person AND a place is their starting spot (later moves — "Maya walks to the
   booth" — are not the start). A place word the room does not have → no spot (never invents one; `missing` says
   which word). Step 5: a line's read staging (TechStaging) is placed first; these word rules are for a line / person
   with none. Pure: no React, no store, no randomness; people by id.

   Used by: autoBlockScene's first spots (via coverage-actions), the AD's move guard (an AD move away from the
   script needs the director's own words), readFloorPlan (each person's script spot + quote).
   ═══════════════════════════════════════════════════════════════ */

import type { PlaceRelation, TechStaging } from '@/lib/schema';
import { entityNameKey } from '@/lib/entity-name-key';
import { placeWordsOf } from '@/lib/technical-script/staging';
import type { FloorPlan, Point, RoomOpening, RoomPiece } from './types';
import { roomBounds } from './blocking';
import { openingMid } from './light-outside';
import { inSharpZone, type SharpZone } from '@/lib/set3d/sharp-zone';
import { pieceRect, insidePiece, distToPiece } from './piece-rect';

export interface ScriptSpot {
    id: string;
    name: string;
    /** The screenplay sentence it comes from, word for word. */
    quote: string;
    /** The place words, plain: "the middle of the room", "behind the long counter", "a stool". */
    where: string;
    /** null = the screenplay names a place the room does not have (see `missing`). */
    spot: Point | null;
    /** Facing toward this (an opening / piece the sentence says they watch / face), degrees on the plan. */
    facingDeg?: number;
    /** The place word the room lacks (e.g. "jukebox"). */
    missing?: string;
    /** Step 5: how they are there (read staging). */
    does?: TechStaging['does'];
    /** Step 5: the missing thing was read as a thing of the room (`relation`), so it can be added. */
    relation?: PlaceRelation;
}

/** How far (metres) an AD move may land from the script spot and still be "where the screenplay says". */
export const SCRIPT_SPOT_TOLERANCE_M = 1.2;

const PREP = '(?:in|on|at|behind|beside|by|near|next to|inside|against|in front of)';
const MIDDLE = /\b(?:in|into) the (?:middle|centre|center)\b/i;
const FACE = /\b(?:watch(?:es|ing)?|fac(?:es|ing)|looks? (?:at|toward|towards)|stares? at|eyes)\s+(?:at\s+)?the\s+([a-z][a-z -]{1,30})/i;

export function sentences(text: string): string[] {
    return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}
export function namesIn(sentence: string, people: readonly { id: string; name: string }[]): { id: string; name: string }[] {
    return people.filter((p) => new RegExp(`\\b${p.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(sentence));
}
/** The plain noun a piece / opening is called by: its last word ("long counter" → counter, "street windows" → window). */
export function headNoun(name: string): string {
    const w = name.trim().toLowerCase().split(/\s+/).pop() ?? '';
    return w.replace(/s$/, '');
}
const centre = (plan: FloorPlan): Point => { const r = roomBounds(plan); return { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 }; };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const round = (n: number) => Math.round(n * 100) / 100;
const degToward = (from: Point, to: Point) => { const d = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI; return Math.round(((d % 360) + 360) % 360); };

/* H-RUN-26 (live 2026-11-10): "SAL (50s, cook) wipes the counter. MAYA (20s) enters, soaked." placed nobody — only a
   place word ("behind the counter") counted. A person WORKING a piece is at it ("wipes the counter"; a counter or bar
   worked = behind it, the staff side), and a person who ENTERS starts just inside the room's door. */
/** Words before "the X" that make X a destination or a look, not where they are (moves / looks start elsewhere). */
const NOT_AT = /^(?:to|toward|towards|into|onto|from|past|across|through|around|watche|watch|face|look|stare|eye|at|for|of|about)$/;
const WORKS_BEHIND = /^(?:wipe|clean|polish|scrub|mop|tend|work|serve|stock)$/;
const BAR_SIDE = /^(?:counter|bar)$/;
export const ENTERS = /\b(?:enters|enter|comes in|come in|walks in|steps in|bursts in|hurries in|stumbles in|arrives|(?:climb|clamber|crawl|sneak|slip)s? in(?:to)?|(?:climb|clamber|crawl|come|step|burst|jump)s? (?:in )?through)\b/i;
/** shot-agrees-words: the same for going out. */
export const LEAVES = /\b(?:exits?|leaves? the room|leaves|(?:goes|go|walks?|steps?|storms?|runs?|rushes|hurries|climbs?|clambers?|crawls?|sneaks?|slips?) (?:back )?out)\b/i;

/** The piece word the sentence places them at: a matched noun directly followed by another matched noun only
 *  DESCRIBES it ("counter stool" = a stool). First such head after a place word wins; else a piece they work
 *  ("wipes the counter"). */
function placeNoun(sentence: string, nouns: readonly string[]): { noun: string; behind: boolean } | null {
    const words = sentence.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter(Boolean).map((w) => w.replace(/s$/, ''));
    const hits: number[] = [];
    words.forEach((w, i) => { if (nouns.includes(w)) hits.push(i); });
    for (const i of hits) {
        if (nouns.includes(words[i + 1] ?? '')) continue;          // a describing word
        const before = words.slice(Math.max(0, i - 5), i).join(' ');
        if (!new RegExp(`\\b${PREP}\\b`).test(before)) continue;     // not a place ("reads a newspaper")
        return { noun: words[i], behind: /\bbehind\b/.test(before) };
    }
    for (const i of hits) {
        if (nouns.includes(words[i + 1] ?? '')) continue;
        const art = words[i - 1] ?? '', verb = words[i - 2] ?? '';
        if (!/^(?:the|a|an|hi|her|their)$/.test(art) || !verb || NOT_AT.test(verb)) continue;
        return { noun: words[i], behind: BAR_SIDE.test(words[i]) && WORKS_BEHIND.test(verb) };
    }
    return null;
}

/** The door someone ENTERS by: a door named front / main / entrance first, else any door. */
function entranceDoor(plan: FloorPlan): RoomOpening | null {
    const doors = ((plan.openings ?? []) as RoomOpening[]).filter((o) => o.kind === 'door');
    return doors.find((o) => /\b(?:front|main|entrance)\b/i.test(o.name)) ?? doors[0] ?? null;
}

/** shot-agrees-words: the opening a sentence says someone comes in / goes out by ("climbs in through the window" = that
 *  window), else the entrance door. */
export function entranceOpening(sentence: string, plan: FloorPlan): RoomOpening | null {
    const ops = (plan.openings ?? []) as RoomOpening[];
    const m = sentence.toLowerCase().match(/\b(?:through|by|in|out|out of|from) (?:the|an?|his|her|their) ([a-z' -]+)/g) ?? [];
    for (const hit of m) {
        const words = hit.replace(/^(?:through|by|in|out of|out|from) (?:the|an?|his|her|their) /, '');
        const named = ops.find((o) => words.startsWith(o.name.toLowerCase().replace(/^the /, '')));
        if (named) return named;
        const first = headNoun(words.split(/\b(?:and|as|while|with|at|into|to)\b/)[0]);
        const kind = ops.filter((o) => headNoun(o.name) === first || o.kind.replace('big-', '') === first);
        if (kind.length) return [...kind].sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    }
    return entranceDoor(plan);
}

/** The opening / piece a "by the X" qualifier points at (to pick WHICH booth). */
function qualifierPoint(sentence: string, plan: FloorPlan): Point | null {
    const m = sentence.toLowerCase().match(/\b(?:by|near|next to|under|beside) the ([a-z -]+?)(?:[,.]|$| and | with )/);
    if (!m) return null;
    const noun = headNoun(m[1]);
    const op = (plan.openings ?? []).filter((o) => headNoun(o.name) === noun || o.kind.replace('big-', '') === noun);
    if (op.length) {
        const pts = op.map((o) => openingMid(plan, o));
        return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    }
    const pc = (plan.pieces ?? []).find((p) => headNoun(p.name) === noun);
    return pc ? { x: pc.x, y: pc.y } : null;
}

function thingPoint(plan: FloorPlan, words: string): Point | null {
    const noun = headNoun(words.replace(/\b(?:and|as|while|with)\b.*$/i, ''));
    const full = words.trim().toLowerCase();
    const ops = (plan.openings ?? []) as RoomOpening[];
    const op = ops.find((o) => full.startsWith(o.name.toLowerCase())) ?? ops.find((o) => headNoun(o.name) === noun || o.kind.replace('big-', '') === noun);
    if (op) return openingMid(plan, op);
    const pc = ((plan.pieces ?? []) as RoomPiece[]).find((p) => full.startsWith(p.name.toLowerCase())) ?? (plan.pieces ?? []).find((p) => headNoun(p.name) === noun);
    return pc ? { x: pc.x, y: pc.y } : null;
}

/** t_6b49b1b5: "in the middle" with a sharp area = the point of the room's middle third (the box W/3 × D/3 round
 *  the centre) nearest the sharp area's middle — still the middle, just its sharp part. No sharp area, or that
 *  point is not sharp → the room's middle (as before). */
function middleSpot(plan: FloorPlan, sharp?: SharpZone): Point {
    const mid = centre(plan);
    if (!sharp) return mid;
    const r = roomBounds(plan);
    const hx = (r.maxX - r.minX) / 6, hy = (r.maxY - r.minY) / 6;
    const c = { x: Math.min(mid.x + hx, Math.max(mid.x - hx, sharp.middle.x)), y: Math.min(mid.y + hy, Math.max(mid.y - hy, sharp.middle.y)) };
    return inSharpZone(sharp, c) ? c : mid;
}

/** A script line's words, and (Step 5) who the read / the director stages on it — `who` = an id of `people`. */
export type StagedLine = string | { text: string; staging?: readonly TechStaging[] };

/** The room's thing a staging noun names: pieces of that kind, a door / window, the middle, or the bare floor (a spot of
 *  no piece). null = the room has no such thing. */
export function roomThing(plan: FloorPlan, noun: string): { pieces?: RoomPiece[]; opening?: RoomOpening; middle?: true; floor?: true } | null {
    const full = noun.trim().toLowerCase().replace(/^(?:the|an?) /, ''), head = headNoun(full).replace(/^(door|arch)way$/, '$1');
    const pieces = (plan.pieces ?? []) as RoomPiece[];
    const exact = pieces.filter((p) => p.name.toLowerCase() === full);
    const kind = exact.length ? exact : pieces.filter((p) => headNoun(p.name) === head);
    if (kind.length) return { pieces: kind };
    const ops = [...((plan.openings ?? []) as RoomOpening[])].sort((a, b) => (a.id < b.id ? -1 : 1));
    const op = ops.find((o) => o.name.toLowerCase().replace(/^the /, '') === full) ?? ops.find((o) => headNoun(o.name) === head || o.kind.replace('big-', '') === head);
    if (op) return { opening: op };
    if (/^(?:middle|centre|center)\b/.test(full)) return { middle: true };
    return /^(?:floor|ground|room|wall|corner|carpet)$/.test(head) ? { floor: true } : null;
}

/** In / on a piece: its middle, else a free place on it PERSON_GAP_M from anyone there, else the floor beside it. */
function insideSpot(plan: FloorPlan, piece: RoomPiece, others: readonly Point[]): Point {
    const g = PERSON_GAP_M;
    const tries = [[0, 0], [0, g], [0, -g], [g, 0], [-g, 0]].map(([x, y]) => ({ x: piece.x + x, y: piece.y + y }));
    return tries.find((p, i) => (!i || insidePiece(piece, p)) && others.every((o) => dist(o, p) >= g - 1e-9)) ?? freeFloor(plan, piece, others) ?? { x: piece.x, y: piece.y };
}

/** A line's staging with each Bible id as the plan's id of that person (by id, then by name). */
export function stagingFor(items: readonly TechStaging[], bible: readonly { id: string; name: string }[], people: readonly { id: string; name: string }[]): TechStaging[] {
    return items.flatMap((x) => {
        const name = bible.find((b) => b.id === x.who)?.name;
        const p = people.find((q) => q.id === x.who) ?? (name ? people.find((q) => entityNameKey('character', q.name) === entityNameKey('character', name)) : undefined);
        return p ? [{ ...x, who: p.id }] : [];
    });
}

export interface StagingOptions {
    /** t_6b49b1b5: the 3D set's sharp area on this plan (sharpZoneForPlan). When the script leaves a choice (which
     *  booth, which stool, where "in the middle" is) the pick is the one inside it, nearest its middle. Never used
     *  when the script names WHICH one ("by the door" stays at the door). */
    sharp?: SharpZone | null;
}

/**
 * Where the screenplay places each person at the start of the scene. Only people the action lines PLACE are
 * returned. `taken` spreads several people over same-kind pieces (stools) and seats two at one booth.
 */
export function scriptStaging(actionLines: readonly StagedLine[], people: readonly { id: string; name: string }[], plan: FloorPlan, opts: StagingOptions = {}): ScriptSpot[] {
    const pieces = (plan.pieces ?? []) as RoomPiece[];
    const nouns = [...new Set(pieces.map((p) => headNoun(p.name)))];
    const sharp = opts.sharp && opts.sharp.polygon.length ? opts.sharp : undefined;
    const mid = centre(plan);
    const middle = middleSpot(plan, sharp);
    const out = new Map<string, ScriptSpot>();
    const used = new Map<string, number>();   // piece id → people already put there
    const taken = (): Point[] => [...out.values()].flatMap((s) => (s.spot ? [s.spot] : []));
    const face = (words: string | null | undefined) => { const m = words?.match(FACE); return m ? thingPoint(plan, m[1]) : null; };
    const seatIn = (p: { id: string; name: string }, s: Omit<ScriptSpot, 'id' | 'name'>) => out.set(p.id, { id: p.id, name: p.name, ...s });
    // just inside the door, a step toward the room's middle, facing in
    const inside = (who: readonly { id: string; name: string }[], door: RoomOpening, quote: string, faceAt: Point | null) => who.forEach((p, k) => {
        const at = openingMid(plan, door), L = dist(at, mid) || 1;
        const want = { x: at.x + ((mid.x - at.x) / L) * (0.8 + k * 0.7), y: at.y + ((mid.y - at.y) / L) * (0.8 + k * 0.7) };
        const spot = freeFloor(plan, want, taken()) ?? { x: round(want.x), y: round(want.y) };
        seatIn(p, { quote, where: `just inside the ${door.name}`, spot: { x: round(spot.x), y: round(spot.y) }, facingDeg: faceAt ? degToward(spot, faceAt) : degToward(spot, mid) });
    });
    const inMiddle = (who: readonly { id: string; name: string }[], quote: string, faceAt: Point | null) => who.forEach((p, k) => {
        // t_0683287c: the open floor nearest the middle (never on a stool row / inside a piece; ≥ 0.6 m from anyone)
        const want = { x: middle.x + (k - (who.length - 1) / 2) * 0.8, y: middle.y };
        const spot = freeFloor(plan, want, taken()) ?? { x: round(want.x), y: round(want.y) };
        seatIn(p, { quote, where: 'the middle of the room', spot, ...(faceAt ? { facingDeg: degToward(spot, faceAt) } : {}) });
    });
    // at / in / behind ONE of these pieces (they are the same kind of thing)
    const atPiece = (who: readonly { id: string; name: string }[], kind: readonly RoomPiece[], quote: string, faceAt: Point | null, q: Point | null, rel?: PlaceRelation, does?: TechStaging['does']) => {
        const behind = rel === 'behind';
        const seatWord = SEAT_WORDS.test(headNoun(kind[0].name));
        const onIt = rel === 'in' || rel === 'on' || rel === 'under';
        const seat = !behind && rel !== 'beside' && (seatWord || onIt);
        // Among equal choices: a seat someone already sits on goes last (t_0683287c: never two on one mark), then
        // fewest people already there, then the script's own qualifier ("by the window"); with no qualifier the 3D
        // set's sharp area decides (inside it first, then nearest its middle), else the room's middle; last, the
        // piece id. The qualifier always wins over the sharp area (never override the script).
        const crowded = (p: RoomPiece) => (seat && who.length === 1 && taken().some((t) => dist(t, p) < PERSON_GAP_M) ? 1 : 0);
        const inZ = (p: Point) => (sharp && inSharpZone(sharp, p) ? 0 : 1);
        const ranked = [...kind].sort((a, b) =>
            crowded(a) - crowded(b)
            || (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0)
            || (q ? dist(a, q) - dist(b, q)
                : sharp ? inZ(a) - inZ(b) || dist(a, sharp.middle) - dist(b, sharp.middle)
                : dist(a, mid) - dist(b, mid))
            || (a.id < b.id ? -1 : 1));
        const piece = ranked[0];
        const rect = pieceRect(piece);
        // two at one booth / table: on its two sides, across its depth (turned 90° / 270° = across its width)
        const pair = who.length > 1 && !behind && rel !== 'beside' && Math.max(rect.w, rect.d) > 1;
        who.forEach((p, k) => {
            let spot: Point;
            if (behind) {
                spot = behindSpot(plan, piece, mid, k - (who.length - 1) / 2, taken());
            } else if (pair) {
                const sign = k === 0 ? -1 : 1, along = piece.rot !== 90 && piece.rot !== 270;
                spot = along ? { x: piece.x, y: piece.y + sign * (rect.d / 4) } : { x: piece.x + sign * (rect.w / 4), y: piece.y };
            } else if (seat) {
                spot = rel ? insideSpot(plan, piece, taken()) : { x: piece.x, y: piece.y };
            } else {
                // t_0683287c: "at the piano" — the open floor right beside it, never inside it
                spot = freeFloor(plan, { x: piece.x, y: piece.y }, taken()) ?? { x: piece.x, y: piece.y };
            }
            spot = { x: round(spot.x), y: round(spot.y) };
            used.set(piece.id, (used.get(piece.id) ?? 0) + 1);
            const facingDeg = faceAt ? degToward(spot, faceAt)
                : pair ? degToward(spot, { x: piece.x, y: piece.y })
                : behind ? degToward(spot, mid)
                : !seat || (onIt && !insidePiece(piece, spot)) ? degToward(spot, piece) : undefined;
            seatIn(p, { quote, where: `${rel ?? 'at'} the ${piece.name}`, spot, ...(facingDeg !== undefined ? { facingDeg } : {}), ...(does ? { does } : {}) });
        });
    };
    const lines = actionLines.map((l) => (typeof l === 'string' ? { text: l, staging: [] as readonly TechStaging[] } : { text: l.text, staging: l.staging ?? [] }));
    const all = lines.flatMap((l, li) => sentences(l.text).map((s) => ({ s, li })));
    let done = -1;
    /** Step 5: what the read (or the director) says of this line, first. `moves` / `leaves` are never a start. */
    const stage = (li: number) => {
        const groups = new Map<string, TechStaging[]>();
        for (const x of lines[li].staging) {
            if (x.does === 'moves' || x.does === 'leaves' || (!x.place && x.does !== 'enters')) continue;
            const k = `${x.does === 'enters'}|${x.place?.relation}|${x.place?.noun.toLowerCase()}`;
            groups.set(k, [...(groups.get(k) ?? []), x]);
        }
        for (const xs of groups.values()) {
            const who = people.filter((p) => !out.has(p.id) && xs.some((x) => x.who === p.id));
            if (!who.length) continue;
            const { place, does, quote } = xs[0];
            const faceAt = face(sentences(lines[li].text).find((s) => s.toLowerCase().includes(quote.toLowerCase())));
            const t = place ? roomThing(plan, place.noun) : null;
            if (does === 'enters' || place?.relation === 'through') {
                const door = t?.opening ?? entranceOpening(quote, plan);
                if (door) { inside(who, door, quote, faceAt); continue; }
                if (!place || t) continue;
            }
            if (!place || t?.floor) continue;
            if (t?.middle) inMiddle(who, quote, faceAt);
            else if (t?.pieces) atPiece(who, t.pieces, quote, faceAt, qualifierPoint(lines[li].text, plan), place.relation, does);
            else if (t?.opening) {
                inside(who, t.opening, quote, faceAt);
                for (const p of who) out.set(p.id, { ...out.get(p.id)!, where: placeWordsOf({ noun: t.opening.name, relation: 'at' }), ...(does ? { does } : {}) });
            } else who.forEach((p) => seatIn(p, { quote, where: placeWordsOf(place), spot: null, missing: place.noun, relation: place.relation }));
        }
    };
    for (let si = 0; si < all.length; si++) {
        const { s, li } = all[si];
        while (done < li) stage(++done);
        // the word rules: only for someone this line has no staging of
        const said = new Set(lines[li].staging.filter((x) => x.by || x.place || x.does === 'enters').map((x) => x.who));
        const who = namesIn(s, people).filter((p) => !out.has(p.id) && !said.has(p.id));
        if (!who.length) continue;
        // facing: this sentence or the next one ("She watches the front door.")
        const nextS = all[si + 1]?.s;
        const faceAt = face(s.match(FACE) ? s : nextS && !namesIn(nextS, people).length ? nextS : null);
        if (MIDDLE.test(s)) { inMiddle(who, s, faceAt); continue; }
        const place = placeNoun(s, nouns);
        const door = !place && ENTERS.test(s) ? entranceOpening(s, plan) : null;
        if (door) { inside(who, door, s, faceAt); continue; }
        if (!place) {
            // a place the room has no piece for → say which, never invent ("by the jukebox")
            const lost = s.toLowerCase().match(new RegExp(`\\b(?:${PREP}) (?:a|an|the|his|her|their) ([a-z]+(?: [a-z]+)?)`));
            if (lost) who.forEach((p) => seatIn(p, { quote: s, where: lost[0], spot: null, missing: lost[1] }));
            continue;
        }
        atPiece(who, pieces.filter((p) => headNoun(p.name) === place.noun), s, faceAt, qualifierPoint(s, plan), place.behind ? 'behind' : undefined);
    }
    while (done < lines.length - 1) stage(++done);
    return [...out.values()];
}

/** t_0683287c: pieces a person may sit IN when the script names them (everything else: never inside). */
export const SEAT_WORDS = /^(?:booth|stool|chair|bench|seat|sofa|couch|armchair|banquette)$/;
/** Two people are never closer than this (metres). */
export const PERSON_GAP_M = 0.6;
const WALL_GAP = 0.3;

/** Is this spot open floor: inside no piece, `clear` metres from every piece, ≥ PERSON_GAP_M from the others? */
function openAt(plan: FloorPlan, p: Point, others: readonly Point[], clear: number): boolean {
    for (const pc of plan.pieces ?? []) {
        if (insidePiece(pc, p)) return false;
        if (clear > 0 && distToPiece(pc, p) < clear) return false;
    }
    return others.every((o) => dist(o, p) >= PERSON_GAP_M - 1e-9);
}

/** The open floor nearest `want`, inside the walls (and `keep`, when given). A person-sized gap first (0.3 m from
 *  every piece), then a tighter one, then any spot outside the pieces. null = no open floor at all. Deterministic:
 *  a 0.1 m grid, nearest first, ties by y then x. */
export function freeFloor(plan: FloorPlan, want: Point, others: readonly Point[], keep?: (p: Point) => boolean): Point | null {
    const r = roomBounds(plan);
    const inWalls = (p: Point) => p.x >= r.minX + WALL_GAP - 1e-9 && p.x <= r.maxX - WALL_GAP + 1e-9 && p.y >= r.minY + WALL_GAP - 1e-9 && p.y <= r.maxY - WALL_GAP + 1e-9;
    const ok = (p: Point, c: number) => inWalls(p) && (!keep || keep(p)) && openAt(plan, p, others, c);
    const w0 = { x: round(want.x), y: round(want.y) };
    const grid: Point[] = [];
    for (let x = Math.ceil((r.minX + WALL_GAP) * 10 - 1e-6); x <= Math.floor((r.maxX - WALL_GAP) * 10 + 1e-6); x++) {
        for (let y = Math.ceil((r.minY + WALL_GAP) * 10 - 1e-6); y <= Math.floor((r.maxY - WALL_GAP) * 10 + 1e-6); y++) grid.push({ x: x / 10, y: y / 10 });
    }
    grid.sort((a, b) => dist(a, want) - dist(b, want) || a.y - b.y || a.x - b.x);
    for (const c of [0.3, 0.15, 0]) {
        if (ok(w0, c)) return w0;
        const hit = grid.find((p) => ok(p, c));
        if (hit) return hit;
    }
    return null;
}

/** "Behind the counter": the far side from the room's middle, across its SHORT side (t_6e5c9cf8: a long counter
 *  down the room → behind it = across its width, never along its length); a square-ish piece keeps the old rule
 *  (the side facing away from the room's middle). t_0683287c: 0.5 m past the far edge when that is open floor,
 *  else the nearest open floor on that side within the piece's span, else right against its far edge (a kitchen
 *  built up against the counter leaves no aisle — the cook stands at the seam). `slot` spreads several people along it. */
function behindSpot(plan: FloorPlan, piece: RoomPiece, mid: Point, slot: number, others: readonly Point[]): Point {
    const rect = pieceRect(piece);
    const hx = rect.w / 2, hy = rect.d / 2;
    const long = Math.max(hx, hy) >= 1.5 * Math.min(hx, hy);
    const along = long ? hx > hy : Math.abs(piece.y - mid.y) >= Math.abs(piece.x - mid.x);
    if (along) {
        const sy = Math.sign(piece.y - mid.y || 1), edge = piece.y + sy * hy, x = piece.x + slot * 0.8;
        const keep = (p: Point) => (p.y - edge) * sy >= -1e-9 && (p.y - edge) * sy <= 1.5 && p.x >= rect.x && p.x <= rect.x + rect.w;
        return freeFloor(plan, { x, y: edge + sy * 0.5 }, others, keep) ?? { x, y: edge };
    }
    const sx = Math.sign(piece.x - mid.x || 1), edge = piece.x + sx * hx, y = piece.y + slot * 0.8;
    const keep = (p: Point) => (p.x - edge) * sx >= -1e-9 && (p.x - edge) * sx <= 1.5 && p.y >= rect.y && p.y <= rect.y + rect.d;
    return freeFloor(plan, { x: edge + sx * 0.5, y }, others, keep) ?? { x: edge, y };
}


/** Is this spot where the screenplay puts them? (No script spot = the script doesn't say → any spot is fine.) */
export function onScript(script: ScriptSpot | undefined, p: Point): boolean {
    return !script?.spot || dist(script.spot, p) <= SCRIPT_SPOT_TOLERANCE_M;
}
