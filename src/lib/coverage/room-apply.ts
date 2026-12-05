/* ═══════════════════════════════════════════════════════════════
   Coverage §23/§24 — lay one of the ready rooms onto a scene's floor plan (PURE).

   applyRoom(cov, roomId)        the new SceneCoverage (throws on an unknown room)
   applyRoomReport(cov, roomId)  the same + what it did, in plain words (who was kept inside, lights left off)
   roomReplaceQuestion(cov)      words for "this replaces things you placed" — null when nothing would be lost
   roomOfPlan / roomChoices      the picked room / the pick-list (inside rooms first for INT, outside for EXT)
   setLibraryRoom(src)           t_49edd6c1: the room MEASURED from a location's 3D set = one more room source
                                 (id `set:<locationId>`, "From the 3D set", w/d + setting only — no pieces, doors,
                                 windows or lights; side words empty). applyRoomReport / roomReplaceQuestion take it as `setRoom`.

   The floor plan is the PLACE (size, the four sides, doors, windows, pieces). The room's lights are kept
   as the plan's STARTING lights (the Blocking diagram draws them). Actors and cameras stay where they
   are — kept inside the walls when the room is smaller (said in `clamped`). No AI, no randomness.
   ═══════════════════════════════════════════════════════════════ */

import { LIGHT_KINDS, type Actor, type PlanSetting, type FloorPlan, type LightKind, type Point, type RoomLight, type RoomOpening, type RoomPiece, type RoomSide } from './types';
import type { SceneCoverage } from './model';
import { defaultFloorPlan, defaultRoomSize, hasRoom, hasSpot, roomBounds } from './blocking';
import { COMPASS_SIDES, compassOfDeg, northDegOf, rectSides, sceneSettingOf, type Box, type CompassSide } from './compass';
import { ROOM_LIBRARY, ROOM_SHELF, type LibraryLight, type LibraryOpening, type LibraryPiece, type LibraryRoom } from './room-library';
import { lightPreset, presetOfLight } from './light-library';

/** Room things laid by applyRoom carry this id prefix; anything else was placed by the director. */
export const ROOM_ID_PREFIX = 'room-';
/** People and cameras stay this far from a wall (same as the blocking's wall margin). */
const KEEP_IN_M = 0.3;
/** A light on a side / in an opening stands this far inside the room. */
const LIGHT_IN_M = 0.3;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const SIDES: readonly RoomSide[] = ['North', 'East', 'South', 'West'];
/** The way straight INTO the room from each side (plan degrees: 0 = +x, 90 = down the plan). */
const INTO_ROOM: Readonly<Record<RoomSide, number>> = { North: 90, East: 180, South: 270, West: 0 };

/** One ready room by id, or null. `setRoom` (a location's measured 3D set room) answers its own `set:` id. */
export function libraryRoom(roomId: string, setRoom?: LibraryRoom | null): LibraryRoom | null {
    if (setRoom && setRoom.id === roomId) return setRoom;
    return ROOM_LIBRARY.find((r) => r.id === roomId) ?? null;
}

/* ─── t_49edd6c1: the room measured from a location's 3D set ─── */

/** A set room's id = `set:<locationId>`. */
export const SET_ROOM_PREFIX = 'set:';
/** Its name in the Ready room list and in every word. */
export const SET_ROOM_NAME = 'From the 3D set';
export const setRoomId = (locationId: string): string => `${SET_ROOM_PREFIX}${locationId}`;
export const isSetRoomId = (roomId: string | null | undefined): boolean => !!roomId && roomId.startsWith(SET_ROOM_PREFIX);

/** "7.7 × 20.2 m" (one decimal, the way the list and the toast say it). */
export function setRoomSizeWords(room: { w: number; d: number }): string {
    const r1 = (v: number) => Math.round(v * 10) / 10;
    return `${r1(room.w)} × ${r1(room.d)} m`;
}

/** The list label: "From the 3D set (7.7 × 20.2 m)". */
export const setRoomLabel = (room: { w: number; d: number }): string => `${SET_ROOM_NAME} (${setRoomSizeWords(room)})`;

/** A location's measured set room as a room source: size + setting, and what "Read the room" found (t_6e5c9cf8:
 *  `read` pieces / doors / windows) — nothing invented (no lights; the four sides' words empty). Loud on a size
 *  that is not a real room. */
