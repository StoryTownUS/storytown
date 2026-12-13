/**
 * TARGET CHECK (owner's honesty list #9), in CODE: before a tool runs — and before any ask card
 * is shown — every storyboard shot / Bible card it names must exist in the OPEN project. A wrong
 * or stale id stops here with a 'wrong-target' failure (the AD then re-reads and, if unsure, asks),
 * instead of the tool acting on the wrong thing or the director approving a delete of nothing.
 * Per tool and per param on purpose: a `shotId` on a TIMELINE tool is a segment id, not a
 * storyboard row — so names alone are not trusted.
 * ad-lookup-1 (owner 2026-11-25): shots, takes and timeline places go through THE lookup (ad-lookup `resolveTarget`):
 * the AD's words → exactly one target (args rewritten to its id), none (the plain reason) or several (the choices, the
 * AD asks the director). Runs in the executor BEFORE any ask / pay card and again on the approved click.
 */
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { getMuybridgeReader, getTimelineEditDoor } from '@/components/vpb/ltx/muybridge-handle';
import { useOpenThoughtStore } from '@/stores/open-thought-store';
import { useADConversationStore, jobTurns } from '@/stores/ad-conversation-store';
import { resolveTarget, severalQuestion, lookupRecord, groundTarget, type DirectorTalk, type Lookup, type LookupKind, type LookupRecord, type LookupWorld, type LookupChoice } from './ad-lookup';

/** A param's kind: THE lookup's kind, a comma list of one (`…s`), or `not-yet` = the tool's own finder still resolves it
 *  (shrink-only: ad-lookup-baseline.json; never silently passing — the lock checks every one is listed). */
export type TargetKind = LookupKind | 'muybridge-shots' | 'clips' | 'canvas-cards' | 'bible-persons' | 'not-yet';
/** One table row per AD tool that CHANGES the project (ad-lookup-2, owner GO 2026-11-25): its target params → kind, or a
 *  string = `targets: none` + the one-line reason (project-wide, or makes something new from words). The lock
 *  (ad-lookup-every-tool-lock.test.ts) fails the build for a changing tool missing here. */
export type TargetSpec = Readonly<Record<string, TargetKind>> | string;
const LIST: Partial<Record<TargetKind, LookupKind>> = { 'muybridge-shots': 'muybridge-shot', clips: 'clip', 'canvas-cards': 'canvas-card', 'bible-persons': 'bible-person' };

const NEW = 'makes something new from the words — nothing in the project is named';
const WHOLE = 'project-wide setting / whole film — no one thing is named';
const APP = 'names an app catalog entry (preset / engine / mode), not a thing in the project';
const OUTSIDE = 'acts outside the project (server, file, GPU rental, account) — nothing in the project is named';
const MEDIA = 'takes media keys / URLs the AD already holds — an exact file address, nothing to choose between';

