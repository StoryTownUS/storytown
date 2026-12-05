/* ═══════════════════════════════════════════════════════════════
   WHO IS IN THE ROOM, SHOT BY SHOT, as the script says (pure) — READ LIVE (owner 2026-12-02, shot plan Step 4).
   Someone who comes in later ("A WITCH climbs in through the window") is not in the room before that line; the shot on
   that line has them come in by that opening and walk in. The same for someone who leaves.
   withScript lays this over a scene EVERY TIME it is read; nothing of it is ever saved (LOCKS "THE SCRIPT IS READ LIVE —
   ONE CLOCK"). Hand marks, hand starts, hand walks and saved steps always win. Only a scene that follows the script
   (dance.followsScript) gets it; any other scene keeps everyone in the room.
   Who is where is READ only through dance.shotStartState. Time = scene-clock. Identity by id.
   ═══════════════════════════════════════════════════════════════ */
import type { BibleEntity, Project, ShotRow, TechLine } from '@/lib/schema';
import type { FloorPlan, Point } from './types';
import type { CoverageLine, SceneCoverage, StagedAt } from './model';
import { followsScript, openingEntry, setActorMoveOp, setActorOffOp, shotStartState, type ActorSpot, type OffSetMark } from './dance';
import { clockTimes, sceneClock } from './scene-clock';
import { insideRoom, roomBounds } from './blocking';
import { ENTERS, LEAVES, entranceOpening, freeFloor, namesIn, scriptStaging, sentences, stagingFor } from './script-staging';
import { castOfLines, stagingOn } from '@/lib/technical-script/tech-lines';
import { isBackgroundGroup } from '@/lib/background-cast';
import { entityNameKey } from '@/lib/entity-name-key';

export interface ArrivalFacts {
    techLines: readonly TechLine[];
    scriptLineIds: readonly string[];
    shotRows: readonly ShotRow[];
    /** The Bible's people (presence is keyed by Bible id; a plan's actor key can differ — matched by id, then name). */
    people: readonly { id: string; name: string }[];
    /** People the script places at a spot (scriptStaging: "behind the counter, SAL") — revealed there, not arriving.
     *  Absent = read from the technical lines' own words. */
    placed?: readonly string[];
}

export interface ArrivalOf {
    actorId: string;
    /** Tech line index they come in on. */
    in?: number; inBy?: string;
    /** Tech line index they go out on. */
    out?: number; outBy?: string;
}

export interface WalkedOff { actorId: string; goes: 'in' | 'out'; shotId?: string }

/** The facts of one scene, out of the project. */
export function scriptFacts(p: Partial<Pick<Project, 'scenes' | 'shotRows' | 'bibleEntities'>> | { scenes?: readonly { id: string; techLines?: TechLine[] }[]; shotRows?: readonly ShotRow[]; bibleEntities?: readonly BibleEntity[] },
    sceneId: string, scriptLineIds: readonly string[] | null | undefined): ArrivalFacts {
    const scenes: readonly { id: string; techLines?: TechLine[] }[] = p.scenes ?? [];
    return {
        techLines: scenes.find((s) => s.id === sceneId)?.techLines ?? [], scriptLineIds: scriptLineIds ?? [], shotRows: p.shotRows ?? [],
        people: (p.bibleEntities ?? []).filter((e) => e.type === 'character' && !isBackgroundGroup(e)),
    };
}

const placedCache = new WeakMap<object, { techLines: readonly TechLine[]; names: string; ids: string[] }>();
/** Who the words put AT a spot of this room. Kept per room (finding a free spot is slow). */
function placedByWords(cov: SceneCoverage, f: ArrivalFacts): readonly string[] {
    if (f.placed) return f.placed;
    const plan = cov.floorPlan as FloorPlan;
    if (!plan.walls.length) return [];
    // the plan's own people first: their ids are the diagram's
    const byName = new Map<string, { id: string; name: string }>();
    for (const a of [...Object.values(cov.actorPositions), ...f.people]) {
        const k = a.name.trim().toLowerCase();
        if (k && k !== 'someone' && !byName.has(k)) byName.set(k, { id: a.id, name: a.name });
    }
    const people = [...byName.values()], names = JSON.stringify(people), hit = placedCache.get(plan);
    if (hit && hit.techLines === f.techLines && hit.names === names) return hit.ids;
    const ids = scriptStaging(f.techLines.filter((t) => t.kind === 'action').map((t) => t.text), people, plan)
        .filter((s) => s.spot && !s.where.startsWith('just inside')).map((s) => s.id);
    placedCache.set(plan, { techLines: f.techLines, names, ids });
    return ids;
}

