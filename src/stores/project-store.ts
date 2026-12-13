/* ═══════════════════════════════════════════════════════════════
   Story Town — Project Store (v1)
   
   Single source of truth for the 3 primitives:
     scenes[], shotRows[], bibleEntities[]
   
   Rules:
     - Every mutation goes through this store
     - UI surfaces only READ from here
     - Engine transients are never stored here
     - Persistence: unified localStorage blob per project
   
   When a Scene revision increments, linked ShotRows
   are automatically flagged as 'needs_review'.
   ═══════════════════════════════════════════════════════════════ */

import { stampShotLetters } from '@/lib/shot-letters';
import { setCameraKeysOp, setPersonStepsOp, type CameraKey, type PersonStep } from '@/lib/set3d/steps';
import { findEntryByName, isPlaceholderEntryName } from '@/lib/entity-name-key';
import { holdMediaForADStep } from '@/lib/undo/ad-step-undo';
import { create } from 'zustand';
import type {
    Project,
    Scene,
    ShotRow,
    BibleEntity,
    ShotStatus,
    PipelinePhase,
    BibleEntityType,
    LocationZone,
    CharacterLook,
    SequenceMode,
    Framing,
    TransitionClip,
    CanvasWiring,
    BinAsset,
    BinFolder,
} from '@/lib/schema';
import type { GeneratedConcept, ValidationResult } from '@/lib/types';
import {
    createScene,
    createShotRow,
    createBibleEntity,
    createProject,
} from '@/lib/schema';
import { getRepository } from '@/lib/repository';
import type { RestorePoint } from '@/lib/repository';
import { resolveShotRefs } from '@/lib/shot-ref-resolver';
import { ensureFormDefaults, migrateFormToFlat } from '@/lib/project-form-adapter';
import { migrateOneBible } from '@/lib/one-bible-migrate';
import { migrateSet3dAssets } from '@/lib/bin-set3d';
import { guardScreenplayUpdate } from '@/lib/screenplay-record';
import { screenplayAlarm } from '@/lib/screenplay-alarm';
import { bell, setBellProjectSource } from '@/stores/error-log-store';
import { useToastStore } from '@/stores/toast-store';
import { isRealProject } from '@/lib/project-has-work';
import * as cov from '@/lib/coverage/model';
import type { CoverageLine } from '@/lib/coverage/model';
import type { Actor as CoverageActor, CameraSetup } from '@/lib/coverage/types';
import { isNightScene } from '@/lib/shot-description/facts';
import { autoBlockScene, resizeRoom, type SceneCharacter, type ScriptStaging } from '@/lib/coverage/blocking';
import { applyRoom } from '@/lib/coverage/room-apply';
import { applyCoverageProposal, type CoverageProposal } from '@/lib/coverage/propose';
import {
    applyMarginJoins, hasShotCopies, isUntouchedCoverageRow, linesWithoutShot, marginJoins, shotRowsToAdd, staleMarginRows, stripShotCopies, withLineLinks,
} from '@/lib/coverage/shot-truth';
import { framingLabel } from '@/lib/coverage/lining';
import { marginLineWords } from '@/lib/coverage/margin-rows';
import { reconnectShots as reconnectShotsPure, type ReconnectReport } from '@/lib/coverage/reconnect';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    describeSide as describeSideOp, rotateCompass as rotateCompassOp, setPlanSetting as setPlanSettingOp,
} from '@/lib/coverage/compass';
import type { PlanSetting } from '@/lib/coverage/types';
import type { Point as CoveragePoint } from '@/lib/coverage/types';
import {
    addWalkPath as addWalkPathOp, clearGroupArea as clearGroupAreaOp, removeWalkPath as removeWalkPathOp,
    setGroupArea as setGroupAreaOp, type WalkPath,
} from '@/lib/coverage/background';
import * as bg from '@/lib/background-cast';
import type { BackgroundSeat } from '@/lib/background-cast';
import {
    setCameraMoveOp, clearCameraMoveOp, chainCameraMoveOp, unchainOp, setActorMoveByHandOp, setLightOp, removeLightOp, setPieceOp, removePieceOp,
    setActorStartOp, setActorOffOp, followScriptOp, setActorActionOp, moveAcrossShotsOp,
    type ActorSpot as CoverageActorSpot, type CameraMove as CoverageCameraMove, type CameraPose as CoverageCameraPose,
    type PathShape as CoveragePathShape,
} from '@/lib/coverage/dance';
import { setBackgroundCropOp } from '@/lib/coverage/background-crop';
import { setOpeningOp } from '@/lib/coverage/opening-edit';
import type { RoomLight, RoomPiece, RoomOpening } from '@/lib/coverage/types';
import { restoreLostLooseScenes } from '@/lib/coverage/lost-loose';
import { xrayStep } from '@/lib/xray/track'; // X-Ray marker (dev-only, xray/reports/job5-tracker-spots.md)

/* ─── Event Types ─── */

export type ProjectEvent =
    | { type: 'scene_added'; sceneId: string }
    | { type: 'scene_updated'; sceneId: string }
    | { type: 'scene_deleted'; sceneId: string }
    | { type: 'shot_added'; shotId: string; sceneId: string }
    | { type: 'shot_updated'; shotId: string }
    | { type: 'shot_deleted'; shotId: string }
    | { type: 'shot_status_changed'; shotId: string; from: ShotStatus; to: ShotStatus }
    | { type: 'shots_flagged_for_review'; sceneId: string; shotIds: string[] }
    | { type: 'shot_drift_detected'; shotId: string; reason: string }
    | { type: 'bible_added'; entityId: string }
    | { type: 'bible_updated'; entityId: string }
    | { type: 'bible_deleted'; entityId: string }
    | { type: 'project_loaded'; projectId: string }
    | { type: 'project_saved'; projectId: string };

type EventListener = (event: ProjectEvent) => void;

/* ─── Persistence via Repository ─── */

/* Free plan limits (2026-10-15): a brand-new project lives in memory only until it has
   something in it (isRealProject). Opening the app must never leave a blank "Untitled"
   behind — on the free plan it would use up one of the user's 3 project slots.
   Projects that were ever saved (loaded from storage, or real once) keep saving as before,
   so emptying a real project by hand is still saved. */
const _unsavedNewProjectIds = new Set<string>();

/** Restore point tracking: last restore point time per project */
const _lastRestorePointTime = new Map<string, number>();
const RESTORE_POINT_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
const MAX_RESTORE_POINTS = 3;

/** For callers that persist directly (bypassing persistProject): true = skip, it's still a blank new project. */
export function isUnsavedBlankProject(project: Project | null | undefined): boolean {
    return !!project && _unsavedNewProjectIds.has(project.id) && !isRealProject(project);
}

/* MUYB-CLOUD step 1 — THE ONE choke point that tells project-store the Muybridge cut/shots have
   work, so a project worked ONLY in Muybridge (never touched on the other side) still becomes a
   real cloud project: leaves `storytown-unsaved-new-projects`, gets a cloud row, shows in Load
   project. Callers: `saveLtxProject` (ltx-persist.ts, clip count from the saved timeline) and
   segment-store's `save` (shot/segment count). NOT a second save path — it goes through the same
   `scheduleSave`/`persistProject` every other project edit uses. A no-op when the count didn't
   change (never bumps `updatedAt`/re-saves for nothing), and a no-op for a project that isn't the
   one currently open (the Muybridge editor can be mounted for a project that was since switched
   away from mid-save). */
/* clipCount fix (owner plan 2026-11-13): `clipCount` = the REAL timeline clip count — written ONLY from the saved cut
   (`what: 'clips'`). The shot list's save counts SHOTS (`what: 'shots'` → `shotCount`); it used to write its 14 shots
   over the cut's 22 clips. */
export function markProjectHasWork(projectId: string, count: number, what: 'clips' | 'shots' = 'clips'): void {
    if (!projectId || count <= 0) return;
    const { project } = useProjectStore.getState();
    if (!project || project.id !== projectId) return;
    const field = what === 'clips' ? 'clipCount' : 'shotCount';
    if ((project.muybridge?.[field] ?? 0) === count) return;
    const updated: Project = { ...project, muybridge: { clipCount: project.muybridge?.clipCount ?? 0, ...project.muybridge, [field]: count } };
    scheduleSave(updated);
    useProjectStore.setState({ project: updated, isDirty: true });
}

/* MUYB-CLOUD step 2 — the cut + shots travel WITH the project (project_data), not just this
   browser's localStorage. Two independent writers merge into the ONE `project.muybridgeCut`
   field here (never a second save path): ltx-persist.ts's `saveLtxProject` supplies `cut`,
   segment-store's `save` supplies `segments`. Whichever arrives first is kept until the other
   shows up — neither writer clobbers the half it doesn't own. A no-op for a project that isn't
   the one currently open, and when neither half actually changed.
   REVIEW FIX (2026-11-07): `savedAt` is the CUT BLOB'S OWN clock (`(nextCut as Saved).savedAt`),
   never a fresh `Date.now()` taken here — `saveLtxProject` already stamps `savedAt` into the
   local `Saved` blob a few ms BEFORE calling this, so re-stamping here with a second clock made
   the cloud copy look newer than the identical local one on every single open (false "restored
   from the cloud" toast + a duplicate history-ring entry each time). A segments-only patch
   passes the SAME `nextCut` reference (unchanged) as `prev.cut`, so its own `savedAt` carries
   over untouched — the cut's clock only moves when the cut itself changes. */
/** The last `muybridgeCut` THIS tab's editor / shot list wrote (authorship capture: only these are the creator's
 *  edits — a cloud pull or a load that replaces the cut is not). */
let ownMuybridgeCut: unknown = undefined;
export function isOwnMuybridgeWrite(mc: unknown): boolean { return mc !== undefined && mc === ownMuybridgeCut; }

export function syncMuybridgeCut(projectId: string, patch: { cut?: unknown; segments?: import('@/lib/segments').Segment[]; segmentsSavedAt?: number }): void {
    if (!projectId || (patch.cut === undefined && patch.segments === undefined)) return;
    const { project } = useProjectStore.getState();
    if (!project || project.id !== projectId) return;
    const prev = project.muybridgeCut;
    const nextCut = patch.cut !== undefined ? patch.cut : prev?.cut;
    const nextSegments = patch.segments !== undefined ? patch.segments : (prev?.segments ?? []);
    if (nextCut === undefined) return; // nothing worth storing until the cut itself has saved once
    if (prev && prev.cut === nextCut && prev.segments === nextSegments) return; // identical references — no-op
    const cutSavedAt = (nextCut as { savedAt?: number } | null)?.savedAt ?? Date.now();
    // MUYB-CLOUD fix 3: the shots have their OWN clock — only moves when THIS call actually
    // brought a new `segments` half; a cut-only call (patch.segments undefined) carries the
    // previous segmentsSavedAt over untouched, same as nextSegments does for the segments array.
    const nextSegmentsSavedAt = patch.segments !== undefined ? (patch.segmentsSavedAt ?? Date.now()) : (prev?.segmentsSavedAt ?? 0);
    const updated: Project = { ...project, muybridgeCut: { savedAt: cutSavedAt, cut: nextCut, segments: nextSegments, segmentsSavedAt: nextSegmentsSavedAt } };
    ownMuybridgeCut = updated.muybridgeCut;
    scheduleSave(updated);
    useProjectStore.setState({ project: updated, isDirty: true });
}

/* "New Project" reloads the page. The blank project only lived in memory, so after the
   reload the app fell back to an OLDER project with the same name — New seemed to do
   nothing. Remember the unsaved blank (id + name) so a reload brings back the same blank. */
/* A LIST (newest last, max 5): on the reload the Writer's Room page starts its own blank
   while the remembered one is still being looked up — a single slot was overwritten by
   that second blank and the lookup then fell back to an older "Untitled" by name. */
