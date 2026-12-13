/* ═══════════════════════════════════════════════════════════════
   fal-bria-erase-keypoints.ts — Bria Video Eraser (keypoints variant),
   click-point-driven object removal (Studio Bridge manifest, TOOLS-C5,
   2026-11-08).

   Provider:  fal.ai · Bria "Video Eraser" (keypoints variant)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'clean-plate' (job 'clean-plate') — clip in + a list of
               positive/negative [x,y] keypoints marking what to erase/keep
               → clip out with it removed, temporally consistent. No mask
               clip and no text prompt — minimal click-point input. Bria's
               own confirmed `EraseByKeyPointsInputModel` endpoint
               (TOOLS-GRID.md's "next step", confirmed real 2026-11-08).
               Grid door id `fal-bria-erase-keypoints`. 3rd `clean-plate`
               engine (mask, prompt, this).

   Endpoint (fal's own llms.txt, checked 2026-11-08):
     https://fal.ai/models/bria/video/erase/keypoints/llms.txt
     - fal-run / queue id: `bria/video/erase/keypoints` (category video-to-video)
   Input:  video_url (required, <5s) · keypoints (required — array of
           string-encoded objects, maker's OWN literal format:
           "{'x': 765, 'y': 344, 'type': 'positive'}", positive=erase this,
           negative=keep this) · output_container_and_codec? (same 11-way
           enum as the other 2 clean-plate variants, default mp4_h264) ·
           auto_trim? (default true) · preserve_audio? (default true).
   Output: { video: { url, content_type, file_name, file_size } } ← CDN URL.

   PRICING (fal model page, checked 2026-11-08): $0.14 per SECOND of input
   clip — same rate as both sibling Bria Video Eraser variants.

   `providerOptions.keypoints` is `Array<{x:number,y:number,type:'positive'|
   'negative'}>` — THIS manifest does the string-encoding (the maker's
   literal single-quoted-dict-as-string format, not real JSON) so the caller
   never has to know that quirk. Keypoint AUTHORING (clicking the canvas) is
   a separate Muybridge-side card, same as mask authoring for the mask
   variant — out of scope here.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written
   queue.fal.run fetches.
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

const ENDPOINT = 'bria/video/erase/keypoints';

/** $0.14 / second of input clip (fal model page, checked 2026-11-08) — same rate as the
 *  mask/prompt variants. */
const USD_PER_SECOND = 0.14;
const MAX_CLIP_SEC = 5; // the endpoint's own stated cap

const CODECS = ['mp4_h265', 'mp4_h264', 'webm_vp9', 'gif', 'mov_h264', 'mov_h265', 'mov_proresks', 'mkv_h264', 'mkv_h265', 'mkv_vp9', 'mkv_mpeg4'] as const;
const OUTPUT_FORMAT_WORDS = ['mp4 (H.265)', 'mp4 (H.264, default)', 'webm (VP9)', 'gif', 'mov (H.264)', 'mov (H.265)', 'mov (ProRes)', 'mkv (H.264)', 'mkv (H.265)', 'mkv (VP9)', 'mkv (MPEG-4)'];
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

type Keypoint = { x: number; y: number; type: 'positive' | 'negative' };

/** The maker's OWN wire format for a keypoint is a single-quoted-dict-as-STRING, not real
 *  JSON (verbatim from fal's llms.txt example: "{'x': 765, 'y': 344, 'type': 'positive'}") —
 *  encode it exactly that way, never JSON.stringify (double quotes would not match their
 *  documented parser). */
function encodeKeypoint(kp: Keypoint): string {
    return `{'x': ${Math.round(kp.x)}, 'y': ${Math.round(kp.y)}, 'type': '${kp.type === 'negative' ? 'negative' : 'positive'}'}`;
}

function mapEraseKeypointsError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'Bria Video Eraser (keypoints)');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too large for Bria Video Eraser (max 5s). Try a shorter clip.', retryable: false };
    if (status === 422 && b.includes('keypoint')) return { category: 'invalid_request', userMessage: 'Bria Video Eraser (keypoints) needs at least one positive keypoint marking what to erase.', retryable: false };
    return { category: 'unknown', userMessage: `Bria Video Eraser (keypoints) error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

function durationSecFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : MAX_CLIP_SEC);
    return Math.max(1, Math.min(MAX_CLIP_SEC, Math.ceil(secs)));
}

function eraseKeypointsCostFor(seconds: number): number {
    return +(seconds * USD_PER_SECOND).toFixed(4);
}

export const falBriaEraseKeypointsManifest: ProviderManifest = {
    id: 'fal-bria-erase-keypoints',
    name: 'Bria Video Eraser (keypoints)',
    organization: 'fal.ai',
    falEndpoints: ['bria/video/erase/keypoints'],
    description: 'Click-point-driven object/person removal from a clip, no mask or prompt needed — Bria, via fal.ai. $0.14/s.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['clean-plate'],
    priority: 1,

    resolutions: [],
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
            id: 'bria-video-eraser-keypoints',
            name: 'Bria Video Eraser (keypoints)',
            sourceUrl: 'https://docs.bria.ai/video-editing.md',
            checkedAt: '2026-11-24',
            technicalName: 'Bria Video Eraser (keypoints) (via fal.ai)',
            costPerUnit: USD_PER_SECOND,
            unit: 'per-second',
            capabilities: ['clean-plate'],
            supportedFeatures: ['clean-plate', 'keypoint-based-erase'],
            outputOptions: {
                manifestId: 'fal-bria-erase-keypoints',
                modelId: 'bria-video-eraser-keypoints',
                formats: OUTPUT_FORMAT_WORDS,
                sourceUrl: 'https://fal.ai/models/bria/video/erase/keypoints/llms.txt',
                checkedAt: '2026-11-08',
            },
            supportedSizes: [],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            keypoints?: Keypoint[];
            outputFormat?: string;
            outputContainerAndCodec?: typeof CODECS[number];
            autoTrim?: boolean;
            preserveAudio?: boolean;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('Bria Video Eraser (keypoints) needs the clip to clean (no source video was sent).');
        if (!Array.isArray(opts.keypoints) || opts.keypoints.length === 0) {
            throw new Error('Bria Video Eraser (keypoints) needs at least one keypoint marking what to erase (providerOptions.keypoints) — keypoint authoring is a separate Muybridge-side card.');
        }

        const codec = (opts.outputFormat && FORMAT_LABEL_TO_CODEC[opts.outputFormat])
            || (opts.outputContainerAndCodec && CODECS.includes(opts.outputContainerAndCodec) ? opts.outputContainerAndCodec : undefined)
            || 'mp4_h264';

        const body: Record<string, unknown> = {
            video_url: videoUrl,
            keypoints: opts.keypoints.map(encodeKeypoint),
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
        if (!url) throw new Error('Bria Video Eraser (keypoints) returned no video URL.');
        return {
            provider: 'fal-bria-erase-keypoints',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: eraseKeypointsCostFor(durationSecFor(req)),
            metadata: { model: 'bria-video-eraser-keypoints', responseMode: 'async-queue', contentType: data.video?.content_type },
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
                console.warn(`[fal-bria-erase-keypoints] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`Bria Video Eraser (keypoints) failed: ${data.errorDetail || 'Unknown'}`);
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
        const cost = eraseKeypointsCostFor(seconds);
        return { min: cost, max: cost, unit: `${seconds}s @ $${USD_PER_SECOND}/s` };
    },

    errorMapper: mapEraseKeypointsError,
};

export default falBriaEraseKeypointsManifest;
