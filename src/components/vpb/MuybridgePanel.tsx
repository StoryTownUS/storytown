'use client';

import { startJob, reportJob, finishJob, failJob } from '@/stores/job-status-store';
import { sizeKey } from '@/lib/job-status/job-status';
import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import type { MuybridgeState, TransitionState } from '@/lib/imageTypes';
import { DEFAULT_MUYBRIDGE_STATE, DEFAULT_TRANSITION_STATE } from '@/lib/imageTypes';
import type { ShotDisplayInput } from '@/lib/shot-display';
import { getShotNumber } from '@/lib/shot-display';
import { buildShotLabelMap } from '@/lib/shot-label';
import type { StoryScene } from '@/lib/types';
import { getProviderConfig, saveProviderConfig, comfyMachineFor } from '@/lib/providerStore';
import { runWorkflow, comfyUrl, BLANK_LORA, fetchResult } from '@/lib/ai/comfyui-client';
import { loadTakeAsDataUri as ltxLoadTakeAsDataUri, probeMedia } from './ltx/clip-ai';
import { reattachToJob } from '@/lib/ai/comfyui-run';
import type { WorkflowOutput } from '@/lib/ai/comfyui-loader';
// Slice 7.7: wizard-store import removed (was unused)
import { useProjectStore } from '@/stores/project-store';
import { useOutputTarget } from '@/stores/output-target-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { putMediaToBin } from '@/lib/bin-media';
import { MediaKey } from '@/lib/schema';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { resolveTransitionLabel, buildTransitionIdentity, getNextTakeLetter } from '@/lib/transition-naming';
import { buildHierarchicalPrompt, extractLastFrame, CONTINUITY_HINT } from '@/engine/muybridge-utils';
/* StoryTown's own yes/no box — see src/components/ui/confirm-host.tsx. NEVER window.confirm. */
import { askConfirm } from '@/components/ui/confirm-host';
import MuybridgeFocusOverlay from './MuybridgeFocusOverlay';
import MuybridgeNodeGraph from './MuybridgeNodeGraph';
import { applySequenceOrder, applyTimelineRequest, type TimelineOrderRequest,
    /* t_fe4e1d17 — the Storyboard stops at the Storyboard. */
    mergeStoryboardShots, persistShotOrder, readSavedShotOrder, SHOTROW_ID_PREFIX,
} from './muybridge-wiring';
import { registerTimelineOrderSetter, registerPlayOrderReader } from './ltx/muybridge-handle';

import { recordUsageFromResponse } from '@/lib/fetchAI';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { videoCell, videoCellLine, ranAnotherCell } from './ltx/video-cell';
import { BRIDGE_PROVIDER_ALIASES, bestRow } from './ltx/segment-provider-pick';
import { rankModels, type Job } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { userKeySet } from '@/lib/capability-keys';
const NO_ROWS: never[] = [];

/** VIDEO-GRID: this panel's provider pick (a /api/capabilities provider id, not an engine) → the engine videoCell
 *  is asked for: that provider's best available grid row for this job (named on the card line before the run).
 *  No such row → the provider's name, so videoCell refuses LOUDLY listing what the keys can run. No pick → best available. */
function providerWant(providerId: string | undefined, name: string | undefined, job: Job, seconds: number): string | undefined {
    if (!providerId) return undefined;
    const mine = rankModels(CAPABILITY_MAP, job, userKeySet(), seconds)
        .filter(r => r.model.manifestId === providerId || BRIDGE_PROVIDER_ALIASES[r.model.manifestId] === providerId);
    const top = bestRow(mine) ?? mine[0];
    return top ? `${top.model.manifestId}|${top.model.modelId}` : (name || providerId);
}
const NO_SCENES: never[] = [];

// #55: Debug flag — gate verbose logging. Enable via: localStorage.setItem('DEBUG_MUYBRIDGE', '1')
const DEBUG_MUYBRIDGE = typeof window !== 'undefined' && localStorage.getItem('DEBUG_MUYBRIDGE') === '1';

// ─── Types ───

interface ApprovedShot {
    shotIndex: number;
    shotLabel: string;
    approvedImageUrl: string;
    /** Original public CDN URL (e.g. fal.media) — for providers that need a publicly-accessible URL */
    cdnUrl?: string;
    versionLetter: string;
    /** Stable id of the canonical ShotRow — enables identity-based persist */
    shotRowId?: string;
}

interface VideoProviderInfo {
    id: string;
    name: string;
    desc: string;
    capabilities: string[];
    available: boolean;
    resolutions?: string[];  // M3.3: supported output resolutions
    durations?: number[];    // #65: provider-specific clip durations in seconds
}

interface MuybridgePanelProps {
    approvedShots: ApprovedShot[];
    cssAspect: string;
    platform?: string;
    shots?: ShotDisplayInput[];
    scenes?: StoryScene[];
    onScenesChange?: (scenes: StoryScene[]) => void;
    onToast?: (msg: string, type: 'success' | 'info' | 'warning' | 'error') => void;
    /** Edit-first (#95): true when the editor's own timeline has at least one clip on
     *  any track — the horse screen only shows when BOTH this is false AND there are
     *  no storyboard pictures (approvedShots is empty). */
    timelineHasClips?: boolean;
    /** Count of storyboard shots that currently have an image (for the horse screen's
     *  "N/M shots have images" line). Falls back to approvedShots.length when omitted. */
    shotsWithImages?: number;
    /** Total storyboard shot count — only shown when the project actually has shots. */
    totalShots?: number;
}

/* ── WO-VIDEO-RECONNECT B: browser-driven ComfyUI renders survive a backgrounded
   tab or a reload. A local LTX render blocks in the runner's poll loop; if the tab
   is throttled the poll stalls and completion is never seen. We persist the box's
   prompt_id the instant the job is accepted, then on mount/refocus re-attach to
   /history/{prompt_id} and recover the finished clip — identical to a live one. */
type PendingRender = {
    promptId: string;
    comfyUrl: string;
    outputNodeId: string;
    workflowId: string;
    // Enough context to re-run the persist+register path without the graph callback:
    transitionContext?: TransitionContextLite;
    resolution: string;
    durationSec: number;
    startedAt: number;
};
const PENDING_RENDER_PREFIX = 'pendingRender';
const pendingRenderKey = (projectId: string, outputNodeId: string) =>
    `${PENDING_RENDER_PREFIX}:${projectId}:${outputNodeId}`;
function savePendingRender(projectId: string, p: PendingRender) {
    try { localStorage.setItem(pendingRenderKey(projectId, p.outputNodeId), JSON.stringify(p)); } catch { /* storage full/blocked — recovery is best-effort */ }
}
function clearPendingRender(projectId: string, outputNodeId: string) {
    try { localStorage.removeItem(pendingRenderKey(projectId, outputNodeId)); } catch { /* ignore */ }
}
function listPendingRenders(projectId: string): PendingRender[] {
    const out: PendingRender[] = [];
    try {
        const prefix = `${PENDING_RENDER_PREFIX}:${projectId}:`;
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix)) {
                try { out.push(JSON.parse(localStorage.getItem(k)!)); } catch { /* skip corrupt entry */ }
            }
        }
    } catch { /* storage blocked */ }
    return out;
}

/* Serializable slice of the graph's transitionContext — the parts recovery needs to
   name and register the clip. The live callbacks (onStatus) can't survive a reload,
   so recovery rebuilds the clip from this alone and the card hydrates from the store. */
type TransitionContextLite = {
    fromShotRowId?: string;
    toShotRowId?: string;
    containerSerial?: string;
    fromLabelAtGen?: string;
    toLabelAtGen?: string;
};

/* Story Town: LTX needs both dimensions divisible by 32. Map the project's resolution
   target to a frame and snap. The handoff-verified 16:9 frames are used verbatim; other
   aspects are computed from the same short edge. 4K is allowed, not forced — it needs a
   24GB card (see the LOCAL badge copy), so the picker, not this function, gates it. */
/** A finished take (durable key, or this session's URL) as a data: URI the GPU upload accepts.
 *  Now shared via clip-ai.ts's loadTakeAsDataUri (also used by "Make it 4K" in use-segment-runner) —
 *  this local alias just keeps the call sites below unchanged. */
const loadTakeAsDataUri = ltxLoadTakeAsDataUri;

function comfyVideoDims(target: string, aspect: string): { width: number; height: number } {
    const snap = (n: number) => Math.max(256, Math.round(n / 32) * 32);
    const base = target === '4k' ? { w: 3840, h: 2144 }
        : target === '1080p' ? { w: 1920, h: 1088 }
        : { w: 1280, h: 704 }; // 720p floor
    if (!aspect || aspect === '16:9') return { width: base.w, height: base.h };
    const [aw, ah] = aspect.split(':').map(Number);
    const ratio = (aw > 0 && ah > 0) ? aw / ah : 16 / 9;
    return ratio >= 1
        ? { width: snap(base.h * ratio), height: snap(base.h) }
        : { width: snap(base.h), height: snap(base.h / ratio) };
}