export const TARGET_PARAMS: Readonly<Record<string, TargetSpec>> = {
    // ── Write / Story ──
    setFilmLook: APP,
    addScene: NEW,
    writeSceneLines: { scene: 'not-yet', afterLineId: 'not-yet' },
    deleteScene: { scene: 'not-yet' },
    setDirectorStyle: APP,
    generateConcepts: NEW,
    selectConcept: { conceptId: 'not-yet' },
    ingestBeatsheet: NEW,
    ingestDocument: NEW,
    ingestVisualBible: NEW,
    landTreatment: NEW,
    importScreenplay: 'replaces the whole script (or makes a new project) from the dropped file — the file is named, not a project thing',
    readScriptAgain: 'reads the whole screenplay again — project-wide',
    setLogline: WHOLE,
    setSummary: WHOLE,
    setStoryWorld: WHOLE,
    addBeat: { afterBeat: 'not-yet' },
    editBeat: { beat: 'not-yet' },
    moveBeat: { beat: 'not-yet' },
    deleteBeat: { beat: 'not-yet' },
    beatsToTreatment: { beats: 'not-yet' },
    addTreatmentSection: NEW,
    editTreatmentSection: { section: 'not-yet' },
    treatmentToScene: { section: 'not-yet' },
    beatToScene: { beat: 'not-yet' },
    // ── Project ──
    renameProject: WHOLE,
    setProjectBudget: WHOLE,
    setApproval: WHOLE,
    switchPersonality: APP,
    createProject: NEW,
    openProject: { project: 'not-yet' },
    exportProject: OUTSIDE,
    exportScreenplay: OUTSIDE,
    reportBug: OUTSIDE,
    rememberInProductionBook: OUTSIDE,
    rememberInMyNotes: OUTSIDE,
    forgetLine: { id: 'not-yet' },
    saveProjectToCloud: OUTSIDE,
    addGuestBudget: { guest: 'not-yet' },
    setGuestOn: { guest: 'not-yet' },
    fillMakeBox: { target: 'not-yet', refs: 'not-yet', firstFrame: 'bin-item', lastFrame: 'bin-item' },
    // ── Bible ──
    setCastTier: { name: 'bible-person', names: 'bible-persons' },
    showCastTiers: 'shows / hides tiers on the cast board — a view filter, no one card',
    setLookPreset: APP,
    addBibleCards: 'creates or fills cards from the words (same-name match = entityNameKey\'s one-entry rule)',
    makeBiblePicture: { card: 'bible-card', cardId: 'bible-card' },
    deleteBibleCard: { cardId: 'bible-card' },
    createBackgroundGroup: NEW,
    addBackgroundSeats: { group: 'not-yet' },
    featureFromGroup: { group: 'not-yet', seat: 'not-yet' },
    unfeatureToGroup: { character: 'bible-person' },
    breakApartGroupSection: { group: 'not-yet', section: 'not-yet' },
    setBackgroundSeatLook: { group: 'not-yet', seat: 'not-yet' },
    featureFromPersonCard: { group: 'not-yet', seat: 'not-yet' },
    makeBackgroundSeatPicture: { group: 'not-yet', seat: 'not-yet' },
    buildLocationSet3D: { location: 'bible-place' },
    openLocationSet: { location: 'bible-place' },
    takeSetPicture: { location: 'bible-place' },
    seeShotInRoom: { shot: 'storyboard-shot' },
    pickCharacterVoice: { card: 'bible-person', character: 'bible-person' },
    previewVoice: { card: 'bible-person', character: 'bible-person' },
    newProjectLora: NEW,
    setProjectLora: { lora: 'not-yet', scenes: 'not-yet' },
    // ── Storyboard ──
    updateShotAction: { shotId: 'storyboard-shot' },
    deleteStoryboardShot: { shotId: 'storyboard-shot' },
    makeShotPicture: { shotId: 'storyboard-shot', shot: 'not-yet' },
    editShotPictureArea: { shotId: 'storyboard-shot' },
    composeShotPicture: { shotId: 'storyboard-shot' },
    setShotIngredient: { shotId: 'storyboard-shot' },
    writeShotDescription: { shotId: 'storyboard-shot' },
    setShotTake: { shotId: 'storyboard-shot', take: 'not-yet' },
    keepShotTake: { shotId: 'storyboard-shot' }, // leftovers-ad 12: Keep selected; the take = shot-picture-edit resolveShotTakeRef (THE take finder, inside keepShotTake)
    clearScenePictures: { sceneId: 'scene', shotId: 'storyboard-shot' },
    // storyboard-doors-3 (2026-11-25): the kept Storyboard hand actions
    setSceneColor: { scene: 'scene' },
    editSceneNotes: { scene: 'scene' }, // the note itself = its number / words in that scene's list (ad-storyboard-doors noteNamed: one / none / several)
    insertStoryboardShot: { after: 'storyboard-shot', scene: 'scene' },
    setShotShape: { shot: 'storyboard-shot' },
    extractCharactersFromPicture: { shot: 'storyboard-shot', binId: 'bin-item', card: 'bible-card' },
    storyboardQuickPiece: NEW,
    setFrameShape: WHOLE,
    setPictureModel: APP,
    setPictureSettings: APP,
    makeShotBackgroundCrop: { scene: 'scene', shot: 'not-yet' },
    // ── Muybridge: shots ──
    generateImage: NEW,
    generateVideo: { segmentId: 'muybridge-shot', styleLora: 'not-yet' },
    makeSegment: { pictureShotId: 'storyboard-shot', segmentId: 'muybridge-shot', track: 'track', soundClipId: 'not-yet', styleLora: 'not-yet' }, // soundClipId: a clip OR a voice shot's id
    addShot: { pictureShotId: 'storyboard-shot', at: 'track-position', track: 'track' },
    setVideoEngine: { segmentId: 'muybridge-shot' },
    setStartFrom: { shot: 'muybridge-shot' },
    unlinkShot: { segmentId: 'muybridge-shot' },
    setShotFormat: { segmentId: 'muybridge-shot' },
    setShotSettings: { segmentId: 'muybridge-shot', referencePictures: 'not-yet', styleLora: 'not-yet' },
    makeIt4k: { segmentId: 'muybridge-shot' },
    setSegmentPicture: { shotId: 'storyboard-shot', segmentId: 'muybridge-shot' },
    setShotInput: { segmentId: 'muybridge-shot' },
    exportShotFrame: { segmentId: 'muybridge-shot' },
    setShotPrompt: { segmentId: 'muybridge-shot' },
    setClipVersion: { segmentId: 'muybridge-shot', versionId: 'not-yet' },
    putClipVersionAbove: { segmentId: 'muybridge-shot', versionId: 'not-yet' },
    relinkShotClip: { shotId: 'muybridge-shot', clipId: 'clip' },
    exportShotAudio: { shotId: 'not-yet' },
    setTimelineOrder: { shotId: 'play-shot', goesRightAfter: 'play-shot' },
    sendShotsToTimeline: { shotIds: 'not-yet', scene: 'not-yet' },
    deleteFromTimeline: { shotIds: 'muybridge-shots', clipIds: 'clips' },
    finishFilm: { skipClipIds: 'clips' },
    switchTimeline: { timeline: 'timeline' },
    // ── Muybridge: clips + tracks (the editor) ──
    changeClip: { clipId: 'clip' },
    runGpuTool: { clipId: 'clip' },
    lipsync: { audioRef: 'not-yet', imageRef: 'not-yet', videoRef: 'not-yet' },
    perfTransfer: MEDIA,
    moveClips: { clipId: 'clip', trackId: 'track' },
    splitClip: { clipIds: 'clips' },
    trimClip: { clipId: 'clip' },
    rippleDelete: { clipIds: 'clips' },
    setClipSpeed: { clipId: 'clip' },
    copyClips: { clipIds: 'clips' },
    cutClips: { clipIds: 'clips' },
    duplicateClips: { clipIds: 'clips' },
    pasteClips: 'pastes what was copied at a time — no one thing is named',
    deleteGap: { track: 'track' },
    undoEdit: 'undoes the editor\'s last edit — no one thing is named',
    redoEdit: 'redoes the editor\'s last undone edit — no one thing is named',
    addTrack: NEW,
    renameTrack: { trackId: 'track' },
    deleteTrack: { trackId: 'track' },
    setTrackMute: { trackId: 'track' },
    setTrackLock: { trackId: 'track' },
    setInOut: 'sets the timeline\'s In / Out marks by time — no one thing is named',
    clearInOut: 'clears the timeline\'s In / Out marks — no one thing is named',
    exportTimeline: 'exports the open timeline to a file — the whole cut',
    placeMediaOnTimeline: { assetId: 'not-yet' },
    cutMusicIntoShots: { trackClipId: 'clip' },
    sendSoundToCanvas: { clipId: 'clip' },
    // ── Muybridge: canvas cards ──
    arrangeCanvas: 'arranges the whole canvas — no one card is named',
    connectNodes: { sourceNodeId: 'canvas-card', targetNodeId: 'canvas-card', cameraId: 'not-yet' },
    disconnectNodes: { sourceNodeId: 'canvas-card', targetNodeId: 'canvas-card' },
    bringSoundToTimeline: { nodeId: 'canvas-card' },
    addToolCard: { clipId: 'clip', cardId: 'canvas-card', nearCardId: 'canvas-card' },
    reuseTakeRecipe: { clipId: 'clip', binAssetId: 'bin-item' },
    makeToolCard: { cardId: 'canvas-card', cardIds: 'canvas-cards' },
    setToolCard: { cardId: 'canvas-card' },
    sendToolCardToTimeline: { cardId: 'canvas-card', resultId: 'not-yet' },
    addCanvasCard: { nearCardId: 'canvas-card', toShot: 'muybridge-shot' },
    setCanvasCard: { cardId: 'canvas-card' },
    putOnCanvas: { binItemId: 'bin-item', nearCardId: 'canvas-card' },
    deleteCanvasCard: { cardId: 'canvas-card' },
    duplicateCanvasCard: { cardId: 'canvas-card' },
    groupCanvasCards: { cardIds: 'canvas-cards' },
    ungroupCanvasCards: { groupId: 'canvas-card' },
    addStickyNote: { nearCardId: 'canvas-card' },
    addPictureToolCard: { cardId: 'canvas-card' },
    runPictureToolCard: { cardId: 'canvas-card' },
    cropOnCanvas: { cardId: 'canvas-card' },
    putBibleOnCanvas: { name: 'not-yet', nearCardId: 'canvas-card' },
    newBibleOnCanvas: { nearCardId: 'canvas-card' },
    pickLocationRoom: { location: 'bible-place', room: 'not-yet' },
    putCoverageCardOnCanvas: { location: 'bible-place', nearCardId: 'canvas-card' },
    addCoverageCamera: { scene: 'scene' },
    attachCoverageToScene: { scene: 'scene', to: 'scene' },
    setRecipeSetting: { segmentId: 'muybridge-shot', clipId: 'clip', cardId: 'canvas-card' },
    // ── Pictures in the Bin ──
    expandPicture: { binId: 'bin-item', shot: 'storyboard-shot' },
    upscalePicture: { binId: 'bin-item', shot: 'storyboard-shot' },
    editPicture: { binId: 'bin-item', shot: 'storyboard-shot' },
    anglePicture: { binId: 'bin-item', shot: 'storyboard-shot' },
    enhanceFace: { binId: 'bin-item', shot: 'storyboard-shot' },
    cropPicture: { binId: 'bin-item', shot: 'storyboard-shot' },
    recreatePicture: { binId: 'bin-item', shot: 'storyboard-shot' },
    renameBinItem: { id: 'bin-item' },
    deleteBinItem: { id: 'bin-item' },
    showBinItem: { id: 'bin-item' },
    showTakesDrawer: { id: 'bin-item' },
    // ── Sound ──
    generateVoice: NEW,
    generateSfx: NEW,
    generateMusic: NEW,
    // ── Coverage ──
    approveCoverageLine: { scene: 'scene', line: 'not-yet' },
    addCoverageLine: { scene: 'scene', fromLineId: 'not-yet', toLineId: 'not-yet', subjects: 'not-yet' },
    setShotSubjects: { scene: 'scene', camera: 'not-yet', subjects: 'not-yet' },
    removeCoverageLine: { scene: 'scene', line: 'not-yet' },
    setCoverageLineSize: { scene: 'scene', line: 'not-yet' },
    resizeCoverageLine: { scene: 'scene', line: 'not-yet', toLineId: 'not-yet', otherLineId: 'not-yet' },
    coverScene: { scene: 'scene' },
    rebuildShotList: { scene: 'scene' },
    setSceneTurn: { scene: 'scene', line: 'not-yet' },
    addToSceneCast: { scene: 'scene', character: 'bible-person' },
    approveAllCoverageLines: { scene: 'scene' },
    setShotCamera: { shot: 'not-yet' },
    deleteShot: { shot: 'not-yet' },
    duplicateShot: { shot: 'not-yet' },
    setUpFloorPlan: { scene: 'scene' },
    setFloorPlanRoomSize: { scene: 'scene' },
    pickRoom: { scene: 'scene', room: 'not-yet' },
    readRoom: { scene: 'scene' },
    reblockFromScript: { scene: 'scene' },
    moveCoverageCamera: { scene: 'scene', camera: 'not-yet' },
    aimCoverageCamera: { scene: 'scene', camera: 'not-yet', character: 'not-yet' },
    moveCoverageCharacter: { scene: 'scene', character: 'not-yet' },
    turnCoverageCharacter: { scene: 'scene', character: 'not-yet' },
    giveShotACamera: { scene: 'scene', shot: 'not-yet' },
    setFloorPlanSetting: { scene: 'scene' },
    turnFloorPlanCompass: { scene: 'scene' },
    describeFloorPlanSide: { scene: 'scene', side: 'not-yet' },
    markCoverageRuleOnPurpose: { scene: 'scene', setups: 'not-yet' },
    undoCoverageRuleOnPurpose: { scene: 'scene', setups: 'not-yet' },
    placeGroupOnFloorPlan: { scene: 'scene', group: 'not-yet' },
    addGroupWalkPath: { scene: 'scene', group: 'not-yet', lineId: 'not-yet' },
    moveCameraDuringShot: { scene: 'scene', shot: 'not-yet' },
    flipCameraMove: { scene: 'scene', shot: 'not-yet' },
    chainCameraMoves: { scene: 'scene', from: 'not-yet', to: 'not-yet' },
    linkShotToNextShot: { scene: 'scene', shot: 'not-yet' },
    moveCharacterDuringShot: { scene: 'scene', shot: 'not-yet', character: 'not-yet' },
    placeFloorPlanThing: { scene: 'scene' },
    moveDoorOrWindow: { scene: 'scene', opening: 'not-yet' },
    showInBlocking: 'shows / hides a layer of the blocking view — a view switch, no one thing',
    addLibraryLight: { scene: 'scene' },
    placeCharacterOnFloorPlan: { scene: 'scene', character: 'not-yet' },
    blockShotsTogether: { scene: 'scene', from: 'not-yet', to: 'not-yet' },
    moveCameraAcrossShots: { scene: 'scene', firstShot: 'not-yet', lastShot: 'not-yet' },
    setCharacterStartInShot: { scene: 'scene', shot: 'not-yet', character: 'not-yet' },
    moveCoverageLight: { scene: 'scene', light: 'not-yet' },
    aimCoverageLight: { scene: 'scene', light: 'not-yet' },
    setCoverageLight: { scene: 'scene', light: 'not-yet' },
    swapCoverageLight: { scene: 'scene', light: 'not-yet' },
    duplicateCoverageLight: { scene: 'scene', light: 'not-yet' },
    removeFloorPlanThing: { scene: 'scene', name: 'not-yet' },
    faceCoverageCharacter: { scene: 'scene', shot: 'not-yet', character: 'not-yet' },
    setCharacterWalkShape: { scene: 'scene', shot: 'not-yet', character: 'not-yet' },
    characterStaysPut: { scene: 'scene', shot: 'not-yet', character: 'not-yet' },
    setPersonAction: { scene: 'scene', shot: 'storyboard-shot', character: 'bible-person' },
    stopCameraMove: { scene: 'scene', shot: 'not-yet' },
    newShotOverLines: { scene: 'scene', lines: 'not-yet' },
    addInsertOnLine: { scene: 'scene', line: 'not-yet' },
    mergeShotWithNext: { shot: 'not-yet' },
    splitShotAtLine: { shot: 'not-yet', line: 'not-yet' },
    editTechLine: { scene: 'scene', line: 'not-yet' },
    splitTechLine: { scene: 'scene', line: 'not-yet' },
    joinTechLines: { scene: 'scene', line: 'not-yet' },
    setWhoIsOnLine: { scene: 'scene', line: 'not-yet', person: 'bible-person' },
    removeTechLine: { scene: 'scene', line: 'not-yet' },
    rereadScene: { scene: 'scene' },
    makeLineRead: { scene: 'scene', line: 'not-yet' },
    makeSceneReads: { scene: 'scene' },
    removeGroupArea: { scene: 'scene', group: 'bible-person' }, // a background group is a Story Bible character (groupIdOf then refuses a non-group)
    removeGroupWalk: { scene: 'scene', group: 'bible-person' }, // the walk = its number in that group's list (one / none / several → asks)
    useCinematographerPicks: { scene: 'scene' }, // the shots = names in THAT scene's proposal (ad-coverage-doors pickedIds: refused with the scene's names)
    // bible-page (2026-11-26): the Story Bible doors (ad-bible-doors) — entries by name through THE lookup
    renameBibleCard: { card: 'bible-card' }, // the new `name` is new words — refused when another entry already has it (one name rule)
    setPersonOnScreen: { character: 'bible-person' },
    setPersonBody: { character: 'bible-person' }, // previs-1b-bodies
    playShotInRoom: { shot: 'storyboard-shot' }, // previs-2-play
    playSceneInRoom: { scene: 'scene' }, // previs-2-play
    printShotPrevis: { shot: 'storyboard-shot' }, // previs-3-print
    setPrevisLength: { shot: 'storyboard-shot' }, // shot-lengths
    listPrevisTakes: { shot: 'storyboard-shot' }, // previs-3-print
    cablePrevisToShot: { previs: 'storyboard-shot', shot: 'muybridge-shot' }, // previs-4-card
    setShotCameraInRoom: { shot: 'storyboard-shot' }, // previs-2b
    addPersonStep: { scene: 'scene', shot: 'storyboard-shot', character: 'bible-person' }, // previs-2c-steps
    removePersonStep: { scene: 'scene', shot: 'storyboard-shot', character: 'bible-person' }, // previs-2c-steps (`step` = a second on that person's list)
    addCameraKey: { shot: 'storyboard-shot' }, // previs-2c-steps
    removeCameraKey: { scene: 'scene', shot: 'storyboard-shot' }, // previs-2c-steps (`key` = a second on that shot's keys)
    setLocationDetails: { location: 'bible-place' },
    setLookRows: WHOLE,
    setBiblePictureVersion: { card: 'bible-card' }, // BIBLE CARD VERSIONS: `version` = a number on that card (refused with its list)
    // write-page (2026-11-26): the Write doors (ad-write-doors) — beats / sections by number or words through THE lookup (story-beat / treatment-section = pickRow)
    setWriteFormat: WHOLE,
    setBeatAct: { beat: 'story-beat' },
    moveTreatmentSection: { section: 'treatment-section' },
    deleteTreatmentSection: { section: 'treatment-section' },
    // muybridge-page (2026-11-26): the canvas doors (ad-muybridge-doors) — cards by id or name through THE lookup
    addDraftShot: { nearCardId: 'canvas-card' },
    addCardToTimeline: { card: 'canvas-card' },
    setClipOn: { clipId: 'clip' }, // rehearsal 5 G7: a clip by id or the director's words through THE lookup
        setPlayhead: { after: 'clip' }, // muybridge-playhead (2026-11-26): a shot / clip by THE lookup → the playhead goes to its end
    pickLineRead: { scene: 'scene', line: 'not-yet', take: 'not-yet' },
    // ── Training / cloud GPU ──
    startTraining: OUTSIDE,
    stopTraining: OUTSIDE,
    openTraining: { lora: 'not-yet' },
    continueTraining: OUTSIDE,
    captionTrainingClips: OUTSIDE,
    rentCloudGpu: OUTSIDE,
    extendCloudGpu: OUTSIDE,
    stopCloudGpu: OUTSIDE,
    cancelGpuJob: { job: 'not-yet' },
};

