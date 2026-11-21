/* ═══════════════════════════════════════════════════════════════
   Coverage STEP 6 — shots as ONE sequence: block several shots together, one camera move across shots,
   continuity shot to shot (COVERAGE-PLAN §1c, §4.5, note 12). The button / menu / diagram drag and the AD
   call these SAME functions (two doors). Data changes = ONE undo step each (coverageStep).
     blockShotsTogether / blockShotRange / toggleBlockTogether / endBlockTogether — which shots share the
         diagram (view state only: nothing saved, nothing undone; Esc / clicking one shot alone ends it)
     moveCameraAcrossShots — one move cut into shots, every shot saves its own start/end, the shots linked
     setShotActorStart     — a start spot set by hand (orange dot); null = back to where the shot before left them
     shotLinkWords         — "continues from 1A · continues into 1C" (the Storyboard card reads this)
   Shots are found by id (line id / shot id), never by position.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import {
    blockTogetherState, shotsBetween, timeOrder, linkWordsOf, linkedNextOf, continuityNotes, shotStartState, placeOnPlan, poseToward,
    type ActorSpot, type CameraPose, type PathShape, type MoveTerm, type SceneCoverage, type TogetherState,
} from '@/lib/coverage';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { followCone, readSceneCoverage } from './coverage-actions';
import { lineIdOfShot, scriptLineIdsOf, setShotActorMove } from './dance-actions';

function covOf(sceneId: string): SceneCoverage {
    const c = readSceneCoverage(sceneId);
    if (!c) throw new Error('This scene has no lined script yet.');
    return c;
}
/** The shot list's name for a line (coverage as shown: setup label = the shot's name, STEP 1). */
function nameOfLine(cov: SceneCoverage, lineId: string): string {
    const l = cov.lines.find((x) => x.id === lineId);
    return cov.setups.find((s) => s.id === l?.setupId)?.label ?? 'that shot';
}

/* ─── which shots share the diagram (view state) ─── */

export interface BlockTogether { sceneId: string; lineIds: string[] }
let together: BlockTogether | null = null;
let version = 0;
const subs = new Set<() => void>();
const changed = () => { version++; for (const fn of subs) fn(); };
export const subscribeBlockTogether = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
export const blockTogetherVersion = () => version;
/** The shots blocked together now (null = the single-shot view). */
export const blockTogetherNow = (): BlockTogether | null => together;

/** Block these shots together on ONE diagram (≥2 shots of this scene). Returns them in time order. */
export function blockShotsTogether(sceneId: string, lineIds: readonly string[]): string[] {
    const t = blockTogetherState(covOf(sceneId), lineIds, scriptLineIdsOf(sceneId));   // throws in plain words
    together = { sceneId, lineIds: t.lineIds };
    changed();
    return t.lineIds;
}

/** AD: "block 1A to 1C together" — every shot from one to the other (shot-list names or line ids). */
export function blockShotRange(sceneId: string, fromShot: string, toShot: string): { lineIds: string[]; names: string[] } {
    const a = lineIdOfShot(sceneId, fromShot), b = lineIdOfShot(sceneId, toShot);
    const ids = blockShotsTogether(sceneId, shotsBetween(covOf(sceneId), a, b, scriptLineIdsOf(sceneId)));
    const cov = covOf(sceneId);
    return { lineIds: ids, names: ids.map((id) => nameOfLine(cov, id)) };
}

/** Ctrl+click (toggle one) / Shift+click (every shot from the last picked to this one). Under two shots = back to
 *  the single-shot view (returns the shots left; the page picks the one left). */
export function toggleBlockTogether(sceneId: string, pickedLineId: string | null, lineId: string, range: boolean): string[] {
    const cov = covOf(sceneId);
    const base = together?.sceneId === sceneId ? [...together.lineIds] : pickedLineId && cov.lines.some((l) => l.id === pickedLineId) ? [pickedLineId] : [];
    let next: string[];
    if (range && base.length) {
        const span = shotsBetween(cov, base[base.length - 1], lineId, scriptLineIdsOf(sceneId));
        next = [...new Set([...base, ...span])];
    } else {
        next = base.includes(lineId) ? base.filter((x) => x !== lineId) : [...base, lineId];
    }
    if (next.length < 2) { endBlockTogether(); return next; }
    return blockShotsTogether(sceneId, next);
}

/** Right-click → "Block together": the shots already together (+ this one), else the picked shot + this one,
 *  else this shot and the next one in time. */
export function blockTogetherFromMenu(sceneId: string, pickedLineId: string | null, lineId: string): string[] {
    const cov = covOf(sceneId);
    if (together?.sceneId === sceneId) return blockShotsTogether(sceneId, [...new Set([...together.lineIds, lineId])]);
    if (pickedLineId && pickedLineId !== lineId && cov.lines.some((l) => l.id === pickedLineId)) return blockShotsTogether(sceneId, [pickedLineId, lineId]);
    const order = timeOrder(cov, scriptLineIdsOf(sceneId));
    const next = order[order.indexOf(lineId) + 1];
    if (!next) throw new Error(`${nameOfLine(cov, lineId)} is the last shot — Ctrl+click another shot to block them together.`);
    return blockShotsTogether(sceneId, [lineId, next]);
}

/** Back to the single-shot view (clicking one shot alone, Esc). Never removes anything. */
export function endBlockTogether(): void {
    if (!together) return;
    together = null;
    changed();
}

