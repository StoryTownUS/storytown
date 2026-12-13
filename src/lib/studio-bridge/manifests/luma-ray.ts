/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Luma Ray Manifest
   
   Luma Ray 3.2 video_edit — performance reimagination engine.
   BYOK only: the user's own Luma Agents API key.
   
   DIRECTIVE_PERFORMANCE_REIMAGINATION §5A.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    GenerationResult,
    VideoGenerationRequest,
    CostEstimate,
    MappedError,
    ValidationResult,
    AsyncLifecycle,
} from '../types';
import { videoCostUsd } from '../video-pricing';
import type { CardSetting } from '../types';
import { applyCardSettings } from '../card-settings';
import { lumaEditSettings, lumaControlsRefusal, guideKeyframes } from './fal-luma-modify';

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Luma direct's own video_edit settings, maker-docs/luma-ray-3.2-direct.md
 *  (docs.agents.lumalabs.ai, read 2026-12-09) — the same Ray 3.2 list as fal under `video.edit.*`, + `video.start_frame`
 *  (ImageRef; "mutually exclusive with video.edit.keyframes"), HDR / EXR (no maker default stated → untouched = not sent).
 *  Not rows: `video.duration` ("output duration matches the source" — not documented as taken on edits), `aspect_ratio`
 *  ("ignored on edits"), `user_id` / `expires_at` / `web_search` (account / retention add-on, not a picture setting). */
const LUMA_DIRECT_SETTINGS: CardSetting[] = [
    lumaEditSettings('video.edit.')[0],
    { kind: 'media', key: 'start_frame', label: 'First frame look', sendAs: 'video.start_frame', media: 'image', max: 1, wire: 'url-object' },
    ...lumaEditSettings('video.edit.').slice(1),
    { kind: 'choice', key: 'hdr', label: 'HDR', sendAs: 'video.hdr', choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }], advanced: true },
    { kind: 'choice', key: 'exr_export', label: 'EXR file too (needs HDR)', sendAs: 'video.exr_export', choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }], advanced: true },
];
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Auth ───

const validate = async (key: string): Promise<ValidationResult> => {
    // Quick validation: hit Luma generations list (read-only, no spend).
    try {
        const res = await fetch(`${LUMA_BASE}/generations?limit=1`, {
            headers: { Authorization: `Bearer ${key}` },
        });
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Invalid Luma API key' };
        }
        return { ok: true };
    } catch {
        // Network error — key format looks right if it starts with expected prefix
        return key.length > 20
            ? { ok: true, reason: 'Could not reach Luma API — saved optimistically' }
            : { ok: false, reason: 'Key too short' };
    }
};

const injectAuth = (url: string, headers: Record<string, string>, key: string) => ({
    url,
    headers: { ...headers, Authorization: `Bearer ${key}` },
});

// ─── Wire (VIDEO-GRID 2026-11-11: moved here from perf-transfer-router.ts — the ONE copy) ───
// Ray 3.2 video_edit: POST /generations {model, type:'video_edit', prompt, source, video:{resolution, edit}},
// poll GET /generations/{id} until state completed|failed. The perf adapter (perf-transfer-router.ts) sends the
// canvas node's conditioning in providerOptions; the route downloads the presigned (~1 h) MP4 for durability.

// MOVED 2026-12-09 (guide-frames leftover): Luma's current docs put Ray 3.2 on the Agents API — "POST
// https://agents.lumalabs.ai/v1/generations" (docs.agents.lumalabs.ai/api/resources/generations/methods/create/), and its
// migration guide (docs.agents.lumalabs.ai/guides/videos/migration/) says "The public model identifier on /v1/generations
// is ray-3.2" while the old Dream Machine models are "retiring" (no date published; "Legacy requests will continue to work
// during the notice period"). The old dream-machine/v1 Modify page lists only ray-2 / ray-flash-2 — ray-3.2 is not on it.
// Result: `output[].url` (presigned, 1 h); states queued | processing | completed | failed.
const LUMA_BASE = 'https://agents.lumalabs.ai/v1';

