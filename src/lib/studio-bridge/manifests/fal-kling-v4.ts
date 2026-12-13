/* ═══════════════════════════════════════════════════════════════
   fal-kling-v4.ts — Kling 4.0 and Kling 4.0 Flash Studio Bridge manifests (via fal.ai).

   TWO DIFFERENT MODELS, two manifests, never substituted for each other:
     - fal-kling-v4        → Kling 4.0        (kling/v4/text-to-video, kling/v4/image-to-video)
     - fal-kling-v4-flash  → Kling 4.0 Flash  (kling/v4/flash/text-to-video, kling/v4/flash/image-to-video)
   Structure copied from fal-kling-v3.ts (fal queue submit/poll via fal-queue.ts).

   VERIFIED SPECS (fal.ai/models/<endpoint>/llms.txt + queue openapi.json, 2026-11-06):
   Kling 4.0:
     - duration INTEGER 3..30 (default 5); resolution 720p | 1080p (default 1080p)
     - t2v: prompt OR multi_prompt; aspect_ratio 16:9 | 9:16 | 1:1 | 21:9
     - i2v: start_image_url (required), end_image_url (optional last frame),
       middle_image_urls (optional, ≤8 ordered keyframes — NOT wired this pass),
       prompt optional, NO aspect_ratio (follows the image)
     - no generate_audio / negative_prompt / cfg_scale inputs exist on v4.
     - Price (llms.txt): $0.157/s at 720p, $0.235/s at 1080p.
   Kling 4.0 Flash:
     - duration INTEGER 3..20 (default 5); resolution 720p ONLY
     - t2v: prompt (required), aspect_ratio 16:9 | 9:16 | 1:1 | 21:9
     - i2v: start_image_url (required), prompt optional.
       "Flash does not take an end frame." → NO keyframed-start-end.
     - Price: $0.094/s (fal pricing API, Axon catalog check 2026-11-06).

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
    Capability,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { videoCostUsd } from '../video-pricing';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { ProviderJobFailedError } from '../provider-job-failed';
import { refsOf } from '../reference-wire';

interface KlingV4Spec {
    id: 'fal-kling-v4' | 'fal-kling-v4-flash';
    modelId: 'kling-v4' | 'kling-v4-flash';
    name: string;
    /** The maker's page the name was read on + date (ModelSpec.sourceUrl/checkedAt, model-names-docs). */
    sourceUrl: string;
    checkedAt: string;
    base: string;                     // fal endpoint prefix
    maxSec: number;
    resolutions: Array<'720p' | '1080p'>;
    defaultRes: '720p' | '1080p';
    endFrame: boolean;                // documented end_image_url?
    capabilities: Capability[];
    priceNote: string;
    priority: number;
    description: string;
}

const T2V_ASPECTS = ['16:9', '9:16', '1:1', '21:9'];

function mapError(name: string) {
    return (status: number, body?: string): MappedError => {
        const bl = (body || '').toLowerCase();
        if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired.', retryable: false };
        if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait and retry.', retryable: true };
        if (status === 402 || bl.includes('insufficient') || bl.includes('credit')) {
            return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits.', retryable: false };
        }
        return { category: 'unknown', userMessage: `${name} error (${status}): ${(body || '').slice(0, 200)}`, retryable: status >= 500 };
    };
}

