/* ═══════════════════════════════════════════════════════════════
   fal-bria-video-upscale.ts — Bria Video Upscaling (increase-resolution)
   (Studio Bridge manifest, TOOLS-C4, 2026-11-08.)

   OWNER EXCEPTION (2026-11-08, headdev, this card): ship fal finishing
   engines NOW, status 'not tested' but USABLE with the caller's own fal
   key — not greyed for being "unproven". This overrides house rule 9a
   ("studied first") for finishing tools ONLY. Recorded in TOOLS-GRID.md
   and as a dated note in MAP.md.

   Provider:  fal.ai · Bria "Video Upscaling"
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'upscale-video' (job 'upscale-video') — clip in → clip out,
               2x or 4x resolution, strong temporal consistency, up to 8K.
               Grid door id `fal-bria-video-upscale`.

   Endpoint (fal model + API docs page, checked 2026-11-08):
     https://fal.ai/models/bria/video/increase-resolution
     https://fal.ai/models/bria/video/increase-resolution/api
     - fal-run / queue id: `bria/video/increase-resolution` (category video-to-video)
   Input:  video_url (required, <7680×4320, <30s) · desired_increase?
           ('2'|'4', default '2') · output_container_and_codec? (mp4_h265|
           mp4_h264|webm_vp9|mov_h265|mov_proresks|mkv_h265|mkv_h264|
           mkv_vp9|gif, default webm_vp9) · preserve_audio? (default true).
   Output: { video: { url, content_type, file_name, file_size } } ← CDN URL.

   PRICING (fal model page, checked 2026-11-08): $0.14 per SECOND of input
   clip — same rate/rounding convention as fal-bria-clean-plate.ts (no
   per-request billed-cost field in fal's response, so cost is COMPUTED
   from duration, whole seconds rounded UP). Unknown duration defaults to
   the endpoint's own 30s cap... but that's a $4.20 ceiling for an
   UNKNOWN-duration estimate, far above every other finishing door's
   default; to stay honest without over-quoting, an unknown duration here
   defaults to 5s (matching every other fal finishing door's convention)
   and the cost estimator notes the real cap is 30s.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — mirrors
   fal-bria-clean-plate.ts's convention exactly.
   wireVerified: FALSE — Axon proves it with one real ≤$0.70 run (caps a
   test clip at ~5s at $0.14/s), then flips it. Per the owner exception
   above, 'not tested' does NOT grey this door — it is usable today.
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

const ENDPOINT = 'bria/video/increase-resolution';

/** $0.14 / second of input clip (fal model page, checked 2026-11-08) — same rate as
 *  fal-bria-clean-plate.ts; quote = bill, fed by ONE helper to both costEstimator and
 *  responseTransformer. */
const USD_PER_SECOND = 0.14;
const MAX_CLIP_SEC = 30; // the endpoint's own stated cap
const DEFAULT_ESTIMATE_SEC = 5; // unknown-duration default — matches every other fal finishing door

const CODECS = ['mp4_h265', 'mp4_h264', 'webm_vp9', 'mov_h265', 'mov_proresks', 'mkv_h265', 'mkv_h264', 'mkv_vp9', 'gif'] as const;

/** GRID-OUT (2026-11-08): the endpoint's own `output_container_and_codec` enum, verbatim. */
const OUTPUT_FORMAT_WORDS = ['mp4 (H.265)', 'mp4 (H.264)', 'webm (VP9, default)', 'mov (H.265)', 'mov (ProRes)', 'mkv (H.265)', 'mkv (H.264)', 'mkv (VP9)', 'gif'];

/** `OUTPUT_FORMAT_WORDS` → the maker's own `output_container_and_codec` wire enum, zipped by
 *  position — the Output card writes the LABEL into providerOptions.outputFormat; this is
 *  the ONLY place that knows the label ↔ wire mapping (t_acc6dcdc). */
const FORMAT_LABEL_TO_CODEC: Record<string, typeof CODECS[number]> = {
    'mp4 (H.265)': 'mp4_h265',
    'mp4 (H.264)': 'mp4_h264',
    'webm (VP9, default)': 'webm_vp9',
    'mov (H.265)': 'mov_h265',
    'mov (ProRes)': 'mov_proresks',
    'mkv (H.265)': 'mkv_h265',
    'mkv (H.264)': 'mkv_h264',
    'mkv (VP9)': 'mkv_vp9',
    gif: 'gif',
};

const DESIRED_INCREASE = ['2', '4'] as const;

/** UPRES LADDER (2026-12-08): the card's pixels (providerOptions width/height) → `desired_increase` ("Options: 2x, 4x"):
 *  the smaller one that reaches the asked size, the clip's shape kept. Not exactly the asked pixels → plain words
 *  (sizeNote, before the click); past 8K ("enhancing videos up to 8K resolution") → a refusal, never a smaller send.
 *  An explicit `desiredIncrease` wins; no size asked → the maker default '2'. */
