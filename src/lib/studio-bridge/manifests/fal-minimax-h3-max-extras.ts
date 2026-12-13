/* ═══════════════════════════════════════════════════════════════
   fal-minimax-h3-max-extras.ts — MiniMax H3 Max "extras" engines.

   Card t_4f84858e: link the remaining H3 Max (fal) endpoints into the
   tools the app ALREADY has. Each engine below is a SEPARATE fal endpoint
   (own input schema), so it is its own manifest — the card's rule is
   "no new tools, new engine choices", and a manifest = one engine.

   What lives here (endpoint → existing app tool):
     - minimax/h3-max-turbo/text-to-video        → text-to-video  ("MiniMax H3 Max Turbo")
     - minimax/h3-max-turbo/image-to-video       → image-to-video ("MiniMax H3 Max Turbo")
     - minimax/h3-max/reference-to-video         → video-conditioning (Seedance 2.5 ref tool)
     - minimax/h3-max/extend-video               → extend-video (video-router 'extend-video')
     - minimax/h3-max/relight                    → relight (post-processing, next to iclight-v2)
     - minimax/h3-max/camera-controls            → character-angle (the 'angles' / Coverage tool)
     - minimax/h3-max/3d-to-video                → video-to-video (the EXISTING Video-to-video tool)

   NOT here (AXON OWNER CHANGE, overrides body line 32):
     minimax/h3-max/director is DROPPED for good — never build it.

   The lip-sync and recast endpoints are wired as provider entries in the
   LIPSYNC and PERF-TRANSFER routers (those tools have their own routers,
   not the bridge) — see lipsync-router.ts / perf-transfer-router.ts.

   SOURCE OF TRUTH for every param (llms.txt, read 2026-10-21):
     - https://fal.ai/models/minimax/h3-max-turbo/text-to-video/llms.txt
     - https://fal.ai/models/minimax/h3-max-turbo/image-to-video/llms.txt
     - https://fal.ai/models/minimax/h3-max/reference-to-video/llms.txt
     - https://fal.ai/models/minimax/h3-max/extend-video/llms.txt
     - https://fal.ai/models/minimax/h3-max/relight/llms.txt
     - https://fal.ai/models/minimax/h3-max/camera-controls/llms.txt
     - https://fal.ai/models/minimax/h3-max/3d-to-video/llms.txt (+ openapi schema)

   wireVerified: FALSE — live-test-with-user-key gate flips it later.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
    Resolution,
    VideoControlsDescriptor,
} from '../types';
import { refsOf } from '../reference-wire';
import { applyCardSettings } from '../card-settings';
import type { CardSetting } from '../types';
import { validateFalKey } from '../fal-key-check';
import { videoCostUsd } from '../video-pricing';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { sizeText } from '../pixel-table';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Shared error map ───
function mapFalError(status: number, body?: string): MappedError {
    // FIRST: fal's content check refusing the shot is NOT a broken key/engine
    // (card AD-13) — plain sentence + kind:'content-blocked' + the raw detail.
    const blocked = falContentBlockMapping(status, body, 'MiniMax H3 Max');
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
        userMessage: `MiniMax H3 Max error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Shared fal queue async lifecycle (submit/poll/cancel) ───
// Every h3-max endpoint shares the exact same queue lifecycle as the t2v/i2v
// manifest — one implementation, parameterised by the endpoint the manifest
// set on the body as `_endpoint`. All fal traffic goes through fal-queue.ts
// (the ONE fal door) — no hand-written queue.fal.run fetches here.
function falQueueLifecycle(): ProviderManifest['asyncLifecycle'] {
    return {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody);
            if (!endpoint) throw new Error('MiniMax H3 Max: request is missing its endpoint marker.');

            const queue = falQueue(key, endpoint);
            const handle = await queue.submit(reqBody);

            console.log(`[fal-minimax-h3-max] Submit OK — request_id=${handle.requestId}, endpoint=${endpoint}`);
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
                // Transient poll blips are normal — stay not-done so the job
                // survives, but surface a persistent failure so it's observable.
                console.warn(`[fal-minimax-h3-max] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }

            const resolvedResponseUrl = data.responseUrl || responseUrlFromToken;

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`MiniMax H3 Max generation failed: ${data.errorDetail || 'Unknown'}`);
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
                throw new Error(`MiniMax H3 Max result fetch failed: ${lastErr} (url: ${resultUrl})`);
            }
            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            // jobId = `<requestId>|<endpoint registered on submit>` — cancel on
            // that SAME endpoint (the old code hardcoded text-to-video).
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    };
}

// ─── Shared response transformer (fal returns { video: { url } }) ───
function makeResponseTransformer(manifestId: string, modelId: string, priceKey: string = modelId) {
    return (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const result = raw as { video?: { url: string } };
        if (!result?.video?.url) {
            throw new Error(`MiniMax H3 Max (${manifestId}) returned no video URL.`);
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        return {
            provider: manifestId,
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd(priceKey, durationSec, resolution),
            metadata: { model: modelId, durationSec, responseMode: 'async-queue' },
        };
    };
}

// ═══════════════════════════════════════════════════════════════
//  1 & 2 — MiniMax H3 Max Turbo (text-to-video + image-to-video)
//  Endpoints: minimax/h3-max-turbo/{text,image}-to-video
//  duration int 5..15, resolution 480P|768P|1080P (default 768P),
//  aspect_ratio, seed, enable_safety_checker, sync_mode,
//  prompt_expansion_mode (disabled|balanced|quality).
//  i2v: image_url + optional end_image_url (end-only allowed).
//  Pricing: promo 480p $0.00625/s, 768p $0.01/s, 1080p $0.02/s;
//           standard 480p $0.025/s, 768p $0.04/s, 1080p $0.08/s.
// ═══════════════════════════════════════════════════════════════

function toTurboWireResolution(res?: string): '480P' | '768P' | '1080P' {
    if (!res) return '768P';
    if (res === '720p') return '768P';
    if (res === '1080p') return '1080P';
    if (res === '1440p' || res === '4k') {
        throw new Error(
            `MiniMax H3 Max Turbo can't make sizes above its largest setting (${sizeText('fal-minimax-h3-max-turbo', 'minimax-h3-max-turbo', '1080p', '16:9')}) — the size you picked is not available. ` +
            `Pick one of its two smaller sizes (no silent downscale).`,
        );
    }
    return '768P';
}

const minimaxH3MaxTurboVideoControls: VideoControlsDescriptor = {
    durationsSec: [5, 6, 8, 10, 12, 15],
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    // SHIP R-2: the image-to-video endpoint has NO aspect_ratio — a picture-started shot is the picture's shape
    // (https://fal.ai/models/minimax/h3-max/image-to-video/llms.txt, …/h3-max-turbo/image-to-video/llms.txt, 2026-11-13).
    pictureSetsShape: true,
    supportsLastFrame: true,
    supportsCameraMotion: false,
    // Turbo has no sound-off field (verified:
    // https://fal.ai/models/minimax/h3-max-turbo/text-to-video/llms.txt — input
    // schema has no generate_audio) → always makes sound, no off-switch.
    audioMode: 'forced-on',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 Max Turbo (fal): faster/cheaper post-trained H3 — 5–15s, up to 1080P, first+last frame, prompt_expansion_mode. ALWAYS makes sound — no off-switch. Wire enum 480P/768P/1080P.',
};

export const FAL_MINIMAX_H3_MAX_TURBO_MANIFEST: ProviderManifest = {
    id: 'fal-minimax-h3-max-turbo',
    name: 'MiniMax H3 Max Turbo',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3-max-turbo/image-to-video', 'minimax/h3-max-turbo/text-to-video'],
    description: 'MiniMax H3 Max Turbo (by MiniMax) — higher-throughput post-trained H3, up to 1080P/15s, first+last frame, prompt expansion, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(25, 70%, 55%)',

    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 3,

    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: false,
    aggregator: true,

    videoControls: minimaxH3MaxTurboVideoControls,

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
            id: 'minimax-h3-max-turbo',
            i2vShapeFromImage: true,   // i2v takes no aspect_ratio — the first frame sets the shape (fal openapi 2026-11-16)
            name: 'MiniMax H3 Max Turbo',
            sourceUrl: 'https://fal.ai/minimax-h3-max',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 Max Turbo (via fal.ai)',
            costPerUnit: 0.04,   // post-promo 768p rate; promo is $0.01/s
            unit: 'per-second',
            supportedFeatures: [
                'text-to-video', 'image-to-video', 'keyframed-start-end',
                'native-audio', 'prompt-expansion', 'seed',
            ],
            supportedAspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = (vidReq.firstFrame || vidReq.lastFrame)
            ? 'minimax/h3-max-turbo/image-to-video'
            : 'minimax/h3-max-turbo/text-to-video';

        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(5, Math.min(15, Math.round(durationSec)));
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || '16:9';
        const resolution = toTurboWireResolution(vidReq.resolution as string | undefined);

        // Visible choice, default OFF (owner rule 2026-10-22): promptRewrite from the panel.
        // Unset / 'off' / unknown → 'disabled'; turbo t2v llms.txt lists no disabled example
        // but the enum is the same string set. Only 'balanced' | 'quality' rewrite.
        const pemRaw = (providerOptions?.promptRewrite ?? providerOptions?.promptExpansionMode) as string | undefined;
        const promptExpansionMode = pemRaw === 'balanced' || pemRaw === 'quality' ? pemRaw : 'disabled';

        const safety = typeof providerOptions?.enableSafetyChecker === 'boolean'
            ? providerOptions.enableSafetyChecker as boolean
            : true;
        const syncMode = typeof providerOptions?.syncMode === 'boolean'
            ? providerOptions.syncMode as boolean
            : false;
        const seed = typeof providerOptions?.seed === 'number'
            ? Math.floor(providerOptions.seed as number)
            : Math.floor(Math.random() * 2147483647);

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            duration: dur,
            resolution,
            aspect_ratio: aspectRatio,
            prompt_expansion_mode: promptExpansionMode,
            enable_safety_checker: safety,
            sync_mode: syncMode,
            seed,
        };

        if (endpoint.endsWith('image-to-video')) {
            if (vidReq.firstFrame) body.image_url = vidReq.firstFrame;
            if (vidReq.lastFrame) body.end_image_url = vidReq.lastFrame;
            if (!vidReq.firstFrame && !vidReq.lastFrame) {
                throw new Error('MiniMax H3 Max Turbo image-to-video needs a first or last frame image.');
            }
        }

        body._endpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: makeResponseTransformer('fal-minimax-h3-max-turbo', 'minimax-h3-max-turbo'),
    responseType: 'json',
    asyncLifecycle: falQueueLifecycle(),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('minimax-h3-max-turbo', durationSec, resolution);
        return { min: cost, max: cost, unit: `${durationSec}s × $0.04/sec (minimax-h3-max-turbo, 768p base)` };
    },

    errorMapper: mapFalError,
};

// ═══════════════════════════════════════════════════════════════
//  3 — MiniMax H3 Max Reference to Video  (video-conditioning)
//  Endpoint: minimax/h3-max/reference-to-video
//  Inputs: prompt (required), reference_image_urls (list), reference_video_urls
//  (list), reference_audio_urls (list), image_url (first frame),
//  middle_image_url + middle_frame_time, end_image_url, duration (0.92..15),
//  resolution 480P|768P|1080P, seed, enable_safety_checker, sync_mode,
//  prompt_expansion_mode (required), aspect_ratio (adaptive default).
//  Pricing: 480p $0.05/s, 768p $0.08/s, 1080p $0.16/s + ref tokens.
// ═══════════════════════════════════════════════════════════════

/** The Reference door's OWN price key (not the text-to-video promo rate). */
const REF_PRICE_KEY = 'minimax/h3-max/reference-to-video';
/** fal's `duration` here is a float 0.92–15 s (llms.txt). We send whole seconds 1–15 — exactly the
 *  length the shot asked for (a 1 s shot stays 1 s; the maker may run up to ~0.7 s longer). */
