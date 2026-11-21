/* ═══════════════════════════════════════════════════════════════
   fal-topaz-colorize-video.ts — Topaz "Colorize Video"
   (Studio Bridge manifest, TOOLS-C3, 2026-11-07, status: NOT TESTED).

   Provider:  fal.ai · Topaz Labs "Colorize Video"
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'colorize' (job 'colorize') — black-and-white footage in,
               color clip out, upscaled to at least 1080p. Grid door id
               `fal-topaz-colorize-video`.

   Endpoint (fal's own model page, checked 2026-11-07):
     https://fal.ai/models/topaz/colorize/video/api
     - fal-run / queue id: `topaz/colorize/video` (category video-to-video)
   Input:  video_url (required, black-and-white source) · H264_output?
           (boolean, default false → H265). Resolution and frame rate are
           kept from the source (output upscaled to at least 1080p if the
           source is smaller). Videos limited to 5 minutes.
   Output: { video: { url } } ← CDN URL.

   PRICING (fal model page, checked 2026-11-07): $0.10 per 10 seconds of
   video up to 1080p, $0.30 per 10 seconds in 4K (a 1-minute clip costs
   $0.40 at 1080p, $1.40 in 4K). Billed per 10-second block, rounded up.
   Cost is COMPUTED from the real duration/resolution sent on the wire
   (never a flat per-second guess) — see colorizeCostFor below.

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
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'topaz/colorize/video';

/** $/10s-block rates (checked 2026-11-07). */
const RATE_PER_10S = { upTo1080p: 0.10, at4k: 0.30 };

function mapColorizeError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'Topaz Colorize Video');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('5 minute')) return { category: 'invalid_request', userMessage: 'This clip is too long for Topaz Colorize Video (videos are limited to 5 minutes).', retryable: false };
    return { category: 'unknown', userMessage: `Topaz Colorize Video error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

/** Duration estimate for pricing: req.duration, else providerOptions.durationSec, else 5s
 *  (resolution/fps are kept from the source — no wire field to narrow by, same as the maker). */
function durationSecFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : 5);
    return Math.max(1, secs);
}

/** fps estimate for pricing: req.fps, else providerOptions.fps, else fal's own stated baseline
 *  (30 fps — "At 30 fps, 10 seconds costs $0.10" per fal's model page). No wire field carries fps
 *  (output keeps the source's own frame rate, see header), so this is a QUOTE-side estimate only. */
function fpsFor(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { fps?: number };
    const fps = typeof vid.fps === 'number' ? vid.fps : (typeof opts.fps === 'number' ? opts.fps : 30);
    return Math.max(1, fps);
}

function colorizeCostFor(seconds: number, outputIs4k: boolean, fps: number = 30): number {
    const rate = outputIs4k ? RATE_PER_10S.at4k : RATE_PER_10S.upTo1080p;
    const blocks = Math.ceil(seconds / 10);
    // fal bills by OUTPUT fps too ("At 30 fps, 10 seconds costs $0.10") — the $/10s-block rate
    // above is the 30fps baseline, so a higher-fps source must scale the quote up (never under-quote).
    // fps at or below 30 keeps the plain block rate.
    const fpsMultiplier = fps > 30 ? fps / 30 : 1;
    return +(blocks * rate * fpsMultiplier).toFixed(4);
}

export const falTopazColorizeVideoManifest: ProviderManifest = {
    id: 'fal-topaz-colorize-video',
    name: 'Topaz Colorize Video',
    organization: 'fal.ai',
    description: 'Colorizes black-and-white footage, upscaled to at least 1080p — Topaz Labs, via fal.ai. $0.10/10s up to 1080p, $0.30/10s at 4K. NOT TESTED.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['colorize'],
    priority: 2, // alternative to LTX-2.3 Colorization — owner picks

    resolutions: ['1080p', '4k'],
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
            id: 'topaz-colorize-video',
            name: 'Topaz Colorize Video',
            technicalName: 'topaz/colorize/video (via fal.ai)',
            costPerUnit: RATE_PER_10S.upTo1080p,
            unit: 'per-generation',
            supportedFeatures: ['colorize', 'black-and-white-only', 'upscale-to-1080p'],
            supportedSizes: [],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { h264Output?: boolean };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('Topaz Colorize Video needs the black-and-white clip (no source video was sent).');

        // No fps field on this wire — fal keeps the source's own frame rate (see header); fpsFor()
        // is a quote-side-only estimate for colorizeCostFor, never sent in this body.
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            // S3-11: H.264 unless H.265 is asked by name — fal's default H.265 doesn't play in the browser.
            ...(opts.h264Output !== false ? { H264_output: true } : {}),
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
        const data = raw as { video?: { url?: string } };
        const url = data?.video?.url;
        if (!url) throw new Error('Topaz Colorize Video returned no video URL.');
        const vid = req as VideoGenerationRequest;
        const outputIs4k = vid.resolution === '4k';
        return {
            provider: 'fal-topaz-colorize-video',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: colorizeCostFor(durationSecFor(req), outputIs4k, fpsFor(req)),
            metadata: { model: 'topaz-colorize-video', responseMode: 'async-queue' },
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
                console.warn(`[fal-topaz-colorize-video] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`Topaz Colorize Video failed: ${data.errorDetail || 'Unknown'}`);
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
        const outputIs4k = vid.resolution === '4k';
        const seconds = durationSecFor(req);
        const fps = fpsFor(req);
        const cost = colorizeCostFor(seconds, outputIs4k, fps);
        const fpsNote = fps > 30 ? ` @${fps}fps` : '';
        return { min: cost, max: cost, unit: `${Math.ceil(seconds / 10)}×10s block(s)${outputIs4k ? ' @4k' : ' @≤1080p'}${fpsNote}` };
    },

    errorMapper: mapColorizeError,
};

export default falTopazColorizeVideoManifest;