export function setLibraryRoom(src: { locationId: string; w: number; d: number; setting: PlanSetting; read?: { pieces: readonly LibraryPiece[]; openings: readonly LibraryOpening[] } }): LibraryRoom {
    if (!(src.w > 0 && src.d > 0)) throw new Error('The 3D set has no measured room size — set the size by hand.');
    return {
        id: setRoomId(src.locationId), name: SET_ROOM_NAME, setting: src.setting, w: src.w, d: src.d, keywords: [],
        walls: { North: '', East: '', South: '', West: '' }, openings: src.read?.openings ?? [], pieces: src.read?.pieces ?? [], lights: [],
    };
}

/** t_49edd6c1: may the 3D set's room be laid on this plan WITHOUT asking? Only a plan that has no room yet:
 *  no room picked, nothing the director placed, no side words typed, and either no walls or the untouched
 *  default size for this heading. Anything the director did → false (the room is theirs; the list asks). */
export function planWaitsForSetRoom(plan: FloorPlan, heading: string | null | undefined): boolean {
    if (plan.roomId) return untouchedHeadingRoom(plan);
    if (placedByDirector(plan).length) return false;
    if (plan.walls.some((w) => (w.description ?? '').trim())) return false;
    if (!hasRoom(plan)) return true;
    const b = roomBounds(plan), def = defaultRoomSize(heading);
    return Math.abs(b.maxX - b.minX - def.widthM) < 0.01 && Math.abs(b.maxY - b.minY - def.depthM) < 0.01;
}

const rectOf = (p: FloorPlan) => { const b = roomBounds(p); return [b.minX, b.minY, b.maxX, b.maxY, p.walls.map((w) => w.description ?? '').sort()]; };