export default function MuybridgePanel({
    approvedShots, cssAspect, platform, shots, scenes, onScenesChange, onToast,
    timelineHasClips, shotsWithImages, totalShots,
}: MuybridgePanelProps) {
    // Global creative context from wizard store
    const storyWorld = useProjectStore(s => s.project?.storyWorld ?? '');

    // Project store — for persisting audio to ShotRow.media (the bridge)
    // NOTE: Do NOT subscribe to `s.project` here — _mutate creates a new project
    // reference on every call, causing MuybridgePanel to re-render on every store
    // mutation. All project reads happen inside async callbacks, so we use
    // useProjectStore.getState().project at call-time instead.
    const updateShotRow = useProjectStore(s => s.updateShotRow);

    // Canonical shot label map — single source of truth for shot codes (1A, 2C, etc.)
    // TRAP: `?? []` in a store selector makes a NEW array every read → React loops forever ("getSnapshot should be cached").
    const projectShotRows = useProjectStore(s => s.project?.shotRows ?? NO_ROWS);
    const projectScenes = useProjectStore(s => s.project?.scenes ?? NO_SCENES);
    const labelMap = useMemo(() => buildShotLabelMap(projectShotRows, projectScenes), [projectShotRows, projectScenes]);

    // Frame anchor state
    const [useFrameAnchor, setUseFrameAnchor] = useState(true);
    const [chainBreaks, setChainBreaks] = useState<Set<number>>(new Set());
    const lastFrameCache = useRef<Record<number, string>>({}); // shotIndex → last frame base64


    // Scene Audio drawer collapsed state (#63 full-bleed law)

    // NOTE (Premiere-parity): no 'T' key binding here. The retired "press T" floating
    // chat (FloatingChatBar) was deleted — the 1st AD is opened from its own button.
    // Do NOT re-add a canvas T handler; T must stay inert per Adobe Premiere Pro.

    // Review sequence state (Rough Cut → Fine Cut)

    // Zoom — same as storyboard (0=XS … 4=XL)

    // Ordered list for drag-to-reorder (local copy of approved shots)
    const [orderedShots, setOrderedShots] = useState<ApprovedShot[]>(() => approvedShots);

    /* ── THE STORYBOARD STOPS AT THE STORYBOARD (t_fe4e1d17) ──
       Owner: "that sequence needs to stop at the story board and not carry into
       the muybridge — that way the muybridge is free to rearrange the cards."

       The Muybridge's ORDER is the gold cable (clips on a timeline) and it is
       the Muybridge's own — saved in the project, restored on load. The
       Storyboard may only ADD a new shot (appended at the END, OFF the timeline:
       a new shot has no clip, so it draws no gold until one lands) or REMOVE a
       deleted one, both matched by `shotRowId`. It may NEVER reorder, and the
       picture / label are patched BY IDENTITY, never by array position
       (`approvedShots[i]` was the old bug — a Storyboard reorder re-labelled the
       wrong cards).

       The one merge rule lives in `mergeStoryboardShots` so the canvas, the
       panel and the tests cannot disagree about it. */
    const restoredOrderRef = useRef(false);
    useEffect(() => {
        setOrderedShots(prev => {
            let next = mergeStoryboardShots(prev, approvedShots);

            if (!restoredOrderRef.current) {
                restoredOrderRef.current = true;
                // FIRST OPEN: restore the Muybridge's OWN saved order when the project has one.
                // Only when it has none do we SEED ONCE from the Storyboard — after that, never.
                const saved = useProjectStore.getState().project?.canvasWiring?.shotOrder ?? null;
                const rowToRuntime = new Map<string, string>();
                for (const s of approvedShots) {
                    if (s.shotRowId) rowToRuntime.set(`${SHOTROW_ID_PREFIX}${s.shotRowId}`, `shot-${s.shotIndex}`);
                }
                // Saved ids may be identity ids; translate, then order the live entries by them.
                const savedRuntime = saved
                    ? saved.map(id => rowToRuntime.get(id) ?? id)
                    : null;
                if (next.length > 0) {
                    const liveIds = next.map(s => `shot-${s.shotIndex}`);
                    const ordered = readSavedShotOrder(savedRuntime, liveIds);
                    if (ordered) {
                        const byRuntime = new Map(next.map(s => [`shot-${s.shotIndex}`, s]));
                        const restored = ordered.map(id => byRuntime.get(id)).filter((s): s is ApprovedShot => !!s);
                        if (restored.length === next.length) {
                            DEBUG_MUYBRIDGE && console.log('[Muybridge] t_fe4e1d17: restored the Muybridge’s OWN saved order');
                            next = restored;
                        }
                    } else {
                        DEBUG_MUYBRIDGE && console.log('[Muybridge] t_fe4e1d17: first open — seeding ONCE from the Storyboard');
                    }
                }
            }

            return next;
        });
    }, [approvedShots]);

    /* ── SAVE the Muybridge's own order whenever it changes (t_fe4e1d17) ──
       The order is the timeline; the gold cables are just its picture. Persisted
       in the PROJECT STORE (#67 rule — never localStorage), merged into the
       existing `canvasWiring` so the canvas's autosave never loses the order and
       vice versa. */
    useEffect(() => {
        if (orderedShots.length === 0) return;
        const store = useProjectStore.getState();
        const proj = store.project;
        if (!proj) return;
        const shotOrder = persistShotOrder(orderedShots);
        const current = proj.canvasWiring?.shotOrder;
        if (current && current.length === shotOrder.length && current.every((id, i) => id === shotOrder[i])) return;
        const base = proj.canvasWiring ?? { version: 2 as const, positions: {}, extras: [], edges: [] };
        store.updateCanvasWiring({ ...base, version: 2, shotOrder });
    }, [orderedShots]);


    // Focus overlay — which shot is currently opened in lightbox
    const [focusedShotIndex, setFocusedShotIndex] = useState<number | null>(null);

    const handleFocusShot = useCallback((idx: number) => {
        setFocusedShotIndex(idx);
    }, []);


    // Camera Transfer mode — copy motion settings from one shot to others
    const [transferSourceIndex, setTransferSourceIndex] = useState<number | null>(null);

    // ─── Dynamic Video Provider Selector (Phase 1) ───
    const [videoProviders, setVideoProviders] = useState<VideoProviderInfo[]>([]);
    // False until the first /api/capabilities response settles (resolve OR fallback).
    // Threaded to Output nodes so their dropdown can distinguish "still loading" from
    // "loaded but genuinely empty (no keys)" instead of flashing "No providers available".
    const [videoProvidersLoaded, setVideoProvidersLoaded] = useState(false);
    // Persisted across navigation (localStorage-backed provider config).
    const [selectedVideoProvider, setSelectedVideoProvider] = useState<string>(
        () => getProviderConfig().videoProvider || 'google-omni',
    );
    /** Set + persist. Used by the UI picker AND by the availability reset below, so a
     *  saved-but-unavailable provider is corrected on disk too, not just in memory. */
    const selectVideoProvider = useCallback((id: string) => {
        setSelectedVideoProvider(id);
        try { saveProviderConfig({ ...getProviderConfig(), videoProvider: id }); } catch { /* storage unavailable */ }
    }, []);
    // M3.3 → resolution floor: the output target is now the durable, app-wide single
    // source of the floor (read by the editor + Bin badges), not local component state.
    const selectedResolution = useOutputTarget(s => s.target);
    const setSelectedResolution = useOutputTarget(s => s.setTarget);
    // A1: Aspect ratio — shared with the Storyboard via useOutputAspect (one source of
    // truth, so the format stays in sync across surfaces and persists). Falls back to the
    // platform default until the user picks.
    const aspectOverride = useOutputAspect(s => s.aspect);
    const setSelectedAspectRatio = useOutputAspect(s => s.setAspect);
    const selectedAspectRatio = aspectOverride || (platform === 'vertical' ? '9:16' : '16:9');
    const [showModelDropdown, setShowModelDropdown] = useState(false);
    const modelDropdownRef = useRef<HTMLDivElement>(null);

    // ComfyUI-specific generation settings (only shown for local providers)
    const [comfyQuality, setComfyQuality] = useState<'draft' | 'final'>('draft');
    const [comfyFidelity, setComfyFidelity] = useState(0);       // 0 = pixel-perfect
    const [comfySteps, setComfySteps] = useState(15);
    const [comfySeed, setComfySeed] = useState<number | undefined>(undefined);
    const [comfyLoraStrength, setComfyLoraStrength] = useState(0.5);
    const [comfyUpscale, setComfyUpscale] = useState(0); // 0 = off, 1.5 / 2 / 4 = scale factor
    const [comfyFp8, setComfyFp8] = useState(false);
    const isComfyProvider = selectedVideoProvider === 'comfyui-ltx' || selectedVideoProvider === 'comfyui';

    // Fetch available providers from capabilities API (POST with user keys for BYOK).
    // Re-fetches on mount AND whenever keys change. Triggers:
    //   1. Window focus (returning from another tab/app)
    //   2. localStorage 'storage' event (another tab saves keys)
    //   3. Custom event 'provider-keys-changed' (Settings panel in same tab)
    // THROTTLED: max once per 30s to prevent OOM from focus-event spam in dev.
    const [capRefreshTick, setCapRefreshTick] = useState(0);
    const lastCapFetch = useRef<number>(0);
    useEffect(() => {
        const bump = () => {
            const now = Date.now();
            if (now - lastCapFetch.current < 30_000) return; // throttle: 30s
            lastCapFetch.current = now;
            setCapRefreshTick(t => t + 1);
        };
        window.addEventListener('focus', bump);
        window.addEventListener('storage', bump);
        window.addEventListener('provider-keys-changed', bump);
        return () => {
            window.removeEventListener('focus', bump);
            window.removeEventListener('storage', bump);
            window.removeEventListener('provider-keys-changed', bump);
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        (async () => {
        const authHeaders = await getAuthHeaders();
        fetch('/api/capabilities', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
                providerKeys: getProviderConfig(),
            }),
        })
            .then(r => r.json())
            .then(data => {
                if (cancelled) return;
                const providers: VideoProviderInfo[] = data.videoProviders || [];
                setVideoProviders(providers);
                setVideoProvidersLoaded(true);
                // If current selection isn't available, reset to first available
                const available = providers.filter(p => p.available);
                if (available.length > 0 && !available.find(p => p.id === selectedVideoProvider)) {
                    selectVideoProvider(available[0].id);
                }
            })
            .catch(() => {
                if (cancelled) return;
                // Fallback — hardcoded defaults if capabilities endpoint fails
                setVideoProviders([
                    { id: 'google-omni', name: 'Gemini Omni Flash', desc: 'Google — cinematic, native audio', capabilities: ['text-to-video', 'image-to-video'], available: true },
                    { id: 'ltx-direct', name: 'LTX Video (direct)', desc: 'api.ltx.video', capabilities: ['text-to-video', 'image-to-video'], available: true },
                    { id: 'ltx-video', name: 'LTX Video 2.1', desc: 'fal.ai', capabilities: ['text-to-video', 'image-to-video'], available: true },
                ]);
                setVideoProvidersLoaded(true);
            });
        })();
        return () => { cancelled = true; };
    }, [capRefreshTick]); // eslint-disable-line react-hooks/exhaustive-deps

    // Close model dropdown on outside click
    useEffect(() => {
        if (!showModelDropdown) return;
        const handler = (e: MouseEvent) => {
            if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target as Node)) {
                setShowModelDropdown(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [showModelDropdown]);

    const availableProviders = videoProviders.filter(p => p.available);
    const currentModel = videoProviders.find(m => m.id === selectedVideoProvider) || availableProviders[0];
    // #65: Provider-specific durations — drives the duration slider in MuybridgeCard
    const currentDurations = currentModel?.durations ?? [5];

    // ─── Performance Transfer State (Phase 6) ───
    const [performanceVideos, setPerformanceVideos] = useState<Record<number, string>>({});
    const [generatingPerfTransfer, setGeneratingPerfTransfer] = useState<Record<number, boolean>>({});

    // Per-shot motion states — pre-populate from storyboard grammarLock
    const [motionStates, setMotionStates] = useState<MuybridgeState[]>(() =>
        approvedShots.map((s) => {
            const shotDef = shots?.find(sh => getShotNumber(sh) === s.shotIndex + 1);
            const movement = shotDef?.grammarLock?.movement;
            // Map grammarLock movement → CameraMotionType
            const MOVEMENT_MAP: Record<string, MuybridgeState['cameraMotion']> = {
                'static': 'static',
                'push-in': 'dolly-in',
                'pull-back': 'dolly-out',
                'pan-feel': 'pan-right',
                'tracking': 'tracking',
                'crane-up': 'crane-up',
                'handheld': 'static',        // handheld is a noise style, not a direction
                'drift': 'pan-right',
            };
            const cameraMotion = movement ? (MOVEMENT_MAP[movement] || 'static') : 'static';
            return { ...DEFAULT_MUYBRIDGE_STATE, shotIndex: s.shotIndex, cameraMotion };
        })
    );

    /* ── Sync motionStates AND transitionStates when orderedShots changes (single batch) ── */
    useEffect(() => {
        // --- Motion states ---
        setMotionStates(prev => {
            const existingIds = new Set(prev.map(s => s.shotIndex));
            const newShots = orderedShots.filter(s => !existingIds.has(s.shotIndex));
            if (newShots.length === 0) {
                const currentIds = new Set(orderedShots.map(s => s.shotIndex));
                const pruned = prev.filter(s => currentIds.has(s.shotIndex));
                return pruned.length === prev.length ? prev : pruned;
            }
            const additions = newShots.map(s => {
                const shotDef = shots?.find(sh => getShotNumber(sh) === s.shotIndex + 1);
                const movement = shotDef?.grammarLock?.movement;
                const MOVEMENT_MAP: Record<string, MuybridgeState['cameraMotion']> = {
                    'static': 'static', 'push-in': 'dolly-in', 'pull-back': 'dolly-out',
                    'pan-feel': 'pan-right', 'tracking': 'tracking', 'crane-up': 'crane-up',
                    'handheld': 'static', 'drift': 'pan-right',
                };
                const cameraMotion = movement ? (MOVEMENT_MAP[movement] || 'static') : 'static';
                return { ...DEFAULT_MUYBRIDGE_STATE, shotIndex: s.shotIndex, cameraMotion };
            });
            const currentIds = new Set(orderedShots.map(s => s.shotIndex));
            return [...prev.filter(s => currentIds.has(s.shotIndex)), ...additions];
        });

        // --- Transition states ---
        setTransitionStates(prev => {
            const needed = orderedShots.slice(0, -1).map((s, i) => ({
                fromIndex: s.shotIndex,
                toIndex: orderedShots[i + 1].shotIndex,
            }));
            return needed.map(({ fromIndex, toIndex }) => {
                const existing = prev.find(t => t.fromIndex === fromIndex && t.toIndex === toIndex);
                return existing || { ...DEFAULT_TRANSITION_STATE, fromIndex, toIndex };
            });
        });
    }, [orderedShots, shots]);

    // Transition states (between consecutive shots)
    const [transitionStates, setTransitionStates] = useState<TransitionState[]>(() =>
        approvedShots.slice(0, -1).map((s, i) => ({
            ...DEFAULT_TRANSITION_STATE,
            fromIndex: s.shotIndex,
            toIndex: approvedShots[i + 1].shotIndex,
        }))
    );

    const updateMotion = useCallback((shotIndex: number, updates: Partial<MuybridgeState>) => {
        // TODO: Remove diagnostic after confirming video display
        DEBUG_MUYBRIDGE && console.log(`[updateMotion] shotIndex=${shotIndex} updates.status=${updates.status} updates.videoUrl=${updates.videoUrl?.slice(0, 60) || 'none'}`);
        setMotionStates(prev => {
            const indexes = prev.map(s => s.shotIndex);
            const matchCount = prev.filter(s => s.shotIndex === shotIndex).length;
            if (matchCount === 0) {
                console.error(`[updateMotion] NO MATCH! Looking for shotIndex=${shotIndex} (type=${typeof shotIndex}), array has: [${indexes.join(',')}] (types=${prev.map(s => typeof s.shotIndex).join(',')})`);
            }
            return prev.map(s =>
                s.shotIndex === shotIndex ? { ...s, ...updates } : s
            );
        });

        // ── Task #9: Persist duration to ShotRow when user selects it ──
        // This keeps the timeline in sync even before a video is generated.
        if (updates.duration !== undefined) {
            // Q2 FIX: look up by shotRowId (identity), not by shotRows[shotIndex] (position).
            const capturedRowId = orderedShots.find(s => s.shotIndex === shotIndex)?.shotRowId;
            const currentProject = useProjectStore.getState().project;
            const shotRow = capturedRowId
                ? currentProject?.shotRows.find(sr => sr.id === capturedRowId)
                : currentProject?.shotRows[shotIndex]; // fallback for legacy shots without shotRowId
            if (shotRow) {
                updateShotRow(shotRow.id, { durationSeconds: updates.duration });
                DEBUG_MUYBRIDGE && console.log(`[updateMotion] Persisted durationSeconds=${updates.duration} to ShotRow ${shotRow.id}`);
            }
        }
    }, [updateShotRow]);


    // ─── Video Generation (Phase 2 — routes through /api/generate-video) ───
    const handleGenerateMotion = useCallback(async (shotIndex: number, extraPrompt?: string) => {
        const shot = orderedShots.find(s => s.shotIndex === shotIndex);
        if (!shot) return;

        // Q2 FIX: capture shotRowId at generation start (identity, not position).
        // The async persist block MUST use this captured ID, not shotRows[shotIndex],
        // because the array can shift during the API call.
        const capturedRowId = shot.shotRowId;

        updateMotion(shotIndex, { status: 'generating', generationStartedAt: Date.now() });
        // Honest job progress: the card's job, by its shot row id (no id = the card shows time only).
        const jobId = capturedRowId ? `card:${capturedRowId}` : undefined;
        let sentToMaker = false;

        try {
            // Convert image URL → base64 + mime (handles data: URLs, blob: URLs, and HTTP URLs)
            const imageUrl = shot.approvedImageUrl;
            const isBlob = imageUrl.startsWith('blob:');
            DEBUG_MUYBRIDGE && console.log(`[handleGenerateMotion] Shot ${shotIndex}: approvedImageUrl prefix=${imageUrl?.slice(0, 60)} cdnUrl=${shot.cdnUrl?.slice(0, 60) || '(none)'} isHttp=${imageUrl?.startsWith('http')} isBlob=${isBlob}`);
            let base64Data: string;
            let mimeType: string;

            if (imageUrl.startsWith('data:')) {
                // Data URL — split normally
                const [header, data] = imageUrl.split(',');
                base64Data = data || '';
                const mimeMatch = header.match(/data:([^;]+)/);
                mimeType = mimeMatch?.[1] || 'image/png';
            } else {
                // blob: or HTTP URL — fetch and convert to base64 using FileReader
                // (btoa + String.fromCharCode can stack-overflow on large images > 2MB)
                const response = await fetch(imageUrl);
                const blob = await response.blob();
                mimeType = blob.type || 'image/png';
                const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result as string);
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });
                // FileReader returns "data:<mime>;base64,<data>" — extract just the data portion
                base64Data = dataUrl.split(',')[1] || '';
                DEBUG_MUYBRIDGE && console.log(`[handleGenerateMotion] Shot ${shotIndex}: converted ${isBlob ? 'blob:' : 'http'} URL to base64 (${Math.round(base64Data.length / 1024)}KB, ${mimeType})`);
            }

            // Build hierarchical prompt (Global/Subject/Camera/Scene)
            const state = motionStates.find(s => s.shotIndex === shotIndex);
            const motionPrompt = state?.cameraMotion || 'Static (no movement)';
            const shotDef = shots?.find(s => getShotNumber(s) === shotIndex + 1);

            // Frame anchor: get previous shot's last frame if chaining is on
            const shotPos = orderedShots.findIndex(s => s.shotIndex === shotIndex);
            const prevShot = shotPos > 0 ? orderedShots[shotPos - 1] : null;
            const hasAnchor = useFrameAnchor && prevShot && !chainBreaks.has(shotIndex);
            const referenceFrame = hasAnchor ? lastFrameCache.current[prevShot!.shotIndex] : undefined;

            const prompt = buildHierarchicalPrompt({
                shotLabel: shot.shotLabel,
                shotDef,
                motionPrompt,
                storyWorld: storyWorld || undefined,
                continuityHint: referenceFrame ? CONTINUITY_HINT : undefined,
                actorDirection: state?.actorNotes || undefined,
                dialogue: state?.dialogue || undefined,
                motionIntensity: state?.motionIntensity,
                cameraNoise: state?.cameraNoise,
            });

            // Append connected node prompts (FX, Prompt Modifier, Emotion) from graph edges
            const finalPrompt = extraPrompt ? `${prompt}. ${extraPrompt}` : prompt;

            const vidAspect = selectedAspectRatio;
            const durationSeconds = state?.duration || 5;
            // VIDEO-GRID: THE video decider picks the engine, the door's real length and size, and the price —
            // the panel's provider pick is only the "want". The card line is shown BEFORE the money moves.
            const cell = await videoCell({ job: 'image-to-video', want: providerWant(selectedVideoProvider, currentModel?.name, 'image-to-video', durationSeconds),
                seconds: durationSeconds, resolution: selectedResolution, aspect: vidAspect });
            if ('error' in cell) throw new Error(cell.error);
            onToast?.(`Shot ${shotIndex + 1}: ${videoCellLine(cell)} — making it now.`, 'info');
            const requestedDuration = cell.send.seconds;
            const jobSize = sizeKey({ ...cell.send });
            if (jobId) startJob({ id: jobId, kind: 'video', engine: cell.words, what: `Shot ${shotIndex + 1}`, target: { kind: 'card', id: capturedRowId!, page: 'muybridge' },
                estimate: { channel: 'video', ...(cell.modelId ? { model: cell.modelId } : {}), size: jobSize } });
            sentToMaker = true;

            const res = await fetch('/api/generate-video', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    imageBase64: base64Data,
                    imageMimeType: mimeType,
                    // Original public URL — LTX-direct uses this instead of base64
                    // to avoid exceeding nginx body size limits (413).
                    // shot.cdnUrl is preserved from generation time (before blob: conversion).
                    // Falls back to base64 data URI for providers that need inline data.
                    imageUrl: shot.cdnUrl || (imageUrl.startsWith('http') ? imageUrl : undefined),
                    prompt: finalPrompt,
                    // The send is the decider's: its door, its model, its exact length/size/shape.
                    aspectRatio: cell.send.aspect,
                    resolution: cell.send.resolution,
                    durationSeconds: cell.send.seconds,
                    ...(cell.send.fps ? { fps: cell.send.fps } : {}),
                    provider: cell.bridgeId,
                    modelId: cell.modelId,
                    // Pass user API keys so the router can use them
                    providerKeys: getProviderConfig(),
                    // Frame anchor: reference image from previous clip
                    referenceImageBase64: referenceFrame || undefined,
                    // ComfyUI settings (router ignores these for cloud providers)
                    quality: comfyQuality,
                    fidelity: comfyFidelity,
                    steps: comfySteps,
                    seed: state?.seed ?? comfySeed,
                    loraStrength: comfyLoraStrength,
                    upscale: comfyUpscale || undefined,
                    fp8: comfyFp8,
                }),
            });

            const data = await res.json();
            // ── Usage tracking: record video generation cost ──
            recordUsageFromResponse(data, { size: jobSize });
            DEBUG_MUYBRIDGE && console.log(`[handleGenerateMotion] Shot ${shotIndex}: API status=${res.status} body=`, JSON.stringify({ videoUrl: data.videoUrl?.slice(0, 100), provider: data.provider, error: data.error }));
            if (!res.ok) throw new Error(data.error || `${cell.words} failed`);
            if (jobId) reportJob(jobId, { phase: 'saving', note: 'downloading, saving and checking the clip' });
            // A different provider answered than the card showed → loud; the take is labelled with what really ran.
            const swap = ranAnotherCell(cell, data.provider);
            if (swap) onToast?.(swap, 'error');

            // Capture the original CDN URL BEFORE blob conversion — this is
            // the public address (e.g. fal.media, replicate) that enables
            // cross-device sync and avoids IndexedDB storage pressure.
            // #45: NEVER persist keyed Veo URLs (?key=) — strip before saving CDN ref
            const rawUrl = data.videoUrl as string;
            const isKeyedVeoUrl = rawUrl?.includes('generativelanguage.googleapis.com') && rawUrl?.includes('key=');
            const originalCdnUrl = (rawUrl && rawUrl.startsWith('http') && !isKeyedVeoUrl)
                ? rawUrl
                : undefined;

            // ── #45: Single fetch → single blob → reuse everywhere ──
            // Fetch the video binary exactly ONCE, then reuse the blob for:
            //   1. Playback (via blobUrl)
            //   2. IndexedDB persist
            //   3. Duration probing
            let fetchUrl: string;
            if (rawUrl.startsWith('data:')) {
                fetchUrl = rawUrl;
            } else if (rawUrl.includes('generativelanguage.googleapis.com')) {
                // Veo: self-authenticating URL (?key= embedded) — fetch directly
                fetchUrl = rawUrl;
            } else if (rawUrl.startsWith('http')) {
                // All other providers: proxy through our server (CORS-safe)
                fetchUrl = `/api/proxy-media?url=${encodeURIComponent(rawUrl)}`;
            } else {
                fetchUrl = rawUrl;
            }

            let videoBlob: Blob;
            try {
                DEBUG_MUYBRIDGE && console.log(`[handleGenerateMotion] Shot ${shotIndex}: fetching video${fetchUrl !== rawUrl ? ' via proxy' : ''}...`);
                const blobRes = await fetchResult(fetchUrl, rawUrl);
                if (!blobRes.ok) throw new Error(`Video fetch failed: HTTP ${blobRes.status}`);
                videoBlob = await blobRes.blob();
                DEBUG_MUYBRIDGE && console.log(`[handleGenerateMotion] Shot ${shotIndex}: blob ready (${Math.round(videoBlob.size / 1024)}KB, ${videoBlob.type || 'video/mp4'})`);
            } catch (fetchErr) {
                console.error(`[handleGenerateMotion] Shot ${shotIndex}: video fetch failed`, fetchErr);
                throw new Error('Video download failed. The provider URL may have expired. Try re-generating.');
            }

            // Create ONE blobUrl for playback — never expose the raw keyed URL
            const videoUrl = URL.createObjectURL(videoBlob);

            DEBUG_MUYBRIDGE && console.log(`[handleGenerateMotion] Shot ${shotIndex}: calling updateMotion with status=done, videoUrl=${videoUrl?.slice(0, 80)}`);
            updateMotion(shotIndex, {
                status: 'done',
                videoUrl,
                errorMessage: '',
                lastVideoProvider: data.provider || cell.bridgeId,
            });
            if (jobId) finishJob(jobId);

            // ── PERSIST: save video blob to IndexedDB + CDN URL to project-store ──
            try {
                const _project = useProjectStore.getState().project;
                const projectId = _project?.id;
                // Q2 FIX: use capturedRowId (identity), NOT shotRows[shotIndex] (position).
                const shotRow = capturedRowId
                    ? _project?.shotRows.find(sr => sr.id === capturedRowId)
                    : _project?.shotRows[shotIndex]; // fallback for legacy
                if (projectId && shotRow && videoBlob) {
                    // A8: mint a unique per-take key — do NOT delete old video blobs
                    const takeId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
                    const mediaKey = MediaKey.shotVideoVersion(projectId, shotRow.id, takeId);
                    const existingVideoVersions = shotRow.media?.videoVersions ?? [];
                    const existingVideoMeta = shotRow.media?.videoVersionMeta ?? [];
                    
                    // #45: Reuse the same blob — no second fetch
                    await putMediaToBin(videoBlob, {
                        mediaKey,
                        type: 'shot',
                        label: `${shot.shotLabel || `Shot ${shotIndex + 1}`} — Video Take ${String.fromCharCode(65 + existingVideoVersions.length)}`,
                        shotRowId: shotRow.id,
                    });

                    // ── Task #10: Probe actual video duration via loadedmetadata ──
                    // The API-requested duration (e.g. 5s) may differ from the actual
                    // file length (e.g. 6s). Probe the blob to get ground truth.
                    let probedDuration: number | undefined;
                    try {
                        // #45: Reuse the existing blobUrl for probing — no need to create another
                        probedDuration = await new Promise<number>((resolve, reject) => {
                            const probeEl = document.createElement('video');
                            probeEl.preload = 'metadata';
                            probeEl.onloadedmetadata = () => {
                                const dur = probeEl.duration;
                                probeEl.remove();
                                resolve(isFinite(dur) ? dur : 0);
                            };
                            probeEl.onerror = () => {
                                probeEl.remove();
                                reject(new Error('probe failed'));
                            };
                            probeEl.src = videoUrl;
                        });
                        DEBUG_MUYBRIDGE && console.log(`[Muybridge] Probed video duration: ${probedDuration.toFixed(2)}s (requested: ${requestedDuration}s)`);
                    } catch (probeErr) {
                        console.warn('[Muybridge] Duration probe failed, using requested duration:', probeErr);
                    }

                    // Write media refs + actual duration to project-store
                    const actualDuration = (probedDuration && probedDuration > 0) ? probedDuration : requestedDuration;
                    updateShotRow(shotRow.id, {
                        durationSeconds: actualDuration,
                        media: {
                            ...shotRow.media,
                            videoRef: mediaKey,
                            videoCdnUrl: originalCdnUrl,
                            videoVersions: [...existingVideoVersions, mediaKey],
                            videoVersionMeta: [...existingVideoMeta, {
                                ref: mediaKey,
                                generatedAt: Date.now(),
                                provider: data.provider,
                                label: `Take ${String.fromCharCode(65 + existingVideoVersions.length)}`,
                            }],
                        },
                    });
                    DEBUG_MUYBRIDGE && console.log(`[Muybridge] Persisted video ${shotIndex} → ${mediaKey} (take ${String.fromCharCode(65 + existingVideoVersions.length)}, ${Math.round(videoBlob.size / 1024)}KB, dur=${actualDuration.toFixed(2)}s)${originalCdnUrl ? ` + CDN: ${originalCdnUrl.slice(0, 60)}` : ''}`);
                }
            } catch (persistErr) {
                console.warn('[Muybridge] Non-fatal: failed to persist video:', persistErr);
            }

            // Cache last frame for next shot's anchor
            if (data.videoUrl && useFrameAnchor) {
                extractLastFrame(data.videoUrl).then(frame => {
                    if (frame) lastFrameCache.current[shotIndex] = frame;
                });
            }

            onToast?.(`Video ready for Shot ${shotIndex + 1}!`, 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Video generation failed';
            // Content-policy / moderation rejection (e.g. Seedance's face filter throws a fal 422
            // content_policy_violation on photorealistic humans). Reshape to a plain, actionable
            // sentence naming the provider + the fix instead of the raw JSON body.
            const isContentPolicy = /content_policy_violation|content policy|likeness|may contain likenesses|moderation|safety/i.test(msg);
            const providerName = videoProviders.find(p => p.id === selectedVideoProvider)?.name || selectedVideoProvider;
            const friendly = isContentPolicy
                ? `${providerName} rejected this image on its content policy. The same image often works on other models — try Veo, Wan 3.0, or Kling.`
                : msg;
            // Keep the FULL upstream body in the dev log for debugging — loud errors house law.
            console.warn(`[handleGenerateMotion] Shot ${shotIndex}:`, msg);
            updateMotion(shotIndex, { status: 'error', errorMessage: friendly });
            if (jobId) failJob(jobId, friendly, sentToMaker ? 'unknown' : 'no', { kind: 'video', engine: providerName, what: `Shot ${shotIndex + 1}`, target: { kind: 'card', id: capturedRowId!, page: 'muybridge' } });
            onToast?.(friendly, 'error');
        }
    }, [orderedShots, motionStates, currentModel, selectedVideoProvider, selectedResolution, selectedAspectRatio, platform, updateMotion, onToast, shots, storyWorld, useFrameAnchor, chainBreaks, isComfyProvider, comfyQuality, comfyFidelity, comfySteps, comfySeed, comfyLoraStrength, videoProviders]);

    // ─── Keyframed Generation (M3.2b — Output card generates from connected keyframes) ───
    // Sibling of handleGenerateMotion. Called by the Output node's onRun when
    // it has resolved connected frame images. The capability is picked by
    // frame count — the user connects frames, the model follows.
    const handleGenerateKeyframed = useCallback(async (
        firstImg: string | undefined,
        lastImg: string | undefined,
        midImg: string | undefined,
        outputNodeId: string,
        onStatus: (status: 'generating' | 'done' | 'error', videoUrl?: string | null, errorMsg?: string, clipMeta?: { label: string; takeLetter: string; mediaKey: string; videoUrl: string }) => void,
        prompt?: string,
        durationSeconds?: number,
        cameraMotion?: string,
        negativePrompt?: string,
        /** #72: Advanced panel — style LoRA + seed, applied on the local LTX path. */
        advanced?: { styleLora?: string; seed?: string; resolution?: string; upscaleFrom?: { videoKey?: string; videoUrl?: string } },
        transitionContext?: {
            fromShotRowId?: string;
            toShotRowId?: string;
            containerSerial?: string;
            /** Frozen label of the "from" frame at generation time (e.g. "1A T2") */
            fromLabelAtGen?: string;
            /** Frozen label of the "to" frame at generation time (e.g. "1B T3") */
            toLabelAtGen?: string;
        },
        /** PER-NODE provider: the Output node's OWN data.providerId. Required — this is
         *  what makes each Output node independent. No silent fallback to the global
         *  selectedVideoProvider (that masking is exactly what hid the all-nodes-fire-Veo bug). */
        nodeProviderId?: string,
    ) => {
        // Pick capability by keyframe count (§2). No first frame => TEXT-TO-VIDEO
        // (the graph only routes here with a prompt + a t2v-capable provider).
        let capability: 'text-to-video' | 'image-to-video' | 'keyframed-start-end' | 'keyframed-multi';
        if (!firstImg) {
            capability = 'text-to-video';
        } else if (midImg && lastImg) {
            capability = 'keyframed-multi';
        } else if (lastImg) {
            capability = 'keyframed-start-end';
        } else {
            capability = 'image-to-video';
        }

        // PER-NODE provider resolution. The Output node owns its provider (data.providerId),
        // threaded here as nodeProviderId. NO silent fallback to the global selectedVideoProvider
        // — if the node has no provider, fail loudly so we never fire the wrong (default) model.
        const effectiveProvider = nodeProviderId;
        if (!effectiveProvider) {
            const msg = `Output ${outputNodeId.replace('output-', '')} has no video provider selected — pick a model on the node before generating.`;
            onStatus('error', null, msg);
            onToast?.(msg, 'error');
            return;
        }
        // ComfyUI-ness is per-node (derived from THIS node's provider), not the panel global.
        const nodeIsComfyProvider = effectiveProvider === 'comfyui-ltx' || effectiveProvider === 'comfyui';
        if (advanced?.upscaleFrom && !(nodeIsComfyProvider && capability === 'image-to-video')) {
            const msg = 'Upscale 2× (LTX) only works on takes made by LTX on your Cloud GPU.';
            onToast?.(msg, 'error');
            onStatus('error', null, msg);
            return;
        }

        // M3.2f: Use provided prompt/duration, fall back to defaults.
        // For start→end keyframing, explicitly tell the model the frame roles so it
        // interpolates between them (Veo otherwise gets two images with no stated roles).
        const userPrompt = prompt?.trim();
        // Text-to-video has no frames to interpolate — the prompt IS the whole instruction,
        // so require it (the graph guards this, but fail loud here too rather than send a
        // keyframe-flavored default that makes no sense with no images).
        if (capability === 'text-to-video' && !userPrompt) {
            const msg = `Output ${outputNodeId.replace('output-', '')}: text-to-video needs a prompt — nothing connected to generate from.`;
            onStatus('error', null, msg);
            onToast?.(msg, 'error');
            return;
        }
        let resolvedPrompt = capability === 'keyframed-start-end'
            ? `Begin exactly on the first provided frame and end exactly on the last provided frame, creating one continuous shot that transitions smoothly between them. ${userPrompt || 'Maintain visual continuity, consistent lighting, and natural movement. No cross-dissolves, no black frames.'}`
            : capability === 'text-to-video'
            ? userPrompt!
            : (userPrompt || 'Smooth cinematic motion transitioning between the provided keyframes. Maintain visual continuity, consistent lighting, and natural movement.');
        const resolvedDuration = durationSeconds ?? 5;

        // Camera motion is a PROMPT TOKEN in LTX-2.5 (camera LoRAs removed) — append the
        // phrase to the motion prompt so it reaches both the local ComfyUI motion_prompt
        // and the cloud prompt field (resolvedPrompt is shared by both branches).
        const CAMERA_PHRASES: Record<string, string> = {
            'dolly-in': 'the camera slowly dollies in toward the subject',
            'dolly-out': 'the camera slowly dollies out away from the subject',
            'pan-left': 'the camera pans left',
            'pan-right': 'the camera pans right',
            'tilt-up': 'the camera tilts up',
            'tilt-down': 'the camera tilts down',
            'zoom-in': 'the camera zooms in',
            'zoom-out': 'the camera zooms out',
            'orbit-left': 'the camera orbits left around the subject',
            'orbit-right': 'the camera orbits right around the subject',
            'push-in': 'a slow push-in',
            'pull-out': 'a slow pull-out',
        };
        const cameraPhrase = cameraMotion ? CAMERA_PHRASES[cameraMotion] : undefined;
        if (cameraPhrase) resolvedPrompt += `\n\nCamera: ${cameraPhrase}.`;

        DEBUG_MUYBRIDGE && console.log(`[handleGenerateKeyframed] Output ${outputNodeId}: capability=${capability} duration=${resolvedDuration}s prompt="${resolvedPrompt.slice(0, 60)}" first=${firstImg?.slice(0, 40) || '(none)'} last=${lastImg?.slice(0, 40) || '(none)'} mid=${midImg?.slice(0, 40) || '(none)'}`);
        onStatus('generating');
        onToast?.(`Generating ${capability} video for Output ${outputNodeId.replace('output-', '')}...`, 'info');

        try {
            // M3.2o: Convert any frame (data:, blob:, http) → data URI so no local URL
            // ever reaches a remote provider (fal 422'd on blob: end_image_url)
            const toDataUri = async (img: string): Promise<string> => {
                if (img.startsWith('data:')) return img;
                const blob = await (await fetch(img)).blob();
                return await new Promise<string>((resolve, reject) => {
                    const fr = new FileReader();
                    fr.onloadend = () => resolve(fr.result as string);
                    fr.onerror = reject;
                    fr.readAsDataURL(blob);
                });
            };

            // Convert first frame → base64 + mime (existing API shape).
            // TEXT-TO-VIDEO: no first frame — skip conversion entirely and OMIT all image
            // fields from the POST body so route.ts derives capability 'text-to-video'.
            const firstDataUri = firstImg ? await toDataUri(firstImg) : undefined;
            const [header, b64data] = firstDataUri ? firstDataUri.split(',') : [undefined, undefined];
            const base64Data = b64data || '';
            const mimeMatch = header?.match(/data:([^;]+)/);
            const mimeType = mimeMatch?.[1] || 'image/png';

            // Convert end/mid frames → data URIs (M3.2o fix)
            const endDataUri = lastImg ? await toDataUri(lastImg) : undefined;
            const midDataUri = midImg ? await toDataUri(midImg) : undefined;

            DEBUG_MUYBRIDGE && console.log(`[handleGenerateKeyframed] Output ${outputNodeId}: first=${firstDataUri?.slice(0, 30) || '(none)'}… end=${endDataUri?.slice(0, 30) || '(none)'} mid=${midDataUri?.slice(0, 30) || '(none)'}`);

            const vidAspect = selectedAspectRatio;

            // Story Town: local LTX-2.5 runs from THIS BROWSER straight to the user's GPU
            // (Directive 75) — it never touches /api/generate-video and so never hits the
            // Vercel 300s cap or the tailnet-unreachable-from-server wall. Cloud providers
            // still go through the server route in the else branch.
            let rawVideoUrl: string | undefined;
            let providerUsed: string = effectiveProvider;

            const comfyFirstLast = nodeIsComfyProvider && capability === 'keyframed-start-end' && !!endDataUri && !advanced?.upscaleFrom;
            if (nodeIsComfyProvider && (capability === 'image-to-video' || comfyFirstLast)) {
                /* 4K on a 24 GB card is a coin flip: the int8 transformer is ~21.5 GB
                   resident and 4K activations add ~4-6 GB, so it OOMs or crawls through
                   offload — and a style LoRA makes it worse. Render 1080p and say so.
                   The box has a dedicated 4K pixel-upscaler workflow; that's the honest
                   route to 4K, not a 5-minute render that dies at the decode step.
                   ponytail: hard cap. Lift it when the box reports a card with headroom. */
                /* The Output card's own Resolution wins (720p drafts on the card really
                   render at 720p); the project setting is only the default. The old
                   4K→1080p cap was for the parked 24 GB 3090 — the rented card does 4K. */
                const localTarget = (advanced?.resolution || selectedResolution || '1080p').toLowerCase();
                const { width, height } = comfyVideoDims(localTarget, vidAspect);
                const _pidForRecovery = useProjectStore.getState().project?.id;
                /* LTX-only Upscale 2x: re-run THIS take through LTX's own second pass
                   (latent x2 + 3-step detail pass). Same shot, twice the size. */
                const upscaleSrc = advanced?.upscaleFrom ? await loadTakeAsDataUri(advanced.upscaleFrom) : undefined;
                if (advanced?.upscaleFrom && !upscaleSrc) throw new Error('Upscale 2x (LTX): could not load this take — play it once, then try again.');
                const workflowId = upscaleSrc ? 'ltx-2.5-upscale-2x'
                    : comfyFirstLast ? 'ltx-2.5-first-last-frame'
                    : 'ltx-2.5-i2v-single-stage-distilled';
                const outs = await runWorkflow(workflowId, upscaleSrc ? {
                    source_video: upscaleSrc,
                    motion_prompt: resolvedPrompt,
                    negative_prompt: negativePrompt?.trim() || 'static, motionless, distorted',
                    fps: 24,
                    seed: advanced?.seed?.trim() ? (Number(advanced.seed) || 0) : 42,
                } : {
                    source_image: firstDataUri!,
                    /* First + Last Frame (LTX): the shot ends on this picture. Only the
                       first-last recipe declares this role; the others ignore it. */
                    ...(comfyFirstLast ? { end_image: endDataUri! } : {}),
                    motion_prompt: resolvedPrompt,
                    negative_prompt: negativePrompt?.trim() || 'static, motionless, distorted',
                    width, height,
                    fps: 24,
                    duration: resolvedDuration,
                    /* Style LoRA (#72). Sent by ROLE; the runner only injects roles the
                       manifest declares, so these are inert until the box's graph exposes
                       a LoRA slot — and light up the moment it does, with no app change.
                       "None" → the blank LoRA at strength 0, so the graph's enum stays
                       valid without rewiring a fixed graph. */
                    style_lora: advanced?.styleLora || BLANK_LORA,
                    lora_strength: advanced?.styleLora ? 0.8 : 0,
                    /* Seed: blank means RANDOM, which is what the field's placeholder
                       promises — so send a fresh one. Sending nothing would leave the
                       graph's baked-in default in place and every take would come back
                       byte-identical, which reads as "generation is broken". A typed
                       seed is honoured exactly, so a look stays reproducible. */
                    seed: advanced?.seed?.trim()
                        ? (Number(advanced.seed) || 0)
                        : Math.floor(Math.random() * 2 ** 31),
                }, {
                    // WO-VIDEO-RECONNECT B: persist the box's prompt_id the instant the job
                    // is accepted, so a backgrounded/reloaded tab can re-attach and recover
                    // the finished clip instead of spinning forever.
                    onSubmit: (promptId) => {
                        const boxUrl = comfyUrl();
                        if (_pidForRecovery && boxUrl) {
                            savePendingRender(_pidForRecovery, {
                                promptId,
                                comfyUrl: boxUrl,
                                outputNodeId,
                                workflowId,
                                transitionContext: transitionContext ? {
                                    fromShotRowId: transitionContext.fromShotRowId,
                                    toShotRowId: transitionContext.toShotRowId,
                                    containerSerial: transitionContext.containerSerial,
                                    fromLabelAtGen: transitionContext.fromLabelAtGen,
                                    toLabelAtGen: transitionContext.toLabelAtGen,
                                } : undefined,
                                resolution: localTarget,
                                durationSec: resolvedDuration,
                                startedAt: Date.now(),
                            });
                        }
                    },
                });
                rawVideoUrl = outs[0]?.url;               // direct ComfyUI /view URL (mp4 + audio)
                providerUsed = 'comfyui';
                if (!rawVideoUrl) throw new Error(upscaleSrc ? 'Upscale 2x (LTX) produced no video.' : 'LTX-2.5 produced no video.');
                // Usage: local render is $0 — log it so the ledger still shows the event.
                try { recordUsageFromResponse({ _usage: { channel: 'video', task: comfyFirstLast ? 'keyframed-start-end' : 'image-to-video', provider: 'comfyui', estimatedCost: 0, success: true } }); } catch { /* ledger is best-effort */ }
            } else if (nodeIsComfyProvider) {
                // This local workflow is single-image → video only. Start/end/multi keyframing
                // has no local graph yet, so say so rather than silently routing to the cloud.
                throw new Error('LTX on your Cloud GPU takes a first picture, or a first + last picture. Middle frames need a cloud model for now.');
            } else {
                // VIDEO-GRID: THE video decider — this Output node's provider pick is only the "want".
                const job: Job = capability === 'keyframed-start-end' ? 'first-last-frame' : capability === 'keyframed-multi' ? 'keyframes' : capability;
                const cell = await videoCell({ job, want: providerWant(effectiveProvider, videoProviders.find(p => p.id === effectiveProvider)?.name, job, resolvedDuration),
                    seconds: resolvedDuration, resolution: advanced?.resolution || selectedResolution, aspect: vidAspect });
                if ('error' in cell) throw new Error(cell.error);
                onToast?.(`Output ${outputNodeId.replace('output-', '')}: ${videoCellLine(cell)} — making it now.`, 'info');
                const res = await fetch('/api/generate-video', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    body: JSON.stringify({
                        // TEXT-TO-VIDEO: OMIT all image fields (no first frame) so route.ts
                        // derives capability 'text-to-video'. Image paths keep the frames.
                        ...(firstImg ? {
                            imageBase64: base64Data,
                            imageMimeType: mimeType,
                            // Public URL fallback for first frame (if it's already a CDN URL)
                            imageUrl: firstImg.startsWith('http') ? firstImg : undefined,
                            // M3.2o: keyframe images as data URIs (no blob: URLs)
                            endFrameImage: endDataUri,
                            midFrameImage: midDataUri,
                        } : {}),
                        prompt: resolvedPrompt,
                        // The send is the decider's: its door, its model, its exact length/size/shape.
                        aspectRatio: cell.send.aspect,
                        resolution: cell.send.resolution,
                        durationSeconds: cell.send.seconds,
                        ...(cell.send.fps ? { fps: cell.send.fps } : {}),
                        provider: cell.bridgeId,
                        modelId: cell.modelId,
                        providerKeys: getProviderConfig(),
                    }),
                });

                const data = await res.json();
                // ── Usage tracking: record keyframed video cost ──
                recordUsageFromResponse(data);
                DEBUG_MUYBRIDGE && console.log(`[handleGenerateKeyframed] Output ${outputNodeId}: API status=${res.status}`, JSON.stringify({ videoUrl: data.videoUrl?.slice(0, 100), provider: data.provider, error: data.error }));
                if (!res.ok) throw new Error(data.error || `${cell.words} failed (${capability})`);
                const swap = ranAnotherCell(cell, data.provider);
                if (swap) onToast?.(swap, 'error');
                rawVideoUrl = data.videoUrl as string | undefined;
                providerUsed = (data.provider as string) || cell.bridgeId;
            }
            const originalCdnUrl = rawVideoUrl?.startsWith('http') ? rawVideoUrl : undefined;
            let videoUrl = rawVideoUrl;

            if (videoUrl && videoUrl.startsWith('http') && providerUsed !== 'comfyui' && !videoUrl.includes('generativelanguage.googleapis.com')) {
                // M3.2n: Remote → server proxy (same-origin, Range-aware, survives reload)
                videoUrl = `/api/proxy-media?url=${encodeURIComponent(videoUrl)}`;
                DEBUG_MUYBRIDGE && console.log(`[handleGenerateKeyframed] Output ${outputNodeId}: proxied → ${videoUrl.slice(0, 60)}`);
            }
            // M3.2q: data: URIs play directly — do NOT blob-convert (was producing unplayable blobs)

            // ── LEGACY: Persist to IDB via output-video:{pid}:{nodeId} key ──
            // SUNSET: Remove this dual-write one release after Gallery reads canonical
            // transition-video keys only AND hydration checks canonical first.
            // See also: transitionClips[] registration below (canonical path).
            try {
                const _project = useProjectStore.getState().project;
                const projectId = _project?.id;
                if (projectId && rawVideoUrl) {
                    const mediaKey = MediaKey.outputVideo(projectId, outputNodeId);
                    // Fetch the video as a blob (handles data:, http, proxy URLs)
                    // M3.2u: googleapis.com URLs require x-goog-api-key header — use proxy URL
                    // which forwards the key; direct browser fetch with ?key= returns 400
                    const needsProxy = originalCdnUrl?.includes('googleapis.com');
                    const fetchUrl = rawVideoUrl.startsWith('data:')
                        ? rawVideoUrl
                        : (needsProxy ? videoUrl! : (originalCdnUrl || videoUrl!));
                    const blob = await fetch(fetchUrl).then(r => r.blob());
                    await putMediaToBin(blob, {
                        mediaKey,
                        type: 'transition',
                        label: `Output ${outputNodeId.replace('output-', '')} — Transition`,
                    });

                    // Resolve a stable blob URL from IDB for playback
                    const stableUrl = await resolveMediaUrl(mediaKey);
                    if (stableUrl) videoUrl = stableUrl;

                    DEBUG_MUYBRIDGE && console.log(`[handleGenerateKeyframed] Output ${outputNodeId}: persisted → ${mediaKey} (${Math.round(blob.size / 1024)}KB)${originalCdnUrl ? ` + CDN: ${originalCdnUrl.slice(0, 50)}` : ''}`);
                }
            } catch (persistErr) {
                console.warn(`[handleGenerateKeyframed] Output ${outputNodeId}: persist failed (non-fatal)`, persistErr);
            }

            // ── #48/#56 + WO-VIDEO-CARDS: Canonical dual-write + project store registration ──
            // transitionContext is always provided by the graph (containerSerial is stable
            // per Output node — assigned at creation, never re-minted). Re-renders on the
            // same Output node with the same images → same identity → takes stack as A/B/C.
            let clipMeta: { label: string; takeLetter: string; mediaKey: string; videoUrl: string } | undefined;
            try {
                const _p = useProjectStore.getState().project;
                if (_p && rawVideoUrl && transitionContext) {
                    const { fromShotRowId, toShotRowId, containerSerial } = transitionContext;
                    const identity = buildTransitionIdentity(fromShotRowId, toShotRowId, containerSerial);
                    const existingClips = _p.transitionClips || [];
                    const takeLetter = getNextTakeLetter(existingClips, fromShotRowId, toShotRowId, containerSerial);
                    const takeId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                    const canonicalKey = MediaKey.transitionVideoVersion(_p.id, identity, takeId);
                    
                    // Dual-write: canonical key (blob already fetched above — reuse)
                    try {
                        const needsProxy = originalCdnUrl?.includes('googleapis.com');
                        const fetchUrl = rawVideoUrl.startsWith('data:')
                            ? rawVideoUrl
                            : (needsProxy ? videoUrl! : (originalCdnUrl || videoUrl!));
                        const blob = await fetch(fetchUrl).then(r => r.blob());
                        await putMediaToBin(blob, {
                            mediaKey: canonicalKey,
                            type: 'transition',
                            label: `Transition ${transitionContext.fromLabelAtGen || fromShotRowId?.slice(0, 6) || containerSerial || '?'} → ${transitionContext.toLabelAtGen || toShotRowId?.slice(0, 6) || '?'} Take ${takeLetter}`,
                            shotRowId: fromShotRowId,
                        });
                    } catch { /* canonical persist is best-effort — legacy key is the fallback */ }
                    
                    // Resolve label from shot data
                    const label = resolveTransitionLabel(
                        fromShotRowId, toShotRowId, containerSerial,
                        _p.shotRows, _p.scenes,
                    );
                    
                    // Register in project store
                    useProjectStore.getState().addTransitionClip({
                        id: canonicalKey,
                        fromShotRowId,
                        toShotRowId,
                        containerSerial,
                        provider: providerUsed || 'unknown',
                        resolution: selectedResolution || '1080p',
                        durationSec: durationSeconds ?? 5,
                        generatedAt: Date.now(),
                        mediaKey: canonicalKey,
                        legacyMediaKey: _p.id ? MediaKey.outputVideo(_p.id, outputNodeId) : undefined,
                        cdnUrl: originalCdnUrl,
                        label,
                        takeLetter,
                        fromLabelAtGen: transitionContext.fromLabelAtGen,
                        toLabelAtGen: transitionContext.toLabelAtGen,
                    });
                    console.log(`[#48] Registered transition: ${label} take${takeLetter} → ${canonicalKey}`);
                    
                    // WO-VIDEO-CARDS: Pass clip metadata so the graph can spawn a card node
                    clipMeta = { label: `${label} Take ${takeLetter}`, takeLetter, mediaKey: canonicalKey, videoUrl: videoUrl! };
                }
            } catch (regErr) {
                console.warn(`[#48] Transition registration failed (non-fatal):`, regErr);
            }

            // WO-VIDEO-CARDS: Pass clip metadata as 4th arg — graph uses it to spawn a card
            onStatus('done', videoUrl, undefined, clipMeta);
            // WO-VIDEO-RECONNECT B: live path finished — drop the recovery marker so we
            // don't re-attach to an already-handled job on the next mount/refocus.
            try {
                const _pid = useProjectStore.getState().project?.id;
                if (_pid && providerUsed === 'comfyui') clearPendingRender(_pid, outputNodeId);
            } catch { /* ignore */ }
            DEBUG_MUYBRIDGE && console.log(`[handleGenerateKeyframed] Output ${outputNodeId}: done, videoUrl=${videoUrl?.slice(0, 80)}`);
            onToast?.(`${capability} video ready!`, 'success');
        } catch (err) {
            const raw = err instanceof Error ? err.message : 'Keyframed video generation failed';
            // Friendly UX. Flavors of provider failure get calm, specific copy:
            // 1) Content-policy / moderation rejection (e.g. Seedance's face filter throws a
            //    fal 422 content_policy_violation on photorealistic humans). Match the raw fal
            //    body verbatim (case-insensitive) and name the provider + the fix, so the user
            //    sees a plain sentence instead of a JSON blob.
            const isContentPolicy = /content_policy_violation|content policy|likeness|may contain likenesses|moderation|safety/i.test(raw);
            const isBusy = /internal server|try again|unavailable|high demand|overload|temporar|\b50[023]\b/i.test(raw);
            const isNoVideo = /no video|returned no|empty result|filtered|blocked|prohibited/i.test(raw);
            // Resolve the human provider name from THIS node's provider (identity by node id).
            const providerName = videoProviders.find(p => p.id === effectiveProvider)?.name || effectiveProvider;
            const friendly = isContentPolicy
                ? `${providerName} rejected this image on its content policy. The same image often works on other models — try Veo, Wan 3.0, or Kling.`
                : isBusy
                ? 'The video model is busy right now — give it a moment and try again.'
                : isNoVideo
                ? 'Veo didn’t return a video this time. Try again — if it keeps happening, tweak the prompt or drop to 1080p.'
                : raw;
            // console.WARN, not error: this is a HANDLED failure already surfaced to the user
            // via toast + the Error Log panel. console.error trips Next.js’s red dev overlay,
            // which makes a normal provider hiccup feel like the app crashed. Keep the FULL
            // upstream body (raw) in the dev log for debugging — loud errors house law.
            console.warn(`[handleGenerateKeyframed] Output ${outputNodeId}:`, raw);
            onStatus('error', null, friendly);
            onToast?.(friendly, 'error');
        }
    }, [platform, onToast, selectedResolution, comfyQuality, comfyFidelity, comfySteps, comfySeed, comfyLoraStrength, videoProviders]);

    // ── WO-VIDEO-RECONNECT B: recover finished local renders after a backgrounded
    //    tab / reload. On mount + refocus we re-attach to any pending prompt_id and,
    //    if the box has finished, persist the clip through the SAME durable path the
    //    live flow uses (putMediaToBin + addTransitionClip) so the recovered clip is
    //    indistinguishable from one that came back live. In-flight guard prevents
    //    overlapping re-attach polls for the same job.
    const recoveringRef = useRef<Set<string>>(new Set());
    const recoverPendingRenders = useCallback(async () => {
        const _p = useProjectStore.getState().project;
        const projectId = _p?.id;
        if (!projectId) return;
        const pending = listPendingRenders(projectId);
        if (pending.length === 0) return;

        for (const pr of pending) {
            if (recoveringRef.current.has(pr.promptId)) continue;   // already re-attaching
            recoveringRef.current.add(pr.promptId);
            try {
                // The output def the runner needs to map /history → a /view URL. The LTX
                // single-stage graph emits one video output; ask the manifest for it so
                // we stay in lockstep with the runner (no hardcoded node id).
                let expectedOutputs: WorkflowOutput[] = [];
                try {
                    const mres = await fetch(`/api/look/workflows?graph=${encodeURIComponent(pr.workflowId)}`);
                    if (mres.ok) {
                        const body = await mres.json();
                        expectedOutputs = (body?.manifest?.outputs as WorkflowOutput[]) || [];
                    }
                } catch { /* fall through — reattach will surface a loud error if it can't map */ }

                // Read-only re-attach. Short window: if the job isn't in /history we don't
                // want to block the UI — reattachToJob throws LOUD on expired/timeout.
                // GPU-APP-FIXES: the pending job saves only the address (a token never goes in project data) —
                // the token comes back from Settings: the saved machine (render box / cloud GPU) at that address.
                const machineToken = comfyMachineFor(getProviderConfig(), pr.comfyUrl)?.token;
                const outs = await reattachToJob(pr.comfyUrl, pr.promptId, expectedOutputs, 90_000, undefined, undefined, machineToken);
                const rawVideoUrl = outs[0]?.url;
                if (!rawVideoUrl) throw new Error('reattach returned no video output');

                // ── Persist through the durable vault (house law 2: no blob: as durable) ──
                const legacyKey = MediaKey.outputVideo(projectId, pr.outputNodeId);
                const blob = await fetch(rawVideoUrl).then(r => {   // direct /view URL (carries ?access_token= when the machine has one)
                    if (!r.ok) throw new Error(`the finished clip could not be downloaded from your GPU (HTTP ${r.status})`);
                    return r.blob();
                });
                await putMediaToBin(blob, {
                    mediaKey: legacyKey,
                    type: 'transition',
                    label: `Output ${pr.outputNodeId.replace('output-', '')} — Transition`,
                });

                // ── Canonical dual-write + project-store registration (identity by id) ──
                const tc = pr.transitionContext;
                if (tc && (tc.fromShotRowId || tc.toShotRowId || tc.containerSerial)) {
                    const identity = buildTransitionIdentity(tc.fromShotRowId, tc.toShotRowId, tc.containerSerial);
                    const existingClips = _p!.transitionClips || [];
                    const takeLetter = getNextTakeLetter(existingClips, tc.fromShotRowId, tc.toShotRowId, tc.containerSerial);
                    const takeId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                    const canonicalKey = MediaKey.transitionVideoVersion(projectId, identity, takeId);
                    try {
                        await putMediaToBin(blob, {
                            mediaKey: canonicalKey,
                            type: 'transition',
                            label: `Transition ${tc.fromLabelAtGen || tc.fromShotRowId?.slice(0, 6) || tc.containerSerial || '?'} → ${tc.toLabelAtGen || tc.toShotRowId?.slice(0, 6) || '?'} Take ${takeLetter}`,
                            shotRowId: tc.fromShotRowId,
                        });
                    } catch { /* canonical persist best-effort — legacy key is the fallback */ }

                    const label = resolveTransitionLabel(
                        tc.fromShotRowId, tc.toShotRowId, tc.containerSerial,
                        _p!.shotRows, _p!.scenes,
                    );
                    useProjectStore.getState().addTransitionClip({
                        id: canonicalKey,
                        fromShotRowId: tc.fromShotRowId,
                        toShotRowId: tc.toShotRowId,
                        containerSerial: tc.containerSerial,
                        provider: 'comfyui',
                        resolution: pr.resolution || '1080p',
                        durationSec: pr.durationSec ?? 5,
                        generatedAt: Date.now(),
                        mediaKey: canonicalKey,
                        legacyMediaKey: legacyKey,
                        cdnUrl: undefined,   // box /view URLs are not durable CDN refs
                        label,
                        takeLetter,
                        fromLabelAtGen: tc.fromLabelAtGen,
                        toLabelAtGen: tc.toLabelAtGen,
                    });
                }

                clearPendingRender(projectId, pr.outputNodeId);
                onToast?.('Recovered a finished video that was still rendering when you switched away.', 'success');
                console.log(`[WO-VIDEO-RECONNECT] Recovered ${pr.outputNodeId} from prompt_id ${pr.promptId}`);
            } catch (err) {
                // LOUD (house law 3): a genuinely lost/expired job must not linger as a
                // silent pending marker or an eternal spinner. Surface it and clear it.
                const msg = err instanceof Error ? err.message : String(err);
                const expired = /not found in history|expired|timed out/i.test(msg);
                if (expired) {
                    clearPendingRender(projectId, pr.outputNodeId);
                    onToast?.(`A render couldn't be recovered (the box no longer has it): ${msg}`, 'error');
                    console.warn(`[WO-VIDEO-RECONNECT] Gave up on ${pr.outputNodeId}: ${msg}`);
                } else {
                    // Transient (box briefly unreachable): keep the marker, retry next focus.
                    console.warn(`[WO-VIDEO-RECONNECT] Transient recovery failure for ${pr.outputNodeId}, will retry: ${msg}`);
                }
            } finally {
                recoveringRef.current.delete(pr.promptId);
            }
        }
    }, [onToast]);

    // Fire recovery on mount, on tab refocus, and on visibility→visible (the exact
    // moments a throttled/reloaded tab can catch up). Debounced via the in-flight set.
    useEffect(() => {
        let cancelled = false;
        const run = () => { if (!cancelled) void recoverPendingRenders(); };
        run();   // on mount
        const onVis = () => { if (document.visibilityState === 'visible') run(); };
        window.addEventListener('focus', run);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            cancelled = true;
            window.removeEventListener('focus', run);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [recoverPendingRenders]);


    // ─── Extend Video (LTX-2.3 extend-video) ───

    // Toggle chain break for a specific shot
    const toggleChainBreak = useCallback((shotIndex: number) => {
        setChainBreaks(prev => {
            const next = new Set(prev);
            if (next.has(shotIndex)) next.delete(shotIndex);
            else next.add(shotIndex);
            return next;
        });
    }, []);

    // Retake — save current clip to history, re-generate with director's note
    const handleRetake = useCallback((shotIndex: number, directorNote: string) => {
        // Archive the current clip before re-generating
        setMotionStates(prev => prev.map(s => {
            if (s.shotIndex !== shotIndex) return s;
            const updatedHistory = [...s.clipHistory];
            if (s.videoUrl) {
                updatedHistory.push({ videoUrl: s.videoUrl, directorNote, timestamp: Date.now() });
            }
            return {
                ...s,
                clipHistory: updatedHistory,
                activeClip: updatedHistory.length - 1,
                retakeNote: '',
            };
        }));
        onToast?.(`Re-generating Shot ${shotIndex + 1}: "${directorNote}"`, 'info');
        // Use the same generation pipeline as the regular generate button
        handleGenerateMotion(shotIndex, directorNote);
    }, [onToast, handleGenerateMotion]);


    // ─── Voice generation (Phase 3 — routes through /api/route-voice) ───
    const handleGenerateVoice = useCallback(async (shotIndex: number) => {
        const state = motionStates.find(s => s.shotIndex === shotIndex);
        if (!state?.dialogue?.trim()) {
            onToast?.('Enter dialogue text first (in Notes & Dialogue)', 'warning');
            return;
        }

        // Q2 FIX: capture shotRowId at generation start (identity, not position).
        const capturedRowId = orderedShots.find(s => s.shotIndex === shotIndex)?.shotRowId;
        if (!capturedRowId) {
            console.warn('[Muybridge] No shotRowId for shotIndex', shotIndex, '— skipping voice persist');
        }

        updateMotion(shotIndex, { audioUrl: null });
        onToast?.(`Generating voice for Shot ${shotIndex + 1}...`, 'info');

        try {
            const res = await fetch('/api/route-voice', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    capability: 'text-to-speech',
                    text: state.dialogue,
                    voiceId: state.voiceId || 'nova',
                    providerKeys: getProviderConfig(),
                }),
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Voice generation failed');

            updateMotion(shotIndex, { audioUrl: data.audioUrl });

            // ── Bridge: persist to ShotRow.media.audioRef ──
            // Q2 FIX: use capturedRowId (identity), NOT position-based lookup.
            if (data.audioUrl && capturedRowId) {
                const _project = useProjectStore.getState().project;
                if (_project) try {
                    const shotRow = _project.shotRows.find(sr => sr.id === capturedRowId);
                    if (shotRow) {
                        const audioBlob = await fetch(data.audioUrl).then(r => r.blob());
                        const mediaKey = `shot-audio:${_project.id}:${capturedRowId}`;
                        await putMediaToBin(audioBlob, {
                            mediaKey,
                            type: 'shot',
                            label: `${shotRow.beatLabel || `Shot ${shotIndex + 1}`} — Voice`,
                            shotRowId: capturedRowId,
                        });
                        updateShotRow(capturedRowId, {
                            media: { ...shotRow.media, audioRef: mediaKey },
                        });
                    }
                } catch (bridgeErr) {
                    // Loud (H-RUN-109): never a green "ready" for a sound that isn't in the vault.
                    throw new Error(`The voice was made but couldn\u2019t be saved \u2014 it would be lost on reload (${bridgeErr instanceof Error ? bridgeErr.message : String(bridgeErr)}). Try again.`);
                }
            }

            onToast?.(`Voice ready for Shot ${shotIndex + 1}`, 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Voice generation failed';
            onToast?.(msg, 'error');
        }
    }, [motionStates, updateMotion, onToast, orderedShots]);

    // ─── SFX / Ambient generation (Phase 4 — routes through /api/route-sfx) ───
    const handleGenerateSfx = useCallback(async (shotIndex: number) => {
        const state = motionStates.find(s => s.shotIndex === shotIndex);
        if (!state) return;

        const prompt = state.sfxPrompt.trim();
        if (!prompt) {
            onToast?.('Enter an ambient description first (expand SFX section)', 'warning');
            return;
        }

        // Q2 FIX: capture shotRowId at generation start (identity, not position).
        const capturedRowId = orderedShots.find(s => s.shotIndex === shotIndex)?.shotRowId;
        if (!capturedRowId) {
            console.warn('[Muybridge] No shotRowId for shotIndex', shotIndex, '— skipping SFX persist');
        }

        updateMotion(shotIndex, { sfxUrl: null });
        onToast?.(`Generating SFX for Shot ${shotIndex + 1}...`, 'info');

        try {
            const res = await fetch('/api/route-sfx', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    capability: 'text-to-sfx',
                    prompt,
                    durationSec: state.duration,
                    providerKeys: getProviderConfig(),
                }),
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'SFX generation failed');

            updateMotion(shotIndex, { sfxUrl: data.audioUrl });

            // ── Bridge: persist to ShotRow.media.sfxRef ──
            // Q2 FIX: use capturedRowId (identity), NOT shotRows[shotIndex] (position).
            if (data.audioUrl && capturedRowId) {
                const _project = useProjectStore.getState().project;
                if (_project) try {
                    const shotRow = _project.shotRows.find(sr => sr.id === capturedRowId);
                    if (shotRow) {
                        const sfxBlob = await fetch(data.audioUrl).then(r => r.blob());
                        const sfxKey = `shot-sfx:${_project.id}:${capturedRowId}`;
                        await putMediaToBin(sfxBlob, {
                            mediaKey: sfxKey,
                            type: 'shot',
                            label: `${shotRow.beatLabel || `Shot ${shotIndex + 1}`} — SFX`,
                            shotRowId: capturedRowId,
                        });
                        updateShotRow(capturedRowId, {
                            media: { ...shotRow.media, sfxRef: sfxKey },
                        });
                    }
                } catch (bridgeErr) {
                    // Loud (H-RUN-109): never a green "ready" for a sound that isn't in the vault.
                    throw new Error(`The sound effect was made but couldn\u2019t be saved \u2014 it would be lost on reload (${bridgeErr instanceof Error ? bridgeErr.message : String(bridgeErr)}). Try again.`);
                }
            }

            onToast?.(`SFX ready for Shot ${shotIndex + 1}`, 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'SFX generation failed';
            onToast?.(msg, 'error');
        }
    }, [motionStates, updateMotion, onToast, orderedShots]);

    // ─── Talking Head lip-sync (Phase 5 — routes through /api/generate-talking-head) ───
    const handleGenerateTalkingHead = useCallback(async (shotIndex: number) => {
        const state = motionStates.find(s => s.shotIndex === shotIndex);
        if (!state?.audioUrl) {
            onToast?.('Generate voice audio first', 'warning');
            return;
        }

        const shot = orderedShots.find(s => s.shotIndex === shotIndex);
        if (!shot) return;

        try {
            // The ONE lip-sync action (lib/performance-actions) — the AD's lipsync calls the same function.
            // GRID-GAPS: the card names the decided cell (engine · provider · length · price) BEFORE the run, and
            // only the click runs it — the shot's engine pick (state.lipsyncEngine) or best available.
            const { lipSync, decideLipSync, lipsyncRunId } = await import('@/lib/performance-actions');
            const ask = { imageUrl: shot.approvedImageUrl ?? undefined, audioUrl: state.audioUrl, engine: state.lipsyncEngine,
                ...(shot.shotRowId ? { choicesRunId: lipsyncRunId(shot.shotRowId) } : {}) };
            const { cell, seconds } = await decideLipSync(ask);
            if ('error' in cell) throw new Error(cell.error);
            if (!(await askConfirm({ message: `Lip-sync Shot ${shotIndex + 1}: ${cell.quote}${cell.usd == null ? ' — it runs only if you click Make it.' : ''}`, okLabel: 'Make it' }))) return;
            updateMotion(shotIndex, { talkingHeadStatus: 'generating', talkingHeadUrl: null });
            onToast?.(`Generating talking head for Shot ${shotIndex + 1} with ${cell.words}...`, 'info');
            const data = await lipSync({ ...ask, engine: cell.cellId, seconds });

            // The record of what ran (GPU: the settings + the words the encoder read; a cloud engine: the words sent).
            const { madeWithRows } = await import('@/lib/maker-readback');
            updateMotion(shotIndex, { talkingHeadUrl: data.videoUrl, talkingHeadStatus: 'done',
                talkingHeadWords: madeWithRows(data.madeWith, { typed: '', sent: '', rewrites: [] }) });
            onToast?.(`Talking head ready for Shot ${shotIndex + 1}`, 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Talking head generation failed';
            updateMotion(shotIndex, { talkingHeadStatus: 'error' });
            onToast?.(msg, 'error');
        }
    }, [motionStates, orderedShots, updateMotion, onToast]);

    // ─── Performance Transfer (Phase 6) ───
    const handlePerformanceUpload = useCallback(async (shotIndex: number, file: File) => {
        try {
            const reader = new FileReader();
            reader.onload = () => {
                setPerformanceVideos(prev => ({ ...prev, [shotIndex]: reader.result as string }));
                onToast?.('Performance reference uploaded', 'success');
            };
            reader.readAsDataURL(file);
        } catch {
            onToast?.('Upload failed', 'error');
        }
    }, [onToast]);

    const handlePerformanceRemove = useCallback((shotIndex: number) => {
        setPerformanceVideos(prev => {
            const next = { ...prev };
            delete next[shotIndex];
            return next;
        });
    }, []);

    const handleGeneratePerfTransfer = useCallback(async (shotIndex: number) => {
        const shot = orderedShots.find(s => s.shotIndex === shotIndex);
        const drivingVideo = performanceVideos[shotIndex];
        const characterImage = shot?.approvedImageUrl;

        if (!drivingVideo) {
            onToast?.('Upload a performance reference video first', 'warning');
            return;
        }
        if (!characterImage) {
            onToast?.('Generate or upload a character image first', 'warning');
            return;
        }

        setGeneratingPerfTransfer(prev => ({ ...prev, [shotIndex]: true }));

        try {
            const state = motionStates.find(s => s.shotIndex === shotIndex);
            // VIDEO-GRID: THE video decider picks the perf-transfer engine (no panel pick = best available, named on
            // the card line BEFORE the run). Length = the driving clip's real length when it can be read.
            const drivingSeconds = (await probeMedia(drivingVideo, 'video')).duration;
            const cell = await videoCell({ job: 'video-to-video', ability: 'performance-transfer',
                seconds: drivingSeconds && drivingSeconds > 0 ? drivingSeconds : state?.duration || 5, resolution: '720p' });
            if ('error' in cell) throw new Error(cell.error);
            onToast?.(`Shot ${shotIndex + 1} performance transfer: ${videoCellLine(cell)} — making it now.`, 'info');
            // The ONE performance-transfer action (lib/performance-actions) — the canvas node and the AD use it too.
            // It sends exactly the cell and refuses a clip from another engine (ranAnotherCell).
            const { transferPerformance } = await import('@/lib/performance-actions');
            const data = await transferPerformance({ cell, drivingVideoUrl: drivingVideo, characterImageUrl: characterImage, prompt: shot?.shotLabel || '', task: 'muybridge' });

            updateMotion(shotIndex, { videoUrl: data.videoUrl, status: 'done' });
            onToast?.(`Performance transfer ready for Shot ${shotIndex + 1}`, 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Performance transfer failed';
            onToast?.(msg, 'error');
        } finally {
            setGeneratingPerfTransfer(prev => ({ ...prev, [shotIndex]: false }));
        }
    }, [orderedShots, performanceVideos, motionStates, updateMotion, onToast]);

    // ─── Duplicate Clip (Phase 7) ───
    const handleDuplicateClip = useCallback((shotIndex: number) => {
        const sourceShot = orderedShots.find(s => s.shotIndex === shotIndex);
        const sourceMotion = motionStates.find(s => s.shotIndex === shotIndex);
        if (!sourceShot || !sourceMotion) return;

        // Create new shot index — unique
        const maxIndex = Math.max(...orderedShots.map(s => s.shotIndex), 0);
        const newIndex = maxIndex + 1;

        // Duplicate the approved shot entry
        const newShot: ApprovedShot = {
            ...sourceShot,
            shotIndex: newIndex,
            shotLabel: `${sourceShot.shotLabel} (copy)`,
        };

        // Copy MuybridgeState but clear generated outputs
        const newMotion: MuybridgeState = {
            ...sourceMotion,
            shotIndex: newIndex,
            videoUrl: null,
            audioUrl: null,
            sfxUrl: null,
            talkingHeadUrl: null,
            talkingHeadStatus: 'idle',
            status: 'idle',
            clipHistory: [],
            activeClip: -1,
            lastVideoProvider: undefined,
        };

        // Insert after source
        const insertIdx = orderedShots.findIndex(s => s.shotIndex === shotIndex);
        setOrderedShots(prev => {
            const next = [...prev];
            next.splice(insertIdx + 1, 0, newShot);
            return next;
        });
        setMotionStates(prev => [...prev, newMotion]);

        onToast?.(`Duplicated Shot ${shotIndex + 1} → Shot ${newIndex + 1}`, 'info');
    }, [orderedShots, motionStates, onToast]);

    // ─── Remove Clip ───
    const handleRemoveClip = useCallback((shotIndex: number) => {
        setOrderedShots(prev => prev.filter(s => s.shotIndex !== shotIndex));
        setMotionStates(prev => prev.filter(s => s.shotIndex !== shotIndex));
        onToast?.(`Removed Shot ${shotIndex + 1}`, 'info');
    }, [onToast]);

    // ─── Import Shot (create full shot card from an imported image) ───
    const handleImportShot = useCallback((imageDataUrl: string, label?: string) => {
        const maxIndex = Math.max(...orderedShots.map(s => s.shotIndex), 0);
        const newIndex = maxIndex + 1;

        const newShot: ApprovedShot = {
            shotIndex: newIndex,
            shotLabel: label || `Imported Shot ${newIndex + 1}`,
            approvedImageUrl: imageDataUrl,
            versionLetter: 'A',
        };

        const newMotion: MuybridgeState = {
            ...DEFAULT_MUYBRIDGE_STATE,
            shotIndex: newIndex,
        };

        setOrderedShots(prev => [...prev, newShot]);
        setMotionStates(prev => [...prev, newMotion]);
        onToast?.(`Imported image as Shot ${newIndex + 1}`, 'success');
    }, [orderedShots, onToast]);

    /* ── GOLD = the timeline: the ONE order door, TWO callers (t_40cabfd0). ──
       This panel OWNS `orderedShots` — the timeline (video track 1, by start
       time) — so it is the one place that can actually rewrite it. Both doors
       run `applyTimelineRequest` (muybridge-wiring.ts):
         · the canvas / timeline UI (drag a clip, draw or delete a gold cable)
           calls `applyTimelineOrder` directly;
         · the 1st AD calls the SAME function through the handle registered below
           (`registerTimelineOrderSetter` → `getTimelineOrderSetter`).
       Identity is `shotIndex`, never array position. A refused request returns
       `ok:false` + a plain reason — never a silent no-op (house law). */
    const orderedShotsRef = useRef(orderedShots);
    orderedShotsRef.current = orderedShots;
    // The approved prop as a ref, so `applyTimelineOrder` (registered ONCE on mount) can read the
    // current list without taking it as a dep and re-registering the door on every storyboard change.
    const approvedShotsRef = useRef(approvedShots);
    approvedShotsRef.current = approvedShots;

    const applyTimelineOrder = useCallback((req: TimelineOrderRequest) => {
        // t_fe4e1d17 DROPPING A CLIP: a gold cable to a card NOT yet on the timeline puts that
        // shot ON it, right after the source. The door needs the shot RECORD to insert (the
        // panel owns `orderedShots`), so fill it in from the approved list when the target is
        // missing — the caller only speaks indices.
        let filled = req;
        if (req.mode === 'putAfter' && req.entry === undefined) {
            const onTimeline = orderedShotsRef.current.some(s => s.shotIndex === req.to);
            if (!onTimeline) {
                const offShot = approvedShotsRef.current.find(s => s.shotIndex === req.to);
                if (offShot) filled = { ...req, entry: offShot };
            }
        }
        const res = applyTimelineRequest(orderedShotsRef.current, filled);
        if (res.ok) {
            // Update the ref NOW, not on the next render: the AD reads the order straight back to
            // check the move landed (change check). Live 2026-10-26 it read the OLD order and
            // reported a failure for a move that had worked.
            orderedShotsRef.current = res.order as typeof orderedShotsRef.current;
            setOrderedShots(res.order);
        }
        return res;
    }, []) as (req: TimelineOrderRequest) => import('./muybridge-wiring').TimelineOrderResult<{ shotIndex: number }>;

    useEffect(() => {
        registerTimelineOrderSetter(applyTimelineOrder);
        return () => registerTimelineOrderSetter(null);
    }, [applyTimelineOrder]);
    useEffect(() => {
        registerPlayOrderReader(() => orderedShotsRef.current.map((s) => ({ shotIndex: s.shotIndex, shotRowId: s.shotRowId, shotLabel: s.shotLabel })));
        return () => registerPlayOrderReader(null);
    }, []);

    // ─── Camera Transfer ───
    const TRANSFER_KEYS: (keyof MuybridgeState)[] = [
        'cameraMotion', 'motionIntensity', 'motionCurve', 'cameraNoise', 'seed', 'duration',
    ];

    const handleStartTransfer = useCallback((shotIndex: number) => {
        if (transferSourceIndex === shotIndex) {
            setTransferSourceIndex(null);
            onToast?.('Camera Transfer cancelled', 'info');
        } else {
            setTransferSourceIndex(shotIndex);
            onToast?.(`Transfer mode: click a target shot to paste settings from Shot ${shotIndex + 1}`, 'info');
        }
    }, [transferSourceIndex, onToast]);

    const handleApplyTransfer = useCallback((targetShotIndex: number) => {
        if (transferSourceIndex === null) return;
        const source = motionStates.find(s => s.shotIndex === transferSourceIndex);
        if (!source) return;

        const updates: Partial<MuybridgeState> = {};
        for (const key of TRANSFER_KEYS) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (updates as any)[key] = source[key];
        }
        updateMotion(targetShotIndex, updates);
        onToast?.(`Settings pasted to Shot ${targetShotIndex + 1}`, 'success');
    }, [transferSourceIndex, motionStates, updateMotion, onToast]);

    const handleApplyTransferAll = useCallback(() => {
        if (transferSourceIndex === null) return;
        const source = motionStates.find(s => s.shotIndex === transferSourceIndex);
        if (!source) return;

        const updates: Partial<MuybridgeState> = {};
        for (const key of TRANSFER_KEYS) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (updates as any)[key] = source[key];
        }

        motionStates.forEach(s => {
            if (s.shotIndex !== transferSourceIndex) {
                updateMotion(s.shotIndex, updates);
            }
        });

        setTransferSourceIndex(null);
        onToast?.(`Settings applied to all ${motionStates.length - 1} shots`, 'success');
    }, [transferSourceIndex, motionStates, updateMotion, onToast]);

    // ─── Scene grouping (Phase 8) ───
    // Fix: Route through project-store's updateScene (persists + emits scene_updated).
    // Previously relied on onScenesChange prop that ReviewPage never passes → early-return
    // → controlled inputs frozen (ambient/music prompts, volume sliders all rejected input).
    const handleUpdateScene = useCallback((sceneId: string, updates: Partial<StoryScene>) => {
        // Primary: persist to store (Object.assign handles extra audio fields)
        useProjectStore.getState().updateScene(sceneId, updates as any);
        // Secondary: notify parent if it listens (optional — ReviewPage doesn't)
        if (scenes && onScenesChange) {
            const updated = scenes.map(s =>
                s.id === sceneId ? { ...s, ...updates } : s
            );
            onScenesChange(updated);
        }
    }, [scenes, onScenesChange]);

    // Group shots by scene for the timeline

    // ─── Drag handlers ───



    // ─── Hydrate motionStates from IndexedDB / CDN on mount ───
    // When the page reloads, motionStates are empty. This effect checks
    // project.shotRows[].media for videoCdnUrl (preferred) or videoRef (local fallback)
    // and restores playable URLs into motionStates.
    const hydrationRan = useRef(false);
    useEffect(() => {
        if (hydrationRan.current) return;
        const project = useProjectStore.getState().project;
        if (!project?.shotRows?.length || !orderedShots.length) return;
        hydrationRan.current = true;

        (async () => {
            let hydrated = 0;
            for (const shot of orderedShots) {
                // A1c: look up by identity, not display position. orderedShots is display order;
                // project.shotRows is store order — indexing one by the other's index lands on the wrong shot.
                const shotRow = shot.shotRowId
                    ? project.shotRows.find(r => r.id === shot.shotRowId)
                    : project.shotRows[shot.shotIndex]; // legacy fallback (shots without shotRowId)
                const videoCdnUrl = shotRow?.media?.videoCdnUrl;
                const videoRef = shotRow?.media?.videoRef;
                if (!videoCdnUrl && !videoRef) continue;

                // Skip if already has a video URL
                const existing = motionStates.find(s => s.shotIndex === shot.shotIndex);
                if (existing?.status === 'done' && existing.videoUrl) continue;

                try {
                    // Prefer CDN URL (cross-device, no storage pressure)
                    // Fall back to IndexedDB blob (local cache)
                    const url = videoCdnUrl
                        || (videoRef && await resolveMediaUrl(videoRef))
                        || null;

                    if (url) {
                        updateMotion(shot.shotIndex, {
                            status: 'done',
                            videoUrl: url,
                            errorMessage: '',
                            lastVideoProvider: videoCdnUrl ? 'cdn' : 'media-store',
                        });
                        hydrated++;
                    }
                } catch (e) {
                    console.warn(`[Muybridge] Hydration failed for shot ${shot.shotIndex}:`, e);
                }
            }
            if (hydrated > 0) {
                DEBUG_MUYBRIDGE && console.log(`[Muybridge] Hydrated ${hydrated} videos from CDN / IndexedDB`);
            }
        })();
    }, [orderedShots]); // eslint-disable-line react-hooks/exhaustive-deps

    const hasAnyMedia = approvedShots.length > 0 || !!timelineHasClips;

    // #95 edit-first: the horse only shows while the film has NO media at all — no
    // storyboard pictures AND an empty timeline (no clips on any track). The moment
    // either exists, fall through to the normal canvas (MuybridgeNodeGraph copes with
    // zero shots on its own — see the orderedShots.length===0 guard in that file).
    if (!hasAnyMedia) {
        const shownCount = shotsWithImages ?? approvedShots.length;
        return (
            <div className="muybridge-empty">
                <img src="/muybridge-horse.gif" alt="Muybridge galloping horse" style={{ width: '120px', height: 'auto', opacity: 0.85, filter: 'sepia(0.3)' }} />
                <h3>Muybridge</h3>
                <p>
                    Generate pictures in the Storyboard, or open the editor and bring in your own footage.
                    {!!totalShots && <><br /><strong>{shownCount}/{totalShots}</strong> shots have images.</>}
                </p>
            </div>
        );
    }

    // #64: generatedClips/totalClips moved to floating chrome in MuybridgeNodeGraph
    const generatedClips = motionStates.filter(s => s.status === 'done').length;
    const totalClips = motionStates.length;

    // M3.2s: removed continuous render diagnostic (was TODO to remove after verifying video display)

    return (
        <div className="vpb-container vpb-container--single-viewport">
            {/* Node graph is Muybridge's only view (Timeline deleted — owner decision). */}
            <MuybridgeNodeGraph
                orderedShots={orderedShots}
                motionStates={motionStates}
                transitionStates={transitionStates}
                shots={shots}
                scenes={scenes}
                chainBreaks={chainBreaks}
                cssAspect={cssAspect}
                transferSourceIndex={transferSourceIndex}
                performanceVideos={performanceVideos}
                generatingPerfTransfer={generatingPerfTransfer}
                labelMap={labelMap}
                onUpdateMotion={updateMotion}
                onGenerate={handleGenerateMotion}
                onGenerateKeyframed={handleGenerateKeyframed}
                onRetake={handleRetake}
                onGenerateVoice={handleGenerateVoice}
                onGenerateSfx={handleGenerateSfx}
                onGenerateTalkingHead={handleGenerateTalkingHead}
                onFocus={handleFocusShot}
                onStartTransfer={handleStartTransfer}
                onApplyTransfer={handleApplyTransfer}
                onApplyTransferAll={handleApplyTransferAll}
                onDuplicate={handleDuplicateClip}
                onRemove={handleRemoveClip}
                onPerformanceUpload={handlePerformanceUpload}
                onPerformanceRemove={handlePerformanceRemove}
                onGeneratePerfTransfer={handleGeneratePerfTransfer}
                onToggleChainBreak={toggleChainBreak}
                // The canvas's ONE yes/no door (the gold-cable delete: "Take shot B off the timeline?").
                // Same StoryTown box the canvas falls back to — never window.confirm.
                onConfirm={(question) => askConfirm({ message: question, okLabel: 'Take off', danger: true })}
                onSequenceChange={(shotIndices) => {
                    // Rewire = re-edit (t_b6b33bef): pure helper so the
                    // rewire→reorder contract is unit-tested end-to-end.
                    //
                    // t_fe4e1d17 DROPPING A CLIP: the canvas may name a shot that is NOT yet on
                    // the timeline (a gold cable drawn to a card that has no clip — that is how the
                    // shot GETS on the timeline). `applySequenceOrder` only reorders existing
                    // entries, so such a shot would be silently dropped. Materialize it first from
                    // the approved list (identity by `shotRowId`, never array position) and let the
                    // order put it right where the canvas said.
                    setOrderedShots(prev => {
                        const have = new Set(prev.map(s => s.shotRowId || `legacy:${s.shotIndex}`));
                        const adds: ApprovedShot[] = [];
                        for (const idx of shotIndices) {
                            const shot = approvedShotsRef.current.find(s => s.shotIndex === idx);
                            if (!shot) continue;
                            const id = shot.shotRowId || `legacy:${shot.shotIndex}`;
                            if (have.has(id)) continue;
                            have.add(id);
                            adds.push(shot);
                        }
                        return applySequenceOrder([...prev, ...adds], shotIndices);
                    });
                }}
                onImportShot={handleImportShot}
                onReorder={(fromIdx, toIdx) => {
                    // GOLD = the timeline (t_40cabfd0): the drag runs the SAME
                    // order door the canvas and the AD use — never a second copy
                    // of the reorder. The canvas re-draws its gold cables from
                    // the new `orderedShots` at once.
                    applyTimelineOrder({ mode: 'move', fromIndex: fromIdx, toIndex: toIdx });
                }}
                // ComfyUI settings for bottom toolbar
                isComfyProvider={isComfyProvider}
                comfyQuality={comfyQuality}
                comfyFidelity={comfyFidelity}
                comfySteps={comfySteps}
                comfySeed={comfySeed}
                comfyLoraStrength={comfyLoraStrength}
                onComfyQualityChange={setComfyQuality}
                onComfyFidelityChange={setComfyFidelity}
                onComfyStepsChange={setComfySteps}
                onComfySeedChange={setComfySeed}
                onComfyLoraStrengthChange={setComfyLoraStrength}
                comfyUpscale={comfyUpscale}
                onComfyUpscaleChange={setComfyUpscale}
                comfyFp8={comfyFp8}
                onComfyFp8Change={setComfyFp8}
                // Floating chrome props
                selectedVideoProvider={selectedVideoProvider}
                videoProviders={videoProviders}
                videoProvidersLoaded={videoProvidersLoaded}
                onVideoProviderChange={selectVideoProvider}
                selectedResolution={selectedResolution}
                onResolutionChange={setSelectedResolution}
                selectedAspectRatio={selectedAspectRatio}
                onAspectRatioChange={setSelectedAspectRatio}
                generatedClips={generatedClips}
                totalClips={totalClips}
                useFrameAnchor={useFrameAnchor}
                onToggleFrameAnchor={() => setUseFrameAnchor(!useFrameAnchor)}
                onUpdateScene={handleUpdateScene}
                availableDurations={currentDurations}
                onToast={onToast}
            />

            {/* #64: Scene Audio drawer KILLED — replaced by Scene Audio node (§4) */}

            {/* Focus Overlay — renders as portal at body level */}
            {focusedShotIndex !== null && (() => {
                const focusedShot = orderedShots.find(s => s.shotIndex === focusedShotIndex);
                const focusedMotion = motionStates.find(s => s.shotIndex === focusedShotIndex);
                if (!focusedShot || !focusedMotion) return null;
                return (
                    <MuybridgeFocusOverlay
                        shotIndex={focusedShot.shotIndex}
                        shotLabel={focusedShot.shotLabel}
                        shotCode={focusedShot.shotRowId ? labelMap.get(focusedShot.shotRowId) : undefined}
                        approvedImageUrl={focusedShot.approvedImageUrl}
                        versionLetter={focusedShot.versionLetter}
                        shotRowId={focusedShot.shotRowId}
                        state={focusedMotion}
                        onChange={(updates) => updateMotion(focusedShotIndex, updates)}
                        onGenerate={() => handleGenerateMotion(focusedShotIndex)}
                        onRetake={(note) => handleRetake(focusedShotIndex, note)}
                        onGenerateVoice={() => handleGenerateVoice(focusedShotIndex)}
                        onGenerateSfx={() => handleGenerateSfx(focusedShotIndex)}
                        availableDurations={currentDurations}
                        onClose={() => setFocusedShotIndex(null)}
                    />
                );
            })()}

            {/* FloatingChatBar (press-T chat) DELETED — the 1st AD opens from its own button. */}
        </div>
    );
}
