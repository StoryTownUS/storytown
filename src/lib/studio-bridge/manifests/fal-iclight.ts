/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-iclight (relight — DEREGISTERED)

   Provider: fal.ai · IC-Light V2
   Capability: NONE — see t_fae58bc1 (Axon live test, 2026-10-12): IC-Light
               relocates/repaints the WHOLE background instead of just relighting
               the subject's lighting. Not recommended; capabilities: [] below so
               it's never surfaced to getProvidersForCapability()/the editor. The
               manifest is kept (not deleted) so this history + the live-test
               finding stay documented, and so re-enabling is a one-line revert
               if a future IC-Light version fixes the background behavior.
   Auth: API key (FAL_KEY)  — BYOK, house law 1 (reuses the fal key)

   Endpoint verified against fal's official model page (2026-09-29) and queue docs
   (2026-10-12, https://fal.ai/models/fal-ai/iclight-v2/api):
     POST https://queue.fal.run/fal-ai/iclight-v2   (Endpoint ID: fal-ai/iclight-v2)
     https://fal.ai/models/fal-ai/iclight-v2/api
   Input:  { prompt, image_url }  — prompt describes the new lighting (direction/color).
   Output: { images: [{ url, width, height, content_type }] }
   Cost:   $0.10 / megapixel (fal.ai/models/fal-ai/iclight-v2, 2026-09-29).

   ASYNC QUEUE (fal.ai submit → poll status → fetch result), mirrors fal-ltx.
   wireVerified: TRUE — live-verified 2026-10-12 by headdev, real fal generation.
   The live test measured ~157s wall time — well past the /api/studio-bridge
   SERVER_TIMEOUT_MS (110s) for a plain sync fetch, which would ALWAYS time out in
   the app. Fix (this file): moved to the fal.ai queue lifecycle (submit/poll/result)
   via `asyncLifecycle`, same pattern as fal-ltx — the executor already polls with
   its own 10-minute ceiling, so no server timeout is raised.
   The live test ALSO found IC-Light replaces the whole background (street → field)
   while relighting, not just the subject's lighting — the description below says
   so explicitly; the UI must never promise "keeps the background".

   NODE-SAFE: registry.ts is imported by client components (SettingsPanel), so this
   manifest imports nothing Node-only (no sharp/fs/child_process/process.env).
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    ImageGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Key Validation (same lightweight fal auth-check as the other fal manifests) ───
// ─── Error Mapping (fal) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai IC-Light error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

const FAL_ICLIGHT_ENDPOINT = 'fal-ai/iclight-v2';

// ─── The Manifest ───
export const falIclightManifest: ProviderManifest = {
    id: 'fal-iclight',
    name: 'IC-Light V2',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/iclight-v2'],
    description: 'Relight a photo and regenerate its surroundings to match the new light direction/color (IC-Light V2) via fal.ai — this REPLACES the background to sell the new lighting; it does not preserve the original backdrop.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: [], // relight REMOVED (Axon live test 2026-10-12: IC-Light repaints/relocates
    // the whole background instead of just relighting the subject — not recommended; see the
    // description above). Kept registered (wireVerified stays true for its own tests) but with
    // no capabilities means getProvidersForCapability() never surfaces it. FLUX Kontext remains
    // the fal-side instruct-edit path, unaffected by this change.
    priority: 2, // behind the primary relight engine (nano-banana) when a fal key is present

    resolutions: ['1080p'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true, // live-verified 2026-10-12 by headdev, real fal generation
    aggregator: true,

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

    models: [
        {
            id: 'iclight-v2',
            name: 'IC-Light V2',
            sourceUrl: 'https://github.com/lllyasviel/IC-Light/discussions/98',
            checkedAt: '2026-11-24',
            costPerUnit: 0.10,
            unit: 'per-image',
            supportedFeatures: ['relight', 'light-direction', 'background-change'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/iclight-v2 { prompt, image_url }
    // NOTE: this builds the flat INNER input object. asyncLifecycle.submit below
    // posts it directly to queue.fal.run (fal's raw queue API wants flat JSON, not
    // { input: ... } — see fal-ltx for the same convention).
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const imageUrl = imgReq.image || imgReq.imageUrl || '';
        return {
            url: `https://queue.fal.run/${FAL_ICLIGHT_ENDPOINT}`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                prompt: req.prompt,
                image_url: imageUrl,
                output_format: 'png',
            },
        };
    },

    // Response: { images: [{ url }] } (fallback image.url)
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { images?: Array<{ url?: string }>; image?: { url?: string } };
        const url = data?.images?.[0]?.url || data?.image?.url || '';
        if (!url) throw new Error('fal.ai IC-Light V2 returned no image URL');
        return {
            provider: 'fal-iclight',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.10,
        };
    },

    responseType: 'json',

    // Surface: Async Lifecycle — fal.ai queue submit → poll status → fetch result.
    // Mirrors fal-ltx's asyncLifecycle exactly (same raw-HTTP queue API conventions):
    // flat JSON body, pollUrl encodes "statusUrl|||responseUrl", 3x retry on result fetch.
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const submitRes = await fetch(`https://queue.fal.run/${FAL_ICLIGHT_ENDPOINT}`, {
                method: 'POST',
                headers: {
                    'Authorization': `Key ${key}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(reqBody),
            });

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`fal.ai IC-Light submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }

            const submitData = await submitRes.json() as {
                request_id: string;
                status_url?: string;
                response_url?: string;
            };

            const requestId = submitData.request_id;
            const statusUrl = submitData.status_url ||
                `https://queue.fal.run/${FAL_ICLIGHT_ENDPOINT}/requests/${requestId}/status`;
            const responseUrl = submitData.response_url ||
                `https://queue.fal.run/${FAL_ICLIGHT_ENDPOINT}/requests/${requestId}/response`;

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
                console.warn(`[fal-iclight] Poll non-ok: HTTP ${res.status}`);
                return { done: false };
            }

            const data = await res.json() as {
                status: string;
                error?: string;
                response_url?: string;
            };

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`fal.ai IC-Light generation failed: ${data.error || 'Unknown error'}`);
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
                }

                if (!resultRes?.ok) {
                    throw new Error(`fal.ai IC-Light result fetch failed: ${lastErr}`);
                }

                const result = await resultRes.json();
                return { done: true, result };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                await fetch(`https://queue.fal.run/${FAL_ICLIGHT_ENDPOINT}/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Key ${key}` },
                });
            } catch {
                // Best-effort cancel
            }
        },
    },

    // $0.10/MP — a single ~1MP relight is the common case; report it as the point estimate.
    costEstimator: (): CostEstimate => ({ min: 0.10, max: 0.10, unit: 'per megapixel' }),

    errorMapper: mapFalError,
};
