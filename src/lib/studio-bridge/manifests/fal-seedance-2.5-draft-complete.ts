/* ═══════════════════════════════════════════════════════════════
   fal-seedance-2.5-draft-complete.ts — Seedance 2.5 "finish a draft" (Studio Bridge manifest, UPRES LADDER 2026-12-08).

   Owner 2026-12-08: "any model we currently have, we must offer all the possibilities, from draft to 8K". A Seedance 2.5
   take made with `draft: true` (fal-seedance-2.5.ts) keeps fal's `draft_id` in the take's facts (lib/maker-draft.ts);
   this door re-renders THAT SAME take at 1080p or 4K. The result is a NEW take on the shot (the draft stays).

   Maker doc (saved verbatim: boards/cc-jobs/prompts/upres-maker-docs/bytedance__seedance-2.5__draft__complete.llms.txt):
     https://fal.ai/models/bytedance/seedance-2.5/draft/complete/llms.txt
     Endpoint (queue): bytedance/seedance-2.5/draft/complete · category video-to-video
     Input:  draft_id (string, required — "The draft_id returned with draft enabled. Valid for 14 days and only for the
             original caller.") · resolution ("1080p" | "4k", default "1080p") · codec ("auto" | "H264" | "H265",
             default "auto" — not sent) · output_format ("mp4" | "mov", default "mp4").
     Output: { video: File, seed, draft_id?, last_frame? }.
   The `/us/` deployment has its OWN completion endpoint (bytedance/seedance-2.5/us/draft/complete — live openapi checked
   2026-12-08, same input schema). The docs don't say a draft can cross deployments, so a draft made on `/us/`
   (fal-seedance-2.5 routes reference / audio runs there) is completed on `/us/` — the take keeps which one.
   PRICING (verbatim): "$0.0234 per 1,000 tokens for 1080p video and $0.0094 per 1,000 tokens for 4K video … tokens …
   (height * width * (input video duration + output video duration) * 24) / 1024. If the draft used a video input, the
   whole request is billed at $0.0140 per 1,000 tokens for 1080p and $0.0058 for 4K" → video-pricing
   'seedance-2.5-draft-complete' (+ '-video-ref'). "Completion is billed in addition to the 480p draft".
   wireVerified: false — Axon's real run proves it (PICKED = runs regardless).
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, GenerationResult, CostEstimate, MappedError } from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';
import { videoCostUsd } from '../video-pricing';

const ENDPOINT_MAIN = 'bytedance/seedance-2.5/draft/complete';
const ENDPOINT_US = 'bytedance/seedance-2.5/us/draft/complete';
const NAME = 'Seedance 2.5 Draft Complete';

interface FinishOpts {
    draftId?: unknown; deployment?: unknown; resolution?: unknown; outputFormat?: unknown;
    durationSec?: unknown; draftVideoInputSeconds?: unknown; width?: unknown; height?: unknown;
}
const optsOf = (req: GenerationRequest) => ((req.providerOptions ?? {}) as FinishOpts);

/** fal enum "1080p" | "4k" — anything else is refused in plain words (never silently 1080p). */
function finishResolution(req: GenerationRequest): '1080p' | '4k' {
    const r = optsOf(req).resolution ?? (req as VideoGenerationRequest).resolution;
    if (r === undefined || r === '1080p') return '1080p';
    if (r === '4k') return '4k';
    throw new Error(`Seedance 2.5 finishes a draft at 1080p or 4K only — "${String(r)}" is not one of them.`);
}

function seconds(req: GenerationRequest): number {
    const d = (req as VideoGenerationRequest).duration ?? Number(optsOf(req).durationSec);
    return d > 0 ? d : 5;
}

/** THE price — the card's quote AND the Usage record. A draft that rode a video reference bills input + output seconds. */
function finishUsd(req: GenerationRequest): number {
    const o = optsOf(req);
    const res = finishResolution(req);
    const w = Number(o.width), h = Number(o.height);
    const pixels = w > 0 && h > 0 ? { width: w, height: h } : undefined;
    const input = Number(o.draftVideoInputSeconds) > 0 ? Number(o.draftVideoInputSeconds) : 0;
    return input
        ? videoCostUsd('seedance-2.5-draft-complete-video-ref', Math.ceil(seconds(req)) + Math.ceil(input), res, pixels)
        : videoCostUsd('seedance-2.5-draft-complete', seconds(req), res, pixels);
}

