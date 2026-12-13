/* ═══════════════════════════════════════════════════════════════
   fal-seedance.ts — Seedance 2.0 Studio Bridge manifest.

   Provider:  fal.ai (Seedance 2.0 by ByteDance via fal)
   Key:       FAL_KEY
   Capabilities: image-to-video, keyframed-start-end, video-conditioning

   Two modes:
   1. Standard I2V — endpoint: bytedance/seedance-2.0/image-to-video
      Input: image_url + prompt → animated video
      Also supports end_image_url for keyframed-start-end.

   2. Video-conditioning — endpoint: bytedance/seedance-2.0/reference-to-video
      Input: gray-box MP4 (motion) + text prompt (style) + reference image
      Output: styled video following camera path and actor blocking.

   WO-004 §2.4: "The video model accepts a video file as the motion
   reference + a text prompt as the style/content reference + a still
   image as a visual style anchor."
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
import { ProviderJobFailedError } from '../provider-job-failed';

/** fal Seedance 2.0 resolution enum (2026-10-18): 480p | 720p | 1080p | 4k. Default 720p. */
function seedanceRes(r?: string): '480p' | '720p' | '1080p' | '4k' {
    return r === '4k' || r === '1080p' || r === '480p' ? r : '720p';
}

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapSeedanceError(status: number, body?: string): MappedError {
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
        userMessage: `Seedance error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Endpoint Resolution ───
// Determines which fal.ai endpoint to use based on request mode.
function resolveEndpoint(req: GenerationRequest): string {
    const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    const conditioningVideo = providerOptions?.conditioningVideo as string | undefined;

    // Video-conditioning mode: gray-box MP4 → styled video
    if (conditioningVideo || req.capability === 'video-conditioning') {
        return 'bytedance/seedance-2.0/reference-to-video';
    }

    // Standard image-to-video or keyframed-start-end
    return 'bytedance/seedance-2.0/image-to-video';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ║  AXON-VERIFIED against official fal.ai bytedance/seedance-2.0 docs 2026-09.║
// ║  Read-only summary; changes NO wire behaviour (requestTransformer = truth).║
// ╚══════════════════════════════════════════════════════════════════════════╝
const seedanceVideoControls: VideoControlsDescriptor = {
    // fal: 'auto' or 4..15 whole seconds.
    durationsSec: [4, 5, 6, 8, 10, 12, 15, 'auto'],

    // fal schema re-checked 2026-10-18 (fal.ai/api/openapi/queue/openapi.json?endpoint_id=bytedance/seedance-2.0/…):
    // resolution enum 480p | 720p | 1080p | 4k. The old "caps at 720p" note was out of date.
    resolutions: ['720p', '1080p', '4k'] as Resolution[],

    // Full fal aspect-ratio enum.
    aspectRatios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],

    // Image-to-video accepts an optional end_image_url.
    supportsLastFrame: true,

    // Director-level camera is PROMPT-only, no API param → HIDE the row (same as Veo).
    supportsCameraMotion: false,

    // fal generate_audio boolean, default true (native synced audio is Seedance's signature).
    audioMode: 'optional',

    // Fast/Standard endpoints exist but the requestTransformer does not switch on tier
    // yet — leave undefined so the descriptor does not advertise a control the wire
    // ignores (follow-up).
    tiers: undefined,

    constraints: [],

    notes: 'Seedance 2.0 (fal): 480p–4K, 4-15s or auto, native synced audio (toggleable), start + optional end frame; camera direction via prompt.',
};

/* ─── Manifest ─── */

export const FAL_SEEDANCE_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-seedance',
    name: 'Seedance 2.0 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['bytedance/seedance-2.0/image-to-video', 'bytedance/seedance-2.0/reference-to-video'],
    description: 'ByteDance Seedance 2.0 — cinematic I2V with motion conditioning & native audio.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // ── Capabilities ──
    // Standard I2V + keyframed + video-conditioning (3D blocking)
    capabilities: ['image-to-video', 'keyframed-start-end', 'video-conditioning'],
    priority: 2,  // Below Veo (1), above LTX-fal (3) — best quality-per-dollar

    // ── Resolution + Wire Verification ──
    // fal enum 2026-10-18: 480p | 720p | 1080p | 4k.
    resolutions: ['720p', '1080p', '4k'] as Resolution[],
    wireVerified: true,
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: seedanceVideoControls,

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
            id: 'seedance-2.0',
            i2vShapeFromImage: false,  // i2v takes aspect_ratio with a first frame (fal openapi 2026-11-16)
            name: 'Seedance 2.0',
            sourceUrl: 'https://seed.bytedance.com/seedance2_0',
            checkedAt: '2026-11-24',
            technicalName: 'ByteDance Seedance 2.0 (via fal.ai)',
            costPerUnit: 0.10,
            unit: 'per-generation',
            supportedFeatures: ['image-to-video', 'keyframed-start-end', 'video-conditioning', 'native-audio'],
            supportedAspectRatios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
        },
    ],

    // ── Request Transformer ──
    // Two modes:
    // 1. Standard I2V: firstFrame → image_url, optional lastFrame → end_image_url
    // 2. Video-conditioning: providerOptions.conditioningVideo → video_urls[]
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const conditioningVideo = providerOptions?.conditioningVideo as string | undefined;
        const referenceImage = providerOptions?.referenceImage as string | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(4, Math.min(15, Math.round(durationSec)));
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || '16:9';

        if (conditioningVideo) {
            // ── Mode 2: Video-conditioning (reference-to-video) ──
            const videoUrls = [conditioningVideo];
            const imageUrls = referenceImage ? [referenceImage] : [];

            const refDirective = [
                'Follow the exact camera movement and actor blocking from @Video1.',
                imageUrls.length ? 'Match the visual style and look of @Image1.' : '',
            ].filter(Boolean).join(' ');

            const body: Record<string, unknown> = {
                prompt: `${req.prompt || ''} ${refDirective}`.trim(),
                video_urls: videoUrls,
                image_urls: imageUrls,
                resolution: seedanceRes(vidReq.resolution as string | undefined),
                duration: String(dur),
                aspect_ratio: aspectRatio,
                // Silent by default: the reference/3D-blocking conditioning pass wants no audio.
                generate_audio: false,
                seed: Math.floor(Math.random() * 2147483647),
            };

            return {
                url: `https://queue.fal.run/${endpoint}`,
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
            };
        }

        // ── Mode 1: Standard image-to-video ──
        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            resolution: seedanceRes(vidReq.resolution as string | undefined),
            duration: String(dur),
            aspect_ratio: aspectRatio,
            // Native synced audio on by default (Seedance's signature). A user-facing
            // audio toggle is a follow-up — no request field is plumbed yet.
            generate_audio: true,
            seed: Math.floor(Math.random() * 2147483647),
        };

        // First frame → image_url
        if (vidReq.firstFrame) {
            body.image_url = vidReq.firstFrame;
        }

        // Last frame → end_image_url (keyframed-start-end)
        if (vidReq.lastFrame && req.capability === 'keyframed-start-end') {
            body.end_image_url = vidReq.lastFrame;
            console.log(`[fal-seedance] keyframed-start-end: end_image_url set`);
        }

        // Store endpoint in body for asyncLifecycle.submit to use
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
            throw new Error('Seedance 2.0 returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        // Real pixels, not a flat $/s: Seedance 2.0 bills per-TOKEN, so the resolution
        // ACTUALLY SENT must reach videoCostUsd (hole #55 — a 4K clip quoted ~$2 but
        // billed $12.51 because this call used to drop the resolution entirely).
        const resolution = seedanceRes(vidReq.resolution as string | undefined);
        return {
            provider: 'fal-seedance',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('seedance-2.0', durationSec, resolution),
            metadata: { model: 'seedance-2.0', durationSec, resolution, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            // Extract and clean the endpoint marker
            const endpoint = (reqBody._endpoint as string) || 'bytedance/seedance-2.0/image-to-video';
            delete reqBody._endpoint;

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: {
                    'Authorization': `Key ${key}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(reqBody),
            });

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`Seedance submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }

            const submitData = await submitRes.json() as {
                request_id: string;
                status_url?: string;
                response_url?: string;
            };

            const requestId = submitData.request_id;
            const statusUrl = submitData.status_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/status`;
            const responseUrl = submitData.response_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/response`;

            console.log(`[fal-seedance] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

            return {
                jobId: `${requestId}|${responseUrl}`,
                pollUrl: `${statusUrl}|||${responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');

            const res = await fetch(statusUrl, {
                headers: { 'Authorization': `Key ${key}` },
            });

            if (!res.ok) {
                // Transient poll blips are normal — stay not-done so the job
                // survives, but surface a persistent failure so it's observable.
                const pollBody = await res.text().catch(() => '(unreadable)');
                console.warn(`[fal-seedance] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
                return { done: false };
            }

            const data = await res.json() as {
                status: string;
                error?: unknown;
                detail?: unknown;
                response_url?: string;
            };

            if (data.status === 'FAILED') {
                const failParts: string[] = [];
                if (data.error != null) failParts.push(typeof data.error === 'string' ? data.error : JSON.stringify(data.error));
                if (data.detail != null) failParts.push(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail));
                const failDetail = failParts.join(' | ') || 'Unknown';
                throw new ProviderJobFailedError(`Seedance generation failed: ${failDetail}`);
            }

            if (data.status === 'COMPLETED') {
                const resultUrl = data.response_url || responseUrl;

                // Fetch the result with retry (fal can transiently 4xx right after
                // COMPLETED). Surface the verbatim upstream body + the failing url.
                let resultRes: Response | null = null;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) {
                        await new Promise(r => setTimeout(r, attempt * 2000));
                    }
                    resultRes = await fetch(resultUrl, {
                        headers: { 'Authorization': `Key ${key}` },
                    });
                    if (resultRes.ok) break;
                    const errBody = await resultRes.text().catch(() => '(unreadable)');
                    lastErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                    console.warn(`[fal-seedance] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`Seedance result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                // Try both endpoints — we don't know which was used
                await fetch(`https://queue.fal.run/bytedance/seedance-2.0/image-to-video/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Key ${key}` },
                });
            } catch { /* best-effort */ }
        },
    },

    // ── Cost Estimator ──
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = seedanceRes(vidReq.resolution as string | undefined);
        const cost = videoCostUsd('seedance-2.0', durationSec, resolution);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s @ ${resolution} — token-priced (fal: w×h×s×24/1024 tokens; $0.014/1k 480p-1080p, $0.008/1k 4k)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapSeedanceError,
};

export default FAL_SEEDANCE_MANIFEST;