/** When each placed person comes in / goes out of the scene, by tech line (dividers left out). Nobody = not in the list. */
export function sceneArrivals(cov: SceneCoverage, f: ArrivalFacts): ArrivalOf[] {
    const tls = f.techLines.filter((t) => t.kind !== 'divider');
    const out: ArrivalOf[] = [];
    const plan = cov.floorPlan as FloorPlan;
    for (const a of Object.values(cov.actorPositions).sort((x, y) => (x.id < y.id ? -1 : 1))) {
        if (!cov.actorPositions[a.id]) continue;   // a plan whose key is not the person's id: nothing to mark
        const key = entityNameKey('character', a.name);
        const bible = f.people.find((p) => p.id === a.id) ?? f.people.find((p) => entityNameKey('character', p.name) === key);
        if (!bible) continue;
        const here = tls.map((t) => castOfLines([t]).includes(bible.id));
        const first = here.indexOf(true), last = here.lastIndexOf(true);
        if (first < 0) continue;
        const who = [{ id: bible.id, name: bible.name }];
        // the words: the sentence naming them that says they come in / go out
        const says = (i: number, re: RegExp) => sentences(tls[i]?.text ?? '').find((s) => re.test(s) && namesIn(s, who).length > 0) ?? null;
        const shown = (i: number) => tls[i].speaker === bible.id || namesIn(tls[i].text, who).length > 0;
        const entersAt = tls.findIndex((_, i) => !!says(i, ENTERS));
        // the read says they come in later; or it has them there all along, but the words first show them entering
        let arrive = first > 0 ? first : -1;
        if (first === 0 && entersAt > 0 && !tls.slice(0, entersAt).some((_, i) => shown(i))) arrive = entersAt;
        // "Behind the counter, SAL wipes…" on a later line = seen there, not coming in
        if (arrive > 0 && entersAt < 0 && placedByWords(cov, f).includes(a.id)) arrive = -1;
        const one: ArrivalOf = { actorId: a.id };
        if (arrive > 0) {
            one.in = arrive;
            const o = entranceOpening(says(entersAt >= 0 ? entersAt : arrive, ENTERS) ?? tls[arrive].text, plan);
            if (o) one.inBy = o.id;
        }
        // going out needs BOTH: the words, and not being there afterwards. ponytail: one way in, one way out per scene
        // (someone who comes back later is placed by hand).
        const outAt = [last, last + 1].find((i) => i >= 0 && i < tls.length && !!says(i, LEAVES));
        if (last < tls.length - 1 && outAt !== undefined && outAt !== one.in) {
            one.out = outAt;
            const o = entranceOpening(says(outAt, LEAVES)!, plan);
            if (o) one.outBy = o.id;
        }
        if (one.in !== undefined || one.out !== undefined) out.push(one);
    }
    return out;
}

/** A shot's ticks (scene-clock), with its row looked up. */
function ticksOf(f: ArrivalFacts): (line: CoverageLine) => [number, number] | null {
    const clock = sceneClock(f), rows = new Map(f.shotRows.map((r) => [r.id, r]));
    return (line) => clock.rangeOf(line, line.shotId ? rows.get(line.shotId) : undefined);
}

/** Who comes in / goes out DURING this shot (actor ids). Coming in = the shot's own marks say so (they start in an opening,
 *  or are outside and walk in, or the script's arrival mark) — never someone the shot before already has in the room.
 *  Going out = the script's leaving line is in this shot AND the marks agree (a later shot has them out; no later shot = they walk).
 *  Walked off = the director walks them in this shot while the script has them out of the room for ALL of it; `shotId` = the
 *  shot the script brings them in on (`goes` 'in') or takes them out on ('out'). */
