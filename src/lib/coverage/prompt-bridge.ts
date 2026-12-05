/* ═══════════════════════════════════════════════════════════════
   Coverage C6b: bridge from coverage to storyboard picture prompts.

   coveragePromptFor(project, shotId) → { promptText, referenceGroupIds, missingText, missing }
   Finds the scene's coverage, the line whose shotId === shotId, its setup,
   and placementWords. Returns null when the shot has no coverage (then the
   prompt is EXACTLY today's — test this).

   PURE: no React, no store, no randomness. Ids everywhere; array order means nothing.
   
   FIX 2 (missing-data never to model): promptText = "Staging: " + the REAL parts only (realStagingWords);
   the missing-data sentences never go to the model — missingText carries them for the UI (toast at render).
   t_7be5b70f: one missing part (e.g. no actor spots) no longer throws away the real ones (described walls).
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, Framing, Project, Scene, ShotRow } from '@/lib/schema';
import type { FocalLengthId } from '@/lib/camera-vocabulary';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { placementWords, PLACEMENT_WORDS, roomThirds } from './placement-words';
import type { PlacementContext, PlacementParts, PlacementWords, RoomInFrame } from './placement-words';
import { NO_SIZE_COLOR, NO_SIZE_YET, sizeInfo, sceneScripts } from './lining';
import { withShotList } from './shot-truth';
import { sceneFloorPlan } from './model';
import type { CoverageLine, SceneCoverage } from './model';
import type { CameraSetup } from './types';
import { shotFrameWords, frameSizeLead, shotStartState, roomLightWords } from './dance';
import type { CameraPose } from './dance';
import { FRAME_EDGE, seenBy, frameX, lensMm } from './geometry';
import { hasSpot } from './blocking';
import { comesAndGoes, scriptFacts, withScript } from './arrivals';
import { entityNameKey } from '@/lib/entity-name-key';
import { isBackgroundGroup } from '@/lib/background-cast';
import { cameraPoseAt, easeInOut, stepsSpotAt } from '@/lib/set3d/previs';
import { personStepsOf } from '@/lib/set3d/steps';
import { previsLengthOfRow } from '@/lib/shot-lengths';

export interface CoveragePromptResult {
    /** The staging text to append after the compiled prompt. Empty when data missing (never goes to model). */
    promptText: string;
    /** Missing-data text for the UI card line (never appended to prompt). */
    missingText: string;
    /** Bible group ids whose pictureKey should be added to references. */
    referenceGroupIds: string[];
    /** Missing data flags for UI display. */
    missing: Array<'floor plan' | 'camera spot' | 'actor spots'>;
    /** STEP 7: the LAST frame of a moving shot (camera move or a walk), same words — kept ready for Muybridge,
     *  never sent with the still. '' = nothing moves (or no script line ids). */
    endFrameText: string;
    /** The start frame's placement parts (who is where + facing, the camera, the sides behind) — the structured
     *  facts the shot description is written from (lib/shot-description/facts.ts). Same frame as promptText. */
    parts?: PlacementParts;
}

/**
 * Pure helper: build the context needed for coveragePromptFor from project store slices.
 * Use this in both VpbShotCard and use-vpb-generation to ensure ONE text source.
 */
export function coverageForShot(
    /** STEP 1: pass `shotRows` — sizes and lens are read from the shot rows (the saved coverage keeps no copy). */
    project: Pick<Project, 'coverage' | 'bibleEntities'> & { shotRows?: readonly ShotRow[]; scenes?: Project['scenes'] },
    shotId: string | null | undefined,
    /** The shot's scene's real script line ids (from `sceneScriptOf`); absent → no blocking words. */
    scriptLineIds?: readonly string[] | null,
    /** STEP 7: the shot list's names (shot id → "1B"), for "same spots as 1B". Absent → "the shot before". */
    shotNames?: ReadonlyMap<string, string> | null,
): CoveragePromptResult | null {
    if (!shotId || !project.coverage) return null;
    
    return coveragePromptFor(project as any, shotId, {
        scriptLineIds,
        shotNames,
        characterName: (id: string) => {
            const ent = project.bibleEntities?.find(e => e.id === id);
            return ent?.name ?? undefined;
        },
        groupOf: (id: string) => {
            const ent = project.bibleEntities?.find(e => e.id === id);
            if (!ent || !ent.groupLink) return null;
            const groupId = ent.groupLink.groupId;
            const group = project.bibleEntities?.find(e => e.id === groupId);
            return group ? { id: group.id, name: group.name } : null;
        },
    });
}

