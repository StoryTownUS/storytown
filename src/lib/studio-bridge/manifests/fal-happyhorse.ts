/* ═══════════════════════════════════════════════════════════════
   fal-happyhorse.ts — Happy Horse 1.1 Studio Bridge manifest.

   Provider:  fal.ai (Alibaba Happy Horse via fal)
   Key:       FAL_KEY
   Capabilities: text-to-video, image-to-video (AD-FIX I1, 2026-11-17)

   Structural base copied from fal-seedance-2.5.ts (same fal queue
   submit/poll/response lifecycle, FAL_KEY injectAuth, _endpoint marker).

   Endpoint (queue.fal.run):
     - alibaba/happy-horse/v1.1/text-to-video, /image-to-video (image_url), /reference-to-video (image_urls)

   2026-11-07 door fault fix (t_9c98794d): this file was labeled "Happy Horse
   1.1" but called the v1.0 endpoint (alibaba/happy-horse/text-to-video, no
   version segment) and priced it at v1.0's $0.28/s @1080p. Now calls the
   REAL v1.1 endpoint and its own price. The door id (fal-happyhorse) and
   model id (happy-horse-1.1) are unchanged so saved picks still resolve.

   Happy Horse is the #1 talking-head / lip-sync model. i2v = v1.1/image-to-video
   (image_url) since AD-FIX I1.

   VERIFIED SPECS (fal.ai/models/alibaba/happy-horse/v1.1/text-to-video/llms.txt, 2026-11-07):
     - resolution '720p'/'1080p' (default 1080p).
     - aspect_ratio 16:9/9:16/1:1/4:3/3:4/21:9/9:21/5:4/4:5.
     - duration 3-15s (default 5).
     - native audio + multilingual lip-sync (no toggle param → omit).
     - Pricing: $0.14/s @720p, $0.18/s @1080p (v1.1's own rate — cheaper than v1.0's 1080p).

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
import { ProviderJobFailedError } from '../provider-job-failed';
import { refsOf } from '../reference-wire';

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapHappyHorseError(status: number, body?: string): MappedError {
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
        userMessage: `Happy Horse 1.1 error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const happyHorseVideoControls: VideoControlsDescriptor = {
    durationsSec: [5, 6, 8, 10, 15],
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: ['16:9', '9:16', '1:1'],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    // Native lip-synced audio, no off-switch.
    audioMode: 'forced-on',
    tiers: undefined,
    constraints: [],
    notes: 'Happy Horse 1.1 (fal): Alibaba #1 talking-head/lip-sync, up to 1080p/15s, native multilingual audio; text-to-video only this pass.',
};

/* ─── Manifest ─── */

export const FAL_HAPPYHORSE_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-happyhorse',
    name: 'Happy Horse 1.1 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['alibaba/happy-horse/v1.1/image-to-video', 'alibaba/happy-horse/v1.1/reference-to-video', 'alibaba/happy-horse/v1.1/text-to-video'],
    description: 'Alibaba Happy Horse 1.1 — #1 talking-head/lip-sync, up to 1080p/15s, native multilingual audio; T2V.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(35, 70%, 55%)',

    // ── Capabilities ──
    // AD-FIX I1 (KR5-1): + image-to-video — alibaba/happy-horse/v1.1/image-to-video (image_url required, no aspect_ratio;
    // same $0.14/s 720p, $0.18/s 1080p — fal openapi + llms.txt 2026-11-17). Before, a first frame went to text-to-video.
    capabilities: ['text-to-video', 'image-to-video'],
    priority: 2,

    // ── Resolution + Wire Verification ──
    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: false, // 2026-11-07: endpoint moved v1.0 → v1.1; the old proof was a v1.0 run. Axon re-proves 1.1 with one AD run.
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: happyHorseVideoControls,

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
            id: 'happy-horse-1.1',
            name: 'HappyHorse 1.1',
            sourceUrl: 'https://www.alibabacloud.com/blog/603293',
            checkedAt: '2026-11-24',
            technicalName: 'alibaba/happy-horse/v1.1/text-to-video',
            costPerUnit: 0.14,
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'native-audio', 'lip-sync'],
            i2vShapeFromImage: true,   // i2v takes no aspect_ratio — the first frame sets the shape (fal openapi 2026-11-17)
            supportedAspectRatios: ['16:9', '9:16', '1:1'],
            // VIDEO REFS: image_urls (1–9) on reference-to-video, named character1… in the words.
            referenceImages: {
                field: 'image_urls',
                max: 9,
                jobs: ['text-to-video'],
                sourceUrl: 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-horse/v1.1/reference-to-video',
            },
        },
    ],

    // ── Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const refs = refsOf(vidReq, 'Happy Horse 1.1', 9);
        const fromPicture = req.capability === 'image-to-video' || !!vidReq.firstFrame;
        if (fromPicture && !vidReq.firstFrame) throw new Error('Happy Horse 1.1 image-to-video needs a first frame. Nothing was sent.');
        if (fromPicture && refs.length) throw new Error('Happy Horse 1.1 takes a first frame or reference pictures, not both. Nothing was sent.');
        const endpoint = fromPicture ? 'alibaba/happy-horse/v1.1/image-to-video'
            : refs.length ? 'alibaba/happy-horse/v1.1/reference-to-video' : 'alibaba/happy-horse/v1.1/text-to-video';
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(1, Math.min(15, Math.round(durationSec)));
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || '16:9';
        // Wire '720p'/'1080p'; default 1080p.
        const resolution = (vidReq.resolution as string) === '720p' ? '720p' : '1080p';

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            resolution,
            aspect_ratio: aspectRatio,
            duration: dur,
            // Native lip-synced audio — no toggle param, so omit it.
            seed: Math.floor(Math.random() * 2147483647),
        };
        if (fromPicture) {
            body.image_url = vidReq.firstFrame;
            delete body.aspect_ratio; // not in the image-to-video schema — the picture sets the shape
        }
        if (refs.length) {
            body.image_urls = refs.map(r => r.url);
            body.duration = Math.max(3, dur); // the reference endpoint's enum starts at 3
            body.prompt = `${body.prompt} ${refs.map((r, i) => `character${i + 1} is ${r.label}.`).join(' ')}`.trim();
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
            throw new Error('Happy Horse 1.1 returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        return {
            provider: 'fal-happyhorse',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('happy-horse-1.1', durationSec, resolution),
            metadata: { model: 'happy-horse-1.1', durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || 'alibaba/happy-horse/v1.1/text-to-video';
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
                throw new Error(`Happy Horse 1.1 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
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

            console.log(`[fal-happyhorse] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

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
                console.warn(`[fal-happyhorse] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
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
                throw new ProviderJobFailedError(`Happy Horse 1.1 generation failed: ${failDetail}`);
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
                    console.warn(`[fal-happyhorse] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`Happy Horse 1.1 result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                await fetch(`https://queue.fal.run/alibaba/happy-horse/v1.1/text-to-video/requests/${requestId}/cancel`, {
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
        const cost = videoCostUsd('happy-horse-1.1', durationSec, resolution);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $0.14/sec @720p, $0.18/sec @1080p (happy-horse-1.1, real v1.1 endpoint)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapHappyHorseError,
};

export default FAL_HAPPYHORSE_MANIFEST;
