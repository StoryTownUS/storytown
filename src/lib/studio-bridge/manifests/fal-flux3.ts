/* ═══════════════════════════════════════════════════════════════
   fal-flux3.ts — Flux 3 Studio Bridge manifest.

   Provider:  fal.ai (Black Forest Labs Flux 3 via fal)
   Key:       FAL_KEY
   Capabilities: image-to-video, keyframed-multi

   Structural base copied from fal-seedance-2.5.ts (same fal queue
   submit/poll/response lifecycle, FAL_KEY injectAuth, _endpoint marker).

   Wired endpoints (queue.fal.run):
     - blackforestlabs/flux-3/image-to-video      (image_url required, first frame)
     - blackforestlabs/flux-3/keyframes-to-video  (keyframes: up to 10 {image_url, frame_index})

   Keyframes (card KF-B, 2026-10-22): fal DOES publish a Flux 3 keyframes-to-video
   endpoint — https://fal.ai/models/blackforestlabs/flux-3/keyframes-to-video/llms.txt
   — wired here the same way FLUX 3 Max does. This manifest now advertises
   keyframed-multi (NOT the old 'keyframed via draft = follow-up' note).

   VERIFIED SPECS (fal.ai/models/blackforestlabs/flux-3, 2026-09 / keyframes 2026-10-22):
     - resolution '720p'/'1080p' (default 720p)
     - aspect_ratio 'auto'/21:9/2:1/16:9/4:3/1:1/3:4/9:16
     - duration 'auto' or 5..20 (schema DurationEnum ints → send integer)
     - generate_audio boolean, default true (native audio)
     - image_url required (first frame); keyframes: up to 10, unique frame_index (24 fps)
     - Pricing: $0.17/s @720p, $0.29/s @1080p.

   UPRES LADDER (owner 2026-12-08, "draft to 8K"): BFL's own DRAFT mode — providerOptions.draft sends the same job to
   `<endpoint>/draft` (fal llms.txt, saved verbatim in boards/cc-jobs/prompts/upres-maker-docs/):
     - blackforestlabs/flux-3/image-to-video/draft, …/keyframes-to-video/draft — "$0.06 per second of generated draft
       video (720p)"; input = the same fields minus resolution/seed (prompt, aspect_ratio, duration, generate_audio,
       safety_tolerance, image_url | keyframes). (text-to-video/draft, first-last-frame-to-video/draft and
       extend-video/draft exist too, but this door has no t2v / first-last / extend mode to draft.)
     - Output: video + `draft_cache` ("Durable encrypted cache bundle; pass it to `draft-enhance` for a full-quality
       render. Absent when the partner did not return a cache bundle for this draft.") → the take keeps its URL
       (lib/maker-draft.ts); fal-flux3-draft-enhance.ts finishes it at 1080p. fal documents NO expiry for it — an
       expired/unreachable cache is a loud plain error at finish time, never a silent fallback.
     FLUX 3 Max has NO draft endpoints (fal openapi for blackforestlabs/flux-3-max/image-to-video/draft and flux-3-max/draft-enhance → null,
     checked 2026-12-08) — its ladder draft is its smallest real size.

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
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Endpoint Resolution ───
// keyframed-multi (multiple keyframes w/ frame_index) → keyframes-to-video;
// else single first frame → image-to-video. (Flux 3 has no text-to-video
// endpoint wired here; i2v is the only other one.)
function resolveEndpoint(req: GenerationRequest): string {
    const keyframes = (req as unknown as Record<string, unknown>).keyframes;
    const draft = flux3DraftAsked(req) ? '/draft' : '';
    if (req.capability === 'keyframed-multi' || (Array.isArray(keyframes) && keyframes.length > 0)) {
        return `blackforestlabs/flux-3/keyframes-to-video${draft}`;
    }
    return `blackforestlabs/flux-3/image-to-video${draft}`;
}

/** UPRES LADDER: the shot asked for BFL's draft (providerOptions.draft — the shot's Draft row). */
function flux3DraftAsked(req: GenerationRequest): boolean {
    return (req as unknown as { providerOptions?: { draft?: unknown } }).providerOptions?.draft === true;
}

