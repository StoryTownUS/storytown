/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — fal.ai Seedance 2.5 Audio-to-Video

   Dedicated manifest for the bytedance/seedance-2.5/reference-to-video
   endpoint in its audio-driven mode: the segment's audio slice is passed as
   an AUDIO REFERENCE (audio_urls[]) that drives on-screen rhythm and
   timing, with the shot's picture as an image reference (image_urls[]).
   Uses the fal queue system (submit → poll → result).

   OWNER PICK (the owner, 2026-10-19): engine for the Klotho run —
   "Seedance 2.5 at 480p … it can accept the audio it can accept the image."
   Resolution therefore defaults to 480p (~$0.2205/s), not 720p.

   Verified against fal.ai docs 2026-10-19:
     - https://fal.ai/models/bytedance/seedance-2.5/reference-to-video
     - Reference audio: MP3/WAV, up to 10 files, each 1.8–30.2 s, ≤15 MB.
     - Reference images: up to 30, ≤30 MB each.
     - Prompt addresses references positionally: [Audio1], [Image1] /
       @Audio1, @Image1 (both spellings accepted).
     - Duration: "auto" or 4–30 s; audio+visual generated jointly, which is
       what makes reference audio a real timing signal for the action.
     - Pricing: ~$0.2205/s @ 480p, ~$0.4730/s @ 720p, ~$1.164/s @ 1080p (read 2026-11-11).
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

// ─── Key Validation (same format rules as fal-ltx) ───
// ─── Endpoint ───

const FAL_ENDPOINT = 'bytedance/seedance-2.5/reference-to-video';

// ─── Per-second pricing (fal.ai, verified 2026-10-19) ───

const COST_PER_SEC_480P = 0.2205;
const COST_PER_SEC_720P = 0.473;
// H-RUN-90 fix (2026-11-11): fal's page https://fal.ai/models/bytedance/seedance-2.5/reference-to-video/llms.txt
// takes resolution "480p" | "720p" | "1080p" and prices 1080p "roughly $1.164 per second". The old wire sent 480p for 1080p.
const COST_PER_SEC_1080P = 1.164;
const PER_SEC: Record<string, number> = { '480p': COST_PER_SEC_480P, '720p': COST_PER_SEC_720P, '1080p': COST_PER_SEC_1080P };

/** The ONE size rule — wire, price and result all read it: the size picked, else 480p (owner pick). */
export function seedanceA2vResolution(r?: string): '480p' | '720p' | '1080p' {
    return r === '720p' || r === '1080p' ? r : '480p';
}

function seedanceA2vCostUsd(resolution: string, durationSec: number): number {
    return +(durationSec * PER_SEC[seedanceA2vResolution(resolution)]).toFixed(4);
}

// ─── Error Mapper ───