/** A room the heading picked, exactly as it was laid (by day or by night): nothing of it is the director's yet. */
function untouchedHeadingRoom(plan: FloorPlan): boolean {
    if (plan.roomFrom !== 'heading' || !roomOfPlan(plan)) return false;
    const bare: SceneCoverage = { sceneId: '', floorPlan: { id: plan.id, walls: [], actors: [] }, setups: [], lines: [], actorPositions: {} };
    // by id: an undo puts things back in another order
    const byId = (xs: readonly { id: string }[] | undefined) => [...(xs ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map((x) => JSON.stringify(x, Object.keys(x).sort()));
    const of = (p: FloorPlan) => JSON.stringify([rectOf(p), byId(p.pieces), byId(p.openings), byId(p.lights), p.setting, p.northDeg ?? 0]);
    return [false, true].some((night) => of(applyRoom(bare, plan.roomId!, null, { night }).floorPlan) === of(plan));
}

/** Step 5 (R6): the ready room a scene heading means — its `keywords` as whole words, the longest one wins, then the
 *  library's order; only a room on the heading's side of the door (EXT. DINER is not the diner). null = none. */
export function roomForHeading(heading: string | null | undefined): LibraryRoom | null {
    const words = (t: string) => ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
    const place = words(heading ?? ''), setting = sceneSettingOf(heading);
    let best: { room: LibraryRoom; n: number } | null = null;
    for (const room of ROOM_LIBRARY) if (room.setting === setting) for (const k of room.keywords) {
        if (place.includes(words(k)) && k.length > (best?.n ?? 0)) best = { room, n: k.length };
    }
    return best?.room ?? null;
}

/** The scene with the heading's ready room laid by the SAME applyRoom the room picker uses (night light and all). */
export function layHeadingRoom(cov: SceneCoverage, scene: { id: string; heading?: string | null }, room: { id: string; night: boolean }): SceneCoverage {
    const next = applyRoom({ ...cov, floorPlan: defaultFloorPlan(scene) }, room.id, null, { night: room.night });
    return { ...next, floorPlan: { ...next.floorPlan, roomFrom: 'heading' } };
}

/** The room a plan was laid from (null = none picked, or an id no longer in the library). */
export function roomOfPlan(plan: Pick<FloorPlan, 'roomId'>): LibraryRoom | null {
    return plan.roomId ? libraryRoom(plan.roomId) : null;
}

/** The pick-list: all 20, the scene's kind first (inside rooms for an Interior plan, outside for Exterior), each by name. */
export function roomChoices(setting: 'interior' | 'exterior'): { id: string; name: string; setting: 'interior' | 'exterior' }[] {
    const byName = [...ROOM_LIBRARY].sort((a, b) => a.name.localeCompare(b.name));
    return [...byName.filter((r) => r.setting === setting), ...byName.filter((r) => r.setting !== setting)]
        .map((r) => ({ id: r.id, name: r.name, setting: r.setting }));
}

/** A point on a side, `at` metres from its clockwise start (room-library.ts). */
export function sidePoint(box: Box, side: RoomSide, at: number): Point {
    switch (side) {
        case 'North': return { x: box.minX + at, y: box.minY };
        case 'East': return { x: box.maxX, y: box.minY + at };
        case 'South': return { x: box.maxX - at, y: box.maxY };
        default: return { x: box.minX, y: box.maxY - at };
    }
}

/** How long a side is (metres). */
export function sideLength(box: Box, side: RoomSide): number {
    return side === 'North' || side === 'South' ? box.maxX - box.minX : box.maxY - box.minY;
}

/** The two ends of an opening on its side (for drawing a gap). */
export function openingEnds(box: Box, o: Pick<RoomOpening, 'side' | 'at' | 'w'>): [Point, Point] {
    return [sidePoint(box, o.side, o.at - o.w / 2), sidePoint(box, o.side, o.at + o.w / 2)];
}

/** Things on the plan the director placed (not laid by a room): their plain names. */
export function placedByDirector(plan: FloorPlan): string[] {
    const mine = <T extends { id: string; name: string }>(xs: readonly T[] | undefined) => (xs ?? []).filter((x) => !x.id.startsWith(ROOM_ID_PREFIX)).map((x) => x.name);
    return [...mine(plan.pieces), ...mine(plan.lights), ...mine(plan.openings)];
}

/** null = picking a room loses nothing the director placed; else the question to ask first, in plain words. */
export function roomReplaceQuestion(cov: SceneCoverage, roomId: string, setRoom?: LibraryRoom | null): string | null {
    const room = libraryRoom(roomId, setRoom);
    if (!room) throw new Error(`There is no ready room "${roomId}".`);
    const names = placedByDirector(cov.floorPlan);
    if (names.length === 0) return null;
    const list = [...new Set(names)].join(', ');
    return `Picking the ${isSetRoomId(room.id) ? 'room from the 3D set' : room.name} replaces the ${names.length === 1 ? 'piece' : `${names.length} things`} you placed in this room (${list}). Replace ${names.length === 1 ? 'it' : 'them'}?`;
}

export interface ApplyRoomReport {
    next: SceneCoverage;
    /** People and cameras moved to stay inside the smaller room (plain names: "Maya", "camera 1A"). */
    clamped: string[];
    /** Lights the room file has but switched off — not added (their names). */
    lightsOff: string[];
    /** Sides whose words the director typed — kept (North / East / …). */
    keptSideWords: RoomSide[];
}

/** Lay a ready room onto the scene (a NEW object; the input is never changed). Throws on an unknown room. */
export function applyRoom(cov: SceneCoverage, roomId: string, setRoom?: LibraryRoom | null, opts: { night?: boolean } = {}): SceneCoverage {
    return applyRoomReport(cov, roomId, setRoom, opts).next;
}

/** shot-agrees-words: a ready room's daylight in a NIGHT scene = the library's moonlight, at the same window. */
function moonlit(l: RoomLight): RoomLight {
    const p = lightPreset('moonlight');
    const { above: _a, ...rest } = l;
    void _a;
    return { ...rest, name: p.name, preset: p.id, kind: p.kind, warmth: p.warmth, quality: p.quality };
}

/** `night` = the scene's heading says NIGHT: window daylight is laid as moonlight (lamps stay as the room has them). */
export function applyRoomReport(cov: SceneCoverage, roomId: string, setRoom?: LibraryRoom | null, opts: { night?: boolean } = {}): ApplyRoomReport {
    const room = libraryRoom(roomId, setRoom);
    if (!room) throw new Error(`There is no ready room "${roomId}". Pick one of: ${ROOM_LIBRARY.map((r) => r.name).join(', ')}.`);
    // t_6e5c9cf8: a room read from the set was re-origined — every spot moves with it (same place in the set)
    if (room.shift && (room.shift.x || room.shift.y)) cov = shiftCoverage(cov, -room.shift.x, -room.shift.y);
    const { roomFrom: _from, ...plan } = cov.floorPlan;
    void _from;
    // the room keeps the plan's corner (old plans may not start at 0,0); an empty plan starts at 0,0
    const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]), ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
    const ox = xs.length ? Math.min(...xs) : 0, oy = ys.length ? Math.min(...ys) : 0;
    const box: Box = { minX: ox, minY: oy, maxX: r3(ox + room.w), maxY: r3(oy + room.d) };

    // ── the four sides: the director's typed words WIN; words a room laid are replaced ──
    const before = roomOfPlan(plan);
    const desc: Record<number, string> = {};
    const keptSideWords: RoomSide[] = [];
    COMPASS_SIDES.forEach((s, i) => {
        const w = plan.walls.find((x) => x.id === s.id || x.id === s.wallId);
        const typed = w?.description?.trim() ?? '';
        const fromRoom = before ? before.walls[s.name] : null;
        if (typed && typed !== fromRoom) { desc[i] = typed; keptSideWords.push(s.name); }
        else desc[i] = room.walls[s.name];
    });
    const walls = rectSides(box, room.setting, desc);

    const pieces: RoomPiece[] = room.pieces.map((p, i) => ({
        id: `${ROOM_ID_PREFIX}piece-${room.id}-${i + 1}`, name: p.name,
        x: r3(ox + p.x), y: r3(oy + p.y), w: p.w, d: p.d, ...(p.rot ? { rot: p.rot } : {}),
    }));
    const openings: RoomOpening[] = room.openings.map((o, i) => ({
        id: `${ROOM_ID_PREFIX}opening-${room.id}-${i + 1}`, kind: o.kind, side: o.side, at: o.at, w: o.w, name: o.name,
    }));
    const lightsOff: string[] = [];
    const lights: RoomLight[] = [];
    room.lights.forEach((l, i) => {
        if (!l.on) { lightsOff.push(l.name); return; }
        const laid = lightOf(room, l, `${ROOM_ID_PREFIX}light-${room.id}-${i + 1}`, box, openings);
        lights.push(opts.night && laid.kind === 'sun' ? moonlit(laid) : laid);
    });

    const nextPlan: FloorPlan = {
        ...plan, walls, setting: room.setting, northDeg: plan.northDeg ?? 0, roomId: room.id, pieces, openings, lights,
    };

    // ── people and cameras stay where they are; kept inside the walls when the room is smaller ──
    const clamped: string[] = [];
    const keep = (p: Point, m = 0): Point => ({
        x: r3(Math.min(box.maxX - m, Math.max(box.minX + m, p.x))),
        y: r3(Math.min(box.maxY - m, Math.max(box.minY + m, p.y))),
    });
    const moved = (a: Point, b: Point) => Math.abs(a.x - b.x) > 1e-9 || Math.abs(a.y - b.y) > 1e-9;
    const actorPositions: Record<string, Actor> = {};
    for (const id of Object.keys(cov.actorPositions).sort()) {
        const a = cov.actorPositions[id], k = keep(a, KEEP_IN_M);
        if (moved(a, k)) { clamped.push(a.name || id); actorPositions[id] = { ...a, ...k }; }
        else actorPositions[id] = a;
    }
    const setups = cov.setups.map((s) => {
        if (!hasSpot(s)) return s;
        const k = keep(s, KEEP_IN_M), aim = keep(s.aim);
        if (!moved(s, k) && !moved(s.aim, aim)) return s;
        if (moved(s, k)) clamped.push(`camera ${s.label}`);
        return { ...s, ...k, aim };
    });
    const next: SceneCoverage = { ...cov, floorPlan: nextPlan, actorPositions, setups };
    if (cov.groupAreas) {
        const ga: NonNullable<SceneCoverage['groupAreas']> = {};
        for (const g of Object.keys(cov.groupAreas).sort()) ga[g] = { ...cov.groupAreas[g], points: cov.groupAreas[g].points.map((p) => keep(p)) };
        next.groupAreas = ga;
    }
    if (cov.paths) next.paths = cov.paths.map((p) => ({ ...p, start: keep(p.start), end: keep(p.end) }));
    if (cov.cameraMoves) {
        const cm: NonNullable<SceneCoverage['cameraMoves']> = {};
        for (const id of Object.keys(cov.cameraMoves).sort()) {
            const m = cov.cameraMoves[id];
            cm[id] = {
                ...m,
                ...(m.start ? { start: { ...m.start, ...keep(m.start, KEEP_IN_M), aim: keep(m.start.aim) } } : {}),
                end: { ...m.end, ...keep(m.end, KEEP_IN_M), aim: keep(m.end.aim) },
            };
        }
        next.cameraMoves = cm;
    }
    if (cov.actorMoves) {
        const am: NonNullable<SceneCoverage['actorMoves']> = {};
        for (const line of Object.keys(cov.actorMoves).sort()) {
            const per: Record<string, (typeof cov.actorMoves)[string][string]> = {};
            for (const a of Object.keys(cov.actorMoves[line]).sort()) per[a] = { ...cov.actorMoves[line][a], ...keep(cov.actorMoves[line][a], KEEP_IN_M) };
            am[line] = per;
        }
        next.actorMoves = am;
    }
    if (cov.actorStarts) {
        const as: NonNullable<SceneCoverage['actorStarts']> = {};
        for (const line of Object.keys(cov.actorStarts).sort()) {
            const per: Record<string, (typeof cov.actorStarts)[string][string]> = {};
            for (const a of Object.keys(cov.actorStarts[line]).sort()) per[a] = { ...cov.actorStarts[line][a], ...keep(cov.actorStarts[line][a], KEEP_IN_M) };
            as[line] = per;
        }
        next.actorStarts = as;
    }
    return { next, clamped, lightsOff, keptSideWords };
}

