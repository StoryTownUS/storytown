/* ═══════════════════════════════════════════════════════════════
   fal-minimax-h3.ts — MiniMax H3 Studio Bridge manifest.

   Provider:  fal.ai (MiniMax H3 via fal)
   Key:       FAL_KEY
   Capabilities: text-to-video, image-to-video, keyframed-start-end

   Structural base copied from fal-seedance-2.5.ts (same fal queue
   submit/poll/response lifecycle, FAL_KEY injectAuth, _endpoint marker).

   Endpoints (queue.fal.run):
     - minimax/h3/image-to-video
     - minimax/h3/text-to-video

   VIDEO REFS (2026-11-09): reference-to-video (≤9 images) carries Story Bible pictures on words → video
   shots (reference_image_urls). NOTE (old): reference-to-video was NOT wired
   this pass (= follow-up). Only i2v/t2v/keyframed here.

   VERIFIED SPECS (fal.ai/minimax-h3 + minimax/h3-max pricing page, 2026-09):
     - duration 5..15s at 24fps.
     - 7 aspect ratios 21:9/16:9/4:3/1:1/3:4/9:16 + adaptive.
     - first-and-last frame supported (start image + optional end image).
     - native stereo audio.
     - Pricing (fal minimax/h3 page, 2026-11-06): $0.05/s 480P, $0.06/s 768P, $0.13/s 2K, $0.16/s 4K.

   ✅ RESOLUTION ENUM VERIFIED (live fal 422, CEO test 2026-09-11):
     fal minimax/h3 rejected resolution '1080p' with HTTP 422:
       loc=["body","resolution"], msg="Input should be '480P', '768P', '2K' or '4K'".
     So the fal MiniMax H3 resolution enum is EXACTLY these UPPERCASE-P strings:
       '480P', '768P', '2K', '4K'  (no '1080p', no lowercase 'p').
     480P is NOT expressible in the shared Resolution type (no '480p'); '768P'
     is the floor we expose as descriptor '720p'. Do NOT re-guess this enum.

   ⚠ VERIFY-BEFORE-CLAIM: the exact fal input field names for the frame images
   were NOT fully confirmed. Best-guess names are used with // TODO_VERIFY
   markers (image_url/end_image_url). The live 422 above was resolution-only —
   it did NOT complain about the image fields, so they passed field validation.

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
import { falContentBlockMapping } from '../fal-content-block';
import { sizeText } from '../pixel-table';
import { ProviderJobFailedError } from '../provider-job-failed';
import { refsOf } from '../reference-wire';

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapMinimaxH3Error(status: number, body?: string): MappedError {
    // FIRST: fal's content check refusing the shot is NOT a broken key/engine
    // (card AD-13) — plain sentence + kind:'content-blocked' + the raw detail.
    const blocked = falContentBlockMapping(status, body, 'MiniMax H3');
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
        userMessage: `MiniMax H3 error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Endpoint Resolution ───
// i2v when a first frame is supplied; else t2v.
function resolveEndpoint(req: GenerationRequest): string {
    const vidReq = req as VideoGenerationRequest;
    // VIDEO REFS: Story Bible pictures → reference-to-video (no frame field there → words → video only).
    if (vidReq.referenceImages?.length && !vidReq.firstFrame) return 'minimax/h3/reference-to-video';
    if (vidReq.firstFrame) {
        return 'minimax/h3/image-to-video';
    }
    return 'minimax/h3/text-to-video';
}

// ─── Resolution mapping (shared Resolution type → fal wire enum) ───
// VERIFIED via live fal 422: enum is EXACTLY '480P' | '768P' | '2K' | '4K'
// (uppercase P; there is NO '1080p'). 480P is not expressible in the shared
// Resolution type. '1080p' has no native MiniMax tier → LOUD error (owner: no quiet size change).
function toWireResolution(res?: string): string {
    if (res === '720p') return '768P';
    // Owner rule (2026-11-06): never a quiet size change — a 1080p pick used to come back 2560×1440.
    if (res === '1080p') throw new Error('MiniMax Hailuo 3 on fal doesn\'t make the size you picked. It makes ' + sizeText('fal-minimax-h3', 'minimax-h3', '720p', '16:9') + ' (16:9), or two larger sizes (' + sizeText('fal-minimax-h3', 'minimax-h3', '1440p', '16:9') + '). Pick one of those. StoryTown won\'t resize it for you.');
    if (res === '1440p') return '2K';
    if (res === '4k') return '4K';
    return '768P';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const minimaxH3VideoControls: VideoControlsDescriptor = {
    durationsSec: [5, 6, 8, 10, 12, 15, 'auto'],
    // Real MiniMax tiers: 768P/2K/4K → shared type '720p'/'1440p'/'4k'.
    // '480P' isn't expressible (no '480p'); '1080p' has no native tier so it's
    // dropped from the UI (offering it would just round-trip to 2K and mislead).
    resolutions: ['720p', '1440p', '4k'] as Resolution[],
    aspectRatios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    fps: [24],
    supportsLastFrame: true,
    supportsCameraMotion: false,
    // Native stereo audio.
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 (fal): up to 4K/15s @24fps, native stereo audio, first+last frame; 7 aspect ratios. Wire resolution enum is 768P/2K/4K (480P not exposed). Story Bible pictures go via reference-to-video (≤9, words → video).',
};

/* ─── Manifest ─── */

