/* ═══════════════════════════════════════════════════════════════
   Coverage C2: the SAVED Coverage data of a scene (plan §5 lining, §6 blocking).

   One SceneCoverage per scene, stored on `Project.coverage[sceneId]`:
     · floorPlan       the room (walls). Its `actors` list is NOT the source of truth;
                       use sceneFloorPlan() to get a plan with the actors placed.
     · setups          camera setups 1A, 1B… (C1's CameraSetup: spot, aim, size, lens)
     · lines           lined-script lines, each anchored to script line IDS + sentence
                       index; every line is a shot (status kept for old saves only)
     · actorPositions  ONE spot per actor for the scene, keyed by Bible entity id

   PURE: no React, no store, no randomness. Every op returns a NEW SceneCoverage and
   throws a plain-words Error on a bad id (loud errors, never a silent no-op).
   Identity is by id everywhere; array order means nothing.
   ═══════════════════════════════════════════════════════════════ */

import type { Framing, Project, ShotRow, TechStaging } from '@/lib/schema';
import type { Actor, CameraSetup, FloorPlan } from './types';
import { filmRule, isCoverageRuleId, SINGLE_SETUP_RULE_IDS, type CoverageRuleId } from './film-rules';
import type { GroupArea, WalkPath } from './background';
import { dropShotMoves, type ActorSpot, type CameraMove, type OffSetMark } from './dance';
import type { CameraKey, PersonStep } from '@/lib/set3d/steps';

/**
 * Setup label "1A", "1B" … "1AA" — the SAME naming as shot-label.ts formatShotLabel (no take).
 * Not imported from there: shot-label → shot-display → posthog.tsx, which the plain-node AD
 * server can't load. A test pins the two to agree.
 */
export function setupLabel(sceneNumber: number, indexInScene: number): string {
    const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const letter = indexInScene < 26 ? L[indexInScene] : L[Math.floor(indexInScene / 26) - 1] + L[indexInScene % 26];
    return `${sceneNumber}${letter}`;
}

/** A point in the script: a screenplay line (by id) + a sentence inside it (0-based). */
export interface ScriptAnchor {
    lineId: string;
    sentenceIndex: number;
}

/** Kept so old saves load unchanged. Owner 2026-12-04: nothing shows or counts it — every line draws solid; new lines save 'approved'. */
export type CoverageLineStatus = 'proposed' | 'approved';

/** One line in the lined script: setup `setupId` covers the script from `start` to `end`. */
export interface CoverageLine {
    id: string;
    sceneId: string;
    setupId: string;
    /** STEP 1: the shot row's size, filled by withShotList(). Not saved (an old save's copy is ignored; it moves
     *  into a NEW shot row only via shotRowForLine). undefined = no size yet. */
    size?: Framing;
    start: ScriptAnchor;
    end: ScriptAnchor;
    status: CoverageLineStatus;
    /** The storyboard shot this line came from / feeds (ShotRow.id), when there is one. */
    shotId?: string;
}

/** One line's staging of one person, on the scene clock. */
export type StagedAt = TechStaging & { tick: number };