/** t_6e5c9cf8: every spot in the scene moved by (dx, dy) — people, cameras and their aims, moves, starts, group
 *  areas, walk-throughs, the plan's lights and pieces. The walls stay (applyRoom lays them from the plan's corner).
 *  A NEW object; ids kept. */
export function shiftCoverage(cov: SceneCoverage, dx: number, dy: number): SceneCoverage {
    const mv = <T extends Point>(p: T): T => ({ ...p, x: r3(p.x + dx), y: r3(p.y + dy) });
    const per = <V,>(rec: Record<string, V>, f: (v: V) => V): Record<string, V> => Object.fromEntries(Object.keys(rec).sort().map((k) => [k, f(rec[k])]));
    const plan = cov.floorPlan;
    const next: SceneCoverage = {
        ...cov,
        floorPlan: {
            ...plan, actors: plan.actors.map(mv),
            ...(plan.lights ? { lights: plan.lights.map(mv) } : {}),
            ...(plan.pieces ? { pieces: plan.pieces.map(mv) } : {}),
        },
        actorPositions: per(cov.actorPositions, mv),
        setups: cov.setups.map((s) => (hasSpot(s) ? { ...mv(s), aim: mv(s.aim) } : s)),
    };
    if (cov.groupAreas) next.groupAreas = per(cov.groupAreas, (g) => ({ ...g, points: g.points.map(mv) }));
    if (cov.paths) next.paths = cov.paths.map((p) => ({ ...p, start: mv(p.start), end: mv(p.end) }));
    if (cov.cameraMoves) next.cameraMoves = per(cov.cameraMoves, (m) => ({ ...m, ...(m.start ? { start: { ...mv(m.start), aim: mv(m.start.aim) } } : {}), end: { ...mv(m.end), aim: mv(m.end.aim) } }));
    if (cov.actorMoves) next.actorMoves = per(cov.actorMoves, (line) => per(line, mv));
    if (cov.actorStarts) next.actorStarts = per(cov.actorStarts, (line) => per(line, mv));
    return next;
}