/** (read) The shared diagram: the shots, one camera each, people + room shared. */
export function blockTogetherOf(sceneId: string, lineIds: readonly string[]): TogetherState {
    return blockTogetherState(covOf(sceneId), lineIds, scriptLineIdsOf(sceneId));
}

/* ─── data changes (ONE undo step each) ─── */

/** One camera move across shots next to each other: cut per shot (start/end saved per shot), the shots linked. */
export function moveCameraAcrossShots(sceneId: string, lineIds: readonly string[],
    move: { start: CameraPose; end: CameraPose; path: PathShape; term?: MoveTerm }): string[] {
    return coverageStep('One camera move across shots', () => {
        // a move from 1A to 1C runs through 1B too (shots next to each other in time) — fill the gap, never skip it
        const picked = blockTogetherState(covOf(sceneId), lineIds, scriptLineIdsOf(sceneId)).lineIds;
        const ids = shotsBetween(covOf(sceneId), picked[0], picked[picked.length - 1], scriptLineIdsOf(sceneId));
        useProjectStore.getState().moveCoverageAcrossShots(sceneId, ids, move, scriptLineIdsOf(sceneId));
        const after = covOf(sceneId);
        for (let i = 0; i < ids.length - 1; i++) {
            if (linkedNextOf(after, ids[i]) !== ids[i + 1]) throw new Error('The move did not save across the shots.');
        }
        followCone(sceneId); // t_4dcfdfab: who each camera sees follows the move
        return ids;
    });
}

/** AD: "dolly from the door to the podium across 1A to 1C" — places in words (like moveCameraBetween), one move
 *  across every shot from one to the other. "From where it is now" = the first shot's camera. */
export function moveCameraAcrossBetween(sceneId: string, fromShot: string, toShot: string, fromWords: string, toWords: string,
    path: PathShape = 'straight', stopShortM = 1.5): { lineIds: string[]; names: string[]; from: string; to: string } {
    const cov = covOf(sceneId);
    const ids = shotsBetween(cov, lineIdOfShot(sceneId, fromShot), lineIdOfShot(sceneId, toShot), scriptLineIdsOf(sceneId));
    const names: Record<string, string> = {};
    for (const e of useProjectStore.getState().project?.bibleEntities ?? []) names[e.id] = e.name;
    const cam = shotStartState(cov, ids[0], scriptLineIdsOf(sceneId)).cameras.find((c) => c.selected);
    const here = cam ? { point: { x: cam.start.x, y: cam.start.y }, name: 'where it is now' } : undefined;
    const from = placeOnPlan(cov, String(fromWords ?? '').trim() || 'where it is now', names, here);
    const to = placeOnPlan(cov, toWords, names);
    moveCameraAcrossShots(sceneId, ids, { start: poseToward(from.point, to.point), end: poseToward(from.point, to.point, stopShortM), path });
    return { lineIds: ids, names: ids.map((id) => nameOfLine(cov, id)), from: from.name, to: to.name };
}

/** Where a character STARTS in one shot, by hand (wins over continuity; a disagreement shows "jumps from 1B").
 *  null = back to where the shot before left them. */
export function setShotActorStart(sceneId: string, lineId: string, actorId: string, at: ActorSpot | null): void {
    coverageStep(at ? 'Change where a character starts' : 'Back to where the shot before left them', () => {
        useProjectStore.getState().setCoverageActorStart(sceneId, lineId, actorId, at);
        const got = covOf(sceneId).actorStarts?.[lineId]?.[actorId];
        if (at === null ? !!got : !got) throw new Error('Where the character starts did not save.');
        followCone(sceneId);
    });
}

/* ─── reads ─── */

/** cov-walks: one walk said as a whole ("the conductor arcs from east to west during 1A"): where they start in
 *  this shot (by hand; null = keep where they are) and where they end + the walk's shape. ONE undo step; the end
 *  goes through the SAME setShotActorMove the diagram's ghost drag and the walk-shape picker call. */
export function setShotActorWalk(sceneId: string, lineId: string, actorId: string, walk: { from: ActorSpot | null; to: ActorSpot }): void {
    coverageStep('Move a character during a shot', () => {
        if (walk.from) setShotActorStart(sceneId, lineId, actorId, walk.from);
        setShotActorMove(sceneId, lineId, actorId, walk.to);
    });
}

/** Every "jumps from 1B" of the scene, in words per line: { lineId: "conductor jumps from 1B" }. */
export function continuityNotesOf(sceneId: string): Record<string, string> {
    const cov = covOf(sceneId);
    const out: Record<string, string> = {};
    for (const [lineId, jumps] of Object.entries(continuityNotes(cov, scriptLineIdsOf(sceneId)))) {
        out[lineId] = jumps.map((j) => `${j.name} jumps from ${nameOfLine(cov, j.fromLineId)}`).join(' · ');
    }
    return out;
}

/** The Storyboard card's words for a shot row: "continues from 1A · continues into 1C"; null = not linked
 *  (or the shot has no line on the lined script). By shot id, never position. */
export function shotLinkWords(shotId: string): string | null {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    const row = p.shotRows.find((r) => r.id === shotId);
    if (!row) throw new Error('That shot is not in the shot list.');
    const cov = row.sceneId ? readSceneCoverage(row.sceneId) : null;
    if (!cov) return null;
    const line = cov.lines.filter((l) => l.shotId === shotId).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    if (!line) return null;
    return linkWordsOf(cov, line.id, (id) => nameOfLine(cov, id));
}
