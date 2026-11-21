/* ═══════════════════════════════════════════════════════════════
   fal-topaz-video-refine.ts — Topaz "Upscale Video Generative" (Starlight
   family) as a detail-adding REFINE engine (Studio Bridge manifest, TOOLS-C2,
   2026-11-07).

   Provider:  fal.ai · Topaz Labs "Upscale Video Generative" (Starlight)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'refine' (job 'refine') — clip in → clip out, REBUILDS detail
               that isn't in the source (diffusion-based), not just a plain
               resize — this is the "Refine Details" job, distinct from the
               existing plain upscalers already wired under 'upscale-video'
               (fal-topaz-upscale.ts/fal-seedvr.ts/fal-esrgan.ts are precision,
               non-generative). Grid door id `fal-topaz-video-refine`.

   Endpoint (fal's own llms.txt, checked 2026-11-07):
     https://fal.ai/models/topaz/upscale/video/generative/llms.txt
     - fal-run / queue id: `topaz/upscale/video/generative` (category video-to-video)
   Input:  video_url (required) · model? enum "Starlight Precise 2.6"|
           "Starlight HQ"|"Starlight Mini"|"Starlight Sharp"|"Starlight Fast 2"
           (default "Starlight Precise 2.6") · upscale_factor? 1–4 (default 2)
           · target_fps? 16–60 (frame interpolation when set) · softness? 1–5
           (Starlight Precise 2.6 only) · H264_output? (default false, H265) ·
           enable_safety_checker? (default true).
   Output: { video: { url } } ← CDN URL.

   PRICING (fal model page, checked 2026-11-07): at 30fps, 10 seconds of
   OUTPUT costs $1.20 up to 1080p / $2.60 at 4K with Starlight
   Precise/HQ/Mini/Sharp; Starlight Fast 2 is half that ($0.60/$1.30). 60fps
   doubles the price. Billed per 10-second block, rounded up. Cost is
   COMPUTED from the real duration/resolution/fps sent on the wire (never a
   flat per-second guess) — see refineCostFor below.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written
   queue.fal.run fetches.
   wireVerified: FALSE — Axon proves it with one real ≤$0.40 run (a single
   Starlight Fast 2, ≤5s, 1080p-or-below clip), then flips it.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    Resolution,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'topaz/upscale/video/generative';

const STARLIGHT_MODELS = ['Starlight Precise 2.6', 'Starlight HQ', 'Starlight Mini', 'Starlight Sharp', 'Starlight Fast 2'] as const;
type StarlightModel = (typeof STARLIGHT_MODELS)[number];
const DEFAULT_MODEL: StarlightModel = 'Starlight Precise 2.6';

/** $/10s-block rates (30fps; checked 2026-11-07) — Fast 2 is half the Precise/HQ/Mini/Sharp rate. */
const RATE_PER_10S_30FPS: Record<'quality' | 'fast', { upTo1080p: number; at4k: number }> = {
    quality: { upTo1080p: 1.20, at4k: 2.60 },
    fast: { upTo1080p: 0.60, at4k: 1.30 },
};

