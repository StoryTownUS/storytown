'use client';
import { GPU_ONLY_HINT } from '@/lib/project-lora';
import { withLightBox } from './card/light-box';

import React, { memo, useState, useCallback, useEffect, useRef } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';
import { buildTransitionFilename } from '@/lib/transition-naming';
import { useProjectStore } from '@/stores/project-store';
import { useThumbUrl, useMediaUrls } from '@/hooks/use-media-url';
import { useTimelineSink } from './ltx/timeline-sink';
import { appToast } from '@/hooks/use-app-toast';
import { saveExport } from '@/lib/authorship/app/export-door';
import MuybridgeMotionTrackEditor, { type MotionTrackData } from './MuybridgeMotionTrackEditor';
import MuybridgeInpaintEditor, { type InpaintData } from './MuybridgeInpaintEditor';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { ltxLoras, type LtxLora } from '@/lib/ai/comfyui-client';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { useBibleMentionBox } from '@/components/BibleMentions';
import type { MentionLink } from '@/lib/bible-mentions';
import type {
    VideoControlsDescriptor,
    VideoControlConstraint,
    DurationOption,
    Resolution,
} from '@/lib/studio-bridge/types';

import { StSelect } from '@/components/ui/select';
import { LoadingLine } from '@/components/ui/loading-line';
export const DEFAULT_OUTPUT_PROMPT = 'Smooth cinematic motion transitioning between the provided keyframes. Maintain visual continuity, consistent lighting, and natural movement.';

export interface OutputNodeData {
    label: string;
    /** Live-derived label from wiring (e.g. "SC1: 1A T2→1B T3").
     *  Computed by the sync effect, displayed unless user has manually edited. */
    derivedLabel?: string;
    /** True if the user has manually edited the label input — locks out auto-derive */
    userEditedLabel?: boolean;
    videoUrl?: string | null;
    /** Durable media-store key for the finished video. Set by boot hydration
     *  instead of a resolved blob URL — the blob loads lazily on play. */
    videoKey?: string | null;
    status: 'idle' | 'generating' | 'done' | 'error';
    errorMessage?: string;
    onRun?: () => void;
    /** LTX-only Upscale 2x of this card's finished take (LTX's own second pass). */
    onUpscaleLtx?: () => void;
    connectedFrames?: { first?: string; mid?: string; last?: string };
    /** Phase 1: References — MULTI image inputs (Ingredients mechanism). Additive to connectedFrames. */
    connectedReferences?: string[];
    /** Phase 10: manually-added ingredient images (data URLs). Separate from the
     *  cable-fed connectedReferences — those come from edges and are not removable here. */
    ingredientKeys?: string[];
    hasComfyKey?: boolean;
    prompt?: string;
    durationSeconds?: number;
    /** Phase 8: TRUE (default) = model picks the length (auto); false = pin durationSeconds manually. UI-only. */
    durationAuto?: boolean;
    /** Camera motion token — appended to the motion prompt at generate time (LTX camera LoRAs removed) */
    cameraMotion?: string;
    /** Phase 4: Union control (structure guidance) — persisted settings only, generation not wired yet.
     *  Mode '' = off; 'depth' | 'canny' | 'pose'. Strength 0–1 (default 1). */
    unionMode?: string;
    unionStrength?: number;
    /** Phase 5: drawn motion path(s) — persisted node data; generation not wired yet. */
    motionTrack?: MotionTrackData;
    /** Phase 6: inpaint/outpaint mask + prompt — persisted node data; generation not wired yet. */
    inpaint?: InpaintData;
    /** Phase 8 Advanced: negative prompt (WIRED to generate), seed + style LoRA (capture-only for now). */
    negativePrompt?: string;
    seed?: string;
    styleLora?: string;
    /** Phase 9 header: provider list + selection, mirrored from the panel's provider props. */
    providers?: Array<{ id: string; name: string; available: boolean }>;
    /** True once the graph has mirrored in a resolved capabilities fetch. Distinguishes
     *  "still loading" (undefined/false → "Loading providers…") from "loaded but genuinely
     *  empty" (true + [] → "No providers available"). Set by the graph's mirror effect. */
    providersLoaded?: boolean;
    providerId?: string;
    /** Phase 9: LTX Fast|Pro variant — capture-only. TODO Phase 5: drive resolution/duration matrices. */
    variant?: 'fast' | 'pro';
    /** Phase 9 capture-only stubs (TODO Phase 6 audio / Phase 3 V2V). */
    referenceAudioKey?: string;
    motionRefClipKey?: string;
    /** Phase 9 flags — capture-only. TODO Phase 6. */
    enhancePrompt?: boolean;
    multiShot?: boolean;
    syncAudio?: boolean;
    /** Phase 9 format override — each falls back to the PROJECT value when unset. Capture-only.
     *  TODO Phase 2: honor these overrides in the generate payload (it uses project resolution today). */
    orientation?: string;
    resolution?: string;
    fps?: number;
    /** Project defaults mirrored in by the graph so the selects can show "inherited" values. */
    projectResolution?: string;
    projectAspect?: string;
    /** Provider-specific allowed durations (e.g. [4,6,8] for Veo) */
    allowedDurations?: number[];
    /** "@" picks by Bible id (lib/bible-mentions MentionLink) — the words keep "@Sal", the link keeps the id. */
    mentions?: MentionLink[];
    /** `mentions` given = save the picks too (omitted = keep the saved ones). */
    onPromptChange?: (nodeId: string, text: string, mentions?: MentionLink[]) => void;
    onDurationChange?: (nodeId: string, seconds: number) => void;
    onCameraMotionChange?: (nodeId: string, value: string) => void;
    onDurationAutoChange?: (nodeId: string, auto: boolean) => void;
    onUnionChange?: (nodeId: string, patch: { unionMode?: string; unionStrength?: number }) => void;
    onMotionTrackChange?: (nodeId: string, v: MotionTrackData) => void;
    onInpaintChange?: (nodeId: string, v: InpaintData) => void;
    onNegativePromptChange?: (nodeId: string, text: string) => void;
    onAdvancedChange?: (nodeId: string, patch: { seed?: string; styleLora?: string }) => void;
    onProviderChange?: (id: string) => void;
    onVariantChange?: (nodeId: string, v: 'fast' | 'pro') => void;
    /** One merge handler for the capture-only toggles/stubs (fewest handlers). */
    onFlagsChange?: (nodeId: string, patch: { enhancePrompt?: boolean; multiShot?: boolean; syncAudio?: boolean; referenceAudioKey?: string; motionRefClipKey?: string }) => void;
    onFormatChange?: (nodeId: string, patch: { orientation?: string; resolution?: string; fps?: number }) => void;
    onIngredientsChange?: (nodeId: string, list: string[]) => void;
    onDismissError?: (nodeId: string) => void;
    /** A4b: persist label + userEditedLabel flag to node data */
    onLabelChange?: (nodeId: string, label: string, userEditedLabel?: boolean) => void;
    hasPromptOverride?: boolean;
    /** #48: Stable container serial (T-1, T-2, ...) — assigned at creation, never changes.
     *  Used as fallback identity when the container's sources are not shot nodes. */
    containerSerial?: string;
    /** #59: Identity from connected shot nodes — for download filenames */
    fromShotRowId?: string;
    toShotRowId?: string;
    [key: string]: unknown;
}

/* Port definitions — position + color by KIND (M3.2m: matches wire palette) */
const PORTS: { id: string; tag: string; color: string; left: string; tip: string; comfyOnly?: boolean }[] = [
    { id: 'first',  tag: '1st',  color: '#64a0ff', left: '10%', tip: 'First Frame — start frame for generation' },
    { id: 'last',   tag: 'last', color: '#64a0ff', left: '30%', tip: 'Last Frame — end frame for keyframed generation' },
    { id: 'refs',   tag: 'refs', color: '#ff9030', left: '50%', tip: 'References — connect image nodes (character, garment, prop). Accepts MULTIPLE.' },
    { id: 'sfx',    tag: '♪',   color: '#64d082', left: '70%', tip: 'SFX — connect Audio Out for sound effects' },
    { id: 'prompt', tag: '✏',   color: '#ff9030', left: '90%', tip: 'Prompt — connect a Prompt Modifier to override the inline prompt' },
];