const REF_DURATIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
function refWireDuration(sec: number): number {
    return Math.max(1, Math.min(15, Math.round(sec)));
}

const minimaxH3MaxRefVideoControls: VideoControlsDescriptor = {
    durationsSec: REF_DURATIONS,
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
    supportsLastFrame: true,
    supportsCameraMotion: false,
    // Reference-to-video has no sound-off field (verified:
    // https://fal.ai/models/minimax/h3-max/reference-to-video/llms.txt — input
    // schema = prompt/reference_image_urls/prompt_expansion_mode, no generate_audio)
    // → always makes sound, no off-switch.
    audioMode: 'forced-on',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 Max Reference to Video (fal): subject/style references (Image 1, Video 1, Audio 1…), first/middle/last frame, 1–15s (whole seconds), up to 1080P. ALWAYS makes sound — no off-switch.',
};

export const FAL_MINIMAX_H3_MAX_REF_MANIFEST: ProviderManifest = {
    id: 'fal-minimax-h3-max-ref',
    name: 'MiniMax H3 Max Reference',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3-max/reference-to-video'],
    description: 'MiniMax H3 Max Reference to Video (by MiniMax) — keep subjects consistent from reference images/videos/audio, up to 1080P/15s, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(340, 60%, 55%)',

    capabilities: ['video-conditioning', 'image-to-video', 'keyframed-start-end'],
    priority: 3,

    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: false,
    aggregator: true,

    videoControls: minimaxH3MaxRefVideoControls,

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
            id: 'minimax-h3-max',
            name: 'MiniMax H3 Max Reference',
            sourceUrl: 'https://fal.ai/models/minimax/h3-max/reference-to-video/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 Max (via fal.ai)',
            // AD-FIX I1 (KR5-1, owner 2026-11-17): only reference-to-video here (no image-to-video endpoint) — a shot
            // that starts from a first frame goes to an image-to-video endpoint, never this one.
            firstFrameIsReference: true,
            costPerUnit: 0.08,
            unit: 'per-second',
            supportedFeatures: [
                'video-conditioning', 'image-to-video', 'keyframed-start-end',
                'reference-images', 'reference-videos', 'reference-audio', 'seed',
            ],
            supportedAspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
            // VIDEO REFS: reference_image_urls ≤9 (schema maxItems), named "Image 1, Image 2…" in the prompt;
            // the start frame is its own field (image_url), so frames don't count.
            referenceImages: {
                field: 'reference_image_urls',
                max: 9,
                jobs: ['image-to-video', 'keyframed-start-end'],
                sourceUrl: 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=minimax/h3-max/reference-to-video',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = 'minimax/h3-max/reference-to-video';
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = refWireDuration(durationSec);
        const resolution = toTurboWireResolution(vidReq.resolution as string | undefined);
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || 'adaptive';

        // Visible choice, default OFF (owner rule 2026-10-22): promptRewrite comes from the panel.
        // Unset / 'off' / anything unknown → 'disabled' (fal's own default is balanced — leaving it
        // unset would silently rewrite). Only 'balanced' | 'quality' ask for a real rewrite.
        const pemRaw = (providerOptions?.promptRewrite ?? providerOptions?.promptExpansionMode) as string | undefined;
        const promptExpansionMode = pemRaw === 'balanced' || pemRaw === 'quality' ? pemRaw : 'disabled';

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            duration: dur,
            resolution,
            aspect_ratio: aspectRatio,
            prompt_expansion_mode: promptExpansionMode,
            enable_safety_checker: typeof providerOptions?.enableSafetyChecker === 'boolean'
                ? providerOptions.enableSafetyChecker as boolean : true,
            sync_mode: typeof providerOptions?.syncMode === 'boolean'
                ? providerOptions.syncMode as boolean : false,
            seed: typeof providerOptions?.seed === 'number'
                ? Math.floor(providerOptions.seed as number)
                : Math.floor(Math.random() * 2147483647),
        };

        // Reference lists — every input in llms.txt is a real setting.
        const refImages = providerOptions?.referenceImageUrls as string[] | undefined;
        const refVideos = providerOptions?.referenceVideoUrls as string[] | undefined;
        const refAudios = providerOptions?.referenceAudioUrls as string[] | undefined;
        if (refImages && refImages.length) body.reference_image_urls = refImages;
        // VIDEO REFS: Story Bible pictures (picture, then wardrobe) → reference_image_urls, named in the words.
        const bibleRefs = refsOf(vidReq, 'MiniMax H3 Max Reference', 9 - (refImages?.length ?? 0));
        if (bibleRefs.length) {
            const start = refImages?.length ?? 0;
            body.reference_image_urls = [...(refImages ?? []), ...bibleRefs.map(r => r.url)];
            body.prompt = `${body.prompt} ${bibleRefs.map((r, i) => `Image ${start + i + 1} is ${r.label}.`).join(' ')}`.trim();
        }
        if (refVideos && refVideos.length) body.reference_video_urls = refVideos;
        if (refAudios && refAudios.length) body.reference_audio_urls = refAudios;

        // Frames: first / middle / last (middle needs both frames + a time).
        if (vidReq.firstFrame) body.image_url = vidReq.firstFrame;
        if (vidReq.lastFrame) body.end_image_url = vidReq.lastFrame;
        const midUrl = providerOptions?.middleImageUrl as string | undefined;
        const midTime = providerOptions?.middleFrameTime as number | undefined;
        if (midUrl) {
            if (!vidReq.firstFrame || !vidReq.lastFrame) {
                throw new Error('MiniMax H3 Max Reference: a middle frame needs BOTH a first and a last frame.');
            }
            body.middle_image_url = midUrl;
            if (typeof midTime === 'number') body.middle_frame_time = midTime;
        }

        body._endpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: makeResponseTransformer('fal-minimax-h3-max-ref', 'minimax-h3-max', REF_PRICE_KEY),
    responseType: 'json',
    asyncLifecycle: falQueueLifecycle(),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd(REF_PRICE_KEY, refWireDuration(durationSec), resolution);
        return { min: cost, max: cost, unit: `${refWireDuration(durationSec)}s × the Reference door's own rate ($0.05/s 480p · $0.08/s 768p · $0.16/s 1080p; 4,096 reference tokens included)` };
    },

    errorMapper: mapFalError,
};

