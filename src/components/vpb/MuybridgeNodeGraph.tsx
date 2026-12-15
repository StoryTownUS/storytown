'use client';

import { mayUndo, rivalsOf, registerUndoDoor, answerUndoKey, undoKeyAnswered } from '@/lib/undo/undo-order';
import React, {
    useState, useCallback, useRef, useEffect, useMemo,
} from 'react';
import ReactDOM from 'react-dom';
import {
    ReactFlow,
    ReactFlowProvider,
    Background,
    BackgroundVariant,
    useEdgesState,
    applyNodeChanges,
    addEdge,
    ConnectionLineType,
    MarkerType,
    type Node,
    type Edge,
    type Connection,
    type OnNodesChange,
    type OnEdgesChange,
    type EdgeChange,
    type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { nodeKindForTool, TOOL_BY_KEY, getToolAvailability } from './tool-manifest';
import { getProviderConfig } from '@/lib/providerStore';
import { mediaCardType } from '@/components/vpb/ltx/media-export-door';
import { mediaRole } from '@/lib/bin-grouping';
import { guardCanvasTextSelection } from './muybridge-selection-guard';
// t_6269b885: `removedNodeIds` is the ONE-DOOR predicate for "what does this React Flow
// change batch actually drop?" — shared by the canvas remove path here so the undo
// snapshot and the edge sweep agree on the same id list (identity by id, never position).
import { removedNodeIds } from './muybridge-node-ops';
import { migrateOldUpscalers } from './old-upscaler-migration';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { isPictureHandle, migratePictureHandles, orderedPictureEdges, resolvePictureWires, applyTimelineRequest, onTimelineShotIndexes, persistGroupMembers, restoreGroupMembers, collapseGroupsOnLoad, unrerouteForSave } from './muybridge-wiring';
import { extraPictureSlot } from './change-card-facts';
import { resolveConnectionMeaning, nodeKindFromType, CONNECT_HUB_IN, CONNECT_HUB_OUT, isHubSourceHandle, cableKindForDrag, dropFromPointer, buildCompassConnection, resolveSideDrop, resolveToolInputConnection, isToolInputHandle, resolveToolDrop, CHANGE_HANDLES, cardRectFrom, UNREADABLE_DROP_MESSAGE, type ConnectNodeKind, type ConnectMeaning } from './muybridge-connect';
import { ToolDropContext, toolDropAtPoint, type ToolDropContextValue } from './ToolCardShell';
import { runFrameExport } from './muybridge-frame-export';
/* t_db1fc890 — the ONE live drag-line (compass-aware). The duplicate that used to sit in
   this file is deleted; the canvas draws the imported one. */
/* t_4b69e2f7 — the ONE dressEdge + its two readers live in `muybridge-edges.tsx` (exported), the
   same door the live drag-line uses. The STALE DUPLICATE that used to sit here is DELETED: it
   never stamped `mb-cuttable`, so the hover rule (red stroke + cut cursor — muybridge-nodes.css)
   never matched a live cable and hover-a-cable did nothing. Do NOT re-declare these here; a
   helper copy in this file silently wins over the import and the canvas goes dead again. */
import { KindConnectionLine, dressEdge } from './muybridge-edges';
import type { OnConnectEnd, NodeProps, NodeMouseHandler } from '@xyflow/react';

/* ── #51b / #67v6: Persisted wiring uses PERMANENT identity. ──
 * Runtime React Flow nodes still use positional ids (`shot-{index}` — full
 * runtime re-key is a later refactor), but everything PERSISTED (project
 * store, .storytown, what Finish reads) keys shot endpoints by shotRowId:
 * `shotrow-{shotRowId}`. Translation happens at the persistence boundary:
 * save = position → identity · restore = identity → current position.
 * A wire saved this way survives script edits — adding a shot in the
 * writing room can never re-route the cut. */

/* ═══════════════════════════════════════════════════════════════════════
   Step 5: CustomFramePickerOverlay — grab-scrubber overlay for exact frame.
   Reuses the same video-canvas extraction pattern as the card grab strip.
   ═══════════════════════════════════════════════════════════════════════ */
function CustomFramePickerOverlay({ videoUrl, onConfirm, onCancel }: {
    videoUrl: string;
    onConfirm: (frameDataUrl: string) => void;
    onCancel: () => void;
}) {
    const videoRef = React.useRef<HTMLVideoElement>(null);
    useCloseWhenCanvasHidden(true, onCancel);
    const [duration, setDuration] = React.useState(0);
    const [seekTime, setSeekTime] = React.useState(0);
    const [preview, setPreview] = React.useState<string | null>(null);
    const [grabbing, setGrabbing] = React.useState(false);

    // Update preview when seek changes
    React.useEffect(() => {
        if (!videoRef.current || duration <= 0) return;
        videoRef.current.currentTime = Math.min(seekTime, duration - 0.05);
    }, [seekTime, duration]);

    const handleGrab = React.useCallback(() => {
        const video = videoRef.current;
        if (!video || grabbing) return;
        setGrabbing(true);
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 360;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
            setPreview(dataUrl);
        }
        setGrabbing(false);
    }, [grabbing]);

    // ESC to cancel
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onCancel]);

    return ReactDOM.createPortal(
        <div className="muybridge-custom-frame-overlay" onClick={onCancel}>
            <div
                className="muybridge-custom-frame-overlay__content"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
            >
                <div className="muybridge-custom-frame-overlay__header">
                    <span className="muybridge-custom-frame-overlay__title">Pick a frame</span>
                    <button className="muybridge-custom-frame-overlay__cancel" onClick={onCancel}>Cancel</button>
                </div>

                <div className="muybridge-custom-frame-overlay__video-wrap">
                    <video
                        ref={videoRef}
                        src={videoUrl}
                        crossOrigin="anonymous"
                        muted
                        preload="auto"
                        className="muybridge-custom-frame-overlay__video"
                        onLoadedMetadata={() => { if (videoRef.current) setDuration(videoRef.current.duration); }}
                        onSeeked={handleGrab}
                    />
                </div>

                {duration > 0 && (
                    <div className="muybridge-custom-frame-overlay__controls">
                        <input
                            type="range"
                            className="muybridge-custom-frame-overlay__scrubber"
                            min={0}
                            max={duration}
                            step={0.02}
                            value={seekTime}
                            onChange={(e) => setSeekTime(Number(e.target.value))}
                        />
                        <span className="muybridge-custom-frame-overlay__time">{seekTime.toFixed(2)}s / {duration.toFixed(2)}s</span>
                    </div>
                )}

                {preview && (
                    <div className="muybridge-custom-frame-overlay__preview-row">
                        <img src={preview} alt="Preview" className="muybridge-custom-frame-overlay__preview" />
                    </div>
                )}

                <div className="muybridge-custom-frame-overlay__actions">
                    <button
                        className="muybridge-custom-frame-overlay__ok"
                        disabled={!preview}
                        onClick={() => { if (preview) onConfirm(preview); }}
                    >
                        Use this frame
                    </button>
                </div>
            </div>
        </div>,
        document.fullscreenElement ?? document.body,
    );
}

const SHOTROW_ID_PREFIX = 'shotrow-';

/** runtime `shot-{idx}` → persisted `shotrow-{rowId}` (non-shot ids pass through) */
function toPersistedId(runtimeId: string, idxToRow: Map<string, string>): string {
    return idxToRow.get(runtimeId) ?? runtimeId;
}

/** persisted `shotrow-{rowId}` → runtime `shot-{idx}` (returns null if the shot no longer exists) */
function toRuntimeId(persistedId: string, rowToIdx: Map<string, string>): string | null {
    if (!persistedId.startsWith(SHOTROW_ID_PREFIX)) return persistedId;
    return rowToIdx.get(persistedId) ?? null;
}

/* ── Cardinality law: single-input slots re-patch instead of double-patching. ──
 * A slot listed here accepts exactly ONE cable; a new cable into an occupied
 * slot RE-PATCHES (the old cable is removed, never two at once). Sequence is
 * also single-producer: ONE outgoing sequence cable per node. Shared by
 * onConnect (create-time) and the restore sanitizer (load-time) so the two can
 * never drift. NOTE: `pictures` is deliberately NOT here — a shot takes ANY
 * number of picture wires (that is exactly what makes it a Keyframes shot), and
 * neither is `chain-in`: THE CHAIN IS GONE (t_2f9dcdbe). */
const SINGLE_CONSUMER_INPUTS = new Set([
    'sequence-in',  // the timeline order — one predecessor
    'frame-in',     // image slot
    'image-in',     // A1 Phase 2: reframe node image slot
    'first', 'mid', 'last', // keyframe slots
    'prompt-in', 'prompt',  // prompt slots
    'sfx',          // audio slot
    // t_50fc8b6f: a shot has ONE sound (the link) — a second green cable re-patches the first,
    // exactly like a user expects when they change their mind. (`onConnect` also pruned this
    // by `meaningH === 'sound'`; the id is now in the general law so the AD door and the
    // load-time sanitizer prune it too — one rule, every door.)
    'audio-in',
]);

/* t_db1fc890 — the live drag-line lives in `muybridge-edges.tsx` and is IMPORTED below.
   The DUPLICATE that sat here (a second copy with no compass) is DELETED: the canvas was
   using the edges.tsx one anyway, so the two could only ever drift apart. */

import { DEFAULT_MUYBRIDGE_STATE } from '@/lib/imageTypes';
import type { MuybridgeState, TransitionState } from '@/lib/imageTypes';
import type { ShotDisplayInput } from '@/lib/shot-display';
import { getShotNumber } from '@/lib/shot-display';
import type { StoryScene } from '@/lib/types';
import { type ShotNodeData } from './MuybridgeShotNode';
import { type OutputNodeData } from './MuybridgeOutputNode';
import type { MotionTrackData } from './MuybridgeMotionTrackEditor';
import type { InpaintData } from './MuybridgeInpaintEditor';
import { sweepRetiredPictureTools } from './retired-picture-tools';
import { isCropRecipe, editResultName } from '@/lib/bin-naming';
import { type PromptNodeData, type EmotionNodeData, type FxNodeData, type ReframeNodeData, type TransitionNodeData } from './modifier-presets';
import { type StickyNoteData } from './MuybridgeStickyNote';
import MemoryHud from './MemoryHud';
import { CardPanelHost, panelFollow } from './CardPanel';
import type { CropPath } from '@/lib/schema';
import { type GroupNodeData } from './MuybridgeGroupNode';
import SmoothBezierEdge from './SmoothBezierEdge';
import { useUndoRedo } from './useUndoRedo';
import { resolveMediaUrl, resolveThumbUrl, getCachedMediaUrl, setCachedMediaUrl } from '@/lib/media-url-cache';
import { putMediaToBin } from '@/lib/bin-media';
import { MediaKey } from '@/lib/schema';
import { announceMenuOpen, onOtherMenuOpen } from '@/lib/menu-bus';
import { useProjectStore } from '@/stores/project-store';
import { mentionWords, type MentionLink } from '@/lib/bible-mentions';
import './muybridge-nodes.css';
import './muybridge-card-family.css';   // one look for every card (Glow Card, 6px corners, one width) — loaded last


/* ─── Types ─── */

interface ApprovedShot {
    shotIndex: number;
    shotLabel: string;
    approvedImageUrl: string;
    versionLetter: string;
    shotRowId?: string;
}

interface MuybridgeNodeGraphProps {
    orderedShots: ApprovedShot[];
    motionStates: MuybridgeState[];
    transitionStates: TransitionState[];
    shots?: ShotDisplayInput[];
    scenes?: StoryScene[];
    chainBreaks: Set<number>;
    cssAspect: string;
    transferSourceIndex: number | null;
    performanceVideos: Record<number, string>;
    /** Canonical shot label map from buildShotLabelMap */
    labelMap?: Map<string, string>;
    generatingPerfTransfer: Record<number, boolean>;
    onUpdateMotion: (shotIndex: number, updates: Partial<MuybridgeState>) => void;
    onGenerate: (shotIndex: number, extraPrompt?: string) => void;
    onGenerateKeyframed?: (
        firstImg: string | undefined,
        lastImg: string | undefined,
        midImg: string | undefined,
        outputNodeId: string,
        onStatus: (status: 'generating' | 'done' | 'error', videoUrl?: string | null, errorMsg?: string, clipMeta?: { label: string; takeLetter: string; mediaKey: string; videoUrl: string }) => void,
        prompt?: string,
        durationSeconds?: number,
        cameraMotion?: string,
        negativePrompt?: string,
        /** #72: Advanced panel values that reach the render (style LoRA, seed). */
        advanced?: { styleLora?: string; seed?: string; resolution?: string; upscaleFrom?: { videoKey?: string; videoUrl?: string } },
        /** #48: Shot-pair identity + source-take provenance for canonical transition registration */
        transitionContext?: {
            fromShotRowId?: string;
            toShotRowId?: string;
            containerSerial?: string;
            /** Frozen label of the "from" frame at generation time (e.g. "1A T2") */
            fromLabelAtGen?: string;
            /** Frozen label of the "to" frame at generation time (e.g. "1B T3") */
            toLabelAtGen?: string;
        },
        /** PER-NODE provider: the Output node's OWN data.providerId, threaded through so the
         *  POST body sends THIS node's model — never a shared/global panel value. */
        providerId?: string,
    ) => void;
    onRetake: (shotIndex: number, note: string) => void;
    onGenerateVoice: (shotIndex: number) => void;
    onGenerateSfx: (shotIndex: number) => void;
    onGenerateTalkingHead: (shotIndex: number) => void;
    onFocus: (shotIndex: number) => void;
    onStartTransfer: (shotIndex: number) => void;
    onApplyTransfer: (shotIndex: number) => void;
    onApplyTransferAll: () => void;
    onDuplicate: (shotIndex: number) => void;
    onRemove: (shotIndex: number) => void;
    onPerformanceUpload: (shotIndex: number, file: File) => void;
    onPerformanceRemove: (shotIndex: number) => void;
    onGeneratePerfTransfer: (shotIndex: number) => void;
    onToggleChainBreak: (shotIndex: number) => void;
    onSequenceChange?: (shotIndices: number[]) => void;
    onImportShot?: (imageDataUrl: string, label?: string) => void;
    onReorder: (fromIndex: number, toIndex: number) => void;
    // ComfyUI settings (passed from parent for bottom-bar display)
    isComfyProvider?: boolean;
    comfyQuality?: 'draft' | 'final';
    comfyFidelity?: number;
    comfySteps?: number;
    comfySeed?: number;
    comfyLoraStrength?: number;
    onComfyQualityChange?: (v: 'draft' | 'final') => void;
    onComfyFidelityChange?: (v: number) => void;
    onComfyStepsChange?: (v: number) => void;
    onComfySeedChange?: (v: number | undefined) => void;
    onComfyLoraStrengthChange?: (v: number) => void;
    comfyUpscale?: number;
    onComfyUpscaleChange?: (v: number) => void;
    comfyFp8?: boolean;
    onComfyFp8Change?: (v: boolean) => void;
    // #64: Floating chrome props (relocated from killed header)
    // viewMode toggle moved to AppHeader dropdown
    selectedVideoProvider?: string;
    videoProviders?: Array<{ id: string; name: string; desc: string; capabilities: string[]; available: boolean; resolutions?: string[]; durations?: number[] }>;
    /** True once the first /api/capabilities response has settled. Mirrored onto every
     *  Output node so a freshly-created node's dropdown shows "Loading providers…" instead
     *  of a premature "No providers available" while the fetch is still in flight. */
    videoProvidersLoaded?: boolean;
    onVideoProviderChange?: (id: string) => void;
    selectedResolution?: '720p' | '1080p' | '4k';
    onResolutionChange?: (r: '720p' | '1080p' | '4k') => void;
    // A1: Aspect ratio selector
    selectedAspectRatio?: string;
    onAspectRatioChange?: (ar: string) => void;
    generatedClips?: number;
    totalClips?: number;
    useFrameAnchor?: boolean;
    onToggleFrameAnchor?: () => void;
    onUpdateScene?: (sceneId: string, updates: Record<string, unknown>) => void;
    // #65: Provider-specific durations for the duration slider
    availableDurations?: number[];
    onToast?: (msg: string, type: 'success' | 'info' | 'warning' | 'error') => void;
    /** Ask the user a yes/no question. Used by the gold-cable delete:
     *  "Take shot B off the timeline?". May be async (StoryTown's own box,
     *  `askConfirm`) — the caller always waits for the answer before acting. */
    onConfirm?: (question: string) => boolean | Promise<boolean>;
}

/* ─── Extracted Components ─── */
import ComfySettingsPopover from './ComfySettingsPopover';
import GraphContextMenu, { type ContextMenuState } from './GraphContextMenu';
import { useTimelineSinkStore } from './ltx/timeline-sink';
import { useCanvasHidden, useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import { segmentMediaUrl } from './SegmentCard';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { isDraft, draftSegment, nameShots, DERIVED_VIDEO_JOBS, inputFactsOf, resolveJob, keepModelPick, keyframesFromWires, canonicalLength, canvasFieldsFromWires, isSoundJob, isSoundLinked, linkShotToSound, unlinkShots, jobFromInputs, type Segment } from '@/lib/segments';
import { modeFollowsInputs, effectivePick } from './ltx/segment-provider-pick';
import { JOB_LABEL } from '@/lib/capability-map';
import { pickAllowsJob } from './ltx/StoryTownMenuItems';
import { planWall, sizesByKind, fitViewportFor, ARRANGE_STAYS, assembleArrangedNodes, dropBelowFrames, boundsOfCards, fitZoomFor, isSpreadBoard, wrapBudgetFor, paneAspectOf, openViewDecision, MIN_CANVAS_ZOOM, ARRANGE_GAP, CARD_WIDTH, CARD_H_FALLBACK, seedShotX, type Viewport } from './muybridge-row-layout';
import { removeShot, takePendingFocus, takePendingCardFocus, registerModifierCardForClip, getGpuToolRunner, addSegmentVersion, registerStoryboardPictures, linkPictureToShot, getStoryboardPictures, registerCanvasPictureWirer, registerCanvasPictureReader, registerCanvasFrameExporter, registerCanvasArranger, readArrangeInputsAbove, writeArrangeInputsAbove, registerCanvasConnector, registerCanvasEdgeReader, registerCanvasPositionsReader, registerCanvasDisconnector, registerSoundCardPlacer, registerSoundCardReader, registerSoundCardMenuHandler, getSoundCardPlacer, getSoundTimelinePlacer, registerToolCardAdder, registerCardToolCardAdder, registerMergeOverAdder, registerToolCardRunDeps, registerCanvasCardDoors, getCanvasCardDoors, registerPictureToolDoor, type CanvasCardSpot, getClipKeyReader, type CanvasShotPictures, type SoundCardPayload } from '@/components/vpb/ltx/muybridge-handle';
import { newMatteNode, newMergeNode, newFinishingNode, newGradeNode } from './muybridge-node-factory';
import type { FinishingKind } from './finishing-cards';
import { planToolCardForClip, planToolCardForCard, planMergeOver, shotNodeForClip, TOOL_CARD_H } from './ltx/tool-card-door';
import { canvasCardKindOf, CARD_WORD } from './ltx/canvas-card-door';
import { clipKeyOfToolInput, type ClipKeyNode } from './ltx/tool-card-clip-key';
import { makeToolCardRunDeps, addCardNow, makeMergeOverAdder } from './ltx/tool-card-run-deps';
import { nodeTypes } from './canvas-node-types';
import { speedNodeTypes, useCanvasHover, CanvasHandlesContext, handlesByNode, lastFullSize, LOD_ZOOM, knownShapedSize } from './canvas-speed';
import { backfillMediaShapes } from '@/lib/media-shape';
import { soundClipIdOfPayload, soundLinkTargetOfNodeData, soundLinkEdgeData, type SoundCablePayload } from './muybridge-sound-link';
import { cutCableBetween, makeWaiter, cableMeaning } from './muybridge-disconnect';
import { buildSoundNode } from './muybridge-sound-card';
/* StoryTown's own yes/no box — see src/components/ui/confirm-host.tsx. NEVER window.confirm:
   that grey "localhost:3000 says" box FREEZES the whole page (it froze the AD + test browser live). */
import { askConfirm } from '@/components/ui/confirm-host';
import { timecode } from '@/lib/muybridge-sound';
import { EMOTIONS, FX_PRESETS } from './modifier-presets';
import { savedClipMedia, LTX_SAVED_EVENT } from './ltx/ltx-persist';
import { useSegments } from '@/stores/segment-store';
/* House rule (icons, owner 2026-10-26): toolbar icons are Iconly — NEVER a unicode glyph
   (today's + − ⊡ ⊠ ▶ read as the wrong thing, the ▶ as PLAY). Keys are type-checked; an
   unknown key is a console error + a fallback, so only ever use a key that exists in
   iconly-picks-data.ts. */
import { iconly } from '@/components/icons/iconly-component';
import { isToolCardDataWrite } from './tool-card-data-write';
import NewPictureTool from './NewPictureTool';
import { appToast } from '@/hooks/use-app-toast';
import { BIBLE_NODE_TYPE, BIBLE_DRAG_MIME, isBibleKind, type BibleCardKind, type BibleCardData } from './bible-canvas';
import { COVERAGE_NODE_TYPE, coverageCardState, type CoverageCardData } from './coverage-card';
import { PREVIS_NODE_TYPE, previsCardsToPlace, type PrevisCardData } from './previs-card';
import { lostLooseMessage } from '@/lib/coverage/lost-loose';
import { shotName, storyboardCodeOf } from '@/lib/assistant-director/ad-plain-names';
import { CABLE_IN, applyCables, cableSentence, cablesInto, isCableSourceType, planCable, planCableEdges, PLAN_EDGE, type CablePlan } from './canvas-cables';
import { segmentVideoPlan } from './ltx/shot-video-plan-now';
import { REFERENCE_TARGET_REFUSAL, REFERENCE_HANDLES } from './muybridge-connect';
import { visibleSpot, freeSpot, pictureCardHeight, PICTURE_CARD_W, NEW_CARD_H, type CardBox } from './new-picture';
import { knownStillSize } from '@/lib/bin-store';
/** realSize's one-per-task scan of drawn cards (open-speed 2026-11-13); dropped at the end of the task. */
let drawnCardsScan: Map<string, HTMLElement> | null = null;
/** The canvas's --card-w (a shot card's width, per project shape), read once per task by realSize. */
let cardWScan: number | null = null;
let cardHScan: number = CARD_H_FALLBACK;   // read with cardWScan (light-size round 2: modifier cards are --card-h tall)

/* ─── Node type registry ─── */
/* ── Story Town: where a node's playable media actually lives ──
   Shot cards keep it under data.motionState; clip/import cards at the top level.
   Single funnel for BOTH the "Add to timeline" menu gate and the action itself —
   checking only the top level is why clip cards never showed the item. */
/* AD-DOOR-1: a card id that never repeats. The menu's old `${kind}-${Date.now()}` is kept as the shape
   (logs and the shot/segment guards key on the prefix), but two cards made in the same millisecond — the AD
   adds several in one step — would have shared an id, and React Flow keys on it (identity by id). */
let lastCardStamp = 0;
export function freshCardId(kind: string): string {
    const now = Date.now();
    lastCardStamp = now > lastCardStamp ? now : lastCardStamp + 1;
    return `${kind}-${lastCardStamp}`;
}

function nodeMedia(data: unknown) {
    const d = (data ?? {}) as Record<string, unknown>;
    const ms = (d.motionState ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
    const video = str(d.videoUrl) ?? str(ms.videoUrl) ?? str(ms.talkingHeadUrl) ?? str(d.performanceVideo);
    const audio = str(d.audioUrl) ?? str(d.sfxUrl) ?? str(ms.audioUrl) ?? str(ms.sfxUrl);
    const videoKey = str(d.videoKey) ?? str(d.mediaKey) ?? str(ms.videoKey);
    const audioKey = str(d.audioKey) ?? str(ms.audioKey);
    return { video, audio, videoKey, audioKey, has: !!(video || audio || videoKey || audioKey) };
}

/** Does this canvas node (a `segment-<id>` shot card) have sound linked? Used to enable/disable the
 *  "Export audio" row on a shot card's menu — identity by id, never array position. */
function isSoundLinkedNode(nodeId: string, segments: readonly Segment[]): boolean {
    if (!nodeId.startsWith('segment-')) return false;
    const id = nodeId.replace(/^segment-/, '');
    const seg = segments.find((s) => s.id === id);
    return !!seg && isSoundLinked(seg);
}

/* ── t_50fc8b6f: A GREEN CABLE MEANS THE TIMELINE LINK — ONE meaning, TWO doors ────────────────
   The owner: a green cable from a sound card into a shot means "use this sound". That meaning
   already exists as the shot's TIMELINE LINK (`Segment.source = {kind:'sound', clipId}` +
   `soundUnlinked`), written by `linkShotToSound`/`unlinkShots` in `@/lib/segments` — the SAME
   door the timeline clip menu's Link/Unlink uses. So the wire calls it TOO: the wire and the
   timeline link are ONE truth, never two.

   Honesty: a card whose piece has NO source clip (a Bin drag / a fresh import — there is no clip
   to link to yet) is REFUSED, out loud, and the edge is kept with a recorded reason so the user
   can see WHY the green light is on with no link behind it. Same when the shot isn't a card.
   Returns a value, never a silent no-op. */
function applySoundCableLink(
    sourceNode: { id: string; type?: string; data?: unknown } | undefined,
    targetNode: { id: string; type?: string; data?: unknown } | undefined,
): { link: { clipId: string; mediaKey: string | null; label: string } | null; refuse: string | null } {
    const segId = soundLinkTargetOfNodeData((targetNode?.data ?? null) as Record<string, unknown> | null);
    if (!segId) return { link: null, refuse: 'That cable needs a shot card at the other end (a green cable means “use this sound”).' };
    const payload = (sourceNode?.data ?? null) as SoundCablePayload | null;
    const clipId = soundClipIdOfPayload(payload);
    if (!clipId) {
        return {
            link: null,
            refuse: 'This sound isn’t on the timeline yet, so there is nothing to link the shot to — put it on the timeline first (its ⋯ menu → Add on new track), then cable it.',
        };
    }
    const st = useSegments.getState();
    const seg = st.segments.find((s) => s.id === segId);
    if (!seg) return { link: null, refuse: 'That shot is gone — the cable was not made.' };
    // ONE door: the SAME function the timeline clip menu's Link uses. Never a second write.
    const next = linkShotToSound(seg, { clipId, sourceIn: payload?.sourceIn ?? undefined });
    // owner GO 2026-11-14: the sound is an INPUT — the mode follows it on the model the card shows (never a swap).
    st.update(seg.id, modeFollowsInputs(seg, { source: next.source, soundUnlinked: false }, undefined, { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength }));
    return { link: { clipId, mediaKey: payload?.mediaKey ?? null, label: String(payload?.label ?? seg.prompt ?? 'Sound') }, refuse: null };
}

/* t_4b69e2f7 — `edgesTouching` / `selectedNodeIds` were built only for the toolbar's WIDE
 * cut (the `cut-selected` command + its enable state). That door is deleted (owner
 * 2026-10-26): you cut ONE cable by hovering it (red + cut pointer) and clicking, so there
 * is no selection-wide cut to wire up. Do not re-add a helper pair for a toolbar button. */

/** Signature of the wires that touch shot cards — the shot-card data effect reruns only when these change. */
function edgesKeyForSegments(edges: Edge[]): string {
    return edges.filter(e => e.target.startsWith('segment-') || e.source.startsWith('segment-'))
        .map(e => `${e.source}:${e.sourceHandle}>${e.target}:${e.targetHandle}`).sort().join('|');
}

/* Canvas zoom + Arrange — a copy of the Story Bible's canvas controls (same buttons, same glyphs),
 *  the owner 2026-10-17: "use that style, it looks better". Talks to the canvas
 *  through the same 'muybridge:menu' event the top menus use.
 *
 *  Arrange is ONE click → the storyboard wall (owner 2026-11-13: no Timeline/Grid/Stack/Fan
 *  presets, no menu — "it's one kind of organization, just different directions").
 *  A small direction arrow beside it (t_4b69e2f7 — an Iconly glyph, not the old ▲/▼
 *  unicode) sets the DIRECTION — inputs above (default) or below their shots — and re-arranges at
 *  once; the choice is remembered per project. */
/* The Iconly components the toolbar paints (module scope — one component per key, cached by
 *  `iconly()`). Each is sized by `.st-canvas-ctrl__icon` / `.st-canvas-ctrl__icon--send` in
 *  st-design.css: the iconly <img> carries inline width/height, so those rules need !important
 *  (the same TRAP as `.mb-zone__icon` in muybridge-card-zones.css). */
const ZoomInIcon = iconly('zoomIn');
const ZoomOutIcon = iconly('zoomOut');
const FitViewIcon = iconly('fullScreen');
const ArrangeIcon = iconly('arrange');
const SendToTimelineIcon = iconly('menuAddTimeline');
/* t_4b69e2f7 — the direction toggle's arrow. Iconly has no up/down arrow pick (`angle` is the one
 *  arrow-ish glyph in the set; `prev`/`next` read Left/Right and would lie about the direction), so
 *  we paint `angle` and let CSS rotate it upright (-45deg for above, +45deg for below — see the
 *  `.st-canvas-dir[data-dir=...]` rules in st-design.css). */
const ArrangeDirIcon = iconly('angle');

/**
 * `CanvasCornerControls` — the canvas's corner toolbar (zoom / fit / arrange / direction / send).
 *
 * Presentational on purpose: it dispatches every action on the `muybridge:menu` window event
 * (the SAME bus the editor's top menus + the AD use) and reads no canvas store, so it renders
 * with no React Flow provider around it.
 */
export function CanvasCornerControls() {
    const send = (cmd: string) => window.dispatchEvent(new CustomEvent('muybridge:menu', { detail: cmd }));
    // The current DIRECTION, mirrored from localStorage so the arrow shows the right way. The
    // graph owns the truth; this component re-reads it whenever it (or a menu event) changes.
    const [above, setAbove] = useState(() => readArrangeInputsAbove());
    useEffect(() => {
        const onChanged = () => setAbove(readArrangeInputsAbove());
        window.addEventListener('muybridge:arrange-changed', onChanged);
        return () => window.removeEventListener('muybridge:arrange-changed', onChanged);
    }, []);
    const flip = () => send('arrange-flip');
    return (
        <div className="st-canvas-ctrls" role="group" aria-label="Canvas">
            <button type="button" className="st-canvas-ctrl" title="Zoom in" aria-label="Zoom in" onClick={() => send('zoom-in')}>
                <ZoomInIcon className="st-canvas-ctrl__icon" />
            </button>
            <button type="button" className="st-canvas-ctrl" title="Zoom out" aria-label="Zoom out" onClick={() => send('zoom-out')}>
                <ZoomOutIcon className="st-canvas-ctrl__icon" />
            </button>
            <button type="button" className="st-canvas-ctrl" title="Fit view" aria-label="Fit view" onClick={() => send('fit')}>
                <FitViewIcon className="st-canvas-ctrl__icon" />
            </button>
            <div className="st-canvas-arrange-wrap" style={{ position: 'relative', display: 'inline-flex' }}>
                <button
                    type="button"
                    className="st-canvas-ctrl"
                    title="Arrange cards (storyboard wall)"
                    aria-label="Arrange cards (storyboard wall)"
                    onClick={() => send('arrange')}
                ><ArrangeIcon className="st-canvas-ctrl__icon" /></button>
                {/* t_4b69e2f7 — the toolbar SCISSORS BUTTON is GONE (owner 2026-10-26: "We don't
                    need a button that says cut the cables for the selected cards. What we need:
                    once I connect a cable and I HOVER over it — blue or gold — the cable becomes
                    RED and the hover icon is the SCISSORS."). Cutting is per-CABLE now: hover a
                    cable → red + cut pointer, click → cut. Do NOT add a selection-wide cut button
                    back; the door is a click on the cable itself. */}
                {/* DIRECTION: the arrow points the way the inputs WILL go (inputs above = up arrow).
                    The glyph is Iconly `angle` (see ArrangeDirIcon above) rotated by CSS on `data-dir`;
                    title + onClick + the orange accent are unchanged. */}
                <button
                    type="button"
                    className="st-canvas-ctrl st-canvas-dir"
                    title={above ? 'Inputs above their shots (click for below)' : 'Inputs below their shots (click for above)'}
                    aria-label={above ? 'Inputs above their shots' : 'Inputs below their shots'}
                    data-dir={above ? 'above' : 'below'}
                    onClick={flip}
                ><ArrangeDirIcon className="st-canvas-ctrl__icon" /></button>
            </div>
            {/* SEND TO TIMELINE (t_ef5e877f): the SELECTION button. Sends every selected SHOT card
                to the timeline in one go (mode 'end' — after the last clip; one undo step). It only
                dispatches the command — the graph owns the selection and the door, so this stays the
                same thin button as the zoom/arrange ones. Nothing selected → a loud toast, never a
                silent no-op. */}
            <button
                type="button"
                className="st-canvas-ctrl"
                title="Send the selected shot cards to the timeline (after the last clip)"
                aria-label="Send the selected shot cards to the timeline"
                onClick={() => send('send-to-timeline')}
            ><SendToTimelineIcon className="st-canvas-ctrl__icon st-canvas-send-icon" /></button>
        </div>
    );
}

/* The registered card types live in ./canvas-node-types.ts (ONE CARD lock enumerates them). */
// Canvas SPEED (2026-11-13): every card type wears the ONE light shell + video gate (canvas-speed.tsx);
// a group is a frame around other cards, so it stays as it is.
const speedTypes = speedNodeTypes(nodeTypes as Record<string, React.ComponentType<NodeProps>>, ['groupNode']);

const edgeTypes = {
    smoothBezier: SmoothBezierEdge,
};

/* ponytail: React Flow's StoreUpdater writes every one of these props into its zustand
   store on each render. Passing fresh object/array literals meant a new identity every
   render → setState → render → setState, which is where "Maximum update depth exceeded"
   was coming from. Module scope freezes the identity. Keep new literal props out of the
   JSX below. */
const SNAP_GRID: [number, number] = [20, 20];
const FIT_VIEW_OPTIONS = { padding: 0.15, maxZoom: 1 };
/* ⚠️ `minZoom` is `MIN_CANVAS_ZOOM` (imported from the layout engine, 0.02) — NOT 0.1 (t_f8ddfbc4).
   At 0.1 a ~1900 px viewport spans 19 000 flow px, less than the live v1.98 board (segments at
   x 0–10 k, the loose storyboard row past 32 k), so `fitView` hit the floor and showed only PART
   of the canvas: "Fit View doesn't show all the cards; a section on one side, another on the
   other" (owner 2026-10-29). The floor only widens how far OUT you may zoom — clicking Fit View
   is still the only thing that goes there. */
const DELETE_KEY_CODE = ['Delete', 'Backspace'];  // M3.2h: Mac "delete" key sends Backspace
const PRO_OPTIONS = { hideAttribution: true };

/* ─── Constants ─── */
const NODE_WIDTH = 280;          // ⚠️ the NODE's own default box — NOT a card's real width
/* t_8f911c2c: the seed step is the REAL card width (the 480 family) + the shared Arrange gap —
   NEVER `NODE_WIDTH + NODE_GAP_X` (420), which left 60px of OVERLAP on a 480px card. The pair
   lives in the layout engine so the canvas, the AD door and the seeding can't drift. */
const NODE_GAP_X = ARRANGE_GAP.x;
const SEED_STEP = CARD_WIDTH + NODE_GAP_X;   // 480 + 120 = 600
const NODE_Y = 60;
const EDGE_COLOR = 'rgba(255,215,0,0.45)';
const EDGE_BROKEN_COLOR = 'rgba(255,100,100,0.4)';
const LAYOUT_STORAGE_PREFIX = 'muybridge-layout-';
/** Retired Arrange preset commands (2026-11-13) — still accepted on the bus, all do the ONE wall. */
const ARRANGE_OLD_CMDS = new Set(['arrange-timeline', 'arrange-grid', 'arrange-stack', 'arrange-fan', 'arrange-row', 'arrange-column', 'arrange-storyboard', 'arrange-last']);
/* Arrange's remembered DIRECTION (inputs-above is the default) is read and written through the
   HANDLE (muybridge-handle.ts) — ONE rule, shared by the canvas and the AD's `arrangeCanvas` tool.
   The key is PER PROJECT (the active project id), per owner 2026-10-25. There is no preset to
   remember any more (2026-11-13); the old preset key is ignored. */
// #55: Debug flag — gate verbose logging. Enable via: localStorage.setItem('DEBUG_MUYBRIDGE', '1')
const DEBUG_MUYBRIDGE = typeof window !== 'undefined' && localStorage.getItem('DEBUG_MUYBRIDGE') === '1';

/* ── M1-fix1: shallow scalar equality for MuybridgeState (future-proof — new fields auto-covered) ── */
const MOTION_SKIP_KEYS = new Set(['clipHistory', 'clipPackage', 'imageHistory', 'videoVersions', 'videoVersionMeta']);
function motionScalarsEqual(a?: MuybridgeState, b?: MuybridgeState): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
        if (MOTION_SKIP_KEYS.has(k)) continue;
        if ((a as any)[k] !== (b as any)[k]) return false;
    }
    return true;
}

/* ─── Graph inner (needs ReactFlowProvider parent) ─── */
function MuybridgeGraph(props: MuybridgeNodeGraphProps) {
    const canvasHidden = useCanvasHidden();   // Preview showing: canvas mounted but hidden
    const canvasHiddenRef = useRef(canvasHidden);
    canvasHiddenRef.current = canvasHidden;
    const {
        orderedShots, motionStates, shots, chainBreaks,
        cssAspect, transferSourceIndex, performanceVideos, generatingPerfTransfer,
        labelMap,
        onUpdateMotion, onGenerate, onGenerateKeyframed, onRetake, onGenerateVoice, onGenerateSfx,
        onGenerateTalkingHead, onFocus, onStartTransfer, onApplyTransfer,
        onApplyTransferAll, onDuplicate, onRemove, onPerformanceUpload,
        onPerformanceRemove, onGeneratePerfTransfer, onToggleChainBreak,
        onSequenceChange, onImportShot,
    } = props;

    /* ── Collect connected prompt text from graph edges ── */
    const collectConnectedPrompts = useCallback((shotNodeId: string, currentEdges: any[], currentNodes: any[]): string => {
        const parts: string[] = [];
        // BFS: find all nodes connected to this shot's prompt-in
        const visited = new Set<string>();
        const queue: string[] = [shotNodeId];
        visited.add(shotNodeId);

        // Also check for frame-in connections (frame pass-through)
        const frameInEdges = currentEdges.filter(
            (e: any) => e.target === shotNodeId && e.targetHandle === 'frame-in'
        );
        if (frameInEdges.length > 0) {
            const sourceHandles = frameInEdges.map((e: any) => e.sourceHandle).join(', ');
            parts.push(`maintain visual continuity with connected reference frame (${sourceHandles}), consistent lighting, color palette, and composition`);
        }

        while (queue.length > 0) {
            const nodeId = queue.shift()!;
            // Find all edges where this node is the target and the targetHandle is prompt-in
            const incomingPromptEdges = currentEdges.filter(
                (e: any) => e.target === nodeId && (e.targetHandle === 'prompt-in' || e.targetHandle === 'fx-in')
            );
            for (const edge of incomingPromptEdges) {
                const sourceId = edge.source;
                if (visited.has(sourceId)) continue;
                visited.add(sourceId);

                const sourceNode = currentNodes.find((n: any) => n.id === sourceId);
                if (!sourceNode) continue;

                if (sourceNode.type === 'promptNode' && sourceNode.data?.text) {
                    parts.push(sourceNode.data.text);
                } else if (sourceNode.type === 'fxNode') {
                    // Import the FX presets lookup
                    const presetId = sourceNode.data?.presetId;
                    // We inline a simple lookup here since FX presets export their prompt
                    const FX_PROMPT_MAP: Record<string, string> = {
                        'warm-grade': 'warm color grading, golden hour tones, amber highlights',
                        'cool-grade': 'cool blue color grading, teal and cyan tones',
                        'noir': 'high contrast black and white, film noir, chiaroscuro',
                        'bleach-bypass': 'bleach bypass effect, reduced saturation, high contrast',
                        'teal-orange': 'Hollywood teal and orange color grading',
                        'rain': 'heavy rainfall, wet reflective surfaces, overcast sky',
                        'snow': 'gentle snowfall, frost-covered surfaces, winter',
                        'fog': 'thick atmospheric fog, volumetric mist, diffused light',
                        'storm': 'dramatic thunderstorm, lightning, dark ominous clouds',
                        'bokeh': 'shallow depth of field, beautiful bokeh, creamy out-of-focus',
                        'lens-flare': 'cinematic lens flare, anamorphic streaks',
                        'tilt-shift': 'tilt-shift miniature effect, selective focus',
                        'grain-35': 'authentic 35mm film grain, organic noise',
                        'super8': 'vintage Super 8mm film look, heavy grain, light leaks',
                        'vhs': 'VHS tape effect, scan lines, color bleeding',
                        'golden-hour': 'golden hour lighting, warm amber sunlight, long shadows',
                        'neon': 'vibrant neon lighting, cyberpunk glow, magenta and cyan',
                        'candlelight': 'warm candlelight illumination, flickering, deep shadows',
                    };
                    if (presetId && FX_PROMPT_MAP[presetId]) {
                        parts.push(FX_PROMPT_MAP[presetId]);
                    }
                } else if (sourceNode.type === 'emotionNode') {
                    const emotionId = sourceNode.data?.emotionId;
                    const intensity = sourceNode.data?.intensity ?? 1;
                    if (emotionId) {
                        const intensityWord = intensity >= 3 ? 'intense ' : intensity >= 2 ? '' : 'subtle ';
                        parts.push(`${intensityWord}${emotionId} facial expression`);
                    }
                }
                // Continue BFS for upstream modifier nodes
                queue.push(sourceId);
            }
        }
        return parts.join(', ');
    }, []);

    const rfInstance = useRef<ReactFlowInstance | null>(null);
    const canvasRef = useRef<HTMLDivElement>(null);
    // Refs for stable onGenerate closure (avoids capturing nodes/edges state in buildShotData)
    const nodesRef = useRef<Node[]>([]);
    const edgesRef = useRef<Edge[]>([]);
/* AD-8/AD-9: the picture a wired node carries, as a durable MediaKey — the ONE resolver used BOTH
   by the wiring pass (which derives `keyframes` + the shot's job) and by the graph's registered
   picture reader (`registerCanvasPictureReader`, read by the AD's `setShotPicture`). Two readers,
   one rule: never let the door and the pass disagree about what is plugged into a shot.

   HOUSE LAW (durable media, AD-9): this returns a MediaKey or nothing — NEVER a display URL.
   `approvedImageUrl` / `imageUrl` / `croppedUrl` are blob:/data: runtime URLs; a key built from
   them changes on every reload (live bug: `readShotPictures` returned
   `{first:"blob:http://localhost:3000/…"}`, so the AD's own picture lookup could not recognise the
   picture it had just wired and a second wire looked like a replacement). The durable names are
   `mediaKey` / `croppedMediaKey` / `extractedFrameKeys`; a node that carries only a URL has no
   key, and the caller must SEE that (undefined) rather than get a URL that dies on reload. */
function isDurableKey(v: unknown): v is string {
    return typeof v === 'string' && !!v && !/^(blob:|data:)/.test(v);
}
function pictureKeyOfNode(nodesNow: readonly Node[], nodeId: string, handle: string | null | undefined): string | undefined {
    const n = nodesNow.find(x => x.id === nodeId);
    const sd = (n?.data ?? {}) as Record<string, unknown>;
    if (n?.type === 'segmentNode') return undefined;            // a shot's frames leave as EXPORTED picture cards
    // A STORYBOARD card's picture is its row's saved picture (`shotRows[].media.imageRef`, by
    // shotRowId — the same path the auto-wire effect and `storyboardPictures` use). Before this
    // the card resolved to NO key, so every blue cable from a storyboard card carried "nothing"
    // and the wiring pass wiped the shot's picture (live, 2026-10-25, after reload).
    if (n?.type === 'cardNode') {
        const rowId = sd.shotRowId as string | undefined;
        const ref = rowId ? useProjectStore.getState().project?.shotRows?.find(r => r.id === rowId)?.media?.imageRef : undefined;
        return isDurableKey(ref) ? ref : undefined;
    }
    // Per-frame durable keys (a video node's extracted keyframes) beat the node-wide key.
    const efk = sd.extractedFrameKeys as { first?: string; last?: string } | undefined;
    if (handle === 'last-frame' && isDurableKey(efk?.last)) return efk!.last;
    if (isDurableKey(efk?.first)) return efk!.first;
    for (const k of ['mediaKey', 'croppedMediaKey', 'videoKey'] as const) {
        if (isDurableKey(sd[k])) return sd[k] as string;
    }
    return undefined;                                          // a URL-only node has no durable key
}
    const setNodesRef = useRef<React.Dispatch<React.SetStateAction<Node[]>> | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    // New picture (right-click → New picture): the Image tool open EMPTY; the spot it lands at.
    const [newPictureAt, setNewPictureAt] = useState<{ x?: number; y?: number; refs?: Array<{ mediaKey: string; label: string }>; prompt?: string; mentions?: MentionLink[] } | null>(null);
    // Wire frame-picker: click an image wire → glow + menu of frames (with thumbnails).
    const [frameMenu, setFrameMenu] = useState<{
        edgeId: string; x: number; y: number;
        frames: { first?: string; mid?: string; last?: string }; still?: string; grabbed?: string;
        current: string; isVideo: boolean;
    } | null>(null);
    // Step 5: Custom frame picker — grab-scrubber overlay for an exact frame from a clip
    const [customPicker, setCustomPicker] = useState<{
        edgeId: string; sourceNodeId: string; videoUrl: string;
    } | null>(null);
    const [outputCounter, setOutputCounter] = useState(0);
    const clipboardRef = useRef<Array<{ type: string; position: { x: number; y: number }; data: Record<string, unknown> }>>([]);
    const importFileRef = useRef<HTMLInputElement>(null);
    const [showShortcuts, setShowShortcuts] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [showSearch, setShowSearch] = useState(false);
    const [lockedNodes, setLockedNodes] = useState<Set<string>>(new Set());
    // Arrange has ONE layout (Row, timeline order) — there is no layout mode to hold (t_b894cf47).
    const [spacingMultiplier] = useState(1.5);
    // #64: floating chrome state (Tools drawer removed 2026-10-16)
    // ── Bin drawer state removed — Bin is now global (PipelineLayout) ──
    const [showModelDropdown, setShowModelDropdown] = useState(false);
    const modelDropdownRef = useRef<HTMLDivElement>(null);
    const [showFormatDropdown, setShowFormatDropdown] = useState(false);
    const formatDropdownRef = useRef<HTMLDivElement>(null);

    const toggleNodeLock = useCallback((nodeId: string) => {
        setLockedNodes(prev => {
            const next = new Set(prev);
            if (next.has(nodeId)) next.delete(nodeId);
            else next.add(nodeId);
            return next;
        });
    }, []);



    // ── Bin: toggle/send-to-canvas logic moved to PipelineLayout ──


    // #64: Close model dropdown on click-outside
    useEffect(() => {
        if (!showModelDropdown) return;
        const handler = (e: MouseEvent) => {
            if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target as globalThis.Node)) {
                setShowModelDropdown(false);
            }
        };
        const timeout = setTimeout(() => document.addEventListener('mousedown', handler), 10);
        return () => { document.removeEventListener('mousedown', handler); clearTimeout(timeout); };
    }, [showModelDropdown]);

    // Close format dropdown on click-outside
    useEffect(() => {
        if (!showFormatDropdown) return;
        const handler = (e: MouseEvent) => {
            if (formatDropdownRef.current && !formatDropdownRef.current.contains(e.target as globalThis.Node)) {
                setShowFormatDropdown(false);
            }
        };
        const timeout = setTimeout(() => document.addEventListener('mousedown', handler), 10);
        return () => { document.removeEventListener('mousedown', handler); clearTimeout(timeout); };
    }, [showFormatDropdown]);

    /* t_942a0de1 — the Alt-key "disconnect cursor" tracker is GONE with `altHeld`: the cut
       cursor is now a plain `:hover` on the cable (no key held), and a plain click cuts.
       Don't re-add a key tracker to tier the cable cursor — see the CSS TRAP. */

    /* ── M1-fix2: keep latest handlers in a ref so stable callbacks always dispatch to current state ── */
    const handlersRef = useRef({
        onUpdateMotion, onGenerate, onRetake, onGenerateVoice, onGenerateSfx,
        onGenerateTalkingHead, onFocus, onStartTransfer, onApplyTransfer, onApplyTransferAll,
        onDuplicate, onRemove, onPerformanceUpload, onPerformanceRemove, onGeneratePerfTransfer,
        onToggleChainBreak,
    });
    useEffect(() => {
        handlersRef.current = {
            onUpdateMotion, onGenerate, onRetake, onGenerateVoice, onGenerateSfx,
            onGenerateTalkingHead, onFocus, onStartTransfer, onApplyTransfer, onApplyTransferAll,
            onDuplicate, onRemove, onPerformanceUpload, onPerformanceRemove, onGeneratePerfTransfer,
            onToggleChainBreak,
        };
    });

    /* ── Build shared callback data (stable ref so node data doesn't thrash) ── */
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const callbacks = useMemo(() => ({
        onChange:               (si: number, u: Partial<MuybridgeState>) => handlersRef.current.onUpdateMotion(si, u),
        onGenerate:             (si: number, extra?: string) => handlersRef.current.onGenerate(si, extra),
        onRetake:               (si: number, note: string) => handlersRef.current.onRetake(si, note),
        onGenerateVoice:        (si: number) => handlersRef.current.onGenerateVoice(si),
        onGenerateSfx:          (si: number) => handlersRef.current.onGenerateSfx(si),
        onGenerateTalkingHead:  (si: number) => handlersRef.current.onGenerateTalkingHead(si),
        onFocus:                (si: number) => handlersRef.current.onFocus(si),
        onStartTransfer:        (si: number) => handlersRef.current.onStartTransfer(si),
        onApplyTransfer:        (si: number) => handlersRef.current.onApplyTransfer(si),
        onApplyTransferAll:     () => handlersRef.current.onApplyTransferAll(),
        onDuplicate:            (si: number) => handlersRef.current.onDuplicate(si),
        onRemove:               (si: number) => handlersRef.current.onRemove(si),
        onPerformanceUpload:    (si: number, f: File) => handlersRef.current.onPerformanceUpload(si, f),
        onPerformanceRemove:    (si: number) => handlersRef.current.onPerformanceRemove(si),
        onGeneratePerfTransfer: (si: number) => handlersRef.current.onGeneratePerfTransfer(si),
        onToggleChainBreak:     (si: number) => handlersRef.current.onToggleChainBreak(si),
    }), []); // stable identity — wrappers dispatch to handlersRef.current (always fresh)

    /* ── Stable onGenerate that reads nodes/edges from refs (avoids closure churn) ── */
    const stableOnGenerate = useCallback((shotIndex: number) => {
        const shotNodeId = `shot-${shotIndex}`;
        const extra = collectConnectedPrompts(shotNodeId, edgesRef.current, nodesRef.current);
        callbacks.onGenerate(shotIndex, extra || undefined);
    }, [collectConnectedPrompts, callbacks]);

    /* ── Stable fallback motionState cache — avoids creating new objects on every render ── */
    const fallbackMotionCache = useRef<Map<number, MuybridgeState>>(new Map());
    const getStableMotionState = useCallback((shotIndex: number): MuybridgeState => {
        const found = motionStates.find(s => s.shotIndex === shotIndex);
        if (found) return found;
        let cached = fallbackMotionCache.current.get(shotIndex);
        if (!cached) {
            cached = { ...DEFAULT_MUYBRIDGE_STATE, shotIndex };
            fallbackMotionCache.current.set(shotIndex, cached);
        }
        return cached;
    }, [motionStates]);

    // M3.2k HOTFIX: stable frame-flow callbacks declared BEFORE buildShotData.
    // Uses setNodesRef (not setNodes directly) to avoid the TDZ — buildShotData runs
    // in the initialNodes useMemo, before setNodes exists.
    const onFramesExtracted = useCallback((shotId: string, frames: { first?: string; mid?: string; last?: string }) => {
        setNodesRef.current?.(prev => prev.map(n =>
            n.id === shotId ? { ...n, data: { ...n.data, extractedFrames: frames } } : n
        ));
    }, []);
    const onGrabFrame = useCallback((shotId: string, frame: string) => {
        setNodesRef.current?.(prev => prev.map(n =>
            n.id === shotId ? { ...n, data: { ...n.data, grabbedFrame: frame } } : n
        ));
    }, []);

    // Phase A2: ref-forward for handleAddModifierFromCard (defined after buildShotData)
    const addModifierRef = useRef<((cardNodeId: string, toolKey: string, opts?: { sourceHandle?: string; toolParams?: Record<string, unknown> }) => string | void) | undefined>(undefined);

    /* ── Initial nodes ── */
    const buildShotData = useCallback((shot: ApprovedShot, i: number): ShotNodeData => {
        const motionState = getStableMotionState(shot.shotIndex);
        const shotDef = shots?.find(s => getShotNumber(s) === shot.shotIndex + 1);
        return {
            shotIndex: shot.shotIndex,
            shotLabel: shot.shotLabel,
            shotCode: shot.shotRowId && labelMap ? labelMap.get(shot.shotRowId) : undefined,
            approvedImageUrl: shot.approvedImageUrl,
            versionLetter: shot.versionLetter,
            cssAspect,
            shotRowId: shot.shotRowId,
            motionState,
            shot: shotDef,
            performanceVideo: performanceVideos[shot.shotIndex],
            isFirst: i === 0,
            isLast: i === orderedShots.length - 1,
            transferMode: transferSourceIndex !== null,
            isTransferSource: transferSourceIndex === shot.shotIndex,
            isChainBroken: chainBreaks.has(shot.shotIndex),
            isGeneratingPerfTransfer: !!generatingPerfTransfer[shot.shotIndex],
            onToggleChainBreak: i > 0 ? callbacks.onToggleChainBreak : undefined,
            onChange: callbacks.onChange,
            onGenerate: stableOnGenerate,
            onRetake: callbacks.onRetake,
            onGenerateVoice: callbacks.onGenerateVoice,
            onGenerateSfx: callbacks.onGenerateSfx,
            onGenerateTalkingHead: callbacks.onGenerateTalkingHead,
            onFocus: callbacks.onFocus,
            onStartTransfer: callbacks.onStartTransfer,
            onApplyTransfer: callbacks.onApplyTransfer,
            onApplyTransferAll: callbacks.onApplyTransferAll,
            onDuplicate: callbacks.onDuplicate,
            onRemove: callbacks.onRemove,
            onPerformanceUpload: callbacks.onPerformanceUpload,
            onPerformanceRemove: callbacks.onPerformanceRemove,
            onGeneratePerfTransfer: callbacks.onGeneratePerfTransfer,
            // M3.2k: Frame flow callbacks
            onFramesExtracted,
            onGrabFrame,
            // #65: Provider-specific durations
            availableDurations: props.availableDurations,
            // Phase A2: + auto-wire
            onAddModifier: (nodeId: string, toolKey: string) => addModifierRef.current?.(nodeId, toolKey),
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [getStableMotionState, chainBreaks, transferSourceIndex, performanceVideos, generatingPerfTransfer, stableOnGenerate]);

    const initialNodes = useMemo<Node[]>(() => {
        // #67v2: On mount, create shot nodes ONLY with basic layout.
        // Wiring restore (extras, edges) is deferred to the hydration-gated effect
        // to prevent the race: mount before hydration → blank canvas → autosave
        // clobbers real wiring.

        // Try to read positions from localStorage as a layout hint (non-destructive read)
        const projectId = useProjectStore.getState().project?.id || 'default';
        let savedPositions: Record<string, { x: number; y: number }> | null = null;
        try {
            const storageKey = `${LAYOUT_STORAGE_PREFIX}${projectId}`;
            const raw = localStorage.getItem(storageKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                savedPositions = parsed.positions || null;
            }
        } catch { /* ignore */ }

        // Also try store positions if already hydrated
        const storeWiring = useProjectStore.getState().project?.canvasWiring;
        if (storeWiring?.positions && !savedPositions) {
            savedPositions = storeWiring.positions;
        }

        const shotNodes: Node[] = orderedShots.map((shot, i) => ({
            id: `shot-${shot.shotIndex}`,
            type: 'cardNode',
            // t_8f911c2c: seed by the REAL card width (480), not `NODE_WIDTH` (280) — the old
            // 420px step overlapped every 480px shot card by 60px.
            position: savedPositions?.[`shot-${shot.shotIndex}`] ?? { x: seedShotX(i), y: NODE_Y },
            data: buildShotData(shot, i) as Record<string, unknown>,
        }));

        // #64: Scene Audio nodes are NO LONGER auto-spawned (owner: don't clutter the
        // Muybridge canvas with one per scene). The node type stays registered and the
        // scene-audio DATA lives in useProjectStore, so nothing is lost — audio is
        // handled in Finish, and per-scene audio nodes can be re-introduced on demand.
        return shotNodes;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);


    /* ── Sync graph nodes when orderedShots changes (new shots added/removed in storyboard) ── */
    useEffect(() => {
        // Guard: skip sync when orderedShots is empty (new project reset)
        // to avoid creating a setNodes cycle with the data-sync effect below.
        if (orderedShots.length === 0) {
            // Clear all shot nodes in one pass, keeping extras
            setNodes(prev => {
                const hasShots = prev.some(n => n.type === 'cardNode' || n.type === 'shotCard');
                return hasShots ? prev.filter(n => n.type !== 'cardNode' && n.type !== 'shotCard') : prev;
            });
            return;
        }

        let hasNewNodes = false;
        let newNodeX = 0;

        setNodes(prev => {
            const existingShotIds = new Set(
                prev.filter(n => n.type === 'cardNode' || n.type === 'shotCard').map(n => n.id)
            );
            const newShotIds = new Set(orderedShots.map(s => `shot-${s.shotIndex}`));

            // Check if structure actually changed (shots added or removed)
            const removedCount = [...existingShotIds].filter(id => !newShotIds.has(id)).length;
            const addedShots = orderedShots.filter(s => !existingShotIds.has(`shot-${s.shotIndex}`));
            if (removedCount === 0 && addedShots.length === 0) {
                return prev; // No structural change — let data-sync effect handle data updates
            }

            // Remove shot nodes that no longer exist
            let updated = prev.filter(n => (n.type !== 'cardNode' && n.type !== 'shotCard') || newShotIds.has(n.id));

            // ═══ A NEW CARD LANDS AT ITS OWN PLACE IN THE ORDER — NEVER PAST THE FAR EDGE (t_f8ddfbc4) ═══
            // This used to seed each new shot at `lastShotX + n * SEED_STEP` — i.e. always to the
            // RIGHT of the right-most card already on the canvas. Add photos one at a time and x
            // grows without bound: the live board reached x 10 440–13 860 (Axon), the owner saw
            // clusters left/middle/right, and `fitView` (clamped at minZoom 0.1) could never cover
            // them. A new card now lands at the x its SHOT ORDER dictates (`seedShotX(i)`, the same
            // rule a first-load seed uses), so the board stays one bounded, shot-ordered row; if
            // that slot is already taken the card is nudged right by one step only, which keeps it
            // packed against its neighbour instead of running away to the end of the canvas.
            const occupiedX = prev
                .filter(n => n.type === 'cardNode' || n.type === 'shotCard')
                .map(n => Math.round(n.position.x));

            addedShots.forEach((shot) => {
                const i = orderedShots.indexOf(shot);
                const nodeId = `shot-${shot.shotIndex}`;
                let x = seedShotX(i);
                // Bounded push-off: step right only while this exact slot is occupied.
                for (let guard = 0; occupiedX.includes(Math.round(x)) && guard < 64; guard++) x += SEED_STEP;
                occupiedX.push(Math.round(x));
                updated.push({
                    id: nodeId,
                    type: 'cardNode',
                    position: { x, y: NODE_Y },
                    data: buildShotData(shot, i) as Record<string, unknown>,
                });
                hasNewNodes = true;
                newNodeX = x;
            });

            return updated;
        });

        // Auto-pan to the newly added node
        if (hasNewNodes && rfInstance.current) {
            setTimeout(() => {
                rfInstance.current?.setCenter(newNodeX + NODE_WIDTH / 2, NODE_Y + 100, { zoom: 0.7, duration: 400 });
            }, 100);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orderedShots]);
    /* ── Segments: one card per segment of the open film, in timeline order (rebuilt from the
       segment store like shot cards are rebuilt from props — never saved as extras). ── */
    const segmentList = useSegments(s => s.segments);
    /** where a draft made from the right-click menu should appear (flow coords) */
    const pendingDraftPos = useRef(new Map<string, { x: number; y: number }>());
    useSegments(s => s.openId); // kept subscribed: re-renders on change (value itself unused)
    useEffect(() => {
        setNodes(prev => {
            const want = [...segmentList].sort((a, b) => (isDraft(a) ? -1 : 0) - (isDraft(b) ? -1 : 0) || a.start - b.start);
            const wantIds = new Set(want.map(s => `segment-${s.id}`));
            const have = new Map(prev.filter(n => n.type === 'segmentNode').map(n => [n.id, n]));
            // A draft that just got placed on the timeline moves from the Drafts lane to the film row.
            const placedNow = want.filter(s => !isDraft(s) && (have.get(`segment-${s.id}`)?.position.x ?? 0) < -100);
            if (placedNow.length) {
                const film = want.filter(s => !isDraft(s));
                const moved = prev.map(n => {
                    const s = placedNow.find(p => `segment-${p.id}` === n.id);
                    return s ? { ...n, position: { x: film.indexOf(s) * (480 + 60), y: NODE_Y + (orderedShots.length ? 560 : 0) } } : n;
                });
                if (have.size === wantIds.size && [...have.keys()].every(id => wantIds.has(id))) return moved;
                prev = moved;
            }
            if (have.size === wantIds.size && [...have.keys()].every(id => wantIds.has(id))) return prev;
            const kept = prev.filter(n => n.type !== 'segmentNode' || wantIds.has(n.id));
            const saved = useProjectStore.getState().project?.canvasWiring?.positions ?? {};
            const rowY = NODE_Y + (orderedShots.length ? 560 : 0);
            // Drafts lane: a column on the LEFT of the film row; the film row runs in timeline order.
            const drafts = want.filter(isDraft), film = want.filter(s => !isDraft(s));
            const slot = (seg: typeof want[number]) => isDraft(seg)
                ? { x: -(480 + 120), y: rowY + drafts.indexOf(seg) * (380 + 40) }
                : { x: film.indexOf(seg) * (480 + 60), y: rowY };
            // A card that belongs to a COLLAPSED group arrives hidden (the group was saved collapsed).
            const inCollapsed = new Set(prev.filter(n => n.type === 'groupNode' && (n.data as GroupNodeData).collapsed)
                .flatMap(g => (g.data as GroupNodeData).childNodeIds ?? []));
            want.forEach((seg) => {
                const id = `segment-${seg.id}`;
                if (have.has(id)) return;
                kept.push({
                    id, type: 'segmentNode',
                    position: pendingDraftPos.current.get(id) ?? saved[id] ?? slot(seg),
                    data: { segmentId: seg.id },
                    ...(inCollapsed.has(id) ? { hidden: true } : {}),
                });
            });
            return kept;
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [segmentList]);

    /* ── Picture→segment auto-wires (owner rule 2026-10-25: A PICTURE BELONGS TO THE CARD; THE
       CABLE ONLY SHOWS IT). Whenever a shot carries a picture of its own (`firstKey`/`lastKey`
       — the Properties slots, Create shots, the AD, a drop on a shot box), the canvas DRAWS the
       blue cable for it: from the storyboard shot that owns the picture, or — for any other
       picture (Bin, upload, exported frame) — from a picture card placed next to the shot.
       Before this, only storyboard pictures got a cable and the wiring pass then wiped every
       other picture, silently (live bug: "picture wired", nothing saved). Auto-wires are rebuilt
       from the shots' own fields, never persisted as user-drawn. Deleting the cable (or its
       picture card) takes the picture off the shot — the wiring pass below does that. ── */
    useEffect(() => {
        const snapshot = useProjectStore.getState().project;
        const shotRows = snapshot?.shotRows ?? [];
        const picKeyToShotIdx = new Map<string, number>();
        const rowIdx = new Map<string, number>(); // shotRowId → shotIndex
        for (const s of orderedShots) {
            if (s.shotRowId) rowIdx.set(s.shotRowId, s.shotIndex);
        }
        for (const sr of shotRows) {
            const key = sr.media?.imageRef;
            if (key) {
                const si = rowIdx.get(sr.id);
                if (si != null) picKeyToShotIdx.set(key, si);
            }
        }
        // Picture cards the canvas must ADD for pictures no storyboard shot owns (id = identity:
        // one card per shot+slot, so a re-run never duplicates it).
        const nodesNow = nodesRef.current;
        const addNodes: Node[] = [];
        const autoNodeId = (segId: string, slot: 'first' | 'last') => `auto-pic-${segId}-${slot}`;
        // SYNCHRONOUS on purpose (live race, 2026-10-25): the wiring pass below runs in the same
        // commit and reads `edgesRef`/`nodesRef`. An updater-function setEdges only runs on the
        // NEXT render — the pass then saw no cable and wiped the shot's picture before it was drawn.
        {
            const prev = edgesRef.current;
            const withoutAuto = prev.filter(e => !e.id.startsWith('edge-auto-pic-'));
            const autoEdges: Edge[] = [];
            for (const seg of segmentList) {
                const target = `segment-${seg.id}`;
                // Pictures a hand-drawn (or AD-drawn) cable already brings in — never doubled.
                const alreadyIn = new Set(withoutAuto
                    .filter(e => e.target === target)
                    .map(e => pictureKeyOfNode(nodesNow, e.source, e.sourceHandle))
                    .filter((k): k is string => !!k));
                for (const slot of ['first', 'last'] as const) {
                    const key = slot === 'first' ? seg.firstKey : seg.lastKey;
                    if (!isDurableKey(key) || alreadyIn.has(key)) continue;
                    alreadyIn.add(key);
                    const shotIdx = picKeyToShotIdx.get(key);
                    let source: string;
                    if (shotIdx != null) {
                        source = `shot-${shotIdx}`;
                    } else {
                        source = autoNodeId(seg.id, slot);
                        const card = nodesNow.find(n => n.id === source);
                        if (!card || (card.data as Record<string, unknown>)?.mediaKey !== key) {
                            const segNode = nodesNow.find(n => n.id === target);
                            const at = segNode?.position ?? { x: 0, y: 0 };
                            const h = (segNode?.measured?.height as number | undefined) ?? 360;
                            addNodes.push({
                                id: source, type: 'importNode',
                                position: card?.position ?? { x: at.x + (slot === 'last' ? 260 : 0), y: at.y + h + 80 },
                                data: { label: 'Picture', mediaKey: key, imageUrl: null } as Record<string, unknown>,
                            });
                        }
                    }
                    autoEdges.push(dressEdge({
                        id: `edge-auto-pic-${seg.id}${slot === 'last' ? '-last' : ''}`,
                        source,
                        target,
                        sourceHandle: 'image-out',
                        // t_870cf5ae: picture wires land on the ONE centred 'pictures' input; first before last.
                        targetHandle: 'pictures',
                        type: 'smoothBezier',
                    }));
                }
            }
            const sameEdges = prev.length === withoutAuto.length + autoEdges.length
                && autoEdges.every(e => prev.some(p => p.id === e.id && p.source === e.source));
            if (!sameEdges) {
                const next = [...withoutAuto, ...autoEdges];
                edgesRef.current = next;             // the wiring pass reads the ref — it must see these NOW
                setEdges(next);
            }
        }
        if (addNodes.length) {
            const ids = new Set(addNodes.map(n => n.id));
            const next = [...nodesNow.filter(n => !ids.has(n.id)), ...addNodes];
            nodesRef.current = next;
            setNodes(next);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [segmentList, orderedShots]);

    /* ── Storyboard pictures, in STORY order (t_cfaee312, Picture link part A). The pairing
       ("Create shots": piece 1 → picture 1 … ) must never read a second copy of the order, so
       the canvas registers THIS same `orderedShots` list on the handle while Muybridge is open.
       Each shot's saved picture key is `shotRows[].media.imageRef` (found via `shotRowId`, the
       same canonical path the auto-wire effect above uses). A shot with no key is SKIPPED and
       counted. Identity by id (`shot-${shotIndex}`), never array position. ── */
    useEffect(() => {
        const shotRows = useProjectStore.getState().project?.shotRows ?? [];
        const byRowId = new Map(shotRows.map(r => [r.id, r]));
        const read = () => {
            const pictures: Array<{ id: string; key: string; rowId?: string }> = [];
            let skipped = 0;
            for (const s of orderedShots) {
                const key = s.shotRowId ? byRowId.get(s.shotRowId)?.media?.imageRef : undefined;
                if (key) pictures.push({ id: `shot-${s.shotIndex}`, key, ...(s.shotRowId ? { rowId: s.shotRowId } : {}) });
                else skipped++;
            }
            return { pictures, skipped };
        };
        registerStoryboardPictures(read);
        return () => registerStoryboardPictures(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orderedShots]);

    /* ── AD-8/AD-9: the canvas's OWN picture READER, ONE body for both callers ─────────────────
       `readShotPictures` (registered below for the AD's `setShotPicture`) and the wirer's
       after-the-write VERIFY (AD-9 BUG B) must ask the SAME question of the SAME wires — so the
       body lives once here, behind a ref. It reads the live graph (edgesRef/nodesRef), resolves
       every wire to a durable MediaKey (`pictureKeyOfNode` — never a blob:), and dedupes by key.
       Null = no card on this canvas (the caller falls back to the segment's own fields). */
    const readShotPicturesNow = useCallback((segmentId: string): CanvasShotPictures | null => {
        const edgesNow = edgesRef.current;
        const nodesNow = nodesRef.current;
        const target = `segment-${segmentId}`;
        if (!nodesNow.some(n => n.id === target)) return null;      // no card = no wires
        // t_870cf5ae: the ONE Pictures input — a wire lands on 'pictures' now; edges saved before the
        // tidy-up still carry the legacy ids ('first' / 'last' / 'more'), so every picture handle is
        // read into the same ordered list. `first`/`last` stay as labels for the FIRST and LAST
        // wired pictures (what the card back opened on before); the truth is `keys`, in wire order.
        // Ordering + dedupe (live port first, then legacy ids; identity by key) lives in
        // resolvePictureWires so it can be unit-tested without a canvas.
        const wires = edgesNow
            .filter(e => e.target === target && isPictureHandle(e.targetHandle))
            .map(e => ({ handle: e.targetHandle, key: pictureKeyOfNode(nodesNow, e.source, e.sourceHandle), source: e.source }));
        const all = resolvePictureWires(wires);
        const keys = all;
        const firstNodeId = all[0] ? wires.find(w => w.key === all[0])?.source : undefined;
        return { first: all[0], last: all.length > 1 ? all[all.length - 1] : undefined, more: all.slice(1), keys, count: keys.length, dups: 0, firstNodeId };
    }, []);
    const readCanvasShotPicturesRef = useRef(readShotPicturesNow);
    readCanvasShotPicturesRef.current = readShotPicturesNow;

    /* ── AD-5 (2026-10-23): the canvas's OWN picture-wire door ────────────────────────────────
       The wiring pass below rebuilds `seg.keyframes` from the WIRED pictures, so a picture
       written straight onto a segment (no node, no edge) is WIPED on the next pass — the AD
       reported "Keyframes" and the card snapped back to "First & Last Frame". The fix is the
       card's own rule: wire it the way a USER does. This registers the graph's add-node +
       connect function on the handle, so `setShotPicture` (the ONE door the Properties picture
       slots and the AD's `setSegmentPicture` both use) writes a real PICTURE NODE + EDGE and
       lets the pass derive the keyframes list and the job. No AD-only copy — the same door.
       Registered only while mounted: `null` on unmount, which is how the door knows Muybridge
       is closed and refuses loudly. ── */
    useEffect(() => {
        registerCanvasPictureWirer((segmentId, key, slot) => {
            const target = `segment-${segmentId}`;
            // t_870cf5ae: ALL pictures land on the ONE 'pictures' input; which one is first/last/extra
            // is chosen INSIDE the card, not by which dot the wire hit. The slot still travels (it is
            // what the caller asked for) but the port is one — so the reader sees one ordered list.
            void slot;
            const targetHandle = 'pictures';
            const segNode = nodesRef.current.find(n => n.id === target);
            // No card on this canvas = no port to plug into. React Flow renders the handles, so a
            // wire onto a node that isn't there is dropped the moment it lands — say so LOUDLY
            // (AD-9: the old door drew the edge anyway and reported success).
            if (!segNode) return null;
            const segPos = segNode.position;
            const segH = (segNode.measured?.height as number | undefined) ?? 360;
            // AD-9 BUG A guard: the picture node's ONLY durable name is its MediaKey. A key that is
            // a display URL (blob:/data:) must never be written into node data — the reader would
            // then hand the door a URL that dies on reload (the live bug). Refuse, loudly.
            if (!isDurableKey(key)) return null;
            // ONE undo step for the whole action: snapshot BEFORE the node + edge land.
            // (`takeSnapshot` is declared further down, so it rides a ref — the door is
            // registered once on mount and must call the CURRENT undo handle.)
            takeSnapshotRef.current?.();
            const nodeId = `import-pic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const nextNodes = [...nodesRef.current, {
                id: nodeId,
                type: 'importNode',
                position: { x: segPos.x, y: segPos.y + segH + 80 },
                data: { label: 'Picture', mediaKey: key, imageUrl: null } as Record<string, unknown>,
            }];
            setNodes(nextNodes);
            nodesRef.current = nextNodes;                        // the read-back below needs it NOW
            // Single-consumer slots re-patch, exactly like a hand-drawn cable (#67v4).
            const edgeId = `edge-picwire-${segmentId}-${targetHandle}-${Date.now()}`;
            const nextEdges = [
                ...(slot === 'keyframe'
                    ? edgesRef.current
                    : edgesRef.current.filter(e => !(e.target === target && e.targetHandle === targetHandle))),
                dressEdge({ id: edgeId, source: nodeId, target, sourceHandle: 'image-out', targetHandle, type: 'smoothBezier' } as Edge),
            ];
            setEdges(nextEdges);
            edgesRef.current = nextEdges;
            // VERIFY, don't assume (AD-9 BUG B): the wire must be readable back through the SAME
            // reader the door and the wiring pass use, or the wire did not stick (a port the card
            // doesn't render, a cardinality prune, a stale reader). Failure is a value, never a
            // silent "it's the last frame now".
            const back = readCanvasShotPicturesRef.current?.(segmentId);
            // t_870cf5ae: every wire lands on the ONE 'pictures' input, so "did it stick" is simply
            // "is the key now in the shot's wiring" — the reader's ordered `keys`, never the slot name.
            const stuck = (back?.keys ?? []).includes(key);
            if (!stuck) {
                setEdges(edgesRef.current.filter(e => e.id !== edgeId));
                setNodes(nodesRef.current.filter(n => n.id !== nodeId));
                edgesRef.current = edgesRef.current.filter(e => e.id !== edgeId);
                nodesRef.current = nodesRef.current.filter(n => n.id !== nodeId);
                return null;
            }
            return { nodeId, edgeId };
        });
        return () => registerCanvasPictureWirer(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ── AD-8 (2026-10-23): the canvas's OWN picture READER ───────────────────────────────────
       The wiring pass below knows EXACTLY what is plugged into every shot card (edges into the
       'first' / 'last' / 'more' ports, resolved to durable picture keys) — it is the ONE truth
       about a shot's pictures. But the AD's `setShotPicture` could only ask the SEGMENT
       (`seg.firstKey` / `seg.lastKey`), and those panel slots stay EMPTY forever for pictures
       that came off the canvas (nothing copies a wire back into them). On a music-linked shot
       that made 'add a picture' fall into 'last' and REPLACE the picture already wired there —
       the live bug. So the graph exposes its own reader here, built from the SAME `edges` state
       with the SAME `pictureOf` resolver the pass uses; one rule, two readers.
       Read through a ref so the registered function always sees the current graph (the effect
       registers once on mount). ── */
    useEffect(() => {
        registerCanvasPictureReader((segmentId) => readCanvasShotPicturesRef.current(segmentId));
        return () => registerCanvasPictureReader(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ── EXPORT A SHOT'S FRAME as a PICTURE (owner t_2f9dcdbe, 2026-10-25) ─────────────────────
       THE CHAIN IS GONE: to build on a frame you EXPORT it. This is the canvas half of the ONE
       door `exportShotFrame`: read the shot's own clip video, draw ONE frame at FULL resolution,
       save it to the Bin through `putMediaToBin` + a MediaKey (house law — never a blob: URL),
       then place an `importNode` picture card NEXT TO the shot's card, wired NOTHING (the user
       decides where it goes: into another shot's Pictures port, or the Image editor).
       Registered once on mount, reading live refs, because only the canvas can place a node.
       Refuses LOUDLY (returns null) when: the shot is gone, no card is on this canvas, the shot
       has no clip video yet, or the frame can't be drawn — the caller speaks the reason. ── */
    useEffect(() => {
        registerCanvasFrameExporter(async (segmentId, which) => {
            // The whole export (draw → Bin → place) lives in the extracted helper so the ONE door
            // is proven without a React Flow mount; here we only supply the live-canvas surface.
            const outcome = await runFrameExport({
                getShotNode: (id) => {
                    const n = nodesRef.current.find(x => x.id === `segment-${id}`);
                    if (!n) return null;
                    return { position: n.position, measured: n.measured };
                },
                resolveShotVideoUrl: async (id) => {
                    const seg = useSegments.getState().segments.find(s => s.id === id);
                    if (!seg?.clipId) return null;
                    const projectId = useProjectStore.getState().project?.id ?? '';
                    const media = savedClipMedia(projectId, seg.clipId);
                    return (await segmentMediaUrl(media?.videoKey)) ?? null;
                },
                getProjectId: () => useProjectStore.getState().project?.id ?? '',
                captureFrame: async (videoUrl, atSec) => {
                    // FULL-RESOLUTION frame (captureFrame draws the whole videoWidth×videoHeight, PNG).
                    const { captureFrame } = await import('./ltx/clip-ai');
                    return await captureFrame(videoUrl, atSec, 'video');
                },
                probeDuration: async (videoUrl) => {
                    const { probeMedia } = await import('./ltx/clip-ai');
                    const { duration } = await probeMedia(videoUrl, 'video');
                    return duration ?? null;
                },
                inspectFrame: async (blob) => {
                    // Decode the grabbed PNG and report its REAL size + whether it is one flat colour
                    // — the LOUD GUARD refuses a 1×1/blank grab instead of filing it behind a green success.
                    const { inspectFrameBlob } = await import('./ltx/clip-ai');
                    return await inspectFrameBlob(blob);
                },
                putMediaToBin: (blob, meta) => putMediaToBin(blob, meta),
                frameExportKey: (projectId, id, side, takeId) => MediaKey.frameExport(projectId, id, side, takeId),
                placeNode: (node) => {
                    const nextNodes = [...nodesRef.current, node as unknown as (typeof nodesRef.current)[number]];
                    takeSnapshotRef.current?.();          // ONE undo step: card disappears on undo
                    setNodes(nextNodes);
                    nodesRef.current = nextNodes;
                },
            }, segmentId, which);
            return outcome ? { key: outcome.key, nodeId: outcome.nodeId, width: outcome.width, height: outcome.height } : null;
        });
        return () => registerCanvasFrameExporter(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ── Arrange (owner t_77f9784f, 2026-10-25): the canvas's OWN arrange door ──────────────────
       ONE ACTION, TWO DOORS: the Arrange button AND the AD's `arrangeCanvas` tool must run
       the SAME function — never an AD-only copy. `arrangeCanvas` is declared further down (it
       needs handleAutoLayout + the direction helpers), so it rides a ref (set below the
       declaration) and the door is registered ONCE on mount. The door re-arranges through the
       real canvas — measured sizes, zoom-to-fit and all. Returns what was applied. ── */
    const arrangeCanvasRef = useRef<((inputsAbove: boolean) => void) | null>(null);
    useEffect(() => {
        registerCanvasArranger((inputsAbove) => {
            arrangeCanvasRef.current?.(inputsAbove);
            return { inputsAbove };
        });
        return () => registerCanvasArranger(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ── SOUND ON THE CANVAS (owner spec: sound-cards.md, 2026-10-25) ───────────────────────────
       The canvas half of the ONE sound door. Everyone (Bin, import, AD-made sound, a timeline
       clip's "Send to Canvas", "Export audio") calls `placeSoundCard` → a green sound card lands
       on the canvas. The whole node-shaping lives in `muybridge-sound-card.ts` so it is provable
       without a mount; here we only supply the live surface: the flow position and the graph.
       ONE undo snapshot per card, so Ctrl+Z takes the card back off. Registered once on mount,
       reading live refs. Returns null (LOUDLY, via the caller) when the payload has no durable key. ── */
    useEffect(() => {
        registerSoundCardPlacer((payload: SoundCardPayload, flow) => {
            const node = buildSoundNode(payload, flow);
            takeSnapshotRef.current?.();
            setNodesRef.current?.(prev => [...prev, node as unknown as (typeof prev)[number]]);
            return node.id;
        });
        // The AD reads a card's payload through this door (by node id) — the same data the node shows.
        registerSoundCardReader((nodeId) => {
            const n = nodesRef.current.find(x => x.id === nodeId);
            if (!n || n.type !== 'soundNode') return null;
            const d = n.data as Record<string, unknown>;
            const s = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : null);
            const num = (k: string) => (typeof d[k] === 'number' ? (d[k] as number) : 0);
            return {
                label: String(d.label ?? 'Sound'),
                mediaKey: String(d.mediaKey ?? ''),
                audioUrl: s('audioUrl'),
                duration: num('duration'),
                sourceIn: num('sourceIn'),
                sourceOut: num('sourceOut'),
                sourceClipId: s('sourceClipId'),
                sourceTrackId: s('sourceTrackId'),
                sourceStart: typeof d.sourceStart === 'number' ? (d.sourceStart as number) : null,
            };
        });
        return () => { registerSoundCardPlacer(null); registerSoundCardReader(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* The sound card's MENU ("Add on new track" DEFAULT / "Replace") routes through the canvas so
       the node can name its own action; the timeline half is reached through the dirty door the
       LTX bridge registers (`getSoundClipSender`). Read live refs so the handler always sees the
       current node. The card's own data decides the default — never the canvas. */
    useEffect(() => {
        registerSoundCardMenuHandler((nodeId, action) => {
            const node = nodesRef.current.find(n => n.id === nodeId);
            const d = (node?.data ?? {}) as unknown as SoundCardPayload;
            // The canvas does NOT touch the timeline itself — it asks the editor shell's own door
            // (registered by the LTX bridge). No door = the timeline isn't open: say so, never a
            // silent no-op (house law).
            const place = getSoundTimelinePlacer();
            if (!place) { props.onToast?.('Open the timeline to bring this sound back — Muybridge isn’t mounted.', 'warning'); return; }
            const r = place(d, action);
            if (!r.ok) { props.onToast?.(r.error, 'error'); return; }
            props.onToast?.(action === 'replace' ? 'Replaced the timeline version — Ctrl+Z undoes it.' : `Added “${d.label}” on a new track at ${timecode(d.sourceStart ?? 0)}.`, 'success');
            if (r.warning) props.onToast?.(r.warning, 'warning');
        });
        return () => registerSoundCardMenuHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Jumping to a shot (double-click on the timeline, "Show its card", the AD) brings its card into view
    // and selects it — EVERY time. Before, it only ran when the open shot changed, so a second
    // double-click on the same shot did nothing ("sometimes it does, sometimes it doesn't").
    // `node` = the React Flow node id; flash = a card that was just LANDED by a row / the AD (landCardAndShow).
    const [focusTick, setFocusTick] = useState<{ node: string; n: number; flash?: boolean } | null>(null);
    useEffect(() => {
        // a jump asked for from Preview (canvas not mounted then) is taken now
        const waiting = takePendingFocus();
        if (waiting) setFocusTick({ node: `segment-${waiting}`, n: 1 });
        const waitingCard = takePendingCardFocus();
        if (waitingCard) setFocusTick({ node: waitingCard, n: 1, flash: true });
        const onOpen = (e: Event) => { takePendingFocus(); setFocusTick(p => ({ node: `segment-${String((e as CustomEvent).detail)}`, n: (p?.n ?? 0) + 1 })); };
        // CHANGE-IT CARDS (owner 2026-12-08): a card a menu row / the AD just added → select it, frame it, flash it.
        const onCard = (e: Event) => { takePendingCardFocus(); setFocusTick(p => ({ node: String((e as CustomEvent).detail), n: (p?.n ?? 0) + 1, flash: true })); };
        window.addEventListener('storytown:open-segment', onOpen);
        window.addEventListener('storytown:focus-card', onCard);
        return () => { window.removeEventListener('storytown:open-segment', onOpen); window.removeEventListener('storytown:focus-card', onCard); };
    }, []);
    useEffect(() => {
        if (!focusTick?.flash) return;
        // The flash: a class on the node (React Flow puts node.className on its wrapper) — removed after the pulse.
        const id = focusTick.node;
        const set = (on: boolean) => setNodes(prev => prev.map(x => x.id !== id ? x : { ...x, className: on ? `${x.className ?? ''} st-card-flash`.trim() : (x.className ?? '').replace(/\s*st-card-flash/g, '') || undefined }));
        const t1 = setTimeout(() => set(true), 300), t2 = setTimeout(() => set(false), 2300);
        return () => { clearTimeout(t1); clearTimeout(t2); };
    }, [focusTick]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!focusTick) return;
        const focus = (fit: boolean) => {
            const n = rfInstance.current?.getNode(focusTick.node);
            if (!n) return;
            setNodes(prev => prev.map(x => (x.selected !== (x.id === n.id) ? { ...x, selected: x.id === n.id } : x)));
            // Whole card in view (top bar included), never zoomed past 100%. setCenter (not fitView: in the
            // short laptop canvas fitView left the view where it was — measured 2026-10-18).
            if (fit) {
                const w = n.measured?.width ?? 480, h = n.measured?.height ?? 380;
                const box = document.querySelector('.react-flow')?.getBoundingClientRect();
                const zoom = box ? Math.max(0.2, Math.min(1, (box.width * 0.85) / w, (box.height * 0.85) / h)) : 0.8;
                rfInstance.current?.setCenter(n.position.x + w / 2, n.position.y + h / 2, { zoom, duration: 400 });
            }
        };
        // 250 ms: after the view switches back to Canvas; 800 ms: again, once a freshly mounted canvas
        // has rebuilt its cards (coming from Preview the first selection was wiped by that rebuild).
        const ts = [250, 800, 1400].map(ms => setTimeout(() => focus(true), ms));
        return () => ts.forEach(clearTimeout);
    }, [focusTick]); // eslint-disable-line react-hooks/exhaustive-deps

    /* ── Initial edges (sequence wire) ── */
    const buildEdge = useCallback((fromShotIdx: number, toShotIdx: number, seqIndex: number): Edge => {
        const isBroken = chainBreaks.has(toShotIdx);
        const fromMotion = motionStates.find(s => s.shotIndex === fromShotIdx);
        const isGenerating = fromMotion?.status === 'generating';
        return {
            id: `edge-seq-${seqIndex}`,
            source: `shot-${fromShotIdx}`,
            target: `shot-${toShotIdx}`,
            sourceHandle: 'sequence-out',
            targetHandle: 'sequence-in',
            type: 'smoothBezier',
            animated: isGenerating,
            data: { pathOptions: { borderRadius: 40 } },
            style: {
                stroke: isBroken ? EDGE_BROKEN_COLOR : EDGE_COLOR,
                strokeWidth: 3.5,
                strokeDasharray: isBroken ? '8 5' : undefined,
            },
            markerEnd: {
                type: MarkerType.ArrowClosed,
                color: isBroken ? EDGE_BROKEN_COLOR : EDGE_COLOR,
            },
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const initialEdges = useMemo<Edge[]>(() => {
        // #67v2: On mount, only create sequence edges (auto-generated from shot order).
        // User-drawn edges are restored by the hydration-gated effect below.
        return orderedShots.slice(0, -1).map((shot, i) =>
            buildEdge(shot.shotIndex, orderedShots[i + 1].shotIndex, i)
        );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

    // Rule 3 (no write-backs from effects): useNodesState's built-in onNodesChange
    // creates an infinite loop with StoreUpdater. StoreUpdater sees new nodes →
    // calls internal setNodes → getElementsDiffChanges finds 'replace' for every node →
    // fires onNodesChange → setNodes creates new array → loop.
    // Fix: filter out 'replace' changes (StoreUpdater echoing our own writes back).
    // We keep position/select/dimension changes (RF drag, selection, measurement).
    const [nodes, setNodes] = useState(initialNodes);
    const [edges, setEdges, onEdgesChangeRF] = useEdgesState(initialEdges);
    /* ── S25: Ingredients mode — the plan's ingredient cards on the canvas get their BLUE / GREEN cable (canvas-cables
       planCableEdges). Show-only: rebuilt from each shot's plan, never saved, never read as a hand-drawn link. ── */
    const projectForPlan = useProjectStore(s => s.project);
    useEffect(() => {
        const nodesNow = nodesRef.current;
        const want: Edge[] = [];
        for (const seg of segmentList) {
            const plan = segmentVideoPlan(seg, effectivePick(seg));
            if (plan) for (const e of planCableEdges(seg.id, plan, nodesNow)) want.push(dressEdge({ ...e, type: 'smoothBezier' }));
        }
        const prev = edgesRef.current;
        const kept = prev.filter(e => !e.id.startsWith(PLAN_EDGE));
        const had = prev.filter(e => e.id.startsWith(PLAN_EDGE));
        if (had.length === want.length && want.every(w => had.some(h => h.id === w.id))) return;
        const next = [...kept, ...want];
        edgesRef.current = next;
        setEdges(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [segmentList, projectForPlan, nodes.length]);


    // #67v2: Restore-done gate — autosave must NOT fire until wiring restore completes.
    // Prevents the race: mount blank → autosave writes empty → real wiring lost.
    const restoreDoneRef = useRef(false);
    // #67v5: reactive twin of restoreDoneRef — effects that must wait for restore
    // (auto-chain reconcile) key on this; the ref stays for imperative reads.
    const [restoreDone, setRestoreDone] = useState(false);
    // #67v3: Set when the USER removes wires/nodes this session. This is the only
    // case where saving empty wiring over non-empty store wiring is legitimate —
    // a deliberate clear must persist; anything else empty is a race artifact.
    const userRemovedWiringRef = useRef(false);
    // t_a86c69b4: the CAMERA moved. React Flow's onMoveEnd records the viewport into a ref (it
    // fires on every pan/zoom frame, so state there would re-render the whole canvas), but the
    // debounced autosave must still SEE that the camera changed or a pure pan would never be
    // persisted. This integer is bumped on move-end and is the autosave's dep for the camera.
    const [viewportTick, setViewportTick] = useState(0);
    const onNodesChange: OnNodesChange = useCallback((changes) => {
        // Filter out 'replace' (StoreUpdater echoing writes) and 'remove' for shot cards (M3.2h guard)
        const current = nodesRef.current;
        const filtered = changes.filter(c => {
            // Tool cards (Merge, Matte…) write their own settings / result / error through
            // updateNodeData, which arrives HERE as a 'replace'. Dropping it silently froze the card
            // (settings never stuck, "Make it" errors never showed). Keep a tool card's replace when
            // its data really changed; echoes of our own writes carry the same data object.
            if (c.type === 'replace') return isToolCardDataWrite(c.item, current);
            if (c.type === 'remove' && c.id.startsWith('shot-')) return false;  // M3.2h: shot cards not deletable
            return true;
        });
        if (filtered.length > 0) {
            // M3.2h: when removing nodes via keyboard, also clean up their edges
            const removeIds = removedNodeIds(filtered);
            // A shot card is one shot in two places: deleting the card deletes the timeline box/clip too
            // (before, the card came back on the next sync — "sometimes it deletes, sometimes it doesn't").
            for (const id of removeIds) if (id.startsWith('segment-')) removeShot(id.slice('segment-'.length));
            if (removeIds.length > 0) {
                // t_6269b885 TRAP: keyboard Delete / Backspace lands HERE (React Flow's
                // deleteKeyCode path emits a 'remove' change batch). This path had NO
                // snapshot, so cards vanished with no Ctrl+Z. take ONE snapshot for the
                // WHOLE gesture (never one per card) — same pattern the card-menu delete
                // uses. The menu path snapshots in its own handler and does NOT flow
                // through onNodesChange, so this is NOT a double-snapshot. Guarded on
                // removeIds.length > 0: a pure drag/select batch must not burn an undo step.
                takeSnapshotRef.current?.();
                // #67v3: user-initiated removal legitimizes persisting empty wiring
                userRemovedWiringRef.current = true;
                setEdges(prev => prev.filter(e => !removeIds.includes(e.source) && !removeIds.includes(e.target)));
            }
            setNodes(nds => applyNodeChanges(filtered, nds));
        }
    }, [setEdges]);

    // Keep refs in sync for stable closures (onGenerate reads these)
    nodesRef.current = nodes;
    edgesRef.current = edges;
    setNodesRef.current = setNodes;
    // AD-5: the picture-wire door is registered once on mount and must call the CURRENT undo
    // handle (`takeSnapshot` is declared below), so it rides a ref synced every render.
    const takeSnapshotRef = useRef<(() => void) | null>(null);

    /* ── Shot cards: number (timeline order), what is wired in, the shot's own video ──
       Recomputed when segments or wires change. Data only — positions are the user's. */
    const segEdgeSig = edgesKeyForSegments(edges);
    /* ── A landed timeline save re-reads every card's media (Card F, 2026-10-22) ──
       The card's video comes from the SAVED cut (`savedClipMedia`), but a shot finishes (and links
       its clip) BEFORE the editor's autosave writes it — so the card showed its words until a
       reload. ltx-persist announces every successful save; this tick is in the effect's deps, so the
       effect re-runs the moment the cut lands. Event only — no polling. */
    const [ltxSaveTick, setLtxSaveTick] = useState(0);
    useEffect(() => {
        const onSaved = () => setLtxSaveTick(t => t + 1);
        window.addEventListener(LTX_SAVED_EVENT, onSaved);
        return () => window.removeEventListener(LTX_SAVED_EVENT, onSaved);
    }, []);
    useEffect(() => {
        let cancelled = false;
        const projectId = useProjectStore.getState().project?.id ?? '';
        const order = [...segmentList].filter(s => !isDraft(s)).sort((a, b) => a.start - b.start)
            .concat(segmentList.filter(isDraft));
        const filmCount = segmentList.filter(s => !isDraft(s)).length;
        const nodesNow = nodesRef.current;
        const edgesNow = edgesRef.current;
        // AD-8: the ONE picture-key resolver, shared with the graph's picture reader above.
        const pictureOf = (nodeId: string, handle: string | null | undefined): string | undefined =>
            pictureKeyOfNode(nodesNow, nodeId, handle);
        const directionOf = (nodeId: string): string | undefined => {
            const n = nodesNow.find(x => x.id === nodeId);
            const sd = (n?.data ?? {}) as Record<string, unknown>;
            // "@Sal" → Sal's current name + look, by id (lib/bible-mentions) — what "Also sent" shows is what's sent
            if (n?.type === 'promptNode') return mentionWords((sd.text as string) || '', sd.mentions as MentionLink[] | undefined, useProjectStore.getState().project?.bibleEntities ?? []) || undefined;
            if (n?.type === 'emotionNode') {
                const em = EMOTIONS.find(e => e.id === sd.emotionId);
                return em?.prompts[Math.max(0, Math.min(2, (sd.intensity as number) ?? 1))];
            }
            if (n?.type === 'fxNode') return FX_PRESETS.find(f => f.id === sd.presetId)?.prompt;
            return undefined;
        };
        (async () => {
            const info = await Promise.all(order.map(async (seg, i) => {
                const id = `segment-${seg.id}`;
                const into = edgesNow.filter(e => e.target === id);
                // t_b84138da: no edge carries 'first'/'last' any more — the saved wires are migrated
                // onto 'pictures' on load and the shot picks its own first/last INSIDE the card. The
                // picture list comes from `orderedPictureEdges(into)` below (which still tolerates a
                // legacy id, for a hydration race); there is nothing left to probe per-handle here.
                // THE CHAIN IS REMOVED (owner, t_2f9dcdbe): a shot never starts on the previous
                // shot's last frame. There is no `chain-in` handle any more, and a saved project
                // still carrying a `chain-in` wire loads fine — the wire is ignored (it simply
                // feeds no input). To build on a frame, EXPORT it (a picture card) and wire that.
                const media = seg.clipId ? savedClipMedia(projectId, seg.clipId) : null;
                let [videoUrl, posterUrl] = await Promise.all([segmentMediaUrl(media?.videoKey), segmentMediaUrl(media?.posterKey)]);
                // Migrated Output node (card t_eb29cc5d) with no timeline clip yet — fall back
                // to its own finished video/poster so the card isn't blank. Never silently dropped.
                if (!videoUrl && seg.migratedVideoKey) videoUrl = await segmentMediaUrl(seg.migratedVideoKey);
                if (!posterUrl && seg.migratedPosterKey) posterUrl = await segmentMediaUrl(seg.migratedPosterKey);
                // Canvas SPEED: a card shows its still unless hovered/selected — a shot with several takes has no
                // saved still (ltx-persist), so make one from THIS take's own video key (cached, display only).
                if (!posterUrl && videoUrl) {
                    const vk = media?.videoKey ?? seg.migratedVideoKey;
                    const t = vk ? await resolveThumbUrl(vk).catch(() => null) : null;
                    if (t && t !== videoUrl) posterUrl = t;
                }
                // Card KF-3a + t_870cf5ae: EVERY picture wire into the shot is now read as ONE ordered
                // list off the single 'pictures' input — but we still sweep the three LEGACY ids
                // ('first', 'last', 'more') so edges saved before the tidy-up keep working: a wire that
                // was on 'first' still counts, still in its saved slice order. Identity is edge id,
                // never array position. 3+ keys = a Keyframes shot; the keys travel in wire order so
                // `keyframesFromWires` can spread them evenly.
                // Canonical order + the handle set live ONCE in muybridge-wiring (orderedPictureEdges),
                // so this pass and readShotPicturesNow can never drift.
                const picOf = (e: { source: string; sourceHandle?: string | null }) => pictureOf(e.source, e.sourceHandle);
                const orderedPicEdges = orderedPictureEdges(into);
                const pictureKeys = orderedPicEdges.map(picOf).filter((k): k is string => !!k);
                // The FIRST picture, resolved for DISPLAY only (t_d5cdba41): `wiredStart` above is a
                // saved media KEY ("shot-img:…"), never a URL — the front face used to feed that key
                // straight to `<img src>` and the browser drew a broken icon. Resolve it here, in the
                // pass that already awaits `segmentMediaUrl` for the video/poster, and hand the card a
                // real blob: URL. It is DISPLAY-ONLY — never saved (house law: no blob: URL durable).
                const startUrl = pictureKeys[0] ? (await segmentMediaUrl(pictureKeys[0])) : undefined;
                return {
                    id, number: i < filmCount ? i + 1 : undefined, videoUrl, posterUrl,
                    // MEDIA SHAPE IS DATA: the key of what the front shows — its W×H is on the record (lib/media-shape).
                    // light-size round 2: an unmade shot showing its first wired picture → THAT picture's key (its real shape).
                    shapeKey: videoUrl ? (media?.videoKey ?? seg.migratedVideoKey) : posterUrl ? (media?.posterKey ?? seg.migratedPosterKey ?? media?.videoKey ?? seg.migratedVideoKey) : startUrl ? pictureKeys[0] : undefined,
                    // The shot's start/end are now chosen INSIDE the card; the reader still reports the
                    // first and last wired pictures so the back face/Properties open on something sane.
                    wiredStart: pictureKeys[0],
                    wiredStartUrl: startUrl || undefined,
                    wiredEnd: pictureKeys.length > 1 ? pictureKeys[pictureKeys.length - 1] : undefined,
                    pictureCount: pictureKeys.length,
                    pictureKeys,
                    wiredDirection: into.filter(e => e.targetHandle === 'prompt').map(e => directionOf(e.source)).filter((x): x is string => !!x),
                    // Job 4: Story Bible / camera cables — ids only; the runner + the card read them at RUN time (canvas-cables).
                    cables: cablesInto(id, nodesNow, edgesNow),
                };
            }));
            if (cancelled) return;
            // Unique names (1A from the storyboard picture wired into the shot, else A, B, C … in film
            // order). t_870cf5ae: any picture wire counts now — 'pictures' (live) or a saved legacy id.
            const codeOf = (segId: string): string | undefined => {
                const e = edgesNow.find(x => x.target === `segment-${segId}` && isPictureHandle(x.targetHandle));
                const src = e ? nodesNow.find(n => n.id === e.source) : undefined;
                // G2 (KR3-6): a shot linked to a Storyboard shot (shotRowId) is named by its code even before a picture is wired.
                return (src?.data as { shotCode?: string } | undefined)?.shotCode
                    || storyboardCodeOf(segmentList.find(s => s.id === segId)?.shotRowId, useProjectStore.getState().project) || undefined;
            };
            const names = nameShots(segmentList, codeOf, useSegments.getState().letterTop);
            // stable-shot-names (owner 2026-11-27): a plain shot's letter is given ONCE and stored, so adding or moving a
            // shot never renames the others. An old project's shots get today's letters here, the first time it opens.
            for (const seg of segmentList) {
                const name = names.get(seg.id);
                if (name && !seg.shotLetter && (isSoundJob(seg.job) || !codeOf(seg.id))) useSegments.getState().update(seg.id, { shotLetter: name });
            }
            /* ── Card KF-1: the shot's TYPE follows what is plugged in ───────────────────────────
               This pass is the ONE place that sees every wire at once, so it is also where a
               shot's job is re-derived after the wiring changes (a picture wired in, a wire cut,
               a chain added). It is a PURE consequence of the graph: `jobFromInputs` reads the
               wires + the shot's own panel slots and nothing else. Undo/Redo of a wire restores
               the edges (useUndoRedo), and the next pass re-derives the job back — so this is
               undoable by construction, with no separate history to keep in sync.
               Only the FIVE derived video jobs are touched; a shot whose job is anything else
               (extend, v2v, retake, a sound job…) is left exactly as it is. A picked model is
               kept when the new job still allows it, else dropped so the card falls back to the
               first model the new job allows (owner rule: don't fight the user). */
            // AD-10: the info row per segment (its wiredStart/wiredEnd/pictureKeys) — the wire
            // facts the frame-slot re-derivation reads, alongside `wiredFacts` above.
            const bySegId = new Map(info.map(x => [x.id.replace(/^segment-/, ''), x]));
            const wiredFacts = new Map(info.map(x => [x.id.replace(/^segment-/, ''), {
                hasFirst: !!x.wiredStart,
                hasLast: !!x.wiredEnd,
                pictureCount: x.pictureCount,
                pictureKeys: x.pictureKeys,
            }]));
            const segStore = useSegments.getState();
            // AD-10: which shots have a CARD on this canvas — the wiring pass re-derives the
            // frame slots for exactly those (the one place the wires are the truth). A shot with
            // no card keeps its own panel fields; there is no wire to read.
            const cardIds = new Set(nodesNow.filter(n => n.id.startsWith('segment-')).map(n => n.id));
            for (const seg of segStore.segments) {
                const facts = wiredFacts.get(seg.id);
                const hasCard = cardIds.has(`segment-${seg.id}`);
                // KF-3a: the keyframes list follows the wires themselves. 3+ pictures spread
                // evenly over the shot; back to 2 or fewer the list is CLEARED (First & Last
                // again). Writing it must not wait on the job gate below — a shot already
                // sitting on 'keyframes' passes the gate, but one whose job is still being
                // derived needs the keys present in the same pass.
                let nextKeys = keyframesFromWires(facts?.pictureKeys ?? [], seg.keyframes, seg.duration);
                // AD-10: THE WIRES ARE THE ONE TRUTH about a card's ports. For a shot WITH a card
                // the frame slots themselves come from the wires — an ORPHAN write (a `lastKey`
                // put straight on the segment before AD-5, with no picture node and no edge behind
                // it) is DROPPED, so it can never keep a wrong foot line while only one picture is
                // wired. The canvas AUTO-WIRES legitimate direct writes (a `firstKey` from the
                // Properties panel / Create shots gets an `edge-auto-pic-*` edge), so those are
                // wires too and survive. A shot with NO card keeps its own fields untouched.
                const wiredNow = bySegId.get(seg.id);
                const derived = hasCard ? canvasFieldsFromWires(seg, {
                    first: wiredNow?.wiredStart,
                    last: wiredNow?.wiredEnd,
                    more: wiredNow?.pictureKeys ?? [],
                    keys: wiredNow?.pictureKeys ?? [],
                    count: facts?.pictureCount ?? 0,
                }) : null;
                if (derived) {
                    nextKeys = derived.keyframes ?? [];
                }
                const keysChanged = JSON.stringify(nextKeys) !== JSON.stringify(seg.keyframes ?? []);
                const slotsChanged = !!derived && (
                    (derived.firstKey || undefined) !== (seg.firstKey || undefined) ||
                    (derived.lastKey || undefined) !== (seg.lastKey || undefined)
                );
                if (!DERIVED_VIDEO_JOBS.has(seg.job) && !keysChanged && !slotsChanged) continue;
                // Panel slots (firstKey/lastKey) merge with the canvas wires.
                // `facts` absent = no wires at all for this shot.
                const merged = inputFactsOf(seg, {
                    wiredStart: facts?.hasFirst ? 'wired' : undefined,
                    wiredEnd: facts?.hasLast ? 'wired' : undefined,
                    pictureCount: facts?.pictureCount,
                });
                // t_3c7f5513: ONE rule for what job a card ends up with (`resolveJob`): a job
                // the user PICKED from the card's menu wins, so the wires never rewrite it
                // back; otherwise the wires/inputs FILL the five video jobs exactly as before.
                // owner GO 2026-11-14 (THE SHOT'S MODE FOLLOWS WHAT YOU GIVE IT): a wire added / cut IS an input change —
                // it re-derives even a picked mode (`modeFollowsInputs`, the SAME write the panel slots and the AD make),
                // on the model the card shows (pinned when on Best available, so the engine never changes under it).
                const inputMoved = slotsChanged || keysChanged;
                let nextJob = resolveJob(seg, merged);
                let keepPick = keepModelPick(seg.modelPick, nextJob, pickAllowsJob);
                let unpick = false;
                if (DERIVED_VIDEO_JOBS.has(seg.job) && (!seg.jobPicked || inputMoved)) {
                    const slotPatch = slotsChanged && derived ? { firstKey: derived.firstKey, lastKey: derived.lastKey } : {};
                    const p = modeFollowsInputs(seg, slotPatch, merged, { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength });
                    nextJob = p.job ?? seg.job;
                    keepPick = 'modelPick' in p ? p.modelPick : seg.modelPick;
                    unpick = !!seg.jobPicked;
                }
                const pickChanged = seg.modelPick !== keepPick && !(seg.modelPick === undefined && keepPick === undefined);
                /* KF-3b: a keyframes shot is 5–20 s — the ONE place a job's own length rule is
                   applied the moment the job becomes real (a 3rd picture wired in). Kept here, in
                   the same pass that writes the keyframes list, so the times the pictures sit at
                   (`keyframesFromWires` above, measured against `seg.duration`) always describe the
                   length the shot actually has. Only written when it really changes. */
                const nextDuration = canonicalLength(nextJob, seg.duration);
                const durChanged = nextDuration !== seg.duration;
                if (nextJob === seg.job && !pickChanged && !keysChanged && !durChanged && !slotsChanged) continue;
                segStore.update(seg.id, {
                    job: nextJob,
                    ...(unpick ? { jobPicked: undefined } : {}),
                    ...(durChanged ? { duration: nextDuration } : {}),
                    ...(keysChanged ? { keyframes: nextKeys.length ? nextKeys : undefined } : {}),
                    ...(pickChanged ? { modelPick: keepPick } : {}),
                    // AD-10: the frame slots follow the wires for a card on this canvas.
                    ...(slotsChanged && derived ? { firstKey: derived.firstKey, lastKey: derived.lastKey } : {}),
                });
            }
            // Wiring + number + name → shared store (read by the card, the Properties panel AND the timeline box)
            // ONE store write for all shots (open-speed 2026-11-13: one per shot woke every card per shot).
            useSegmentWired.getState().setMany(info.map(x => {
                const { id, videoUrl: _v, posterUrl: _p, shapeKey: _k, ...w } = x;
                const segId = id.replace(/^segment-/, '');
                return [segId, { ...w, label: names.get(segId) }];
            }));
            // The shot's own media → the node (front face)
            const byId = new Map(info.map(x => [x.id, x]));
            setNodes(prev => prev.map(n => {
                const x = byId.get(n.id);
                if (!x) return n;
                const old = n.data as Record<string, unknown>;
                if (old.videoUrl === x.videoUrl && old.posterUrl === x.posterUrl && old.wiredStartUrl === x.wiredStartUrl && old.shapeKey === x.shapeKey) return n;
                // `wiredStartUrl` is the first wired picture resolved for DISPLAY (t_d5cdba41) — the card
                // shows it when the shot has a picture but no video yet. Never saved.
                return { ...n, data: { ...old, videoUrl: x.videoUrl, posterUrl: x.posterUrl, wiredStartUrl: x.wiredStartUrl, shapeKey: x.shapeKey } };
            }));
        })();
        return () => { cancelled = true; };
    // ltxSaveTick: a landed timeline save — re-read every card's media (Card F)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [segmentList, segEdgeSig, ltxSaveTick]);

    /* MEDIA SHAPE IS DATA — one-time backfill (2026-11-13): every card's media key with no W×H on the record yet is read
       ONCE from the vault and saved (lib/media-shape), off the open's critical path. Later opens find them all saved. */
    const shapeKeysSig = useMemo(() => {
        const keys = new Set<string>();
        for (const n of nodes) {
            const d = (n.data ?? {}) as Record<string, unknown>;
            // light-size round 2: + a storyboard frame's image (the key its frame reads; a shot's wired stand-in rides on shapeKey)
            const rowKey = typeof d.shotRowId === 'string' ? useProjectStore.getState().project?.shotRows.find(r => r.id === d.shotRowId)?.media?.imageRef : undefined;
            for (const k of [d.shapeKey, d.mediaKey, d.resultMediaKey, rowKey]) if (typeof k === 'string' && k && mediaRole(k) !== 'audio') keys.add(k);
        }
        return [...keys].sort().join('\n');
    }, [nodes]);
    useEffect(() => {
        if (!shapeKeysSig) return;
        const t = setTimeout(() => {
            void backfillMediaShapes(shapeKeysSig.split('\n')).catch(e => console.warn('[media-shape] backfill failed:', e));
        }, 3000);
        return () => clearTimeout(t);
    }, [shapeKeysSig]);


    /* ── Apply lock state to nodes ── */
    useEffect(() => {
        if (lockedNodes.size === 0) return;
        setNodes(nds => nds.map(n => ({
            ...n,
            draggable: lockedNodes.has(n.id) ? false : true,
            className: lockedNodes.has(n.id) ? 'nopan' : undefined,
        })));
    }, [lockedNodes, setNodes]);

    /* ── Undo/Redo ── */
    const getNodes = useCallback(() => nodes, [nodes]);
    const getEdges = useCallback(() => edges, [edges]);
    const { takeSnapshot, undo, redo } = useUndoRedo(setNodes, setEdges, getNodes, getEdges);
    // One AD request = one undo: the canvas's own Ctrl+Z, for the rest of a request's group + the AD's undoEdit.
    useEffect(() => { registerUndoDoor('canvas', undo); return () => registerUndoDoor('canvas', null); }, [undo]);
    takeSnapshotRef.current = takeSnapshot;   // AD-5: the picture-wire door's undo handle

    /* ── Export graph as PNG ── */
    const handleExportPng = useCallback(() => {
        const viewport = canvasRef.current?.querySelector('.react-flow__viewport') as HTMLElement | null;
        if (!viewport) return;
        // Use a simple DOM-to-canvas approach
        // Fallback: capture the canvas content as-is via the toObject API
        if (rfInstance.current) {
            const flowData = rfInstance.current.toObject();
            const blob = new Blob([JSON.stringify(flowData, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `muybridge-graph-${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(url);
        }
    }, []);

    /* ── Keyboard shortcuts: Ctrl+Z/Y undo/redo, Ctrl+C/V copy/paste ── */
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            // Skip if user is typing in an input/textarea
            const tag = (e.target as HTMLElement)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            if (canvasHidden) return;   // Preview is showing: the hidden canvas's shortcuts stand down

            if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
                // One app-wide undo order: only when the canvas holds the newer step than the
                // timeline (both listen on window; before this, one press undid a step in each).
                if (!undoKeyAnswered(e) && mayUndo('canvas', rivalsOf('canvas'))) { e.preventDefault(); answerUndoKey(e); undo(); }
            }
            if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
                e.preventDefault();
                redo();
            }
            // Copy selected nodes (only non-shot nodes)
            if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
                const selected = nodes.filter(n => n.selected && !n.id.startsWith('shot-'));
                if (selected.length > 0) {
                    clipboardRef.current = selected.map(n => ({
                        type: n.type || 'promptNode',
                        position: { ...n.position },
                        data: { ...n.data },
                    }));
                }
            }
            // Paste copied nodes
            if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
                if (clipboardRef.current.length > 0) {
                    e.preventDefault();
                    takeSnapshot();
                    const newNodes: Node[] = clipboardRef.current.map(copied => {
                        const id = `${copied.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                        return {
                            id,
                            type: copied.type,
                            position: { x: copied.position.x + 40, y: copied.position.y + 40 },
                            data: { ...copied.data },
                            selected: true,
                        };
                    });
                    // Deselect all current, add pasted
                    setNodes(prev => [
                        ...prev.map(n => ({ ...n, selected: false })),
                        ...newNodes,
                    ]);
                    // Update clipboard positions for cascading pastes
                    clipboardRef.current = clipboardRef.current.map(c => ({
                        ...c,
                        position: { x: c.position.x + 40, y: c.position.y + 40 },
                    }));
                }
            }
            // Keyboard shortcuts cheatsheet
            if (e.key === '?' || (e.shiftKey && e.key === '/')) {
                setShowShortcuts(prev => !prev);
            }
            // Escape closes overlays
            if (e.key === 'Escape') {
                setShowShortcuts(false);
                setShowSearch(false);
                setSearchQuery('');
            }
            // Ctrl+F — node search
            if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
                e.preventDefault();
                setShowSearch(prev => !prev);
                if (!showSearch) setSearchQuery('');
            }
            // L — lock/unlock selected nodes
            if (e.key === 'l' || e.key === 'L') {
                const selected = nodes.filter(n => n.selected);
                selected.forEach(n => toggleNodeLock(n.id));
            }
            // E — export graph as PNG
            if (e.key === 'e' && !e.ctrlKey && !e.metaKey) {
                handleExportPng();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [undo, redo, nodes, takeSnapshot, setNodes, showSearch, toggleNodeLock, canvasHidden]);

    /* ══════════════════════════════════════════════════════════════════
     * #67v2: HYDRATION-GATED WIRING RESTORE
     * Runs ONCE after project hydration completes.
     * - Reads canvasWiring from the project store (SSoT)
     * - Falls back to localStorage (read-only — never deleted)
     * - Re-dresses edges with full visual styling
     * - Sets restoreDoneRef to unlock autosave
     * ══════════════════════════════════════════════════════════════════ */
    const isHydrated = useProjectStore(s => s.isHydrated);
    const projectId = useProjectStore(s => s.project?.id);
    const wiringRestoredForRef = useRef<string | null>(null); // track which project was restored

    useEffect(() => {
        // Gate: wait for project hydration
        if (!isHydrated || !projectId) return;
        // Gate: only run once per project
        if (wiringRestoredForRef.current === projectId) return;
        wiringRestoredForRef.current = projectId;

        const storeWiring = useProjectStore.getState().project?.canvasWiring;

        // #51b translation maps: runtime position-id ⇄ persisted identity-id
        const rowToIdx = new Map<string, string>();
        const idxToRow = new Map<string, string>();
        for (const s of orderedShots) {
            if (s.shotRowId) {
                rowToIdx.set(`${SHOTROW_ID_PREFIX}${s.shotRowId}`, `shot-${s.shotIndex}`);
                idxToRow.set(`shot-${s.shotIndex}`, `${SHOTROW_ID_PREFIX}${s.shotRowId}`);
            }
        }

        let savedPositions: Record<string, { x: number; y: number }> | null = null;
        let savedExtras: Array<{ id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> }> | null = null;
        let savedEdges: Array<{ id: string; source: string; target: string; sourceHandle?: string; targetHandle?: string; type?: string }> | null = null;
        let needsMigration = false;

        if (storeWiring && (storeWiring.extras?.length > 0 || storeWiring.edges?.length > 0)) {
            // SSoT: project store has wiring
            if (storeWiring.version === 2) {
                // #51b: v2 keys shots by PERMANENT identity — translate to the
                // current runtime positions. Endpoints whose shot no longer
                // exists translate to null and the edge is dropped (shot deleted).
                const positions: Record<string, { x: number; y: number }> = {};
                for (const [k, v] of Object.entries(storeWiring.positions || {})) {
                    const rt = toRuntimeId(k, rowToIdx);
                    if (rt) positions[rt] = v;
                }
                savedPositions = positions;
                savedExtras = storeWiring.extras || null;
                savedEdges = (storeWiring.edges || [])
                    .map(e => {
                        const source = toRuntimeId(e.source, rowToIdx);
                        const target = toRuntimeId(e.target, rowToIdx);
                        return source && target ? { ...e, source, target } : null;
                    })
                    .filter((e): e is NonNullable<typeof e> => e !== null);
                DEBUG_MUYBRIDGE && console.log(`[Muybridge] #51b: v2 identity-keyed wiring translated to runtime (${savedEdges.length}/${storeWiring.edges?.length || 0} edges resolved)`);
            } else {
                // v1 legacy: positional ids — read as-is (best effort)
                savedPositions = storeWiring.positions || null;
                savedExtras = storeWiring.extras || null;
                savedEdges = storeWiring.edges || null;
            }
            DEBUG_MUYBRIDGE && console.log(`[Muybridge] #67v2: loaded wiring from project store (${storeWiring.extras?.length || 0} extras, ${storeWiring.edges?.length || 0} edges)`);
        } else {
            // Fallback: try localStorage (read-only — key is NEVER deleted)
            const storageKey = `${LAYOUT_STORAGE_PREFIX}${projectId}`;
            try {
                const raw = localStorage.getItem(storageKey);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    savedPositions = parsed.positions || null;
                    savedExtras = parsed.extras || null;
                    savedEdges = parsed.edges || null;
                    needsMigration = true;
                    DEBUG_MUYBRIDGE && console.log(`[Muybridge] #67v2: fallback read from localStorage (migration pending)`);
                }
            } catch { /* ignore */ }

            // #51: Legacy salvage — recover from count-keyed entries
            if (!savedExtras || savedExtras.length === 0) {
                try {
                    let bestN = -1;
                    let bestExtras: typeof savedExtras = null;
                    let bestPositions: typeof savedPositions = null;
                    let bestEdges: typeof savedEdges = null;
                    for (let i = 0; i < localStorage.length; i++) {
                        const k = localStorage.key(i);
                        if (!k || !k.startsWith(LAYOUT_STORAGE_PREFIX)) continue;
                        const suffix = k.slice(LAYOUT_STORAGE_PREFIX.length);
                        const n = parseInt(suffix, 10);
                        if (isNaN(n)) continue;
                        if (n > bestN) {
                            const legacyRaw = localStorage.getItem(k);
                            if (legacyRaw) {
                                const legacyParsed = JSON.parse(legacyRaw);
                                if (legacyParsed.extras?.length > 0) {
                                    bestN = n;
                                    bestExtras = legacyParsed.extras;
                                    bestPositions = legacyParsed.positions || null;
                                    bestEdges = legacyParsed.edges || null;
                                }
                            }
                        }
                    }
                    if (bestExtras && bestExtras.length > 0) {
                        savedExtras = bestExtras;
                        if (bestPositions && !savedPositions) savedPositions = bestPositions;
                        if (bestEdges && bestEdges.length > 0 && !savedEdges) savedEdges = bestEdges;
                        needsMigration = true;
                        DEBUG_MUYBRIDGE && console.log(`[Muybridge] #51/#67v2 salvage: recovered ${bestExtras.length} extras from legacy key (N=${bestN})`);
                    }
                } catch { /* ignore */ }
            }
        }

        // ONE-DOOR (owner 2026-12-08): a saved old Upscale Video modifier loads as the Upscale card — same id, same wires.
        {
            const m = migrateOldUpscalers(savedExtras, savedEdges, useOutputAspect.getState().aspect);
            if (m.moved) { savedExtras = m.extras; savedEdges = m.edges; } // the next autosave keeps it
        }

        // GROUPS REMEMBER CARDS BY ID: saved members (lasting ids, or an old save's list positions)
        // → today's cards. A member that can't be matched for sure is dropped, and the toast says so.
        if (savedExtras?.some(x => x.type === 'groupNode')) {
            const liveShotIds = new Set(orderedShots.map(s => `shot-${s.shotIndex}`));
            let dropped = 0;
            savedExtras = savedExtras.map(x => {
                if (x.type !== 'groupNode' || !Array.isArray(x.data?.childNodeIds)) return x;
                const r = restoreGroupMembers(x.data.childNodeIds as string[], {
                    rowToIdx, idxToRow, liveShotIds, positions: savedPositions,
                    frame: { x: x.position.x, y: x.position.y, w: Number(x.data.width) || 0, h: Number(x.data.height) || 0 },
                });
                dropped += r.dropped;
                return { ...x, data: { ...x.data, childNodeIds: r.ids } };
            });
            if (dropped) appToast.warning(`${dropped === 1 ? 'One card' : `${dropped} cards`} left ${dropped === 1 ? 'its group' : 'their groups'}: StoryTown couldn't tell for sure which picture ${dropped === 1 ? 'it was' : 'they were'}. Drag ${dropped === 1 ? 'it' : 'them'} back into the group if needed.`, 'muybridge');
        }
        const savedGroups = (savedExtras ?? []).filter(x => x.type === 'groupNode');

        // Nothing to restore — mark done and bail
        if (!savedExtras?.length && !savedEdges?.length) {
            // Still apply positions if we have them
            if (savedPositions) {
                setNodes(prev => prev.map(n => {
                    const pos = savedPositions![n.id];
                    return pos ? { ...n, position: pos } : n;
                }));
            }
            restoreDoneRef.current = true;
            setRestoreDone(true);
            DEBUG_MUYBRIDGE && console.log(`[Muybridge] #67v2: no extras/edges to restore — autosave unlocked`);
            return;
        }

        // Apply positions to existing shot nodes
        if (savedPositions) {
            setNodes(prev => {
                const updated = prev.map(n => {
                    const pos = savedPositions![n.id];
                    return pos ? { ...n, position: pos } : n;
                });

                // Add extra nodes (output, prompt, emotion, sticky, FX, etc.)
                const existingIds = new Set(updated.map(n => n.id));
                const extraNodes: Node[] = (savedExtras || [])
                    .filter(extra => extra.type !== 'sceneAudioNode' && !existingIds.has(extra.id))
                    .map(extra => {
                        // Strip stale blob: URLs from ALL restored data — blob: URLs never
                        // survive a reload, and restoring one paints broken <img>s (importNode
                        // posters, Output connectedFrames/videoUrl). Consumers re-resolve from
                        // durable mediaKeys instead (import hydration + resolveFrameImg fallback).
                        const scrubBlobs = (obj: Record<string, unknown>): Record<string, unknown> => {
                            const out: Record<string, unknown> = {};
                            for (const [k, v] of Object.entries(obj)) {
                                if (typeof v === 'string' && v.startsWith('blob:')) { out[k] = null; continue; }
                                if (v && typeof v === 'object' && !Array.isArray(v)) { out[k] = scrubBlobs(v as Record<string, unknown>); continue; }
                                out[k] = v;
                            }
                            return out;
                        };
                        return { id: extra.id, type: extra.type, position: extra.position, data: scrubBlobs(extra.data || {}) };
                    });

                // A group saved COLLAPSED comes back collapsed: its cards hidden.
                return collapseGroupsOnLoad([...updated, ...extraNodes], []).nodes;
            });
        }

        // Add user-drawn edges — dressed with full visual styling
        if (savedEdges && savedEdges.length > 0) {
            setEdges(prev => {
                const existingIds = new Set(prev.map(e => e.id));
                // #67v3: orphan-validity comes from AUTHORITATIVE data, never from
                // `nodes` state. On a cold load this effect runs in the same pass
                // that builds shot nodes — `nodes` is still empty then, and filtering
                // against it would orphan-drop every shot-connected wire (which the
                // next autosave would then persist: silent data loss).
                const validNodeIds = new Set([
                    ...orderedShots.map(s => `shot-${s.shotIndex}`),
                    ...(props.scenes || []).map((sc: { id: string }) => `sceneAudio-${sc.id}`),
                    ...nodes.map(n => n.id),
                    ...(savedExtras || []).map(e => e.id),
                ]);
                let candidates = savedEdges!
                    .filter(e => !e.id.startsWith('edge-seq-') && !e.id.startsWith('edge-auto-pic-') && !e.id.startsWith(PLAN_EDGE) && !existingIds.has(e.id))
                    .filter(e => validNodeIds.has(e.source) && validNodeIds.has(e.target));

                // t_b84138da — migrate SAVED picture wires off the legacy first/last/more ports
                // onto the ONE live `pictures` input (role kept as data.frame). Runs BEFORE the
                // cardinality pass below, or the single-consumer `first`/`last` slots would prune
                // a legacy project's feeders down to one.
                candidates = migratePictureHandles(candidates);

                // #67v4 restore sanitizer — saved corruption must not resurrect.
                // ① Drop legacy edges referencing the removed 'motion' handle.
                const beforeMotion = candidates.length;
                candidates = candidates.filter(e => e.sourceHandle !== 'motion' && e.targetHandle !== 'motion');
                const droppedMotion = beforeMotion - candidates.length;

                // ② Enforce cardinality — ORDER-NEUTRALLY (#67v5).
                // Sequence edges: dedupe per SOURCE only, keeping the last in saved
                // order — this mirrors exactly what the order-derivation map already
                // does (last-set wins), so pruning can never change the derived cut.
                // Target-side pruning of sequence edges is FORBIDDEN here: dropping
                // another source's incoming cable re-routes the chain — that decision
                // belongs to the user's hand (onConnect re-patch), never to a loader.
                // Non-sequence single-consumer slots don't drive order — full dedupe.
                const keepByInput = new Map<string, typeof candidates[number]>();
                const keepBySeqSource = new Map<string, typeof candidates[number]>();
                for (const e of candidates) {
                    const isSeq = e.sourceHandle === 'sequence-out';
                    if (isSeq) {
                        keepBySeqSource.set(e.source, e);
                    } else if (e.targetHandle && SINGLE_CONSUMER_INPUTS.has(e.targetHandle)) {
                        keepByInput.set(`${e.target}::${e.targetHandle}`, e);
                    }
                }
                const beforeCard = candidates.length;
                candidates = candidates.filter(e => {
                    const isSeq = e.sourceHandle === 'sequence-out';
                    if (isSeq) return keepBySeqSource.get(e.source) === e;
                    if (e.targetHandle && SINGLE_CONSUMER_INPUTS.has(e.targetHandle)
                        && keepByInput.get(`${e.target}::${e.targetHandle}`) !== e) return false;
                    return true;
                });
                const droppedCard = beforeCard - candidates.length;

                if (DEBUG_MUYBRIDGE && (droppedMotion > 0 || droppedCard > 0)) {
                    console.log(`[Muybridge] #67v4 sanitizer: dropped ${droppedMotion} legacy 'motion' edge(s), ${droppedCard} cardinality-violating edge(s)`);
                }

                const userEdges = candidates.map(e => dressEdge(e as Edge));
                DEBUG_MUYBRIDGE && console.log(`[Muybridge] #67v2: restored ${userEdges.length} dressed user-drawn edges`);
                // A collapsed group's outside cables go back onto its chip.
                return [...prev, ...collapseGroupsOnLoad(savedGroups as Node[], userEdges).edges];
            });
        }

        // Migration: if data came from localStorage, write to store (localStorage key stays as backup)
        if (needsMigration && savedPositions) {
            const cleanExtras = (savedExtras || [])
                .filter(extra => extra.type !== 'sceneAudioNode')
                .map(extra => {
                    const cleanData: Record<string, unknown> = {};
                    for (const [k, v] of Object.entries(extra.data || {})) {
                        if (typeof v !== 'function' && k !== 'croppedDataUrl') cleanData[k] = v;
                    }
                    if (extra.type === 'groupNode' && Array.isArray(cleanData.childNodeIds)) cleanData.childNodeIds = persistGroupMembers(cleanData.childNodeIds as string[], idxToRow);
                    return { id: extra.id, type: extra.type, position: extra.position, data: cleanData };
                });
            const cleanEdges = (savedEdges || [])
                .filter(e => !e.id.startsWith('edge-seq-') && !e.id.startsWith('edge-auto-pic-') && !e.id.startsWith(PLAN_EDGE))
                .map(e => ({
                    id: e.id,
                    // #51b: persist by permanent identity
                    source: toPersistedId(e.source, idxToRow),
                    target: toPersistedId(e.target, idxToRow),
                    sourceHandle: e.sourceHandle || undefined,
                    targetHandle: e.targetHandle || undefined,
                    type: e.type,
                }));
            const identityPositions: Record<string, { x: number; y: number }> = {};
            for (const [k, v] of Object.entries(savedPositions)) {
                identityPositions[toPersistedId(k, idxToRow)] = v;
            }
            useProjectStore.getState().updateCanvasWiring({
                version: 2,
                positions: identityPositions,
                extras: cleanExtras,
                edges: cleanEdges,
                // t_fe4e1d17: never drop the Muybridge's OWN order on a migration write.
                ...(useProjectStore.getState().project?.canvasWiring?.shotOrder
                    ? { shotOrder: useProjectStore.getState().project!.canvasWiring!.shotOrder }
                    : {}),
            });
            // #67v2 MIGRATION SAFETY: DO NOT delete the localStorage key.
            // It stays as read-only legacy fallback. Writes go to store only.
            console.log(`[Muybridge] #67v2: migration written to store (localStorage key preserved as fallback)`);
        }

        // t_a86c69b4: seed the camera from the store so `onInit` can decide keep-vs-fit. Read
        // from the STORE (#67) — the viewport is canvas wiring, not a layout hint. Absent on
        // projects never framed since this shipped, and `openViewDecision` fits those.
        canvasViewportRef.current = storeWiring?.viewport ?? null;

        restoreDoneRef.current = true;
        setRestoreDone(true);
        DEBUG_MUYBRIDGE && console.log(`[Muybridge] #67v2: wiring restore complete — autosave unlocked`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isHydrated, projectId]);

    /* ══════════════════════════════════════════════════════════════════
     * Output-node migration (card t_eb29cc5d, 2026-10-17) — "Animate on
     * picture" and the right-click menu's "Shot (draft)" now create a SHOT
     * CARD (segment), never the old 800px Output node. Existing projects can
     * still have `output` nodes restored above from saved canvasWiring; this
     * turns each surviving one into an equivalent segment ONE TIME on open,
     * carrying over its prompt + every extra option (refs, Union control,
     * motion path, region, length, synced audio) — no data loss — then drops
     * the Output node from the canvas. Runs once restore is done so it sees
     * the real restored `output` nodes, not a transient empty list.
     * ══════════════════════════════════════════════════════════════════ */
    const outputMigrationRan = useRef(false);
    useEffect(() => {
        if (!restoreDone || outputMigrationRan.current) return;
        outputMigrationRan.current = true;
        const outputs = nodesRef.current.filter(n => n.type === 'output');
        if (outputs.length === 0) return;
        const idMap = new Map<string, string>(); // old output node id -> new segment card id
        const newSegs: Segment[] = [];
        for (const n of outputs) {
            const d = n.data as OutputNodeData;
            const seg = draftSegment({ job: 'image-to-video' });
            seg.prompt = (d.prompt || '').trim();
            seg.refKeys = d.ingredientKeys ?? [];
            seg.unionMode = (d.unionMode as Segment['unionMode']) ?? '';
            seg.unionStrength = d.unionStrength;
            seg.motionTrack = d.motionTrack as Segment['motionTrack'];
            seg.inpaint = d.inpaint as Segment['inpaint'];
            seg.durationAuto = d.durationAuto;
            seg.syncAudio = d.syncAudio;
            seg.referenceAudioKey = d.referenceAudioKey;
            seg.cameraMotion = d.cameraMotion;
            seg.negativePrompt = d.negativePrompt;
            seg.seed = d.seed;
            seg.styleLora = d.styleLora;
            if (typeof d.durationSeconds === 'number') seg.duration = d.durationSeconds;
            // A finished Output that was never placed on the timeline: carry its own
            // video/poster so the migrated card isn't blank (never silently dropped).
            if (d.videoKey) seg.migratedVideoKey = d.videoKey;
            newSegs.push(seg);
            idMap.set(n.id, `segment-${seg.id}`);
            const segId = `segment-${seg.id}`;
            pendingDraftPos.current.set(segId, { ...n.position });
        }
        if (newSegs.length) useSegments.getState().add(...newSegs);
        // Re-point every edge that touched a migrated Output node at its new segment card
        // (handle ids match 1:1 — segment ports are a superset of the Output node's).
        setEdges(prev => prev.map(e => {
            const newSource = idMap.get(e.source);
            const newTarget = idMap.get(e.target);
            if (!newSource && !newTarget) return e;
            return { ...e, source: newSource ?? e.source, target: newTarget ?? e.target };
        }));
        // Drop the migrated Output nodes — the segment cards replace them.
        setNodes(prev => prev.filter(n => !idMap.has(n.id)));
        DEBUG_MUYBRIDGE && console.log(`[Muybridge] #eb29cc5d: migrated ${newSegs.length} Output node(s) to shot cards`);
        props.onToast?.(`Migrated ${newSegs.length} Output node${newSegs.length === 1 ? '' : 's'} to shot card${newSegs.length === 1 ? '' : 's'}.`, 'info');
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restoreDone]);

    /* 2026-10-17 (the owner "yes"): Crop + Variation picture cards retire from the canvas — the Image editor
       does both (right-click a picture → Edit picture…). Their RESULTS are pictures in the Bin and stay; only
       the tool cards go. Runs once per open, says how many it removed (never silent). Reframe cards are the
       same picture crop under an older name; 2026-11-10 also the `reframe-recook-*` cards Recook used to build. */
    const pictureToolCleanupRan = useRef(false);
    useEffect(() => {
        if (!restoreDone || pictureToolCleanupRan.current) return;
        pictureToolCleanupRan.current = true;
        // ONLY crop/variation/Recook-built cards (retired-picture-tools.ts). A card's own crop RESULT that no card
        // shows yet becomes a normal picture card — never lose a picture; only the dead tool card goes.
        const { gone, keep } = sweepRetiredPictureTools(nodesRef.current, edgesRef.current);
        if (!gone.length) return;
        const ids = new Set(gone);
        setEdges(prev => prev.filter(e => !ids.has(e.source) && !ids.has(e.target)));
        setNodes(prev => [...prev.filter(n => !ids.has(n.id)), ...(keep as Node[])]);
        props.onToast?.(`Removed ${gone.length} old Crop / Variation card${gone.length === 1 ? '' : 's'} — both live in the Image editor now (right-click a picture → Edit picture…).`, 'info');
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restoreDone]);

    /* ══════════════════════════════════════════════════════════════════
     * GOLD = the timeline (the owner). The gold `edge-seq-*` cables are NOT
     * stored state — they are DRAWN FROM `orderedShots`, the one timeline
     * source of truth. Every run of shots on the timeline (video track 1) is
     * chained in order; shots not on the timeline have no gold. Reorder or
     * remove a clip on the timeline → this redraws at once, because it only
     * reads `orderedShots`. User-drawn gold is not stored either: drawing one
     * goes through onSequenceChange (below), which rewrites `orderedShots`,
     * which lands here — one data, both doors.
     * ══════════════════════════════════════════════════════════════════ */
    useEffect(() => {
        if (!restoreDone) return;
        if (orderedShots.length === 0) return;

        // GOLD = the timeline: only shots ON the timeline draw gold (t_40cabfd0).
        // A STORYBOARD INGREDIENT — an imported picture, a shot nobody has made
        // yet — has no clip on the timeline, so it draws NO cable.
        //
        // "On the timeline" = a SHOT (segment) with a `clipId` (a make really
        // landed there). Identity is the shot's PICTURE KEY, the codebase's own
        // shot↔segment path (the auto-wire effect below uses the same one):
        // `orderedShots[].shotRowId` → `shotRows[].media.imageRef` = the key
        // the segment that made it carries as `firstKey`. Never array position.
        const proj = useProjectStore.getState().project;
        const keyByShotRowId = new Map<string, string>();
        for (const sr of proj?.shotRows ?? []) {
            const k = sr.media?.imageRef;
            if (k) keyByShotRowId.set(sr.id, k);
        }
        const gold = onTimelineShotIndexes(orderedShots, segmentList, keyByShotRowId);

        setEdges(prev => {
            // Drop ALL sequence edges (auto AND user-drawn) — gold is derived.
            const wanted: Edge[] = [];
            for (let i = 0; i < gold.length - 1; i++) {
                wanted.push(buildEdge(gold[i], gold[i + 1], i));
            }

            const nonSeq = prev.filter(e =>
                e.id.startsWith('edge-seq-') ? false :
                    !(e.sourceHandle === 'sequence-out' && e.targetHandle === 'sequence-in')
            );
            const currentAutos = prev.filter(e => e.id.startsWith('edge-seq-'));

            // No churn when the derived set already matches the live gold.
            const same = currentAutos.length === wanted.length &&
                wanted.every(w => currentAutos.some(c => c.source === w.source && c.target === w.target)) &&
                prev.length - currentAutos.length === nonSeq.length;
            if (same) return prev;

            DEBUG_MUYBRIDGE && console.log(`[Muybridge] GOLD: derived ${wanted.length} timeline cables from on-timeline order [${gold.join(', ')}]`);
            return [...nonSeq, ...wanted];
        });
    }, [restoreDone, orderedShots, segmentList, setEdges, buildEdge]);

    /* ── #67v2: Auto-save canvas wiring to project store (debounced, gated) ── */
    useEffect(() => {
        // GATE: Do not save until hydration restore has completed.
        // This prevents the race: mount blank → autosave writes empty → data lost.
        // Perf: `nodes` changes on every drag frame; gate on the reactive twin so
        // the effect re-runs only after restore and after position updates are
        // committed. Autosave itself still reads the live `nodes` inside.
        if (!restoreDone) return;

        const timeout = setTimeout(() => {
            try {
                // #51b: persist by PERMANENT identity (shotrow-{id}), not position
                const idxToRow = new Map<string, string>();
                for (const s of orderedShots) {
                    if (s.shotRowId) idxToRow.set(`shot-${s.shotIndex}`, `${SHOTROW_ID_PREFIX}${s.shotRowId}`);
                }

                const positions: Record<string, { x: number; y: number }> = {};
                const extras: Array<{ id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> }> = [];

                for (const node of nodes) {
                    positions[toPersistedId(node.id, idxToRow)] = { ...node.position };
                    // Save extra nodes (not shot cards — those are rebuilt from props)
                    if (node.type && !node.id.startsWith('shot-')) {
                        const cleanData: Record<string, unknown> = {};
                        for (const [k, v] of Object.entries(node.data as Record<string, unknown>)) {
                            // Strip functions (rehydrated on load) and legacy croppedDataUrl
                            // (giant base64 — replaced by croppedMediaKey + media-store blob)
                            if (typeof v !== 'function' && k !== 'croppedDataUrl') cleanData[k] = v;
                        }
                        // A group saves each card by its lasting id (never a list position).
                        if (node.type === 'groupNode' && Array.isArray(cleanData.childNodeIds)) cleanData.childNodeIds = persistGroupMembers(cleanData.childNodeIds as string[], idxToRow);
                        extras.push({
                            id: node.id,
                            type: node.type,
                            position: { ...node.position },
                            data: cleanData,
                        });
                    }
                }

                // Strip sequence edges (auto-rebuilt)
                const persistEdges = edges
                    .filter(e => !e.id.startsWith('edge-seq-'))
                    .map(unrerouteForSave)   // a cable on a collapsed group's chip saves its real ends
                    .map(e => ({
                        id: e.id,
                        // #51b: endpoints by permanent identity
                        source: toPersistedId(e.source, idxToRow),
                        target: toPersistedId(e.target, idxToRow),
                        sourceHandle: e.sourceHandle || undefined,
                        targetHandle: e.targetHandle || undefined,
                        type: e.type,
                    }));

                // t_a86c69b4: carry the camera the user left the canvas at. Read from the ref
                // (kept current by `onMoveEnd`) and fall back to whatever the store already has,
                // so a save triggered by a node drag never wipes a camera it did not observe.
                const storeWiring = useProjectStore.getState().project?.canvasWiring;
                const viewport = canvasViewportRef.current ?? storeWiring?.viewport ?? undefined;
                // Whether the camera actually moved since the last save. A viewport-only change
                // (the user just panned) must persist even though positions/extras are untouched.
                const viewportChanged = !!viewport && (
                    viewport.x !== storeWiring?.viewport?.x ||
                    viewport.y !== storeWiring?.viewport?.y ||
                    viewport.zoom !== storeWiring?.viewport?.zoom
                );

                // NO-CLOBBER: never write empty wiring over non-empty store wiring —
                // EXCEPT when the user explicitly removed wires/nodes this session
                // (userRemovedWiringRef): a deliberate clear must persist.
                if (!userRemovedWiringRef.current && !viewportChanged &&
                    extras.length === 0 && persistEdges.length === 0 && storeWiring &&
                    ((storeWiring.extras?.length || 0) > 0 || (storeWiring.edges?.length || 0) > 0)) {
                    DEBUG_MUYBRIDGE && console.log(`[Muybridge] #67v2: no-clobber — skipping empty save over non-empty store wiring`);
                    return;
                }

                useProjectStore.getState().updateCanvasWiring({
                    version: 2,
                    positions,
                    extras,
                    edges: persistEdges,
                    // t_fe4e1d17: the Muybridge's OWN order (the gold cable / timeline) lives in the
                    // SAME wiring record — carry it through, or this autosave would wipe it.
                    ...(storeWiring?.shotOrder ? { shotOrder: storeWiring.shotOrder } : {}),
                    ...(viewport ? { viewport } : {}),
                });
            } catch { /* store unavailable */ }
        }, 500);
        return () => clearTimeout(timeout);
    }, [nodes, edges, restoreDone, viewportTick]);

    /* ── Sync node data when state changes (NOT position — RF owns that) ── */
    useEffect(() => {
        // Guard: skip when orderedShots is empty to prevent setNodes cycle during reset
        if (orderedShots.length === 0) return;

        setNodes(prev => {
            let changed = false;
            const next = prev.map(node => {
                if (!node.id.startsWith('shot-')) return node;
                const shotIndex = parseInt(node.id.replace('shot-', ''), 10);
                const shot = orderedShots.find(s => s.shotIndex === shotIndex);
                if (!shot) return node;
                const i = orderedShots.indexOf(shot);
                const newData = buildShotData(shot, i) as Record<string, unknown>;
                // Shallow-compare key data fields to avoid unnecessary object churn
                const oldData = node.data as Record<string, unknown>;
                // Compare motionState by VALUE to avoid reference-identity thrashing.
                // buildShotData returns the find() result or a cached fallback — both may
                // be new references when the parent motionStates array is replaced.
                const oldMotion = oldData.motionState as MuybridgeState | undefined;
                const newMotion = newData.motionState as MuybridgeState | undefined;
                const motionSame = motionScalarsEqual(oldMotion, newMotion);
                if (
                    oldData.shotLabel === newData.shotLabel &&
                    oldData.approvedImageUrl === newData.approvedImageUrl &&
                    motionSame &&
                    oldData.isChainBroken === newData.isChainBroken &&
                    oldData.transferMode === newData.transferMode &&
                    oldData.isTransferSource === newData.isTransferSource &&
                    oldData.performanceVideo === newData.performanceVideo &&
                    oldData.isGeneratingPerfTransfer === newData.isGeneratingPerfTransfer &&
                    oldData.isFirst === newData.isFirst &&
                    oldData.isLast === newData.isLast
                ) {
                    return node; // no change — preserve reference
                }
                changed = true;
                // M3.2k: merge-preserve extractedFrames + grabbedFrame (not in buildShotData, set by shot component)
                return { ...node, data: {
                    ...newData,
                    extractedFrames: oldData.extractedFrames,
                    grabbedFrame: oldData.grabbedFrame,
                } };
            });
            return changed ? next : prev;
        });
    }, [orderedShots, buildShotData, setNodes]);

    /* ── Sync edge STYLES only (we never recreate edges — RF owns that) ── */
    useEffect(() => {
        setEdges(prev => {
            let changed = false;
            const next = prev.map(edge => {
                if (!edge.source.startsWith('shot-') || !edge.target.startsWith('shot-')) return edge;
                const toIdx = parseInt(edge.target.replace('shot-', ''), 10);
                const fromIdx = parseInt(edge.source.replace('shot-', ''), 10);
                const isBroken = chainBreaks.has(toIdx);
                const fromMotion = motionStates.find(s => s.shotIndex === fromIdx);
                const isGenerating = fromMotion?.status === 'generating';
                // Compare current style to avoid creating new objects when nothing changed
                const curStroke = (edge.style as any)?.stroke;
                const curDash = (edge.style as any)?.strokeDasharray;
                const wantStroke = isBroken ? EDGE_BROKEN_COLOR : EDGE_COLOR;
                const wantDash = isBroken ? '8 5' : undefined;
                if (
                    edge.animated === isGenerating &&
                    curStroke === wantStroke &&
                    curDash === wantDash
                ) {
                    return edge; // no change — preserve reference
                }
                changed = true;
                return {
                    ...edge,
                    animated: isGenerating,
                    style: {
                        stroke: wantStroke,
                        strokeWidth: 3.5,
                        strokeDasharray: wantDash,
                    },
                    markerEnd: { type: MarkerType.ArrowClosed, color: wantStroke },
                };
            });
            return changed ? next : prev;
        });
    }, [chainBreaks, motionStates, setEdges]);

    /* ── Edge changes — pass straight through to ReactFlow ── */
    // StoryTown's own yes/no box (never window.confirm: that grey browser box FREEZES the page —
    // it froze the AD + test browser live). `askConfirm` resolves only on an explicit yes, so a
    // Cancel / Escape / outside-click does nothing. Three doors reach this path (the user's delete
    // gesture, Shift/Alt-click and the AD) and every one of them must still get the box — never
    // an auto-yes. The prop stays a prop so the panel can own the wording.
    const confirmOffTimeline = useCallback(async (question: string): Promise<boolean> => {
        if (props.onConfirm) return await props.onConfirm(question);
        return await askConfirm({ message: question, okLabel: 'Take off', danger: true });
    }, [props.onConfirm]);

    /* (t_78a09fed) A removal can ANSWER. The ordinary callers (`onEdgesChange`, Shift/Alt-click)
       ignore a callback's return value, so the SAME function serves both: a plain call is the
       gesture's own path, a call with `report` is a door that must know the director's answer.
       The answer is the click on StoryTown's own box — a No resolves `'refused'` AT ONCE, so the
       AD's cut never waits out the poll budget for a cable that is (by design) still drawn. */
    type EdgeChangeAnswer = 'cut' | 'refused';
    const handleEdgesChange = useCallback((changes: EdgeChange[], report?: (answer: EdgeChangeAnswer) => void) => {
        // GOLD deletions (the owner): deleting a gold cable does NOT silently
        // reorder the timeline. It asks "Take shot B off the timeline?" and
        // only removes B from the timeline order if the user confirms. The
        // gold cable itself is derived, so we drop the derived edge locally at
        // once either way (it would redraw on the next render otherwise).
        const removedSeq = changes
            .filter(c => c.type === 'remove')
            .map(c => (c as { id: string }).id)
            .filter(id => id.startsWith('edge-seq-'));
        if (removedSeq.length > 0) {
            // The gold cable is DERIVED, so it is dropped locally at once either way (it would redraw
            // on the next render otherwise) — but NOTHING reaches the timeline door before the answer.
            userRemovedWiringRef.current = true;
            onEdgesChangeRF(changes.filter(c => !(
                c.type === 'remove' && (c as { id: string }).id.startsWith('edge-seq-')
            )));
            if (!onSequenceChange) { report?.('refused'); return; }
            const allIdx = orderedShots.map(s => s.shotIndex);
            for (const id of removedSeq) {
                const ed = edges.find(e => e.id === id);
                if (!ed) continue;
                const toIdx = parseInt((ed.target ?? '').replace('shot-', ''), 10);
                if (isNaN(toIdx)) continue;
                const label = orderedShots.find(s => s.shotIndex === toIdx)?.shotLabel ?? String(toIdx);
                // GOLD = the timeline (t_40cabfd0): deleting a gold cable only takes the shot OFF the
                // timeline when the user says yes — and the write waits for that answer (the ONE door:
                // applyTimelineRequest via onSequenceChange, never a local reorder).
                void (async () => {
                    if (!(await confirmOffTimeline(`Take shot ${label} off the timeline?`))) {
                        report?.('refused'); // (t_78a09fed) the door learns it NOW, not after a 120 s poll
                        return; // Cancel = nothing
                    }
                    const taken = applyTimelineRequest(allIdx, { mode: 'takeOff', shot: toIdx }); // ONE door
                    if (taken.ok) {
                        onSequenceChange(taken.order);
                        props.onToast?.(`Shot ${label} taken off the timeline`, 'info');
                    } else {
                        props.onToast?.(taken.reason ?? 'That shot could not be taken off the timeline.', 'warning');
                    }
                    report?.(taken.ok ? 'cut' : 'refused');
                })();
                break; // one asked removal per gesture
            }
            return;
        }

        const hasRemoval = changes.some(c => c.type === 'remove');
        report?.(hasRemoval ? 'cut' : 'refused');
        if (hasRemoval) {
            takeSnapshot();
            // #67v3: a user-initiated removal legitimizes persisting empty wiring
            userRemovedWiringRef.current = true;
            /* ── t_50fc8b6f: CUTTING A GREEN CABLE LOSES THE SOUND ──────────────────────────────
               The wire and the timeline link are ONE meaning, so they must also end together —
               otherwise cutting the green cable would leave the shot still linked to music with
               its job stuck on Audio to Video and NO cable to show it (two truths, the bug this
               card forbids). Cutting the cable therefore un-links the shot through the SAME pure
               door the timeline menu's "Unlink from sound" uses (`unlinkShots` + `keepModelPick`),
               so the job re-derives from what is still wired (a2v → keyframes / FLF / i2v / t2v)
               and a pick the new job can't make is dropped. Ctrl+Z restores the edge AND the
               segment (shot-undo snapshots segments on the editor's own undo path). */
            /* H-RT-28's KIND pin is superseded by the owner GO 2026-11-14 ("removing inputs goes back"): a picture cable
               cut re-derives the mode in the wiring pass, on the SAME model (engine and length never change). */
            const removedSoundShots = new Set<string>();
            for (const c of changes) {
                if (c.type !== 'remove') continue;
                const ed = edges.find(e => e.id === (c as { id: string }).id);
                if (!ed || ed.sourceHandle !== 'audio-out' || ed.targetHandle !== 'audio-in') continue;
                const segId = ed.target.startsWith('segment-') ? ed.target.slice('segment-'.length) : null;
                if (segId) removedSoundShots.add(segId);
            }
            if (removedSoundShots.size > 0) {
                const st = useSegments.getState();
                const wiredById = useSegmentWired.getState().byId;
                const victims = st.segments.filter(s => removedSoundShots.has(s.id) && isSoundLinked(s));
                if (victims.length) {
                    const facts = new Map(victims.map(s => [s.id, inputFactsOf(s, wiredById[s.id])]));
                    const off = unlinkShots(victims, Date.now(), facts).map((s, i) => ({ ...s, ...modeFollowsInputs(victims[i], { soundUnlinked: true }, facts.get(s.id), { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength }) }));
                    for (const s of off) st.update(s.id, s);
                    props.onToast?.(`Cut the sound cable — this shot is no longer linked to music (it is now ${JOB_LABEL[off[0].job] ?? off[0].job}). Ctrl+Z puts it back.`, 'info');
                }
            }
        }
        onEdgesChangeRF(changes);
    }, [onEdgesChangeRF, takeSnapshot, orderedShots, edges, onSequenceChange, props, confirmOffTimeline]);

    /* t_3cfafcfc: the AD's CUT door must run the CURRENT removal path (this callback), so the
       registration effect (which runs once on mount) reads it through a ref synced every render.
       Reading it directly would pin the first render's closure — which holds stale `edges`, so the
       gold question would name the wrong shot. */
    const handleEdgesChangeRef = useRef(handleEdgesChange);
    handleEdgesChangeRef.current = handleEdgesChange;

    /* t_3eb9a950: the live connect-gesture's class hooks (set by the mount effect below).
       The canvas's onConnectStart/onConnectEnd read this ref, so the effect can register the
       very same handlers the ReactFlow props point at — one gesture, one class toggle. */
    const connectGestureRef = useRef<{ start: () => void; end: () => void; gold: (on: boolean) => void } | null>(null);

    /* ── M3.2b/M3.2f: Sync Output node connectedFrames + prompt override on edge/node change ──
     *
     * NODE PERF INVARIANT §4.1: Never depend on whole nodes/edges array in an
     * effect that calls setNodes. Depend on a memoized *signature* of the
     * specific wiring we care about, and read current state from refs inside.
     *
     * outputWiringSig captures the edges that terminate at Output nodes
     * (first, mid, last, prompt, motion ports). The effect only re-runs
     * when actual wiring changes — not on drags, keystrokes, or selection.
     */
    const outputWiringSig = useMemo(
        () => edges
            .filter(e => {
                const h = e.targetHandle;
                return h === 'first' || h === 'mid' || h === 'last' || h === 'prompt' || h === 'motion' || h === 'refs';
            })
            .map(e => `${e.source}:${e.sourceHandle}>${e.target}:${e.targetHandle}`)
            .sort()
            .join(','),
        [edges],
    );

    // Import-image hydration: after reload, wired import/angle nodes hold only a
    // durable mediaKey (blob: imageUrl scrubbed at restore). resolveFrameImg reads
    // synchronously via getCachedMediaUrl, so prime the cache from IDB once, then
    // bump the tick to re-run the connectedFrames sync below.
    // ponytail: primes ALL keyed import nodes, not just wired ones — fine for
    // canvas-sized node counts; filter by edges if canvases grow huge.
    const importHydrationRan = useRef(false);
    const [importHydrationTick, setImportHydrationTick] = useState(0);
    useEffect(() => {
        if (importHydrationRan.current) return;
        const pending = nodes.filter(n => {
            const nd = n.data as Record<string, unknown>;
            return n.type === 'importNode' && typeof nd.mediaKey === 'string' && !nd.imageUrl;
        });
        if (pending.length === 0) return;
        importHydrationRan.current = true;
        (async () => {
            try {
                const { resolveMediaUrl } = await import('@/lib/media-url-cache');
                await Promise.allSettled(pending.map(n =>
                    resolveMediaUrl((n.data as Record<string, unknown>).mediaKey as string)
                ));
            } catch { /* non-fatal — frames just stay unresolved */ }
            setImportHydrationTick(t => t + 1);
        })();
    }, [nodes.length]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const currentNodes = nodesRef.current;
        const currentEdges = edgesRef.current;
        const outputNodes = currentNodes.filter(n => n.type === 'output');
        if (outputNodes.length === 0) return;

        let changed = false;
        const nextNodes = currentNodes.map(node => {
            if (node.type !== 'output') return node;
            const d = node.data as Record<string, unknown>;

            // Resolve frame images from connected edges
            // M3.2k: Resolve frame by edge's sourceHandle (not just approvedImageUrl)
            // #49: For first/last frames, prefer the durable hi-res storyboard still
            // over the 720p video-extracted frame. Video extraction is lossy (canvas
            // capture at video.videoWidth) and silently degrades keyframed generation.
            // Mid-frame has no storyboard equivalent, so extracted.mid is correct.
            const resolveFrameImg = (portId: string): string | undefined => {
                const edge = currentEdges.find(e => e.target === node.id && e.targetHandle === portId);
                if (!edge) return undefined;
                const src = currentNodes.find(n => n.id === edge.source);
                if (!src?.data) return undefined;
                const sd = src.data as Record<string, unknown>;
                const extracted = sd.extractedFrames as { first?: string; mid?: string; last?: string } | undefined;
                const grabbed = sd.grabbedFrame as string | undefined;
                const handle = edge.sourceHandle || '';
                const durableStill = sd.approvedImageUrl as string | undefined;
                // Reload path: sd.imageUrl (a blob: URL) is scrubbed by the restore
                // sanitizer; the durable mediaKey survives. The import-hydration effect
                // primes media-url-cache from IDB, so this read is synchronous here.
                const keyUrl = typeof sd.mediaKey === 'string' ? getCachedMediaUrl(sd.mediaKey) : undefined;

                // §3c REVISED: image-out resolves via edge.data.frame
                if (handle === 'image-out') {
                    const frameChoice = (edge.data?.frame as string) || 'first';
                    if (frameChoice === 'custom' && grabbed) return grabbed;
                    if (frameChoice === 'last')  return extracted?.last || durableStill || (sd.imageUrl as string) || keyUrl || undefined;
                    if (frameChoice === 'mid')   return extracted?.mid || (sd.imageUrl as string) || keyUrl || undefined;
                    // 'first' or fallback — prefer durable storyboard still, then a plain dropped image (Bin/import nodes store sd.imageUrl)
                    return durableStill || extracted?.first || (sd.imageUrl as string) || keyUrl || undefined;
                }

                // Legacy handle fallbacks (backward compat for existing saved edges)
                if (handle === 'grab-out' && grabbed) return grabbed;
                if (handle === 'first-frame') return durableStill || extracted?.first || undefined;
                if (handle === 'last-frame') return durableStill || extracted?.last || undefined;
                if (handle === 'mid-frame' && extracted?.mid) return extracted.mid;
                if (handle === 'style-out') return (sd.imageUrl as string) || durableStill || undefined;
                // A1 Phase 2: Reframe node → use media-store cached blob URL (perf-invariant #5)
                if (handle === 'reframed-out') {
                    const key = sd.croppedMediaKey as string | undefined;
                    if (key) return getCachedMediaUrl(key) || undefined;
                    return (sd.croppedDataUrl as string) || undefined;
                }
                // Fallback: still image (no video yet, or extraction failed)
                return durableStill || keyUrl || undefined;
            };

            const first = resolveFrameImg('first');
            const mid = resolveFrameImg('mid');
            const last = resolveFrameImg('last');
            const oldFrames = d.connectedFrames as { first?: string; mid?: string; last?: string } | undefined;

            // Phase 1 References (ADDITIVE): 'refs' is a MULTI-image port — collect ALL
            // incoming edges and resolve each source image with the SAME rules as
            // first/mid/last. resolveFrameImg above is a single-edge (find-first) resolver,
            // so this parallel edge-taking resolver mirrors it without touching it.
            // ponytail: duplicates the resolution branches to keep first/mid/last strictly
            // untouched (reviewer hard-constraint: additive only); collapse into one helper
            // once the Ingredients path is wired and the additive constraint is lifted.
            // TODO Phase 2: pass connectedReferences to Ingredients workflow — see docs/MUYBRIDGE_VIDEO_NODE_REDESIGN.md
            const resolveRefImg = (edge: Edge): string | undefined => {
                const src = currentNodes.find(n => n.id === edge.source);
                if (!src?.data) return undefined;
                const sd = src.data as Record<string, unknown>;
                const extracted = sd.extractedFrames as { first?: string; mid?: string; last?: string } | undefined;
                const grabbed = sd.grabbedFrame as string | undefined;
                const handle = edge.sourceHandle || '';
                const durableStill = sd.approvedImageUrl as string | undefined;
                const keyUrl = typeof sd.mediaKey === 'string' ? getCachedMediaUrl(sd.mediaKey) : undefined;
                if (handle === 'image-out') {
                    const frameChoice = (edge.data?.frame as string) || 'first';
                    if (frameChoice === 'custom' && grabbed) return grabbed;
                    if (frameChoice === 'last')  return extracted?.last || durableStill || (sd.imageUrl as string) || keyUrl || undefined;
                    if (frameChoice === 'mid')   return extracted?.mid || (sd.imageUrl as string) || keyUrl || undefined;
                    return durableStill || extracted?.first || (sd.imageUrl as string) || keyUrl || undefined;
                }
                if (handle === 'grab-out' && grabbed) return grabbed;
                if (handle === 'first-frame') return durableStill || extracted?.first || undefined;
                if (handle === 'last-frame') return durableStill || extracted?.last || undefined;
                if (handle === 'mid-frame' && extracted?.mid) return extracted.mid;
                if (handle === 'style-out') return (sd.imageUrl as string) || durableStill || undefined;
                if (handle === 'reframed-out') {
                    const key = sd.croppedMediaKey as string | undefined;
                    if (key) return getCachedMediaUrl(key) || undefined;
                    return (sd.croppedDataUrl as string) || undefined;
                }
                return durableStill || keyUrl || undefined;
            };
            const connectedReferences = currentEdges
                .filter(e => e.target === node.id && e.targetHandle === 'refs')
                .map(resolveRefImg)
                .filter((u): u is string => !!u);
            const oldRefs = (d.connectedReferences as string[] | undefined) || [];
            const refsSame = oldRefs.length === connectedReferences.length
                && oldRefs.every((u, i) => u === connectedReferences[i]);

            // M3.2f: detect prompt override (Prompt node connected to prompt port)
            const promptEdge = currentEdges.find(e => e.target === node.id && e.targetHandle === 'prompt');
            const hasPromptOverride = !!promptEdge;

            // #59 A4: Derive live container label from wiring
            // Uses shotCode + versionLetter from connected shot nodes
            const firstEdge = currentEdges.find(e => e.target === node.id && e.targetHandle === 'first');
            const lastEdge = currentEdges.find(e => e.target === node.id && e.targetHandle === 'last');
            const firstSrc = firstEdge ? currentNodes.find(n => n.id === firstEdge.source) : undefined;
            const lastSrc = lastEdge ? currentNodes.find(n => n.id === lastEdge.source) : undefined;
            const firstData = firstSrc?.data as Record<string, unknown> | undefined;
            const lastData = lastSrc?.data as Record<string, unknown> | undefined;
            const toTakeNum = (letter: string) => letter.charCodeAt(0) - 64;
            let derivedLabel: string | undefined;
            if (firstData?.shotCode || lastData?.shotCode) {
                const fromCode = firstData?.shotCode as string | undefined;
                const fromVer = firstData?.versionLetter as string | undefined;
                const toCode = lastData?.shotCode as string | undefined;
                const toVer = lastData?.versionLetter as string | undefined;
                const fromLabel = fromCode ? `${fromCode}${fromVer ? ` T${toTakeNum(fromVer)}` : ''}` : undefined;
                const toLabel = toCode ? `${toCode}${toVer ? ` T${toTakeNum(toVer)}` : ''}` : undefined;
                if (fromLabel && toLabel) {
                    // Derive scene number from the shot code's leading digits
                    const sceneNum = fromCode?.match(/^(\d+)/)?.[1] || '1';
                    derivedLabel = `SC${sceneNum}: ${fromLabel}→${toLabel}`;
                } else if (fromLabel) {
                    derivedLabel = fromLabel;
                } else if (toLabel) {
                    derivedLabel = toLabel;
                }
            }

            if (oldFrames?.first === first && oldFrames?.mid === mid && oldFrames?.last === last && refsSame && d.hasPromptOverride === hasPromptOverride && d.derivedLabel === derivedLabel) {
                return node; // no change
            }
            changed = true;
            return {
                ...node,
                data: {
                    ...d,
                    connectedFrames: { first, mid, last },
                    connectedReferences,
                    hasPromptOverride,
                    derivedLabel,
                    // #59: pass identity for filename computation
                    fromShotRowId: firstData?.shotRowId as string | undefined,
                    toShotRowId: lastData?.shotRowId as string | undefined,
                },
            };
        });
        if (changed) setNodes(nextNodes);
    }, [outputWiringSig, importHydrationTick, setNodes]); // eslint-disable-line react-hooks/exhaustive-deps

    // M3.2h: Image-family slots — any image source can connect to any image slot (Vision Principle 1)
    // 'image-in' = the reframe/Crop (and other still-tool) modifier input. Without it here,
    // wiring a card's frame into a Crop modifier was silently rejected → "no way to connect them".
    // 'refs' is additive & MULTI: image sources may target it, but it is NOT in
    // SINGLE_CONSUMER_INPUTS nor the imageSlots dedup below, so it keeps many edges.
    const IMAGE_SLOTS = ['frame-in', 'image-in', 'first', 'mid', 'last', 'refs', 'more'];
    // Shot cards (segments): their out-port feeds the next shot's chain or any picture slot;
    // direction cards wire into a shot's 'prompt'.
    const VALID_CONNECTIONS: Record<string, string[]> = {
        'sequence-out': ['sequence-in'],              // sequence to sequence ONLY
        'first-frame':  IMAGE_SLOTS,                 // any frame → any image slot
        'mid-frame':    IMAGE_SLOTS,
        'last-frame':   IMAGE_SLOTS,
        'image-out':    IMAGE_SLOTS,                 // imported image → any image slot
        // ponytail: 'reframed-out' (every still tool's output) was missing, and the
        // fallback below is `allow unknown`, so a Crop output could be dragged into a
        // prompt-in. It carries an image like any other image source — declare it.
        'reframed-out': IMAGE_SLOTS,
        // ponytail: 'sfx' was a dead target — no node in the graph declares that handle.
        // Audio's real destination is the Scene Audio node's audio-in.
        'audio-out':    ['audio-in'],                 // audio → Scene Audio node (type-safe between kinds)
        'prompt-out':   ['prompt-in', 'prompt'],      // prompt to prompt-in (shot) or prompt (output)
        'style-out':    ['prompt-in', ...IMAGE_SLOTS], // import style → prompt-in or any image slot
        'grab-out':     IMAGE_SLOTS,                   // M3.2k: grabbed frame → any image slot
        'video-out':    IMAGE_SLOTS,                   // output video → image slots
    };

    /* ── t_f326192d: THE MEANING OF A CABLE COMES FROM WHAT IT CONNECTS. ──
     * The per-role dots are hidden; a card has ONE small grab spot (source) and its
     * WHOLE BODY is a drop target (the `hub` handle). So a connection arrives here with
     * the hub's neutral ids — this helper reads the two NODE KINDS and asks the ONE
     * shared rule (`resolveConnectionMeaning`, the same fn the 1st AD calls) what the
     * cable MEANS, then hands back the REAL handles the wiring pass knows. */
    const nodeKindOf = useCallback((nodeId: string | null | undefined): ConnectNodeKind => {
        if (!nodeId) return 'unknown';
        const n = nodesRef.current.find(x => x.id === nodeId);
        if (!n) return 'unknown';
        if (n.type === 'segmentNode') {
            const segId = (n.data as Record<string, unknown>)?.segmentId as string | undefined;
            const seg = segId ? useSegments.getState().segments.find(s => s.id === segId) : undefined;
            return nodeKindFromType('segmentNode', !!seg && isSoundJob(seg.job));
        }
        return nodeKindFromType(n.type, undefined, n.data as Record<string, unknown>);
    }, []);
    /** TOOLS-B5: tool cards' drop zones ask the canvas what KIND the dragged wire's card is. */
    const toolDropCtx = useMemo<ToolDropContextValue>(() => ({ kindOf: (id: string) => nodeKindOf(id) }), [nodeKindOf]);
    /** Canvas SPEED: the handle ids each card's cables use (a light card mounts exactly those), and the
     *  hovered card (the only one besides the selected that may mount a <video>). */
    const handlesOfNodes = useMemo(() => handlesByNode(edges), [edges]);
    const onNodeHoverIn = useCallback<NodeMouseHandler>((_e, n) => useCanvasHover.setState({ id: n.id }), []);
    const onNodeHoverOut = useCallback<NodeMouseHandler>((_e, n) => { if (useCanvasHover.getState().id === n.id) useCanvasHover.setState({ id: null }); }, []);

    /** Resolve the MEANING of a connection from its two node kinds (or null when it makes no sense). */
    const meaningOf = useCallback((connection: Edge | Connection) => {
        const res = resolveConnectionMeaning({
            sourceKind: nodeKindOf(connection.source),
            targetKind: nodeKindOf(connection.target),
        });
        return res.ok ? res : null;
    }, [nodeKindOf]);

    /* ── t_3eb9a950 — the full-card `in` hub is a DROP ZONE, never a mouse trap ──
       The 100%-of-card hub handle covers the card so a cable dropped anywhere connects. But
       React Flow gives a connectable TARGET handle `.connectionindicator { pointer-events: all }`
       exactly when NO cable is being dragged — so the hub swallowed every plain mouse-down and
       the card could never be MOVED (owner: "the whole card now drags cable out").
       React Flow v12 puts NO `connecting` class on the pane (only draggable/dragging/selection),
       so we track the connect gesture ourselves and put the class on the ROOT element: CSS then
       makes the hub `pointer-events: none` normally and `auto` only while a cable is in flight
       (the rule pair lives in muybridge-nodes.css / segment-card.css). The drop-anywhere
       behaviour is unchanged; the plain mouse-down reaches the node and drags it. */
    useEffect(() => {
        const root = document.documentElement;
        const onStart = () => root.classList.add('mb-connecting');
        // t_db1fc890 — `mb-connecting--gold` tints the plug pointer gold while the COMPASS
        // says gold, so the mouse and the live line agree (see the cursor arm at the end of
        // muybridge-nodes.css). Cleared with the gesture, never left behind.
        const onGold = (on: boolean) => root.classList.toggle('mb-connecting--gold', on);
        const onEnd = () => { root.classList.remove('mb-connecting'); root.classList.remove('mb-connecting--gold'); };
        connectGestureRef.current = { start: onStart, end: onEnd, gold: onGold };
        return () => {
            // Never leave the class behind — a stuck `mb-connecting` would keep the hub live.
            root.classList.remove('mb-connecting');
            root.classList.remove('mb-connecting--gold');
            connectGestureRef.current = null;
        };
    }, []);

    /* ── t_db1fc890 — the COMPASS tracking (two live facts, no re-render) ──
       `compassDragRef` = the drag's screen origin, so the compass can paint the pointer gold
       (`html.mb-connecting--gold`) the moment the hand goes SIDEWAYS — the same rule
       `KindConnectionLine` paints the live line with. Screen px are used on purpose: only the
       ANGLE matters, so no canvas zoom / pan enters it.
       ⚠️ This RF build (12.10) has NO `onConnectDrag` prop, so the live colour is driven by a
       document-level `mousemove`/`touchmove` listener attached for the DURATION of the gesture
       (added in `handleConnectStart`, removed in `handleConnectEnd`) — never a render loop. */
    const compassDragRef = useRef<{ x: number; y: number } | null>(null);
    const compassMoveRef = useRef<((event: MouseEvent | TouchEvent) => void) | null>(null);
    /* ── t_a3557818 — THE LAST POINTER POINT (screen px), kept for the WHOLE gesture. ──
       React Flow calls `onConnect` BEFORE `onConnectEnd`, so a "drop" ref written in
       `onConnectEnd` is ALWAYS one gesture stale when `onConnect` reads it — that is why
       the gold branch never ran and a sideways drop connected nothing. The drop side is
       therefore read from the POINTER (this ref) inside `onConnect`, and `onConnectEnd`
       only clears it. Written on every move, so it survives a gesture that ends in
       `onConnectEnd` without a final move; cleared at both ends of the gesture. */
    const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
    /* ── t_5605f2b2 — DID `onConnect` ALREADY MAKE THIS CABLE? ──
       The release handler (`handleConnectEnd`) finishes a SIDEWAYS drop on a card's side strip,
       because both strips are `type="source"` handles and React Flow's default STRICT mode
       refuses source→source BEFORE `isValidConnection`/`onConnect` ever run (a source→source
       release is not a connection at all — xyflow just drops the gesture). But a LEGACY
       dot-to-dot drag and any pair XYFlow DOES resolve still arrive through `onConnect`, so the
       release handler must NOT repeat them. `onConnect` sets this flag; the release handler
       reads and clears it. It is cleared at BOTH ends of every gesture so a stale `true` can
       never leak into the next drag. */
    const connectMadeEdgeRef = useRef(false);
    /* The ONE screen→flow converter, read through a ref so `onConnect` (a stable callback
       with `[]` deps) always calls the CURRENT instance. Falls back to the raw point when
       React Flow isn't mounted — then `dropFromPointer` simply finds "not over the card". */
    const screenToFlowPositionRef = useRef<(p: { x: number; y: number }) => { x: number; y: number }>(
        (p) => rfInstance.current?.screenToFlowPosition(p) ?? p,
    );
    /* Job 4 — the Story Bible / camera cable rule (canvas-cables). null = the cable may go; else the plain refusal.
       Read through refs so the stable connect callbacks always see the live cards. */
    const cablePlanRef = useRef<(c: { source: string | null; target: string | null; sourceHandle?: string | null }, camera?: string) => CablePlan>(() => ({ ok: false, message: '' }));
    cablePlanRef.current = (c, camera) => {
        const src = nodesRef.current.find(n => n.id === c.source);
        const p = useProjectStore.getState().project;
        const cd = src?.type === COVERAGE_NODE_TYPE ? src.data as unknown as CoverageCardData : null;
        const cst = cd && p ? coverageCardState(p, cd) : null;
        const cams = cd && c.sourceHandle == null && p ? (cst?.cameras ?? []).filter(x => x.lineId) : undefined;
        const lost = cd?.sceneId && p && !cst ? lostLooseMessage(p, cd.sceneId) : undefined;   // scene gone ≠ "no camera yet"
        return planCable({ source: src, targetId: c.target, sourceKind: nodeKindOf(c.source), targetKind: nodeKindOf(c.target),
            sourceHandle: c.sourceHandle, camera, cameras: cams, edges: edgesRef.current, lost });
    };
    const cableRefusalRef = useRef<(c: { source: string | null; target: string | null; sourceHandle?: string | null }) => string | null>(() => null);
    cableRefusalRef.current = (c) => {
        // the hand always drags from a point; a missing handle is the hub's neutral `out`
        const r = cablePlanRef.current({ ...c, sourceHandle: c.sourceHandle ?? CONNECT_HUB_OUT });
        return r.ok ? null : r.message;
    };
    /* Job 4 — THE ONE WRITER for a Story Bible / camera cable: the hand's onConnect and the AD's connect door both land here
       (planCable → resolveConnectionMeaning). One wire per source point, never a re-patch; an existing wire = said, not doubled. */
    const writeCableRef = useRef<(c: { source: string | null; target: string | null; sourceHandle?: string | null }, camera?: string) => { ok: boolean; message: string; edgeId?: string }>(() => ({ ok: false, message: '' }));
    writeCableRef.current = (c, camera) => {
        const plan = cablePlanRef.current(c, camera);
        if (!plan.ok) return plan;
        const tgt = nodesRef.current.find(n => n.id === c.target);
        const segs = useSegments.getState().segments;
        const segId = tgt?.type === 'segmentNode' ? (tgt.data as Record<string, unknown>)?.segmentId as string | undefined : undefined;
        const seg = segId ? segs.find(x => x.id === segId) ?? null : null;
        const p = useProjectStore.getState().project;
        const message = p ? cableSentence(plan.ref, seg ? shotName(seg.id, segs) : 'the Edit card', seg, p, plan.already) : 'Wired.';
        if (plan.already) {
            const had = edgesRef.current.find(e => e.source === c.source && e.target === c.target && e.sourceHandle === plan.sourceHandle);
            return { ok: true, message, ...(had ? { edgeId: had.id } : {}) };
        }
        takeSnapshot();
        const edgeId = `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setEdges(eds => addEdge(dressEdge({
            id: edgeId,
            source: c.source || '', target: c.target || '', sourceHandle: plan.sourceHandle, targetHandle: CABLE_IN,
        } as Edge), eds));
        return { ok: true, message, edgeId };
    };
    /* Job 4 — a Story Bible / camera cable let go on EMPTY canvas: New picture (the Image tool on Generate) at that spot,
       its words + @mentions = applyCables — the SAME list a wired shot or Edit card gets. */
    const openCableNewPictureRef = useRef<(from: string, handle: string | null, screen: { x: number; y: number }) => void>(() => {});
    openCableNewPictureRef.current = (from, handle, screen) => {
        const plan = cablePlanRef.current({ source: from, target: null, sourceHandle: handle ?? CONNECT_HUB_OUT });
        const p = useProjectStore.getState().project;
        // a source refusal says so; the (empty) target's own refusal is not a problem here — New picture is the target
        if (!plan.ok && plan.message !== REFERENCE_TARGET_REFUSAL) { props.onToast?.(plan.message, 'warning'); return; }
        if (!p) { props.onToast?.('Open a project first.', 'warning'); return; }
        const sourceHandle = plan.ok ? plan.sourceHandle : (handle === CONNECT_HUB_OUT ? REFERENCE_HANDLES.bibleOut : handle);
        const refs = cablesInto('new-picture', nodesRef.current, [{ source: from, sourceHandle, target: 'new-picture', targetHandle: CABLE_IN }]);
        const seed = applyCables('', [], refs, p);
        for (const w of seed.warnings) props.onToast?.(w, 'warning');
        if (!seed.text.trim()) return;
        const at = screenToFlowPositionRef.current(screen);
        setNewPictureAt({ x: at.x, y: at.y, prompt: seed.text, mentions: seed.links });
    };
    /** TOOLS-B5: the card a live drag started from, when it started on a SOURCE handle (the only
     *  drags the tool-card drop zones finish); null otherwise / between gestures. */
    const toolDragFromRef = useRef<string | null>(null);
    const handleConnectStart = useCallback((event: MouseEvent | TouchEvent, _params?: { nodeId: string | null; handleType?: string | null }) => {
        toolDragFromRef.current = _params?.handleType === 'source' ? (_params.nodeId ?? null) : null;
        connectGestureRef.current?.start();
        connectGestureRef.current?.gold(false);
        if (!('clientX' in event)) return;
        compassDragRef.current = { x: event.clientX, y: event.clientY };
        lastPointerRef.current = { x: event.clientX, y: event.clientY };
        const onMove = (moveEvent: MouseEvent | TouchEvent) => {
            if (!('clientX' in moveEvent) || !compassDragRef.current) return;
            lastPointerRef.current = { x: moveEvent.clientX, y: moveEvent.clientY };
            const { x, y } = compassDragRef.current;
            connectGestureRef.current?.gold(cableKindForDrag(moveEvent.clientX - x, moveEvent.clientY - y) === 'sequence');
        };
        compassMoveRef.current = onMove;
        window.addEventListener('mousemove', onMove);
        window.addEventListener('touchmove', onMove);
    }, []);

    /* ── TOOLS-B5 — THE ONE WRITER FOR A CABLE INTO A TOOL INPUT. ──
       Asks the ONE rule (`resolveToolInputConnection`); a refusal is a toast, never silent and
       never drawn. The edge is written on the rule's OWN source handle (`toolSourceHandle`) —
       so a drag that started on a shot's GOLD `sequence-out` becomes a clip cable from the
       shot's hub and the shot keeps its place + its gold sequence link (no sequence edge is
       touched). Single-consumer: a new cable into an occupied input re-patches it. */
    const connectToolInput = useCallback((connection: Connection) => {
        const tgtHandle = connection.targetHandle || '';
        const res = resolveToolInputConnection({
            sourceNodeId: connection.source,
            targetNodeId: connection.target,
            sourceKind: nodeKindOf(connection.source),
            sourceHandle: connection.sourceHandle,
            targetHandle: tgtHandle,
        });
        if (!res.ok) {
            props.onToast?.(res.message, 'warning');
            return;
        }
        connectMadeEdgeRef.current = true;
        takeSnapshot();
        setEdges(eds => {
            const next = eds.filter(e => !(e.target === connection.target && e.targetHandle === tgtHandle));
            return addEdge(
                dressEdge({
                    id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    source: connection.source || '',
                    target: connection.target || '',
                    sourceHandle: res.sourceHandle,
                    targetHandle: res.targetHandle,
                } as Edge),
                next,
            );
        });
    }, [nodeKindOf, props.onToast, takeSnapshot, setEdges]);
    const connectToolInputRef = useRef(connectToolInput);
    connectToolInputRef.current = connectToolInput;




    const isValidConnection = useCallback((connection: Edge | Connection) => {
        const srcHandle = connection.sourceHandle || '';
        const tgtHandle = connection.targetHandle || '';
        // Job 4: a Story Bible / camera cable — its own rule (canvas-cables), never the hub's kind table.
        if (isCableSourceType(nodesRef.current.find(n => n.id === connection.source)?.type)) return cableRefusalRef.current(connection) === null;

        // TOOLS-B1/B2/B4/B5: every tool input (Merge's three, Matte's clip in, a finishing
        // card's clip in) is a REAL per-port handle, not the whole-card hub — resolved by the
        // ONE tool-input rule before the hub logic below ever looks at `srcHandle`.
        if (isToolInputHandle(tgtHandle)) {
            return resolveToolInputConnection({
                sourceNodeId: connection.source,
                targetNodeId: connection.target,
                sourceKind: nodeKindOf(connection.source),
                sourceHandle: srcHandle,
                targetHandle: tgtHandle,
            }).ok;
        }

        // A hub connection (the `out` pip, a picture-zone CABLE STRIP, or the `in` drop
        // target) — the KIND rule decides. t_b69416f6: a drag from a side strip arrives
        // here with the strip id, so it is read as a hub source exactly like `out`.
        const isHub = isHubSourceHandle(srcHandle) || tgtHandle === CONNECT_HUB_IN
            || !VALID_CONNECTIONS[srcHandle];
        if (isHub && (isHubSourceHandle(srcHandle) || tgtHandle === CONNECT_HUB_IN)) {
            return meaningOf(connection) !== null;
        }

        // #67v2: Strict sequence pairing — sequence-in ONLY accepts sequence-out
        if (tgtHandle === 'sequence-in' && srcHandle !== 'sequence-out') return false;
        // Reverse: sequence-out can ONLY go to sequence-in
        // (#67v4: dead 'motion' allowance removed — the motion handle no longer exists)
        if (srcHandle === 'sequence-out' && tgtHandle !== 'sequence-in') return false;

        const allowed = VALID_CONNECTIONS[srcHandle];
        if (!allowed) return true; // allow unknown handles (except sequence, guarded above)
        if (!allowed.includes(tgtHandle)) return false;

        // M3.2k: Prevent the EXACT SAME frame (source+sourceHandle) from feeding multiple image slots
        // on the same target. Different frames from the same source are allowed (within-clip transitions).
        const imageSlots = ['first', 'mid', 'last'];
        if (imageSlots.includes(tgtHandle) && connection.source && connection.target) {
            const currentEdges = edgesRef.current;
            const alreadyConnected = currentEdges.some(e =>
                e.source === connection.source &&
                e.sourceHandle === connection.sourceHandle &&
                e.target === connection.target &&
                e.targetHandle !== tgtHandle &&
                imageSlots.includes(e.targetHandle || '')
            );
            if (alreadyConnected) return false;
        }

        return true;
    }, [meaningOf, nodeKindOf]);

    /* ── Edge label based on handle type (delegates to module-level helper) ── */

    /* ── M3.2l: Edge color by data KIND (shared with the live drag-line) ── */

    /* ── GOLD cable = the timeline order (ONE function, two doors: the hand's drag and the AD's
       connectNodes). Runs the SAME applyTimelineRequest the AD's setTimelineOrder uses. Returns a
       plain sentence; ok:false = nothing changed (loud, never a silent drop).

       t_fe4e1d17 — DROPPING A CLIP: the TARGET may be a card NOT yet on the timeline. Drawing a
       gold cable A → B to such a card puts B ON the timeline, right after A — exactly like
       dropping a clip. The panel owns the shot records, so we hand the door the index pair and
       `onSequenceChange` (which the panel fills from `approvedShots`) materializes B. The refusals
       that survive are the ones the owner kept: a self-link, and a cable that names something
       that isn't a shot at all. ── */
    const runGoldCable = (source: string | null | undefined, target: string | null | undefined): { ok: boolean; message: string } => {
        const fromIdx = parseInt((source ?? '').replace('shot-', ''), 10);
        const toIdx = parseInt((target ?? '').replace('shot-', ''), 10);
        if (isNaN(fromIdx) || isNaN(toIdx)) return { ok: false, message: 'A gold cable joins two shots — one of those isn’t a shot card.' };
        if (fromIdx === toIdx) return { ok: false, message: 'A shot can’t play after itself.' };
        if (!onSequenceChange) return { ok: false, message: 'The timeline order can’t be changed here.' };
        if (chainBreaks.has(toIdx)) onToggleChainBreak(toIdx);
        const allIdx = orderedShots.map(s => s.shotIndex);
        const onTimeline = new Set(allIdx);
        const fromLabel = orderedShots.find(s => s.shotIndex === fromIdx)?.shotLabel ?? String(fromIdx);
        const toLabel = orderedShots.find(s => s.shotIndex === toIdx)?.shotLabel ?? String(toIdx);

        // TARGET is OFF the timeline → INSERT it right after the source (drop-a-clip). The panel
        // materializes the record; the order is "everything as it is, with the target moved next
        // to the source" — `approve`/`applyTimelineRequest` can't see it yet, so build it here.
        if (!onTimeline.has(toIdx)) {
            if (!onTimeline.has(fromIdx)) {
                return { ok: false, message: 'A gold cable starts from a shot that’s on the timeline — that one isn’t yet.' };
            }
            const withoutTo = allIdx.filter(i => i !== toIdx);          // target isn't there anyway
            const at = withoutTo.indexOf(fromIdx);
            const next = [...withoutTo.slice(0, at + 1), toIdx, ...withoutTo.slice(at + 1)];
            onSequenceChange(next);
            return { ok: true, message: `Shot ${toLabel} is now on the timeline, right after Shot ${fromLabel}` };
        }

        const applied = applyTimelineRequest(allIdx, { mode: 'putAfter', from: fromIdx, to: toIdx });
        if (!applied.ok) return { ok: false, message: applied.reason ?? 'That cable changes nothing on the timeline.' };
        onSequenceChange(applied.order);
        return { ok: true, message: `Shot ${toLabel} now plays right after Shot ${fromLabel}` };
    };
    const runGoldCableRef = useRef(runGoldCable);
    runGoldCableRef.current = runGoldCable;

    /* ── t_a3557818 — THE DROP SIDE IS READ FROM THE POINTER (see `lastPointerRef`). ──
       The FINAL kind is the owner's rule and it beats the compass: a drop on a card's
       LEFT / RIGHT quarter is GOLD, top ∥ bottom ∥ centre stays BLUE. React Flow calls
       `onConnect` BEFORE `onConnectEnd`, so the drop must NOT be read from anything
       `onConnectEnd` writes (that ref was always one gesture stale → the sideways drop
       connected nothing). `onConnect` asks `dropFromPointer` with the tracked pointer. */
    /* ── t_0abff331 — THE RECT, FROM WHAT THE LIVE NODES ACTUALLY CARRY. ──
       This used to read an `internals.positionAbsolute` field off `nodesRef.current` — the
       APP's user nodes, whose live shape is `{id, type, position, data, measured}` and which
       carry NO `internals` (only React Flow's nodeLookup has it). So the rect was ALWAYS null
       live: `dropFromPointer` never ran, the drop kind was undefined and `resolveSideDrop`
       returned 'cancel' — every sideways gold drop silently connected nothing (Axon's live
       drag: 0 edges, no toast). The absolute position now comes from React Flow itself, via
       `getInternalNode(id)`, the parent-aware box; the user node is only the fallback. The
       rule is the pure, tested `cardRectFrom`; this callback is just the lookup. */
    const nodeRectRef = useCallback((nodeId: string | null | undefined) => {
        if (!nodeId) return null;
        const n = nodesRef.current.find(x => x.id === nodeId);
        if (!n) return null;
        const internal = rfInstance.current?.getInternalNode(nodeId);
        return cardRectFrom(n, internal);
    }, []);

    /* ── New connections ──
     * t_f326192d: a cable dropped ANYWHERE on a card arrives here as a HUB connection
     * (`out` → `in`). The meaning is read from the two NODE KINDS (the ONE rule in
     * muybridge-connect), and the edge is written on the REAL handles the wiring pass
     * reads — so job derivation, the keyframes pass and `deriveSequenceOrder` are
     * untouched. A legacy dot-to-dot drag passes through unchanged. */
    const onConnect = useCallback((connection: Connection) => {
        const srcHandle = connection.sourceHandle || '';
        const tgtHandle = connection.targetHandle || '';

        // Job 4: a Story Bible / camera cable → the target's `bible-in` point (one wire per source point, never a re-patch).
        if (isCableSourceType(nodesRef.current.find(n => n.id === connection.source)?.type)) {
            connectMadeEdgeRef.current = true;   // this gesture is answered — the release handler stays quiet
            const r = writeCableRef.current({ ...connection, sourceHandle: connection.sourceHandle ?? CONNECT_HUB_OUT });   // the hand always drags from a point
            if (!r.ok) props.onToast?.(r.message, 'warning');
            return;
        }

        /* TOOLS-B5: a LIVE drag let go over a TOOL CARD is finished by the release handler
           (`handleConnectEnd`, TOOLS-B5 block) from the ZONE under the pointer — never by
           whichever port dot React Flow snapped to (that could be a different input than the
           zone the user picked). So here we step aside; nothing is written twice. */
        if (toolDragFromRef.current && lastPointerRef.current) {
            const hit = toolDropAtPoint(lastPointerRef.current);
            if (hit && hit.nodeId !== toolDragFromRef.current) return;
        }

        // TOOLS-B1/B2/B4: a cable onto a tool card's REAL input handle (an AD / programmatic
        // pair, or a dot drop) — the ONE tool-input rule, never the whole-card hub.
        if (isToolInputHandle(tgtHandle)) {
            connectToolInputRef.current(connection);
            return;
        }

        // t_b69416f6: a drag from a picture-zone CABLE STRIP is the SAME neutral hub
        // source as the small `out` pip — resolve it through the ONE meaning rule.
        const isHub = isHubSourceHandle(srcHandle) || tgtHandle === CONNECT_HUB_IN;

        // Resolve the REAL handles + the meaning (hub only — a legacy dot pair is trusted).
        let meaningH: ConnectMeaning | null = null;
        let realSource = connection.sourceHandle;
        let realTarget = connection.targetHandle;
        if (isHub) {
            /* ── t_a3557818 — THE DROP SIDE COMES FROM THE POINTER, NOT FROM CALL ORDER ────
               A HUB drag carries no role, so the DROP SIDE decides: landing on the target
               card's LEFT / RIGHT quarter means GOLD (the timeline order), and that drop is
               written THROUGH THE SAME DOOR a gold cable uses today — `runGoldCable` →
               `applyTimelineRequest` — so a timeline change still ASKS like the gold cut and
               is ONE Ctrl+Z. A card that can't carry gold (prompt, sound, …) is REFUSED with
               the SAME sentence — NEVER silently blue.

               The drop is read HERE, from the pointer the drag tracked (`lastPointerRef`),
               never from `handleConnectEnd`: React Flow calls `onConnect` BEFORE
               `onConnectEnd`, so a ref that handler writes is ALWAYS one gesture stale —
               which is exactly why the sideways drop painted gold and then connected nothing.
               `dropFromPointer` maps that screen point into the TARGET card's own box
               (`internals.positionAbsolute` + measured size) and reads the compass. When it
               is not over the target card, the drop is 'belonging' (blue) — never a guess. */
            const tgtRect = nodeRectRef(connection.target);
            const pointer = lastPointerRef.current;
            const drop = (tgtRect && pointer)
                ? dropFromPointer(pointer, screenToFlowPositionRef.current, tgtRect)
                : null;
            if (drop?.kind === 'sequence') {
                // The gold door needs the target box; `drop` non-null already implies tgtRect.
                const dstRect = { x: tgtRect!.x, y: 0, width: tgtRect!.width, height: tgtRect!.height };
                const srcRect = nodeRectRef(connection.source);
                const built = buildCompassConnection(
                    connection.source || '', connection.target || '', 'sequence',
                    nodeKindOf(connection.source), nodeKindOf(connection.target),
                    srcRect
                        ? { x: srcRect.x, y: 0, width: srcRect.width, height: srcRect.height }
                        : dstRect,
                    dstRect,
                );
                if (!built.ok) { props.onToast?.(built.message, 'warning'); return; }
                const g = runGoldCableRef.current(built.source, built.target);
                // t_5605f2b2: `onConnect` ran — the release handler must not repeat this gold drop.
                connectMadeEdgeRef.current = true;
                props.onToast?.(g.message, g.ok ? 'info' : 'warning');
                return;
            }

            const res = resolveConnectionMeaning({
                sourceKind: nodeKindOf(connection.source),
                targetKind: nodeKindOf(connection.target),
            });
            if (!res.ok) {
                // LOUD refusal — a short plain sentence, never a silent drop.
                props.onToast?.(res.message, 'warning');
                return;
            }
            meaningH = res.meaning;
            realSource = res.sourceHandle;
            realTarget = res.targetHandle;
        }

        // GOLD (t_40cabfd0 + t_f326192d merge): a gold cable — dot-to-dot OR a whole-card drop
        // that resolved to "timeline" — rewrites the ONE timeline order. No edge is added; the
        // derived-gold effect draws it. Same function the AD's connect door uses.
        if (realSource === 'sequence-out' && realTarget === 'sequence-in') {
            const r = runGoldCableRef.current(connection.source, connection.target);
            // t_5605f2b2: this gesture already landed — the release handler must stay quiet.
            connectMadeEdgeRef.current = true;
            props.onToast?.(r.message, r.ok ? 'info' : 'warning');
            return;
        }

        // If reconnecting two shots (non-gold cable), clear any chain break on the target
        if (connection.source?.startsWith('shot-') && connection.target?.startsWith('shot-')) {
            const toIdx = parseInt((connection.target ?? '').replace('shot-', ''), 10);
            if (chainBreaks.has(toIdx)) onToggleChainBreak(toIdx);
        }

        /* ── t_50fc8b6f + t_a9c3ffe4: a GREEN cable means the TIMELINE LINK (one meaning, two doors) ──
           Resolve WHAT the wire means BEFORE the edge is written, so the edge carries the
           meaning (`edge.data`) and the shot's sound is really linked. A sound→sound cable
           (music under a picture) links the TARGET shot.

           t_a9c3ffe4 — A REFUSAL DRAWS NOTHING. The AD's connect door (`registerCanvasConnector`,
           below) returns `{ok:false, message}` and NO edge; the user's drag must land the same
           way. Before this card the refused path still wrote the edge carrying a refusal marker —
           a GREEN cable with no link behind it: a lying light. On refusal we return BEFORE the
           snapshot and the edge write: no edge, no undo step, and the warning toast still carries
           the reason (loud, never silent). */
        let soundLinkData: Record<string, unknown> | undefined;
        if (realSource === 'audio-out' && realTarget === 'audio-in') {
            const found = {
                source: nodesRef.current.find(n => n.id === connection.source),
                target: nodesRef.current.find(n => n.id === connection.target),
            };
            const r = applySoundCableLink(found.source, found.target);
            if (!r.link) {
                // ONE action, TWO doors — the same answer the AD's connect door gives.
                props.onToast?.(r.refuse ?? 'That green cable couldn’t be linked to the shot.', 'warning');
                return;
            }
            soundLinkData = soundLinkEdgeData(r.link);
            props.onToast?.(`“${r.link.label}” now plays under this shot.`, 'success');
        }

        // t_5605f2b2: from here the edge IS written — the release handler must not repeat it.
        connectMadeEdgeRef.current = true;
        takeSnapshot(); // BEFORE re-patching — one undo restores the old patch
        setEdges(eds => {
            let next = eds;

            // #67v4 cardinality law: re-patch, never double-patch.
            const isSequence = realSource === 'sequence-out' && realTarget === 'sequence-in';

            // Single-consumer input slot: a new cable into an occupied slot
            // replaces the old cable (visibly re-patches).
            if (realTarget && SINGLE_CONSUMER_INPUTS.has(realTarget)) {
                next = next.filter(e => !(
                    e.target === connection.target &&
                    e.targetHandle === realTarget
                ));
            }
            // A HUB drop onto `audio-in` (sound → shot / scene audio) is single-consumer too.
            if (meaningH === 'sound') {
                next = next.filter(e => !(
                    e.target === connection.target &&
                    e.targetHandle === realTarget
                ));
            }

            // Sequence is also single-PRODUCER: one outgoing sequence cable per
            // node. Drawing a new one re-patches the old (auto or user-drawn).
            if (isSequence) {
                next = next.filter(e => !(
                    e.source === connection.source &&
                    e.sourceHandle === 'sequence-out'
                ));
            }

            return addEdge(
                dressEdge({
                    id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    source: connection.source || '',
                    target: connection.target || '',
                    sourceHandle: realSource,
                    targetHandle: realTarget,
                    // t_50fc8b6f: ONLY a green cable carries meaning data (its clip id). A picture/
                    // prompt wire's data belongs to the migration (`edge.data.frame`) — never touch it.
                    ...(soundLinkData ? { data: soundLinkData } : {}),
                } as Edge),
                next,
            );
        });
    }, [setEdges, chainBreaks, onToggleChainBreak, takeSnapshot, nodeKindOf, props.onToast]);

    /* ── t_5605f2b2 — THE RELEASE HANDLER: A SIDEWAYS DROP ON A CARD'S SIDE STRIP. ──────
       OWNER (the owner, 2026-10-26): "the GOLD cable … Grab the cable from either side of
       the card … if I connect to the SIDE of a card it is gold."

       WHY IT LIVES HERE. Both picture-zone CABLE STRIPS are React Flow `type="source"`
       handles (`muybridge-card-zones.tsx`), exactly as the card's own gold `sequence-out`
       dot is. React Flow's DEFAULT STRICT connection mode will not make a source→source
       connection — the drop is rejected inside xyflow's handle logic, so `isValidConnection`
       is never asked and `onConnect` never fires (Axon's live finding on main: the element
       under the pointer at release was `…cable-left source connectable … connectingto`, NOT
       `valid`; edges 2→2, no toast, no console line). The gesture is therefore finished
       HERE, on release, from the pointer the drag tracked — NOT by switching the whole
       canvas to `connectionMode="loose"`, which would also let every ORDINARY blue cable be
       dropped backwards onto any source.

       ORDER. React Flow calls `onConnect` BEFORE `onConnectEnd` (xyflow `XYHandle.onPointerUp`),
       so a cable XYFlow DID resolve has already been written and `connectMadeEdgeRef` is `true`
       by the time we get here — the `'none'` arm below returns without repeating it. The
       pointer is ALSO still alive for that synchronously-dispatched `onConnect` (t_a3557818),
       so it is cleared on the next task, never inline.

       THE DECISION is the pure, tested `resolveSideDrop` (`muybridge-connect.ts`): the whole
       rule — double-run guard, hub-source-only, which side means gold vs blue — lives there,
       not in this callback. */
    const handleConnectEnd: OnConnectEnd = useCallback((_event, state) => {
        compassDragRef.current = null;
        if (compassMoveRef.current) {
            window.removeEventListener('mousemove', compassMoveRef.current);
            window.removeEventListener('touchmove', compassMoveRef.current);
            compassMoveRef.current = null;
        }
        // Read (and immediately clear) the pair of gesture facts the decision needs, BEFORE
        // `connectGestureRef.end()` and before the deferred pointer clear.
        const madeEdge = connectMadeEdgeRef.current;
        connectMadeEdgeRef.current = false;
        const fromHub = isHubSourceHandle(state?.fromHandle?.id);
        const toNodeId = state?.toNode?.id ?? null;
        const pointer = lastPointerRef.current;
        connectGestureRef.current?.end();

        /* TOOLS-B5 — LET GO OVER A TOOL CARD. The zone under the pointer decides the input
           (`resolveToolDrop`); outside every zone NOTHING connects and the user is told where
           to drop. Never "the first free input", never React Flow's snapped dot. `onConnect`
           stepped aside for this gesture (see its TOOLS-B5 guard), so nothing is written twice. */
        // Screen point only (`lastPointerRef`): xyflow's `state.pointer` is container-relative.
        const toolHit = pointer ? toolDropAtPoint(pointer) : null;
        const fromId = toolDragFromRef.current;
        toolDragFromRef.current = null;
        if (toolHit && fromId && fromId !== toolHit.nodeId) {
            const d = resolveToolDrop({ zoneHandle: toolHit.zoneHandle, inputLabels: toolHit.inputLabels });
            if (d.action === 'note') props.onToast?.(d.message, 'warning');
            else connectToolInputRef.current({
                source: fromId,
                target: toolHit.nodeId,
                sourceHandle: state?.fromHandle?.id ?? null,
                targetHandle: d.targetHandle,
            });
            lastPointerRef.current = null;
            return;
        }
        /* Job 4: a Story Bible / camera cable let go. Over a card (anywhere on its body) → that card's `bible-in`
           (the SAME onConnect); over empty canvas → New picture with that entry / camera (canvas-cables applyCables). */
        const cableFrom = state?.fromNode?.id ?? null;
        if (cableFrom && isCableSourceType(nodesRef.current.find(n => n.id === cableFrom)?.type)) {
            const ev = _event as MouseEvent;
            const pt = pointer ?? (typeof ev?.clientX === 'number' ? { x: ev.clientX, y: ev.clientY } : null);
            lastPointerRef.current = null;
            if (madeEdge || !pt) return;
            const overId = document.elementFromPoint(pt.x, pt.y)?.closest('.react-flow__node')?.getAttribute('data-id') ?? toNodeId;
            const fromHandle = state?.fromHandle?.id ?? null;
            if (overId) {
                if (overId !== cableFrom) onConnectRef.current?.({ source: cableFrom, sourceHandle: fromHandle, target: overId, targetHandle: CABLE_IN });
                return;
            }
            openCableNewPictureRef.current(cableFrom, fromHandle, pt);
            return;
        }
        /* WHICH POINT. `lastPointerRef` is the last tracked SCREEN point — the same one the
           gold branch inside `onConnect` reads, so a gesture can never be judged gold by one
           and blue by the other. `state.pointer` (xyflow) is ALSO a screen point
           (`pointer = getEventPosition(event, containerBounds)`), and it is the fallback for
           a drag that ended without a final move event.

           ⚠️ NOT `state.to`: xyflow only puts the target handle's FLOW point there when the
           release was VALID (`to: result.toHandle && isValid ? rendererPointToPoint(…) : position`)
           — and a release this handler exists for is exactly the one xyflow judged INVALID,
           where `to` is a raw screen point. Reading it would mix two coordinate spaces in one
           variable. */
        const tgtRect = nodeRectRef(toNodeId);
        const screenPt = pointer ?? state?.pointer ?? null;
        const drop = tgtRect && screenPt
            ? dropFromPointer(screenPt, screenToFlowPositionRef.current, tgtRect)
            : null;

        const decision = resolveSideDrop({
            fromHub,
            madeEdge,
            overNodeId: toNodeId,
            kind: drop?.kind,
        });

        if (decision === 'gold') {
            const dstRect = { x: tgtRect!.x, y: 0, width: tgtRect!.width, height: tgtRect!.height };
            const srcRect = nodeRectRef(state?.fromNode?.id);
            const built = buildCompassConnection(
                state?.fromNode?.id ?? '', toNodeId ?? '', 'sequence',
                nodeKindOf(state?.fromNode?.id), nodeKindOf(toNodeId),
                srcRect
                    ? { x: srcRect.x, y: 0, width: srcRect.width, height: srcRect.height }
                    : dstRect,
                dstRect,
            );
            if (!built.ok) props.onToast?.(built.message, 'warning');
            else {
                // The SAME door a gold cable uses today — one Ctrl+Z, the timeline still asks.
                const g = runGoldCableRef.current(built.source, built.target);
                props.onToast?.(g.message, g.ok ? 'info' : 'warning');
            }
        } else if (decision === 'blue') {
            /* A sideways-in, up/down-out release that XYFlow refused. A blue cable is a
               picture/pipe cable — writing a bare edge here would guess the target port,
               so it is finished through the SAME `onConnect` the canvas already trusts:
               the hub pair (`out` → `in`) is what a whole-card drop arrives as, and
               `onConnect` translates it onto the REAL handles. NEVER a raw addEdge. */
            onConnectRef.current?.({
                source: state?.fromNode?.id ?? '',
                target: toNodeId ?? '',
                sourceHandle: CONNECT_HUB_OUT,
                targetHandle: CONNECT_HUB_IN,
            });
        } else if (decision === 'unreadable') {
            /* t_0abff331 — the release landed ON a card but could not be judged (the card
               rect or the pointer was missing). That is the EXACT shape the old
               `nodeRectRef` produced for every live card, and it used to fall through to
               'cancel' — a silent nothing. It now SHOUTS, so a broken rect can never look
               like a hand that simply missed. */
            props.onToast?.(UNREADABLE_DROP_MESSAGE, 'warning');
        }
        // 'cancel' (released over EMPTY canvas) and 'none' (already made / not a hub drag)
        // are both SILENT on purpose — a cable let go over nothing must not shout.

        if (toNodeId) {
            // Hub drop — `onConnect` (if it fires) runs after this handler; clear on the
            // next task so the gold branch can still read the pointer.
            window.setTimeout(() => { lastPointerRef.current = null; }, 0);
        } else {
            lastPointerRef.current = null; // no connection — nothing may read a stale point
        }
    }, [nodeRectRef, nodeKindOf]);

    /* ── t_5605f2b2 — THE RELEASE HANDLER'S DOOR BACK INTO `onConnect`. ──
       React Flow calls `onConnect` BEFORE `onConnectEnd`, so a release that XYFlow refuses
       (source→source, see `handleConnectEnd`) can only be finished HERE — after `onConnect`
       has already had its turn — and it must end in the SAME place every other cable does.
       A ref (pinned to the CURRENT `onConnect`) lets the stable release callback call it
       without re-registering the handler on every render. Used by the BLUE arm only; the
       gold arm runs `runGoldCable` directly, exactly like `onConnect` does. */
    const onConnectRef = useRef(onConnect);
    onConnectRef.current = onConnect;

    /* ── t_f326192d: THE AD'S CONNECT DOOR (the owner's #1 rule — same function, no copy). ──
       The canvas registers a connector that takes two NODE ids and makes the SAME edge a user's
       hand makes — through the SAME `resolveConnectionMeaning` rule `onConnect` uses above, with
       the SAME translation onto the real handles. The AD's `connectNodes` tool calls this; it
       never re-derives the meaning. Null = Muybridge isn't mounted (the tool says so). */
    useEffect(() => {
        registerCanvasConnector((sourceNodeId, targetNodeId, opts) => {
            const sourceKind = nodeKindOf(sourceNodeId);
            const targetKind = nodeKindOf(targetNodeId);
            // Job 4: a Story Bible / camera cable — the SAME writer the hand's onConnect runs (planCable → the ONE rule).
            if (sourceKind === 'bible' || sourceKind === 'coverage' || sourceKind === 'previs') {
                if (targetKind === 'unknown') return { ok: false, message: 'I can’t find that card on the canvas — check the target id (read the canvas first).' };
                const r = writeCableRef.current({ source: sourceNodeId, target: targetNodeId }, opts?.camera);
                return r.ok ? { ...r, meaning: 'reference' } : r;
            }
            if (sourceKind === 'unknown' || targetKind === 'unknown') {
                return { ok: false, message: 'I can’t find one of those cards on the canvas — check the ids (read the canvas first).' };
            }
            // AD-CHANGE-IT: a picture card onto a Change it card = its picture slot (Character / Style / Background picture),
            // through THE writer the hand's drop on that port uses (connectToolInput → resolveToolInputConnection).
            const tgtData = nodesRef.current.find(n => n.id === targetNodeId)?.data as Record<string, unknown> | undefined;
            const tgtTool = typeof tgtData?.toolKey === 'string' ? TOOL_BY_KEY[tgtData.toolKey] : undefined;
            if (sourceKind === 'picture' && tgtTool?.inputMedia === 'video' && tgtTool.gridJob === 'video-to-video') {
                const slot = extraPictureSlot(tgtTool.key, String((tgtData?.toolParams as Record<string, unknown> | undefined)?.preferredProvider ?? ''));
                if (!slot) return { ok: false, message: `The ${tgtTool.label} card’s picked model takes no extra picture, so there is no picture slot to wire into.` };
                const conn = { source: sourceNodeId, target: targetNodeId, sourceHandle: null, targetHandle: CHANGE_HANDLES.pictureIn };
                const rule = resolveToolInputConnection({ sourceNodeId, targetNodeId, sourceKind, sourceHandle: null, targetHandle: CHANGE_HANDLES.pictureIn });
                if (!rule.ok) return { ok: false, message: rule.message };
                connectToolInputRef.current(conn);
                return { ok: true, message: `Connected the picture card into the ${tgtTool.label} card’s ${slot.label} slot (a picture cable) — the slot now holds that picture.`, meaning: 'picture' };
            }
            const res = resolveConnectionMeaning({ sourceKind, targetKind });
            if (!res.ok) return { ok: false, message: res.message };

            // GOLD = the timeline order, not a drawn line: the SAME function the hand's drag runs.
            if (res.meaning === 'timeline') {
                const g = runGoldCableRef.current(sourceNodeId, targetNodeId);
                return g.ok ? { ok: true, message: `${g.message} (gold cable = the timeline order).`, meaning: res.meaning } : { ok: false, message: g.message };
            }

            /* t_50fc8b6f: a GREEN cable means the TIMELINE LINK — the SAME write a user's drag makes
               (applySoundCableLink → `linkShotToSound`). A piece with no source clip is REFUSED
               loudly and NO cable is drawn, so the AD reports the real reason instead of "connected". */
            let soundLinkData: Record<string, unknown> | undefined;
            if (res.sourceHandle === 'audio-out' && res.targetHandle === 'audio-in') {
                const r = applySoundCableLink(
                    nodesRef.current.find(n => n.id === sourceNodeId),
                    nodesRef.current.find(n => n.id === targetNodeId),
                );
                if (!r.link) return { ok: false, message: r.refuse ?? 'That green cable couldn’t be linked to the shot.' };
                soundLinkData = soundLinkEdgeData(r.link);
            }

            // Same write path as a user's drag: dedupe single-consumer slots, then add the edge.
            // Live 2026-11-08: a second prompt cable silently unplugged the Emotion cable — say it.
            const unplugged = (SINGLE_CONSUMER_INPUTS.has(res.targetHandle) || res.meaning === 'sound')
                ? edgesRef.current.filter(e => e.target === targetNodeId && e.targetHandle === res.targetHandle && e.source !== sourceNodeId).map(e => e.source)
                : [];
            takeSnapshotRef.current?.();
            const edgeId = `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            setEdges(eds => {
                let next = eds;
                if (SINGLE_CONSUMER_INPUTS.has(res.targetHandle)) {
                    next = next.filter(e => !(e.target === targetNodeId && e.targetHandle === res.targetHandle));
                }
                if (res.meaning === 'sound') {
                    next = next.filter(e => !(e.target === targetNodeId && e.targetHandle === res.targetHandle));
                }
                return addEdge(dressEdge({
                    id: edgeId,
                    source: sourceNodeId,
                    target: targetNodeId,
                    sourceHandle: res.sourceHandle,
                    targetHandle: res.targetHandle,
                    ...(soundLinkData ? { data: soundLinkData } : {}),
                } as Edge), next);
            });

            const words = res.meaning === 'picture' ? 'a picture cable (blue)'
                : res.meaning === 'sound' ? `a sound cable (green) — “${String(soundLinkData?.soundLabel ?? 'the sound')}” now plays under that shot`
                : 'a prompt cable';
            const swap = unplugged.length ? ` That socket takes one cable, so it replaced the cable from ${unplugged.join(', ')} (Ctrl+Z brings it back).` : '';
            return { ok: true, message: `Connected them with ${words}.${swap}`, meaning: res.meaning, edgeId };
        });
        // LTX-14: the LIVE edges (React Flow's list; edgesRef only catches up on the next render), the cable by id when given.
        registerCanvasEdgeReader((s, t, id) => (rfInstance.current?.getEdges() ?? edgesRef.current)
            .some(e => (!id || e.id === id) && e.source === s && e.target === t));
        // Read-only door: where every card sits right now (the change check reads Arrange back through
        // this). Ids only, never a position in an array — and it NEVER writes (no setNodes here).
        registerCanvasPositionsReader(() =>
            (rfInstance.current?.getNodes() ?? nodesRef.current).map(n => ({ id: n.id, x: n.position.x, y: n.position.y })));

        /* ── t_3cfafcfc: THE AD'S CUT DOOR — the SAME removal path the Shift/Alt-click runs ──
           ONE ACTION, TWO DOORS. The user cuts a cable with Shift/Alt-click → `handleEdgesChange`
           (the `onEdgeClick` above). The AD had `connectNodes` and NO way to un-cut, so this door
           finds the cable(s) between two cards and hands them to the VERY SAME `handleEdgesChange`
           — never a second removal. That is what keeps the rules ONE rule: a GOLD cut still asks
           "Take shot B off the timeline?" first (Cancel = nothing cut), a GREEN sound cut still
           un-links the shot, and every cut is ONE Ctrl+Z.

           It resolves ONLY AFTER the cut APPLIED: the body re-reads the live edge list (React
           Flow's own, which reflects committed state) and answers ok only when NO cable remains
           between the two cards. A removal that did not stick (the user said No, or a prune put it
           back) is `ok:false` — never a green lie about a cable that is still there. */
        const liveEdges = () => rfInstance.current?.getEdges() ?? edgesRef.current;

        // (t_78a09fed) Hand the removal a way to REPORT the answer. `removeEdges` returns a promise
        // the shared path resolves the moment the director clicks — `'cut'` on Yes (after the
        // timeline door took the shot off), `'refused'` on a No. Without it the cut could only poll
        // "is the cable gone?", and a No leaves the cable drawn on purpose → the AD waited the full
        // CUT_WAIT_MS (120 s) before saying "Nothing cut — you said no.". A No must answer AT ONCE.
        // The last gesture's resolver is kept so a removal that never reports (a plain cable batch,
        // or a gold change with no timeline door) still settles rather than hanging the promise.
        let reportAnswer: ((answer: 'cut' | 'refused') => void) | null = null;
        const report = (answer: 'cut' | 'refused') => {
            const done = reportAnswer; reportAnswer = null; done?.(answer);
        };

        // The BODY lives in `muybridge-disconnect.ts` (pure, tested). This is the tiny wrapper
        // that hands it the REAL deps: the live edges, React Flow's own list, and — the point —
        // the SAME `handleEdgesChange` the user's Shift/Alt-click runs (through the ref, so it is
        // always the CURRENT closure with the current `edges`, never the first render's).
        registerCanvasDisconnector((sourceNodeId, targetNodeId) => cutCableBetween(sourceNodeId, targetNodeId, {
            getEdges: () => liveEdges().map(e => ({
                id: e.id, source: e.source, target: e.target,
                sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null,
            })),
            removeEdges: (ids) => {
                // Settle a previous, unanswered report first (never report the same gesture twice).
                reportAnswer = null;
                const changes = ids.map(id => ({ type: 'remove', id })) as EdgeChange[];
                if (!changes.some(c => (c as { id: string }).id.startsWith('edge-seq-'))) {
                    // Not a gold cable: the shared path removes it synchronously (one Ctrl+Z), so
                    // there is nothing to ask and nothing to wait for.
                    for (const c of changes) handleEdgesChangeRef.current([c]);
                    return 'cut';
                }
                // A gold cut ASKS first. The shared path resolves its promise on the director's click
                // ('cut' once the shot is off the timeline, 'refused' on a No) — so the cut listens.
                return new Promise<'cut' | 'refused'>((resolve) => {
                    reportAnswer = resolve;
                    handleEdgesChangeRef.current(changes, report);
                });
            },
            waitGone: makeWaiter(() => liveEdges().map(e => ({
                id: e.id, source: e.source, target: e.target,
                sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null,
            }))),
        }));
        return () => {
            registerCanvasConnector(null); registerCanvasEdgeReader(null); registerCanvasPositionsReader(null);
            registerCanvasDisconnector(null);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nodeKindOf]);

    // ══════════════════════════════════════════════════════════════════
    // M3.2c: Handler builders — reusable at create-time AND rehydration.
    // JSON.stringify drops functions when persisting extras to localStorage.
    // On restore, we re-attach them from these builders.
    // ══════════════════════════════════════════════════════════════════

    /** Build the Output node's onRun handler (M3.2b keyframed generation + M3.2f prompt/duration) */
    const buildOutputOnRun = useCallback((id: string, mode: 'run' | 'upscale-ltx' = 'run') => () => {
        const currentEdges = edgesRef.current;
        const currentNodes = nodesRef.current;

        // M3.2k: Resolve frame by edge's sourceHandle (mirrors thumbnail resolver)
        // #49: For first/last frames, prefer the durable hi-res storyboard still
        // over the 720p video-extracted frame. Identity-over-display-blob principle.
        const resolveFrame = (portId: string): string | undefined => {
            const edge = currentEdges.find(e => e.target === id && e.targetHandle === portId);
            if (!edge) return undefined;
            const sourceNode = currentNodes.find(n => n.id === edge.source);
            if (!sourceNode?.data) return undefined;
            const sd = sourceNode.data as Record<string, unknown>;
            const extracted = sd.extractedFrames as { first?: string; mid?: string; last?: string } | undefined;
            const grabbed = sd.grabbedFrame as string | undefined;
            const handle = edge.sourceHandle || '';
            const durableStill = sd.approvedImageUrl as string | undefined;

            // §3c REVISED: image-out resolves via edge.data.frame
            if (handle === 'image-out') {
                const frameChoice = (edge.data?.frame as string) || 'first';
                if (frameChoice === 'custom' && grabbed) return grabbed;
                if (frameChoice === 'last')  return extracted?.last || durableStill || (sd.imageUrl as string) || undefined;
                if (frameChoice === 'mid')   return extracted?.mid || (sd.imageUrl as string) || undefined;
                return durableStill || extracted?.first || (sd.imageUrl as string) || undefined;
            }

            // Legacy handle fallbacks
            if (handle === 'grab-out' && grabbed) return grabbed;
            if (handle === 'first-frame') return durableStill || extracted?.first || undefined;
            if (handle === 'last-frame') return durableStill || extracted?.last || undefined;
            if (handle === 'mid-frame' && extracted?.mid) return extracted.mid;
            if (handle === 'style-out') return (sd.imageUrl as string) || durableStill || undefined;
            return durableStill || undefined;
        };

        const firstImg = resolveFrame('first');
        const midImg = resolveFrame('mid');
        const lastImg = resolveFrame('last');

        // ── Resolve node data + prompt + provider FIRST (hoisted above the no-first-frame
        //    branch) so TEXT-TO-VIDEO — prompt only, no image — can fire instead of the
        //    old dead `return`. CEO design: one Output node routes by what's connected —
        //    prompt only => text-to-video; + first frame => image-to-video; + last => keyframed.
        const thisNode = currentNodes.find(n => n.id === id);
        const thisData = (thisNode?.data ?? {}) as Record<string, unknown>;

        // M3.2f: Resolve prompt — connected Prompt node > inline card prompt
        const promptEdge = currentEdges.find(e => e.target === id && e.targetHandle === 'prompt');
        let resolvedPrompt: string | undefined;
        // The picks (by Bible id) saved with whichever box the words came from.
        let promptLinks: MentionLink[] | undefined;
        if (promptEdge) {
            const pd = currentNodes.find(n => n.id === promptEdge.source)?.data as Record<string, unknown> | undefined;
            const srcText = pd?.text as string | undefined;
            if (srcText?.trim()) { resolvedPrompt = srcText.trim(); promptLinks = pd?.mentions as MentionLink[] | undefined; }
        }
        if (!resolvedPrompt) {
            resolvedPrompt = ((thisData.prompt as string) || '').trim() || undefined;
            promptLinks = thisData.mentions as MentionLink[] | undefined;
        }
        // "@Sal" → the Story Bible entry's name + look (lib/bible-mentions — the one resolver)
        if (resolvedPrompt) {
            resolvedPrompt = mentionWords(resolvedPrompt, promptLinks, useProjectStore.getState().project?.bibleEntities ?? []);
        }

        // PER-NODE provider + capability lookup (identity by node id, never a global).
        // No silent fallback — if the node has no provider, downstream loud-error handles it.
        const resolvedProviderId = (thisData.providerId as string) || undefined;
        const nodeProviders = (thisData.providers as Array<{id:string;name:string;available:boolean;capabilities?:string[]}>) ?? [];
        const providerEntry = nodeProviders.find(p => p.id === resolvedProviderId)
                           ?? (props.videoProviders ?? []).find(p => p.id === resolvedProviderId);
        const providerCaps = providerEntry?.capabilities ?? [];
        const providerLabel = providerEntry?.name || resolvedProviderId || 'This provider';
        const supportsT2V = providerCaps.includes('text-to-video');
        const supportsImage = providerCaps.some(c => c === 'image-to-video' || c.startsWith('keyframed'));
        const t2vOnly = supportsT2V && !supportsImage;

        // House law: never a silent no-op / dead click. Surface a visible in-node error + toast.
        const failLoud = (msg: string) => {
            console.error(`[Output ${id}] ${msg}`);
            setNodes(prev => prev.map(n => n.id === id
                ? { ...n, data: { ...n.data, status: 'error', errorMessage: msg } }
                : n));
            props.onToast?.(msg, 'error');
        };

        // ── Motion-port fallback (unchanged): a connected shot image drives onGenerate. ──
        if (!firstImg) {
            const motionEdge = currentEdges.find(e => e.target === id && e.targetHandle === 'motion');
            if (motionEdge) {
                const sourceNode = currentNodes.find(n => n.id === motionEdge.source);
                const fallbackImg = (sourceNode?.data as Record<string, unknown>)?.approvedImageUrl as string | undefined;
                if (fallbackImg) {
                    const shotIdx = parseInt(motionEdge.source.replace('shot-', ''), 10);
                    if (!isNaN(shotIdx)) onGenerate(shotIdx);
                    return;
                }
            }
        }

        // ── Route by connection + provider capability ──
        //   • t2v-ONLY provider (e.g. Happy Horse): always text-to-video. Any connected
        //     image is ignored (with a visible note); no prompt => loud error.
        //   • no first frame on an image-capable provider: text-to-video IF the provider
        //     supports it AND there is a prompt; otherwise a loud, specific error.
        //   • first frame present on a t2v-capable/image provider: unchanged i2v/keyframed path.
        let useTextToVideo = false;
        if (t2vOnly) {
            if (!resolvedPrompt) {
                failLoud(`${providerLabel} is text-to-video only — type or connect a prompt to generate.`);
                return;
            }
            if (firstImg) {
                props.onToast?.(`${providerLabel} is text-to-video only — the connected image is ignored; generating from the prompt.`, 'warning');
            }
            useTextToVideo = true;
        } else if (!firstImg) {
            if (!resolvedPrompt) {
                failLoud('Nothing to generate — connect a first frame or a prompt to this Output node.');
                return;
            }
            if (!supportsT2V) {
                failLoud(`${providerLabel} needs a first frame (no text-to-video). Connect an image or pick a text-to-video model.`);
                return;
            }
            useTextToVideo = true;
        }

        // When routing text-to-video, drop all frame images so the panel omits them and
        // the backend derives capability 'text-to-video' (no imageDataUri present).
        const genFirst = useTextToVideo ? undefined : firstImg;
        const genLast = useTextToVideo ? undefined : lastImg;
        const genMid = useTextToVideo ? undefined : midImg;

        // M3.2f: Read inline duration/camera/negative from the Output node's data
        const resolvedDuration = (thisData.durationSeconds as number) || undefined;
        const resolvedCameraMotion = (thisData.cameraMotion as string) || undefined;
        const resolvedNegative = (thisData.negativePrompt as string) || undefined;

        if (onGenerateKeyframed) {
            const updateOutputNode = (
                status: 'generating' | 'done' | 'error',
                videoUrl?: string | null,
                errorMsg?: string,
                clipMeta?: { label: string; takeLetter: string; mediaKey: string; videoUrl: string },
            ) => {
                setNodes(prev => {
                    // Find the Output node to get its position for clip card placement
                    const outputNode = prev.find(n => n.id === id);
                    const outputPos = outputNode?.position ?? { x: 0, y: 0 };

                    // Durable MediaKey for the Output node's inline video. handleGenerateKeyframed
                    // already persisted the clip under this key (MediaKey.outputVideo), so it
                    // survives reload — the node data stores this KEY (never a raw blob: URL),
                    // and MuybridgeOutputNode resolves it to a playable URL on demand.
                    const projectId = useProjectStore.getState().project?.id;
                    const outputVideoKey = projectId ? MediaKey.outputVideo(projectId, id) : undefined;

                    let updated = prev.map(n => {
                        if (n.id !== id) return n;

                        // Finished keyframed/Veo render: play the clip INLINE in the Output
                        // node (parity with the single-image LTX path) AND still spawn the
                        // clip card + Bin registration below. Keep status='done' with the
                        // session videoUrl for immediate playback plus the durable videoKey
                        // (MediaKey) so it rehydrates after reload.
                        if (status === 'done' && clipMeta) {
                            return {
                                ...n,
                                data: {
                                    ...n.data,
                                    status: 'done',
                                    videoUrl: clipMeta.videoUrl ?? videoUrl ?? (n.data as Record<string, unknown>).videoUrl,
                                    videoKey: outputVideoKey ?? (n.data as Record<string, unknown>).videoKey,
                                    errorMessage: undefined,
                                },
                            };
                        }

                        return {
                            ...n,
                            data: {
                                ...n.data,
                                status,
                                videoUrl: videoUrl ?? (n.data as Record<string, unknown>).videoUrl,
                                errorMessage: errorMsg,
                            },
                        };
                    });

                    // WO-VIDEO-CARDS: Spawn a new clip card node below the Output node
                    if (status === 'done' && clipMeta) {
                        // Count existing clip cards near this output to offset vertically
                        const existingClips = prev.filter(
                            n => (n.data as Record<string, unknown>)?.spawnedByOutput === id
                        );
                        const yOffset = 280 + (existingClips.length * 320);

                        const clipNodeId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                        const clipNode: Node = {
                            id: clipNodeId,
                            type: 'cardNode',
                            position: { x: outputPos.x, y: outputPos.y + yOffset },
                            data: {
                                label: clipMeta.label,
                                imageUrl: clipMeta.videoUrl,  // cardNode renders video if mediaType is set
                                videoUrl: clipMeta.videoUrl,
                                mediaKey: clipMeta.mediaKey,
                                mediaType: 'video',
                                cardType: 'clip',
                                spawnedByOutput: id,           // Track which output spawned this card
                                takeLetter: clipMeta.takeLetter,
                            },
                        };
                        updated = [...updated, clipNode];
                    }

                    return updated;
                });
            };
            // #48: Resolve shot-pair identity for canonical transition registration
            const firstEdge = currentEdges.find(e => e.target === id && e.targetHandle === 'first');
            const lastEdge = currentEdges.find(e => e.target === id && e.targetHandle === 'last');
            const firstSourceData = firstEdge ? (currentNodes.find(n => n.id === firstEdge.source)?.data as Record<string, unknown>) : undefined;
            const lastSourceData = lastEdge ? (currentNodes.find(n => n.id === lastEdge.source)?.data as Record<string, unknown>) : undefined;
            // #48 ext: Capture source-take provenance — frozen at generation time
            // versionLetter is A/B/C (0-based index as letter); card headers render T-numbers (1-based).
            // Convert: A→T1, B→T2, C→T3 via charCode(letter) - 64.
            const fromShotCode = firstSourceData?.shotCode as string | undefined;
            const fromVersionLetter = firstSourceData?.versionLetter as string | undefined;
            const toShotCode = lastSourceData?.shotCode as string | undefined;
            const toVersionLetter = lastSourceData?.versionLetter as string | undefined;
            const toTakeNum = (letter: string) => letter.charCodeAt(0) - 64; // A→1, B→2, C→3
            const transitionContext = {
                fromShotRowId: firstSourceData?.shotRowId as string | undefined,
                toShotRowId: lastSourceData?.shotRowId as string | undefined,
                containerSerial: thisData.containerSerial as string | undefined,
                fromLabelAtGen: fromShotCode ? `${fromShotCode}${fromVersionLetter ? ` T${toTakeNum(fromVersionLetter)}` : ''}` : undefined,
                toLabelAtGen: toShotCode ? `${toShotCode}${toVersionLetter ? ` T${toTakeNum(toVersionLetter)}` : ''}` : undefined,
            };
            onGenerateKeyframed(genFirst, genLast, genMid, id, updateOutputNode, resolvedPrompt, resolvedDuration, resolvedCameraMotion, resolvedNegative, {
                styleLora: thisData.styleLora as string | undefined,
                seed: thisData.seed as string | undefined,
                resolution: thisData.resolution as string | undefined,
                upscaleFrom: mode === 'upscale-ltx'
                    ? { videoKey: thisData.videoKey as string | undefined, videoUrl: thisData.videoUrl as string | undefined }
                    : undefined,
            }, transitionContext, resolvedProviderId);
        } else {
            const firstEdge = currentEdges.find(e => e.target === id && e.targetHandle === 'first');
            if (firstEdge) {
                const shotIdx = parseInt(firstEdge.source.replace('shot-', ''), 10);
                if (!isNaN(shotIdx)) onGenerate(shotIdx);
            }
        }
    }, [onGenerateKeyframed, onGenerate, setNodes, props.videoProviders, props.onToast]);

    /** M3.2f: Output node prompt change */
    const buildOnPromptChange = useCallback(
        () => (nodeId: string, text: string, mentions?: MentionLink[]) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, prompt: text, ...(mentions ? { mentions } : {}) } } : n
            ));
        },
        [setNodes],
    );

    /** M3.2f: Output node duration change */
    const buildOnDurationChange = useCallback(
        () => (nodeId: string, seconds: number) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, durationSeconds: seconds } } : n
            ));
        },
        [setNodes],
    );

    /** Output node camera-motion change (mirrors buildOnDurationChange) */
    const buildOnCameraMotionChange = useCallback(
        () => (nodeId: string, value: string) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, cameraMotion: value } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 4: Union control change — MERGES a partial patch (mode and/or strength) into node data */
    const buildOnUnionChange = useCallback(
        () => (nodeId: string, patch: { unionMode?: string; unionStrength?: number }) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 5: Motion-track change — REPLACES the drawn-path value in node data */
    const buildOnMotionTrackChange = useCallback(
        () => (nodeId: string, v: MotionTrackData) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, motionTrack: v } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 6: Inpaint change — REPLACES the mask/prompt value in node data */
    const buildOnInpaintChange = useCallback(
        () => (nodeId: string, v: InpaintData) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, inpaint: v } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 8: duration auto/manual toggle */
    const buildOnDurationAutoChange = useCallback(
        () => (nodeId: string, auto: boolean) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, durationAuto: auto } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 8: Advanced negative prompt (mirrors buildOnPromptChange) */
    const buildOnNegativePromptChange = useCallback(
        () => (nodeId: string, text: string) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, negativePrompt: text } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 8: Advanced capture-only fields (seed / styleLora) — MERGES a patch */
    const buildOnAdvancedChange = useCallback(
        () => (nodeId: string, patch: { seed?: string; styleLora?: string }) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 9: Fast|Pro variant (capture-only) */
    const buildOnVariantChange = useCallback(
        () => (nodeId: string, v: 'fast' | 'pro') => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, variant: v } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 9: capture-only flags + durable asset keys (enhancePrompt/multiShot/syncAudio/referenceAudioKey/motionRefClipKey) */
    const buildOnFlagsChange = useCallback(
        () => (nodeId: string, patch: { enhancePrompt?: boolean; multiShot?: boolean; syncAudio?: boolean; referenceAudioKey?: string; motionRefClipKey?: string }) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 9: format override (orientation/resolution/fps) — capture-only */
    const buildOnFormatChange = useCallback(
        () => (nodeId: string, patch: { orientation?: string; resolution?: string; fps?: number }) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 10: manually-added ingredient images — REPLACES the list.
     *  Carries durable media KEYS (never session blob URLs), so it survives a reload. */
    const buildOnIngredientsChange = useCallback(
        () => (nodeId: string, list: string[]) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, ingredientKeys: list } } : n
            ));
        },
        [setNodes],
    );

    /** M3.2h Part 4: Dismiss stale error — reset Output to idle */
    const buildOnDismissError = useCallback(
        () => (nodeId: string) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId
                    ? { ...n, data: { ...n.data, status: 'idle', errorMessage: undefined } }
                    : n
            ));
        },
        [setNodes],
    );

    // (M3.2k frame builders moved before buildShotData — see onFramesExtracted / onGrabFrame above)

    /** Prompt/Sticky: onTextChange(nodeId, text) */
    const buildOnTextChange = useCallback(
        () => (nodeId: string, text: string, mentions?: MentionLink[]) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, text, ...(mentions ? { mentions } : {}) } } : n
            ));
        },
        [setNodes],
    );

    /** Roster Step 4: onToolParamsChange(nodeId, params) — persists manifest tool params. */
    const buildOnToolParamsChange = useCallback(
        () => (nodeId: string, params: Record<string, string | number>) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, toolParams: params } } : n
            ));
        },
        [setNodes],
    );

    /** Emotion: onEmotionChange(nodeId, emotionId, intensity) */
    const buildOnEmotionChange = useCallback(
        () => (nodeId: string, emotionId: string, intensity: number) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, emotionId, intensity } } : n
            ));
        },
        [setNodes],
    );

    /** FX: onFxChange(nodeId, presetId, params) */
    const buildOnFxChange = useCallback(
        () => (nodeId: string, presetId: string, params: Record<string, number>) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, presetId, params } } : n
            ));
        },
        [setNodes],
    );

    /** Transition: onTransitionChange(nodeId, transitionId, duration) */
    const buildOnTransitionChange = useCallback(
        () => (nodeId: string, transitionId: string, duration: number) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, transitionId, duration } } : n
            ));
        },
        [setNodes],
    );

    /** A1 Phase 2: Reframe — onCropChange(nodeId, crop, croppedDataUrl?)
     *  Routes the cropped output through media-store (IDB blob) so node data
     *  holds only a tiny key string instead of a ~1-2 MB base64 PNG.  */
    const buildOnCropChange = useCallback(
        () => (nodeId: string, crop: CropPath) => {
            // Preview-only: save crop rect to node data. NO Bin write.
            setNodes(prev => prev.map(n =>
                n.id === nodeId
                    ? { ...n, data: { ...n.data, crop } }
                    : n,
            ));
        },
        [setNodes],
    );

    /** Step 5: Explicit Crop Run — persist to Bin with real slate name + lineage */
    const buildOnCropRun = useCallback(
        () => (nodeId: string, crop: CropPath, croppedDataUrl: string) => {
            const pState = useProjectStore.getState();
            const project = pState.project;
            const pid = project?.id || 'default';
            // Unique per RUN (not per node) so re-cropping makes a NEW version in the Bin
            // instead of overwriting the previous crop. Each run = its own derivation card,
            // and binSlateName (keyed off mediaKey) gives each version a distinct name.
            const mediaKey = `${MediaKey.reframeCrop(pid, nodeId)}:t${Date.now().toString(36)}`;

            // ── Resolve sourceAssetId by walking the modifier's image-in edge ──
            const currentEdges = edgesRef.current;
            const currentNodes = nodesRef.current;
            let sourceAssetId: string | undefined;
            let sourceShotRowId: string | undefined;
            let sourceLabel: string | undefined;

            // Find the card wired into this modifier's image-in handle
            for (const e of currentEdges) {
                if (e.target !== nodeId) continue;
                // Partner is the source node
                const partner = currentNodes.find(n => n.id === e.source);
                if (!partner) continue;
                const CARD_TYPES = new Set(['cardNode', 'shotCard', 'shotNode']);
                if (!CARD_TYPES.has(partner.type ?? '')) continue;
                // Found the source card — get its shotRowId
                const pd = partner.data as Record<string, unknown>;
                sourceLabel = (pd.label as string | undefined) || (pd.slateName as string | undefined);
                const shotRowId = pd.shotRowId as string | undefined;
                if (shotRowId) {
                    sourceShotRowId = shotRowId;
                    sourceLabel = sourceLabel || shotRowId;
                    // Find the BinAsset for this shot's current image
                    const binAssets = project?.binAssets ?? [];
                    const shotAsset = binAssets.find(a =>
                        a.shotRowId === shotRowId && !a.lineage?.modifier && a.mediaKey.startsWith('shot-img:'),
                    );
                    if (shotAsset) sourceAssetId = shotAsset.id;
                }
                break; // use first connected card
            }

            // Convert data URL → blob → putMedia + BinAsset with proper lineage
            fetch(croppedDataUrl)
                .then(r => r.blob())
                .then(async blob => {
                    // Synchronous cache — resolveFrameImg reads this immediately
                    const blobUrl = URL.createObjectURL(blob);
                    setCachedMediaUrl(mediaKey, blobUrl);

                    // Build real slate name from a temporary BinAsset shape.
                    const tempAsset = {
                        id: '',
                        mediaKey,
                        type: 'reframe' as const,
                        shotRowId: sourceShotRowId,
                        lineage: { sourceAssetId, modifier: 'crop' },
                        usedOnTimeline: false,
                        createdAt: Date.now(),
                    };
                    let label: string;
                    try {
                        // ESM dynamic import (works in the client bundle; `require` does not).
                        const { binSlateName } = await import('@/lib/bin-naming');
                        label = binSlateName(tempAsset as Parameters<typeof binSlateName>[0], project);
                    } catch {
                        label = `Crop — ${nodeId.replace('reframe-', '').slice(0, 8)}`;
                    }

                    const aspectLabel = crop.aspectRatio ?? 'freeform';
                    await putMediaToBin(blob, {
                        mediaKey,
                        type: 'reframe',
                        label,
                        shotRowId: sourceShotRowId,
                        lineage: {
                            sourceAssetId,
                            modifier: 'crop',
                            // DIRECTIVE_MODIFIER_LIFECYCLE Step 2 — the recipe lives in the
                            // asset. This is the GATE that licenses the poof below.
                            recipe: {
                                tool: 'crop',
                                params: {
                                    aspectRatio: crop.aspectRatio,
                                    x: crop.x, y: crop.y, w: crop.w, h: crop.h,
                                },
                                engine: 'client',
                                sourceLabel,
                                timestamp: Date.now(),
                            },
                            recipeLine: `Cropped to ${aspectLabel}${sourceLabel ? ` from ${sourceLabel}` : ''}`,
                        },
                    });

                    // ── DIRECTIVE_MODIFIER_LIFECYCLE Step 3 — the poof ──
                    // Recipe persisted (gate satisfied) → the ephemeral crop card animates
                    // away. Mark the node poofing (the body plays the recycling-bin "pfft"),
                    // then remove the node + its cable. Source untouched; result safe in Bin.
                    setNodes(prev => prev.map(n =>
                        n.id === nodeId ? { ...n, data: { ...n.data, __poofing: true } } : n,
                    ));
                    window.setTimeout(() => {
                        setNodes(prev => prev.filter(n => n.id !== nodeId));
                        setEdges(prev => prev.filter(e => e.source !== nodeId && e.target !== nodeId));
                    }, 380);
                })
                .catch(() => { /* non-fatal — crop preview still works from canvas */ });

            // Save crop + mediaKey to node data (so the chip reflects the run before it poofs)
            setNodes(prev => prev.map(n =>
                n.id === nodeId
                    ? { ...n, data: { ...n.data, crop, croppedMediaKey: mediaKey } }
                    : n,
            ));
        },
        [setNodes, setEdges],
    );

    /**
     * Generic modifier Run — the single entry point for the Run button on any
     * manifest-driven tool body (Edit, etc.). Crop has its own canvas-driven path
     * (buildOnCropRun); this handles every other run tool.
     *
     * Flow: resolve source (image + assetId + label via the image-in edge) →
     * runModifier(tool, input, params) [BYOK key only, no env fallback] →
     * land each output in the Bin WITH the recipe/provenance (the gate) →
     * if the tool is `ephemeral`, poof the node; persistent tools stay.
     *
     * Returns a RunOutcome so the body can render Run / Running / ✓ / "add your key".
     */
    const buildOnModifierRun = useCallback(
        () => async (
            nodeId: string,
            params: Record<string, unknown>,
            // Image Lab: one node can run several ops. The Lab passes the active mode's
            // tool key here; otherwise we use the node's own toolKey.
            toolKeyOverride?: string,
        ): Promise<{ ok: boolean; error?: string; needsKey?: { provider: string; url: string }; note?: string }> => {
            const node = nodesRef.current.find(n => n.id === nodeId);
            if (!node) return { ok: false, error: 'Node not found.' };
            const nd = node.data as Record<string, unknown>;
            const toolKey = toolKeyOverride || (nd.toolKey as string | undefined);
            if (!toolKey) return { ok: false, error: 'This node has no tool.' };

            const [{ TOOL_BY_KEY }, runMod] = await Promise.all([
                import('./tool-manifest'),
                import('./run-modifier'),
            ]);
            const tool = TOOL_BY_KEY[toolKey];
            if (!tool) return { ok: false, error: `Unknown tool "${toolKey}".` };

            let sourceImageUrl = nd.sourceImageUrl as string | undefined;
            // Video tools run on the source shot's MOTION VIDEO, not its still.
            // ponytail: this used to be hard-coded to performance-reimagine, which is why
            // every other clip tool was unrunnable. It reads the manifest now — one flag
            // per tool, no branch here.
            const isPerf = tool.inputMedia === 'video';
            let sourceVideoUrl = nd.sourceVideoUrl as string | undefined;

            // Live fallback: the resolver effect only re-runs on structural wiring changes,
            // so an import node that filled its imageUrl by in-place mutation can leave
            // sourceImageUrl unset even though the cable IS connected. Resolve it now,
            // straight from the inbound image-in edge's source node.
            if (!sourceImageUrl && !sourceVideoUrl) {
                const inEdge = edgesRef.current.find(e => e.target === nodeId && e.targetHandle === 'image-in');
                const src = inEdge ? nodesRef.current.find(n => n.id === inEdge.source) : undefined;
                const sd = src?.data as Record<string, unknown> | undefined;
                if (sd) {
                    const mt = sd.mediaType as string | undefined;
                    if (src!.type === 'importNode' && mt === 'video') {
                        sourceVideoUrl = sd.imageUrl as string | undefined;
                    } else {
                        sourceImageUrl = (sd.approvedImageUrl as string | undefined) || (sd.imageUrl as string | undefined);
                    }
                    // Only a durable mediaKey on file? Resolve it to a usable URL.
                    if (!sourceImageUrl && !sourceVideoUrl && typeof sd.mediaKey === 'string') {
                        try {
                            const u = await resolveMediaUrl(sd.mediaKey);
                            if (u) { if (mt === 'video') sourceVideoUrl = u; else sourceImageUrl = u; }
                        } catch { /* leave unset → the guard below reports it */ }
                    }
                }
            }

            // CHANGE-IT CARDS (owner GO 2026-12-08): a card wired to a SHOT changes that shot's clip — the result is a NEW
            // take on it (addSegmentVersion, original kept). A your-GPU engine picked on the card (`comfyui|<recipe>`,
            // clip-tools gpuToolOfEngine) runs through the ONE GPU runner (runGpuTool — it lands its own take).
            const shotEdge = edgesRef.current.find(e => e.target === nodeId && e.targetHandle === 'image-in' && e.source.startsWith('segment-'));
            const shotSeg = shotEdge ? useSegments.getState().segments.find(x => `segment-${x.id}` === shotEdge.source) : undefined;
            const { gpuToolOfEngine } = await import('@/lib/clip-tools');
            const gpuTool = shotSeg ? gpuToolOfEngine(params.preferredProvider as string | undefined) : null;
            if (shotSeg && gpuTool) {
                if (!shotSeg.clipId) return { ok: false, error: 'This shot has no clip on the timeline yet — make the shot first.' };
                const runGpu = getGpuToolRunner();
                if (!runGpu) return { ok: false, error: 'The GPU runner is not open — open Muybridge with the timeline, then press Make it again.' };
                const words = String(params.prompt ?? '').trim();
                const r = await runGpu(gpuTool, shotSeg.clipId, words ? { words } : {});
                return r.ok ? { ok: true } : { ok: false, error: r.error };
            }
            // take-no-switch (owner 2026-12-10): a card wired to a SHOT sends the take the CARD is wired to — its recorded
            // `sourceTake` (by id, card-source-take); no record yet → the shown take, recorded on the card now. Never "what
            // the shot shows now" (a landed take used to become the shown one → the next run sent 1152×704 → no fit).
            let sentSrc: { w: number; h: number } | null = null; // card-source-take-2: the SENT file's pixels (the fit's source)
            let sentTake: { segmentId: string; key: string } | undefined; // take-reuse: the sent take, kept in the recipe
            if (shotSeg) {
                const { cardSendTake } = await import('./card-source-take');
                const sent = await cardSendTake(shotSeg.clipId ? getClipKeyReader()?.(shotSeg.clipId) : null, shotSeg.id,
                    (nodesRef.current.find(n => n.id === nodeId)?.data as Record<string, unknown> | undefined)?.sourceTake,
                    { resolve: resolveMediaUrl, probe: async (u) => (await import('./ltx/clip-ai')).probeMedia(u, 'video') });
                if (sent && 'error' in sent) return { ok: false, error: sent.error };
                if (sent) {
                    sourceVideoUrl = sent.url;
                    sentSrc = sent.src;
                    sentTake = { segmentId: shotSeg.id, key: sent.key };
                    if (sent.record) { const rec = sent.record; setNodes(prev => prev.map(n => n.id === nodeId ? { ...n, data: { ...n.data, sourceTake: rec, sourceVideoUrl: sent.url } } : n)); }
                }
            }

            const runSourceUrl = isPerf ? sourceVideoUrl : sourceImageUrl;
            if (!runSourceUrl) {
                return {
                    ok: false,
                    error: isPerf
                        ? 'Wire a shot that has a generated motion clip into this tool first.'
                        : 'Wire an image into this tool first.',
                };
            }

            // ── Resolve source asset/shot/label via the image-in edge (same as crop) ──
            const currentEdges = edgesRef.current;
            const currentNodes = nodesRef.current;
            const pState = useProjectStore.getState();
            const project = pState.project;
            const pid = project?.id || 'default';
            let sourceAssetId: string | undefined;
            let sourceShotRowId: string | undefined;
            let sourceMediaKey = '';
            let sourceLabel: string | undefined;
            for (const e of currentEdges) {
                if (e.target !== nodeId) continue;
                const partner = currentNodes.find(n => n.id === e.source);
                if (!partner) continue;
                const CARD_TYPES = new Set(['cardNode', 'shotCard', 'shotNode']);
                if (!CARD_TYPES.has(partner.type ?? '')) continue;
                const pd = partner.data as Record<string, unknown>;
                sourceLabel = (pd.label as string | undefined) || (pd.slateName as string | undefined);
                const shotRowId = pd.shotRowId as string | undefined;
                if (shotRowId) {
                    sourceShotRowId = shotRowId;
                    sourceLabel = sourceLabel || shotRowId;
                    const shotAsset = (project?.binAssets ?? []).find(a =>
                        a.shotRowId === shotRowId && !a.lineage?.modifier && a.mediaKey.startsWith('shot-img:'),
                    );
                    if (shotAsset) { sourceAssetId = shotAsset.id; sourceMediaKey = shotAsset.mediaKey; }
                }
                break;
            }

            // ── Ready-result short-circuit — NO re-spend ──
            // <ImageEditor> already generated AND metered the result, then hands us the
            // finished URL (params.imageUrl). Land it directly; do NOT call runModifier
            // again (that would re-run the engine = double generation + double spend).
            const readyUrl = typeof params.imageUrl === 'string' ? params.imageUrl as string : undefined;
            if (readyUrl) {
                try {
                    const blob = await (await fetch(readyUrl)).blob();
                    const mediaKey = `mod-${toolKey}:${pid}:${nodeId}:t${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
                    const readyObjUrl = URL.createObjectURL(blob);
                    setCachedMediaUrl(mediaKey, readyObjUrl);
                    // "Crop of <source card>" / "Edit of <source card>" — on the card AND in the Bin (owner 2026-11-10),
                    // never the bare slate fallback ("MayaTest_asset_qjm8q"). The source = the card on the image-in cable.
                    const inSrc = nodesRef.current.find(n => n.id === edgesRef.current.find(e => e.target === nodeId && e.targetHandle === 'image-in')?.source)?.data as Record<string, unknown> | undefined;
                    const label = editResultName(sourceLabel || (inSrc?.label as string | undefined), { mode: params.mode, tool: params.tool });
                    // Persist the FULL edit recipe (the actual instruction + mode) onto the
                    // image — strip the big result URL, keep the params the editor passed.
                    const editParams: Record<string, unknown> = { ...params };
                    delete editParams.imageUrl;
                    // Build a readable provenance line from the edit's mode + prompt.
                    const m = String(editParams.mode ?? 'edit');
                    const p = String(editParams.prompt ?? '').trim();
                    const from = sourceLabel ? ` from ${sourceLabel}` : '';
                    let recipeLine: string;
                    if (m === 'upscale') recipeLine = `Upscaled ${editParams.scale ?? '2×'}${editParams.face ? ' (face)' : ''}${from}`;
                    else if (m === 'expand') recipeLine = `Expanded to ${editParams.ratio ?? ''}${from}`;
                    else if (m === 'recreate') recipeLine = `Recreated${p ? `: "${p.slice(0, 48)}"` : ''}${from}`;
                    else if (m === 'crop') recipeLine = `Cropped${from}`;
                    else recipeLine = `Edited${p ? ` (${m}): "${p.slice(0, 48)}"` : ''}${from}`;
                    await putMediaToBin(blob, {
                        mediaKey,
                        type: 'reframe',
                        label,
                        shotRowId: sourceShotRowId,
                        lineage: {
                            sourceAssetId,
                            modifier: toolKey,
                            recipe: {
                                tool: toolKey,
                                params: editParams,
                                engine: 'studio-bridge (editor)',
                                sourceLabel,
                                timestamp: Date.now(),
                            },
                            recipeLine,
                        },
                    });
                    // Drop the edited result onto the canvas too, wired from this modifier.
                    {
                        const hub = nodesRef.current.find(n => n.id === nodeId);
                        const childId = `mod-${nodeId}-0-${Date.now().toString(36)}`;
                        setNodes(prev => [...prev, {
                            id: childId,
                            type: 'importNode',
                            position: { x: (hub?.position.x ?? 0), y: (hub?.position.y ?? 0) + ((hub?.measured?.height as number | undefined) ?? 320) + 140 },
                            data: { label, imageUrl: readyObjUrl, mediaKey, mediaType: 'image' } as Record<string, unknown>,
                        }]);
                        setEdges(prev => [...prev, dressEdge({ id: `mod-edge-${childId}`, source: nodeId, target: childId, sourceHandle: 'reframed-out', targetHandle: 'image-in', type: 'smoothBezier' })]);
                    }
                    return { ok: true };
                } catch (err) {
                    return { ok: false, error: err instanceof Error ? err.message : 'Could not save the edited image.' };
                }
            }

            try {
                const result = await runMod.runModifier(
                    tool,
                    {
                        imageUrl: runSourceUrl,
                        sourceMediaKey,
                        sourceAssetId,
                        shotRowId: sourceShotRowId,
                        cardType: tool.inputMedia === 'video' ? 'clip' : 'still',
                    },
                    params,
                );

                // ── Land each output in the Bin WITH the recipe (the poof gate) ──
                // EVERY modifier also drops its result onto the canvas as a connected node
                // (owner: "whatever comes out needs to be wired to it and in the canvas").
                const spawnOuts: Array<{ mediaKey: string; url: string; label: string }> = [];
                const fitNotes: string[] = [];
                // take-shape-fit-2: ONE landing (land-change-output) — the card's Make it and the AD's makeToolCard both land here.
                const { landChangeOutput } = await import('./land-change-output');
                const isTake = !!shotSeg && (tool.outputMedia ?? 'image') === 'video';
                // card-source-take-2: the SENT file's own pixels, probed (cardSendTake), else the sent take's record
                for (const out of result.outputs) {
                    const mediaKey = `mod-${toolKey}:${pid}:${nodeId}:t${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
                    const landed = await landChangeOutput({
                        outUrl: out.imageUrl, mediaKey, fallbackLabel: `${tool.label} — ${nodeId.slice(-6)}`,
                        tool: { key: toolKey, label: (await import('./change-card-facts')).changeCardName(toolKey, tool.label, params), outputMedia: tool.outputMedia }, // change-it-polish-3: the card's shown name
                        ...(isTake ? { shot: { segmentId: shotSeg!.id, src: sentSrc, engine: (await import('./change-card-facts')).engineWords(String(params.preferredProvider || result.provenance.engine)) } } : {}), // take-recipe: the model's name, never an id
                        bin: {
                            shotRowId: sourceShotRowId, sourceAssetId,
                            recipe: {
                                tool: toolKey,
                                // Keep the recipe light — replace any big mask/image data URL with a
                                // marker rather than persisting megabytes of base64 into the project.
                                params: Object.fromEntries(
                                    Object.entries(params).map(([k, v]) =>
                                        typeof v === 'string' && v.startsWith('data:') ? [k, `[${k}]`] : [k, v],
                                    ),
                                ),
                                engine: result.provenance.engine,
                                sourceLabel,
                                timestamp: Date.now(),
                                ...(sentTake ? { sourceTake: sentTake } : {}),
                            },
                            recipeLine: `${tool.label}${sourceLabel ? ` from ${sourceLabel}` : ''}`,
                        },
                    }, {
                        fetchBlob: async (u) => (await fetch(u)).blob(),
                        cacheUrl: (k, b) => { const u = URL.createObjectURL(b); setCachedMediaUrl(k, u); return u; },
                        putMediaToBin,
                        addSegmentVersion,
                        binLabel: async (k) => {
                            const { binSlateName } = await import('@/lib/bin-naming');
                            const tempAsset = { id: '', mediaKey: k, type: 'reframe' as const, shotRowId: sourceShotRowId, lineage: { sourceAssetId, modifier: toolKey }, usedOnTimeline: false, createdAt: Date.now() };
                            return binSlateName(tempAsset as Parameters<typeof binSlateName>[0], project);
                        },
                        say: (n, failed) => { if (failed) appToast.warning(n, 'VPB · ' + tool.label); else appToast.info(n); },
                    });
                    if (!landed.ok) return { ok: false, error: landed.error };
                    if (landed.note) fitNotes.push(landed.note);
                    spawnOuts.push({ mediaKey, url: landed.url, label: landed.label });
                }

                // ── Drop each result onto the canvas as an import node, wired from this
                // modifier's output (reframed-out → child image-in, TOP). GOLD is sequence-
                // only; a modifier's output is media and lands on the top media input, never
                // the gold side handles. Callbacks backfilled by the rehydration effect.
                // (Ephemeral modifiers poof afterward, leaving the result on canvas.) ──
                if (spawnOuts.length) {
                    const hub = nodesRef.current.find(n => n.id === nodeId);
                    const hx = hub?.position.x ?? 0;
                    const hy = hub?.position.y ?? 0;
                    const hh = (hub?.measured?.height as number | undefined) ?? 320;
                    // t_8f911c2c: ONE gap set — a spawned card is seeded by the REAL card width
                    // (480 family) + the shared Arrange gap, never a private 300.
                    const COL_W = SEED_STEP, GAP_Y = ARRANGE_GAP.y;
                    const stamp = Date.now().toString(36);
                    const newNodes = spawnOuts.map((s, i) => ({
                        id: `mod-${nodeId}-${i}-${stamp}`,
                        type: 'importNode',
                        position: { x: hx + i * COL_W, y: hy + hh + GAP_Y },
                        data: {
                            label: s.label,
                            imageUrl: s.url,
                            mediaKey: s.mediaKey,
                            mediaType: tool.outputMedia ?? 'image',
                        } as Record<string, unknown>,
                    }));
                    setNodes(prev => [...prev, ...newNodes]);
                    setEdges(prev => [...prev, ...newNodes.map(n => dressEdge({
                        id: `mod-edge-${n.id}`,
                        source: nodeId,
                        target: n.id,
                        sourceHandle: 'reframed-out',
                        targetHandle: 'image-in',
                        type: 'smoothBezier',
                    }))]);
                }

                // CHANGE-CARDS-ONE-FACE (owner GO 2026-12-09): a Change it card keeps its results as versions (v1 ▾) — the
                // Expand window's Before / After plays the picked one. Keys only (durable vault keys), never a blob.
                if (spawnOuts.length && tool.inputMedia === 'video' && tool.gridJob === 'video-to-video') {
                    const made = spawnOuts.map(s => s.mediaKey);
                    setNodes(prev => prev.map(n => {
                        if (n.id !== nodeId) return n;
                        const was = Array.isArray((n.data as Record<string, unknown>).results) ? (n.data as Record<string, unknown>).results as string[] : [];
                        return { ...n, data: { ...n.data, results: [...was, ...made], resultMediaKey: made[made.length - 1] } };
                    }));
                }

                // ── Lifecycle: ephemeral → poof; persistent (Edit, etc.) → stay ──
                // BUT a Lab run (toolKeyOverride) never poofs the node — the Image Lab is a
                // persistent workbench even when running an ephemeral op like Upscale.
                if (!toolKeyOverride && tool.lifecycle === 'ephemeral') {
                    setNodes(prev => prev.map(n =>
                        n.id === nodeId ? { ...n, data: { ...n.data, __poofing: true } } : n,
                    ));
                    window.setTimeout(() => {
                        setNodes(prev => prev.filter(n => n.id !== nodeId));
                        setEdges(prev => prev.filter(e => e.source !== nodeId && e.target !== nodeId));
                    }, 380);
                }

                return { ok: true, ...(fitNotes.length ? { note: fitNotes.join(' ') } : {}) };
            } catch (err) {
                if (err instanceof runMod.MissingModifierKeyError) {
                    return { ok: false, needsKey: { provider: err.providerName, url: err.signupUrl } };
                }
                return { ok: false, error: err instanceof Error ? err.message : String(err) };
            }
        },
        [setNodes, setEdges],
    );

    /** Group: onLabelChange(nodeId, label, userEditedLabel?) — persists label + edit flag to node data */
    const buildOnLabelChange = useCallback(
        () => (nodeId: string, label: string, userEditedLabel?: boolean) => {
            setNodes(prev => prev.map(n =>
                n.id === nodeId ? { ...n, data: { ...n.data, label, userEditedLabel: userEditedLabel ?? false } } : n
            ));
        },
        [setNodes],
    );

    /** Phase 3: toggle group collapse — hides/shows child nodes */
    const buildOnToggleCollapse = useCallback(
        () => (groupId: string) => {
            let childIds: string[] = [];
            let nextCollapsed = false;
            setNodes(prev => {
                const group = prev.find(n => n.id === groupId);
                if (!group) return prev;
                const d = group.data as GroupNodeData;
                nextCollapsed = !(d.collapsed ?? false);
                childIds = d.childNodeIds ?? [];
                return prev.map(n => {
                    if (n.id === groupId) {
                        return { ...n, data: { ...n.data, collapsed: nextCollapsed } };
                    }
                    if (childIds.includes(n.id)) {
                        return { ...n, hidden: nextCollapsed };
                    }
                    return n;
                });
            });
            // Keep the group's external cables visible by REROUTING them to the
            // collapsed chip's handles (boundary edges = exactly one endpoint inside
            // the group). Edges fully inside the group auto-hide with their hidden
            // children. On expand we restore each rerouted edge from its stored
            // original endpoints. This makes a collapsed group read as one connected
            // node rather than leaving a gap where the cable used to be.
            if (childIds.length) {
                setEdges(prevE => prevE.map(e => {
                    const childSrc = childIds.includes(e.source);
                    const childTgt = childIds.includes(e.target);
                    if (nextCollapsed) {
                        if (childSrc && !childTgt) {
                            return { ...e, source: groupId, sourceHandle: 'group-source',
                                data: { ...(e.data ?? {}), __grpReroute: { source: e.source, sourceHandle: e.sourceHandle } } };
                        }
                        if (childTgt && !childSrc) {
                            return { ...e, target: groupId, targetHandle: 'group-target',
                                data: { ...(e.data ?? {}), __grpReroute: { target: e.target, targetHandle: e.targetHandle } } };
                        }
                        return e; // fully-internal or unrelated — RF auto-hides internal ones
                    }
                    // Expanding: restore any edge we rerouted into THIS group's chip
                    const rr = (e.data as { __grpReroute?: { source?: string; sourceHandle?: string | null; target?: string; targetHandle?: string | null } } | undefined)?.__grpReroute;
                    if (rr && (e.source === groupId || e.target === groupId)) {
                        const restored = { ...e };
                        if (rr.source !== undefined) { restored.source = rr.source; restored.sourceHandle = rr.sourceHandle ?? undefined; }
                        if (rr.target !== undefined) { restored.target = rr.target; restored.targetHandle = rr.targetHandle ?? undefined; }
                        const nextData = { ...(e.data ?? {}) } as Record<string, unknown>;
                        delete nextData.__grpReroute;
                        restored.data = nextData;
                        return restored;
                    }
                    return e;
                }));
            }
        },
        [setNodes, setEdges],
    );

    /** Import: onDelete(nodeId) — needs setEdges too */
    const buildOnDelete = useCallback(
        (nodeId: string) => () => {
            setNodes(prev => prev.filter(n => n.id !== nodeId));
            setEdges(prev => prev.filter(e => e.source !== nodeId && e.target !== nodeId));
        },
        [setNodes, setEdges],
    );

    /**
     * Phase 2 Step 6/7: onModifierKindChange — switches modifier kind live.
     * Sets default data for the new kind + appropriate callback.
     * Step 7: clears incompatible edges when switching across I/O families.
     *
     * I/O families (from PHASE2_MODIFIER_SHELL_STEPS.md §7):
     *   "prompt" family: prompt, emotion, fx  — share prompt-style I/O
     *   "sequence" family: transition          — sequence-in / sequence-out
     *   "image" family: reframe               — image-in / reframed-out
     */
    const IO_FAMILY: Record<string, string> = {
        prompt: 'prompt', emotion: 'prompt', fx: 'prompt',
        transition: 'sequence',
        reframe: 'image',
    };

    const buildOnModifierKindChange = useCallback(
        () => (nodeId: string, newKind: string, toolKey?: string) => {
            // Read old kind from ref (always fresh — synced in useEffect)
            const oldNode = nodesRef.current.find(n => n.id === nodeId);
            const oldKind = (oldNode?.data as Record<string, unknown>)?.modifierKind as string || 'prompt';

            const oldFamily = IO_FAMILY[oldKind] || 'prompt';
            const newFamily = IO_FAMILY[newKind] || 'prompt';

            // Step 7: clear incompatible edges if I/O family changed
            if (oldFamily !== newFamily) {
                setEdges(prev => prev.filter(e => e.source !== nodeId && e.target !== nodeId));
            }

            // Build defaults for the new kind
            const kindDefaults: Record<string, Record<string, unknown>> = {
                prompt: {
                    text: '', label: 'Prompt Modifier',
                    onTextChange: buildOnTextChange(),
                },
                emotion: {
                    emotionId: 'joy', intensity: 1,
                    onEmotionChange: buildOnEmotionChange(),
                },
                fx: {
                    presetId: 'warm-grade', params: { warmth: 60 },
                    onFxChange: buildOnFxChange(),
                },
                transition: {
                    transitionId: 'dissolve', duration: 1.5,
                    onTransitionChange: buildOnTransitionChange(),
                },
                reframe: {
                    crop: { id: nodeId, aspectRatio: '16:9', x: 0, y: (1 - 9 / 16) / 2, w: 1, h: 9 / 16 },
                    onCropChange: buildOnCropChange(),
                    onCropRun: buildOnCropRun(),
                },
            };

            setNodes(prev => prev.map(n => {
                if (n.id !== nodeId) return n;
                return {
                    ...n,
                    data: {
                        ...n.data,
                        ...kindDefaults[newKind],
                        modifierKind: newKind,
                        toolKey: toolKey ?? undefined,  // Roster swap: store the manifest tool key
                        onModifierKindChange: (n.data as Record<string, unknown>).onModifierKindChange,
                        // Roster Step 4: every param-tool is reached via this switch, so
                        // guarantee the params-persist callback is present.
                        onToolParamsChange: (n.data as Record<string, unknown>).onToolParamsChange ?? buildOnToolParamsChange(),
                        // Roster: keep the generic Run callback present across kind swaps.
                        onModifierRun: (n.data as Record<string, unknown>).onModifierRun ?? buildOnModifierRun(),
                    },
                };
            }));
        },
        [setNodes, setEdges, buildOnTextChange, buildOnEmotionChange, buildOnFxChange, buildOnTransitionChange, buildOnCropChange, buildOnCropRun, buildOnToolParamsChange, buildOnModifierRun],
    );

    // ══════════════════════════════════════════════════════════════════
    // M3.2c: Rehydration effect — re-attach handlers to restored extras.
    // localStorage extras survive a reload as data-only (no functions).
    // This idempotent effect patches any node whose handler is missing.
    // ══════════════════════════════════════════════════════════════════
    useEffect(() => {
        setNodes(prev => {
            let changed = false;
            const next = prev.map(n => {
                let d = n.data as Record<string, unknown>;
                if (n.type === 'output' && typeof d.onRun !== 'function') {
                    changed = true;
                    return { ...n, data: {
                        ...d,
                        onRun: buildOutputOnRun(n.id),
                        onUpscaleLtx: buildOutputOnRun(n.id, 'upscale-ltx'),
                        onPromptChange: buildOnPromptChange(),
                        onDurationChange: buildOnDurationChange(),
                        onCameraMotionChange: buildOnCameraMotionChange(),
                        onUnionChange: buildOnUnionChange(),
                        onMotionTrackChange: buildOnMotionTrackChange(),
                        onInpaintChange: buildOnInpaintChange(),
                        onDurationAutoChange: buildOnDurationAutoChange(),
                        onNegativePromptChange: buildOnNegativePromptChange(),
                        onAdvancedChange: buildOnAdvancedChange(),
                        onVariantChange: buildOnVariantChange(),
                        onFlagsChange: buildOnFlagsChange(),
                        onFormatChange: buildOnFormatChange(),
                        onIngredientsChange: buildOnIngredientsChange(),
                        onDismissError: buildOnDismissError(),
                    } };
                }
                // Also re-attach prompt/duration handlers if only those are missing (output node that had onRun but not the new handlers)
                if (n.type === 'output' && (typeof d.onUpscaleLtx !== 'function' || typeof d.onPromptChange !== 'function' || typeof d.onDurationChange !== 'function' || typeof d.onCameraMotionChange !== 'function' || typeof d.onUnionChange !== 'function' || typeof d.onMotionTrackChange !== 'function' || typeof d.onInpaintChange !== 'function' || typeof d.onDurationAutoChange !== 'function' || typeof d.onNegativePromptChange !== 'function' || typeof d.onAdvancedChange !== 'function' || typeof d.onVariantChange !== 'function' || typeof d.onFlagsChange !== 'function' || typeof d.onFormatChange !== 'function' || typeof d.onIngredientsChange !== 'function' || typeof d.onDismissError !== 'function' || typeof d.onLabelChange !== 'function')) {
                    changed = true;
                    return { ...n, data: {
                        ...d,
                        onPromptChange: buildOnPromptChange(),
                        onDurationChange: buildOnDurationChange(),
                        onCameraMotionChange: buildOnCameraMotionChange(),
                        onUnionChange: buildOnUnionChange(),
                        onMotionTrackChange: buildOnMotionTrackChange(),
                        onInpaintChange: buildOnInpaintChange(),
                        onDurationAutoChange: buildOnDurationAutoChange(),
                        onNegativePromptChange: buildOnNegativePromptChange(),
                        onAdvancedChange: buildOnAdvancedChange(),
                        onVariantChange: buildOnVariantChange(),
                        onFlagsChange: buildOnFlagsChange(),
                        onFormatChange: buildOnFormatChange(),
                        onIngredientsChange: buildOnIngredientsChange(),
                        onDismissError: buildOnDismissError(),
                        onLabelChange: buildOnLabelChange(),
                    } };
                }
                // Phase 2: patch modifierKind for old saved nodes that lack it
                if (n.type === 'promptNode' && !d.modifierKind) {
                    changed = true;
                    d = { ...d, modifierKind: 'prompt' };
                }
                if (n.type === 'emotionNode' && !d.modifierKind) {
                    changed = true;
                    d = { ...d, modifierKind: 'emotion' };
                }
                if (n.type === 'fxNode' && !d.modifierKind) {
                    changed = true;
                    d = { ...d, modifierKind: 'fx' };
                }
                if (n.type === 'transitionNode' && !d.modifierKind) {
                    changed = true;
                    d = { ...d, modifierKind: 'transition' };
                }
                if (n.type === 'reframeNode' && !d.modifierKind) {
                    changed = true;
                    d = { ...d, modifierKind: 'reframe' };
                }
                // Phase 2 Step 6: patch onModifierKindChange for modifier nodes
                const MODIFIER_TYPES = new Set(['promptNode', 'emotionNode', 'fxNode', 'transitionNode', 'reframeNode']);
                if (MODIFIER_TYPES.has(n.type ?? '') && typeof d.onModifierKindChange !== 'function') {
                    changed = true;
                    d = { ...d, onModifierKindChange: buildOnModifierKindChange() };
                }
                if (MODIFIER_TYPES.has(n.type ?? '') && typeof d.onToolParamsChange !== 'function') {
                    changed = true;
                    d = { ...d, onToolParamsChange: buildOnToolParamsChange() };
                }
                if (n.type === 'promptNode' && typeof d.onTextChange !== 'function') {
                    changed = true;
                    return { ...n, data: { ...d, onTextChange: buildOnTextChange() } };
                }
                if (n.type === 'stickyNote' && typeof d.onTextChange !== 'function') {
                    changed = true;
                    return { ...n, data: { ...d, onTextChange: buildOnTextChange() } };
                }
                if (n.type === 'emotionNode' && typeof d.onEmotionChange !== 'function') {
                    changed = true;
                    return { ...n, data: { ...d, onEmotionChange: buildOnEmotionChange() } };
                }
                if (n.type === 'fxNode' && typeof d.onFxChange !== 'function') {
                    changed = true;
                    return { ...n, data: { ...d, onFxChange: buildOnFxChange() } };
                }
                if (n.type === 'transitionNode' && typeof d.onTransitionChange !== 'function') {
                    changed = true;
                    return { ...n, data: { ...d, onTransitionChange: buildOnTransitionChange() } };
                }
                if (n.type === 'groupNode' && (typeof d.onLabelChange !== 'function' || typeof d.onToggleCollapse !== 'function')) {
                    changed = true;
                    return { ...n, data: { ...d, onLabelChange: buildOnLabelChange(), onToggleCollapse: buildOnToggleCollapse() } };
                }
                if (n.type === 'importNode' && (typeof d.onDelete !== 'function' || typeof d.onAddModifier !== 'function')) {
                    changed = true;
                    // onAddModifier = same dial handler the shot cards use (media is media).
                    return { ...n, data: { ...d, onDelete: buildOnDelete(n.id), onAddModifier: (nid: string, key: string) => addModifierRef.current?.(nid, key) } };
                }
                if (n.type === 'reframeNode' && (typeof d.onCropChange !== 'function' || typeof d.onCropRun !== 'function' || typeof d.onModifierRun !== 'function')) {
                    changed = true;
                    return { ...n, data: { ...d, onCropChange: buildOnCropChange(), onCropRun: buildOnCropRun(), onModifierRun: buildOnModifierRun() } };
                }
                // If modifierKind was patched above but no callback was missing,
                // we still need to return the node with patched data.
                if (d !== n.data) {
                    return { ...n, data: d };
                }
                return n;
            });
            return changed ? next : prev;
        });
    }, [buildOutputOnRun, buildOnPromptChange, buildOnDurationChange, buildOnCameraMotionChange, buildOnUnionChange, buildOnMotionTrackChange, buildOnInpaintChange, buildOnDurationAutoChange, buildOnNegativePromptChange, buildOnAdvancedChange, buildOnVariantChange, buildOnFlagsChange, buildOnFormatChange, buildOnIngredientsChange, buildOnDismissError, buildOnTextChange, buildOnEmotionChange, buildOnFxChange, buildOnTransitionChange, buildOnLabelChange, buildOnToggleCollapse, buildOnDelete, buildOnCropChange, buildOnCropRun, buildOnModifierRun, buildOnModifierKindChange, buildOnToolParamsChange, setNodes]);

    // ══════════════════════════════════════════════════════════════════
    // #65: Sync provider-specific allowedDurations PER-NODE. Each Output
    // node's allowedDurations comes from ITS OWN providerId (not the global
    // panel value), so a Veo node and a Seedance node get different valid
    // durations. Also auto-clamps that node's duration into its own set.
    // (The Output node's UI prefers the descriptor matrix; allowedDurations
    // is the fallback for providers without a descriptor.)
    // ══════════════════════════════════════════════════════════════════
    useEffect(() => {
        const providerList = props.videoProviders;
        if (!providerList || providerList.length === 0) return;

        setNodes(prev => {
            let changed = false;
            const next = prev.map(n => {
                if (n.type !== 'output') return n;
                const d = n.data as Record<string, unknown>;
                // PER-NODE: resolve durations from THIS node's provider, not the global one.
                const nodeProviderId = (d.providerId as string) || props.selectedVideoProvider;
                const nodeProvider = providerList.find(p => p.id === nodeProviderId);
                const durations = nodeProvider?.durations;
                if (!durations || durations.length === 0) return n;

                const currentAllowed = d.allowedDurations as number[] | undefined;
                // Skip if already in sync
                if (currentAllowed && JSON.stringify(currentAllowed) === JSON.stringify(durations)) return n;

                changed = true;
                const currentDur = (d.durationSeconds as number) || 5;
                // Auto-clamp: if current duration isn't in the new valid set,
                // snap to the nearest valid option
                let clampedDur = currentDur;
                if (!durations.includes(currentDur)) {
                    clampedDur = durations.reduce((prev, curr) =>
                        Math.abs(curr - currentDur) < Math.abs(prev - currentDur) ? curr : prev
                    );
                }
                return {
                    ...n,
                    data: {
                        ...d,
                        allowedDurations: durations,
                        durationSeconds: clampedDur,
                    },
                };
            });
            return changed ? next : prev;
        });
    }, [nodes, props.selectedVideoProvider, props.videoProviders, setNodes]);

    // Phase 9 (ADDITIVE): mirror the provider LIST + PROJECT format defaults into every
    // Output node so the header dropdown and Format selects can render options. The
    // per-node SELECTION (providerId) is NOT overwritten here — it lives in each node's
    // own data and is edited only by that node's onProviderChange (below). Separate from
    // the durations effect above (which early-returns when a provider declares no
    // durations) so neither can disturb the other.
    useEffect(() => {
        const providers = (props.videoProviders ?? []).map(p => ({ id: p.id, name: p.name, available: p.available, capabilities: p.capabilities }));
        const providersJson = JSON.stringify(providers);
        const providersLoaded = props.videoProvidersLoaded === true;
        setNodes(prev => {
            let changed = false;
            const next = prev.map(n => {
                if (n.type !== 'output') return n;
                const d = n.data as Record<string, unknown>;
                // PER-NODE provider identity: seed a DEFAULT only when this node has none yet
                // (brand-new node, or a legacy saved node from before per-node providers).
                // After that, the node owns its own providerId — never re-stamped from global.
                const defaultProviderId = props.selectedVideoProvider;
                const nextProviderId = (typeof d.providerId === 'string' && d.providerId)
                    ? d.providerId
                    : defaultProviderId;
                const inSync =
                    JSON.stringify(d.providers ?? []) === providersJson &&
                    d.providerId === nextProviderId &&
                    d.providersLoaded === providersLoaded &&
                    d.projectResolution === props.selectedResolution &&
                    d.projectAspect === props.selectedAspectRatio &&
                    typeof d.onProviderChange === 'function';
                if (inSync) return n;
                changed = true;
                // PER-NODE handler: closes over THIS node's id, so selecting a model in one
                // Output node updates ONLY that node's data.providerId — siblings untouched.
                const thisId = n.id;
                return {
                    ...n,
                    data: {
                        ...d,
                        providers,
                        providersLoaded,
                        providerId: nextProviderId,
                        projectResolution: props.selectedResolution,
                        projectAspect: props.selectedAspectRatio,
                        onProviderChange: (pid: string) => {
                            setNodes(cur => cur.map(m =>
                                m.id === thisId ? { ...m, data: { ...m.data, providerId: pid } } : m
                            ));
                        },
                    },
                };
            });
            return changed ? next : prev;
        });
        // `nodes` is a dependency so a freshly-created Output node is mirrored immediately
        // (not only when the provider list next changes). The inSync guard makes this
        // idempotent — already-synced nodes return `prev`, so no re-render loop.
        // NOTE: props.selectedVideoProvider is used ONLY as the default for a provider-less
        // node; changing the panel value never re-stamps nodes that already have a providerId.
    }, [nodes, props.videoProviders, props.videoProvidersLoaded, props.selectedVideoProvider, props.selectedResolution, props.selectedAspectRatio, setNodes]);

    // ══════════════════════════════════════════════════════════════════
    // Roster Swap: resolve attachedCardType for modifier nodes.
    // Walk edges to find connected card nodes and determine still vs clip.
    // Re-runs whenever edges or nodes change (lightweight — just a map scan).
    // ══════════════════════════════════════════════════════════════════
    const MODIFIER_NODE_TYPES = new Set(['promptNode', 'emotionNode', 'fxNode', 'transitionNode', 'reframeNode']);
    const CARD_NODE_TYPES = new Set(['cardNode', 'shotCard']);

    useEffect(() => {
        setNodes(prev => {
            const nodeMap = new Map(prev.map(n => [n.id, n]));
            const edges = edgesRef.current;
            let changed = false;
            const next = prev.map(n => {
                if (!MODIFIER_NODE_TYPES.has(n.type ?? '')) return n;
                const d = n.data as Record<string, unknown>;

                // Find connected card(s) via edges (either direction)
                let hasCard = false;
                let isClip = false;
                for (const e of edges) {
                    const partnerId = e.source === n.id ? e.target : (e.target === n.id ? e.source : null);
                    if (!partnerId) continue;
                    const partner = nodeMap.get(partnerId);
                    if (!partner || !CARD_NODE_TYPES.has(partner.type ?? '')) continue;
                    hasCard = true;
                    const pd = partner.data as Record<string, unknown>;
                    const ms = pd.motionState as { videoUrl?: string } | undefined;
                    if (ms?.videoUrl) { isClip = true; break; }
                }
                // Disconnected → undefined (show all tools); wired → still or clip
                const newType: 'still' | 'clip' | undefined = hasCard ? (isClip ? 'clip' : 'still') : undefined;
                if (d.attachedCardType === newType) return n;
                changed = true;
                return { ...n, data: { ...d, attachedCardType: newType } };
            });
            return changed ? next : prev;
        });
    }); // runs every render — intentionally (lightweight map scan, bails early if nothing changed)

    // ══════════════════════════════════════════════════════════════════
    // M3.2q: Hydrate Output-node videos from IDB on reload.
    // On reload, Output nodes saved to localStorage have status=done but
    // stale blob: URLs. Resolve the video from IDB (same path as shots).
    // ══════════════════════════════════════════════════════════════════
    const outputHydrationRan = useRef(false);
    useEffect(() => {
        if (outputHydrationRan.current) return;
        const project = useProjectStore.getState().project;
        if (!project?.id) return;
        // Wait for rehydration to finish (handlers attached)
        const outputNodes = nodes.filter(n => n.type === 'output');
        if (outputNodes.length === 0) return;
        outputHydrationRan.current = true;

        (async () => {
            // MEMORY: previously this resolved EVERY output video blob into node
            // data on boot, pinning tens of MB per video for the whole session.
            // Now it only checks IDB key existence (no blobs loaded) and sets a
            // durable videoKey marker; MuybridgeOutputNode resolves the actual
            // blob on play. ponytail: IDB-only existence check — cloud-only
            // videos hydrate on first click instead of on boot.
            let hydrated = 0;
            try {
                const { listKeys } = await import('@/lib/media-store');
                const existing = new Set(await listKeys('output-video:'));
                for (const node of outputNodes) {
                    const d = node.data as Record<string, unknown>;
                    const existingUrl = d.videoUrl as string | undefined;
                    // Skip if the URL is already playable (proxy or fresh blob from this session)
                    if (existingUrl && !existingUrl.startsWith('blob:')) continue;

                    const mediaKey = MediaKey.outputVideo(project.id, node.id);
                    if (!existing.has(mediaKey)) continue;

                    setNodes(prev => prev.map(n => {
                        if (n.id !== node.id) return n;
                        // Clear the stale blob: URL; keep a resolvable key instead
                        return { ...n, data: { ...n.data, videoUrl: undefined, videoKey: mediaKey, status: 'done' } };
                    }));
                    hydrated++;
                }
            } catch (e) {
                console.warn('[Muybridge] Output video hydration failed:', e);
            }
            if (hydrated > 0) {
                DEBUG_MUYBRIDGE && console.log(`[Muybridge] Marked ${hydrated} Output video(s) as resolvable from IDB (lazy-load on play)`);
            }
        })();
    }, [nodes.length, setNodes]); // eslint-disable-line react-hooks/exhaustive-deps

    // ══════════════════════════════════════════════════════════════════
    // Reframe crop rehydration: on cold boot, croppedMediaKey is set
    // but media-url-cache is empty. Resolve from IDB so resolveFrameImg
    // can read synchronously via getCachedMediaUrl.
    // ══════════════════════════════════════════════════════════════════
    const cropHydrationRan = useRef(false);
    useEffect(() => {
        if (cropHydrationRan.current) return;
        const reframeNodes = nodes.filter(n => n.type === 'reframeNode');
        if (reframeNodes.length === 0) return;
        cropHydrationRan.current = true;

        (async () => {
            let hydrated = 0;
            for (const node of reframeNodes) {
                const key = (node.data as Record<string, unknown>).croppedMediaKey as string | undefined;
                if (!key) continue;
                // Skip if already cached
                if (getCachedMediaUrl(key)) continue;
                try {
                    const url = await resolveMediaUrl(key);
                    if (url) hydrated++;
                    // resolveMediaUrl already populates the cache internally
                } catch { /* non-fatal */ }
            }
            if (hydrated > 0) {
                DEBUG_MUYBRIDGE && console.log(`[Muybridge] Hydrated ${hydrated} Reframe crop(s) from IDB`);
            }
        })();
    }, [nodes.length]); // eslint-disable-line react-hooks/exhaustive-deps

    // ══════════════════════════════════════════════════════════════════
    // A1 Phase 2: Resolve sourceImageUrl for Reframe nodes based on
    // connected edges. When a shot card's frame output (first-frame,
    // mid-frame, last-frame, grab-out) connects to image-in, we push
    // the shot's approvedImageUrl into the Reframe node data.
    //
    // NODE PERF INVARIANT §4.1: Depend on a memoized wiring signature,
    // not on the full nodes/edges arrays. Reads current state from refs.
    // ══════════════════════════════════════════════════════════════════
    const reframeWiringSig = useMemo(
        () => edges
            .filter(e => e.targetHandle === 'image-in')
            .map(e => {
                // Include the source's image + motion video so the signature changes when
                // a wired shot's image/motion changes — edit/perf-reimagine need that.
                const src = nodes.find(n => n.id === e.source);
                const sd = src?.data as Record<string, unknown> | undefined;
                const vid = (sd?.motionState as { videoUrl?: string } | undefined)?.videoUrl || '';
                const img = (sd?.approvedImageUrl as string) || (sd?.imageUrl as string) || '';
                // take-shape-fit-2: a SHOT's shown take (its current version) — a new / switched take re-resolves the
                // cards' sourceVideoUrl, so the card, the Go-ahead's size + length and the run read the SAME take.
                const take = src?.type === 'segmentNode' ? segmentList.find(x => `segment-${x.id}` === src.id)?.currentVersionId ?? '' : '';
                // card-source-take-2: the card's WIRED take (its Source pick / the AD's setToolCard take) re-resolves its sourceVideoUrl
                const wired = ((nodes.find(n => n.id === e.target)?.data as Record<string, unknown> | undefined)?.sourceTake as { key?: string } | undefined)?.key ?? '';
                return `${e.source}:${e.sourceHandle}>${e.target}|${img.slice(-20)}|${vid ? 'v' : ''}|${take}|${wired}`;
            })
            .sort()
            .join(','),
        [edges, nodes, segmentList],
    );

    useEffect(() => {
        const currentEdges = edgesRef.current;
        const currentNodes = nodesRef.current;
        const reframeNodes = currentNodes.filter(n => n.type === 'reframeNode');
        if (reframeNodes.length === 0) return;

        let changed = false;
        setNodes(prev => {
            const next = prev.map(n => {
                if (n.type !== 'reframeNode') return n;
                const d = n.data as Record<string, unknown>;

                // Find edge wired to image-in
                const inEdge = currentEdges.find(
                    e => e.target === n.id && e.targetHandle === 'image-in'
                );
                if (!inEdge) {
                    // No connection — clear sourceImageUrl + the recorded source take (take-no-switch: a rewire records anew)
                    if (d.sourceImageUrl || d.sourceTake) {
                        changed = true;
                        return { ...n, data: { ...d, sourceImageUrl: undefined, sourceTake: undefined } };
                    }
                    return n;
                }

                // Find the source node and its media. Shot cards expose approvedImageUrl /
                // motionState; IMPORT nodes (dropped still/clip) expose imageUrl + mediaType.
                const srcNode = currentNodes.find(nd => nd.id === inEdge.source);
                if (!srcNode?.data) return n;
                const sd = srcNode.data as Record<string, unknown>;
                const isImport = srcNode.type === 'importNode';
                const importType = sd.mediaType as string | undefined;
                const imgUrl = (sd.approvedImageUrl as string)
                    || (isImport && importType !== 'video' && importType !== 'audio' ? (sd.imageUrl as string) : undefined)
                    || undefined;
                // Import clips already carry a durable, playable blob in imageUrl, so we can set
                // sourceVideoUrl directly here (the async resolver below only owns CARD motion clips).
                const vidUrl = isImport && importType === 'video' ? (sd.imageUrl as string) : undefined;
                if ((imgUrl && imgUrl !== d.sourceImageUrl) || (vidUrl && vidUrl !== d.sourceVideoUrl)) {
                    changed = true;
                    return { ...n, data: { ...d, sourceImageUrl: imgUrl ?? d.sourceImageUrl, sourceVideoUrl: vidUrl ?? d.sourceVideoUrl } };
                }
                return n;
            });
            return changed ? next : prev;
        });

        // ── Async: upgrade sourceVideoUrl to a DURABLE, playable clip URL ──
        // motionState.videoUrl is often a raw provider URL (e.g. a Google
        // generativelanguage.googleapis.com link) that a <video> tag can't load.
        // Resolve the shot's durable media-store blob (or CDN) instead, so the perf
        // monitor plays AND the run handler can fetch the bytes.
        (async () => {
            const proj = useProjectStore.getState().project;
            const updates: Array<{ id: string; url: string; field?: 'sourceImageUrl' | 'sourceVideoUrl'; take?: import('./card-source-take').CardTake }> = [];
            for (const n of currentNodes) {
                if (n.type !== 'reframeNode') continue;
                const inEdge = currentEdges.find(e => e.target === n.id && e.targetHandle === 'image-in');
                if (!inEdge) continue;
                const srcNode = currentNodes.find(nd => nd.id === inEdge.source);
                const sd = srcNode?.data as Record<string, unknown> | undefined;

                // Import nodes are poster-only after reload (d.imageUrl unset) —
                // being WIRED is the moment we pay for the real bytes: resolve the
                // durable mediaKey to a full-res URL for the modifier's source.
                if (srcNode?.type === 'importNode' && !sd?.imageUrl && typeof sd?.mediaKey === 'string') {
                    try {
                        const url = await resolveMediaUrl(sd.mediaKey);
                        if (url) {
                            updates.push({
                                id: n.id,
                                url,
                                field: sd.mediaType === 'video' ? 'sourceVideoUrl' : 'sourceImageUrl',
                            });
                        }
                    } catch { /* noop */ }
                    continue;
                }

                // CHANGE-IT CARDS: a SHOT card (segmentNode) on the cable → the take the CARD is wired to (take-no-switch:
                // its recorded `sourceTake`, else the shown take — recorded now), resolved from the vault.
                if (srcNode?.type === 'segmentNode') {
                    const seg = useSegments.getState().segments.find(x => `segment-${x.id}` === srcNode.id);
                    const ck = seg?.clipId ? getClipKeyReader()?.(seg.clipId) : null;
                    const { cardSourceTake } = await import('./card-source-take');
                    const pick = seg ? cardSourceTake(ck, seg.id, (n.data as Record<string, unknown>).sourceTake) : null;
                    if (pick && !('error' in pick)) { // a lost take is said loudly by Make it (the run's own check)
                        try { const url = await resolveMediaUrl(pick.key); if (url) updates.push({ id: n.id, url, ...(pick.record ? { take: pick.record } : {}) }); }
                        catch (e) { console.warn('[muybridge] the shot clip for a Change-it card could not be read', e); }
                    }
                    continue;
                }

                const motion = sd?.motionState as { videoUrl?: string } | undefined;
                if (!motion?.videoUrl) continue;
                const shotRowId = sd?.shotRowId as string | undefined;
                const shotRow = shotRowId
                    ? proj?.shotRows.find((r: { id: string }) => r.id === shotRowId)
                    : undefined;
                const media = (shotRow as { media?: { videoRef?: string; videoCdnUrl?: string } } | undefined)?.media;
                try {
                    const { resolveClipSource } = await import('@/lib/clip-source');
                    const url = await resolveClipSource({
                        mediaKey: media?.videoRef,
                        cdnUrl: media?.videoCdnUrl || undefined,
                        sessionUrl: motion.videoUrl,
                    });
                    if (url) updates.push({ id: n.id, url });
                } catch { /* noop */ }
            }
            if (updates.length === 0) return;
            setNodes(prev => {
                let ch = false;
                const next = prev.map(n => {
                    const u = updates.find(x => x.id === n.id);
                    if (!u) return n;
                    const field = u.field ?? 'sourceVideoUrl';
                    const d = n.data as Record<string, unknown>;
                    if (d[field] === u.url && (!u.take || d.sourceTake)) return n;
                    ch = true;
                    return { ...n, data: { ...d, [field]: u.url, ...(u.take && !d.sourceTake ? { sourceTake: u.take } : {}) } };
                });
                return ch ? next : prev;
            });
        })();
    }, [reframeWiringSig, setNodes]); // eslint-disable-line react-hooks/exhaustive-deps

    /* ── Add Output node ── */
    const handleAddOutput = useCallback((flowX: number, flowY: number) => {
        const id = `output-${Date.now()}`;
        setOutputCounter(c => c + 1);
        // #48: allocate a stable, monotonic container serial (T-1, T-2, ...) — never reused
        const serial = useProjectStore.getState().getNextTransitionSerial();
        const containerSerial = `T-${serial}`;
        const data: OutputNodeData = {
            label: `Output ${outputCounter + 1}`,
            status: 'idle',
            videoUrl: null,
            prompt: undefined,      // M3.2f: starts with default (rendered by the component)
            durationSeconds: 5,     // M3.2f: default duration
            durationAuto: true,     // Phase 8: model picks the length until user pins it
            variant: 'pro',         // Phase 9 defaults (capture-only)
            enhancePrompt: true,
            multiShot: false,
            syncAudio: true,
            cameraMotion: undefined, // still camera by default
            containerSerial,        // #48: stable identity for free-cable transitions
            onRun: buildOutputOnRun(id),
            onUpscaleLtx: buildOutputOnRun(id, 'upscale-ltx'),
            onPromptChange: buildOnPromptChange(),
            onDurationChange: buildOnDurationChange(),
            onCameraMotionChange: buildOnCameraMotionChange(),
            onUnionChange: buildOnUnionChange(),
            onMotionTrackChange: buildOnMotionTrackChange(),
            onInpaintChange: buildOnInpaintChange(),
            onDurationAutoChange: buildOnDurationAutoChange(),
            onNegativePromptChange: buildOnNegativePromptChange(),
            onAdvancedChange: buildOnAdvancedChange(),
            onVariantChange: buildOnVariantChange(),
            onFlagsChange: buildOnFlagsChange(),
            onFormatChange: buildOnFormatChange(),
            onIngredientsChange: buildOnIngredientsChange(),
            onDismissError: buildOnDismissError(),
            onLabelChange: buildOnLabelChange(),
        };
        setNodes(prev => [...prev, {
            id,
            type: 'output',
            position: { x: flowX, y: flowY },
            data: data as Record<string, unknown>,
        }]);
    }, [outputCounter, setNodes, buildOutputOnRun, buildOnPromptChange, buildOnDurationChange, buildOnCameraMotionChange, buildOnUnionChange, buildOnMotionTrackChange, buildOnInpaintChange, buildOnDurationAutoChange, buildOnNegativePromptChange, buildOnAdvancedChange, buildOnVariantChange, buildOnFlagsChange, buildOnFormatChange, buildOnIngredientsChange, buildOnDismissError, buildOnLabelChange]);

    /* ── Add Prompt node ── */
    const handleAddPrompt = useCallback((flowX: number, flowY: number, init?: { text?: string }): string => {
        takeSnapshot();   // AD-DOOR-1: one undo step, like every other Add (it was the only one without)
        const id = freshCardId('prompt');
        const data: PromptNodeData & { modifierKind: string } = {
            text: init?.text ?? '',
            label: 'Prompt Modifier',
            modifierKind: 'prompt',
            onTextChange: buildOnTextChange(),
            onModifierKindChange: buildOnModifierKindChange(),
        };
        setNodes(prev => [...prev, {
            id,
            type: 'promptNode',
            position: { x: flowX, y: flowY },
            data: data as Record<string, unknown>,
        }]);
        return id;
    }, [setNodes, takeSnapshot, buildOnTextChange, buildOnModifierKindChange]);

    /* ── Add Merge node (TOOLS-B1 review fix, hole 2) ──
       Builds via `newMergeNode` (muybridge-node-factory.ts) — the SAME factory
       `planToolCardForClip` uses for the timeline door (TOOLS-D1), so there is
       no second copy of the node shape. */
    const handleAddMerge = useCallback((flowX: number, flowY: number): string => {
        takeSnapshot();   // one undo step, like every other Add (the menu and the AD's addToolCardAt)
        const node = newMergeNode(flowX, flowY);   // the id goes back to the AD's door (canvasCardDoors.addToolCardAt)
        setNodes(prev => [...prev, node]);
        return node.id;
    }, [setNodes, takeSnapshot]);

    /* ── Add Matte node (TOOLS-B2) ──
       Builds via `newMatteNode` (muybridge-node-factory.ts) — same reasoning as Merge above. */
    const handleAddMatte = useCallback((flowX: number, flowY: number): string => {
        takeSnapshot();   // one undo step, like every other Add (the menu and the AD's addToolCardAt)
        const node = newMatteNode(flowX, flowY);   // the id goes back to the AD's door (canvasCardDoors.addToolCardAt)
        setNodes(prev => [...prev, node]);
        return node.id;
    }, [setNodes, takeSnapshot]);

    /* ── Add a finishing card (TOOLS-B4): Refine Details / Upscale / Decompression ── */
    const handleAddFinishing = useCallback((kind: FinishingKind, flowX: number, flowY: number): string => {
        takeSnapshot();   // one undo step, like every other Add (the menu and the AD's addToolCardAt)
        const node = newFinishingNode(kind, flowX, flowY);
        setNodes(prev => [...prev, node]);
        return node.id;
    }, [setNodes, takeSnapshot]);

    /* ── Add the Grade card (TOOLS-B7) ── */
    const handleAddGrade = useCallback((flowX: number, flowY: number): string => {
        takeSnapshot();   // one undo step, like every other Add (the menu and the AD's addToolCardAt)
        const node = newGradeNode(flowX, flowY);   // the id goes back to the AD's door (canvasCardDoors.addToolCardAt)
        setNodes(prev => [...prev, node]);
        return node.id;
    }, [setNodes, takeSnapshot]);

    /* ── TOOLS-D1 (2026-11-07): timeline right-click → Tools = the SAME card the
       canvas's add-menu makes — one action, two doors. `planToolCardForClip` (pure,
       `ltx/tool-card-door.ts`) finds the shot card wired to the clip BY ID, builds the
       node via the SAME factories as `handleAddMatte`/`handleAddMerge` above, and wires
       the cable through the SAME connect rule a user's drag uses
       (`resolveMatteConnection`/`resolveMergeConnection`). Registered as the canvas's
       `ToolCardAdder` (muybridge-handle.ts) so the timeline menu (StoryTownMenuItems.tsx)
       and, later, the AD call this ONE function — never a second implementation. */
    const handleAddToolCardForClip = useCallback((kind: 'matte' | 'merge' | 'grade' | FinishingKind, clipId: string): { ok: true; cardId: string } | { ok: false; error: string } => {
        const plan = planToolCardForClip(kind, clipId, nodesRef.current, useSegments.getState().segments);
        if (!plan.ok) return { ok: false, error: plan.error };
        takeSnapshot();
        addCardNow(nodesRef, edgesRef, setNodes, setEdges, plan.node, [dressEdge(plan.edge)], addEdge);   // G1: refs first
        return { ok: true, cardId: plan.node.id };
    }, [setNodes, setEdges, takeSnapshot]);

    useEffect(() => {
        registerToolCardAdder(handleAddToolCardForClip);
        return () => registerToolCardAdder(null);
    }, [handleAddToolCardForClip]);

    /* CHANGE-IT CARDS (owner GO 2026-12-08): a timeline clip's "Change it" row → the EXISTING modifier card (Restyle,
       Performance Reimagination, Replace Character, Relight, Replace Background, Edit Video, VFX) wired to the clip's shot
       card BY ID, through the SAME card + dial handler (`handleAddModifierFromCard`, also the AD's addToolCard). The same
       key gate as that dial / the AD door: a 'soon' tool or one with no key is refused in plain words. */
    const handleAddModifierCardForClip = useCallback((toolKey: string, clipId: string, init?: { prompt?: string; preferredProvider?: string; data?: Record<string, unknown> }): { ok: true; cardId: string; reused: boolean } | { ok: false; error: string } => {
        const shot = shotNodeForClip(clipId, nodesRef.current, useSegments.getState().segments);
        if (!shot.ok) return shot;
        const tool = TOOL_BY_KEY[toolKey];
        if (!tool) return { ok: false, error: `"${toolKey}" is not a tool the cards offer.` };
        if (tool.runState === 'soon') return { ok: false, error: `${tool.label} is not working yet.` };
        const before = new Set(nodesRef.current.map(n => n.id));
        const toolParams = init?.prompt || init?.preferredProvider ? { ...(init.prompt ? { prompt: init.prompt } : {}), ...(init.preferredProvider ? { preferredProvider: init.preferredProvider } : {}) } : undefined;
        const id = addModifierRef.current?.(shot.node.id, toolKey, { sourceHandle: CONNECT_HUB_OUT, toolParams });
        if (!id) return { ok: false, error: `The canvas didn't add a ${tool.label} card.` };
        // take-reuse: the recipe's values onto the card found or made — a functional update, queued AFTER the add's own
        if (init?.data) { const data = init.data; setNodes(prev => prev.map(n => n.id === id ? { ...n, data: { ...n.data, ...data } } : n)); }
        return { ok: true, cardId: id, reused: before.has(id) };
    }, [setNodes]);

    useEffect(() => {
        registerModifierCardForClip(handleAddModifierCardForClip as Parameters<typeof registerModifierCardForClip>[0]);
        return () => registerModifierCardForClip(null);
    }, [handleAddModifierCardForClip]);

    /* merge-over (owner 2026-11-27): the Matte card's "Merge over…" — a Merge card wired Foreground = the Matte card's
       own clip, Matte = the Matte card, Background = the named shot (planMergeOver, the SAME connect rule a drag uses). */
    // G1 (rehearsal 3): built by the shared makeMergeOverAdder — refs first, so mergeOverFromMatte's
    // updateCardData right after can't write back a list without the new Merge card.
    const handleMergeOver = useMemo(() => makeMergeOverAdder(nodesRef, edgesRef, setNodes, setEdges, takeSnapshot,
        planMergeOver,
        dressEdge, addEdge), [setNodes, setEdges, takeSnapshot]);

    useEffect(() => {
        registerMergeOverAdder(handleMergeOver);
        return () => registerMergeOverAdder(null);
    }, [handleMergeOver]);

    /* A4 (2026-11-08): a loose VIDEO card's own "+" menu → the SAME tool card (Upscale, Matte, Grade…),
       wired to that card through the same connect rule a drag uses. */
    const handleAddToolCardForCard = useCallback((kind: 'matte' | 'merge' | 'grade' | FinishingKind, cardNodeId: string): { ok: true; cardId: string } | { ok: false; error: string } => {
        const plan = planToolCardForCard(kind, cardNodeId, nodesRef.current);
        if (!plan.ok) return { ok: false, error: plan.error };
        takeSnapshot();
        addCardNow(nodesRef, edgesRef, setNodes, setEdges, plan.node, [dressEdge(plan.edge)], addEdge);   // G1: refs first
        return { ok: true, cardId: plan.node.id };
    }, [setNodes, setEdges, takeSnapshot]);

    useEffect(() => {
        registerCardToolCardAdder(handleAddToolCardForCard);
        return () => registerCardToolCardAdder(null);
    }, [handleAddToolCardForCard]);

    /* ── TOOLS-D2b (2026-11-07): the AD's run door for a tool card's "Make it" ──
       The SAME deps shape (`MatteCardRunDeps`/`MergeCardRunDeps`) the Matte/Merge cards' own
       "Make it" button hands `runMatteCard`/`runMergeCard` — getNodes/getEdges off the live
       refs (never a stale snapshot), `updateCardData` patching the card's own node.data (the
       same shape `updateNodeData` from React Flow would), and the SAME two-kind
       `clipKeyOfNode` resolver (`MuybridgeMatteNode`/`MuybridgeMergeNode`): a segmentNode reads
       its shot's clip through `getClipKeyReader()`, a cardNode (storyboard) reads
       `project.shotRows[].media.imageRef`. Registered while mounted; null on unmount so the AD
       says plainly it can't run cards, never a fake run. */
    const toolCardRunClipKeyOfNode = useCallback((nodeId: string): string | undefined => {
        return clipKeyOfToolInput(nodeId, nodesRef.current as unknown as ClipKeyNode[], {
            segments: useSegments.getState().segments,
            getClipKey: (clipId) => getClipKeyReader()?.(clipId),
            shotRows: useProjectStore.getState().project?.shotRows ?? [],
        });
    }, []);

    useEffect(() => {
        // TOOLS-H6: built via the shared `makeToolCardRunDeps` — its `updateCardData` writes
        // `nodesRef.current` synchronously BEFORE `setNodes`, so a `getNodes()` call made right
        // after an `updateCardData` in the SAME tick (e.g. `makeToolCard`'s engine-pick branches)
        // sees the patch instead of a stale pre-render snapshot. Never inline a bare
        // `setNodes(prev => ...)` here again — see src/__tests__/tool-card-run-deps-sync.test.ts.
        registerToolCardRunDeps(makeToolCardRunDeps(nodesRef, edgesRef, setNodes, toolCardRunClipKeyOfNode));
        return () => registerToolCardRunDeps(null);
    }, [setNodes, toolCardRunClipKeyOfNode]);

    /* ── Add Sticky Note node ── */
    const handleAddSticky = useCallback((flowX: number, flowY: number, init?: { text?: string }): string => {
        takeSnapshot();
        const id = freshCardId('sticky');
        const data: StickyNoteData = {
            text: init?.text ?? '',
            color: 'rgba(255,235,130,0.85)',
            onTextChange: buildOnTextChange(),
        };
        setNodes(prev => [...prev, {
            id,
            type: 'stickyNote',
            position: { x: flowX, y: flowY },
            data: data as Record<string, unknown>,
        }]);
        return id;
    }, [setNodes, takeSnapshot, buildOnTextChange]);

    /* ── Add Emotion Expression node ── */
    const handleAddEmotion = useCallback((flowX: number, flowY: number, init?: { emotionId?: string; intensity?: number }): string => {
        takeSnapshot();
        const id = freshCardId('emotion');
        const data: EmotionNodeData & { modifierKind: string } = {
            emotionId: init?.emotionId ?? 'joy',
            intensity: init?.intensity ?? 1,
            modifierKind: 'emotion',
            onEmotionChange: buildOnEmotionChange(),
            onModifierKindChange: buildOnModifierKindChange(),
        };
        setNodes(prev => [...prev, {
            id,
            type: 'emotionNode',
            position: { x: flowX, y: flowY },
            data: data as Record<string, unknown>,
        }]);
        return id;
    }, [setNodes, takeSnapshot, buildOnEmotionChange, buildOnModifierKindChange]);

    /* ── Add FX Transformer node ── */
    const handleAddFx = useCallback((flowX: number, flowY: number, init?: { presetId?: string; params?: Record<string, number> }): string => {
        takeSnapshot();
        const id = freshCardId('fx');
        const data: FxNodeData & { modifierKind: string } = {
            presetId: init?.presetId ?? 'warm-grade',
            params: init?.params ?? { warmth: 60 },
            modifierKind: 'fx',
            onFxChange: buildOnFxChange(),
            onModifierKindChange: buildOnModifierKindChange(),
        };
        setNodes(prev => [...prev, {
            id,
            type: 'fxNode',
            position: { x: flowX, y: flowY },
            data: data as Record<string, unknown>,
        }]);
        return id;
    }, [setNodes, takeSnapshot, buildOnFxChange, buildOnModifierKindChange]);

    /* ── A1 Phase 2: Add Reframe node ── */
    const handleAddReframe = useCallback((flowX: number, flowY: number, init?: { crop?: CropPath }): string => {
        takeSnapshot();
        const id = freshCardId('reframe');
        const defaultCrop = {
            id,
            aspectRatio: '16:9',
            x: 0,
            y: (1 - 9 / 16) / 2,
            w: 1,
            h: 9 / 16,
        };
        const data: ReframeNodeData & { modifierKind: string } = {
            crop: init?.crop ? { ...init.crop, id } : defaultCrop,
            modifierKind: 'reframe',
            onCropChange: buildOnCropChange(),
            onCropRun: buildOnCropRun(),
            onModifierKindChange: buildOnModifierKindChange(),
        };
        setNodes(prev => [...prev, {
            id,
            type: 'reframeNode',
            position: { x: flowX, y: flowY },
            data: data as Record<string, unknown>,
        }]);
        return id;
    }, [setNodes, takeSnapshot, buildOnCropChange, buildOnCropRun, buildOnModifierKindChange]);

    /* ═══════════════════════════════════════════════════════════════
       Phase A2: + auto-wire — card + → pick tool → create modifier
       + edge, positioned above the card (§6a float-above).
       ═══════════════════════════════════════════════════════════════ */
    // CHANGE-IT CARDS: `opts` from the timeline door — a shot card's grab spot is its hub `out` (never 'image-out'), and the
    // card opens with the row's words / engine (`toolParams`, the SAME field the card's own controls write).
    const handleAddModifierFromCard = useCallback((cardNodeId: string, toolKey: string, opts?: { sourceHandle?: string; toolParams?: Record<string, unknown> }) => {
        takeSnapshot();

        // ── Story Town (card t_eb29cc5d, 2026-10-17): "Animate → Video" — a still becomes a
        // shot. This used to spawn an 800px Output node wired to the card's first frame; it
        // now creates a SHOT CARD (segment) wired the same way — one card family, one way to
        // make a shot. It never auto-fires a render (HARD RULE: no silent spend). If this card
        // already feeds a shot's "first" port, select that one instead of stacking another. ──
        if (toolKey === 'to-video') {
            const existingSeg = nodesRef.current.find(n =>
                n.type === 'segmentNode' && edgesRef.current.some(e =>
                    e.source === cardNodeId && e.target === n.id && e.targetHandle === 'first'));
            if (existingSeg) {
                setNodes(prev => prev.map(n => ({ ...n, selected: n.id === existingSeg.id })));
                try { rfInstance.current?.setCenter(existingSeg.position.x + 240, existingSeg.position.y + 150, { zoom: 0.8, duration: 300 }); } catch { /* viewport not ready */ }
                return;
            }
            const card = nodesRef.current.find(n => n.id === cardNodeId);
            const cPos = card?.position ?? { x: 0, y: 0 };
            const cW = (card?.measured?.width as number | undefined) ?? 480;
            const cH = (card?.measured?.height as number | undefined) ?? 360;
            const SEG_W = 480; // matches .segment-card width (one card family)
            // Story Town: carry this shot's storyboard line into the video prompt,
            // so the card opens pre-filled with the shot's own text (still editable).
            const srcShotId = (card?.data as Record<string, unknown> | undefined)?.shotRowId as string | undefined;
            const srcShot = srcShotId
                ? useProjectStore.getState().project?.shotRows?.find(s => s.id === srcShotId)
                : undefined;
            const seedPrompt = (srcShot?.action || srcShot?.scriptText || srcShot?.subjectDescription || '').trim() || '';
            const seg = draftSegment({ job: 'image-to-video' });
            seg.prompt = seedPrompt;
            if (srcShotId) seg.shotRowId = srcShotId; // shot-box-tie Part 4: the storyboard shot it makes, by id
            const segId = `segment-${seg.id}`;
            pendingDraftPos.current.set(segId, { x: cPos.x + (cW - SEG_W) / 2, y: cPos.y + cH + 80 });
            useSegments.getState().add(seg);
            setEdges(prev => [...prev, dressEdge({
                id: `auto-i2v-${cardNodeId}-${segId}-${Date.now()}`,
                source: cardNodeId,
                target: segId,
                sourceHandle: 'image-out',
                targetHandle: 'first',
                type: 'smoothBezier',
            })]);
            try { rfInstance.current?.setCenter(cPos.x + cW / 2, cPos.y + cH + 300, { zoom: 0.8, duration: 300 }); } catch { /* viewport not ready */ }
            return;
        }

        // Resolve which legacy kind this tool maps to (for handle routing)
        const kind = nodeKindForTool(toolKey);

        // ── Dedup (owner, 2026-06-21): if a modifier of this SAME tool is already wired
        // to this card, REUSE it — select + pan to the existing node instead of spawning a
        // duplicate. Re-editing returns to the same place; no accidental clutter. ──
        const existingMod = nodesRef.current.find(n => {
            const nd = n.data as Record<string, unknown> | undefined;
            if (!nd || nd.toolKey !== toolKey) return false;
            return edgesRef.current.some(e =>
                (e.source === n.id && e.target === cardNodeId) ||
                (e.target === n.id && e.source === cardNodeId));
        });
        if (existingMod) {
            setNodes(prev => prev.map(n => ({ ...n, selected: n.id === existingMod.id })));
            try {
                rfInstance.current?.setCenter(
                    existingMod.position.x + 240,
                    existingMod.position.y + 150,
                    { zoom: 0.9, duration: 300 },
                );
            } catch { /* viewport not ready — selection alone is enough */ }
            return existingMod.id; // AD-DOOR-3: the picture-tool door reports which card it is
        }

        // Find the card node's position + width
        const cardNode = nodesRef.current.find(n => n.id === cardNodeId);
        const cardPos = cardNode?.position ?? { x: 0, y: 0 };
        const cardW = (cardNode?.measured?.width as number | undefined) ?? 480;

        // §6a float-BELOW (owner, 2026-06-21): the cascade flows downward, and the
        // dial/+ lives at the card's bottom edge — so a new modifier drops BELOW the
        // card, centered, with a real gap. Spread additional modifiers to the right so
        // multiple don't pile on one spot.
        const MODIFIER_SET = new Set(['promptNode', 'emotionNode', 'fxNode', 'transitionNode', 'reframeNode']);
        const attachedCount = edgesRef.current.filter(e => {
            const partnerId = e.source === cardNodeId ? e.target : (e.target === cardNodeId ? e.source : null);
            if (!partnerId) return false;
            const partner = nodesRef.current.find(n => n.id === partnerId);
            return !!partner && MODIFIER_SET.has(partner.type ?? '');
        }).length;
        const MOD_W = 480;
        const cardH = (cardNode?.measured?.height as number | undefined) ?? 360;
        const GAP_BELOW = 80;   // clearance between the card's bottom and the modifier's top
        const SPREAD_X = 520;   // horizontal spacing for additional modifiers on the same card
        const modifierPos = {
            x: cardPos.x + (cardW - MOD_W) / 2 + attachedCount * SPREAD_X,
            y: cardPos.y + cardH + GAP_BELOW,
        };

        // Mint a unique node ID for the modifier
        const modId = `reframe-${Date.now()}`;

        // Build initial data via the same approach as buildOnModifierKindChange
        const kindDefaults: Record<string, Record<string, unknown>> = {
            prompt: {
                text: '', label: 'Prompt Modifier',
                onTextChange: buildOnTextChange(),
            },
            emotion: {
                emotionId: 'joy', intensity: 1,
                onEmotionChange: buildOnEmotionChange(),
            },
            fx: {
                presetId: 'warm-grade', params: { warmth: 60 },
                onFxChange: buildOnFxChange(),
            },
            transition: {
                transitionId: 'dissolve', duration: 1.5,
                onTransitionChange: buildOnTransitionChange(),
            },
            reframe: {
                crop: { id: modId, aspectRatio: '16:9', x: 0, y: (1 - 9 / 16) / 2, w: 1, h: 9 / 16 },
                onCropChange: buildOnCropChange(),
                onCropRun: buildOnCropRun(),
            },
        };

        const data: Record<string, unknown> = {
            ...(kindDefaults[kind] ?? kindDefaults.reframe),
            modifierKind: kind,
            toolKey,
            ...(opts?.toolParams ? { toolParams: opts.toolParams } : {}),
            onModifierKindChange: buildOnModifierKindChange(),
            onToolParamsChange: buildOnToolParamsChange(),
            onModifierRun: buildOnModifierRun(),
        };

        // Create the modifier node
        // card-lands-clear (2026-12-08, Leo: a Replace Character card covered two cards): the spot below the card,
        // stepped down into free space by the canvas's ONE free-spot rule (new-picture `freeSpot`) — read from `prev`,
        // so two adds in a row see each other.
        setNodes(prev => [...prev, {
            id: modId,
            type: 'reframeNode', // all modifiers use the unified shell
            position: freeSpot(modifierPos, prev as CardBox[], MOD_W, TOOL_CARD_H),
            data,
        }]);

        // Determine edge source/target handles based on the kind's I/O family
        // image tools: card first-frame (source) → modifier image-in (target)
        // prompt tools: modifier prompt-out (source) → card prompt-in (target)
        // transition:   card sequence-out (source) → modifier sequence-in (target)
        let edgeSource: string;
        let edgeTarget: string;
        let sourceHandle: string;
        let targetHandle: string;

        if (kind === 'prompt' || kind === 'emotion') {
            // Prompt flows INTO the card: modifier → card
            edgeSource = modId;
            edgeTarget = cardNodeId;
            sourceHandle = 'prompt-out';
            targetHandle = 'prompt-in';
        } else if (kind === 'transition') {
            // Sequence: card → modifier
            edgeSource = cardNodeId;
            edgeTarget = modId;
            sourceHandle = 'sequence-out';
            targetHandle = 'sequence-in';
        } else {
            // Image tools: card image-out → modifier image-in
            edgeSource = cardNodeId;
            edgeTarget = modId;
            sourceHandle = opts?.sourceHandle ?? 'image-out';
            targetHandle = 'image-in';
        }

        const edgeId = `auto-${edgeSource}-${edgeTarget}-${Date.now()}`;
        setEdges(prev => [...prev, {
            id: edgeId,
            source: edgeSource,
            target: edgeTarget,
            sourceHandle,
            targetHandle,
            type: 'smoothBezier',
        }]);
        return modId; // AD-DOOR-3: the picture-tool door reports the new card's id
    }, [
        takeSnapshot, setNodes, setEdges,
        buildOnTextChange, buildOnEmotionChange, buildOnFxChange,
        buildOnTransitionChange, buildOnCropChange, buildOnCropRun, buildOnModifierRun,
        buildOnModifierKindChange, buildOnToolParamsChange,
    ]);

    // Keep the ref in sync so buildShotData always calls the latest handler
    addModifierRef.current = handleAddModifierFromCard;

    /* ── Add Image Import node ── */

    /* ── Gallery → Canvas bridge (#59 B2) ──
     * Listens for 'gallery:send-to-canvas' CustomEvent dispatched by the
     * Gallery context menu. Creates an import node pre-loaded with the
     * shot image at a visible viewport position.
     * Stores mediaKey for durable re-resolution (blob: URLs die on reload). */
    useEffect(() => {
        const handler = (e: Event) => {
            const { imageUrl, label, mediaKey, mediaType, durationSeconds, sourceIn, sourceOut } = (e as CustomEvent).detail || {};
            if (!imageUrl && !mediaKey) return;
            // A SOUND from the Bin becomes a green sound card; a picture/clip becomes an import card.
            // Same event, same door (owner: "Bin drag ('Send to Canvas'), import, AD-made sound").
            if (mediaType === 'audio' || /\.(mp3|wav|m4a|ogg|aac|flac)(\?|#|$)/i.test(imageUrl || '')) {
                const placer = getSoundCardPlacer();
                if (!placer) return;
                placer({
                    label: label || 'Sound',
                    mediaKey: mediaKey || '',
                    audioUrl: imageUrl || null,
                    duration: durationSeconds ?? 0,
                    sourceIn: sourceIn ?? 0,
                    sourceOut: sourceOut ?? durationSeconds ?? 0,
                }, { x: 200, y: 200 });
                return;
            }
            takeSnapshot();
            const id = `import-gallery-${Date.now()}`;
            setNodes(prev => [...prev, {
                id,
                type: 'importNode',
                position: { x: 200, y: 200 },
                data: {
                    label: label || 'Gallery Import',
                    imageUrl,
                    mediaKey: mediaKey || null,
                    onDelete: buildOnDelete(id),
                } as Record<string, unknown>,
            }]);
        };
        window.addEventListener('gallery:send-to-canvas', handler);
        return () => window.removeEventListener('gallery:send-to-canvas', handler);
    }, [setNodes, takeSnapshot, buildOnDelete]);

    /* ── Recook bridge ──
     * Listens for 'muybridge:recook' (dispatched from a Bin take's Recook button).
     * Rebuilds the Edit node from the take's saved recipe: seeds the source image +
     * the prompt/mode, and wires it to the source card if it's on the canvas. The user
     * tweaks → re-runs → a NEW versioned take (original untouched). */
    useEffect(() => {
        const handler = async (e: Event) => {
            const d = (e as CustomEvent).detail || {};
            const toolKey = (d.tool as string) || 'edit';
            const prompt = (d.prompt as string) || '';
            const sourceAssetId = d.sourceAssetId as string | undefined;
            // 2026-11-10 (owner): crop happens in the Image tool ONLY. The Bin opens the editor on Crop itself
            // (BinDrawer handleQLRecookInEditor); a crop recipe reaching here never builds a Crop card.
            if (isCropRecipe({ tool: toolKey, params: d.params as Record<string, unknown> | undefined }) || toolKey === 'variation') {
                props.onToast?.(`${toolKey === 'variation' ? 'Variation is part of Recreate' : 'Crop lives'} in the Image editor — open the picture from the Bin (double-click → Edit).`, 'info');
                return;
            }
            takeSnapshot();

            // Resolve the original source image from its asset id.
            const proj = useProjectStore.getState().project;
            const srcAsset = (proj?.binAssets ?? []).find(a => a.id === sourceAssetId);
            let sourceImageUrl: string | undefined;
            if (srcAsset) {
                sourceImageUrl = getCachedMediaUrl(srcAsset.mediaKey) || undefined;
                if (!sourceImageUrl) {
                    try { sourceImageUrl = (await resolveMediaUrl(srcAsset.mediaKey)) || undefined; } catch { /* noop */ }
                }
            }

            // Find the source card on the canvas (for the visible cable), by shotRowId.
            const CARD_TYPES = new Set(['cardNode', 'shotCard', 'shotNode']);
            const srcCard = srcAsset?.shotRowId
                ? nodesRef.current.find(n => CARD_TYPES.has(n.type ?? '') && (n.data as Record<string, unknown>)?.shotRowId === srcAsset.shotRowId)
                : undefined;
            const cardH = (srcCard?.measured?.height as number | undefined) ?? 360;
            const pos = srcCard
                ? { x: srcCard.position.x, y: srcCard.position.y + cardH + 80 }
                : { x: 320, y: 320 };

            // A normal tool-card id: `reframe-recook-*` cards are swept on open (retired-picture-tools.ts).
            const modId = freshCardId('reframe');
            setNodes(prev => [...prev, {
                id: modId,
                type: 'reframeNode',
                position: pos,
                data: {
                    modifierKind: 'reframe',
                    toolKey,
                    sourceImageUrl,
                    toolParams: { prompt },
                    crop: { id: modId, aspectRatio: '16:9', x: 0, y: (1 - 9 / 16) / 2, w: 1, h: 9 / 16 },
                } as Record<string, unknown>,
            }]);
            if (srcCard) {
                setEdges(prev => [...prev, {
                    id: `recook-${srcCard.id}-${modId}-${Date.now()}`,
                    source: srcCard.id,
                    target: modId,
                    sourceHandle: 'image-out',
                    targetHandle: 'image-in',
                    type: 'smoothBezier',
                }]);
            }
            try { rfInstance.current?.setCenter(pos.x + 240, pos.y + 160, { zoom: 0.8, duration: 400 }); } catch { /* noop */ }
        };
        window.addEventListener('muybridge:recook', handler);
        return () => window.removeEventListener('muybridge:recook', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [setNodes, setEdges, takeSnapshot]);

    /* ── Add Transition node ── */
    const handleAddTransition = useCallback((flowX: number, flowY: number, init?: { transitionId?: string; duration?: number }): string => {
        takeSnapshot();
        const id = freshCardId('transition');
        const data: TransitionNodeData & { modifierKind: string } = {
            transitionId: init?.transitionId ?? 'dissolve',
            duration: init?.duration ?? 1.5,
            modifierKind: 'transition',
            onTransitionChange: buildOnTransitionChange(),
            onModifierKindChange: buildOnModifierKindChange(),
        };
        setNodes(prev => [...prev, {
            id,
            type: 'transitionNode',
            position: { x: flowX, y: flowY },
            data: data as Record<string, unknown>,
        }]);
        return id;
    }, [setNodes, takeSnapshot, buildOnTransitionChange, buildOnModifierKindChange]);

    /* ── Add Group / Region node ── */
    const handleAddGroup = useCallback((flowX: number, flowY: number, init?: { label?: string }): string => {
        takeSnapshot();
        const id = freshCardId('group');
        const data: GroupNodeData = {
            label: init?.label ?? '',
            width: 400,
            height: 280,
            onLabelChange: buildOnLabelChange(),
            onToggleCollapse: buildOnToggleCollapse(),
        };
        setNodes(prev => [...prev, {
            id,
            type: 'groupNode',
            position: { x: flowX, y: flowY },
            data: data as Record<string, unknown>,
            zIndex: -1,
        }]);
        return id;
    }, [setNodes, takeSnapshot, buildOnLabelChange, buildOnToggleCollapse]);

    /** Phase 3: Group selected nodes into a collapsible Group Region */
    const handleGroupSelected = useCallback((ids?: string[], label?: string): string | null => {
        // Prefer the ids captured when the menu opened (live RF store); fall back to
        // whatever is selected now. Both ignore group nodes.
        const live = (rfInstance.current?.getNodes() ?? nodesRef.current);
        const selected = ids && ids.length
            ? live.filter(n => ids.includes(n.id) && n.type !== 'groupNode')
            : live.filter(n => n.selected && n.type !== 'groupNode');
        if (selected.length < 2) return null;
        takeSnapshot();   // AD-DOOR-1: only once something is grouped (no empty undo step)

        // Compute bounding box of selected nodes
        const PAD = 40;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const n of selected) {
            const x = n.position.x;
            const y = n.position.y;
            const w = (n.measured?.width ?? 480);
            const h = (n.measured?.height ?? 270);
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x + w > maxX) maxX = x + w;
            if (y + h > maxY) maxY = y + h;
        }

        const groupId = freshCardId('group');
        const childIds = selected.map(n => n.id);
        const data: GroupNodeData = {
            label: label ?? '',
            width: maxX - minX + PAD * 2,
            height: maxY - minY + PAD * 2,
            childNodeIds: childIds,
            badgeText: `${childIds.length} cards`,
            onLabelChange: buildOnLabelChange(),
            onToggleCollapse: buildOnToggleCollapse(),
        };

        setNodes(prev => [
            ...prev.map(n => selected.find(s => s.id === n.id) ? { ...n, selected: false } : n),
            {
                id: groupId,
                type: 'groupNode',
                position: { x: minX - PAD, y: minY - PAD },
                data: data as Record<string, unknown>,
                zIndex: -1,
            },
        ]);
        return groupId;
    }, [setNodes, takeSnapshot, buildOnLabelChange, buildOnToggleCollapse]);

    /** Phase 3: Ungroup — dissolve the container, free the children intact */
    const handleUngroup = useCallback((groupId: string) => {
        takeSnapshot();
        let childIds: string[] = [];
        setNodes(prev => {
            const group = prev.find(n => n.id === groupId);
            if (!group) return prev;
            childIds = ((group.data as Record<string, unknown>).childNodeIds as string[] | undefined) ?? [];
            return prev
                .map(n => childIds.includes(n.id) ? { ...n, hidden: false } : n) // unhide if collapsed
                .filter(n => n.id !== groupId);                                   // remove the container
        });
        // Restore any edges that were rerouted to this group's chip while collapsed,
        // then drop any edge still pointing at the (now-removed) group as a safety net
        setEdges(prev => prev.map(e => {
            const rr = (e.data as { __grpReroute?: { source?: string; sourceHandle?: string | null; target?: string; targetHandle?: string | null } } | undefined)?.__grpReroute;
            if (rr && (e.source === groupId || e.target === groupId)) {
                const restored = { ...e };
                if (rr.source !== undefined) { restored.source = rr.source; restored.sourceHandle = rr.sourceHandle ?? undefined; }
                if (rr.target !== undefined) { restored.target = rr.target; restored.targetHandle = rr.targetHandle ?? undefined; }
                const d = { ...(e.data ?? {}) } as Record<string, unknown>; delete d.__grpReroute; restored.data = d;
                return restored;
            }
            return e;
        }).filter(e => e.source !== groupId && e.target !== groupId));
    }, [setNodes, setEdges, takeSnapshot]);

    /* ── Arrange = ONE layout, the storyboard wall (owner 2026-11-13) — see `handleAutoLayout` below and
       `planWall` (./muybridge-row-layout.ts). The old Row/Stack/Fan/Grid presets are gone. ── */
    /* ── FIT VIEW MUST ALWAYS SHOW EVERY CARD (t_f8ddfbc4) ──
       Owner (2026-10-29): "Fit View doesn't show all the cards." React Flow's own `fitView()`
       measures the nodes it RENDERS — and this canvas runs `onlyRenderVisibleElements`, so a
       fit computed from what is on screen can never widen past the current viewport. Cards a
       layout deliberately leaves alone (a loose picture, owner rule #4) are exactly the ones
       that fall outside, so the fit lands on part of the board.

       This reads the TRUE bounds of EVERY node in the graph (position + MEASURED size, via the
       pure `boundsOfCards`) and sets the viewport itself, so the fit is computed from the whole
       board, never from the rendered subset. Zoom is clamped to the canvas's own [minZoom,
       maxZoom] with the same padding `fitView` would use. */
    /** A card's REAL size (Arrange round 2, 2026-11-13): React Flow's internal measure, then the
     *  user node's, then the DOM. Undefined = never rendered (off-screen) — the caller picks a fallback. */
    const realSize = (n: Node): { w?: number; h?: number } => {
        // LIGHT CARD SIZE IS NEVER BORROWED (2026-11-13): a head + frame card (shot, picture) has its box from DATA —
        // its media's W×H on the record (lib/media-shape), else its asked shape — zoomed in, out, hidden or off-screen.
        if (cardWScan === null) {
            const cs = canvasRef.current ? getComputedStyle(canvasRef.current) : null;
            cardWScan = parseFloat(cs?.getPropertyValue('--card-w') ?? '') || CARD_WIDTH;
            cardHScan = parseFloat(cs?.getPropertyValue('--card-h') ?? '') || CARD_H_FALLBACK;
            queueMicrotask(() => { cardWScan = null; });   // one style read per task, like drawnCardsScan
        }
        const cardW = cardWScan;
        // light-size round 2: EVERY kind's declared box (card/light-box.ts) — the same fn its light card wears.
        const shaped = knownShapedSize(n.type, (n.data ?? {}) as Record<string, unknown>, cardW, cardHScan);
        if (shaped) return shaped;
        // Canvas SPEED: zoomed out, cards are light boxes — their measure is NOT the card. Use the size the
        // card had when it was last full (by id); never seen full = unknown → the caller's kind fallback.
        // open-speed: hidden behind Preview, cards are light boxes too (withCanvasSpeed) — same rule.
        if ((rfInstance.current?.getViewport().zoom ?? 1) < LOD_ZOOM || canvasHiddenRef.current) {
            const f = lastFullSize.get(n.id);
            return f ? { w: f.w, h: f.h } : {};
        }
        const m = rfInstance.current?.getInternalNode(n.id)?.measured ?? n.measured;
        if (m?.width && m?.height) return { w: m.width, h: m.height };
        const el = drawnCard(n.id);
        return el?.offsetWidth && el.offsetHeight ? { w: el.offsetWidth, h: el.offsetHeight } : {};
    };
    /* open-speed (2026-11-13): ONE scan of the drawn cards per task, not a querySelector per unmeasured card
       (1350 cards × a whole-canvas search ≈ 0.5 s at open; off-screen cards aren't in the DOM anyway). */
    const drawnCard = (id: string): HTMLElement | undefined => {
        if (!drawnCardsScan) {
            const m = new Map<string, HTMLElement>();
            canvasRef.current?.querySelectorAll<HTMLElement>('.react-flow__node[data-id]').forEach(e => m.set(e.dataset.id!, e));
            drawnCardsScan = m;
            queueMicrotask(() => { drawnCardsScan = null; });
        }
        return drawnCardsScan.get(id);
    };
    const fitAllCards = useCallback((duration: number = 300) => {
        const rf = rfInstance.current;
        const el = canvasRef.current;
        if (!rf || !el) return;
        const cards = nodesRef.current.map(n => ({
            id: n.id,
            x: n.position?.x ?? 0,
            y: n.position?.y ?? 0,
            ...realSize(n),
        }));
        // The zoom AND the centring come from the SAME pure arithmetic the tests pin
        // (`fitViewportFor`), so "Fit View frames exactly the board" is provable without a browser.
        const v = fitViewportFor(boundsOfCards(cards), el.clientWidth || 1, el.clientHeight || 1);
        if (v) rf.setViewport(v, { duration });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ══════════════════════════════════════════════════════════════════
       ═══ OPENING THE CANVAS LANDS ON THE BOARD (t_a86c69b4) ═══
       ══════════════════════════════════════════════════════════════════
       Owner (2026-10-29, Axon live — Klotho First, 71 cards): "On opening Muybridge the viewport
       is translate(0,0) scale(1) and 0 of 71 cards are on screen — the canvas looks empty until
       the user presses Fit View."

       The positions come back from the store; the CAMERA never did. `onInit` used to call
       `fitAllCards` unconditionally, which is the empty-canvas bug's mirror: it also fought a
       user who came back to a board they had zoomed deliberately. This restores the user's own
       viewport when it still shows cards, and otherwise runs the SAME fit the Fit View button
       runs — one door, no second fit implementation.

       The camera round-trips through the PROJECT STORE (#67): `onMoveEnd` records it on a ref
       (cheap — pan/zoom fires constantly), the debounced autosave reads that ref, and restore
       seeds the ref from `canvasWiring.viewport`. localStorage is never the home for it. */
    const canvasViewportRef = useRef<Viewport | null>(null);
    const userMovedRef = useRef(false);
    // `viewportTick` (declared up with the other canvas state) is the autosave's dep signal.

    /** The one door: fit the WHOLE board, or keep the camera the user left. Pure decision in
     *  `openViewDecision`; this only carries it out. */
    const applyOpenView = useCallback((savedViewport: Viewport | null, duration: number = 400) => {
        // t_a86c69b4: NEVER fight the user. If they have already panned/zoomed this mount, their
        // camera wins over anything we decided at open — a late timer must not yank the view.
        if (userMovedRef.current) return;
        const el = canvasRef.current;
        const cards = nodesRef.current.map(n => ({
            id: n.id,
            x: n.position?.x ?? 0,
            y: n.position?.y ?? 0,
            w: n.measured?.width,
            h: n.measured?.height,
        }));
        const decision = openViewDecision(savedViewport, cards, el?.clientWidth, el?.clientHeight);
        if (decision === 'fit') {
            fitAllCards(duration);
        } else if (savedViewport) {
            rfInstance.current?.setViewport(savedViewport, { duration: 0 });
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleAutoLayout = useCallback((inputsAbove: boolean = true, settling: boolean = false) => {
        /* ═══ ARRANGE = THE STORYBOARD WALL (owner agreed 2026-11-13) ═══
           Shelf of Story Bible cards on top, one column per shot in cut order (inputs ▲, the shot,
           its finishing cards ▼), then every unwired card parked in one wrapped block. The plan is
           pure (`planWall` in muybridge-row-layout.ts); here we only hand it the live board.
           Every card gets a place — the old buckets left 21 tool / bible / sound cards unmoved.
           ONE layout (owner 2026-11-13): no Timeline/Grid/Stack/Fan presets — only the ▲/▼ direction. */
        setNodes(prev => {
            const segs = useSegments.getState().segments;
            const segIndex = new Map(segs.map((s, i) => [`segment-${s.id}`, i]));
            const segStart = new Map(segs.map(s => [`segment-${s.id}`, isDraft(s) ? Number.MAX_SAFE_INTEGER : s.start]));
            // Cut order: on-timeline shots (picture AND sound) by start, then drafts, by id.
            const shotOrder = prev.filter(n => n.type === 'segmentNode').map(n => n.id)
                .sort((a, b) => ((segStart.get(a) ?? Number.MAX_SAFE_INTEGER) - (segStart.get(b) ?? Number.MAX_SAFE_INTEGER))
                    || ((segIndex.get(a) ?? 0) - (segIndex.get(b) ?? 0)));
            // A card inside a group frame stays in its group: Arrange leaves it (and the frame) where it is.
            const inGroup = new Set(prev.filter(n => n.type === 'groupNode')
                .flatMap(g => (g.data as GroupNodeData).childNodeIds ?? []));
            const movers = prev.filter(n => !inGroup.has(n.id) && !ARRANGE_STAYS.has(n.type ?? ''));
            // t_8f911c2c: the card width AND the gaps come from the layout engine's ONE set.
            // Round 2 (2026-11-13): each card's REAL size; a never-rendered card takes its own kind's.
            const sizes = sizesByKind(movers.map(n => ({ id: n.id, type: n.type, ...realSize(n) })), { w: CARD_WIDTH, h: CARD_H_FALLBACK });
            const CARD_W = Math.max(CARD_WIDTH, ...[...sizes.values()].map(z => z.w));
            const CARD_H = Math.max(CARD_H_FALLBACK, ...[...sizes.values()].map(z => z.h));
            const GAP_X = Math.round(ARRANGE_GAP.x * spacingMultiplier);
            const GAP_Y = Math.round(ARRANGE_GAP.y * spacingMultiplier);

            // The cables, plus the saved picture link (A/B/C) — a picture paired ON the shot
            // (`pictureId`) with no canvas wire still feeds it (owner 2026-10-21).
            const edges = edgesRef.current.map(e => ({ source: e.source, target: e.target }));
            for (const s of segs) {
                const pid = (s as { pictureId?: string }).pictureId;
                if (pid) edges.push({ source: pid, target: `segment-${s.id}` });
            }
            // Shelf in Story Bible order; parking keeps the storyboard order for shot-N pictures.
            const bibleIds = useProjectStore.getState().project?.bibleEntities?.map(e => e.id) ?? [];
            const storyboardOrder = new Map(orderedShots.map((shot, i) => [`shot-${shot.shotIndex}`, i]));
            const orderOf = (n: Node): number | undefined => {
                if (n.type === BIBLE_NODE_TYPE) {
                    const i = bibleIds.indexOf(String((n.data as { entityId?: string }).entityId ?? ''));
                    return i < 0 ? undefined : i;
                }
                return storyboardOrder.get(n.id);
            };

            // Lines of columns follow the pane's shape (t_11106a22), else wrap at the visible width.
            const viewportW = canvasRef.current?.clientWidth ?? 0;
            const viewportH = canvasRef.current?.clientHeight ?? 0;
            const zoom = rfInstance.current?.getZoom?.() ?? 1;
            const gridWidth = viewportW > 0 ? Math.max(CARD_W + GAP_X, viewportW / zoom - GAP_X) : 0;
            const wall = planWall(
                movers.map(n => ({ id: n.id, type: n.type, ...sizes.get(n.id), order: orderOf(n) })),
                edges, shotOrder,
                { cardW: CARD_W, cardH: CARD_H, gapX: GAP_X, gapY: GAP_Y, inputsAbove, gridWidth,
                    paneAspect: paneAspectOf(viewportW, viewportH) },
            );

            // A group frame is OCCUPIED SPACE: the whole wall moves down, together, until clear.
            const groupNodes = prev.filter(n => n.type === 'groupNode');
            const frameDy = dropBelowFrames(
                movers.map(n => ({ id: n.id, ...wall.pos.get(n.id)!, ...sizes.get(n.id)! })),
                groupNodes.map(g => ({ id: g.id, x: g.position.x, y: g.position.y,
                    w: g.measured?.width ?? (Number((g.data as GroupNodeData).width) || 0),
                    h: g.measured?.height ?? (Number((g.data as GroupNodeData).height) || 0) })),
                GAP_Y,
            );
            const placed = movers.map(n => {
                const p = wall.pos.get(n.id)!;
                return { ...n, position: { x: p.x, y: p.y + frameDy } };
            });
            // Cards planned on a GUESSED size are re-checked once they render (see the settle effect below).
            arrangeSettleRef.current = settling ? null : { inputsAbove, planned: sizes, until: Date.now() + 2500 };
            // ONE merge, by id — Arrange only moves cards, never adds or drops one (t_224477c2).
            return assembleArrangedNodes(prev, [placed]);
        });

        // Owner 2026-10-25 (t_77f9784f): "After arranging, zoom to fit." Round 2: the fit runs in the
        // settle effect AFTER React Flow committed the new positions — never on a timer guess.
        fitAfterArrangeRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [setNodes, spacingMultiplier, fitAllCards, orderedShots]);

    /* ── ARRANGE SETTLES ON REAL SIZES (round 2, 2026-11-13) ──
       Off-screen cards are never rendered (`onlyRenderVisibleElements`), so Arrange plans them on
       their kind's size. After the fit every card is on screen and React Flow measures it; if any
       real size differs from the planned one, the SAME plan runs ONCE more on the real sizes (only
       positions move, no extra undo step) and fits again. A card still unmeasured after 2.5 s keeps
       its plan. */
    const arrangeSettleRef = useRef<{ inputsAbove: boolean; planned: Map<string, { w: number; h: number }>; until: number } | null>(null);
    const fitAfterArrangeRef = useRef(false);
    const settleArrange = useCallback((final: boolean) => {
        const s = arrangeSettleRef.current;
        if (!s) return;
        const byId = new Map(nodesRef.current.map(n => [n.id, n]));
        let ready = true, changed = false;
        for (const [id, p] of s.planned) {
            const n = byId.get(id);
            if (!n) continue;
            const r = realSize(n);
            if (!r.w || !r.h) { ready = false; continue; }
            if (Math.abs(r.w - p.w) > 2 || Math.abs(r.h - p.h) > 2) changed = true;
        }
        if (!ready && !final && Date.now() < s.until) return;
        arrangeSettleRef.current = null;
        if (changed) handleAutoLayout(s.inputsAbove, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handleAutoLayout]);
    useEffect(() => {
        if (fitAfterArrangeRef.current) {
            fitAfterArrangeRef.current = false;
            fitAllCards(300);
            // the last word for a card that never measures (no-op once settled)
            if (arrangeSettleRef.current) window.setTimeout(() => settleArrange(true), 2600);
        }
        settleArrange(false);
    }, [nodes, fitAllCards, settleArrange]);
    // Arrange from the doors (corner button, top menu, AD) — ONE action, ONE function.
    // The direction is remembered, per project, so the next click repeats it. No preset (2026-11-13).
    const arrangeCanvas = useCallback((inputsAbove: boolean = readArrangeInputsAbove()) => {
        writeArrangeInputsAbove(inputsAbove);
        handleAutoLayout(inputsAbove);
    }, [handleAutoLayout]);
    // The mount-time arrange door (registered above) calls THIS ref, so it always runs the
    // current arranger — never a stale closure. Set on every render.
    arrangeCanvasRef.current = arrangeCanvas;

    /* ══════════════════════════════════════════════════════════════════
       ═══ A SPREAD BOARD IS TIDIED ONCE, ON LOAD (t_59585f52) ═══
       ══════════════════════════════════════════════════════════════════
       Owner (2026-10-29): "a good layout, organized and clean. Make it happen."
       Axon, live (Klotho First, 71 cards): Fit View frames all 71 but the board is still two
       far clusters (segments left, a long loose row far right), so everything is tiny. The
       positions SAVED before the layout fixes are never re-laid out — Arrange only ever ran
       when the user clicked ⧉.

       So: once the restore is done (the wiring/positions are in), measure the board. If it is
       a SPREAD (`isSpreadBoard` — wider than 8 000 px, or more than 3× the layout's own natural
       width) run the VERY SAME Arrange the ⧉ button runs and save the positions.

       Guardrails, all owner rules:
         • runs at most ONCE per mount (`tidyRanRef`) — never on every render;
         • a board the user arranged BY HAND inside the bounds is NEVER touched (the predicate);
         • ONE undo step: a single `takeSnapshot()` before the arrange, and positions are saved
           through the canvas's normal autosave (the PROJECT STORE — never localStorage, #67);
         • the tidy respects the saved DIRECTION, exactly like the button does. */
    const tidyRanRef = useRef(false);
    useEffect(() => {
        if (!restoreDone || tidyRanRef.current) return;
        const cards = nodesRef.current.map(n => ({
            id: n.id,
            x: n.position?.x ?? 0,
            y: n.position?.y ?? 0,
            w: n.measured?.width,
            h: n.measured?.height,
        }));
        // One card is never a spread, and nothing to fit means nothing to tidy.
        if (cards.length < 2) { tidyRanRef.current = true; return; }
        // The layout's OWN natural width: what this board would span once wrapped at the wrap
        // budget (the same number the arrange passes as `gridWidth`). t_11106a22: this is ALSO
        // compared against the board's HEIGHT, so a board laid out by the OLD tidy — 2 640 px wide
        // but 15 930 px TALL in a ~3.5:1 pane, i.e. a sliver column — counts as a spread and is
        // re-tidied once, in the pane's shape.
        const natural = wrapBudgetFor(canvasRef.current?.clientWidth ?? 0);
        const paneAspect = paneAspectOf(canvasRef.current?.clientWidth, canvasRef.current?.clientHeight);
        if (!isSpreadBoard(boundsOfCards(cards), natural, undefined, undefined, paneAspect)) {
            tidyRanRef.current = true; return;
        }
        tidyRanRef.current = true;
        takeSnapshot();                                   // ONE undo step for the whole tidy
        handleAutoLayout(readArrangeInputsAbove());
        // t_a86c69b4: the tidy replaces the layout, so the camera is now aimed at the OLD board.
        // The arrange already fits after 300 ms; this clears the stale camera so nothing restores
        // it later, and re-frames once the saved (pre-tidy) camera has been discarded. `keep` is
        // impossible here — the decision sees a camera pointing at space. Both calls sit on the
        // same `fitAllCards` door.
        canvasViewportRef.current = null;
        window.setTimeout(() => applyOpenView(null, 300), 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restoreDone, handleAutoLayout, takeSnapshot, applyOpenView]);

    /* ── M3.2h Part 3: Delete node + edges (guarded: shot cards are NOT deletable) ── */
    const deleteNode = useCallback((nodeId: string) => {
        // Guard: shot cards are managed by the storyboard, not deletable from the graph
        if (nodeId.startsWith('shot-')) return;
        takeSnapshot();
        // a shot card: delete the SHOT (card + timeline box + its clip), not just the card
        if (nodeId.startsWith('segment-')) removeShot(nodeId.slice('segment-'.length));
        setNodes(prev => prev.filter(n => n.id !== nodeId));
        setEdges(prev => prev.filter(e => e.source !== nodeId && e.target !== nodeId));
    }, [setNodes, setEdges, takeSnapshot]);

    /* ── M3.2h Part 3: Duplicate node (clone with offset) ── */
    const duplicateNode = useCallback((nodeId: string): string | null => {
        if (nodeId.startsWith('shot-')) return null;
        const source = nodes.find(n => n.id === nodeId);
        if (!source) return null;
        takeSnapshot();
        const newId = freshCardId(source.type || 'node');
        // Clone data, stripping functions (they'll be rehydrated by M3.2c effect)
        const dataClone = { ...(source.data as Record<string, unknown>) };
        // Remove function handlers — the rehydration effect will re-attach them
        for (const key of Object.keys(dataClone)) {
            if (typeof dataClone[key] === 'function') delete dataClone[key];
        }
        // Clear generation state on output clones
        if (source.type === 'output') {
            dataClone.status = 'idle';
            dataClone.videoUrl = null;
            dataClone.errorMessage = undefined;
        }
        setNodes(prev => [...prev, {
            ...source,
            id: newId,
            // Free space below the original (freeSpot), never stacked on it or on another card.
            position: freeSpot({ x: source.position?.x ?? 0, y: source.position?.y ?? 0 }, prev as CardBox[],
                (source.measured?.width ?? source.width ?? CARD_WIDTH) as number, (source.measured?.height ?? source.height ?? NEW_CARD_H) as number),
            data: dataClone,
            selected: false,
        }]);
        return newId;
    }, [nodes, setNodes, takeSnapshot]);

    /* ── M3.2h Part 3: Reset Output node back to idle ── */
    const resetNode = useCallback((nodeId: string) => {
        setNodes(prev => prev.map(n => {
            if (n.id !== nodeId || n.type !== 'output') return n;
            return {
                ...n,
                data: {
                    ...n.data,
                    status: 'idle',
                    videoUrl: null,
                    errorMessage: undefined,
                },
            };
        }));
    }, [setNodes]);

    /* ── Export a shot's frame to a picture card (t_2f9dcdbe) — the MENU door ──────────────────
       Lands on the SAME door the AD's `exportShotFrame` tool calls (`exportShotFrame` in
       muybridge-handle): the canvas's registered exporter saves the frame to the Bin at full
       resolution and drops a picture card next to the shot. Errors are ALWAYS spoken (toast),
       never swallowed — the house law on loud errors. */
    const handleExportFrame = useCallback(async (nodeId: string, which: 'first' | 'last') => {
        const segmentId = nodeId.replace(/^segment-/, '');
        props.onToast?.(`Exporting the ${which} frame…`, 'info');
        try {
            const { exportShotFrame } = await import('@/components/vpb/ltx/muybridge-handle');
            const res = await exportShotFrame(segmentId, which);
            if (!res) {
                props.onToast?.('Make the shot first — there’s no frame to export yet.', 'warning');
                return;
            }
            const size = res.width && res.height ? ` (${res.width}×${res.height})` : '';
            props.onToast?.(`${which === 'first' ? 'First' : 'Last'} frame${size} saved to the Bin and placed next to the shot.`, 'success');
        } catch (err) {
            props.onToast?.(err instanceof Error ? err.message : 'The frame could not be exported.', 'error');
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.onToast]);

    /* ── "Export audio" on a shot card (spec: sound-cards.md) — the MENU door ─────────────────
       The shot's linked SOUND becomes a green sound card beside the video (its media is filed to
       the Bin as a durable asset). Lands on the SAME door the LTX bridge registers; refuses
       LOUDLY with a plain sentence when the shot has no sound linked. */
    const handleExportAudio = useCallback(async (nodeId: string) => {
        const segmentId = nodeId.replace(/^segment-/, '');
        props.onToast?.('Exporting the shot’s sound…', 'info');
        try {
            const { getShotAudioExporter } = await import('@/components/vpb/ltx/muybridge-handle');
            const exportAudio = getShotAudioExporter();
            if (!exportAudio) { props.onToast?.('Open the timeline to export a shot’s sound — Muybridge isn’t mounted.', 'warning'); return; }
            const r = await exportAudio(segmentId);
            if (!r.ok) { props.onToast?.(r.error, 'warning'); return; }
            props.onToast?.('Sound saved to the Bin and placed as a green card beside the shot.', 'success');
        } catch (err) {
            props.onToast?.(err instanceof Error ? err.message : 'The sound could not be exported.', 'error');
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.onToast]);

    /* ── "Send to timeline" (t_ef5e877f) — the CANVAS door ────────────────────────────────────
       Turns shot cards into real timeline clips. ONE ACTION, THREE DOORS: the shot card's
       right-click menu (`handleSendToTimeline`), the toolbar's selection button (the
       `muybridge:menu` 'send-to-timeline' command → `handleSendSelectionToTimeline`), and the AD's
       tool — all three call the SAME handle door (`getShotTimelineSender()` →
       `sendShotsToTimeline`), so they can never disagree about what a send means.

       Mode is 'end' on both canvas doors: after the last clip of the cut, nothing moves, nothing is
       covered (the AD may pass 'insert' / 'overwrite'; the door asks its own question before an
       Overwrite that would cover clips — never here, never silently).

       Loud, never silent: a refusal (no media, no timeline, Muybridge closed) is a toast in the
       door's own words. The success toast names what landed — count + seconds, by shot. */
    const sendShotsToTimelineNow = useCallback(async (shotIds: string[]) => {
        // Identity by ID: only shot cards ('segment-<id>'), never a picture/clip card, never a
        // position in an array.
        const ids = [...new Set(shotIds.filter(id => id.startsWith('segment-')).map(id => id.replace(/^segment-/, '')))];
        if (ids.length === 0) {
            props.onToast?.('Pick a shot card first — “Send to timeline” puts shots on the timeline.', 'warning');
            return;
        }
        try {
            const { getShotTimelineSender } = await import('@/components/vpb/ltx/muybridge-handle');
            const send = getShotTimelineSender();
            if (!send) { props.onToast?.('Open the timeline first — Muybridge isn’t mounted.', 'warning'); return; }
            const r = await send(ids, 'end');
            if (!r.ok) { props.onToast?.(r.reason, 'warning'); return; }
            const n = r.placed.length;
            const from = r.placed.length ? Math.min(...r.placed.map(p => p.start)) : 0;
            props.onToast?.(
                `Sent ${n} shot${n === 1 ? '' : 's'} to the timeline, starting at ${timecode(from)} — Ctrl+Z undoes the whole send.`,
                'success',
            );
        } catch (err) {
            props.onToast?.(err instanceof Error ? err.message : 'Those shots could not be sent to the timeline.', 'error');
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.onToast]);

    /** The shot card's menu row ('Send to timeline') — one shot, mode 'end'. */
    const handleSendToTimeline = useCallback((nodeId: string) => {
        void sendShotsToTimelineNow([nodeId]);
    }, [sendShotsToTimelineNow]);

    /* ── Right-click context menu on empty canvas ── */
    // Phase 3: read the live selection from the ReactFlow store (authoritative +
    // current, unlike React `nodes` state which lags a marquee drag by a frame).
    const liveSelectedIds = useCallback(() => (
        (rfInstance.current?.getNodes() ?? nodesRef.current)
            .filter(n => n.selected && n.type !== 'groupNode')
            .map(n => n.id)
    ), []);

    /** The toolbar's selection button — every SELECTED shot card, in one send (one undo step).
     *  Declared AFTER `liveSelectedIds` (the live React Flow selection), which it reads. */
    const handleSendSelectionToTimeline = useCallback(() => {
        void sendShotsToTimelineNow(liveSelectedIds());
    }, [sendShotsToTimelineNow, liveSelectedIds]);


    /* t_4b69e2f7 — `selectedCables` / `cutSelectedCables` (the WIDE cut: every cable touching the
       selection) are DELETED with the toolbar scissors button. One door now: hover a cable (red +
       cut pointer) and click it — that path is `onEdgeClick` → the ONE `handleEdgesChange` below, and
       it already asks before cutting a GOLD cable. Do NOT re-add a private setEdges(filter) or a
       selection-wide remove batch here. */

    const onPaneContextMenu = useCallback((e: React.MouseEvent | MouseEvent) => {
        e.preventDefault();
        const bounds = canvasRef.current?.getBoundingClientRect();
        const offsetX = bounds ? e.clientX - bounds.left : e.clientX;
        const offsetY = bounds ? e.clientY - bounds.top : e.clientY;
        const flowPos = rfInstance.current?.screenToFlowPosition({ x: e.clientX, y: e.clientY })
            ?? { x: offsetX, y: offsetY };
        setContextMenu({ x: e.clientX, y: e.clientY, flowX: flowPos.x, flowY: flowPos.y, selectedIds: liveSelectedIds() });
    }, [liveSelectedIds]);

    /* ── M3.2h Part 3: Right-click context menu on a node ── */
    const onNodeContextMenu = useCallback((e: React.MouseEvent, node: { id: string; type?: string }) => {
        e.preventDefault();
        const bounds = canvasRef.current?.getBoundingClientRect();
        const offsetX = bounds ? e.clientX - bounds.left : e.clientX;
        const offsetY = bounds ? e.clientY - bounds.top : e.clientY;
        const flowPos = rfInstance.current?.screenToFlowPosition({ x: e.clientX, y: e.clientY })
            ?? { x: offsetX, y: offsetY };
        // Include the right-clicked node so grouping works even if RF hasn't marked
        // it selected yet (right-clicking an unselected node).
        const sel = new Set(liveSelectedIds());
        if (node.type !== 'groupNode') sel.add(node.id);
        // Story Town: does this node carry a playable video/audio URL?
        const nd = ((rfInstance.current?.getNodes() ?? nodesRef.current).find(n => n.id === node.id)?.data ?? {}) as Record<string, unknown>;
        const hasMedia = nodeMedia(nd).has;
        setContextMenu({ x: e.clientX, y: e.clientY, flowX: flowPos.x, flowY: flowPos.y, nodeId: node.id, nodeType: node.type, hasMedia, selectedIds: [...sel] });
    }, [liveSelectedIds]);

    /* ── Story Town: send a node's clip (video → V1, audio → A1) to the LTX timeline ── */
    // muybridge-page (2026-11-26): ONE action, TWO doors — the card menu's "Add to timeline" (below, with its toasts) and
    // the AD's addCardToTimeline (canvasCardDoors.addToTimeline) run THIS. Resolves with the sink's line; throws plain words.
    const addNodeToTimeline = useCallback(async (nodeId: string): Promise<string> => {
        const nd = ((rfInstance.current?.getNodes() ?? nodesRef.current).find(n => n.id === nodeId)?.data ?? {}) as Record<string, unknown>;
        const m = nodeMedia(nd);
        // Prefer a direct URL; else resolve the durable IDB key (cached → async).
        let url = m.video || m.audio;
        let kind: 'video' | 'audio' = m.video ? 'video' : m.audio ? 'audio' : 'video';
        if (!url && m.videoKey) { url = getCachedMediaUrl(m.videoKey) || (await resolveMediaUrl(m.videoKey)) || undefined; kind = 'video'; }
        if (!url && m.audioKey) { url = getCachedMediaUrl(m.audioKey) || (await resolveMediaUrl(m.audioKey)) || undefined; kind = 'audio'; }
        if (!url) throw new Error('This card has no clip or sound to put on the timeline. Nothing was added.');
        const frames = (nd.connectedFrames ?? nd.extractedFrames) as { first?: string; last?: string; mid?: string } | undefined;
        const ms = (nd.motionState ?? {}) as Record<string, unknown>;
        const sink = useTimelineSinkStore.getState().addToTimeline;
        if (!sink) throw new Error('The timeline is not open. Nothing was added.');
        return sink({
            videoUrl: url,
            mediaKey: kind === 'audio' ? m.audioKey : m.videoKey,   // durable — url may be a session blob:
            label: (nd.label as string) || (nd.shotLabel as string) || (nd.derivedLabel as string) || 'Clip',
            kind,
            durationSeconds: (nd.durationSeconds as number) ?? (ms.duration as number) ?? undefined,
            thumbnailUrl: frames?.first || frames?.last || frames?.mid || (nd.approvedImageUrl as string) || undefined,
            fromCardId: nodeId,   // imported-clips-are-shots: a card's media on the timeline is a copy, never a new shot
        });
    }, []);
    const addNodeToTimelineFromMenu = useCallback((nodeId: string) => {
        addNodeToTimeline(nodeId).then((line) => appToast.success(line, undefined, 'muybridge'), (e) => appToast.error("Couldn't put it on the timeline", e instanceof Error ? e.message : String(e), 'muybridge'));
    }, [addNodeToTimeline]);
    // muybridge-page (2026-11-26): the Add Node menu's "Shot" (a draft shot card at the spot) — named so the AD's
    // addDraftShot (canvasCardDoors.addDraftShot) runs the SAME function. Returns the card id.
    const addDraftShotAt = useCallback((x: number, y: number): string => {
        const d = draftSegment();
        pendingDraftPos.current.set(`segment-${d.id}`, { x, y }); // positions saved with the canvas wiring
        useSegments.getState().add(d);
        return `segment-${d.id}`;
    }, []);

    /* ── Right-click on a MULTI-SELECTION (the blue shift-drag box) ──
       ReactFlow renders a selection overlay over multi-selected nodes; right-clicking
       it fires onSelectionContextMenu (NOT onNodeContextMenu), so without this the
       group/delete menu never opened for box-selected nodes. */
    const onSelectionContextMenu = useCallback((e: React.MouseEvent, selNodes: { id: string }[]) => {
        e.preventDefault();
        const bounds = canvasRef.current?.getBoundingClientRect();
        const offsetX = bounds ? e.clientX - bounds.left : e.clientX;
        const offsetY = bounds ? e.clientY - bounds.top : e.clientY;
        const flowPos = rfInstance.current?.screenToFlowPosition({ x: e.clientX, y: e.clientY })
            ?? { x: offsetX, y: offsetY };
        const ids = selNodes.map(n => n.id);
        const selectedIds = ids.length ? ids : liveSelectedIds();
        setContextMenu({ x: e.clientX, y: e.clientY, flowX: flowPos.x, flowY: flowPos.y, selectedIds });
    }, [liveSelectedIds]);

    /* ── Phase 3: a group node drags its children with it ──
       The group is a loose container (childNodeIds metadata, no RF parentId), so
       RF only moves the box. We translate the children by the same delta. Applied
       whether children are hidden (collapsed) or not — so moving a collapsed chip
       relocates the hidden nodes too, and expanding shows them in the new spot. */
    const groupDragRef = useRef<{ id: string; x: number; y: number } | null>(null);

    const onNodeDragStart = useCallback((_e: MouseEvent | TouchEvent | React.MouseEvent, node: { id: string; type?: string; position: { x: number; y: number } }) => {
        if (node.type === 'groupNode') groupDragRef.current = { id: node.id, x: node.position.x, y: node.position.y };
    }, []);

    /* ── Clicking a card RAISES it to the front (owner 2026-10-24, t_0c30706a). ──
       In a STACK a card is mostly hidden behind the one below it, so the clicked card
       must come to the front of the pile. Selection itself already happens in React
       Flow — this only lifts the clicked card's zIndex above every other card, so its
       whole face (not just the title strip) is visible after the click. Cards keep
       their relative pile order; only the clicked card moves to the top. */
    const onNodeClick = useCallback((_e: React.MouseEvent, node: { id: string; type?: string }) => {
        // importNode is in the pile too — a Stack pile of picture cards must raise on click,
        // exactly like a pile of videos (owner 2026-10-24, t_8488631a).
        if (!node.type || !['segmentNode', 'cardNode', 'shotCard', 'importNode'].includes(node.type)) return;
        setNodes(prev => {
            let maxZ = 0;
            for (const n of prev) {
                if (n.id === node.id) continue;
                if (n.zIndex !== undefined && n.zIndex > maxZ) maxZ = n.zIndex;
            }
            const cur = prev.find(n => n.id === node.id);
            if (!cur || cur.zIndex === maxZ + 1) return prev;
            return prev.map(n => (n.id === node.id ? { ...n, zIndex: maxZ + 1 } : n));
        });
    }, [setNodes]);

    const onNodeDrag = useCallback((_e: MouseEvent | TouchEvent | React.MouseEvent, node: { id: string; type?: string; position: { x: number; y: number }; data?: unknown }) => {
        const last = groupDragRef.current;
        if (!last || node.type !== 'groupNode' || node.id !== last.id) return;
        const dx = node.position.x - last.x;
        const dy = node.position.y - last.y;
        if (dx === 0 && dy === 0) return;
        groupDragRef.current = { id: node.id, x: node.position.x, y: node.position.y };
        const childIds = (node.data as GroupNodeData)?.childNodeIds ?? [];
        if (!childIds.length) return;
        setNodes(prev => prev.map(n => childIds.includes(n.id)
            ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } }
            : n));
    }, [setNodes]);

    const onNodeDragStop = useCallback((e: MouseEvent | TouchEvent | React.MouseEvent, node: { id?: string; type?: string; data?: unknown }) => {
        if (node.type === 'groupNode') groupDragRef.current = null;
        // Drafts: a shot card let go over the timeline is placed there (the editor works out time + track).
        if (node.type === 'segmentNode') {
            const pt = 'changedTouches' in e ? e.changedTouches[0] : (e as MouseEvent);
            const over = document.elementFromPoint(pt.clientX, pt.clientY);
            if (over?.closest('#editor-timeline-panel')) {
                window.dispatchEvent(new CustomEvent('storytown:place-segment', {
                    detail: { segmentId: (node.data as { segmentId: string }).segmentId, clientX: pt.clientX, clientY: pt.clientY },
                }));
                // the card moves to its place in the film row — bring it into view there
                const nid = `segment-${(node.data as { segmentId: string }).segmentId}`;
                setTimeout(() => rfInstance.current?.fitView({ nodes: [{ id: nid }], padding: 0.6, maxZoom: 1, duration: 400 }), 350);
            }
        }
        // Picture link C: a storyboard PICTURE card let go over a shot box becomes that shot's
        // FIRST FRAME (replacing any picture it had). Copy of the segmentNode branch above.
        if (node.type === 'cardNode' && node.id) {
            const pt = 'changedTouches' in e ? e.changedTouches[0] : (e as MouseEvent);
            const over = document.elementFromPoint(pt.clientX, pt.clientY);
            const box = over?.closest('[data-segment-id]');
            const segmentId = box?.getAttribute('data-segment-id');
            if (segmentId) {
                const linked = linkPictureToShot(segmentId, node.id);
                if (linked) {
                    props.onToast?.('Picture linked to the shot.', 'success');
                } else {
                    // Never silent: say WHY (the ONE door returns null for a missing shot OR no key).
                    const pic = getStoryboardPictures()?.pictures.find((p) => p.id === node.id);
                    props.onToast?.(pic ? 'That picture has no saved image yet.' : 'That shot is no longer on the timeline.', 'warning');
                }
            }
        }
    }, [props.onToast]);

    /* ── Fullscreen ── */
    const toggleFullscreen = useCallback(() => {
        if (!document.fullscreenElement) canvasRef.current?.requestFullscreen();
        else document.exitFullscreen();
    }, []);

    /* ── Commands from the editor's top menus (replaced the old Tools drawer) ── */
    useEffect(() => {
        const onMenu = (e: Event) => {
            const cmd = (e as CustomEvent<string>).detail;
            if (cmd === 'import-shot') importFileRef.current?.click();
            else if (cmd === 'save-layout') handleExportPng();
            else if (cmd === 'fullscreen') toggleFullscreen();
            else if (cmd === 'help') setShowShortcuts(true);
            else if (cmd === 'zoom-in') rfInstance.current?.zoomIn({ duration: 200 });
            else if (cmd === 'zoom-out') rfInstance.current?.zoomOut({ duration: 200 });
            else if (cmd === 'fit') fitAllCards(300);
            else if (cmd === 'look-workshop') window.open('/look', '_blank', 'noopener');
            // Arrange = ONE action, the storyboard wall (owner 2026-11-13: no presets). 'arrange' is the
            // button; every old preset command (arrange-timeline/-grid/-stack/-fan/-row/-column/
            // -storyboard/-last, saved shortcuts) still works and does the wall.
            else if (cmd === 'arrange' || ARRANGE_OLD_CMDS.has(cmd)) arrangeCanvas();
            // ▲/▼ — flip the direction and re-arrange at once.
            else if (cmd === 'arrange-flip') arrangeCanvas(!readArrangeInputsAbove());
            // SEND TO TIMELINE (t_ef5e877f): the toolbar's selection button asks the canvas to send
            // the SELECTED shot cards (mode 'end'). One function, three doors — the shot card's
            // right-click menu and the AD's tool reach the SAME handle door.
            else if (cmd === 'send-to-timeline') void handleSendSelectionToTimeline();
            // t_4b69e2f7 — NO 'cut-selected' command. The toolbar scissors button is gone; cutting
            // is a CLICK on the cable itself (hover → red + cut pointer). Do not re-add a
            // selection-wide cut: it would bypass the gold-cable "take shot off the timeline?" ask.
        };
        window.addEventListener('muybridge:menu', onMenu);
        return () => window.removeEventListener('muybridge:menu', onMenu);
    }, [handleExportPng, toggleFullscreen, arrangeCanvas, handleSendSelectionToTimeline]);

    useEffect(() => {
        const handler = () => setIsFullscreen(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', handler);
        return () => document.removeEventListener('fullscreenchange', handler);
    }, []);

    /* ── Dismiss context menu on pane click ── */
    const onPaneClick = useCallback(() => { setContextMenu(null); setFrameMenu(null); }, []);

    /* ── frameMenu: Escape + one-menu-at-a-time ── */
    useEffect(() => {
        if (!frameMenu) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { e.stopPropagation(); setFrameMenu(null); }
        };
        window.addEventListener('keydown', onKey, true);
        announceMenuOpen('canvas-frame');
        const unsub = onOtherMenuOpen('canvas-frame', () => setFrameMenu(null));
        return () => {
            window.removeEventListener('keydown', onKey, true);
            unsub();
        };
    }, [frameMenu]);

    /* ── Phase 6: Canvas drop target for Bin assets ── */
    const onPaneDragOver = useCallback((e: React.DragEvent) => {
        if (e.dataTransfer.types.includes('application/x-bin-asset') || e.dataTransfer.types.includes(BIBLE_DRAG_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
        }
    }, []);

    /* AD-DOOR-1: the Bin drop's card, split out so the AD's putOnCanvas (CanvasCardDoors.putBinAsset)
       runs the SAME placement as a drag from the Bin — one action, two doors. Returns the card id. */
    const placeBinAssetCard = useCallback((asset: { assetId: string; label?: string; imageUrl?: string | null; mediaKey?: string | null }, flowPos: { x: number; y: number }): string => {
        const { assetId, label, imageUrl, mediaKey } = asset;
        takeSnapshot();
        const id = freshCardId('import-bin');
        // Seed with the payload URL; the Import node's mount effect resolves the durable URL
        // AND classifies the media type from the mediaKey prefix (so clips/audio render).
        setNodes(prev => [...prev, {
            id,
            type: 'importNode',
            position: flowPos,
            data: {
                label: label || 'Bin Import',
                imageUrl: imageUrl || null,
                mediaKey: mediaKey || null,
                // A4: save what it holds (video / picture / sound) so every tool menu reads it right away.
                ...(mediaKey ? { mediaType: mediaRole(mediaKey) } : {}),
                onDelete: buildOnDelete(id),
            } as Record<string, unknown>,
        }]);
        useProjectStore.getState().updateBinAsset(assetId, { usedOnTimeline: true });
        return id;
    }, [setNodes, takeSnapshot, buildOnDelete]);

    /* Story Bible card (bible-canvas.ts): the shelf drag, the right-click New character/location/prop (entityId null →
       the card asks for the name) and the AD's putBibleOnCanvas / newBibleOnCanvas all land here. Data = { kind, entityId } only. */
    const placeBibleCard = useCallback((card: BibleCardData, flowPos: { x: number; y: number }): string => {
        takeSnapshot();
        const id = freshCardId('bible');
        // Selected (lit ring) so the user sees where it landed — the only card selected.
        setNodes(prev => [...prev.map(n => (n.selected ? { ...n, selected: false } : n)),
            { id, type: BIBLE_NODE_TYPE, position: flowPos, selected: true, data: { kind: card.kind, entityId: card.entityId } as Record<string, unknown> }]);
        return id;
    }, [setNodes, takeSnapshot]);

    /* Coverage & Blocking card (coverage-card.ts): right-click "Coverage & Blocking", a Location card's "Block this location"
       and the AD's putCoverageCardOnCanvas land here. Data = { sceneId, locationId } only. */
    const placeCoverageCard = useCallback((card: CoverageCardData, flowPos: { x: number; y: number }): string => {
        takeSnapshot();
        const id = freshCardId('coverage');
        setNodes(prev => [...prev.map(n => (n.selected ? { ...n, selected: false } : n)),
            { id, type: COVERAGE_NODE_TYPE, position: flowPos, selected: true, data: { sceneId: card.sceneId, locationId: card.locationId } as Record<string, unknown> }]);
        return id;
    }, [setNodes, takeSnapshot]);

    /* previs-4-card: the Previs card (previs-card.ts) — saves only { shotRowId } (its birth shot). The first printed take puts it
       next to its shot card, cabled in, by itself; the AD's cablePrevisToShot puts / finds it (putPrevisCard). */
    const placePrevisCard = useCallback((card: PrevisCardData, flowPos: { x: number; y: number }): string => {
        takeSnapshot();
        const id = freshCardId('previs');
        setNodes(prev => [...prev.map(n => (n.selected ? { ...n, selected: false } : n)),
            { id, type: PREVIS_NODE_TYPE, position: flowPos, selected: true, data: { shotRowId: card.shotRowId } as Record<string, unknown> }]);
        return id;
    }, [setNodes, takeSnapshot]);
    /* The cable of an auto-placed card waits one render (the card must be in the canvas's nodes) and then goes through THE
       writer (writeCableRef — the hand's onConnect and the AD's connector). */
    const pendingPrevisCables = useRef<Array<{ source: string; target: string }>>([]);
    useEffect(() => {
        const p = projectForPlan;
        if (!p) return;
        for (const t of previsCardsToPlace(p.shotRows ?? [], segmentList, nodesRef.current)) {
            useProjectStore.getState().updateShotRow(t.shotRowId, { previsCardPlaced: true });   // first: once, ever
            const near = nodesRef.current.find(n => n.id === t.shotNodeId)!;
            const source = placePrevisCard({ shotRowId: t.shotRowId }, { x: near.position.x - 380, y: near.position.y });
            pendingPrevisCables.current.push({ source, target: t.shotNodeId });
        }
    }, [projectForPlan, segmentList, nodes.length, placePrevisCard]);
    useEffect(() => {
        const ready = pendingPrevisCables.current.filter(c => nodesRef.current.some(n => n.id === c.source));
        if (!ready.length) return;
        pendingPrevisCables.current = pendingPrevisCables.current.filter(c => !ready.includes(c));
        for (const c of ready) {
            const r = writeCableRef.current(c);
            if (!r.ok) props.onToast?.(`The Previs card is on the canvas, but its cable didn't land: ${r.message}`, 'warning');
        }
    }, [nodes]); // eslint-disable-line react-hooks/exhaustive-deps

    const onPaneDrop = useCallback((e: React.DragEvent) => {
        const bibleRaw = e.dataTransfer.getData(BIBLE_DRAG_MIME);
        if (bibleRaw) {
            e.preventDefault();
            try {
                const p = JSON.parse(bibleRaw) as { kind?: unknown; entityId?: unknown };
                if (!isBibleKind(p.kind) || typeof p.entityId !== 'string') throw new Error('bad payload');
                const flowPos = rfInstance.current?.screenToFlowPosition({ x: e.clientX, y: e.clientY }) ?? { x: 200, y: 200 };
                placeBibleCard({ kind: p.kind, entityId: p.entityId }, flowPos);
            } catch { appToast.error('Couldn\'t put that on the canvas', 'The Story Bible entry could not be read from the drag.', 'muybridge'); }
            return;
        }
        const raw = e.dataTransfer.getData('application/x-bin-asset');
        if (!raw) return;
        e.preventDefault();
        let parsed: { assetId?: string; label?: string; imageUrl?: string; mediaKey?: string };
        try { parsed = JSON.parse(raw); } catch { return; }
        const { assetId, label, imageUrl, mediaKey } = parsed;
        if (!assetId) return;
        const flowPos = rfInstance.current?.screenToFlowPosition({ x: e.clientX, y: e.clientY })
            ?? { x: 200, y: 200 };
        placeBinAssetCard({ assetId, label, imageUrl, mediaKey }, flowPos);
    }, [placeBinAssetCard, placeBibleCard]);

    /* ── AD-DOOR-1 (2026-11-08): the AD's canvas CARD doors ──
       Every entry runs the SAME function the menu / card picker / Bin drag runs (one action, two doors):
       handleAdd* (Add Node menu), the buildOn*Change pickers (card bodies), deleteNode / duplicateNode
       (card menu), handleGroupSelected / handleUngroup, placeBinAssetCard (Bin drop). The AD checks values
       against the real preset lists first (canvas-card-door.ts). Null on unmount → the AD says the canvas
       isn't open, never a pretend card. */
    useEffect(() => {
        const liveNodes = () => (rfInstance.current?.getNodes() ?? nodesRef.current);
        // `size` = the new card's REAL size when known (a portrait picture is far taller than NEW_CARD_H).
        const spotOf = (at: CanvasCardSpot, size?: { w: number; h: number }): { x: number; y: number } | { error: string } => {
            // 2026-11-09 (AD newBibleOnCanvas landed at y≈1972 in a 943px view): a `free` card (Bible cards, Bin
            // pictures, New picture) asked "near" a card goes through the SAME on-screen picker as no spot at all.
            if (at.nearNodeId && !at.free) {
                const near = liveNodes().find(n => n.id === at.nearNodeId);
                if (!near) return { error: `There is no card ${at.nearNodeId} on the canvas to put it next to.` };
                const w = (near.measured?.width ?? near.width ?? CARD_WIDTH) as number;
                // Live 2026-11-08: "near Shot 1" dropped the card ON TOP of the tool cards already beside
                // it. Beside the card, stepping down past any card in the way (freeSpot, no view = a column).
                return freeSpot({ x: near.position.x + w + 60, y: near.position.y }, liveNodes() as CardBox[], size?.w ?? CARD_WIDTH as number, size?.h ?? NEW_CARD_H);
            }
            const r = canvasRef.current?.getBoundingClientRect();
            const cw = size?.w ?? CARD_WIDTH as number, ch = size?.h ?? NEW_CARD_H;
            // The part of the canvas on screen (the open Bin drawer covers its right side), in canvas units.
            const drawer = document.querySelector('.bin-drawer--open')?.getBoundingClientRect();
            const right = r ? (drawer && drawer.left > r.left && drawer.left < r.right ? drawer.left : r.right) : 0;
            const tl = r && rfInstance.current?.screenToFlowPosition({ x: r.left, y: r.top });
            const br = r && rfInstance.current?.screenToFlowPosition({ x: right, y: r.bottom });
            const view = tl && br ? { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y } : undefined;
            const near = at.nearNodeId ? liveNodes().find(n => n.id === at.nearNodeId) : undefined;
            if (at.nearNodeId && !near) return { error: `There is no card ${at.nearNodeId} on the canvas to put it next to.` };
            const explicit = typeof at.x === 'number' && typeof at.y === 'number';
            const centre = view ? { x: view.x + view.w / 2 - cw / 2, y: view.y + view.h / 2 - ch / 2 } : { x: 200, y: 200 };
            // No drop point → the middle of what's on screen (the card's centre, not its corner).
            const asked = near ? { x: near.position.x + ((near.measured?.width ?? near.width ?? cw) as number) + 60, y: near.position.y }
                : explicit ? { x: at.x as number, y: at.y as number } : centre;
            // Never on top of another card, always on screen (new-picture.ts visibleSpot → freeSpot). Every door
            // without an explicit x,y (add / sticky / Bible / Coverage …) lands in free space too; only a spot the
            // caller chose (x,y, not `free`) is kept as asked.
            return at.free || !explicit ? visibleSpot(asked, centre, liveNodes() as CardBox[], cw, ch, view) : asked;
        };
        const isShotCard = (id: string) => id.startsWith('shot-') || id.startsWith('segment-');
        registerCanvasCardDoors({
            add: (kind, at, write) => {
                const spot = spotOf(at);
                if ('error' in spot) return { ok: false, error: spot.error };
                if (write && write.kind !== kind) return { ok: false, error: `Those values are for a ${CARD_WORD[write.kind]} card, not a ${CARD_WORD[kind]} card.` };
                const w = write as Record<string, unknown> | null;
                let cardId: string;
                switch (kind) {
                    case 'prompt': cardId = handleAddPrompt(spot.x, spot.y, w ? { text: w.text as string } : undefined); break;
                    case 'sticky': cardId = handleAddSticky(spot.x, spot.y, w ? { text: w.text as string } : undefined); break;
                    case 'emotion': cardId = handleAddEmotion(spot.x, spot.y, w ? { emotionId: w.emotionId as string, intensity: w.intensity as number } : undefined); break;
                    case 'fx': cardId = handleAddFx(spot.x, spot.y, w ? { presetId: w.presetId as string, params: w.params as Record<string, number> } : undefined); break;
                    case 'transition': cardId = handleAddTransition(spot.x, spot.y, w ? { transitionId: w.transitionId as string, duration: w.duration as number } : undefined); break;
                    case 'reframe': cardId = handleAddReframe(spot.x, spot.y, w ? { crop: w.crop as CropPath } : undefined); break;
                    case 'group': cardId = handleAddGroup(spot.x, spot.y, w ? { label: w.label as string } : undefined); break;
                }
                return { ok: true, cardId };
            },
            set: (cardId, write) => {
                const node = liveNodes().find(n => n.id === cardId);
                if (!node) return { ok: false, error: `There is no card ${cardId} on the canvas.` };
                const kind = canvasCardKindOf(node as { type?: string; data?: Record<string, unknown> });
                if (!kind) return { ok: false, error: `Card ${cardId} isn't a direction card, sticky note or group, so it has none of these settings.` };
                if (kind !== write.kind) return { ok: false, error: `Card ${cardId} is a ${CARD_WORD[kind]} card, not a ${CARD_WORD[write.kind]} card.` };
                switch (write.kind) {
                    case 'prompt': case 'sticky': buildOnTextChange()(cardId, write.text); break;
                    case 'emotion': buildOnEmotionChange()(cardId, write.emotionId, write.intensity); break;
                    case 'fx': buildOnFxChange()(cardId, write.presetId, write.params); break;
                    case 'transition': buildOnTransitionChange()(cardId, write.transitionId, write.duration); break;
                    case 'reframe': buildOnCropChange()(cardId, write.crop); break;
                    case 'group': buildOnLabelChange()(cardId, write.label, true); break;
                }
                return { ok: true };
            },
            remove: (cardId) => {
                if (isShotCard(cardId)) return { ok: false, error: `Card ${cardId} is a shot — it isn't removed as a card. Remove the shot itself instead.` };
                if (!liveNodes().some(n => n.id === cardId)) return { ok: false, error: `There is no card ${cardId} on the canvas.` };
                deleteNode(cardId);
                return { ok: true };
            },
            duplicate: (cardId) => {
                if (isShotCard(cardId)) return { ok: false, error: `Card ${cardId} is a shot — the canvas doesn't copy shots as cards.` };
                const id = duplicateNode(cardId);
                return id ? { ok: true, cardId: id } : { ok: false, error: `There is no card ${cardId} on the canvas.` };
            },
            group: (cardIds, label) => {
                const live = liveNodes();
                const missing = cardIds.filter(id => !live.some(n => n.id === id));
                if (missing.length) return { ok: false, error: `There is no card ${missing.join(', ')} on the canvas.` };
                const id = handleGroupSelected(cardIds, label);
                return id ? { ok: true, cardId: id } : { ok: false, error: 'A group needs at least two cards (groups can\'t go inside a group).' };
            },
            ungroup: (groupId) => {
                const g = liveNodes().find(n => n.id === groupId);
                if (!g) return { ok: false, error: `There is no group ${groupId} on the canvas.` };
                if (g.type !== 'groupNode') return { ok: false, error: `Card ${groupId} isn't a group.` };
                handleUngroup(groupId);
                return { ok: true };
            },
            putBinAsset: (assetId, at) => {
                const asset = (useProjectStore.getState().project?.binAssets ?? []).find(a => a.id === assetId);
                if (!asset) return { ok: false, error: `There is no Bin item ${assetId}.` };
                // The card takes the picture's shape — place it by that real height, not the 360 guess.
                const spot = spotOf(at, { w: PICTURE_CARD_W, h: pictureCardHeight(knownStillSize(asset)) });
                if ('error' in spot) return { ok: false, error: spot.error };
                // The SAME payload BinAssetCard puts on the drag (label + mediaKey); the picture is resolved from the mediaKey by the card itself, never a passing blob URL.
                const cardId = placeBinAssetCard({ assetId: asset.id, label: asset.label, imageUrl: null, mediaKey: asset.mediaKey }, spot);
                return { ok: true, cardId };
            },
            putBibleEntry: (kind, entityId, at) => {
                // ONE card per entry (shelf "Put on canvas" + AD putBibleOnCanvas): already there → that card, selected + shown.
                // (A shelf DRAG to a spot still places a second card on purpose — the user chose where.)
                const have = liveNodes().find(n => n.type === BIBLE_NODE_TYPE && (n.data as Record<string, unknown>)?.entityId === entityId);
                if (have) {
                    setNodes(prev => prev.map(n => (n.id === have.id ? { ...n, selected: true } : n.selected ? { ...n, selected: false } : n)));
                    getCanvasCardDoors()?.reveal?.(have.id);
                    return { ok: true, cardId: have.id, existing: true };
                }
                const spot = spotOf(at);
                if ('error' in spot) return { ok: false, error: spot.error };
                return { ok: true, cardId: placeBibleCard({ kind, entityId }, spot) };
            },
            putCoverageCard: (data, at) => {
                // ONE card per blocking scene (like putBibleEntry): already there → that card, selected + shown.
                const have = data.sceneId ? liveNodes().find(n => n.type === COVERAGE_NODE_TYPE && (n.data as Record<string, unknown>)?.sceneId === data.sceneId) : undefined;
                if (have) {
                    setNodes(prev => prev.map(n => (n.id === have.id ? { ...n, selected: true } : n.selected ? { ...n, selected: false } : n)));
                    getCanvasCardDoors()?.reveal?.(have.id);
                    return { ok: true, cardId: have.id, existing: true };
                }
                const spot = spotOf(at);
                if ('error' in spot) return { ok: false, error: spot.error };
                return { ok: true, cardId: placeCoverageCard(data, spot) };
            },
            putPrevisCard: (shotRowId, at) => {
                // ONE card per birth shot (like putCoverageCard): already there → that card, selected + shown.
                const have = liveNodes().find(n => n.type === PREVIS_NODE_TYPE && (n.data as Record<string, unknown>)?.shotRowId === shotRowId);
                if (have) {
                    setNodes(prev => prev.map(n => (n.id === have.id ? { ...n, selected: true } : n.selected ? { ...n, selected: false } : n)));
                    getCanvasCardDoors()?.reveal?.(have.id);
                    return { ok: true, cardId: have.id, existing: true };
                }
                const spot = spotOf(at);
                if ('error' in spot) return { ok: false, error: spot.error };
                return { ok: true, cardId: placePrevisCard({ shotRowId }, spot) };
            },
            openNewPicture: (at, refs) => setNewPictureAt({ ...(at ?? {}), ...(refs?.length ? { refs } : {}) }),
            reveal: (cardId) => {
                const check = () => {
                    const n = liveNodes().find(x => x.id === cardId);
                    const r = canvasRef.current?.getBoundingClientRect();
                    const rf = rfInstance.current;
                    if (!n || !r || !rf) return;
                    const tl = rf.screenToFlowPosition({ x: r.left, y: r.top }), br = rf.screenToFlowPosition({ x: r.right, y: r.bottom });
                    const w = (n.measured?.width ?? CARD_WIDTH) as number, h = (n.measured?.height ?? NEW_CARD_H) as number;
                    const inView = n.position.x >= tl.x && n.position.y >= tl.y && n.position.x + w <= br.x && n.position.y + Math.min(h, br.y - tl.y) <= br.y;
                    if (!inView) rf.setCenter(n.position.x + w / 2, n.position.y + Math.min(h, br.y - tl.y) / 2, { zoom: rf.getZoom(), duration: 300 });
                };
                // ponytail: three looks over ~1.6 s (the canvas's own settle: restore → tidy → fit); a later move is the user's.
                for (const ms of [0, 700, 1600]) setTimeout(check, ms);
            },
            read: (cardId) => {
                const n = liveNodes().find(x => x.id === cardId);
                return n ? { id: n.id, type: n.type, data: (n.data ?? {}) as Record<string, unknown> } : null;
            },
            // AD readCanvas: the canvas's OWN live nodes + cables (the same arrays React Flow draws).
            list: () => ({
                nodes: liveNodes().map(n => ({
                    id: n.id, type: n.type, position: n.position, data: (n.data ?? {}) as Record<string, unknown>,
                    width: (n.measured?.width ?? n.width) as number | undefined, height: (n.measured?.height ?? n.height) as number | undefined,
                })),
                edges: (rfInstance.current?.getEdges() ?? edgesRef.current).map(e => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })),
            }),
            addToolCardAt: (kind, at) => {
                const spot = spotOf(at);
                if ('error' in spot) return { ok: false, error: spot.error };
                const cardId = kind === 'merge' ? handleAddMerge(spot.x, spot.y)
                    : kind === 'matte' ? handleAddMatte(spot.x, spot.y)
                    : kind === 'grade' ? handleAddGrade(spot.x, spot.y)
                    : handleAddFinishing(kind, spot.x, spot.y);
                return { ok: true, cardId };
            },
            addDraftShot: (at) => {
                const spot = spotOf(at);
                if ('error' in spot) return { ok: false, error: spot.error };
                return { ok: true, cardId: addDraftShotAt(spot.x, spot.y) };
            },
            addToTimeline: addNodeToTimeline,
            // leftovers-ad 3: the SAME test the card menu greys "Add to timeline" with (hasMedia), for the AD's check before its ask.
            hasClipOrSound: (cardId) => nodeMedia((rfInstance.current?.getNodes() ?? nodesRef.current).find(n => n.id === cardId)?.data).has,
        });
        return () => registerCanvasCardDoors(null);
    }, [handleAddPrompt, handleAddSticky, handleAddEmotion, handleAddFx, handleAddTransition, handleAddReframe, handleAddGroup,
        buildOnTextChange, buildOnEmotionChange, buildOnFxChange, buildOnTransitionChange, buildOnCropChange, buildOnLabelChange,
        deleteNode, duplicateNode, handleGroupSelected, handleUngroup, placeBinAssetCard, placeBibleCard, placeCoverageCard, placePrevisCard,
        handleAddMerge, handleAddMatte, handleAddGrade, handleAddFinishing, addDraftShotAt, addNodeToTimeline]);

    /* AD-DOOR-3: the picture / clip tool cards — the AD calls the card's + menu pick (handleAddModifierFromCard,
       behind the SAME key gate the menu uses) and the tool card's own Run (buildOnModifierRun). */
    useEffect(() => {
        const liveNodes = () => (rfInstance.current?.getNodes() ?? nodesRef.current);
        registerPictureToolDoor({
            addToolCard: (cardId, toolKey) => {
                const card = liveNodes().find(n => n.id === cardId);
                if (!card) return { ok: false, error: `There is no card ${cardId} on the canvas.` };
                const tool = TOOL_BY_KEY[toolKey];
                if (!tool) return { ok: false, error: `"${toolKey}" is not a tool the cards offer.` };
                const holds = mediaCardType(card as { type?: string; data?: Record<string, unknown> });
                if (!holds) return { ok: false, error: `Card ${cardId} isn't a picture or clip card, so it has no ${tool.label}.` };
                if (!tool.cardTypes.includes(holds)) return { ok: false, error: `${tool.label} works on a ${tool.cardTypes.includes('still') ? 'picture' : 'clip'} card; card ${cardId} holds a ${holds === 'still' ? 'picture' : 'clip'}.` };
                const avail = getToolAvailability(tool, getProviderConfig());
                if (avail === 'soon') return { ok: false, error: `${tool.label} is not working yet.` };
                if (avail === 'needs-key') return { ok: false, error: `${tool.label} needs a key you haven't added yet (Settings → keys).` };
                const before = new Set(liveNodes().map(n => n.id));
                const id = addModifierRef.current?.(cardId, toolKey) as string | undefined;
                if (!id) return { ok: false, error: `The canvas didn't add a ${tool.label} card.` };
                return { ok: true, cardId: id, reused: before.has(id) };
            },
            run: (cardId, params) => buildOnModifierRun()(cardId, params),
            setParams: (cardId, params) => buildOnToolParamsChange()(cardId, params as Record<string, string | number>),
            read: (cardId) => {
                const n = liveNodes().find(x => x.id === cardId);
                return n ? { id: n.id, type: n.type, data: (n.data ?? {}) as Record<string, unknown> } : null;
            },
        });
        return () => registerPictureToolDoor(null);
    }, [buildOnModifierRun, buildOnToolParamsChange]);

    return (
        <div
            ref={canvasRef}
            className={`muybridge-rf-canvas ${isFullscreen ? 'muybridge-rf-canvas--fullscreen' : ''}`}
            data-aspect={props.selectedAspectRatio || '16:9'}
            onContextMenu={(e) => e.preventDefault()}
            /* Shift+drag on the canvas = React Flow marquee selection. The browser must NOT
               also start a native text selection that turns the rest of the app blue —
               but a card's own prompt/name field stays selectable. See muybridge-selection-guard.ts. */
            onPointerDownCapture={guardCanvasTextSelection}
            onMouseDownCapture={guardCanvasTextSelection}
        >
            <MemoryHud />
            {/* PROPERTIES for every card (owner GO 2026-11-14): the selected card's panel, drawn into the Properties bar. */}
            <CardPanelHost />
            <ToolDropContext.Provider value={toolDropCtx}>
            <CanvasHandlesContext.Provider value={handlesOfNodes}>
            <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange as OnNodesChange}
                onEdgesChange={handleEdgesChange as OnEdgesChange}
                onConnect={onConnect}
                onConnectStart={handleConnectStart}
                onConnectEnd={handleConnectEnd}
                isValidConnection={isValidConnection}
                onPaneClick={onPaneClick}
                onPaneContextMenu={onPaneContextMenu}
                onNodeContextMenu={onNodeContextMenu}
                onSelectionContextMenu={onSelectionContextMenu}
                onNodeClick={onNodeClick}
                // PROPERTIES (owner GO 2026-11-14): ONE selected card → the panel follows it (never opens by itself);
                // a double-click on ANY card opens Properties for it. CardPanel.tsx `panelFollow`.
                onSelectionChange={({ nodes: sel }) => panelFollow(sel)}
                onNodeDoubleClick={(_e, node) => panelFollow([node], true)}
                // '010' = a cable dot drawn outside a card: the Properties bar's copy of a card's own controls (CardPanel) —
                // inert there by design. Every other React Flow warning still reaches the console.
                onError={(code, message) => { if (code !== '010') console.warn(`[React Flow ${code}] ${message}`); }}
                onNodeMouseEnter={onNodeHoverIn}
                onNodeMouseLeave={onNodeHoverOut}
                onNodeDragStart={onNodeDragStart}
                onNodeDrag={onNodeDrag}
                onNodeDragStop={onNodeDragStop}
                onDrop={onPaneDrop}
                onDragOver={onPaneDragOver}
                onEdgeClick={(_event, edge) => {
                    /* ── t_942a0de1: A PLAIN CLICK CUTS THE CABLE. ──────────────────────────
                       Owner: "if I click the cable, that should cut the cable… Shift-click is
                       an extra step that makes no sense."

                       ⚠️ TRAP — do NOT fork the door. A plain click calls the SAME
                       `handleEdgesChange([{type:'remove', id}], …)` the Shift/Alt-click used to
                       (and that the AD's `disconnectNodes` reaches through
                       `handleEdgesChangeRef`), so a GOLD cable still ASKS "Take shot B off the
                       timeline?", a GREEN cable still un-links the shot, and every cut is ONE
                       Ctrl+Z. A private `setEdges(filter)` here would cut gold silently and leave
                       the shot linked — one action, two answers. Shift/Alt-click keep working:
                       they are the same click now.

                       (t_78a09fed) The answer is dropped for THIS door only (the click cannot
                       outlive the box); the gold box itself, the local edge drop and the ONE
                       timeline write are unchanged — the change is invisible to the gesture. */
                    handleEdgesChange([{ type: 'remove', id: edge.id }] as EdgeChange[], () => { /* nothing waits on this door */ });
                }}
                onEdgeContextMenu={(event, edge) => {
                    /* ── t_942a0de1: RIGHT-CLICK a VIDEO cable = "Which frame". ─────────────
                       The frame choice moved off double-click. A PICTURE (still) cable opens
                       NOTHING — it has no frames to choose. `isVideo` is exactly the rule this
                       door always used (a video source, or an import node whose media is a
                       video) and it is ALSO stamped onto the edge as `data.videoSource` by
                       `dressEdge`, so the always-visible label in SmoothBezierEdge reads the
                       same fact — one rule, two readers, they can never disagree. */
                    const MEDIA_HANDLES = new Set(['image-out', 'reframed-out', 'first-frame', 'mid-frame', 'last-frame', 'grab-out']);
                    if (!MEDIA_HANDLES.has(edge.sourceHandle ?? '')) return;
                    const src = nodesRef.current.find(n => n.id === edge.source);
                    const sd = (src?.data ?? {}) as Record<string, unknown>;
                    const ef = (sd.extractedFrames ?? {}) as { first?: string; mid?: string; last?: string };
                    const ms = sd.motionState as { videoUrl?: string } | undefined;
                    const isImport = src?.type === 'importNode';
                    const isVideo = !!ms?.videoUrl || (isImport && sd.mediaType === 'video');
                    if (!isVideo) return;   // a still cable has no frame to choose — opens nothing
                    /* ⚠️ TRAP — `event.preventDefault()` on its own is NOT enough. React Flow's
                       pane-level context menu already opened the canvas "Add node" menu at these
                       coordinates (it listens on the pane's capture phase, which runs BEFORE this
                       per-edge handler), so without closing it the user gets BOTH boxes on top of
                       each other. Order matters: close, then ask preventDefault, then open. */
                    setContextMenu(null);
                    event.preventDefault();
                    /* t_942a0de1 — tell the EDGE it carries a video, so SmoothBezierEdge draws the
                       always-visible frame label ("First frame"…) at the cable's middle. Only the
                       video path sets it (the still path returned above), and it is re-derived here
                       rather than persisted, so a cable that stops being a video loses its label. */
                    setEdges(prev => prev.map(e => (e.id === edge.id && !e.data?.videoSource)
                        ? dressEdge({ ...e, data: { ...e.data, videoSource: true } })
                        : e));
                    // The still defaults to whatever the source actually sends: a shot's
                    // approved image, or an import node's own imageUrl.
                    const still = (sd.approvedImageUrl as string | undefined)
                        || (isImport ? (sd.imageUrl as string | undefined) : undefined);
                    const bounds = canvasRef.current?.getBoundingClientRect();
                    setFrameMenu({
                        edgeId: edge.id,
                        x: bounds ? event.clientX - bounds.left : event.clientX,
                        y: bounds ? event.clientY - bounds.top : event.clientY,
                        frames: ef,
                        still,
                        grabbed: sd.grabbedFrame as string | undefined,
                        current: (edge.data?.frame as string) ?? 'first',
                        isVideo,
                    });
                }}
                onEdgeDoubleClick={(_event, _edge) => {
                    /* ── t_942a0de1: double-click opens NOTHING (owner). The frame choice is the
                       right-click's "Which frame" box; a still cable has no box at all. ── */
                }}
                nodeTypes={speedTypes}
                edgeTypes={edgeTypes}
                connectionLineType={ConnectionLineType.Bezier}
                connectionLineComponent={KindConnectionLine}
                snapToGrid
                snapGrid={SNAP_GRID}
                connectionRadius={40}
                fitView
                fitViewOptions={FIT_VIEW_OPTIONS}
                minZoom={MIN_CANVAS_ZOOM}
                maxZoom={2.5}
                edgesReconnectable
                deleteKeyCode={canvasHidden ? null : DELETE_KEY_CODE}
                multiSelectionKeyCode="Shift"
                // t_a86c69b4: open ON the board — restore the user's own saved camera when it
                // still shows cards, otherwise fit (the same door the Fit View button runs).
                // t_f8ddfbc4: the fit reads EVERY node's true bounds (`fitAllCards`), never
                // React Flow's rendered subset (this canvas runs `onlyRenderVisibleElements`, so
                // `instance.fitView()` can only widen what is already rendered). The 120 ms wait
                // lets React Flow measure the cards first.
                onInit={(instance) => {
                    rfInstance.current = instance;
                    window.setTimeout(() => applyOpenView(canvasViewportRef.current, 400), 120);
                }}
                // t_a86c69b4: the user's camera is theirs — record it (a ref, not state: this fires
                // on every pan/zoom frame) and never re-fit after they have moved. The debounced
                // autosave persists it to the project store.
                onMoveEnd={(_event, vp) => {
                    userMovedRef.current = true;
                    canvasViewportRef.current = vp;
                    setViewportTick(t => t + 1);
                }}
                onlyRenderVisibleElements  // #55: skip rendering off-screen nodes
                proOptions={PRO_OPTIONS}
            >
                <Background
                    variant={BackgroundVariant.Dots}
                    gap={40}
                    size={1}
                    color="rgba(255,255,255,0.04)"
                />
                {/* Minimap removed 2026-10-17: the timeline is the map now. */}
{/* Canvas zoom (+ − fit) lives in the bottom bar now (2026-10-17), next to the view switch. */}
            </ReactFlow>
            </CanvasHandlesContext.Provider>
            </ToolDropContext.Provider>

            {/* ═══ #64: FLOATING TOP CHROME (inside canvas, not page rows) ═══ */}
            {/* View toggle moved to MuybridgePanel (persists across both views) */}

            {/* Top-right render bar — the SAME controls as the Storyboard top bar
                (RenderSettings.tsx: Model · Resolution · Aspect · Look), 2026-10-16. */}
            <div className="muybridge-float-tr">
                {/* Film (Resolution · Aspect · Look) lives in the top bar next to Layout now (2026-10-17). */}
                {/* ComfyUI settings — moved here from the old Tools drawer, next to the model */}
                {props.isComfyProvider && (
                    <ComfySettingsPopover
                        quality={props.comfyQuality || 'draft'}
                        fidelity={props.comfyFidelity ?? 0}
                        steps={props.comfySteps ?? 15}
                        seed={props.comfySeed}
                        loraStrength={props.comfyLoraStrength ?? 0.5}
                        onQualityChange={props.onComfyQualityChange!}
                        onFidelityChange={props.onComfyFidelityChange!}
                        onStepsChange={props.onComfyStepsChange!}
                        onSeedChange={props.onComfySeedChange!}
                        onLoraStrengthChange={props.onComfyLoraStrengthChange!}
                        upscale={props.comfyUpscale ?? 0}
                        onUpscaleChange={props.onComfyUpscaleChange!}
                        fp8={props.comfyFp8 ?? false}
                        onFp8Change={props.onComfyFp8Change!}
                    />
                )}
                {/* Model + Chain shots boxes removed 2026-10-17 (the owner: "we don't need that"): each shot card
                    carries its own model (Properties panel) and chains by a wire. The canvas zoom sits in
                    this corner instead, so it reads as part of the canvas. */}
                {/* t_4b69e2f7 — no props: the toolbar is presentational again (the scissors button
                    and its `cutSelectedCables` enable state are gone). */}
                <CanvasCornerControls />
            </div>

            {/* Tools drawer removed 2026-10-16 (the owner: "an extra thing"). Everything it held now
                lives in the editor's top menus: File → Import Picture as Shot… / Save Canvas Layout…,
                View → Full Screen Canvas, Help → Muybridge Canvas Shortcuts. They reach this canvas
                through the 'muybridge:menu' window event below. */}



            {/* Hidden import input */}
            <input
                ref={importFileRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file || !file.type.startsWith('image/')) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                        const dataUrl = reader.result as string;
                        if (onImportShot) {
                            onImportShot(dataUrl, file.name.replace(/\.[^.]+$/, ''));
                        }
                    };
                    reader.readAsDataURL(file);
                    e.target.value = '';
                }}
            />

            {/* ── New picture: the Image tool EMPTY on Generate; lands via landNewPicture ── */}
            {newPictureAt && <NewPictureTool at={typeof newPictureAt.x === 'number' && typeof newPictureAt.y === 'number' ? { x: newPictureAt.x, y: newPictureAt.y } : undefined}
                refs={newPictureAt.refs} prompt={newPictureAt.prompt} mentions={newPictureAt.mentions} onClose={() => setNewPictureAt(null)} />}

            {/* ── Context menu ── */}
            {contextMenu && (
                <GraphContextMenu
                    menu={contextMenu}
                    onAddOutput={handleAddOutput}
                    onAddShot={addDraftShotAt}
                    onNewPicture={(fx: number, fy: number) => setNewPictureAt({ x: fx, y: fy })}
                    onNewBibleCard={(kind: BibleCardKind, fx: number, fy: number) => placeBibleCard({ kind, entityId: null }, { x: fx, y: fy })}
                    onNewCoverageCard={(fx: number, fy: number) => placeCoverageCard({ sceneId: null, locationId: null }, { x: fx, y: fy })}
                    onAddPrompt={handleAddPrompt}
                    onAddMerge={handleAddMerge}
                    onAddMatte={handleAddMatte}
                    onAddFinishing={handleAddFinishing}
                    onAddGrade={handleAddGrade}
                    onAddEmotion={handleAddEmotion}
                    onAddSticky={handleAddSticky}
                    onAddFx={handleAddFx}
                    onAddTransition={handleAddTransition}
                    onAddReframe={handleAddReframe}
                    onDeleteNode={deleteNode}
                    onDuplicateNode={duplicateNode}
                    onResetNode={resetNode}
                    onAddToTimeline={addNodeToTimelineFromMenu}
                    onGroupSelected={handleGroupSelected}
                    onUngroup={handleUngroup}
                    onExportFrame={handleExportFrame}
                    onExportAudio={handleExportAudio}
                    onSendToTimeline={handleSendToTimeline}
                    segHasSound={!!contextMenu.nodeId && isSoundLinkedNode(contextMenu.nodeId, useSegments.getState().segments)}
                    selectedCount={contextMenu.selectedIds?.length ?? 0}
                    onClose={() => setContextMenu(null)}
                />
            )}

            {/* Wire frame-picker — opens on double-clicking an image wire */}
            {frameMenu && (
                <div
                    className="muybridge-wire-frame-menu"
                    style={{ left: frameMenu.x, top: frameMenu.y }}
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    {/* t_942a0de1 — the still-image branch is GONE: a picture cable opens nothing,
                        so this box only ever exists for a video. */}
                    <div className="muybridge-wire-frame-menu__title">Which frame</div>
                    {[
                        { key: 'first', label: 'First frame', thumb: frameMenu.frames.first || frameMenu.still },
                        { key: 'mid', label: 'Mid frame', thumb: frameMenu.frames.mid },
                        { key: 'last', label: 'Last frame', thumb: frameMenu.frames.last },
                        { key: 'custom', label: 'Custom frame', thumb: frameMenu.grabbed },
                    ].map(o => (
                        <button
                            key={o.key}
                            className={`muybridge-wire-frame-menu__item${o.key === frameMenu.current ? ' is-active' : ''}`}
                            onClick={() => {
                                if (o.key === 'custom') {
                                    // Step 5: Open grab-scrubber overlay for custom frame
                                    const edge = edgesRef.current.find(e => e.id === frameMenu.edgeId);
                                    if (edge) {
                                        const src = nodesRef.current.find(n => n.id === edge.source);
                                        const sd = (src?.data ?? {}) as Record<string, unknown>;
                                        const ms = sd.motionState as { videoUrl?: string } | undefined;
                                        const videoUrl = ms?.videoUrl;
                                        if (videoUrl) {
                                            setCustomPicker({ edgeId: frameMenu.edgeId, sourceNodeId: edge.source, videoUrl });
                                        } else {
                                            // No video — just set custom with existing grabbed frame
                                            setEdges(prev => prev.map(e => {
                                                if (e.id !== frameMenu.edgeId) return e;
                                                return dressEdge({ ...e, data: { ...e.data, frame: 'custom' } });
                                            }));
                                        }
                                    }
                                    setFrameMenu(null);
                                    return;
                                }
                                setEdges(prev => prev.map(e => {
                                    if (e.id !== frameMenu.edgeId) return e;
                                    const updated = { ...e, data: { ...e.data, frame: o.key } };
                                    return dressEdge(updated);
                                }));
                                setFrameMenu(null);
                            }}
                        >
                            <span className="muybridge-wire-frame-menu__thumb">{o.thumb ? <img src={o.thumb} alt="" /> : null}</span>
                            <span className="muybridge-wire-frame-menu__label">{o.label}</span>
                        </button>
                    ))}
                </div>
            )}

            {/* Step 5: Custom frame picker overlay — grab-scrubber for exact frame */}
            {customPicker && (
                <CustomFramePickerOverlay
                    videoUrl={customPicker.videoUrl}
                    onConfirm={(frameDataUrl) => {
                        // Store grabbed frame on source node
                        setNodes(prev => prev.map(n =>
                            n.id === customPicker.sourceNodeId
                                ? { ...n, data: { ...n.data, grabbedFrame: frameDataUrl } }
                                : n
                        ));
                        // Set edge.data.frame = 'custom' and re-dress
                        setEdges(prev => prev.map(e => {
                            if (e.id !== customPicker.edgeId) return e;
                            return dressEdge({ ...e, data: { ...e.data, frame: 'custom' } });
                        }));
                        setCustomPicker(null);
                    }}
                    onCancel={() => setCustomPicker(null)}
                />
            )}


            {/* ── Keyboard Shortcuts Overlay ── */}
            {showShortcuts && (
                <div className="muybridge-shortcuts-overlay" onClick={() => setShowShortcuts(false)}>
                    <div className="muybridge-shortcuts-panel" onClick={(e) => e.stopPropagation()}>
                        <div className="muybridge-shortcuts-title">⌨️ Keyboard Shortcuts</div>
                        <div className="muybridge-shortcuts-grid">
                            <div className="muybridge-shortcuts-group">
                                <div className="muybridge-shortcuts-cat">Navigation</div>
                                <div className="muybridge-shortcut"><kbd>Scroll</kbd> Zoom in/out</div>
                                <div className="muybridge-shortcut"><kbd>Click + Drag</kbd> Pan canvas</div>
                                <div className="muybridge-shortcut"><kbd>Ctrl+F</kbd> Search nodes</div>
                                <div className="muybridge-shortcut"><kbd>?</kbd> Toggle this panel</div>
                            </div>
                            <div className="muybridge-shortcuts-group">
                                <div className="muybridge-shortcuts-cat">Editing</div>
                                <div className="muybridge-shortcut"><kbd>Ctrl+Z</kbd> Undo</div>
                                <div className="muybridge-shortcut"><kbd>Ctrl+Y</kbd> Redo</div>
                                <div className="muybridge-shortcut"><kbd>Ctrl+C</kbd> Copy node(s)</div>
                                <div className="muybridge-shortcut"><kbd>Ctrl+V</kbd> Paste node(s)</div>
                                <div className="muybridge-shortcut"><kbd>Delete</kbd> Remove selected</div>
                                <div className="muybridge-shortcut"><kbd>Click a cable</kbd> Cut it (Ctrl+Z puts it back)</div>
                            </div>
                            <div className="muybridge-shortcuts-group">
                                <div className="muybridge-shortcuts-cat">Nodes</div>
                                <div className="muybridge-shortcut"><kbd>Right-click</kbd> Add nodes</div>
                                <div className="muybridge-shortcut"><kbd>Shift+Click</kbd> Multi-select</div>
                                <div className="muybridge-shortcut"><kbd>Esc</kbd> Close overlays</div>
                            </div>
                        </div>
                        <button className="muybridge-shortcuts-close" onClick={() => setShowShortcuts(false)}>Close</button>
                    </div>
                </div>
            )}

            {/* ── Node Search Overlay ── */}
            {showSearch && (
                <div className="muybridge-search-bar">
                    <span className="muybridge-search-icon">🔍</span>
                    <input
                        className="muybridge-search-input"
                        value={searchQuery}
                        onChange={(e) => {
                            const q = e.target.value;
                            setSearchQuery(q);
                            if (q.trim()) {
                                // Pan to first matching shot
                                const match = nodes.find(n =>
                                    n.id.startsWith('shot-') &&
                                    ((n.data as Record<string, unknown>)?.shotLabel as string || '').toLowerCase().includes(q.toLowerCase())
                                );
                                if (match) {
                                    rfInstance.current?.setCenter(match.position.x + NODE_WIDTH / 2, match.position.y + 180, { zoom: 0.9, duration: 300 });
                                }
                            }
                        }}
                        placeholder="Search shots by name..."
                        autoFocus
                    />
                    <span className="muybridge-search-hint">
                        {searchQuery.trim()
                            ? `${nodes.filter(n => n.id.startsWith('shot-') && ((n.data as Record<string, unknown>)?.shotLabel as string || '').toLowerCase().includes(searchQuery.toLowerCase())).length} found`
                            : 'Esc to close'
                        }
                    </span>
                </div>
            )}

        </div>
    );
}

/* ─── Public export ─── */
export default function MuybridgeNodeGraph(props: MuybridgeNodeGraphProps) {
    return (
        <ReactFlowProvider>
            <MuybridgeGraph {...props} />
        </ReactFlowProvider>
    );
}