/**
 * Pure helper: format the coverage result as a single plain-text line for the card.
 * Returns null when there is nothing to show.
 * Text rules: staging → "Staging from Coverage: <text>"; missing → "Coverage: <missing words>"
 */
export function coverageCardLine(result: CoveragePromptResult): string | null {
    if (!result) return null;
    const displayText = result.missingText || result.promptText;
    if (!displayText) return null;
    
    // Remove the "Staging: " or "Coverage: " prefix from the result text
    // and add the correct label
    if (result.missingText) {
        // missingText already starts with "Coverage: ", so strip it
        const text = result.missingText.replace(/^Coverage:\s*/, '');
        return `Coverage: ${text}`;
    } else if (result.promptText) {
        // promptText starts with "Staging: ", strip it
        const text = result.promptText.replace(/^Staging:\s*/, '');
        return `Staging from Coverage: ${text}`;
    }
    return null;
}

/**
 * C17 / STEP 1: ONE Storyboard — the shot's SIZE on the card, in the size's colour. The card already shows the
 * shot's name (the shot list's), so no second name is added here (that was the "1M + 4M" bug). The size is the
 * SHOT ROW's (`shotFraming`) — the same value as the shot list, the side tag and "Reads as". No size → "no size yet".
 * Returns null when there's no coverage for this shot.
 */
export function coverageSetupLabel(result: CoveragePromptResult | null, coverage: Project['coverage'], shotId: string, shotFraming: Framing | undefined): { text: string; color: string } | null {
    if (!result || !coverage) return null;
    
    // Find the coverage line for this shot
    let line: CoverageLine | null = null;
    let sceneCov: SceneCoverage | null = null;
    for (const [, cov] of Object.entries(coverage)) {
        const found = cov.lines.find((l) => l.shotId === shotId);
        if (found) {
            line = found;
            sceneCov = cov;
            break;
        }
    }
    if (!line || !sceneCov) return null;
    
    if (!shotFraming) return { text: NO_SIZE_YET, color: NO_SIZE_COLOR };
    const sInfo = sizeInfo(shotFraming);
    return { text: sInfo.label, color: sInfo.color };
}

/**
 * C17 fix 5: the blocking words a shot adds to its picture prompt — `shotFrameWords` (dictionary-proven words
 * only; the camera move and the lights), WITHOUT its size lead: the compiled prompt already names the size.
 * A line NOT on the given real script → its lights only (roomLightWords: lights belong to the room, seen from the
 * setup's saved camera); never a walk or a move (those need the script order — never guess). PURE.
 */
export function blockingWordsFor(
    sceneCov: SceneCoverage,
    line: CoverageLine,
    scriptLineIds: readonly string[] | null | undefined,
    /** STEP 7: one frame of the shot ('start' = the still, 'end' = the last frame); absent = the page's words. */
    still?: 'start' | 'end',
): string {
    if (!onScript(line, scriptLineIds)) return roomLightWords(sceneCov, line.id);
    const words = shotFrameWords(sceneCov, line.id, scriptLineIds!, { framing: line.size, ...(still ? { still } : {}) });
    const lead = frameSizeLead(line.size);
    if (!words.startsWith(lead)) return words;
    let rest = words.slice(lead.length);
    if (rest.startsWith(', ')) {
        // "Medium shot, the camera pushes in. Warm light…" → "The camera pushes in. Warm light…"
        rest = rest.slice(2);
        return rest.charAt(0).toUpperCase() + rest.slice(1);
    }
    // "Medium shot. Warm light from frame-left." → "Warm light from frame-left."; "Medium shot." → ''
    return rest.replace(/^\.\s*/, '').trim();
}

/** The line's start AND end are on the given real script (else no blocking words: never guess). */
function onScript(line: CoverageLine, scriptLineIds: readonly string[] | null | undefined): boolean {
    if (!scriptLineIds || scriptLineIds.length === 0) return false;
    const known = new Set(scriptLineIds);
    return !!line.start && known.has(line.start.lineId) && !!line.end && known.has(line.end.lineId);
}