// ═══════════════════════════════════════════════════════════════
//  4 — MiniMax H3 Max Extend Video  (extend-video)
//  Endpoint: minimax/h3-max/extend-video
//  Inputs: video_url (required, 1.625–60s, ≤50MB, AR 0.4–2.5),
//  prompt (required), reference_audio_urls (list), enable_prompt_expansion,
//  duration (0.71..15, seconds of NEW footage), resolution 480P|768P|1080P|2K,
//  aspect_ratio (auto default), seed, output ('extended'|'continuation'),
//  enable_safety_checker.
//  Pricing: 480p $0.05/s, 768p $0.08/s, 1080p $0.16/s, 2K $0.32/s.
// ═══════════════════════════════════════════════════════════════

const minimaxH3MaxExtendVideoControls: VideoControlsDescriptor = {
    durationsSec: [5, 6, 8, 10, 12, 15],
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 Max Extend Video (fal): text-guided continuation of an existing clip (1.6–60s source, 0.7–15s of new footage), up to 1080P output.',
};

export const FAL_MINIMAX_H3_MAX_EXTEND_MANIFEST: ProviderManifest = {
    id: 'fal-minimax-h3-max-extend',
    name: 'MiniMax H3 Max Extend',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3-max/extend-video'],
    description: 'MiniMax H3 Max Extend Video (by MiniMax) — add a text-guided continuation to an existing clip, up to 1080P, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(190, 60%, 50%)',

    capabilities: ['extend-video'],
    priority: 2,

    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: false,
    aggregator: true,

    videoControls: minimaxH3MaxExtendVideoControls,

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
            id: 'minimax-h3-max',
            name: 'MiniMax H3 Max Extend',
            sourceUrl: 'https://fal.ai/models/minimax/h3-max/extend-video/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 Max Extend Video (via fal.ai)',
            costPerUnit: 0.08,
            unit: 'per-second',
            supportedFeatures: ['extend-video', 'prompt-expansion', 'reference-audio', 'seed'],
            supportedAspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const source = vidReq.sourceVideo;
        if (!source) {
            throw new Error('MiniMax H3 Max Extend needs a source video to continue.');
        }
        if (!req.prompt) {
            throw new Error('MiniMax H3 Max Extend needs a prompt: say what happens next.');
        }

        const endpoint = 'minimax/h3-max/extend-video';
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(1, Math.min(15, Math.round(durationSec)));
        const resolution = toTurboWireResolution(vidReq.resolution as string | undefined);
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || 'auto';

        const body: Record<string, unknown> = {
            video_url: source,
            prompt: req.prompt,
            duration: dur,
            resolution,
            aspect_ratio: aspectRatio,
            enable_prompt_expansion: typeof providerOptions?.enablePromptExpansion === 'boolean'
                ? providerOptions.enablePromptExpansion as boolean : true,
            output: (providerOptions?.outputMode as string | undefined) === 'continuation' ? 'continuation' : 'extended',
            enable_safety_checker: typeof providerOptions?.enableSafetyChecker === 'boolean'
                ? providerOptions.enableSafetyChecker as boolean : true,
            seed: typeof providerOptions?.seed === 'number'
                ? Math.floor(providerOptions.seed as number)
                : Math.floor(Math.random() * 2147483647),
        };

        const refAudios = providerOptions?.referenceAudioUrls as string[] | undefined;
        if (refAudios && refAudios.length) body.reference_audio_urls = refAudios;

        body._endpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: makeResponseTransformer('fal-minimax-h3-max-extend', 'minimax-h3-max'),
    responseType: 'json',
    asyncLifecycle: falQueueLifecycle(),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('minimax-h3-max', durationSec, resolution);
        return { min: cost, max: cost, unit: `${durationSec}s of new footage × $0.08/sec (minimax-h3-max extend, 768p base)` };
    },

    errorMapper: mapFalError,
};