/** The kinds a tool's row uses — the executor reads only what they need (the canvas / the screenplay's scenes cost a read). */
export function kindsOf(toolKey: string): Set<LookupKind> {
    const spec = TARGET_PARAMS[toolKey];
    return new Set(typeof spec === 'object' ? Object.values(spec).filter((k) => k !== 'not-yet').map((k) => LIST[k] ?? (k as LookupKind)) : []);
}

/** AD-FIX L1 (KC7-4, Klotho check 7): "make shot 1C's storyboard picture" sent with the Muybridge TIMELINE shot's id →
 *  the Storyboard shot that timeline shot is LINKED to (its shotRowId — the G2/K1 link). Only picture tools that make
 *  ON a storyboard shot; a delete never follows a link. Returns new args (or the same object when nothing to swap). */
const FOLLOWS_LINK: ReadonlySet<string> = new Set(['makeShotPicture']);
export function linkTimelineShot(toolKey: string, args: Record<string, unknown>): Record<string, unknown> {
    const id = typeof args.shotId === 'string' ? args.shotId.trim() : '';
    const rows = useProjectStore.getState().project?.shotRows ?? [];
    if (!FOLLOWS_LINK.has(toolKey) || !id || rows.some((r) => r.id === id)) return args;
    const row = useSegments.getState().segments.find((x) => x.id === id)?.shotRowId;
    return row && rows.some((r) => r.id === row) ? { ...args, shotId: row } : args;
}