export interface SceneCoverage {
    sceneId: string;
    floorPlan: FloorPlan;
    setups: CameraSetup[];
    lines: CoverageLine[];
    /** ONE spot per actor in this scene, keyed by Bible entity id (Actor.id === key). */
    actorPositions: Record<string, Actor>;
    /** KLOTHO-A: marks of VOICE-ONLY people (narrator, V.O.) taken off the plan — kept, never deleted; they come back
     *  when the person is switched to "On screen" (syncVoiceMarks). Never drawn, never seen by a camera. Optional. */
    voiceMarks?: Record<string, Actor>;
    /** Rules broken ON PURPOSE (§11b E). Optional: old projects load unchanged. */
    ruleBreaks?: RuleBreak[];
    /** C10: each background group's shaded area, keyed by the group's Bible id. Optional. */
    groupAreas?: Record<string, GroupArea>;
    /** C10: walk-throughs (start → end + the script line where they cross), by path id. Optional. */
    paths?: WalkPath[];
    /** RETIRED 2026-11-25, ignored (storyboard-doors-1: the Plays pick is gone from the app and the AD). Kept only so
     *  OLD saved projects that carry it still load; nothing reads or writes it. Every moment plays its first shot. */
    playsBySceneLine?: Record<string, string | null>;
    /** C16: a moving camera per shot (coverage line id): START → END + path shape (dance.ts). Optional. */
    cameraMoves?: Record<string, CameraMove>;
    /** C16: actor moves per shot (line id → actor id → where they end). Their start = where they are
     *  when the shot starts (continuity, computed — never saved twice). Optional. */
    actorMoves?: Record<string, Record<string, ActorSpot>>;
    /** STEP 6: a start spot set BY HAND for one shot (line id → actor id → spot) — the orange dot. It wins over
     *  continuity (where the previous shot left them); a disagreement shows as "jumps from 1B". Optional. */
    actorStarts?: Record<string, Record<string, ActorSpot>>;
    /** shot-agrees-words: who is NOT in the room when a shot starts (line id → actor id → mark), or comes in through an
     *  opening as it starts. Read ONLY through shotStartState. Missing = in the room (old saves unchanged). Optional. */
    offSet?: Record<string, Record<string, OffSetMark>>;
    /** Shot plan Step 4: who comes in and goes out is read LIVE from the script (arrivals.withScript). Read it through
     *  dance.followsScript (an old save with script marks counts). Missing = everyone is in the room, as before. Optional. */
    followsScript?: true;
    /** NOT saved: each shot's place on the scene clock (line id → [from, to]), laid on by arrivals.withScript. */
    ticks?: Readonly<Record<string, [number, number]>>;
    /** NOT saved: who the script's lines put where and how, by tick (Step 5), laid on by arrivals.withScript. */
    scriptStaging?: readonly StagedAt[];
    /** previs-1-movements (owner GO 2026-11-29): each person's ONE Action per shot (line id → actor id → movement id
     *  from lib/set3d/movements, e.g. 'ual:Sitting_Idle_Loop'). Missing = the automatic default (walks → Walk, else
     *  Stand). Optional. */
    actorActions?: Record<string, Record<string, string>>;
    /** previs-2c-steps (owner GO 2026-11-30): each person's STEPS per shot (line id → actor id → steps in time order —
     *  lib/set3d/steps PersonStep). Missing = derived from actorActions + actorMoves (old shots play unchanged). Optional. */
    actorSteps?: Record<string, Record<string, PersonStep[]>>;
    /** previs-2c-steps: a shot's middle camera keys (line id → keys between the move's START and END). Optional. */
    cameraKeys?: Record<string, CameraKey[]>;
    /** t_fecded87 / t_673ac818: the background made from the location's 3D set, per shot (line id) and frame. A cache:
     *  used only while its `poseKey` still matches cropForShot (camera, lens, angle, set). Optional. */
    backgroundCrops?: Record<string, Partial<Record<'start' | 'end', SavedBackgroundCrop>>>;
    /** t_8ca711a6: the script line where the scene TURNS (Maya's "Not anymore"): an action or dialogue line id.
     *  "Cover this scene" builds its turn shots on it; the shot list's why line says "Close on the turn." Optional. */
    turnLineId?: string;
}

/** t_fecded87: one made background crop — the image is in the Bin under `mediaKey` (MediaKey.shotBackground). */
export interface SavedBackgroundCrop {
    poseKey: string;
    mediaKey: string;
    /** "3D set view (85mm)" — what was sent, in words (older saves: "North (85mm crop)"). */
    words: string;
    /** t_c78696a0: 'set' = rendered from the 3D set (all new ones, t_673ac818); 'sides' / missing = an old side-picture cut (stale: its poseKey never matches now). */
    from?: 'set' | 'sides';
    /** t_7cb3e3af: true = `mediaKey` is the CLEANED plate (one image-model pass); the raw set view is `rawMediaKey`. */
    cleaned?: boolean;
    /** t_7cb3e3af: the raw 3D set view as rendered (kept; the background is `mediaKey`). */
    rawMediaKey?: string;
    /** t_7cb3e3af: why the clean pass failed (then `mediaKey` = the raw view). The card says it loudly. */
    cleanError?: string;
}

/**
 * A rule the director broke on purpose: the warning for this rule on THIS set of setups goes
 * quiet (shown greyed, never dropped). Matched by ruleId + the same SET of setup ids (sorted ids,
 * never positions). `at` = epoch ms (the caller passes it: this module has no clock).
 */
export interface RuleBreak {
    id: string;
    ruleId: CoverageRuleId;
    setupIds: string[];
    reason?: string;
    by: 'director' | 'AD';
    at: number;
}

/** A line plus its state against the CURRENT script (computed, never saved). */
export interface CoverageLineState extends CoverageLine {
    /** The start or end script line was deleted: show it, flag it, never drop it. */
    scriptChanged: boolean;
    /** The line has no script words yet (an old shot that was never linked). */
    unplaced: boolean;
}

