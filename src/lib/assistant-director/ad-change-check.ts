/**
 * ad-change-check — the CHANGE CHECK (AD truth, stage 1).
 *
 * The hole: a tool that CHANGES something (a setting, a name, a shot's words) returned ok:true when its own
 * code reached the end. Nobody looked whether the app really holds the new value (a store can refuse,
 * a wrong id can update nothing, a later save can undo it). Then the AD says "Done ✓" over nothing.
 *
 * The rule: after a successful change, the executor runs that tool's CONFIRM — it reads the app back,
 * independently of the tool's own code, and compares with what was asked.
 *   - miss → the result becomes a loud failure ("Do NOT tell the director it was done").
 *   - pass → one plain " Checked: …" line (visible in Show work steps).
 *
 * Every AD tool must be in exactly ONE place (enforced by __tests__/ad-change-check.test.ts):
 *   LOOK_ONLY_TOOLS (ad-honesty) · MEDIA_CHECKED (ad-landing-check reads the file back)
 *   · SELF_CHECKED (the tool reads its own result back, named) · CONFIRMS (here) · NOT_CHECKED_YET (named gap).
 * A new tool that is in none of them fails the test — nobody can add an action that skips the check.
 */
import { findEntryByName } from '@/lib/entity-name-key';
import { techCount } from '@/lib/technical-script/tech-lines';
import type { ADToolResult } from './ad-types';
import { shotName, withSuffix } from './ad-plain-names';

import { yes, no, arg, data, str, project, type ChangeVerdict, type Confirm, type ConfirmCtx } from './ad-read-back-kit';
import { idsOfKey, type WorldChange } from './ad-world';
import { MAKER_READ_BACKS } from './ad-maker-tools';
import { NOT_AS_ASKED_MARK, LOOK_ONLY_TOOLS } from './ad-honesty';
export type { ChangeVerdict, Confirm, ConfirmCtx };
import { COVERAGE_READ_BACKS } from './ad-read-backs-coverage';
import { TECH_READ_BACKS } from './ad-read-backs-tech';
import { VOICE_READ_BACKS } from './ad-read-backs-voice';
import { PLAN_READ_BACKS } from './ad-read-backs-plan';
import { MUYBRIDGE_READ_BACKS } from './ad-read-backs-muybridge';
import { CLOUD_GPU_READ_BACKS } from './ad-read-backs-cloud-gpu';
import { TRAINING_READ_BACKS } from './ad-read-backs-training';
import { STORYBOARD_READ_BACKS } from './ad-read-backs-storyboard';
import { BIBLE_READ_BACKS } from './ad-read-backs-bible';
import { WRITE_READ_BACKS } from './ad-read-backs-write';
import { MUYBRIDGE_DOOR_READ_BACKS } from './ad-read-backs-muybridge-doors';
import { LORA_READ_BACKS } from './ad-lora-tools';
import { MAKE_BOX_READ_BACKS } from './ad-make-box-tools';

/** The open story's beats / treatment, read straight from the story store. */
async function storyBeats() {
    const { useWritingStore } = await import('@/stores/story-store');
    return useWritingStore.getState().document?.beats ?? [];
}
async function storyTreatment() {
    const { useWritingStore } = await import('@/stores/story-store');
    return useWritingStore.getState().document?.treatment ?? [];
}
/** A converted scene: its heading line is in the script and the project has a scene. */
async function sceneInScript(r: ADToolResult): Promise<ChangeVerdict> {
    const { useScreenplayStore } = await import('@/stores/screenplay-store');
    const id = String(data(r).headingLineId ?? '');
    const line = (useScreenplayStore.getState().document?.lines ?? []).find((l) => l.id === id);
    if (!line) return no('the new scene heading is not in the script');
    if (!(project()?.scenes ?? []).some((s) => s.heading === line.text.trim())) return no('the script has the scene but the project has no scene for it');
    return yes(`scene "${line.text}" is in the script`);
}

/** Job 1: the Bible card is on the canvas holding this entry's id, and the entry is in the project's Story Bible. */
async function bibleCardThere(r: ADToolResult): Promise<ChangeVerdict> {
    const entityId = String(data(r).entityId ?? '');
    const e = (project()?.bibleEntities ?? []).find((x) => x.id === entityId);
    if (!e) return no('the entry is not in the Story Bible');
    const v = await canvasCardThere(String(data(r).cardId ?? ''), `${e.name}'s Bible card`);
    if (!v.ok) return v;
    const { getCanvasCardDoors } = await import('@/components/vpb/ltx/muybridge-handle');
    const n = getCanvasCardDoors()?.read(String(data(r).cardId ?? ''));
    return n?.data.entityId === entityId ? yes(`${e.name} is in the Story Bible and its card is on the canvas`) : no(`the card does not show ${e.name}`);
}

type CardWriteLike = import('@/components/vpb/ltx/canvas-card-door').CardWrite | undefined;
/** AD-DOOR-1: a canvas card is on the canvas by id (and, given a write, holds it). The card's setNodes
 *  commits on React's next render, so look a few times (≤1 s) before saying it isn't there. */
async function canvasCardThere(id: string, what: string, write?: CardWriteLike): Promise<ChangeVerdict> {
    const { getCanvasCardDoors } = await import('@/components/vpb/ltx/muybridge-handle');
    const { cardHolds } = await import('@/components/vpb/ltx/canvas-card-door');
    if (!id) return no(`no card id came back for ${what}`);
    for (let i = 0; i < 10; i++) {
        const doors = getCanvasCardDoors();
        if (!doors) return no(`the canvas is closed, so ${what} cannot be read back`);
        const n = doors.read(id);
        if (n && (!write || cardHolds(write, n.data))) return yes(`${what} is on the canvas${write ? ' showing what was asked' : ''}`);
        await new Promise((res) => setTimeout(res, 100));
    }
    return no(write ? `${what} does not show what was asked` : `${what} is not on the canvas`);
}
async function canvasCardGone(id: string, what: string): Promise<ChangeVerdict> {
    const { getCanvasCardDoors } = await import('@/components/vpb/ltx/muybridge-handle');
    for (let i = 0; i < 10; i++) {
        const doors = getCanvasCardDoors();
        if (!doors) return no(`the canvas is closed, so I cannot see whether ${what} is gone`);
        if (!doors.read(id)) return yes(`${what} is gone from the canvas`);
        await new Promise((res) => setTimeout(res, 100));
    }
    return no(`${what} is still on the canvas`);
}

/** Tools whose result the media check (ad-landing-check) reads back: the file, the Bin, the timeline, the card. */
export const MEDIA_CHECKED: ReadonlySet<string> = new Set([
    'generateImage', 'generateVideo', 'generateVoice', 'generateSfx', 'generateMusic', 'lipsync', 'perfTransfer',
    'makeShotPicture', 'editShotPictureArea', 'composeShotPicture', 'makeBiblePicture', 'changeClip', 'makeSegment', 'makeIt4k', 'runGpuTool', 'exportShotFrame',
    // TOOLS-D2: a made Matte / Merge card returns `data.video|image { mediaKey }` → the file is read back.
    'makeToolCard',
    // AD-T4: each saves a NEW Bin still → `data.image { mediaKey, binAssetId }` is read back like generateImage.
    'expandPicture', 'upscalePicture', 'editPicture', 'anglePicture', 'enhanceFace',
    // AD-DOOR-3: the editor's Crop / Recreate save a NEW Bin still → `data.image { mediaKey, binAssetId }` is read back.
    'cropPicture', 'recreatePicture',
]);

