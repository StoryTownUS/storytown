/* ═══════════════════════════════════════════════════════════════
   fal-ltx-colorization.ts — LTX 2.3 Quality "Colorization"
   (Studio Bridge manifest, TOOLS-C3, 2026-11-07, status: NOT TESTED).

   Provider:  fal.ai · LTX-2.3 Quality (Lightricks)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'colorize' (job 'colorize') — black-and-white footage in,
               color clip out. Grid door id `fal-ltx-colorization`.

   Endpoint (fal's own llms.txt, checked 2026-11-07):
     https://fal.ai/models/fal-ai/ltx-2.3-quality/colorization/llms.txt
     - fal-run / queue id: `fal-ai/ltx-2.3-quality/colorization` (category video-to-video)
   Input:  video_url (required, black-and-white source) · prompt? (optional
           short description of the video's content/scene) · resolution?
           (ResolutionEnum, optional — output size).
   Output: { video: { url, content_type } } ← same CDN-URL shape as the
           Decompression/HDR siblings on this family.

   PRICING (fal model page, checked 2026-11-07): $0.0024075 per MEGAPIXEL of
   generated video data (width × height × frames), rounded up — same rate as
   fal-ltx-decompression.ts's base-tier Decompression door.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written
   queue.fal.run fetches.
   wireVerified: FALSE — status 'not tested' per owner card; no paid run made.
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

const ENDPOINT = 'fal-ai/ltx-2.3-quality/colorization';

/** $0.0024075 / megapixel of generated video data (fal model page, checked 2026-11-07). */
const USD_PER_MEGAPIXEL = 0.0024075;

const WIRE_RESOLUTIONS = ['480p', '720p'] as const;
type WireResolution = (typeof WIRE_RESOLUTIONS)[number];
const DEFAULT_FRAMES = 121;
const DEFAULT_FPS = 24;

function mapColorizationError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'LTX 2.3 Quality Colorization');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 422 || b.includes('budget')) return { category: 'invalid_request', userMessage: 'This clip is too long for the chosen resolution (LTX 2.3 Quality caps apply) — pick 480p or a shorter clip.', retryable: false };
    return { category: 'unknown', userMessage: `LTX 2.3 Quality Colorization error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

function resolveWireResolution(res?: Resolution | string): WireResolution {
    if (res === '480p') return '480p';
    return '720p';
}

function dimsFor(resolution: WireResolution): { w: number; h: number } {
    return resolution === '720p' ? { w: 1280, h: 720 } : { w: 854, h: 480 };
}

function colorizationCostFor(resolution: WireResolution, frames: number): number {
    const { w, h } = dimsFor(resolution);
    const megapixels = (w * h * frames) / 1_000_000;
    return +(Math.ceil(megapixels * USD_PER_MEGAPIXEL * 10000) / 10000).toFixed(4);
}

export const falLtxColorizationManifest: ProviderManifest = {
    id: 'fal-ltx-colorization',
    name: 'LTX 2.3 Quality Colorization',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/ltx-2.3-quality/colorization'],
    description: 'Colorizes black-and-white footage — LTX-2.3, via fal.ai. $0.0024075/MP. NOT TESTED.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['colorize'],
    priority: 1,

    resolutions: ['720p'],
    wireVerified: false, // status 'not tested' (TOOLS-C3, owner card) — Axon proves it with a real run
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
            id: 'ltx-2-3-quality-colorization',
            name: 'LTX-2.3-22b-IC-LoRA-Colorization',
            sourceUrl: 'https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Colorization',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/ltx-2.3-quality/colorization (via fal.ai)',
            costPerUnit: USD_PER_MEGAPIXEL,
            unit: 'per-generation',
            supportedFeatures: ['colorize', 'black-and-white-only', 'ic-lora'],
            supportedSizes: [],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { numFrames?: number; fps?: number };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('LTX 2.3 Quality Colorization needs the black-and-white clip (no source video was sent).');

        const resolution = resolveWireResolution(vid.resolution);
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            prompt: req.prompt?.trim() || '',
            resolution,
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
        if (!url) throw new Error('LTX 2.3 Quality Colorization returned no video URL.');
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { numFrames?: number };
        const resolution = resolveWireResolution(vid.resolution);
        const frames = Math.min(481, Math.max(9, opts.numFrames ?? DEFAULT_FRAMES));
        return {
            provider: 'fal-ltx-colorization',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: colorizationCostFor(resolution, frames),
            metadata: { model: 'ltx-2-3-quality-colorization', responseMode: 'async-queue', contentType: data.video?.content_type },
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
                console.warn(`[fal-ltx-colorization] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`LTX 2.3 Quality Colorization failed: ${data.errorDetail || 'Unknown'}`);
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
        const cost = colorizationCostFor(resolution, frames);
        return { min: cost, max: cost, unit: `${frames}f @ ${resolution}, $${USD_PER_MEGAPIXEL}/MP` };
    },

    errorMapper: mapColorizationError,
};

export default falLtxColorizationManifest;