export function comesAndGoes(cov: SceneCoverage, line: CoverageLine, f: ArrivalFacts): { comesIn: string[]; goesOut: string[]; walkedOff: WalkedOff[] } {
    const marks = cov.offSet?.[line.id] ?? {}, walks = cov.actorMoves?.[line.id] ?? {};
    if (!Object.keys(cov.offSet ?? {}).length && !Object.keys(walks).length) return { comesIn: [], goesOut: [], walkedOff: [] };
    const st = shotStartState(cov, line.id, f.scriptLineIds);
    const ticks = ticksOf(f);
    const r = f.techLines.length ? ticks(line) : null;
    const said = r ? sceneArrivals(cov, f) : [];
    const from = st.actors[0]?.from;
    const before = new Set(from ? shotStartState(cov, from, f.scriptLineIds).actors.map((a) => a.id) : []);
    const arrives = (id: string) => {
        const m = marks[id];
        return !!m && !m.off && m.by === 'script' && !before.has(id) && (!!m.openingId || (!!r && said.some((c) => c.actorId === id && c.in === r[0])));
    };
    const comesIn = [...st.actors.filter((a) => a.comesInBy || arrives(a.id)), ...st.offSet.filter((o) => o.comesIn === line.id)].map((a) => a.id);
    const inRoom = new Set([...st.actors.map((a) => a.id), ...comesIn]);
    const goesOut = said.filter((c) => {
        if (!r || c.out === undefined || c.out < r[0] || c.out > r[1] || !inRoom.has(c.actorId)) return false;
        const later = cov.lines.filter((l) => { const x = ticks(l); return !!x && x[0] > c.out!; });
        return later.length ? later.some((l) => cov.offSet?.[l.id]?.[c.actorId]?.off) : !!walks[c.actorId];
    }).map((c) => c.actorId);
    // the script's own walks only lie on shots that hold the coming in / going out: one outside them is the director's
    const walkedOff = said.flatMap((c): WalkedOff[] => {
        if (!r || !walks[c.actorId] || !st.offSet.some((o) => o.id === c.actorId && o.by === 'script')) return [];
        const goes = c.in !== undefined && r[1] < c.in ? 'in' as const : c.out !== undefined && r[0] > c.out ? 'out' as const : null;
        if (!goes) return [];
        const at = c[goes]!;
        // the shot that starts on that line, else the first that holds it
        const on = cov.lines.flatMap((l) => { const x = ticks(l); return x && x[0] <= at && x[1] >= at ? [{ shotId: l.shotId, from: x[0] }] : []; }).sort((a, b) => b.from - a.from)[0];
        return [{ actorId: c.actorId, goes, ...(on?.shotId ? { shotId: on.shotId } : {}) }];
    });
    return { comesIn, goesOut, walkedOff };
}

/** A walk-in shorter than this is never the app's own (it steps further into the room instead). */
const WALK_IN_MIN_M = 1;

/** Where someone who comes in by an opening ends up: their scene spot, or (right by the opening) a step into the room. */
function walkInTo(cov: SceneCoverage, actorId: string, from: Point): Point {
    const a = cov.actorPositions[actorId];
    if (Math.hypot(a.x - from.x, a.y - from.y) >= WALK_IN_MIN_M) return { x: a.x, y: a.y };
    const plan = cov.floorPlan as FloorPlan, r = roomBounds(plan);
    const mid = { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 }, L = Math.hypot(mid.x - from.x, mid.y - from.y) || 1;
    const step = Math.min(1.5, L);
    const want = { x: from.x + ((mid.x - from.x) / L) * step, y: from.y + ((mid.y - from.y) / L) * step };
    return freeFloor(plan, want, Object.values(cov.actorPositions).filter((o) => o.id !== actorId)) ?? { x: a.x, y: a.y };
}

const towards = (a: Point, b: Point) => (Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 360) % 360;

/** The scene with its script marks and walks laid on (the SAME object when nothing changes). Hand marks, hand starts, saved
 *  walks and saved steps always stay. IN MEMORY ONLY: withScript is its one caller — never save what it returns. */
