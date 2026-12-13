/* ═══════════════════════════════════════════════════════════════
   fal-minimax-h3-max-recast.ts — MiniMax H3 Max Recast, a real Bridge door.

   Card t_7cfc255d (follow-up from t_a1e048fe GRID price gaps): Recast ran
   ENTIRELY through src/lib/ai/perf-transfer-router.ts's own hand-rolled fal
   queue calls — it was never registered in registry.ts, so getProviderById()
   could never find it and the GRID price lookup always showed "price
   unavailable" for it. Root cause was a missing door, not a pricing-data gap.

   This manifest is the ONE copy of Recast's wire shape (requestTransformer/
   responseTransformer/auth/costEstimator/asyncLifecycle via fal-queue.ts),
   mirroring fal-minimax-h3-max-extras.ts's shared-helper shape. The perf
   router (perf-transfer-router.ts) now calls THIS manifest's logic through
   executeManifest() — same pattern t_4486dac8 used for Higgsfield Genjutsu —
   instead of its own fetch/poll code, so there is exactly one place that
   builds the wire body and reads the result.

   Endpoint: minimax/h3-max/recast
   SOURCE OF TRUTH (llms.txt, read 2026-11-07):
     https://fal.ai/models/minimax/h3-max/recast/llms.txt
   Inputs: video_url (required, 5–30s source, no single shot >15s),
   reference_image_urls (required, 1 photo per new person, ≤4), prompt
   (optional — who becomes whom), resolution 768P|1080P (default 1080P),
   seed, enhance_realism, enable_safety_checker. Preserves source motion,
   camera, cuts and audio — this is a character-recast of an EXISTING clip,
   not a fresh generation.
   Pricing (verified 2026-11-07): 768p $0.30/s, 1080p $0.45/s.

   wireVerified: FALSE — live-test-with-user-key gate flips it later.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    Resolution,
    VideoControlsDescriptor,
    CardSetting,
} from '../types';
import { applyCardSettings } from '../card-settings';
import { validateFalKey } from '../fal-key-check';
import { videoCostUsd } from '../video-pricing';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'minimax/h3-max/recast';

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Recast's own settings — every field of fal's schema
 *  (fal-schemas/minimax__h3-max__recast.json, read 2026-12-09). The door owns `video_url`, `prompt` (the card's words) and
 *  `resolution` (the Size row: 768P / 1080P). "One photo per new person … up to four". */
