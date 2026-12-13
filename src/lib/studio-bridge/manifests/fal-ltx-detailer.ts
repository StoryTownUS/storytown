/* ═══════════════════════════════════════════════════════════════
   fal-ltx-detailer.ts — LTX 2.3 22B reference-video-to-video, ic_lora_type
   'detailer' (Studio Bridge manifest, TOOLS-C5, 2026-11-08).

   Provider:  fal.ai · LTX-2.3 22B (Lightricks)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'refine' (job 'refine') — clip in → clip out, re-renders the
               clip through LTX's own IC-LoRA "detailer" pass (adds back fine
               detail without changing identity/motion). Grid door id
               `fal-ltx-detailer`. 3rd `refine` engine (SeedVR2, Topaz
               Generative, this) — the exact gap TOOLS-C4/TOOLS-GRID.md
               flagged as "needs its own manifest" (never built until now).

   Endpoint (fal's own llms.txt, checked 2026-11-08):
     https://fal.ai/models/fal-ai/ltx-2.3-22b/reference-video-to-video/llms.txt
     - fal-run / queue id: `fal-ai/ltx-2.3-22b/reference-video-to-video` (category video-to-video)
   Input:  video_url (required) · prompt (required — describes the clip's
           real content; a wrong/generic prompt hallucinates detail, same
           prompt-required rule as the GPU pixel-upscaler door) ·
           ic_lora_type — THIS manifest ALWAYS sends 'detailer' (never
           'union'/'match_preprocessor'/'none' — those are different jobs,
           not refine) · match_video_length? (default true) · num_frames?
           (9–481, default 121, only read when match_video_length is false)
           · fps? (1–60, default 24) · num_inference_steps? (8–50, default
           40) · video_cfg_scale? (1–20, default 3) · video_strength? (0–1,
           default 1 — kept at 1, "stay faithful to source") ·
           generate_audio? (default true) · negative_prompt? · seed?.
   Output: { video: { url, width, height, fps, duration, num_frames,
           content_type } } ← CDN URL, same IC-LoRA family shape as
           fal-ltx-decompression.ts / fal-ltx.ts.

   PRICING (fal model page, checked 2026-11-08): $0.001605 per MEGAPIXEL of
   generated video data (width × height × frames), rounded up — e.g. 121
   frames at 1280×720 ≈ 112 MP ≈ $0.179 (fal's own worked example). SAME
   per-MP convention as fal-ltx-decompression.ts/fal-seedvr.ts; cost is
   COMPUTED from the actual output dimensions × frame count sent on the
   wire (never a flat per-second guess).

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

const ENDPOINT = 'fal-ai/ltx-2.3-22b/reference-video-to-video';

/** $0.001605 / megapixel of generated video data (fal model page, checked 2026-11-08). */
const USD_PER_MEGAPIXEL = 0.001605;
const DEFAULT_FRAMES = 121;
const DEFAULT_FPS = 24;