function mapRefineError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'Topaz Upscale Video Generative');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too large for Topaz Upscale Video Generative. Try a shorter/smaller clip.', retryable: false };
    return { category: 'unknown', userMessage: `Topaz Upscale Video Generative error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

function toStarlightModel(v?: string): StarlightModel {
    return (STARLIGHT_MODELS as readonly string[]).includes(v ?? '') ? (v as StarlightModel) : DEFAULT_MODEL;
}

/** Duration estimate for pricing: req.duration, else providerOptions.durationSec, else 5s
 *  (no stated max on this endpoint — the "still being made" resume path covers a long job). */
function durationSecFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : 5);
    return Math.max(1, secs);
}

/** Cost = ceil(duration / 10s) blocks × the rate for (model tier, output resolution tier, fps
 *  tier). `outputIs4k` and `fps60` are read off the real wire values (upscale_factor × source
 *  resolution can cross the 1080p/4k line; the caller names its own target explicitly). */
function refineCostFor(model: StarlightModel, seconds: number, outputIs4k: boolean, fps60: boolean): number {
    const tier = model === 'Starlight Fast 2' ? 'fast' : 'quality';
    const base = outputIs4k ? RATE_PER_10S_30FPS[tier].at4k : RATE_PER_10S_30FPS[tier].upTo1080p;
    const rate = fps60 ? base * 2 : base;
    const blocks = Math.ceil(seconds / 10);
    return +(blocks * rate).toFixed(4);
}

export const falTopazVideoRefineManifest: ProviderManifest = {
    id: 'fal-topaz-video-refine',
    name: 'Topaz Upscale Video Generative',
    organization: 'fal.ai',
    description: 'Diffusion-based detail rebuild for a clip (Starlight family) — Topaz Labs, via fal.ai. $1.20/10s up to 1080p (Fast 2: $0.60).',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['refine'],
    priority: 1,

    resolutions: ['1080p', '4k'],
    wireVerified: false, // Axon proves it with one real ≤$0.40 run (TOOLS-C2)
    aggregator: true,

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

    models: [
        {
            id: 'topaz-upscale-video-generative',
            name: 'Topaz Upscale Video Generative (Starlight)',
            technicalName: 'topaz/upscale/video/generative (via fal.ai)',
            costPerUnit: RATE_PER_10S_30FPS.quality.upTo1080p,
            unit: 'per-generation',
            capabilities: ['refine'],
            supportedFeatures: ['refine', 'detail-reconstruction', 'generative-upscale'],
            supportedSizes: [],
            // GRID-OUT (2026-11-07): the 5 Starlight variants are priced TIERS (Fast 2 is
            // half the Precise/HQ/Mini/Sharp rate — see RATE_PER_10S_30FPS above, the dated
            // price rule for this tier split) and H264_output is the one format choice
            // (default H265). No quality/write-mode dial published for this endpoint.
            outputOptions: {
                manifestId: 'fal-topaz-video-refine',
                modelId: 'topaz-upscale-video-generative',
                formats: ['H.265 (default)', 'H.264 (H264_output:true)'],
                tiers: ['Starlight Precise 2.6', 'Starlight HQ', 'Starlight Mini', 'Starlight Sharp', 'Starlight Fast 2'],
                wireSizes: ['1080p', '4k'],
                sourceUrl: 'https://fal.ai/models/topaz/upscale/video/generative/llms.txt',
                checkedAt: '2026-11-07',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            model?: string;
            upscaleFactor?: number;
            targetFps?: number;
            softness?: number;
            h264Output?: boolean;
            outputFormat?: string;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('Topaz Upscale Video Generative needs the clip to refine (no source video was sent).');

        const model = toStarlightModel(opts.model);
        // Output pick (TOOLS-B8/t_acc6dcdc): the card writes the maker's OWN format word
        // ('H.265 (default)' | 'H.264 (H264_output:true)') into providerOptions.outputFormat.
        // Only the H.264 word flips the wire flag; anything else (including the legacy
        // h264Output boolean, kept for back-compat) falls through to the maker default (H.265).
        const h264 = opts.outputFormat === 'H.264 (H264_output:true)'
            ? true
            : opts.outputFormat === 'H.265 (default)'
                ? false
                // S3-11 (owner ship bar 2026-11-13): untouched = H.264 — fal's own default (H.265) does not play in
                // Chromium (a 0×0 video element, the AD's check reads no size). H.265 only when picked by name.
                : opts.h264Output !== false;
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            model,
            upscale_factor: Math.min(4, Math.max(1, opts.upscaleFactor ?? 2)),
            enable_safety_checker: true,
            ...(typeof opts.targetFps === 'number' ? { target_fps: Math.min(60, Math.max(16, opts.targetFps)) } : {}),
            ...(model === 'Starlight Precise 2.6' && typeof opts.softness === 'number' ? { softness: Math.min(5, Math.max(1, opts.softness)) } : {}),
            ...(h264 ? { H264_output: true } : {}),
        };
        body._endpoint = ENDPOINT;

        return {
            url: `https://queue.fal.run/${ENDPOINT}`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string } };
        const url = data?.video?.url;
        if (!url) throw new Error('Topaz Upscale Video Generative returned no video URL.');
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { model?: string; targetFps?: number };
        const model = toStarlightModel(opts.model);
        const outputIs4k = vid.resolution === '4k';
        const fps60 = (opts.targetFps ?? 0) >= 60 || (vid.fps ?? 0) >= 60;
        return {
            provider: 'fal-topaz-video-refine',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: refineCostFor(model, durationSecFor(req), outputIs4k, fps60),
            metadata: { model: 'topaz-upscale-video-generative', responseMode: 'async-queue', starlightModel: model },
        };
    },

    responseType: 'json',

    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody) || ENDPOINT;
            if (typeof reqBody.video_url === 'string' && reqBody.video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.video_url = await hostMedia(reqBody.video_url);
            }
            const handle = await falQueue(key, endpoint).submit(reqBody);
            return {
                jobId: `${handle.requestId}|${handle.registeredEndpoint}`,
                pollUrl: `${handle.requestId}|||${handle.registeredEndpoint}|||${handle.statusUrl}|||${handle.responseUrl}`,
            };
        },
        poll: async (pollUrl: string, key: string) => {
            const [requestId, endpoint] = pollUrl.split('|||');
            const queue = falQueue(key, endpoint);
            let data: Awaited<ReturnType<typeof queue.status>>;
            try {
                data = await queue.status(requestId);
            } catch (e) {
                console.warn(`[fal-topaz-video-refine] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`Topaz Upscale Video Generative failed: ${data.errorDetail || 'Unknown'}`);
            if (data.status === 'COMPLETED') return { done: true, result: await queue.result(requestId) };
            return { done: false };
        },
        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { model?: string; targetFps?: number };
        const model = toStarlightModel(opts.model);
        const seconds = durationSecFor(req);
        const outputIs4k = vid.resolution === '4k';
        const fps60 = (opts.targetFps ?? 0) >= 60 || (vid.fps ?? 0) >= 60;
        const cost = refineCostFor(model, seconds, outputIs4k, fps60);
        return { min: cost, max: cost, unit: `${Math.ceil(seconds / 10)}×10s block(s), ${model}${outputIs4k ? ' @4k' : ' @≤1080p'}` };
    },

    errorMapper: mapRefineError,
};

export default falTopazVideoRefineManifest;
