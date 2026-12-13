/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — fal.ai LTX 2.5 Pro Audio-to-Video

   Dedicated manifest for lightricks/ltx-2.5/audio-to-video/pro.
   Uses the fal queue system (submit → poll → result).
   Pro tier: higher quality output, shorter max duration (2–10 s)
   compared to Fast (2–20 s).

   Wire contract (verified 2026-10-16 against fal OpenAPI):
     - audio_url (REQUIRED, 2–10 s data URI or public URL)
     - image_url (optional first frame, data URI or URL)
     - prompt (optional)
     - aspect_ratio (optional: 'auto' | '16:9' | '9:16')
     - enable_safety_checker (optional)
     NO duration/resolution/generate_audio fields — output length
     is set by the audio; resolution determined by the inputs.

   Pricing (fal.ai/ltx-2.5, verified 2026-10-12):
     720p $0.12/s, 1080p $0.17/s.
   Billed per second of input audio.

   See also: manifests/fal-ltx.ts (unified LTX 2.5 — t2v/i2v/v2v/a2v)
             manifests/fal-ltx-fast-a2v.ts (Fast tier, 2–20 s)
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    GenerationResult,
    VideoGenerationRequest,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { videoCostUsd } from '../video-pricing';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Endpoint ───

const FAL_ENDPOINT = 'lightricks/ltx-2.5/audio-to-video/pro';

// ─── Audio range (fal docs: "Duration should be between 2 and 10 seconds") ───

const AUDIO_MIN_SEC = 2;
const AUDIO_MAX_SEC = 10;

// ─── Key Validation ───

// ─── Error Mapper ───