function mapDetailerError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'LTX 2.3 22B Detailer');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 422 || b.includes('budget')) return { category: 'invalid_request', userMessage: 'This clip/resolution combination is too large for LTX 2.3 22B Detailer — try a shorter clip.', retryable: false };
    return { category: 'unknown', userMessage: `LTX 2.3 22B Detailer error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

/** TOOLS-C5 REVIEW FIX (2026-11-08) — PRICE BY REAL SOURCE SIZE (house law: quote = real
 *  pixels × seconds, never a 720p default). Finishing jobs never set `vid.resolution` — the
 *  old code read it anyway and every clip silently priced as 720p (1080p under-quoted 2×, 4K
 *  6× on Topaz/Detailer alike). Same pattern as fal-flashvsr.ts's `outputDims()`: read the
 *  real source dims off `providerOptions.sourceWidth`/`sourceHeight`; fall back to today's
 *  1280×720 ONLY when the caller sends neither, and mark that fallback so the caller never
 *  mistakes it for a real number. */
function sourceDimsFor(req: GenerationRequest): { w: number; h: number; assumed: boolean } {
    const opts = (req.providerOptions ?? {}) as { sourceWidth?: number; sourceHeight?: number };
    if (typeof opts.sourceWidth === 'number' && typeof opts.sourceHeight === 'number') {
        return { w: opts.sourceWidth, h: opts.sourceHeight, assumed: false };
    }
    return { w: 1280, h: 720, assumed: true }; // fal's own worked example, flagged (never an exact-looking number)
}

/** LTX's own frame count always lands on 8n+1 (the family's diffusion-step convention — the
 *  endpoint's own worked example uses 121 = 8×15+1 for a 5s@24fps clip, never the raw 120). */
function roundToLtxFrameCount(rawFrames: number): number {
    if ((rawFrames - 1) % 8 === 0) return rawFrames;
    return Math.ceil((rawFrames - 1) / 8) * 8 + 1;
}

/** Frame count for pricing: an explicit providerOptions.numFrames wins; else
 *  ceil(durationSec × fps) rounded up to LTX's own 8n+1 grid when BOTH are given; else fal's
 *  own worked-example default (121 @ 24fps). */
function framesFor(req: GenerationRequest, explicitNumFrames?: number): number {
    if (typeof explicitNumFrames === 'number') return explicitNumFrames;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number; fps?: number };
    if (typeof opts.durationSec === 'number' && typeof opts.fps === 'number') {
        return roundToLtxFrameCount(Math.max(1, Math.ceil(opts.durationSec * opts.fps)));
    }
    return DEFAULT_FRAMES;
}

function detailerCostFor(w: number, h: number, frames: number): number {
    const megapixels = (w * h * frames) / 1_000_000;
    return +(Math.ceil(megapixels * USD_PER_MEGAPIXEL * 10000) / 10000).toFixed(4);
}

export const falLtxDetailerManifest: ProviderManifest = {
    id: 'fal-ltx-detailer',
    name: 'LTX 2.3 22B Detailer',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/ltx-2.3-22b/reference-video-to-video'],
    description: 'LTX-2.3 22B IC-LoRA "detailer" pass — rebuilds fine detail on a clip while keeping framing/motion — Lightricks, via fal.ai. $0.001605/MP.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['refine'],
    priority: 1,

    resolutions: ['720p', '1080p'],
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
            id: 'ltx-2-3-22b-detailer',
            name: 'LTX 2.3 22B Detailer',
            sourceUrl: 'https://huggingface.co/Lightricks/LTX-Video-ICLoRA-detailer-13b-0.9.8',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/ltx-2.3-22b/reference-video-to-video (ic_lora_type=detailer, via fal.ai)',
            costPerUnit: USD_PER_MEGAPIXEL,
            unit: 'per-generation',
            capabilities: ['refine'],
            supportedFeatures: ['refine', 'detail-reconstruction', 'ic-lora'],
            supportedSizes: [],
            // GRID-OUT (2026-11-08): no container/codec/quality enum exposed for this fixed
            // ic_lora_type path — video_output_type/video_quality exist on the raw endpoint but
            // this manifest doesn't surface them as an Output card pick (same minimal-surface
            // choice fal-ltx-decompression.ts made for its sibling endpoint). Review fix
            // (TOOLS-C5 review, 2026-11-08): this endpoint's own schema has NO resolution/size
            // wire enum at all (only `video_size: ImageSize|Enum`, default "auto") — an earlier
            // `wireSizes: ['720p','1080p']` here was invented, not documented by the maker
            // (GRID-OUT's "never invent" rule) and failed the llms.txt grep lock. Left absent
            // (undefined), same precedent as fal-recraft-upscale/fal-clarity-upscale: no real
            // pick here, so this model carries no `outputOptions` at all.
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
            matchVideoLength?: boolean;
            seed?: number;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('LTX 2.3 22B Detailer needs the clip to refine (no source video was sent).');
        if (!req.prompt?.trim()) throw new Error('LTX 2.3 22B Detailer needs a prompt describing the clip\'s real content (prompt-guided model — a wrong/generic prompt hallucinates detail).');

        const matchVideoLength = opts.matchVideoLength !== false;
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            prompt: req.prompt.trim(),
            ic_lora_type: 'detailer', // ALWAYS — this manifest's entire reason to exist
            match_video_length: matchVideoLength,
            ...(matchVideoLength ? {} : { num_frames: Math.min(481, Math.max(9, opts.numFrames ?? DEFAULT_FRAMES)) }),
            fps: Math.min(60, Math.max(1, opts.fps ?? DEFAULT_FPS)),
            num_inference_steps: Math.min(50, Math.max(8, opts.numInferenceSteps ?? 40)),
            video_cfg_scale: Math.min(20, Math.max(1, opts.guidanceScale ?? 3)),
            video_strength: 1, // stay faithful to source — the whole point of a detailer pass
            generate_audio: opts.generateAudio !== false,
            ...(opts.negativePrompt ? { negative_prompt: opts.negativePrompt } : {}),
            ...(typeof opts.seed === 'number' ? { seed: opts.seed } : {}),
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
        const data = raw as { video?: { url?: string; content_type?: string; num_frames?: number; width?: number; height?: number } };
        const url = data?.video?.url;
        if (!url) throw new Error('LTX 2.3 22B Detailer returned no video URL.');
        const frames = data.video?.num_frames ?? framesFor(req);
        // Bill off the REAL returned width/height when fal sends them (the actual wire-billed
        // pixels); only fall back to the source-dims estimate when the response omits them.
        const w = data.video?.width ?? sourceDimsFor(req).w;
        const h = data.video?.height ?? sourceDimsFor(req).h;
        return {
            provider: 'fal-ltx-detailer',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: detailerCostFor(w, h, frames),
            metadata: { model: 'ltx-2-3-22b-detailer', responseMode: 'async-queue', contentType: data.video?.content_type },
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
                console.warn(`[fal-ltx-detailer] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`LTX 2.3 22B Detailer failed: ${data.errorDetail || 'Unknown'}`);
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
        const opts = (req.providerOptions ?? {}) as { numFrames?: number };
        const frames = Math.min(481, Math.max(9, framesFor(req, opts.numFrames)));
        const { w, h, assumed } = sourceDimsFor(req);
        const cost = detailerCostFor(w, h, frames);
        const sizeWord = assumed ? `${w}×${h} (assumed — source size not sent)` : `${w}×${h}`;
        return { min: cost, max: cost, unit: `${frames}f @ ${sizeWord}, $${USD_PER_MEGAPIXEL}/MP` };
    },

    errorMapper: mapDetailerError,
};

export default falLtxDetailerManifest;