const DEFAULT_DURATION_OPTIONS = [3, 5, 8, 12] as const;

/** Camera motion options — value (prompt token) → label. LTX-2.5 expresses camera
 *  moves as prompt tokens (LoRAs removed); the phrase is appended at generate time. */
const CAMERA_MOTION_OPTIONS: { value: string; label: string }[] = [
    { value: '',            label: 'None (still camera)' },
    { value: 'dolly-in',    label: 'Dolly in' },
    { value: 'dolly-out',   label: 'Dolly out' },
    { value: 'pan-left',    label: 'Pan left' },
    { value: 'pan-right',   label: 'Pan right' },
    { value: 'tilt-up',     label: 'Tilt up' },
    { value: 'tilt-down',   label: 'Tilt down' },
    { value: 'zoom-in',     label: 'Zoom in' },
    { value: 'zoom-out',    label: 'Zoom out' },
    { value: 'orbit-left',  label: 'Orbit left' },
    { value: 'orbit-right', label: 'Orbit right' },
    { value: 'push-in',     label: 'Push in' },
    { value: 'pull-out',    label: 'Pull out' },
];

/** Phase 4: Union control modes — structure guidance ('' = off). Generation not wired yet. */
const UNION_MODE_OPTIONS: { value: string; label: string }[] = [
    { value: '',      label: 'Off' },
    { value: 'depth', label: 'Depth' },
    { value: 'canny', label: 'Canny' },
    { value: 'pose',  label: 'Pose' },
];

/* Phase 9 format options (capture-only overrides of the project settings) */
const ORIENTATION_OPTIONS = ['16:9 Landscape', '9:16 Portrait', '1:1 Square', '4:5', '2.39:1'];
const RESOLUTION_OPTIONS = ['720p', '1080p', '4K'];
const FPS_OPTIONS = [24, 25, 30, 48, 50];

/** Where a provider actually runs, keyed by catalog id.
 *  LOCAL = the user's own ComfyUI · DIRECT = their own vendor API key · FAL = via fal.ai · CLOUD = everything else. */
const PROVIDER_BADGES: Record<string, { label: string; color: string }> = {
    // Local ComfyUI
    'comfyui-ltx':      { label: 'LOCAL',  color: '#ff9030' },
    'comfyui':          { label: 'LOCAL',  color: '#ff9030' },
    // User's own vendor API key
    'ltx-direct':       { label: 'DIRECT', color: '#64a0ff' },
    // fal.ai
    'ltx-video':        { label: 'FAL',    color: '#33c4c9' },
    'fal-ltx':          { label: 'FAL',    color: '#33c4c9' },
    'fal-seedance':     { label: 'FAL',    color: '#33c4c9' },
    'fal-seedance-2.5': { label: 'FAL',    color: '#33c4c9' },
    'fal-kling':        { label: 'FAL',    color: '#33c4c9' },
    'kling':            { label: 'FAL',    color: '#33c4c9' },
    'fal-wan3':         { label: 'FAL',    color: '#33c4c9' },
    'fal-flux3':        { label: 'FAL',    color: '#33c4c9' },
    'fal-minimax-h3':   { label: 'FAL',    color: '#33c4c9' },
    'fal-grok-video':   { label: 'FAL',    color: '#33c4c9' },
    'fal-happyhorse':   { label: 'FAL',    color: '#33c4c9' },
    'fal-marey':        { label: 'FAL',    color: '#33c4c9' },
    'fal-marey-transfer': { label: 'FAL',  color: '#33c4c9' },
    // Google (t_22926c81: the Veo preview ids were shut down 2026-10-22 → one live id)
    'google-omni':      { label: 'GOOGLE', color: '#4a90ff' },
    // Runway native
    'runway':           { label: 'RUNWAY', color: '#b47cff' },
    'runway-gen4':      { label: 'RUNWAY', color: '#b47cff' },
    // Replicate
    'wan-replicate':    { label: 'REPLIC', color: '#5c6cff' },
    'wan-2.1':          { label: 'REPLIC', color: '#5c6cff' },
    // OpenRouter aggregator
    'openrouter-video': { label: 'OPENRT', color: '#64a0ff' },
};
/** "ltx-2.3-22b-ic-lora-ingredients-0.9.safetensors" → "ic lora ingredients".
 *  The filename is the render machine's business; the picker is the filmmaker's. */
function loraLabel(file: string): string {
    return file
        .replace(/\.safetensors$/i, '')
        .replace(/^.*[\\/]/, '')
        .replace(/^ltx-[\d.]+-\d+b-/i, '')
        .replace(/-ref[\d.]+$/i, '')
        .replace(/-[\d.]+$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();
}

function providerBadge(id?: string): { label: string; color: string } {
    return PROVIDER_BADGES[id || ''] ?? { label: 'CLOUD', color: '#64a0ff' };
}

/* ══════════════════════════════════════════════════════════════════════════
   Provider-capability reshaping (card t_fd718f36).
   The node's provider dropdown speaks the /api/capabilities CATALOG ids
   ('ltx-video', 'google-omni', …); the videoControls descriptor lives on the
   studio-bridge REGISTRY manifests, whose ids differ ('fal-ltx', 'google-omni').
   Bridge only the ids that actually carry a descriptor today (LTX + Google); every
   other provider resolves to undefined → the node keeps its legacy controls.
   ══════════════════════════════════════════════════════════════════════════ */
const CATALOG_TO_MANIFEST_ID: Record<string, string> = {
    'ltx-video': 'fal-ltx',    // fal.ai LTX 2.x — has videoControls
    // t_22926c81: Google video's one live manifest is google-omni (Gemini Omni Flash).
    // Old saved picks using a retired Veo id still resolve via PROVIDER_ALIASES.
    'google-omni': 'google-omni',
    'google-veo': 'google-omni',
    'google-veo-fast': 'google-omni',
    'google-veo-lite': 'google-omni',
};

/** Resolve the selected provider's videoControls descriptor, if any. */
function videoControlsFor(providerId?: string): VideoControlsDescriptor | undefined {
    if (!providerId) return undefined;
    const manifestId = CATALOG_TO_MANIFEST_ID[providerId] ?? providerId;
    return getProviderById(manifestId)?.videoControls;
}

/** Descriptor resolutions use the shared Resolution type ('4k'); the node's
 *  Format select speaks display labels ('4K'). Map both ways. */
function resLabel(r: Resolution): string {
    return r === '4k' ? '4K' : r;
}
function toResolution(label: string): Resolution {
    return (label === '4K' ? '4k' : label) as Resolution;
}

/** Effective option matrix for a descriptor + selected tier. Per the descriptor
 *  contract, undefined tier fields fall back to the descriptor's top-level values. */
interface EffectiveMatrix {
    durationsSec: DurationOption[];
    resolutions: Resolution[];
    fps: number[];
    constraints: VideoControlConstraint[];
    supportsAuto: boolean;
}
function effectiveMatrix(desc: VideoControlsDescriptor, variant: 'fast' | 'pro'): EffectiveMatrix {
    const tier = desc.tiers?.find(t => t.id === variant);
    const durationsSec = tier?.durationsSec ?? desc.durationsSec;
    return {
        durationsSec,
        resolutions: tier?.resolutions ?? desc.resolutions,
        fps: tier?.fps ?? desc.fps ?? [],
        constraints: tier?.constraints ?? desc.constraints ?? [],
        supportsAuto: durationsSec.includes('auto'),
    };
}

/** Hint to hang off a resolution <option> when that resolution forces a duration
 *  (e.g. Veo 1080p/4K → 8s). Null when the resolution has no such constraint. */
function resConstraintHint(res: Resolution, constraints: VideoControlConstraint[]): string | null {
    for (const c of constraints) {
        if (c.ifResolutionIn?.includes(res) && c.requiresDurationSec != null) {
            return c.hint ?? `needs ${c.requiresDurationSec}s`;
        }
    }
    return null;
}

/** Evaluate the current selection against the effective constraints and return
 *  human-readable violations. House law: surface invalid combos loudly — never
 *  a silent clamp that lies about what will render. */
function activeConstraintWarnings(
    matrix: EffectiveMatrix,
    effResLabel: string,
    durationSec: number,
    durationAuto: boolean,
    fps: number,
): string[] {
    const res = toResolution(effResLabel);
    const out: string[] = [];
    for (const c of matrix.constraints) {
        // Direction 1: a chosen resolution requires an exact duration.
        if (c.ifResolutionIn?.includes(res) && c.requiresDurationSec != null) {
            if (durationAuto) {
                out.push(`${effResLabel}: ${c.hint ?? `requires ${c.requiresDurationSec}s`} — set a manual duration.`);
            } else if (durationSec !== c.requiresDurationSec) {
                out.push(c.hint ?? `${effResLabel} requires a ${c.requiresDurationSec}s duration (currently ${durationSec}s).`);
            }
        }
        // Direction 2: a duration over a threshold restricts resolution/fps.
        if (c.ifDurationSecOver != null && !durationAuto && durationSec > c.ifDurationSecOver) {
            if (c.requiresResolutionIn && !c.requiresResolutionIn.includes(res)) {
                out.push(c.hint ?? `Over ${c.ifDurationSecOver}s requires ${c.requiresResolutionIn.map(resLabel).join('/')} (currently ${effResLabel}).`);
            }
            if (c.requiresFpsIn && !c.requiresFpsIn.includes(fps)) {
                out.push(c.hint ?? `Over ${c.ifDurationSecOver}s requires ${c.requiresFpsIn.join('/')} fps (currently ${fps} fps).`);
            }
        }
    }
    return out;
}

/**
 * M3.2t: Open video in a popup browser window with a self-contained HTML player.
 * Works with blob:, data:, and http(s) URLs. The popup has its own controls,
 * can be closed independently, and sidesteps all React Flow rendering issues.
 */
export function openVideoPopup(videoUrl: string, title: string, downloadFilename?: string) {
    const w = 960;
    const h = 600;
    const left = Math.round((screen.width - w) / 2);
    const top = Math.round((screen.height - h) / 2);

    const safeTitle = title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${safeTitle}</title>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
    background: #0a0a0f;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100vh;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    color: #fff;
    overflow: hidden;
}
video {
    width: 100%;
    max-height: calc(100vh - 48px);
    border-radius: 4px;
    background: #000;
    outline: none;
}
.bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 8px 16px;
    background: rgba(255,255,255,0.04);
}
.bar-title {
    font-size: 13px;
    font-weight: 600;
    color: rgba(255,255,255,0.6);
}
.bar-dl {
    padding: 4px 14px;
    background: rgba(255,255,255,0.08);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 5px;
    color: rgba(255,255,255,0.8);
    font-size: 12px;
    text-decoration: none;
    cursor: pointer;
}
.bar-dl:hover { background: rgba(255,255,255,0.15); color: #fff; }
</style>
</head>
<body>
<video src="${videoUrl}" controls controlsList="nodownload" autoplay loop playsinline></video>
<div class="bar">
    <span class="bar-title">${safeTitle}</span>
    <a class="bar-dl" href="${videoUrl}" download="${downloadFilename || `${safeTitle.replace(/\s+/g, '_')}.mp4`}">⬇ Download</a>
</div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html' });
    const blobUrl = URL.createObjectURL(blob);

    const popup = window.open(blobUrl, '_blank',
        `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes`
    );
    if (!popup) {
        // Popup blocked — fall back to new tab
        window.open(blobUrl, '_blank');
    }
}