/** One room light → a plan light: its spot, else the opening it comes through, else its side, else over the room. */
function lightOf(room: LibraryRoom, l: LibraryLight, id: string, box: Box, openings: readonly RoomOpening[]): RoomLight {
    const shelf = ROOM_SHELF.lights[l.kind];
    const mid = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
    let at: Point, aimDeg: number, above = l.above ?? shelf?.above ?? false;
    const through = l.through ? room.openings.filter((o) => o.name === l.through) : [];
    if (l.x !== undefined && l.y !== undefined) {
        at = { x: box.minX + l.x, y: box.minY + l.y };
        aimDeg = Math.hypot(mid.x - at.x, mid.y - at.y) < 0.05 ? 90 : Math.atan2(mid.y - at.y, mid.x - at.x) * 180 / Math.PI;
    } else if (through.length) {
        const side = through[0].side;
        const along = through.filter((o) => o.side === side).reduce((s, o) => s + o.at, 0) / through.filter((o) => o.side === side).length;
        at = inward(sidePoint(box, side, along), side);
        aimDeg = INTO_ROOM[side];
    } else if (l.side && SIDES.includes(l.side)) {
        at = inward(sidePoint(box, l.side, sideLength(box, l.side) / 2), l.side);
        aimDeg = INTO_ROOM[l.side];
    } else {
        at = mid; aimDeg = 90; above = true;      // no spot, side or opening: a light over the whole room
    }
    const colour = l.colour ?? shelf?.colour;
    // cov-lights: the window it comes through = the one of those windows nearest the light's spot (by id, never position)
    const win = l.x === undefined && through.length ? nearestWindow(openings.filter((o) => o.name === l.through && isWindow(o)), box, at) : null;
    return {
        id, name: l.name, x: r3(at.x), y: r3(at.y), aimDeg: r3(((aimDeg % 360) + 360) % 360),
        ...(above ? { above: true } : {}),
        ...(colour === 'warm' || colour === 'cool' ? { warmth: colour } : {}),
        ...(shelf ? { quality: shelf.quality } : {}),
        ...(isLightKind(l.kind) ? { kind: l.kind } : {}),
        ...(win ? { windowId: win.id } : {}),
    };
}