/** A moment of a shot: its first frame, its last, or `u` (0..1) of the way through a shot `lengthS` seconds long. */
export type ShotMoment = 'start' | 'end' | { u: number; lengthS: number };

/**
 * STEP 7: the scene as it stands in ONE frame of a shot — the shot's camera at the move's start ('start', the
 * still) or end ('end'), and everyone where that frame has them (step 6 continuity: where the shot before left
 * them, a hand start, then their walk). The staging words (placementWords) are read off THIS, so the still says
 * where things are when the shot starts, not where the setup was first drawn. A moment in between = the previs's own
 * walk and camera move (never a second path). PURE.
 */
export function frameCoverage(sceneCov: SceneCoverage, line: CoverageLine, scriptLineIds: readonly string[], which: ShotMoment): SceneCoverage {
    const st = shotStartState(sceneCov, line.id, scriptLineIds);
    const cam = st.cameras.find((c) => c.selected);
    const mid = typeof which === 'object' ? which : null;
    // ponytail: the camera's own middle keys (previs-2c) are not followed here, only its start → end move
    const pose = cam ? mid ? cameraPoseAt(sceneCov, line.id, easeInOut(mid.u)) : (which === 'end' ? cam.end ?? cam.start : cam.start) : null;
    const setups = pose
        ? sceneCov.setups.map((s) => (s.id === line.setupId ? { ...s, x: pose.x, y: pose.y, aim: { x: pose.aim.x, y: pose.aim.y } } : s))
        : sceneCov.setups;
    // shot-agrees-words: whoever is not in the room has no spot in this frame (one who comes in during it has one at the END)
    const away = new Set(st.offSet.filter((o) => which === 'start' || !o.end).map((o) => o.id));
    const inRoom = away.size ? setups.map((s) => (s.id === line.setupId && s.subjectIds?.some((id) => away.has(id)) ? { ...s, subjectIds: s.subjectIds.filter((id) => !away.has(id)) } : s)) : setups;
    const byId = new Map([...st.actors, ...st.offSet].map((a) => [a.id, a]));
    const actorPositions = Object.fromEntries(Object.entries(sceneCov.actorPositions).filter(([, a]) => !away.has(a.id)).map(([id, a]) => {
        const d = byId.get(id);
        const spot = d ? (mid ? stepsSpotAt(d.start, personStepsOf(sceneCov, line.id, d.id, d.end), mid.u * mid.lengthS, mid.lengthS) : which === 'end' ? d.end ?? d.start : d.start) : a;
        return [id, { ...a, x: spot.x, y: spot.y, facingDeg: spot.facingDeg }];
    }));
    return { ...sceneCov, setups: inRoom, actorPositions };
}

/**
 * t_4dcfdfab: who a setup's camera SEES at its still's moment = geometry `seenBy` on `frameCoverage` ('start' = the
 * still; 'end' when the shot's still is its last frame). The setup's first shot in script time (ties by line id)
 * gives the moment; no real script line ids (or the shot is off the script) → the SAVED spots, as the prompt does.
 * null = we can't know: the camera has no spot yet, or nobody is placed in this scene's Blocking — callers then keep
 * the saved subjects (old shots are never wiped). PURE.
 */
export function seenInShot(
    sceneCov: SceneCoverage,
    setupId: string,
    scriptLineIds: readonly string[] | null | undefined,
    still: 'start' | 'end' = 'start',
    /** t_f7da2c22: ONE shot's moment — its own margin line (`lineId`, instead of the setup's first) and the shot
     *  row's lens (`lens`, instead of the setup's). Absent = the setup-level answer (unchanged). */
    at?: { lineId?: string; lens?: FocalLengthId },
): string[] | null {
    const got = stillFrameOf(sceneCov, setupId, scriptLineIds, still, at);
    return got ? seenBy(got.frame, got.cam) : null;
}