export function briaIncreasePlan(o: Record<string, unknown>): { increase: typeof DESIRED_INCREASE[number]; note?: string; refuse?: string } {
    if (DESIRED_INCREASE.includes(o.desiredIncrease as never)) return { increase: o.desiredIncrease as typeof DESIRED_INCREASE[number] };
    const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);
    const [tw, th, sw, sh] = [n(o.width), n(o.height), n(o.sourceWidth), n(o.sourceHeight)];
    if (!tw || !th) return { increase: '2' };
    if (!sw || !sh) return { increase: '2', note: `Bria Video Upscaling scales the clip by 2× or 4× and this clip's size couldn't be read, so it makes 2× — maybe not ${tw} × ${th}.` };
    const increase = Math.min(tw / sw, th / sh) > 2 ? '4' : '2';
    const [mw, mh] = [sw * Number(increase), sh * Number(increase)];
    if (Math.min(mw, mh) > 4320) return { increase, refuse: `Bria Video Upscaling makes up to 8K — ${increase}× this ${sw} × ${sh} clip would be ${mw} × ${mh}. Pick a smaller size or another engine.` };
    if (mw === tw && mh === th) return { increase };
    return { increase, note: `Bria Video Upscaling makes ${mw} × ${mh} (${increase}×), not ${tw} × ${th} — it scales by 2× or 4× only.` };
}

function mapBriaUpscaleError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'Bria Video Upscaling');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too large for Bria Video Upscaling (max 7680×4320, 30s). Try a shorter/smaller clip.', retryable: false };
    return { category: 'unknown', userMessage: `Bria Video Upscaling error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

/** Duration estimate for pricing: req.duration, else providerOptions.durationSec, else the
 *  conservative 5s default (NOT the endpoint's 30s cap — see file header). Whole seconds,
 *  rounded UP. */
function durationSecFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : DEFAULT_ESTIMATE_SEC);
    return Math.max(1, Math.min(MAX_CLIP_SEC, Math.ceil(secs)));
}

function briaUpscaleCostFor(seconds: number): number {
    return +(seconds * USD_PER_SECOND).toFixed(4);
}

export const falBriaVideoUpscaleManifest: ProviderManifest = {
    id: 'fal-bria-video-upscale',
    name: 'Bria Video Upscaling',
    organization: 'fal.ai',
    falEndpoints: ['bria/video/increase-resolution'],
    description: 'Professional-grade clip upscaler (2x/4x, up to 8K) with strong temporal consistency — Bria, via fal.ai. $0.14/s.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['video-to-video'],
    priority: 4,

    resolutions: [],
    wireVerified: false, // Axon proves it with one real ≤$0.70 run (TOOLS-C4) — owner exception: usable today regardless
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
            id: 'bria-video-upscale',
            name: 'Bria Increase Resolution (video)',
            sourceUrl: 'https://docs.bria.ai/video-editing/editing/increase-resolution.md',
            checkedAt: '2026-11-24',
            technicalName: 'Bria Video Upscaling (increase-resolution) (via fal.ai)',
            costPerUnit: USD_PER_SECOND,
            unit: 'per-second',
            // TOOLS-C4 (2026-11-08): grid job 'upscale-video' — set on the MODEL (TOOLS-G2a
            // ability-tag rule), never the manifest's top-level capabilities: ['video-to-video'].
            capabilities: ['upscale-video'],
            supportedFeatures: ['video-upscale', '2x', '4x', '8k', 'temporal-consistency'],
            // GRID-OUT (2026-11-08): `output_container_and_codec` enum, verbatim from fal's API docs.
            outputOptions: {
                manifestId: 'fal-bria-video-upscale',
                modelId: 'bria-video-upscale',
                formats: OUTPUT_FORMAT_WORDS,
                sourceUrl: 'https://fal.ai/models/bria/video/increase-resolution/llms.txt',
                checkedAt: '2026-11-08',
            },
            supportedSizes: [], // output follows desired_increase × source, not a picked size
            // UPRES LADDER (2026-12-08): fal page — "enhancing videos up to 8K resolution"; Bria's doc title
            // "Increase Resolution - up to 8K" (docs/model-names.md row). 8K = 7680 × 4320.
            upscaleMaxShortEdge: 4320,
            upscaleRule: { kind: 'factors', field: 'desired_increase', factors: [2, 4] }, // "Options: 2x, 4x"
            sizeNote: (o) => { const p = briaIncreasePlan(o); return p.refuse ?? p.note ?? null; },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            desiredIncrease?: typeof DESIRED_INCREASE[number];
            outputFormat?: string;
            outputContainerAndCodec?: typeof CODECS[number];
            preserveAudio?: boolean;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('Bria Video Upscaling needs the clip to upscale (no source video was sent).');

        const codec = (opts.outputFormat && FORMAT_LABEL_TO_CODEC[opts.outputFormat])
            || (opts.outputContainerAndCodec && CODECS.includes(opts.outputContainerAndCodec) ? opts.outputContainerAndCodec : undefined)
            || 'webm_vp9';

        const plan = briaIncreasePlan(opts as Record<string, unknown>);
        if (plan.refuse) throw new Error(plan.refuse);
        const desiredIncrease = plan.increase;

        const body: Record<string, unknown> = {
            video_url: videoUrl,
            desired_increase: desiredIncrease,
            output_container_and_codec: codec,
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
        if (!url) throw new Error('Bria Video Upscaling returned no video URL.');
        return {
            provider: 'fal-bria-video-upscale',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: briaUpscaleCostFor(durationSecFor(req)),
            metadata: { model: 'bria-video-upscale', responseMode: 'async-queue', contentType: data.video?.content_type },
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
                console.warn(`[fal-bria-video-upscale] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`Bria Video Upscaling failed: ${data.errorDetail || 'Unknown'}`);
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
        const cost = briaUpscaleCostFor(seconds);
        return { min: cost, max: cost, unit: `${seconds}s @ $${USD_PER_SECOND}/s (cap 30s)` };
    },

    errorMapper: mapBriaUpscaleError,
};

export default falBriaVideoUpscaleManifest;
