/* ═══════════════════════════════════════════════════════════════
   fal-flashvsr.ts — FlashVSR video upscaler (Studio Bridge manifest).

   RETIRED 2026-12-08 (UPRES LADDER): fal's page says "This endpoint is deprecated — This model is no longer
   supported." (https://fal.ai/models/fal-ai/flashvsr/upscale/video). Unregistered; moved here from manifests/.
   Its replacement is FlashVSR+ (manifests/fal-upres-upscalers.ts, openimaginglab/flashvsr-plus); a saved pick
   opens on FlashVSR+ with the note said first (retired-models.ts). Kept, not deleted (house rule).

   Provider:  fal.ai · FlashVSR "Upscale Video" (fastest-speed clip upscaler)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: video-to-video (the fal endpoint's own category is
              `video-to-video`; there is no `video-upscale` Capability in the
              bridge enum — same reasoning as fal-seedvr.ts, modelled on it).

   WHY THIS EXISTS (t_55a5aac4, 2026-11-08):
     GRID-OUT (t_10e7a7f8) gave every wired finishing engine real output
     options (incl. ProRes 4444), but FlashVSR itself was missed — only
     fal-seedvr.ts had a PRORES4444 choice. This adds the door so FlashVSR
     is a real, pickable upscale-video cell with the same output-options
     honesty SeedVR2 already has.

   ⚠ fal's OWN API page (checked 2026-11-08) marks this endpoint
     "This endpoint is deprecated — This model is no longer supported."
     Shipped anyway per the card's explicit instruction (ask Axon whether to
     retire it once GRID-OUT's `retiringAt`/`retiringNote` convention applies
     here) — `wireVerified:false` so it never dispatches via route() until
     Axon proves (or kills) it.

   Endpoint (queue.fal.run) — schema read from fal's own API/llms.txt pages
   (2026-11-08, https://fal.ai/models/fal-ai/flashvsr/upscale/video/api):
     - fal-ai/flashvsr/upscale/video   (category video-to-video)
   Input (FlashvsrUpscaleVideoInput):
     video_url (required) · upscale_factor float, default 2 (card: clamp 1–4)
     · acceleration 'regular'|'high'|'full' (VAE decode speed/quality trade-off,
     default 'regular') · color_fix boolean (default true) · quality integer
     0–100 (tile-blend overlap, default 70) · preserve_audio boolean (copy
     source audio via ffmpeg when possible, no documented default — card:
     treat unset as false, never silently keep/drop audio) · output_format
     'X264 (.mp4)'|'VP9 (.webm)'|'PRORES4444 (.mov)'|'GIF (.gif)' (default
     'X264 (.mp4)') · output_quality low|medium|high|maximum (default 'high')
     · output_write_mode fast|balanced|small (default 'balanced') · seed ·
     sync_mode · enable_safety_checker (default true).
   Output (FlashvsrUpscaleVideoOutput): { video: { url }, seed }  ← CDN URL.

   PRICING (fal's own llms.txt, 2026-11-08):
     $0.0005 per megapixel of VIDEO DATA (width × height × frames). The
     maker's OWN worked example is explicit about the OUTPUT size: "if your
     upscaled video is 1920×1080 with 121 frames, the total cost will be
     $0.125" — 1920×1080×121 / 1e6 × 0.0005 = $0.1255 ≈ $0.125, i.e. the rate
     bills the OUTPUT (upscaled) pixel count, never the input. No published
     per-job minimum (unlike SeedVR2's $0.25 floor) — none is invented here.
     Marked 'estimate' below because fal publishes no model-specific pricing
     API (same gap as fal-seedvr.ts) — the quote is computed from the exact
     output resolution this request will send, so it tracks the real bill,
     but still carries the GRID-OUT "no clear static $/job" honesty flag.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written
   queue.fal.run fetches.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    Resolution,
    VideoControlsDescriptor,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'fal-ai/flashvsr/upscale/video';

/** $0.0005 / megapixel of OUTPUT video data (w×h×frames) — no published job minimum. */
const USD_PER_MEGAPIXEL = 0.0005;

