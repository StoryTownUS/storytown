/* ═══════════════════════════════════════════════════════════════
   "Read the room" (t_6e5c9cf8): the room's doors, windows, counter, booths, stools… from its 3D set. PURE.

   roomReadPrompt(room)            the words sent with the two pictures (Axon's proven ask2.py prompt, numbers in)
   parseRoomAnswer(raw)            the AI's JSON → a checked RoomAnswer; loud (plain words) when it is not one
   landmarksToPlan(answer, room)   → the plan: the real walls (re-origined so West / North = 0), pieces and openings
                                   in the room-library shape (applyRoom lays them), `shift` for set3d.room camX/camY
   heightColour / heightMapDots / HEIGHT_MAP_PX_PER_M / HEIGHT_MAP_MARGIN_M   the top-down height map's maths
   panoAzimuths(widthPx)           where the yellow direction lines go on the 360° panorama

   Plan frame: x 0 (west) → w (east), y 0 (north, the Main picture's view) → d (south). A collider point
   (three.js metres, camera at 0,0) sits on the plan at (X + camX, Z + camY) — measure-room.ts.
   Re-origin: subtracting the West / North walls from every x / y AND from camX / camY keeps every point's place
   in the set (setCameraFor reads plan − corner − cam), so set backgrounds still line up.
   No React, no store, no network, no randomness. Same input = same answer.
   ═══════════════════════════════════════════════════════════════ */

import type { RoomOpeningKind, RoomSide } from '@/lib/coverage/types';
import type { LibraryOpening, LibraryPiece } from '@/lib/coverage/room-library';

/** The plan room the pictures are drawn for (set3d.room). */
export interface ReadRoomBox { w: number; d: number; camX: number; camY: number }

export type Confidence = 'high' | 'medium' | 'low';
export interface AnswerPiece { kind: string; label: string; x: number; y: number; w: number; d: number; rotDeg: number; confidence: Confidence }
export interface AnswerOpening { kind: RoomOpeningKind; label: string; wall: 'north' | 'east' | 'south' | 'west'; from: number; to: number; confidence: Confidence }
export interface RoomAnswer {
    walls: { west_x: number; east_x: number; north_y: number; south_y: number };
    pieces: AnswerPiece[];
    openings: AnswerOpening[];
    notes: string;
    /** Entries the answer had that could not be read (plain words) — said in the toast, never silently dropped. */
    skipped: string[];
}

const r2 = (v: number) => Math.round(v * 100) / 100 + 0;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const OPENING_KINDS: readonly RoomOpeningKind[] = ['door', 'window', 'big-window', 'arch'];
const WALLS = ['north', 'east', 'south', 'west'] as const;

/* ─── the prompt ─── */

/** The prompt (ask2.py, word for word, with this room's numbers). Picture 1 = panorama, picture 2 = height map. */
export function roomReadPrompt(room: ReadRoomBox): string {
    const n = (v: number) => String(r2(v));
    return `You are a film production designer drawing the floor plan of a real set for the director.
Two pictures of the SAME room:
1) A 360° panorama taken from one camera spot. Yellow lines = direction in degrees: 0 = FORWARD = plan north (up), -90 = left = plan west, +90 = right = plan east, ±180 = behind = plan south.
2) A top-down height map of the same 3D set in METRES. Blue numbers = metres. x goes 0 (west) → ${n(room.w)} (east), y goes 0 (north wall, top) → ${n(room.d)} (south wall, bottom). The blue dot is the panorama camera at x=${n(room.camX)}, y=${n(room.camY)}, looking north (up). Colours = height of things: green low (seats/stools), orange table/counter height, red tall. Empty = open floor.

Task: list the room's landmarks the director needs to block a scene: doors, windows, the counter, booths, stools, kitchen/grill, any partitions. Use the panorama to know WHAT and WHICH direction, the height map to know WHERE (metres). Only what you can actually see — never invent. Also tell me where the real walls are (the height map's outer box may include space outside the room: if the walls are clearly inside the box, say so).
List EACH booth and EACH stool as its own piece (the app seats two people per booth and one per stool), and each separate window. Count them in the panorama. Pieces must sit INSIDE the walls you give.
Return JSON only:
{"walls":{"west_x":n,"east_x":n,"north_y":n,"south_y":n},
 "pieces":[{"kind":"counter|booth|stool|table|kitchen-unit|shelf|any","label":"short name","x":n,"y":n,"w":n,"d":n,"rotDeg":0,"confidence":"high|medium|low"}],
 "openings":[{"kind":"door|window|big-window|arch","label":"...","wall":"north|south|east|west","from":n,"to":n,"confidence":"..."}],
 "notes":"one or two sentences"}
x,y = centre of the piece in metres; w along x, d along y (before rotation). Opening from/to = metres along that wall (x for north/south walls, y for east/west walls).`;
}