interface PerfOpts {
    preservationMode?: 'auto' | 'strength' | 'controls';
    strength?: string;
    controls?: Record<string, { enabled?: boolean; strength?: string; blur?: number; augmentation?: number; sparsity?: number } | undefined>;
    keyframes?: Array<{ frameIndex: number; imageUrl?: string; imageData?: string; mediaType?: string }>;
    hdr?: boolean;
    exr?: boolean;
    sourceData?: string;
    sourceMediaType?: string;
}

const requestTransformer = (req: GenerationRequest) => {
    const vid = req as VideoGenerationRequest;
    const o = (req.providerOptions ?? {}) as PerfOpts;
    if ((vid.duration ?? 0) > 18) throw new Error('Ray3.2 video editing: the source clip must be 18 seconds or shorter (Luma: "Source videos must be 18 seconds or shorter"). Nothing was sent.');
    const prompt = (req.prompt || 'Reimagine the scene; preserve the original motion and timing.').slice(0, 6000);
    const source = vid.sourceVideo
        ? { url: vid.sourceVideo, media_type: o.sourceMediaType || 'video/mp4' }
        : o.sourceData ? { data: o.sourceData, media_type: o.sourceMediaType || 'video/mp4' } : null;
    if (!source) throw new Error('Luma video_edit: a source clip (url or data) is required.');

    // Conditioning — MUTUALLY EXCLUSIVE: controls > strength > auto (the API 400s otherwise).
    const edit: Record<string, unknown> = {};
    if (o.preservationMode === 'controls' && o.controls) {
        const c: Record<string, unknown> = {};
        const ct = o.controls;
        if (ct.pose?.enabled) c.pose = { enabled: true, ...(ct.pose.strength ? { strength: ct.pose.strength } : {}) };
        if (ct.depth?.enabled) c.depth = { enabled: true, ...(ct.depth.blur != null ? { blur: ct.depth.blur } : {}) };
        if (ct.normals?.enabled) c.normals = { enabled: true, ...(ct.normals.augmentation != null ? { augmentation: ct.normals.augmentation } : {}) };
        if (ct.trajectory?.enabled) c.trajectory = { enabled: true, ...(ct.trajectory.sparsity != null ? { sparsity: ct.trajectory.sparsity } : {}) };
        if (ct.face?.enabled) c.face = { enabled: true };
        edit.controls = c;
    } else if (o.preservationMode === 'strength' && o.strength) {
        edit.strength = o.strength;
    } else {
        edit.auto_controls = true;
    }
    // Guide-frame keyframes at arbitrary source-frame positions (≤64).
    if (o.keyframes?.length) {
        edit.keyframes = o.keyframes.map(k => k.imageUrl ? { url: k.imageUrl } : { data: k.imageData, media_type: k.mediaType || 'image/jpeg' });
        edit.keyframe_indexes = o.keyframes.map(k => k.frameIndex);
    }
    // CHANGE-CARDS-SETTINGS: a Change it card run owns the conditioning — its rows (Keep original / the controls / "model
    // picks") replace the old preservation path; none set = Luma's recommended auto_controls (as before).
    const card = (req.providerOptions as Record<string, unknown> | undefined)?.cardSettings as Record<string, unknown> | undefined;
    if (card) {
        const refused = lumaControlsRefusal(card);
        if (refused) throw new Error(refused);
        // GUIDE FRAMES (owner GO 2026-12-09): the card's pinned looks (hosted URLs) at their source-frame indexes.
        const kf = guideKeyframes(card);
        if (kf) {
            edit.keyframes = kf.urls.map(url => ({ url }));
            edit.keyframe_indexes = kf.indexes;
        }
        if (card.start_frame !== undefined && (o.keyframes?.length || kf)) throw new Error('Ray3.2: the First frame look picture and Guide Frames are exclusive (Luma: start_frame is "mutually exclusive with video.edit.keyframes") — remove one. Nothing was sent.');
        for (const k of ['controls', 'strength', 'auto_controls']) delete edit[k];
    }
    const hdrOn = o.hdr || card?.hdr === true;
    // 540p is rejected with HDR → 720p.
    let resolution: '540p' | '720p' | '1080p' = vid.resolution === '1080p' ? '1080p' : (vid.resolution as string) === '540p' ? '540p' : '720p';
    if (hdrOn && resolution === '540p') resolution = '720p';
    const video: Record<string, unknown> = { resolution, edit };
    if (o.hdr) video.hdr = true;
    if (o.hdr && o.exr) video.exr_export = true;
    if (card) {
        applyCardSettings({ video } as Record<string, unknown>, 'Ray3.2', LUMA_DIRECT_SETTINGS, card);
        if (edit.strength === undefined && edit.controls === undefined && edit.auto_controls === undefined) edit.auto_controls = true;
        if (video.exr_export === true && video.hdr !== true) throw new Error('Ray3.2: EXR needs HDR on too (Luma: "Requires hdr=true") — turn HDR on, or EXR off. Nothing was sent.');
    }
    return {
        url: `${LUMA_BASE}/generations`,
        method: 'POST' as const,
        headers: { 'Content-Type': 'application/json' } as Record<string, string>,
        body: { model: 'ray-3.2', type: 'video_edit', prompt, source, video } as Record<string, unknown>,
    };
};