export function stageArrivals(cov: SceneCoverage, f: ArrivalFacts): SceneCoverage {
    if (!f.techLines.length) return cov;
    const comings = sceneArrivals(cov, f);
    const ticks = ticksOf(f);
    let next = cov;
    const put = (lineId: string, actorId: string, mark: OffSetMark | null) => {
        const now = next.offSet?.[lineId]?.[actorId];
        if (now?.by === 'hand' || JSON.stringify(now ?? null) === JSON.stringify(mark)) return;
        next = setActorOffOp(next, lineId, actorId, mark);
    };
    const walk = (lineId: string, actorId: string, from: Point, to: Point) => {
        if (next.actorMoves?.[lineId]?.[actorId] || next.actorSteps?.[lineId]?.[actorId]?.length) return;
        // a read never throws: someone whose scene spot is outside the walls just stays in the opening
        if (next.floorPlan.walls.length && !insideRoom(next.floorPlan, to)) return;
        next = setActorMoveOp(next, lineId, actorId, { x: to.x, y: to.y, facingDeg: towards(from, to) });
    };
    const isOff = (lineId: string, actorId: string) => shotStartState(next, lineId, f.scriptLineIds).offSet.some((o) => o.id === actorId);
    // a script mark whose words are gone goes too
    for (const [lineId, marks] of Object.entries(cov.offSet ?? {})) {
        if (!cov.lines.some((l) => l.id === lineId)) continue;
        for (const id of Object.keys(marks)) if (cov.actorPositions[id] && !comings.some((c) => c.actorId === id)) put(lineId, id, null);
    }
    for (const c of comings) {
        const inThere: string[] = [];
        for (const l of cov.lines) {
            const r = ticks(l);
            if (!r) continue;
            const before = c.in !== undefined && r[0] < c.in, after = c.out !== undefined && r[0] > c.out;
            const through = after ? c.outBy : c.inBy;
            if (before || after) put(l.id, c.actorId, { off: true, by: 'script', ...(through ? { openingId: through } : {}) });
            else if (c.in !== undefined && r[0] === c.in) put(l.id, c.actorId, { off: false, by: 'script', ...(c.inBy ? { openingId: c.inBy } : {}) });
            else inThere.push(l.id);
            const entry = openingEntry(next.floorPlan as FloorPlan, c.inBy);
            if (entry && c.in !== undefined && r[0] <= c.in && r[1] >= c.in) {
                // the director already has them in the room earlier (hand mark) → no walk from the opening
                if (!next.actorStarts?.[l.id]?.[c.actorId] && !(next.offSet?.[l.id]?.[c.actorId]?.by === 'hand')) walk(l.id, c.actorId, entry.at, walkInTo(next, c.actorId, entry.spot));
            }
        }
        // the shots in between need no mark — unless an earlier one on the SAME script line still has them outside
        for (const id of inThere) {
            if (next.offSet?.[id]?.[c.actorId]?.by === 'script') put(id, c.actorId, null);
            if (isOff(id, c.actorId)) put(id, c.actorId, { off: false, by: 'script' });
        }
        // the shot they go out in ends at their door / window
        const exit = openingEntry(next.floorPlan as FloorPlan, c.outBy);
        if (exit && c.out !== undefined) for (const l of cov.lines) {
            const r = ticks(l);
            if (!r || r[0] > c.out || r[1] < c.out) continue;
            const at = shotStartState(next, l.id, f.scriptLineIds).actors.find((x) => x.id === c.actorId);
            if (at) walk(l.id, c.actorId, at.start, exit.spot);
        }
    }
    return next;
}

/** A script walk an OLD save holds: not labelled the director's, no shape, no steps, and it faces straight away from the
 *  opening their script mark on this shot names and goes at least as far as the app's walk-ins do. The spot it ends on tells nothing: their scene spot may have
 *  moved since (Leo Clean 2). Anything else is the director's and stays. ponytail: a straight diagram drag saved without the
 *  label in a scene with script marks (only possible 2026-12-02, before this fix) looks the same and is read as the script's. */