/** The app now, for the lookup (sync: the stores + the Muybridge reader). */
function worldNow(): LookupWorld {
    const read = getMuybridgeReader();
    return { project: useProjectStore.getState().project, segments: useSegments.getState().segments, timeline: read ? read() : null, editClips: () => getTimelineEditDoor()?.read()?.clips };
}

/** ad-lookup-3 (G-38): what the director said and sees, for the grounding check. null = no director message in this job's
 *  chat (an app-run call) → nothing to judge. Latest = the last visible director message; recent / recentAD = the visible
 *  turns from the 2nd director message before it (the director's words / the AD's words + step lines); on screen = the page's focused shot / scene / Bible
 *  card (open-thought pageContext), the "Ask the AD" shot card (shotFocus), the selected Muybridge shot boxes and clips. */
export function directorTalk(): DirectorTalk | null {
    const turns = jobTurns().filter((t) => !t.hidden);
    const said = (t: (typeof turns)[number]) => t.role === 'user' && !t.step;
    const at = turns.findLastIndex(said);
    if (at < 0 || !turns[at].content.trim()) return null;
    let from = at;
    for (let n = 0; n < 2 && from > 0;) if (said(turns[--from])) n++;
    const pc = useOpenThoughtStore.getState().pageContext;
    return {
        latest: turns[at].content,
        // ad-lookup-4 (G-39): the director's words and the AD's apart — the director's weigh first (ad-lookup groundTarget).
        recent: turns.slice(from, at).filter(said).map((t) => t.content).join('\n'),
        recentAD: turns.slice(from, at).filter((t) => !said(t)).map((t) => `${t.content} ${t.step ?? ''}`).join('\n'),
        onScreen: [pc?.focusedShotId, pc?.focusedSceneId, pc?.selectedEntityId, useADConversationStore.getState().shotFocus?.shotId,
            ...useSegments.getState().selectedIds, ...(getMuybridgeReader()?.().selectedClipIds ?? [])].filter((x): x is string => !!x),
        // ad-card-target-3: from EVERY turn of the job (a studio note is hidden) — made by a tool, or picked on a choice card.
        madeHere: jobTurns().flatMap((t) => [...(t.madeCards ?? []), ...(t.picked ?? [])]),
    };
}