const asyncLifecycle: AsyncLifecycle = {
    submit: async (body, key) => {
        const res = await fetch(`${LUMA_BASE}/generations`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`Luma Ray 3.2 submit error (${res.status}): ${(await res.text().catch(() => '')).slice(0, 600)}`);
        const { id } = await res.json() as { id?: string };
        if (!id) throw new Error('Luma Ray 3.2: no generation ID returned.');
        return { jobId: id, pollUrl: `${LUMA_BASE}/generations/${id}` };
    },
    poll: async (pollUrl, key) => {
        const res = await fetch(pollUrl, { headers: { Authorization: `Bearer ${key}` } });
        if (!res.ok) return { done: false };
        const d = await res.json() as { state?: string; output?: Array<{ url?: string }>; failure_reason?: string };
        if (d.state === 'failed') throw new ProviderJobFailedError(`Luma Ray 3.2 generation failed: ${d.failure_reason || 'unknown reason'}`);
        return d.state === 'completed' ? { done: true, result: d } : { done: false };
    },
};

const responseTransformer = (raw: unknown, req: GenerationRequest): GenerationResult => {
    const vid = req as VideoGenerationRequest;
    const url = (raw as { output?: Array<{ url?: string }> })?.output?.find(o => o?.url)?.url;
    if (!url) throw new Error('Luma Ray 3.2 returned no video output.');
    const durationSec = vid.duration || 10;
    const resolution = vid.resolution === '1080p' ? '1080p' : '720p';
    return {
        provider: 'luma-ray',
        capability: req.capability,
        outputUrl: url,
        cost: videoCostUsd('ray-3.2', durationSec, resolution),
        metadata: { model: 'ray-3.2', durationSec, resolution, responseMode: 'async-poll' },
    };
};

const costEstimator = (req: GenerationRequest): CostEstimate => {
    // Duration rides the request the same way every other door reads it (ask()
    // sends `duration`/`audioDurationSec` at the TOP level, not providerOptions —
    // reading providerOptions.durationSec here always missed it and silently
    // locked the quote to the 5s default, which also forced a padded {min,max}
    // range (the AD treats a range as "no price yet"/"about $X for 5s" instead
    // of a real $/s rate). Resolution IS on the request (perf-transfer
    // `req.resolution`) — pass it through so a 1080p quote isn't silently
    // priced at the 720p base rate (ray-3.2: $0.06/s @720p vs $0.24/s @1080p).
    const vidReq = req as unknown as { duration?: number; audioDurationSec?: number; resolution?: string; providerOptions?: Record<string, unknown> };
    const durationSec = vidReq.audioDurationSec ?? vidReq.duration ?? (vidReq.providerOptions?.durationSec as number | undefined) ?? 5;
    const resolution = vidReq.resolution || '720p';
    const cost = videoCostUsd('ray-3.2', durationSec, resolution);
    return {
        min: cost,
        max: cost,
        unit: `${durationSec}s @ ${resolution} (ray-3.2)`,
    };
};

