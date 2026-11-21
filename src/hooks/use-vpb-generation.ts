'use client';

import { startJob, finishJob, failJob } from '@/stores/job-status-store';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
    ImageProviderConfig,
    GeneratedImage,
    DEFAULT_VISUAL_STYLE,
    ShotImageState,
    ShotImageStatus,
    ShotVideoState,
    ShotFraming,
    ShotAngle,
    platformToAspectRatio,
    detectAngle,
    ANGLE_LEGACY,
    FRAMING_SCALE,
    ANGLE_SCALE,
} from '@/lib/imageTypes';
import { Shot } from '@/lib/types';
import type { ShotDisplayInput } from '@/lib/shot-display';
import { getShotId, getShotPrompt, resolveFraming, framingToSlider } from '@/lib/shot-display';
import { getProviderConfig, UserProviderConfig } from '@/lib/providerStore';
import { isUnseenVoice } from '@/lib/character-kind';
import { GeneratedConcept } from '@/lib/types';
// imageCache removed — legacy dead code. media-store.ts handles all persistence.
import { VisualPackAssetIndex } from '@/lib/visualPackMatcher';
import { autoSaveShotImage, syncVpbStates, registerVpbTakeShower, getVpbTakeShower, type VpbTakeShower } from './use-auto-save';
import { getCachedMediaUrl } from '@/lib/media-url-cache';
// Slice 7.7: wizard-store import removed (was unused)
import { useBibleStore } from '@/stores/bible-store';
import { useProjectStore } from '@/stores/project-store';
import { useOutputTarget } from '@/stores/output-target-store';
import { targetToImageSize } from '@/lib/resolution-floor';
import { filmPictureSize, shotPictureSizePin } from '@/lib/image-tools/picture-cell';
import { clientPipelineError, clientPipelineStart, clientPipelineDone } from '@/lib/pipeline-client';
import { appToast } from '@/hooks/use-app-toast';
import { askConfirm } from '@/components/ui/confirm-host';
import { markUndoable, unmarkUndoable, reportUndo, type UndoSystem } from '@/lib/undo/undo-order';
// prompt-compiler is called client-side via dynamic import in generateShotImage()
import { MediaKey } from '@/lib/schema';

// ── Extracted helpers ──
import { GENERATION_TIMEOUT_MS, LOCAL_GENERATION_TIMEOUT_MS, STUCK_WATCHDOG_MS, WATCHDOG_INTERVAL_MS, ORBIT_DESCRIPTIONS, NO_TEXT_SUFFIX } from './vpb-prompt-assembly';
import { downloadImage, downloadAllImages as downloadAllImagesHelper, exportStoryboardPdf as exportStoryboardPdfHelper } from './vpb-export';
// vpb-shot-management removed — state auto-syncs by shotRowId (Q2 foundation)
import { resolveAndCompress } from './vpb-resolve';
import { useVideoGeneration } from './vpb-video-generation';
import { cleanMentionsFromPrompt } from './vpb-bible-refs';
import { useShotPictureStates } from './use-shot-picture-states';
import type { BibleRef } from './vpb-bible-refs';
import { composeForPicture, openStopFix } from '@/lib/shot-description/write';
import { bell } from '@/stores/error-log-store';
import { KEEP_SET_LINE } from '@/lib/shot-description/facts';
import { setLineFor, isIngredientOn, castIngredientId } from '@/lib/shot-ingredients';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { getFilmLook } from '@/stores/look-store';
import { planLook } from '@/lib/look-apply';
import { runWorkflow } from '@/lib/ai/comfyui-client';
import { projectFrameSize } from '@/components/look/look-frame';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { notifyNoImageEngine } from '@/lib/image-engine';
import { resolveImageEngine } from '@/components/vpb/ImageEngineSelect';
import { pickedModelOptions } from '@/lib/picture-settings';
import { takeModelFromResponse, type TakeModelRecord } from '@/lib/shot-take-model';
import { useImageEngine } from '@/stores/image-engine-store';
import { snapshotShotsForUndo, type ClearedShotSnapshot } from './vpb-scene-clear-door';
import { restoreDeletedShot, type DeletedShotSnapshot } from './vpb-shot-delete-door';
import { LINE_SIZES, promptSizeOf, fillSizeWords, sizeFillOf, sizeInfo } from '@/lib/coverage/lining';
import { pictureCastStop } from '@/lib/coverage/scene-check';

/** Unified undo step for storyboard — either a scene clear or a shot delete. */
export type StoryboardUndoStep =
    | { kind: 'clear'; snapshot: ClearedShotSnapshot[] }
    | { kind: 'delete'; snapshot: DeletedShotSnapshot };

// resolveToBase64, resolveToBase64AsDataUri, resolveToDataUrl → vpb-resolve.ts

// ── ShotRow (schema.Framing / CameraAngleId) → prompt-compiler override strings ──
// The card's always-visible Size·Angle·Lens row writes the SAME schema enums the
// Writer's Room shot list uses (ShotListPanel.tsx); these maps translate those
// enums into the strings prompt-compiler's FRAMING_NORMALIZE/ANGLE_NORMALIZE expect.
// C15: built from THE size table (lib/coverage/lining.ts) — every saved size → the compiler's nearest
// size; sizes the compiler has no words for also carry their own proven sentence (C18), see promptSizeOf/fillSizeWords.
const FRAMING_ENUM_TO_OVERRIDE: Record<string, string> = Object.fromEntries(
    LINE_SIZES.map((s) => [s.framing, promptSizeOf(s.framing).size]),
);
const ANGLE_ID_TO_OVERRIDE: Record<string, string> = {
    'eye-level': 'eye-level', high: 'high', low: 'low', dutch: 'dutch',
    overhead: 'overhead', worm: 'worms-eye',
};

interface ComfyUIStatus {
    connected: boolean;
    url: string;
    error?: string;
}

export interface VpbGenerationProps {
    shotList: ShotDisplayInput[];
    conceptTitle: string;
    concept?: GeneratedConcept;
    platform: string;
    /** Aspect ratio chosen by the TOP format selector — authoritative when set,
     *  overriding the legacy platform-derived ratio. */
    aspectRatioOverride?: string | null;
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;
    locationContext?: string;
    visualTone?: string;
    timeOfDay?: string;
    messageType?: string;
    municipalityName?: string;
    onStateSync?: (data: { shotStates: unknown[]; videoStates: unknown[] }) => void;
}

export interface VpbGenerationState {
    providers: ImageProviderConfig[];
    shotStates: ShotImageState[];
    videoStates: ShotVideoState[];
    activeProvider: ImageProviderConfig | undefined;
    isLocal: boolean;
    aspectRatio: string;
    cssAspect: string;
    loadingProviders: boolean;
    generatingAll: boolean;
    generatingAllVideos: boolean;
    userConfig: UserProviderConfig;
    approvedCount: number;
    generatedCount: number;
    videoGeneratedCount: number;
    hasAnyImages: boolean;
    hasAnyVideos: boolean;
    exportProgress: { percent: number; label: string } | null;
    stitchStatus: 'idle' | 'stitching' | 'done' | 'error';
    stitchedVideoUrl: string | null;
    regenFeedback: Record<number, string>;
    showRegenInput: Record<number, boolean>;
    lightboxUrl: string | null;
    lightboxShotIndex: number;
    visualPackIndex: VisualPackAssetIndex;
    providerOverrideId: string | null;
    modelOverrideId: string | undefined;
    shotStatesRef: React.MutableRefObject<ShotImageState[]>;
    readShotImageUrl: (shotRowId: string) => string | undefined;
}

export interface VpbGenerationActions {
    generateShotImage: (shotIndex: number, overridePrompt?: string) => Promise<void>;
    generateAllShots: () => Promise<void>;
    generateSceneShots: (shotIndices: number[]) => Promise<void>;
    generateShotVideo: (shotIndex: number) => Promise<void>;
    generateAllVideos: () => Promise<void>;
    updateShotStatus: (shotIndex: number, status: ShotImageStatus) => void;
    updateShotFraming: (shotIndex: number, framing: ShotFraming) => void;
    updateShotAngle: (shotIndex: number, angle: ShotAngle) => void;
    setShotStates: React.Dispatch<React.SetStateAction<ShotImageState[]>>;
    setVideoStates: React.Dispatch<React.SetStateAction<ShotVideoState[]>>;
    setRegenFeedback: React.Dispatch<React.SetStateAction<Record<number, string>>>;
    setShowRegenInput: React.Dispatch<React.SetStateAction<Record<number, boolean>>>;
    setLightboxUrl: React.Dispatch<React.SetStateAction<string | null>>;
    setLightboxShotIndex: React.Dispatch<React.SetStateAction<number>>;
    setExportProgress: React.Dispatch<React.SetStateAction<{ percent: number; label: string } | null>>;
    setStitchStatus: React.Dispatch<React.SetStateAction<'idle' | 'stitching' | 'done' | 'error'>>;
    setStitchedVideoUrl: React.Dispatch<React.SetStateAction<string | null>>;
    setProviderOverride: (providerId: string | null, modelId?: string) => void;
    downloadImage: (dataUrl: string, filename: string) => void;
    downloadAllImages: () => void;
    exportStoryboardPdf: () => void;
    // Shot management — insertShot/removeShot/reorderShot REMOVED (Q2).
    // State auto-syncs from shotList prop via ID matching.
    orbitRegenerate: (shotIndex: number, direction: string) => void;
    clearAllImages: () => void;
    clearSceneImages: (shotRowIds: string[]) => void;
    undoClearScene: () => void;
    undoDeleteShot: () => void;
    /** Lazy video hydration — call when a shot becomes visible */
    hydrateVideoForShot: (shotIndex: number) => Promise<void>;
    /** O(1) lookup by shotRowId — the render uses this instead of array index */
    shotStateById: Map<string, ShotImageState>;
    /** O(1) lookup for video state by shotRowId — mirrors shotStateById */
    videoStateById: Map<string, ShotVideoState>;
    /** Unified undo stack for storyboard — both clears and deletes */
    storyboardUndoStack: React.MutableRefObject<StoryboardUndoStep[]>;
    /** Undo door markers */
    markUndoable: (system: UndoSystem) => void;
    unmarkUndoable: (system: UndoSystem) => void;
}