export interface TargetLookup {
    /** The args with every looked-up param rewritten to its ONE target's id (the card's, the run's and the read-back's). */
    args: Record<string, unknown>;
    /** The AD's own words per looked-up param — the executor keeps them on an ask card (LOOKED_UP) for the click. */
    from: Record<string, string>;
    /** For the tool-step record: status + plain name + choice count per param — no ids. */
    records: LookupRecord[];
    /** The plain names of the resolved targets (the ask / pay card names them). */
    names: string[];
    /** id → plain name of every resolved target (the card's words swap an id the tool put in for its name). */
    named: LookupChoice[];
    /** Set = stop before anything runs or asks: `none` → wrong-target, `several` / a guess (G-38) → the director's choice. */
    stop?: { message: string; kind: 'wrong-target' | 'ask-director'; question?: string;
        /** ad-approval-loop-2: the candidates the choice card shows (one button each, by id) + where a pick goes. */
        choices?: LookupChoice[]; choiceFor?: ChoiceFor };
}

/** ad-approval-loop-2: which param (and which word of a list param) the director's pick on a choice card replaces. */
export interface ChoiceFor { param: string; word: string }
/** The call's args with the director's pick (a candidate id) in place of the word the brain sent. Pure. */
export function withChoice(args: Record<string, unknown>, at: ChoiceFor, id: string): Record<string, unknown> {
    const v = args[at.param];
    const swap = (x: unknown) => (String(x).trim() === at.word ? id : x);
    const next = Array.isArray(v) ? v.map(swap) : typeof v === 'string' && v.includes(',') ? v.split(',').map((x) => swap(x.trim())).join(',') : id;
    return { ...args, [at.param]: next };
}