/** The scene at a setup's still (camera + everyone) and the camera as it is then (lens applied). null = can't know. */
function stillFrameOf(
    sceneCov: SceneCoverage,
    setupId: string,
    scriptLineIds: readonly string[] | null | undefined,
    still: ShotMoment,
    at?: { lineId?: string; lens?: FocalLengthId },
): { frame: SceneCoverage; cam: CameraSetup } | null {
    const setup = sceneCov.setups.find((s) => s.id === setupId);
    if (!setup || !hasSpot(setup) || Object.keys(sceneCov.actorPositions).length === 0) return null;
    const ids = scriptLineIds ?? [];
    const own = at?.lineId ? sceneCov.lines.find((l) => l.id === at.lineId && l.setupId === setupId) : undefined;
    const pick = own
        ? (onScript(own, ids) ? own : null)
        : sceneCov.lines
            .filter((l) => l.setupId === setupId && onScript(l, ids))
            .map((l) => ({ l, t: Math.min(ids.indexOf(l.start.lineId), ids.indexOf(l.end.lineId)) }))
            .sort((a, b) => a.t - b.t || (a.l.id < b.l.id ? -1 : 1))[0]?.l ?? null;
    // off the script: no time order, but a shot's own "not in the room" mark still holds
    const frame = pick ? frameCoverage(sceneCov, pick, ids, still) : own && sceneCov.offSet?.[own.id] ? frameCoverage(sceneCov, own, [], still) : sceneCov;
    const cam0 = frame.setups.find((s) => s.id === setupId)!;
    const cam = at?.lens ? { ...cam0, lens: at.lens } : cam0;
    return { frame, cam };
}

export { FRAME_EDGE };

export interface ShotInFrame {
    sceneId: string;
    lineId: string;
    /** Everyone placed in Blocking whose dot is inside the camera's cone at the shot's START (centre first, ids). */
    ids: string[];
    /** Of `ids`, those within FRAME_EDGE of the frame's side ("Deke (edge)"). */
    edge: string[];
    /** shot-agrees-words: placed in the scene but NOT in the room at that moment. */
    away: string[];
    /** Everyone in the room at that moment, seen or not. */
    inRoom: string[];
    /** `ids`, left to right across the frame. */
    across: string[];
    /** The room's things in this frame, in thirds (placement-words roomThirds). */
    room: RoomInFrame[];
    /** The camera then, with the lens it uses. */
    camera: CameraPose & { lensMm: number };
}

/** One instant of a shot as `readShot` (lib/shot-read.ts) gives it: ids already turned into Story Bible ids. */
export interface FrameRead {
    /** In the room at this instant. */
    inRoom: string[];
    /** Of those, inside the lens (centre first). */
    seen: string[];
    /** Of `seen`, cut by the frame's side. */
    edge: string[];
    /** In the room, outside the lens. */
    unseen: string[];
    /** `seen`, left to right across the frame. */
    across: string[];
    /** The room's things in this frame, in thirds. */
    room: RoomInFrame[];
    /** Placed in the scene, not in the room. */
    away: string[];
    camera: CameraPose & { lensMm: number };
}

/** A measured frame in `ids` terms (`ids` = plan keys → Story Bible ids). */
export function frameReadOf(f: ShotInFrame, ids: (keys: readonly string[]) => string[]): FrameRead {
    const inRoom = ids(f.inRoom), seen = ids(f.ids);
    return { inRoom, seen, edge: ids(f.edge), unseen: inRoom.filter((id) => !seen.includes(id)), away: ids(f.away), across: ids(f.across), room: f.room, camera: f.camera };
}

/**
 * t_f7da2c22 (Maya #44): WHO IS IN FRAME for ONE shot = `seenInShot` at the shot's OWN margin line, at its start
 * (the still), with the shot row's lens. The shot's line = the first by id whose `shotId` is the shot (as
 * coverage-actions shotSizeOf). The scene's script line ids come from `sceneScripts` (the same cut as Coverage).
 * null = no camera yet (no margin line, camera not placed, or nobody placed) → callers fall back to the script's
 * names and SAY so. [] = the camera sees nobody (never hidden: "In frame: nobody"). PURE.
 */
export function shotInFrame(
    p: { coverage?: Project['coverage']; scenes?: readonly (Pick<Scene, 'id'> & Partial<Pick<Scene, 'heading' | 'techLines'>>)[]; shotRows?: readonly ShotRow[]; bibleEntities: readonly BibleEntity[] },
    shotId: string | null | undefined,
    lines: readonly ScreenplayLine[],
    which: 'start' | 'end' = 'start',
): ShotInFrame | null {
    return shotFrames(p, shotId, lines)?.at(which) ?? null;
}