/** FlashVSR's own acceleration enum (VAE decode speed/quality trade-off). */
const ACCELERATIONS = ['regular', 'high', 'full'] as const;
type Acceleration = (typeof ACCELERATIONS)[number];
function toAcceleration(v: unknown): Acceleration {
    return typeof v === 'string' && (ACCELERATIONS as readonly string[]).includes(v) ? (v as Acceleration) : 'regular';
}

/** FlashVSR's own output_format wire enum — an Output pick (providerOptions.outputFormat)
 *  is sent VERBATIM only when it is one of these; any other value (stale pick from a
 *  different engine, or none) falls back to the maker default 'X264 (.mp4)' rather than
 *  silently keeping a hardcoded value (same rule as fal-seedvr.ts, t_acc6dcdc). */
const FLASHVSR_FORMATS = ['X264 (.mp4)', 'VP9 (.webm)', 'PRORES4444 (.mov)', 'GIF (.gif)'] as const;
function flashvsrOutputFormat(v: unknown): string {
    return typeof v === 'string' && (FLASHVSR_FORMATS as readonly string[]).includes(v) ? v : 'X264 (.mp4)';
}

const FLASHVSR_QUALITY_TIERS = ['low', 'medium', 'high', 'maximum'] as const;
function flashvsrOutputQuality(v: unknown): string {
    return typeof v === 'string' && (FLASHVSR_QUALITY_TIERS as readonly string[]).includes(v) ? v : 'high';
}

const FLASHVSR_WRITE_MODES = ['fast', 'balanced', 'small'] as const;
function flashvsrWriteMode(v: unknown): string {
    return typeof v === 'string' && (FLASHVSR_WRITE_MODES as readonly string[]).includes(v) ? v : 'balanced';
}

