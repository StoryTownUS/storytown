/* ═══════════════════════════════════════════════════════════════
   fal-topaz-video-denoise.ts — Topaz "Denoise Video" (Nyx family) — artifact
   removal / denoise as a DECOMPRESS engine (Studio Bridge manifest,
   TOOLS-C5, 2026-11-08).

   Provider:  fal.ai · Topaz Labs "Denoise Video" (Nyx)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'decompress' (job 'decompress') — clip in → clip out, dedicated
               noise/compression-artifact reduction at source resolution (no
               upscale unless asked). Grid door id `fal-topaz-video-denoise`.
               3rd `decompress` engine (SeedVR2, LTX 2.3 Quality Decompression,
               this).

   Endpoint (fal's own llms.txt, checked 2026-11-08):
     https://fal.ai/models/topaz/denoise/video/llms.txt
     - fal-run / queue id: `topaz/denoise/video` (category video-to-video)
   Input:  video_url (required) · model? enum "Nyx"|"Nyx Fast"|"Nyx XL"|
           "Nyx HF" (default "Nyx" — high-quality denoise w/ texture
           preservation; Fast trades quality for speed; XL targets extreme
           noise; HF is denoise-only, no upscale, pipeline-ready) ·
           upscale_factor? 1–4 (default 1, keeps source resolution) · noise?
           0–1 · compression? 0–1 (compression-artifact removal level — the
           field that makes this a real `decompress` engine, not just
           denoise) · halo? 0–1 · H264_output? (default false, H265).
   Output: { video: { url } } ← CDN URL.

   PRICING (fal model page, checked 2026-11-08): at 30fps, a 10-second job
   costs (Nyx / Nyx XL / Nyx HF) $0.10 @720p, $0.20 @1080p, $0.60 @4K; (Nyx
   Fast) $0.10 @720p-or-1080p, $0.30 @4K. Billed per 10-second block, rounded
   up (same convention as fal-topaz-video-refine.ts). Cost is COMPUTED from
   the real duration/output-resolution sent on the wire.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written
   queue.fal.run fetches.
   wireVerified: FALSE — Axon proves it with one real ≤$0.40 run, then flips it.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'topaz/denoise/video';

const NYX_MODELS = ['Nyx', 'Nyx Fast', 'Nyx XL', 'Nyx HF'] as const;
type NyxModel = (typeof NYX_MODELS)[number];
const DEFAULT_MODEL: NyxModel = 'Nyx';

/** $/10s-block rates (30fps; checked 2026-11-08) — Nyx Fast has a flat sub-4k rate. */
const RATE_PER_10S_30FPS: Record<'standard' | 'fast', { at720p: number; at1080p: number; at4k: number }> = {
    standard: { at720p: 0.10, at1080p: 0.20, at4k: 0.60 },
    fast: { at720p: 0.10, at1080p: 0.10, at4k: 0.30 },
};

