/* ═══════════════════════════════════════════════════════════════
   fal-ltx-alpha-gen.ts — LTX Alpha Gen on fal.ai (Studio Bridge manifest). COPIED from
   fal-bria-video-matte.ts (same clip-in/clip-out shape, same fal-queue door) — only the
   endpoint, body, output and price differ (house rule #1, owner 2026-11-27).

   Provider:  fal.ai · Lightricks "LTX 2.5 Alpha Gen"
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'video-matte' (job 'video-matte'). Grid door id `fal-ltx-alpha-gen`.

   Endpoint (read from fal's own llms.txt, 2026-11-27):
     https://fal.ai/models/lightricks/ltx-2.5/alpha-gen/llms.txt
     - queue id: `lightricks/ltx-2.5/alpha-gen` (category video-to-video)
   Input:  video_url (required; ≤200 MB, ≤3072 frames, long side ≤3840, short side ≤2160, ≤32:9)
           · enable_safety_checker? (default true). No prompt, no mask, no green screen.
   Output: { matte_video: File (grayscale alpha matte, MP4), cutout_video: File (ProRes 4444 MOV,
           straight alpha) } — both frame-matched to the input, no audio.
           cutout = the result (it carries the alpha; matte-to-timeline makes the playable WebM
           copy) · matte = kept beside it as `<key>:matte` (finishing-tool.ts, metadata.matteUrl).

   PRICING (fal llms.txt "Pricing", verbatim, 2026-11-27): "Billing is calculated per second of
   input video, based on its resolution: $0.10 at 1080p, $0.25 at 1440p, and $1.00 at 2160p" —
   tier = the input's SHORTER side (LTX's own pricing page: below 1080 is billed at the 1080p
   tier; https://docs.ltx.io/pricing — same three numbers on the LTX direct door). Whole
   seconds rounded UP (the app's per-second convention, video-pricing.ts — neither page states
   a rounding rule). Unknown size = the 1080p tier, unknown length = 5 s (an estimate).
   wireVerified: FALSE until one real run.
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

const ENDPOINT = 'lightricks/ltx-2.5/alpha-gen';

/** The maker's per-second rate by the input's shorter side (fal llms.txt + docs.ltx.io/pricing, 2026-11-27). */
export function alphaGenUsdPerSecond(width?: number, height?: number): number {
    const short = width && height ? Math.min(width, height) : 1080;
    return short <= 1080 ? 0.10 : short <= 1440 ? 0.25 : 1.00;
}

/** Seconds + rate + cost of one Alpha Gen run — the ONE price both doors (fal, LTX direct) quote AND bill. */
export function alphaGenPrice(req: GenerationRequest): { seconds: number; rate: number; cost: number } {
    const vid = req as VideoGenerationRequest;
    const o = (req.providerOptions ?? {}) as { durationSec?: number; sourceWidth?: number; sourceHeight?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof o.durationSec === 'number' ? o.durationSec : 5);
    const seconds = Math.max(1, Math.ceil(secs));
    const rate = alphaGenUsdPerSecond(o.sourceWidth, o.sourceHeight);
    return { seconds, rate, cost: +(seconds * rate).toFixed(4) };
}

export function alphaGenEstimate(req: GenerationRequest): CostEstimate {
    const { seconds, rate, cost } = alphaGenPrice(req);
    return { min: cost, max: cost, unit: `${seconds}s @ $${rate.toFixed(2)}/s` };
}

function mapAlphaGenError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'LTX Alpha Gen');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too large for LTX Alpha Gen (max 200 MB, 3072 frames, 3840×2160). Try a shorter/smaller clip.', retryable: false };
    return { category: 'unknown', userMessage: `LTX Alpha Gen error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

/** fal: { cutout_video:{url}, matte_video:{url} } · LTX direct: { cutout_video_url, matte_video_url }. */
export function alphaGenResult(provider: string, raw: unknown, req: GenerationRequest): GenerationResult {
    const d = raw as { cutout_video?: { url?: string }; matte_video?: { url?: string }; cutout_video_url?: string; matte_video_url?: string };
    const cutout = d?.cutout_video?.url ?? d?.cutout_video_url;
    const matte = d?.matte_video?.url ?? d?.matte_video_url;
    if (!cutout || !matte) throw new Error(`LTX Alpha Gen returned ${cutout ? 'no matte video' : 'no cut-out video'} — both files are needed.`);
    return {
        provider,
        capability: req.capability,
        outputUrl: cutout,
        cdnUrl: cutout,
        cost: alphaGenPrice(req).cost,
        metadata: { model: 'ltx-alpha-gen', responseMode: 'async-queue', contentType: 'video/quicktime', matteUrl: matte },
    };
}

export const falLtxAlphaGenManifest: ProviderManifest = {
    id: 'fal-ltx-alpha-gen',
    name: 'LTX Alpha Gen',
    organization: 'fal.ai',
    falEndpoints: ['lightricks/ltx-2.5/alpha-gen'],
    description: 'LTX Alpha Gen (Lightricks) via fal.ai — any clip in, a ProRes 4444 cut-out with alpha + a grayscale matte out. No green screen. $0.10/s at 1080p.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['video-matte'],
    priority: 0, // owner 2026-11-27: the Matte card's first choice

    resolutions: [],
    wireVerified: false,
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
            id: 'ltx-alpha-gen',
            name: 'LTX Alpha Gen',
            sourceUrl: 'https://fal.ai/models/lightricks/ltx-2.5/alpha-gen/llms.txt',
            checkedAt: '2026-11-27',
            technicalName: 'LTX 2.5 Alpha Gen (via fal.ai)',
            costPerUnit: 0.10, // 1080p tier; 1440p $0.25, 2160p $1.00 (costEstimator)
            unit: 'per-second',
            supportedFeatures: ['video-matte', 'alpha-output'],
            supportedSizes: [],
            // No outputOptions: the maker offers no format choice (always ProRes 4444 cut-out + MP4 matte).
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('LTX Alpha Gen needs the clip to matte (no source video was sent).');
        const body: Record<string, unknown> = { video_url: videoUrl, _endpoint: ENDPOINT };
        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest) => alphaGenResult('fal-ltx-alpha-gen', raw, req),

    responseType: 'json',

    // Copied from fal-bria-video-matte.ts verbatim (the fal queue door).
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
                console.warn(`[fal-ltx-alpha-gen] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`LTX Alpha Gen failed: ${data.errorDetail || 'Unknown'}`);
            if (data.status === 'COMPLETED') return { done: true, result: await queue.result(requestId) };
            return { done: false };
        },
        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    },

    costEstimator: alphaGenEstimate,
    errorMapper: mapAlphaGenError,
};

export default falLtxAlphaGenManifest;