/** The shot's size as its camera measures it at the first frame (`sizeInShot` is passed in: shot-size.ts imports this file). */
export function measuredOf<T>(p: Parameters<typeof shotInFrame>[0], shotId: string, lines: readonly ScreenplayLine[],
    size: (cov: SceneCoverage, lineId: string, scriptLineIds: readonly string[], lens?: FocalLengthId) => T | null): T | null {
    const f = shotFrames(p, shotId, lines);
    return f ? size(f.cov, f.line.id, f.scriptLineIds, f.lens) : null;
}

/** shotInFrame's work, once per shot: the shot's line, then who is in frame at any moment of it. */
function shotFrames(p: Parameters<typeof shotInFrame>[0], shotId: string | null | undefined, lines: readonly ScreenplayLine[]) {
    if (!shotId || !p.coverage) return null;
    for (const [sceneId, raw] of Object.entries(p.coverage)) {
        const line = [...raw.lines].sort((a, b) => (a.id < b.id ? -1 : 1)).find((l) => l.shotId === shotId);
        if (!line) continue;
        const ids = sceneScripts((p.scenes ?? []).map((s) => ({ id: s.id, heading: s.heading ?? '' })), lines).find((s) => s.sceneId === sceneId)?.lines.map((l) => l.id) ?? null;
        // who comes in and goes out: the script, read now (never a saved copy)
        const facts = scriptFacts(p, sceneId, ids);
        // the lens as shown (the shot list holds it): this shot's own, else its setup's first shot's (withShotList)
        const cov = withShotList(withScript(raw, facts), p.shotRows ?? [], new Map());
        const row = p.shotRows?.find((r) => r.id === shotId);
        const lens = row?.focalLength && row.focalLength !== 'none' ? row.focalLength : undefined;
        const at = (which: ShotMoment): ShotInFrame | null => {
            const got = stillFrameOf(cov, line.setupId, ids, which, { lineId: line.id, ...(lens ? { lens } : {}) });
            if (!got) return null;
            const seen = seenBy(got.frame, got.cam);
            const edge = seen.filter((id) => {
                const x = frameX(got.cam, got.frame.actorPositions[id]);
                return x !== null && (x < FRAME_EDGE || x > 1 - FRAME_EDGE);
            });
            const away = Object.values(cov.actorPositions).filter((a) => !got.frame.actorPositions[a.id]).map((a) => a.id).sort();
            const inRoom = Object.values(got.frame.actorPositions).map((a) => a.id).sort();
            const across = [...seen].sort((a, b) => frameX(got.cam, got.frame.actorPositions[a])! - frameX(got.cam, got.frame.actorPositions[b])! || (a < b ? -1 : 1));
            const room = roomThirds(sceneFloorPlan(got.frame), got.cam);
            const camera = { x: got.cam.x, y: got.cam.y, aim: { x: got.cam.aim.x, y: got.cam.aim.y }, lensMm: lensMm(got.cam.lens) };
            return { sceneId, lineId: line.id, ids: seen, edge, away, inRoom, across, room, camera };
        };
        return { at, cov, line, lens, facts, scriptLineIds: ids ?? [], lengthS: previsLengthOfRow(row).seconds };
    }
    return null;
}

export interface ShotPeople {
    sceneId: string;
    lineId: string;
    /** The FIRST frame (Story Bible ids: a plan's old actor key is matched by name). */
    start: FrameRead;
    /** The LAST frame; null = nothing moves, so it is the first one. */
    end: FrameRead | null;
    /** In the first frame, the last, or crossing the lens in between. */
    inShot: string[];
    comesIn: string[];
    goesOut: string[];
    /** Walked by the director while the script has them out of the room (arrivals.ts comesAndGoes). */
    walkedOff: { id: string; goes: 'in' | 'out'; shotId?: string }[];
    /** Who walks during it. */
    walks: string[];
    cameraMoves: boolean;
}

/** How many moments of a moving shot are looked at between its first and last frame. */
const CROSSING_LOOKS = 20;

/** The measuring half of `readShot` (lib/shot-read.ts, its ONLY caller): one shot over its whole length — shotInFrame
 *  at its start, its end and in between, plus who comes in / goes out during it. null = no camera yet. PURE. */