function po(req: GenerationRequest): Record<string, unknown> | undefined {
    return (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
}

function buildKlingV4Manifest(spec: KlingV4Spec): ProviderManifest {
    const durationSec = (req: GenerationRequest): number => {
        const v = req as VideoGenerationRequest;
        const raw = v.duration ?? (po(req)?.durationSec as number | undefined) ?? 5;
        return Math.max(3, Math.min(spec.maxSec, Math.round(raw)));
    };
    // User's resolution pick → wire, or LOUD error (no silent downscale).
    const wireRes = (res?: string): '720p' | '1080p' => {
        if (!res) return spec.defaultRes;
        if ((spec.resolutions as string[]).includes(res)) return res as '720p' | '1080p';
        throw new Error(`${spec.name} renders at ${spec.resolutions.join(' or ')} only — "${res}" is not available (no silent change).`);
    };
    const endpointFor = (req: GenerationRequest) =>
        req.capability === 'text-to-video' ? `${spec.base}/text-to-video` : `${spec.base}/image-to-video`;

    const controls: VideoControlsDescriptor = {
        durationsSec: spec.maxSec === 30 ? [3, 5, 8, 10, 15, 20, 25, 30] : [3, 5, 8, 10, 15, 20],
        resolutions: spec.resolutions as Resolution[],
        aspectRatios: T2V_ASPECTS,
        supportsLastFrame: spec.endFrame,
        supportsCameraMotion: false,
        audioMode: 'none',
        tiers: undefined,
        constraints: [],
        notes: `${spec.name} (fal): 3–${spec.maxSec}s, ${spec.resolutions.join('/')}; aspect ratio on text-to-video only (image-to-video follows the image).` +
            (spec.endFrame ? ' Start + optional end frame.' : ' Start frame only (no end frame).'),
    };

    return {
        id: spec.id,
        name: spec.name,
        organization: 'fal.ai',
        falEndpoints: [`${spec.base}/text-to-video`, `${spec.base}/image-to-video`, `${spec.base}/reference-to-video`],
        description: spec.description,
        billingUrl: 'https://fal.ai/dashboard/billing',
        brandColor: 'hsl(340, 60%, 50%)',
        capabilities: spec.capabilities,
        priority: spec.priority,
        resolutions: spec.resolutions as Resolution[],
        wireVerified: true, // PROVEN 2026-11-06 (Axon S5b): fal key only — Kling 4 (136s) and Kling 4 Flash (68s), real 3s 720p video with sound
        aggregator: true,
        videoControls: controls,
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
                id: spec.modelId,
                i2vShapeFromImage: true,   // i2v takes no aspect_ratio — the first frame sets the shape (fal openapi 2026-11-16)
                name: spec.name,
                sourceUrl: spec.sourceUrl,
                checkedAt: spec.checkedAt,
                technicalName: `Kuaishou ${spec.name} (via fal.ai)`,
                costPerUnit: videoCostUsd(spec.modelId, 1, '720p'),
                unit: 'per-second',
                supportedFeatures: [...spec.capabilities],
                supportedAspectRatios: T2V_ASPECTS,
                // VIDEO REFS: <base>/reference-to-video takes image_urls (≤10, @Image1…) — words → video ONLY.
                // AD-FIX I1 (KR5-1, 2026-11-17): its optional start_image_url is NOT a first frame in practice (Klotho
                // rerun 5: frame 0 ≠ the picture), and <base>/image-to-video (start_image_url, end_image_url,
                // middle_image_urls) takes no references. A shot from a first frame → image-to-video, refs skipped.
                referenceImages: {
                    field: 'image_urls',
                    max: 10,
                    jobs: ['text-to-video'],
                    sourceUrl: `https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=${spec.base}/reference-to-video`,
                },
            },
        ],

        requestTransformer: (req: GenerationRequest) => {
            const vidReq = req as VideoGenerationRequest;
            const refs = refsOf(vidReq, spec.name, 10);
            // AD-FIX I1: a first frame always goes to image-to-video; references never ride next to it (loud, never dropped).
            if (refs.length && (req.capability !== 'text-to-video' || vidReq.firstFrame || vidReq.lastFrame)) {
                throw new Error(`${spec.name} takes a first frame or reference pictures, not both. Nothing was sent.`);
            }
            const endpoint = refs.length ? `${spec.base}/reference-to-video` : endpointFor(req);
            const body: Record<string, unknown> = {
                duration: durationSec(req),          // INTEGER on v4 (not v3's string)
                resolution: wireRes(vidReq.resolution as string | undefined),
            };
            if (req.capability === 'text-to-video') {
                const ar = vidReq.aspectRatio || (po(req)?.aspectRatio as string | undefined) || '16:9';
                if (!T2V_ASPECTS.includes(ar)) {
                    throw new Error(`${spec.name} supports ${T2V_ASPECTS.join(', ')} — "${ar}" is not available.`);
                }
                body.aspect_ratio = ar;
                body.prompt = req.prompt || '';
            } else {
                if (!vidReq.firstFrame) throw new Error(`${spec.name} image-to-video needs a start frame image.`);
                body.start_image_url = vidReq.firstFrame;
                if (req.prompt) body.prompt = req.prompt;
                if (vidReq.lastFrame) {
                    if (!spec.endFrame) {
                        throw new Error(`${spec.name} does not take an end frame. Remove the last frame or pick a model that supports start + end frames.`);
                    }
                    body.end_image_url = vidReq.lastFrame;
                }
            }
            if (refs.length) {
                body.image_urls = refs.map(r => r.url);
                body.prompt = `${(body.prompt as string | undefined) ?? ''} ${refs.map((r, i) => `${r.label} is @Image${i + 1}.`).join(' ')}`.trim();
            }
            body._endpoint = endpoint;
            return { url: `https://queue.fal.run/${endpoint}`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
        },

        responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
            const result = raw as { video?: { url: string } };
            if (!result?.video?.url) throw new Error(`${spec.name} returned no video URL.`);
            const secs = durationSec(req);
            const res = wireRes((req as VideoGenerationRequest).resolution as string | undefined);
            return {
                provider: spec.id,
                capability: req.capability,
                outputUrl: result.video.url,
                cdnUrl: result.video.url,
                cost: videoCostUsd(spec.modelId, secs, res),
                metadata: { model: spec.modelId, durationSec: secs, resolution: res, responseMode: 'async-queue' },
            };
        },
        responseType: 'json',

        asyncLifecycle: {
            submit: async (reqBody: Record<string, unknown>, key: string) => {
                const endpoint = takeEndpointMarker(reqBody) || `${spec.base}/text-to-video`;
                const handle = await falQueue(key, endpoint).submit(reqBody);
                console.log(`[${spec.id}] Submit OK — request_id=${handle.requestId}, endpoint=${endpoint}`);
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
                    console.warn(`[${spec.id}] Poll status failed: ${(e as Error).message}`);
                    return { done: false };
                }
                if (data.status === 'FAILED') throw new ProviderJobFailedError(`${spec.name} generation failed: ${data.errorDetail || 'Unknown'}`);
                if (data.status === 'COMPLETED') {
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
                    throw new Error(`${spec.name} result fetch failed: ${lastErr} (url: ${data.responseUrl || responseUrlFromToken})`);
                }
                return { done: false };
            },
            cancel: async (jobId: string, key: string) => {
                const [requestId, endpoint] = jobId.split('|');
                if (!requestId || !endpoint) return;
                await falQueue(key, endpoint).cancel(requestId);
            },
        },

        costEstimator: (req: GenerationRequest): CostEstimate => {
            const secs = durationSec(req);
            const res = wireRes((req as VideoGenerationRequest).resolution as string | undefined);
            const cost = videoCostUsd(spec.modelId, secs, res);
            return { min: cost, max: cost, unit: `${secs}s × ${res} (${spec.modelId}; ${spec.priceNote})` };
        },
        errorMapper: mapError(spec.name),
    };
}