// ═══════════════════════════════════════════════════════════════
//  5 — MiniMax H3 Max Relight  (relight — image capability, video output)
//  Endpoint: minimax/h3-max/relight
//  Inputs: video_url (required, ≤15s), reference_image_url (required, the
//  lighting sphere), resolution 480P|768P|1080P|2K, aspect_ratio (16:9 default),
//  seed, enable_safety_checker, sync_mode.
//  Pricing: 480p $0.05/s, 768p $0.08/s, 1080p $0.16/s, 2K $0.32/s.
//  
//  NOTE: this is a VIDEO-to-video relight (source video in). The app's
//  'relight' bridge capability is currently IMAGE (next to iclight-v2), and
//  the video Relight clip-tool exists (clip-tools.ts id 'relight'). To match
//  the card ("relight, next to iclight-v2") without inventing a tool, this
//  manifest advertises the video 'relight' under the same capability id and
//  is dispatched from the video relight path.
// ═══════════════════════════════════════════════════════════════

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Relight's own settings — every field of fal's schema
 *  (fal-schemas/minimax__h3-max__relight.json, read 2026-12-09). The door owns `video_url`, `resolution` (the Size row:
 *  480P / 768P / 1080P / 2K) and `sync_mode`. */
/** CHANGE-CARDS-SETTINGS: 3D to Video's own settings (fal-schemas/minimax__h3-max__3d-to-video.json, read 2026-12-09).
 *  The door owns `video_url`, `prompt` (the card's words) and `resolution` (the Size row). */