function mapFalSeedanceA2vError(status: number, body: unknown): MappedError {
    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage: 'fal.ai key is missing or invalid. Add your FAL_KEY in Settings → Keys.',
            retryable: false,
        };
    }
    if (status === 402) {
        return {
            category: 'insufficient_credits',
            userMessage: 'fal.ai account has insufficient credits. Top up at fal.ai/dashboard/billing.',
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
        userMessage: `fal.ai Seedance 2.5 error (${status}): ${(body || 'Unknown error').toString().slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── The Manifest ───

export const falSeedanceA2vManifest: ProviderManifest = {
    id: 'fal-seedance-a2v',
    name: 'Seedance 2.5 · Audio to Video',
    organization: 'fal.ai',
    falEndpoints: ['bytedance/seedance-2.5/reference-to-video'],
    description:
        'Seedance 2.5 audio-to-video via fal.ai queue. The segment\'s own audio slice is ' +
        'passed as a reference that drives rhythm and timing ([Audio1]); the shot\'s picture ' +
        'travels with it as [Image1]. Defaults to 480p per the owner\'s pick. Uses FAL_KEY ' +
        'for auth. Async submit/poll lifecycle.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // ── Surface 1: Capabilities ──
    capabilities: ['audio-to-video'],
    priority: 2, // Owner's engine pick — ranks above the fal-ltx-a2v fallback (4)

    // ── Resolution ──
    // 480p is the owner's pick and this manifest's default (cheapest, test run).
    resolutions: ['720p', '1080p'],
    wireVerified: false, // Not yet live-tested (new manifest)

    // ── Surface 2: Auth ───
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
            id: 'seedance-2.5-a2v',
            name: 'Seedance 2.5 Audio-to-Video (fal.ai)',
            sourceUrl: 'https://seed.bytedance.com/en/seedance2_5',
            checkedAt: '2026-11-24',
            costPerUnit: COST_PER_SEC_480P,
            unit: 'per-second',
            supportedFeatures: ['audio-to-video', '480p', '720p', '1080p'],
            // AD-FIX I1 (KR5-1): reference-to-video only — the shot's picture is image_urls[0] ("Begin from the scene in
            // [Image1]"), a reference, not a first frame. A shot that starts from its first frame is refused on it.
            firstFrameIsReference: true,
        },
    ],

    // ── Surface 4: Request Transformer ──
    // fal raw queue API: model input fields DIRECTLY in the JSON body — no
    // { input: … } wrapper.
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;

        // audio is REQUIRED — a rhythm-driven shot without sound is nothing.
        if (!vidReq.audio && !vidReq.audioUrl) {
            throw new Error(
                'Seedance 2.5 audio-to-video requires an audio clip (audio or audioUrl).'
            );
        }

        // Duration: follow the audio slice — clamp to fal's 4–30 s wire range.
        // Loud error: out-of-range audio (fal: 1.8–30.2 s). NEVER silently clamp.
        const audioSec = vidReq.audioDurationSec ?? 6;
        if (audioSec < 1.8 || audioSec > 30.2) {
            throw new Error(
                `Seedance 2.5 a2v makes video from 1.8–30.2 s of sound. This audio is ${audioSec.toFixed(1)}s — ` +
                `split the segment into shorter chunks before you fire.`
            );
        }
        const dur = Math.max(4, Math.min(30, Math.round(audioSec)));

        // Resolution: the size picked (480p / 720p / 1080p), else 480p (owner pick).
        const resolution = seedanceA2vResolution(vidReq.resolution as string);

        // Prompt: user words + the positional directives the endpoint expects.
        const refDirective = [
            'Match the performance to the rhythm and timing of [Audio1].',
            vidReq.firstFrame ? 'Begin from the scene in [Image1] and keep its look.' : '',
        ].filter(Boolean).join(' ');

        const body: Record<string, unknown> = {
            prompt: `${req.prompt || ''} ${refDirective}`.trim(),
            audio_urls: [vidReq.audioUrl || vidReq.audio],
            resolution,
            duration: String(dur),
            aspect_ratio: 'auto', // inherit the reference image's framing
            // Film audio comes from the mix track on the timeline — the
            // generated clip itself stays silent (no wasted native audio).
            generate_audio: false,
        };

        // The shot's picture as an image reference (first frame of the look).
        if (vidReq.firstFrame) {
            body.image_urls = [vidReq.firstFrame];
        }

        // Seed passthrough for reproducible takes.
        const opts = req.providerOptions ?? {};
        if (typeof (opts as Record<string, unknown>).seed === 'number') {
            body.seed = (opts as Record<string, unknown>).seed;
        }

        // Internal marker so asyncLifecycle.submit knows which endpoint to hit.
        // Stripped before the request actually goes over the wire.
        body.__falEndpoint = FAL_ENDPOINT;

        return {
            url: `https://queue.fal.run/${FAL_ENDPOINT}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // ── Surface 5: Response Transformer ──
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const result = raw as { video?: { url: string; width?: number; height?: number }; seed?: number };

        if (!result?.video?.url) {
            throw new Error('fal.ai Seedance 2.5 returned no video URL in result');
        }

        const resolution = seedanceA2vResolution(vidReq.resolution as string);
        const durationSec = vidReq.audioDurationSec ?? 6;
        const cost = seedanceA2vCostUsd(resolution, durationSec);

        return {
            provider: 'fal-seedance-a2v',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url, // fal.ai returns a public CDN URL
            cost,
            metadata: {
                resolution,
                audioDurationSec: durationSec,
                responseMode: 'async-queue',
                billedOn: 'seconds',
                seed: result.seed,
            },
        };
    },

    responseType: 'json',

    // ── Surface 6: Async Lifecycle ───
    // Identical wire protocol to fal-ltx-a2v: submit → poll status → fetch
    // result; pollUrl encoded as "statusUrl|||responseUrl".
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody.__falEndpoint as string) || FAL_ENDPOINT;
            const { __falEndpoint: _marker, ...cleanBody } = reqBody;

            console.log(
                `[fal-seedance-a2v] Submitting to ${endpoint} — keys: [${Object.keys(cleanBody).join(', ')}]`
            );

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: {
                    Authorization: `Key ${key}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(cleanBody),
            });

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(
                    `fal.ai Seedance 2.5 submit error (${submitRes.status}): ${err.slice(0, 300)}`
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

            console.log(`[fal-seedance-a2v] Submit OK — request_id=${requestId}`);

            return {
                jobId: `${requestId}|${endpoint}`,
                pollUrl: `${statusUrl}|||${responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');

            const res = await fetch(statusUrl, {
                headers: { Authorization: `Key ${key}` },
            });

            if (!res.ok) {
                // Non-ok poll responses are usually transient — stay not-done.
                console.warn(`[fal-seedance-a2v] Poll non-ok: HTTP ${res.status}`);
                return { done: false };
            }

            const data = (await res.json()) as {
                status: string;
                error?: string;
                queue_position?: number;
                response_url?: string;
            };

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(
                    `fal.ai Seedance 2.5 generation failed: ${data.error || 'Unknown'}`
                );
            }

            if (data.status === 'COMPLETED') {
                const resultUrl = data.response_url || responseUrl;

                // Fetch the result with retry (fal can transiently 4xx right
                // after COMPLETED).
                let resultRes: Response | null = null;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) {
                        await new Promise((r) => setTimeout(r, attempt * 2000));
                    }
                    resultRes = await fetch(resultUrl, {
                        headers: { Authorization: `Key ${key}` },
                    });
                    if (resultRes.ok) break;
                    const errBody = await resultRes.text().catch(() => '(unreadable)');
                    lastErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                    console.warn(`[fal-seedance-a2v] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`fal.ai Seedance 2.5 result fetch failed: ${lastErr}`);
                }

                const result = await resultRes.json();
                return { done: true, result };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            try {
                await fetch(`https://queue.fal.run/${endpoint}/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { Authorization: `Key ${key}` },
                });
            } catch {
                // Best-effort cancel
            }
        },
    },

    // ── Surface 7: Cost Estimator ──
    // Bills per second of generated video; 480p default (owner pick).
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const durationSec = vidReq.audioDurationSec ?? 6;
        const resolution = seedanceA2vResolution(vidReq.resolution as string);
        const cost = seedanceA2vCostUsd(resolution, durationSec);
        return {
            min: cost,
            max: cost, // fixed per-second rate — no resolution wiggle once picked
            unit: `${durationSec}s × $${PER_SEC[resolution]}/s (seedance-2.5, ${resolution})`,
        };
    },

    // ── Surface 8: Error Mapper ──
    errorMapper: mapFalSeedanceA2vError,
};