export const FAL_MINIMAX_H3_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-minimax-h3',
    name: 'MiniMax H3 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3/image-to-video', 'minimax/h3/reference-to-video', 'minimax/h3/text-to-video'],
    description: 'MiniMax H3 — up to 4K/15s @24fps, native stereo audio, first+optional last frame; T2V/I2V.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(340, 60%, 55%)',

    // ── Capabilities ──
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 2,

    // ── Resolution + Wire Verification ──
    resolutions: ['720p', '1440p', '4k'] as Resolution[],
    wireVerified: true,
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: minimaxH3VideoControls,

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
            id: 'minimax-h3',
            i2vShapeFromImage: true,   // i2v takes no aspect_ratio — the first frame sets the shape (fal openapi 2026-11-16)
            name: 'MiniMax H3',
            sourceUrl: 'https://minimax.io/blog/minimax-h3',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 (via fal.ai)',
            costPerUnit: 0.06,   // fal page 2026-11-06: $0.06/s at 1344×768 (was $0.02, a different model's promo price)
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'native-audio'],
            supportedAspectRatios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
            // VIDEO REFS: reference_image_urls ≤9 on reference-to-video, "Image 1…" in the words.
            referenceImages: {
                field: 'reference_image_urls',
                max: 9,
                jobs: ['text-to-video'],
                sourceUrl: 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=minimax/h3/reference-to-video',
            },
        },
    ],

    // ── Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(5, Math.min(15, Math.round(durationSec)));
        // Map 'auto' ↔ 'adaptive'; default 'adaptive'.
        const rawAspect = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || 'auto';
        const aspectRatio = rawAspect === 'auto' ? 'adaptive' : rawAspect;
        const resolution = toWireResolution(vidReq.resolution as string | undefined);

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            resolution,
            // i2v has NO aspect_ratio (openapi 2026-11-16): the first frame sets the shape (i2vShapeFromImage).
            ...(vidReq.firstFrame ? {} : { aspect_ratio: aspectRatio }),
            duration: dur,
            seed: Math.floor(Math.random() * 2147483647),
        };

        // First frame → image_url.
        // TODO_VERIFY: fal field name may be 'first_image_url' rather than 'image_url'.
        if (vidReq.firstFrame) {
            body.image_url = vidReq.firstFrame;
        }

        // Last frame → end_image_url (keyframed-start-end).
        // TODO_VERIFY: fal field name may be 'last_image_url' rather than 'end_image_url'.
        if (vidReq.lastFrame && req.capability === 'keyframed-start-end') {
            body.end_image_url = vidReq.lastFrame;
            console.log(`[fal-minimax-h3] keyframed-start-end: end_image_url set`);
        }

        const refs = refsOf(vidReq, 'MiniMax H3', 9);
        if (refs.length) {
            if (vidReq.firstFrame) throw new Error('MiniMax H3 takes reference pictures only on words → video shots. Nothing was sent.');
            body.reference_image_urls = refs.map(r => r.url);
            body.prompt = `${body.prompt} ${refs.map((r, i) => `Image ${i + 1} is ${r.label}.`).join(' ')}`.trim();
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
            throw new Error('MiniMax H3 returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        return {
            provider: 'fal-minimax-h3',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('minimax-h3', durationSec, resolution),
            metadata: { model: 'minimax-h3', durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || 'minimax/h3/image-to-video';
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
                throw new Error(`MiniMax H3 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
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

            console.log(`[fal-minimax-h3] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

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
                console.warn(`[fal-minimax-h3] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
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
                throw new ProviderJobFailedError(`MiniMax H3 generation failed: ${failDetail}`);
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
                    console.warn(`[fal-minimax-h3] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`MiniMax H3 result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                await fetch(`https://queue.fal.run/minimax/h3/image-to-video/requests/${requestId}/cancel`, {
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
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('minimax-h3', durationSec, resolution);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × fal's own per-second rate (MiniMax Hailuo 3)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapMinimaxH3Error,
};

export default FAL_MINIMAX_H3_MANIFEST;