/* ─── the answer, checked ─── */

const conf = (v: unknown): Confidence => (v === 'low' || v === 'medium' ? v : 'high');

/** The AI's reply (a JSON string or an already-parsed object) → a RoomAnswer. Throws plain words when the reply is
 *  not JSON or misses walls / pieces / openings. A single entry that can't be read is skipped and NAMED in `skipped`. */
export function parseRoomAnswer(raw: unknown): RoomAnswer {
    let v: unknown = raw;
    if (typeof raw === 'string') {
        const t = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        try { v = JSON.parse(t); } catch { throw new Error('The room reader did not answer in the expected form (not JSON).'); }
    }
    if (!isObj(v)) throw new Error('The room reader did not answer in the expected form (no JSON object).');
    const w = v.walls;
    if (!isObj(w)) throw new Error('The room reader\'s answer has no walls.');
    const walls = { west_x: num(w.west_x), east_x: num(w.east_x), north_y: num(w.north_y), south_y: num(w.south_y) };
    if (Object.values(walls).some((x) => x === null)) throw new Error('The room reader\'s answer is missing a wall (west_x, east_x, north_y, south_y).');
    if (!Array.isArray(v.pieces)) throw new Error('The room reader\'s answer has no list of pieces.');
    if (!Array.isArray(v.openings)) throw new Error('The room reader\'s answer has no list of doors and windows.');
    const skipped: string[] = [];
    const pieces: AnswerPiece[] = [];
    v.pieces.forEach((p, i) => {
        const x = isObj(p) ? num(p.x) : null, y = isObj(p) ? num(p.y) : null;
        if (!isObj(p) || x === null || y === null) { skipped.push(`piece ${i + 1} (no spot)`); return; }
        const pw = num(p.w), pd = num(p.d);
        pieces.push({
            kind: String(p.kind ?? 'any').trim().toLowerCase() || 'any', label: String(p.label ?? '').trim(), x, y,
            w: pw !== null && pw > 0 ? pw : 0.6, d: pd !== null && pd > 0 ? pd : 0.6, rotDeg: num(p.rotDeg) ?? 0, confidence: conf(p.confidence),
        });
    });
    const openings: AnswerOpening[] = [];
    v.openings.forEach((o, i) => {
        const wall = isObj(o) ? String(o.wall ?? '').trim().toLowerCase() : '';
        const kind = isObj(o) ? String(o.kind ?? '').trim().toLowerCase() : '';
        const from = isObj(o) ? num(o.from) : null, to = isObj(o) ? num(o.to) : null;
        const label = isObj(o) ? String(o.label ?? '').trim() : '';
        if (!(WALLS as readonly string[]).includes(wall) || from === null || to === null) { skipped.push(`${label || kind || `opening ${i + 1}`} (no wall or place)`); return; }
        const k = (OPENING_KINDS as readonly string[]).includes(kind) ? kind as RoomOpeningKind : kind === 'archway' ? 'arch' : null;
        if (!k) { skipped.push(`${label || kind} (not a door, window or archway)`); return; }
        openings.push({ kind: k, label, wall: wall as AnswerOpening['wall'], from, to, confidence: conf(o.confidence) });
    });
    return { walls: walls as RoomAnswer['walls'], pieces, openings, notes: typeof v.notes === 'string' ? v.notes : '', skipped };
}

/* ─── the answer → the plan ─── */

/** The plain noun each kind is called by — the screenplay matcher (script-staging headNoun) reads the LAST word,
 *  so a name never ends in a number ("booth", never "booth 3"; the id tells them apart). */
const PIECE_NAMES: Readonly<Record<string, string>> = {
    booth: 'booth', stool: 'stool', counter: 'counter', 'kitchen-unit': 'kitchen', kitchen: 'kitchen', grill: 'grill',
    table: 'table', 'round-table': 'table', shelf: 'shelf', chair: 'chair', sofa: 'sofa', bench: 'bench', desk: 'desk', bed: 'bed',
};
const OPENING_NAMES: Readonly<Record<RoomOpeningKind, string>> = { door: 'door', window: 'window', 'big-window': 'big window', arch: 'archway' };
const SIDE_OF: Readonly<Record<AnswerOpening['wall'], RoomSide>> = { north: 'North', east: 'East', south: 'South', west: 'West' };

