/* ═══════════════════════════════════════════════════════════════
   Coverage C3: THE actions of the lined script (two doors, one function).

   The page's buttons AND the AD tools (lib/assistant-director/ad-coverage-tools.ts)
   call these SAME functions — never an AD-only copy.

     openSceneCoverage  first open of a scene with no coverage → seed (old shots → lines)
     drawLine           a span of script lines + a Simple size → new line (+ its setup)
     removeLine         take a line off the script (its hand-drawn setup goes with it)
     checkCoverage      (C7, read) every phase-1 rule check over the scene → findings
     markOnPurpose      (C7) "I broke this rule on purpose" for one finding (rule + set of setups)
     clearOnPurpose     (C7) undo that mark — the warning comes back
     describeShotPlacement (C6a, read) one setup's placement words from the saved plan
     modelWordsOfSetup  (read) what the picture model gets from Coverage per shot of a setup (= the render's words)
     shotPictureWords   (read, STEP 7) THE words of one Storyboard picture (start frame sent; end frame kept)
     setSetupSubjects   (C11) who a shot is ON (characters + background groups, by Bible id)
     setRoomSize        (C11) the room's width × depth (fields under the plan + AD)
     pickRoom           (§23/§24) lay one of the 20 ready rooms (the Floor plan's Room list + AD pickRoom)

   Every action reads the saved coverage back and throws a plain-words Error when it did not
   stick (loud errors; the store actions throw on a bad id too).
   ═══════════════════════════════════════════════════════════════ */

import { offScreenKind, voiceOnlyIds, voiceOnlyWords } from '@/lib/character-kind';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { activePersonaDirectingStyle } from '@/lib/assistant-director/ad-persona-presets';
import { shotCast, shotFrameNames, type ShotFrameNames } from '@/lib/shot-bible-context';
import {
    anchorsFromDrag, lineLinkSync, framingOfSize, framingLabel, sceneScripts, seedFromShots, seededSetupId, shotCameraOf, shotListNames, withShotList,
    sizeLabel, type CoverageLine, type LineSize, type SceneCoverage, type SceneScript,
    autoBlockScene, reblockScene, hasSpot, hasRoom, insideRoom, needsBlocking, proposeCoverage, checkTurnLine, whyThisShot,
    type Actor, type CameraSetup, type Point, type SceneCharacter,
    checkScene, checkSceneCast, checkNightLight, scriptFacts, sceneArrivals, withScript, followsScript, setActorOffOp, sceneCharactersOf, findRuleBreak, filmRule, isCoverageRuleId, isCastRuleId, ruleNotesText, CAST_RULE_WORDS,
    type RuleBreak, type SceneFinding,
    PLAN_WORDS, planSettingOf, sideLabel, type FloorPlan, type PlanSetting,
    placementWords, type PlacementWords,
    roomBounds, placeableCharacters,
    libraryRoom, roomReplaceQuestion, applyRoomReport, ROOM_LIBRARY, compositionOfCount,
    isSetRoomId, setRoomSizeWords, planWaitsForSetRoom, type LibraryRoom, setRoomId, placedByDirector,
    sizeInShot, sizeWords, type ShotSizeNow, DISTANCE_SIZES, cameraSpotForSize, lensMm, lensName, LENS_CHOICES,
    sceneShots, unfilmableShots, unfilmableReason, shotHasTake,
} from '@/lib/coverage';
import type { FocalLengthId } from '@/lib/camera-vocabulary';
import { setShotCamera } from './camera-actions';
// Job 14: rebuildShotList REUSES the row delete (circular import is safe: only called at run time)
import { deleteShot } from './shot-row-actions';
import { isBackgroundGroup, speakingNames } from '@/lib/background-cast';
import { autoFill, coverageStep } from '@/lib/undo/coverage-undo';
import { reconnectWords } from '@/lib/coverage/reconnect';
import { sceneLocationId } from '@/lib/coverage/scene-location';
import { locationSetRoom } from '@/lib/coverage/location-set';
import { measureLocationSetRoom, askRoomReader, saveSetRoomRead } from './location-set-actions';
import { landmarksToPlan, landmarkWords } from '@/lib/set3d/room-landmarks';
import type { SetRoom } from '@/lib/set3d/measure-room';
import { bell } from '@/stores/error-log-store';
import { roomForHeading } from '@/lib/coverage/room-apply';
import { scriptStaging, stagingFor, type ScriptSpot } from '@/lib/coverage/script-staging';
import { sharpZoneForPlan, type SharpZone } from '@/lib/set3d/sharp-zone';
import { cameraNoteWords, spotAgain, whomToHold, type CameraSpot, type ShotsToPlace, type StagingHelp } from '@/lib/coverage/blocking';
import type { SpeakerOf } from '@/lib/coverage/propose';
import { shotRowsToAdd } from '@/lib/coverage/shot-truth';
import { entityNameKey } from '@/lib/entity-name-key';
import { personWords, shotStartState, timeOrder } from '@/lib/coverage/dance';
import { sceneClock } from '@/lib/coverage/scene-clock';
import { linesOfShot, stagingOn, techLinesOfShot, wholeRun } from '@/lib/technical-script/tech-lines';
import { reattachRow, shotFieldsOfLines } from '@/lib/technical-script/apply';
import { agreementWarning, moveEndWords, shotFindings, sizeWarning, type ShotAgreement } from '@/lib/shot-agreement';
import { readShot } from '@/lib/shot-read';
import { isNightScene } from '@/lib/shot-description/facts';
import { coverageForShot, coneSubjects, frameCoverage, withFocus, withSubjects, type CoveragePromptResult } from '@/lib/coverage/prompt-bridge';
import { appToast } from '@/hooks/use-app-toast';
import type { Framing, Project, ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

/** C14: every change below is ONE Ctrl+Z step (coverage-undo). Inside an AD step it records nothing
 *  (the AD's move is already one step). Same function for the button and the AD — never a copy. */
function undoable<A extends unknown[], R>(label: string, fn: (...args: A) => R): (...args: A) => R {
    return (...args: A) => coverageStep(label, () => fn(...args));
}

function sceneName(sceneId: string): string {
    const s = project().scenes.find((x) => x.id === sceneId);
    if (!s) throw new Error(`That scene is not in this project (${sceneId}).`);
    return s.heading || 'this scene';
}

/** STEP 1: the shot-list name of every shot (shotId → "1A"), exactly as the shot list rows show it. */
export function currentShotNames(): Map<string, string> {
    const p = project();
    return shotListNames(p.scenes, p.shotRows, useScreenplayStore.getState().document?.lines ?? []);
}

/** STEP 1: a scene's coverage AS SHOWN — every name, size, lens and the order read from the shot list (withShotList), who
 *  comes in and goes out read from the script (withScript). A VIEW: never saved. Every reader (page, AD, rules, Storyboard words) goes through this, never the raw save. */
export function coverageAsShown(cov: SceneCoverage): SceneCoverage {
    const live = withScript(cov, scriptFacts(project(), cov.sceneId, scriptOfScene(cov.sceneId)?.lines.map((l) => l.id)));
    return withShotList(live, project().shotRows, currentShotNames());
}

/** The scene's coverage as shown (names/sizes from the shot list), or null when it has none yet. */
export function readSceneCoverage(sceneId: string): SceneCoverage | null {
    const raw = project().coverage?.[sceneId];
    return raw ? coverageAsShown(raw) : null;
}

/** What the scene's coverage is, or WOULD be on first open (built from its shots, NOT saved). Changes nothing. */
export function previewSceneCoverage(sceneId: string): SceneCoverage {
    sceneName(sceneId);
    return readSceneCoverage(sceneId) ?? coverageAsShown(seedFromShots(project(), sceneId));
}

/** Every scene that is in the screenplay, with its own script lines (from the ONE screenplay). */
/** Everyone who speaks in the screenplay — the tier guess for a person with no tier set (castTierOf). */
export function spokenNow(): Set<string> {
    return speakingNames(useScreenplayStore.getState().document?.lines ?? []);
}

export function currentSceneScripts(): SceneScript[] {
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    // STEP 1b: project order — the SAME first-unused rule as the Storyboard and the shot list (scriptSceneOrder);
    // sorting by `order` here once picked a different copy of a repeated heading than the Storyboard did.
    return sceneScripts(project().scenes, lines);
}

/* ─── Job 3: the LOOSE-scene adapter (spike-coverage-in-muybridge §3) ───
   A loose scene (Scene.loose — a Muybridge Coverage & Blocking card's scene) has no screenplay. Every per-scene action
   reads its script through `scriptOfScene`, which gives a loose scene ONE made-up action line (`looseLineId`) so camera
   moves, walks, the end frame, Cover this scene and the "Model gets" words work unchanged. The line exists ONLY here, in
   memory: never in the screenplay store, never in `currentSceneScripts()` (the list Write / rules / the AD read). */

/** The made-up script line id of a loose scene. Its shot rows are made with `sourceLineIds: [looseLineId(sceneId)]`. */
export const looseLineId = (sceneId: string): string => `loose:${sceneId}`;
/** Is this line id a loose scene's made-up line (never a screenplay line)? */
export const isLooseLineId = (lineId: string | null | undefined): boolean => !!lineId && lineId.startsWith('loose:');

/** A loose scene's made-up script (heading + ONE action line: its first shot's words, else its name). null = not loose. */
export function looseSceneScript(sceneId: string): SceneScript | null {
    const p = project();
    const scene = p.scenes.find((s) => s.id === sceneId);
    if (!scene?.loose) return null;
    const first = p.shotRows.filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order)[0];
    const text = first?.action?.trim() || scene.heading || 'The scene.';
    return { sceneId, number: 0, heading: scene.heading, lines: [{ id: looseLineId(sceneId), type: 'action', text }] };
}

/** ONE scene's script: its screenplay lines, else (a loose scene) its made-up line. undefined = neither. */
function scriptOfScene(sceneId: string): SceneScript | undefined {
    return currentSceneScripts().find((x) => x.sceneId === sceneId) ?? looseSceneScript(sceneId) ?? undefined;
}

/** The scene's own script lines. Throws when the scene's heading is not in the screenplay (a loose scene: its made-up line). */
export function sceneScriptOf(sceneId: string): SceneScript {
    const s = scriptOfScene(sceneId);
    if (!s) throw new Error(`"${sceneName(sceneId)}" is not in the screenplay right now.`);
    return s;
}

/** C17 fix 5: the REAL script line ids (script order) of the scene whose Coverage holds this shot — what the
 *  picture prompt's blocking words replay against. null when the shot has no Coverage line or its scene is
 *  not in the screenplay right now (a plain state: then the prompt gets no blocking words). */
export function scriptLineIdsOfShot(shotId: string | null | undefined): string[] | null {
    if (!shotId) return null;
    const coverage = useProjectStore.getState().project?.coverage;
    if (!coverage) return null;
    const sceneId = Object.keys(coverage).find((sId) => coverage[sId].lines.some((l) => l.shotId === shotId));
    if (!sceneId) return null;
    const script = scriptOfScene(sceneId);
    return script ? script.lines.map((l) => l.id) : null;
}

/** First open of a scene: seed its coverage from the shots (one line per shot). Never overwrites. STEP 1b: opening NEVER
 *  creates a shot row — it first puts stranded shots back on their scene (the one-time repair, by id), then
 *  reads the shot list; old copied name/size/lens are dropped where a shot holds them (no-op when clean). */
export function openSceneCoverage(sceneId: string): SceneCoverage {
    sceneName(sceneId);
    const st = useProjectStore.getState();
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    // automatic fills: never part of an undo step, even inside one (drawLine opens first) — STEP 2
    autoFill(() => {
        const report = st.reconnectShots(lines);
        const words = reconnectWords(report, (id) => project().scenes.find((s) => s.id === id)?.heading ?? 'this scene');
        if (words) appToast.success(words);
    });
    sceneName(sceneId);   // the repair may remove an emptied old copy: say so loudly if it was this one
    const script = scriptOfScene(sceneId);
    autoFill(() => {
        if (!project().coverage?.[sceneId]) st.seedSceneCoverage(sceneId);
        st.settleSceneCoverage(sceneId, script ? script.lines.map((l) => l.id) : null);
        // 2026-10-30 migration (by id, once: an in-step scene writes nothing): every placed line obeys Film
        // Rule −1 at its edges and its shot row's script link = the line
        if (script) syncLineLinks(sceneId, script);
    });
    const cov = readSceneCoverage(sceneId);
    if (!cov) throw new Error(`The coverage for "${sceneName(sceneId)}" did not save.`);
    return cov;
}

/**
 * 2026-10-30 (owner): the shot row's script link FOLLOWS its margin line. Writes what `lineLinkSync` finds: snapped
 * line ends (Film Rule −1) and each out-of-step row's sourceLineIds + scriptSpans. Called by the first open (the
 * migration, inside autoFill) and at the end of every action that places or moves a line (inside ITS undo step).
 * TRAP: a row's link was set ONCE when the row was made and never again — after a drag the shot list, its hover
 * and the picture read a different moment than the line (Maya 1D); a row made from a line had no scriptSpans, so
 * the shot list matched its action words ("Medium") and showed "not in script" (1E/1F).
 */
function syncLineLinks(sceneId: string, script: SceneScript): void {
    const raw = project().coverage?.[sceneId];
    if (!raw) return;
    useProjectStore.getState().syncCoverageLineLinks(sceneId, script.lines);   // ONE change (none when in step)
    const left = lineLinkSync(project().coverage![sceneId], project().shotRows, script.lines);
    if (left.lineEnds.length || left.rows.length) throw new Error(`The shot list did not follow the lines in "${sceneName(sceneId)}".`);
}

