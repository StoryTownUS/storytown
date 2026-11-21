/* ═══════════════════════════════════════════════════════════════
   Floor plan (Blueprint look): what KIND of thing a room piece is, for DRAWING only.
   A saved RoomPiece has no kind field — only its plain `name` (room-landmarks PIECE_NAMES / the room library
   write "booth", "stool", "counter", "kitchen", "table"…). So the kind is read from the name's LAST word, the
   same way script-staging reads a piece's noun. Unknown names → 'other' (drawn as a plain rounded box).
   Also the group words under the plan ("10 booths", "counter · 17 stools"). Pure.
   ═══════════════════════════════════════════════════════════════ */

import type { RoomPiece } from './types';

export type PieceKind = 'booth' | 'stool' | 'counter' | 'zone' | 'table' | 'seat' | 'other';

const KIND_WORDS: readonly [PieceKind, RegExp][] = [
    ['booth', /^(?:booth|banquette)s?$/],
    ['stool', /^stools?$/],
    ['counter', /^(?:counter|bar|bartop|countertop)s?$/],
    ['zone', /^(?:kitchen|kitchen-unit|grill|stove|pantry|storage|stage|dancefloor)s?$/],
    ['table', /^tables?$/],
    ['seat', /^(?:chair|armchair|sofa|couch|bench|seat|pew)e?s?$/],
];

/** "corner booth" → booth · "long counter" → counter · "jukebox" → other. */
export function pieceKindOf(name: string): PieceKind {
    const last = name.trim().toLowerCase().split(/\s+/).pop() ?? '';
    return KIND_WORDS.find(([, re]) => re.test(last))?.[0] ?? 'other';
}

/** A table drawn round: "round table", or a square-ish footprint. */
export const isRoundTable = (pc: Pick<RoomPiece, 'name' | 'w' | 'd'>): boolean =>
    /\bround\b/i.test(pc.name) || (!!pc.w && !!pc.d && Math.abs(pc.w - pc.d) < 0.15 && pc.w <= 1.4);

const PLURAL: Readonly<Record<string, string>> = { bench: 'benches', couch: 'couches', shelf: 'shelves' };
const plural = (noun: string) => PLURAL[noun] ?? `${noun}s`;
const nounOf = (name: string) => name.trim().toLowerCase().split(/\s+/).pop() ?? 'piece';

export interface PieceGroup {
    /** "10 booths" · "counter · 17 stools" · "jukebox" */
    words: string;
    /** Piece ids in the group (by id, never position). */
    ids: string[];
}

/** One label per kind of thing: same noun → "N nouns"; one → its name. Stools join the counter's label
 *  when the room has exactly one counter ("counter · 17 stools"). Order = first appearance. */
export function pieceGroups(pieces: readonly Pick<RoomPiece, 'id' | 'name'>[]): PieceGroup[] {
    const byNoun = new Map<string, Pick<RoomPiece, 'id' | 'name'>[]>();
    for (const pc of pieces) {
        const n = nounOf(pc.name);
        byNoun.set(n, [...(byNoun.get(n) ?? []), pc]);
    }
    const words = (list: Pick<RoomPiece, 'name'>[]) => (list.length === 1 ? list[0].name : `${list.length} ${plural(nounOf(list[0].name))}`);
    const counters = [...byNoun.values()].filter((l) => pieceKindOf(l[0].name) === 'counter');
    const stools = [...byNoun.values()].filter((l) => pieceKindOf(l[0].name) === 'stool');
    const out: PieceGroup[] = [];
    for (const list of byNoun.values()) {
        const kind = pieceKindOf(list[0].name);
        if (kind === 'stool' && counters.length === 1 && counters[0].length === 1) continue;
        if (kind === 'counter' && list.length === 1 && stools.length === 1) {
            out.push({ words: `${list[0].name} · ${words(stools[0])}`, ids: [...list, ...stools[0]].map((p) => p.id) });
            continue;
        }
        out.push({ words: words(list), ids: list.map((p) => p.id) });
    }
    return out;
}
