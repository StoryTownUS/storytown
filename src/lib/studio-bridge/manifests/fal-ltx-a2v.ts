/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — fal.ai LTX 2.3 Quality Audio-to-Video

   Dedicated manifest for the fal-ai/ltx-2.3-quality/audio-to-video
   endpoint. Uses the fal queue system (submit → poll → result).

   Pricing: $0.0024075/megapixel (w × h × frames, MP rounded up) — ltxA2vBill.

   See also: manifests/fal-ltx.ts (LTX 2.5 — text/image/video-to-video)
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
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Endpoint ───

const FAL_ENDPOINT = 'fal-ai/ltx-2.3-quality/audio-to-video';

// ─── Megapixel Pricing ───
// Verified 2026-11-07 against fal.ai/models/fal-ai/ltx-2.3-quality/audio-to-video/llms.txt
// ("Your request will cost $0.0024075 per megapixel of generated video data
// (width × height × frames), rounded up"). Price rose from the earlier $0.001605/MP
// verified 2026-10-19 — always re-read the live page, never reuse an old rate.

const COST_PER_MEGAPIXEL = 0.0024075;

/** THE size this door sends (fal `resolution` {width,height} = "Final output size", openapi read 2026-11-12):
 *  the asked 720p/1080p in the shot's shape. Wire, price and pixel table (sentSizes) all read this. */
export function ltxA2vSize(resolution?: string, aspect?: string): { width: number; height: number } {
    const [long, short] = resolution === '1080p' ? [1920, 1080] : [1280, 720];
    return aspect === '9:16' ? { width: short, height: long } : { width: long, height: short };
}

/** SHIP R-14 (2026-11-13, measured live): sent {1280,720}, fal MADE 1280×768 — each side rounded UP to a multiple of 64.
 *  The wire keeps the asked size (ENGINE FIXES lock); the card's size and the bill are what fal really makes.
 *  ponytail: one measured point (720 → 768); re-measure 1080p / 9:16 if a take ever disagrees. */
export function ltxA2vMade(resolution?: string, aspect?: string): { width: number; height: number } {
    const { width, height } = ltxA2vSize(resolution, aspect);
    return { width: Math.ceil(width / 64) * 64, height: Math.ceil(height / 64) * 64 };
}

/** Compute cost: fal bills megapixels (w × h × frames) ROUNDED UP (its own example: 121 f × 1280×720 ≈ 112 MP = $0.270). */
function megapixelCost(width: number, height: number, numFrames: number): number {
    const megapixels = Math.ceil((width * height * numFrames) / 1_000_000);
    return +((megapixels * COST_PER_MEGAPIXEL).toFixed(4));
}

/** SHIP R-14: THE bill of one run — the card (costEstimator) and the finished take (responseTransformer) read this
 *  ONE formula. match_audio_length is always sent, so fal's frames = the sent sound's seconds × fps + 1 (≤ 481). */
export function ltxA2vBill(req: GenerationRequest): { numFrames: number; width: number; height: number; cost: number } {
    const vidReq = req as VideoGenerationRequest;
    const opts = req.providerOptions ?? {};
    const audioSec = vidReq.audioDurationSec ?? vidReq.duration ?? 6;
    const fps = typeof opts.fps === 'number' ? opts.fps : 24;
    const numFrames = typeof opts.numFrames === 'number' ? opts.numFrames : Math.max(9, Math.min(481, Math.round(audioSec * fps) + 1));
    const { width, height } = ltxA2vMade(vidReq.resolution, req.aspectRatio);
    return { numFrames, width, height, cost: megapixelCost(width, height, numFrames) };
}

// ─── Error Mapper ───

