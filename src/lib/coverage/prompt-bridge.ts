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

import type { Framing, Project, Scene, ShotRow } from '@/lib/schema';
import type { FocalLengthId } from '@/lib/camera-vocabulary';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { placementWords, PLACEMENT_WORDS } from './placement-words';
import type { PlacementContext, PlacementParts, PlacementWords } from './placement-words';
import { NO_SIZE_COLOR, NO_SIZE_YET, sizeInfo, sceneScripts } from './lining';
import { withShotList } from './shot-truth';
import type { CoverageLine, SceneCoverage } from './model';
import type { CameraSetup } from './types';
import { shotFrameWords, frameSizeLead, shotStartState, roomLightWords } from './dance';
import { seenBy, frameX } from './geometry';
import { hasSpot } from './blocking';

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
    project: Pick<Project, 'coverage' | 'bibleEntities'> & { shotRows?: readonly ShotRow[] },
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

/**
 * STEP 7: the scene as it stands in ONE frame of a shot — the shot's camera at the move's start ('start', the
 * still) or end ('end'), and everyone where that frame has them (step 6 continuity: where the shot before left
 * them, a hand start, then their walk). The staging words (placementWords) are read off THIS, so the still says
 * where things are when the shot starts, not where the setup was first drawn. PURE.
 */
export function frameCoverage(sceneCov: SceneCoverage, line: CoverageLine, scriptLineIds: readonly string[], which: 'start' | 'end'): SceneCoverage {
    const st = shotStartState(sceneCov, line.id, scriptLineIds);
    const cam = st.cameras.find((c) => c.selected);
    const pose = cam ? (which === 'end' ? cam.end ?? cam.start : cam.start) : null;
    const setups = pose
        ? sceneCov.setups.map((s) => (s.id === line.setupId ? { ...s, x: pose.x, y: pose.y, aim: { x: pose.aim.x, y: pose.aim.y } } : s))
        : sceneCov.setups;
    const byId = new Map(st.actors.map((a) => [a.id, a]));
    const actorPositions = Object.fromEntries(Object.entries(sceneCov.actorPositions).map(([id, a]) => {
        const d = byId.get(id);
        const spot = d ? (which === 'end' ? d.end ?? d.start : d.start) : a;
        return [id, { ...a, x: spot.x, y: spot.y, facingDeg: spot.facingDeg }];
    }));
    return { ...sceneCov, setups, actorPositions };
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
    still: 'start' | 'end',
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
    const frame = pick ? frameCoverage(sceneCov, pick, ids, still) : sceneCov;
    const cam0 = frame.setups.find((s) => s.id === setupId)!;
    const cam = at?.lens ? { ...cam0, lens: at.lens } : cam0;
    return { frame, cam };
}

/** t_f7da2c22: a dot this close to the frame's left/right side (share of the width) is "(edge)" — half cut off. */
export const FRAME_EDGE = 0.1;

export interface ShotInFrame {
    sceneId: string;
    lineId: string;
    /** Everyone placed in Blocking whose dot is inside the camera's cone at the shot's START (centre first, ids). */
    ids: string[];
    /** Of `ids`, those within FRAME_EDGE of the frame's side ("Deke (edge)"). */
    edge: string[];
}

/**
 * t_f7da2c22 (Maya #44): WHO IS IN FRAME for ONE shot = `seenInShot` at the shot's OWN margin line, at its start
 * (the still), with the shot row's lens. The shot's line = the first by id whose `shotId` is the shot (as
 * coverage-actions shotSizeOf). The scene's script line ids come from `sceneScripts` (the same cut as Coverage).
 * null = no camera yet (no margin line, camera not placed, or nobody placed) → callers fall back to the script's
 * names and SAY so. [] = the camera sees nobody (never hidden: "In frame: nobody"). PURE.
 */
export function shotInFrame(
    p: { coverage?: Project['coverage']; scenes?: readonly (Pick<Scene, 'id'> & Partial<Pick<Scene, 'heading'>>)[]; shotRows?: readonly ShotRow[] },
    shotId: string | null | undefined,
    lines: readonly ScreenplayLine[],
): ShotInFrame | null {
    if (!shotId || !p.coverage) return null;
    for (const [sceneId, raw] of Object.entries(p.coverage)) {
        const line = [...raw.lines].sort((a, b) => (a.id < b.id ? -1 : 1)).find((l) => l.shotId === shotId);
        if (!line) continue;
        // the lens as shown (the shot list holds it): this shot's own, else its setup's first shot's (withShotList)
        const cov = withShotList(raw, p.shotRows ?? [], new Map());
        const row = p.shotRows?.find((r) => r.id === shotId);
        const lens = row?.focalLength && row.focalLength !== 'none' ? row.focalLength : undefined;
        const ids = sceneScripts((p.scenes ?? []).map((s) => ({ id: s.id, heading: s.heading ?? '' })), lines).find((s) => s.sceneId === sceneId)?.lines.map((l) => l.id) ?? null;
        const got = stillFrameOf(cov, line.setupId, ids, 'start', { lineId: line.id, ...(lens ? { lens } : {}) });
        if (!got) return null;
        const seen = seenBy(got.frame, got.cam);
        const edge = seen.filter((id) => {
            const x = frameX(got.cam, got.frame.actorPositions[id]);
            return x !== null && (x < FRAME_EDGE || x > 1 - FRAME_EDGE);
        });
        return { sceneId, lineId: line.id, ids: seen, edge };
    }
    return null;
}

/**
 * t_4dcfdfab: who a setup is ON once its cone has looked = the Story Bible characters `seenInShot` sees (centre
 * first), then the background groups it was already on (areas, not dots — they stay). `subjects` = the Bible's
 * characters + groups by id (`background` true = a group); a dot whose id is not there is no subject.
 * null = can't know yet (camera not placed / nobody placed) → keep the saved subjects. ONE rule for the save
 * (coverage-actions followCone) and the camera card's "Sees:" line. PURE.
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
export function coveragePromptFor(project: Pick<Project, 'coverage' | 'bibleEntities'> & { shotRows?: readonly ShotRow[] }, shotId: string, ctx: {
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
    const sceneCov = project.shotRows ? withShotList(savedCov, project.shotRows, new Map()) : savedCov;
    line = sceneCov.lines.find((l) => l.id === line!.id) ?? line;

    const placementCtx: PlacementContext = {
        characterName: ctx.characterName,
        groupOf: ctx.groupOf,
    };
    const shotLine: CoverageLine = line;
    const scriptIds = onScript(shotLine, ctx.scriptLineIds) ? ctx.scriptLineIds! : null;

    // STEP 7: the still is the shot's FIRST frame — its camera where the move starts, everyone where the shot
    // starts (step 6 continuity). No real script line ids → the saved spots, exactly as before (never guess).
    const startCov = scriptIds ? frameCoverage(sceneCov, shotLine, scriptIds, 'start') : sceneCov;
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
        const endCov = frameCoverage(sceneCov, shotLine, scriptIds, 'end');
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
