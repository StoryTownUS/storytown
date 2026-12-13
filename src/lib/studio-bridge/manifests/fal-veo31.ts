/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-veo31 (Google Veo 3.1 — native audio)

   Provider: fal.ai · Veo 3.1 (Standard tier)
   Capabilities: text-to-video, image-to-video, keyframed-start-end
   Auth: API key (FAL_KEY) — BYOK, house law 1 (reuses the fal key).

   Three fal endpoints, routed by req.capability (same pattern as
   openrouter-video.ts's frame-role routing):
     text-to-video        → fal-ai/veo3.1                              { prompt }
     image-to-video        → fal-ai/veo3.1/image-to-video               { prompt, image_url }
     keyframed-start-end   → fal-ai/veo3.1/first-last-frame-to-video    { prompt, first_frame_url, last_frame_url }

   Schemas verified against fal's OpenAPI (2026-11-06):
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/veo3.1
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/veo3.1/image-to-video
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/veo3.1/first-last-frame-to-video
   Common fields: duration ('4s'|'6s'|'8s', default '8s'), resolution
   ('720p'|'1080p'|'4k', default '720p'), generate_audio (bool, default true),
   aspect_ratio ('16:9'|'9:16', default '16:9'/'auto'), seed, negative_prompt.
   Output: { video: { url } }.

   Price verified (2026-11-06) against https://fal.ai/models/fal-ai/veo3.1 —
   Standard tier, 720p/1080p: $0.20/s (no audio) / $0.40/s (with audio);
   4K: $0.40/s (no audio) / $0.60/s (with audio). Default generate_audio:true
   and resolution:'720p' → $0.40/s is the maker's own default-path rate.

   RETIRING 2026-11-17 (door fault t_9c98794d, 2026-11-07): fal had announced
   ALL fal-ai/veo3.1* endpoints (this one, /image-to-video, and
   /first-last-frame-to-video) retire on 2026-11-17. RE-CHECKED 2026-11-24
   (retired-models-swap): fal's model pages still sell them, no banner, no
   replacement named — so the date is removed (see retiringAt below).

   "Route via the Google key manifest" — checked against Google's own docs
   (ai.google.dev/gemini-api/docs/video, 2026-11-07): the Gemini API's Veo 3.1
   Preview (veo-3.1-generate-preview et al, API-key auth) was ALREADY shut
   down 2026-10-22; Google's replacement there is Gemini Omni Flash, a
   DIFFERENT model — registry.ts's PROVIDER_ALIASES comment (BRIDGE-S5,
   Axon, 2026-11-06) already forbids silently swapping 'google-veo' onto it.
   The only GA Veo 3.1 Google surface left is the Gemini Enterprise Agent
   Platform (Vertex AI: veo-3.1-generate-001), which authenticates with a GCP
   service account + project id and OAuth2 — NOT a single BYOK API key, so it
   doesn't fit auth.type:'apiKey' here. Building that is a separate, larger
   task (new auth shape, not a manifest edit) — flagged to Axon rather than
   faked. Until that lands, Veo 3.1 keeps running on fal (this file) or
   OpenRouter (google/veo-3.1, VIDEO_SAME_MODEL_DOORS) — same model, no swap.

   ASYNC QUEUE (fal.ai submit → poll status → fetch result), mirrors fal-ltx's
   asyncLifecycle exactly (same raw-HTTP queue API conventions, flat JSON body).
   wireVerified: false — not yet live-tested by a real fal generation.

   NODE-SAFE: no sharp/fs/child_process import (registry.ts is imported by the client
   bundle via SettingsPanel). Any Node-only work stays in the API route.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    Resolution,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { ProviderJobFailedError } from '../provider-job-failed';
import { refsOf } from '../reference-wire';

