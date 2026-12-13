/* ═══════════════════════════════════════════════════════════════
   fal-bria-clean-plate.ts — Bria Video Eraser, mask-based object removal
   (Studio Bridge manifest, TOOLS-C2, 2026-11-07).

   Provider:  fal.ai · Bria "Video Eraser" (mask variant)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'clean-plate' (job 'clean-plate') — clip in (+ a matching mask
               clip marking what to erase) → clip out with the object/person
               removed, temporally consistent. Grid door id `fal-bria-clean-plate`.

   Endpoint (fal's own llms.txt, checked 2026-11-07):
     https://fal.ai/models/bria/video/erase/mask/llms.txt
     - fal-run / queue id: `bria/video/erase/mask` (category video-to-video)
   Input:  video_url (required, <5s) · mask_video_url (required, <5s — a
           matching mask clip marking the erase region; THIS manifest does not
           draw/generate the mask, it only sends one the caller already has —
           mask authoring is a Muybridge-side card, out of scope here) ·
           output_container_and_codec? (mp4_h265|mp4_h264|webm_vp9|gif|mov_h264|
           mov_h265|mov_proresks|mkv_h264|mkv_h265|mkv_vp9|mkv_mpeg4, default
           mp4_h264) · auto_trim? (default true) · preserve_audio? (default true).
   Output: { video: { url, content_type, file_name, file_size } }  ← CDN URL.

   PRICING (fal model page, checked 2026-11-07): $0.14 per SECOND of input
   clip — same rate/rounding convention as fal-bria-video-matte.ts (no
   per-request billed-cost field in fal's response, so cost is COMPUTED from
   duration, whole seconds rounded UP). Unknown duration defaults to 5s (the
   endpoint's own max) so an estimate always exists.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written
   queue.fal.run fetches; mirrors fal-bria-video-matte.ts's convention.
   wireVerified: FALSE — Axon proves it with one real ≤$0.40 run (caps a test
   clip at ~2.85s at $0.14/s), then flips it.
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

const ENDPOINT = 'bria/video/erase/mask';

/** $0.14 / second of input clip (fal model page, checked 2026-11-07) — same rate as
 *  fal-bria-video-matte.ts; quote = bill, fed by ONE helper to both costEstimator and
 *  responseTransformer. */
const USD_PER_SECOND = 0.14;
const MAX_CLIP_SEC = 5; // the endpoint's own stated cap (both video_url and mask_video_url)

const CODECS = ['mp4_h265', 'mp4_h264', 'webm_vp9', 'gif', 'mov_h264', 'mov_h265', 'mov_proresks', 'mkv_h264', 'mkv_h265', 'mkv_vp9', 'mkv_mpeg4'] as const;

/** GRID-OUT (2026-11-07): the endpoint's own `output_container_and_codec` enum, verbatim. */
const OUTPUT_FORMAT_WORDS = ['mp4 (H.265)', 'mp4 (H.264, default)', 'webm (VP9)', 'gif', 'mov (H.264)', 'mov (H.265)', 'mov (ProRes)', 'mkv (H.264)', 'mkv (H.265)', 'mkv (VP9)', 'mkv (MPEG-4)'];

/** `OUTPUT_FORMAT_WORDS` → the maker's own `output_container_and_codec` wire enum, zipped by
 *  position — the Output card writes the LABEL into providerOptions.outputFormat; this is
 *  the ONLY place that knows the label ↔ wire mapping (t_acc6dcdc). */
const FORMAT_LABEL_TO_CODEC: Record<string, typeof CODECS[number]> = {
    'mp4 (H.265)': 'mp4_h265',
    'mp4 (H.264, default)': 'mp4_h264',
    'webm (VP9)': 'webm_vp9',
    gif: 'gif',
    'mov (H.264)': 'mov_h264',
    'mov (H.265)': 'mov_h265',
    'mov (ProRes)': 'mov_proresks',
    'mkv (H.264)': 'mkv_h264',
    'mkv (H.265)': 'mkv_h265',
    'mkv (VP9)': 'mkv_vp9',
    'mkv (MPEG-4)': 'mkv_mpeg4',
};