function mapFalLtxA2vError(status: number, body: unknown): MappedError {
    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage:
                'fal.ai key is missing or invalid. Add your FAL_KEY in Settings → Keys.',
            retryable: false,
        };
    }
    if (status === 402) {
        return {
            category: 'billing_required',
            userMessage:
                'fal.ai account has insufficient credits. Top up at fal.ai/dashboard/billing.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'fal.ai rate limit hit — retrying shortly.',
            retryable: true,
        };
    }
    return {
        category: 'unknown',
        userMessage: `fal.ai LTX 2.3 Quality error (${status}): ${(body || 'Unknown error').toString().slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── The Manifest ───

export const falLtxA2vManifest: ProviderManifest = {
    id: 'fal-ltx-a2v',
    name: 'LTX 2.3 Quality · Audio to Video',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/ltx-2.3-quality/audio-to-video'],
    description:
        'LTX-2.3 Quality (22B) audio-to-video via fal.ai queue. ' +
        'Generates a video clip synced to an audio track — exactly as long as the audio (up to 20 s). ' +
        'Uses FAL_KEY for auth. Async submit/poll lifecycle.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 50%, 50%)',

    // ── Surface 1: Capabilities ──
    // Only audio-to-video — the full LTX 2.5 manifest handles t2v/i2v/v2v.
    capabilities: ['audio-to-video'],
    priority: 4, // Below ltx-direct (2), google-veo (1), and fal-ltx (3)

    // ── Resolution ──
    // fal's `resolution` takes {width,height} ("Final output size") — the wire sends ltxA2vSize.
    resolutions: ['720p', '1080p'],
    resolutionFormat: (r) => {
        switch (r) {
            case '4k':
                return '2160p';
            case '1080p':
                return '1080p';
            case '720p':
                return '720p';
            default:
                return '1080p';
        }
    },
    wireVerified: false, // Not yet live-tested (new manifest)

    // ── Surface 2: Auth ──
    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, Authorization: `Key ${key}` },
        }),
    },

    // ── Surface 3: Models ──
    models: [
        {
            id: 'ltx-2.3-quality-a2v',
            name: 'LTX-2.3 Quality Audio-to-Video (fal.ai)',
            sourceUrl: 'https://docs.ltx.io/models/ltx-2-3',
            checkedAt: '2026-11-24',
            costPerUnit: COST_PER_MEGAPIXEL,
            unit: 'per-second', // megapixel pricing; per-second unit for type compat only
            supportedFeatures: ['audio-to-video', '720p', '1080p'],
        },
    ],

    // ── Surface 4: Request Transformer ──
    // Transforms GenerationRequest → fal.ai queue submit payload.
    // NOTE: The requestTransformer builds the INNER input object.
    //       asyncLifecycle.submit wraps it for the queue API.
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;

        // audio_url is REQUIRED by this endpoint
        if (!vidReq.audio && !vidReq.audioUrl) {
            throw new Error(
                'LTX 2.3 Quality audio-to-video requires an audio clip (audio or audioUrl).'
            );
        }

        // Loud error: out-of-range audio (LTX 2.3 Quality a2v: 2–20 s).
        const audioSec = vidReq.audioDurationSec ?? vidReq.duration ?? 6;
        if (audioSec < 2 || audioSec > 20) {
            throw new Error(
                `LTX 2.3 Quality a2v makes video from 2–20 s of sound. This audio is ${audioSec.toFixed(1)}s — ` +
                `split the segment into shorter chunks before you fire.`
            );
        }

        const input: Record<string, unknown> = {
            audio_url: vidReq.audioUrl || vidReq.audio,
        };

        // Optional first-frame image
        if (vidReq.firstFrame) {
            input.image_url = vidReq.firstFrame;
        }

        // The asked size (owner 2026-11-13) — never fal's 'auto' default, which ignores the size picked.
        input.resolution = ltxA2vSize(vidReq.resolution, req.aspectRatio);

        // Optional prompt
        if (req.prompt) {
            input.prompt = req.prompt;
        }

        // Match audio length: default true per schema — always send explicitly
        input.match_audio_length = true;

        // Audio strength: default 1.0 per schema
        input.audio_strength = 1.0;

        // Provider options overrides (passthrough for advanced users)
        const opts = req.providerOptions ?? {};
        if (opts.videoQuality) {
            input.video_quality = opts.videoQuality; // "standard" | "high" | "ultra"
        } else {
            input.video_quality = 'high'; // default per schema
        }
        if (typeof opts.numInferenceSteps === 'number') {
            input.num_inference_steps = opts.numInferenceSteps;
        }
        if (typeof opts.guidanceScale === 'number') {
            input.guidance_scale = opts.guidanceScale;
        }
        if (typeof opts.numFrames === 'number') {
            input.num_frames = opts.numFrames;
        }
        if (typeof opts.fps === 'number') {
            input.fps = opts.fps;
        }
        if (typeof opts.seed === 'number') {
            input.seed = opts.seed;
        }

        // Internal marker so asyncLifecycle.submit knows which endpoint to hit.
        // Stripped before the request actually goes over the wire.
        (input as Record<string, unknown>).__falEndpoint = FAL_ENDPOINT;

        return {
            url: `https://queue.fal.run/${FAL_ENDPOINT}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: input,
        };
    },

    // ── Surface 5: Response Transformer ──
    // Transforms fal.ai result JSON → GenerationResult
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const result = raw as {
            video?: { url: string; width?: number; height?: number };
            seed?: number;
        };

        if (!result?.video?.url) {
            throw new Error('fal.ai LTX 2.3 Quality returned no video URL in result');
        }

        // SHIP R-14: the bill = the card's formula (live: a made-up 49 frames × 1280×720 billed $0.1087 for a 5 s file).
        const { numFrames, height: h, cost } = ltxA2vBill(req);

        // Derive resolution label from height
        const resolution =
            h >= 2160 ? '4k' : h >= 1080 ? '1080p' : h >= 720 ? '720p' : '480p';

        const audioDurationSec = vidReq.audioDurationSec;

        return {
            provider: 'fal-ltx-a2v',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url, // fal.ai returns a public CDN URL
            cost,
            metadata: {
                resolution,
                audioDurationSec,
                numFrames,
                responseMode: 'async-queue',
                billedOn: 'megapixels',
                seed: result.seed,
            },
        };
    },

    // ── Surface 5b: Response Type ──
    responseType: 'json',

    // ── Surface 6: Async Lifecycle ──
    // fal.ai uses submit → poll status → fetch result (queue pattern)
    //
    // IMPORTANT: fal.ai's raw HTTP queue API expects the model input fields
    // DIRECTLY in the JSON body — NOT wrapped in { input: { ... } }.
    // The { input: } wrapping is an SDK-level convention. When using raw
    // fetch, send flat JSON.
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint =
                (reqBody.__falEndpoint as string) || FAL_ENDPOINT;
            const { __falEndpoint: _marker, ...cleanBody } = reqBody;

            console.log(
                `[fal-ltx-a2v] Submitting to ${endpoint} — keys: [${Object.keys(cleanBody).join(', ')}]`
            );

            const submitRes = await fetch(
                `https://queue.fal.run/${endpoint}`,
                {
                    method: 'POST',
                    headers: {
                        Authorization: `Key ${key}`,
                        'Content-Type': 'application/json',
                    },
                    // Flat JSON — no { input: ... } wrapper for raw HTTP queue API
                    body: JSON.stringify(cleanBody),
                }
            );

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(
                    `fal.ai LTX 2.3 Quality submit error (${submitRes.status}): ${err.slice(0, 300)}`
                );
            }

            const submitData = (await submitRes.json()) as {
                request_id: string;
                status_url?: string;
                response_url?: string;
            };

            const requestId = submitData.request_id;
            const statusUrl =
                submitData.status_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/status`;
            const responseUrl =
                submitData.response_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/response`;

            console.log(`[fal-ltx-a2v] Submit OK — request_id=${requestId}`);

            return {
                jobId: `${requestId}|${endpoint}`,
                pollUrl: `${statusUrl}|||${responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            // pollUrl is encoded as "statusUrl|||responseUrl" by submit()
            const [statusUrl, responseUrl] = pollUrl.split('|||');

            const res = await fetch(statusUrl, {
                headers: { Authorization: `Key ${key}` },
            });

            if (!res.ok) {
                // Non-ok responses during polling are transient — return not-done
                console.warn(`[fal-ltx-a2v] Poll non-ok: HTTP ${res.status}`);
                return { done: false };
            }

            const data = (await res.json()) as {
                status: string;
                error?: string;
                error_type?: string;
                queue_position?: number;
                response_url?: string;
            };

            console.log(
                `[fal-ltx-a2v] Poll: status=${data.status} queue_position=${data.queue_position ?? '?'}`
            );

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(
                    `fal.ai LTX 2.3 Quality generation failed: ${data.error || 'Unknown error'}`
                );
            }

            if (data.status === 'COMPLETED') {
                // Use the response_url from status response if available,
                // otherwise fall back to the one encoded in pollUrl
                const resultUrl = data.response_url || responseUrl;
                console.log(`[fal-ltx-a2v] Fetching result from: ${resultUrl}`);

                // Fetch the result with retry (fal.ai can transiently fail
                // right after COMPLETED)
                let resultRes: Response | null = null;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) {
                        console.log(
                            `[fal-ltx-a2v] Result fetch retry ${attempt + 1}/3...`
                        );
                        await new Promise((r) => setTimeout(r, attempt * 2000));
                    }
                    resultRes = await fetch(resultUrl, {
                        headers: { Authorization: `Key ${key}` },
                    });
                    if (resultRes.ok) break;
                    const errBody = await resultRes
                        .text()
                        .catch(() => '(unreadable)');
                    lastErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                    // SHIP R-8: 400/422 on a finished job = fal refused it for good — terminal, never re-checked.
                    if (resultRes.status === 400 || resultRes.status === 422) throw new ProviderJobFailedError(`fal refused the job: ${errBody.slice(0, 300)}`);
                    console.warn(
                        `[fal-ltx-a2v] Result fetch attempt ${attempt + 1} failed: ${lastErr}`
                    );
                }

                if (!resultRes?.ok) {
                    throw new Error(
                        `fal.ai LTX 2.3 Quality result fetch failed: ${lastErr}`
                    );
                }

                const result = await resultRes.json();
                return { done: true, result };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            // jobId is "requestId|endpoint" — extract both
            const [requestId, endpoint] = jobId.split('|');
            try {
                await fetch(
                    `https://queue.fal.run/${endpoint}/requests/${requestId}/cancel`,
                    {
                        method: 'PUT',
                        headers: { Authorization: `Key ${key}` },
                    }
                );
            } catch {
                // Best-effort cancel
            }
        },
    },

    // ── Surface 7: Cost Estimator ──
    // Bills per megapixel (w × h × frames). Compute an EXACT number from the request's
    // own duration/resolution — never a padded {min,max} range (the AD treats a range
    // as "no price yet", so this must resolve to one number).
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { numFrames, width, height, cost } = ltxA2vBill(req);

        return {
            min: cost,
            max: cost,
            unit: `${numFrames} fr × ${width}×${height} @ $${COST_PER_MEGAPIXEL}/MP`,
        };
    },

    // ── Surface 8: Error Mapper ──
    errorMapper: mapFalLtxA2vError,
};