function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    if (b.includes('content') && (b.includes('policy') || b.includes('safety'))) return { category: 'content_filtered', userMessage: 'Veo 3.1 content safety filter triggered. Revise the prompt.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai Veo 3.1 error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// Which fal endpoint ID to hit, given the already-built request body (the
// dispatcher's asyncLifecycle.submit signature is (reqBody, key) — no access
// to req.capability — so endpoint selection must read the body's own shape,
// which requestTransformer already makes distinct per mode.
function endpointForBody(body: Record<string, unknown>): string {
    if (typeof body.first_frame_url === 'string' && typeof body.last_frame_url === 'string') {
        return 'fal-ai/veo3.1/first-last-frame-to-video';
    }
    if (typeof body.image_url === 'string') return 'fal-ai/veo3.1/image-to-video';
    if (Array.isArray(body.image_urls)) return 'fal-ai/veo3.1/reference-to-video';
    return 'fal-ai/veo3.1';
}

// Which fal endpoint ID to hit, by capability (used by requestTransformer,
// which DOES have req.capability).
function endpointFor(capability: string): string {
    if (capability === 'image-to-video') return 'fal-ai/veo3.1/image-to-video';
    if (capability === 'keyframed-start-end') return 'fal-ai/veo3.1/first-last-frame-to-video';
    return 'fal-ai/veo3.1'; // text-to-video
}

function durationSeconds(d: string | undefined): number {
    const n = parseInt(d || '8', 10);
    return Number.isFinite(n) && n > 0 ? n : 8;
}

// Standard-tier rate card (fal's own, verified 2026-11-06).
function ratePerSecond(resolution: string, withAudio: boolean): number {
    if (resolution === '4k') return withAudio ? 0.60 : 0.40;
    return withAudio ? 0.40 : 0.20; // 720p / 1080p
}

export const falVeo31Manifest: ProviderManifest = {
    id: 'fal-veo31',
    name: 'Veo 3.1',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/veo3.1', 'fal-ai/veo3.1/first-last-frame-to-video', 'fal-ai/veo3.1/image-to-video', 'fal-ai/veo3.1/reference-to-video'],
    description: 'Google Veo 3.1 via fal.ai — cinematic video with native synchronized audio (dialogue, SFX, music), up to 4K. RETIRING 2026-11-17 (fal announcement) — no replacement endpoint on fal yet.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(210, 70%, 50%)',

    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 2, // same model also sold by OpenRouter (google/veo-3.1) — no Google-key door exists for Veo 3.1 GA without Vertex OAuth (see header)

    resolutions: ['720p', '1080p', '4k'] as Resolution[],
    aspectRatios: ['16:9', '9:16'],
    // S3-29 (owner ship bar 2026-11-13): fal takes duration '4s' | '6s' | '8s' ONLY (fal 422 on "5s", live
    // 2026-11-12; header above + https://fal.ai/models/fal-ai/veo3.1/api). Declared here so the LENGTH LOCK snaps a
    // shot to 4/6/8 s before the card — said once on the card, never a 422 after Go ahead.
    videoControls: {
        durationsSec: [4, 6, 8],
        resolutions: ['720p', '1080p', '4k'] as Resolution[],
        aspectRatios: ['16:9', '9:16'],
        supportsLastFrame: true,
        supportsCameraMotion: false,
        audioMode: 'optional',
        notes: 'Veo 3.1 (fal): 4, 6 or 8 s; 720p/1080p/4K; native audio on by default; start + optional end frame.',
    },
    wireVerified: true, // PROVEN 2026-11-06 (Axon S5): fal key only — Veo 3.1 4s 720p with audio, real video, 44s
    aggregator: true,
    // RETIRED-MODELS-SWAP (2026-11-24): retiringAt '2026-11-17' REMOVED — that date had passed and closed this door in the
    // app, but fal still sells all fal-ai/veo3.1* endpoints: https://fal.ai/models/fal-ai/veo3.1 (and /image-to-video,
    // /fast) are live with no retirement banner, same prices ($0.20/$0.40 per s at 720p/1080p, $0.40/$0.60 at 4K), and
    // fal names no replacement. Re-check fal's page before setting a new date; a dead endpoint fails LOUD (fal's error).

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
            id: 'veo-3.1',
            i2vShapeFromImage: false,  // i2v takes aspect_ratio with a first frame (fal openapi 2026-11-16)
            name: 'Veo 3.1',
            sourceUrl: 'https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/veo/3-1-generate',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/veo3.1',
            costPerUnit: 0.40, // $/s at 720p/1080p WITH audio — the maker's own default path
            unit: 'per-second',
            supportedFeatures: ['native-audio', 'dialogue-lip-sync', '4k', 'image-to-video', 'first-last-frame'],
            supportedAspectRatios: ['16:9', '9:16'],
            supportedSizes: ['720p', '1080p', '4k'],
            // VIDEO REFS: reference-to-video takes image_urls (subject appearance); it has no frame
            // field, so only words → video shots carry them. fal publishes no count cap.
            referenceImages: {
                field: 'image_urls',
                jobs: ['text-to-video'],
                sourceUrl: 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/veo3.1/reference-to-video',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
        const endpoint = endpointFor(req.capability);
        const durationStr = typeof opts.duration === 'string' ? opts.duration : `${durationSeconds(String(vidReq.duration ?? 8))}s`;
        const resolution = (opts.resolution as string) || '720p';
        const generateAudio = typeof opts.generateAudio === 'boolean' ? opts.generateAudio : true;

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            duration: durationStr,
            resolution,
            generate_audio: generateAudio,
            aspect_ratio: vidReq.aspectRatio === '9:16' ? '9:16' : '16:9',
        };
        if (typeof opts.seed === 'number') body.seed = opts.seed;
        if (typeof opts.negativePrompt === 'string') body.negative_prompt = opts.negativePrompt;

        if (req.capability === 'image-to-video') {
            const imageUrl = vidReq.firstFrame || (opts.imageUrl as string) || '';
            if (!imageUrl) throw new Error('fal-veo31 image-to-video requires an image (req.firstFrame / providerOptions.imageUrl).');
            body.image_url = imageUrl;
            body.aspect_ratio = vidReq.aspectRatio === '9:16' ? '9:16' : 'auto';
        } else if (req.capability === 'keyframed-start-end') {
            const firstUrl = vidReq.firstFrame || '';
            const lastUrl = vidReq.lastFrame || '';
            if (!firstUrl || !lastUrl) throw new Error('fal-veo31 keyframed-start-end requires both req.firstFrame and req.lastFrame.');
            body.first_frame_url = firstUrl;
            body.last_frame_url = lastUrl;
            body.aspect_ratio = vidReq.aspectRatio === '9:16' ? '9:16' : 'auto';
        }

        // VIDEO REFS → reference-to-video's image_urls (words → video only), named in the words.
        const refs = refsOf(vidReq, 'Veo 3.1');
        if (refs.length) {
            if (req.capability !== 'text-to-video') throw new Error('Veo 3.1 takes reference pictures only on words → video shots. Nothing was sent.');
            body.image_urls = refs.map(r => r.url);
            body.prompt = `${body.prompt} ${refs.map((r, i) => `Reference image ${i + 1} is ${r.label}.`).join(' ')}`.trim();
        }

        return {
            url: `https://queue.fal.run/${body.image_urls ? 'fal-ai/veo3.1/reference-to-video' : endpoint}`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const data = raw as { video?: { url?: string } };
        const url = data?.video?.url || '';
        if (!url) throw new Error('fal.ai Veo 3.1 returned no video URL');
        const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
        const resolution = (opts.resolution as string) || '720p';
        const generateAudio = typeof opts.generateAudio === 'boolean' ? opts.generateAudio : true;
        const seconds = durationSeconds(String(vidReq.duration ?? 8));
        const cost = seconds * ratePerSecond(resolution, generateAudio);
        return {
            provider: 'fal-veo31',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost,
            metadata: { model: 'veo-3.1', resolution, generateAudio, durationSec: seconds },
        };
    },

    responseType: 'json',

    // Async queue — mirrors fal-ltx's / fal-iclight's asyncLifecycle exactly, parameterized
    // by the capability-selected endpoint.
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = endpointForBody(reqBody);
            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: { 'Authorization': `Key ${key}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(reqBody),
            });
            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`fal.ai Veo 3.1 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }
            const submitData = await submitRes.json() as { request_id: string; status_url?: string; response_url?: string };
            const requestId = submitData.request_id;
            const statusUrl = submitData.status_url || `https://queue.fal.run/${endpoint}/requests/${requestId}/status`;
            const responseUrl = submitData.response_url || `https://queue.fal.run/${endpoint}/requests/${requestId}/response`;
            return { jobId: `${requestId}|${responseUrl}`, pollUrl: `${statusUrl}|||${responseUrl}` };
        },

        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');
            const res = await fetch(statusUrl, { headers: { 'Authorization': `Key ${key}` } });
            if (!res.ok) {
                console.warn(`[fal-veo31] Poll non-ok: HTTP ${res.status}`);
                return { done: false };
            }
            const data = await res.json() as { status: string; error?: string; response_url?: string };
            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`fal.ai Veo 3.1 generation failed: ${data.error || 'Unknown error'}`);
            }
            if (data.status === 'COMPLETED') {
                const resultUrl = data.response_url || responseUrl;
                let resultRes: Response | null = null;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 2000));
                    resultRes = await fetch(resultUrl, { headers: { 'Authorization': `Key ${key}` } });
                    if (resultRes.ok) break;
                    const errBody = await resultRes.text().catch(() => '(unreadable)');
                    lastErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                }
                if (!resultRes?.ok) throw new Error(`fal.ai Veo 3.1 result fetch failed: ${lastErr}`);
                const result = await resultRes.json();
                return { done: true, result };
            }
            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            // Cancel URL varies by endpoint; text-to-video's is the common case for best-effort cancel.
            try {
                await fetch(`https://queue.fal.run/fal-ai/veo3.1/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Key ${key}` },
                });
            } catch { /* best-effort */ }
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
        const seconds = durationSeconds(String(vidReq.duration ?? 8));
        const resolution = (opts.resolution as string) || '720p';
        const generateAudio = typeof opts.generateAudio === 'boolean' ? opts.generateAudio : true;
        const rate = ratePerSecond(resolution, generateAudio);
        return { min: seconds * rate, max: seconds * rate, unit: `${seconds}s × $${rate}/s (${resolution}${generateAudio ? ', with audio' : ''})` };
    },

    errorMapper: mapFalError,
};
