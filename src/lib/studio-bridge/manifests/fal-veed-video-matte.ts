/* ═══════════════════════════════════════════════════════════════
   fal-veed-video-matte.ts — VEED Video Background Removal (Studio Bridge manifest).

   Provider:  fal.ai · VEED "Video Background Removal"
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'video-matte' (job 'video-matte', TOOLS-C1) — clip in, clip out,
               background removed. Grid door id `fal-veed-video-matte`.

   Endpoint (read from fal's own llms.txt, 2026-11-07):
     https://fal.ai/models/veed/video-background-removal/llms.txt
     - fal-run / queue id: `veed/video-background-removal` (category video-to-video)
   Input:  video_url (required) · output_codec? ('vp9'|'h264', default 'vp9' — vp9 is a
           SINGLE alpha-channel file; h264 returns TWO files, rgb + alpha, which this
           manifest does not split yet — WE pin 'vp9' so the output is always one file;
           only an explicit providerOptions.outputCodec:'h264' would ask for the split,
           and the responseTransformer refuses loudly rather than silently dropping a file)
           · refine_foreground_edges? (default true) · subject_is_person? (default true).
   Output: { video: [{ content_type, url }] }  ← array of File, CDN URL, no base64.

   PRICING (fal model page, verified 2026-11-07): $0.0225 per 30 frames with Refine Edges ON,
   $0.015 per 30 frames with Refine OFF. Cost is computed from frames = fps × duration (same
   convention as fal-seedvr.ts's frameCount), since fal reports no per-request billed-cost
   field. Unknown fps/duration default to 24fps / 5s (documented) — the real AD proof run must
   pass the real clip's fps/duration through providerOptions for an exact quote.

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

const ENDPOINT = 'veed/video-background-removal';

/** $0.0225 / 30 frames with refine ON, $0.015 / 30 frames with refine OFF (fal model page,
 *  verified 2026-11-07). Expressed per-frame so it composes with any fps/duration. */
const USD_PER_FRAME_REFINE_ON = 0.0225 / 30;
const USD_PER_FRAME_REFINE_OFF = 0.015 / 30;

function mapVeedMatteError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'VEED Video Background Removal');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too large for VEED Video Background Removal. Try a shorter/smaller clip.', retryable: false };
    return { category: 'unknown', userMessage: `VEED Video Background Removal error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

/** Frame count estimate for pricing: fps × duration, each from req/providerOptions, else
 *  24fps / 5s (documented default — the real proof run must pass the real clip's numbers). */
function frameCountFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { fps?: number; durationSec?: number };
    const fps = typeof vid.fps === 'number' ? vid.fps : (typeof opts.fps === 'number' ? opts.fps : 24);
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : 5);
    return Math.max(1, Math.round(fps * secs));
}

function veedMatteCostFor(frames: number, refineOn: boolean): number {
    return +(frames * (refineOn ? USD_PER_FRAME_REFINE_ON : USD_PER_FRAME_REFINE_OFF)).toFixed(4);
}

export const falVeedVideoMatteManifest: ProviderManifest = {
    id: 'fal-veed-video-matte',
    name: 'VEED Video Background Removal',
    organization: 'fal.ai',
    falEndpoints: ['veed/video-background-removal'],
    description: 'Remove background from any video with people and objects — no green screen needed (VEED, via fal.ai). $0.0225/30f (refine on).',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['video-matte'],
    priority: 2, // behind Bria (cheaper); explicit pick for VEED's edge quality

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
            id: 'veed-video-matte',
            name: 'VEED Video Background Removal',
            sourceUrl: 'https://www.veed.io/tools/background-remover-api',
            checkedAt: '2026-11-24',
            technicalName: 'VEED Video Background Removal (via fal.ai)',
            costPerUnit: USD_PER_FRAME_REFINE_ON,
            unit: 'per-generation', // priced per-frame internally; no single per-clip/per-second unit fits the enum
            supportedFeatures: ['video-matte', 'alpha-output', 'refine-edges'],
            supportedSizes: [],
            // GRID-OUT (2026-11-07): `output_codec` enum, verbatim from fal's llms.txt. h264
            // returns TWO files (rgb+alpha) — this manifest pins vp9 (see header) so only
            // vp9's single alpha file is listed as what the app actually sends/returns today.
            outputOptions: {
                manifestId: 'fal-veed-video-matte',
                modelId: 'veed-video-matte',
                formats: ['vp9 (single alpha file, default)'],
                sourceUrl: 'https://fal.ai/models/veed/video-background-removal/llms.txt',
                checkedAt: '2026-11-07',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            outputFormat?: string;
            outputCodec?: 'vp9' | 'h264';
            refineForegroundEdges?: boolean;
            subjectIsPerson?: boolean;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('VEED Video Background Removal needs the clip to matte (no source video was sent).');
        // Output pick (TOOLS-B8/t_acc6dcdc): the ONLY format this manifest offers is the
        // single-alpha-file vp9 word (see header: h264 is a two-file split, not wired).
        // A pick of that word, the legacy outputCodec:'vp9', or no pick at all all land on
        // the same wire value — only an explicit, unsupported outputCodec:'h264' errors.
        if (opts.outputCodec === 'h264') {
            // h264 mode returns TWO files (rgb + alpha) — this manifest only files ONE media
            // key per job; never silently keep just one of the pair.
            throw new Error('VEED Video Background Removal: h264 (two-file rgb+alpha) output is not wired yet — use the default (vp9, single alpha file).');
        }
        if (opts.outputFormat && opts.outputFormat !== 'vp9 (single alpha file, default)') {
            throw new Error(`VEED Video Background Removal only offers "vp9 (single alpha file, default)" — "${opts.outputFormat}" is not available.`);
        }

        const body: Record<string, unknown> = {
            video_url: videoUrl,
            output_codec: 'vp9',
            refine_foreground_edges: opts.refineForegroundEdges !== false,
            subject_is_person: opts.subjectIsPerson !== false,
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
        const data = raw as { video?: Array<{ url?: string; content_type?: string }> };
        const first = data?.video?.[0];
        const url = first?.url;
        if (!url) throw new Error('VEED Video Background Removal returned no video URL.');
        const opts = (req.providerOptions ?? {}) as { refineForegroundEdges?: boolean };
        const refineOn = opts.refineForegroundEdges !== false;
        return {
            provider: 'fal-veed-video-matte',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: veedMatteCostFor(frameCountFor(req), refineOn),
            metadata: { model: 'veed-video-matte', responseMode: 'async-queue', contentType: first?.content_type },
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
                console.warn(`[fal-veed-video-matte] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`VEED Video Background Removal failed: ${data.errorDetail || 'Unknown'}`);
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
        const opts = (req.providerOptions ?? {}) as { refineForegroundEdges?: boolean };
        const refineOn = opts.refineForegroundEdges !== false;
        const frames = frameCountFor(req);
        const cost = veedMatteCostFor(frames, refineOn);
        return { min: cost, max: cost, unit: `${frames} frames @ $${refineOn ? USD_PER_FRAME_REFINE_ON.toFixed(5) : USD_PER_FRAME_REFINE_OFF.toFixed(5)}/frame` };
    },

    errorMapper: mapVeedMatteError,
};

export default falVeedVideoMatteManifest;
