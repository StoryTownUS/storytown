/* ═══════════════════════════════════════════════════════════════
   fal-kling-v3.ts — Kling 3.0 Pro Studio Bridge manifest (via fal.ai).

   Provider:  fal.ai (Kuaishou Kling 3.0 Pro via fal)
   Key:       FAL_KEY
   Capabilities: text-to-video, image-to-video, keyframed-start-end

   Structural base copied from fal-kling.ts (Kling v2.6) — same fal async
   queue submit/poll lifecycle and `Authorization: Key <key>` injectAuth.

   Endpoints (queue.fal.run) — AXON-SPECIFIED (card 2026-10-21):
     - fal-ai/kling-video/v3/pro/text-to-video
     - fal-ai/kling-video/v3/pro/image-to-video   (start_image_url + optional end_image_url)
   (v3 also has /pro/motion-control and /pro/reference-to-video — NOT in this card.)

   VERIFIED SPECS (fal.ai/models/fal-ai/kling-video/v3/pro/<endpoint>/llms.txt
                    + queue openapi.json, 2026-10-21):
     - duration STRING enum, whole seconds 1..15 (default "5"). We expose 3..15.
     - resolution: NONE on fal (output is 1080p; real run 2026-11-06).
     - aspect_ratio 16:9 | 9:16 | 1:1.
     - generate_audio boolean (default true) — native synced audio.
     - prompt OR multi_prompt (list of {prompt, duration}) — never both.
     - shot_type 'customize' | 'intelligent' (multi-shot mode).
     - negative_prompt (default "blur, distort, and low quality").
     - cfg_scale float 0..1 (default 0.5).
     - enable_safety_checker boolean (default true).
     - i2v: start_image_url required; end_image_url optional (first→last).
     - elements (list) — character/object elements; list-only this pass.
     - Output: { video: { url, content_type, file_name, file_size } }.
     - Pricing: $0.112/s audio OFF, $0.168/s audio ON, $0.196/s (audio + voice control).

   NOTE magnitude: v3 duration is a 1..15 STRING enum, unlike v2.6's {5,10} ONLY.
   Endpoint 404/.caution: v2.6 already carries the '5'|'10' rule; v3 does not.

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
import { sizeText } from '../pixel-table';
import { ProviderJobFailedError } from '../provider-job-failed';
import { refsOf, refsByEntity } from '../reference-wire';

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapKlingV3Error(status: number, body?: string): MappedError {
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
        userMessage: `Kling 3.0 Pro error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Endpoint Resolution ───
// text-to-video vs image-to-video (i2v also carries keyframed-start-end).
function resolveEndpoint(req: GenerationRequest): string {
    if (req.capability === 'text-to-video') {
        return 'fal-ai/kling-video/v3/pro/text-to-video';
    }
    // image-to-video AND keyframed-start-end both use the i2v endpoint.
    return 'fal-ai/kling-video/v3/pro/image-to-video';
}

// ─── Duration ───
// v3 accepts whole seconds 1..15 (STRING on the wire). The app exposes 3..15,
// so clamp to that window and send as a string (v2.6's {5,10} snap does NOT apply).
function klingV3Duration(seconds: number): string {
    const n = Math.max(3, Math.min(15, Math.round(seconds)));
    return String(n);
}

// ─── Resolution: user's pick → wire, or LOUD error (no silent downscale) ───
/** Real run 2026-11-06 (Axon): fal's Kling 3.0 Pro has NO resolution input (llms.txt lists none)
 *  — a "720p" request came back 1920x1080 at the same per-second price. So the menu offers 1080p
 *  only and the field is not sent. 4k etc. still fail loudly. */