const THREE_D_SETTINGS: CardSetting[] = [
    { kind: 'media', key: 'reference_image_urls', label: 'Look pictures', sendAs: 'reference_image_urls', media: 'image', max: 8, wire: 'list' },
    { kind: 'slider', key: 'max_generated_reference_images', label: 'New look pictures it may make', sendAs: 'max_generated_reference_images', min: 1, max: 8, step: 1, def: 2 },
    { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
];

const RELIGHT_SETTINGS: CardSetting[] = [
    { kind: 'media', key: 'reference_image_url', label: 'Lighting picture', sendAs: 'reference_image_url', media: 'image', max: 1, wire: 'one',
        required: 'Add the lighting picture — a sphere render showing the light you want (MiniMax Relight needs it).' },
    { kind: 'choice', key: 'aspect_ratio', label: 'Shape', sendAs: 'aspect_ratio', def: '16:9',
        choices: [{ value: 'adaptive', label: 'Same as the clip' }, ...['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'].map((v) => ({ value: v, label: v }))] },
    { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'seed', integer: true, advanced: true },
    { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
];

/** fal's relight sizes (verbatim enum "480P", "768P", "1080P", "2K"; "2K (1440p)") — the Size row's settings. */
function relightWireResolution(res?: string): '480P' | '768P' | '1080P' | '2K' {
    if (res === '480p') return '480P';
    if (res === '1080p') return '1080P';
    if (res === '1440p') return '2K';
    if (res === '4k') throw new Error('MiniMax H3 Max Relight makes at most 2K (1440p) — pick a smaller size (no silent downscale).');
    return '768P'; // fal's default; '720p' = its 768P setting
}

const minimaxH3MaxRelightControls: VideoControlsDescriptor = {
    durationsSec: [],
    resolutions: ['480p', '720p', '1080p', '1440p'] as Resolution[], // CHANGE-CARDS-SETTINGS: fal's 480P / 768P / 1080P / 2K
    aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 Max Relight (fal): relight an existing clip from a lighting-sphere image; output matches the source length (≤15s), up to 1080P.',
};

export const FAL_MINIMAX_H3_MAX_RELIGHT_MANIFEST: ProviderManifest = {
    id: 'fal-minimax-h3-max-relight',
    name: 'MiniMax H3 Max Relight',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3-max/relight'],
    description: 'MiniMax H3 Max Relight (by MiniMax) — change a clip\u2019s lighting from a lighting-sphere image, keeping subjects, motion and camera, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(45, 70%, 50%)',

    capabilities: ['relight'],
    priority: 2,

    resolutions: ['480p', '720p', '1080p', '1440p'] as Resolution[],
    wireVerified: false,
    aggregator: true,

    videoControls: minimaxH3MaxRelightControls,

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
            id: 'minimax-h3-max',
            name: 'MiniMax H3 Max Relight',
            sourceUrl: 'https://fal.ai/models/minimax/h3-max/relight/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 Max Relight (via fal.ai)',
            // CHANGE-CARDS-SETTINGS: "Change the lighting of an existing video" (fal) — the Relight card; 'video-to-video' so
            // the card's route-video run reaches this door (route() takes a picked door whose MODEL states it).
            capabilities: ['video-to-video', 'relight-video'],
            cardSettings: RELIGHT_SETTINGS,
            resolutions: ['480p', '720p', '1080p', '1440p'],
            costPerUnit: 0.08,
            unit: 'per-second',
            supportedFeatures: ['relight', 'seed'],
            supportedAspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const source = vidReq.sourceVideo;
        if (!source) {
            throw new Error('MiniMax H3 Max Relight needs a source video.');
        }
        // The lighting sphere render is required by the endpoint. It arrives as a
        // reference image on the request (the same slot iclight-v2 uses).
        const refImage = (providerOptions?.referenceImage as string | undefined)
            || vidReq.firstFrame
            || (req as unknown as { image?: string }).image;
        const endpoint = 'minimax/h3-max/relight';
        const resolution = relightWireResolution(vidReq.resolution as string | undefined);
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || '16:9';

        const body: Record<string, unknown> = {
            video_url: source,
            ...(refImage ? { reference_image_url: refImage } : {}),
            resolution,
            aspect_ratio: aspectRatio,
            enable_safety_checker: typeof providerOptions?.enableSafetyChecker === 'boolean'
                ? providerOptions.enableSafetyChecker as boolean : true,
            sync_mode: typeof providerOptions?.syncMode === 'boolean'
                ? providerOptions.syncMode as boolean : false,
            seed: typeof providerOptions?.seed === 'number'
                ? Math.floor(providerOptions.seed as number)
                : Math.floor(Math.random() * 2147483647),
        };

        // CHANGE-CARDS-SETTINGS: the card's settings LAST (its Lighting picture is required there — said before sending).
        if (providerOptions?.cardSettings !== undefined) applyCardSettings(body, 'MiniMax H3 Max Relight', RELIGHT_SETTINGS, providerOptions.cardSettings);
        if (!body.reference_image_url) {
            throw new Error('MiniMax H3 Max Relight needs a lighting-sphere reference image.');
        }

        body._endpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: makeResponseTransformer('fal-minimax-h3-max-relight', 'minimax-h3-max', 'minimax/h3-max/relight'),
    responseType: 'json',
    asyncLifecycle: falQueueLifecycle(),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('minimax/h3-max/relight', durationSec, resolution);
        return { min: cost, max: cost, unit: `~source length (minimax/h3-max/relight)` };
    },

    errorMapper: mapFalError,
};

// ═══════════════════════════════════════════════════════════════
//  6 — MiniMax H3 Max Camera Controls  (character-angle / "angles")
//  Endpoint: minimax/h3-max/camera-controls
//  Inputs: image_url (required, first frame), prompt (defaults to a
//  frozen-scene camera-only prompt), duration int 5..15, resolution
//  480P|768P|1080P (default 480P), seed, enable_safety_checker, sync_mode,
//  prompt_expansion_mode (balanced|quality), camera_trajectory
//  (list of {time, distance, azimuth, elevation}).
//  Pricing (promo): 480p $0.0125/s, 768p $0.02/s, 1080p $0.04/s.
// ═══════════════════════════════════════════════════════════════

const minimaxH3MaxCameraControls: VideoControlsDescriptor = {
    durationsSec: [5, 6, 8, 10, 12, 15],
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: [],
    supportsLastFrame: false,
    supportsCameraMotion: true,
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 Max Camera Controls (fal): orbit/elevate/dolly a still via camera_trajectory keyframes, 5–15s, up to 1080P.',
};

export const FAL_MINIMAX_H3_MAX_CAMERA_MANIFEST: ProviderManifest = {
    id: 'fal-minimax-h3-max-camera',
    name: 'MiniMax H3 Max Camera',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3-max/camera-controls'],
    description: 'MiniMax H3 Max Camera Controls (by MiniMax) — turn a still into a video with precise keyframed camera orbit/elevation/distance, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(200, 60%, 50%)',

    capabilities: ['character-angle'],
    priority: 2,

    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: false,
    aggregator: true,

    videoControls: minimaxH3MaxCameraControls,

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
            id: 'minimax-h3-max',
            name: 'MiniMax H3 Max Camera',
            sourceUrl: 'https://fal.ai/models/minimax/h3-max/camera-controls/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 Max Camera Controls (via fal.ai)',
            costPerUnit: 0.02,
            unit: 'per-second',
            supportedFeatures: ['character-angle', 'camera-motion', 'prompt-expansion', 'seed'],
            supportedAspectRatios: [],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const image = vidReq.firstFrame || (req as unknown as { image?: string }).image;
        if (!image) {
            throw new Error('MiniMax H3 Max Camera Controls needs a source image (the first frame).');
        }

        const endpoint = 'minimax/h3-max/camera-controls';
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(5, Math.min(15, Math.round(durationSec)));
        const resolution = toTurboWireResolution(vidReq.resolution as string | undefined);

        const pemRaw = providerOptions?.promptExpansionMode as string | undefined;
        // camera-controls llms.txt: only 'balanced' | 'quality'. No 'disabled' value exists here,
        // so the Prompt-rewrite row is intentionally NOT offered on this endpoint (no real off switch).
        const promptExpansionMode = pemRaw === 'quality' ? 'quality' : 'balanced';

        const body: Record<string, unknown> = {
            image_url: image,
            duration: dur,
            resolution,
            prompt_expansion_mode: promptExpansionMode,
            enable_safety_checker: typeof providerOptions?.enableSafetyChecker === 'boolean'
                ? providerOptions.enableSafetyChecker as boolean : true,
            sync_mode: typeof providerOptions?.syncMode === 'boolean'
                ? providerOptions.syncMode as boolean : false,
            seed: typeof providerOptions?.seed === 'number'
                ? Math.floor(providerOptions.seed as number)
                : Math.floor(Math.random() * 2147483647),
        };
        if (req.prompt) body.prompt = req.prompt;

        // camera_trajectory: ordered {time, distance, azimuth, elevation} keyframes.
        const trajectory = providerOptions?.cameraTrajectory as
            Array<{ time: number; distance: number; azimuth: number; elevation: number }> | undefined;
        if (trajectory && trajectory.length) body.camera_trajectory = trajectory;

        body._endpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: makeResponseTransformer('fal-minimax-h3-max-camera', 'minimax-h3-max'),
    responseType: 'json',
    asyncLifecycle: falQueueLifecycle(),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('minimax-h3-max', durationSec, resolution);
        return { min: cost, max: cost, unit: `${durationSec}s × $0.08/sec (minimax-h3-max camera, 768p base)` };
    },

    errorMapper: mapFalError,
};