const RECAST_SETTINGS: CardSetting[] = [
    { kind: 'media', key: 'reference_image_urls', label: 'Characters (one photo per person)', sendAs: 'reference_image_urls', media: 'image', max: 4, wire: 'list',
        required: 'Add at least one character photo — MiniMax Recast puts one new person in per photo.' },
    { kind: 'switch', key: 'enhance_realism', label: 'More realistic', sendAs: 'enhance_realism', def: false },
    { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'seed', integer: true, advanced: true },
    { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
];

// ─── Error map (same shape as every other fal manifest in this family) ───
function mapFalError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'MiniMax H3 Max Recast');
    if (blocked) return blocked;
    const bl = (body || '').toLowerCase();
    if (status === 401 || status === 403) {
        return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired.', retryable: false };
    }
    if (status === 429) {
        return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait and retry.', retryable: true };
    }
    if (status === 402 || bl.includes('insufficient') || bl.includes('credit')) {
        return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits.', retryable: false };
    }
    return {
        category: 'unknown',
        userMessage: `MiniMax H3 Max Recast error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── fal queue async lifecycle — same contract as fal-minimax-h3-max-extras.ts ───
// (jobId = "<requestId>|<endpoint>"; pollUrl pipes requestId/endpoint/urls —
// routing.ts and the lost-clip resume path depend on this exact shape.)
function falQueueLifecycle(): ProviderManifest['asyncLifecycle'] {
    return {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody);
            if (!endpoint) throw new Error('MiniMax H3 Max Recast: request is missing its endpoint marker.');
            const queue = falQueue(key, endpoint);
            const handle = await queue.submit(reqBody);
            console.log(`[fal-minimax-h3-max-recast] Submit OK — request_id=${handle.requestId}`);
            return {
                jobId: `${handle.requestId}|${handle.registeredEndpoint}`,
                pollUrl: `${handle.requestId}|||${handle.registeredEndpoint}|||${handle.statusUrl}|||${handle.responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            const [requestId, endpoint, , responseUrlFromToken] = pollUrl.split('|||');
            const queue = falQueue(key, endpoint);
            let data: Awaited<ReturnType<typeof queue.status>>;
            try {
                data = await queue.status(requestId);
            } catch (e) {
                console.warn(`[fal-minimax-h3-max-recast] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            const resolvedResponseUrl = data.responseUrl || responseUrlFromToken;
            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`MiniMax H3 Max Recast generation failed: ${data.errorDetail || 'Unknown'}`);
            }
            if (data.status === 'COMPLETED') {
                const resultUrl = data.responseUrl || resolvedResponseUrl;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 2000));
                    try {
                        return { done: true, result: await queue.result(requestId) };
                    } catch (e) {
                        if (e instanceof ProviderJobFailedError) throw e; // SHIP R-8: fal refused the job for good — never retried
                        lastErr = (e as Error).message;
                    }
                }
                throw new Error(`MiniMax H3 Max Recast result fetch failed: ${lastErr} (url: ${resultUrl})`);
            }
            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    };
}

// ─── Response transformer (fal returns { video: { url } }) ───
function responseTransformer(raw: unknown, req: GenerationRequest): GenerationResult {
    const vidReq = req as VideoGenerationRequest;
    const result = raw as { video?: { url: string } };
    if (!result?.video?.url) {
        throw new Error('MiniMax H3 Max Recast returned no video URL.');
    }
    const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 10;
    const resolution = vidReq.resolution as Resolution | undefined;
    return {
        provider: 'fal-minimax-h3-max-recast',
        capability: req.capability,
        outputUrl: result.video.url,
        cdnUrl: result.video.url,
        cost: videoCostUsd('minimax/h3-max/recast', durationSec, resolution),
        metadata: { model: 'minimax-h3-max-recast', durationSec, responseMode: 'async-queue' },
    };
}

// ─── Video controls (720p bridge tier == fal's 768P wire enum) ───
const recastVideoControls: VideoControlsDescriptor = {
    durationsSec: [5, 8, 10, 12, 15, 20, 25, 30],
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: [],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    // Recast preserves the SOURCE clip's own audio — there is no generate_audio
    // field on this endpoint (llms.txt: video_url/reference_image_urls/prompt/
    // resolution/seed/enhance_realism/enable_safety_checker only).
    audioMode: 'forced-on',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 Max Recast (fal): swap the people in an existing clip for new characters from reference photos (1–4), keeping the source motion/camera/cuts/audio. 5–30s source (no single shot >15s), up to 1080P.',
};

export const FAL_MINIMAX_H3_MAX_RECAST_MANIFEST: ProviderManifest = {
    id: 'fal-minimax-h3-max-recast',
    name: 'MiniMax H3 Max Recast',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3-max/recast'],
    description: 'MiniMax H3 Max Recast (by MiniMax) — swap the people in an existing clip for new characters from reference photos, keeping the original performance, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(310, 55%, 50%)',

    capabilities: ['performance-transfer'],
    priority: 2,

    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: false,
    aggregator: true,

    videoControls: recastVideoControls,

    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, 'Authorization': `Key ${key}` } }),
    },

    models: [
        {
            id: 'minimax-h3-max-recast',
            name: 'MiniMax H3 Max Recast',
            sourceUrl: 'https://fal.ai/models/minimax/h3-max/recast/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 Max Recast (via fal.ai)',
            costPerUnit: 0.45,   // 1080p rate (default tier); 768p is $0.30/s
            unit: 'per-second',
            // TOOLS-G2a pattern (t_525ebe4a/t_fc8b10e3): the model's OWN ModelSpec.capabilities
            // (not just the manifest's) is what grid.ts's cellFor() reads into GridCell.abilities
            // — toolEngines(job, ctx, {ability:'performance-transfer'}) filters on THIS field, not
            // the job list alone. This is a single-model door, so setting it here never leaks the
            // ability onto a sibling model (the Trap in MAP.md's TOOLS-G2a section is N/A here).
            capabilities: ['performance-transfer', 'reimagine-performance'],
            cardSettings: RECAST_SETTINGS,
            supportedFeatures: ['performance-transfer', 'reference-images', 'seed'],
            supportedAspectRatios: [],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const source = vidReq.sourceVideo || (req as unknown as { videoUrl?: string }).videoUrl;
        if (!source) {
            throw new Error('MiniMax H3 Max Recast needs a source video to recast.');
        }

        // Reference photos: one per NEW person, 1..4 (llms.txt cap). The perf
        // router's existing shape puts the primary character as a single ref —
        // mirrored here as providerOptions.referenceImageUrls (full ordered list),
        // falling back to a single firstFrame-style ref for a direct bridge caller.
        const card = providerOptions?.cardSettings as Record<string, unknown> | undefined;
        // CHANGE-CARDS-SETTINGS: a Change it card's Characters row IS the photo list (hosted by the perf router).
        const cardRefs = Array.isArray(card?.reference_image_urls) ? card!.reference_image_urls as string[] : undefined;
        const refs = cardRefs?.length ? cardRefs : ((providerOptions?.referenceImageUrls as string[] | undefined)?.length
            ? providerOptions!.referenceImageUrls as string[] : (vidReq.firstFrame ? [vidReq.firstFrame] : []));
        if (refs.length === 0) {
            throw new Error('MiniMax H3 Max Recast needs at least one reference photo of the new person.');
        }
        if (refs.length > 4) {
            throw new Error(`MiniMax H3 Max Recast accepts at most 4 reference photos (got ${refs.length}).`);
        }

        const resolution: '768P' | '1080P' = vidReq.resolution === '720p' ? '768P' : '1080P';

        const body: Record<string, unknown> = {
            video_url: source,
            reference_image_urls: refs,
            resolution,
            enable_safety_checker: typeof providerOptions?.enableSafetyChecker === 'boolean'
                ? providerOptions.enableSafetyChecker as boolean : true,
        };
        if (req.prompt) body.prompt = req.prompt;
        if (typeof providerOptions?.enhanceRealism === 'boolean') {
            body.enhance_realism = providerOptions.enhanceRealism as boolean;
        }
        if (typeof providerOptions?.seed === 'number') {
            body.seed = Math.floor(providerOptions.seed as number);
        }

        if (card !== undefined) applyCardSettings(body, 'MiniMax H3 Max Recast', RECAST_SETTINGS, { ...card, reference_image_urls: refs });

        body._endpoint = ENDPOINT;

        return {
            url: `https://queue.fal.run/${ENDPOINT}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer,
    responseType: 'json',
    asyncLifecycle: falQueueLifecycle(),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 10;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('minimax/h3-max/recast', durationSec, resolution);
        return { min: cost, max: cost, unit: `${durationSec}s × $0.30-0.45/sec (minimax-h3-max-recast, 768p/1080p)` };
    },

    errorMapper: mapFalError,
};
