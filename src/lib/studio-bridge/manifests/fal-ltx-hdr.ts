/* ═══════════════════════════════════════════════════════════════
   fal-ltx-hdr.ts — LTX 2.3 Quality "HDR" grade
   (Studio Bridge manifest, TOOLS-C3, 2026-11-07, status: NOT TESTED).

   Provider:  fal.ai · LTX-2.3 Quality (Lightricks)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'hdr-look' (job 'grade') — clip in → clip out, lifts an SDR
               clip into an HDR look (video-conditioned). Grid door id
               `fal-ltx-hdr`.

   Endpoint (fal's own llms.txt, checked 2026-11-07):
     https://fal.ai/models/fal-ai/ltx-2.3-quality/hdr/llms.txt
     - fal-run / queue id: `fal-ai/ltx-2.3-quality/hdr` (category video-to-video)
   Input:  prompt (required) · video_url (required, SDR source to lift) ·
           num_frames? (9–481, default 121) · resolution? (ImageSize|Enum,
           default 'auto' — output capped at ~720p, shorter side 704px,
           larger requests scaled down preserving aspect) · frames_per_second?
           (1–60, default 24) · num_inference_steps? (8–30, default 15) ·
           guidance_scale? (1–20, default 1) · generate_audio? (default true) ·
           negative_prompt?.
   Output (seen live 2026-11-13, SHIP R-11): { preview_video: { url } (HLG mp4),
           exr_frames_url (zip of 16-bit EXR frames) } — NOT { video }.

   PRICING (fal model page, checked 2026-11-07): $0.0027075 per MEGAPIXEL of
   generated HDR video data (width × height × frames), rounded up — e.g. 121
   frames at 1280×720 ≈ 112 MP ≈ $0.3032. Same $/MP convention as
   fal-ltx-decompression.ts, slightly higher per-MP than the base
   Decompression/Colorization doors (HDR carries the LoRA-tier rate).

   EXCEPT (owner, TOOLS-C3 2026-11-07): this door shares the LTX-2.3 Quality
   family's async GPU-time budget with Decompression — in practice that caps a
   request at ~6s of clip at 720p / ~15s at 480p; an over-budget request is
   rejected by the maker, never silently downscaled. Surfaced here as a plain
   `except` string (UI reads it, no code gate — same documentation-only pattern
   as fal-ltx-decompression.ts's errorMapper 422 message).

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

const ENDPOINT = 'fal-ai/ltx-2.3-quality/hdr';

/** $0.0027075 / megapixel of generated HDR video data (fal model page, checked 2026-11-07). */
const USD_PER_MEGAPIXEL = 0.0027075;

const WIRE_RESOLUTIONS = ['480p', '720p'] as const;
type WireResolution = (typeof WIRE_RESOLUTIONS)[number];
/** Short-side pixel height per price tier, used only to size the MP estimate — the real wire
 *  field is always 'auto' (the maker's own output cap is ~720p, shorter side 704px). */
const SHORT_SIDE: Record<WireResolution, number> = { '480p': 480, '720p': 720 };
const DEFAULT_FRAMES = 121;
const DEFAULT_FPS = 24;

/** The family's shared GPU-time budget, documented (not code-enforced) per owner's TOOLS-C3 note. */
export const LTX_HDR_DURATION_EXCEPT = 'LTX 2.3 Quality HDR shares the family GPU-time budget: ~6s of clip at 720p / ~15s at 480p — an over-budget request is rejected by the maker, never silently downscaled.';

