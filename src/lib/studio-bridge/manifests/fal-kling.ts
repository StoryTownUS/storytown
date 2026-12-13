/* ═══════════════════════════════════════════════════════════════
   fal-kling.ts — Kling v2.6 Pro Studio Bridge manifest (via fal.ai).

   Provider:  fal.ai (Kuaishou Kling v2.6 Pro via fal)
   Key:       FAL_KEY
   Capabilities: text-to-video, image-to-video, keyframed-start-end

   Reuses the proven fal async-queue submit/poll lifecycle and the
   'Authorization: Key <key>' injectAuth shared by all fal manifests.
   Structural template: fal-seedance-2.5.ts.

   Two endpoints (queue.fal.run):
   1. Text-to-video — fal-ai/kling-video/v2.6/pro/text-to-video
   2. Image-to-video — fal-ai/kling-video/v2.6/pro/image-to-video
      Input: start_image_url (first frame) + optional end_image_url
      (last frame → keyframed-start-end).

   AXON-VERIFIED SPECS (official fal.ai docs, 2026-09):
     - https://fal.ai/models/fal-ai/kling-video/v2.6/pro/image-to-video
     - https://fal.ai/models/fal-ai/kling-video/v2.6/pro/text-to-video
     - Duration: "5" or "10" ONLY (STRING; no other values).
     - Resolution: no input (fal openapi re-read 2026-11-12) — pro makes 1080p. fps 30 (FIXED — not exposed).
     - Aspect ratios: 16:9, 9:16, 1:1.
     - Image-to-video: start_image_url = first frame; optional
       end_image_url = last frame.
     - generate_audio: boolean, default true (native synced audio).
       ⚠ HARD RULE: when end_image_url is set, generate_audio MUST be
       false (Kling API rejects audio + last-frame together). Enforced
       in the requestTransformer below.
     - No camera-motion API param (prompt only).
     - Pricing: $0.07/sec audio OFF, $0.14/sec audio ON.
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

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapKlingError(status: number, body?: string): MappedError {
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
        userMessage: `Kling v2.6 error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Endpoint Resolution ───
// text-to-video vs image-to-video (i2v also carries keyframed-start-end).
function resolveEndpoint(req: GenerationRequest): string {
    if (req.capability === 'text-to-video') {
        return 'fal-ai/kling-video/v2.6/pro/text-to-video';
    }
    // image-to-video AND keyframed-start-end both use the i2v endpoint.
    return 'fal-ai/kling-video/v2.6/pro/image-to-video';
}

// ─── Duration Clamp ───
// Kling accepts ONLY "5" or "10" (string). Snap to the nearer allowed value.
function clampKlingDuration(seconds: number): '5' | '10' {
    return Math.abs(seconds - 10) < Math.abs(seconds - 5) ? '10' : '5';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ║  AXON-VERIFIED against official fal.ai kling-video/v2.6/pro docs 2026-09.  ║
// ║  Read-only summary; changes NO wire behaviour (requestTransformer = truth).║
// ╚══════════════════════════════════════════════════════════════════════════╝
const klingVideoControls: VideoControlsDescriptor = {
    // Kling pro: exactly 5 or 10 seconds (string on the wire).
    durationsSec: [5, 10],

    // fal has NO size input (openapi read 2026-11-12: only aspect_ratio) — one size, no fake picker (owner
    // 2026-11-13). Kling's own docs: the pro mode (this endpoint) makes 1080P.
    resolutions: ['1080p'] as Resolution[],

    // Kling v2.6 aspect ratios.
    aspectRatios: ['16:9', '9:16', '1:1'],

    // fps is FIXED at 30 — do not expose an fps selector.

    // Image-to-video accepts an optional end_image_url (last frame).
    supportsLastFrame: true,

    // Director-level camera is PROMPT-only, no API param → HIDE the row.
    supportsCameraMotion: false,

    // fal generate_audio boolean, default true (native synced audio). NOTE the
    // wire auto-disables audio whenever a last frame is set (see requestTransformer).
    audioMode: 'optional',

    // No tier switching in the requestTransformer.
    tiers: undefined,

    constraints: [],

    notes: 'Kling v2.6 (fal): 5 or 10s, 1080p (pro; no size input), native synced audio (off automatically when a last frame is set); start + optional end frame; camera via prompt.',
};

/* ─── Manifest ─── */