/* ─── cov-lights: sun / moonlight through a window ─── */

export const isLightKind = (v: unknown): v is LightKind => typeof v === 'string' && (LIGHT_KINDS as readonly string[]).includes(v);
/** A window (a door or an archway is not a window). */
export const isWindow = (o: Pick<RoomOpening, 'kind'>): boolean => o.kind === 'window' || o.kind === 'big-window';
/** Sun and moon come in from outside (through a window). */
export const comesThroughWindow = (k: LightKind | null | undefined): boolean => k === 'sun' || k === 'moon';

/** Outward from the room through each North-up slot, plan degrees (0° = +x, 90° = down the plan). */
const OUT_OF_ROOM: Readonly<Record<RoomSide, number>> = { North: 270, East: 0, South: 90, West: 180 };

/** The compass side a window is in, with the plan's compass turn (`RoomOpening.side` is the North-up slot). */
export function openingCompass(plan: Pick<FloorPlan, 'northDeg'>, o: Pick<RoomOpening, 'side'>): CompassSide {
    return compassOfDeg(OUT_OF_ROOM[o.side], northDegOf(plan));
}

function planBox(plan: FloorPlan): Box {
    if (!plan.walls.length) throw new Error('This scene has no room yet — pick or draw a room on the Floor plan first.');
    const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]), ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Where a light coming through this window stands (just inside it) and which way it shines (into the room). */
export function windowLightSpot(plan: FloorPlan, o: RoomOpening): { x: number; y: number; aimDeg: number } {
    const p = inward(sidePoint(planBox(plan), o.side, o.at), o.side);
    return { x: r3(p.x), y: r3(p.y), aimDeg: INTO_ROOM[o.side] };
}

function nearestWindow(ws: readonly RoomOpening[], box: Box, at: Point): RoomOpening | null {
    let best: RoomOpening | null = null, bestD = Infinity;
    for (const o of [...ws].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        const m = sidePoint(box, o.side, o.at), d = Math.hypot(m.x - at.x, m.y - at.y);
        if (d < bestD - 1e-9) { best = o; bestD = d; }
    }
    return best;
}

/** What a light is and the window it comes through: saved on the light; else read from the ready room it came
 *  from (old saves); else from its name ("sun / daylight" → sun, "moonlight" → moon). A window id no longer in
 *  the room → no window (the words then name no window). */
export function lightSourceOf(plan: FloorPlan, light: RoomLight): { kind: LightKind | null; window: RoomOpening | null } {
    const room = roomOfPlan(plan);
    const m = room ? new RegExp(`^${ROOM_ID_PREFIX}light-${room.id}-(\\d+)$`).exec(light.id) : null;
    const fromRoom = m && room ? room.lights[Number(m[1]) - 1] ?? null : null;
    const named: LightKind | null = /\b(sun|sunlight|daylight)\b/i.test(light.name) ? 'sun' : /\bmoon(light)?\b/i.test(light.name) ? 'moon' : null;
    const kind: LightKind | null = light.kind ?? (fromRoom && isLightKind(fromRoom.kind) ? fromRoom.kind : null) ?? named;
    const openings = plan.openings ?? [];
    let window: RoomOpening | null = null;
    if (light.windowId) window = openings.find((o) => o.id === light.windowId) ?? null;
    else if (fromRoom?.through && fromRoom.x === undefined && plan.walls.length) {
        window = nearestWindow(openings.filter((o) => o.name === fromRoom.through && isWindow(o)), planBox(plan), light);
    }
    return { kind, window };
}