function mapHdrError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'LTX 2.3 Quality HDR');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 422 || b.includes('budget')) return { category: 'invalid_request', userMessage: `This clip is too long for the chosen resolution (${LTX_HDR_DURATION_EXCEPT})`, retryable: false };
    return { category: 'unknown', userMessage: `LTX 2.3 Quality HDR error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

/** SHIP R-7 (2026-11-13): the HDR endpoint's `resolution` is ImageSize | 'auto'/'square_hd'/…/
 *  'landscape_16_9' — NOT '480p'/'720p' (fal 422 "Input should be a valid dictionary … '720p'").
 *  The wire always sends 'auto' (source aspect, capped ~720p); the price is the 720p cap, so a
 *  480p ask is never under-quoted against an output that comes back at the cap. */
export const HDR_WIRE_RESOLUTION = 'auto';
function resolveWireResolution(_res?: Resolution | string): WireResolution {
    return '720p'; // price tier = the endpoint's output cap (shorter side 704px)
}

function dimsFor(resolution: WireResolution): { w: number; h: number } {
    return resolution === '720p' ? { w: 1280, h: 720 } : { w: 854, h: 480 };
}

function hdrCostFor(resolution: WireResolution, frames: number): number {
    const { w, h } = dimsFor(resolution);
    const megapixels = (w * h * frames) / 1_000_000;
    return +(Math.ceil(megapixels * USD_PER_MEGAPIXEL * 10000) / 10000).toFixed(4);
}

export const falLtxHdrManifest: ProviderManifest = {
    id: 'fal-ltx-hdr',
    name: 'LTX 2.3 Quality HDR',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/ltx-2.3-quality/hdr'],
    description: 'Lifts an SDR clip into an HDR look — LTX-2.3, via fal.ai. $0.0027075/MP. NOT TESTED.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['hdr-look'],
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
            id: 'ltx-2-3-quality-hdr',
            name: 'LTX-2.3-22b-IC-LoRA-HDR',
            sourceUrl: 'https://huggingface.co/collections/Lightricks/ltx-23',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/ltx-2.3-quality/hdr (via fal.ai)',
            costPerUnit: USD_PER_MEGAPIXEL,
            unit: 'per-generation',
            supportedFeatures: ['hdr-look', 'ic-lora'],
            supportedSizes: [],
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
        if (!videoUrl) throw new Error('LTX 2.3 Quality HDR needs the SDR clip to lift (no source video was sent).');
        if (!req.prompt?.trim()) throw new Error('LTX 2.3 Quality HDR requires a prompt describing the desired HDR look.');

        const body: Record<string, unknown> = {
            prompt: req.prompt.trim(),
            video_url: videoUrl,
            resolution: HDR_WIRE_RESOLUTION,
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
        // SHIP R-11 (2026-11-13): fal's HDR answer is `preview_video` (the HLG mp4 you watch) + `exr_frames_url`
        // (a zip of 16-bit EXR frames) — not `video`. The preview is the take; the EXR zip rides along in
        // metadata.exrZipUrl and is filed in the Bin beside it (finishing-tool.ts), same split as the GPU's SDR to HDR.
        type FalFile = { url?: string; content_type?: string } | string | undefined;
        const data = raw as { video?: FalFile; preview_video?: FalFile; exr_frames_url?: FalFile; exr_frames?: FalFile };
        const urlOf = (f: FalFile) => (typeof f === 'string' ? f : f?.url);
        const url = urlOf(data?.preview_video) ?? urlOf(data?.video);
        if (!url) throw new Error(`LTX 2.3 Quality HDR finished but its answer has no playable video (fields: ${Object.keys(data ?? {}).join(', ') || 'none'}).`);
        const exrZipUrl = urlOf(data?.exr_frames_url) ?? urlOf(data?.exr_frames);
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { numFrames?: number };
        const resolution = resolveWireResolution(vid.resolution);
        const frames = Math.min(481, Math.max(9, opts.numFrames ?? DEFAULT_FRAMES));
        return {
            provider: 'fal-ltx-hdr',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: hdrCostFor(resolution, frames),
            metadata: { model: 'ltx-2-3-quality-hdr', responseMode: 'async-queue', ...(exrZipUrl ? { exrZipUrl } : {}) },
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
                console.warn(`[fal-ltx-hdr] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`LTX 2.3 Quality HDR failed: ${data.errorDetail || 'Unknown'}`);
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
        const cost = hdrCostFor(resolution, frames);
        return { min: cost, max: cost, unit: `${frames}f @ ${resolution}, $${USD_PER_MEGAPIXEL}/MP` };
    },

    errorMapper: mapHdrError,
};

export default falLtxHdrManifest;