function lineOf(sceneId: string, lineId: string): CoverageLine | null {
    return readSceneCoverage(sceneId)?.lines.find((l) => l.id === lineId) ?? null;
}

/** The shot-list name of a line's shot ("1A"), for messages. */
export function lineLabel(sceneId: string, lineId: string): string {
    const l = readSceneCoverage(sceneId)?.lines.find((x) => x.id === lineId);
    return (l?.shotId && currentShotNames().get(l.shotId)) || 'the line';
}

let _seq = 0;
const newId = (prefix: string) =>
    typeof crypto !== 'undefined' && crypto.randomUUID
        ? `${prefix}-${crypto.randomUUID().slice(0, 12)}`
        : `${prefix}-${Date.now().toString(36)}-${++_seq}`;

/**
 * Line the script by hand: from one script line to another (either order), at a Simple size.
 * Adds a new setup (next free letter: 1A, 1B…) and a SOLID line on it. Returns the new line.
 */
export const drawLine = undoable('Add a line', function drawLine(args: { sceneId: string; fromLineId: string; toLineId: string; size: LineSize; subjectIds?: readonly string[] }): {
    line: CoverageLine;
    setupLabel: string;
} {
    const { sceneId, fromLineId, toLineId, size } = args;
    const script = sceneScriptOf(sceneId);
    const { start, end } = anchorsFromDrag(fromLineId, toLineId, script.lines);
    // C11: who the shot is on — checked BEFORE anything is added (a bad id adds nothing)
    const subjectIds = args.subjectIds ? checkedSubjects(sceneId, args.subjectIds) : [];
    openSceneCoverage(sceneId);
    const cov = readSceneCoverage(sceneId)!;
    const framing = framingOfSize(size);
    const ids = script.lines.map((l) => l.id);
    const a = ids.indexOf(start.lineId), b = ids.indexOf(end.lineId);
    const setupId = newId('setup');
    const st = useProjectStore.getState();
    // STEP 1: no name/size/lens copy on the setup — the line's size goes INTO its new shot row (store settle)
    st.addCoverageSetup(sceneId, {
        id: setupId, label: '',
        // spot not placed yet: the floor plan (C4) places the camera
        x: 0, y: 0, aim: { x: 0, y: -1 },
        subjectIds, ...(subjectIds.length ? { subjectsByHand: true as const } : {}), lineIds: ids.slice(a, b + 1),
        order: cov.setups.reduce((m, s) => Math.max(m, s.order), 0) + 1,
    });
    const line: CoverageLine = { id: newId('cline'), sceneId, setupId, size: framing, start, end, status: 'approved' };
    try {
        st.addCoverageLine(sceneId, line);
    } catch (err) {
        // don't leave an empty setup behind, then say what went wrong
        st.removeCoverageSetup(sceneId, setupId);
        throw err;
    }
    syncLineLinks(sceneId, script);   // the new row's moment = every script line between the line's ends
    const saved = lineOf(sceneId, line.id);
    const label = saved ? lineLabel(sceneId, saved.id) : 'the new line';
    if (!saved || !saved.shotId) throw new Error(`The new ${sizeLabel(framing)} line did not save as a shot.`);
    if (saved.size !== framing) throw new Error(`The new shot ${label} did not take the size ${framingLabel(framing)}.`);
    return { line: saved, setupLabel: label };
});

/**
 * t_0f8c7b74: a shot in the shot list with no camera yet (no coverage line: made after the scene was first
 * opened) gets its camera + line — the SAME setup + line the first open seeds for every shot (`shotCameraOf`),
 * linked by the shot's id, solid (the shot is already in the list). Then the floor plan's fill places the
 * camera (blockScene). A shot that already has a line gets nothing new: its line comes back. ONE Ctrl+Z step.
 * Picking a row in the shot list AND the AD's `giveShotACamera` call this.
 */
export const giveShotACamera = undoable('Give a shot a camera', function giveShotACamera(sceneId: string, shotId: string, say?: string[]): CoverageLine {
    const name = sceneName(sceneId);
    const row = project().shotRows.find((r) => r.id === shotId);
    if (!row) throw new Error('That shot is not in the shot list any more.');
    const shotName = currentShotNames().get(shotId) ?? 'That shot';
    if (row.sceneId !== sceneId) throw new Error(`Shot ${shotName} is not in "${name}".`);
    const cov = openSceneCoverage(sceneId);
    const had = cov.lines.filter((l) => l.shotId === shotId).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    if (had) return had;
    const { setup, line } = shotCameraOf(sceneId, row, cov.setups.reduce((m, s) => Math.max(m, s.order), 0) + 1, 'approved');
    // t_637dd033: the shot's own setup (setup-<shotId>) may be left over with no margin line on it (its line was
    // removed; its script lines may be dead/duplicated by a split). Such an EMPTY camera is reused (spot + aim kept,
    // script lines = this shot's). Refused only when a margin line of ANOTHER shot still uses it — named.
    const names = currentShotNames();
    const userOf = (l: CoverageLine) => (l.shotId ? names.get(l.shotId) : undefined) ?? 'another line';
    const users = cov.lines.filter((l) => l.setupId === setup.id || l.id === line.id);
    if (users.length) throw new Error(`Shot ${shotName}'s camera is used by ${userOf(users[0])} — it was left as it is.`);
    const leftover = cov.setups.find((s) => s.id === setup.id);
    const st = useProjectStore.getState();
    const lineIds = [...new Set(setup.lineIds)];
    if (leftover) st.updateCoverageSetup(sceneId, setup.id, { lineIds });
    else st.addCoverageSetup(sceneId, { ...setup, lineIds });
    try {
        st.addCoverageLine(sceneId, line);
    } catch (err) {
        if (leftover) st.updateCoverageSetup(sceneId, setup.id, { lineIds: leftover.lineIds });
        else st.removeCoverageSetup(sceneId, setup.id);
        throw err;
    }
    blockScene(sceneId, say);
    const script = scriptOfScene(sceneId);
    if (script) syncLineLinks(sceneId, script);   // Rule −1 at the new line's edges; the row follows it
    const saved = lineOf(sceneId, line.id);
    if (!saved || saved.shotId !== shotId) throw new Error(`Shot ${shotName} did not get its camera.`);
    return saved;
});

/* ─── C14: change a line's size / length (the menu at the line, the shot list's size picker AND the AD) ─── */

/** Change one line's size. STEP 1: the size lives on the SHOT ROW (shotFraming) — this writes it there (the same
 *  field Write's shot list edits), nothing else. ONE step; reads it back through the shot list. */
export const setLineSize = undoable("Change a line's size", function setLineSize(sceneId: string, lineId: string, size: LineSize): CoverageLine {
    let before = lineOf(sceneId, lineId);
    if (!before) throw new Error(`That line is not in "${sceneName(sceneId)}".`);
    if (!before.shotId) { openSceneCoverage(sceneId); before = lineOf(sceneId, lineId); }
    if (!before?.shotId) throw new Error(`That line has no shot in the shot list.`);
    const framing = framingOfSize(size);
    useProjectStore.getState().updateShotRow(before.shotId, { shotFraming: framing, cameraSetBy: 'user' });
    const label = lineLabel(sceneId, lineId);
    const after = lineOf(sceneId, lineId);
    if (!after || after.size !== framing) throw new Error(`Shot ${label} did not change to ${framingLabel(framing)}.`);
    return after;
});

/** Drag a line's end tick (`edge` 'end', the default) or its start tick (`edge` 'start'): that edge now sits on
 *  `toLineId` (the other edge stays, with its own sentence; whole script lines; Film Rule −1 snaps an edge off a
 *  heading / cue / parenthetical / transition). Its shot row's script link follows. ONE step; reads it back. */
/** A margin line made longer or shorter takes its shot onto the technical lines it covers now (whole lines): the ones it had
 *  that are still under it + the ones under the new stretch. Words and people follow only where they still say the lines. */
function followTechLines(sceneId: string, was: CoverageLine, now: CoverageLine | null): void {
    const p = project(), sc = p.scenes.find((s) => s.id === sceneId), row = now?.shotId ? p.shotRows.find((r) => r.id === now.shotId) : undefined;
    if (!now || !sc?.techLines?.length || !row || !linesOfShot(row).length) return;
    const clock = sceneClock({ techLines: sc.techLines, scriptLineIds: sceneScriptOf(sceneId).lines.map((l) => l.id) });
    const under = (l: CoverageLine) => { const r = clock.rangeOf(l); return r ? clock.ticks.slice(r[0], r[1] + 1) : []; };
    const had = linesOfShot(row), before = under(was);
    const run = wholeRun(sc.techLines, under(now).filter((id) => had.includes(id) || !before.includes(id)));
    if (!run.length || run.join() === had.join()) return;
    const on = sc.techLines.filter((t) => run.includes(t.id));
    const next = reattachRow(row, run, techLinesOfShot(row, sc.techLines), shotFieldsOfLines(on, sc, useScreenplayStore.getState().document?.lines ?? [], p.bibleEntities));
    // its place on the script stays the margin line's (syncLineLinks above)
    useProjectStore.getState().restoreProjectFields({ shotRows: p.shotRows.map((r) => (r.id === row.id ? { ...next, sourceLineIds: r.sourceLineIds, scriptSpans: r.scriptSpans } : r)) });
    if (linesOfShot(project().shotRows.find((r) => r.id === row.id)!).join() !== run.join()) throw new Error('The shot did not follow its line onto the technical script.');
}

export const resizeLine = undoable('Make a line longer or shorter', function resizeLine(sceneId: string, lineId: string, toLineId: string, edge: 'start' | 'end' = 'end', otherLineId?: string): CoverageLine {
    const before = lineOf(sceneId, lineId);
    if (!before) throw new Error(`That line is not in "${sceneName(sceneId)}".`);
    const label = lineLabel(sceneId, lineId);
    if (!before.start.lineId && !otherLineId) throw new Error(`Line ${label} is not on the script yet — it can't be made longer or shorter.`);
    const script = sceneScriptOf(sceneId);
    // H-RT-18 (2026-11-13): `otherLineId` re-anchors the OTHER edge in the same step — both ends set in one call, so a
    // line whose two ends both say "script changed" can be re-lined (each end alone was refused while the other was stale).
    const kept = otherLineId ? { lineId: otherLineId, sentenceIndex: 0 } : edge === 'start' ? before.end : before.start;
    const dragged = anchorsFromDrag(kept.lineId, toLineId, script.lines);
    const keep = (a: typeof kept) => (!otherLineId && a.lineId === kept.lineId ? kept : a);   // a re-anchored edge = whole line
    const start = keep(dragged.start), end = keep(dragged.end);
    const st = useProjectStore.getState();
    st.updateCoverageLine(sceneId, lineId, { start, end });
    const cov = readSceneCoverage(sceneId)!;
    const setup = cov.setups.find((s) => s.id === before.setupId);
    if (setup && cov.lines.filter((l) => l.setupId === setup.id).length === 1) {
        const ids = script.lines.map((l) => l.id);
        st.updateCoverageSetup(sceneId, setup.id, { lineIds: ids.slice(ids.indexOf(start.lineId), ids.indexOf(end.lineId) + 1) });
    }
    syncLineLinks(sceneId, script);   // its shot row's moment = the line, in this same step
    followTechLines(sceneId, before, lineOf(sceneId, lineId));
    const after = lineOf(sceneId, lineId);
    if (!after || after.start.lineId !== start.lineId || after.end.lineId !== end.lineId) throw new Error(`Line ${label} did not change length.`);
    return after;
});

/* ─── Owner 2026-12-04: a shot with no script lines ("Add a camera" on a Coverage & Blocking card) ─── */

/** The shot was made with no script lines: its only link is a loose scene's made-up line (looseLineId). */
export const isLooseShot = (row: { sourceLineIds?: readonly string[] }): boolean =>
    !!row.sourceLineIds?.length && row.sourceLineIds.every(isLooseLineId);

/** The row's optional "Attach to lines": the shot's line (giveShotACamera — the one it has, else made) takes BOTH ends on the
 *  script lines the director drew over (resizeLine with its other end, the SAME call as the AD's resizeCoverageLine with
 *  otherLineId); its row's script link follows. ONE Ctrl+Z step; reads it back. */
export const attachShotToLines = undoable('Attach a shot to script lines', function attachShotToLines(sceneId: string, shotId: string, fromLineId: string, toLineId: string): CoverageLine {
    const line = giveShotACamera(sceneId, shotId);
    const after = resizeLine(sceneId, line.id, toLineId, 'end', fromLineId);
    const row = project().shotRows.find((r) => r.id === shotId);
    if (!row || isLooseShot(row)) throw new Error(`${row ? `Shot ${currentShotNames().get(shotId) ?? ''}`.trim() : 'The shot'} did not go onto the script lines.`);
    return after;
});

/* ─── Who a shot is ON (C11): the shot list's "On:" picker AND the AD call these ─── */

/** One person or background group a shot can be on (Bible id). */
export interface SubjectChoice { id: string; name: string; background?: true; inScene: boolean }

/** Everyone a shot of this scene can be on: the Story Bible's characters (featured members too) and its
 *  background groups. The scene's own people first (t_d80c22d5: its cast OR placed in its Blocking), then the
 *  rest; each part by name, then id. */