// ═══════════════════════════════════════════════════════════════
//  7 — MiniMax H3 Max 3D to Video  (video-to-video — EXISTING tool)
//  Endpoint: minimax/h3-max/3d-to-video
//  AXON OWNER CHANGE (overrides body line 32): this endpoint IS this card —
//  it joins the EXISTING Video-to-video tool as another model (no new screen).
//  director is DROPPED for good.
//
//  Schema (openapi queue schema, read 2026-10-21):
//    video_url (required, Blender/previs clip ≤15s, ≤32 shots, HTTPS URL)
//    prompt (optional — what the proxies represent / how they move)
//    reference_image_urls (optional, ≤8 — environment/subject/interior refs)
//    max_generated_reference_images (int 1..8, default 2 — NEW images when no refs)
//    resolution enum 480P|768P|1080P (default 768P)
//    enable_safety_checker (default true)
//    NOTE: no duration / aspect_ratio / seed / sync_mode — duration is taken
//    automatically from the source video.
//  Pricing: 480p $0.05/s, 768p $0.08/s, 1080p $0.16/s (min 5s) + ref tokens.
// ═══════════════════════════════════════════════════════════════

const minimaxH3Max3dToVideoControls: VideoControlsDescriptor = {
    durationsSec: [],
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: [],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 Max 3D to Video (fal): Blender/previs clip (≤15s) → photoreal video. Duration follows the source; up to 8 reference images; 480P/768P/1080P.',
};