/** The SHORT allow-list (guard: __tests__/ad-every-tool-checked.test.ts): things outside the app that it cannot read back itself — a download, a server row, a bug report. Every other changing tool has a CONFIRMS read-back. */
export const SELF_CHECKED: Readonly<Record<string, string>> = {
    exportProject: 'changes nothing in the project: lib/storytown-project exportProjectFile (the File menu door) throws on failure and returns the real file name + size; a closed save window is reported as nothing saved',
    exportScreenplay: 'changes nothing in the project: lib/screenplay-export exportScreenplay (the File menu door) throws on failure and returns the downloaded file name + size, or that the print window opened',
    addGuestBudget: 'lib/observability/guests-actions addGuestBudget (the Guests tab\'s "+ $5" door) re-loads the guest list after the server says yes and refuses unless the budget reads exactly old + added',
    setGuestOn: 'lib/observability/guests-actions setGuestActive (the Guests tab\'s On/Off door) re-loads the guest list after the server says yes and refuses unless the guest reads on / off as asked',
    rememberInProductionBook: 'ad-notebooks saveNotebookLine inserts the line and reads the saved row back (insert … select), refusing when no row with an id comes back; full / secret / signed out refuse before saving',
    rememberInMyNotes: 'ad-notebooks saveNotebookLine inserts the line and reads the saved row back (insert … select), refusing when no row with an id comes back; full / secret / signed out refuse before saving',
    forgetLine: 'ad-notebooks archiveNotebookLine updates only a LIVE line and reads the updated row ids back; 0 rows = refused ("already in the archive")',
    reportBug: 'changes nothing in the project: lib/reports/client sendBugReport (the menu\'s Report a bug door) resolves only on the server\'s ok:true + messageId and throws its real words otherwise; a screen picture that fails is said in the result',
    runPictureToolCard: 'the card\'s own Run (buildOnModifierRun) answers ok only after the result was saved to the Bin (putMediaToBin) and placed on the canvas; a failure is reported',
};

/** READ_ONLY = the tools that only read / show (a reader needs no check). Same list the honesty check uses. */
export const READ_ONLY: ReadonlySet<string> = LOOK_ONLY_TOOLS;

/**
 * Tools that RIGHTLY touch more than the things they name (the unasked-change look skips these keys):
 * a RegExp = keys it may change; 'scene' = anything in the named scene's coverage. Everything else a step
 * changes must be named by the call (or point at something it names) — or it is reported as unasked.
 */
const EVERYTHING = /./;
const TIMELINE = /^(timeline|segments|canvas|project\.shotRows)/;
export const WIDE_SCOPE: Readonly<Record<string, RegExp | 'scene' | 'scene-shots' | 'scene-read'>> = {
    // build / rebuild / switch the whole story, script or project
    createProject: EVERYTHING, openProject: EVERYTHING, importScreenplay: EVERYTHING, ingestDocument: EVERYTHING,
    ingestBeatsheet: EVERYTHING, ingestVisualBible: EVERYTHING, generateConcepts: EVERYTHING, selectConcept: EVERYTHING,
    landTreatment: EVERYTHING, deleteScene: EVERYTHING, addScene: EVERYTHING, writeSceneLines: EVERYTHING,
    treatmentToScene: EVERYTHING, beatToScene: EVERYTHING, storyboardQuickPiece: EVERYTHING, attachCoverageToScene: EVERYTHING,
    readRoom: /^project\.(coverage|bibleEntities)/,
    // edits that move / ripple the rest of the timeline, like the editor's own
    undoEdit: EVERYTHING, redoEdit: TIMELINE, // undo = the one Ctrl+Z order: a timeline, canvas or AD project step
    rippleDelete: TIMELINE, deleteFromTimeline: TIMELINE, deleteGap: TIMELINE,
    setTimelineOrder: TIMELINE, sendShotsToTimeline: TIMELINE, placeMediaOnTimeline: TIMELINE, bringSoundToTimeline: TIMELINE,
    sendToolCardToTimeline: TIMELINE, putClipVersionAbove: TIMELINE, makeSegment: TIMELINE, addShot: TIMELINE,
    cutMusicIntoShots: TIMELINE, changeClip: TIMELINE, setFrameShape: /^(segments|project\.shotRows)/,
    arrangeCanvas: /^canvas\.nodes/,
    switchTimeline: /^timeline\./, // F-9: another timeline open = its clips/tracks are what the look sees now
    addTrack: /^timeline\.tracks/, pasteClips: /^timeline\.tracks/, duplicateClips: /^timeline\.tracks/, importTimeline: TIMELINE,
    // whole-scene coverage jobs
    coverScene: 'scene', rebuildShotList: 'scene', setUpFloorPlan: 'scene',
    pickRoom: 'scene', setFloorPlanRoomSize: 'scene',
    // H-RT-5/6 (2026-11-13): re-block moves MARKS only — people's spots + camera spots. Who a shot is on (the
    // `.subjectIds` part of a setup, split out by ad-world `unasked`), margin lines and shot rows are NOT in scope.
    reblockFromScript: /^project\.coverage\{[^}]+\}\.(actorPositions\{|followsScript$|setups\[[^\]]+\]$)/,
    // Step 3b (owner 2026-11-16): the AI script read rebuilds the read scenes' shots, writes their technical lines and
    // fills / adds Story Bible cards — that IS the asked change, not "46 things you didn't ask for".
    readScriptAgain: /^project\.(shotRows|scenes|bibleEntities)\[/,
    // one scene's re-read: that scene's shots + Story Bible fills; a tech-line tool: its scene's shots (on its lines)
    rereadScene: 'scene-read',
    newShotOverLines: 'scene-shots', addInsertOnLine: 'scene-shots', mergeShotWithNext: 'scene-shots', splitShotAtLine: 'scene-shots',
    editTechLine: 'scene-shots', splitTechLine: 'scene-shots', joinTechLines: 'scene-shots', setWhoIsOnLine: 'scene-shots', removeTechLine: 'scene-shots',
    // storyboard-doors-3 live (2026-11-25): inserting after 1B renumbers that scene's later shots (1C→1D…) — the asked
    // change, not "6 storyboard shots you didn't ask for". Only the NAMED scene's shots; another scene's stays unasked.
    insertStoryboardShot: 'scene-shots',
};
/** A shot row of a NAMED scene (its sceneId before or after) — the scene's own shots. */
const shotOfNamedScene = (c: WorldChange | undefined, named: ReadonlySet<string>) =>
    !!c && /^project\.shotRows\[/.test(c.key) && [c.before, c.after].some((j) => !!j && [...named].some((id) => j.includes(`"sceneId":${JSON.stringify(id)}`)));
/** H-RT-27 (owner 2026-11-13): link tools — a camera move counts as asked only when ITS shot is named by the call
 *  (the asked link / unlink), so any OTHER link change is "Not asked for". */
const LINK_KEYS = /\.cameraMoves\{/;
export const NAMED_ONLY: Readonly<Record<string, RegExp>> = { chainCameraMoves: LINK_KEYS, linkShotToNextShot: LINK_KEYS };

/** The allow test for one call's unasked-change look. */
export function wideScope(toolKey: string, named: ReadonlySet<string>): (key: string, change?: WorldChange) => boolean {
    const w = WIDE_SCOPE[toolKey];
    if (!w) return () => false;
    if (w === 'scene-shots') return (_k, c) => shotOfNamedScene(c, named);
    if (w === 'scene-read') return (k, c) => k.startsWith('project.bibleEntities[') || shotOfNamedScene(c, named);
    // a whole-scene job may also add / change that scene's shot-list rows (coverScene, rebuildShotList…)
    if (w === 'scene') return (k) => k.startsWith('project.shotRows[') || [...named].some((id) => k.startsWith(`project.coverage{${id}}`));
    return (k) => w.test(k);
}

/** H-RT-28: which of a shot's kind / engine / length / place a step changed (from the step's own before → after), or ''. */
export function shotKindDrift(ctx: { changes?: readonly { key: string; before?: string; after?: string }[] } | undefined, segmentId: string): string {
    const c = segmentId ? ctx?.changes?.find((x) => x.key === `segments[${segmentId}]`) : undefined;
    if (!c?.before || !c.after) return '';
    const b = JSON.parse(c.before) as Record<string, unknown>, a = JSON.parse(c.after) as Record<string, unknown>;
    // owner GO 2026-11-14 (THE SHOT'S MODE FOLLOWS WHAT YOU GIVE IT): removing an input re-derives the KIND (that is
    // the rule now, not a drift); the ENGINE may only be pinned (Best available → the model it showed), never changed.
    const words: Record<string, string> = { modelPick: 'engine', duration: 'length', start: 'place' };
    return Object.keys(words).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]) && !(k === 'modelPick' && b[k] == null))
        .map((k) => words[k]).join(', ');
}

/** Named gap — change tools with no read-back yet. Shrink this list; never hide a tool from it. */
export const NOT_CHECKED_YET: Readonly<Record<string, string>> = {};

const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** "1 card is" / "3 cards are" */
const pluralAre = (n: number, w: string) => `${plural(n, w)} ${n === 1 ? 'is' : 'are'}`;