function isSavedScriptWalk(cov: SceneCoverage, lineId: string, actorId: string, to: ActorSpot): boolean {
    if (to.byHand || to.path || cov.actorSteps?.[lineId]?.[actorId]?.length || !cov.actorPositions[actorId]) return false;
    const plan = cov.floorPlan as FloorPlan;
    const near = (p: Point) => Math.hypot(p.x - to.x, p.y - to.y) < 0.02;
    const faces = (from: Point) => Math.abs(((towards(from, to) - to.facingDeg + 540) % 360) - 180) < 0.5;
    const mine = cov.offSet?.[lineId]?.[actorId];
    const entry = mine?.by === 'script' ? openingEntry(plan, mine.openingId) : null;
    if (entry && (faces(entry.at) || faces(entry.spot))) {
        const far = Math.hypot(entry.spot.x - to.x, entry.spot.y - to.y) >= WALK_IN_MIN_M - 0.01;
        if (far || near(walkInTo(cov, actorId, entry.spot))) return true;
    }
    // going out: it ends exactly inside the opening a later shot's "not in the room" mark names
    return Object.values(cov.offSet ?? {}).some((marks) => {
        const m = marks[actorId], out = m?.off && m.by === 'script' ? openingEntry(plan, m.openingId) : null;
        return !!out && near(out.spot);
    });
}

/** The saved scene without the script's old copies (marks by 'script', their walks). The save itself is not touched. */
function withoutSavedScript(cov: SceneCoverage): SceneCoverage {
    const keep = <T>(all: Record<string, Record<string, T>> | undefined, ok: (lineId: string, actorId: string, v: T) => boolean) => {
        if (!all) return all;
        const out: Record<string, Record<string, T>> = {};
        for (const [lineId, per] of Object.entries(all)) {
            const left = Object.entries(per).filter(([id, v]) => ok(lineId, id, v));
            if (left.length) out[lineId] = Object.fromEntries(left);
        }
        return out;
    };
    if (!Object.values(cov.offSet ?? {}).some((per) => Object.values(per).some((m) => m.by === 'script'))) return cov;
    return {
        ...cov,
        offSet: keep(cov.offSet, (_l, _a, m) => m.by !== 'script'),
        ...(cov.actorMoves ? { actorMoves: keep(cov.actorMoves, (l, a, to) => !isSavedScriptWalk(cov, l, a, to)) } : {}),
    };
}

/** Step 5: the lines' staging on the scene clock (a line's number among the non-divider lines), ids as the plan's. */
function stagedOf(cov: SceneCoverage, f: ArrivalFacts): StagedAt[] {
    const people = Object.values(cov.actorPositions);
    return f.techLines.filter((t) => t.kind !== 'divider').flatMap((t, tick) => stagingFor(stagingOn(t), f.people, people).map((s) => ({ ...s, tick })));
}

const liveCache = new WeakMap<SceneCoverage, { techLines: readonly TechLine[]; key: string; out: SceneCoverage }>();

/**
 * THE live read of the script: a saved scene as it stands NOW — every shot's place on the scene clock (`ticks`), and, when
 * the scene follows the script, who comes in / goes out (old saved script marks and walks are not read). A VIEW for reading,
 * never saved. A scene with no technical lines = the SAME object. Worked out once per scene, technical lines, shots and names.
 */
export function withScript(cov: SceneCoverage, f: ArrivalFacts): SceneCoverage {
    if (!f.techLines.length) return cov;
    const mine = new Set(cov.lines.flatMap((l) => (l.shotId ? [l.shotId] : [])));
    const rows = f.shotRows.filter((r) => mine.has(r.id));
    const key = JSON.stringify([f.scriptLineIds, rows.map((r) => [r.id, r.techLineId, r.techLineIds]), f.people.map((p) => [p.id, p.name]), f.placed]);
    const hit = liveCache.get(cov);
    if (hit && hit.techLines === f.techLines && hit.key === key) return hit.out;
    const base = followsScript(cov) ? withoutSavedScript(cov) : cov;
    const timed: SceneCoverage = { ...base, ticks: clockTimes(f, cov.lines) };
    const staged = stagedOf(cov, f);
    if (staged.length) timed.scriptStaging = staged;
    const out = followsScript(cov) ? stageArrivals(timed, f) : timed;
    liveCache.set(cov, { techLines: f.techLines, key, out });
    return out;
}