export const falKlingV4Manifest: ProviderManifest = buildKlingV4Manifest({
    id: 'fal-kling-v4',
    modelId: 'kling-v4',
    name: 'Kling 4.0',
    sourceUrl: 'https://kling.ai/document-api/updates/api.md',
    checkedAt: '2026-11-24',
    base: 'kling/v4',
    maxSec: 30,
    resolutions: ['720p', '1080p'],
    defaultRes: '1080p',
    endFrame: true,
    // i2v documents end_image_url (last frame) → keyframed-start-end is real.
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priceNote: '$0.157/s 720p, $0.235/s 1080p',
    priority: 2,
    description: 'Kling 4.0 — 3–30s text/image-to-video at 720p/1080p, start + optional end frame, multi-shot prompts, via fal.ai.',
});

export const falKlingV4FlashManifest: ProviderManifest = buildKlingV4Manifest({
    id: 'fal-kling-v4-flash',
    modelId: 'kling-v4-flash',
    name: 'Kling 4.0 Flash',
    sourceUrl: 'https://kling.ai/document-api/updates/api.md',
    checkedAt: '2026-11-24',
    base: 'kling/v4/flash',
    maxSec: 20,
    resolutions: ['720p'],
    defaultRes: '720p',
    endFrame: false,   // "Flash does not take an end frame." (fal llms.txt)
    capabilities: ['text-to-video', 'image-to-video'],
    priceNote: '$0.094/s',
    priority: 3,
    description: 'Kling 4.0 Flash — faster, cheaper 3–20s text/image-to-video at 720p (start frame only), via fal.ai.',
});

export default falKlingV4Manifest;