const savedLights = (sceneId: string) => project()?.coverage?.[sceneId]?.floorPlan?.lights ?? [];
/** The light the tool says it saved (data.lightId + data.light) vs the saved floor plan, field by field. */
function lightBack(r: ADToolResult, fields: readonly string[]): ChangeVerdict {
    const d = data(r), want = (d.light ?? {}) as Record<string, unknown>;
    const got = savedLights(String(d.sceneId)).find((l) => l.id === d.lightId) as unknown as Record<string, unknown> | undefined;
    if (!got) return no('the light is not in the saved room');
    const norm = (k: string, v: unknown) => (k === 'off' || k === 'above' ? !!v : v ?? null);
    const bad = fields.filter((k) => {
        const a = norm(k, got[k]), b = norm(k, want[k]);
        return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > 0.01 : a !== b;
    });
    return bad.length ? no(`the saved light's ${bad.join(', ')} does not match`) : yes(`the saved ${String(got.name)} matches (${fields.join(', ')})`);
}

const OWN_CONFIRMS: Readonly<Record<string, Confirm>> = {
    /* t_bf38c5aa: "make 1C a close-up" walks the camera; read the size back from the SAVED room (lens + distance)
       and the saved shot row, by shot id — not the tool's own words. */
    setCoverageLineSize: async (_a, r) => {
        const d = data(r), { shotSizeOf } = await import('@/components/coverage/coverage-actions');
        const { framingLabel } = await import('@/lib/coverage/lining');
        const now = shotSizeOf(String(d.shotId));
        const row = project()?.shotRows.find((x) => x.id === d.shotId);
        if (d.fromDistance === false) {
            if (!row || row.shotFraming !== d.size) return no('the shot list does not show that size');
            return yes(`the shot list says ${framingLabel(row.shotFraming)} (no camera distance to measure yet)`);
        }
        if (!now) return no('the shot\'s size can\'t be worked out from the saved room');
        if (now.now.framing !== d.size) return no(`the saved camera gives a ${framingLabel(now.now.framing)}, not a ${framingLabel(d.size as never)}`);
        if (!row || row.shotFraming !== d.size) return no('the shot list does not show that size');
        return yes(`the saved camera gives ${now.words} and the shot list says ${framingLabel(row.shotFraming)}`);
    },
    /* t_6ab5a36b: Blocking's light / person twins — read the saved coverage back, by id, not the tool's own words. */
    moveCoverageLight: (_a, r) => lightBack(r, ['x', 'y']),
    aimCoverageLight: (_a, r) => lightBack(r, ['aimDeg']),
    setCoverageLight: (_a, r) => lightBack(r, ['name', 'off', 'warmth', 'above']),
    swapCoverageLight: (_a, r) => {
        const d = data(r);
        if (savedLights(String(d.sceneId)).some((l) => l.id === d.goneId)) return no('the old light is still in the room');
        return lightBack(r, ['x', 'y', 'preset']);
    },
    duplicateCoverageLight: (_a, r) => lightBack(r, ['x', 'y', 'name']),
    removeFloorPlanThing: (_a, r) => {
        const d = data(r), plan = project()?.coverage?.[String(d.sceneId)]?.floorPlan;
        const still = d.kind === 'light' ? (plan?.lights ?? []).some((l) => l.id === d.id) : (plan?.pieces ?? []).some((p) => p.id === d.id);
        return still ? no(`the ${d.kind} is still in the room`) : yes(`the ${d.kind} is gone from the saved room`);
    },
    faceCoverageCharacter: async (_a, r) => {
        const d = data(r), { shotStartOf } = await import('@/components/coverage/dance-actions');
        const want = (d.facing ?? {}) as Record<string, number>;
        const now = shotStartOf(String(d.sceneId), String(d.lineId)).actors;
        const off = Object.entries(want).filter(([id, deg]) => Math.abs((now.find((x) => x.id === id)?.start.facingDeg ?? NaN) - deg) > 0.5);
        return off.length ? no('a character does not face that way in the saved shot') : yes(`${plural(Object.keys(want).length, 'character')} face that way in the saved shot`);
    },
    setCharacterWalkShape: (_a, r) => {
        const d = data(r), got = project()?.coverage?.[String(d.sceneId)]?.actorMoves?.[String(d.lineId)]?.[String(d.actorId)];
        return got && (got.path ?? 'straight') === d.shape ? yes(`the saved walk is ${String(d.shape)}`) : no('the saved walk does not have that shape');
    },
    stopCameraMove: (_a, r) => {
        const d = data(r), got = project()?.coverage?.[String(d.sceneId)]?.cameraMoves?.[String(d.lineId)];
        return got ? no('the camera still moves in the saved shot') : yes('no camera move is saved for that shot');
    },
    setPersonAction: (_a, r) => {
        const d = data(r), got = project()?.coverage?.[String(d.sceneId)]?.actorActions?.[String(d.lineId)]?.[String(d.actorId)] ?? null;
        return got === (d.movementId ?? null) ? yes(`the saved action is ${String(d.name)}`) : no('the saved shot does not hold that action');
    },
    // shot-lengths: the previs length is on the storyboard shot (read again by id)
    setPrevisLength: (_a, r) => {
        const d = data(r), got = project()?.shotRows.find((x) => x.id === d.shotId)?.previsLengthS;
        return got === d.seconds ? yes(`the shot's previs is ${got} s`) : no(`the shot's previs is ${got ?? 'not set'}, not ${String(d.seconds)} s`);
    },
    // previs-3-print: a SAVED take = on the shot row, picked, both files in the media vault; "still printing" = its job is
    // really in the job list (making / in line), never a take that isn't there
    printShotPrevis: async (_a, r) => {
        const d = data(r);
        if (d.saved) {
            const take = project()?.shotRows.find((x) => x.id === d.shotId)?.previsTakes?.find((t) => t.n === Number(d.n));
            if (!take) return no(`take ${String(d.n)} is not on the shot`);
            const { getMedia } = await import('@/lib/media-store');
            for (const k of [take.previsKey, take.guideKey]) if (!(await getMedia(k))?.size) return no('a printed file is not in the media vault');
            return yes(`take ${take.n} is on the shot with both files saved`);
        }
        const { useJobStatus } = await import('@/stores/job-status-store');
        const j = useJobStatus.getState().jobs[`previs-print:${String(d.shotId)}:${String(d.n)}`];
        return j && j.phase !== 'failed' ? yes(`take ${String(d.n)} is printing (${j.phase === 'waiting' ? 'in line' : 'making'})`) : no(j?.error ? `the print failed: ${j.error}` : 'no print of that take is running');
    },
    // previs-4-card: THE cable (by id) from the Previs card into the shot card is on the canvas (the connectNodes read-back)
    cablePrevisToShot: async (_a, r) => {
        const { getCanvasEdgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const d = data(r), has = getCanvasEdgeReader();
        if (!has) return no('Muybridge is closed, so the cable cannot be read');
        return has(String(d.cardId), String(d.shotNodeId), typeof d.edgeId === 'string' ? d.edgeId : undefined) ? yes('the previs cable is on the canvas') : no('the previs cable is not on the canvas');
    },
    // previs-2c-steps: the saved step / camera key, read again from the project (step-actions reads the saved coverage)
    addPersonStep: async (_a, r) => {
        const d = data(r);
        const { personStepsInShot } = await import('@/components/coverage/step-actions');
        const got = personStepsInShot(String(d.sceneId), String(d.lineId), String(d.actorId)).steps.find((s) => s.id === d.stepId);
        return got && Math.abs(got.atS - Number(d.atS)) < 1e-6 && got.movementId === d.movementId ? yes(`the saved shot has that step at ${got.atS.toFixed(1)} s`) : no('the saved shot does not hold that step');
    },
    removePersonStep: async (_a, r) => {
        const d = data(r);
        const { personStepsInShot } = await import('@/components/coverage/step-actions');
        return personStepsInShot(String(d.sceneId), String(d.lineId), String(d.actorId)).steps.some((s) => s.id === d.stepId) ? no('the step is still in the saved shot') : yes('the step is gone from the saved shot');
    },
    addCameraKey: (_a, r) => {
        const d = data(r), got = project()?.coverage?.[String(d.sceneId)]?.cameraKeys?.[String(d.lineId)]?.find((k) => k.id === d.keyId);
        return got && Math.abs(got.atS - Number(d.atS)) < 1e-6 ? yes(`the saved shot has a camera key at ${got.atS.toFixed(1)} s`) : no('the saved shot does not hold that camera key');
    },
    removeCameraKey: (_a, r) => {
        const d = data(r);
        return project()?.coverage?.[String(d.sceneId)]?.cameraKeys?.[String(d.lineId)]?.some((k) => k.id === d.keyId) ? no('the camera key is still in the saved shot') : yes('the camera key is gone from the saved shot');
    },
    setShotCameraInRoom: async (_a, r) => { // previs-2b: the saved camera start / move end / no move
        const d = data(r), cov = project()?.coverage?.[String(d.sceneId)];
        if (!cov) return no('the scene\'s coverage could not be read back');
        const { cameraMoveOf } = await import('@/lib/coverage/dance');
        const m = cameraMoveOf(cov, String(d.lineId));
        if (d.which === 'clear-end') return m ? no('the camera still moves in the saved shot') : yes('the saved shot holds still');
        const at = d.at as { x: number; y: number } | undefined;
        const line = cov.lines.find((l) => l.id === d.lineId), s = cov.setups.find((x) => x.id === line?.setupId);
        const got = d.which === 'end' ? m?.end : m?.start ?? s;
        const near = !!got && !!at && Math.hypot(got.x - at.x, got.y - at.y) < 0.02;
        return near ? yes(`the saved shot's camera ${d.which === 'end' ? 'move ends' : 'starts'} where the room stood`) : no(`the saved shot's camera ${d.which === 'end' ? 'end' : 'start'} is not where the room stood`);
    },
    characterStaysPut: (_a, r) => {
        const d = data(r), got = project()?.coverage?.[String(d.sceneId)]?.actorMoves?.[String(d.lineId)]?.[String(d.actorId)];
        return got ? no('the character still walks in the saved shot') : yes('no walk is saved for them in that shot');
    },
    /* Arrange only MOVES cards: read every card's position back off the canvas (by id) and compare
       with where it sat before. Same cards before and after (none lost, none added), and say how
       many really moved — 0 is reported as 0, never dressed up as "arranged". */
    arrangeCanvas: async (_args, result) => {
        const { readCanvasPositions } = await import('@/components/vpb/ltx/muybridge-handle');
        const before = (data(result).before ?? null) as { id: string; x: number; y: number }[] | null;
        if (!before) return no('the card positions could not be read before arranging');
        await new Promise((r) => setTimeout(r, 200)); // the canvas applies the layout on its next render
        const after = readCanvasPositions();
        if (!after) return no('the card positions could not be read back — Muybridge closed');
        const was = new Map(before.map((p) => [p.id, p]));
        const lost = before.filter((p) => !after.some((a) => a.id === p.id)).length;
        const added = after.filter((a) => !was.has(a.id)).length;
        if (lost || added) return no(`the canvas has ${lost} card(s) missing and ${added} new card(s) after arranging — it should only move cards`);
        const moved = after.filter((a) => { const b = was.get(a.id)!; return Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5; }).length;
        if (after.length && !moved) return no(`none of the ${plural(after.length, 'card')} moved (if they were already in this layout, say so plainly)`);
        return yes(`${moved} of ${plural(after.length, 'card')} moved; the same cards are on the canvas`);
    },
    generateConcepts: (_a, r) => {
        const want = ((data(r).concepts ?? []) as Array<{ id: unknown; title?: string }>);
        const have = new Set((project()?.concepts ?? []).map((c) => String(c.id)));
        if (!want.length) return no('no concepts came back');
        const lost = want.filter((c) => !have.has(String(c.id)));
        return lost.length ? no(`${pluralAre(lost.length, 'concept')} not on the project`) : yes(`${pluralAre(want.length, 'concept')} on the project`);
    },
    ingestBeatsheet: async (_a, r) => {
        const { useWritingStore } = await import('@/stores/story-store');
        const d = data(r), want = Number(d.beatCount ?? 0), now = (useWritingStore.getState().document?.beats ?? []).length;
        if (d.mode === 'replace' ? now !== want : now < want) return no(`the story holds ${plural(now, 'beat')}, not the ${want} landed`);
        return yes(`${pluralAre(want, 'beat')} in the story`);
    },
    ingestDocument: (_a, r) => {
        const n = data(r).sceneCount;
        if (n === undefined) return yes('nothing was filed — it only read the document');
        const now = project()?.scenes?.length ?? 0;
        return now >= Number(n) ? yes(`the project holds ${plural(now, 'scene')}`) : no(`the project holds ${plural(now, 'scene')}, not the ${n} filed`);
    },
    ingestVisualBible: (_a, r) => {
        const names = ((data(r).subjects ?? []) as string[]).map(norm);
        const have = new Set((project()?.bibleEntities ?? []).filter((e) => e.type !== 'lora').map((e) => norm(e.name)));
        const lost = names.filter((n) => !have.has(n));
        return lost.length ? no(`no Bible card for ${lost.join(', ')}`) : yes(`${pluralAre(names.length, 'look')} on their Bible cards`);
    },
    landTreatment: async (args, r) => {
        const { useWritingStore } = await import('@/stores/story-store');
        const secs = useWritingStore.getState().document?.treatment ?? [];
        if (!secs.length) return no('the story document has no treatment section');
        const doc = norm(arg(args, 'text'));
        if (doc && !secs.some((x) => { const t = norm(String(x.text ?? '')).slice(0, 40); return t && doc.includes(t); }))
            return no('no treatment section holds this document\'s words');
        if (data(r).visionSet && !project()?.storyVision?.trim()) return no('the story vision is still empty');
        return yes('the treatment is in the story document');
    },
    /* Story steps (ad-story-tools): read the Story tab's own data back. */
    setLogline: (args) => {
        const want = arg(args, 'text'), c = project()?.concepts?.find((x) => x.id === project()?.selectedConceptId);
        return (c?.script ?? '') === want ? yes('Story → Logline holds it') : no('Story → Logline does not hold the new logline');
    },
    setSummary: (args) => {
        const want = arg(args, 'text'), c = project()?.concepts?.find((x) => x.id === project()?.selectedConceptId);
        return (c?.storySummary ?? '') === want ? yes('Story → Narrative Summary holds it') : no('Story → Narrative Summary does not hold the new summary');
    },
    setStoryWorld: (args) => (project()?.storyWorld ?? '') === arg(args, 'text')
        ? yes('Story → Story World holds it') : no('Story → Story World does not hold the new words'),
    addBeat: async (args, r) => {
        const b = (await storyBeats()).find((x) => x.id === String(data(r).beatId ?? ''));
        return b && b.text === arg(args, 'text') ? yes('the beat is in Story → Beats') : no('the new beat is not in Story → Beats');
    },
    editBeat: async (args) => {
        const b = (await storyBeats()).find((x) => x.id === arg(args, 'beat'));
        return b && b.text === arg(args, 'text') ? yes('the beat reads the new words') : no('the beat does not read the new words');
    },
    moveBeat: async (args) => {
        const at = (await storyBeats()).findIndex((x) => x.id === arg(args, 'beat')) + 1;
        return at === Math.round(Number(args.toPosition)) ? yes(`the beat is beat ${at}`) : no(`the beat is at ${at || 'nowhere'}, not ${args.toPosition}`);
    },
    deleteBeat: async (args) => (await storyBeats()).some((x) => x.id === arg(args, 'beat'))
        ? no('the beat is still in Story → Beats') : yes('the beat is gone'),
    beatsToTreatment: async (_a, r) => {
        const s = (await storyTreatment()).find((x) => x.id === String(data(r).sectionId ?? ''));
        return s ? yes('the section is in Story → Treatment') : no('no new section in Story → Treatment');
    },
    addTreatmentSection: async (args, r) => {
        const s = (await storyTreatment()).find((x) => x.id === String(data(r).sectionId ?? ''));
        return s && s.text === arg(args, 'text') ? yes('the section is in Story → Treatment') : no('the new section is not in Story → Treatment');
    },
    editTreatmentSection: async (args) => {
        const s = (await storyTreatment()).find((x) => x.id === arg(args, 'section'));
        return s && s.text === arg(args, 'text') ? yes('the section reads the new words') : no('the section does not read the new words');
    },
    treatmentToScene: (_a, r) => sceneInScript(r),
    beatToScene: (_a, r) => sceneInScript(r),
    // Step 2: the project itself is counted — the scenes' technical lines and the shots built on them.
    readScriptAgain: (_a, r) => {
        const p = project();
        const want = Number(data(r).techLines) || 0;
        const scenes = (p?.scenes ?? []).filter((s) => s.techLines?.length);
        const lines = scenes.reduce((n, s) => n + techCount(s.techLines ?? []).lines, 0); // KR-14: the one count
        const open = scenes.flatMap((s) => (s.techLines ?? []).filter((t) => t.kind !== 'divider' && !p!.shotRows.some((x) => x.sceneId === s.id && (x.techLineIds ?? [x.techLineId]).includes(t.id))));
        if (!want || lines !== want) return no(`the project holds ${lines} technical line(s), not ${want}`);
        if (open.length) return no(`${open.length} technical line(s) have no shot`);
        const shots = p!.shotRows.filter((x) => scenes.some((s) => s.id === x.sceneId)).length;
        const cards = [Number(data(r).filled) ? `filled ${plural(Number(data(r).filled), 'Story Bible card')}` : '', Number(data(r).newCards) ? `added ${plural(Number(data(r).newCards), 'Story Bible card')}` : ''].filter(Boolean);
        return yes(`rebuilt ${plural(shots, 'shot')} from ${plural(lines, 'line')} in ${plural(scenes.length, 'scene')}, each line with its shot${cards.length ? `; ${cards.join('; ')}` : ''}`);
    },
    importScreenplay: async () => {
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        const lines = useScreenplayStore.getState().document?.lines?.length ?? 0;
        if (!lines) return no('the Writer\'s Room is empty');
        return yes(`the script is in the Writer's Room (${plural(lines, 'line')})`);
    },
    addBibleCards: async (args, r) => {
        const ents = project()?.bibleEntities ?? [];
        const ids = new Set(ents.map((e) => e.id));
        const claimed = ((data(r).cards ?? []) as Array<{ id: string; name: string }>).filter((c) => !ids.has(c.id));
        if (claimed.length) return no(`card ${claimed.map((c) => c.name).join(', ')} is not in the Bible`);
        const c = (args.cards ?? {}) as Record<string, Array<{ name?: string }> | undefined>;
        // ONE NAME RULE: "MARIA'S KITCHEN" asked = the "Maria’s Kitchen" card that is there.
        const asked = ([['character', c.characters], ['location', c.locations], ['object', c.props]] as const)
            .flatMap(([kind, list]) => (list ?? []).map((x) => ({ kind, name: String(x?.name ?? '').trim() }))).filter((x) => x.name);
        const lost = asked.filter((x) => !findEntryByName(ents, x.kind, x.name)).map((x) => x.name);
        if (lost.length) return no(`no Bible card named ${lost.join(', ')}`);
        // H-RUN-108: the entries' words read back in full from the Story Bible (not the tool's own say-so).
        const { readBibleEntry } = await import('@/lib/bible-actions');
        return yes(`${pluralAre(asked.length, 'card')} in the Story Bible. ${asked.map((x) => readBibleEntry(findEntryByName(ents, x.kind, x.name)!.id)).join('. ')}`);
    },
    storyboardQuickPiece: (args, r) => {
        const d = data(r), sceneId = String(d.sceneId ?? '');
        const rows = (project()?.shotRows ?? []).filter((x) => x.sceneId === sceneId);
        const plan = (args.plan ?? {}) as { shots?: unknown[] };
        const want = plan.shots?.length ?? Number(d.shots ?? 0);
        return rows.length >= want && want > 0 ? yes(`${pluralAre(rows.length, 'shot')} on the storyboard`)
            : no(`the storyboard scene holds ${plural(rows.length, 'shot')}, the plan had ${want}`);
    },
    addShot: async (_a, r) => {
        const { useSegments } = await import('@/stores/segment-store');
        const id = String(data(r).segmentId ?? '');
        const segs = useSegments.getState().segments;
        // AD-F19: the director reads this line — the shot by its place ("Shot 2"), never an id tail.
        return segs.some((s) => s.id === id) ? yes(`${shotName(id, segs)} is on the timeline`) : no('the new shot is not on the timeline');
    },
    // ── Deletes (ad-delete-tools): the thing must be GONE when read back ──
    deleteFromTimeline: async (_a, r) => {
        const { getMuybridgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const read = getMuybridgeReader();
        if (!read) return no('Muybridge is closed, so the timeline cannot be read back');
        const snap = read(), d = data(r);
        const shots = (d.removedShotIds ?? []) as string[], clips = (d.deletedClipIds ?? []) as string[];
        const still = shots.filter((id) => snap.segments.some((s) => s.id === id)).length + clips.filter((id) => snap.clips.some((c) => c.id === id)).length;
        return still ? no(`${plural(still, 'item')} still on the timeline`) : yes(`${plural(shots.length + clips.length, 'item')} gone from the timeline`);
    },
    deleteStoryboardShot: (args) => (project()?.shotRows ?? []).some((s) => s.id === arg(args, 'shotId'))
        ? no('the storyboard shot is still there') : yes('the storyboard shot is gone'),
    deleteBibleCard: (args) => {
        const id = arg(args, 'cardId'), p = project();
        if (p?.bibleEntities.some((b) => b.id === id)) return no('the Bible card is still there');
        const users = (p?.shotRows ?? []).filter((r) => r.characterIds?.includes(id) || r.locationId === id || r.propIds?.includes(id)).length;
        return users ? no(`the card is gone but ${pluralAre(users, 'shot')} still pointing at it`) : yes('the entry is no longer in the Story Bible and no shot uses it');
    },
    deleteGap: async (_a, r) => {
        const { getMuybridgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const { findGaps } = await import('./ad-delete-tools');
        const read = getMuybridgeReader();
        if (!read) return no('Muybridge is closed, so the timeline cannot be read back');
        const d = data(r), start = Number(d.start);
        const still = findGaps(read().clips).some((g) => g.trackId === d.trackId && Math.abs(g.start - start) <= 0.05);
        return still ? no('the gap is still there') : yes('the gap is closed');
    },
    unlinkShot: async (args, r, ctx) => {
        const drift = shotKindDrift(ctx, arg(args, 'segmentId'));
        if (drift) return no(`the shot's ${drift} changed — an unlink only takes the link off`);
        const { useSegments } = await import('@/stores/segment-store');
        const { isSoundLinked } = await import('@/lib/segments');
        const id = arg(args, 'segmentId'), seg = useSegments.getState().segments.find((s) => s.id === id);
        if (!seg) return no('that shot is not there any more');
        // H-RT-25 (owner 2026-11-13): an unlink removes ONLY its own cable — a gold play-order cable that changed is a fail.
        const gold = (ctx?.changes ?? []).filter((c) => /^canvas\.edges\[edge-seq-/.test(c.key));
        if (gold.length) return no(`the play order changed too: the gold cable${gold.length === 1 ? '' : 's'} ${gold.map((c) => idsOfKey(c.key).pop()).join(', ')} ${gold.every((c) => c.after === undefined) ? 'went' : 'changed'}`);
        if (arg(args, 'what') === 'picture') {
            if (seg.firstKey) return no('the shot still has its picture linked');
            // H-RUN-39: a cable-wired picture is read back from the canvas itself (the cut node no longer feeds it).
            const { readCanvasShotPictures } = await import('@/components/vpb/ltx/muybridge-handle');
            const cutFrom = str(data(r).cutFrom);
            if (cutFrom && readCanvasShotPictures(id)?.firstNodeId === cutFrom) return no('the picture cable is still plugged into the shot on the canvas');
            return yes('the shot no longer has that picture linked');
        }
        return isSoundLinked(seg) ? no('the shot is still linked to its sound') : yes('the shot is no longer linked to its sound');
    },
    connectNodes: async (args, r) => {
        const { getCanvasEdgeReader, getPlayOrderReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const s = arg(args, 'sourceNodeId'), t = arg(args, 'targetNodeId');
        if (data(r).meaning === 'timeline') {
            const read = getPlayOrderReader();
            if (!read) return no('Muybridge is closed, so the play order cannot be read');
            const order = read().map((p) => p.shotIndex), a = order.indexOf(Number(s.replace('shot-', ''))), b = order.indexOf(Number(t.replace('shot-', '')));
            return a >= 0 && b === a + 1 ? yes('the second shot now plays right after the first') : no('the play order does not show that cable');
        }
        // LTX-14: THE cable the door drew (by id) — the canvas commits it on React's next render, so look a few times
        // (≤1 s) before saying it isn't there (false "never landed" while the cables were on the canvas).
        const id = typeof data(r).edgeId === 'string' ? String(data(r).edgeId) : undefined;
        for (let i = 0; i < 10; i++) {
            const has = getCanvasEdgeReader();
            if (!has) return no('Muybridge is closed, so the cable cannot be read');
            if (has(s, t, id)) return yes(`the cable${id ? ` ${id}` : ''} is on the canvas`);
            await new Promise((res) => setTimeout(res, 100));
        }
        return no('the cable is not on the canvas');
    },
    cutMusicIntoShots: async (_a, r) => {
        const { useSegments } = await import('@/stores/segment-store');
        const ids = new Set(useSegments.getState().segments.map((s) => s.id));
        const plan = (data(r).plan ?? []) as Array<{ segmentId: string }>;
        const lost = plan.filter((p) => !ids.has(p.segmentId));
        if (!plan.length) return no('no shots came back');
        return lost.length ? no(`${pluralAre(lost.length, 'shot')} not on the timeline`) : yes(`${pluralAre(plan.length, 'shot')} on the timeline`);
    },
    disconnectNodes: async (args, r, ctx) => {
        const { getCanvasEdgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
        for (let i = 0; i < 10; i++) { // the cut commits on React's next render (same wait as connectNodes)
            const has = getCanvasEdgeReader();
            if (!has) return no('Muybridge is closed, so the cable cannot be read');
            if (!has(arg(args, 'sourceNodeId'), arg(args, 'targetNodeId'))) {
                // H-RT-28 (owner 2026-11-13): a cut never changes the shot's kind / engine / length.
                const moved = shotKindDrift(ctx, str(data(r).segmentId));
                return moved ? no(`the cable is gone, but the shot's ${moved} changed — a cut only takes the cable off`) : yes('the cable is gone from the canvas');
            }
            await new Promise((res) => setTimeout(res, 100));
        }
        return no('the cable is still on the canvas');
    },
    sendShotsToTimeline: async (_a, r) => {
        const { getClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const read = getClipKeyReader();
        if (!read) return no('Muybridge is closed, so the timeline cannot be read back');
        const placed = (data(r).placed ?? []) as Array<{ clipId: string }>;
        if (!placed.length) return no('no clip came back from the send');
        const lost = placed.filter((p) => !read(p.clipId)).length;
        return lost ? no(`${pluralAre(lost, 'clip')} not on the timeline`) : yes(`${pluralAre(placed.length, 'clip')} on the timeline`);
    },
    // TOOLS-D2: the new tool card must be on the canvas, read back through the canvas's own position reader
    // (by node id). The adder's setNodes commits on React's next render, so look a few times (≤1 s).
    addToolCard: async (_a, r) => {
        const { readCanvasPositions } = await import('@/components/vpb/ltx/muybridge-handle');
        const id = String(data(r).cardId ?? '');
        for (let i = 0; i < 10; i++) {
            const pos = readCanvasPositions();
            if (!pos) return no('the canvas is closed, so the new card cannot be read back');
            if (pos.some((p) => p.id === id)) return yes('the tool card is on the canvas');
            await new Promise((res) => setTimeout(res, 100));
        }
        return no('the new tool card is not on the canvas');
    },
    // take-reuse: the card the recipe went back on, read BY ID from the canvas — its toolParams are the recipe's
    reuseTakeRecipe: async (_a, r) => {
        const put = data(r).put as { toolParams?: Record<string, unknown>; segmentId?: string; shot?: Record<string, unknown> } | undefined;
        if (put?.segmentId) {
            const { useSegments } = await import('@/stores/segment-store');
            const seg = useSegments.getState().segments.find((s) => s.id === put.segmentId) as unknown as Record<string, unknown> | undefined;
            if (!seg) return no('the shot is not there any more');
            const off = Object.keys(put.shot ?? {}).filter((k) => JSON.stringify(seg[k]) !== JSON.stringify(put.shot![k]));
            return off.length ? no(`the shot does not hold the recipe's ${off.join(', ')}`) : yes('the shot holds the recipe');
        }
        const id = String(data(r).cardId ?? '');
        const { getCanvasCardDoors } = await import('@/components/vpb/ltx/muybridge-handle');
        for (let i = 0; i < 10; i++) {
            const doors = getCanvasCardDoors();
            if (!doors) return no('the canvas is closed, so the card cannot be read back');
            const n = doors.read(id);
            if (n && JSON.stringify(n.data.toolParams) === JSON.stringify(put?.toolParams)) return yes('the card is on the canvas holding the recipe');
            await new Promise((res) => setTimeout(res, 100));
        }
        return no('the card does not hold the recipe');
    },
    // AD-DOOR-1: the canvas card doors — each card read back BY ID through the canvas's own nodes
    // (getCanvasCardDoors().read), never from the tool's own args.
    addCanvasCard: (_a, r) => canvasCardThere(String(data(r).cardId ?? ''), 'the new card', data(r).write as CardWriteLike),
    addStickyNote: (_a, r) => canvasCardThere(String(data(r).cardId ?? ''), 'the sticky note', data(r).write as CardWriteLike),
    // Canvas doors (2026-11-10): the cropped picture card / the exported sound card, read back BY ID from the canvas.
    cropOnCanvas: (_a, r) => canvasCardThere(String(data(r).resultCardId ?? data(r).editCardId ?? ''), 'the cropped picture card'),
    exportShotAudio: (_a, r) => canvasCardThere(String(data(r).cardId ?? ''), 'the sound card'),
    duplicateCanvasCard: (_a, r) => canvasCardThere(String(data(r).cardId ?? ''), 'the copy'),
    putOnCanvas: (_a, r) => canvasCardThere(String(data(r).cardId ?? ''), 'the Bin item\'s card'),
    // Job 1: the Bible card is on the canvas AND its entry is in the Story Bible (read from the project, by id).
    putBibleOnCanvas: (_a, r) => bibleCardThere(r),
    newBibleOnCanvas: (_a, r) => bibleCardThere(r),
    // Job 2: the location's floor plan (its scene, by id) holds the picked room — read from the saved coverage.
    pickLocationRoom: (_a, r) => {
        const sceneId = String(data(r).sceneId ?? ''), roomId = String(data(r).roomId ?? '');
        const plan = project()?.coverage?.[sceneId]?.floorPlan;
        if (!plan) return no('the location\'s floor plan is not saved');
        return plan.roomId === roomId ? yes('the room is on the location\'s floor plan') : no('the floor plan does not hold that room');
    },
    // Job 3: the Coverage & Blocking card is on the canvas holding the scene id; its scene is a LOOSE scene (read by id).
    putCoverageCardOnCanvas: async (_a, r) => {
        const v = await canvasCardThere(String(data(r).cardId ?? ''), 'the Coverage & Blocking card');
        if (!v.ok) return v;
        const sid = data(r).sceneId;
        if (!sid) return yes('the Coverage & Blocking card is on the canvas, asking for its location');
        const scene = project()?.scenes.find((s) => s.id === sid);
        return scene?.loose ? yes('the card is on the canvas and its hidden scene is saved') : no('the card\'s scene is not a saved hidden scene');
    },
    // Job 3: the new camera's shot row is in the scene and its coverage line holds that shot (read from the saved coverage).
    addCoverageCamera: (_a, r) => {
        const d = data(r), sid = String(d.sceneId ?? ''), shotId = String(d.shotId ?? '');
        const p = project();
        if (!p?.shotRows.some((x) => x.id === shotId && x.sceneId === sid)) return no('the camera\'s shot is not in the scene');
        return p.coverage?.[sid]?.lines.some((l) => l.shotId === shotId) ? yes('the camera is in the room') : no('the camera is not on the floor plan');
    },
    // Job 4: the hidden scene holds no shot any more and the screenplay scene holds the blocking (read from the project, by id).
    attachCoverageToScene: (_a, r) => {
        const d = data(r), from = String(d.looseSceneId ?? ''), to = String(d.sceneId ?? '');
        const p = project();
        if (!p) return no('no project is open');
        if (p.shotRows.some((x) => x.sceneId === from) || p.coverage?.[from]) return no('the blocking is still in the hidden scene');
        return p.coverage?.[to] || p.shotRows.some((x) => x.sceneId === to) ? yes('the blocking is in the screenplay scene') : no('the screenplay scene does not hold the blocking');
    },
    groupCanvasCards: (_a, r) => canvasCardThere(String(data(r).groupId ?? ''), 'the group'),
    setCanvasCard: (_a, r) => canvasCardThere(String(data(r).cardId ?? ''), 'the card', data(r).write as CardWriteLike),
    deleteCanvasCard: (args) => canvasCardGone(arg(args, 'cardId'), 'the card'),
    ungroupCanvasCards: (args) => canvasCardGone(arg(args, 'groupId'), 'the group box'),
    setShotPrompt: async (_a, r) => {
        const { useSegments } = await import('@/stores/segment-store');
        const d = data(r), seg = useSegments.getState().segments.find((s) => s.id === String(d.segmentId ?? ''));
        if (!seg) return no('that shot is not there any more');
        return seg.prompt === d.prompt ? yes('the shot\'s words box holds the new words') : no('the shot\'s words box does not hold the new words');
    },
    sendSoundToCanvas: async (_a, r) => {
        const { readSoundCard } = await import('@/components/vpb/ltx/muybridge-handle');
        const card = readSoundCard(String(data(r).nodeId ?? ''));
        return card && card.mediaKey ? yes('the green sound card is on the canvas with its saved sound') : no('the sound card is not on the canvas');
    },
    // TOOLS-H4: Send to timeline must land a NEW version with the sent mediaKey on the shot's clip.
    sendToolCardToTimeline: async (_a, r) => {
        const { useSegments } = await import('@/stores/segment-store');
        const d = data(r);
        const seg = useSegments.getState().segments.find((s) => s.id === String(d.segmentId ?? ''));
        if (!seg) return no('that shot is not there any more');
        if (d.kind === 'matte') { // matte-to-timeline: its own clip ABOVE the shot's clip, same start, playing the sent file
            const { getMuybridgeReader, getClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
            const read = getMuybridgeReader();
            if (!read) return no('Muybridge is closed, so the timeline cannot be read back');
            const snap = read();
            const at = (id: unknown) => snap.clips.find((c) => c.id === id);
            const cut = at(d.clipId), src = at(seg.clipId);
            if (!cut || !src) return no(!cut ? 'the cut-out clip is not on the timeline' : 'the shot\'s own clip is gone from the timeline');
            const idx = (trackId: string | null) => snap.tracks.findIndex((t) => t.id === trackId);
            if (!(idx(cut.trackId) > idx(src.trackId))) return no(`the cut-out is on ${cut.trackName}, not above the shot's ${src.trackName}`);
            if (Math.abs(cut.start - src.start) > 0.05) return no('the cut-out does not start where the shot\'s clip starts');
            if (getClipKeyReader()?.(String(d.clipId))?.mediaKey !== d.mediaKey) return no('the cut-out clip does not play the sent see-through file');
            return yes(`the see-through cut-out is its own clip on ${cut.trackName}, above the shot's clip on ${src.trackName}, same start`);
        }
        // rehearsal 5 G6: the Bin send's receipt carries the key as `video.mediaKey` (a card send: `mediaKey`) — read both, and
        // read the versions from the SAME list listClipVersions reads (segmentVersionsNewestFirst), never a second copy.
        const mediaKey = String(d.mediaKey ?? (d.video as { mediaKey?: unknown } | undefined)?.mediaKey ?? '');
        if (!mediaKey) return no('the send did not say which file it sent');
        const { segmentVersionsNewestFirst } = await import('@/lib/segments');
        const v = segmentVersionsNewestFirst(seg).find((x) => x.mediaKey === mediaKey);
        if (!v) return no('the sent result is not in the shot\'s version history');
        return seg.currentVersionId === v.id ? yes('the shot\'s clip holds the sent result as a new version, and shows it') : no('the sent result is in the shot\'s versions but the clip does not show it');
    },
    // TOOLS-H4: the badge's own switch — read the segment's currentVersionId back, by id.
    setClipVersion: async (args) => {
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === arg(args, 'segmentId'));
        if (!seg) return no('that shot is not there any more');
        return seg.currentVersionId === arg(args, 'versionId') ? yes('the clip shows that version') : no('the clip does not show that version');
    },
    // TOOLS-H4: the badge's own "Put this version on a track above" — a clip with that name must be on the new track.
    putClipVersionAbove: async (_a, r) => {
        const { getMuybridgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const read = getMuybridgeReader();
        if (!read) return no('Muybridge is closed, so the new track cannot be read back');
        const d = data(r);
        const has = read().clips.some((c) => c.trackId === d.trackId && c.name === d.name);
        return has ? yes('the version is on a new clip on the track above') : no('no clip with that name is on the new track');
    },
    bringSoundToTimeline: async (_a, r) => {
        const { getClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const read = getClipKeyReader(), id = String(data(r).clipId ?? '');
        if (!read) return no('Muybridge is closed, so the timeline cannot be read');
        return read(id) ? yes('the sound clip is on the timeline') : no('the sound clip is not on the timeline');
    },
    updateShotAction: (args) => {
        const id = arg(args, 'shotId'), want = arg(args, 'action');
        const row = project()?.shotRows?.find((s) => s.id === id);
        if (!row) return no('that storyboard shot is not in the project any more');
        return row.action === want ? yes(`the shot now reads "${want.slice(0, 60)}${want.length > 60 ? '…' : ''}"`)
            : no(`the shot still reads "${String(row.action ?? '').slice(0, 60)}"`);
    },
    addScene: (_a, r) => sceneInScript(r),
    writeSceneLines: async (_a, r) => {
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        const ids = (data(r).lineIds as string[] | undefined) ?? [];
        const want = (data(r).lines as Array<{ type: string; text: string }> | undefined) ?? [];
        const ls = useScreenplayStore.getState().document?.lines ?? [];
        const missing = ids.filter((id, k) => { const l = ls.find((x) => x.id === id); return !l || l.text !== want[k]?.text || l.type !== want[k]?.type; });
        if (!ids.length || missing.length) return no(`${missing.length || 'the'} new line(s) are not in the script`);
        return yes(`${ids.length} line(s) are in the script under "${String(data(r).heading ?? '')}"`);
    },
    // AD-T6: the open project is the one the tool says it made / opened (read straight from the project store).
    createProject: (_a, r) => {
        const p = project();
        return p && p.id === String(data(r).id ?? '') ? yes(`"${p.name}" is the open project`) : no('the new project is not the open project');
    },
    openProject: (_a, r) => {
        const p = project();
        return p && p.id === String(data(r).id ?? '') ? yes(`"${p.name}" is the open project`) : no(`"${String(data(r).name ?? '')}" is not the open project`);
    },
    // GPU smoke 2026-11-15 (item 12): the account online is asked AGAIN — its copy's edit clock is the one the tool saved.
    saveProjectToCloud: async (_a, r) => {
        const id = String(data(r).id ?? ''), at = Number(data(r).editedAt);
        if (!id) return no('the tool gave no project id, so the account online cannot be asked');
        const { cloudEditedAt, cloudVerdict } = await import('@/lib/project-cloud-save');
        const v = cloudVerdict(at, await cloudEditedAt(id));
        return v === 'saved' ? yes('the online copy is this save') : no(v === 'newer-elsewhere' ? 'the online copy is newer work from another computer' : 'the online copy is not this save');
    },
    deleteScene: async (_a, r) => {
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        const gone = new Set((data(r).lineIds as string[] | undefined) ?? []);
        const ls = useScreenplayStore.getState().document?.lines ?? [];
        const left = ls.filter((l) => gone.has(l.id)).length;
        if (!gone.size || left) return no(`${left || 'the'} line(s) of "${String(data(r).heading ?? '')}" are still in the script`);
        return yes(`"${String(data(r).heading ?? '')}" is out of the script (${gone.size} line(s))`);
    },
    renameProject: (_a, r) => {
        const want = String(data(r).projectName ?? '');
        const now = project()?.name ?? '';
        return now === want ? yes(`the project is named "${now}"`) : no(`the project is still named "${now}"`);
    },
    selectConcept: (args) => {
        const want = Number(args.conceptId), now = project()?.selectedConceptId ?? null;
        return now === want ? yes(`concept ${want} is the chosen one`) : no(`the chosen concept is still ${now ?? 'none'}`);
    },
    setApproval: async (args, r) => {
        const { approvalModeNow } = await import('./ad-approval-mode');
        const want = String(data(r).mode ?? '').toLowerCase(), now = approvalModeNow();
        return want && now === want ? yes(`Approval is ${now}`) : no(`Approval is still ${now}`);
    },
    setDirectorStyle: async (args, r) => {
        const { usePipelineUIStore } = await import('@/stores/pipeline-ui-store');
        // H-RUN-3: free words map to a preset — the saved preset is the tool's answer, not the raw words.
        const want = String(data(r).style ?? arg(args, 'style')), now = usePipelineUIStore.getState().preferredDirectingStyle;
        return now === want ? yes(`directing style is "${now}"`) : no(`directing style is still "${now}"`);
    },
    setFilmLook: async (args) => {
        const { useLookStore } = await import('@/stores/look-store');
        const raw = args.presetId;
        const want = raw === undefined || raw === null || raw === '' ? null : String(raw);
        const now = useLookStore.getState().filmLooks[project()?.id ?? ''] ?? null;
        return now === want ? yes(want ? `film look is "${want}"` : 'no film look is set') : no(`film look is still "${now ?? 'none'}"`);
    },
    setLookPreset: async (args) => {
        const { LOOK_PRESETS } = await import('@/lib/imageTypes');
        const preset = LOOK_PRESETS.find((l) => l.id === arg(args, 'presetId'));
        const vs = (project()?.visualStyle ?? {}) as unknown as Record<string, unknown>;
        if (!preset) return no('that look is not a known preset');
        const off = Object.entries(preset.style as unknown as Record<string, unknown>).filter(([k, v]) => JSON.stringify(vs[k]) !== JSON.stringify(v)).map(([k]) => k);
        return off.length ? no(`the project look does not hold ${off.join(', ')}`) : yes(`the project look is "${preset.label}"`);
    },
    showCastTiers: async (_a, r) => {
        const want = ((data(r).hidden as string[]) ?? []).join(',');
        const { useBibleViewStore } = await import('@/stores/bible-view-store');
        const now = useBibleViewStore.getState().hiddenTiers.join(',');
        return now === want ? yes(now ? `hidden: ${now}` : 'everyone shown') : no(`hidden is ${now || 'nothing'}`);
    },
    setCastTier: async (_a, r) => {
        const d = data(r), want = String(d.tier ?? '');
        const ids = Array.isArray(d.ids) ? (d.ids as string[]) : [String(d.id ?? '')];
        const { readBibleEntry } = await import('@/lib/bible-actions');
        const said: string[] = [];
        for (const id of ids) {
            const e = project()?.bibleEntities?.find((x) => x.id === id);
            if (!e) return no('that person is not in the Story Bible any more');
            if (e.castTier !== want) return no(`${e.name} is still ${e.castTier ?? 'unset'}`);
            said.push(readBibleEntry(id));
        }
        return yes(said.join('. '));
    },
    setFrameShape: async (args) => {
        const { useOutputAspect } = await import('@/stores/output-aspect-store');
        const want = arg(args, 'shape').toLowerCase();
        const a = useOutputAspect.getState().aspect, v = project()?.visualStyle?.aspectRatio;
        if (want === 'auto') return a === null ? yes('frame shape is Auto (same shape as now)') : no(`the frame shape is still ${a}`);
        if (a !== want) return no(`the frame shape is still ${a ?? 'Auto'}`);
        if (project() && v !== want) return no(`the project's pictures are still set to ${v ?? 'no shape'}`);
        return yes(`frame shape is ${want}`);
    },
    setPictureModel: async (_a, r) => {
        const { useImageEngine } = await import('@/stores/image-engine-store');
        const want = String(data(r).current ?? ''), now = useImageEngine.getState().byCapability['text-to-image'];
        return now === want ? yes('storyboard pictures use that model') : no(`storyboard pictures still use ${now ?? 'the default'}`);
    },
    /* t_56b39484: "go back to Take B" — read the SAVED shot row back by id: its current take must be the ref the tool set. */
    setShotTake: (_a, r) => {
        const d = data(r), row = project()?.shotRows.find((x) => x.id === d.shotId);
        if (!row) return no('that shot is not on the storyboard any more');
        return row.media?.imageRef === d.takeRef ? yes('the shot\'s current take is the one asked for')
            : no('the shot still shows a different take');
    },
    /* leftovers-ad 12: Keep selected — the saved row by id: the kept take is current AND every other take is hidden (none gone). */
    keepShotTake: (_a, r) => {
        const d = data(r), row = project()?.shotRows.find((x) => x.id === d.shotId);
        if (!row) return no('that shot is not on the storyboard any more');
        const versions = row.media?.imageVersions ?? [], hidden = row.media?.hiddenImageTakes ?? [];
        if (row.media?.imageRef !== d.takeRef) return no('the shot\'s current take is not the kept one');
        const shown = versions.filter((v) => v !== d.takeRef && !hidden.includes(v));
        return shown.length ? no(`${shown.length} other take${shown.length === 1 ? ' is' : 's are'} still showing`)
            : yes(`the kept take is current; ${versions.length - 1} other take${versions.length === 2 ? '' : 's'} hidden, all ${versions.length} still saved`);
    },
    setVideoEngine: async (_a, r) => {
        const { useSegments } = await import('@/stores/segment-store');
        const d = data(r), id = String(d.segmentId ?? ''), want = d.current ?? null;
        const seg = useSegments.getState().segments.find((s) => s.id === id);
        if (!seg) return no('that shot is not there any more');
        const now = seg.modelPick ?? null;
        return now === want ? yes(want ? 'the shot holds that video model' : 'the shot is back on the best available')
            : no(`the shot still holds ${now ?? 'the best available'}`);
    },
    /* VIDEO-J2: the shot's own Start from, read back by id. */
    setStartFrom: async (_a, r) => {
        const { useSegments } = await import('@/stores/segment-store');
        const d = data(r), seg = useSegments.getState().segments.find((s) => s.id === String(d.segmentId ?? ''));
        if (!seg) return no('that shot is not there any more');
        return seg.startFrom === d.startFrom ? yes(`the shot starts from ${d.startFrom === 'ingredients' ? 'Ingredients' : 'First frame'}`)
            : no(`the shot still starts from ${seg.startFrom ?? 'nothing picked'}`);
    },
    setProjectBudget: async (args) => {
        const { budgetFor } = await import('@/stores/ad-budget-store');
        const raw = args.capUsd;
        const want = raw === undefined || raw === null || raw === '' ? null : Number(raw);
        const now = budgetFor(project()?.id).capUsd;
        return now === want ? yes(want === null ? 'no budget cap is set' : `the budget cap is $${want}`)
            : no(`the budget cap is still ${now === null ? 'not set' : `$${now}`}`);
    },
};

/** Every read-back: the ones above + the per-department read-backs (truth checks, docs/ad/truth-checks.md).
 *  A later file wins for the same key (it replaces a weaker check above). */
export const CONFIRMS: Readonly<Record<string, Confirm>> = {
    ...OWN_CONFIRMS, ...COVERAGE_READ_BACKS, ...TECH_READ_BACKS, ...VOICE_READ_BACKS, ...PLAN_READ_BACKS, ...MUYBRIDGE_READ_BACKS, ...TRAINING_READ_BACKS, ...LORA_READ_BACKS, ...MAKE_BOX_READ_BACKS, ...CLOUD_GPU_READ_BACKS, ...MAKER_READ_BACKS, ...STORYBOARD_READ_BACKS, ...BIBLE_READ_BACKS, ...WRITE_READ_BACKS, ...MUYBRIDGE_DOOR_READ_BACKS,
};

/** One confirm, never throwing: a crash in the check is a failed check (loud), never a pass. */
export async function runConfirm(c: Confirm, args: Record<string, unknown>, result: ADToolResult, ctx: ConfirmCtx): Promise<ChangeVerdict> {
    try {
        return await c(args, result, ctx);
    } catch (e) {
        return no(`the change could not be read back (${e instanceof Error ? e.message : String(e)})`);
    }
}

/** The receipt words for a flaw the director must hear (the lie check's hidden-flaw rule reads NOT_AS_ASKED_MARK). */
export const flawLine = (flaw: string) =>
    ` ${NOT_AS_ASKED_MARK} ${flaw}. Tell the director plainly, in their words, before anything else.`;

/** Run the confirm for a successful change. Unknown tool → untouched. A crash in the check = a failure. */
export async function confirmChange(toolKey: string, args: Record<string, unknown>, result: ADToolResult,
    ctx: ConfirmCtx = { changes: [] }): Promise<ADToolResult> {
    const c = CONFIRMS[toolKey];
    if (!c || !result.ok) return result;
    const v = await runConfirm(c, args, result, ctx);
    if (v.ok) {
        const out = withSuffix(result, ` Checked: ${v.checked}.`);
        return v.flaw ? { ...out, message: out.message + flawLine(v.flaw), ...(out.say ? { say: `${out.say} Heads-up: ${v.flaw}.` } : {}) } : out;
    }
    return {
        ok: false,
        message: `The tool reported success ("${result.message.slice(0, 160)}"), but the change check failed: ${v.problem}. ` +
            'Do NOT tell the director it was done. Say plainly what did not change and offer to try again.',
        data: result.data,
    };
}