/** On an ask card's args only: the AD's own words per param, so the approved click looks them up AGAIN. Never reaches a tool. */
export const LOOKED_UP = 'lookedUpFrom';

/** THE target check: every named target → exactly one (args rewritten), or a stop. On an approved click (the card's args
 *  carry LOOKED_UP) the words the card was built from are looked up again: a target that changed while the card was open
 *  stops the run (nothing runs on the old one or the new one). */
export function lookUpTargets(toolKey: string, argsIn: Record<string, unknown>, world: LookupWorld = worldNow(), talk?: DirectorTalk | null, label?: string): TargetLookup {
    // In place, like every precheck (the AD's args ARE the card's, the run's and the record's); a card's args are copied.
    const { [LOOKED_UP]: carded, ...rest } = argsIn;
    const args = carded === undefined ? argsIn : rest;
    const card = (carded && typeof carded === 'object' ? carded : {}) as Record<string, string>;
    const spec = TARGET_PARAMS[toolKey];
    const from: Record<string, string> = {};
    const records: LookupRecord[] = [];
    const names: string[] = [];
    const named: LookupChoice[] = [];
    const out = (stop?: TargetLookup['stop']): TargetLookup => ({ args, from, records, names, named, ...(stop ? { stop } : {}) });
    if (typeof spec !== 'object') return out(); // not in the table, or `targets: none`
    for (const [param, kind] of Object.entries(spec)) {
        if (kind === 'not-yet') continue; // the tool's own finder (shrink-only baseline)
        const v = args[param];
        if (v == null || v === '') continue; // optional and absent — the param check owns "required"
        if (kind === 'storyboard-shot' && !world.project) {
            const missing = existsCheck(String(v).trim());
            if (missing) return out({ message: missing, kind: 'wrong-target' });
            continue;
        }
        const said = card[param] ?? (Array.isArray(v) ? v.map(String).join(',') : String(v).trim());
        const each = LIST[kind];
        const words = each ? said.split(',').map((x) => x.trim()).filter(Boolean) : [said];
        const found: Lookup[] = [];
        for (const w of words) {
            const found1 = resolveTarget(each ?? (kind as LookupKind), w, world);
            // ad-card-target-3 (live 2026-12-10: "Performance-reimagine" / "the Reimagine card" fit Shot 1A's AND Shot 1C's):
            // words that fit several, ONE of them the AD's own (made / picked here) → that one, by id.
            const own = found1.status === 'several' ? found1.choices.filter((c) => talk?.madeHere?.includes(c.id)) : [];
            const f: Lookup = own.length === 1 ? { status: 'one', target: own[0] } : found1;
            records.push(lookupRecord(param, f));
            if (f.status === 'none') return out({ message: kind === 'storyboard-shot' ? existsCheck(w) ?? f.reason : f.reason, kind: 'wrong-target' });
            if (f.status === 'several') return out({ message: severalQuestion(w, f.choices), kind: 'ask-director', question: `Which one is “${w}”?`, choices: f.choices.slice(0, 8), choiceFor: { param, word: w } });
            // ad-lookup-3 (G-38): a target the brain picked that the director never named / sees / just talked about → asked.
            const g = talk ? groundTarget(each ?? (kind as LookupKind), f.target, world, talk, label) : null;
            if (g) records[records.length - 1].grounded = g.grounded;
            if (g?.stop) return out({ message: g.stop, kind: 'ask-director', ...(g.question ? { question: g.question } : {}), ...(g.choices ? { choices: g.choices, choiceFor: { param, word: w } } : {}) });
            found.push(f);
        }
        const targets = found.map((f) => (f as Extract<Lookup, { status: 'one' }>).target);
        // A list param gets a shot's whole clip group (G-37); a one-clip param gets the shot's own clip (its tool takes the links).
        const ids = targets.map((t) => (each && t.group ? t.group.join(',') : t.id)).join(',');
        const pos = kind === 'track-position' ? targets[0] : null;
        // The card named one target; the click finds another → look again, ask again — never run on either.
        if (card[param] != null && (pos ? pos.start !== Number(args.start) || (pos.trackId ?? null) !== (args.trackAt ?? null) : ids !== String(v).trim())) {
            return out({ message: `"${said}" changed while the card was open — it is now ${targets.map((t) => t.plainName).join(', ')}. Nothing was run; ask the director again.`, kind: 'wrong-target' });
        }
        names.push(...targets.map((t) => t.plainName));
        named.push(...targets.map(({ id, plainName }) => ({ id, plainName })));
        if (pos) {
            args.start = pos.start;
            if (pos.trackId) args.trackAt = pos.trackId;
        } else args[param] = ids;
        from[param] = said;
    }
    return out();
}

