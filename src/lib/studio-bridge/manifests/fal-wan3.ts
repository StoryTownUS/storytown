/* ═══════════════════════════════════════════════════════════════
   fal-wan3.ts — Wan 3.0 Studio Bridge manifest.

   Provider:  fal.ai (Alibaba Wan 3.0 via fal)
   Key:       FAL_KEY
   Capabilities: text-to-video, image-to-video, keyframed-start-end

   Structural base copied from fal-seedance-2.5.ts (same fal queue
   submit/poll/response lifecycle, FAL_KEY injectAuth, _endpoint marker).

   Two endpoints (queue.fal.run):
     - alibaba/wan-3.0/image-to-video   (requires start_image_url)
     - alibaba/wan-3.0/text-to-video

   VERIFIED SPECS (fal.ai/models/alibaba/wan-3.0, 2026-09):
     - resolution enum '480p'/'720p'/'1080p' (default 1080p)
     - aspect_ratio 'adaptive'/16:9/4:3/1:1/3:4/9:16
     - duration integer 2..30 (default 5), null = smart/auto
     - audio boolean, default true (native audio)
     - start_image_url (required for i2v) = first frame
     - end_image_url (optional) = last frame (keyframed-start-end)
     - Pricing: 480p $0.05/s, 720p $0.10/s, 1080p $0.20/s.

   Resolution type is '720p'|'1080p'|'1440p'|'4k' — no '480p'. The
   DESCRIPTOR/UI offers ['720p','1080p'] (480p omitted); the
   requestTransformer may still send raw '480p' to the wire.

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
function mapWan3Error(status: number, body?: string): MappedError {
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
        userMessage: `Wan 3.0 error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Endpoint Resolution ───
// i2v when a first frame is supplied (start_image_url required); else t2v.
function resolveEndpoint(req: GenerationRequest): string {
    const vidReq = req as VideoGenerationRequest;
    // VIDEO REFS: Story Bible pictures → reference-to-video (no frame field there → words → video only).
    if (vidReq.referenceImages?.length && !vidReq.firstFrame) return 'alibaba/wan-3.0/reference-to-video';
    if (vidReq.firstFrame) {
        return 'alibaba/wan-3.0/image-to-video';
    }
    return 'alibaba/wan-3.0/text-to-video';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const wan3VideoControls: VideoControlsDescriptor = {
    durationsSec: [2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 'auto'],
    // Wire supports 480p/720p/1080p; Resolution type has no '480p' → 720p floor.
    resolutions: ['720p', '1080p'] as Resolution[],
    // fal aspect enum: 'adaptive'/16:9/4:3/1:1/3:4/9:16 (map 'adaptive'↔'auto').
    aspectRatios: ['auto', '16:9', '4:3', '1:1', '3:4', '9:16'],
    supportsLastFrame: true,
    supportsCameraMotion: false,
    // fal audio boolean, default true (native audio).
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'Wan 3.0 (fal): 2–30s, up to 1080p, native audio, first+optional last frame; adaptive aspect.',
};

/* ─── Manifest ─── */