function mapError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, NAME);
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (b.includes('draft') && (b.includes('expire') || b.includes('invalid') || b.includes('not found'))) {
        return { category: 'invalid_request', userMessage: 'Seedance could not finish this draft — its draft id has expired (14 days) or was made on another fal account. Upscale the take instead, or make the shot again.', retryable: false };
    }
    return { category: 'unknown', userMessage: `${NAME} error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

export const falSeedance25DraftCompleteManifest: ProviderManifest = {
    id: 'fal-seedance-2.5-draft-complete',
    name: 'Seedance 2.5 Draft Complete · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['bytedance/seedance-2.5/draft/complete', 'bytedance/seedance-2.5/us/draft/complete'],
    description: 'Finish a Seedance 2.5 draft — the SAME take re-rendered at 1080p or 4K (mp4 or mov).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',
    capabilities: ['video-to-video'],
    priority: 4,
    resolutions: ['1080p', '4k'],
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
            id: 'seedance-2.5-draft-complete',
            name: NAME,
            sourceUrl: 'https://fal.ai/models/bytedance/seedance-2.5/draft/complete/llms.txt',
            checkedAt: '2026-12-08',
            technicalName: 'ByteDance Seedance 2.5 draft completion (via fal.ai)',
            // 1080p headline rate (fal: "roughly $1.164 per second of generated video for 1080p") — the real quote is the
            // token rule above for the exact size.
            costPerUnit: 1.164,
            unit: 'per-second',
            capabilities: ['finish-draft'],
            supportedFeatures: ['finish-draft', '1080p', '4k'],
            resolutions: ['1080p', '4k'],
            outputOptions: {
                manifestId: 'fal-seedance-2.5-draft-complete',
                modelId: 'seedance-2.5-draft-complete',
                formats: ['mp4', 'mov'],
                wireSizes: ['1080p', '4k'],
                sourceUrl: 'https://fal.ai/models/bytedance/seedance-2.5/draft/complete/llms.txt',
                checkedAt: '2026-12-08',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const draftId = typeof o.draftId === 'string' ? o.draftId.trim() : '';
        if (!draftId) throw new Error('Seedance 2.5 can only finish a take made as a Seedance draft — this take has no draft id, so nothing was sent. Use Upscale instead.');
        const endpoint = o.deployment === 'us' ? ENDPOINT_US : ENDPOINT_MAIN;
        const body: Record<string, unknown> = {
            draft_id: draftId,
            resolution: finishResolution(req),
            ...(o.outputFormat === 'mov' || o.outputFormat === 'mp4' ? { output_format: o.outputFormat } : {}),
            _endpoint: endpoint,
        };
        return { url: `https://queue.fal.run/${endpoint}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string; content_type?: string } };
        const url = data?.video?.url;
        if (!url) throw new Error(`${NAME} returned no video URL.`);
        return {
            provider: 'fal-seedance-2.5-draft-complete',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: finishUsd(req),
            metadata: { model: 'seedance-2.5-draft-complete', resolution: finishResolution(req), responseMode: 'async-queue', contentType: data.video?.content_type },
        };
    },

    responseType: 'json',

    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody) || ENDPOINT_MAIN;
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
                console.warn(`[fal-seedance-2.5-draft-complete] Poll status failed: ${(e as Error).message}`);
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
        const cost = finishUsd(req);
        const res = finishResolution(req);
        return { min: cost, max: cost, unit: `${seconds(req)}s finished at ${res} — token-priced ($0.0234/1k 1080p, $0.0094/1k 4K; draft with a video reference $0.0140 / $0.0058, input + output seconds)` };
    },

    errorMapper: mapError,
};

export default falSeedance25DraftCompleteManifest;