/* ─── Create ─── */

export function emptySceneCoverage(sceneId: string, floorPlan?: FloorPlan): SceneCoverage {
    if (!sceneId) throw new Error('Coverage needs a scene.');
    return {
        sceneId,
        floorPlan: floorPlan ?? { id: `plan-${sceneId}`, walls: [], actors: [] },
        setups: [],
        lines: [],
        actorPositions: {},
    };
}

/* ─── Setups ─── */

function findSetup(cov: SceneCoverage, id: string): CameraSetup {
    const s = cov.setups.find((x) => x.id === id);
    if (!s) throw new Error(`Camera setup "${id}" is not in this scene's coverage.`);
    return s;
}

export function addSetup(cov: SceneCoverage, setup: CameraSetup): SceneCoverage {
    if (!setup.id) throw new Error('A camera setup needs an id.');
    if (cov.setups.some((s) => s.id === setup.id)) {
        throw new Error(`Camera setup ${setup.label || setup.id} is already in this scene.`);
    }
    return { ...cov, setups: [...cov.setups, setup] };
}

export function updateSetup(
    cov: SceneCoverage,
    setupId: string,
    patch: Partial<Omit<CameraSetup, 'id'>>,
): SceneCoverage {
    findSetup(cov, setupId);
    return { ...cov, setups: cov.setups.map((s) => (s.id === setupId ? { ...s, ...patch, id: s.id } : s)) };
}

/**
 * Remove a setup. If lines still use it, that's an error (so nothing disappears by
 * surprise) unless `withLines: true`, which removes those lines too.
 */
export function removeSetup(
    cov: SceneCoverage,
    setupId: string,
    opts?: { withLines?: boolean },
): SceneCoverage {
    const s = findSetup(cov, setupId);
    const using = cov.lines.filter((l) => l.setupId === setupId);
    if (using.length > 0 && !opts?.withLines) {
        throw new Error(`Setup ${s.label || s.id} still has ${using.length} line(s) in the script — remove them first.`);
    }
    return {
        ...cov,
        setups: cov.setups.filter((x) => x.id !== setupId),
        lines: cov.lines.filter((l) => l.setupId !== setupId),
    };
}

/* ─── Lines ─── */

function findLine(cov: SceneCoverage, lineId: string): CoverageLine {
    const l = cov.lines.find((x) => x.id === lineId);
    if (!l) throw new Error(`Coverage line "${lineId}" is not in this scene.`);
    return l;
}

export function addLine(cov: SceneCoverage, line: CoverageLine): SceneCoverage {
    if (!line.id) throw new Error('A coverage line needs an id.');
    if (line.sceneId !== cov.sceneId) throw new Error(`This line belongs to another scene (${line.sceneId}).`);
    if (cov.lines.some((l) => l.id === line.id)) throw new Error(`Coverage line "${line.id}" is already in this scene.`);
    findSetup(cov, line.setupId);
    return { ...cov, lines: [...cov.lines, line] };
}

export function updateLine(
    cov: SceneCoverage,
    lineId: string,
    patch: Partial<Omit<CoverageLine, 'id' | 'sceneId'>>,
): SceneCoverage {
    findLine(cov, lineId);
    if (patch.setupId !== undefined) findSetup(cov, patch.setupId);
    return {
        ...cov,
        lines: cov.lines.map((l) => (l.id === lineId ? { ...l, ...patch, id: l.id, sceneId: l.sceneId } : l)),
    };
}

export function removeLine(cov: SceneCoverage, lineId: string): SceneCoverage {
    findLine(cov, lineId);
    const c = dropShotMoves(cov, lineId); // C16: its moves go with it (a shot chained from it keeps its start)
    return { ...c, lines: c.lines.filter((l) => l.id !== lineId) };
}

/** t_8ca711a6: set (or clear with null) the line where the scene turns. Which lines may be the turn (action or
 *  dialogue, Film Rule −1) is checked by the caller against the script (propose.ts checkTurnLine). */
export function setTurnLine(cov: SceneCoverage, lineId: string | null): SceneCoverage {
    if (lineId === null) {
        const { turnLineId: _gone, ...rest } = cov;
        return rest;
    }
    if (!lineId) throw new Error('The turn needs a script line.');
    return { ...cov, turnLineId: lineId };
}

/* ─── Actors ─── */

