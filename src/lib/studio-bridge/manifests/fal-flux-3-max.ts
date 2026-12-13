/* ═══════════════════════════════════════════════════════════════
   fal-flux-3-max.ts — FLUX 3 Max Studio Bridge manifest.

   Provider:  fal.ai (Black Forest Labs FLUX 3 Max via fal)
   Key:       FAL_KEY
   Capabilities: text-to-video, image-to-video, keyframed-start-end, keyframed-multi

   Structural base copied from fal-minimax-h3.ts / fal-flux3.ts (same fal
   queue submit/poll/response lifecycle, FAL_KEY injectAuth, _endpoint marker).

   Endpoints (queue.fal.run) — AXON-SPECIFIED (owner change 2026-10-21):
     - blackforestlabs/flux-3-max/text-to-video     (prompt only)
     - blackforestlabs/flux-3-max/image-to-video    (image_url + optional end_image_url)
     - blackforestlabs/flux-3-max/keyframes-to-video (keyframes: up to 10 {image_url, frame_index})

   VERIFIED SPECS (fal.ai/models/blackforestlabs/flux-3-max/<endpoint>/llms.txt, 2026-10-21):
     - duration 5..20 whole seconds (default 5)
     - resolution '720p' | '1080p' (default 720p)  ← ONLY these two
     - aspect_ratio auto|21:9|2:1|16:9|4:3|1:1|3:4|9:16 (default auto)
     - generate_audio boolean (default true) — native audio
     - reasoning_level 'low' | 'high' (default high — model expands the prompt)
     - seed integer (random when omitted)
     - keyframes: up to 10, unique frame_index values
     - Pricing: promo $0.0425/s @720p, $0.0725/s @1080p (through 2026-11-07);
       afterwards $0.17/s @720p, $0.29/s @1080p.

   HOUSE LAW: the exact resolution the user picks must reach the model. fal
   rejects anything outside '720p'|'1080p'; we throw a LOUD error instead of
   silently downscaling a 4K request to 1080p.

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
import { validateFalKey } from '../fal-key-check';
import { videoCostUsd } from '../video-pricing';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { sizeText } from '../pixel-table';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapFlux3MaxError(status: number, body?: string): MappedError {
    // FIRST: fal's content check refusing the shot is NOT a broken key/engine
    // (card AD-13) — plain sentence + kind:'content-blocked' + the raw detail.
    const blocked = falContentBlockMapping(status, body, 'FLUX 3 Max');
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
        userMessage: `FLUX 3 Max error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Resolution: user's pick → wire enum, or LOUD error ───
// Only '720p' | '1080p' exist on FLUX 3 Max. Anything else (1440p/4k/480p)
// is a loud failure — never a silent downscale that lies about the render.
function toWireResolution(res?: string): '720p' | '1080p' {
    if (!res) return '720p';
    if (res === '720p') return '720p';
    if (res === '1080p') return '1080p';
    throw new Error(
        `FLUX 3 Max only makes two sizes: ${sizeText('fal-flux-3-max', 'flux-3-max', '720p', '16:9')} (16:9) ` +
        `or its larger size (${sizeText('fal-flux-3-max', 'flux-3-max', '1080p', '16:9')}) — the size you picked is not available. ` +
        `Pick one of those (no silent downscale).`,
    );
}

// ─── Endpoint Resolution ───
// keyframed-multi (multiple keyframes w/ frame_index) OR keyframed-start-end
// (first + optional last) → keyframes-to-video. i2v first frame → image-to-video.
// else text-to-video.
function resolveEndpoint(req: GenerationRequest): string {
    const vidReq = req as VideoGenerationRequest;
    const keyframes = (req as unknown as Record<string, unknown>).keyframes;
    if (req.capability === 'keyframed-multi' || (Array.isArray(keyframes) && keyframes.length > 0)) {
        return 'blackforestlabs/flux-3-max/keyframes-to-video';
    }
    if (vidReq.firstFrame || req.capability === 'image-to-video') {
        return 'blackforestlabs/flux-3-max/image-to-video';
    }
    return 'blackforestlabs/flux-3-max/text-to-video';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const flux3MaxVideoControls: VideoControlsDescriptor = {
    // Whole seconds 5..20 — fal's DurationEnum allows EVERY whole second
    // (docs 2026-10-21: 5,6,7,...,20). The old list skipped 11/13/14/16-19
    // and silently hid legal lengths from the panel.
    durationsSec: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
    // ONLY 720p/1080p — the wire rejects everything else.
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: ['auto', '21:9', '2:1', '16:9', '4:3', '1:1', '3:4', '9:16'],
    // i2v supports first + optional last frame; keyframes-to-video up to 10.
    supportsLastFrame: true,
    supportsCameraMotion: false,
    // generate_audio boolean, default true (native audio).
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'FLUX 3 Max (fal): BFL post-trained FLUX 3, 5–20s, 720p/1080p ONLY, native audio (generate_audio), reasoning_level low|high (default high). T2V / I2V (first+last frame) / keyframes (up to 10).',
};

/* ─── Manifest ─── */