// ─── Error Mapping ───
function mapFlashvsrError(status: number, body?: string): MappedError {
    // fal's content check refusing a clip is not a broken key/engine (AD-13).
    const blocked = falContentBlockMapping(status, body, 'FlashVSR');
    if (blocked) return blocked;
    const bl = (body || '').toLowerCase();
    if (status === 401 || status === 403) {
        return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired.', retryable: false };
    }
    if (status === 429) {
        return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait and retry.', retryable: true };
    }
    if (status === 402 || bl.includes('insufficient') || bl.includes('credit')) {
        return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits.', retryable: false };
    }
    if (status === 413 || bl.includes('too large')) {
        return { category: 'payload_too_large', userMessage: 'This clip is too large to send. Try a shorter clip.', retryable: false };
    }
    if (status === 422 && bl.includes('no longer supported')) {
        return { category: 'invalid_request', userMessage: 'FlashVSR has been retired by fal.ai — pick SeedVR2 or another upscaler instead.', retryable: false };
    }
    return {
        category: 'unknown',
        userMessage: `FlashVSR upscale error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

/** Estimate the number of OUTPUT frames for a clip (fps × seconds) — same convention as
 *  fal-seedvr.ts's frameCount(), since fal reports no per-request billed-cost endpoint. */
function frameCount(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    const fps = typeof vid.fps === 'number' ? vid.fps : (typeof opts?.fps === 'number' ? opts.fps : 24);
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts?.durationSec === 'number' ? opts.durationSec : 5);
    return Math.max(1, Math.round(fps * secs));
}

/** The OUTPUT pixel dims this request will produce: FlashVSR has no fixed target-resolution
 *  wire field (unlike SeedVR2) — it scales the SOURCE by `upscale_factor`. We price from the
 *  caller's declared source dims (providerOptions.sourceWidth/sourceHeight) × the factor; with
 *  no source dims given we fall back to a 1280×720 source (the app's common clip size) so the
 *  quote is still a real number, never a guessed flat rate — never under-quote the bill (owner
 *  rule, t_fba68122). */
function outputDims(factor: number, req: GenerationRequest): { w: number; h: number } {
    const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    const srcW = typeof opts?.sourceWidth === 'number' ? opts.sourceWidth : 1280;
    const srcH = typeof opts?.sourceHeight === 'number' ? opts.sourceHeight : 720;
    return { w: Math.round(srcW * factor), h: Math.round(srcH * factor) };
}

/** Resolve the upscale_factor from providerOptions, clamped to the card's 1–4 range
 *  (fal's own doc gives no explicit max; the card caps it at 4 so a stray huge factor
 *  can't silently blow the quote/bill up). */
function toUpscaleFactor(v: unknown): number {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : 2;
    return Math.min(4, Math.max(1, n));
}

/** Cost for a job: $0.0005/MP of OUTPUT video data, no published job minimum. */
function flashvsrCostFor(factor: number, frames: number, req: GenerationRequest): number {
    const { w, h } = outputDims(factor, req);
    const megapixels = (w * h * frames) / 1_000_000;
    return +(megapixels * USD_PER_MEGAPIXEL).toFixed(4);
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const flashvsrVideoControls: VideoControlsDescriptor = {
    // This op takes a clip in and scales it by a factor — no duration/aspect surface.
    durationsSec: [],
    resolutions: [] as Resolution[], // no fixed target-resolution wire field — output follows upscale_factor × source
    aspectRatios: [],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    audioMode: 'none',
    tiers: undefined,
    constraints: [],
    notes: 'FlashVSR (fal): upscales an existing clip by a 1–4× factor, fastest speeds. $0.0005/megapixel of OUTPUT video data, no published job minimum. fal marks this endpoint deprecated (2026-11-08) — unproven, not dispatched until Axon runs/retires it.',
};

/* ─── Manifest ─── */

export const falFlashvsrManifest: ProviderManifest = {
    // ── Identity ──
    id: 'fal-flashvsr',
    name: 'FlashVSR Video Upscale',
    organization: 'fal.ai',
    description: 'FlashVSR — fastest-speed clip upscaler, 1–4× factor (via fal.ai). fal marks this endpoint deprecated; unverified door.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(200, 60%, 45%)',

    // ── Capabilities ──
    // The fal endpoint's own category is video-to-video (clip in → clip out).
    capabilities: ['video-to-video'],
    priority: 5, // upscaler among the video providers — explicit picks only, behind SeedVR2

    // ── Resolution + Wire Verification ──
    resolutions: [] as Resolution[], // output follows upscale_factor × source, no fixed tier
    wireVerified: false, // unproven AND fal itself marks the endpoint deprecated — never dispatch via route() until Axon runs or retires it
    aggregator: true,

    // ── Video Controls Descriptor ──
    videoControls: flashvsrVideoControls,

    // ── Auth ──
    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Key ${key}` },
        }),
    },

    // ── Models ──
    models: [
        {
            id: 'flashvsr',
            name: 'FlashVSR',
            sourceUrl: 'https://github.com/OpenImagingLab/FlashVSR',
            checkedAt: '2026-11-24',
            technicalName: 'FlashVSR (via fal.ai)',
            costPerUnit: USD_PER_MEGAPIXEL,
            unit: 'per-generation', // priced per request via flashvsrCostFor (MP-based), no flat "per unit" type exists for this rate shape
            // TOOLS-C4 (2026-11-08): grid job 'upscale-video' — set on the MODEL (TOOLS-G2a
            // ability-tag rule), never the manifest's top-level capabilities: ['video-to-video'].
            capabilities: ['upscale-video'],
            supportedFeatures: ['video-upscale', 'detail-reconstruction'],
            // t_55a5aac4: read verbatim from the endpoint's own API schema
            // (https://fal.ai/models/fal-ai/flashvsr/upscale/video/api, checked 2026-11-08).
            outputOptions: {
                manifestId: 'fal-flashvsr',
                modelId: 'flashvsr',
                formats: ['X264 (.mp4)', 'VP9 (.webm)', 'PRORES4444 (.mov)', 'GIF (.gif)'],
                quality: ['low', 'medium', 'high', 'maximum'],
                writeMode: ['fast', 'balanced', 'small'],
                // No fixed target-resolution wire field (unlike SeedVR2) — nothing to put in
                // wireSizes; output size is upscale_factor × source, never a maker-named tier.
                sourceUrl: 'https://fal.ai/models/fal-ai/flashvsr/upscale/video',
                checkedAt: '2026-11-08',
            },
        },
    ],

    // ── Request Transformer ──
    // Builds the INNER `input` object; asyncLifecycle.submit posts it.
    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        if (!vid.sourceVideo && !vid.firstFrame) {
            throw new Error('FlashVSR needs the clip to upscale (no source video was sent).');
        }

        const factor = toUpscaleFactor(opts?.upscaleFactor);

        const body: Record<string, unknown> = {
            video_url: vid.sourceVideo || vid.firstFrame || '',
            upscale_factor: factor,
            acceleration: toAcceleration(opts?.acceleration),
            color_fix: opts?.colorFix !== false,
            quality: typeof opts?.quality === 'number' ? Math.min(100, Math.max(0, opts.quality as number)) : 70,
            preserve_audio: opts?.preserveAudio === true,
            output_format: flashvsrOutputFormat(opts?.outputFormat),
            output_quality: flashvsrOutputQuality(opts?.outputQuality),
            output_write_mode: flashvsrWriteMode(opts?.outputWriteMode),
            enable_safety_checker: opts?.enableSafetyChecker !== false,
        };
        if (typeof opts?.seed === 'number') {
            body.seed = Math.floor(opts.seed as number);
        }

        body._endpoint = ENDPOINT;

        return {
            url: `https://queue.fal.run/${ENDPOINT}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // ── Response Transformer ──
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string }; seed?: number };
        const url = data?.video?.url;
        if (!url) throw new Error('FlashVSR returned no video URL.');
        const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const factor = toUpscaleFactor(opts?.upscaleFactor);
        return {
            provider: 'fal-flashvsr',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: flashvsrCostFor(factor, frameCount(req), req),
            metadata: { model: 'flashvsr', upscaleFactor: factor, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle (via the ONE fal door) ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody) || ENDPOINT;

            // fal fetches the clip by URL; a data-URI clip is put on our own
            // short-lived signed link (same hosting the keyframes use).
            if (typeof reqBody.video_url === 'string' && reqBody.video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.video_url = await hostMedia(reqBody.video_url);
            }

            const handle = await falQueue(key, endpoint).submit(reqBody);
            console.log(`[fal-flashvsr] Submit OK — request_id=${handle.requestId}, endpoint=${endpoint}`);
            return {
                jobId: `${handle.requestId}|${handle.registeredEndpoint}`,
                pollUrl: `${handle.requestId}|||${handle.registeredEndpoint}|||${handle.statusUrl}|||${handle.responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            const [requestId, endpoint, , responseUrlFromToken] = pollUrl.split('|||');
            const queue = falQueue(key, endpoint);
            let data: Awaited<ReturnType<typeof queue.status>>;
            try {
                data = await queue.status(requestId);
            } catch (e) {
                console.warn(`[fal-flashvsr] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            const resolvedResponseUrl = data.responseUrl || responseUrlFromToken;

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`FlashVSR upscale failed: ${data.errorDetail || 'Unknown'}`);
            }
            if (data.status === 'COMPLETED') {
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 2000));
                    try {
                        return { done: true, result: await queue.result(requestId) };
                    } catch (e) {
                        if (e instanceof ProviderJobFailedError) throw e; // SHIP R-8: fal refused the job for good — never retried
                        lastErr = (e as Error).message;
                        console.warn(`[fal-flashvsr] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                    }
                }
                throw new Error(`FlashVSR result fetch failed: ${lastErr} (url: ${resolvedResponseUrl})`);
            }
            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    },

    // ── Cost Estimator ──
    // Quotes the SAME computed $/MP figure the responseTransformer bills with, from the
    // OUTPUT pixel count (upscale_factor × declared/assumed source dims) × frame count —
    // never a flat/rounded number that could sit under the real bill (owner rule, t_fba68122).
    // Marked 'estimate' in the unit string because fal names no job-specific pricing API and
    // the source dims may be assumed when the caller doesn't pass them.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const factor = toUpscaleFactor(opts?.upscaleFactor);
        const frames = frameCount(req);
        const cost = flashvsrCostFor(factor, frames, req);
        const { w, h } = outputDims(factor, req);
        return {
            min: cost,
            max: cost,
            unit: `${frames} frames × ${w}×${h} output @ $${USD_PER_MEGAPIXEL}/MP (estimate — source dims assumed when not sent)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapFlashvsrError,
};

export default falFlashvsrManifest;