export function shotPeople(
    p: Parameters<typeof shotInFrame>[0],
    shotId: string | null | undefined,
    lines: readonly ScreenplayLine[],
    people: readonly { id: string; name: string }[],
): ShotPeople | null {
    const f = shotFrames(p, shotId, lines);
    const first = f?.at('start');
    if (!f || !first) return null;
    const { cov, line } = f;
    const known = new Set(people.map((x) => x.id));
    const bibleIds = (ids: readonly string[]) => [...new Set(ids.flatMap((id) => {
        if (known.has(id)) return [id];
        const a = cov.actorPositions[id] ?? Object.values(cov.actorPositions).find((x) => x.id === id);
        const key = a ? entityNameKey('character', a.name) : null;
        const hit = key ? people.find((e) => entityNameKey('character', e.name) === key) : undefined;
        return hit ? [hit.id] : [];
    }))];
    const moves = movesInShot(cov, line.id);
    const last = moves ? f.at('end') : null;
    const crossing = moves ? Array.from({ length: CROSSING_LOOKS - 1 }, (_, i) => f.at({ u: (i + 1) / CROSSING_LOOKS, lengthS: f.lengthS })?.ids ?? []).flat() : [];
    const { comesIn, goesOut, walkedOff } = comesAndGoes(cov, line, f.facts);
    return {
        sceneId: first.sceneId, lineId: line.id, start: frameReadOf(first, bibleIds), end: last ? frameReadOf(last, bibleIds) : null,
        inShot: bibleIds([...first.ids, ...(last?.ids ?? []), ...crossing]), comesIn: bibleIds(comesIn), goesOut: bibleIds(goesOut),
        walkedOff: walkedOff.flatMap(({ actorId, ...w }) => bibleIds([actorId]).map((id) => ({ id, ...w }))),
        walks: bibleIds(Object.keys(cov.actorMoves?.[line.id] ?? {})), cameraMoves: !!cov.cameraMoves?.[line.id],
    };
}

/**
 * t_4dcfdfab: who a setup is ON once its cone has looked = the Story Bible characters `seenInShot` sees (centre
 * first), then the background groups it was already on (areas, not dots — they stay). `subjects` = the Bible's
 * characters + groups by id (`background` true = a group); a dot whose id is not there is no subject.
 * null = can't know yet (camera not placed / nobody placed) → keep the saved subjects. ONE rule for `withSubjects`
 * and the camera card's "Sees:" line. Never saved (shot plan Step 3). PURE.
 */
export function coneSubjects(
    sceneCov: SceneCoverage,
    setupId: string,
    scriptLineIds: readonly string[] | null | undefined,
    subjects: ReadonlyMap<string, { background?: boolean }>,
): string[] | null {
    const seen = seenInShot(sceneCov, setupId, scriptLineIds);
    if (!seen) return null;
    const saved = sceneCov.setups.find((s) => s.id === setupId)?.subjectIds ?? [];
    return [
        ...seen.filter((id) => subjects.has(id) && !subjects.get(id)!.background),
        ...saved.filter((id) => subjects.get(id)?.background),
    ];
}

type SubjectEntity = Pick<BibleEntity, 'id' | 'type'> & Partial<Pick<BibleEntity, 'castKind' | 'isGroup'>>;
const kindsOf = (entities: readonly SubjectEntity[]) => new Map(entities.filter((e) => e.type === 'character').map((e) => [e.id, { background: isBackgroundGroup(e) }]));

/** The same scene with who each shot is ON, for SHOWING: the director's own pick (`subjectsByHand`), else who its camera
 *  sees now. Every "On" label goes through this; nothing is saved. Placing cameras reads the raw scene. PURE. */
export function withSubjects(
    sceneCov: SceneCoverage,
    scriptLineIds: readonly string[] | null | undefined,
    entities: readonly SubjectEntity[],
): SceneCoverage {
    const kinds = kindsOf(entities);
    return { ...sceneCov, setups: sceneCov.setups.map((s) => (s.subjectsByHand ? s : { ...s, subjectIds: coneSubjects(sceneCov, s.id, scriptLineIds, kinds) ?? s.subjectIds ?? [] })) };
}

/**
 * Whom each shot's WORDS and film rules are about: the director's own pick; a camera the director moved or aimed → who it
 * sees now; a camera still where the app put it → the people it was put there for (words only: who is IN frame is always
 * measured). Nothing is saved. PURE.
 * ponytail: a drawn camera move alone does not count as "moved by the director"; read the words (readShot.meant) instead
 * once Step 4 reads them live.
 */