/** THE FLUX 3 price — quote and Usage: a draft is $0.06/s at its one size (720p); else the per-size rate. */
function flux3Usd(req: GenerationRequest, durationSec: number): number {
    return flux3DraftAsked(req) ? videoCostUsd('flux-3-draft', durationSec) : videoCostUsd('flux-3', durationSec, (req as VideoGenerationRequest).resolution as Resolution | undefined);
}

// ─── Error Mapping ───
function mapFlux3Error(status: number, body?: string): MappedError {
    // FIRST: fal's content check refusing the shot is NOT a broken key/engine
    // (card AD-13) — say it plainly, carry kind:'content-blocked' + the raw detail.
    const blocked = falContentBlockMapping(status, body, 'Flux 3');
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
        userMessage: `Flux 3 error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const flux3VideoControls: VideoControlsDescriptor = {
    // DurationEnum: every whole second 5..20, plus 'auto' for i2v (the
    // keyframes endpoint requires an explicit duration — resolveEndpoint
    // throws if a keyframe request has no duration; the panel always sends one).
    durationsSec: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 'auto'],
    resolutions: ['720p', '1080p', '1440p', '4k'] as Resolution[],   // fal enum 2026-10-18: 720p|1080p|1440p|2160p
    // fal aspect enum 'auto'/21:9/2:1/16:9/4:3/1:1/3:4/9:16 (2:1 omitted from UI subset).
    aspectRatios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    // i2v carries a single first frame; keyframes-to-video carries up to 10.
    supportsLastFrame: false,
    supportsCameraMotion: false,
    // fal generate_audio boolean, default true (native audio).
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'Flux 3 (fal): BFL frontier audio/video, 5–20s, 720p–4K, native audio; single-image I2V + keyframes-to-video (up to 10 pinned frames).',
};

/* ─── Manifest ─── */

export const FAL_FLUX3_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-flux3',
    name: 'Flux 3 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['blackforestlabs/flux-3/image-to-video'],
    description: 'Black Forest Labs Flux 3 — frontier native-audio image-to-video, 5–20s, 720p–4K.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(0, 0%, 20%)',

    // ── Capabilities ──
    capabilities: ['image-to-video', 'keyframed-multi'],
    priority: 2,

    // ── Resolution + Wire Verification ──
    resolutions: ['720p', '1080p', '1440p', '4k'] as Resolution[],   // fal enum 2026-10-18: 720p|1080p|1440p|2160p
    wireVerified: true,
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: flux3VideoControls,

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
            id: 'flux-3',
            name: 'FLUX 3 Video',
            sourceUrl: 'https://docs.bfl.ml/flux_3/flux3_video.md',
            checkedAt: '2026-11-24',
            technicalName: 'Black Forest Labs Flux 3 (via fal.ai)',
            costPerUnit: 0.17,
            unit: 'per-second',
            supportedFeatures: ['image-to-video', 'keyframed-multi', 'native-audio'],
            supportedAspectRatios: ['auto', '21:9', '2:1', '16:9', '4:3', '1:1', '3:4', '9:16'],
            // UPRES LADDER (2026-12-08): BFL's draft (720p) → draft-enhance (full-quality 1080p), fal llms.txt.
            draft: { resolution: '720p', keeps: 'draft_cache_url', sourceUrl: 'https://fal.ai/models/blackforestlabs/flux-3/image-to-video/draft/llms.txt', checkedAt: '2026-12-08' },
            finish: { door: 'fal-flux3-draft-enhance|flux-3-draft-enhance', resolutions: ['1080p'], sourceUrl: 'https://fal.ai/models/blackforestlabs/flux-3/draft-enhance/llms.txt', checkedAt: '2026-12-08' },
        },
    ],

    // ── Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(5, Math.min(20, Math.round(durationSec)));
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || 'auto';
        // Wire '720p'/'1080p'; default 720p.
        const r = vidReq.resolution as string | undefined;
        const resolution = r === '4k' ? '2160p' : r === '1440p' ? '1440p' : r === '1080p' ? '1080p' : '720p';

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            resolution,
            aspect_ratio: aspectRatio,
            // Schema DurationEnum ints → send integer.
            duration: dur,
            // Native audio on by default.
            generate_audio: true,
            seed: Math.floor(Math.random() * 2147483647),
        };

        if (endpoint.endsWith('keyframes-to-video')) {
            // Keyframes: up to 10 {image_url, frame_index} with unique indices (24 fps).
            const rawKeyframes = (req as unknown as Record<string, unknown>).keyframes as
                { image_url?: string; frame_index?: number }[] | undefined;
            if (!Array.isArray(rawKeyframes) || rawKeyframes.length === 0) {
                throw new Error('Flux 3 keyframes-to-video needs at least one keyframe image.');
            }
            const keyframes = rawKeyframes
                .filter(k => typeof k?.image_url === 'string' && k.image_url)
                .map(k => ({ image_url: k.image_url as string, frame_index: Math.max(0, Math.floor(k.frame_index ?? 0)) }));
            if (keyframes.length === 0) {
                throw new Error('Flux 3 keyframes-to-video needs at least one keyframe image.');
            }
            if (keyframes.length > 10) {
                throw new Error(`Flux 3 keyframes-to-video accepts at most 10 keyframes (got ${keyframes.length}).`);
            }
            body.keyframes = keyframes;
        } else if (vidReq.firstFrame) {
            // First frame → image_url (required for the i2v endpoint).
            body.image_url = vidReq.firstFrame;
        }

        // A draft endpoint takes no resolution / seed (fal draft schema) — its size is the draft's own (720p).
        if (flux3DraftAsked(req)) { delete body.resolution; delete body.seed; }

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
        const result = raw as { video?: { url: string }; draft_cache?: { url?: string } | null };
        if (!result?.video?.url) {
            throw new Error('Flux 3 returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        // UPRES LADDER: a draft's cache bundle URL goes back with the result → the take keeps it (lib/maker-draft.ts).
        // fal: "Absent when the partner did not return a cache bundle" — said on the take, never a silent "finishable".
        const makerDraft = flux3DraftAsked(req)
            ? (result.draft_cache?.url ? { keeps: 'draft_cache_url' as const, value: result.draft_cache.url } : { missing: true as const })
            : undefined;
        return {
            provider: 'fal-flux3',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: flux3Usd(req, durationSec),
            metadata: { model: 'flux-3', durationSec, responseMode: 'async-queue', ...(makerDraft ? { makerDraft } : {}) },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || 'blackforestlabs/flux-3/image-to-video';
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
                throw new Error(`Flux 3 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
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

            console.log(`[fal-flux3] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

            // jobId = `<requestId>|<endpoint>` so cancel targets the SAME
            // endpoint that was submitted (i2v vs keyframes-to-video).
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
                // Transient poll blips are normal — stay not-done so the job
                // survives, but surface a persistent failure so it's observable.
                const pollBody = await res.text().catch(() => '(unreadable)');
                console.warn(`[fal-flux3] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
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
                throw new ProviderJobFailedError(`Flux 3 generation failed: ${failDetail}`);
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
                    console.warn(`[fal-flux3] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`Flux 3 result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            // jobId = `<requestId>|<endpoint registered on submit>` — cancel on
            // that SAME endpoint (the old code hardcoded image-to-video, which
            // made every keyframes cancel a no-op).
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId) return;
            const target = endpoint || 'blackforestlabs/flux-3/image-to-video';
            try {
                await fetch(`https://queue.fal.run/${target}/requests/${requestId}/cancel`, {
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
        const cost = flux3Usd(req, durationSec);
        return {
            min: cost,
            max: cost,
            unit: flux3DraftAsked(req) ? `${durationSec}s × $0.06/sec (FLUX 3 draft, 720p)` : `${durationSec}s × $0.17/sec (flux-3, 720p base)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapFlux3Error,
};

export default FAL_FLUX3_MANIFEST;