/** "Partition 2" → "partition"; "" → "piece". */
const plainLabel = (label: string, fallback: string): string => label.toLowerCase().replace(/[#\d]+/g, ' ').replace(/[^a-z' -]/g, ' ').replace(/\s+/g, ' ').trim() || fallback;
const lastWord = (s: string) => (s.trim().split(/\s+/).pop() ?? '').replace(/s$/, '');

export interface RoomPlanFromSet {
    /** The new room size (metres) and whether the AI's walls were used ('answer') or the measured box kept ('box'). */
    walls: { w: number; d: number; from: 'answer' | 'box' };
    /** set3d.room moves by this: camX − shift.x, camY − shift.y (and w / d = walls.w / walls.d). */
    shift: { x: number; y: number };
    /** The new set3d.room camera spot. */
    cam: { x: number; y: number };
    pieces: LibraryPiece[];
    openings: LibraryOpening[];
    /** Names of things the reader was not sure about (low confidence) — kept, said in the toast. */
    unsure: string[];
    skipped: string[];
    /** "10 booths, 21 stools, counter, kitchen, 2 doors, 6 windows" */
    words: string;
}

/** How far outside the measured box the AI's walls may sit (rounding) and still count as inside it. */
const WALL_TOL_M = 0.1;
/** A side shorter than this is no room — keep the measured box. */
const MIN_SIDE_M = 1;

/** The AI's answer → the plan, re-origined so the West / North walls are 0. See the header. */
export function landmarksToPlan(answer: RoomAnswer, room: ReadRoomBox): RoomPlanFromSet {
    if (!(room.w > 0 && room.d > 0)) throw new Error('The 3D set has no measured room size — set the size by hand.');
    const a = answer.walls;
    const inside = a.west_x >= -WALL_TOL_M && a.north_y >= -WALL_TOL_M && a.east_x <= room.w + WALL_TOL_M && a.south_y <= room.d + WALL_TOL_M
        && a.east_x - a.west_x >= MIN_SIDE_M && a.south_y - a.north_y >= MIN_SIDE_M;
    const box = inside
        ? { x0: Math.max(0, a.west_x), y0: Math.max(0, a.north_y), x1: Math.min(room.w, a.east_x), y1: Math.min(room.d, a.south_y) }
        : { x0: 0, y0: 0, x1: room.w, y1: room.d };
    const W = r2(box.x1 - box.x0), D = r2(box.y1 - box.y0);
    const shift = { x: r2(box.x0), y: r2(box.y0) };
    const unsure: string[] = [];

    const pieces: LibraryPiece[] = answer.pieces.map((p) => {
        const name = PIECE_NAMES[p.kind] ?? plainLabel(p.label, p.kind === 'any' ? 'piece' : plainLabel(p.kind, 'piece'));
        const rot = ((Math.round(p.rotDeg) % 360) + 360) % 360;
        const turned = rot === 90 || rot === 270;
        const fw = Math.min(turned ? p.d : p.w, W), fd = Math.min(turned ? p.w : p.d, D);
        const clamp = (v: number, half: number, len: number) => Math.min(len - half, Math.max(half, v));
        if (p.confidence === 'low') unsure.push(name);
        return {
            kind: p.kind, name,
            x: r2(clamp(p.x - shift.x, fw / 2, W)), y: r2(clamp(p.y - shift.y, fd / 2, D)),
            w: r2(turned ? fd : fw), d: r2(turned ? fw : fd), rot,
        };
    });

    const skipped = [...answer.skipped];
    const openings: LibraryOpening[] = [];
    for (const o of answer.openings) {
        const side = SIDE_OF[o.wall];
        const alongX = side === 'North' || side === 'South';
        const len = alongX ? W : D, off = alongX ? shift.x : shift.y;
        const lo = Math.max(0, Math.min(o.from, o.to) - off), hi = Math.min(len, Math.max(o.from, o.to) - off);
        const kindName = OPENING_NAMES[o.kind];
        const label = plainLabel(o.label, kindName);
        const name = lastWord(label) === lastWord(kindName) ? label : kindName;
        if (!(hi - lo > 0.05)) { skipped.push(`${name} (outside the walls)`); continue; }
        const m = (lo + hi) / 2;
        // RoomOpening.at = metres from the side's CLOCKWISE start: North from the West corner, East from the North
        // corner, South from the East corner, West from the South corner (types.ts)
        const at = side === 'North' || side === 'East' ? m : len - m;
        if (o.confidence === 'low') unsure.push(name);
        openings.push({ kind: o.kind, side, at: r2(at), w: r2(hi - lo), name });
    }
    return {
        walls: { w: W, d: D, from: inside ? 'answer' : 'box' }, shift,
        cam: { x: r2(room.camX - shift.x), y: r2(room.camY - shift.y) },
        pieces, openings, unsure: [...new Set(unsure)], skipped, words: landmarkWords(pieces, openings),
    };
}

/** "10 booths, 21 stools, counter, kitchen, 2 doors, 6 windows" — pieces in the order read, then doors, then windows. */
export function landmarkWords(pieces: readonly Pick<LibraryPiece, 'name'>[], openings: readonly Pick<LibraryOpening, 'name' | 'kind'>[]): string {
    const count = (names: string[]) => {
        const m = new Map<string, number>();
        for (const n of names) m.set(n, (m.get(n) ?? 0) + 1);
        return [...m].map(([n, k]) => (k === 1 ? n : `${k} ${/(s|sh|ch|x)$/.test(n) ? `${n}es` : n.endsWith('f') ? `${n.slice(0, -1)}ves` : `${n}s`}`));
    };
    const doors = openings.filter((o) => o.kind === 'door' || o.kind === 'arch').map((o) => o.name);
    const windows = openings.filter((o) => o.kind === 'window' || o.kind === 'big-window').map((o) => o.name);
    const parts = [...count(pieces.map((p) => p.name)), ...count(doors), ...count(windows)];
    return parts.length ? parts.join(', ') : 'nothing';
}

/* ─── the height map (drawn in the browser; the maths here) ─── */

export const HEIGHT_MAP_PX_PER_M = 50;
/** Space around the room on the height map (metres), like the proof's picture. */
export const HEIGHT_MAP_MARGIN_M = 1;
/** Points this close to the floor are floor; points this close under the ceiling are ceiling — neither is drawn. */
const FLOOR_SKIP_M = 0.05, CEILING_SKIP_M = 0.35;

/** Height above the floor → its colour (card: <0.6 green, 0.6–1.3 orange, 1.3–2.0 red, ≥2.0 grey). */
export function heightColour(h: number): string {
    if (h < 0.6) return '#2e9e44';
    if (h < 1.3) return '#f08c00';
    if (h < 2.0) return '#d62828';
    return '#8a8a8a';
}

export interface HeightDot { px: number; py: number; colour: string; h: number }

/**
 * The collider's points (three.js metres, floor height `floor`, room height `h`) → dots on the height-map picture:
 * pixel = (plan x + margin) × 50, (plan y + margin) × 50 with plan x = X + camX, plan y = Z + camY. Floor and
 * ceiling points are left out. One dot per pixel: the TALLEST thing there wins. Sorted low → high (tall drawn last).
 */
export function heightMapDots(pts: { X: ArrayLike<number>; Y: ArrayLike<number>; Z: ArrayLike<number>; floor: number }, room: ReadRoomBox & { h: number }): { widthPx: number; heightPx: number; dots: HeightDot[] } {
    const S = HEIGHT_MAP_PX_PER_M, M = HEIGHT_MAP_MARGIN_M;
    const widthPx = Math.ceil((room.w + 2 * M) * S), heightPx = Math.ceil((room.d + 2 * M) * S);
    const top = new Map<number, number>();
    for (let i = 0; i < pts.X.length; i++) {
        const hh = pts.Y[i] - pts.floor;
        if (hh < FLOOR_SKIP_M || hh > room.h - CEILING_SKIP_M) continue;
        const px = Math.floor((pts.X[i] + room.camX + M) * S), py = Math.floor((pts.Z[i] + room.camY + M) * S);
        if (px < 0 || py < 0 || px >= widthPx || py >= heightPx) continue;
        const k = py * widthPx + px;
        if (!(hh <= (top.get(k) ?? -Infinity))) top.set(k, hh);
    }
    const dots = [...top].map(([k, hh]) => ({ px: k % widthPx, py: Math.floor(k / widthPx), h: r2(hh), colour: heightColour(hh) }))
        .sort((a, b) => a.h - b.h || a.py - b.py || a.px - b.px);
    return { widthPx, heightPx, dots };
}

/* ─── the panorama's direction lines ─── */

/** Yellow lines every 30° on the equirectangular panorama (centre = 0 FORWARD). x in pixels; the four main ones
 *  carry plan words. */
export function panoAzimuths(widthPx: number): { deg: number; x: number; label: string }[] {
    const out: { deg: number; x: number; label: string }[] = [];
    for (let deg = -180; deg < 180; deg += 30) {
        const label = deg === 0 ? '0 FORWARD (plan north, up)' : deg === -90 ? '-90 LEFT (plan west)' : deg === 90 ? '+90 RIGHT (plan east)' : deg === -180 ? '180 BEHIND (plan south)' : String(deg);
        out.push({ deg, x: Math.round(((deg + 180) / 360) * widthPx), label });
    }
    return out;
}