export function subjectChoicesOf(p: Pick<Project, 'scenes' | 'bibleEntities'> & Partial<Pick<Project, 'coverage'>>, sceneId: string): SubjectChoice[] {
    const scene = p.scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error(`That scene is not in this project (${sceneId}).`);
    const cast = new Set([...scene.characterIds, ...Object.keys(p.coverage?.[sceneId]?.actorPositions ?? {})]);
    return p.bibleEntities
        .filter((e) => e.type === 'character')
        .map((e): SubjectChoice => ({ id: e.id, name: e.name, ...(isBackgroundGroup(e) ? { background: true as const } : {}), inScene: cast.has(e.id) }))
        .sort((a, b) => Number(b.inScene) - Number(a.inScene) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
}

export function subjectChoices(sceneId: string): SubjectChoice[] {
    return subjectChoicesOf(project(), sceneId);
}

/** Bible ids → checked: each must be a character or a background group in the Story Bible. Duplicates dropped. */
function checkedSubjects(sceneId: string, subjectIds: readonly string[]): string[] {
    const all = new Map(subjectChoices(sceneId).map((c) => [c.id, c]));
    const ids = [...new Set(subjectIds.map((x) => String(x).trim()).filter(Boolean))];
    const bad = ids.filter((id) => !all.has(id));
    if (bad.length) throw new Error(`"${bad[0]}" is not a character or background group in the Story Bible.`);
    return ids;
}

/** Who this shot (setup) is ON: principals by Bible id AND background groups by group id. [] = nobody picked: the
 *  hand pick is off again and "on" is who the camera sees. THE only writer of subjectIds / Single · Two-shot · Group
 *  for a shot that exists. ONE change; reads it back. Same function for the "On:" picker and the AD. */
export const setSetupSubjects = undoable('Change who a shot is on', function setSetupSubjects(sceneId: string, setupId: string, subjectIds: readonly string[]): CameraSetup {
    const name = sceneName(sceneId);
    if (!readSceneCoverage(sceneId)) throw new Error(`"${name}" has no coverage yet — open it in Coverage first.`);
    const before = setupOf(sceneId, setupId);
    const ids = checkedSubjects(sceneId, subjectIds);
    useProjectStore.getState().updateCoverageSetup(sceneId, setupId, { subjectIds: ids, subjectsByHand: ids.length ? true : undefined });
    const after = setupOf(sceneId, setupId);
    const same = after.subjectIds.length === ids.length && ids.every((id) => after.subjectIds.includes(id));
    if (!same || !!after.subjectsByHand !== !!ids.length) throw new Error(`Who ${before.label} is on did not save.`);
    // t_d80c22d5: Single / Two-shot / Group comes from how many are picked (a background group = a group) — written
    // on the shot rows of this setup (the shot list is the one truth). Nobody picked = leave the saved word alone.
    if (ids.length) {
        const groupIds = new Set(subjectChoices(sceneId).filter((c) => c.background).map((c) => c.id));
        const count = ids.some((id) => groupIds.has(id)) ? Math.max(3, ids.length) : ids.length;
        const st = useProjectStore.getState();
        const shotIds = new Set((st.project?.coverage?.[sceneId]?.lines ?? []).filter((l) => l.setupId === setupId && l.shotId).map((l) => l.shotId!));
        for (const shotId of shotIds) {
            const row = st.project?.shotRows.find((r) => r.id === shotId);
            if (!row) continue;
            const want = compositionOfCount(count, row.shotComposition);
            if (row.shotComposition !== want) useProjectStore.getState().updateShotRow(shotId, { shotComposition: want });
        }
    }
    return after;
});

/** The shot row's lens as a lens id ('none' / nothing = the setup's, i.e. 50mm). */
const rowLens = (row: Pick<ShotRow, 'focalLength'> | undefined): FocalLengthId | undefined =>
    row?.focalLength && row.focalLength !== 'none' ? row.focalLength : undefined;

/**
 * t_bf38c5aa + owner 2026-12-02 (decision 1): after a Blocking change, a size the APP chose follows the lens + the camera's
 * distance to the first person it sees (`sizeInShot`), inside the change's own step (one Ctrl+Z) — and the agreement
 * watch says it. A size the director set (cameraSetBy 'user') is NEVER changed: the watch warns instead. Writes the
 * size and nothing else: who a shot is on, Single / Two-shot / Group and its people are never saved from the lens
 * (LOCKS "THE CAMERA NEVER REWRITES THE SHOT"). Camera not placed / nobody placed → the saved size stays. A shot on
 * two lines: its first line by id decides. Returns the shot ids that changed.
 */
export function followSize(sceneId: string, onlyShots?: ReadonlySet<string>): string[] {
    const cov = readSceneCoverage(sceneId);
    if (!cov) return [];
    const script = scriptOfScene(sceneId);
    const ids = script ? script.lines.map((l) => l.id) : null;
    const done = new Set<string>();
    const changed: string[] = [];
    for (const l of [...cov.lines].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        if (!l.shotId || done.has(l.shotId) || (onlyShots && !onlyShots.has(l.shotId))) continue;
        done.add(l.shotId);
        const row = project().shotRows.find((r) => r.id === l.shotId);
        if (!row || row.cameraSetBy === 'user') continue;
        const now = sizeInShot(cov, l.id, ids, rowLens(row));
        if (!now || now.framing === row.shotFraming) continue;
        useProjectStore.getState().updateShotRow(row.id, { shotFraming: now.framing });
        if (project().shotRows.find((r) => r.id === row.id)?.shotFraming !== now.framing) throw new Error(`Shot ${currentShotNames().get(row.id) ?? '?'}'s size did not follow the camera.`);
        changed.push(row.id);
    }
    return changed;
}

/** t_bf38c5aa: a shot's size NOW (display — never saves): the camera card's "Size:" line, the diagram, the AD's
 *  read-back. null = can't work it out (camera not placed / nobody placed) → show the saved size. */
export function shotSizeIn(cov: SceneCoverage, lineId: string, scriptLineIds: readonly string[] | null, row: Pick<ShotRow, 'focalLength'> | undefined,
    kinds: ReadonlyMap<string, SubjectChoice>): { now: ShotSizeNow; words: string } | null {
    const now = sizeInShot(cov, lineId, scriptLineIds, rowLens(row));
    if (!now) return null;
    return { now, words: sizeWords(now, cov.floorPlan, (id) => kinds.get(id)?.name ?? cov.actorPositions[id]?.name ?? 'someone') };
}

/** The same, by shot id, from the store (the AD's door + read-back). null = no line / can't work it out. */
export function shotSizeOf(shotId: string): { sceneId: string; lineId: string; now: ShotSizeNow; words: string } | null {
    for (const [sceneId, raw] of Object.entries(project().coverage ?? {})) {
        const line = [...raw.lines].sort((a, b) => (a.id < b.id ? -1 : 1)).find((l) => l.shotId === shotId);
        if (!line) continue;
        const cov = readSceneCoverage(sceneId);
        if (!cov) return null;
        const script = scriptOfScene(sceneId);
        const kinds = new Map(subjectChoices(sceneId).map((c) => [c.id, c]));
        const got = shotSizeIn(cov, line.id, script ? script.lines.map((l) => l.id) : null, project().shotRows.find((r) => r.id === shotId), kinds);
        return got ? { sceneId, lineId: line.id, ...got } : null;
    }
    return null;
}

/**
 * t_bf38c5aa — "make 1C a close-up": the size comes from lens + distance, so the camera WALKS along its own aim to
 * where that size comes out with its current lens (the inverse of sizeFromLensAndDistance), through `moveCamera`
 * — the SAME action as dragging the camera — and the size follows in the same step. Reads the size back.
 * Refuses in plain words: nobody in the frame, a size the distance never gives, or a room too small/close for
 * this lens (then names a lens that fits). Returns the size now.
 */
export const sizeShotByDistance = undoable('Change a shot\'s size', function sizeShotByDistance(shotId: string, framing: Framing):
    { sceneId: string; lineId: string; now: ShotSizeNow; words: string } {
    const row = project().shotRows.find((r) => r.id === shotId);
    if (!row) throw new Error('That shot is not in this project any more.');
    const scene = Object.entries(project().coverage ?? {}).find(([, c]) => c.lines.some((l) => l.shotId === shotId));
    if (!scene) throw new Error('This shot has no camera in Blocking yet — place its camera and the people first; the size comes from the lens and the distance.');
    const sceneId = scene[0];
    const before = shotSizeOf(shotId);
    const lineId = [...scene[1].lines].sort((a, b) => (a.id < b.id ? -1 : 1)).find((l) => l.shotId === shotId)!.id;
    const cov = readSceneCoverage(sceneId)!;
    const label = lineLabel(sceneId, lineId);
    if (!before) throw new Error(`Shot ${label} has no camera or nobody placed in Blocking yet — the size comes from the lens and the distance once they are.`);
    if (!before.now.subjectId) throw new Error(`Nobody is in ${label}'s frame — turn the camera to someone first; the size is measured to them.`);
    if (!DISTANCE_SIZES.includes(framing)) throw new Error(`${framingLabel(framing)} does not come from a distance — pick one of: ${DISTANCE_SIZES.map((f) => framingLabel(f)).join(', ')}.`);
    if (before.now.framing === framing) {   // the camera is there already; the size they asked for is theirs from now on
        if (row.shotFraming !== framing || row.cameraSetBy !== 'user') setShotCamera(shotId, { size: framing });
        return before;
    }
    const setupId = cov.lines.find((l) => l.id === lineId)!.setupId;
    const s = setupOf(sceneId, setupId);
    // the person where they stand when the shot starts (the same frame the size is measured in)
    const ids = scriptOfScene(sceneId)?.lines.map((l) => l.id) ?? [];
    const line = cov.lines.find((l) => l.id === lineId)!;
    const frame = ids.includes(line.start?.lineId) && ids.includes(line.end?.lineId) ? frameCoverage(cov, line, ids, 'start') : cov;
    const subject = frame.actorPositions[before.now.subjectId] ?? cov.actorPositions[before.now.subjectId];
    const lens = rowLens(row) ?? s.lens;
    const spot = cameraSpotForSize(cov.floorPlan, s, subject, lensMm(lens), framing);
    if (!spot.ok) {
        const fits = LENS_CHOICES.map((c) => c.value).filter((id) => cameraSpotForSize(cov.floorPlan, s, subject, lensMm(id), framing).ok);
        const near = fits.sort((a, b) => Math.abs(lensMm(a) - lensMm(lens)) - Math.abs(lensMm(b) - lensMm(lens)))[0];
        const why = spot.why === 'too-far' ? `the room is too small to stand ${spot.distanceM.toFixed(1)} m back`
            : spot.why === 'too-close' ? `the camera would have to stand ${spot.distanceM.toFixed(1)} m away — too close`
                : 'the person is too far off the camera\'s aim';
        throw new Error(`Can't make ${label} a ${framingLabel(framing)} on the ${lensMm(lens)}mm: ${why}.` +
            (near ? ` Try the ${lensName(near)} lens.` : ' No lens fits from here — move the camera or the person.'));
    }
    moveCamera(sceneId, setupId, spot.at);
    setShotCamera(shotId, { size: framing });   // the director asked for this size: it is theirs
    const after = shotSizeOf(shotId);
    if (!after || after.now.framing !== framing) throw new Error(`Shot ${label} did not become a ${framingLabel(framing)} (it reads ${after ? framingLabel(after.now.framing) : 'nothing'}).`);
    if (project().shotRows.find((r) => r.id === shotId)?.shotFraming !== framing) throw new Error(`Shot ${label}'s size did not save as ${framingLabel(framing)}.`);
    return after;
});

/** The changing Blocking actions below: the change, then the sizes the app chose (ONE step, one Ctrl+Z). */
function thenSizes<A extends [string, ...unknown[]], R>(fn: (...args: A) => R): (...args: A) => R {
    return (...args: A) => { const out = fn(...args); followSize(args[0]); return out; };
}

/** t_6ab5a36b: who a setup's camera SEES now, by name — the camera card's / diagram's "Sees:" (coneSubjects); nobody placed or no camera spot = the saved subjects. ONE function: the page and the AD. */
export function seesNamesIn(cov: SceneCoverage, setupId: string, scriptLineIds: readonly string[] | null, kinds: ReadonlyMap<string, SubjectChoice>): string[] {
    const setup = cov.setups.find((s) => s.id === setupId);
    if (!setup) return [];
    const on = coneSubjects(cov, setupId, scriptLineIds, kinds) ?? setup.subjectIds ?? [];
    return on.map((id) => kinds.get(id)?.name ?? cov.actorPositions[id]?.name ?? 'someone');
}

/** A scene's coverage with who each shot is ON, for showing (withSubjects: the director's pick, else who the camera sees). */
export function coverageWithSubjects(cov: SceneCoverage): SceneCoverage {
    return withSubjects(cov, scriptOfScene(cov.sceneId)?.lines.map((l) => l.id) ?? null, project().bibleEntities);
}

/** Who one camera is on, from the one reader (readShot of its first shot): the director's pick, else whom its first frame
 *  sees + the background groups it is on. A camera that films no shot yet, or can't be measured = what is shown (`cov`). */
export function peopleOnCamera(cov: SceneCoverage, setupId: string): string[] {
    const p = project(), setup = cov.setups.find((s) => s.id === setupId), line = firstLineOf(cov, setupId);
    const shown = setup?.subjectIds ?? [];
    const read = readShot({ ...p, coverage: { ...p.coverage, [cov.sceneId]: cov } }, line?.shotId, useScreenplayStore.getState().document?.lines ?? []);
    if (!setup || setup.subjectsByHand || !read?.start) return shown;
    const kinds = new Map(subjectChoices(cov.sceneId).map((c) => [c.id, c]));
    return [...read.start.seen.filter((id) => kinds.has(id) && !kinds.get(id)!.background), ...shown.filter((id) => kinds.get(id)?.background)];
}

export function cameraSeesOf(sceneId: string, setupId: string): string[] {
    const cov = readSceneCoverage(sceneId);
    if (!cov) throw new Error('This scene has no coverage yet — open it on the Coverage page first.');
    const script = scriptOfScene(sceneId);
    return seesNamesIn(cov, setupId, script ? script.lines.map((l) => l.id) : null, new Map(subjectChoices(sceneId).map((c) => [c.id, c])));
}

/** "Orchestra, Elena" / "nobody in particular" — the names of a setup's subjects (Bible names). */
export function subjectNames(sceneId: string, subjectIds: readonly string[]): string {
    if (!subjectIds.length) return 'nobody in particular';
    const names = new Map(subjectChoices(sceneId).map((c) => [c.id, c.name]));
    return subjectIds.map((id) => names.get(id) ?? 'someone').join(', ');
}

/* ─── Room size (C11): the fields under the plan AND the AD ─── */

/** The room's width × depth in metres. Walls move; every spot keeps its place (kept inside). ONE change; reads it back. */
export const setRoomSize = undoable('Change the room size', thenSizes(function setRoomSize(sceneId: string, widthM: number, depthM: number): FloorPlan {
    const name = sceneName(sceneId);
    const w = Number(widthM), d = Number(depthM);
    planOf(sceneId);
    useProjectStore.getState().resizeCoverageRoom(sceneId, w, d);
    const plan = planOf(sceneId);
    const b = roomBounds(plan);
    if (Math.abs(b.maxX - b.minX - w) > 0.01 || Math.abs(b.maxY - b.minY - d) > 0.01) throw new Error(`The room size of "${name}" did not save.`);
    return plan;
}));

/* ─── Room library (§23/§24): pick one of the 20 ready rooms — the Floor plan's "Room" list AND the AD's pickRoom ─── */

/** Thrown when picking a room would replace things the director placed. The panel turns it into a yes/no box;
 *  the AD asks the director. `question` = the plain words to ask. Call again with { replace: true } on a yes. */
export class RoomReplaceNeeded extends Error {
    readonly question: string;
    constructor(question: string) {
        super(`${question} (Nothing changed yet.)`);
        this.name = 'RoomReplaceNeeded';
        this.question = question;
    }
}

export interface PickedRoom {
    roomId: string;
    name: string;
    plan: FloorPlan;
    /** People / cameras kept inside the smaller room (plain names). */
    clamped: string[];
    /** Lights the room has but switched off (not added). */
    lightsOff: string[];
    /** Sides whose words the director typed — kept. */
    keptSideWords: string[];
    /** What changed, in plain words, read from the SAVED plan (never more than that). */
    words: string;
}

/** t_49edd6c1: the scene's location's room MEASURED from its 3D set, as a Ready room source (null = the
 *  location has no ready, measured set). The list, pickRoom and the auto-lay all read THIS. */
export function sceneSetRoom(sceneId: string): LibraryRoom | null {
    const p = project();
    const scene = p.scenes.find((s) => s.id === sceneId);
    if (!scene) return null;
    const locId = sceneLocationId(scene, p.shotRows ?? [], p.bibleEntities);
    const loc = locId ? p.bibleEntities.find((e) => e.id === locId) : undefined;
    return loc ? locationSetRoom(loc) : null;
}

/** Lay a ready room on the scene's floor plan: size, the four sides' words (typed words win), Interior/Exterior,
 *  doors / windows / arches, pieces, starting lights. People and cameras stay (kept inside). ONE change; reads it back.
 *  t_49edd6c1: roomId `set:<locationId>` = the room measured from the location's 3D set (size only). */
export function pickRoom(sceneId: string, roomId: string, opts: { replace?: boolean } = {}): PickedRoom {
    const name = sceneName(sceneId);
    const want = String(roomId ?? '').trim();
    const setRoom = sceneSetRoom(sceneId);
    const room = libraryRoom(want, setRoom);
    if (!room && isSetRoomId(want)) throw new Error(`The location of "${name}" has no measured 3D set yet — build its 3D set in the Story Bible, or pick a ready room.`);
    if (!room) throw new Error(`There is no ready room "${roomId}". The rooms are: ${ROOM_LIBRARY.map((r) => r.name).join(', ')}.`);
    const fromSet = isSetRoomId(room.id);
    if (!readSceneCoverage(sceneId)) openSceneCoverage(sceneId);
    const before = readSceneCoverage(sceneId);
    if (!before) throw new Error(`"${name}" has no coverage yet.`);
    const ask = roomReplaceQuestion(before, room.id, setRoom);
    if (ask && !opts.replace) throw new RoomReplaceNeeded(ask);
    const night = isNightScene(project().scenes.find((s) => s.id === sceneId));
    const report = applyRoomReport(before, room.id, setRoom, { night });
    return coverageStep(fromSet ? 'Floor plan from the 3D set' : `Pick the room: ${room.name}`, () => {
        useProjectStore.getState().applyCoverageRoom(sceneId, room.id, setRoom);
        const plan = readSceneCoverage(sceneId)?.floorPlan;
        if (!plan || plan.roomId !== room.id) throw new Error(`The ${room.name} did not save on "${name}".`);
        const b = roomBounds(plan);
        if (Math.abs(b.maxX - b.minX - room.w) > 0.01 || Math.abs(b.maxY - b.minY - room.d) > 0.01) throw new Error(`The size of the ${room.name} did not save on "${name}".`);
        if ((plan.pieces ?? []).length !== room.pieces.length || (plan.openings ?? []).length !== room.openings.length) {
            throw new Error(`The pieces, doors or windows of the ${room.name} did not save on "${name}".`);
        }
        const doors = (plan.openings ?? []).filter((o) => o.kind === 'door' || o.kind === 'arch').length;
        const windows = (plan.openings ?? []).length - doors;
        const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
        const parts = [
            `${room.name}: ${r1(room.w)} × ${r1(room.d)} m, ${PLAN_WORDS.setting[planSettingOf(plan)]}`,
            `${n(doors, 'door', 'doors')}, ${n(windows, 'window', 'windows')}, ${n((plan.pieces ?? []).length, 'piece', 'pieces')}, ${n((plan.lights ?? []).length, 'starting light', 'starting lights')}`,
        ];
        let words = fromSet ? `Floor plan from the 3D set: ${setRoomSizeWords(room)}.` : `${parts.join('; ')}.`;
        if (report.keptSideWords.length) words += ` Your words for ${report.keptSideWords.join(', ')} were kept.`;
        if (report.lightsOff.length) words += ` Switched off in this room, not added: ${report.lightsOff.join(', ')}.`;
        if (report.clamped.length) words += ` The room is smaller, so ${report.clamped.join(', ')} ${report.clamped.length === 1 ? 'was' : 'were'} moved inside the walls.`;
        if (night && report.next.floorPlan.lights?.some((l) => l.kind === 'moon')) words += ' The scene is NIGHT, so the window light is moonlight.';
        followSize(sceneId);
        if (fromSet) autoReadRoom(sceneId); // t_6e5c9cf8: the first time, read the room's doors, windows, pieces
        return { roomId: room.id, name: room.name, plan, clamped: report.clamped, lightsOff: report.lightsOff, keptSideWords: report.keptSideWords, words };
    });
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** t_49edd6c1: lay the 3D set's room on a scene whose plan has NO room yet (`planWaitsForSetRoom`) — never on a
 *  room the director made or picked (the Ready room list asks for that). Same pickRoom door; ONE change.
 *  null = nothing to do (no measured set, or the plan is the director's). */
export function laySetRoomIfWaiting(sceneId: string): PickedRoom | null {
    const room = sceneSetRoom(sceneId);
    if (!room) return null;
    const cov = readSceneCoverage(sceneId);
    const heading = project().scenes.find((s) => s.id === sceneId)?.heading;
    if (cov && !planWaitsForSetRoom(cov.floorPlan, heading)) return null;
    return pickRoom(sceneId, room.id);
}

/** t_49edd6c1: on opening a scene in Coverage. Its location's set is ready but not measured yet (a set made
 *  before measuring existed) → measure it first (loud on failure), then `laySetRoomIfWaiting`. */
export async function openSceneSetRoom(sceneId: string): Promise<PickedRoom | null> {
    const p = project();
    const scene = p.scenes.find((s) => s.id === sceneId);
    if (!scene) return null;
    const locId = sceneLocationId(scene, p.shotRows ?? [], p.bibleEntities);
    const set = locId ? p.bibleEntities.find((e) => e.id === locId)?.set3d : undefined;
    if (locId && set?.status === 'ready' && !set.room && !set.roomError) await measureLocationSetRoom(locId);
    return laySetRoomIfWaiting(sceneId);
}

/* ─── t_6e5c9cf8 "Read the room": the set's doors, windows, counter, booths, stools… on the floor plan ─── */

export interface ReadRoomResult {
    locationId: string;
    /** The scenes whose plans were written (every scene at the location on the set's room). */
    sceneIds: string[];
    /** "10 booths, 21 stools, counter, kitchen, 2 doors, 6 windows" */
    found: string;
    /** Things the reader was not sure about — kept on the plan. */
    unsure: string[];
    /** Things the reader named but the app could not place (plain words). */
    skipped: string[];
    /** The toast, read from the SAVED plan. */
    words: string;
}

const READING_ROOM = new Map<string, Promise<ReadRoomResult>>();

/** The scene's location + every scene there whose plan is the set's room. Loud, plain words. */
function readRoomTarget(sceneId: string): { locId: string; locName: string; roomId: string; sceneIds: string[]; question: string | null } {
    const name = sceneName(sceneId);
    const p = project();
    const scene = p.scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error(`There is no scene "${sceneId}".`);
    const locId = sceneLocationId(scene, p.shotRows ?? [], p.bibleEntities);
    const loc = locId ? p.bibleEntities.find((e) => e.id === locId) : undefined;
    if (!locId || !loc) throw new Error(`"${name}" has no Story Bible location, so there is no 3D set to read.`);
    if (loc.set3d?.status !== 'ready') throw new Error(`The 3D set of ${loc.name} is not ready — build it in the Story Bible first.`);
    if (!loc.set3d.room) throw new Error(`The floor plan of ${loc.name} has not been measured from its 3D set yet.`);
    const roomId = setRoomId(locId);
    if (readSceneCoverage(sceneId)?.floorPlan.roomId !== roomId) {
        throw new Error(`The floor plan of "${name}" is not the room from the 3D set — pick "From the 3D set" in the Room list first.`);
    }
    const sceneIds = p.scenes.map((s) => s.id).filter((id) => readSceneCoverage(id)?.floorPlan.roomId === roomId);
    const placed = sceneIds.flatMap((id) => placedByDirector(readSceneCoverage(id)!.floorPlan));
    const list = [...new Set(placed)].join(', ');
    const question = placed.length
        ? `Reading the room replaces the ${placed.length === 1 ? 'piece' : `${placed.length} things`} you placed (${list}). Replace ${placed.length === 1 ? 'it' : 'them'}?`
        : null;
    return { locId, locName: loc.name, roomId, sceneIds, question };
}

/** Read the room from the scene's 3D set (one AI call on the user's keys) and lay what it found — walls, pieces,
 *  doors, windows — on EVERY scene at that location on the set's room. ONE undo step (the plans + the set's
 *  camera spot together). People and cameras keep their place in the set (the room re-origins, they move with it).
 *  The director's own pieces / doors → RoomReplaceNeeded first (ask before replacing). The Room list's
 *  "Read the room", the AD's read_room and the auto-read after "From the 3D set" all call THIS. */
export function readRoomFromSet(sceneId: string, opts: { replace?: boolean } = {}): Promise<ReadRoomResult> {
    let t: ReturnType<typeof readRoomTarget>;
    try { t = readRoomTarget(sceneId); } catch (err) { return Promise.reject(err); }
    if (t.question && !opts.replace) return Promise.reject(new RoomReplaceNeeded(t.question));
    const running = READING_ROOM.get(t.locId);
    if (running) return running;
    const run = (async (): Promise<ReadRoomResult> => {
        const { answer, room } = await askRoomReader(t.locId);
        const got = landmarksToPlan(answer, room);
        // the director may have placed things during the read — ask again (nothing changed yet)
        const now = readRoomTarget(sceneId);
        if (now.question && !opts.replace) throw new RoomReplaceNeeded(now.question);
        const locNow = project().bibleEntities.find((e) => e.id === t.locId);
        const cur = locNow?.set3d?.room;
        if (!cur || cur.camX !== room.camX || cur.camY !== room.camY || cur.w !== room.w || cur.d !== room.d) {
            throw new Error(`The room of ${t.locName} changed while it was being read — read it again.`);
        }
        const next: SetRoom = { ...room, w: got.walls.w, d: got.walls.d, camX: got.cam.x, camY: got.cam.y, read: { pieces: got.pieces, openings: got.openings, words: got.words } };
        return coverageStep('Read the room', () => {
            saveSetRoomRead(t.locId, next);
            const lib = locationSetRoom(project().bibleEntities.find((e) => e.id === t.locId)!);
            if (!lib) throw new Error(`The room of ${t.locName} did not save.`);
            const shifted: LibraryRoom = { ...lib, shift: got.shift };
            for (const id of now.sceneIds) {
                useProjectStore.getState().applyCoverageRoom(id, lib.id, shifted);
                const plan = readSceneCoverage(id)?.floorPlan;
                if (!plan || plan.roomId !== lib.id || (plan.pieces ?? []).length !== got.pieces.length || (plan.openings ?? []).length !== got.openings.length) {
                    throw new Error(`The room read from the 3D set did not save on "${sceneName(id)}".`);
                }
                followSize(id);
            }
            const plan = readSceneCoverage(sceneId)!.floorPlan;
            const found = landmarkWords(plan.pieces ?? [], plan.openings ?? []);
            let words = `Read the room: ${found} — check them on the Floor plan.`;
            if (got.walls.from === 'answer') words += ` The room is ${r1(got.walls.w)} × ${r1(got.walls.d)} m inside its walls.`;
            if (got.unsure.length) words += ` Not sure about: ${got.unsure.join(', ')}.`;
            if (got.skipped.length) words += ` Could not place: ${got.skipped.join(', ')}.`;
            return { locationId: t.locId, sceneIds: now.sceneIds, found, unsure: got.unsure, skipped: got.skipped, words };
        });
    })().finally(() => { READING_ROOM.delete(t.locId); });
    READING_ROOM.set(t.locId, run);
    return run;
}

/** Locations the auto-read already ran for in this session (first time only; a saved read never re-runs). */
const AUTO_READ = new Set<string>();

/** t_6e5c9cf8: right after "From the 3D set" is laid — read the room once if it was never read. Runs in the
 *  background; the plan stays as it is on failure, and the failure is LOUD (toast + bell). */
function autoReadRoom(sceneId: string): void {
    const p = project();
    const scene = p.scenes.find((s) => s.id === sceneId);
    const locId = scene ? sceneLocationId(scene, p.shotRows ?? [], p.bibleEntities) : null;
    const room = locId ? p.bibleEntities.find((e) => e.id === locId)?.set3d?.room : undefined;
    if (!locId || !room || room.read || AUTO_READ.has(locId) || typeof window === 'undefined') return;
    AUTO_READ.add(locId);
    readRoomFromSet(sceneId).then(
        (r) => appToast.success(r.words),
        (err) => {
            const why = err instanceof Error ? err.message : String(err);
            appToast.error('The room could not be read from the 3D set.', `${why} The floor plan stays as it is — press "Read the room" in the Room list to try again.`);
            bell(`Read the room: ${why}`, 'error', undefined, 'Coverage');
        },
    );
}

/* ─── Placement words (C6a): the shot-list fold AND the AD's describeShotPlacement ─── */

/** The placement words of one setup from a given snapshot (the page renders from its props). Names from the Bible. */
export function placementOfSetup(p: Pick<Project, 'scenes' | 'bibleEntities' | 'coverage'>, cov: SceneCoverage, setupId: string): PlacementWords {
    const names = new Map(sceneCharactersOf(p, cov.sceneId).map((c) => [c.id, c.name]));
    // C12: a featured member's group (Bible groupLink) = the background layer behind them (group picture).
    const groupOf = (id: string) => {
        const gid = p.bibleEntities.find((e) => e.id === id)?.groupLink?.groupId;
        const g = gid ? p.bibleEntities.find((e) => e.id === gid) : undefined;
        return g ? { id: g.id, name: g.name } : null;
    };
    return placementWords(withFocus(cov, null, p.bibleEntities), setupId, { characterName: (id) => names.get(id), groupOf });
}

/** The placement words of one setup from the SAVED plan. Changes nothing; loud on a missing scene / setup. */
export function describeShotPlacement(sceneId: string, setupId: string): PlacementWords {
    const name = sceneName(sceneId);
    const cov = readSceneCoverage(sceneId);
    if (!cov) throw new Error(`"${name}" has no coverage yet — open it on the Coverage page first.`);
    return placementOfSetup(project(), shotMomentOf(cov, setupId), setupId);
}

/** A camera's first shot in script time (ties by id); none on the script = undefined. */
function firstLineOf(cov: SceneCoverage, setupId: string): SceneCoverage['lines'][number] | undefined {
    const idx = new Map((scriptOfScene(cov.sceneId)?.lines ?? []).map((l, i) => [l.id, i] as const));
    return cov.lines
        .filter((l) => l.setupId === setupId && idx.has(l.start?.lineId) && idx.has(l.end?.lineId))
        .sort((x, y) => idx.get(x.start.lineId)! - idx.get(y.start.lineId)! || (x.id < y.id ? -1 : 1))[0];
}

/** Each shot is its own moment in the blocking (owner 2026-10-30: "two different shots… we cut in the movement
 *  later, in the edit"). The scene AS IT STANDS when this setup's first shot (in script time) starts — Face-menu
 *  turns, hand starts, earlier walks applied: the SAME moment the picture prompt reads (frameCoverage 'start').
 *  Off-script / no shot → the saved spots. Fixes: describe said "her back" while the picture said "her face". */
export function shotMomentOf(cov: SceneCoverage, setupId: string): SceneCoverage {
    const ids = scriptOfScene(cov.sceneId)?.lines.map((l) => l.id) ?? [];
    const line = firstLineOf(cov, setupId);
    return line ? frameCoverage(cov, line, ids, 'start') : cov;
}

/** t_7be5b70f: what the picture model gets from Coverage for each shot on one setup — the EXACT
 *  `shotPictureWords(shotId).promptText` the render appends (same function, same inputs: one source), and the
 *  missing-data words that are NOT sent. STEP 7: + the end frame (kept for Muybridge). Shots by id. Changes nothing. */
export interface ShotModelWords { shotId: string; shot: string; modelGets: string; notSent: string; endFrame: string }
export function modelWordsOfSetup(sceneId: string, setupId: string): ShotModelWords[] {
    const name = sceneName(sceneId);
    const cov = readSceneCoverage(sceneId);
    if (!cov) throw new Error(`"${name}" has no coverage yet — open it on the Coverage page first.`);
    if (!cov.setups.some((s) => s.id === setupId)) throw new Error(`That camera is not in "${name}".`);
    const names = currentShotNames();
    const shotIds = [...new Set(cov.lines.filter((l) => l.setupId === setupId && !!l.shotId).map((l) => l.shotId!))];
    return shotIds.map((shotId) => {
        const r = shotPictureWords(shotId);
        return { shotId, shot: names.get(shotId) ?? shotId, modelGets: r?.promptText ?? '', notSent: r?.missingText ?? '', endFrame: r?.endFrameText ?? '' };
    });
}

/** STEP 7: THE Coverage words of one Storyboard picture, read from the open project — the start frame (sent with
 *  the still: who, where, facing, camera, the move and its way, what carried over, the room behind) and the end
 *  frame (kept for Muybridge). The render (the card's button AND the AD's make-picture), the card's "Blocking"
 *  line and the AD all call THIS — one text. null = the shot has no coverage (the prompt is exactly as before). */
export function shotPictureWords(shotId: string | null | undefined): CoveragePromptResult | null {
    if (!shotId) return null;
    const p = useProjectStore.getState().project;
    if (!p?.coverage) return null;
    return coverageForShot({ coverage: p.coverage, bibleEntities: p.bibleEntities, shotRows: p.shotRows, scenes: p.scenes }, shotId, scriptLineIdsOfShot(shotId), currentShotNames());
}

/* ─── Blocking plan (C4): one function per change, the drag AND the AD call these ─── */

/** The scene's characters (Bible ids): the scene's cast + anyone a setup is about. Names from the Bible. */
export function sceneCharacters(sceneId: string): SceneCharacter[] {
    return sceneCharactersOf(project(), sceneId, spokenNow());
}

/** Owner rule: where the SCREENPLAY puts each person at the start of this scene, on this plan's room (pieces,
 *  openings). [] when the scene is not in the screenplay or names no places. Changes nothing. */
export function scriptSpotsOf(sceneId: string, plan?: FloorPlan): ScriptSpot[] {
    const script = scriptOfScene(sceneId);
    if (!script) return [];
    const room = plan ?? readSceneCoverage(sceneId)?.floorPlan;
    if (!room || !hasRoom(room)) return [];
    // everyone in the scene BY NAME: the Bible's people + the names on the plan (old plans hold "auto-maya"-style ids the
    // Bible doesn't know — those came back as "someone" and the screenplay could not find them)
    // The plan's own people come first (their ids are what the diagram and the AD's moves use).
    const byName = new Map<string, { id: string; name: string }>();
    const add = (id: string, name: string) => { const k = name.trim().toLowerCase(); if (name && name !== 'someone' && !byName.has(k)) byName.set(k, { id, name }); };
    for (const a of Object.values(readSceneCoverage(sceneId)?.actorPositions ?? {})) add(a.id, a.name);
    for (const c of sceneCharacters(sceneId)) add(c.id, c.name);
    const people = [...byName.values()], p = project();
    // Step 5: what the read (or the director) says of each line, on the first screenplay line of it
    const staged = (lineId: string) => (p.scenes.find((s) => s.id === sceneId)?.techLines ?? []).filter((t) => t.sourceLineIds[0] === lineId).flatMap(stagingOn);
    const lines = script.lines.flatMap((l) => {
        const staging = stagingFor(staged(l.id), p.bibleEntities, people);
        return l.type === 'action' || staging.length ? [{ text: l.type === 'action' ? l.text : '', staging }] : [];
    });
    return scriptStaging(lines, people, room, { sharp: sceneSharpZone(sceneId, room) });
}

/** t_6b49b1b5: the 3D set's sharp area on this scene's plan (null = the plan is not the set's room / no ready set).
 *  Read by staging, auto cameras, the diagrams, the shot card's soft line and the AD's floor-plan report. */
export function sceneSharpZone(sceneId: string, plan?: FloorPlan): SharpZone | null {
    const p = project();
    const scene = p.scenes.find((s) => s.id === sceneId);
    const room = plan ?? readSceneCoverage(sceneId)?.floorPlan;
    if (!scene || !room) return null;
    const locId = sceneLocationId(scene, p.shotRows ?? [], p.bibleEntities);
    const set = locId ? p.bibleEntities.find((e) => e.id === locId)?.set3d : undefined;
    return sharpZoneForPlan(room, set, locId);
}

/** The script spots + the sharp area, for the auto placers (one helper: buttons and the AD both block through it). */
function stagingHelp(sceneId: string): StagingHelp {
    const scene = project().scenes.find((s) => s.id === sceneId);
    // a place with a measured 3D set waits for ITS room
    const room = sceneSetRoom(sceneId) ? null : roomForHeading(scene?.heading);
    return {
        spots: (plan) => scriptSpotsOf(sceneId, plan), sharp: (plan) => sceneSharpZone(sceneId, plan),
        room: room ? { id: room.id, night: isNightScene(scene) } : null,
        shots: (cov) => shotsToPlace(sceneId, cov), notes: [],
    };
}

/** Shot plan Step 6: what placing a camera needs of this scene AS IT IS BEING BUILT (`cov`, not saved yet): the script read
 *  live, and whom each shot means (readShot). A line with no shot row yet reads as the row it is about to get. */
function shotsToPlace(sceneId: string, cov: SceneCoverage, only?: { lineId: string; who: readonly string[] }): ShotsToPlace {
    const p = project(), lines = useScreenplayStore.getState().document?.lines ?? [];
    const ids = scriptOfScene(sceneId)?.lines.map((l) => l.id) ?? [];
    const fresh = shotRowsToAdd(cov, p.shotRows, ids);
    const rowOf = new Map(fresh.map((f) => [f.lineId, `shot-of-${f.lineId}`]));
    const rows = [...p.shotRows, ...fresh.map((f, i) => ({ action: '', prompt: '', ...f.fields, id: rowOf.get(f.lineId)!, sceneId, order: 1e6 + i }) as ShotRow)];
    const now = { ...cov, lines: cov.lines.map((l) => (rowOf.has(l.id) ? { ...l, shotId: rowOf.get(l.id)! } : l)) };
    const next = { ...p, shotRows: rows, coverage: { ...p.coverage, [sceneId]: now } };
    const live = withShotList(withScript(now, scriptFacts(next, sceneId, ids)), rows, currentShotNames());
    const people = Object.values(live.actorPositions);
    return {
        live, scriptLineIds: ids, ...(only ? { line: only.lineId } : {}),
        frame: (lineId, which) => frameCoverage(live, live.lines.find((l) => l.id === lineId)!, ids, which).actorPositions,
        holds: (lineId) => {
            const line = now.lines.find((l) => l.id === lineId);
            const on = now.setups.find((s) => s.id === line?.setupId)?.subjectIds ?? [];
            const read = readShot(next, line?.shotId, lines);
            // a plan's actor key can differ from the Bible id (old saves): matched by id, then by name
            return [...(read ? whomToHold(read, on) : on), ...(only?.lineId === lineId ? only.who : [])].flatMap((id) => {
                const name = p.bibleEntities.find((e) => e.id === id)?.name;
                const a = people.find((x) => x.id === id) ?? people.find((x) => !!name && entityNameKey('character', x.name) === entityNameKey('character', name));
                return a ? [a.id] : [];
            });
        },
    };
}

/** Step 7 "Reframe to hold everyone": the spot this shot's camera would get to hold these people too, and what there is to
 *  say about it (a wider lens, "too small to hold …"). Nothing saved. */
export function spotToHold(sceneId: string, lineId: string, who: readonly string[]): { spot: CameraSpot; notes: string[] } {
    const cov = project().coverage?.[sceneId], setupId = cov?.lines.find((l) => l.id === lineId)?.setupId;
    if (!cov || !setupId) throw new Error('That shot has no camera yet.');
    const help: StagingHelp = { ...stagingHelp(sceneId), shots: (c) => shotsToPlace(sceneId, c, { lineId, who }), notes: [] };
    planOf(sceneId);
    const spot = spotAgain(cov, sceneCharacters(sceneId), setupId, help);
    return { spot, notes: help.notes!.map((n) => n.text) };
}

/** What placing the cameras has to say, in the shot list's names. */
const placedWords = (sceneId: string, help: StagingHelp): string[] => {
    const cov = readSceneCoverage(sceneId);
    return cameraNoteWords(help.notes ?? [], (id) => cov?.setups.find((s) => s.id === id)?.label ?? '');
};

/** Shot plan Step 4: this scene keeps everyone in the room, but its technical lines say someone comes in or goes out → their
 *  names (the offer "Stage comings and goings from the script"). [] = it follows the script already, or nobody does. */
export function comingsToStage(sceneId: string): string[] {
    const raw = project().coverage?.[sceneId];
    if (!raw || followsScript(raw)) return [];
    const ids = sceneArrivals(raw, scriptFacts(project(), sceneId, scriptOfScene(sceneId)?.lines.map((l) => l.id))).map((c) => c.actorId);
    return ids.map((id) => raw.actorPositions[id].name);
}

/** "Stage comings and goings from the script" — the Floor plan's button AND the AD's reblockFromScript comingsOnly. The scene
 *  reads them live from now on; nobody and no camera is moved, nothing is copied. ONE undo step; reads it back. */
export const stageComings = undoable('Stage comings and goings from the script', function stageComings(sceneId: string): { who: string[]; words: string } {
    const who = comingsToStage(sceneId);
    if (!who.length) throw new Error(readSceneCoverage(sceneId) && followsScript(project().coverage![sceneId])
        ? `"${sceneName(sceneId)}" already takes comings and goings from the script.`
        : `The technical script has nobody placed in "${sceneName(sceneId)}" coming in or going out.`);
    useProjectStore.getState().followCoverageScript(sceneId);
    if (!project().coverage?.[sceneId]?.followsScript) throw new Error(`"${sceneName(sceneId)}" did not start following the script.`);
    followSize(sceneId);
    return { who, words: `Comings and goings now follow the script: ${andList(who)}.` };
});

/** shot-agrees-words: "Not in the room in this shot" / "In the room" — the person's right-click in Blocking AND the AD
 *  (setCharacterStartInShot inRoom). null = back to what the script / the shot before says. ONE undo step; reads back. */
export const setShotActorInRoom = undoable('Change who is in the room', thenSizes(function setShotActorInRoom(sceneId: string, lineId: string, actorId: string, inRoom: boolean | null): void {
    const cov = readSceneCoverage(sceneId);
    if (!cov) throw new Error('This scene has no lined script yet.');
    const had = cov.offSet?.[lineId]?.[actorId];
    const coming = Object.values(cov.offSet ?? {}).map((m) => m[actorId]?.openingId).find(Boolean);
    const mark = inRoom === null ? null : { off: !inRoom, by: 'hand' as const, ...(!inRoom && (had?.openingId ?? coming) ? { openingId: had?.openingId ?? coming } : {}) };
    setActorOffOp(cov, lineId, actorId, mark);                             // throws in plain words
    useProjectStore.getState().setCoverageActorOff(sceneId, lineId, actorId, mark);
    const now = readSceneCoverage(sceneId)!;
    const st = shotStartState(now, lineId, scriptOfScene(sceneId)?.lines.map((l) => l.id) ?? []);
    const off = st.offSet.some((o) => o.id === actorId);
    if (inRoom !== null && off === inRoom) throw new Error(`Whether ${now.actorPositions[actorId]?.name ?? 'they'} is in the room did not save.`);
}));

/** What the plan is, or WOULD be after the auto room/spots (NOT saved). Changes nothing. */
export function previewBlocking(sceneId: string): SceneCoverage {
    const scene = project().scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error(`That scene is not in this project (${sceneId}).`);
    const raw = project().coverage?.[sceneId] ?? seedFromShots(project(), sceneId);
    const blocked = autoBlockScene(raw, scene, sceneCharacters(sceneId), stagingHelp(sceneId));
    const shown = coverageAsShown(blocked);
    // a lens picked for a camera is not on its shot row yet: show it all the same
    const picked = new Map(blocked.setups.filter((s) => s.lens && s.lens !== raw.setups.find((x) => x.id === s.id)?.lens).map((s) => [s.id, s.lens]));
    return picked.size ? { ...shown, setups: shown.setups.map((s) => (picked.has(s.id) ? { ...s, lens: picked.get(s.id) } : s)) } : shown;
}

/** Give the scene its room, actor spots and camera spots where missing (ONE change). Never moves placed things.
 *  `say` gets what placing the cameras has to say ("1C: Used the 24mm to hold …") — a door with a message shows it; without `say` it is a toast. */
export function blockScene(sceneId: string, say?: string[]): SceneCoverage {
    openSceneCoverage(sceneId);
    const chars = sceneCharacters(sceneId);
    if (needsBlocking(readSceneCoverage(sceneId)!, chars)) {
        const help = stagingHelp(sceneId);
        useProjectStore.getState().blockSceneCoverage(sceneId, chars, help);
        const said = placedWords(sceneId, help);
        // no message of its own to put them in (the Floor plan opening, a fill before another step) → the director is told here
        if (say) say.push(...said);
        else if (said.length) appToast.info(said.join(' '));
    }
    const after = readSceneCoverage(sceneId)!;
    if (needsBlocking(after, chars)) throw new Error(`The floor plan for "${sceneName(sceneId)}" did not save.`);
    return after;
}

/** Step 5: where a person is when a shot starts, in words ("Leo lies in the bed"; "The Witch is not in the room yet at the start of 1A").
 *  No shot = the scene's first one; `p` = a saved spot to say instead of their start in that shot. */
export function personAtShot(sceneId: string, actorId: string, p?: Point, lineId?: string): { words: string; off: boolean } {
    const cov = readSceneCoverage(sceneId);
    const a = cov?.actorPositions[actorId];
    if (!cov || !a) throw new Error('That character is not on this floor plan.');
    const ids = scriptOfScene(sceneId)?.lines.map((l) => l.id) ?? [];
    const order = timeOrder(cov, ids), line = lineId ?? order[0];
    const st = line ? shotStartState(cov, line, ids) : null;
    if (st?.offSet.some((o) => o.id === actorId)) {
        const later = order.slice(order.indexOf(line) + 1).some((l) => shotStartState(cov, l, ids).actors.some((x) => x.id === actorId));
        const shot = lineLabel(sceneId, line);
        return { words: `${a.name} is not in the room${later ? ' yet' : ''} at the start of ${shot === 'the line' ? 'that shot' : shot}`, off: true };
    }
    return { words: `${a.name} ${personWords(cov, p ?? st?.actors.find((x) => x.id === actorId)?.start ?? a, actorId, line)}`, off: false };
}

export interface Reblocked {
    sceneId: string;
    /** People whose spot changed (plain names). */
    moved: string[];
    /** Cameras kept where the director put them (shot names, e.g. "1B"). */
    keptCameras: string[];
    /** Cameras placed again around the people. */
    placedCameras: string[];
    /** What changed, read from the SAVED plan. */
    words: string;
}

/** The plain list "Maya", "Maya and Deke", "Maya, Deke and Sal". */
const andList = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * t_0683287c: re-block the scene FROM THE SCRIPT, even when it is already blocked — the Floor plan's
 * "Re-block from the script" button AND the AD's reblockFromScript (one action, two doors). Re-runs the SAME staging
 * as blockScene (scriptSpotsOf + the sharp area): everyone the script places goes to their script spot, auto
 * cameras are placed again, a camera the director placed by hand never moves. Someone the director moved by hand
 * would move → RoomReplaceNeeded (the same ask-first card as pickRoom); { replace: true } on a yes. ONE undo step.
 */
export function reblockFromScript(sceneId: string, opts: { replace?: boolean } = {}): Reblocked {
    const name = sceneName(sceneId);
    const scene = project().scenes.find((s) => s.id === sceneId)!;
    if (!readSceneCoverage(sceneId)) blockScene(sceneId);
    const before = readSceneCoverage(sceneId)!;
    if (!hasRoom(before.floorPlan)) throw new Error(`"${name}" has no floor plan yet.`);
    const chars = sceneCharacters(sceneId);
    const script = scriptSpotsOf(sceneId).filter((s) => s.spot);
    if (!script.length) throw new Error(`The screenplay does not say where anyone stands in "${name}" on this room, so there is nothing to re-block from. Place the people by hand, or add where they are to the action lines.`);
    // the SAVED scene (the script is read live while placing); re-block moves marks only: no lens is picked
    const help: StagingHelp = { ...stagingHelp(sceneId), keepLens: true };
    const want = reblockScene(project().coverage![sceneId], scene, chars, help);
    const movedIds = Object.keys(want.actorPositions).sort().filter((id) => {
        const a = before.actorPositions[id], b = want.actorPositions[id];
        return !a || !same(a.x, b.x) || !same(a.y, b.y) || !same(a.facingDeg, b.facingDeg);
    });
    const hand = movedIds.filter((id) => before.actorPositions[id]?.byHand).map((id) => before.actorPositions[id].name);
    if (hand.length && !opts.replace) {
        throw new RoomReplaceNeeded(`Re-blocking from the script moves ${andList(hand)}, whom you placed by hand. Move them back to where the script says?`);
    }
    return coverageStep('Re-block from the script', () => {
        const st = useProjectStore.getState();
        for (const id of movedIds) st.setCoverageActorPosition(sceneId, want.actorPositions[id]);
        const autoCams = want.setups.filter((s) => !s.byHand);
        for (const s of autoCams) st.updateCoverageSetup(sceneId, s.id, { x: s.x, y: s.y, aim: { ...s.aim } });
        st.followCoverageScript(sceneId);   // who comes in and goes out is read from the script from now on (hand marks stay)
        if (!project().coverage?.[sceneId]?.followsScript) throw new Error(`"${name}" did not start following the script.`);
        // read it back: every scripted person on their spot, every hand camera untouched
        const after = readSceneCoverage(sceneId)!;
        for (const id of movedIds) {
            const a = after.actorPositions[id], b = want.actorPositions[id];
            if (!a || !same(a.x, b.x) || !same(a.y, b.y) || a.byHand) throw new Error(`${b.name} did not move to the script's spot in "${name}".`);
        }
        for (const s of before.setups.filter((x) => x.byHand)) {
            const n = after.setups.find((x) => x.id === s.id);
            if (!n || !same(n.x, s.x) || !same(n.y, s.y)) throw new Error(`Camera ${s.label} moved, but you placed it by hand.`);
        }
        // H-RT-5 (owner 2026-11-13): re-block moves MARKS only (people + the auto cameras around them). Who each shot is
        // on, its size and the shot list are NOT re-saved here — each of those needs its own ask (no followSize).
        const moved = movedIds.map((id) => after.actorPositions[id].name);
        const keptCameras = after.setups.filter((s) => s.byHand).map((s) => s.label || '?');
        const placedCameras = after.setups.filter((s) => !s.byHand && hasSpot(s)).map((s) => s.label || '?');
        let words = moved.length ? `Re-blocked from the script: ${andList(moved)} ${moved.length === 1 ? 'is' : 'are'} where the script says.` : 'Re-blocked from the script: everyone was already where the script says.';
        if (placedCameras.length) words += ` Cameras placed again: ${placedCameras.join(', ')}.`;
        if (keptCameras.length) words += ` Camera${keptCameras.length === 1 ? '' : 's'} kept where you put it: ${keptCameras.join(', ')}.`;
        const said = placedWords(sceneId, help);
        if (said.length) words += ` ${said.join(' ')}`;
        return { sceneId, moved, keptCameras, placedCameras, words };
    });
}

function setupOf(sceneId: string, setupId: string): CameraSetup {
    const s = readSceneCoverage(sceneId)?.setups.find((x) => x.id === setupId);
    if (!s) throw new Error(`That camera is not in "${sceneName(sceneId)}".`);
    return s;
}

function planOf(sceneId: string) {
    sceneName(sceneId);
    const cov = readSceneCoverage(sceneId);
    if (!cov || !hasRoom(cov.floorPlan)) throw new Error(`"${sceneName(sceneId)}" has no floor plan yet.`);
    return cov.floorPlan;
}

function finitePoint(p: Point, what: string): void {
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) throw new Error(`${what} needs a spot in metres (x and y).`);
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** Move a camera to a spot (metres). It keeps looking the same way. */
export const moveCamera = undoable('Move a camera', function moveCamera(sceneId: string, setupId: string, to: Point): CameraSetup {
    finitePoint(to, 'Moving a camera');
    const s = setupOf(sceneId, setupId);
    if (!insideRoom(planOf(sceneId), to)) throw new Error(`Camera ${s.label} can't go outside the room.`);
    const aim = { x: s.aim.x + (to.x - s.x), y: s.aim.y + (to.y - s.y) };
    useProjectStore.getState().updateCoverageSetup(sceneId, setupId, { x: to.x, y: to.y, aim, byHand: true });
    const after = setupOf(sceneId, setupId);
    if (!same(after.x, to.x) || !same(after.y, to.y)) throw new Error(`Camera ${s.label} did not move.`);
    followSize(sceneId);
    return setupOf(sceneId, setupId);
});

/** Aim a camera at a spot on the plan (metres). */
export const aimCamera = undoable('Turn a camera', function aimCamera(sceneId: string, setupId: string, at: Point): CameraSetup {
    finitePoint(at, 'Aiming a camera');
    const s = setupOf(sceneId, setupId);
    if (same(at.x, s.x) && same(at.y, s.y)) throw new Error(`Camera ${s.label} can't aim at its own spot.`);
    useProjectStore.getState().updateCoverageSetup(sceneId, setupId, { aim: { x: at.x, y: at.y }, byHand: true });
    const after = setupOf(sceneId, setupId);
    if (!same(after.aim.x, at.x) || !same(after.aim.y, at.y)) throw new Error(`Camera ${s.label} did not turn.`);
    followSize(sceneId);
    return setupOf(sceneId, setupId);
});

function actorOf(sceneId: string, actorId: string): Actor {
    const a = readSceneCoverage(sceneId)?.actorPositions[actorId];
    if (!a) throw new Error(`That character has no spot in "${sceneName(sceneId)}" yet.`);
    return a;
}

/** Move a character to a spot (metres) — their ONE spot for this scene. */
export const moveActor = undoable('Move a character', thenSizes(function moveActor(sceneId: string, actorId: string, to: Point): Actor {
    finitePoint(to, 'Moving a character');
    const a = actorOf(sceneId, actorId);
    if (!insideRoom(planOf(sceneId), to)) throw new Error(`${a.name} can't go outside the room.`);
    useProjectStore.getState().setCoverageActorPosition(sceneId, { ...a, x: to.x, y: to.y, byHand: true });
    const after = actorOf(sceneId, actorId);
    if (!same(after.x, to.x) || !same(after.y, to.y)) throw new Error(`${a.name} did not move.`);
    return after;
}));

/** C16b: the Bible characters that can still go on this scene's floor plan (scene cast first). */
export function placeableCharactersOf(sceneId: string): { id: string; name: string; inScene: boolean }[] {
    const cov = readSceneCoverage(sceneId), p = project();
    return placeableCharacters(p.bibleEntities ?? [], sceneCharacters(sceneId).map((c) => c.id), Object.keys(cov?.actorPositions ?? {}), voiceOnlyIds(p.bibleEntities, p.scenes));
}

/** C16b: a Story Bible character by id or name ("the Conductor" = "Conductor"). Throws, listing who CAN be
 *  placed, when there is no such character — a person is never made up. Background groups are not characters here. */
export function bibleCharacterOf(sceneId: string, words: string): { id: string; name: string } {
    const want = String(words ?? '').trim().replace(/^the\s+/i, '');
    const chars = (project().bibleEntities ?? []).filter((e) => e.type === 'character' && !isBackgroundGroup(e));
    const byId = chars.find((e) => e.id === want);
    if (byId) return { id: byId.id, name: byId.name };
    const named = chars.filter((e) => e.name.trim().toLowerCase() === want.toLowerCase());
    if (named.length === 1) return { id: named[0].id, name: named[0].name };
    if (named.length > 1) throw new Error(`More than one Story Bible character is called "${want}" — name one by id.`);
    const can = placeableCharactersOf(sceneId).map((c) => c.name);
    throw new Error(`"${want}" is not a character in the Story Bible, so they can't go on the floor plan. ` +
        `Characters you can place: ${can.join(', ') || 'none — add them in the Story Bible first'}.`);
}

/** C16b: put a Story Bible character on this scene's floor plan at a spot (metres) — the Floor plan tab's
 *  "+ Character" pick AND the AD's placeCharacterOnFloorPlan call this. Real characters only: never a
 *  background group (they have areas), a place or a made-up person. Already on the plan = they move there. */
export const placeCharacter = undoable('Place a character', thenSizes(function placeCharacter(sceneId: string, characterId: string, to: Point, facingDeg?: number): Actor {
    finitePoint(to, 'Placing a character');
    const e = (project().bibleEntities ?? []).find((x) => x.id === characterId);
    if (!e) throw new Error(`"${characterId}" is not a character in the Story Bible — add them there first.`);
    if (e.type !== 'character') throw new Error(`${e.name} is not a character (the Story Bible has them as a ${e.type}).`);
    if (isBackgroundGroup(e)) throw new Error(`${e.name} is a background group — place their area with "Place on plan" instead.`);
    // KLOTHO-A: THE voice-only rule — a narrator / V.O. is never a mark on the floor (the card's "On screen" switch undoes it)
    const off = offScreenKind(e, project().scenes);
    if (off) throw new Error(`${voiceOnlyWords(e.name, off)} Switch their Story Bible card to "On screen" first if they really appear.`);
    if (!insideRoom(planOf(sceneId), to)) throw new Error(`${e.name} can't go outside the room.`);
    const was = readSceneCoverage(sceneId)?.actorPositions[characterId];
    const deg = facingDeg ?? was?.facingDeg ?? 90;
    if (!Number.isFinite(deg)) throw new Error('Placing a character needs a direction in degrees.');
    const next: Actor = { ...(was ?? {}), id: e.id, name: e.name, x: to.x, y: to.y, byHand: true, facingDeg: Math.round((((deg % 360) + 360) % 360) * 10) / 10 };
    useProjectStore.getState().setCoverageActorPosition(sceneId, next);
    const after = actorOf(sceneId, characterId);
    if (!same(after.x, to.x) || !same(after.y, to.y)) throw new Error(`${e.name} did not land on the floor plan.`);
    return after;
}));

/** Turn a character to face a direction (degrees: 0 = right of the plan, 90 = down). */
export const turnActor = undoable('Turn a character', function turnActor(sceneId: string, actorId: string, facingDeg: number): Actor {
    if (!Number.isFinite(facingDeg)) throw new Error('Turning a character needs a direction in degrees.');
    const a = actorOf(sceneId, actorId);
    const deg = Math.round((((facingDeg % 360) + 360) % 360) * 10) / 10;
    useProjectStore.getState().setCoverageActorPosition(sceneId, { ...a, facingDeg: deg });
    const after = actorOf(sceneId, actorId);
    if (!same(after.facingDeg, deg)) throw new Error(`${a.name} did not turn.`);
    return after;
});

/* ─── Inside / outside + compass + side words (C4b): the panel AND the AD tools call these ─── */

/** Interior ↔ Exterior (ONE change). Keeps the plan's size, every camera and character, and the side words. */
export const setPlanSetting = undoable('Switch inside / outside', function setPlanSetting(sceneId: string, setting: PlanSetting): FloorPlan {
    if (setting !== 'interior' && setting !== 'exterior') throw new Error('A floor plan is Interior or Exterior.');
    const plan = planOf(sceneId);
    if (plan.setting !== setting) useProjectStore.getState().setCoveragePlanSetting(sceneId, setting);
    const after = planOf(sceneId);
    if (planSettingOf(after) !== setting) throw new Error(`The floor plan did not switch to ${PLAN_WORDS.setting[setting]}.`);
    return after;
});

/** Turn the compass: North points `northDeg` clockwise from up the plan (ONE change). */
export const rotateCompass = undoable('Turn the compass', function rotateCompass(sceneId: string, northDeg: number): FloorPlan {
    if (!Number.isFinite(northDeg)) throw new Error('Turning the compass needs a direction in degrees.');
    planOf(sceneId);
    useProjectStore.getState().rotateCoverageCompass(sceneId, northDeg);
    const after = planOf(sceneId);
    const want = Math.round((((northDeg % 360) + 360) % 360) * 10) / 10 % 360;
    if (!same(after.northDeg ?? Number.NaN, want)) throw new Error('The compass did not turn.');
    return after;
});

/** Plain words for what is on one side / wall, by id (ONE change). Blank clears it. */
export const describeSide = undoable('Describe a side', function describeSide(sceneId: string, sideId: string, text: string): FloorPlan {
    const plan = planOf(sceneId);
    if (!plan.walls.some((w) => w.id === sideId)) throw new Error(`There is no side "${sideId}" on the floor plan of "${sceneName(sceneId)}".`);
    const want = String(text ?? '').replace(/\s+/g, ' ').trim();
    useProjectStore.getState().describeCoverageSide(sceneId, sideId, want);
    const after = planOf(sceneId);
    if ((after.walls.find((w) => w.id === sideId)?.description ?? '') !== want) throw new Error(`The words for ${PLAN_WORDS.sideName(sideLabel(after, sideId))} did not save.`);
    return after;
});

/* ─── "Cover this scene" (C5): the button AND the AD tool call this ─── */

export interface CoverSceneResult {
    added: number;
    /** Labels of the new setups, in cut order ("1D", "1E"). */
    setups: string[];
    lines: CoverageLine[];
    /** What to tell the filmmaker ("Added 2 lines: 1D Medium, 1E Medium."). */
    message: string;
    /** t_8ca711a6: the directing style that covered it ('classical', 'french-new-wave'…). */
    style: string;
    /** t_8ca711a6: loud notes to say WITH the message ("No turn set; tell me where the scene turns."). Never dropped. */
    notes: string[];
    /** Of `notes`: what placing the new cameras had to say. */
    cameraNotes: string[];
}

/** t_8ca711a6: what both doors SAY after "Cover this scene": the message + every note (never a note dropped). */
export function coverSceneWords(out: CoverSceneResult): string {
    return [out.message, ...out.notes].join(' ');
}

/** Who speaks each script line as the script read has it (propose SpeakerOf): a voice is nobody a camera can be on. */
function speakerOfLine(sceneId: string): SpeakerOf {
    const said = new Map<string, string | null>();
    for (const t of project().scenes.find((s) => s.id === sceneId)?.techLines ?? []) {
        if (t.kind !== 'dialogue' || !t.speaker) continue;
        for (const id of t.sourceLineIds) if (!said.has(id)) said.set(id, (t.presence[t.speaker] ?? 'present') === 'present' ? t.speaker : null);
    }
    return (id) => said.get(id);
}

/**
 * Line the scene in a directing style (rule-based, free, no AI): Classical = a Medium per
 * speaker, Closes on the later half of each speaker's lines + a Close on the turn; Classical comedy / Soviet
 * montage / French New Wave = their own recipes (lib/coverage/propose.ts) — never a Wide of the whole scene by itself (decision 4: a note offers it) — plain lines (every shot is a shot, owner 2026-12-04), on cameras placed on one
 * side of the actors. `style` defaults to the shot list's directing style. ONE store change (seeds the scene first
 * if it was never opened). Adds only; a second run adds nothing. Reads the saved coverage back and throws if the
 * lines did not stick.
 */
export const coverScene = undoable('Cover this scene', function coverScene(sceneId: string, opts?: { style?: string }): CoverSceneResult {
    const name = sceneName(sceneId);
    const script = sceneScriptOf(sceneId);
    const chars = sceneCharacters(sceneId);
    // TRAP (t_0d499d29): the picked AD (Settings) comes BEFORE preferredDirectingStyle — that store is not
    // persisted and a loaded project resets it to 'classical', so it alone said Classical while Margaux was the AD.
    const style = opts?.style?.trim() || activePersonaDirectingStyle() || usePipelineUIStore.getState().preferredDirectingStyle || 'classical';
    const proposal = proposeCoverage(script, previewSceneCoverage(sceneId), chars, { style, speakerOf: speakerOfLine(sceneId) });
    const notes = [...(proposal.notes ?? [])];
    if (proposal.lines.length === 0) {
        return { added: 0, setups: [], lines: [], style, notes, cameraNotes: [], message: `Nothing to add — "${name}" already has every line "Cover this scene" would suggest.` };
    }
    const help = stagingHelp(sceneId);
    // the scene's lines ride along: each new row's moment = its line, in the SAME one change
    useProjectStore.getState().addCoverageProposal(sceneId, proposal, chars, help, script.lines);
    syncLineLinks(sceneId, script);   // read-back check (in step after the one change → writes nothing)
    const cov = readSceneCoverage(sceneId);
    const saved = proposal.lines.map((l) => cov?.lines.find((x) => x.id === l.id));
    if (saved.some((l) => !l || !l.shotId)) throw new Error(`The new lines for "${name}" did not save as shots.`);
    // STEP 1: the new shots' names + sizes as the shot list shows them, in shot-list order
    const shown = (saved as CoverageLine[]).map((l) => ({ name: lineLabel(sceneId, l.id), size: sizeLabel(l.size) }));
    const cameraNotes = placedWords(sceneId, help);
    notes.push(...cameraNotes);
    const parts = shown.map((s) => `${s.name} ${s.size}`);
    const n = proposal.lines.length;
    return {
        added: n,
        setups: shown.map((s) => s.name),
        lines: saved as CoverageLine[],
        style,
        notes,
        cameraNotes,
        message: `Added ${n} line${n === 1 ? '' : 's'}: ${parts.join(', ')}.`,
    };
});

/**
 * t_8ca711a6: mark the script line where the scene TURNS (null = no turn). Film Rule −1: only an action or dialogue
 * line of this scene — a heading / cue / parenthetical throws in plain words. Opens the scene's coverage first
 * (like drawLine). ONE change (on Ctrl+Z); reads it back. The script menu's "This is the turn" and the AD call this.
 */
export const setSceneTurn = undoable('Set the turn', function setSceneTurn(sceneId: string, lineId: string | null): string | null {
    const name = sceneName(sceneId);
    const script = sceneScriptOf(sceneId);
    if (lineId !== null) checkTurnLine(script.lines, lineId);
    openSceneCoverage(sceneId);
    useProjectStore.getState().setCoverageSceneTurn(sceneId, lineId);
    const now = readSceneCoverage(sceneId)?.turnLineId ?? null;
    if (now !== lineId) throw new Error(lineId ? `The turn of "${name}" did not save.` : `The turn of "${name}" is still set.`);
    return now;
});

/**
 * t_8ca711a6: each shot row's dim "why" line (shot id → "Close on the turn."), read from its margin line
 * (lib/coverage whyThisShot) with the shot list's size and the Story Bible's names. A row with several lines uses
 * its first by id (the shot list's own rule). The shot list and the AD's readCoverage show these SAME words.
 */
export function shotWhyLines(sceneId: string): Map<string, string> {
    const out = new Map<string, string>();
    const saved = readSceneCoverage(sceneId);
    const script = scriptOfScene(sceneId);
    if (!saved || !script) return out;
    const cov = withFocus(saved, script.lines.map((l) => l.id), project().bibleEntities);
    const p = project();
    const doc = useScreenplayStore.getState().document?.lines ?? [];
    const live = new Map(p.shotRows.filter((r) => r.sceneId === sceneId).map((r) => [r.id, r]));
    const nameOf = (id: string) => p.bibleEntities.find((e) => e.id === id)?.name;
    for (const l of [...cov.lines].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
        if (!l.shotId || !live.has(l.shotId) || out.has(l.shotId) || !l.start.lineId || !l.end.lineId) continue;
        out.set(l.shotId, whyThisShot(cov, l.id, script.lines, nameOf, live.get(l.shotId)!.shotFraming ?? null, readShot(p, l.shotId, doc)));
    }
    return out;
}

/** t_8ca711a6: each of the scene's shot rows' "In frame / Off frame" names — the SAME shotCast + shotFrameNames
 *  the shot list shows (the camera decides). The AD's readCoverage reports these per row. */
export function shotFrameWords(sceneId: string): Map<string, ShotFrameNames> {
    const p = project();
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    const out = new Map<string, ShotFrameNames>();
    for (const r of p.shotRows.filter((x) => x.sceneId === sceneId)) {
        out.set(r.id, shotFrameNames(shotCast(r, lines, p.bibleEntities, p), p.bibleEntities));
    }
    return out;
}

/** shot-agrees-words: a shot's orange line and its "Starts on …, ends on …" (lib/shot-agreement) — the card, the AD. */
export function shotAgreementWords(shotId: string): { agreement: ShotAgreement | null; warning: string | null; ends: string | null; size: string | null; onPurpose: string[] } {
    const p = project();
    const row = p.shotRows.find((r) => r.id === shotId);
    const read = readShot(p, shotId, useScreenplayStore.getState().document?.lines ?? []);
    const agreement = read?.agreement ?? null;
    return {
        agreement, warning: agreementWarning(agreement, p.bibleEntities), ends: moveEndWords(agreement, p.bibleEntities),
        size: row ? sizeWarning(currentShotNames().get(shotId) ?? 'This shot', row, read) : null,
        // decision 10: said as "on purpose", never as a warning
        onPurpose: row ? shotFindings(currentShotNames().get(shotId) ?? 'This shot', row, read, p.bibleEntities).flatMap((f) => (f.mark ? [`On purpose${f.mark.reason ? ` (${f.mark.reason})` : ''}: ${f.words}`] : [])) : [],
    };
}

/** Step 9: what readCoverage adds to a shot: its open warnings, and the quiet note of an old picture. */
export async function shotWarningsRead(): Promise<(shotId: string | null | undefined) => { openWarnings?: string[]; pictureNote?: string }> {
    const { openFindingsNow, oldPictureNote } = await import('./shot-findings-now');
    return (id) => {
        const open = id ? openFindingsNow(id) : [], note = id ? oldPictureNote(id) : null;
        return { ...(open.length ? { openWarnings: open } : {}), ...(note ? { pictureNote: note } : {}) };
    };
}

/* ─── Job 14 (t_4ebb0498): "Rebuild shot list" — the button beside "Cover this scene" AND the AD tool ─── */

export interface RebuildShotListResult {
    /** Shot names removed (as the shot list showed them before), in shot-list order. */
    removed: string[];
    /** Shots "Cover this scene" added back from the script. */
    added: number;
    /** What both doors say. */
    message: string;
}

/**
 * Clean ONE scene's shot list: remove the rows that are no filmable moment (`unfilmableShots`: only the heading,
 * only a cue, no script lines — rows saved before Film Rule −1) with `deleteShot` (row + its margin lines + an
 * emptied setup), then fill back with `coverScene` (no new engine). ONE undo step. Filmable rows are never touched.
 * ANY row to remove → `RoomReplaceNeeded` listing every shot + reason (ask first; call again with { replace: true }).
 * Nothing to remove → just fills from the script, no question.
 * Reads back: an unfilmable row left → plain error.
 */
export const rebuildShotList = undoable('Rebuild shot list', function rebuildShotList(sceneId: string, opts: { replace?: boolean } = {}): RebuildShotListResult {
    const name = sceneName(sceneId);
    const script = sceneScriptOf(sceneId);
    const names = currentShotNames();
    const rows = sceneShots(project().shotRows, sceneId);
    const ids = unfilmableShots(rows, script.lines);
    const gone = ids.map((id) => {
        const row = rows.find((r) => r.id === id)!;
        return { id, name: names.get(id) ?? 'a shot', why: unfilmableReason(row, script.lines) ?? '', take: shotHasTake(row) };
    });
    // Job 14b: ANY removal asks first — a "no script lines" row may be a shot the user added by hand
    // (ShotRow has no made-by-hand mark), so every shot to go is named with its reason; nothing changes until { replace: true }.
    if (gone.length && !opts.replace) {
        const list = gone.map((g) => `${g.name} — ${g.why}${g.take ? ', has a picture' : ''}`).join('; ');
        throw new RoomReplaceNeeded(gone.length === 1
            ? `Rebuilding the shot list removes ${list}. Remove it?`
            : `Rebuilding the shot list removes ${gone.length} shots: ${list}. Remove them?`);
    }
    // keepMedia: Ctrl+Z on this step brings the row back WITH its picture
    for (const g of gone) deleteShot(g.id, { keepMedia: true });
    const cover = coverScene(sceneId);
    const left = unfilmableShots(sceneShots(project().shotRows, sceneId), script.lines);
    if (left.length) throw new Error(`Rebuilding "${name}" left ${left.length} shot${left.length === 1 ? '' : 's'} that only hold${left.length === 1 ? 's' : ''} a heading or a name.`);
    const n = cover.added;
    const addedWords = n ? `Added ${n} shot${n === 1 ? '' : 's'} from the script.` : 'Every moment of the script already has a shot.';
    if (!gone.length && !n) return { removed: [], added: 0, message: 'Nothing to rebuild — every shot is a real moment.' };
    const removedWords = gone.length
        ? `Removed ${andList(gone.map((g) => `${g.name} (${g.why})`))}. `
        : 'Every shot is a real moment. ';
    return { removed: gone.map((g) => g.name), added: n, message: [removedWords + addedWords, ...cover.cameraNotes].join(' ') };
});

/** Take a line off the script. A setup left with no lines goes too, unless it came from a shot. */
export const removeLine = undoable('Remove a line', function removeLine(sceneId: string, lineId: string): void {
    const before = lineOf(sceneId, lineId);
    if (!before) throw new Error(`That line is not in "${sceneName(sceneId)}".`);
    const label = lineLabel(sceneId, lineId);
    const st = useProjectStore.getState();
    st.removeCoverageLine(sceneId, lineId);
    const cov = readSceneCoverage(sceneId)!;
    if (cov.lines.some((l) => l.id === lineId)) throw new Error(`Line ${label} is still on the script.`);
    // a setup left with no lines goes too, unless it was built from a shot already in the shot list (setup-<shotId>)
    const orphan = before.setupId !== seededSetupId(before.shotId ?? '') && !cov.lines.some((l) => l.setupId === before.setupId)
        && cov.setups.some((s) => s.id === before.setupId);
    if (orphan) st.removeCoverageSetup(sceneId, before.setupId);
    // t_637dd033: a kept shot setup keeps only live script lines, once each (no dead/duplicate ids left behind)
    const kept = orphan ? undefined : cov.setups.find((s) => s.id === before.setupId);
    if (kept) {
        const script = scriptOfScene(sceneId);
        const live = new Set(script ? script.lines.map((l) => l.id) : kept.lineIds);
        const clean = [...new Set(kept.lineIds)].filter((id) => live.has(id));
        if (clean.length !== kept.lineIds.length) st.updateCoverageSetup(sceneId, kept.id, { lineIds: clean });
    }
});

/* ─── Rule checks (C7): the drawer AND the AD tools call these ─── */

export interface CoverageCheck {
    sceneId: string;
    findings: SceneFinding[];
    /** Setup id → label ("1A"), for every setup a finding names. */
    labels: Record<string, string>;
    /** Header indicator ("2 rule notes"), '' when nothing is open. */
    notes: string;
}

/** Every phase-1 rule check over the scene (180° line · 30° rule · uncovered script). Changes nothing.
 *  A scene never opened is checked as it WOULD be (built from its shots). Throws if the scene
 *  is not in the screenplay — never a fake "no problems". */
export function checkCoverage(sceneId: string): CoverageCheck {
    return coverageCheckOf(project(), sceneId, previewSceneCoverage(sceneId), sceneScriptOf(sceneId));
}

/** The same check from a given snapshot (the page renders from its props). Pure. */
export function coverageCheckOf(
    p: Pick<Project, 'scenes' | 'bibleEntities' | 'coverage'>, sceneId: string, cov: SceneCoverage, script: { lines: readonly ScreenplayLine[] },
): CoverageCheck {
    const scene = p.scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error(`That scene is not in this project (${sceneId}).`);
    // t_15ae9f00: the cast lines first (one of them stops the picture), then the camera rules.
    const findings = [...checkSceneCast(cov, script, scene, p.bibleEntities), ...checkScene(withFocus(cov, script.lines.map((l) => l.id), p.bibleEntities), script, sceneCharactersOf(p, sceneId, spokenNow())), ...checkNightLight(cov, scene)];
    const labels: Record<string, string> = {};
    for (const f of findings) for (const id of f.setupIds) labels[id] = cov.setups.find((s) => s.id === id)?.label ?? 'a camera';
    return { sceneId, findings, labels, notes: ruleNotesText(findings) };
}

/** One finding in plain words: "180° line — 1B, 1C: <warning>" (+ "on purpose" when marked). */
export function findingText(f: SceneFinding, labels: Record<string, string>): string {
    const who = f.setupIds.map((id) => labels[id] ?? 'a camera').join(', ');
    const head = `${filmRule(f.ruleId).title}${who ? ` (${who})` : ''}`;
    if (f.onPurpose) return `${head}: on purpose${f.reason ? ` — ${f.reason}` : ''}.`;
    return `${head}: ${f.message}${f.fix ? ` ${f.fix}` : ''}`;
}

/** t_8ca711a6: a Story Bible character by name (any case) or Bible id → its id. Throws in plain words. */
export function bibleCharacterIdOf(want: string): string {
    const w = String(want ?? '').trim();
    if (!w) throw new Error('Say which character.');
    const chars = project().bibleEntities.filter((e) => e.type === 'character');
    if (chars.some((c) => c.id === w)) return w;
    const byName = chars.filter((c) => c.name.trim().toLowerCase() === w.toLowerCase());
    if (byName.length > 1) throw new Error(`There are ${byName.length} characters called "${w}" in the Story Bible — use the Bible id.`);
    if (!byName.length) throw new Error(`"${w}" is not a character in the Story Bible.`);
    return byName[0].id;
}

/** t_15ae9f00: put a Story Bible character back into a scene's cast (Scene.characterIds, by id). THE one function
 *  for "add to the cast": the Film Rules "Add Maya to the cast" button and the AD call it (no cast-tag add
 *  existed before this). Already in the cast = no change. Loud on a bad scene / person; reads it back. */
export function addToSceneCast(sceneId: string, characterId: string): void {
    const p = project();
    const scene = p.scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error(`That scene is not in this project (${sceneId}).`);
    const who = p.bibleEntities.find((e) => e.id === characterId && e.type === 'character');
    if (!who) throw new Error(`That person is not a character in the Story Bible (${characterId}).`);
    if ((scene.characterIds ?? []).includes(characterId)) return;
    useProjectStore.getState().updateScene(sceneId, { characterIds: [...(scene.characterIds ?? []), characterId] });
    if (!project().scenes.find((s) => s.id === sceneId)?.characterIds?.includes(characterId)) {
        throw new Error(`${who.name} did not go into the cast of "${scene.heading || 'this scene'}".`);
    }
}

/** Mark one finding "on purpose" (rule + the SAME set of setups). ONE change; reads it back. */
export const markOnPurpose = undoable('Mark a rule on purpose', function markOnPurpose(
    sceneId: string, ruleId: string, setupIds: string[], reason: string | undefined, by: 'director' | 'AD',
): RuleBreak {
    const name = sceneName(sceneId);
    // TRAP (t_15ae9f00): a cast line is a fact to fix, never "on purpose" — a mark would hide a missing person.
    if (isCastRuleId(ruleId)) throw new Error(CAST_RULE_WORDS.cannotMark);
    if (!isCoverageRuleId(ruleId)) throw new Error(`"${ruleId}" is not a rule Coverage checks (180° line, 30° rule, uncovered script).`);
    if (!readSceneCoverage(sceneId)) throw new Error(`"${name}" has no coverage yet — open it in Coverage first.`);
    useProjectStore.getState().markCoverageRuleOnPurpose(sceneId, {
        id: newId('rulebreak'), ruleId, setupIds: [...setupIds], ...(reason?.trim() ? { reason: reason.trim() } : {}),
        by, at: Date.now(),
    });
    const saved = findRuleBreak(readSceneCoverage(sceneId)!, ruleId, setupIds);
    if (!saved) throw new Error(`The "${filmRule(ruleId).title}" mark in "${name}" did not save.`);
    return saved;
});

/** Undo an "on purpose" mark (the warning comes back). ONE change; reads it back. */
export const clearOnPurpose = undoable('Clear an on-purpose mark', function clearOnPurpose(sceneId: string, breakId: string): void {
    const name = sceneName(sceneId);
    useProjectStore.getState().clearCoverageRuleOnPurpose(sceneId, breakId);
    if (readSceneCoverage(sceneId)?.ruleBreaks?.some((b) => b.id === breakId)) {
        throw new Error(`The "on purpose" mark in "${name}" is still there.`);
    }
});