export const FAL_MINIMAX_H3_MAX_3D_MANIFEST: ProviderManifest = {
    id: 'fal-minimax-h3-max-3d',
    name: 'MiniMax H3 Max 3D to Video',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3-max/3d-to-video'],
    description: 'MiniMax H3 Max 3D to Video (by MiniMax) — turn Blender renders and 3D previs into photorealistic video (duration follows the source clip), via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(270, 55%, 55%)',

    capabilities: ['video-to-video'],
    priority: 2,

    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: false,
    aggregator: true,

    videoControls: minimaxH3Max3dToVideoControls,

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
            id: 'minimax-h3-max',
            name: 'MiniMax H3 Max 3D to Video',
            sourceUrl: 'https://fal.ai/models/minimax/h3-max/3d-to-video/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 Max 3D to Video (via fal.ai)',
            // CHANGE-CARDS-SETTINGS: "Turn Blender renders and 3D previs into photorealistic video" (fal) — Restyle's
            // Layout to Render.
            capabilities: ['video-to-video', 'restyle-video'],
            cardSettings: THREE_D_SETTINGS,
            costPerUnit: 0.08,
            unit: 'per-second',
            supportedFeatures: ['video-to-video', '3d-to-video', 'reference-images'],
            supportedAspectRatios: [],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const source = vidReq.sourceVideo || (req as unknown as { videoUrl?: string }).videoUrl;
        if (!source) {
            throw new Error('MiniMax H3 Max 3D to Video needs a source clip (Blender render / 3D previs).');
        }

        const endpoint = 'minimax/h3-max/3d-to-video';
        const resolution = toTurboWireResolution(vidReq.resolution as string | undefined);

        const body: Record<string, unknown> = {
            video_url: source,
            resolution,
            enable_safety_checker: typeof providerOptions?.enableSafetyChecker === 'boolean'
                ? providerOptions.enableSafetyChecker as boolean : true,
        };
        // prompt is optional on the wire.
        if (req.prompt) body.prompt = req.prompt;

        // reference_image_urls: ≤8 (the endpoint caps at 8 — reject loudly, never silently drop).
        const refImages = providerOptions?.referenceImageUrls as string[] | undefined;
        if (refImages && refImages.length) {
            if (refImages.length > 8) {
                throw new Error(`MiniMax H3 Max 3D to Video accepts at most 8 reference images (got ${refImages.length}).`);
            }
            body.reference_image_urls = refImages;
        }

        // max_generated_reference_images: int 1..8, default 2.
        const maxGenRaw = providerOptions?.maxGeneratedReferenceImages as number | undefined;
        if (typeof maxGenRaw === 'number') {
            const clamped = Math.max(1, Math.min(8, Math.round(maxGenRaw)));
            body.max_generated_reference_images = clamped;
        }

        // CHANGE-CARDS-SETTINGS: the card's settings LAST, fal's own names.
        if (providerOptions?.cardSettings !== undefined) applyCardSettings(body, 'MiniMax H3 Max 3D to Video', THREE_D_SETTINGS, providerOptions.cardSettings);

        body._endpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: makeResponseTransformer('fal-minimax-h3-max-3d', 'minimax-h3-max'),
    responseType: 'json',
    asyncLifecycle: falQueueLifecycle(),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('minimax-h3-max', durationSec, resolution);
        return { min: cost, max: cost, unit: `~source length × $0.08/sec (minimax-h3-max 3d-to-video, 768p base)` };
    },

    errorMapper: mapFalError,
};