export const FAL_FLUX_3_MAX_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-flux-3-max',
    // House law: display name = the maker's official name, exactly.
    name: 'FLUX 3 Max', // maker's official name; maker (Black Forest Labs) in the description, key under fal.ai
    organization: 'fal.ai',
    falEndpoints: ['blackforestlabs/flux-3-max/image-to-video', 'blackforestlabs/flux-3-max/keyframes-to-video', 'blackforestlabs/flux-3-max/text-to-video'],
    description: 'FLUX 3 Max — BFL frontier native-audio text/image/keyframes-to-video, 5–20s, 720p/1080p, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(0, 0%, 12%)',

    // ── Capabilities ──
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'keyframed-multi'],
    // priority 1 = first choice among video providers (owner directive 2026-10-21).
    priority: 1,

    // ── Resolution + Wire Verification ──
    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: true,    // proven 2026-10-22: real in-app clip on the owner key (Klotho First)
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: flux3MaxVideoControls,

    // ── Auth ──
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

    // ── Models ──
    models: [
        {
            id: 'flux-3-max',
            name: 'FLUX 3 Max',
            sourceUrl: 'https://docs.bfl.ml/flux_3/flux3_video.md',
            checkedAt: '2026-11-24',
            technicalName: 'Black Forest Labs FLUX 3 Max (via fal.ai)',
            costPerUnit: 0.17,   // post-promo 720p rate; promo is $0.0425/s
            unit: 'per-second',
            supportedFeatures: [
                'text-to-video', 'image-to-video', 'keyframed-start-end', 'keyframed-multi',
                'native-audio', 'prompt-rewrite', 'reasoning-level', 'seed',
            ],
            supportedAspectRatios: ['auto', '21:9', '2:1', '16:9', '4:3', '1:1', '3:4', '9:16'],
        },
    ],

    // ── Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        // Whole seconds, clamped to the real 5..20 window.
        const dur = Math.max(5, Math.min(20, Math.round(durationSec)));
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || 'auto';
        // Throws loudly on anything outside 720p/1080p.
        const resolution = toWireResolution(vidReq.resolution as string | undefined);

        // Every llms.txt input is a real, overridable setting:
        //  - generate_audio: default true; providerOptions.generateAudio overrides.
        //  - reasoning_level: default 'low' (owner 2026-10-22 — least rewriting of
        //    our prompt); providerOptions.promptRewrite ('low'|'high') overrides
        //    (legacy alias: providerOptions.reasoningLevel).
        //  - seed: providerOptions.seed when the user pinned one, else random.
        // video-router's shotProviderOptions() forwards req.generateAudio →
        // providerOptions.generateAudio, so read it there (never process.env,
        // never a hidden constant the UI can't reach).
        const generateAudio = typeof providerOptions?.generateAudio === 'boolean'
            ? providerOptions.generateAudio as boolean
            : true;

        // Panel sends providerOptions.promptRewrite ('low'|'high'); older callers sent
        // reasoningLevel. Read both. Unset = 'low' — the panel's own default (least
        // rewriting of our prompt), never fal's 'high' default. A bad value falls back
        // to 'low', not 'high'.
        const reasoningRaw = (providerOptions?.promptRewrite ?? providerOptions?.reasoningLevel) as string | undefined;
        const reasoningLevel = reasoningRaw === 'high' ? 'high' : 'low';

        const seed = typeof providerOptions?.seed === 'number'
            ? Math.floor(providerOptions.seed as number)
            : Math.floor(Math.random() * 2147483647);

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            resolution,
            aspect_ratio: aspectRatio,
            duration: dur,
            generate_audio: generateAudio,
            reasoning_level: reasoningLevel,
            seed,
        };

        if (endpoint.endsWith('keyframes-to-video')) {
            // Keyframes: up to 10 {image_url, frame_index}. Build from the
            // explicit keyframes list when present, else from first/last frames.
            const rawKeyframes = (req as unknown as Record<string, unknown>).keyframes as
                { image_url?: string; frame_index?: number }[] | undefined;
            let keyframes: { image_url: string; frame_index: number }[];
            if (Array.isArray(rawKeyframes) && rawKeyframes.length > 0) {
                keyframes = rawKeyframes
                    .filter(k => typeof k?.image_url === 'string' && k.image_url)
                    .map(k => ({ image_url: k.image_url as string, frame_index: Math.max(0, Math.floor(k.frame_index ?? 0)) }));
            } else {
                const fps = vidReq.fps ?? 24;
                keyframes = [];
                if (vidReq.firstFrame) keyframes.push({ image_url: vidReq.firstFrame, frame_index: 0 });
                if (vidReq.lastFrame) keyframes.push({ image_url: vidReq.lastFrame, frame_index: Math.max(1, Math.round(dur * fps) - 1) });
            }
            if (keyframes.length === 0) {
                throw new Error('FLUX 3 Max keyframes-to-video needs at least one keyframe image.');
            }
            if (keyframes.length > 10) {
                throw new Error(`FLUX 3 Max keyframes-to-video accepts at most 10 keyframes (got ${keyframes.length}).`);
            }
            body.keyframes = keyframes;
        } else if (endpoint.endsWith('image-to-video')) {
            if (!vidReq.firstFrame) {
                throw new Error('FLUX 3 Max image-to-video needs a first frame image.');
            }
            body.image_url = vidReq.firstFrame;
            // Optional last frame → end_image_url (first+last transition).
            if (vidReq.lastFrame) {
                body.end_image_url = vidReq.lastFrame;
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

    // ── Response Transformer ──
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const result = raw as { video?: { url: string } };
        if (!result?.video?.url) {
            throw new Error('FLUX 3 Max returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        return {
            provider: 'fal-flux-3-max',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('flux-3-max', durationSec, resolution),
            metadata: { model: 'flux-3-max', durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    // All fal queue traffic goes through fal-queue.ts (the ONE fal door) —
    // no hand-written queue.fal.run fetches here.
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody)
                || 'blackforestlabs/flux-3-max/text-to-video';

            const queue = falQueue(key, endpoint);
            const handle = await queue.submit(reqBody);

            console.log(`[fal-flux-3-max] Submit OK — request_id=${handle.requestId}, endpoint=${endpoint}`);

            // Two channels the poller needs: the status/result URLs and the
            // request id (so cancel can be re-issued outside this process).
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
                // Re-derive the status URL from the request id so a stale URL in
                // the poll token can never wedge the poll.
                data = await queue.status(requestId);
            } catch (e) {
                // Transient poll blips are normal — stay not-done so the job
                // survives, but surface a persistent failure so it's observable.
                console.warn(`[fal-flux-3-max] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }

            const resolvedResponseUrl = data.responseUrl || responseUrlFromToken;

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`FLUX 3 Max generation failed: ${data.errorDetail || 'Unknown'}`);
            }

            if (data.status === 'COMPLETED') {
                const resultUrl = data.responseUrl || resolvedResponseUrl;

                // Fetch the result with retry (fal can transiently 4xx right after
                // COMPLETED). Surface the verbatim upstream body + the failing url.
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) {
                        await new Promise(r => setTimeout(r, attempt * 2000));
                    }
                    try {
                        return { done: true, result: await queue.result(requestId) };
                    } catch (e) {
                        if (e instanceof ProviderJobFailedError) throw e; // SHIP R-8: fal refused the job for good — never retried
                        lastErr = (e as Error).message;
                        console.warn(`[fal-flux-3-max] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                    }
                }

                throw new Error(`FLUX 3 Max result fetch failed: ${lastErr} (url: ${resultUrl})`);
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
    },

    // ── Cost Estimator ──
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('flux-3-max', durationSec, resolution);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $0.17/sec (flux-3-max, 720p base)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapFlux3MaxError,
};

export default FAL_FLUX_3_MAX_MANIFEST;