export function withFocus(sceneCov: SceneCoverage, scriptLineIds: readonly string[] | null | undefined, entities: readonly SubjectEntity[]): SceneCoverage {
    const seen = withSubjects(sceneCov, scriptLineIds, entities);
    return { ...sceneCov, setups: sceneCov.setups.map((s, i) => (s.byHand ? seen.setups[i] : s)) };
}

/** STEP 7: anything moves in this shot (the camera, or someone walks) → it has an end frame. */
function movesInShot(sceneCov: SceneCoverage, lineId: string): boolean {
    return !!sceneCov.cameraMoves?.[lineId] || Object.keys(sceneCov.actorMoves?.[lineId] ?? {}).length > 0;
}

function joinAnd(xs: string[]): string {
    return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/**
 * STEP 7: what carried over from the shot before (step 6's links + shotStartState), for the still:
 *   "Continues from 1B." — the camera move is linked on from 1B's
 *   "Same spots as 1B." — everyone starts where 1B left them; a hand start that disagrees is SAID:
 *   "Same spots as 1B, except Maya, who has moved." The first shot of the scene: ''. PURE.
 */
export function carriedWords(
    sceneCov: SceneCoverage,
    line: CoverageLine,
    scriptLineIds: readonly string[],
    nameOfLine: (lineId: string) => string,
    characterName: (id: string) => string | undefined | null,
): string {
    const out: string[] = [];
    const chained = sceneCov.cameraMoves?.[line.id]?.chainFrom;
    if (chained && sceneCov.cameraMoves?.[chained]) out.push(`Continues from ${nameOfLine(chained)}.`);
    const st = shotStartState(sceneCov, line.id, scriptLineIds);
    const from = st.actors.find((a) => a.from)?.from;
    if (from) {
        const moved = st.actors.filter((a) => a.jumpFrom).map((a) => characterName(a.id) || a.name);
        out.push(moved.length
            ? `Same spots as ${nameOfLine(from)}, except ${joinAnd(moved)}, who ${moved.length > 1 ? 'have' : 'has'} moved.`
            : `Same spots as ${nameOfLine(from)}.`);
    }
    for (const a of st.actors) if (a.comesInBy) out.push(`${characterName(a.id) || a.name} comes in by the ${a.comesInBy.replace(/^the\s+/i, '')}.`);
    return out.join(' ');
}

/**
 * t_7be5b70f: the staging words that may reach the model, built from `placement.parts` (never by chopping
 * `placement.text`). Same order as placementWords' text, WITHOUT parts.missingText.
 *   - Nothing missing → exactly placement.text (the old full staging).
 *   - Something missing → the real parts only, and only when at least one carries real content: a placed person
 *     (in or out of frame), a group layer, or a wall/side in view that has its own words. The bare camera sentence
 *     ("Wide shot, 50 mm.") and undescribed wall names ("the North side") alone are not worth sending → ''.
 */
export function realStagingWords(
    sceneCov: SceneCoverage,
    parts: PlacementParts,
    characterName: (id: string) => string | undefined | null,
): string {
    const people = [...parts.middle, ...parts.foreground, ...parts.background.people];
    const groupText = parts.background.groups.map((g) =>
        PLACEMENT_WORDS.behindSubject(g.subjectIds.map((id) => characterName(id) || id), g.text));
    const wallsById = new Map(sceneCov.floorPlan.walls.map((w) => [w.id, w]));
    const describedInView = parts.background.sideIds.some((id) => (wallsById.get(id)?.description ?? '').trim().length > 0);
    const somethingReal = parts.missingText.length === 0
        || people.length > 0 || parts.outOfFrame.length > 0 || groupText.length > 0 || describedInView;
    if (!somethingReal) return '';
    return [
        parts.camera,
        ...people.map((p) => p.text),
        parts.background.text,
        ...groupText,
        ...parts.outOfFrame.map((o) => o.text),
    ].filter(Boolean).join(' ');
}

/**
 * Pure function: find the coverage for a shot and build the staging text.
 * Returns null when the shot has no coverage line (prompt is unchanged).
 */
export function coveragePromptFor(project: Pick<Project, 'coverage' | 'bibleEntities'> & { shotRows?: readonly ShotRow[]; scenes?: Project['scenes'] }, shotId: string, ctx: {
    characterName: (id: string) => string | undefined | null;
    groupOf?: (id: string) => { id: string; name: string } | undefined | null;
    /** The shot's scene's REAL script line ids, in script order (`sceneScriptOf`). Absent → no blocking words. */
    scriptLineIds?: readonly string[] | null;
    /** STEP 7: shot id → the shot list's name ("1B"), for the carried-over words. */
    shotNames?: ReadonlyMap<string, string> | null;
}): CoveragePromptResult | null {
    const coverage = project.coverage;
    if (!coverage) return null;

    // Find the coverage line for this shot by shotId (NOT by index)
    let sceneId: string | undefined;
    let line = null;
    for (const [sId, sceneCov] of Object.entries(coverage)) {
        const found = sceneCov.lines.find((l) => l.shotId === shotId);
        if (found) {
            sceneId = sId;
            line = found;
            break;
        }
    }

    if (!line || !sceneId) {
        // No coverage for this shot — caller uses the normal prompt unchanged.
        return null;
    }

    const savedCov = coverage[sceneId];
    if (!savedCov) return null;
    // STEP 1: size + lens come from the shot rows (withShotList); names are not used in the prompt words
    const liveCov = withScript(savedCov, scriptFacts(project, sceneId, ctx.scriptLineIds));
    const sceneCov = project.shotRows ? withShotList(liveCov, project.shotRows, new Map()) : liveCov;
    line = sceneCov.lines.find((l) => l.id === line!.id) ?? line;

    const placementCtx: PlacementContext = {
        characterName: ctx.characterName,
        groupOf: ctx.groupOf,
    };
    const shotLine: CoverageLine = line;
    const scriptIds = onScript(shotLine, ctx.scriptLineIds) ? ctx.scriptLineIds! : null;

    // STEP 7: the still is the shot's FIRST frame — its camera where the move starts, everyone where the shot
    // starts (step 6 continuity). No real script line ids → the saved spots, exactly as before (never guess).
    const startCov = withFocus(scriptIds ? frameCoverage(sceneCov, shotLine, scriptIds, 'start') : sceneCov, null, project.bibleEntities);
    const placement = placementWords(startCov, shotLine.setupId, placementCtx);
    
    // Collect group ids whose pictureKey should be referenced
    const referenceGroupIds = placement.parts.background.groups
        .filter((g) => g.subjectIds.length > 0)
        .map((g) => g.id);
    
    // One frame's words: FIX 2 (missing-data never to model) + t_7be5b70f: every REAL staging part (camera, who is
    // where + facing, the room's sides behind), then C17 fix 5 / STEP 7 the move said as THIS frame with its way,
    // the walks and the lights (needs the REAL script line ids — the dance replays in script order), then what
    // carried over. Nothing real → '' as before.
    const frameText = (cov: SceneCoverage, words: PlacementWords, still: 'start' | 'end', carried: string): string => {
        const staging = realStagingWords(cov, words.parts, ctx.characterName);
        const blocking = blockingWordsFor(sceneCov, shotLine, scriptIds, still);
        return [staging ? `Staging: ${staging}` : '', blocking, carried].filter(Boolean).join(' ');
    };
    const nameOfLine = (id: string) => {
        const sid = sceneCov.lines.find((l) => l.id === id)?.shotId;
        return (sid && ctx.shotNames?.get(sid)) || 'the shot before';
    };
    const carried = scriptIds ? carriedWords(sceneCov, shotLine, scriptIds, nameOfLine, ctx.characterName) : '';
    const promptText = frameText(startCov, placement, 'start', carried);
    // STEP 7 item 4: a moving shot's LAST frame, ready for Muybridge (a later job) — never sent with the still.
    let endFrameText = '';
    if (scriptIds && movesInShot(sceneCov, shotLine.id)) {
        const endCov = withFocus(frameCoverage(sceneCov, shotLine, scriptIds, 'end'), null, project.bibleEntities);
        endFrameText = frameText(endCov, placementWords(endCov, shotLine.setupId, placementCtx), 'end', '');
    }
    const missingText = placement.parts.missingText.length > 0
        ? `Coverage: ${placement.parts.missingText.join(' ')}`
        : '';

    return {
        promptText,
        missingText,
        referenceGroupIds,
        missing: placement.parts.missing,
        endFrameText,
        parts: placement.parts,
    };
}