export const FAL_WAN3_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-wan3',
    name: 'Wan 3.0 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['alibaba/wan-3.0/image-to-video', 'alibaba/wan-3.0/reference-to-video', 'alibaba/wan-3.0/text-to-video'],
    description: 'Alibaba Wan 3.0 — up-to-30s T2V/I2V, up to 1080p, native audio, first+optional last frame.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(210, 60%, 55%)',

    // ── Capabilities ──
    // 'prompt-rewrite' = the model has a maker-side prompt REWRITE knob we now always
    // send explicitly (enable_prompt_expansion). The shot panel surfaces it as Off/On.
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'prompt-rewrite'],
    priority: 2,

    // ── Resolution + Wire Verification ──
    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: true,
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: wan3VideoControls,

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
            id: 'wan-3.0',
            i2vShapeFromImage: false,  // i2v takes aspect_ratio with a first frame (fal openapi 2026-11-16)
            name: 'Wan3.0',
            sourceUrl: 'https://alibabacloud.com/blog/alibaba-unveils-wan3-0-with-twice-as-long-video-outputs-from-a-richer-variety-of-inputs_603439',
            checkedAt: '2026-11-24',
            technicalName: 'Alibaba Wan 3.0 (via fal.ai)',
            costPerUnit: 0.10,
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'native-audio', 'prompt-rewrite'],
            supportedAspectRatios: ['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16'],
            // VIDEO REFS: reference_image_urls ≤10 on reference-to-video, "Image 1…" in the words.
            referenceImages: {
                field: 'reference_image_urls',
                max: 10,
                jobs: ['text-to-video'],
                sourceUrl: 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/wan-3.0/reference-to-video',
            },
        },
    ],

    // ── Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(2, Math.min(30, Math.round(durationSec)));

        // Map 'auto' ↔ 'adaptive'; default 'adaptive' when none provided.
        const rawAspect = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || 'auto';
        const aspectRatio = rawAspect === 'auto' ? 'adaptive' : rawAspect;

        // Wire enum '480p'/'720p'/'1080p'; default '1080p'. Raw '480p' passes through.
        const reqRes = vidReq.resolution as string | undefined;
        const resolution = reqRes === '480p' ? '480p' : (reqRes === '720p' ? '720p' : '1080p');

        // Prompt expansion (maker-side rewrite). fal defaults it to TRUE — "intelligent
        // prompt rewriting" — so leaving it unset silently rewrites every shot. OWNER RULE
        // (2026-10-22): we feed the model exactly what we write; any model-side rewrite is a
        // VISIBLE choice, default OFF. Always send the field: 'off'/unset → false; a
        // 'balanced'/'quality' request (or a future On toggle) → true.
        const rawRewrite = providerOptions?.promptRewrite;
        const enablePromptExpansion = rawRewrite === 'balanced' || rawRewrite === 'quality' || rawRewrite === 'on';

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            resolution,
            aspect_ratio: aspectRatio,
            duration: dur,
            // Native audio on by default (Wan 3.0 signature).
            audio: true,
            // ALWAYS sent: false unless the user explicitly asked the model to rewrite.
            enable_prompt_expansion: enablePromptExpansion,
            seed: Math.floor(Math.random() * 2147483647),
        };

        // First frame → start_image_url (required for i2v endpoint).
        if (vidReq.firstFrame) {
            body.start_image_url = vidReq.firstFrame;
        }

        // Last frame → end_image_url (keyframed-start-end).
        if (vidReq.lastFrame && req.capability === 'keyframed-start-end') {
            body.end_image_url = vidReq.lastFrame;
            console.log(`[fal-wan3] keyframed-start-end: end_image_url set`);
        }

        const refs = refsOf(vidReq, 'Wan 3.0', 10);
        if (refs.length) {
            if (vidReq.firstFrame) throw new Error('Wan 3.0 takes reference pictures only on words → video shots. Nothing was sent.');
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
            throw new Error('Wan 3.0 returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        return {
            provider: 'fal-wan3',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('wan-3.0', durationSec, resolution),
            metadata: { model: 'wan-3.0', durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || 'alibaba/wan-3.0/image-to-video';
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
                throw new Error(`Wan 3.0 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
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

            console.log(`[fal-wan3] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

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
                console.warn(`[fal-wan3] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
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
                throw new ProviderJobFailedError(`Wan 3.0 generation failed: ${failDetail}`);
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
                    console.warn(`[fal-wan3] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`Wan 3.0 result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                await fetch(`https://queue.fal.run/alibaba/wan-3.0/image-to-video/requests/${requestId}/cancel`, {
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
        const cost = videoCostUsd('wan-3.0', durationSec, resolution);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $0.10/sec (wan-3.0, 720p base)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapWan3Error,
};

export default FAL_WAN3_MANIFEST;