export const falKlingManifest: ProviderManifest = {
    // ── Identity ──
    id: 'fal-kling',
    name: 'Kling v2.6 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/kling-video/v2.6/pro/image-to-video', 'fal-ai/kling-video/v2.6/pro/text-to-video'],
    description: 'Kuaishou Kling v2.6 Pro — cinematic I2V/T2V with native synced audio, first+last frame.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(340, 60%, 50%)',

    // ── Capabilities ──
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 2,

    // ── Resolution + Wire Verification ── (no size input on fal — see klingVideoControls)
    resolutions: ['1080p'] as Resolution[],
    wireVerified: true,  // live-test gate — Axon flips after a bridge test with the user's key
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: klingVideoControls,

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
            id: 'kling-v2.6',
            i2vShapeFromImage: true,   // i2v takes no aspect_ratio — the first frame sets the shape (fal openapi 2026-11-16)
            name: 'Kling 2.6 Pro',
            sourceUrl: 'https://kling.ai/document-api/updates/api.md',
            checkedAt: '2026-11-24',
            technicalName: 'Kuaishou Kling v2.6 Pro (via fal.ai)',
            costPerUnit: 0.14,  // audio-ON rate (safer default estimate); audio-off is 0.07
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'native-audio'],
            supportedAspectRatios: ['16:9', '9:16', '1:1'],
        },
    ],

    // ── Request Transformer ──
    // t2v: prompt only. i2v: start_image_url (firstFrame). keyframed: + end_image_url.
    // ⚠ HARD RULE: end_image_url present ⇒ generate_audio MUST be false
    //   (Kling API rejects audio + last-frame together).
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const duration = clampKlingDuration(durationSec);
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || '16:9';

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            duration,               // STRING '5' | '10'
            // no size field on fal (openapi 2026-11-12) — the pro endpoint makes 1080p. Image-to-video has NO
            // aspect_ratio (openapi 2026-11-16): the first frame sets the shape (i2vShapeFromImage) — never sent there.
            ...(vidReq.firstFrame ? {} : { aspect_ratio: aspectRatio }),
            // Native synced audio on by default (Kling's signature).
            generate_audio: true,
        };

        // Image-to-video / keyframed: first frame → start_image_url.
        if (vidReq.firstFrame) {
            body.start_image_url = vidReq.firstFrame;
        }

        // Keyframed-start-end: last frame → end_image_url.
        // ⚠ HARD RULE: when a last frame is set, generate_audio MUST be false —
        //   the Kling API rejects audio + last-frame together.
        if (vidReq.lastFrame && req.capability === 'keyframed-start-end') {
            body.end_image_url = vidReq.lastFrame;
            body.generate_audio = false;
            console.log(`[fal-kling] keyframed-start-end: end_image_url set → generate_audio forced false`);
        }

        // Store endpoint in body for asyncLifecycle.submit to use.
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
            throw new Error('Kling v2.6 returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        return {
            provider: 'fal-kling',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('kling-v2.6-fal', durationSec),
            metadata: { model: 'kling-v2.6', durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ── (identical fal queue pattern to fal-seedance-2.5)
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || 'fal-ai/kling-video/v2.6/pro/image-to-video';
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
                throw new Error(`Kling v2.6 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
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

            console.log(`[fal-kling] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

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
                console.warn(`[fal-kling] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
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
                throw new ProviderJobFailedError(`Kling v2.6 generation failed: ${failDetail}`);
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
                    console.warn(`[fal-kling] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`Kling v2.6 result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                await fetch(`https://queue.fal.run/fal-ai/kling-video/v2.6/pro/image-to-video/requests/${requestId}/cancel`, {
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
        const cost = videoCostUsd('kling-v2.6-fal', durationSec);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $0.14/sec (kling-v2.6, audio ON; $0.07/sec audio OFF)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapKlingError,
};

export default falKlingManifest;