const MuybridgeOutputNode = memo(function MuybridgeOutputNode({ id, data }: NodeProps) {
    const d = data as OutputNodeData;
    // #59 A4: Show derivedLabel (from wiring) unless user has manually edited
    const [userEdited, setUserEdited] = useState(!!d.userEditedLabel);
    // A4b: if user edited, d.label has their persisted text; otherwise prefer derivedLabel
    const [label, setLabel] = useState(d.userEditedLabel ? (d.label || 'Output') : (d.derivedLabel || d.label || 'Output'));
    const timelineSink = useTimelineSink();  // Story Town: present only inside the LTX editor shell

    // #59: Compute canonical download filename from identity
    const project = useProjectStore(s => s.project);
    const downloadFilename = (() => {
        const projectName = project?.name || 'Project';
        const shotRows = project?.shotRows ?? [];
        const scenes = project?.scenes ?? [];
        const takeLetter = 'A'; // Current take — first by default
        const resolution = '1080p'; // Default — could be derived from generation settings
        return buildTransitionFilename(
            projectName,
            d.fromShotRowId,
            d.toShotRowId,
            d.containerSerial,
            takeLetter,
            resolution,
            shotRows,
            scenes,
        );
    })();
    
    // Sync label from derivedLabel when user hasn't manually edited
    const derivedLabel = d.derivedLabel;
    const prevDerived = React.useRef(derivedLabel);
    if (derivedLabel !== prevDerived.current) {
        prevDerived.current = derivedLabel;
        if (!userEdited && derivedLabel) {
            setLabel(derivedLabel);
        }
    }

    const isGenerating = d.status === 'generating';

    /* LoRA options come from the BOX and nowhere else (#72, owner decision: local
       only — nothing downloaded, nothing bundled). Grouped, because a style LoRA and
       an IC-LoRA load identically but do opposite jobs: one grades, one controls
       structure. Flux LoRAs are excluded — they fail inside an LTX graph. */
    const [loras, setLoras] = useState<LtxLora[]>([]);
    // null = still asking the GPU; a string = the read failed (said in the tooltip, never "no LoRAs yet")
    const [lorasRead, setLorasRead] = useState<'loading' | 'ready' | string>('loading');
    const isLocalProvider = String(d.provider ?? '').startsWith('comfy');
    useEffect(() => {
        if (!isLocalProvider) return;
        let alive = true;
        ltxLoras().then(l => { if (alive) { setLoras(l); setLorasRead('ready'); } })
            .catch((e: unknown) => { if (alive) setLorasRead(`Couldn't read the LoRAs on your GPU: ${e instanceof Error ? e.message : String(e)}`); });
        return () => { alive = false; };
    }, [isLocalProvider]);
    // M3.2q: videoUrl is now either an IDB-resolved blob (valid this session),
    // a proxy URL, or a data: URI. All are playable.
    // MEMORY: after reload, boot hydration sets only videoKey (no blob loaded);
    // we resolve it lazily on first play and cache the URL in local state.
    const [lazyUrl, setLazyUrl] = useState<string | null>(null);
    const [motionEditorOpen, setMotionEditorOpen] = useState(false);
    const [inpaintEditorOpen, setInpaintEditorOpen] = useState(false);
    const [provMenuOpen, setProvMenuOpen] = useState(false);
    // Assets come from the REAL Bin drawer (globally mounted) via its pick mode.
    // Node data holds DURABLE media keys only — never a blob:/object URL, which dies on
    // reload. Display URLs are resolved per-session from those keys below.
    const pickFromBin = useCallback((role: 'image' | 'video' | 'audio', multiple?: boolean) =>
        usePipelineUIStore.getState().requestBinPick({ role, multiple }), []);
    const videoUrl = d.videoUrl || lazyUrl || undefined;
    const videoKey = d.videoKey || undefined;
    const isDone = d.status === 'done';
    /** Upscale 2× (LTX) shows only for takes made by LTX on the GPU. */
    const isLtxTake = ['comfyui-ltx', 'comfyui'].includes(String(d.providerId ?? (d as { provider?: string }).provider ?? ''));
    const frames = d.connectedFrames;
    const hasComfyKey = d.hasComfyKey !== false;
    const currentPrompt = d.prompt ?? DEFAULT_OUTPUT_PROMPT;
    // "@" picks kept by id on the node (data.mentions → the graph's run) so a renamed Bible entry still resolves.
    // The ref carries the words a pick just wrote — the link write lands in the same tick.
    const promptRef = useRef(currentPrompt);
    promptRef.current = currentPrompt;
    const outMention = useBibleMentionBox({
        value: currentPrompt,
        setValue: v => { promptRef.current = v; d.onPromptChange?.(id, v); },
        links: d.mentions,
        setLinks: l => d.onPromptChange?.(id, promptRef.current, l),
        note: 'sent as name + look',
    });
    const currentDuration = d.durationSeconds ?? 5;
    const hasPromptOverride = d.hasPromptOverride === true;

    // ── Provider-capability reshaping (card t_fd718f36) ──
    // Read the SELECTED provider's videoControls descriptor. When present it
    // drives every option matrix below; when absent (provider has none yet) we
    // fall back to the legacy static/allowedDurations behaviour — never crash.
    const variant = (d.variant ?? 'pro') as 'fast' | 'pro';
    const desc = videoControlsFor(d.providerId);
    const matrix = desc ? effectiveMatrix(desc, variant) : null;

    // Capability flags (fallback = legacy "show everything").
    const showCameraRow = desc ? desc.supportsCameraMotion : true;
    const audioMode = desc?.audioMode ?? 'optional';
    const showAudioToggle = audioMode !== 'none';
    const audioLocked = audioMode === 'forced-on';   // Veo: always on, no off-switch
    const supportsLastFrame = desc ? desc.supportsLastFrame : true;
    const showTiers = desc ? !!(desc.tiers && desc.tiers.length > 0) : true;

    // Duration options — descriptor numeric durations ('auto' is handled by the
    // Automatic/Manual toggle), else provider-fed allowedDurations, else default.
    const descDurations = matrix
        ? matrix.durationsSec.filter((x): x is number => typeof x === 'number')
        : null;
    const durationOptions = descDurations && descDurations.length > 0
        ? descDurations
        : (d.allowedDurations && d.allowedDurations.length > 0
            ? d.allowedDurations
            : DEFAULT_DURATION_OPTIONS as unknown as number[]);

    // Resolution + fps option sets from the descriptor, else the legacy static lists.
    const resolutionOptions = matrix ? matrix.resolutions.map(resLabel) : RESOLUTION_OPTIONS;
    const fpsOptions = matrix && matrix.fps.length > 0 ? matrix.fps : FPS_OPTIONS;

    // Phase 9 derived display values (no logic change — presentation only).
    const providerName = d.providers?.find(pv => pv.id === d.providerId)?.name || 'LTX 2.5';
    // Format selects default to the PROJECT settings; the node value is an override.
    const effOrientation = d.orientation ?? (d.projectAspect ? `${d.projectAspect}` : ORIENTATION_OPTIONS[0]);
    const rawResolution = d.resolution ?? (d.projectResolution ? d.projectResolution.replace('4k', '4K') : '1080p');
    // Effective resolution the node WILL use. With a descriptor the option set is
    // already restricted per provider/tier, so an inherited/stale value that isn't
    // offered is snapped to the highest available — the Format select and footer
    // summary then always print the same real value. Without a descriptor, keep the
    // legacy Pro-caps-at-1080p rule (Pro can't do 4K; that needs Fast).
    const effResolution = matrix
        ? (resolutionOptions.includes(rawResolution)
            ? rawResolution
            : (resolutionOptions[resolutionOptions.length - 1] ?? '1080p'))
        : (variant === 'pro' && rawResolution === '4K' ? '1080p' : rawResolution);
    // Effective fps must be a member of the offered set, or the select value lies.
    const effFps = (() => {
        const desired = d.fps ?? (fpsOptions.includes(25) ? 25 : fpsOptions[0]);
        return fpsOptions.includes(desired) ? desired : fpsOptions[0];
    })();
    const variantLabel = showTiers ? (variant === 'pro' ? 'Pro' : 'Fast') : '';
    const lengthLabel = d.durationAuto === false ? `${currentDuration}s` : 'auto length';

    // Loud, non-clamping constraint check on the current effective selection.
    const constraintWarnings = matrix
        ? activeConstraintWarnings(matrix, effResolution, currentDuration, d.durationAuto !== false, effFps)
        : [];

    /* Measured on a 3090 (#72): the FIRST local render of a session pays ~200 s to warm
       the text encoder, VAE and transformer; every later one — a LoRA swap, a re-roll —
       re-runs only from the LoRA node down and lands in ~40 s. Quoting one number would
       be a lie in both directions, so the footer says cold-then-fast while generating. */
    const costLabel = providerBadge(d.providerId).label === 'LOCAL'
        ? (d.status === 'generating' ? 'on your GPU · first ~3 min, then ~40 s each' : 'on your GPU')
        : 'BYOK';
    const summaryLine = [providerName, variantLabel, effResolution, `${effFps} fps`, lengthLabel, costLabel]
        .filter(Boolean)
        .join(' · ');

    const hasFirst = !!frames?.first;
    const hasLast = !!frames?.last;
    // A real, user-supplied prompt (typed on the node OR a prompt-node override).
    // currentPrompt falls back to DEFAULT_OUTPUT_PROMPT when nothing is set, so the
    // untouched placeholder does NOT count — a brand-new empty node stays disabled.
    const hasPrompt = currentPrompt.trim().length > 0
        && currentPrompt.trim() !== DEFAULT_OUTPUT_PROMPT;

    // M3.2t: poster = connected first frame, or last, or mid (best available)
    // Fallback: a poster frame extracted from the finished video itself —
    // generated once from the lazy videoKey, then cached (no video decoder kept).
    // Ingredient thumbs: keys are durable, URLs are per-session. useMediaUrls re-resolves
    // whenever the key list changes, so a reload repaints from IDB.
    // ponytail: full-res resolve (no useThumbUrls list hook exists) — fine for a handful
    // of reference stills; add a thumb-list hook if ingredient counts ever grow.
    const ingredientUrls = useMediaUrls(d.ingredientKeys ?? []);

    const extractedPoster = useThumbUrl(isDone && !frames?.first && !frames?.last && !frames?.mid ? videoKey : null);
    const posterUrl = frames?.first || frames?.last || frames?.mid || extractedPoster || undefined;

    // Authorship 5b: export door — notice + Content Credentials. A take generated here IS
    // AI-made, so digitalSource is always stamped (same allowance as the Focus overlay button).
    const handleDownload = useCallback(async () => {
        if (!videoUrl) return;
        try {
            const res = await fetch(videoUrl);
            if (!res.ok) throw new Error(`could not read the clip (${res.status})`);
            const blob = await res.blob();
            await saveExport(blob, downloadFilename, {
                ...(videoKey ? { mediaKey: videoKey } : {}),
                digitalSource: 'trainedAlgorithmicMedia',
            });
        } catch (e) {
            appToast.error('Download failed: ' + (e instanceof Error ? e.message : String(e)));
        }
    }, [videoUrl, videoKey, downloadFilename]);

    const handleOpen = useCallback(async () => {
        if (videoUrl) { openVideoPopup(videoUrl, label, downloadFilename); return; }
        if (!videoKey) return;
        // Lazy-load: pull the blob from IDB (cloud fallback) only when the
        // user actually wants to watch it.
        try {
            const { resolveMediaUrl } = await import('@/lib/media-url-cache');
            const url = await resolveMediaUrl(videoKey);
            if (url) {
                setLazyUrl(url);
                openVideoPopup(url, label, downloadFilename);
            }
        } catch { /* non-fatal — play just doesn't open */ }
    }, [videoUrl, videoKey, label, downloadFilename]);

    return (
        <div className={`muybridge-output-node${isGenerating ? ' muybridge-output-node--generating' : ''}${isDone ? ' muybridge-output-node--done' : ''}${d.status === 'error' ? ' muybridge-output-node--error' : ''}`}>
            {/* Input port handles (minimal dots on left edge) */}
            {PORTS.map((p) => {
                // Frozen handle IDs/positions (wiring intact). The LAST-frame input is
                // merely made non-connectable when the provider can't keyframe an end frame.
                const lastFrameOff = p.id === 'last' && !supportsLastFrame;
                const disabled = (p.comfyOnly && !hasComfyKey) || lastFrameOff;
                return (
                    <Handle
                        key={p.id}
                        type="target"
                        position={Position.Top}
                        id={p.id}
                        isConnectable={!disabled}
                        className="muybridge-output-handle"
                        style={{
                            left: p.left,
                            background: disabled ? 'var(--mbx-port-disabled-bg)' : p.color,
                            opacity: disabled ? 0.3 : 1,
                            cursor: disabled ? 'not-allowed' : 'crosshair',
                        }}
                        title={lastFrameOff ? `${p.tip} (this provider doesn't support a last frame)` : disabled ? `${p.tip} (add a key in Settings → Access, or turn on ComfyUI)` : p.tip}
                    />
                );
            })}

            {/* Port labels — tiny, tight, spread along the TOP edge above each dot */}
            <div className="muybridge-output-port-labels">
                {PORTS.map(p => {
                    const disabled = (p.comfyOnly && !hasComfyKey) || (p.id === 'last' && !supportsLastFrame);
                    return (
                        <span
                            key={p.id}
                            className={`muybridge-output-port-tag${disabled ? ' muybridge-output-port-tag--disabled' : ''}`}
                            style={{ left: p.left, color: disabled ? 'var(--mbx-port-disabled-text)' : p.color }}
                        >
                            {p.tag}
                        </span>
                    );
                })}
            </div>

            {/* ── Card content (single column) ── */}
            <div className="muybridge-output-content">
                {/* Header — editable name only (no fixed "OUTPUT" label) */}
                <div className="muybridge-output-header">
                    <span className="muybridge-output-header-icon">
                        {isDone ? '🎬' : isGenerating ? '⏳' : '▶'}
                    </span>
                    <input
                        className="muybridge-output-name-input"
                        value={label}
                        onChange={(e) => {
                            const val = e.target.value;
                            setLabel(val);
                            // If user clears the field, revert to auto-derive
                            if (!val.trim()) {
                                setUserEdited(false);
                                const reverted = derivedLabel || 'Output';
                                setLabel(reverted);
                                // A4b: persist revert to node data
                                d.onLabelChange?.(id, reverted, false);
                            } else {
                                setUserEdited(true);
                                // A4b: persist user-typed label + edit flag to node data
                                d.onLabelChange?.(id, val, true);
                            }
                        }}
                        placeholder={derivedLabel || 'Output name…'}
                    />
                    {/* Provider dropdown — wired to the panel's provider selection */}
                    <div className="muybridge-output-prov nodrag nopan">
                        <button
                            type="button"
                            className="muybridge-output-provider-chip"
                            onClick={() => setProvMenuOpen(o => !o)}
                            disabled={isGenerating}
                            title="Choose the video provider"
                        >
                            {providerName}
                            <span className="muybridge-output-provider-badge" style={{ background: providerBadge(d.providerId).color }}>
                                {providerBadge(d.providerId).label}
                            </span>
                            <span className="muybridge-output-prov-caret">▾</span>
                        </button>
                        {provMenuOpen && (
                            <div className="muybridge-output-prov-menu">
                                {(d.providers ?? []).map(pv => (
                                    <button
                                        key={pv.id}
                                        type="button"
                                        className={`muybridge-output-prov-opt${pv.id === d.providerId ? ' muybridge-output-prov-opt--sel' : ''}`}
                                        disabled={!pv.available}
                                        onClick={() => { d.onProviderChange?.(pv.id); setProvMenuOpen(false); }}
                                    >
                                        <span className="muybridge-output-prov-opt-name">{pv.name}</span>
                                        <span className="muybridge-output-provider-badge" style={{ background: providerBadge(pv.id).color }}>
                                            {providerBadge(pv.id).label}
                                        </span>
                                    </button>
                                ))}
                                {(d.providers ?? []).length === 0 && (
                                    d.providersLoaded
                                        ? <span className="muybridge-output-prov-empty">No providers available</span>
                                        : <span className="muybridge-output-prov-empty"><LoadingLine text="Loading providers…" /></span>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Fast | Pro variant — shown only when the selected provider exposes
                        quality/speed tiers (LTX yes; Veo picks its variant by model id → hidden). */}
                    {showTiers && (
                    <div className="muybridge-output-variant nodrag nopan">
                        {([['fast', 'Fast', 'up to 4K'], ['pro', 'Pro', 'best · 1080p']] as const).map(([v, title, sub]) => (
                            <button
                                key={v}
                                type="button"
                                className={`muybridge-output-variant-btn${(d.variant ?? 'pro') === v ? ' muybridge-output-variant-btn--active' : ''}`}
                                onClick={() => {
                                    d.onVariantChange?.(id, v);
                                    if (v === 'pro' && rawResolution === '4K') d.onFormatChange?.(id, { resolution: '1080p' });
                                }}
                                disabled={isGenerating}
                            >
                                <b>{title}</b><span>{sub}</span>
                            </button>
                        ))}
                    </div>
                    )}
                </div>

                {/* ── ASSETS ── what you feed the shot */}
                <div className="muybridge-output-section-label">Assets</div>
                <p className="muybridge-output-guide-note">The frames, references and audio you feed the shot — all optional. Add none and it generates from your prompt alone.</p>

                {/* Keyframe preview strip */}
                <div className="muybridge-output-keyframes">
                    {/* First frame */}
                    <div className={`muybridge-output-kf-slot${hasFirst ? ' muybridge-output-kf-slot--filled' : ''}`}>
                        {hasFirst ? (
                            <img src={frames!.first} alt="First" className="muybridge-output-kf-img" />
                        ) : (
                            <span className="muybridge-output-kf-empty">1st</span>
                        )}
                        <span className="muybridge-output-kf-label" style={{ color: '#64a0ff' }}>FIRST</span>
                    </div>

                    {/* Arrow */}
                    <span className="muybridge-output-kf-arrow">→</span>

                    {/* Last frame — dimmed with a note when the provider can't keyframe an end frame */}
                    <div className={`muybridge-output-kf-slot${hasLast ? ' muybridge-output-kf-slot--filled' : ''}${!supportsLastFrame ? ' muybridge-output-kf-slot--unavailable' : ''}`}>
                        {hasLast ? (
                            <img src={frames!.last} alt="Last" className="muybridge-output-kf-img" />
                        ) : (
                            <span className="muybridge-output-kf-empty">{supportsLastFrame ? 'last' : 'n/a'}</span>
                        )}
                        <span className="muybridge-output-kf-label" style={{ color: '#64a0ff' }}>LAST</span>
                    </div>
                </div>
                {!supportsLastFrame && (
                    <p className="muybridge-output-guide-note">This provider generates from the first frame only — no last-frame keyframing.</p>
                )}

                {/* Reference images (Ingredients) — mirrors the audio row: same shape,
                    blue instead of green. Thumbs sit beneath only when there are any.
                    TODO Phase 2: ingredients + connectedReferences feed the Ingredients IC-LoRA — see docs/COMFYUI_WORKFLOW_HANDOFF.md */}
                <div className="muybridge-output-refimg">
                    <div className="muybridge-output-refbox-head">
                    <span className="muybridge-output-refimg-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect x="3" y="4" width="18" height="16" rx="2" />
                            <circle cx="8.5" cy="9.5" r="1.5" />
                            <path d="M21 16l-5-5-5 5-2-2-6 6" />
                        </svg>
                    </span>
                    <span className="muybridge-output-refimg-txt">
                        <b>Reference images · optional</b>
                        <span>face / prop / outfit &rarr; keep it consistent</span>
                    </span>
                    <button
                        type="button"
                        className="muybridge-output-sadd nodrag"
                        title="Add reference images from the bin"
                        onClick={async () => {
                            const picked = await pickFromBin('image', true);
                            if (picked.length > 0) d.onIngredientsChange?.(id, [...(d.ingredientKeys ?? []), ...picked.map(pk => pk.mediaKey)]);
                        }}
                        disabled={isGenerating}
                    >
                        + add
                    </button>
                    </div>
                    {((d.connectedReferences?.length ?? 0) > 0 || (d.ingredientKeys?.length ?? 0) > 0) && (
                    <div className="muybridge-output-refs-thumbs">
                        {(d.connectedReferences ?? []).map((src, i) => (
                            <span key={`wired-${i}`} className="muybridge-output-ing" title="From a connected image node">
                                <img src={src} alt={`Reference ${i + 1}`} className="muybridge-output-refs-thumb" />
                            </span>
                        ))}
                        {(d.ingredientKeys ?? []).map((key, i) => (
                            <span key={`ing-${key}-${i}`} className="muybridge-output-ing">
                                {ingredientUrls.get(key)
                                    ? <img src={ingredientUrls.get(key)} alt={`Ingredient ${i + 1}`} className="muybridge-output-refs-thumb" />
                                    : <span className="muybridge-output-refs-thumb muybridge-output-ing-pending" />}
                                <button
                                    type="button"
                                    className="muybridge-output-ing-x nodrag"
                                    title="Remove ingredient"
                                    onClick={() => d.onIngredientsChange?.(id, (d.ingredientKeys ?? []).filter((_, j) => j !== i))}
                                >
                                    ×
                                </button>
                            </span>
                        ))}
                    </div>
                    )}
                </div>

                {/* Reference audio — capture-only stub. TODO Phase 6: real audio asset + lip-sync wiring. */}
                <div className="muybridge-output-refaudio">
                    <div className="muybridge-output-refbox-head">
                    <span className="muybridge-output-wave" aria-hidden="true">
                        {[5, 9, 13, 8, 11, 6, 10, 5, 8].map((h, i) => (
                            <i key={i} style={{ height: `${h}px` }} />
                        ))}
                    </span>
                    <span className="muybridge-output-refaudio-txt">
                        <b>Reference audio · optional</b>
                        <span>voice / music → lip-sync</span>
                    </span>
                    <button
                        type="button"
                        className="muybridge-output-sadd nodrag"
                        onClick={async () => {
                            if (d.referenceAudioKey) { d.onFlagsChange?.(id, { referenceAudioKey: '' }); return; }
                            const picked = await pickFromBin('audio');
                            if (picked[0]) d.onFlagsChange?.(id, { referenceAudioKey: picked[0].mediaKey });
                        }}
                        disabled={isGenerating}
                    >
                        {d.referenceAudioKey ? 'remove' : '+ add'}
                    </button>
                    </div>
                </div>


                {/* Divider: the assets above feed the prompt/camera below */}
                <div className="muybridge-output-divider" />


                {/* Prompt */}
                <div className="muybridge-output-prompt-section">
                    <div className="muybridge-output-prompt-head">
                        <label className="muybridge-output-prompt-label">
                            Describe the shot
                            {!!d.prompt && !hasPromptOverride && (
                                <span className="muybridge-output-tag">carried from storyboard</span>
                            )}
                            {hasPromptOverride && (
                                <span className="muybridge-output-prompt-override-hint">← Prompt node</span>
                            )}
                        </label>
                        {/* Enhance rides the header line to save vertical space. */}
                        <span className="muybridge-output-inline-flag" title="Gemma 4 12B adds cinematic detail">
                            <span className="muybridge-output-inline-flag-txt">Enhance</span>
                            <button
                                type="button"
                                role="switch"
                                aria-label="Enhance my prompt"
                                aria-checked={d.enhancePrompt !== false}
                                className={`muybridge-output-sw nodrag${d.enhancePrompt !== false ? ' muybridge-output-sw--on' : ''}`}
                                onClick={() => d.onFlagsChange?.(id, { enhancePrompt: d.enhancePrompt === false })}
                                disabled={isGenerating}
                            />
                        </span>
                    </div>
                    <textarea
                        className={`muybridge-output-prompt-input${hasPromptOverride ? ' muybridge-output-prompt-input--overridden' : ''}`}
                        value={currentPrompt}
                        onChange={outMention.onChange}
                        onKeyDown={outMention.onKeyDown}
                        onBlur={outMention.onBlur}
                        placeholder="Describe the motion…"
                        rows={4}
                        disabled={hasPromptOverride}
                    />
                    {outMention.menu}
                    {outMention.sends}
                </div>

                {/* ── DIRECT THE SHOT ── Multi-shot rides the header line. */}
                <div className="muybridge-output-section-label muybridge-output-section-label--row">
                    <span>Direct the shot</span>
                    <span className="muybridge-output-inline-flag" title="Generate connected cuts">
                        <span className="muybridge-output-inline-flag-txt">Multi-shot</span>
                        <button
                            type="button"
                            role="switch"
                            aria-label="Multi-shot scene"
                            aria-checked={d.multiShot === true}
                            className={`muybridge-output-sw nodrag${d.multiShot === true ? ' muybridge-output-sw--on' : ''}`}
                            onClick={() => d.onFlagsChange?.(id, { multiShot: d.multiShot !== true })}
                            disabled={isGenerating}
                        />
                    </span>
                </div>


                {/* Camera motion — appended to the motion prompt at generate time.
                    Shown only if the selected provider supports camera motion
                    (LTX yes; Veo has no camera-motion API param → row hidden). */}
                {showCameraRow && (
                <div className="muybridge-output-camera-row">
                    <span className="muybridge-output-duration-label">Camera</span>
                    <StSelect style={{ flex: '1 1 auto', minWidth: 0 }}
                        value={d.cameraMotion ?? ''}
                        onChange={(e) => d.onCameraMotionChange?.(id, e.target.value)}
                        disabled={isGenerating}
                    >
                        {CAMERA_MOTION_OPTIONS.map(o => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                    </StSelect>
                </div>
                )}


                {/* Union control — structure guidance (persisted settings only).
                    TODO Phase 3: reference-clip port + generation — see docs/COMFYUI_WORKFLOW_HANDOFF.md + docs/MUYBRIDGE_VIDEO_NODE_REDESIGN.md */}
                <div className="muybridge-output-union">
                    <div className="muybridge-output-union-head">
                        <span className="muybridge-output-duration-label">Union control</span>
                        <span className="muybridge-output-ed muybridge-output-ed--static">+ clip</span>
                        <div className="muybridge-output-union-modes nodrag nopan">
                            {UNION_MODE_OPTIONS.map(o => (
                                <button
                                    key={o.value}
                                    type="button"
                                    className={`muybridge-output-union-mode${(d.unionMode ?? '') === o.value ? ' muybridge-output-union-mode--active' : ''}`}
                                    onClick={() => d.onUnionChange?.(id, { unionMode: o.value })}
                                    disabled={isGenerating}
                                >
                                    {o.label}
                                </button>
                            ))}
                        </div>
                    </div>
                    {(d.unionMode ?? '') !== '' && (
                        <div className="muybridge-output-union-strength">
                            <div className="muybridge-output-union-strength-head">
                                <span className="muybridge-output-duration-label">Strength</span>
                                <span className="muybridge-output-duration-value">{(d.unionStrength ?? 1).toFixed(2)}</span>
                            </div>
                            <input
                                type="range"
                                className="muybridge-output-duration-slider nodrag nopan"
                                min={0}
                                max={1}
                                step={0.05}
                                value={d.unionStrength ?? 1}
                                onChange={(e) => d.onUnionChange?.(id, { unionStrength: Number(e.target.value) })}
                                disabled={isGenerating}
                            />
                            <span className="muybridge-output-union-hint">drives structure from a reference clip · connect a clip when the local workflow is enabled</span>
                        </div>
                    )}
                </div>

                {(d.unionMode ?? '') !== '' && (<>
                <div className="muybridge-output-subgroup-label">Drive from a reference clip</div>

                {/* Motion reference (V2V) — capture-only stub.
                    TODO Phase 3: real clip input + workflow — see docs/COMFYUI_WORKFLOW_HANDOFF.md */}
                <div className="muybridge-output-opener">
                    <span className="muybridge-output-opener-txt">
                        <b>Motion reference <span className="muybridge-output-tag">V2V</span></b>
                        <span>copies the raw movement, keeps your subject</span>
                    </span>
                    <button
                        type="button"
                        className="muybridge-output-ed nodrag"
                        onClick={async () => {
                            if (d.motionRefClipKey) { d.onFlagsChange?.(id, { motionRefClipKey: '' }); return; }
                            const picked = await pickFromBin('video');
                            if (picked[0]) d.onFlagsChange?.(id, { motionRefClipKey: picked[0].mediaKey });
                        }}
                        disabled={isGenerating}
                    >
                        {d.motionRefClipKey ? 'clip ✓' : '+ clip'}
                    </button>
                </div>

                </>)}

                <div className="muybridge-output-subgroup-label">Draw it in</div>

                {/* Motion track — draw a path over the first frame. Sent on the Motion Track engine: shotSettings → animate()
                    places the paths on the first picture's pixels (src/lib/motion-track-points.ts) → recipe role motion_tracks. */}
                <div className="muybridge-output-motiontrack">
                    <span className="muybridge-output-duration-label">Motion track</span>
                    <button
                        type="button"
                        className={`muybridge-output-mt-btn nodrag${(d.motionTrack?.paths?.length ?? 0) > 0 ? ' muybridge-output-mt-btn--set' : ''}`}
                        onClick={() => setMotionEditorOpen(true)}
                        disabled={isGenerating}
                    >
                        {(d.motionTrack?.paths?.length ?? 0) > 0 ? `✎ Path set (${d.motionTrack!.paths.length})` : '✎ Draw path'}
                    </button>
                </div>

                {/* Inpaint / outpaint — paint a mask region (persisted; generation deferred).
                    TODO Phase 4: feed inpaint mask+prompt to the Inpaint workflow — see docs/COMFYUI_WORKFLOW_HANDOFF.md */}
                <div className="muybridge-output-inpaint">
                    <span className="muybridge-output-duration-label">Region</span>
                    <button
                        type="button"
                        className={`muybridge-output-inp-btn nodrag${d.inpaint?.maskDataUrl ? ' muybridge-output-inp-btn--set' : ''}`}
                        onClick={() => setInpaintEditorOpen(true)}
                        disabled={isGenerating}
                    >
                        {d.inpaint?.maskDataUrl ? '◧ Mask set' : '◧ Mask a region'}
                    </button>
                </div>

                {/* M3.2t: Poster thumbnail (done state) — click opens popup window */}
                {isDone && (videoUrl || videoKey) && (
                    <div
                        className="muybridge-output-poster nodrag nopan"
                        onClick={handleOpen}
                        title="Click to open video player"
                    >
                        {posterUrl ? (
                            <img src={posterUrl} alt="Video preview" className="muybridge-output-poster__img" />
                        ) : videoUrl ? (
                            /* Use the video itself as a still thumbnail (paused at first frame) */
                            <video
                                src={videoUrl}
                                className="muybridge-output-poster__img"
                                preload="metadata"
                                muted
                                playsInline
                                style={{ pointerEvents: 'none' }}
                            />
                        ) : (
                            /* Video not loaded yet (lazy) — plain placeholder, no decoder */
                            <div className="muybridge-output-poster__img" style={{ background: 'rgba(255,255,255,0.06)' }} />
                        )}
                        <div className="muybridge-output-poster__badge">▶</div>
                    </div>
                )}

                {/* Progress bar */}
                {isGenerating && (
                    <div className="muybridge-output-progress">
                        <div className="muybridge-output-progress-bar" />
                        <span className="muybridge-output-progress-text">Rendering…</span>
                    </div>
                )}

                {/* ── LENGTH ── */}
                <div className="muybridge-output-section-label">Length</div>

                {/* Automatic vs manual duration. Auto (default) hides the slider; generation
                    still receives durationSeconds's default, so there is no generate-path change. */}
                <div className="muybridge-output-length-modes nodrag nopan">
                    <button
                        type="button"
                        className={`muybridge-output-length-opt${d.durationAuto !== false ? ' muybridge-output-length-opt--active' : ''}`}
                        onClick={() => d.onDurationAutoChange?.(id, true)}
                        disabled={isGenerating}
                    >
                        <span className="muybridge-output-length-opt-title">Automatic duration</span>
                        <span className="muybridge-output-length-opt-sub">the model picks the length</span>
                    </button>
                    <button
                        type="button"
                        className={`muybridge-output-length-opt${d.durationAuto === false ? ' muybridge-output-length-opt--active' : ''}`}
                        onClick={() => d.onDurationAutoChange?.(id, false)}
                        disabled={isGenerating}
                    >
                        <span className="muybridge-output-length-opt-title">Set manually</span>
                        <span className="muybridge-output-length-opt-sub">pin the exact seconds</span>
                    </button>
                </div>

                {/* Duration slider — snaps to the provider's allowed lengths (manual only) */}
                {d.durationAuto === false && (
                <div className="muybridge-output-duration-row">
                    <div className="muybridge-output-duration-head">
                        <span className="muybridge-output-duration-label">Duration</span>
                        <span className="muybridge-output-duration-value">{currentDuration}<small>s</small></span>
                    </div>
                    <input
                        type="range"
                        className="muybridge-output-duration-slider nodrag nopan"
                        min={0}
                        max={Math.max(0, durationOptions.length - 1)}
                        step={1}
                        value={Math.max(0, durationOptions.indexOf(currentDuration))}
                        onChange={(e) => d.onDurationChange?.(id, durationOptions[Number(e.target.value)])}
                        disabled={isGenerating}
                    />
                    <div className="muybridge-output-duration-ticks">
                        {durationOptions.map(dur => <span key={dur}>{dur}s</span>)}
                    </div>
                </div>
                )}

                {/* Format — defaults to the PROJECT settings; collapsed until the user overrides.
                    TODO Phase 2: honor these overrides in the generate payload (it uses project resolution today). */}
                <details className="muybridge-output-format">
                    <summary className="muybridge-output-format-summary">
                        Format · {effOrientation} · {effResolution} · {effFps} fps
                    </summary>
                    <div className="muybridge-output-format-body">
                        <label className="muybridge-output-format-field">
                            <span className="muybridge-output-advanced-label">Orientation</span>
                            <StSelect style={{ width: '100%' }}
                                value={effOrientation}
                                onChange={(e) => d.onFormatChange?.(id, { orientation: e.target.value })}
                                disabled={isGenerating}
                            >
                                {ORIENTATION_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                            </StSelect>
                        </label>
                        <label className="muybridge-output-format-field">
                            <span className="muybridge-output-advanced-label">Resolution</span>
                            <StSelect style={{ width: '100%' }}
                                value={effResolution}
                                onChange={(e) => {
                                    d.onFormatChange?.(id, { resolution: e.target.value });
                                    // Tiered providers (LTX): 4K needs the Fast tier.
                                    if (showTiers && e.target.value === '4K') d.onVariantChange?.(id, 'fast');
                                    // Descriptor constraint (Veo): a resolution that forces a
                                    // specific duration also flips us to manual + that duration,
                                    // so the node never silently renders a different length.
                                    if (matrix) {
                                        const hint = resConstraintHint(toResolution(e.target.value), matrix.constraints);
                                        const forced = matrix.constraints.find(c => c.ifResolutionIn?.includes(toResolution(e.target.value)) && c.requiresDurationSec != null);
                                        if (hint && forced?.requiresDurationSec != null) {
                                            d.onDurationAutoChange?.(id, false);
                                            d.onDurationChange?.(id, forced.requiresDurationSec);
                                        }
                                    }
                                }}
                                disabled={isGenerating}
                            >
                                {resolutionOptions.map(o => {
                                    const hint = matrix ? resConstraintHint(toResolution(o), matrix.constraints) : null;
                                    return <option key={o} value={o}>{hint ? `${o} — ${hint}` : o}</option>;
                                })}
                            </StSelect>
                        </label>
                        <label className="muybridge-output-format-field">
                            <span className="muybridge-output-advanced-label">Frame rate</span>
                            <StSelect style={{ width: '100%' }}
                                value={effFps}
                                onChange={(e) => d.onFormatChange?.(id, { fps: Number(e.target.value) })}
                                disabled={isGenerating}
                            >
                                {fpsOptions.map(o => <option key={o} value={o}>{o} fps</option>)}
                            </StSelect>
                        </label>
                    </div>
                    <p className="muybridge-output-format-hint">defaults to project settings — expand to override</p>
                </details>

                {/* Constraint warnings — house law: surface an invalid combo loudly,
                    never a silent clamp that lies about what will render. */}
                {constraintWarnings.length > 0 && (
                    <div className="muybridge-output-constraint-warn" role="alert">
                        {constraintWarnings.map((w, i) => (
                            <span key={i} className="muybridge-output-constraint-warn-item">⚠ {w}</span>
                        ))}
                    </div>
                )}

                {/* ── ADVANCED ── negative prompt (wired) + seed / style LoRA (capture-only) */}
                <details className="muybridge-output-advanced">
                    <summary className="muybridge-output-advanced-summary">Advanced</summary>
                    <div className="muybridge-output-advanced-body">
                        <label className="muybridge-output-advanced-field">
                            <span className="muybridge-output-advanced-label">Negative prompt</span>
                            <input
                                type="text"
                                className="muybridge-output-advanced-input nodrag"
                                value={d.negativePrompt ?? ''}
                                placeholder="static, motionless, distorted"
                                onChange={(e) => d.onNegativePromptChange?.(id, e.target.value)}
                                disabled={isGenerating}
                            />
                        </label>
                        <label className="muybridge-output-advanced-field">
                            <span className="muybridge-output-advanced-label">Seed</span>
                            {/* TODO Phase 2: pass seed to the workflow's seed node — see docs/COMFYUI_WORKFLOW_HANDOFF.md */}
                            <input
                                type="text"
                                className="muybridge-output-advanced-input nodrag"
                                value={d.seed ?? ''}
                                placeholder="random"
                                onChange={(e) => d.onAdvancedChange?.(id, { seed: e.target.value })}
                                disabled={isGenerating}
                            />
                        </label>
                        <label className="muybridge-output-advanced-field">
                            <span className="muybridge-output-advanced-label">Style LoRA</span>
                            <StSelect style={{ width: '100%' }}
                                value={d.styleLora ?? ''}
                                onChange={(e) => d.onAdvancedChange?.(id, { styleLora: e.target.value })}
                                disabled={isGenerating || !isLocalProvider}
                                title={!isLocalProvider
                                    ? GPU_ONLY_HINT
                                    : lorasRead === 'loading' && loras.length === 0
                                        ? 'Reading the LoRAs on your GPU\u2026'
                                    : lorasRead !== 'ready' && lorasRead !== 'loading'
                                        ? lorasRead
                                    : loras.length === 0
                                        ? 'No LoRAs on your GPU yet \u2014 train one in Settings \u2192 Training'
                                        : 'A trained look, or an IC-LoRA for structural control'}
                            >
                                <option value="">None</option>
                                {(['style', 'control'] as const).map(kind => {
                                    const group = loras.filter(l => l.kind === kind);
                                    if (!group.length) return null;
                                    return (
                                        <optgroup key={kind} label={kind === 'style' ? 'Style — the look' : 'Control · IC-LoRA — structure, not look'}>
                                            {group.map(l => (
                                                <option key={l.file} value={l.file}>{loraLabel(l.file)}</option>
                                            ))}
                                        </optgroup>
                                    );
                                })}
                            </StSelect>
                        </label>
                    </div>
                </details>

                {/* Native audio — shown per the provider's audioMode:
                    'none' → hidden; 'forced-on' (Veo) → locked ON, no off-switch;
                    'optional' (LTX) → toggleable. */}
                {showAudioToggle && (
                <div className="muybridge-output-footer-strip">
                    <span className="muybridge-output-toggle-txt">
                        <b>Generate synchronized audio</b>
                        <span>{audioLocked ? 'always on for this provider' : 'native soundtrack, on by default'}</span>
                    </span>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={audioLocked ? true : d.syncAudio !== false}
                        className={`muybridge-output-sw muybridge-output-sw--green nodrag${(audioLocked || d.syncAudio !== false) ? ' muybridge-output-sw--on' : ''}`}
                        onClick={() => { if (!audioLocked) d.onFlagsChange?.(id, { syncAudio: d.syncAudio === false }); }}
                        disabled={isGenerating || audioLocked}
                        title={audioLocked ? 'This provider always generates synced audio' : 'Toggle native audio'}
                    />
                </div>
                )}

                {/* Generate / Retake */}
                {!isDone && (
                    <button
                        className={`muybridge-output-run${isGenerating ? ' muybridge-output-run--busy' : ''}`}
                        onClick={d.onRun}
                        disabled={isGenerating || (!hasFirst && !hasPrompt)}
                    >
                        {isGenerating ? (
                            <><div className="vpb-spinner-sm" style={{ display: 'inline-block', marginRight: 6 }} />Generating…</>
                        ) : (
                            <>⚡ Generate Motion</>
                        )}
                    </button>
                )}

                {/* Mockup footer summary — mirrors what the run will use */}
                {!isDone && <div className="muybridge-output-gsub">{summaryLine}</div>}

                {isDone && (
                    <div className="muybridge-output-done-actions">
                        <button
                            className="muybridge-output-retake"
                            onClick={d.onRun}
                            disabled={isGenerating}
                            title="Re-generate with current settings"
                        >
                            ↻ Re-generate
                        </button>
                        {isLtxTake && d.onUpscaleLtx && (
                            <button
                                className="muybridge-output-retake nodrag"
                                onClick={d.onUpscaleLtx}
                                disabled={isGenerating}
                                title="LTX only: keeps this exact take and makes it twice the size (720p → 1440p, 1080p → 4K). Not the Finish ▸ Upscale tool — that one is for any clip."
                            >
                                ⇧ Upscale 2× (LTX)
                            </button>
                        )}
                        {videoUrl && (
                            <button
                                className="muybridge-output-open nodrag"
                                onClick={handleOpen}
                                title="Open video in popup player"
                            >
                                ▶ Open
                            </button>
                        )}
                        {videoUrl && (
                            <button
                                onClick={handleDownload}
                                className="muybridge-output-download nodrag"
                            >
                                ⬇ Download
                            </button>
                        )}
                        {timelineSink && videoUrl && (
                            <button
                                className="muybridge-output-open nodrag"
                                onClick={() => timelineSink({ videoUrl, label, durationSeconds: currentDuration, thumbnailUrl: posterUrl })}
                                title="Add this clip to the timeline"
                            >
                                ＋ Timeline
                            </button>
                        )}
                    </div>
                )}

                {/* Error — dismissable */}
                {d.status === 'error' && (
                    <div className="muybridge-output-error">
                        <span>✕ {d.errorMessage || 'Generation failed — check connections'}</span>
                        <button
                            className="muybridge-output-error-dismiss"
                            onClick={() => d.onDismissError?.(id)}
                            title="Dismiss"
                        >
                            ×
                        </button>
                    </div>
                )}
            </div>

            {/* Motion track editor overlay (opens from the Draw path button) */}
            {motionEditorOpen && (
                <MuybridgeMotionTrackEditor
                    imageUrl={frames?.first}
                    value={d.motionTrack}
                    onSave={(v) => { d.onMotionTrackChange?.(id, v); setMotionEditorOpen(false); }}
                    onClose={() => setMotionEditorOpen(false)}
                />
            )}

            {/* Inpaint / outpaint editor overlay (opens from the Mask button) */}
            {inpaintEditorOpen && (
                <MuybridgeInpaintEditor
                    imageUrl={frames?.first}
                    value={d.inpaint}
                    onSave={(v) => { d.onInpaintChange?.(id, v); setInpaintEditorOpen(false); }}
                    onClose={() => setInpaintEditorOpen(false)}
                />
            )}

            {/* Sequence In — GOLD, LEFT edge, vertically centred (owner rule
                t_b6b33bef): SIDE = "what comes next" = story order. */}
            <Handle
                type="target"
                position={Position.Left}
                id="sequence-in"
                className="muybridge-output-handle"
                style={{
                    top: '50%',
                    background: '#ffd700',
                    opacity: 0.7,
                }}
                title="Sequence In — chain from previous shot's Sequence Out"
            />

            {/* Video Out (bottom) — the rendered clip leaves from the bottom. */}
            <Handle
                type="source"
                position={Position.Bottom}
                id="video-out"
                className="muybridge-rf-handle muybridge-rf-handle--output muybridge-rf-handle--bottom"
            />
            {/* Sequence Out — GOLD, RIGHT edge, vertically centred. */}
            <Handle
                type="source"
                position={Position.Right}
                id="sequence-out"
                className="muybridge-rf-handle muybridge-rf-handle--output"
                style={{
                    top: '50%',
                    background: '#ffd700',
                    opacity: 0.7,
                }}
                title="Sequence Out — chain to next shot or output"
            />
        </div>
    );
});

/** LIGHT BOX (light-size round 2): never a light card — an old Output node is rebuilt as a shot card when the canvas
 *  loads (MuybridgeNodeGraph "migrated Output node", t_eb29cc5d); the shot card declares the box. */
export default withLightBox(MuybridgeOutputNode, { never: 'migrated to a shot card on load (t_eb29cc5d)' });
