/* ═══════════════════════════════════════════════════════════════
   fal-ltx-decompression.ts — LTX 2.3 Quality "Decompression" (de-artifact)
   (Studio Bridge manifest, TOOLS-C2, 2026-11-07).

   Provider:  fal.ai · LTX-2.3 Quality (Lightricks)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'decompress' (job 'decompress') — clip in → clip out, removes
               compression artifacts (macroblocking, banding, ringing) /
               denoises. Grid door id `fal-ltx-decompression`.

   Endpoint (fal's own llms.txt, checked 2026-11-07):
     https://fal.ai/models/fal-ai/ltx-2.3-quality/decompression/llms.txt
     - fal-run / queue id: `fal-ai/ltx-2.3-quality/decompression` (category video-to-video)
   Input:  video_url (required) · prompt? (short scene description, woven into
           the trained effect caption; default "") · resolution? '480p'|'720p'
           (default 720p — trades against duration: ~6s at 720p, ~15s at
           480p — an over-budget request is rejected by the maker, never
           silently downscaled) · num_frames? (9–481, default 121) ·
           frames_per_second? (1–60, default 24) · num_inference_steps?
           (8–30, default 15) · guidance_scale? (1–20, default 1) ·
           generate_audio? (default true) · negative_prompt?.
   Output: { video: { url, content_type } } ← CDN URL (same IC-LoRA family
           shape as fal-ltx-a2v.ts / colorization/render-to-real siblings).

   PRICING (fal model page, checked 2026-11-07): $0.0024075 per MEGAPIXEL of
   generated video data (width × height × frames), rounded up — e.g. 121
   frames at 1280×720 ≈ 112 MP ≈ $0.270. Same per-MP convention as
   fal-seedvr.ts's $/MP upscaler; cost is COMPUTED from the actual output
   dimensions × frame count sent on the wire (never a flat per-second guess).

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
    Resolution,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'fal-ai/ltx-2.3-quality/decompression';

/** $0.0024075 / megapixel of generated video data (fal model page, checked 2026-11-07). */
const USD_PER_MEGAPIXEL = 0.0024075;

const WIRE_RESOLUTIONS = ['480p', '720p'] as const;
type WireResolution = (typeof WIRE_RESOLUTIONS)[number];
/** Short-side pixel height per wire resolution tier (maker docs: "short side"), used only to
 *  size the MP estimate — the real wire field stays the string enum, never the pixel number. */
const SHORT_SIDE: Record<WireResolution, number> = { '480p': 480, '720p': 720 };
const DEFAULT_FRAMES = 121;
const DEFAULT_FPS = 24;

function mapDecompressError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'LTX 2.3 Quality Decompression');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 422 || b.includes('budget')) return { category: 'invalid_request', userMessage: 'This clip is too long for the chosen resolution (LTX 2.3 Quality caps ~6s at 720p / ~15s at 480p) — pick 480p or a shorter clip.', retryable: false };
    return { category: 'unknown', userMessage: `LTX 2.3 Quality Decompression error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

function resolveWireResolution(res?: Resolution | string): WireResolution {
    if (res === '480p') return '480p';
    return '720p'; // endpoint default; 1080p/1440p/4k aren't offered by this endpoint
}

/** Estimate width×height from the short-side tier assuming a 16:9 long side (the maker's own
 *  example: 121 frames @ 1280×720 ≈ 112 MP ≈ $0.270 — matches exactly at 720p/121 frames). */
function dimsFor(resolution: WireResolution): { w: number; h: number } {
    return resolution === '720p' ? { w: 1280, h: 720 } : { w: 854, h: 480 };
}

function decompressCostFor(resolution: WireResolution, frames: number): number {
    const { w, h } = dimsFor(resolution);
    const megapixels = (w * h * frames) / 1_000_000;
    return +(Math.ceil(megapixels * USD_PER_MEGAPIXEL * 10000) / 10000).toFixed(4);
}

export const falLtxDecompressionManifest: ProviderManifest = {
    id: 'fal-ltx-decompression',
    name: 'LTX 2.3 Quality Decompression',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/ltx-2.3-quality/decompression'],
    description: 'Removes compression artifacts (macroblocking, banding, ringing) / denoises a clip — LTX-2.3, via fal.ai. $0.0024075/MP.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['decompress'],
    priority: 1,

    resolutions: ['720p'],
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
            id: 'ltx-2-3-quality-decompression',
            name: 'LTX-2.3-22b-IC-LoRA-Decompression',
            sourceUrl: 'https://huggingface.co/collections/Lightricks/ltx-23-creative-lab',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/ltx-2.3-quality/decompression (via fal.ai)',
            costPerUnit: USD_PER_MEGAPIXEL,
            unit: 'per-generation',
            capabilities: ['decompress'],
            supportedFeatures: ['decompress', 'denoise', 'ic-lora'],
            supportedSizes: [],
            // GRID-OUT (2026-11-07): resolution/fps are the only published output-shaping
            // fields (no container/codec/quality enum on this endpoint — output is a single
            // video/content_type the maker names at result time, never user-chosen).
            outputOptions: {
                manifestId: 'fal-ltx-decompression',
                modelId: 'ltx-2-3-quality-decompression',
                wireSizes: ['480p', '720p'],
                sourceUrl: 'https://fal.ai/models/fal-ai/ltx-2.3-quality/decompression/llms.txt',
                checkedAt: '2026-11-07',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            numFrames?: number;
            fps?: number;
            numInferenceSteps?: number;
            guidanceScale?: number;
            generateAudio?: boolean;
            negativePrompt?: string;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('LTX 2.3 Quality Decompression needs the clip to clean (no source video was sent).');

        const resolution = resolveWireResolution(vid.resolution);
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            prompt: req.prompt?.trim() || '',
            resolution,
            num_frames: Math.min(481, Math.max(9, opts.numFrames ?? DEFAULT_FRAMES)),
            frames_per_second: Math.min(60, Math.max(1, opts.fps ?? DEFAULT_FPS)),
            num_inference_steps: Math.min(30, Math.max(8, opts.numInferenceSteps ?? 15)),
            guidance_scale: Math.min(20, Math.max(1, opts.guidanceScale ?? 1)),
            generate_audio: opts.generateAudio !== false,
            ...(opts.negativePrompt ? { negative_prompt: opts.negativePrompt } : {}),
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
        const data = raw as { video?: { url?: string; content_type?: string } };
        const url = data?.video?.url;
        if (!url) throw new Error('LTX 2.3 Quality Decompression returned no video URL.');
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { numFrames?: number };
        const resolution = resolveWireResolution(vid.resolution);
        const frames = Math.min(481, Math.max(9, opts.numFrames ?? DEFAULT_FRAMES));
        return {
            provider: 'fal-ltx-decompression',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: decompressCostFor(resolution, frames),
            metadata: { model: 'ltx-2-3-quality-decompression', responseMode: 'async-queue', contentType: data.video?.content_type },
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
                console.warn(`[fal-ltx-decompression] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`LTX 2.3 Quality Decompression failed: ${data.errorDetail || 'Unknown'}`);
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
        const opts = (req.providerOptions ?? {}) as { numFrames?: number };
        const resolution = resolveWireResolution(vid.resolution);
        const frames = Math.min(481, Math.max(9, opts.numFrames ?? DEFAULT_FRAMES));
        const cost = decompressCostFor(resolution, frames);
        return { min: cost, max: cost, unit: `${frames}f @ ${resolution}, $${USD_PER_MEGAPIXEL}/MP` };
    },

    errorMapper: mapDecompressError,
};

export default falLtxDecompressionManifest;