/** Link a light to a window (sun / moonlight comes through it) or unlink it (`windowId` null). Linked: it is the
 *  sun unless already the moon, and it stands just inside that window shining into the room. The button (Blocking
 *  → Lights → window) and the AD (placeFloorPlanThing throughWindow) both call this. Pure; loud on a bad window. */
export function lightThroughWindow(plan: FloorPlan, light: RoomLight, windowId: string | null): RoomLight {
    if (windowId === null) {
        const { windowId: _gone, ...rest } = light;
        void _gone;
        return rest;
    }
    const o = (plan.openings ?? []).find((x) => x.id === windowId);
    if (!o) throw new Error('That window is not in this room.');
    if (!isWindow(o)) throw new Error(`The ${o.name} is not a window — light comes in through a window.`);
    const spot = windowLightSpot(plan, o);
    const kind: LightKind = light.kind === 'moon' ? 'moon' : 'sun';
    const name = /^(light|lamp)$/i.test(light.name.trim()) || !comesThroughWindow(light.kind ?? null) && !/\b(sun|daylight|moon)/i.test(light.name)
        ? (kind === 'moon' ? 'moonlight' : 'sunlight') : light.name;
    const { above: _a, ...rest } = light;
    void _a;
    // cov-light-library: a ready-made overhead look (noon sun, overcast) keeps "from above" through any window
    return { ...rest, name, kind, windowId: o.id, ...spot, ...(presetOfLight(light)?.above ? { above: true } : {}) };
}

/** A window from words: its name ("the window over the sink"), its side ("the east window", "East"), or both.
 *  Windows that read differently (two sides, two names) must be told apart: the error lists them. Windows that
 *  read the SAME (a church's two tall East windows) → the one nearest the middle of its side. */
export function windowFromWords(plan: FloorPlan, words: string): RoomOpening {
    const ws = (plan.openings ?? []).filter(isWindow);
    if (!ws.length) throw new Error('This room has no windows. Pick a ready room with windows on the Floor plan.');
    const w = words.toLowerCase().replace(/\bthe\b/g, ' ').replace(/\s+/g, ' ').trim();
    const side = (['North', 'East', 'South', 'West'] as const).find((s) => new RegExp(`\\b${s.toLowerCase()}(ern)?\\b`).test(w)) ?? null;
    const bare = w.replace(/\b(north|east|south|west)(ern)?\b/g, ' ').replace(/\b(side|wall|on|in|of|one)\b/g, ' ').replace(/\s+/g, ' ').trim();
    let hits = ws.filter((o) => !side || openingCompass(plan, o) === side);
    if (bare && bare !== 'window' && bare !== 'windows') {
        const byName = hits.filter((o) => { const n = o.name.toLowerCase(); return n === bare || n.includes(bare) || bare.includes(n); });
        if (byName.length || !side) hits = byName;
    }
    const say = (o: RoomOpening) => `the ${o.name} on the ${openingCompass(plan, o)} side`;
    if (!hits.length) throw new Error(`There is no window like "${words}" in this room. Its windows: ${[...new Set(ws.map(say))].join(', ')}.`);
    const names = new Set(hits.map(say));
    if (names.size > 1) throw new Error(`Which window: ${[...names].join(', or ')}?`);
    const box = planBox(plan);
    return [...hits].sort((a, b) => Math.abs(a.at - sideLength(box, a.side) / 2) - Math.abs(b.at - sideLength(box, b.side) / 2) || (a.id < b.id ? -1 : 1))[0];
}

function inward(p: Point, side: RoomSide): Point {
    const d = INTO_ROOM[side] * Math.PI / 180;
    return { x: p.x + LIGHT_IN_M * Math.round(Math.cos(d)), y: p.y + LIGHT_IN_M * Math.round(Math.sin(d)) };
}