function mapDenoiseError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'Topaz Denoise Video');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too large for Topaz Denoise Video. Try a shorter/smaller clip.', retryable: false };
    return { category: 'unknown', userMessage: `Topaz Denoise Video error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

function toNyxModel(v?: string): NyxModel {
    return (NYX_MODELS as readonly string[]).includes(v ?? '') ? (v as NyxModel) : DEFAULT_MODEL;
}

/** Duration estimate for pricing: req.duration, else providerOptions.durationSec, else 5s
 *  (no stated max on this endpoint). */
function durationSecFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : 5);
    return Math.max(1, secs);
}

/** TOOLS-C5 REVIEW FIX (2026-11-08) — PRICE BY REAL SOURCE SIZE (house law: quote = real
 *  pixels × seconds, never a 720p default). Finishing jobs never set `vid.resolution` — the
 *  old code read it anyway and every clip silently priced as 720p (1080p under-quoted 2×, 4K
 *  6× on Topaz). Same pattern as fal-flashvsr.ts's `outputDims()`: read the real source height
 *  + fps off `providerOptions.sourceHeight`/`sourceFps` (Topaz denoises AT source resolution,
 *  no upscale by default, so source height IS the billed tier); fall back to today's 1280×720
 *  @30fps ONLY when the caller sends neither, and mark that fallback so the caller never
 *  mistakes it for a real number. */
function sourceSizeFor(req: GenerationRequest): { height: number; fps: number; assumed: boolean } {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { sourceWidth?: number; sourceHeight?: number; sourceFps?: number };
    const height = typeof opts.sourceHeight === 'number' ? opts.sourceHeight : undefined;
    const fps = typeof opts.sourceFps === 'number' ? opts.sourceFps : (typeof vid.fps === 'number' ? vid.fps : 30);
    if (typeof height === 'number') return { height, fps, assumed: false };
    return { height: 720, fps, assumed: true }; // today's fallback, flagged (never an exact-looking number)
}

/** Topaz's own tier rate for a real source height (<=720 / <=1080 / above = 4K rates,
 *  fal model page's own 3 published tiers). */
function denoiseTierRate(model: NyxModel, height: number): number {
    const tier = model === 'Nyx Fast' ? 'fast' : 'standard';
    const rates = RATE_PER_10S_30FPS[tier];
    return height > 1080 ? rates.at4k : height > 720 ? rates.at1080p : rates.at720p;
}

/** Cost = ceil(duration / 10s) blocks × the real-height tier rate, scaled by fps/30 — fal's
 *  own page: "uses ... frame rate"; rates are published per-10s-at-30fps, so a 60fps clip at
 *  the same resolution tier bills 2× (confirmed against the card's worked example: 1280×720
 *  @60fps, 10s = $0.20, i.e. the 720p $0.10 rate × 2). */
function denoiseCostFor(model: NyxModel, seconds: number, height: number, fps: number): number {
    const rate = denoiseTierRate(model, height);
    const blocks = Math.ceil(seconds / 10);
    return +(blocks * rate * (fps / 30)).toFixed(4);
}

export const falTopazVideoDenoiseManifest: ProviderManifest = {
    id: 'fal-topaz-video-denoise',
    name: 'Topaz Denoise Video',
    organization: 'fal.ai',
    description: 'Dedicated noise/compression-artifact removal at source resolution (Nyx family) — Topaz Labs, via fal.ai. $0.10/10s @720p.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['decompress'],
    priority: 1,

    resolutions: ['720p', '1080p', '4k'],
    wireVerified: false, // Axon proves it with one real ≤$0.40 run (TOOLS-C5)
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
            id: 'topaz-denoise-video',
            name: 'Topaz Denoise Video (Nyx)',
            technicalName: 'topaz/denoise/video (via fal.ai)',
            costPerUnit: RATE_PER_10S_30FPS.standard.at720p,
            unit: 'per-generation',
            capabilities: ['decompress'],
            supportedFeatures: ['decompress', 'denoise', 'compression-artifact-removal'],
            supportedSizes: [],
            // GRID-OUT (2026-11-08): the 4 Nyx variants are priced TIERS (Fast is flat
            // sub-4k — see RATE_PER_10S_30FPS above) and H264_output is the one format
            // choice (default H265). No quality/write-mode dial published for this endpoint.
            outputOptions: {
                manifestId: 'fal-topaz-video-denoise',
                modelId: 'topaz-denoise-video',
                formats: ['H.265 (default)', 'H.264 (H264_output:true)'],
                tiers: ['Nyx', 'Nyx Fast', 'Nyx XL', 'Nyx HF'],
                wireSizes: ['720p', '1080p', '4k'],
                sourceUrl: 'https://fal.ai/models/topaz/denoise/video/llms.txt',
                checkedAt: '2026-11-08',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            model?: string;
            upscaleFactor?: number;
            noise?: number;
            compression?: number;
            halo?: number;
            h264Output?: boolean;
            outputFormat?: string;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('Topaz Denoise Video needs the clip to clean (no source video was sent).');

        const model = toNyxModel(opts.model);
        // Output pick (TOOLS-B8/t_acc6dcdc pattern): the card writes the maker's OWN format
        // word into providerOptions.outputFormat; only the H.264 word flips the wire flag.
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
            upscale_factor: Math.min(4, Math.max(1, opts.upscaleFactor ?? 1)),
            ...(typeof opts.noise === 'number' ? { noise: Math.min(1, Math.max(0, opts.noise)) } : {}),
            ...(typeof opts.compression === 'number' ? { compression: Math.min(1, Math.max(0, opts.compression)) } : {}),
            ...(typeof opts.halo === 'number' ? { halo: Math.min(1, Math.max(0, opts.halo)) } : {}),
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
        if (!url) throw new Error('Topaz Denoise Video returned no video URL.');
        const opts = (req.providerOptions ?? {}) as { model?: string };
        const model = toNyxModel(opts.model);
        const { height, fps } = sourceSizeFor(req);
        return {
            provider: 'fal-topaz-video-denoise',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: denoiseCostFor(model, durationSecFor(req), height, fps),
            metadata: { model: 'topaz-denoise-video', responseMode: 'async-queue', nyxModel: model },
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
                console.warn(`[fal-topaz-video-denoise] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`Topaz Denoise Video failed: ${data.errorDetail || 'Unknown'}`);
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
        const opts = (req.providerOptions ?? {}) as { model?: string };
        const model = toNyxModel(opts.model);
        const seconds = durationSecFor(req);
        const { height, fps, assumed } = sourceSizeFor(req);
        const cost = denoiseCostFor(model, seconds, height, fps);
        const sizeWord = assumed ? '720p (assumed — source size not sent)' : `source height ${height}px`;
        return { min: cost, max: cost, unit: `${Math.ceil(seconds / 10)}×10s block(s), ${model} @${sizeWord}, ${fps}fps` };
    },

    errorMapper: mapDenoiseError,
};

export default falTopazVideoDenoiseManifest;