/** Set THE spot of one actor for this scene (replaces any earlier spot for that actor). */
export function setActorPosition(cov: SceneCoverage, actor: Actor): SceneCoverage {
    if (!actor.id) throw new Error('An actor spot needs the Bible character id.');
    return { ...cov, actorPositions: { ...cov.actorPositions, [actor.id]: actor } };
}

/** The floor plan with this scene's actors on it (what C1's math reads). Actors sorted by id. */
export function sceneFloorPlan(cov: SceneCoverage): FloorPlan {
    const actors = Object.keys(cov.actorPositions).sort().map((k) => cov.actorPositions[k]);
    return { ...cov.floorPlan, actors };
}

/* ─── Rules broken on purpose (C7, §11b E) ─── */

/** The match key of a finding / mark: rule + the SORTED set of setup ids (order never matters). */
export function ruleBreakKey(ruleId: string, setupIds: readonly string[]): string {
    return `${ruleId}|${[...new Set(setupIds)].sort().join('+')}`;
}

/** The mark that silences this rule on these setups, if any. */
export function findRuleBreak(cov: SceneCoverage, ruleId: string, setupIds: readonly string[]): RuleBreak | undefined {
    const key = ruleBreakKey(ruleId, setupIds);
    return (cov.ruleBreaks ?? []).find((b) => ruleBreakKey(b.ruleId, b.setupIds) === key);
}

/** Mark a rule broken on purpose. A mark for the same rule + setups is REPLACED (one per finding).
 *  Throws on an unchecked rule, a setup not in the scene, or a missing id. */
export function markRuleOnPurpose(cov: SceneCoverage, brk: RuleBreak): SceneCoverage {
    if (!brk.id) throw new Error('An "on purpose" mark needs an id.');
    if (!isCoverageRuleId(brk.ruleId)) throw new Error(`Only a checked rule can be marked on purpose ("${brk.ruleId}" is not one).`);
    for (const id of brk.setupIds) findSetup(cov, id);
    if (!SINGLE_SETUP_RULE_IDS.includes(brk.ruleId) && new Set(brk.setupIds).size < 2) {
        throw new Error(`The ${filmRule(brk.ruleId).title} is about two setups — name both.`);
    }
    const key = ruleBreakKey(brk.ruleId, brk.setupIds);
    const kept = (cov.ruleBreaks ?? []).filter((b) => ruleBreakKey(b.ruleId, b.setupIds) !== key);
    const clean: RuleBreak = {
        id: brk.id, ruleId: brk.ruleId, setupIds: [...new Set(brk.setupIds)].sort(), by: brk.by, at: brk.at,
        ...(brk.reason?.trim() ? { reason: brk.reason.trim() } : {}),
    };
    return { ...cov, ruleBreaks: [...kept, clean] };
}

/** Take an "on purpose" mark off (the warning comes back). Throws on an unknown mark id. */
export function clearRuleOnPurpose(cov: SceneCoverage, breakId: string): SceneCoverage {
    if (!(cov.ruleBreaks ?? []).some((b) => b.id === breakId)) {
        throw new Error(`That rule is not marked on purpose in this scene (${breakId}).`);
    }
    return { ...cov, ruleBreaks: (cov.ruleBreaks ?? []).filter((b) => b.id !== breakId) };
}

/* ─── Script edits ─── */

const UNPLACED = '';

/** True when the line's start or end script line no longer exists. */
export function lineScriptChanged(line: CoverageLine, scriptLineIds: Iterable<string>): boolean {
    const ids = scriptLineIds instanceof Set ? (scriptLineIds as Set<string>) : new Set(scriptLineIds);
    return [line.start.lineId, line.end.lineId].some((id) => id !== UNPLACED && !ids.has(id));
}

/** Every line, flagged against the current script. Nothing is ever dropped. */
export function linesWithScriptState(cov: SceneCoverage, scriptLineIds: Iterable<string>): CoverageLineState[] {
    const ids = new Set(scriptLineIds);
    return cov.lines.map((l) => ({
        ...l,
        scriptChanged: lineScriptChanged(l, ids),
        unplaced: l.start.lineId === UNPLACED || l.end.lineId === UNPLACED,
    }));
}

/* ─── Old projects: today's shots → lines ─── */

/** Stable ids derived from the shot's id (never its position). */
export const seededSetupId = (shotId: string) => `setup-${shotId}`;
export const seededLineId = (shotId: string) => `cline-${shotId}`;