export function useVpbGeneration(props: VpbGenerationProps): VpbGenerationState & VpbGenerationActions {
    const {
        shotList, conceptTitle, platform, onToast,
        locationContext, visualTone, timeOfDay, onStateSync,
        aspectRatioOverride,
    } = props;

    // ─── State ───
    const [providers, setProviders] = useState<ImageProviderConfig[]>([]);
    const [comfyStatus, setComfyStatus] = useState<ComfyUIStatus | null>(null);
    const [shotStates, setShotStates] = useState<ShotImageState[]>([]);
    const [loadingProviders, setLoadingProviders] = useState(true);
    const [generatingAll, setGeneratingAll] = useState(false);
    const [userConfig, setUserConfig] = useState<UserProviderConfig>(() => getProviderConfig());
    const [failoverNotified, setFailoverNotified] = useState(false);
    const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
    const [lightboxShotIndex, setLightboxShotIndex] = useState<number>(0);
    const [videoStates, setVideoStates] = useState<ShotVideoState[]>([]);
    const [generatingAllVideos, setGeneratingAllVideos] = useState(false);
    const [regenFeedback, setRegenFeedback] = useState<Record<number, string>>({});
    const [showRegenInput, setShowRegenInput] = useState<Record<number, boolean>>({});
    const [exportProgress, setExportProgress] = useState<{ percent: number; label: string } | null>(null);
    const [stitchStatus, setStitchStatus] = useState<'idle' | 'stitching' | 'done' | 'error'>('idle');
    const [stitchedVideoUrl, setStitchedVideoUrl] = useState<string | null>(null);
    const [visualPackIndex, setVisualPackIndex] = useState<VisualPackAssetIndex>({});
    const [providerOverrideId, setProviderOverrideId] = useState<string | null>(null);
    const [modelOverrideId, setModelOverrideId] = useState<string | undefined>(undefined);

    // Unified undo stack for storyboard — one stack for both clear and delete steps (newest last)
    const storyboardUndoStack = useRef<StoryboardUndoStep[]>([]);

    // Track when each shot entered 'generating' state for watchdog timeout
    const generatingStartTimes = useRef<Map<number, number>>(new Map());

    // Always-current ref for shotStates — avoids stale closures during concurrent generation
    const shotStatesRef = useRef(shotStates);
    useEffect(() => { shotStatesRef.current = shotStates; }, [shotStates]);
    /** Pictures waiting for their shot to come back (shot-delete Ctrl+Z). Keyed by shotRowId. */
    const pendingPictureRestoreRef = useRef(new Map<string, ShotImageState>());

    // Ref to read shot state AFTER React commits (for true after-check in clearSceneWithAsk)
    // Uses the same shotStatesRef - no duplicate needed

    // ─── Derived ───
    const comfyProvider = providers.find((p) => p.id === 'comfyui' && p.available);
    const comfyConnected = userConfig.comfyEnabled && comfyProvider && comfyStatus?.connected;
    const nanoBananaProvider = providers.find((p) => p.id === 'nano-banana' && p.available);
    const googleProvider = providers.find((p) => p.id === 'google' && p.available);
    const preferredCloudProvider = providers.find((p) => p.id === userConfig.preferredCloud && p.available);
    const anyCloudProvider = providers.find((p) => p.available && p.id !== 'comfyui');
    const overrideProvider = providerOverrideId ? providers.find((p) => p.id === providerOverrideId && p.available) : undefined;
    const activeProvider = overrideProvider || (comfyConnected ? comfyProvider : (nanoBananaProvider || googleProvider || preferredCloudProvider || anyCloudProvider));
    const isLocal = !!comfyConnected && !overrideProvider;
    // Job 36: making a picture with no engine is loud — never a silent no-op.
    const warnNoImageEngine = () => notifyNoImageEngine(onToast);
    // Top format selector wins; fall back to the legacy platform-derived ratio.
    const aspectRatio = aspectRatioOverride || platformToAspectRatio(platform);
    const cssAspect = aspectRatio.replace(':', '/');

    // Resolution: the TOP selector (durable useOutputTarget) is authoritative. Mapped to
    // the image-size form (1K/2K/4K) the bridge reads — 2K/4K route to Nano Banana Pro
    // (the only Gemini image model that honors imageSize), so 4K actually renders 4K.
    const outputResolution = useOutputTarget(s => s.target);
    const imageSizeTarget = targetToImageSize(outputResolution);

    const approvedCount = shotStates.filter((s) => s.status === 'approved').length;
    const generatedCount = shotStates.filter((s) => s.status === 'generated' || s.status === 'approved').length;
    const hasAnyImages = shotStates.some((s) => s.image?.url);
    const hasAnyVideos = videoStates.some((s) => s.videoUrl);
    const videoGeneratedCount = videoStates.filter((s) => s.status === 'generated').length;



    // ─── Effects: Provider loading ───
    useEffect(() => {
        setUserConfig(getProviderConfig());
        // Job 36: a key added in Settings → Access takes effect without a reload.
        const refresh = () => setUserConfig(getProviderConfig());
        window.addEventListener('provider-keys-changed', refresh);
        window.addEventListener('storage', refresh);
        return () => {
            window.removeEventListener('provider-keys-changed', refresh);
            window.removeEventListener('storage', refresh);
        };
    }, []);

    useEffect(() => {
        // Build image providers from manifest registry — single source of truth
        // No server round-trip: BYOK keys live in userConfig (localStorage)
        try {
            const imageManifests = PROVIDERS
                // comfyui now has a bridge manifest (Directive #68), but this hook
                // renders it via the richer local entry below (isLocal + negative prompt)
                .filter(m => m.capabilities.includes('text-to-image') && m.id !== 'comfyui')
                .sort((a, b) => a.priority - b.priority);

            const builtProviders: ImageProviderConfig[] = imageManifests.map(m => ({
                id: m.id,
                name: m.name,
                description: m.description || '',
                envKey: m.auth.envVar,
                available: !!(userConfig as unknown as Record<string, unknown>)[m.auth.clientField],
                models: m.models.map(model => ({
                    id: model.id,
                    name: model.name,
                    technicalName: model.technicalName,
                    maxResolution: model.supportedSizes?.[0] || '1024x1024',
                    supportedSizes: model.supportedSizes || ['1024x1024'],
                    supportsNegativePrompt: false,
                    costPerImage: model.costPerUnit,
                })),
            }));

            // Also include ComfyUI (local) — gated on the Run Locally toggle
            if (userConfig.comfyEnabled) {
                builtProviders.unshift({
                    id: 'comfyui',
                    name: 'ComfyUI (Local)',
                    description: 'Self-hosted — FLUX.1 / SDXL with locked LoRAs.',
                    envKey: 'COMFYUI_URL',
                    available: true,
                    isLocal: true,
                    models: [{
                        id: 'civic-standard-v1',
                        name: 'ComfyUI',
                        maxResolution: '1024x1024',
                        supportedSizes: ['1024x576', '576x1024', '1024x1024', '1024x768', '1024x428'],
                        supportsNegativePrompt: true,
                        costPerImage: null,
                    }],
                });
            }

            setProviders(builtProviders.filter(p => p.available));

            // ComfyUI connection check still needs a server round-trip.
            // Directive #68: probe the user's own server URL when configured.
            if (userConfig.comfyEnabled) {
                const statusUrl = userConfig.comfyUrl
                    ? `/api/providers?url=${encodeURIComponent(userConfig.comfyUrl)}`
                    : '/api/providers';
                // GPU-APP-FIXES: the machine's token rides in the header (a gated GPU answers 401 without it).
                import('@/lib/ai/comfyui-client')
                    .then(({ comfyKeyHeaders }) => fetch(statusUrl, { headers: comfyKeyHeaders() }))
                    .then(res => res.json())
                    .then(data => {
                        if (data.comfyui) setComfyStatus(data.comfyui as ComfyUIStatus);
                    })
                    .catch(() => { /* ComfyUI status check is best-effort */ });
            }

            setLoadingProviders(false);
        } catch {
            setLoadingProviders(false);
            appToast.error('Failed to load AI providers', 'Check your API keys in Settings');
        }
    }, [userConfig]);

    // ─── Visual pack ───
    useEffect(() => {
        fetch('/api/visual-pack')
            .then((res) => res.json())
            .then((data) => {
                if (data.assets) {
                    setVisualPackIndex(data.assets);
                    if (data.totalImages > 0) {
                        console.log(`[VisualPack] Loaded ${data.totalImages} reference images across ${data.categoryCount} categories`);
                    }
                }
            })
            .catch((err) => {
                console.warn('[VisualPack] Failed to load reference images:', err);
            });
    }, []);

    // ─── On mount: reset any shots stuck in 'generating' (e.g. after hot-reload) ───
    useEffect(() => {
        const resetStuck = () => {
            setShotStates((prev) => {
                const hasStuck = prev.some((s) => s.status === 'generating');
                if (!hasStuck) return prev; // no change → no re-render
                return prev.map((s) =>
                    s.status === 'generating' ? { ...s, status: 'idle' as ShotImageStatus, error: 'Cancelled (page reloaded)' } : s
                );
            });
            setVideoStates((prev) => {
                const hasStuck = prev.some((s) => s.status === 'generating');
                if (!hasStuck) return prev; // no change → no re-render
                return prev.map((s) =>
                    s.status === 'generating' ? { ...s, status: 'idle' as const, error: 'Cancelled (page reloaded)' } : s
                );
            });
            setGeneratingAll(false);
            setGeneratingAllVideos(false);
            generatingStartTimes.current.clear();
        };
        // Run immediately (catches any existing state)
        resetStuck();
        // Run again after 1.5s to catch states restored asynchronously from saved project
        const delayed = setTimeout(resetStuck, 1500);
        return () => clearTimeout(delayed);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ─── Watchdog: periodically reset shots stuck in 'generating' too long ───
    useEffect(() => {
        const interval = setInterval(() => {
            const now = Date.now();
            const stuckIndices: number[] = [];
            generatingStartTimes.current.forEach((startTime, shotIndex) => {
                if (now - startTime > STUCK_WATCHDOG_MS) {
                    stuckIndices.push(shotIndex);
                }
            });
            if (stuckIndices.length > 0) {
                console.warn('[VPB Watchdog] Resetting stuck shots:', stuckIndices);
                setShotStates((prev) =>
                    prev.map((s) =>
                        stuckIndices.includes(s.shotIndex) && s.status === 'generating'
                            ? { ...s, status: 'error' as ShotImageStatus, error: 'Generation timed out — the provider did not respond. Try again.' }
                            : s
                    )
                );
                stuckIndices.forEach((idx) => generatingStartTimes.current.delete(idx));
                setGeneratingAll(false);
            }
        }, WATCHDOG_INTERVAL_MS);
        return () => clearInterval(interval);
    }, []);

    // ─── Initialize / sync shot states (Q2: ID-keyed) ───
    // Matches existing state to shots by shotRowId (= Shot.shotId = ShotRow.id).
    // On reorder: shotList changes order but IDs stay → each shot finds its state.
    // On insert: new shot has new ID → gets fresh idle state.
    // On delete: removed shot’s state drops out of the map.
    useEffect(() => {
        setShotStates((prev) => {
            // Build lookup of existing state by shotRowId for O(1) matching
            const prevById = new Map<string, ShotImageState>();
            for (const s of prev) {
                if (s.shotRowId) prevById.set(s.shotRowId, s);
            }

            let changed = false;
            const next = shotList.map((shot, i) => {
                const id = (shot as any).shotId as string | undefined;
                if (!id) console.warn(`[VPB-INIT] Shot at index ${i} has no shotId — identity will be fragile`);

                const existing = id ? prevById.get(id) : undefined;
                if (existing) {
                    // Only create a new object if the position actually changed
                    if (existing.shotIndex === i && existing.shotRowId === id) {
                        return existing; // same reference — no churn
                    }
                    changed = true;
                    return { ...existing, shotIndex: i, shotRowId: id };
                }

                // New shot — always counts as a change
                changed = true;
                const queued = id ? pendingPictureRestoreRef.current.get(id) : undefined;
                if (queued && id) {
                    pendingPictureRestoreRef.current.delete(id);
                    return { ...queued, shotIndex: i, shotRowId: id }; // shot-delete Ctrl+Z: its pictures come back with it
                }
                return {
                    shotIndex: i,
                    shotRowId: id,
                    status: 'idle' as ShotImageStatus,
                    image: null,
                    error: null,
                    imageHistory: [],
                    activeVersion: -1,
                    framing: framingToSlider(resolveFraming(shot)),
                    angle: shot.grammarLock?.angle
                        ? (ANGLE_LEGACY[shot.grammarLock.angle] ?? detectAngle(getShotPrompt(shot)))
                        : detectAngle(getShotPrompt(shot)),
                };
            });

            // If nothing actually changed AND the length is the same, return prev
            // to avoid triggering downstream effects
            if (!changed && next.length === prev.length) return prev;
            return next;
        });

        // Same for video states
        setVideoStates((prev) => {
            const prevById = new Map<string, ShotVideoState>();
            for (const v of prev) {
                if (v.shotRowId) prevById.set(v.shotRowId, v);
            }
            let changed = false;
            const next = shotList.map((shot, i) => {
                const id = (shot as any).shotId as string | undefined;
                const existing = id ? prevById.get(id) : undefined;
                if (existing) {
                    if (existing.shotIndex === i && existing.shotRowId === id) return existing;
                    changed = true;
                    return { ...existing, shotIndex: i, shotRowId: id };
                }
                changed = true;
                return { shotIndex: i, shotRowId: id, status: 'idle' as const, videoUrl: null, error: null, durationSeconds: 0 };
            });
            if (!changed && next.length === prev.length) return prev;
            return next;
        });
    }, [shotList]);

    // ─── ID-keyed lookup maps (Q2) ───
    // The render looks up state by shot.shotId, not by array index.
    const shotStateById = useMemo(() => {
        const map = new Map<string, ShotImageState>();
        for (const s of shotStates) if (s.shotRowId) map.set(s.shotRowId, s);
        return map;
    }, [shotStates]);

    const videoStateById = useMemo(() => {
        const map = new Map<string, ShotVideoState>();
        for (const v of videoStates) if (v.shotRowId) map.set(v.shotRowId, v);
        return map;
    }, [videoStates]);

    // ─── Reactive subscription to project shotRows (drives hydration timing) ───
    // Delegates to the standalone useShotPictureStates hook — same derivation, two doors.
    const project = useProjectStore((s) => s.project);
    const { shotStates: hydratedStates } = useShotPictureStates(project?.id);

    // Apply hydrated states on first load (only if we don't already have images)
    const hasHydratedRef = useRef(false);
    useEffect(() => {
        if (!hydratedStates || hydratedStates.length === 0 || hasHydratedRef.current) return;
        
        // Skip if we already have images (generation just completed, don't overwrite)
        if (shotStatesRef.current.some(s => !!s.image?.url)) {
            console.log('[HYDRATION] Skipped: already have images');
            hasHydratedRef.current = true;
            return;
        }

        setShotStates((prev) => {
            // Merge hydrated states into existing — identity by shotRowId
            const prevById = new Map<string, ShotImageState>();
            for (const s of prev) {
                if (s.shotRowId) prevById.set(s.shotRowId, s);
            }

            let changed = false;
            const next = hydratedStates.map((hydrated) => {
                const existing = hydrated.shotRowId ? prevById.get(hydrated.shotRowId) : undefined;
                if (existing) {
                    if (existing.image?.url) return existing; // keep existing image
                    changed = true;
                    return { ...hydrated, shotIndex: existing.shotIndex };
                }
                changed = true;
                return hydrated;
            });
            return changed ? next : prev;
        });
        hasHydratedRef.current = true;
    }, [hydratedStates]);

    // Legacy cacheShotImage effect removed — media-store handles persistence
    // at generation time (see write-at-generation block in generateShotImage).

    // ─── The card's own take switch, for the AD's setShotTake (same activeVersion the take buttons set) ───
    useEffect(() => {
        const show: VpbTakeShower = (rowId, ref) => {
            const url = getCachedMediaUrl(ref);
            const st = shotStatesRef.current.find((x) => x.shotRowId === rowId);
            if (!url || !st) return false;
            const idx = st.image?.url === url ? -1 : (st.imageHistory ?? []).findIndex((h) => h.url === url);
            if (idx === -1 && st.image?.url !== url) return false;
            setShotStates((prev) => prev.map((x) => (x.shotRowId === rowId ? { ...x, activeVersion: idx } : x)));
            return true;
        };
        registerVpbTakeShower(show);
        return () => { if (getVpbTakeShower() === show) registerVpbTakeShower(null); };
    }, []);

    // ─── Sync to parent + auto-save cache ───
    useEffect(() => {
        onStateSync?.({ shotStates, videoStates });
        syncVpbStates(shotStates, videoStates);
    }, [shotStates, videoStates, onStateSync]);

    // ─── Framing/Angle ───
    // Event-driven writes: update local state (ephemeral) + project-store (persistent)
    // t_cf997935: wrapped in useCallback — these are passed straight through to every
    // VpbShotCard (memo'd); a plain function here got a new identity every render of
    // this hook (i.e. every render of VisualPromptBuilder), which defeated the memo
    // for all 58 cards regardless of what changed in the parent.
    const updateShotFraming = useCallback((shotIndex: number, framing: ShotFraming) => {
        setShotStates((prev) => prev.map((s) => (s.shotIndex === shotIndex ? { ...s, framing } : s)));

        // ── Write to project-store (THE BOX) ──
        const shotRowId = shotStatesRef.current.find(s => s.shotIndex === shotIndex)?.shotRowId;
        if (shotRowId) {
            const framingLabel = FRAMING_SCALE[framing]?.labelKey;
            if (framingLabel) {
                useProjectStore.getState().updateShotRow(shotRowId, { framingOverride: framingLabel });
            }
        }

        // ── Emit framing choice for directing intelligence ──
        try {
            const { useDecisionStore } = require('@/stores/decision-store');
            const projectId = useProjectStore.getState().project?.id;
            if (projectId) {
                useDecisionStore.getState().emitEvent({
                    eventType: 'framing_choice',
                    projectId,
                    userResponseType: 'accept',
                    context: {
                        shotId: getShotId(shotList[shotIndex]) || `shot-${shotIndex}`,
                        phase: 'design',
                        pageContext: 'storyboard',
                    },
                    shotProperties: { framing: framing as any },
                });
            }
        } catch { /* non-critical */ }
    }, [shotList]); // headdev: reads shotList[shotIndex] — must not hold a stale list
    const updateShotAngle = useCallback((shotIndex: number, angle: ShotAngle) => {
        setShotStates((prev) => prev.map((s) => (s.shotIndex === shotIndex ? { ...s, angle } : s)));

        // ── Write to project-store (THE BOX) ──
        const shotRowId = shotStatesRef.current.find(s => s.shotIndex === shotIndex)?.shotRowId;
        if (shotRowId) {
            const angleLabel = ANGLE_SCALE[angle]?.labelKey;
            if (angleLabel) {
                useProjectStore.getState().updateShotRow(shotRowId, { angleOverride: angleLabel });
            }
        }
    }, []);

    // ─── Status update ───
    const updateShotStatus = useCallback((shotIndex: number, status: ShotImageStatus) => {
        setShotStates((prev) => prev.map((s) => (s.shotIndex === shotIndex ? { ...s, status } : s)));

        // ── Write to project-store (THE BOX) ──
        const shotRowId = shotStatesRef.current.find(s => s.shotIndex === shotIndex)?.shotRowId;
        if (shotRowId) {
            const statusMap: Record<string, string> = {
                'approved': 'approved',
                'generated': 'done',
                'generating': 'generating',
                'error': 'error',
            };
            const mappedStatus = statusMap[status];
            if (mappedStatus) {
                useProjectStore.getState().setShotStatus(shotRowId, mappedStatus as any);
            }
        }

        // ── Emit DecisionEvent for the directing intelligence ──
        try {
            const { useDecisionStore } = require('@/stores/decision-store');
            const projectId = useProjectStore.getState().project?.id;
            const shot = shotList[shotIndex];
            const state = shotStatesRef.current[shotIndex];
            if (projectId && shot) {
                const eventType = status === 'approved' ? 'shot_accept' as const
                    : status === 'rejected' ? 'shot_reject' as const
                    : 'shot_override' as const;
                const responseType = status === 'approved' ? 'accept' as const
                    : status === 'rejected' ? 'reject' as const
                    : 'modify' as const;
                useDecisionStore.getState().emitEvent({
                    eventType,
                    projectId,
                    userResponseType: responseType,
                    context: {
                        shotId: getShotId(shot) || `shot-${shotIndex}`,
                        phase: 'design',
                        pageContext: 'storyboard',
                    },
                    shotProperties: {
                        framing: state?.framing as any,
                        movement: undefined,
                    },
                    systemProposal: state?.image ? {
                        model: state.image.provider || '',
                        prompt: state.image.promptUsed || '',
                    } : undefined,
                });
            }
        } catch { /* non-critical */ }
    }, [shotList]);

    // ─── Generate single shot ───
    const generateShotImage = useCallback(async (shotIndex: number, overridePrompt?: string) => {
        const shot = shotList[shotIndex];
        const state = shotStatesRef.current[shotIndex];
        if (!shot || !state) return;
        if (!activeProvider) { warnNoImageEngine(); return; } // Job 36: loud, never a silent no-op

        // Skip photo-backed shots — real photos don't need AI generation
        if (shot.assetSource === 'photo') return;

        // Prevent double-generation: skip if already generating
        if (state.status === 'generating') return;

        // Q2 CRITICAL: capture shotRowId at generation start.
        // The async write-back MUST match by this captured ID, not by shotIndex,
        // because a reorder during generation would make shotIndex point at
        // a different shot.
        // A1: prefer the clicked card's own shotId (gold source) over the positionally-resolved
        // state.shotRowId, which can lag behind shotList after a reorder.
        const capturedRowId = (shot as any).shotId || state.shotRowId;

        console.log(`[Q2-CLICK] generateShotImage called: shotIndex=${shotIndex} state.shotRowId=${state?.shotRowId} shot.shotId=${(shot as any)?.shotId} capturedRowId=${capturedRowId} shot.action="${(shot as any)?.action?.slice(0, 40)}"`);

        // Record the start time for the watchdog
        generatingStartTimes.current.set(shotIndex, Date.now());

        setShotStates((prev) =>
            prev.map((s) => s.shotRowId === capturedRowId ? { ...s, status: 'generating' as ShotImageStatus, error: null } : s)
        );


        try {

            // ── EXPLICIT USER REFERENCES ONLY (NO FUZZY MATCHING) ──
            const manualRefs: BibleRef[] = (state.referenceImages || []) as BibleRef[];

            // ── TOWER READ: images from shotRow.resolvedRefs (no store hunting) ──
            const { useProjectStore } = await import('@/stores/project-store');
            const pStore = useProjectStore.getState();
            const shotRow = pStore.project?.shotRows.find(sr => sr.id === (getShotId(shot) || `legacy-${shotIndex}`));
            let bibleAutoRefs: BibleRef[] = [];

            if (shotRow?.resolvedRefs) {
                // Durable media: a saved ref has no blob: URL (stripped on save) — its mediaKey is resolved here.
                const { refImageUrl } = await import('@/lib/shot-ref-resolver');
                const rr = shotRow.resolvedRefs;
                bibleAutoRefs = await Promise.all([
                    // F16: unseen voices (Narrator, V.O.) never ride the image path —
                    // they are audio, not bodies, even when cached into resolvedRefs.
                    ...rr.characters.filter(c => !isUnseenVoice(c.name)).map(c => ({ type: 'character' as const, r: c })),
                    ...rr.locations.map(l => ({ type: 'location' as const, r: l })),
                    ...rr.objects.map(o => ({ type: 'object' as const, r: o })),
                ].map(async ({ type, r }) => ({ type, label: r.name, dataUrl: await refImageUrl(r) })));
                console.log(`[VPB TOWER] Shot ${shotIndex} | Read ${bibleAutoRefs.length} refs from shotRow.resolvedRefs`);
            } else if (shotRow && pStore.project) {
                // Safety net: auto-parse @mentions and resolve on the fly
                const { parseBindAndResolve } = await import('@/lib/shot-ref-resolver');
                const { bindings, resolvedRefs } = parseBindAndResolve(shotRow, pStore.project.bibleEntities, pStore.project.id);
                // Persist bindings + refs for next time
                pStore.updateShotRow(shotRow.id, { ...bindings, resolvedRefs });
                if (resolvedRefs) {
                    bibleAutoRefs = [
                        // F16: unseen voices stay off the image path here too.
                        ...(resolvedRefs.characters).filter(c => !isUnseenVoice(c.name)).map(c => ({ type: 'character' as const, label: c.name, dataUrl: c.imageUrl })),
                        ...(resolvedRefs.locations).map(l => ({ type: 'location' as const, label: l.name, dataUrl: l.imageUrl })),
                        ...(resolvedRefs.objects).map(o => ({ type: 'object' as const, label: o.name, dataUrl: o.imageUrl })),
                    ];
                }
                console.log(`[VPB TOWER] Shot ${shotIndex} | Safety net: parsed @mentions, resolved ${bibleAutoRefs.length} refs`);
            }

            // Bible text metadata (for prompt expansion, placement, etc.) — from project-store adapter
            const { bibleEntitiesToProductionBibles } = await import('@/lib/project-bible-adapter');
            const bibles = pStore.project?.bibleEntities
                ? bibleEntitiesToProductionBibles(pStore.project.bibleEntities)
                : null;

            const allRefs = [...manualRefs, ...bibleAutoRefs];
            const manualCharRefs = allRefs.filter(r => r.type === 'character');

            const orbitDir = state.orbitDirection;
            const orbitPromptFragment = orbitDir && orbitDir !== 'front' ? ORBIT_DESCRIPTIONS[orbitDir] || '' : '';

            // ── Coverage C6b: append staging text from coverage (floor-plan placement words) ──
            // FIX 1 (override wins): overridePrompt present → NO staging, NO coverage group refs.
            let coverageStaging: string | undefined;
            let coverageReferenceGroupIds: string[] = [];
            try {
                if (!overridePrompt && pStore.project?.coverage && shotRow) {
                    const shotId = getShotId(shot);
                    // FIX 4 (identity by id): no shot id → no coverage lookup (null), never a positional id.
                    if (shotId) {
                        // STEP 7: THE Coverage words of this picture (the start frame) — the same function the card's
                        // "Blocking" line and the AD read (what's shown is what's sent). null = no coverage.
                        const { shotPictureWords } = await import('@/components/coverage/coverage-actions');
                        const coverageResult = shotPictureWords(shotId);
                        if (coverageResult) {
                            coverageStaging = coverageResult.promptText;
                            coverageReferenceGroupIds = coverageResult.referenceGroupIds;
                            // t_7be5b70f: loud, not silent — say what Coverage could NOT send (rendering still goes ahead).
                            if (coverageResult.missingText) appToast.info(`Shot ${shotIndex + 1}: ${coverageResult.missingText}`);
                        }
                    }
                }
            } catch (covErr) {
                // FIX 3 (loud errors): warn the user instead of silently dropping staging.
                appToast.warning(`Shot ${shotIndex + 1}: the Coverage staging couldn't be read — rendering without it.`, 'vpb-generation');
                console.warn('[VPB] Coverage prompt integration failed:', covErr);
            }

            // ── Use overridePrompt as PRIMARY source when provided (bypasses stale React state) ──
            const rawSubjectDesc = overridePrompt || shot.subjectDescription || '';

            // Convert explicit @ mentions into descriptive text (vpb-bible-refs.ts)
            const cleanSubjectDesc = cleanMentionsFromPrompt(rawSubjectDesc, manualRefs, bibles);

            // ── PROMPT COMPILER: layered prompt from ShotRow + Bible + Grammar ──
            // Falls back to simple concatenation if compiler errors.
            let fullPrompt: string;
            // ── Visual DNA: load mood board style for prompt injection ──
            let visualDnaStyle = '';
            try {
                const { getStyleDescription } = await import('@/components/lab/MoodBoard');
                visualDnaStyle = getStyleDescription();
                if (visualDnaStyle) console.log(`[VISUAL DNA] Shot ${shotIndex} | Style loaded (${visualDnaStyle.length} chars)`);
            } catch { /* non-critical */ }

            try {
                const { buildCompileContext, compilePrompt } = await import('@/engine/prompt-compiler');
                // Build a shot-like object with @mention-resolved descriptions
                const compilableShot: Shot = {
                    ...shot as Shot,
                    subjectDescription: cleanSubjectDesc,
                    // When override is provided, clear action/setting to avoid stale data
                    ...(overridePrompt ? { action: '', setting: '' } : {}),
                };
                const providerDialect = (activeProvider.id === 'flux-kontext' ? 'replicate' : activeProvider.id) as import('@/lib/agents/types').ProviderDialect;
                
                // ── Resolve camera hardware DNA from project visual style ──
                let cameraBody: import('@/lib/camera-vocabulary').CameraBodyId | undefined;
                let lensType: import('@/lib/camera-vocabulary').LensTypeId | undefined;
                try {
                    const vs = pStore.project?.visualStyle;
                    cameraBody = vs?.cameraBody;
                    lensType = vs?.lensType;
                } catch { /* non-critical */ }
                
                // ── Resolve per-shot optics from project-store ShotRow ──
                let focalLength: import('@/lib/camera-vocabulary').FocalLengthId | undefined;
                let aperture: import('@/lib/camera-vocabulary').ApertureId | undefined;
                try {
                    const projectShotRow = pStore.project?.shotRows.find(
                        (r) => r.id === (getShotId(shot) || `legacy-${shotIndex}`)
                    );
                    focalLength = projectShotRow?.focalLength;
                    aperture = projectShotRow?.aperture;
                } catch { /* non-critical */ }
                
                // ── Size · Angle · Lens now live on the ShotRow (card's always-visible pickers,
                //    synced with the Writer's Room shot list) — prefer those over the card-local
                //    slider state, which only remains as a fallback for legacy/orbit shots. ──
                const shotRowFraming = shotRow?.shotFraming ? FRAMING_ENUM_TO_OVERRIDE[shotRow.shotFraming] : undefined;
                const shotRowAngle = shotRow?.cameraAngle ? ANGLE_ID_TO_OVERRIDE[shotRow.cameraAngle] : undefined;

                // C18: the proven size sentence, blanks filled from the shot (location, character, prop).
                const sizeFrame = shotRow?.shotFraming ? promptSizeOf(shotRow.shotFraming) : undefined;
                const sizeFill = shotRow ? sizeFillOf(shotRow, pStore.project?.bibleEntities ?? []) : {};
                const sizeWords = shotRow?.shotFraming ? fillSizeWords(shotRow.shotFraming, sizeFill) : undefined;
                if (sizeWords?.missingObject) {
                    // Loud: an Insert/Macro with no object renders, but the user is told (Coverage shows "no subject yet").
                    appToast.warning(`Shot ${shotIndex + 1}: this ${sizeInfo(shotRow!.shotFraming!).label} has no subject yet — add the prop to the shot.`, 'vpb-generation');
                }

                const ctx = buildCompileContext(compilableShot, shotIndex, providerDialect, {
                    bibles: bibles || undefined,
                    visualTone,
                    timeOfDay,
                    platform,
                    framingOverride: shotRowFraming || String(state.framing || ''),
                    framingWords: sizeWords?.words,
                    framingObjectOnly: sizeFrame?.objectOnly === true,
                    angleOverride: shotRowAngle || String(state.angle || ''),
                    hasReferenceImages: manualRefs.length > 0,
                    referenceCount: manualRefs.length,
                    modelId: activeProvider.models[0]?.id,
                    visualDnaStyle: visualDnaStyle || undefined,
                    cameraBody,
                    lensType,
                    focalLength,
                    aperture,
                });
                // Layer 5 choke point — deterministic prompt compilation
                clientPipelineStart('prompt-compiler', 'Prompt Compiler', { shotIndex, provider: providerDialect });
                const compiled = compilePrompt(ctx);
                clientPipelineDone('prompt-compiler', 'Prompt Compiler', {
                    shotIndex,
                    output: {
                        appliedRules: compiled.appliedRules.length,
                        droppedRules: compiled.droppedRules.length,
                        promptLength: compiled.prompt.length,
                    },
                    promptSnapshot: compiled.prompt.slice(0, 500),
                });
                console.log(`[VPB COMPILER] Shot ${shotIndex} | rules: ${compiled.appliedRules.length} applied, ${compiled.droppedRules.length} dropped`);

                // Layer orbit on top if needed
                if (orbitPromptFragment) {
                    fullPrompt = `CAMERA REPOSITION. ${orbitPromptFragment} Same scene, same people, same clothing — camera has physically moved. ${compiled.prompt}`;
                } else {
                    fullPrompt = compiled.prompt;
                }
                
                // Append coverage staging text (C6b)
                if (coverageStaging) {
                    fullPrompt = `${fullPrompt} ${coverageStaging}`;
                }
            } catch (compilerErr) {
                // Fallback: old-style concatenation (safe path if compiler has issues)
                console.warn('[VPB] Prompt Compiler failed, falling back to concatenation:', compilerErr);
                const { FRAMING_SCALE, ANGLE_SCALE, buildVisualStylePrompt } = await import('@/lib/imageTypes');
                const framingStop = FRAMING_SCALE.find(s => s.value === state.framing);
                const angleStop = ANGLE_SCALE.find(s => s.value === state.angle);
                const framingDesc = framingStop ? framingStop.prompt : '';
                const angleDesc = angleStop ? angleStop.prompt : '';
                const styleDesc = typeof buildVisualStylePrompt === 'function' ? buildVisualStylePrompt(DEFAULT_VISUAL_STYLE) : 'cinematic film still, highly detailed, photorealistic';
                const basePromptChunks = overridePrompt
                    ? [cleanSubjectDesc]
                    : [cleanSubjectDesc, shot.action, shot.setting].filter(Boolean);
                const basePrompt = basePromptChunks.join(', ');
                const fallbackCompilerPrompt = `${basePrompt}. ${styleDesc}. ${framingDesc}. ${angleDesc}.`;
                // Visual DNA fallback: append style if compiler failed
                const dnaFallback = visualDnaStyle ? ` [VISUAL DNA — render in this cinematic style: ${visualDnaStyle}]` : '';
                if (orbitPromptFragment) {
                    fullPrompt = `CAMERA REPOSITION. ${orbitPromptFragment} Same scene, same people, same clothing — camera has physically moved. ${fallbackCompilerPrompt}${dnaFallback} ${NO_TEXT_SUFFIX}`;
                } else {
                    fullPrompt = `${fallbackCompilerPrompt}${dnaFallback} ${NO_TEXT_SUFFIX}`;
                }
                // FIX 1 (override wins): coverageStaging already undefined when overridePrompt set (gate above).
                // Append coverage staging text to fallback (C6b) — only when staging exists.
                if (coverageStaging) {
                    fullPrompt = `${fullPrompt} ${coverageStaging}`;
                }
            }

            // ── D: Bible → shot context (Axon's bridge, src/lib/shot-bible-context.ts).
            //    Append one line per linked character (who they are + what they wear
            //    here) to the prompt, after the shot description the compiler built. ──
            let bibleRefPayload: Array<{ type: string; label: string; dataUrl: string }> = [];
            try {
                if (shotRow && pStore.project?.bibleEntities) {
                    const { placeShots, shotBibleContext, characterPromptLine, shotReferenceKeys, shotCast } = await import('@/lib/shot-bible-context');
                    const { useScreenplayStore } = await import('@/stores/screenplay-store');
                    const screenplayLines = useScreenplayStore.getState().document?.lines ?? [];
                    const place = placeShots(pStore.project.shotRows ?? [], screenplayLines, pStore.project.scenes).get(shotRow.id) ?? {};
                    // same "who's in the shot" as the card's chips. t_f7da2c22 (Maya #44): with a placed camera the
                    // characters are WHO THE CAMERA SEES (shotCast + project), never the names in the lines.
                    const shotCastNow = shotCast(shotRow, screenplayLines, pStore.project.bibleEntities, pStore.project);
                    // Job 15: a character switched off on the card's Ingredients is not named and sends no face.
                    const castIds = shotCastNow.all.filter(id => isIngredientOn(shotRow, castIngredientId(id)));
                    const bibleCtx = shotBibleContext(shotRow, place, pStore.project.bibleEntities, castIds, pStore.project.id);
                    // v1.19: each character's face now travels as one of its ticked pictures (refsSent),
                    // so drop the old untickable face refs for those characters — "what's ticked is what's sent".
                    const handled = new Set(bibleCtx.characters.map(c => c.name));
                    const before = bibleAutoRefs.length;
                    bibleAutoRefs = bibleAutoRefs.filter(r => !(r.type === 'character' && handled.has(r.label)));
                    if (before !== bibleAutoRefs.length) console.log(`[VPB BIBLE-REF] Shot ${shotIndex} | ${before - bibleAutoRefs.length} face ref(s) now come from the shot's ticked pictures`);
                    // TRAP (t_f7da2c22): faces sent = IN FRAME only. The cached @mention refs (resolvedRefs) can name
                    // someone off frame (or taken off the shot) — their face must not ride along. Drop every cached
                    // character face that is not in frame; the rest of the scene stays in the recipe as words.
                    const inFrameNames = new Set(shotCastNow.inFrame.filter(id => isIngredientOn(shotRow, castIngredientId(id))).map(id => pStore.project!.bibleEntities.find(e => e.id === id)?.name).filter(Boolean));
                    const offFaces = bibleAutoRefs.filter(r => r.type === 'character' && !inFrameNames.has(r.label));
                    if (offFaces.length) {
                        bibleAutoRefs = bibleAutoRefs.filter(r => !offFaces.includes(r));
                        console.log(`[VPB BIBLE-REF] Shot ${shotIndex} | not sent (not in frame): ${offFaces.map(r => r.label).join(', ')}`);
                    }
                    const charLines = bibleCtx.characters.map(c => characterPromptLine(c)).filter(Boolean);
                    if (charLines.length > 0) {
                        fullPrompt = `${fullPrompt} ${charLines.join(' ')}`.trim();
                    }
                    // Reference images from the Bible's picked look pictures + Cast refs —
                    // resolved by MediaKey to a durable data URI (never a stored blob: URL),
                    // placed BEFORE the user's manual references below.
                    const { getMedia } = await import('@/lib/media-store');
                    const refKeys = shotReferenceKeys(bibleCtx);
                    const resolved = await Promise.all(refKeys.map(async (r) => {
                        try {
                            const blob = await getMedia(r.mediaKey);
                            if (!blob) {
                                // the card's face may live only as the entity's imageUrl (data:/http) — use that
                                const ent = r.mediaKey.startsWith('bible-img:') ? pStore.project!.bibleEntities.find(e => e.id === r.entityId) : undefined;
                                if (ent?.imageUrl && !ent.imageUrl.startsWith('blob:')) return { type: 'character' as const, label: r.label, dataUrl: ent.imageUrl };
                                return null;
                            }
                            const dataUrl = await new Promise<string>((resolve, reject) => {
                                const reader = new FileReader();
                                reader.onloadend = () => resolve(reader.result as string);
                                reader.onerror = reject;
                                reader.readAsDataURL(blob);
                            });
                            // a face stored as data/http URL (no media-store blob) still counts
                            return { type: 'character' as const, label: r.label, dataUrl };
                        } catch (e) {
                            console.warn(`[VPB BIBLE-REF] Could not resolve ${r.mediaKey} (${r.label}):`, e);
                            return null;
                        }
                    }));
                    bibleRefPayload = resolved.filter((r): r is { type: 'character'; label: string; dataUrl: string } => !!r);
                    const missing = refKeys.filter((_, i) => !resolved[i]).map(r => r.label);
                    if (missing.length) appToast.warning(`Shot ${shotIndex + 1}: couldn't load ${missing.length} Bible picture${missing.length === 1 ? '' : 's'} (${missing.join(', ')}) — rendering without ${missing.length === 1 ? 'it' : 'them'}.`, 'vpb-generation');
                }
            } catch (bibleErr) {
                console.warn('[VPB] Bible context failed (non-fatal — shot renders without it):', bibleErr);
                appToast.warning(`Shot ${shotIndex + 1}: the Bible details (looks, cast photos) couldn't be read — rendering from the description only.`, 'vpb-generation');
            }

            // ── Coverage C6b: add group pictures from coverage as references ──
            // Background groups whose Bible group has imageRef → add to bibleRefPayload
            if (coverageReferenceGroupIds.length > 0 && pStore.project?.bibleEntities) {
                const { getMedia } = await import('@/lib/media-store');
                const groupRefs = await Promise.all(coverageReferenceGroupIds.map(async (groupId) => {
                    try {
                        const groupEnt = pStore.project!.bibleEntities.find(e => e.id === groupId);
                        if (!groupEnt || !groupEnt.media?.imageRef) return null;
                        const blob = await getMedia(groupEnt.media.imageRef);
                        if (!blob) {
                            if (groupEnt.imageUrl && !groupEnt.imageUrl.startsWith('blob:')) {
                                return { type: 'group' as const, label: groupEnt.name, dataUrl: groupEnt.imageUrl };
                            }
                            // Loud errors: group picture key exists but getMedia returned nothing and no imageUrl fallback
                            appToast.warning(`Shot ${shotIndex + 1}: the ${groupEnt.name || groupId} group picture couldn't be loaded.`, 'vpb-generation');
                            return null;
                        }
                        const dataUrl = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onloadend = () => resolve(reader.result as string);
                            reader.onerror = reject;
                            reader.readAsDataURL(blob);
                        });
                        return { type: 'group' as const, label: groupEnt.name, dataUrl };
                    } catch (e) {
                        // FIX 3 (loud errors): group picture couldn't be loaded — warn the user.
                        const groupEnt = pStore.project!.bibleEntities.find(e => e.id === groupId);
                        appToast.warning(`Shot ${shotIndex + 1}: the ${groupEnt?.name || groupId} group picture couldn't be loaded.`, 'vpb-generation');
                        console.warn(`[VPB GROUP-REF] Could not resolve group ${groupId}:`, e);
                        return null;
                    }
                }));
                bibleRefPayload = [...bibleRefPayload, ...groupRefs.filter((r): r is { type: 'group'; label: string; dataUrl: string } => !!r)];
            }

            // ── Step 4 (owner 2026-11-16): the shot's PACKAGE → the Prompt Composer → the picture. ──
            //    Only when shotRow exists and no overridePrompt (the director's own typed prompt).
            //    composeForPicture is THE gate (the AD's makeShotPicture calls it too): a missing ingredient stops with ONE
            //    plain message (+ its fix button); the Composer ALWAYS runs (written now when missing / out of date);
            //    the paragraph replaces the compiler text. Never "none" → the old prompt (Silvana S18).
            if (shotRow && !overridePrompt) {
                // TRAP (t_15ae9f00): a scene cast member with no spot on the Coverage floor plan → NO picture
                // (owner: never a quiet picture without her). Same words as the Film Rules line; loud, never skipped.
                const castStop = pictureCastStop(pStore.project!, shotRow.sceneId);
                if (castStop) {
                    appToast.error(castStop, 'vpb-generation');
                    window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId: shotRow.id, ok: false, message: castStop } }));
                    throw new Error(castStop);
                }
                const gate = await composeForPicture(shotRow.id);
                if (!gate.ok) {
                    if (gate.fix) {
                        const fix = gate.fix;
                        bell(gate.message, 'error', undefined, 'vpb-generation');
                        void import('@/hooks/use-app-toast').then(({ toast }) => toast(gate.message, { duration: 60_000, action: { label: fix.label, onClick: () => openStopFix(fix) } }))
                            .catch((e) => console.error('[shot package] the fix button could not be shown:', e));
                    } else {
                        appToast.error(gate.message, 'vpb-generation');
                    }
                    window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId: shotRow.id, ok: false, message: gate.message } }));
                    throw new Error(gate.message);
                }
                // The orbit fragment, film look (planLook) and sentPromptLead still apply.
                const freshRow = useProjectStore.getState().project?.shotRows.find((r) => r.id === shotRow.id) ?? shotRow;
                fullPrompt = `${gate.text} ${setLineFor(freshRow, KEEP_SET_LINE)}`.trim();
                console.log(`[SHOT DESC] Shot ${shotIndex}: using the Prompt Composer paragraph${gate.wrote ? ' (written now)' : ''}`);
            }

            // ── v1.16 ONE model choice: the picker (top bar / card / image editor) decides
            //    local vs cloud. ComfyUI chosen → the local road; any cloud model → the Studio
            //    Bridge with that model. (Before, a running ComfyUI silently won over the picker.)
            const chosenEngine = resolveImageEngine('text-to-image');
            const useLocal = chosenEngine ? chosenEngine.local && !!comfyConnected : isLocal;
            if (chosenEngine?.local && !comfyConnected) {
                throw new Error(`${chosenEngine.modelName} (your computer) isn't reachable — start ComfyUI or pick a cloud model in the Model menu.`);
            }

            if (!useLocal && comfyProvider && !failoverNotified && !chosenEngine) {
                setFailoverNotified(true);
                onToast?.(`Switched to ${activeProvider.name} — ComfyUI offline`, 'warning');
            }

            /* ── Directive #76: the film's look conditions this render ──
               Signature words append; a trained LoRA loads and leads the prompt; a
               reference look pins the style-transfer recipe. The shot's own
               description above is never replaced, only conditioned. If the look
               can't reach this engine, planLook throws and nothing is spent —
               we never silently render something that isn't the film.

               ponytail: the look's own graph renders at the Look Space frame size
               (film aspect, 1080 short edge) — same 24GB-card ceiling, same reason.
               Raise it in look-frame.ts when the box grows. */
            const filmLook = getFilmLook();
            const lookPlan = await planLook(
                filmLook, fullPrompt,
                { isLocal: useLocal, name: chosenEngine?.modelName ?? activeProvider.name },
                projectFrameSize(),
            );
            fullPrompt = lookPlan.prompt;

            // BRIDGE-S5d: no provider→one-key map here — every road below sends the WHOLE key bag
            // (providerKeys: getProviderConfig()) and the server/Bridge picks the key it needs.

            // Honor an explicit model pick (e.g. Nano Banana Pro); else the provider default.
            const model = (modelOverrideId && activeProvider.models.find(m => m.id === modelOverrideId)) || activeProvider.models[0];
            // Honest job progress: this storyboard picture in the ONE job list (time + the user's own usual time).
            if (capturedRowId) {
                const { storyboardShotName } = await import('@/lib/assistant-director/ad-plain-names');
                startJob({ id: `sb:${capturedRowId}`, kind: 'picture', engine: chosenEngine?.modelName ?? model?.name ?? activeProvider.name,
                    what: storyboardShotName(capturedRowId, useProjectStore.getState().project) ?? `Storyboard shot ${shotIndex + 1}`,
                    target: { kind: 'storyboard-shot', id: capturedRowId, page: 'storyboard' }, estimate: { channel: 'image', ...(model?.id ? { model: model.id } : {}) } });
            }
            console.log(`[VPB PROMPT] Shot ${shotIndex} | refs: ${allRefs.length} (manual: ${manualRefs.length}, auto: ${bibleAutoRefs.length}) | framing: ${state.framing}`);
            console.log(`[VPB PROMPT] Shot ${shotIndex} | FULL PROMPT:\n${fullPrompt}`);

            // AbortController with timeout to prevent infinite hangs.
            // Local GPU jobs queue serially (a video ahead can hold us for minutes) —
            // give them the long leash; cloud keeps the tight one.
            const controller = new AbortController();
            const timeoutId = setTimeout(
                () => controller.abort(),
                useLocal ? LOCAL_GENERATION_TIMEOUT_MS : GENERATION_TIMEOUT_MS,
            );

            let data: GeneratedImage | null = null;
            
            // ── Resolve character placements BEFORE generation (feeds composite workflow auto-masking) ──
            let resolvedPlacements: import('@/lib/agents/types').CharacterPlacement[] | undefined;

            if (bibles && manualCharRefs.length > 0) {
                try {
                    const { resolvePlacements } = await import('@/engine/placement-resolver');
                    // Only mask characters the user explicitly referenced!
                    const explicitCharIds = manualCharRefs.map(c => {
                        const bibleEntry = bibles.characters.find(bc => bc.name === c.label);
                        return bibleEntry?.id || c.label;
                    });
                    
                    resolvedPlacements = resolvePlacements({
                        shot: shot as Shot,
                        shotIndex,
                        visibleCharacterIds: explicitCharIds,
                        characters: bibles.characters,
                        cinematography: (shot as any).cinematography,
                        previousPlacements: shotIndex > 0 ? (shotList[shotIndex - 1] as any)?.characterPlacements : undefined,
                        activeZoneId: (shot as any).overrideZoneId || (shot as any).zoneId,
                    });
                } catch (placementErr) {
                    console.warn('[placement] Failed to resolve pre-generation placements:', placementErr);
                }
            }

            // ── RESOLVE BLOB URLS TO BASE64 FOR BACKEND TRANSIT (vpb-resolve.ts) ──

            // Resolve + compress refs for API transit (1024px max, JPEG 80%)
            // Without compression, a 6.5MB PNG base64 crashes the server payload.
            const networkManualRefs = await Promise.all((state.referenceImages || []).map(async (r) => ({ ...r, dataUrl: await resolveAndCompress(r.dataUrl) })));

            // Resolve auto-attached Bible refs (may be blob/http URLs)
            const networkAutoRefs = await Promise.all(bibleAutoRefs.map(async (r) => ({ ...r, dataUrl: await resolveAndCompress(r.dataUrl) })));

            // ── t_06153ebc: what ONE picture sends — the background crop FIRST, then each in-frame
            //    character's Bible picture, in Bible order, and a prompt sentence naming which reference
            //    is which ("Image 1 is the background behind them …"). Shots with no crop are unchanged.
            //    The crop is a MediaKey → resolved through the media vault (never a blob: URL in the request).
            //    A stale crop (camera/lens/pictures moved on) is sent WITHOUT and said loudly, never silently. ──
            const sentRefs: Array<{ type: string; label: string; dataUrl: string; filename?: string }> = [];
            let sentPromptLead = '';
            const missingRefLabels: string[] = [];
            try {
                const { shotSentRefs, STALE_CROP_WORDS } = await import('@/lib/coverage/shot-references');
                const sent = shotSentRefs(getShotId(shot));
                if (sent) {
                    // Owner rule: a stale background crop BLOCKS the picture (owner 2026-10-30, t_7584dc9e).
                    // Only when blocking/cameras exist (sent != null).
                    if (sent.staleWords === STALE_CROP_WORDS) {
                        const msg = `Shot ${shotIndex + 1}: the background cut is out of date — cut it again first.`;
                        appToast.error(msg, 'vpb-generation');
                        window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId: getShotId(shot), ok: false, message: msg } }));
                        throw new Error(msg);
                    }
                    const { getMedia } = await import('@/lib/media-store');
                    const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(reader.result as string);
                        reader.onerror = reject;
                        reader.readAsDataURL(blob);
                    });
                    for (const ref of sent.refs) {
                        try {
                            const blob = await getMedia(ref.mediaKey);
                            if (!blob) {
                                missingRefLabels.push(ref.label);
                                continue;
                            }
                            const dataUrl = await resolveAndCompress(await toDataUrl(blob));
                            sentRefs.push({ type: ref.kind === 'background' ? 'scene' : 'character', label: ref.label, dataUrl, filename: ref.filename });
                        } catch (refErr) {
                            missingRefLabels.push(ref.label);
                            console.warn(`[VPB SENT-REF] Could not resolve ${ref.mediaKey} (${ref.label}):`, refErr);
                        }
                    }
                    // Owner rule: if ANY planned ref fails to load, STOP before spending (t_7584dc9e).
                    // Same shape as castStop / descState stops at ~1006-1028.
                    if (missingRefLabels.length > 0) {
                        const msg = `Shot ${shotIndex + 1}: the picture${missingRefLabels.length === 1 ? '' : 's'} for ${missingRefLabels.join(', ')} couldn't be loaded — nothing was made.`;
                        appToast.error(msg, 'vpb-generation');
                        window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId: getShotId(shot), ok: false, message: msg } }));
                        throw new Error(msg);
                    }
                    // Only claim the reference order when every planned picture actually resolved — a lead
                    // that names an image the model never received would be a lie.
                    if (sentRefs.length === sent.refs.length && sent.promptLead) sentPromptLead = sent.promptLead;
                }
            } catch (sentErr) {
                // Re-throw our own errors (stale crop, missing refs); wrap unexpected errors
                if (sentErr instanceof Error && sentErr.message.includes('background cut is out of date')) {
                    throw sentErr;
                }
                if (sentErr instanceof Error && sentErr.message.includes("couldn't be loaded")) {
                    throw sentErr;
                }
                // Owner rule (2026-10-31): never a picture missing an ingredient — an unexpected failure stops too.
                console.warn('[VPB SENT-REF] shotSentRefs failed:', sentErr);
                const msg = `Shot ${shotIndex + 1}: the background and face pictures couldn't be read — nothing was made. (${sentErr instanceof Error ? sentErr.message : String(sentErr)})`;
                appToast.error(msg, 'vpb-generation');
                window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId: getShotId(shot), ok: false, message: msg } }));
                throw new Error(msg);
            }
            // The pictures we just resolved are the SAME ones in bibleRefPayload (the shot's ticked
            // characters) — drop their twins so nothing is sent twice.
            const sentKeys = new Set(sentRefs.map((r) => r.label));
            const bibleRefsRemaining = sentRefs.length > 0
                ? bibleRefPayload.filter((r) => !sentKeys.has(r.label))
                : bibleRefPayload;
            if (sentPromptLead) {
                fullPrompt = `${sentPromptLead} ${fullPrompt}`.trim();
            }

            const orbitRefs: Array<{ type: string; label: string; dataUrl: string; filename?: string }> = [];
            if (orbitPromptFragment && state.image?.url) {
                orbitRefs.push({
                    type: 'scene' as const,
                    label: `orbit-ref-${orbitDir}`,
                    dataUrl: await resolveAndCompress(state.image.url),
                });
            }

            // ── D: Bible reference images go BEFORE manual refs (priority order). Respect
            //    the provider's max reference count — most Studio-Bridge image models cap
            //    around 6 input images; drop extras rather than silently truncating the
            //    request server-side, and say so (console.warn + toast note). ──
            const MAX_REFERENCE_IMAGES = 6;
            // t_06153ebc: the sent references (background crop first, then characters) lead — the prompt's
            // "Image 1/2/…" sentence stays true only while they are the first images in the request.
            const combinedRefs = [...sentRefs, ...bibleRefsRemaining, ...orbitRefs, ...networkManualRefs, ...networkAutoRefs];
            const refPayload = combinedRefs
                .filter(r => r.dataUrl && r.dataUrl.startsWith('data:')) // Strip dead refs (empty or non-data-URI)
                .slice(0, MAX_REFERENCE_IMAGES);
            const droppedRefCount = combinedRefs.filter(r => r.dataUrl && r.dataUrl.startsWith('data:')).length - refPayload.length;
            if (droppedRefCount > 0) {
                console.warn(`[VPB] Dropped ${droppedRefCount} reference image(s) — provider max is ${MAX_REFERENCE_IMAGES}`);
                appToast.warning(`Shot ${shotIndex + 1}: ${droppedRefCount} reference image${droppedRefCount === 1 ? '' : 's'} dropped — this model takes at most ${MAX_REFERENCE_IMAGES}.`, 'vpb-generation');
            }

            // ── DIAGNOSTIC: trace ref conversion results ──
            const allResolved = combinedRefs;
            for (const r of allResolved) {
                const prefix = r.dataUrl ? r.dataUrl.slice(0, 40) : '(empty)';
                const passed = r.dataUrl && r.dataUrl.startsWith('data:');
                console.log(`[VPB REF-DIAG] ${r.type}:${r.label} | dataUrl prefix: "${prefix}" | passed filter: ${passed} | length: ${r.dataUrl?.length || 0}`);
            }
            console.log(`[VPB REF-DIAG] refPayload count: ${refPayload.length} (from ${allResolved.length} raw)`);

            // ── C: GENERATION — the cloud default now matches the image editor's Generate:
            //    /api/studio-bridge with preferredProvider = the useImageEngine choice
            //    (the SAME remembered model as the top bar / shot card settings line).
            //    ComfyUI/local + planLook LoRA branch stay on their existing roads
            //    unchanged (the bridge doesn't carry a LoRA graph or a local box URL). ──
            // A1: Per-shot format overrides — read from ShotRow, fallback to project default
            const shotAspectRatio = shotRow?.aspectRatioOverride || aspectRatio;
            // Top resolution selector is authoritative (legacy per-shot field is dead).
            const shotResolution = imageSizeTarget;

            /* A look that pins a recipe runs that recipe, browser → box direct
               (Directive 75) — the generic image router can't load a LoRA or hold a
               style reference. Everything else goes down the usual road. */
            let resData: Record<string, any>;
            // t_88288b47: the take's recipe records the model the RESPONSE says answered.
            let takeModelRec: TakeModelRecord = {};
            if (lookPlan.graph) {
                const outs = await runWorkflow(lookPlan.graph.workflowId, lookPlan.graph.inputs);
                const img = outs.find(o => o.type === 'image');
                if (!img) throw new Error(`“${filmLook?.name}” rendered nothing — check the render box.`);
                // Local GPU: no money changes hands, so there is nothing to meter.
                resData = {
                    url: img.url,
                    provider: 'comfyui',
                    model: lookPlan.graph.workflowId,
                    promptUsed: fullPrompt,
                    timestamp: Date.now(),
                };
            } else if (useLocal) {
                // ── ComfyUI / local box — unchanged legacy route (the bridge has no
                //    concept of "your own GPU server URL + workflow template"). ──
                const res = await fetch('/api/generate-image', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    signal: controller.signal,
                    body: JSON.stringify({
                        shotPrompt: fullPrompt,
                        visualStyle: DEFAULT_VISUAL_STYLE,
                        config: {
                            provider: activeProvider.id,
                            model: model?.id || '',
                            size: shotAspectRatio,
                            resolution: shotResolution,
                            comfyUrl: comfyStatus?.url,
                            comfyWorkflow: 'civic-standard-v1',
                        },
                        // BRIDGE-S5d: the whole key bag, never a hand-picked list.
                        providerKeys: getProviderConfig(),
                        referenceImages: refPayload.length > 0 ? refPayload : undefined,
                        // Storyboard stage is ALWAYS storyboard-shot → always composite workflow
                        stage: orbitPromptFragment ? 'bible-angle' as const : 'storyboard-shot' as const,
                        characterPlacements: resolvedPlacements,
                        angleName: orbitDir && orbitDir !== 'front' ? orbitDir : 'custom',
                    }),
                });

                resData = await res.json();
                recordUsageFromResponse(resData);
                if (!res.ok) {
                    console.error('[VPB] Server error response:', JSON.stringify(resData, null, 2));
                    throw new Error(resData.error || 'Failed to generate image');
                }
            } else {
                // ── Cloud default: the Studio Bridge, exactly like the image editor's
                //    Generate (ImageEditLightbox.tsx handleEdit — capability: 'text-to-image'). ──
                // t_06153ebc: the ordered references (background crop FIRST, then each in-frame character's
                // Bible picture — see sentRefs above) ride in `allReferenceImages`; the manifests that take
                // refs (nano-banana, google-nano-banana-21) forward them as inline_data parts IN ORDER, and
                // the prompt's own "Image 1 is the background …" sentence (sentPromptLead) is the single
                // naming authority. We deliberately do NOT switch to 'character-composite': its manifest
                // helper hardcodes "IMAGE 1 = character / IMAGE 2 = location", which would contradict a
                // crop-first order. Shots with no crop send exactly what they sent before.
                const preferredProvider = chosenEngine?.providerId || undefined; // what the picker shows, default included
                const allReferenceImages = refPayload.map(r => ({ type: r.type, label: r.label, dataUrl: r.dataUrl, filename: ('filename' in r) ? r.filename : undefined }));
                // Maya test #42: send the picked MODEL too (Google's Nano Banana 2 and Pro share one provider —
                // the provider alone ran 2 while the menu said Pro). Same rule as the image tool.
                const pickedOptions = pickedModelOptions(chosenEngine, chosenEngine ? useImageEngine.getState().promptByModel[chosenEngine.providerId] : undefined);
                const res = await fetch('/api/studio-bridge', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    signal: controller.signal,
                    body: JSON.stringify({
                        request: {
                            type: 'image',
                            capability: 'text-to-image',
                            prompt: fullPrompt,
                            ...(allReferenceImages.length > 0 ? { allReferenceImages } : {}),
                            // Step 4c: THE film size (filmPictureSize) — the engine's closest shape to the film's, the
                            // same shape + pixels the shot card, Film menus and the AD's confirm show. Never a shape the
                            // engine quietly swaps (fal Nano Banana 2 has no 2.39:1).
                            // AD-FIX F1 (H8): a size the director asked the AD for (pinned on this shot by id) is the one sent.
                            ...filmPictureSize(chosenEngine, outputResolution, shotAspectRatio, shotRow ? shotPictureSizePin(shotRow.id) : undefined).send,
                            ...(pickedOptions ? { providerOptions: pickedOptions } : {}),
                        },
                        preferredProvider,
                        providerKeys: getProviderConfig(),
                    }),
                });

                const bridgeData = await res.json();
                recordUsageFromResponse(bridgeData);
                if (!res.ok) {
                    console.error('[VPB] Studio Bridge error response:', JSON.stringify(bridgeData, null, 2));
                    throw new Error(bridgeData.error || `Failed to generate image (${res.status})`);
                }
                // Lost-clip fix follow-up (t_2185e90a, Hole #3): HTTP 200 {pending:true, ...}
                // means the job is still running and already billed — never a quiet "no image".
                if (bridgeData.pending) throw new Error(bridgeData.message);

                // Normalize: bridge → outputBase64/outputUrl/cdnUrl; never silently swap in a
                // fake success — a model that can't take references must say so, not just
                // drop them (sentInfo honesty check, same as the image editor).
                const sentInfo = (bridgeData.metadata as { sent?: { imageCount?: number; provider?: string } } | undefined)?.sent;
                if (allReferenceImages.length > 0 && sentInfo && (sentInfo.imageCount ?? 0) < allReferenceImages.length) {
                    appToast.warning(`Shot ${shotIndex + 1}: ${sentInfo.provider || 'this model'} ignored some reference images — pick a model that takes references (e.g. Nano Banana) and try again.`, 'vpb-generation');
                }
                const outUrl = bridgeData.outputBase64 ? `data:image/png;base64,${bridgeData.outputBase64}`
                    : (bridgeData.cdnUrl || bridgeData.outputUrl || bridgeData.url || '');
                if (!outUrl) throw new Error('Studio Bridge returned no image data');
                // t_88288b47: which model ANSWERED comes from the response (metadata.model = Gemini's
                // modelVersion), never from what we asked for. Asked ≠ answered → a plain warning
                // on the take + the Bell. Never fall back to the asked id as "the model".
                takeModelRec = takeModelFromResponse(bridgeData, pickedOptions?.model as string | undefined);
                if (takeModelRec.modelWarning) {
                    appToast.warning(`Shot ${shotIndex + 1}: ${takeModelRec.modelWarning}`, 'vpb-generation');
                }
                resData = {
                    url: outUrl,
                    provider: bridgeData.provider || sentInfo?.provider || preferredProvider || 'studio-bridge',
                    model: takeModelRec.modelAnswered || '',
                    promptUsed: fullPrompt,
                    timestamp: Date.now(),
                };
            }

            // Preserve the original public CDN URL (e.g. https://v3b.fal.media/...)
            // before we convert to a local blob: URL for display.
            // LTX-direct and other providers need a publicly-accessible URL for image_uri.
            if (resData.url && resData.url.startsWith('http')) {
                resData.cdnUrl = resData.url;
            }

            // Convert ALL incoming URLs (base64 data: or remote http:) into lightweight
            // local Blob URIs for instant display. Without this, remote CDN URLs stream
            // progressively ("fax machine" effect) because the browser renders as it receives.
            if (resData.url && resData.url.startsWith('data:')) {
                const bRes = await fetch(resData.url);
                const bBlob = await bRes.blob();
                resData.url = URL.createObjectURL(bBlob);
            } else if (resData.url && resData.url.startsWith('http')) {
                try {
                    const bRes = await fetch(resData.url);
                    const bBlob = await bRes.blob();
                    resData.url = URL.createObjectURL(bBlob);
                } catch (blobErr) {
                    // If blob conversion fails (CORS, network), keep the CDN URL as fallback
                    console.warn('[VPB] Blob conversion failed for CDN URL, using remote URL:', blobErr);
                }
            }
            data = resData as GeneratedImage;

            clearTimeout(timeoutId);

            if (!data) throw new Error('Image generation returned no data');

            // ── Post-generation: shot-trace logging ──
            try {
                const { logShotTrace, buildFrameContext } = await import('@/engine/frame-context');
                const bibles = useBibleStore.getState().productionBibles;
                const frameCtx = buildFrameContext(shot as Shot, shotIndex, bibles, String(state.framing || ''));
                if (frameCtx) {
                    if (resolvedPlacements) {
                        frameCtx.characterPlacements = resolvedPlacements;
                    }
                    logShotTrace(frameCtx, data.provider || activeProvider.id, fullPrompt);
                }
            } catch (traceErr) {
                console.warn('[shot-trace] Failed to log trace:', traceErr);
            }

            // Clear watchdog tracking on success
            generatingStartTimes.current.delete(shotIndex);
            if (capturedRowId) finishJob(`sb:${capturedRowId}`);

            // Q2: write back by captured shotRowId, not by shotIndex
            setShotStates((prev) =>
                prev.map((s) => s.shotRowId === capturedRowId ? {
                    ...s,
                    status: 'generated' as ShotImageStatus,
                    image: data,
                    error: null,
                    // Version history: save the old image before replacing
                    imageHistory: s.image ? [...(s.imageHistory || []), s.image] : (s.imageHistory || []),
                    activeVersion: -1,
                } : s)
            );

            // ── WRITE-AT-GENERATION: persist blob to IndexedDB + Bin index ──
            try {
                const { putMediaToBin } = await import('@/lib/bin-media');
                const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
                const { useProjectStore } = await import('@/stores/project-store');
                const pStore = useProjectStore.getState();
                const projectId = pStore.project?.id;
                // Q2 FIX: use capturedRowId (identity), NOT shotList[shotIndex] (position).
                // shotList[shotIndex] re-reads at async completion time — if the list shifted
                // during the API call, it points at a different shot.
                if (!capturedRowId) {
                    console.warn('[media-store] No capturedRowId — skipping persist for shotIndex', shotIndex);
                    return;
                }
                const shotId = capturedRowId;
                
                if (projectId && data?.url) {
                    // A4: unique per-take key — never overwrite a prior take's blob.
                    const takeId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
                    const mediaKey = MediaKey.shotImageVersion(projectId, shotId, takeId);
                    
                    // A4: do NOT delete the old blob — prior takes are kept as version history.
                    const existingRow = pStore.project?.shotRows.find(r => r.id === shotId);
                    
                    // Store blob in IndexedDB + mint BinAsset
                    const blob = await fetch(data.url).then(r => r.blob());
                    await putMediaToBin(blob, {
                        mediaKey,
                        type: 'shot',
                        label: `${existingRow?.beatLabel || existingRow?.action?.slice(0, 30) || 'Shot'} — Take ${String.fromCharCode(65 + (existingRow?.media?.imageVersions?.length ?? 0))}`,
                        shotRowId: shotId,
                    });
                    
                    // Seed the runtime URL cache so UI has it immediately
                    setCachedMediaUrl(mediaKey, data.url);
                    
                    // Write ref to project-store (persistent — tiny string, safe in JSON)
                    // Phase 3B: reads canonical imageVersions only.
                    // Migration function (migrateV1ToV2) handles old field names at load time.
                    const existingVersions = existingRow?.media?.imageVersions ?? [];
                    const existingMeta = existingRow?.media?.imageVersionMeta ?? [];
                    pStore.updateShotRow(shotId, {
                        media: {
                            imageRef: mediaKey,
                            // NOTE: imageVersions[] append has a theoretical read-modify-write
                            // race if two generations complete simultaneously on the same
                            // shot. Acceptable because generation is user-triggered and
                            // rarely concurrent. If "generated N takes, only N-1 saved"
                            // is ever reported, the fix is either a functional update
                            // (updateShotRow(id, prev => ...)) or a dedicated
                            // appendShotVersion(id, ref, meta) API in the store.
                            imageVersions: [...existingVersions, mediaKey],
                            imageVersionMeta: [...existingMeta, {
                                ref: mediaKey,
                                generatedAt: Date.now(),
                                provider: data.provider || activeProvider?.id || '',
                                label: `Take ${String.fromCharCode(65 + existingVersions.length)}`,
                                prompt: fullPrompt,
                                ...takeModelRec,
                            }],
                        },
                        status: 'done',
                    });
                    
                    console.log(`[media-store] ✅ Shot ${shotIndex} → ${mediaKey} (version ${existingVersions.length + 1})`);
                }
            } catch (mediaErr) {
                console.warn('[media-store] Non-fatal: failed to persist image:', mediaErr);
            }

            // Store placements on shot for carry-forward continuity
            if (resolvedPlacements && shotList[shotIndex]) {
                (shotList[shotIndex] as any).characterPlacements = resolvedPlacements;
            }

            // Auto-save image to project folder on disk
            const projName = useProjectStore.getState().project?.name;
            if (projName && data?.url) {
                autoSaveShotImage(projName, shotIndex, data.url);
            }
        } catch (err) {
            // Clear watchdog tracking on error
            generatingStartTimes.current.delete(shotIndex);

            const errorMessage = err instanceof Error
                ? (err.name === 'AbortError' ? 'Generation timed out (90s) — try again or switch providers' : err.message)
                : 'Unknown error';
            clientPipelineError('gen-text-to-image', 'Image Generator', `Shot ${shotIndex}: ${errorMessage}`);
            if (capturedRowId) failJob(`sb:${capturedRowId}`, errorMessage, 'unknown');
            // Q2: write back by captured shotRowId, not by shotIndex
            setShotStates((prev) =>
                prev.map((s) => s.shotRowId === capturedRowId
                    ? { ...s, status: 'error' as ShotImageStatus, error: errorMessage }
                    : s)
            );
            appToast.error(`Shot ${shotIndex + 1} failed`, errorMessage);
        }
    }, [shotList, activeProvider, modelOverrideId, isLocal, comfyStatus, comfyProvider, aspectRatio, imageSizeTarget, outputResolution, userConfig, failoverNotified, onToast, locationContext, visualTone, timeOfDay, visualPackIndex]);

    // ─── Generate ALL ───
    const generateAllShots = useCallback(async () => {
        if (!activeProvider) { warnNoImageEngine(); return; } // Job 36: before the cost confirm
        // Cost guard: confirm before generating real images
        const isMock = process.env.NEXT_PUBLIC_MOCK_IMAGES === 'true';
        const pendingCount = shotList.filter((s, i) => {
            const state = shotStatesRef.current[i];
            return !(state?.status === 'approved' || state?.status === 'generating' || state?.image?.url)
                && s.assetSource !== 'photo';
        }).length;

        if (!isMock && pendingCount > 3) {
            const confirmed = await askConfirm({
                message: `Generate ${pendingCount} real images with ${activeProvider?.name || 'AI'}? This will call the API ${pendingCount} times sequentially.`,
                okLabel: 'Generate',
                danger: false,
            });
            if (!confirmed) return;
        }

        setGeneratingAll(true);
        for (let i = 0; i < shotList.length; i++) {
            const state = shotStatesRef.current[i];
            // Skip shots that already have an image, are in progress, or are photo-backed
            if (state?.status === 'approved' || state?.status === 'generating' || state?.image?.url) continue;
            if (shotList[i]?.assetSource === 'photo') continue;
            await generateShotImage(i);
        }
        setGeneratingAll(false);
        // Summary toast
        const failedCount = shotStatesRef.current.filter(s => s.status === 'error').length;
        const doneCount = shotStatesRef.current.filter(s => s.status === 'generated' || s.status === 'approved').length;
        if (failedCount > 0) {
            appToast.warning(`${doneCount} shots generated, ${failedCount} failed — check cards for details`);
        } else if (doneCount > 0) {
            appToast.success(`All ${doneCount} shots generated successfully`);
        }
    }, [shotList, generateShotImage, activeProvider, onToast]);

    // ─── Generate SCENE shots (only specified indices) ───
    const generateSceneShots = useCallback(async (shotIndices: number[]) => {
        if (shotIndices.length === 0) return;
        if (!activeProvider) { warnNoImageEngine(); return; } // Job 36

        const isMock = process.env.NEXT_PUBLIC_MOCK_IMAGES === 'true';
        const pendingIndices = shotIndices.filter(i => {
            const state = shotStatesRef.current[i];
            return !(state?.status === 'approved' || state?.status === 'generating' || state?.image?.url)
                && shotList[i]?.assetSource !== 'photo';
        });

        if (pendingIndices.length === 0) {
            onToast?.('All shots in this scene already have images', 'info');
            return;
        }

        if (!isMock && pendingIndices.length > 3) {
            const confirmed = await askConfirm({
                message: `Generate ${pendingIndices.length} images for this scene?`,
                okLabel: 'Generate',
                danger: false,
            });
            if (!confirmed) return;
        }

        setGeneratingAll(true);
        for (const i of pendingIndices) {
            await generateShotImage(i);
        }
        setGeneratingAll(false);
        onToast?.(`Scene: ${pendingIndices.length} shots generated`, 'success');
    }, [shotList, generateShotImage, onToast, activeProvider]);

    // ─── Video generation (extracted to vpb-video-generation.ts) ───
    const { generateShotVideo, generateAllVideos, hydrateVideoForShot } = useVideoGeneration({
        shotList, platform, onToast, isLocal, comfyProvider,
        shotStates, videoStates, setVideoStates, setGeneratingAllVideos,
    });

    // ─── Export helpers (delegated to vpb-export.ts) ───
    const downloadAllImages = () => downloadAllImagesHelper(shotStates, conceptTitle, onToast);
    const exportStoryboardPdf = () => exportStoryboardPdfHelper(shotList, shotStates, conceptTitle);

    // ─── Shot management ───
    // Q2: insertShot/removeShot/reorderShot DELETED.
    // State auto-syncs from shotList prop via ID matching in the init effect.
    // Project-store handles insert/delete/reorder; shotList re-derives; init effect re-maps.

    // ─── Camera Orbit: image-conditioned regeneration ───

    const orbitRegenerate = async (shotIndex: number, direction: string) => {
        const state = shotStates[shotIndex];
        if (!state?.image?.url) return;
        if (!activeProvider) { warnNoImageEngine(); return; } // Job 36

        // Q2: capture ID at start for async write-back
        const capturedRowId = state.shotRowId;

        // Record the start time for the watchdog
        generatingStartTimes.current.set(shotIndex, Date.now());

        // Save current image to history before regenerating
        setShotStates((prev) =>
            prev.map((s) =>
                s.shotRowId === capturedRowId
                    ? {
                        ...s,
                        status: 'generating' as ShotImageStatus,
                        imageHistory: s.image ? [...(s.imageHistory || []), s.image] : (s.imageHistory || []),
                    }
                    : s
            )
        );

        const dirDesc = ORBIT_DESCRIPTIONS[direction] || direction;
        const shot = shotList[shotIndex];
        const originalPrompt = state.image?.promptUsed || shot?.visualPrompt || '';

        const subjectDesc = shot?.subjectDescription || '';
        const settingDesc = shot?.setting || '';

        const orbitPrompt = [
            `CAMERA REPOSITION — NEW VIEWING ANGLE.`,
            ``,
            dirDesc,
            ``,
            `The scene is the same as the reference image: same people, same clothing, same location, same lighting.`,
            `But the camera has PHYSICALLY MOVED to a new position, so we see the subjects from a completely different angle.`,
            subjectDesc ? `Subject: ${subjectDesc}.` : '',
            settingDesc ? `Setting: ${settingDesc}.` : '',
            `Scene: ${originalPrompt}`,
        ].filter(Boolean).join('\n');

        try {
            // BRIDGE-S5d: the SAME one model choice as generateShotImage — the picker decides local
            // vs cloud. ComfyUI keeps its own road; any cloud model goes through the Studio Bridge.
            // Both send the WHOLE key bag — no provider→one-key map, no hand-picked key fields.
            const chosenEngine = resolveImageEngine('text-to-image');
            const useLocal = chosenEngine ? chosenEngine.local && !!comfyConnected : isLocal;
            if (chosenEngine?.local && !comfyConnected) {
                throw new Error(`${chosenEngine.modelName} (your computer) isn't reachable — start ComfyUI or pick a cloud model in the Model menu.`);
            }
            // Send the current image as a reference for visual consistency (a data: URL — the
            // server can't read this browser's blob: URLs).
            const orbitRef = {
                type: 'scene' as const,
                label: `orbit-ref-${direction}`,
                dataUrl: await resolveAndCompress(state.image.url),
            };

            // AbortController with timeout to prevent infinite hangs
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);

            let data: GeneratedImage;
            if (useLocal) {
                const model = activeProvider?.models[0];
                const res = await fetch('/api/generate-image', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    signal: controller.signal,
                    body: JSON.stringify({
                        shotPrompt: orbitPrompt,
                        visualStyle: DEFAULT_VISUAL_STYLE,
                        config: {
                            provider: activeProvider?.id || '',
                            model: model?.id || '',
                            size: aspectRatio,
                            comfyUrl: comfyStatus?.url,
                        },
                        providerKeys: getProviderConfig(),
                        referenceImages: [orbitRef],
                    }),
                });
                const localData = await res.json();
                // ── Usage tracking: record orbit regeneration cost ──
                recordUsageFromResponse(localData);
                if (!res.ok) throw new Error(localData.error || 'Orbit regeneration failed');
                data = localData as GeneratedImage;
            } else {
                const preferredProvider = chosenEngine?.providerId || undefined;
                const pickedOptions = pickedModelOptions(chosenEngine, chosenEngine ? useImageEngine.getState().promptByModel[chosenEngine.providerId] : undefined);
                const res = await fetch('/api/studio-bridge', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    signal: controller.signal,
                    body: JSON.stringify({
                        request: {
                            type: 'image',
                            capability: 'text-to-image',
                            prompt: orbitPrompt,
                            allReferenceImages: [orbitRef],
                            aspectRatio,
                            ...(pickedOptions ? { providerOptions: pickedOptions } : {}),
                        },
                        preferredProvider,
                        providerKeys: getProviderConfig(),
                    }),
                });
                const bridgeData = await res.json();
                // ── Usage tracking: record orbit regeneration cost ──
                recordUsageFromResponse(bridgeData);
                if (!res.ok) {
                    console.error('[VPB] Orbit Studio Bridge error response:', JSON.stringify(bridgeData, null, 2));
                    throw new Error(bridgeData.error || `Orbit regeneration failed (${res.status})`);
                }
                // Lost-clip fix follow-up (t_2185e90a, Hole #3): see the non-orbit branch above.
                if (bridgeData.pending) throw new Error(bridgeData.message);
                const outUrl = bridgeData.outputBase64 ? `data:image/png;base64,${bridgeData.outputBase64}`
                    : (bridgeData.cdnUrl || bridgeData.outputUrl || bridgeData.url || '');
                if (!outUrl) throw new Error('Studio Bridge returned no image data');
                const orbitModel = takeModelFromResponse(bridgeData, pickedOptions?.model as string | undefined);
                if (orbitModel.modelWarning) {
                    appToast.warning(`Shot ${shotIndex + 1}: ${orbitModel.modelWarning}`, 'vpb-generation');
                }
                data = {
                    url: outUrl,
                    provider: bridgeData.provider || preferredProvider || 'studio-bridge',
                    model: orbitModel.modelAnswered || '',
                    promptUsed: orbitPrompt,
                    timestamp: Date.now(),
                } as GeneratedImage;
            }
            clearTimeout(timeoutId);

            // Clear watchdog tracking on success
            generatingStartTimes.current.delete(shotIndex);

            // Q2: write back by capturedRowId
            setShotStates((prev) =>
                prev.map((s) =>
                    s.shotRowId === capturedRowId
                        ? {
                            ...s,
                            status: 'generated' as ShotImageStatus,
                            image: data,
                            error: null,
                            activeVersion: -1,
                        }
                        : s
                )
            );

            // ── WRITE-AT-GENERATION: persist orbit image to IndexedDB + Bin index ──
            try {
                const { putMediaToBin } = await import('@/lib/bin-media');
                const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
                const { useProjectStore: projStore } = await import('@/stores/project-store');
                const pStore = projStore.getState();
                const projectId = pStore.project?.id;
                // Q2 FIX: use capturedRowId (identity), NOT shotList[shotIndex] (position).
                if (!capturedRowId) {
                    console.warn('[media-store] No capturedRowId — skipping orbit persist for shotIndex', shotIndex);
                    return;
                }
                const shotId = capturedRowId;
                
                if (projectId && data?.url) {
                    // A4: unique per-take key — never overwrite a prior take's blob.
                    const takeId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
                    const mediaKey = MediaKey.shotImageVersion(projectId, shotId, takeId);
                    const existingRow = pStore.project?.shotRows.find((r: { id: string; media?: { imageRef?: string; videoRef?: string } }) => r.id === shotId);
                    // A4: keep prior takes — no delMedia.
                    
                    const blob = await fetch(data.url).then((r: Response) => r.blob());
                    await putMediaToBin(blob, {
                        mediaKey,
                        type: 'shot',
                        label: `${existingRow?.beatLabel || 'Shot'} — Orbit Take ${String.fromCharCode(65 + (existingRow?.media?.imageVersions?.length ?? 0))}`,
                        shotRowId: shotId,
                    });
                    setCachedMediaUrl(mediaKey, data.url);
                    // Phase 3B: reads canonical imageVersions only.
                    const existingVersions = existingRow?.media?.imageVersions ?? [];
                    const existingMeta = existingRow?.media?.imageVersionMeta ?? [];
                    pStore.updateShotRow(shotId, {
                        media: {
                            imageRef: mediaKey,
                            imageVersions: [...existingVersions, mediaKey],
                            imageVersionMeta: [...existingMeta, {
                                ref: mediaKey,
                                generatedAt: Date.now(),
                                provider: data.provider || activeProvider?.id || '',
                                label: `Take ${String.fromCharCode(65 + existingVersions.length)}`,
                                prompt: orbitPrompt,
                            }],
                        },
                        status: 'done',
                    });
                    console.log(`[media-store] ✅ Orbit ${shotIndex} → ${mediaKey} (version ${existingVersions.length + 1})`);
                }
            } catch (mediaErr) {
                console.warn('[media-store] Non-fatal: orbit image persist failed:', mediaErr);
            }
        } catch (err) {
            // Clear watchdog tracking on error
            generatingStartTimes.current.delete(shotIndex);

            const msg = err instanceof Error
                ? (err.name === 'AbortError' ? 'Orbit generation timed out (90s) — try again' : err.message)
                : 'Orbit regeneration failed';
            // Q2: write back by capturedRowId
            setShotStates((prev) =>
                prev.map((s) =>
                    s.shotRowId === capturedRowId
                        ? { ...s, status: 'error' as ShotImageStatus, error: msg }
                        : s
                )
            );
        }
    };

    const clearAllImages = useCallback(() => {
        setShotStates(prev => prev.map(s => ({
            ...s,
            status: 'idle' as ShotImageStatus,
            image: null,
            error: null,
            imageHistory: [],
            activeVersion: -1,
        })));
        onToast?.('All storyboard images cleared', 'info');
    }, [onToast]);

    const clearSceneImages = useCallback((shotRowIds: string[]) => {
        const idSet = new Set(shotRowIds);
        // Snapshot state BEFORE clearing — this is what Ctrl+Z restores
        const snapshot = snapshotShotsForUndo(shotStates, shotRowIds);
        if (snapshot.length > 0) {
            // Push onto the unified undo stack as a 'clear' step
            storyboardUndoStack.current.push({ kind: 'clear', snapshot });
            markUndoable('storyboard');
        }
        setShotStates(prev => prev.map(s => idSet.has(s.shotRowId || '') ? {
            ...s,
            status: 'idle' as ShotImageStatus,
            image: null,
            error: null,
            imageHistory: [],
            activeVersion: -1,
        } : s));
        onToast?.(`Cleared ${shotRowIds.length} scene images`, 'info');
    }, [onToast, shotStates]);

    /** Read a shot's current image URL from the ref (not closure state).
     *  Use this AFTER a state change to get the committed value. */
    const readShotImageUrl = useCallback((shotRowId: string): string | undefined => {
        const state = shotStatesRef.current.find(s => s.shotRowId === shotRowId);
        return state?.image?.url;
    }, []);
    
    /** Undo the last scene clear — restores all shots from the last snapshot */
    const undoClearScene = useCallback(() => {
        const step = storyboardUndoStack.current.pop();
        if (!step || step.kind !== 'clear') {
            // If the last step was a delete, this isn't the right undo — put it back
            if (step && step.kind === 'delete') {
                storyboardUndoStack.current.push(step);
            }
            reportUndo({ system: 'storyboard', kind: 'undo', ok: false, message: 'Nothing to undo — no cleared images to restore.' });
            onToast?.('Nothing to undo', 'info');
            return;
        }
        const snapshot = step.snapshot;
        setShotStates(prev => {
            const restored = [...prev];
            // Restore each shot from the snapshot
            for (const s of snapshot) {
                const idx = restored.findIndex(r => r.shotRowId === s.shotRowId);
                if (idx >= 0) {
                    restored[idx] = {
                        ...restored[idx],
                        image: s.image,
                        imageHistory: s.imageHistory,
                        activeVersion: s.activeVersion,
                        status: s.status,
                    };
                }
            }
            return restored;
        });
        
        // Verify AFTER the screen has taken the change (reading the ref straight away sees the OLD list).
        const started = Date.now();
        const check = () => {
            const allRestored = snapshot.every(s => shotStatesRef.current.find(st => st.shotRowId === s.shotRowId)?.image?.url === s.image?.url);
            if (allRestored) {
                if (storyboardUndoStack.current.length === 0) unmarkUndoable('storyboard');
                reportUndo({ system: 'storyboard', kind: 'undo', ok: true, message: `Ctrl+Z · put back ${snapshot.length} picture${snapshot.length === 1 ? '' : 's'} in the scene` });
                onToast?.('Restored cleared images', 'info');
                return;
            }
            if (Date.now() - started < 3000) { setTimeout(check, 100); return; }
            reportUndo({ system: 'storyboard', kind: 'undo', ok: false, message: 'Restore failed — some pictures not restored' });
            onToast?.('Ctrl+Z failed: some pictures did not come back', 'error');
        };
        setTimeout(check, 0);
    }, [onToast]);

    /** Undo the last shot deletion — puts the shot back in its place with all its picture versions.
     *  Says "brought back" only after re-reading the shot AND its picture; otherwise a loud error. */
    const undoDeleteShot = useCallback(() => {
        const step = storyboardUndoStack.current.pop();
        if (!step || step.kind !== 'delete') {
            if (step) storyboardUndoStack.current.push(step);
            reportUndo({ system: 'storyboard', kind: 'undo', ok: false, message: 'Nothing to undo — no deleted shot to restore.' });
            onToast?.('Nothing to undo', 'info');
            return;
        }
        const snapshot = step.snapshot;
        const id = snapshot.shotRow.id;
        const restored = restoreDeletedShot(snapshot, useProjectStore.getState(), (rowId, st) => pendingPictureRestoreRef.current.set(rowId, st));
        if (!restored) {
            reportUndo({ system: 'storyboard', kind: 'undo', ok: false, message: 'Restore failed — a shot with that id is already there' });
            onToast?.('Could not bring the shot back: a shot with that id is already there', 'error');
            return;
        }
        const wantPicture = !!snapshot.imageState?.image?.url;
        const started = Date.now();
        const check = () => {
            const rowBack = useProjectStore.getState().shotRowExists(id);
            const st = shotStatesRef.current.find(s => s.shotRowId === id);
            const pictureBack = !wantPicture || st?.image?.url === snapshot.imageState?.image?.url;
            if (rowBack && st && pictureBack) {
                if (storyboardUndoStack.current.length === 0) unmarkUndoable('storyboard');
                const n = snapshot.imageState?.imageHistory?.length ?? 0;
                reportUndo({ system: 'storyboard', kind: 'undo', ok: true, message: `Ctrl+Z · brought back the deleted shot${n ? ` with ${n} picture version${n === 1 ? '' : 's'}` : ''}` });
                onToast?.('Brought back the deleted shot', 'info');
                return;
            }
            if (Date.now() - started < 3000) { setTimeout(check, 100); return; }
            pendingPictureRestoreRef.current.delete(id);
            const why = !rowBack ? 'the shot is not back' : !st ? 'the shot is not on screen' : 'its picture did not come back';
            reportUndo({ system: 'storyboard', kind: 'undo', ok: false, message: `Restore failed — ${why}` });
            onToast?.(`Ctrl+Z failed: ${why}`, 'error');
        };
        setTimeout(check, 0);
    }, [onToast]);

    return {
        // State
        providers, shotStates, videoStates, activeProvider, isLocal, aspectRatio, cssAspect,
        loadingProviders, generatingAll, generatingAllVideos, userConfig,
        approvedCount, generatedCount, videoGeneratedCount, hasAnyImages, hasAnyVideos,
        exportProgress, stitchStatus, stitchedVideoUrl,
        regenFeedback, showRegenInput, lightboxUrl, lightboxShotIndex, visualPackIndex,
        shotStateById, videoStateById, shotStatesRef, readShotImageUrl,
        // Actions
        generateShotImage, generateAllShots, generateSceneShots, generateShotVideo, generateAllVideos,
        updateShotStatus, updateShotFraming, updateShotAngle,
        setShotStates, setVideoStates, setRegenFeedback, setShowRegenInput,
        setLightboxUrl, setLightboxShotIndex,
        setExportProgress, setStitchStatus, setStitchedVideoUrl,
        downloadImage, downloadAllImages, exportStoryboardPdf,
        orbitRegenerate, clearAllImages, clearSceneImages, undoClearScene, undoDeleteShot,
        hydrateVideoForShot, markUndoable, unmarkUndoable,
        storyboardUndoStack,
        setProviderOverride: (providerId: string | null, modelId?: string) => {
            setProviderOverrideId(providerId);
            setModelOverrideId(modelId);
        },
        providerOverrideId, modelOverrideId,
    };
}