const UNSAVED_KEY = 'storytown-unsaved-new-projects';
type UnsavedRef = { id: string; name: string };
function readUnsaved(): UnsavedRef[] {
    try { const v = JSON.parse(localStorage.getItem(UNSAVED_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writeUnsaved(list: UnsavedRef[]): void {
    try { localStorage.setItem(UNSAVED_KEY, JSON.stringify(list.slice(-5))); } catch { /* blank just won't survive a reload */ }
}
function rememberUnsaved(p: Project): void {
    writeUnsaved([...readUnsaved().filter((r) => r.id !== p.id), { id: p.id, name: p.name }]);
}
function forgetUnsaved(id: string): void {
    writeUnsaved(readUnsaved().filter((r) => r.id !== id));
}
function unsavedBlankFor(id: string): Project | null {
    const ref = readUnsaved().find((r) => r.id === id);
    if (!ref) return null;
    const p = createProject(ref.name || 'Untitled');
    p.id = id;
    return p;
}

function persistProject(project: Project): void {
    if (_unsavedNewProjectIds.has(project.id)) {
        if (!isRealProject(project)) return;          // still blank — nothing to keep yet
        _unsavedNewProjectIds.delete(project.id);     // real now: from here on it saves like any project
        forgetUnsaved(project.id);
    }
    // Fire-and-forget async save — but NEVER silent: a failed save rings the bell.
    xrayStep('projects', 'Project saved', { project: project.id });
    // Owner 2026-11-14: a routine save is NOT a Bell notice — only a failed save rings it.
    getRepository().saveProject(project).catch((e) => {
        console.error('[project-store] Failed to persist:', e);
        screenplayAlarm(
            'Your project could not be saved to this computer.',
            `${e instanceof Error ? e.message : String(e)} — keep this tab open and try Ctrl+S.`,
        );
    });

    // Restore point: create one per hour, keep last 3
    const now = Date.now();
    const lastPoint = _lastRestorePointTime.get(project.id) || 0;
    if (now - lastPoint >= RESTORE_POINT_INTERVAL_MS) {
        _lastRestorePointTime.set(project.id, now);
        createRestorePoint(project).catch((e) => {
            console.error('[project-store] Restore point failed:', e);
            // Loud error: visible notice, never silent
            screenplayAlarm(
                'Restore point could not be saved.',
                `${e instanceof Error ? e.message : String(e)} — your project is saved, but the restore point failed.`,
            );
        });
    }
}

async function createRestorePoint(project: Project): Promise<void> {
    const repo = getRepository();
    const pointId = crypto.randomUUID();
    const point: RestorePoint = {
        id: pointId,
        projectId: project.id,
        projectData: project,
        createdAt: Date.now(),
    };

    await repo.saveRestorePoint(point);

    // Enforce retention: keep only last 3
    const allPoints = await repo.listRestorePoints(project.id);
    if (allPoints.length > MAX_RESTORE_POINTS) {
        // Delete oldest points (list is sorted newest-first)
        for (let i = MAX_RESTORE_POINTS; i < allPoints.length; i++) {
            await repo.deleteRestorePoint(project.id, allPoints[i].id);
        }
    }
}

/* v1.8: flush pending saves when the tab is hidden or closed, so the last
   second of writing is never lost to the save debounce. */
if (typeof window !== 'undefined') {
    const flush = () => {
        if (!_saveTimer) return;
        clearTimeout(_saveTimer);
        _saveTimer = null;
        const p = useProjectStore.getState().project;
        if (p) persistProject(p);
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
}

/** KLOTHO-A2: on every project load, an off-screen person's old floor-plan mark goes off the plan (kept, one Bell
 *  line + Undo — bible-actions parkVoiceOnlyMarks, the same function Coverage runs). Loud on failure.
 *  KR3-10: `onLoad` — a person whose parking the director undid in this project is never parked again by an open. */
function parkOffScreenMarksOnLoad(): Promise<void> {
    return import('@/lib/bible-actions').then((m) => { m.parkVoiceOnlyMarks({ onLoad: true }); }).catch((err) =>
        import('@/stores/error-log-store').then(({ bell }) => bell('Could not take the off-screen people off the floor plan.', 'error', err instanceof Error ? err.message : String(err), 'Coverage')));
}

/** shot-box-tie Part 3: an old project's shots store the letters they show today, on first load (no visible change). */
function stampLettersOnLoad(p: Project): Project {
    const shotRows = stampShotLetters(p.shotRows ?? []);
    return shotRows === p.shotRows ? p : { ...p, shotRows };
}

/** Async load — works with both LocalRepository and IdbRepository */
async function loadProjectAsync(projectId: string): Promise<Project | null> {
    try {
        return await getRepository().loadProject(projectId);
    } catch (e) {
        console.warn('[project-store] Failed to load project:', e);
        return null;
    }
}

/**
 * Remove orphan scenes — scenes with 0 shots whose heading doesn't look like
 * standard Fountain (INT./EXT./SEQUENCE). These are ghost scenes created by
 * older wizard code that used simplified headings.
 */
function purgeOrphanScenes(project: Project): Project {
    const shotsByScene = new Map<string, number>();
    for (const sr of project.shotRows) {
        shotsByScene.set(sr.sceneId, (shotsByScene.get(sr.sceneId) || 0) + 1);
    }
    // ── Dedupe scenes by ID (same disease as shot-ID collisions) ──
    // If a rebuild/recompile path re-adds an existing scene, we get two entries
    // with the same ID, which makes React's keyed rendering unreliable.
    const seenIds = new Set<string>();
    const deduped = project.scenes.filter((s) => {
        if (seenIds.has(s.id)) {
            console.warn(`[project-store] ⚠ Duplicate scene ID ${s.id} ("${s.heading}") — dropping duplicate`);
            return false;
        }
        seenIds.add(s.id);
        return true;
    });
    const cleaned = deduped.filter((s) => {
        if (s.loose) return true;   // a Coverage & Blocking card's scene: named after its place, 0 shots once attached (lost-loose.ts)
        const shotCount = shotsByScene.get(s.id) || 0;
        if (shotCount > 0) return true; // has shots → keep
        // Keep scenes with standard Fountain prefixes
        const h = s.heading.trim().toUpperCase();
        if (h.startsWith('INT.') || h.startsWith('EXT.') || h.startsWith('SEQUENCE')) return true;
        return false; // ghost scene → remove
    });
    const totalRemoved = project.scenes.length - cleaned.length;
    if (totalRemoved > 0) {
        console.log(`[project-store] Purged ${totalRemoved} scene(s) (${project.scenes.length - deduped.length} dupes, ${deduped.length - cleaned.length} orphans)`);
        return restoreLostLooseScenes({ ...project, scenes: cleaned });
    }
    return restoreLostLooseScenes(project);
}

/* ─── Debounced Save ─── */

let _saveTimer: ReturnType<typeof setTimeout> | null = null;
const SAVE_DEBOUNCE_MS = 1000;

function scheduleSave(project: Project): void {
    if (_saveTimer) clearTimeout(_saveTimer);
    _saveTimer = setTimeout(() => {
        // Slice 5: wizard snapshot capture removed.
        // Project flat fields are the SSoT — no more dual-write.
        persistProject(project);
    }, SAVE_DEBOUNCE_MS);
}

/* ─── Store State ─── */

interface ProjectStoreState {
    // ── The Project ──
    project: Project | null;
    isDirty: boolean;
    isSaving: boolean;
    isHydrated: boolean;
    /** Monotonic counter — bumped when a user shot is created, signalling the
     *  ShotListPanel pipeline to re-derive auto-shots for the affected scene. */
    shotDerivationVersion: number;

    // ── Event bus ──
    _listeners: Set<EventListener>;

    // ──────────────────────────────
    //  Project Actions
    // ──────────────────────────────
    
    newProject: (name: string) => void;
    loadProjectById: (projectId: string) => boolean;
    /** Async load — works reliably with IndexedDB repository */
    loadProjectByIdAsync: (projectId: string) => Promise<boolean>;
    saveNow: () => void;
    /** List restore points for a project (newest first) */
    listRestorePoints: (projectId: string) => Promise<RestorePoint[]>;
    /** Load a restore point: first saves current state, then loads the old one */
    loadRestorePoint: (projectId: string, pointId: string) => Promise<boolean>;
    setIsSaving: (saving: boolean) => void;
    setPhase: (phase: PipelinePhase) => void;
    setSequenceMode: (mode: SequenceMode) => void;
    updateProjectMeta: (updates: Partial<Pick<Project, 'name' | 'writtenBy' | 'storyVision' | 'logline' | 'storyWorld' | 'visualStyle' | 'contentType' | 'emotionalArc' | 'storyScale' | 'writerVoice' | 'sourceMode' | 'keywords' | 'antiKeywords' | 'visualTone' | 'platform' | 'mustIncludeFacts' | 'sliders' | 'structureType' | 'riskMode' | 'pacing' | 'messageType' | 'storyboardMomentView' | 'outputAspect' | 'safeLines'>>) => void;
    /** Set the project-wide visual style (camera DNA) */
    setVisualStyle: (style: import('@/lib/imageTypes').VisualStyle) => void;
    /** Set the logline (mirrors into storyContext so deep-extraction reads it). */
    setLogline: (logline: string) => void;

    // ──────────────────────────────
    //  Scene CRUD
    // ──────────────────────────────
    
    addScene: (heading: string) => Scene;
    updateScene: (sceneId: string, updates: Partial<Omit<Scene, 'id' | 'createdAt'>>) => void;
    /**
     * Bump scene revision — call when screenplay content for this scene changes.
     * Automatically flags linked ShotRows as 'needs_review'.
     */
    bumpSceneRevision: (sceneId: string) => void;
    deleteScene: (sceneId: string) => void;
    reorderScenes: (orderedIds: string[]) => void;

    // ──────────────────────────────
    //  ShotRow CRUD
    // ──────────────────────────────
    
    addShotRow: (sceneId: string, action: string, opts?: Partial<ShotRow>) => ShotRow;
    updateShotRow: (shotId: string, updates: Partial<Omit<ShotRow, 'id' | 'sceneId' | 'createdAt'>>) => void;
    setShotStatus: (shotId: string, status: ShotStatus) => void;
    deleteShotRow: (shotId: string, options?: { keepMedia?: boolean }) => void;
    /** Check if a shot row with the given id exists (for undo restore validation). */
    shotRowExists: (shotId: string) => boolean;
    /** Restore a deleted shot row (used by undo). Inserts the row at its original order. */
    restoreShotRow: (shot: ShotRow) => void;
    /** AD step undo (lib/undo/ad-step-undo.ts): put back fields the AD changed. Saves like any edit. */
    restoreProjectFields: (fields: Partial<Project>) => void;
    reorderShotsInScene: (sceneId: string, orderedIds: string[]) => void;
    /** Mark shots as synced after user reviews them */
    markShotsAsSynced: (shotIds: string[], sceneRevision: number) => void;
    /** Stamp generation hash after successful image/video generation */
    stampShotGeneration: (shotId: string) => void;
    /** Stamp voiceover hash after successful TTS generation */
    stampShotVoiceover: (shotId: string, voiceoverText: string) => void;
    /** User explicitly accepts stale state — "Keep This" */
    acceptStaleness: (shotId: string) => void;
    /** Bulk-add suggested shots (from beat extractor) */
    suggestShots: (sceneId: string, shots: Array<{ action: string; shotFraming?: Framing; characterIds?: string[]; sourceLineIds?: string[]; sourceSentenceIndex?: number; beatType?: string; dramaticQuestion?: string; beatLabel?: string; emotion?: string; movement?: string; setupId?: string; setupType?: string; setupSide?: string; beatId?: string }>) => ShotRow[];
    /** Atomically replace all auto-generated shots for a scene (delete old + add new in one mutation) */
    replaceAutoShots: (sceneId: string, newShots: Array<{ action: string; shotFraming?: Framing; characterIds?: string[]; sourceLineIds?: string[]; sourceSentenceIndex?: number; beatType?: string; dramaticQuestion?: string; beatLabel?: string; emotion?: string; movement?: string; setupId?: string; setupType?: string; setupSide?: string; beatId?: string }>) => ShotRow[];
    /** Atomically replace auto-shots for MULTIPLE scenes in one mutation */
    bulkReplaceAutoShots: (replacements: Array<{ sceneId: string; newShots: Array<{ action: string; shotFraming?: Framing; characterIds?: string[]; sourceLineIds?: string[]; sourceSentenceIndex?: number; beatType?: string; dramaticQuestion?: string; beatLabel?: string; emotion?: string; movement?: string; setupId?: string; setupType?: string; setupSide?: string; beatId?: string; scriptSpans?: ShotRow['scriptSpans']; locationId?: string; setting?: string }> }>) => void;
    /** Insert a user-created shot at a specific order position, shifting existing shots' order by +1 */
    insertShotRowAt: (sceneId: string, insertOrder: number, action: string, opts?: Partial<ShotRow>) => ShotRow;

    // ──────────────────────────────
    //  BibleEntity CRUD
    // ──────────────────────────────
    
    addBibleEntity: (type: BibleEntityType, name: string, description?: string, overrides?: Partial<BibleEntity>) => BibleEntity;
    updateBibleEntity: (entityId: string, updates: Partial<Omit<BibleEntity, 'id' | 'type' | 'createdAt'>>) => void;
    deleteBibleEntity: (entityId: string) => void;
    /** Add a zone to a location entity */
    addLocationZone: (entityId: string, zone: Omit<LocationZone, 'id'>) => void;
    updateLocationZone: (entityId: string, zoneId: string, updates: Partial<LocationZone>) => void;
    removeLocationZone: (entityId: string, zoneId: string) => void;
    /** Add an approved alternate look to a character (or prop) entity. */
    addCharacterLook: (entityId: string, look: Omit<CharacterLook, 'id'> & { id?: string }) => void;
    updateCharacterLook: (entityId: string, lookId: string, updates: Partial<CharacterLook>) => void;
    removeCharacterLook: (entityId: string, lookId: string) => void;
    /** Reorder a Bible entity up or down within its type group */
    reorderBibleEntity: (type: BibleEntityType, entityId: string, direction: 'up' | 'down') => void;

    // ──────────────────────────────
    //  Concept CRUD (Slice 6 — generation pipeline SSoT)
    // ──────────────────────────────
    
    /** Bulk-write from generation pipeline — replaces all concepts + validations */
    setConcepts: (concepts: GeneratedConcept[], validations: ValidationResult[]) => void;
    /** Append a single concept (Generate More flow) */
    addConcept: (concept: GeneratedConcept) => void;
    /** Patch fields on a specific concept */
    updateConcept: (conceptId: number, updates: Partial<GeneratedConcept>) => void;
    /** Remove a concept */
    deleteConcept: (conceptId: number) => void;
    /** Select a concept by ID */
    setSelectedConceptId: (id: number | null) => void;
    /** Derived: currently selected concept (convenience selector) */
    selectedConcept: () => GeneratedConcept | null;

    // ──────────────────────────────
    //  Selectors (derived reads)
    // ──────────────────────────────
    
    /** All shots for a given scene, ordered */
    shotsForScene: (sceneId: string) => ShotRow[];
    /** All shots with a specific status */
    shotsByStatus: (status: ShotStatus) => ShotRow[];
    /** All shots flagged for review */
    staleShotsForScene: (sceneId: string) => ShotRow[];
    /** Find entity by ID */
    entityById: (entityId: string) => BibleEntity | undefined;
    /** All entities of a given type */
    entitiesByType: (type: BibleEntityType) => BibleEntity[];
    /** Scene by ID */
    sceneById: (sceneId: string) => Scene | undefined;

    // ──────────────────────────────
    //  Transition Clips (#48/#56)
    // ──────────────────────────────
    
    /** Register a generated transition clip in the canonical registry */
    addTransitionClip: (clip: TransitionClip) => void;
    /** Allocate and return the next monotonic transition serial (T-1, T-2, ...) */
    getNextTransitionSerial: () => number;

    // ──────────────────────────────
    //  Canvas Wiring (#67)
    // ──────────────────────────────
    
    /** Persist Muybridge canvas wiring (edges, extra nodes, positions) into the project.
     *  Replaces localStorage — wiring travels with the project file.
     *  Called by MuybridgeNodeGraph's debounced auto-save effect. */
    updateCanvasWiring: (wiring: CanvasWiring) => void;

    // ──────────────────────────────
    //  Coverage (C2) — thin wrappers over src/lib/coverage/model.ts. Each throws on a bad id.
    // ──────────────────────────────

    /** Build the scene's coverage from its shots (one line per shot) — only if it has none yet. */
    seedSceneCoverage: (sceneId: string) => void;
    /** STEP 1/1b: on OPEN — join old duplicate rows and drop copied name/size/lens. Never creates a shot row
     *  (STEP 1b: opening Coverage makes 0 rows; a line with no shot stays a line). No-op when clean. */
    settleSceneCoverage: (sceneId: string, scriptLineIds?: readonly string[] | null) => void;
    /** STEP 1b: the one-time repair (lib/coverage/reconnect.ts): shots stranded on an old copy of a scene go back
     *  to the live scene; bare shots Coverage made hand their Coverage data to the real shot and go. By id. */
    reconnectShots: (scriptLines: readonly ScreenplayLine[]) => ReconnectReport;
    addCoverageSetup: (sceneId: string, setup: CameraSetup) => void;
    updateCoverageSetup: (sceneId: string, setupId: string, patch: Partial<Omit<CameraSetup, 'id'>>) => void;
    removeCoverageSetup: (sceneId: string, setupId: string, opts?: { withLines?: boolean }) => void;
    addCoverageLine: (sceneId: string, line: CoverageLine) => void;
    updateCoverageLine: (sceneId: string, lineId: string, patch: Partial<Omit<CoverageLine, 'id' | 'sceneId'>>) => void;
    removeCoverageLine: (sceneId: string, lineId: string) => void;
    setCoverageActorPosition: (sceneId: string, actor: CoverageActor) => void;
    /** C4: fill what the scene's floor plan still lacks (room, actor spots, camera spots) in ONE change. */
    blockSceneCoverage: (sceneId: string, characters: SceneCharacter[], staging?: ScriptStaging) => void;
    /** C5 "Cover this scene": seed if needed + add the proposal (room/spots where missing) — ONE change. Never overrides.
     *  `sceneLines` (the scene's script lines): every new row's script link = its line, in that same change. */
    addCoverageProposal: (sceneId: string, proposal: CoverageProposal, characters: SceneCharacter[], staging?: ScriptStaging, sceneLines?: readonly ScreenplayLine[]) => void;
    /** 2026-10-30: each placed margin line obeys Film Rule −1 at its edges and its shot row's script link = the
     *  line (lib/coverage/shot-truth.ts `withLineLinks`) — ONE change, or none when all is in step. */
    syncCoverageLineLinks: (sceneId: string, sceneLines: readonly ScreenplayLine[]) => void;
    /** C7: mark one rule finding "on purpose" (same rule + same set of setups replaces) — ONE change. */
    markCoverageRuleOnPurpose: (sceneId: string, brk: import('@/lib/coverage/model').RuleBreak) => void;
    /** C7: undo an "on purpose" mark by its id — ONE change. */
    clearCoverageRuleOnPurpose: (sceneId: string, breakId: string) => void;
    /** C4b: Interior ↔ Exterior (keeps the plan's size + every spot). */
    setCoveragePlanSetting: (sceneId: string, setting: PlanSetting) => void;
    /** C4b: turn the plan's compass (degrees clockwise, 0 = North up). */
    rotateCoverageCompass: (sceneId: string, northDeg: number) => void;
    /** C4b: plain words for one side / wall, by id (blank clears). */
    describeCoverageSide: (sceneId: string, sideId: string, text: string) => void;
    /** t_8ca711a6: the script line where the scene turns (null clears) — ONE change. Line type checked by the caller. */
    setCoverageSceneTurn: (sceneId: string, lineId: string | null) => void;
    /** C10: a background group's shaded area on this scene's plan (by group id) — ONE change. */
    setCoverageGroupArea: (sceneId: string, groupId: string, points: CoveragePoint[]) => void;
    /** C10: take a group's area off this scene's plan. */
    clearCoverageGroupArea: (sceneId: string, groupId: string) => void;
    /** C10: add / remove a walk-through path (by path id). */
    addCoverageWalkPath: (sceneId: string, path: WalkPath) => void;
    removeCoverageWalkPath: (sceneId: string, pathId: string) => void;
    /** C11: the room's width × depth in metres (walls move, every spot keeps its place) — ONE change. */
    resizeCoverageRoom: (sceneId: string, widthM: number, depthM: number) => void;
    /** Room library: lay one of the ready rooms (size, sides, doors/windows, pieces, starting lights) — ONE change. */
    applyCoverageRoom: (sceneId: string, roomId: string, setRoom?: import('@/lib/coverage').LibraryRoom | null) => void;
    /** C16: the dance — one shot's camera move (START → END + path), a chain, an actor move, the room's lights. ONE change each. */
    setCoverageCameraMove: (sceneId: string, lineId: string, move: CoverageCameraMove) => void;
    /** t_fecded87: save a made background crop (Bin media key) on a shot's first / last frame. */
    setCoverageBackgroundCrop: (sceneId: string, lineId: string, frame: 'start' | 'end', saved: import('@/lib/coverage/model').SavedBackgroundCrop) => void;
    clearCoverageCameraMove: (sceneId: string, lineId: string) => void;
    chainCoverageCameraMove: (sceneId: string, fromLineId: string, toLineId: string) => void;
    /** H-RT-24: take THIS shot's camera link off — its camera goes back to what it was before the link (unchainOp). */
    unchainCoverageCameraMove: (sceneId: string, lineId: string) => void;
    setCoverageActorMove: (sceneId: string, lineId: string, actorId: string, to: CoverageActorSpot | null) => void;
    /** STEP 6: a start spot set by hand for one shot (orange dot); null = back to continuity. */
    setCoverageActorStart: (sceneId: string, lineId: string, actorId: string, at: CoverageActorSpot | null) => void;
    /** shot-agrees-words: in / not in the room in one shot, by hand (dance setActorOffOp). */
    setCoverageActorOff: (sceneId: string, lineId: string, actorId: string, mark: import('@/lib/coverage').OffSetMark | null) => void;
    /** Shot plan Step 4: the scene takes who comes in and goes out from the script, read live (dance followScriptOp). */
    followCoverageScript: (sceneId: string) => void;
    /** previs-1-movements: a person's Action (movement id) in one shot; null = the automatic default. */
    setCoverageActorAction: (sceneId: string, lineId: string, actorId: string, movementId: string | null) => void;
    /** previs-2c-steps: a person's steps in a shot (null = back to derived) + their final spot (lib/set3d/steps). */
    setCoverageActorSteps: (sceneId: string, lineId: string, actorId: string, steps: PersonStep[] | null, lengthS: number, finalSpot: CoverageActorSpot | null) => void;
    /** previs-2c-steps: a shot's middle camera keys. */
    setCoverageCameraKeys: (sceneId: string, lineId: string, keys: CameraKey[], lengthS: number) => void;
    /** STEP 6: one camera move across several shots (cut per shot, linked). */
    moveCoverageAcrossShots: (sceneId: string, lineIds: string[], move: { start: CoverageCameraPose; end: CoverageCameraPose; path: CoveragePathShape; term?: CoverageCameraMove['term']; vertical?: CoverageCameraMove['vertical'] }, scriptLineIds: readonly string[]) => void;
    setCoverageLight: (sceneId: string, light: RoomLight) => void;
    removeCoverageLight: (sceneId: string, lightId: string) => void;
    setCoveragePiece: (sceneId: string, piece: RoomPiece) => void;
    removeCoveragePiece: (sceneId: string, pieceId: string) => void;
    /** Job 17a: replace ONE door / window / arch by id (lib/coverage/opening-edit.ts setOpeningOp; throws in plain words). */
    setCoverageOpening: (sceneId: string, opening: RoomOpening) => void;
    /** C10 (Story Bible): a new background group (pure op in lib/background-cast.ts). Returns its id. */
    createBackgroundGroup: (args: { name: string; headcount: number; look: string }) => string;
    /** C10: add seats to a group (seats it already has are kept as they are). */
    addBackgroundSeats: (groupId: string, seats: BackgroundSeat[]) => void;
    /** C10: feature one seat of a group as a principal (seat stays, marked featured). Returns the character id. */
    promoteFromGroup: (args: { groupId: string; seatId: string; name: string; prop?: string; characterId?: string }) => string;
    /** C10: back to the group — unlink only; the character keeps all its data. */
    demoteToGroup: (characterId: string) => void;
    /** C12: break apart ONE section of a group into person cards (seats that have a card keep it). */
    breakApartGroupSection: (groupId: string, sectionId: string) => void;
    /** C12: one person card's look (plain words). */
    setBackgroundSeatLook: (groupId: string, seatId: string, look: string) => void;
    /** C12: one person card's picture — a SAVED media key (putMediaToBin), never blob:. */
    setBackgroundSeatPicture: (groupId: string, seatId: string, pictureKey: string) => void;

    // ──────────────────────────────
    //  Coverage C9: \"By moment\" Plays pick — RETIRED 2026-11-25 (owner: "it makes no sense"; storyboard-doors-1)
    // ──────────────────────────────

    // ──────────────────────────────
    //  Bin Asset CRUD
    // ──────────────────────────────
    
    /** Add a new asset to the Bin. Idempotent: skips if an asset with the same id already exists. */
    addBinAsset: (asset: BinAsset) => void;
    /** Remove an asset from the Bin by ID. Does NOT delete the blob from media-store (caller's responsibility). */
    removeBinAsset: (id: string) => void;
    /** Patch fields on an existing Bin asset (tags, folder, usedOnTimeline, etc.) */
    updateBinAsset: (id: string, patch: Partial<Omit<BinAsset, 'id' | 'mediaKey' | 'createdAt'>>) => void;
    /** Save media W×H by MediaKey (lib/media-shape.ts) — many in ONE write. */
    setMediaShapes: (entries: Array<[string, [number, number]]>) => void;
    /** Add a folder to the Bin */
    addBinFolder: (folder: BinFolder) => void;
    /** Remove a folder from the Bin. Reparents children (sub-folders + assets) to the folder's parent. */
    removeBinFolder: (id: string) => void;
    /** Rename a bin folder */
    renameBinFolder: (id: string, label: string) => void;
    /** Patch bin folder fields (label, parentId) */
    updateBinFolder: (id: string, patch: Partial<Pick<BinFolder, 'label' | 'parentId'>>) => void;
    /** Move an asset to a folder (or root if undefined). One-home invariant: just re-sets folderId. */
    moveBinAssetToFolder: (assetId: string, folderId: string | undefined) => void;
    /** Get or create an auto-source folder for a given source asset. Returns the folder ID. */
    getOrCreateAutoFolder: (sourceAssetId: string, label: string) => string;

    // ──────────────────────────────
    //  Event Bus
    // ──────────────────────────────
    
    subscribe: (listener: EventListener) => () => void;
}

/* ═══════════════════════════════════════════════════════════════ */

export const useProjectStore = create<ProjectStoreState>()((set, get) => ({
    project: null,
    isDirty: false,
    isSaving: false,
    isHydrated: false,
    shotDerivationVersion: 0,
    _listeners: new Set(),

    // ── Helper: emit event ──
    // (not exposed as action — called internally)

    // ──────────────────────────────
    //  Project Actions
    // ──────────────────────────────

    newProject: (name) => {
        const project = createProject(name);
        _unsavedNewProjectIds.add(project.id);
        rememberUnsaved(project);
        persistProject(project);   // no-op while blank; a named project (e.g. a script import) is real at once
        try { localStorage.setItem('storytown-active-project-id', project.id); } catch { /* quota */ }
        set({ project, isDirty: false, isHydrated: true });
        _emit(get()._listeners, { type: 'project_loaded', projectId: project.id });
    },

    loadProjectById: (projectId) => {
        // Sync attempt — may fail with IDB repo (returns false, use loadProjectByIdAsync)
        let result: Project | null = null;
        let resolved = false;
        getRepository().loadProject(projectId).then((p) => {
            result = p;
            resolved = true;
        });
        if (!resolved || !result) {
            // IDB didn't resolve sync — kick off async load
            loadProjectAsync(projectId).then((proj) => {
                if (proj) {
                    const cleaned = purgeOrphanScenes(proj);
                    const withDefaults = ensureFormDefaults(cleaned);
                    const migrated = stampLettersOnLoad(migrateSet3dAssets(migrateOneBible(migrateFormToFlat(withDefaults))));
                    try { localStorage.setItem('storytown-active-project-id', migrated.id); } catch { /* quota */ }
                    set({ project: migrated, isDirty: false, isHydrated: true });
                    _emit(get()._listeners, { type: 'project_loaded', projectId: migrated.id });
                    void parkOffScreenMarksOnLoad();
                }
            });
            return false;
        }
        const loaded = purgeOrphanScenes(result as Project);
        const v3 = ensureFormDefaults(loaded);
        const migrated = stampLettersOnLoad(migrateSet3dAssets(migrateOneBible(migrateFormToFlat(v3))));
        try { localStorage.setItem('storytown-active-project-id', migrated.id); } catch { /* quota */ }
        set({ project: migrated, isDirty: false, isHydrated: true });
        _emit(get()._listeners, { type: 'project_loaded', projectId: migrated.id });
        void parkOffScreenMarksOnLoad();
        return true;
    },

    loadProjectByIdAsync: async (projectId) => {
        const raw = await loadProjectAsync(projectId);
        if (!raw) {
            // The remembered project is a blank "New Project" that was never saved (nothing in it
            // yet) — bring the same blank back instead of falling back to an older project.
            const blank = unsavedBlankFor(projectId);
            if (!blank) return false;
            _unsavedNewProjectIds.add(blank.id);
            set({ project: blank, isDirty: false, isHydrated: true });
            _emit(get()._listeners, { type: 'project_loaded', projectId: blank.id });
            return true;
        }
        const cleaned = purgeOrphanScenes(raw);
        const v3 = ensureFormDefaults(cleaned);
        const project = stampLettersOnLoad(migrateSet3dAssets(migrateOneBible(migrateFormToFlat(v3))));
        try { localStorage.setItem('storytown-active-project-id', project.id); } catch { /* quota */ }
        set({ project, isDirty: false, isHydrated: true });
        _emit(get()._listeners, { type: 'project_loaded', projectId: project.id });
        await parkOffScreenMarksOnLoad();
        // Owner 2026-11-14: opening a project is NOT a Bell notice (routine).

        // ponytail: the ID-STABILITY / LOAD-ORDER console traces lived here. They were
        // diagnostics for the slot-shift reorder bug and fired on every project load.
        // Deleted, not gated — if reorder drifts again, add the trace back for that hunt.

        // ── TRIGGER 3: Rehydrate Bible entity images + resolve shot refs ──
        // Runs async so initial render isn't blocked.
        (async () => {
            try {
                const p = get().project;
                if (!p) return;

                // ── TRIGGER 0: Seed screenplay:project-<pid> from concept.screenplayDoc ──
                // When switching projects, the Write tab reads localStorage key
                // screenplay:project-<projectId>. If that key doesn't exist (e.g. user
                // imported a screenplay days ago under a different project id), seed it
                // from the project record's concept.screenplayDoc. Never overwrite an
                // existing key — only seed when missing.
                const selectedConcept = p.concepts?.find((c) => c.id === p.selectedConceptId);
                if (selectedConcept?.screenplayDoc) {
                    const { scopedKey } = await import('@/lib/user-storage');
                    const screenplayKey = scopedKey(`screenplay:project-${p.id}`);
                    const existing = localStorage.getItem(screenplayKey);
                    if (!existing) {
                        // Build a ScreenplayDocument from the ScreenplayRecord
                        const doc = {
                            version: 1,
                            conceptId: selectedConcept.id,
                            title: selectedConcept.title || p.name,
                            lines: selectedConcept.screenplayDoc.lines,
                            lastModifiedAt: selectedConcept.screenplayDoc.updatedAt || Date.now(),
                            hasUserEdits: true,
                            source: selectedConcept.screenplayDoc.source as 'wizard' | 'manual' | 'imported',
                        };
                        localStorage.setItem(screenplayKey, JSON.stringify(doc));
                        console.log(`[project-store] Seeded screenplay:project-${p.id} from concept.screenplayDoc`);
                    }
                }

                // ── STEP A: Migrate old projects with empty bibleEntities ──
                // Old projects stored entities only in bible-store (deprecated).
                // Extract from the saved screenplay in localStorage to populate project-store.
                if (!p.bibleEntities.some((e) => e.type !== 'lora') && p.scenes.length > 0) {
                    console.log('[project-store] Migration: bibleEntities empty, attempting extraction from screenplay...');
                    try {
                        const { extractEntities } = await import('@/lib/entity-extractor');
                        const { scopedKey } = await import('@/lib/user-storage');
                        // Try to find the screenplay in localStorage
                        const conceptId = (p.selectedConceptId as number) ?? 0;
                        const screenplayKey = scopedKey(`screenplay:concept-${conceptId}`);
                        const rawDoc = localStorage.getItem(screenplayKey);
                        if (rawDoc) {
                            const doc = JSON.parse(rawDoc);
                            if (doc?.lines?.length > 0) {
                                const extracted = extractEntities(doc.lines);
                                const bibleActions = await import('@/lib/bible-actions');
                                const { entityAutoId } = await import('@/lib/entity-name-key');
                                const GHOST_NAMES = new Set(['he','she','they','it','him','her','them','the man','the woman','man','woman','boy','girl','narrator','voice','v.o.']);
                                
                                // Add characters
                                for (const c of extracted.characters) {
                                    if (GHOST_NAMES.has(c.name.toLowerCase().trim())) continue;
                                    bibleActions.addCharacter({
                                        id: entityAutoId('character', c.name),
                                        name: c.normalizedName,
                                        role: c.isProtagonist ? 'principal' : 'supporting',
                                        appearance: { raceOrSpecies: '', gender: 'Unspecified', hair: '', clothing: '', age: '', distinguishing: '' },
                                        personality: '', firstAppearanceShotId: '', shotIds: [],
                                    });
                                }
                                // Add locations
                                for (const l of extracted.locations) {
                                    bibleActions.addLocation({
                                        id: entityAutoId('location', l.normalizedName),
                                        name: l.normalizedName, environment: l.environment,
                                        timeOfDay: l.timeOfDay.toLowerCase(), keyFeatures: [], angles: [], shotIds: [],
                                    });
                                }
                                // Add props
                                for (const prop of extracted.props) {
                                    bibleActions.addObject({
                                        id: entityAutoId('object', prop.name),
                                        name: prop.name, description: '', significance: '', visualDetails: '', shotIds: [],
                                    });
                                }
                                const migrated = get().project?.bibleEntities.length ?? 0;
                                console.log(`[project-store] Migration: extracted ${migrated} entities from screenplay`);
                            }
                        }
                    } catch (migErr) {
                        console.warn('[project-store] Migration: screenplay extraction failed (non-fatal):', migErr);
                    }
                }

                // ── STEP B: Rehydrate Bible entity images from media-store ──
                // Always run this — even if we just migrated, entities may have
                // persisted images in IndexedDB from a previous session.
                const afterMigration = get().project;
                if (afterMigration && afterMigration.bibleEntities.length > 0) {
                    try {
                        const { getMedia } = await import('@/lib/media-store');
                        const { getCachedMediaUrl, setCachedMediaUrl } = await import('@/lib/media-url-cache');
                        const { MediaKey } = await import('@/lib/schema');
                        let restored = 0;
                        
                        for (const entity of afterMigration.bibleEntities) {
                            // Skip if already has a valid non-blob URL
                            if (entity.imageUrl && !entity.imageUrl.startsWith('blob:')) continue;
                            // ponytail: a blob: URL never survives the page load that made it, so a
                            // stored one is always stale here — re-resolve from the media key. The old
                            // HEAD probe couldn't tell us otherwise (blob: URLs don't answer HEAD, so it
                            // errored on every entity) and just fell through to this same path anyway.
                            
                            // #70: honor the entity's stored key first (generation writes a
                            // VERSIONED key to media.imageRef); base key kept as legacy fallback.
                            const mediaKey = entity.media?.imageRef || MediaKey.bibleImage(afterMigration.id, entity.id);
                            // Check URL cache first
                            const cached = getCachedMediaUrl(mediaKey);
                            if (cached) {
                                entity.imageUrl = cached;
                                restored++;
                                continue;
                            }
                            // Load from IndexedDB
                            try {
                                const blob = await getMedia(mediaKey);
                                if (blob) {
                                    const url = URL.createObjectURL(blob);
                                    setCachedMediaUrl(mediaKey, url);
                                    entity.imageUrl = url;
                                    restored++;
                                }
                            } catch { /* non-critical */ }
                        }
                        
                        if (restored > 0) {
                            console.log(`[project-store] Rehydrated ${restored} Bible entity images from media-store`);
                            // Write restored URLs back to the store so UI sees them immediately
                            _hydrate(set, get, (proj) => {
                                for (const entity of afterMigration.bibleEntities) {
                                    const target = proj.bibleEntities.find(e => e.id === entity.id);
                                    if (target && entity.imageUrl) {
                                        target.imageUrl = entity.imageUrl;
                                    }
                                }
                            });
                        }
                    } catch (err) {
                        console.warn('[project-store] Non-fatal: bible image rehydration failed:', err);
                    }
                }

                // ── STEP C: Resolve shot refs (character/location images onto ShotRows) ──
                const final = get().project;
                if (final && final.shotRows.length > 0 && final.bibleEntities.length > 0) {
                    const { resolveAllShotRefs } = await import('@/lib/shot-ref-resolver');
                    const refMap = await resolveAllShotRefs(final.shotRows, final.bibleEntities, final.id);
                    if (refMap.size > 0) {
                        _hydrate(set, get, (proj) => {
                            for (const sr of proj.shotRows) {
                                const refs = refMap.get(sr.id);
                                if (refs) sr.resolvedRefs = refs;
                            }
                        });
                    }
                }

                // ── STEP D: Orphan-media safety net ──
                // Re-link blobs that exist in media-store but lost their Bin index
                // entry (e.g. an edit result whose index write didn't persist). Runs
                // on every load and is idempotent. Without this, a detached edit blob
                // is invisible forever — exactly how the jacket/coins edits vanished.
                const forBin = get().project;
                if (forBin) {
                    try {
                        const { reindexOrphanMedia } = await import('@/lib/bin-store');
                        const recovered = await reindexOrphanMedia(forBin);
                        if (recovered.length > 0) {
                            // A real repair, so it is saved — but with the project's OWN timestamp, so an old copy
                            // never outranks newer work in the cloud.
                            _hydrate(set, get, (proj) => {
                                if (!proj.binAssets) proj.binAssets = [];
                                const have = new Set(proj.binAssets.map(a => a.mediaKey));
                                for (const a of recovered) if (!have.has(a.mediaKey)) proj.binAssets.push(a);
                            });
                            const repaired = get().project;
                            if (repaired) persistProject(repaired);
                            console.log(`[project-store] Orphan safety-net: re-linked ${recovered.length} media blob(s) into the Bin`);
                        }
                    } catch (err) {
                        console.warn('[project-store] Non-fatal: orphan media re-index failed:', err);
                    }
                }
            } catch (err) {
                console.warn('[project-store] Non-fatal: post-load pipeline failed:', err);
            }
        })();

        return true;
    },

    saveNow: () => {
        const { project } = get();
        if (!project) return;
        if (_saveTimer) clearTimeout(_saveTimer);

        // wizard-store snapshot capture removed (Slice 6 — wizard-store decommissioned).
        // Project flat fields (concepts, selectedConceptId, etc.) are the SSoT.

        set({ isSaving: true });
        persistProject(project);
        set({ isDirty: false, isSaving: false });
        _emit(get()._listeners, { type: 'project_saved', projectId: project.id });
    },

    listRestorePoints: async (projectId) => {
        try {
            const repo = getRepository();
            return await repo.listRestorePoints(projectId);
        } catch (e) {
            console.error('[project-store] Failed to list restore points:', e);
            screenplayAlarm(
                'Could not load restore points.',
                `${e instanceof Error ? e.message : String(e)} — restore points may not be available.`,
            );
            return [];
        }
    },

    loadRestorePoint: async (projectId, pointId) => {
        try {
            const repo = getRepository();
            const { project } = get();

            // FIRST: save current state as a restore point (so going back never loses anything)
            if (project) {
                const now = Date.now();
                // Force create a restore point regardless of the hourly interval
                const point: RestorePoint = {
                    id: crypto.randomUUID(),
                    projectId: project.id,
                    projectData: project,
                    createdAt: now,
                };
                await repo.saveRestorePoint(point);
                _lastRestorePointTime.set(project.id, now);
            }

            // SECOND: load the old restore point
            const point = await repo.loadRestorePoint(projectId, pointId);
            if (!point) {
                const msg = `Restore point ${pointId.slice(0, 8)}… not found.`;
                console.warn('[project-store]', msg);
                useToastStore.getState().showToast(msg, 'error');
                return false;
            }

            // Load the project data from the restore point
            const restoredProject = point.projectData;
            _unsavedNewProjectIds.delete(restoredProject.id); // It's a saved state
            persistProject(restoredProject);
            set({ project: restoredProject, isDirty: false, isHydrated: true });
            _emit(get()._listeners, { type: 'project_loaded', projectId: restoredProject.id });
            return true;
        } catch (e) {
            console.error('[project-store] Failed to load restore point:', e);
            screenplayAlarm(
                'Could not load restore point.',
                `${e instanceof Error ? e.message : String(e)} — please try again.`,
            );
            return false;
        }
    },

    setIsSaving: (saving) => set({ isSaving: saving }),

    setPhase: (phase) => {
        _mutate(set, get, (p) => {
            p.currentPhase = phase;
            // Stamp when first entering Finish — never re-stamp
            if (phase === 'produce' && !p.finishStartedAt) {
                p.finishStartedAt = Date.now();
            }
        });
    },

    setSequenceMode: (mode) => {
        _mutate(set, get, (p) => { p.sequenceMode = mode; });
    },

    updateProjectMeta: (updates) => {
        _mutate(set, get, (p) => { Object.assign(p, updates); });
    },

    setVisualStyle: (style) => {
        _mutate(set, get, (p) => { p.visualStyle = style; });
    },

    setLogline: (logline) => {
        _mutate(set, get, (p) => {
            p.logline = logline;
            // Mirror into storyContext so Pass-2 deep-extraction reads it.
            p.storyContext = { ...(p.storyContext ?? {}), logline };
        });
    },

    // ──────────────────────────────
    //  Scene CRUD
    // ──────────────────────────────

    addScene: (heading) => {
        const { project } = get();
        const scene = createScene(heading, project?.scenes.length ?? 0);
        _mutate(set, get, (p) => { p.scenes.push(scene); });
        _emit(get()._listeners, { type: 'scene_added', sceneId: scene.id });
        return scene;
    },

    updateScene: (sceneId, updates) => {
        _mutate(set, get, (p) => {
            const scene = p.scenes.find((s) => s.id === sceneId);
            if (scene) {
                Object.assign(scene, updates, { updatedAt: Date.now() });
            }
        });
        _emit(get()._listeners, { type: 'scene_updated', sceneId });
    },

    bumpSceneRevision: (sceneId) => {
        const flaggedShotIds: string[] = [];
        _mutate(set, get, (p) => {
            const scene = p.scenes.find((s) => s.id === sceneId);
            if (!scene) return;
            
            scene.revision += 1;
            scene.updatedAt = Date.now();

            // Flag linked ShotRows as needs_review
            for (const shot of p.shotRows) {
                if (shot.sceneId === sceneId && shot.screenplaySyncStatus !== 'detached') {
                    shot.screenplaySyncStatus = 'needs_review';
                    shot.updatedAt = Date.now();
                    flaggedShotIds.push(shot.id);
                }
            }
        });
        _emit(get()._listeners, { type: 'scene_updated', sceneId });
        if (flaggedShotIds.length > 0) {
            _emit(get()._listeners, { type: 'shots_flagged_for_review', sceneId, shotIds: flaggedShotIds });
        }
    },

    deleteScene: (sceneId) => {
        _mutate(set, get, (p) => {
            p.scenes = p.scenes.filter((s) => s.id !== sceneId);
            // Also remove shots belonging to this scene
            p.shotRows = p.shotRows.filter((sr) => sr.sceneId !== sceneId);
            // Reorder remaining scenes
            p.scenes.forEach((s, i) => { s.order = i; });
        });
        _emit(get()._listeners, { type: 'scene_deleted', sceneId });
    },

    reorderScenes: (orderedIds) => {
        _mutate(set, get, (p) => {
            const map = new Map(p.scenes.map((s) => [s.id, s]));
            p.scenes = orderedIds
                .map((id) => map.get(id))
                .filter(Boolean) as Scene[];
            p.scenes.forEach((s, i) => { s.order = i; });
        });
    },

    // ──────────────────────────────
    //  ShotRow CRUD
    // ──────────────────────────────

    addShotRow: (sceneId, action, opts) => {
        const { project } = get();
        const scene = project?.scenes.find((s) => s.id === sceneId);
        const existingCount = project?.shotRows.filter((sr) => sr.sceneId === sceneId).length ?? 0;
        
        const shot = createShotRow(sceneId, existingCount, action, {
            basedOnSceneRevision: scene?.revision ?? 1,
            ...opts,
        });
        _mutate(set, get, (p) => { p.shotRows.push(shot); });
        _emit(get()._listeners, { type: 'shot_added', shotId: shot.id, sceneId });
        return shot;
    },

    insertShotRowAt: (sceneId, insertOrder, action, opts) => {
        const { project } = get();
        const scene = project?.scenes.find((s) => s.id === sceneId);
        
        const shot = createShotRow(sceneId, insertOrder, action, {
            basedOnSceneRevision: scene?.revision ?? 1,
            ...opts,
        });
        
        _mutate(set, get, (p) => {
            // Shift existing shots in this scene whose order >= insertOrder by +1
            for (const sr of p.shotRows) {
                if (sr.sceneId === sceneId && sr.order >= insertOrder) {
                    sr.order += 1;
                }
            }
            p.shotRows.push(shot);
        });
        _emit(get()._listeners, { type: 'shot_added', shotId: shot.id, sceneId });
        // Bump derivation version so ShotListPanel re-derives (mask the newly claimed sentence)
        set({ shotDerivationVersion: get().shotDerivationVersion + 1 });
        return shot;
    },

    /**
     * Update a ShotRow by ID.
     *
     * Merge contract:
     *   - Top-level fields: REPLACE (last write wins).
     *   - `media` (ShotMedia): SHALLOW MERGE — passing `media: { imageRef }`
     *     preserves existing `videoRef`, `audioRef`, etc.
     *   - `meta` (Record): SHALLOW MERGE — each plugin key is independent.
     *   - Arrays inside nested objects (e.g. `media.imageVersions`): REPLACE.
     *     Caller is responsible for spreading if appending.
     *
     * Phase 3-pre: scoped to `media` and `meta`. `grammarLock` uses replace
     * semantics (single writer, low race risk). Revisit if a bug appears.
     */
    updateShotRow: (shotId, updates) => {
        _mutate(set, get, (p) => {
            const shot = p.shotRows.find((sr) => sr.id === shotId);
            if (shot) {
                // Deep-merge: media and meta get shallow-merged, everything else replaces
                const { media, meta, ...topLevel } = updates;

                // Top-level fields: replace
                if ('order' in topLevel) {
                    console.trace(`[ORDER-WRITE] updateShotRow: ${shotId.slice(-6)} order ${shot.order} → ${topLevel.order}`);
                }
                Object.assign(shot, topLevel, { updatedAt: Date.now() });

                // media: shallow merge (preserves sibling refs)
                if (media !== undefined) {
                    shot.media = shot.media
                        ? { ...shot.media, ...media }
                        : { ...media };
                }

                // meta: shallow merge (preserves sibling plugin keys)
                if (meta !== undefined) {
                    shot.meta = shot.meta
                        ? { ...shot.meta, ...meta }
                        : { ...meta };
                }

                // ── TRIGGER 2: Re-resolve refs when entity bindings change ──
                if ((updates.characterIds || updates.locationId !== undefined || updates.propIds) && p.id) {
                    shot.resolvedRefs = resolveShotRefs(shot, p.bibleEntities, p.id);
                }
            }
        });
        _emit(get()._listeners, { type: 'shot_updated', shotId });
    },

    setShotStatus: (shotId, status) => {
        let prevStatus: ShotStatus = 'draft';
        _mutate(set, get, (p) => {
            const shot = p.shotRows.find((sr) => sr.id === shotId);
            if (shot) {
                prevStatus = shot.status;
                shot.status = status;
                shot.updatedAt = Date.now();
            }
        });
        _emit(get()._listeners, { type: 'shot_status_changed', shotId, from: prevStatus, to: status });
    },

    restoreProjectFields: (fields) => {
        _mutate(set, get, (p) => { Object.assign(p, fields); });
    },

    deleteShotRow: (shotId, options?: { keepMedia?: boolean }) => {
        const { project } = get();
        const shot = project?.shotRows.find((sr) => sr.id === shotId);
        
        // ── Media deletion lifecycle ──
        if (shot?.media && !options?.keepMedia) {
            // An AD step HOLDS the media (so Ctrl+Z can bring the picture back too); else delete now.
            const keys = [shot.media.imageRef, shot.media.videoRef].filter((k): k is string => !!k && !holdMediaForADStep(k));
            if (keys.length) import('@/lib/media-store').then(({ deleteMedia }) => {
                for (const k of keys) deleteMedia(k);
            }).catch((e) => console.error('[project-store] shot media delete failed', e));
        }
        
        _mutate(set, get, (p) => {
            const s = p.shotRows.find((sr) => sr.id === shotId);
            if (!s) return;
            const sceneId = s.sceneId;
            const deletedOrder = s.order;
            p.shotRows = p.shotRows.filter((sr) => sr.id !== shotId);
            // Shift order -1 for shots in the same scene with order > deleted shot's order
            p.shotRows
                .filter((sr) => sr.sceneId === sceneId && sr.order > deletedOrder)
                .forEach((sr) => { sr.order -= 1; });
        });
        _emit(get()._listeners, { type: 'shot_deleted', shotId });
    },

    shotRowExists: (shotId) => {
        const { project } = get();
        return !!project?.shotRows.some((sr) => sr.id === shotId);
    },

    restoreShotRow: (shot) => {
        _mutate(set, get, (p) => {
            // Check if id already exists (should not happen if caller checked shotRowExists)
            if (p.shotRows.some((sr) => sr.id === shot.id)) {
                console.warn('[project-store] restoreShotRow refused — id exists', shot.id);
                return;
            }
            // Shift order +1 for shots in the same scene with order >= the restored shot's order
            p.shotRows
                .filter((sr) => sr.sceneId === shot.sceneId && sr.order >= shot.order)
                .forEach((sr) => { sr.order += 1; });
            // Insert the shot row with its original order
            p.shotRows.push(shot);
        });
        _emit(get()._listeners, { type: 'shot_added', shotId: shot.id, sceneId: shot.sceneId });
    },

    reorderShotsInScene: (sceneId, orderedIds) => {
        _mutate(set, get, (p) => {
            const orderMap = new Map(orderedIds.map((id, i) => [id, i]));
            for (const sr of p.shotRows) {
                if (sr.sceneId === sceneId && orderMap.has(sr.id)) {
                    sr.order = orderMap.get(sr.id)!;
                }
            }
        });
        // ── DEFINITIVE TRACE: survive page reloads ──
        const counter = parseInt(localStorage.getItem('_reorder_count') || '0', 10) + 1;
        localStorage.setItem('_reorder_count', String(counter));
        const scene1Summary = get().project?.shotRows
            .filter(r => r.sceneId === sceneId)
            .sort((a, b) => a.order - b.order)
            .slice(0, 6)
            .map(r => `${r.id.slice(-6)}:${r.order}:"${r.action.slice(0, 20)}"`)
            .join(' | ') || '';
        console.log(`%c[REORDER-SAVE #${counter}] ${scene1Summary}`, 'color: orange; font-weight: bold; font-size: 14px');
        // Force-save NOW — don't rely on debounce (user might navigate away before 1s)
        const proj = get().project;
        if (proj) {
            persistProject(proj);
            // ── VERIFICATION: read back from IDB to confirm save landed ──
            setTimeout(async () => {
                try {
                    const readBack = await getRepository().loadProject(proj.id);
                    if (readBack) {
                        const rbScene1 = readBack.shotRows
                            .filter((r: any) => r.sceneId === sceneId)
                            .sort((a: any, b: any) => a.order - b.order)
                            .slice(0, 6)
                            .map((r: any) => `${r.id.slice(-6)}:${r.order}:"${r.action.slice(0, 20)}"`)
                            .join(' | ');
                        console.log(`%c[REORDER-VERIFY] IDB read-back: ${rbScene1}`, 'color: lime; font-weight: bold; font-size: 14px');
                    } else {
                        console.error('[REORDER-VERIFY] IDB returned null!');
                    }
                } catch (e) {
                    console.error('[REORDER-VERIFY] IDB read-back failed:', e);
                }
            }, 500);
        }
    },

    markShotsAsSynced: (shotIds, sceneRevision) => {
        _mutate(set, get, (p) => {
            for (const sr of p.shotRows) {
                if (shotIds.includes(sr.id)) {
                    sr.screenplaySyncStatus = 'synced';
                    sr.basedOnSceneRevision = sceneRevision;
                    sr.updatedAt = Date.now();
                }
            }
        });
    },

    stampShotGeneration: (shotId) => {
        const { project } = get();
        if (!project) return;
        const shot = project.shotRows.find(sr => sr.id === shotId);
        if (!shot) return;
        // Lazy import to avoid circular dependency
        import('@/lib/drift').then(({ stampGeneration }) => {
            const stamp = stampGeneration(shot, project.bibleEntities);
            _mutate(set, get, (p) => {
                const s = p.shotRows.find(sr => sr.id === shotId);
                if (s) {
                    s.generationHash = stamp.generationHash;
                    s.updatedAt = Date.now();
                }
            });
        });
    },

    stampShotVoiceover: (shotId, voiceoverText) => {
        import('@/lib/drift').then(({ stampVoiceover }) => {
            const stamp = stampVoiceover(voiceoverText);
            _mutate(set, get, (p) => {
                const s = p.shotRows.find(sr => sr.id === shotId);
                if (s) {
                    s.voiceoverHash = stamp.voiceoverHash;
                    s.updatedAt = Date.now();
                }
            });
        });
    },

    acceptStaleness: (shotId) => {
        const { project } = get();
        if (!project) return;
        const shot = project.shotRows.find(sr => sr.id === shotId);
        if (!shot) return;
        // Re-stamp with current inputs = "I accept this as matching my intention now"
        import('@/lib/drift').then(({ stampGeneration, stampVoiceover }) => {
            const genStamp = stampGeneration(shot, project.bibleEntities);
            const voText = shot.voiceover || shot.scriptText || '';
            const voStamp = voText.trim() ? stampVoiceover(voText) : {};
            _mutate(set, get, (p) => {
                const s = p.shotRows.find(sr => sr.id === shotId);
                if (s) {
                    s.generationHash = genStamp.generationHash;
                    if ('voiceoverHash' in voStamp) s.voiceoverHash = voStamp.voiceoverHash;
                    s.screenplaySyncStatus = 'synced';
                    s.updatedAt = Date.now();
                }
            });
        });
    },

    suggestShots: (sceneId, shots) => {
        const { project } = get();
        const scene = project?.scenes.find((s) => s.id === sceneId);
        const existingCount = project?.shotRows.filter((sr) => sr.sceneId === sceneId).length ?? 0;
        
        // CONTAINER INVARIANT: suggestShots is append-only.
        // If this scene already has rows, callers should use replaceAutoShots (reconcile).
        if (existingCount > 0) {
            console.warn(`[project-store] suggestShots called on scene ${sceneId} that already has ${existingCount} rows — use replaceAutoShots to reconcile`);
        }
        
        const newRows: ShotRow[] = shots.map((s, i) =>
            createShotRow(sceneId, existingCount + i, s.action, {
                shotFraming: s.shotFraming || 'MCU',
                characterIds: s.characterIds || [],
                sourceLineIds: s.sourceLineIds,
                sourceSentenceIndex: s.sourceSentenceIndex,
                source: 'auto',
                status: 'suggested',
                basedOnSceneRevision: scene?.revision ?? 1,
                beatType: s.beatType,
                dramaticQuestion: s.dramaticQuestion,
                beatLabel: s.beatLabel,
                emotion: s.emotion,
                movement: s.movement as ShotRow['movement'],
                setupId: s.setupId,
                setupType: s.setupType as ShotRow['setupType'],
                setupSide: s.setupSide as ShotRow['setupSide'],
                beatId: s.beatId,
            }),
        );
        
        _mutate(set, get, (p) => { p.shotRows.push(...newRows); });
        for (const row of newRows) {
            _emit(get()._listeners, { type: 'shot_added', shotId: row.id, sceneId });
        }
        return newRows;
    },

    replaceAutoShots: (sceneId, newShots) => {
        const { project } = get();
        const scene = project?.scenes.find((s) => s.id === sceneId);
        
        // ── CONTAINER INVARIANT: reconcile by provenance, never recreate ──
        // Match existing rows to incoming shots by ACTION TEXT (the stable
        // content fingerprint derived from the same screenplay lines).
        // sourceLineIds UUIDs change across recompilations, but the action
        // text derived from them is deterministic for the same screenplay.
        // Position-in-scene is the tiebreaker when multiple rows share text.
        //
        // Preserves: id, media, imageHistory, activeImageVersion.
        
        const existing = (project?.shotRows ?? [])
            .filter((sr) => sr.sceneId === sceneId && sr.source === 'auto')
            .sort((a, b) => a.order - b.order);
        
        if (existing.length === 0) {
            // No existing rows — pure append (delegate to createShotRow)
            const newRows = newShots.map((s, i) =>
                createShotRow(sceneId, i, s.action, {
                    shotFraming: s.shotFraming || 'MCU',
                    characterIds: s.characterIds || [],
                    sourceLineIds: s.sourceLineIds,
                    sourceSentenceIndex: s.sourceSentenceIndex,
                    source: 'auto',
                    status: 'suggested',
                    basedOnSceneRevision: scene?.revision ?? 1,
                    beatType: s.beatType,
                    dramaticQuestion: s.dramaticQuestion,
                    beatLabel: s.beatLabel,
                    emotion: s.emotion,
                    movement: s.movement as ShotRow['movement'],
                    setupId: s.setupId,
                    setupType: s.setupType as ShotRow['setupType'],
                    setupSide: s.setupSide as ShotRow['setupSide'],
                    beatId: s.beatId,
                }),
            );
            _mutate(set, get, (p) => { p.shotRows.push(...newRows); });
            return newRows;
        }
        
        // ── Provenance matching: action text → existing row ──
        // Normalize action text for comparison (trim + lowercase).
        const normalizeAction = (text: string) => text.trim().toLowerCase();
        
        // Build a pool of unmatched existing rows (keyed by normalized action)
        const unmatchedPool = new Map<string, ShotRow[]>();
        for (const row of existing) {
            const key = normalizeAction(row.action);
            if (!unmatchedPool.has(key)) unmatchedPool.set(key, []);
            unmatchedPool.get(key)!.push(row);
        }
        
        // Match each incoming shot to an existing row by provenance
        const matchedExistingIds = new Set<string>();
        const reconciliationPlan: Array<{ existingRow: ShotRow | null; newShot: typeof newShots[0]; newOrder: number }> = [];
        
        for (let i = 0; i < newShots.length; i++) {
            const s = newShots[i];
            const key = normalizeAction(s.action);
            const candidates = unmatchedPool.get(key);
            
            if (candidates && candidates.length > 0) {
                // Provenance match — take first unmatched with same content
                const matched = candidates.shift()!;
                if (candidates.length === 0) unmatchedPool.delete(key);
                matchedExistingIds.add(matched.id);
                reconciliationPlan.push({ existingRow: matched, newShot: s, newOrder: i });
            } else {
                // No provenance match — genuinely new shot
                reconciliationPlan.push({ existingRow: null, newShot: s, newOrder: i });
            }
        }
        
        // Position fallback: for unmatched incoming shots, try to grab
        // an unmatched existing row at the same position (tiebreaker)
        const stillUnmatched = existing.filter(r => !matchedExistingIds.has(r.id));
        for (const plan of reconciliationPlan) {
            if (plan.existingRow === null && stillUnmatched.length > 0) {
                // Find an unmatched row at the same order position
                const posMatch = stillUnmatched.findIndex(r => r.order === plan.newOrder);
                if (posMatch >= 0) {
                    plan.existingRow = stillUnmatched.splice(posMatch, 1)[0];
                    matchedExistingIds.add(plan.existingRow.id);
                }
            }
        }
        
        // Build results
        const brandNewRows: ShotRow[] = [];
        for (const plan of reconciliationPlan) {
            if (plan.existingRow === null) {
                brandNewRows.push(
                    createShotRow(sceneId, plan.newOrder, plan.newShot.action, {
                        shotFraming: plan.newShot.shotFraming || 'MCU',
                        characterIds: plan.newShot.characterIds || [],
                        sourceLineIds: plan.newShot.sourceLineIds,
                        source: 'auto',
                        status: 'suggested',
                        basedOnSceneRevision: scene?.revision ?? 1,
                        beatType: plan.newShot.beatType,
                        dramaticQuestion: plan.newShot.dramaticQuestion,
                        beatLabel: plan.newShot.beatLabel,
                        emotion: plan.newShot.emotion,
                        movement: plan.newShot.movement as ShotRow['movement'],
                        setupId: plan.newShot.setupId,
                        setupType: plan.newShot.setupType as ShotRow['setupType'],
                        setupSide: plan.newShot.setupSide as ShotRow['setupSide'],
                        beatId: plan.newShot.beatId,
                    }),
                );
            }
        }
        
        // IDs to DELETE: existing rows that matched nothing
        const idsToRemove = new Set(existing.filter(r => !matchedExistingIds.has(r.id)).map(r => r.id));
        
        // Single atomic mutation
        _mutate(set, get, (p) => {
            // Update matched existing rows in place (preserve id, media)
            for (const plan of reconciliationPlan) {
                if (plan.existingRow) {
                    const row = p.shotRows.find((sr) => sr.id === plan.existingRow!.id);
                    if (row) {
                        const s = plan.newShot;
                        row.action = s.action;
                        // Rule 7: order is sacred for USER-edited shots.
                        // Auto-sourced shots should follow the compiler's proposed order
                        // so the establishing shot always comes first.
                        if (row.source === 'user') {
                            console.log(`[SINGLE-RECONCILE] preserving order=${row.order} for USER shot ${row.id.slice(-6)} (compiler wanted ${plan.newOrder})`);
                        } else {
                            row.order = plan.newOrder;
                        }
                        row.shotFraming = s.shotFraming || 'MCU';
                        row.characterIds = s.characterIds || [];
                        row.sourceLineIds = s.sourceLineIds;
                        row.sourceSentenceIndex = s.sourceSentenceIndex;
                        row.beatType = s.beatType;
                        row.dramaticQuestion = s.dramaticQuestion;
                        row.beatLabel = s.beatLabel;
                        row.emotion = s.emotion;
                        row.movement = s.movement as ShotRow['movement'];
                        row.setupId = s.setupId;
                        row.setupType = s.setupType as ShotRow['setupType'];
                        row.setupSide = s.setupSide as ShotRow['setupSide'];
                        row.beatId = s.beatId;
                        row.basedOnSceneRevision = scene?.revision ?? 1;
                        row.updatedAt = Date.now();
                        // id, media, imageHistory, activeImageVersion: UNTOUCHED
                    }
                }
            }
            // Delete genuinely removed rows (never auto-delete media — Rule 7)
            if (idsToRemove.size > 0) {
                // A4-DIAG: clobber tripwire — fires if a row with generated media is being deleted
                for (const r of p.shotRows) {
                    if (idsToRemove.has(r.id) && r.media?.imageRef) {
                        console.warn(`[A4-CLOBBER] replaceAutoShots DELETING row WITH media: ${r.id.slice(-6)} imageRef=${r.media.imageRef} action="${r.action?.slice(0,40)}"`);
                    }
                }
                p.shotRows = p.shotRows.filter((sr) => !idsToRemove.has(sr.id));
            }
            // Add genuinely new rows
            if (brandNewRows.length > 0) {
                p.shotRows.push(...brandNewRows);
            }

            // A5: dense renumber THIS scene 0..n-1, preserving relative order (Rule-7-safe).
            // Reconcile keeps matched rows' orders and gives new rows compiler-index orders → that can
            // create duplicate/gapped .order in the same scene → unstable (a.order - b.order) sort.
            {
                const brandNewIds = new Set(brandNewRows.map(r => r.id));
                const sceneRows = p.shotRows.filter(r => r.sceneId === sceneId);
                sceneRows.sort((a, b) =>
                    (a.order - b.order) ||
                    ((brandNewIds.has(a.id) ? 1 : 0) - (brandNewIds.has(b.id) ? 1 : 0)) // tie: matched before new
                );
                sceneRows.forEach((r, idx) => { r.order = idx; });
            }
        });
        
        const matchedCount = reconciliationPlan.filter(p => p.existingRow !== null).length;
        console.log(`[project-store] replaceAutoShots: reconciled ${matchedCount} by provenance, created ${brandNewRows.length} new, removed ${idsToRemove.size}`);
        
        // Return the surviving + new rows in order
        const survivingIds = new Set(reconciliationPlan.filter(p => p.existingRow).map(p => p.existingRow!.id));
        const survivingRows = existing.filter(r => survivingIds.has(r.id));
        return [...survivingRows, ...brandNewRows];
    },

    bulkReplaceAutoShots: (replacements) => {
        const { project } = get();
        if (!project) return;
        
        // ── CONTAINER INVARIANT: reconcile by provenance per scene ──
        // Same strategy as replaceAutoShots, batched across scenes.
        
        const normalizeAction = (text: string) => text.trim().toLowerCase();
        
        // Collect per-scene reconciliation plans BEFORE the mutation
        const allPlans: Array<{
            existingRow: ShotRow | null;
            newShot: typeof replacements[0]['newShots'][0];
            newOrder: number;
        }> = [];
        const allBrandNewRows: ShotRow[] = [];
        const allIdsToRemove = new Set<string>();
        
        for (const { sceneId, newShots } of replacements) {
            const scene = project.scenes.find((s) => s.id === sceneId);
            const existing = project.shotRows
                .filter((sr) => sr.sceneId === sceneId && sr.source === 'auto')
                .sort((a, b) => a.order - b.order);
            
            if (existing.length === 0) {
                // Pure append for this scene
                for (let i = 0; i < newShots.length; i++) {
                    const s = newShots[i];
                    allBrandNewRows.push(
                        createShotRow(sceneId, i, s.action, {
                            shotFraming: s.shotFraming || 'MCU',
                            characterIds: s.characterIds || [],
                            sourceLineIds: s.sourceLineIds,
                            sourceSentenceIndex: s.sourceSentenceIndex,
                            source: 'auto',
                            status: 'suggested',
                            basedOnSceneRevision: scene?.revision ?? 1,
                            beatType: s.beatType,
                            dramaticQuestion: s.dramaticQuestion,
                            beatLabel: s.beatLabel,
                            emotion: s.emotion,
                            movement: s.movement as ShotRow['movement'],
                            setupId: s.setupId,
                            setupType: s.setupType as ShotRow['setupType'],
                            setupSide: s.setupSide as ShotRow['setupSide'],
                            beatId: s.beatId,
                            ...(s.scriptSpans?.length ? { scriptSpans: s.scriptSpans } : {}),
                            ...(s.locationId ? { locationId: s.locationId } : {}),
                            ...(s.setting ? { setting: s.setting } : {}),
                        }),
                    );
                }
                continue;
            }
            
            // Provenance matching for this scene
            const unmatchedPool = new Map<string, ShotRow[]>();
            for (const row of existing) {
                const key = normalizeAction(row.action);
                if (!unmatchedPool.has(key)) unmatchedPool.set(key, []);
                unmatchedPool.get(key)!.push(row);
            }
            
            const matchedIds = new Set<string>();
            const scenePlans: Array<{ existingRow: ShotRow | null; newShot: typeof newShots[0]; newOrder: number }> = [];
            
            for (let i = 0; i < newShots.length; i++) {
                const s = newShots[i];
                const key = normalizeAction(s.action);
                const candidates = unmatchedPool.get(key);
                
                if (candidates && candidates.length > 0) {
                    const matched = candidates.shift()!;
                    if (candidates.length === 0) unmatchedPool.delete(key);
                    matchedIds.add(matched.id);
                    scenePlans.push({ existingRow: matched, newShot: s, newOrder: i });
                } else {
                    scenePlans.push({ existingRow: null, newShot: s, newOrder: i });
                }
            }
            
            // Position fallback
            const stillUnmatched = existing.filter(r => !matchedIds.has(r.id));
            for (const plan of scenePlans) {
                if (plan.existingRow === null && stillUnmatched.length > 0) {
                    const posMatch = stillUnmatched.findIndex(r => r.order === plan.newOrder);
                    if (posMatch >= 0) {
                        plan.existingRow = stillUnmatched.splice(posMatch, 1)[0];
                        matchedIds.add(plan.existingRow.id);
                    }
                }
            }
            
            allPlans.push(...scenePlans);
            
            // Genuinely new
            for (const plan of scenePlans) {
                if (plan.existingRow === null) {
                    allBrandNewRows.push(
                        createShotRow(sceneId, plan.newOrder, plan.newShot.action, {
                            shotFraming: plan.newShot.shotFraming || 'MCU',
                            characterIds: plan.newShot.characterIds || [],
                            sourceLineIds: plan.newShot.sourceLineIds,
                            sourceSentenceIndex: plan.newShot.sourceSentenceIndex,
                            source: 'auto',
                            status: 'suggested',
                            basedOnSceneRevision: scene?.revision ?? 1,
                            beatType: plan.newShot.beatType,
                            dramaticQuestion: plan.newShot.dramaticQuestion,
                            beatLabel: plan.newShot.beatLabel,
                            emotion: plan.newShot.emotion,
                            movement: plan.newShot.movement as ShotRow['movement'],
                            setupId: plan.newShot.setupId,
                            setupType: plan.newShot.setupType as ShotRow['setupType'],
                            setupSide: plan.newShot.setupSide as ShotRow['setupSide'],
                            beatId: plan.newShot.beatId,
                            ...(plan.newShot.scriptSpans?.length ? { scriptSpans: plan.newShot.scriptSpans } : {}),
                            ...(plan.newShot.locationId ? { locationId: plan.newShot.locationId } : {}),
                            ...(plan.newShot.setting ? { setting: plan.newShot.setting } : {}),
                        }),
                    );
                }
            }
            
            // Genuinely deleted
            for (const r of existing.filter(r => !matchedIds.has(r.id))) {
                allIdsToRemove.add(r.id);
            }
        }
        
        // ONE single mutation
        _mutate(set, get, (p) => {
            // Update matched rows in place
            for (const plan of allPlans) {
                if (plan.existingRow) {
                    const row = p.shotRows.find((sr) => sr.id === plan.existingRow!.id);
                    if (row) {
                        const s = plan.newShot;
                        row.action = s.action;
                        // Rule 7: order is sacred for USER-edited shots.
                        // Auto-sourced shots should follow the compiler's proposed order
                        // so the establishing shot always comes first.
                        if (row.source === 'user') {
                            console.log(`[BULK-RECONCILE] preserving order=${row.order} for USER shot ${row.id.slice(-6)} (compiler wanted ${plan.newOrder})`);
                        } else {
                            row.order = plan.newOrder;
                        }
                        row.shotFraming = s.shotFraming || 'MCU';
                        row.characterIds = s.characterIds || [];
                        row.sourceLineIds = s.sourceLineIds;
                        row.sourceSentenceIndex = s.sourceSentenceIndex;
                        row.beatType = s.beatType;
                        row.dramaticQuestion = s.dramaticQuestion;
                        row.beatLabel = s.beatLabel;
                        row.emotion = s.emotion;
                        row.movement = s.movement as ShotRow['movement'];
                        row.setupId = s.setupId;
                        row.setupType = s.setupType as ShotRow['setupType'];
                        row.setupSide = s.setupSide as ShotRow['setupSide'];
                        row.beatId = s.beatId;
                        // R5: re-derived words = fresh spans. R6: the place only fills an empty one (a picked location stays).
                        if (s.scriptSpans?.length) row.scriptSpans = s.scriptSpans;
                        if (s.locationId && !row.locationId) row.locationId = s.locationId;
                        if (s.setting && !row.setting?.trim()) row.setting = s.setting;
                        // basedOnSceneRevision: deliberately left as-is (preserve)
                        row.updatedAt = Date.now();
                    }
                }
            }
            // Delete genuinely removed (never auto-delete media — Rule 7)
            if (allIdsToRemove.size > 0) {
                // A4-DIAG: clobber tripwire — fires if a row with generated media is being deleted
                for (const r of p.shotRows) {
                    if (allIdsToRemove.has(r.id) && r.media?.imageRef) {
                        console.warn(`[A4-CLOBBER] bulkReplaceAutoShots DELETING row WITH media: ${r.id.slice(-6)} imageRef=${r.media.imageRef} action="${r.action?.slice(0,40)}"`);
                    }
                }
                console.warn(`[ORDER-WRITE] bulkReplace DELETING ${allIdsToRemove.size} unmatched rows:`, [...allIdsToRemove].map(id => id.slice(-6)));
                p.shotRows = p.shotRows.filter((sr) => !allIdsToRemove.has(sr.id));
            }
            // Add genuinely new
            if (allBrandNewRows.length > 0) {
                console.warn(`[ORDER-WRITE] bulkReplace CREATING ${allBrandNewRows.length} new rows:`, allBrandNewRows.map(r => `${r.id.slice(-6)}(order=${r.order})`));
                p.shotRows.push(...allBrandNewRows);
            }

            // A5: dense renumber EACH affected scene 0..n-1, preserving relative order (Rule-7-safe).
            {
                const brandNewIds = new Set(allBrandNewRows.map(r => r.id));
                const affectedSceneIds = new Set(replacements.map(r => r.sceneId));
                for (const sid of affectedSceneIds) {
                    const sceneRows = p.shotRows.filter(r => r.sceneId === sid);
                    sceneRows.sort((a, b) =>
                        (a.order - b.order) ||
                        ((brandNewIds.has(a.id) ? 1 : 0) - (brandNewIds.has(b.id) ? 1 : 0))
                    );
                    sceneRows.forEach((r, idx) => { r.order = idx; });
                }
            }
        });
    },

    // ──────────────────────────────
    //  BibleEntity CRUD
    // ──────────────────────────────

    addBibleEntity: (type, name, description, overrides) => {
        // ONE ENTRY PER CHARACTER / PROP / LOCATION (owner 2026-11-16): every door that creates an entry lands here, so
        // the same name in any spelling (’ vs ', caps, "the", (V.O.)) returns the entry that is already there — never a
        // twin. The old entry's id is kept (saved links stay valid). A blank "New Character" placeholder is not a name.
        const live = get().project?.bibleEntities ?? [];
        const twin = (overrides?.id ? live.find((e) => e.id === overrides.id) : undefined)
            ?? (isPlaceholderEntryName(name) ? undefined : findEntryByName(live, type, name));
        if (twin) return twin;
        const entity = createBibleEntity(type, name, description);
        // Apply overrides (stable IDs, imageUrls, etc.) from legacy sync
        if (overrides) Object.assign(entity, overrides);
        _mutate(set, get, (p) => { p.bibleEntities.push(entity); });
        _emit(get()._listeners, { type: 'bible_added', entityId: entity.id });
        return entity;
    },

    updateBibleEntity: (entityId, updates) => {
        _mutate(set, get, (p) => {
            const entity = p.bibleEntities.find((e) => e.id === entityId);
            if (entity) {
                Object.assign(entity, updates, { updatedAt: Date.now() });
            }
            // ── TRIGGER 1: Cascade resolvedRefs when entity image changes ──
            if (updates.imageUrl && p.id) {
                for (const sr of p.shotRows) {
                    const refs = sr.characterIds.includes(entityId) ||
                                 sr.locationId === entityId ||
                                 sr.propIds?.includes(entityId);
                    if (refs) {
                        sr.resolvedRefs = resolveShotRefs(sr, p.bibleEntities, p.id);
                    }
                }
            }
        });
        _emit(get()._listeners, { type: 'bible_updated', entityId });
    },

    deleteBibleEntity: (entityId) => {
        _mutate(set, get, (p) => {
            p.bibleEntities = p.bibleEntities.filter((e) => e.id !== entityId);
            // Clean up references in shotRows
            for (const sr of p.shotRows) {
                sr.characterIds = sr.characterIds.filter((id) => id !== entityId);
                if (sr.locationId === entityId) sr.locationId = undefined;
                if (sr.propIds) sr.propIds = sr.propIds.filter((id) => id !== entityId);
            }
            // Clean up references in scenes
            for (const sc of p.scenes) {
                sc.characterIds = sc.characterIds.filter((id) => id !== entityId);
            }
        });
        _emit(get()._listeners, { type: 'bible_deleted', entityId });
    },

    addLocationZone: (entityId, zone) => {
        _mutate(set, get, (p) => {
            const entity = p.bibleEntities.find((e) => e.id === entityId);
            if (entity && entity.type === 'location') {
                const newZone: LocationZone = { ...zone, id: `zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` };
                entity.zones = [...(entity.zones || []), newZone];
                entity.updatedAt = Date.now();
            }
        });
    },

    updateLocationZone: (entityId, zoneId, updates) => {
        _mutate(set, get, (p) => {
            const entity = p.bibleEntities.find((e) => e.id === entityId);
            if (entity?.zones) {
                entity.zones = entity.zones.map((z) => z.id === zoneId ? { ...z, ...updates } : z);
                entity.updatedAt = Date.now();
            }
        });
    },

    removeLocationZone: (entityId, zoneId) => {
        _mutate(set, get, (p) => {
            const entity = p.bibleEntities.find((e) => e.id === entityId);
            if (entity?.zones) {
                entity.zones = entity.zones.filter((z) => z.id !== zoneId);
                entity.updatedAt = Date.now();
            }
        });
    },

    addCharacterLook: (entityId, look) => {
        _mutate(set, get, (p) => {
            const entity = p.bibleEntities.find((e) => e.id === entityId);
            if (!entity) return;
            const newLook: CharacterLook = {
                ...look,
                id: look.id || `look-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                createdAt: look.createdAt ?? Date.now(),
            };
            entity.looks = [...(entity.looks || []), newLook];
            entity.updatedAt = Date.now();
        });
    },

    updateCharacterLook: (entityId, lookId, updates) => {
        _mutate(set, get, (p) => {
            const entity = p.bibleEntities.find((e) => e.id === entityId);
            if (entity?.looks) {
                entity.looks = entity.looks.map((l) => l.id === lookId ? { ...l, ...updates } : l);
                entity.updatedAt = Date.now();
            }
        });
    },

    removeCharacterLook: (entityId, lookId) => {
        _mutate(set, get, (p) => {
            const entity = p.bibleEntities.find((e) => e.id === entityId);
            if (entity?.looks) {
                entity.looks = entity.looks.filter((l) => l.id !== lookId);
                entity.updatedAt = Date.now();
            }
        });
    },

    reorderBibleEntity: (type, entityId, direction) => {
        _mutate(set, get, (p) => {
            // Get entities of this type in their current order
            const ofType = p.bibleEntities.filter(e => e.type === type);
            const fromIdx = ofType.findIndex(e => e.id === entityId);
            if (fromIdx < 0) return;
            const toIdx = direction === 'up' ? fromIdx - 1 : fromIdx + 1;
            if (toIdx < 0 || toIdx >= ofType.length) return;
            // Swap in the full array by finding their positions
            const fromGlobalIdx = p.bibleEntities.indexOf(ofType[fromIdx]);
            const toGlobalIdx = p.bibleEntities.indexOf(ofType[toIdx]);
            const temp = p.bibleEntities[fromGlobalIdx];
            p.bibleEntities[fromGlobalIdx] = p.bibleEntities[toGlobalIdx];
            p.bibleEntities[toGlobalIdx] = temp;
        });
    },

    // ──────────────────────────────
    //  Concept CRUD (Slice 6)
    // ──────────────────────────────

    setConcepts: (concepts, validations) => {
        // v1.8: replacing the concept list must not drop or reshape an existing
        // screenplay record. Matching concepts (by id) keep their record unless the
        // incoming one is legitimately newer.
        const prior = get().project?.concepts ?? [];
        const protectedConcepts = concepts.map((c) => {
            const old = prior.find((o) => o.id === c.id);
            if (!old?.screenplayDoc) return c;
            const incoming: Record<string, unknown> = {};
            if (c.screenplayDoc) incoming.screenplayDoc = c.screenplayDoc;
            else if (c.screenplay !== undefined && c.screenplay !== old.screenplay) incoming.screenplay = c.screenplay;
            const { updates: safe, blocked } = guardScreenplayUpdate(old, incoming);
            if (blocked) screenplayAlarm(blocked, `Concept ${c.id}. Your screenplay is exactly as you left it.`);
            return {
                ...c,
                screenplayDoc: (safe.screenplayDoc as GeneratedConcept['screenplayDoc']) ?? old.screenplayDoc,
                screenplay: (safe.screenplay as string | undefined) ?? old.screenplay,
            };
        });
        _mutate(set, get, (p) => {
            p.concepts = protectedConcepts;
            p.validationResults = [...validations];
        });
    },

    addConcept: (concept) => {
        _mutate(set, get, (p) => {
            if (!p.concepts) p.concepts = [];
            p.concepts = [...p.concepts, concept];
        });
    },

    updateConcept: (conceptId, updates) => {
        // v1.8 — THE SCREENPLAY IS ONE THING. Every concept write passes this gate:
        // the screenplay record can only move forward through the record path, and
        // anything that tries to reshape it is stopped LOUDLY (toast + bell).
        const existing = get().project?.concepts?.find((c) => c.id === conceptId);
        const { updates: safe, blocked } = guardScreenplayUpdate(existing, updates as Record<string, unknown>);
        if (blocked) screenplayAlarm(blocked, `Concept ${conceptId}. Your screenplay is exactly as you left it.`);
        if (Object.keys(safe).length === 0) return;
        _mutate(set, get, (p) => {
            if (!p.concepts) return;
            p.concepts = p.concepts.map((c) =>
                c.id === conceptId ? { ...c, ...(safe as Partial<GeneratedConcept>) } : c
            );
        });
    },

    deleteConcept: (conceptId) => {
        _mutate(set, get, (p) => {
            if (!p.concepts) return;
            p.concepts = p.concepts.filter((c) => c.id !== conceptId);
            // Clear selection if deleted concept was selected
            if (p.selectedConceptId === conceptId) {
                p.selectedConceptId = null;
            }
        });
    },

    setSelectedConceptId: (id) => {
        _mutate(set, get, (p) => {
            p.selectedConceptId = id;
        });
    },

    selectedConcept: () => {
        const { project } = get();
        if (!project?.concepts || project.selectedConceptId == null) return null;
        return project.concepts.find((c) => c.id === project.selectedConceptId) ?? null;
    },

    // ──────────────────────────────
    //  Transition Clips (#48/#56)
    // ──────────────────────────────

    addTransitionClip: (clip) => {
        _mutate(set, get, (p) => {
            if (!p.transitionClips) p.transitionClips = [];
            p.transitionClips.push(clip);
        });
    },

    getNextTransitionSerial: () => {
        const { project } = get();
        if (!project) return 1;
        const current = project.nextTransitionSerial || 0;
        const next = current + 1;
        _mutate(set, get, (p) => {
            p.nextTransitionSerial = next;
        });
        return next;
    },

    // ──────────────────────────────
    //  Canvas Wiring (#67)
    // ──────────────────────────────

    updateCanvasWiring: (wiring) => {
        _mutate(set, get, (p) => {
            p.canvasWiring = wiring;
        });
    },

    // ──────────────────────────────
    //  Coverage (C2)
    // ──────────────────────────────

    seedSceneCoverage: (sceneId) => {
        const p = get().project;
        if (!p) throw new Error('No project open.');
        if (p.coverage?.[sceneId]) return;               // never overwrite existing coverage
        const seeded = cov.seedFromShots(p, sceneId);
        _mutate(set, get, (q) => { _settleCoverage(q, sceneId, seeded, null, { addRows: false }); });
    },
    settleSceneCoverage: (sceneId, scriptLineIds) => {
        const p = get().project;
        if (!p) throw new Error('No project open.');
        const current = p.coverage?.[sceneId];
        if (!current) return;
        // only write when there is something to settle (no re-render loop on every open)
        // STEP 2 note 6 (existing data): a row STEP 1 made for a line that duplicates a shot with no margin line goes
        // H-RUN-23: ONLY rows STEP 1's open made (before STEP 1b, 2026-10-27 — since then opening makes no rows). A row
        // made later is a deliberate shot (Cover this scene / a drawn line): an open dropped coverScene's fresh Close-Up.
        const stale = staleMarginRows(current, p.shotRows, scriptLineIds,
            (r) => (r.createdAt ?? 0) < STEP_1B_AT && isUntouchedCoverageRow(r, _oldCoverageTitle(p, r)));
        // STEP 1b: opening NEVER creates shot rows — a line with no shot is not a reason to write
        if (!stale.joins.length && !_openCopies(current, p.shotRows)) return;
        const drop = new Set(stale.dropRowIds);
        const rows = p.shotRows.filter((r) => !drop.has(r.id));
        // STEP 2 note 6: an old margin-only line that duplicates an existing shot JOINS it (no new row) — on open
        // only, never for a line drawn now (a Close inside a Wide is a NEW shot). Needs the real script lines.
        const once = applyMarginJoins(current, stale.joins);
        const joined = applyMarginJoins(once, marginJoins(once, rows, scriptLineIds));
        _mutate(set, get, (q) => {
            if (drop.size) q.shotRows = q.shotRows.filter((r) => !drop.has(r.id));
            _settleCoverage(q, sceneId, joined, scriptLineIds, { addRows: false });
        });
    },
    reconnectShots: (scriptLines) => {
        const p = get().project;
        if (!p) throw new Error('No project open.');
        const { project: next, report } = reconnectShotsPure(p, scriptLines);
        if (next === p) return report;                      // nothing stranded: no write
        _mutate(set, get, (q) => { q.scenes = next.scenes; q.shotRows = next.shotRows; q.coverage = next.coverage; });
        return report;
    },
    addCoverageSetup: (sceneId, setup) => _coverage(set, get, sceneId, (c) => cov.addSetup(c, setup)),
    updateCoverageSetup: (sceneId, setupId, patch) => _coverage(set, get, sceneId, (c) => cov.updateSetup(c, setupId, patch)),
    removeCoverageSetup: (sceneId, setupId, opts) => _coverage(set, get, sceneId, (c) => cov.removeSetup(c, setupId, opts)),
    addCoverageLine: (sceneId, line) => _coverage(set, get, sceneId, (c) => cov.addLine(c, line)),
    updateCoverageLine: (sceneId, lineId, patch) => _coverage(set, get, sceneId, (c) => cov.updateLine(c, lineId, patch)),
    removeCoverageLine: (sceneId, lineId) => _coverage(set, get, sceneId, (c) => cov.removeLine(c, lineId)),
    setCoverageActorPosition: (sceneId, actor) => _coverage(set, get, sceneId, (c) => cov.setActorPosition(c, actor)),
    blockSceneCoverage: (sceneId, characters, staging) => {
        let before: cov.SceneCoverage | undefined, after: cov.SceneCoverage | undefined;
        _coverage(set, get, sceneId, (c) => {
            const scene = get().project?.scenes.find((x) => x.id === sceneId);
            if (!scene) throw new Error(`That scene is not in this project (${sceneId}).`);
            before = c;
            return (after = autoBlockScene(c, scene, characters, staging));
        }, (q) => _keepNewLenses(q, before!, after!));
    },
    addCoverageProposal: (sceneId, proposal, characters, staging, sceneLines) => {
        const p = get().project;
        if (!p) throw new Error('No project open.');
        const scene = p.scenes.find((x) => x.id === sceneId);
        if (!scene) throw new Error(`That scene is not in this project (${sceneId}).`);
        const current = p.coverage?.[sceneId] ?? cov.seedFromShots(p, sceneId);
        const next = applyCoverageProposal(current, scene, proposal, characters, staging);
        if (next === p.coverage?.[sceneId]) return;      // nothing to add: no change
        _mutate(set, get, (q) => {
            _settleCoverage(q, sceneId, next, sceneLines?.map((l) => l.id));
            _keepNewLenses(q, current, next);
            if (sceneLines) _syncLineLinks(q, sceneId, sceneLines);
        });
    },
    syncCoverageLineLinks: (sceneId, sceneLines) => {
        const p = get().project;
        if (!p) throw new Error('No project open.');
        const current = p.coverage?.[sceneId];
        if (!current) throw new Error(`This scene has no coverage yet (scene "${sceneId}") — build it from the shots first.`);
        const synced = withLineLinks(current, p.shotRows, sceneLines);
        if (synced.coverage === current && synced.shotRows === p.shotRows) return;   // in step: no write
        _mutate(set, get, (q) => { _syncLineLinks(q, sceneId, sceneLines); });
    },
    markCoverageRuleOnPurpose: (sceneId, brk) => _coverage(set, get, sceneId, (c) => cov.markRuleOnPurpose(c, brk)),
    clearCoverageRuleOnPurpose: (sceneId, breakId) => _coverage(set, get, sceneId, (c) => cov.clearRuleOnPurpose(c, breakId)),
    setCoveragePlanSetting: (sceneId, setting) => _coverage(set, get, sceneId, (c) => setPlanSettingOp(c, setting)),
    rotateCoverageCompass: (sceneId, northDeg) => _coverage(set, get, sceneId, (c) => rotateCompassOp(c, northDeg)),
    describeCoverageSide: (sceneId, sideId, text) => _coverage(set, get, sceneId, (c) => describeSideOp(c, sideId, text)),
    setCoverageSceneTurn: (sceneId, lineId) => _coverage(set, get, sceneId, (c) => cov.setTurnLine(c, lineId)),
    setCoverageGroupArea: (sceneId, groupId, points) => _coverage(set, get, sceneId, (c) => setGroupAreaOp(c, groupId, points)),
    clearCoverageGroupArea: (sceneId, groupId) => _coverage(set, get, sceneId, (c) => clearGroupAreaOp(c, groupId)),
    addCoverageWalkPath: (sceneId, path) => _coverage(set, get, sceneId, (c) => addWalkPathOp(c, path)),
    removeCoverageWalkPath: (sceneId, pathId) => _coverage(set, get, sceneId, (c) => removeWalkPathOp(c, pathId)),
    resizeCoverageRoom: (sceneId, widthM, depthM) => _coverage(set, get, sceneId, (c) => resizeRoom(c, widthM, depthM)),
    // t_49edd6c1: setRoom = the scene location's room measured from its 3D set (id `set:<locationId>`)
    applyCoverageRoom: (sceneId, roomId, setRoom) => _coverage(set, get, sceneId, (c) => applyRoom(c, roomId, setRoom, { night: isNightScene(get().project?.scenes.find((s) => s.id === sceneId)) })),
    setCoverageCameraMove: (sceneId, lineId, move) => _coverage(set, get, sceneId, (c) => setCameraMoveOp(c, lineId, move)),
    setCoverageBackgroundCrop: (sceneId, lineId, frame, saved) => _coverage(set, get, sceneId, (c) => setBackgroundCropOp(c, lineId, frame, saved)),
    clearCoverageCameraMove: (sceneId, lineId) => _coverage(set, get, sceneId, (c) => clearCameraMoveOp(c, lineId)),
    chainCoverageCameraMove: (sceneId, fromLineId, toLineId) => _coverage(set, get, sceneId, (c) => chainCameraMoveOp(c, fromLineId, toLineId)),
    unchainCoverageCameraMove: (sceneId, lineId) => _coverage(set, get, sceneId, (c) => unchainOp(c, lineId).cov),
    setCoverageActorMove: (sceneId, lineId, actorId, to) => _coverage(set, get, sceneId, (c) => setActorMoveByHandOp(c, lineId, actorId, to)),
    setCoverageActorStart: (sceneId, lineId, actorId, at) => _coverage(set, get, sceneId, (c) => setActorStartOp(c, lineId, actorId, at)),
    setCoverageActorOff: (sceneId, lineId, actorId, mark) => _coverage(set, get, sceneId, (c) => setActorOffOp(c, lineId, actorId, mark)),
    followCoverageScript: (sceneId) => _coverage(set, get, sceneId, followScriptOp),
    setCoverageActorAction: (sceneId, lineId, actorId, movementId) => _coverage(set, get, sceneId, (c) => setActorActionOp(c, lineId, actorId, movementId)),
    setCoverageActorSteps: (sceneId, lineId, actorId, steps, lengthS, finalSpot) => _coverage(set, get, sceneId, (c) => setPersonStepsOp(c, lineId, actorId, steps, lengthS, finalSpot)),
    setCoverageCameraKeys: (sceneId, lineId, keys, lengthS) => _coverage(set, get, sceneId, (c) => setCameraKeysOp(c, lineId, keys, lengthS)),
    moveCoverageAcrossShots: (sceneId, lineIds, move, scriptLineIds) => _coverage(set, get, sceneId, (c) => moveAcrossShotsOp(c, lineIds, move, scriptLineIds)),
    setCoverageLight: (sceneId, light) => _coverage(set, get, sceneId, (c) => setLightOp(c, light)),
    removeCoverageLight: (sceneId, lightId) => _coverage(set, get, sceneId, (c) => removeLightOp(c, lightId)),
    setCoveragePiece: (sceneId, piece) => _coverage(set, get, sceneId, (c) => setPieceOp(c, piece)),
    removeCoveragePiece: (sceneId, pieceId) => _coverage(set, get, sceneId, (c) => removePieceOp(c, pieceId)),
    setCoverageOpening: (sceneId, opening) => _coverage(set, get, sceneId, (c) => setOpeningOp(c, opening)),

    // ── C10: background groups in the Story Bible (pure ops in lib/background-cast.ts) ──
    createBackgroundGroup: (args) => {
        const group = bg.createBackgroundGroup({ id: `ent-${crypto.randomUUID()}`, ...args, now: Date.now() });
        _bible(set, get, (es) => [...es, group]);
        _emit(get()._listeners, { type: 'bible_added', entityId: group.id });
        return group.id;
    },
    addBackgroundSeats: (groupId, seats) => {
        _bible(set, get, (es) => bg.addSeats(es, groupId, seats, Date.now()));
        _emit(get()._listeners, { type: 'bible_updated', entityId: groupId });
    },
    promoteFromGroup: (args) => {
        const characterId = args.characterId ?? `ent-${crypto.randomUUID()}`;
        const isNew = !get().project?.bibleEntities.some((e) => e.id === characterId);
        _bible(set, get, (es) => bg.promoteFromGroup(es, { ...args, characterId, now: Date.now() }));
        _emit(get()._listeners, { type: isNew ? 'bible_added' : 'bible_updated', entityId: characterId });
        _emit(get()._listeners, { type: 'bible_updated', entityId: args.groupId });
        return characterId;
    },
    demoteToGroup: (characterId) => {
        const groupId = get().project?.bibleEntities.find((e) => e.id === characterId)?.groupLink?.groupId;
        _bible(set, get, (es) => bg.demoteToGroup(es, characterId, Date.now()));
        _emit(get()._listeners, { type: 'bible_updated', entityId: characterId });
        if (groupId) _emit(get()._listeners, { type: 'bible_updated', entityId: groupId });
    },
    breakApartGroupSection: (groupId, sectionId) => {
        _bible(set, get, (es) => bg.breakApartSection(es, groupId, sectionId, Date.now()));
        _emit(get()._listeners, { type: 'bible_updated', entityId: groupId });
    },
    setBackgroundSeatLook: (groupId, seatId, look) => {
        _bible(set, get, (es) => bg.setSeatLook(es, groupId, seatId, look, Date.now()));
        _emit(get()._listeners, { type: 'bible_updated', entityId: groupId });
    },
    setBackgroundSeatPicture: (groupId, seatId, pictureKey) => {
        _bible(set, get, (es) => bg.setSeatPicture(es, groupId, seatId, pictureKey, Date.now()));
        _emit(get()._listeners, { type: 'bible_updated', entityId: groupId });
    },

    // ──────────────────────────────
    //  Bin Asset CRUD
    // ──────────────────────────────

    addBinAsset: (asset) => {
        _mutate(set, get, (p) => {
            if (!p.binAssets) p.binAssets = [];
            // Idempotent: skip if id OR mediaKey already exists (prevents duplicates
            // from putMediaToBin + reindexOrphanMedia racing in the same session)
            if (p.binAssets.some(a => a.id === asset.id || a.mediaKey === asset.mediaKey)) return;
            p.binAssets.push(asset);
        });
    },

    removeBinAsset: (id) => {
        _mutate(set, get, (p) => {
            if (!p.binAssets) return;
            p.binAssets = p.binAssets.filter(a => a.id !== id);
        });
    },

    setMediaShapes: (entries) => {
        _mutate(set, get, (p) => {
            p.mediaShapes = { ...(p.mediaShapes ?? {}), ...Object.fromEntries(entries) };
        });
    },

    updateBinAsset: (id, patch) => {
        _mutate(set, get, (p) => {
            if (!p.binAssets) return;
            // A NEW object (never Object.assign in place): memoised Bin tiles and `find(id)` selectors compare by
            // reference — an in-place change left every tile on "size unknown" (bin-facts-fill lock).
            const i = p.binAssets.findIndex(a => a.id === id);
            if (i >= 0) p.binAssets[i] = { ...p.binAssets[i], ...patch };
        });
    },

    addBinFolder: (folder) => {
        _mutate(set, get, (p) => {
            if (!p.binFolders) p.binFolders = [];
            if (p.binFolders.some(f => f.id === folder.id)) return;
            p.binFolders.push(folder);
        });
    },

    removeBinFolder: (id) => {
        _mutate(set, get, (p) => {
            if (!p.binFolders) return;
            const folder = p.binFolders.find(f => f.id === id);
            const parentId = folder?.parentId; // reparent target (undefined = root)

            // Reparent sub-folders to the deleted folder's parent
            for (const f of p.binFolders) {
                if (f.parentId === id) f.parentId = parentId;
            }
            // Reparent assets to the deleted folder's parent
            if (p.binAssets) {
                for (const a of p.binAssets) {
                    if (a.folderId === id) a.folderId = parentId;
                }
            }
            // Remove the folder itself
            p.binFolders = p.binFolders.filter(f => f.id !== id);
        });
    },

    renameBinFolder: (id, label) => {
        _mutate(set, get, (p) => {
            if (!p.binFolders) return;
            const folder = p.binFolders.find(f => f.id === id);
            if (folder) folder.label = label;
        });
    },

    updateBinFolder: (id, patch) => {
        _mutate(set, get, (p) => {
            if (!p.binFolders) return;
            const folder = p.binFolders.find(f => f.id === id);
            if (folder) Object.assign(folder, patch);
        });
    },

    moveBinAssetToFolder: (assetId, folderId) => {
        _mutate(set, get, (p) => {
            if (!p.binAssets) return;
            const asset = p.binAssets.find(a => a.id === assetId);
            if (asset) asset.folderId = folderId;
        });
    },

    getOrCreateAutoFolder: (sourceAssetId, label) => {
        const { project } = get();
        // Check for existing auto-folder with this sourceAssetId
        const existing = (project?.binFolders || []).find(
            f => f.type === 'auto-source' && f.sourceAssetId === sourceAssetId
        );
        if (existing) return existing.id;
        // Create new auto-folder
        const id = `bf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const folder: BinFolder = {
            id,
            label,
            type: 'auto-source',
            sourceAssetId,
            createdAt: Date.now(),
        };
        _mutate(set, get, (p) => {
            if (!p.binFolders) p.binFolders = [];
            p.binFolders.push(folder);
        });
        return id;
    },

    // ──────────────────────────────
    //  Selectors
    // ──────────────────────────────

    shotsForScene: (sceneId) => {
        const { project } = get();
        if (!project) return [];
        return project.shotRows
            .filter((sr) => sr.sceneId === sceneId)
            .sort((a, b) => a.order - b.order);
    },

    shotsByStatus: (status) => {
        const { project } = get();
        if (!project) return [];
        return project.shotRows.filter((sr) => sr.status === status);
    },

    staleShotsForScene: (sceneId) => {
        const { project } = get();
        if (!project) return [];
        return project.shotRows.filter(
            (sr) => sr.sceneId === sceneId && sr.screenplaySyncStatus === 'needs_review',
        );
    },

    entityById: (entityId) => {
        return get().project?.bibleEntities.find((e) => e.id === entityId);
    },

    entitiesByType: (type) => {
        return get().project?.bibleEntities.filter((e) => e.type === type) ?? [];
    },

    sceneById: (sceneId) => {
        return get().project?.scenes.find((s) => s.id === sceneId);
    },

    // ──────────────────────────────
    //  Event Bus
    // ──────────────────────────────

    subscribe: (listener) => {
        const listeners = get()._listeners;
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    },
}));

/* ─── Internal Helpers ─── */

/** STEP 1b shipped (61749ee7, 2026-10-27 18:50 -0400): from then on opening Coverage never makes a shot row, so
 *  only rows made BEFORE it can be the old open-made duplicates the open-time settle drops. */
const STEP_1B_AT = Date.UTC(2026, 9, 28);

/** Mutate the project immutably and schedule a save */
function _mutate(
    set: (partial: Partial<ProjectStoreState>) => void,
    get: () => ProjectStoreState,
    fn: (project: Project) => void,
): void {
    const { project } = get();
    if (!project) return;
    
    // ── TRIPWIRE: snapshot order BEFORE mutation ──
    const orderBefore = new Map<string, number>();
    for (const sr of project.shotRows) {
        orderBefore.set(sr.id, sr.order);
    }

    // Shallow clone for Zustand immutability
    const updated: Project = {
        ...project,
        scenes: [...project.scenes],
        shotRows: [...project.shotRows],
        bibleEntities: [...project.bibleEntities],
        transitionClips: [...(project.transitionClips || [])],
        binAssets: [...(project.binAssets || [])],
        binFolders: [...(project.binFolders || [])],
        updatedAt: Date.now(),
    };
    // shot-box-tie Part 3: a storyboard shot's letter is stored ONCE — before the change (an old project keeps the
    // letters it shows) and after it (a new shot gets the next letter; a deleted one never renames the rest).
    updated.shotRows = stampShotLetters(updated.shotRows);
    fn(updated);
    updated.shotRows = stampShotLetters(updated.shotRows);

    // ── TRIPWIRE: diff order AFTER mutation ──
    const changed: string[] = [];
    for (const sr of updated.shotRows) {
        const old = orderBefore.get(sr.id);
        if (old !== undefined && old !== sr.order) {
            changed.push(`${sr.id.slice(-6)}: ${old} → ${sr.order}`);
        }
    }
    if (changed.length > 0) {
        console.log(`%c[ORDER-MUTATION] ${changed.length} rows changed:\n  ${changed.join('\n  ')}`, 'color: red; font-weight: bold; font-size: 13px');
        console.trace('[ORDER-MUTATION] call stack');
    }

    scheduleSave(updated);
    set({ project: updated, isDirty: true });
}

/** On-open housekeeping (re-linking pictures, resolving refs) is NOT a user edit: it must never stamp
 *  `updatedAt` or push to the cloud. Before this, a browser holding an OLD copy "edited" it on open and
 *  saved it over newer work from another browser — same account, takes vanished. Same clone as _mutate,
 *  no timestamp, no save, not dirty. */
function _hydrate(
    set: (partial: Partial<ProjectStoreState>) => void,
    get: () => ProjectStoreState,
    fn: (project: Project) => void,
): void {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
        ...project,
        scenes: [...project.scenes],
        shotRows: [...project.shotRows],
        bibleEntities: [...project.bibleEntities],
        transitionClips: [...(project.transitionClips || [])],
        binAssets: [...(project.binAssets || [])],
        binFolders: [...(project.binFolders || [])],
    };
    fn(updated);
    set({ project: updated });
}

/** 2026-10-30: inside a `_mutate` — the scene's line ends snapped (Film Rule −1) + each shot row's script link =
 *  its margin line (`withLineLinks`, pure, by id). */
function _syncLineLinks(q: Project, sceneId: string, sceneLines: readonly ScreenplayLine[]): void {
    const current = q.coverage?.[sceneId];
    if (!current) return;
    const synced = withLineLinks(current, q.shotRows, sceneLines);
    if (synced.coverage !== current) q.coverage = { ...(q.coverage ?? {}), [sceneId]: synced.coverage };
    if (synced.shotRows !== q.shotRows) q.shotRows = synced.shotRows;
}

/** Coverage C2: apply one pure model op to a scene's saved coverage, then save like any field.
 *  The op throws on a bad id; a scene with no coverage yet is an error (seed it first). */
function _coverage(
    set: (partial: Partial<ProjectStoreState>) => void,
    get: () => ProjectStoreState,
    sceneId: string,
    op: (c: cov.SceneCoverage) => cov.SceneCoverage,
    also?: (q: Project) => void,
): void {
    const p = get().project;
    if (!p) throw new Error('No project open.');
    const current = p.coverage?.[sceneId];
    if (!current) throw new Error(`This scene has no coverage yet (scene "${sceneId}") — build it from the shots first.`);
    const next = op(current);
    _mutate(set, get, (q) => { _settleCoverage(q, sceneId, next, undefined, { prev: current }); also?.(q); });
}

/** Shot plan Step 6: a lens picked while placing a camera goes to the shot row (the shot list holds lenses) — ONLY on a shot
 *  that has none. */
function _keepNewLenses(q: Project, before: cov.SceneCoverage, after: cov.SceneCoverage): void {
    for (const s of after.setups) {
        const was = before.setups.find((x) => x.id === s.id);
        if (!was || !s.lens || s.lens === 'none' || s.lens === was.lens) continue;
        const shots = new Set(after.lines.filter((l) => l.setupId === s.id).map((l) => l.shotId));
        q.shotRows = q.shotRows.map((r) => (shots.has(r.id) && (!r.focalLength || r.focalLength === 'none') ? { ...r, focalLength: s.lens } : r));
    }
}

/**
 * STEP 1 (COVERAGE-PLAN.md §1b): what Coverage SAVES for a scene. Every margin line is a shot: a line with no
 * live shot row gets one (appended after the scene's last shot — nothing existing is renamed or moved; an old
 * saved size/lens moves into it, nothing is invented), linked by `shotId`. Then the copied name/size/lens are
 * dropped: the shot list holds them. Mutates the cloned project `q` (inside _mutate).
 */
/** STEP 1b: the copies an OPEN drops — only where the shot list holds them (lines with a live shot, and setups
 *  not made only of shot-less lines). Same split as `_settleCoverage(..., { addRows: false })`. */
function _keptOnOpen(c: cov.SceneCoverage, shots: readonly ShotRow[]): { lines: Set<string>; setups: Set<string> } {
    const lines = new Set(linesWithoutShot(c, shots).map((l) => l.id));
    const setups = new Set(c.setups.filter((s) => {
        const ls = c.lines.filter((l) => l.setupId === s.id);
        return ls.length > 0 && ls.every((l) => lines.has(l.id));
    }).map((s) => s.id));
    return { lines, setups };
}
function _openCopies(c: cov.SceneCoverage, shots: readonly ShotRow[]): boolean {
    const kept = _keptOnOpen(c, shots);
    return hasShotCopies({
        ...c,
        setups: c.setups.filter((s) => !kept.setups.has(s.id)),
        lines: c.lines.filter((l) => !kept.lines.has(l.id)),
    });
}

function _settleCoverage(
    q: Project, sceneId: string, next: cov.SceneCoverage, scriptLineIds?: readonly string[] | null,
    opts: { addRows?: boolean; prev?: cov.SceneCoverage } = {},
): void {
    // H-RT-6 (owner 2026-11-13): a write makes a shot row only for a margin line IT added or changed. A line that was
    // already shot-less and this write never touched stays as it was (re-block / a walk made "1D" nobody asked for).
    const touched = (lineId: string) => {
        if (!opts.prev) return true;
        const was = opts.prev.lines.find((l) => l.id === lineId);
        return !was || JSON.stringify(was) !== JSON.stringify(next.lines.find((l) => l.id === lineId));
    };
    if (opts.addRows !== false && opts.prev && !shotRowsToAdd(next, q.shotRows, scriptLineIds).every((a) => touched(a.lineId))) {
        const settled = _addRows(q, sceneId, next, scriptLineIds, touched);
        _settleCoverage(q, sceneId, settled, scriptLineIds, { addRows: false });
        return;
    }
    if (opts.addRows === false) {
        // STEP 1b: an OPEN path (seed / settle) — never makes shot rows. Copies are dropped only where the shot
        // list holds them (a line with a live shot); a line with no shot keeps its own size until the user acts.
        const kept = _keptOnOpen(next, q.shotRows);
        const stripped = stripShotCopies(next);
        q.coverage = {
            ...(q.coverage ?? {}),
            [sceneId]: {
                ...stripped,
                setups: stripped.setups.map((s) => (kept.setups.has(s.id) ? next.setups.find((o) => o.id === s.id)! : s)),
                lines: stripped.lines.map((l) => (kept.lines.has(l.id) ? next.lines.find((o) => o.id === l.id)! : l)),
            },
        };
        return;
    }
    q.coverage = { ...(q.coverage ?? {}), [sceneId]: stripShotCopies(_addRows(q, sceneId, next, scriptLineIds, () => true)) };
}

/** A new shot row for every shot-less margin line `want` picks, linked by `shotId` (mutates the cloned `q`). */
function _addRows(q: Project, sceneId: string, next: cov.SceneCoverage, scriptLineIds: readonly string[] | null | undefined,
    want: (lineId: string) => boolean): cov.SceneCoverage {
    const adds = shotRowsToAdd(next, q.shotRows, scriptLineIds).filter((a) => want(a.lineId));
    if (!adds.length) return next;
    const scene = q.scenes.find((s) => s.id === sceneId);
    let order = q.shotRows.filter((r) => r.sceneId === sceneId).reduce((m, r) => Math.max(m, r.order), -1);
    const shotOfLine = new Map<string, string>();
    for (const { lineId, fields } of adds) {
        const row = createShotRow(sceneId, ++order, _coverageShotAction(q, next.lines.find((l) => l.id === lineId)!, fields), {
            basedOnSceneRevision: scene?.revision ?? 1,
            ...fields,
        });
        q.shotRows.push(row);
        shotOfLine.set(lineId, row.id);
    }
    return { ...next, lines: next.lines.map((l) => (shotOfLine.has(l.id) ? { ...l, shotId: shotOfLine.get(l.id)! } : l)) };
}

/** The action words of a shot Coverage adds: what its margin line says. Only a line not on the script falls back to the size word. */
function _coverageShotAction(q: Project, line: CoverageLine, fields: Partial<ShotRow>): string {
    const script = q.concepts?.find((c) => c.id === q.selectedConceptId)?.screenplayDoc?.lines ?? [];
    return marginLineWords(line, script, Infinity) || (fields.shotFraming ? framingLabel(fields.shotFraming) : 'Shot');
}

/** The title Coverage wrote before 2026-12-03 ("Close-Up on Mara"): only to recognise rows saved with it. */
function _oldCoverageTitle(q: Project, fields: Partial<ShotRow>): string {
    const names = (fields.characterIds ?? []).map((id) => q.bibleEntities.find((e) => e.id === id)?.name).filter(Boolean);
    const size = fields.shotFraming ? framingLabel(fields.shotFraming) : 'Shot';
    return names.length ? `${size} on ${names.join(' and ')}` : size;
}

/** C10: apply one pure Story Bible op (lib/background-cast.ts) to the entity list. The op throws on a bad id. */
function _bible(
    set: (partial: Partial<ProjectStoreState>) => void,
    get: () => ProjectStoreState,
    op: (es: BibleEntity[]) => BibleEntity[],
): void {
    const p = get().project;
    if (!p) throw new Error('No project open.');
    const next = op(p.bibleEntities);
    _mutate(set, get, (q) => { q.bibleEntities = next; });
}

/** Emit an event to all listeners */
function _emit(listeners: Set<EventListener>, event: ProjectEvent): void {
    for (const listener of listeners) {
        try { listener(event); } catch (e) { console.warn('[project-store] Event listener error:', e); }
    }
}

/* ─── Utility: list all saved projects ─── */
export async function listSavedProjectIds(): Promise<string[]> {
    return getRepository().listProjectIds();
}

/* H10/KF-17 (2026-11-17): every Bell line carries the project open when it was posted (error-log-store reads it here). */
try {
    setBellProjectSource(() => { const id = useProjectStore.getState().project?.id; return id ? String(id) : null; });
} catch (e) { console.warn('[project-store] the Bell could not be told the open project (a test stand-in of the Bell?)', e); }