function shotAnchors(shot: ShotRow): { start: ScriptAnchor; end: ScriptAnchor; lineIds: string[] } {
    const lineIds = shot.sourceLineIds?.length
        ? [...new Set(shot.sourceLineIds)] // t_637dd033: each script line once (a split can repeat an id)
        : [...new Set((shot.scriptSpans ?? []).map((s) => s.lineId))];
    if (lineIds.length === 0) {
        const none = { lineId: UNPLACED, sentenceIndex: 0 };
        return { start: none, end: { ...none }, lineIds };
    }
    const first = shot.sourceSentenceIndex ?? 0;
    const last = shot.sourceSentenceEndIndex ?? first;
    return {
        start: { lineId: lineIds[0], sentenceIndex: first },
        end: { lineId: lineIds[lineIds.length - 1], sentenceIndex: last },
        lineIds,
    };
}

/**
 * The scene's coverage. If the scene has NONE yet, it is built from today's shot rows: one setup and one
 * line per shot, linked by the shot's id. STEP 1: NO copy of the shot's name, size or
 * lens is made — the shot list keeps them (show it through withShotList). Existing coverage is returned
 * untouched — never overwritten. Throws if the scene is not in the project.
 */
export function seedFromShots(project: Pick<Project, 'scenes' | 'shotRows' | 'coverage'>, sceneId: string): SceneCoverage {
    const existing = project.coverage?.[sceneId];
    if (existing) return existing;
    if (!project.scenes.some((s) => s.id === sceneId)) throw new Error(`Can't build coverage: scene "${sceneId}" is not in this project.`);

    // shot-list order (the shot list's own stable sort by `order`)
    const shots = project.shotRows.filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order);

    let cov = emptySceneCoverage(sceneId);
    shots.forEach((shot, i) => {
        const { setup, line } = shotCameraOf(sceneId, shot, i + 1, 'approved');
        cov = addLine(addSetup(cov, setup), line);
    });
    return cov;
}

/**
 * THE camera + line one shot row gets (its own setup and its margin line, linked by the shot's id): what the
 * first open seeds for every shot, and what picking a shot that has no camera yet adds (t_0f8c7b74,
 * coverage-actions `giveShotACamera`). Pure; ids come from the shot id, never its position.
 */
export function shotCameraOf(sceneId: string, shot: ShotRow, order: number, status: CoverageLine['status']): { setup: CameraSetup; line: CoverageLine } {
    const a = shotAnchors(shot);
    return {
        setup: {
            id: seededSetupId(shot.id),
            label: '',
            // spot not placed yet: the floor plan (C4) places the camera
            x: 0,
            y: 0,
            aim: { x: 0, y: -1 },
            subjectIds: [...shot.characterIds],
            lineIds: a.lineIds,
            order,
        },
        line: { id: seededLineId(shot.id), sceneId, setupId: seededSetupId(shot.id), start: a.start, end: a.end, status, shotId: shot.id },
    };
}

/** KLOTHO-A: voice-only people's marks go OFF the plan into `voiceMarks` (kept), and a mark there whose person is a body
 *  again (the card's "On screen") comes back (unless they were placed anew). Same object back when nothing moves. Pure. */
export function syncVoiceMarks(
    coverage: Readonly<Record<string, SceneCoverage>>,
    voices: ReadonlySet<string>,
): { coverage: Record<string, SceneCoverage>; parked: Actor[]; back: Actor[] } {
    const parked: Actor[] = [], back: Actor[] = [];
    let out: Record<string, SceneCoverage> | null = null;
    for (const sceneId of Object.keys(coverage).sort()) {
        const c = coverage[sceneId];
        const off = Object.keys(c.actorPositions ?? {}).sort().filter((id) => voices.has(id));
        const on = Object.keys(c.voiceMarks ?? {}).sort().filter((id) => !voices.has(id));
        if (!off.length && !on.length) continue;
        const actorPositions = { ...c.actorPositions }, voiceMarks = { ...(c.voiceMarks ?? {}) };
        for (const id of off) { voiceMarks[id] = actorPositions[id]; delete actorPositions[id]; parked.push(voiceMarks[id]); }
        for (const id of on) { if (!actorPositions[id]) { actorPositions[id] = voiceMarks[id]; back.push(voiceMarks[id]); } delete voiceMarks[id]; }
        out ??= { ...coverage };
        out[sceneId] = { ...c, actorPositions, voiceMarks };
    }
    return { coverage: out ?? (coverage as Record<string, SceneCoverage>), parked, back };
}
