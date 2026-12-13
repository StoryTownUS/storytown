/* ═══════════════════════════════════════════════════════════════
   fal-bria-video-matte.ts — Bria Video Background Removal (Studio Bridge manifest).

   Provider:  fal.ai · Bria "Video Background Removal"
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'video-matte' (job 'video-matte', TOOLS-C1) — clip in, clip out,
               background removed. Grid door id `fal-bria-video-matte`.

   Endpoint (read from fal's own llms.txt, 2026-11-07):
     https://fal.ai/models/bria/video/background-removal/llms.txt
     - fal-run / queue id: `bria/video/background-removal` (category video-to-video)
   Input:  video_url (required, <4000x4000, <30s) · output_container_and_codec?
           (mp4_h265|mp4_h264|webm_vp9|mov_h265|mov_proresks|mkv_h265|mkv_h264|mkv_vp9|gif,
           default webm_vp9 — vp9/mov carry alpha) · preserve_audio? (default true) ·
           background_color? (Transparent|Black|White|Gray|Red|Green|Blue|Yellow|Cyan|
           Magenta|Orange, maker default "Black" — WE default to "Transparent" since the
           app's job here IS a matte, never silently bake in a flat background).
   Output: { video: { url, content_type, file_name, file_size } }  ← CDN URL, no base64.

   PRICING (fal model page, RE-VERIFIED 2026-11-07 review fix — the prior $0.0042/s figure was
   a 33x under-quote, confirmed against `curl https://fal.ai/models/bria/video/background-removal/llms.txt`
   "## Pricing" section): $0.14 per SECOND of input clip. There is no per-request billed-cost
   field in fal's response, so cost is COMPUTED the same way the quote/estimator read it — from
   the clip's own duration (`req.duration` / `providerOptions.durationSec`, whole seconds rounded
   UP — UNVERIFIED rounding: fal's page does not state a rounding rule explicitly, but every other
   per-second fal video rate in this app rounds up, see video-pricing.ts's rounding rule, so this
   manifest matches that convention). Unknown duration defaults to 5s (documented below) so an
   estimate always exists; the real AD proof run must pass the real clip length through
   `providerOptions.durationSec` for an exact quote. At $0.14/s, `wireVerified:false`'s "Axon
   proves it with one real ≤$0.40 run" caps any proof clip at ~2.85s (not the ~95s the old
   $0.0042/s figure would have allowed) — pick a SHORT test clip.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written queue.fal.run
   fetches (mirrors fal-seedvr.ts's convention for a clip-in/clip-out video-to-video op).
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

const ENDPOINT = 'bria/video/background-removal';

/** $0.14 / second of input clip (fal model page, RE-VERIFIED 2026-11-07 review fix —
 *  the prior 0.0042 figure was a 33x under-quote). Quote = bill: this constant feeds
 *  BOTH costEstimator and responseTransformer via briaMatteCostFor — never two numbers. */
const USD_PER_SECOND = 0.14;

const CODECS = ['mp4_h265', 'mp4_h264', 'webm_vp9', 'mov_h265', 'mov_proresks', 'mkv_h265', 'mkv_h264', 'mkv_vp9', 'gif'] as const;
const BG_COLORS = ['Transparent', 'Black', 'White', 'Gray', 'Red', 'Green', 'Blue', 'Yellow', 'Cyan', 'Magenta', 'Orange'] as const;

/** GRID-OUT's `outputOptions.formats` words (fal-bria-video-matte.ts model, verbatim) →
 *  the maker's own `output_container_and_codec` wire enum, zipped by position — the Output
 *  card writes the LABEL into providerOptions.outputFormat; this is the ONLY place that
 *  knows the label ↔ wire mapping (t_acc6dcdc). */
const FORMAT_LABEL_TO_CODEC: Record<string, typeof CODECS[number]> = {
    'mp4 (H.265)': 'mp4_h265',
    'mp4 (H.264)': 'mp4_h264',
    'webm (VP9, alpha)': 'webm_vp9',
    'mov (H.265, alpha)': 'mov_h265',
    'mov (ProRes, alpha)': 'mov_proresks',
    'mkv (H.265)': 'mkv_h265',
    'mkv (H.264)': 'mkv_h264',
    'mkv (VP9)': 'mkv_vp9',
    gif: 'gif',
};