/** The old by-id check for a storyboard shot (the wording the AD and the tests know). null = it exists. */
function existsCheck(id: string): string | null {
    const project = useProjectStore.getState().project;
    if (!project) return `No project is open, so there is no storyboard shot "${id}".`;
    return project.shotRows.some((r) => r.id === id) ? null
        : `There is no storyboard shot with id "${id}" in this project right now (it may have been deleted or undone). Re-read with readProject (its storyboard shots) to find the right one.`;
}

/** null = every named target is exactly one; otherwise the loud reason (kept for callers that only need the verdict). */
export function checkTargets(toolKey: string, args: Record<string, unknown>): string | null {
    return lookUpTargets(toolKey, args).stop?.message ?? null;
}

/** ad-lookup-2 LOCK: every AD tool that changes the project (not READ_ONLY) has a row in TARGET_PARAMS. Pure — the lock test
 *  runs it on the real tool list AND on a planted tool. One message per missing tool. */
export function lookupTableGaps(tools: ReadonlyArray<{ key: string }>, readOnly: ReadonlySet<string>, table: Readonly<Record<string, TargetSpec>> = TARGET_PARAMS): string[] {
    return tools.filter((t) => !readOnly.has(t.key) && !(t.key in table))
        .map((t) => `${t.key} changes the project — add it to the lookup table (its target params, or none + why)`);
}

/** The params still on their tool's own finder ("tool.param"), sorted — ad-lookup-baseline.json must equal this (shrink-only). */
export function notYetParams(table: Readonly<Record<string, TargetSpec>> = TARGET_PARAMS): string[] {
    return Object.entries(table).flatMap(([tool, spec]) => (typeof spec === 'object' ? Object.entries(spec).filter(([, k]) => k === 'not-yet').map(([p]) => `${tool}.${p}`) : [])).sort();
}