function mapFalLtxProA2vError(status: number, body?: string): MappedError {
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
        userMessage: `LTX 2.5 Pro a2v error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── The Manifest ───

export const falLtxProA2vManifest: ProviderManifest = {
    id: 'fal-ltx-pro-a2v',
    name: 'LTX 2.5 Pro · Audio to Video',
    organization: 'fal.ai',
    falEndpoints: ['lightricks/ltx-2.5/audio-to-video/pro'],
    description:
        'LTX 2.5 Pro audio-to-video via fal.ai queue. ' +
        'Generates a higher-quality video clip synced to an audio track (2–10 s). ' +
        'Accepts an optional first-frame image. Uses FAL_KEY for auth. ' +
        'Async submit/poll lifecycle.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(290, 55%, 55%)',

    // ── Surface 1: Capabilities ──
    capabilities: ['audio-to-video'],
    priority: 3,

    // ── Resolution ──
    // fal's endpoint has NO size input (openapi read 2026-11-12: only aspect_ratio auto/16:9/9:16), so no size
    // choice is offered (owner 2026-11-13): the one size fal documents — "billed … per second of input audio at
    // 1080p" (https://fal.ai/models/lightricks/ltx-2.5/audio-to-video/pro/llms.txt).
    resolutions: ['1080p'],
    wireVerified: false,
    aggregator: true,

    // ── Surface 2: Auth ──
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

    // ── Surface 3: Models ──
    models: [
        {
            id: 'ltx-2-5-pro-a2v',
            name: 'LTX-2.5 Pro Audio-to-Video (fal.ai)',
            sourceUrl: 'https://docs.ltx.io/api-changelog/2026/8/11',
            checkedAt: '2026-11-24',
            costPerUnit: 0.17,
            unit: 'per-second',
            supportedFeatures: ['audio-to-video', 'image-reference'],
        },
    ],

    // ── Surface 4: Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;

        // audio is REQUIRED by this endpoint
        if (!vidReq.audio && !vidReq.audioUrl && !vidReq.audioBase64) {
            throw new Error(
                'LTX 2.5 Pro audio-to-video requires an audio clip (audio, audioUrl, or audioBase64+audioMimeType).'
            );
        }

        // Loud guard: reject audio outside the 2–10 s range.
        // Duration derives from the sent audio (never the segment span).
        const audioSec = vidReq.audioDurationSec ?? 6;
        if (audioSec < AUDIO_MIN_SEC || audioSec > AUDIO_MAX_SEC) {
            throw new Error(
                `LTX 2.5 Pro makes video from 2-10 s of sound. This audio is ${audioSec.toFixed(1)}s — ` +
                `split the segment or switch to LTX 2.5 Fast (supports 2-20 s).`
            );
        }

        // Construct the data URI from raw base64 + MIME when present;
        // otherwise use the pre-assembled audio/audioUrl fields.
        const audioUri = (vidReq.audioBase64 && vidReq.audioMimeType)
            ? `data:${vidReq.audioMimeType};base64,${vidReq.audioBase64}`
            : (vidReq.audio || vidReq.audioUrl);

        const input: Record<string, unknown> = {
            audio_url: audioUri,
        };

        // Optional prompt
        if (req.prompt) {
            input.prompt = req.prompt;
        }

        // Optional first-frame image (data URI or URL)
        if (vidReq.firstFrame) {
            input.image_url = vidReq.firstFrame;
        }

        // Optional aspect ratio
        if (req.aspectRatio === '16:9' || req.aspectRatio === '9:16') {
            input.aspect_ratio = req.aspectRatio;
        }

        // Prompt strength (`guidance_scale`, maker default 5) — from the shot panel's "Prompt
        // strength" slider via providerOptions.guidanceScale. Unset = omit → fal's default.
        const opts = req.providerOptions ?? {};
        if (typeof opts.guidanceScale === 'number') {
            input.guidance_scale = opts.guidanceScale;
        }

        // Internal marker for asyncLifecycle.submit
        input.__falEndpoint = FAL_ENDPOINT;

        return {
            url: `https://queue.fal.run/${FAL_ENDPOINT}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: input,
        };
    },

    // ── Surface 5: Response Transformer ──
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const result = raw as { video?: { url: string; width?: number; height?: number }; seed?: number };

        if (!result?.video?.url) {
            throw new Error('LTX 2.5 Pro returned no video URL.');
        }

        // Bill using the actual output height when available; default to 1080p rate.
        const h = result.video.height ?? 1080;
        const resolution = h >= 2160 ? '4k' : h >= 1440 ? '1440p' : h >= 1080 ? '1080p' : '720p';
        const perSec = resolution === '1080p' ? 0.17 : 0.12;
        const durationSec = vidReq.audioDurationSec ?? 6;

        return {
            provider: 'fal-ltx-pro-a2v',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: +(durationSec * perSec).toFixed(4),
            metadata: {
                resolution,
                durationSec,
                responseMode: 'async-queue',
                billedOn: 'input-audio-seconds',
                seed: result.seed,
            },
        };
    },

    responseType: 'json',

    // ── Surface 6: Async Lifecycle ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody.__falEndpoint as string) || FAL_ENDPOINT;
            const { __falEndpoint: _marker, ...cleanBody } = reqBody;

            console.log(`[fal-ltx-pro-a2v] Submitting to ${endpoint} — keys: [${Object.keys(cleanBody).join(', ')}]`);

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: {
                    'Authorization': `Key ${key}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(cleanBody),
            });

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`LTX 2.5 Pro submit error (${submitRes.status}): ${err.slice(0, 300)}`);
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

            console.log(`[fal-ltx-pro-a2v] Submit OK — request_id=${requestId}`);

            return {
                jobId: `${requestId}|${endpoint}`,
                pollUrl: `${statusUrl}|||${responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');

            const res = await fetch(statusUrl, {
                headers: { 'Authorization': `Key ${key}` },
            });

            if (!res.ok) {
                console.warn(`[fal-ltx-pro-a2v] Poll non-ok: HTTP ${res.status}`);
                return { done: false };
            }

            const data = await res.json() as {
                status: string;
                error?: string;
                queue_position?: number;
                response_url?: string;
            };

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`LTX 2.5 Pro generation failed: ${data.error || 'Unknown'}`);
            }

            if (data.status === 'COMPLETED') {
                const resultUrl = data.response_url || responseUrl;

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
                    console.warn(`[fal-ltx-pro-a2v] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`LTX 2.5 Pro result fetch failed: ${lastErr}`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            try {
                await fetch(`https://queue.fal.run/${endpoint}/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Key ${key}` },
                });
            } catch { /* best-effort */ }
        },
    },

    // ── Surface 7: Cost Estimator ──
    // Bills per second of input audio at the resolved rate.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const durationSec = vidReq.audioDurationSec ?? 6;
        const cost = videoCostUsd('ltx-2-5-pro', durationSec, '1080p');
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $0.17/s (ltx-2.5-pro, a2v @1080p)`,
        };
    },

    // ── Surface 8: Error Mapper ──
    errorMapper: mapFalLtxProA2vError,
};

export default falLtxProA2vManifest;