function mapBriaMatteError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'Bria Video Background Removal');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too large for Bria Video BG Removal (max 4000x4000, 30s). Try a shorter/smaller clip.', retryable: false };
    return { category: 'unknown', userMessage: `Bria Video Background Removal error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

/** Duration estimate for pricing: req.duration, else providerOptions.durationSec, else 5s
 *  (documented default — the real proof run must pass the real clip length). Whole seconds,
 *  rounded UP (every other per-second fal video rate in this app rounds up — video-pricing.ts). */
function durationSecFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : 5);
    return Math.max(1, Math.ceil(secs));
}

function briaMatteCostFor(seconds: number): number {
    return +(seconds * USD_PER_SECOND).toFixed(4);
}

export const falBriaVideoMatteManifest: ProviderManifest = {
    id: 'fal-bria-video-matte',
    name: 'Bria Video Background Removal',
    organization: 'fal.ai',
    falEndpoints: ['bria/video/background-removal'],
    description: 'Clean background removal for video (no green screen needed) — Bria, via fal.ai. $0.14/s.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['video-matte'],
    priority: 1, // cheaper of the two video-matte doors

    resolutions: [],
    wireVerified: false, // Axon proves it with one real ≤$0.40 run (TOOLS-C1)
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
            id: 'bria-video-matte',
            name: 'Bria Remove Background (video)',
            sourceUrl: 'https://docs.bria.ai/video-editing/editing/remove-background.md',
            checkedAt: '2026-11-24',
            technicalName: 'Bria Video Background Removal (via fal.ai)',
            costPerUnit: USD_PER_SECOND,
            unit: 'per-second',
            supportedFeatures: ['video-matte', 'alpha-output', 'audio-passthrough'],
            supportedSizes: [], // input ≤4000x4000, ≤30s — enforced on submit, not a picked size
            // GRID-OUT (2026-11-07): `output_container_and_codec` enum, verbatim from fal's llms.txt
            // (vp9/mov carry alpha; the rest are plain video with the matte baked onto background_color).
            outputOptions: {
                manifestId: 'fal-bria-video-matte',
                modelId: 'bria-video-matte',
                formats: ['mp4 (H.265)', 'mp4 (H.264)', 'webm (VP9, alpha)', 'mov (H.265, alpha)', 'mov (ProRes, alpha)', 'mkv (H.265)', 'mkv (H.264)', 'mkv (VP9)', 'gif'],
                sourceUrl: 'https://fal.ai/models/bria/video/background-removal/llms.txt',
                checkedAt: '2026-11-07',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            outputFormat?: string;
            outputContainerAndCodec?: typeof CODECS[number];
            preserveAudio?: boolean;
            backgroundColor?: typeof BG_COLORS[number];
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('Bria Video Background Removal needs the clip to matte (no source video was sent).');

        // Output pick (TOOLS-B8/t_acc6dcdc): the card writes the maker's OWN format word
        // into providerOptions.outputFormat; map it to output_container_and_codec via the
        // label table above. A raw wire value in the legacy outputContainerAndCodec key
        // still works (back-compat); anything else keeps today's default (webm_vp9).
        const codec = (opts.outputFormat && FORMAT_LABEL_TO_CODEC[opts.outputFormat])
            || (opts.outputContainerAndCodec && CODECS.includes(opts.outputContainerAndCodec) ? opts.outputContainerAndCodec : undefined)
            || 'webm_vp9';

        const body: Record<string, unknown> = {
            video_url: videoUrl,
            output_container_and_codec: codec,
            preserve_audio: opts.preserveAudio !== false,
            background_color: opts.backgroundColor && BG_COLORS.includes(opts.backgroundColor) ? opts.backgroundColor : 'Transparent',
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
        if (!url) throw new Error('Bria Video Background Removal returned no video URL.');
        return {
            provider: 'fal-bria-video-matte',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: briaMatteCostFor(durationSecFor(req)),
            metadata: { model: 'bria-video-matte', responseMode: 'async-queue', contentType: data.video?.content_type },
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
                console.warn(`[fal-bria-video-matte] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`Bria Video Background Removal failed: ${data.errorDetail || 'Unknown'}`);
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
        const cost = briaMatteCostFor(seconds);
        return { min: cost, max: cost, unit: `${seconds}s @ $${USD_PER_SECOND}/s` };
    },

    errorMapper: mapBriaMatteError,
};

export default falBriaVideoMatteManifest;