function toWireResolution(res?: string): '1080p' {
    if (!res || res === '1080p' || res === '720p') return '1080p';
    throw new Error(
        `Kling 3.0 Pro makes ${sizeText('fal-kling-v3', 'kling-v3.0-pro', '1080p', '16:9')} (16:9) only — the size you picked is not available (no silent change).`,
    );
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ║  AXON-VERIFIED against official fal.ai kling-video/v3/pro docs 2026-10-21. ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const klingV3VideoControls: VideoControlsDescriptor = {
    // v3 pro: any whole second 3..15 (string on the wire).
    durationsSec: [3, 4, 5, 6, 7, 8, 9, 10, 12, 15],
    resolutions: ['1080p'] as Resolution[],   // fal renders 1080p only (real run 2026-11-06)
    aspectRatios: ['16:9', '9:16', '1:1'],
    // Image-to-video accepts an optional end_image_url (last frame).
    supportsLastFrame: true,
    // Director-level camera is PROMPT-only — no API param → hide the row.
    supportsCameraMotion: false,
    // fal generate_audio boolean, default true (native synced audio).
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'Kling 3.0 Pro (fal): 3–15s, 720p/1080p, native synced audio, multi-shot (shot_type customize|intelligent), negative_prompt, cfg_scale; start + optional end frame.',
};

/* ─── Manifest ─── */

export const falKlingV3Manifest: ProviderManifest = {
    // ── Identity ──
    id: 'fal-kling-v3',
    // House law: display name = the maker's official name, exactly.
    name: 'Kling 3.0 Pro', // maker's official name; maker (Kuaishou) in the description, key under fal.ai
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/kling-video/v3/pro/image-to-video', 'fal-ai/kling-video/v3/pro/text-to-video'],
    description: 'Kling 3.0 Pro — top-tier cinematic T2V/I2V with native audio and multi-shot support, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(340, 60%, 50%)',

    // ── Capabilities ──
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 2,

    // ── Resolution + Wire Verification ──
    resolutions: ['1080p'] as Resolution[],   // fal renders 1080p only (real run 2026-11-06)
    wireVerified: true, // PROVEN 2026-11-06 (Axon S7b): fal key only — real 3s 1080p video with sound, 142s
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: klingV3VideoControls,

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
            id: 'kling-v3.0-pro',
            i2vShapeFromImage: true,   // i2v takes no aspect_ratio — the first frame sets the shape (fal openapi 2026-11-16)
            name: 'Kling 3.0 Pro',
            sourceUrl: 'https://kling.ai/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'Kuaishou Kling 3.0 Pro (via fal.ai)',
            costPerUnit: 0.168,   // audio-ON rate; $0.112/s audio off
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'native-audio', 'multi-shot'],
            supportedAspectRatios: ['16:9', '9:16', '1:1'],
            // VIDEO REFS: `elements` lives on the i2v endpoint only (t2v has none). One element per
            // character: frontal_image_url + reference_image_urls (1–3). fal publishes no element cap.
            referenceImages: {
                field: 'elements',
                jobs: ['image-to-video', 'keyframed-start-end'],
                sourceUrl: 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/kling-video/v3/pro/image-to-video',
            },
        },
    ],

    // ── Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const duration = klingV3Duration(durationSec);
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || '16:9';
        const resolution = toWireResolution(vidReq.resolution as string | undefined);

        // Every llms.txt input is a real, overridable setting:
        //  - generate_audio: default true; providerOptions.generateAudio overrides.
        //  - shot_type: default 'customize'; providerOptions.shotType overrides.
        //  - negative_prompt: default fal's; providerOptions.negativePrompt overrides.
        //  - cfg_scale: default 0.5; providerOptions.cfgScale overrides (clamped 0..1).
        //  - enable_safety_checker: default true; providerOptions.enableSafetyChecker overrides.
        const generateAudio = typeof providerOptions?.generateAudio === 'boolean'
            ? providerOptions.generateAudio as boolean
            : true;

        const shotRaw = providerOptions?.shotType as string | undefined;
        const shotType = shotRaw === 'intelligent' || shotRaw === 'customize' ? shotRaw : 'customize';

        const negRaw = typeof providerOptions?.negativePrompt === 'string'
            ? providerOptions.negativePrompt as string
            : undefined;

        const cfgRaw = typeof providerOptions?.cfgScale === 'number'
            ? providerOptions.cfgScale as number
            : undefined;
        const cfgScale = cfgRaw === undefined ? 0.5 : Math.max(0, Math.min(1, cfgRaw));

        const safety = typeof providerOptions?.enableSafetyChecker === 'boolean'
            ? providerOptions.enableSafetyChecker as boolean
            : true;

        const body: Record<string, unknown> = {
            duration,                 // STRING whole-seconds
            // i2v has NO aspect_ratio (openapi 2026-11-16): the start frame sets the shape (i2vShapeFromImage).
            ...(req.capability === 'text-to-video' ? { aspect_ratio: aspectRatio } : {}),
            generate_audio: generateAudio,
            shot_type: shotType,
            cfg_scale: cfgScale,
            enable_safety_checker: safety,
        };
        // negative_prompt: only send when the caller set one (fal default otherwise).
        if (negRaw !== undefined) body.negative_prompt = negRaw;

        // prompt OR multi_prompt (never both). multi_prompt = multi-shot.
        const multiPromptRaw = (req as unknown as Record<string, unknown>).multiPrompt as
            { prompt?: string; duration?: string | number }[] | undefined;
        if (req.capability === 'text-to-video' && Array.isArray(multiPromptRaw) && multiPromptRaw.length > 0) {
            body.multi_prompt = multiPromptRaw
                .filter(mp => typeof mp?.prompt === 'string' && mp.prompt)
                .map(mp => ({
                    prompt: mp.prompt as string,
                    duration: String(Math.max(1, Math.min(15, Math.round(Number(mp.duration ?? 5))))),
                }));
            if ((body.multi_prompt as unknown[]).length === 0) {
                delete body.multi_prompt;
                body.prompt = req.prompt || '';
            }
        } else {
            body.prompt = req.prompt || '';
        }

        // Image-to-video / keyframed: first frame → start_image_url (required).
        if (videoReqNeedsImage(endpoint)) {
            if (!vidReq.firstFrame) {
                throw new Error('Kling 3.0 Pro image-to-video needs a start frame image.');
            }
            body.start_image_url = vidReq.firstFrame;
            // Optional last frame → end_image_url (first→last transition).
            if (vidReq.lastFrame) {
                body.end_image_url = vidReq.lastFrame;
            }
        }

        // VIDEO REFS → `elements`: one per Story Bible entry. frontal = its picture; reference_image_urls
        // = its wardrobe (fal needs 1–3 there, so a picture-only entry repeats its frontal). The prompt
        // names each as @ElementN (fal's own syntax).
        const groups = refsByEntity(refsOf(vidReq, 'Kling 3.0 Pro'));
        if (groups.length) {
            if (!videoReqNeedsImage(endpoint)) {
                throw new Error('Kling 3.0 Pro takes reference pictures only on picture → video shots. Nothing was sent.');
            }
            body.elements = groups.map(g => ({
                frontal_image_url: g.urls[0],
                reference_image_urls: g.urls.length > 1 ? g.urls.slice(1, 4) : [g.urls[0]],
            }));
            if (typeof body.prompt === 'string') {
                body.prompt = `${body.prompt} ${groups.map((g, i) => `${g.label} is @Element${i + 1}.`).join(' ')}`.trim();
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
            throw new Error('Kling 3.0 Pro returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        return {
            provider: 'fal-kling-v3',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('kling-v3.0-pro', durationSec, resolution),
            metadata: { model: 'kling-v3.0-pro', durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    // All fal queue traffic goes through fal-queue.ts (the ONE fal door) —
    // no hand-written queue.fal.run fetches here.
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody)
                || 'fal-ai/kling-video/v3/pro/text-to-video';

            const queue = falQueue(key, endpoint);
            const handle = await queue.submit(reqBody);

            console.log(`[fal-kling-v3] Submit OK — request_id=${handle.requestId}, endpoint=${endpoint}`);

            // Poll token carries BOTH channels the poller needs — the status /
            // result URLs, the request id, and the registered endpoint (so the
            // separate cancel call in the API route can target the right one).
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
                console.warn(`[fal-kling-v3] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }

            const resolvedResponseUrl = data.responseUrl || responseUrlFromToken;

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`Kling 3.0 Pro generation failed: ${data.errorDetail || 'Unknown'}`);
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
                        console.warn(`[fal-kling-v3] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                    }
                }

                throw new Error(`Kling 3.0 Pro result fetch failed: ${lastErr} (url: ${resultUrl})`);
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            // jobId = `<requestId>|<endpoint registered on submit>` — cancel on
            // that SAME endpoint (the old code hardcoded text-to-video, which
            // made every i2v cancel a no-op).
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
        const cost = videoCostUsd('kling-v3.0-pro', durationSec, resolution);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $0.168/sec (kling-v3.0-pro, audio on)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapKlingV3Error,
};

// Whether the resolved endpoint requires a start image (i2v / keyframed).
function videoReqNeedsImage(endpoint: string): boolean {
    return endpoint.endsWith('/image-to-video');
}

export default falKlingV3Manifest;
