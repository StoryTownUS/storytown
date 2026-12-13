/* ═══════════════════════════════════════════════════════════════
   fal-grok-video.ts — Grok Imagine 1.5 Studio Bridge manifest.

   Provider:  fal.ai (xAI Grok Imagine video v1.5 via fal)
   Key:       FAL_KEY
   Capabilities: text-to-video, image-to-video

   Structural base copied from fal-seedance-2.5.ts (same fal queue
   submit/poll/response lifecycle, FAL_KEY injectAuth, _endpoint marker).

   Endpoints (queue.fal.run):
     - xai/grok-imagine-video/v1.5/image-to-video   (image_url = still to animate)
     - xai/grok-imagine-video/v1.5/text-to-video

     - xai/grok-imagine-video/v1.5/reference-to-video (VIDEO REFS 2026-11-09: Story Bible
       pictures → reference_image_urls ≤7, words → video only; audio refs/voice-lock not wired). NO keyframed —
   Grok uses references, not a true last frame.

   VERIFIED SPECS (fal.ai/models/xai/grok-imagine-video/v1.5, 2026-09):
     - output 480p/720p @24fps (t2v also 1080p on some pages — conservative:
       descriptor 720p only; transformer may accept '1080p').
     - duration 6..15s.
     - native single-pass audio (no documented off-switch → omit param).
     - i2v = animate a still (image_url); aspect follows input.
     - Pricing: 720p $0.14/s, 480p $0.08/s.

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
function mapGrokError(status: number, body?: string): MappedError {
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
        userMessage: `Grok Imagine 1.5 error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Endpoint Resolution ───
// i2v when a first frame is supplied (still to animate); else t2v.
function resolveEndpoint(req: GenerationRequest): string {
    const vidReq = req as VideoGenerationRequest;
    // VIDEO REFS: Story Bible pictures → the reference endpoint (it has no first-frame field, so
    // only words → video shots carry them; videoReferencePlan never sends them on a picture shot).
    if (vidReq.referenceImages?.length && !vidReq.firstFrame) return 'xai/grok-imagine-video/v1.5/reference-to-video';
    if (vidReq.firstFrame) {
        return 'xai/grok-imagine-video/v1.5/image-to-video';
    }
    return 'xai/grok-imagine-video/v1.5/text-to-video';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const grokVideoControls: VideoControlsDescriptor = {
    durationsSec: [6, 8, 10, 12, 15],
    // 480p omitted per Resolution type; 1080p not consistently confirmed for i2v → 720p only.
    resolutions: ['720p'] as Resolution[],
    aspectRatios: ['auto', '16:9', '9:16', '1:1'],
    fps: [24],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    // Native single-pass audio, no documented off-switch.
    audioMode: 'forced-on',
    tiers: undefined,
    constraints: [],
    notes: 'Grok Imagine 1.5 (fal): xAI, 6–15s @24fps 720p, native single-pass audio; still→video; Story Bible pictures on words → video (≤7). Voice-lock is a follow-up.',
};

/* ─── Manifest ─── */

export const FAL_GROK_VIDEO_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-grok-video',
    name: 'Grok Imagine 1.5 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['xai/grok-imagine-video/v1.5/image-to-video', 'xai/grok-imagine-video/v1.5/reference-to-video', 'xai/grok-imagine-video/v1.5/text-to-video'],
    description: 'xAI Grok Imagine 1.5 — 6–15s @24fps 720p, native single-pass audio; still→video T2V/I2V.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(0, 0%, 10%)',

    // ── Capabilities ──
    capabilities: ['text-to-video', 'image-to-video'],
    priority: 2,

    // ── Resolution + Wire Verification ──
    resolutions: ['720p'] as Resolution[],
    wireVerified: true,
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: grokVideoControls,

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
            id: 'grok-imagine-1.5',
            i2vShapeFromImage: true,   // i2v takes no aspect_ratio — the first frame sets the shape (fal openapi 2026-11-16)
            name: 'Grok Imagine Video 1.5',
            sourceUrl: 'https://x.ai/news/grok-imagine-video-1-5',
            checkedAt: '2026-11-24',
            technicalName: 'xAI Grok Imagine video v1.5 (via fal.ai)',
            costPerUnit: 0.14,
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'native-audio'],
            supportedAspectRatios: ['auto', '16:9', '9:16', '1:1'],
            // VIDEO REFS: reference_image_urls (1–7) on reference-to-video, tagged <IMAGE_0>… in the words.
            referenceImages: {
                field: 'reference_image_urls',
                max: 7,
                jobs: ['text-to-video'],
                sourceUrl: 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=xai/grok-imagine-video/v1.5/reference-to-video',
            },
        },
    ],

    // ── Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 6;
        const dur = Math.max(6, Math.min(15, Math.round(durationSec)));
        // Wire accepts 480p/720p(/1080p t2v); descriptor floors at 720p. Raw values pass through.
        const reqRes = vidReq.resolution as string | undefined;
        const resolution = reqRes === '480p' ? '480p' : (reqRes === '1080p' ? '1080p' : '720p');

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            resolution,
            duration: dur,
            // Audio is native single-pass — no toggle param documented, so omit it.
            seed: Math.floor(Math.random() * 2147483647),
        };

        // First frame → image_url (still to animate); aspect follows the input image.
        if (vidReq.firstFrame) {
            body.image_url = vidReq.firstFrame;
        }

        const refs = refsOf(vidReq, 'Grok Imagine 1.5', 7);
        if (refs.length) {
            if (vidReq.firstFrame) throw new Error('Grok Imagine 1.5 takes reference pictures only on words → video shots. Nothing was sent.');
            body.reference_image_urls = refs.map(r => r.url);
            body.resolution = resolution === '480p' ? '480p' : '720p'; // the reference endpoint's enum
            body.prompt = `${body.prompt} ${refs.map((r, i) => `<IMAGE_${i}> is ${r.label}.`).join(' ')}`.trim();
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
            throw new Error('Grok Imagine 1.5 returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 6;
        return {
            provider: 'fal-grok-video',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('grok-imagine-1.5', durationSec),
            metadata: { model: 'grok-imagine-1.5', durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || 'xai/grok-imagine-video/v1.5/image-to-video';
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
                throw new Error(`Grok Imagine 1.5 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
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

            console.log(`[fal-grok-video] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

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
                console.warn(`[fal-grok-video] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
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
                throw new ProviderJobFailedError(`Grok Imagine 1.5 generation failed: ${failDetail}`);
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
                    console.warn(`[fal-grok-video] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`Grok Imagine 1.5 result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                await fetch(`https://queue.fal.run/xai/grok-imagine-video/v1.5/image-to-video/requests/${requestId}/cancel`, {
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
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 6;
        const cost = videoCostUsd('grok-imagine-1.5', durationSec);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $0.14/sec (grok-imagine-1.5, 720p)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapGrokError,
};

export default FAL_GROK_VIDEO_MANIFEST;
