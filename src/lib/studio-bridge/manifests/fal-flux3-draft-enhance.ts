/* ═══════════════════════════════════════════════════════════════
   fal-flux3-draft-enhance.ts — FLUX 3 "finish a draft" (Studio Bridge manifest, UPRES LADDER 2026-12-08).

   A FLUX 3 take made on a `/draft` endpoint (fal-flux3.ts, providerOptions.draft) keeps the draft's `draft_cache` URL
   in the take's facts (lib/maker-draft.ts); this door re-renders THAT SAME take at full quality. The result is a NEW
   take on the shot (the draft stays).

   Maker doc (saved verbatim: boards/cc-jobs/prompts/upres-maker-docs/blackforestlabs__flux-3__draft-enhance.llms.txt):
     https://fal.ai/models/blackforestlabs/flux-3/draft-enhance/llms.txt
     "Re-render a previously generated draft at full quality — same seed, same motion, no re-planning."
     Endpoint (queue): blackforestlabs/flux-3/draft-enhance · category video-to-video
     Input:  draft_cache_url (string, required — "URL or data URI of the encrypted draft cache bundle to enhance.")
             · safety_tolerance (integer 0–4, default 2 — not sent).
     Output: { video: File }.
     PRICING (verbatim): "$0.29 per second of the enhanced video (full-quality 1080p render). Synchronized audio is
     included at no extra cost." → video-pricing 'flux-3-draft-enhance'. Length = the draft's own length (the take's).
   The draft's cache is "Durable" per fal's draft output schema, but fal publishes NO lifetime for it — when the URL
   no longer answers, the maker's error is turned into a loud plain line (mapError), never a silent fallback.
   wireVerified: false — Axon's real run proves it (PICKED = runs regardless).
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, GenerationResult, CostEstimate, MappedError } from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';
import { videoCostUsd } from '../video-pricing';

const ENDPOINT = 'blackforestlabs/flux-3/draft-enhance';
const NAME = 'FLUX 3 Draft Enhance';

function seconds(req: GenerationRequest): number {
    const d = (req as VideoGenerationRequest).duration ?? Number((req.providerOptions as { durationSec?: unknown } | undefined)?.durationSec);
    return d > 0 ? d : 5;
}
const enhanceUsd = (req: GenerationRequest) => videoCostUsd('flux-3-draft-enhance', seconds(req));

function mapError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, NAME);
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (b.includes('draft_cache') || b.includes('cache') || b.includes('download') || b.includes('expired') || b.includes('not found')) {
        return { category: 'invalid_request', userMessage: 'FLUX 3 could not read this draft\'s cache any more (fal keeps it for an unpublished time) — it can\'t be finished natively. Upscale the take instead, or make the shot again.', retryable: false };
    }
    return { category: 'unknown', userMessage: `${NAME} error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

export const falFlux3DraftEnhanceManifest: ProviderManifest = {
    id: 'fal-flux3-draft-enhance',
    name: 'FLUX 3 Draft Enhance · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['blackforestlabs/flux-3/draft-enhance'],
    description: 'Finish a FLUX 3 draft — the SAME take (same seed, same motion) re-rendered at full quality 1080p.',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(0, 0%, 20%)',
    capabilities: ['video-to-video'],
    priority: 4,
    resolutions: ['1080p'],
    wireVerified: false,
    aggregator: true,
    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, Authorization: `Key ${key}` } }),
    },
    models: [
        {
            id: 'flux-3-draft-enhance',
            name: NAME,
            sourceUrl: 'https://fal.ai/models/blackforestlabs/flux-3/draft-enhance/llms.txt',
            checkedAt: '2026-12-08',
            technicalName: 'Black Forest Labs FLUX 3 draft enhance (via fal.ai)',
            costPerUnit: 0.29,
            unit: 'per-second',
            capabilities: ['finish-draft'],
            supportedFeatures: ['finish-draft', '1080p', 'native-audio'],
            resolutions: ['1080p'],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const url = (req.providerOptions as { draftCacheUrl?: unknown } | undefined)?.draftCacheUrl;
        if (typeof url !== 'string' || !url.trim()) throw new Error('FLUX 3 can only finish a take made as a FLUX 3 draft — this take has no draft cache, so nothing was sent. Use Upscale instead.');
        const body: Record<string, unknown> = { draft_cache_url: url.trim(), _endpoint: ENDPOINT };
        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string; content_type?: string } };
        const url = data?.video?.url;
        if (!url) throw new Error(`${NAME} returned no video URL.`);
        return {
            provider: 'fal-flux3-draft-enhance',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: enhanceUsd(req),
            metadata: { model: 'flux-3-draft-enhance', resolution: '1080p', responseMode: 'async-queue', contentType: data.video?.content_type },
        };
    },

    responseType: 'json',

    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody) || ENDPOINT;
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
                console.warn(`[fal-flux3-draft-enhance] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`${NAME} failed: ${data.errorDetail || 'Unknown'}`);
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
        const cost = enhanceUsd(req);
        return { min: cost, max: cost, unit: `${seconds(req)}s × $0.29/sec (FLUX 3 draft enhance, full-quality 1080p)` };
    },

    errorMapper: mapError,
};

export default falFlux3DraftEnhanceManifest;