function mapCleanPlateError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'Bria Video Eraser');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too large for Bria Video Eraser (max 5s). Try a shorter clip.', retryable: false };
    if (status === 422 && (b.includes('mask_video_url') || b.includes('mask'))) return { category: 'invalid_request', userMessage: 'Bria Video Eraser needs a mask clip marking what to erase.', retryable: false };
    return { category: 'unknown', userMessage: `Bria Video Eraser error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

/** Duration estimate for pricing: req.duration, else providerOptions.durationSec, else the
 *  endpoint's own 5s cap. Whole seconds, rounded UP (same rounding rule as video-matte). */
function durationSecFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : MAX_CLIP_SEC);
    return Math.max(1, Math.min(MAX_CLIP_SEC, Math.ceil(secs)));
}

function cleanPlateCostFor(seconds: number): number {
    return +(seconds * USD_PER_SECOND).toFixed(4);
}

export const falBriaCleanPlateManifest: ProviderManifest = {
    id: 'fal-bria-clean-plate',
    name: 'Bria Video Eraser',
    organization: 'fal.ai',
    falEndpoints: ['bria/video/erase/mask'],
    description: 'Mask-based object/person removal from a clip, temporally consistent — Bria, via fal.ai. $0.14/s.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['clean-plate'],
    priority: 1,

    resolutions: [],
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
            id: 'bria-video-eraser',
            name: 'Bria Eraser (video)',
            sourceUrl: 'https://docs.bria.ai/video-editing/editing/erase-object.md',
            checkedAt: '2026-11-24',
            technicalName: 'Bria Video Eraser (mask) (via fal.ai)',
            costPerUnit: USD_PER_SECOND,
            unit: 'per-second',
            capabilities: ['clean-plate'],
            supportedFeatures: ['clean-plate', 'mask-based-erase'],
            // GRID-OUT (2026-11-07): `output_container_and_codec` enum, verbatim from fal's llms.txt.
            outputOptions: {
                manifestId: 'fal-bria-clean-plate',
                modelId: 'bria-video-eraser',
                formats: OUTPUT_FORMAT_WORDS,
                sourceUrl: 'https://fal.ai/models/bria/video/erase/mask/llms.txt',
                checkedAt: '2026-11-07',
            },
            supportedSizes: [], // input <5s each side — enforced on submit, not a picked size
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            maskVideoUrl?: string;
            outputFormat?: string;
            outputContainerAndCodec?: typeof CODECS[number];
            autoTrim?: boolean;
            preserveAudio?: boolean;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('Bria Video Eraser needs the clip to clean (no source video was sent).');
        if (!opts.maskVideoUrl) throw new Error('Bria Video Eraser needs a mask clip marking what to erase (providerOptions.maskVideoUrl) — mask authoring is a separate Muybridge-side card.');

        // Output pick (TOOLS-B8/t_acc6dcdc): the card writes the maker's OWN format word
        // into providerOptions.outputFormat; map it to output_container_and_codec via the
        // label table above. A raw wire value in the legacy outputContainerAndCodec key
        // still works (back-compat); anything else keeps today's default (mp4_h264).
        const codec = (opts.outputFormat && FORMAT_LABEL_TO_CODEC[opts.outputFormat])
            || (opts.outputContainerAndCodec && CODECS.includes(opts.outputContainerAndCodec) ? opts.outputContainerAndCodec : undefined)
            || 'mp4_h264';

        const body: Record<string, unknown> = {
            video_url: videoUrl,
            mask_video_url: opts.maskVideoUrl,
            output_container_and_codec: codec,
            auto_trim: opts.autoTrim !== false,
            preserve_audio: opts.preserveAudio !== false,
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
        if (!url) throw new Error('Bria Video Eraser returned no video URL.');
        return {
            provider: 'fal-bria-clean-plate',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: cleanPlateCostFor(durationSecFor(req)),
            metadata: { model: 'bria-video-eraser', responseMode: 'async-queue', contentType: data.video?.content_type },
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
            if (typeof reqBody.mask_video_url === 'string' && reqBody.mask_video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.mask_video_url = await hostMedia(reqBody.mask_video_url);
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
                console.warn(`[fal-bria-clean-plate] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`Bria Video Eraser failed: ${data.errorDetail || 'Unknown'}`);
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
        const seconds = durationSecFor(req);
        const cost = cleanPlateCostFor(seconds);
        return { min: cost, max: cost, unit: `${seconds}s @ $${USD_PER_SECOND}/s` };
    },

    errorMapper: mapCleanPlateError,
};

export default falBriaCleanPlateManifest;