const errorMapper = (status: number): MappedError => {
    if (status === 401 || status === 403) {
        return { category: 'auth_failed', userMessage: 'Invalid Luma API key — check Settings.', retryable: false };
    }
    if (status === 429) {
        return { category: 'rate_limited', userMessage: 'Luma rate limit — try again in a moment.', retryable: true };
    }
    if (status === 413) {
        return { category: 'payload_too_large', userMessage: 'Source clip too large (max 200 MB / 18 s).', retryable: false };
    }
    return { category: 'unknown', userMessage: `Luma API error (${status})`, retryable: false };
};

// ─── Manifest ───

export const lumaRayManifest: ProviderManifest = {
    id: 'luma-ray',
    name: 'Luma Ray 3.2',
    organization: 'Luma',
    description: 'Performance reimagination — new world/wardrobe/look with preserved actor performance (timing, eyes, mouth). Video edit via Ray 3.2.',
    brandColor: 'hsl(275, 60%, 55%)',
    capabilities: ['performance-transfer'],
    priority: 1,
    resolutions: ['720p', '1080p'],
    wireVerified: false,
    comingSoon: false,
    auth: {
        type: 'apiKey',
        envVar: 'LUMA_API_KEY',
        clientField: 'lumaKey',
        signupUrl: 'https://platform.lumalabs.ai', // Luma migration guide: "Create an API key in the Luma developer dashboard" (keys begin luma-api-)
        validate,
        injectAuth,
    },
    models: [
        {
            id: 'ray-3.2',
            name: 'Ray3.2 (video editing)',
            sourceUrl: 'https://lumalabs.ai/ray3-2',
            checkedAt: '2026-11-24',
            // TOOLS-G2a (2026-11-07): explicit model-level ability (the manifest-wide
            // `capabilities` above already says the same thing — this is the ONE model
            // on this door, so there's nothing to narrow against, but every performance
            // engine states its OWN ability the same way for the GRID to read).
            // CHANGE-CARDS-SETTINGS (2026-12-09): + 'video-to-video' (Luma: "Restyle or reinterpret an existing video",
            // maker-docs/luma-ray-3.2-direct.md) so a Change it card's route-video run reaches this door (route() takes a
            // picked door whose MODEL states the capability), + the cards it does.
            capabilities: ['performance-transfer', 'video-to-video', 'reimagine-performance', 'restyle-video', 'relight-video', 'background-video'],
            cardSettings: LUMA_DIRECT_SETTINGS,
            costPerUnit: 0.06,   // $/s at 720p (1080p $0.24/s) — VIDEO_PRICING['ray-3.2']
            unit: 'per-second',
            ownProofOnly: true, // wire new 2026-11-11, never run — only an exact MODEL_PROOFS row proves it
            // CHANGE-CARDS-EXPAND (2026-12-09): guide frames at source-frame positions, ≤64 — the SAME number this
            // manifest's wire sends (requestTransformer → video.edit.keyframes + keyframe_indexes). The Expand window
            // shows its Guide Frames strip only for a model that states this.
            guideFrames: { kind: 'pinned', max: 64, excludes: 'start_frame' },
            // Wire: this manifest (VIDEO-GRID 2026-11-11 — was a stub sent by perf-transfer-router.ts).
            // Price: VIDEO_PRICING['ray-3.2'] ($0.06/s 720p, $0.24/s 1080p — lumalabs.ai/api).
        },
    ],
    requestTransformer,
    responseTransformer,
    asyncLifecycle,
    costEstimator,
    errorMapper,
    billingUrl: 'https://lumalabs.ai/api/billing',
};
