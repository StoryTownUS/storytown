/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: ltx-direct

   Provider: LTX Video (direct API)
   Capabilities: text-to-video, image-to-video, keyframed-start-end
   Auth: API key (LTX_DIRECT_API_KEY)

   t_4670ef5c — V1 → V2 MIGRATION (V1 shuts off 2026-10-26 23:59 UTC):
   Source: docs.ltx.io/migrate-v1-to-v2 (saved research/ltx/pages/migrate-v1-to-v2.md),
   docs.ltx.io/openapi.json (saved research/ltx/openapi.json).

   V2 changes the RESPONSE FLOW ONLY — request body/model/pricing are unchanged:
     - POST /v2/{text-to-video|image-to-video} returns 202 + { id, created_at }
       immediately (no more binary MP4, no more inline JSON video_url).
     - Poll GET /v2/{endpoint}/{id} until status is 'completed' or 'failed'.
     - On completed: result.video_url (output URLs expire independently of the
       24h job-status retention — download/re-host promptly, per the executor's
       standard async path).
     - On failed: error.message (error.type mirrors HTTP error types, e.g.
       content_filtered_error, insufficient_funds_error, api_error).
   This manifest now declares `asyncLifecycle` (submit/poll) instead of the old
   responseType:'auto' content-type-sniffing path — the same pattern already
   used by fal-ltx and runway. The shared executor (routing.ts executeManifest)
   drives the submit → poll loop; no bespoke polling code needed here.

   Model ids + V2 field names verified 2026-10-16 against the OpenAPI spec:
   TextToVideoRequest / ImageToVideoRequest schemas — prompt, model, duration,
   resolution ("WIDTHxHEIGHT"), fps, generate_audio, camera_motion, image_uri,
   last_frame_uri. Allowed `model` enum values: ltx-2-3-fast, ltx-2-3-pro,
   ltx-2-5-fast, ltx-2-5-pro. This manifest only ever sends the 2.5 ids.

   Base URL: https://api.ltx.io (unchanged by the V1→V2 migration).

   Key validation: the V1 `/v1/generations?limit=1` probe this manifest used
   to hit does NOT exist in the V2 (or V1) OpenAPI spec — there is no
   lightweight "list/account" endpoint documented anywhere in LTX's API
   (verified against the full path list in openapi.json: only the 7
   generation endpoints + /v1/upload exist). Switched to format-only
   validation, same pattern as runway.ts's validateRunwayKey and
   fal-ltx.ts's validateFalKey for providers with no cheap probe endpoint.

   Pricing (verified 2026-10-12, unchanged by V1→V2 per migrate-v1-to-v2.md
   "Your API key, request body, model selection, input URIs, and pricing do
   not change."): https://docs.ltx.io/pricing
     ltx-2-5-pro:  720p $0.12/s, 1080p $0.17/s (no 1440p/4K tier)
     ltx-2-5-fast: 720p $0.09/s, 1080p $0.13/s, 1440p $0.19/s, 4K $0.30/s

   Tier selection: req.providerOptions?.tier ('fast' | 'pro'), default 'pro'
   (matches this manifest's historical single-model behavior).

   Extend/retake/reframe: NOT available on ltx-2-5-pro or ltx-2-5-fast per
   docs.ltx.io/models (endpoint compatibility table — only ltx-2-3-pro
   supports retake/extend/reframe). This manifest never silently falls
   back to 2.3 for those — it does not declare 'extend-video' capability
   at all (see src/lib/ai/video-router.ts 'ltx-direct-extend' for the
   loud "not available" error path when a 2.5-only key is in play).

   This is the first video provider in Studio Bridge.

   Extracted from: src/lib/ai/video-router.ts lines 268-376 ('ltx-direct')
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
    AsyncLifecycle,
} from '../types';
import { ProviderJobFailedError } from '../provider-job-failed';

const LTX_BASE = 'https://api.ltx.io';

// ─── Audio-to-video max input length ───
// Owner intent (kanban t_be4b265c): "make a shot for this sound" (Segments).
// Verified against research/ltx/report-1-cloud-api.md §1.3 (sourced from
// docs.ltx.io/openapi.json AudioToVideoRequest, downloaded 2026-10-16):
//   ltx-2-5-fast: 20s @720p/1080p, 10s @1440p/4K
//   ltx-2-5-pro:  10s at every resolution
// (ltx-2-3-pro's 20s/10s split is not reachable here — this manifest only
// ever sends the 2.5 model ids, same rule as text/image-to-video above.)
function maxAudioSecForTier(tier: 'fast' | 'pro', resolutionPixels: string): number {
    if (tier === 'fast') {
        return (resolutionPixels === '1280x720' || resolutionPixels === '1920x1080') ? 20 : 10;
    }
    return 10; // pro: 10s at every resolution
}

// ─── Key Validation ───
// No lightweight probe endpoint exists in LTX's API (verified against the
// full OpenAPI path list — only the generation endpoints + /v1/upload).
// Accept by format, same as runway.ts / fal-ltx.ts for providers with no
// cheap validation call.
export async function validateLtxKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 8) {
        return { ok: false, reason: 'Key too short' };
    }
    if (key.length > 20) {
        return { ok: true };
    }
    return { ok: false, reason: 'Key format looks invalid' };
}

// ─── Error Mapping ───
// Used for HTTP-level failures on submit/poll (the request never reached a
// job). Job-level failures (status: 'failed') are surfaced directly from
// asyncLifecycle.poll via the V2JobError { type, message } shape instead —
// there is no HTTP status to map in that case.
export function mapLtxError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage: 'LTX API key is invalid or expired. Check Settings.',
            retryable: false,
        };
    }
    if (status === 429 || bodyLower.includes('rate_limit') || bodyLower.includes('concurrency_limit')) {
        return {
            category: 'rate_limited',
            userMessage: 'LTX API queue is full (rate_limit_error). Wait a moment and try again.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('insufficient') || bodyLower.includes('credit') || bodyLower.includes('balance')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'Insufficient LTX credits. Add funds at ltx.io.',
            retryable: false,
        };
    }
    if (status === 413 || bodyLower.includes('too large') || bodyLower.includes('payload') || bodyLower.includes('nginx')) {
        return {
            category: 'payload_too_large',
            userMessage: 'Request payload too large for LTX. Use a public URL for image_uri instead of inline data.',
            retryable: false,
        };
    }
    if (status === 422 || (bodyLower.includes('content') && (bodyLower.includes('filter') || bodyLower.includes('policy') || bodyLower.includes('safety')))) {
        return {
            category: 'content_filtered',
            userMessage: 'LTX content filter triggered. Revise the prompt.',
            retryable: false,
        };
    }
    if (status === 400 || bodyLower.includes('resolution') || bodyLower.includes('minimum')) {
        return {
            category: 'invalid_request',
            userMessage: 'LTX rejected the request parameters. Check that resolution/duration/fps match the selected model\'s supported matrix (see docs.ltx.io/models/ltx-2-5).',
            retryable: false,
        };
    }
    if (status === 503) {
        return {
            category: 'unknown',
            userMessage: 'LTX API is temporarily unavailable. Try again shortly.',
            retryable: true,
        };
    }
    return {
        category: 'unknown',
        userMessage: `LTX error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Tier Resolution ───
// Default 'pro' preserves this manifest's historical single-model behavior.
type LtxTier = 'fast' | 'pro';

function resolveTier(req: GenerationRequest): LtxTier {
    const raw = (req.providerOptions?.tier as string | undefined)?.toLowerCase();
    return raw === 'fast' ? 'fast' : 'pro';
}

function modelIdForTier(tier: LtxTier): string {
    return tier === 'fast' ? 'ltx-2-5-fast' : 'ltx-2-5-pro';
}

// ─── Resolution Mapping ───
// Standalone function so both the manifest field AND requestTransformer can call it.
// LTX-direct uses pixel dimensions (WIDTHxHEIGHT), not named resolutions — unchanged by V2.
// ltx-2-5-pro tops out at 1080p; ltx-2-5-fast reaches 4K.
function formatLtxResolution(r: Resolution): string {
    switch (r) {
        case '4k': return '3840x2160';
        case '1440p': return '2560x1440';
        case '1080p': return '1920x1080';
        case '720p': return '1280x720';
        default: return '1920x1080';
    }
}

// docs.ltx.io/models/ltx-2-5 (re-checked 2026-10-18): BOTH tiers make 720p…4K, in 16:9, 9:16, 1:1, 3:2, 2:3.
// F-11b (2026-11-24): THE one shape list — the transformer below sizes from it AND the manifest declares it
// (`aspectRatios`), so the video decider (video-cell doorAspects → nearestAspect) snaps a 2.39:1 ask BEFORE the pay
// card instead of this transformer throwing after Go.
const LTX_SHAPES: Record<string, [number, number]> = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '3:2': [3, 2], '2:3': [2, 3] };

function formatLtxResolutionForTier(r: Resolution, _tier: LtxTier, aspect?: string): string {
    // (The old "Pro caps at 1080p" rule was out of date and silently shrank Pro 4K requests.)
    const short = r === '4k' ? 2160 : r === '1440p' ? 1440 : r === '720p' ? 720 : 1080;
    const ratio = LTX_SHAPES;
    const [w, h] = ratio[aspect ?? '16:9'] ?? ratio['16:9'];
    if (!ratio[aspect ?? '16:9']) {
        // Loud, never a silent landscape (house law): LTX 2.5 makes only these five shapes.
        throw new Error(`LTX makes 16:9, 9:16, 1:1, 3:2 or 2:3 — not ${aspect}. Pick one of those in Format.`);
    }
    const width = w >= h ? Math.round(short * w / h) : short;
    const height = w >= h ? short : Math.round(short * h / w);
    return `${width}x${height}`;
}

// ─── Duration Mapping ───
// Per docs.ltx.io/models/ltx-2-5: both tiers accept 6, 8, 10 at every
// resolution; ltx-2-5-fast additionally accepts 12/14/16/18/20 at 720p/1080p
// @24-25fps. Clamp to the safe common set unless fast + <=1080p is selected.
// Unchanged by V1→V2 — same request body, same model matrix.
function clampDuration(rawDuration: number, tier: LtxTier, resolutionPixels: string, fps?: number): number {
    // docs.ltx.io/models/ltx-2-5 (2026-10-18): 12–20 s ONLY on Fast, at 720p/1080p, at 24/25 fps.
    // Everything else — every 1440p and 4K clip, 48/50 fps, all of Pro — is 6, 8 or 10 s.
    const shortSide = Math.min(...resolutionPixels.split('x').map(Number));
    const extendedOk = tier === 'fast' && shortSide <= 1080 && (!fps || fps === 24 || fps === 25);
    const valid = extendedOk ? [6, 8, 10, 12, 14, 16, 18, 20] : [6, 8, 10];
    for (const d of valid) {
        if (rawDuration <= d) return d;
    }
    return valid[valid.length - 1];
}

// ─── Pricing ───
// Verified 2026-10-12 against https://docs.ltx.io/pricing — unchanged by V2.
function pricePerSec(tier: LtxTier, resolutionPixels: string): number {
    // Priced by the SHORT side (portrait/square cost the same as landscape) — docs.ltx.io/pricing, 2026-10-18.
    const short = Math.min(...resolutionPixels.split('x').map(Number));
    const band = short >= 2160 ? 3 : short >= 1440 ? 2 : short >= 1080 ? 1 : 0;
    return (tier === 'pro' ? [0.12, 0.17, 0.25, 0.39] : [0.09, 0.13, 0.19, 0.30])[band];
}

// ─── V2 Endpoint Resolution ───
function endpointForCapability(capability: GenerationRequest['capability']): 'text-to-video' | 'image-to-video' | 'audio-to-video' {
    if (capability === 'audio-to-video') return 'audio-to-video';
    return (capability === 'image-to-video' || capability === 'keyframed-start-end') ? 'image-to-video' : 'text-to-video';
}

// ─── Async Lifecycle (V2 submit → poll) ───
// The shared executor (routing.ts executeManifest) only passes the already-
// transformed BODY to submit() — not the URL — so the correct V2 endpoint is
// carried on the body as an internal marker (same pattern as fal-ltx.ts's
// __falEndpoint) and stripped before the request goes over the wire.
export const ltxAsyncLifecycle: AsyncLifecycle = {
    submit: async (reqBody: Record<string, unknown>, key: string) => {
        const endpoint = (reqBody.__ltxEndpoint as string) || 'text-to-video';
        const { __ltxEndpoint: _marker, ...cleanBody } = reqBody;

        const res = await fetch(`${LTX_BASE}/v2/${endpoint}`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${key}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(cleanBody),
        });

        if (!res.ok) {
            const errBody = await res.text();
            const mapped = mapLtxError(res.status, errBody);
            throw new Error(mapped.userMessage);
        }

        const job = await res.json() as { id: string; created_at: string };
        if (!job.id) throw new Error('LTX V2 submit returned no job id');

        return {
            jobId: `${job.id}|${endpoint}`,
            pollUrl: `${LTX_BASE}/v2/${endpoint}/${job.id}`,
        };
    },

    poll: async (pollUrl: string, key: string) => {
        const res = await fetch(pollUrl, {
            headers: { 'Authorization': `Bearer ${key}` },
        });

        if (!res.ok) {
            // Non-retryable client errors must fail loudly instead of spinning
            // silently until the poll timeout:
            //   401/403 — key revoked/expired mid-poll
            //   404     — job id unknown, or the 24h job-status retention expired
            //   400/422 — malformed poll request / rejected parameters
            // Only 429 (rate limit) and 5xx (transient) stay `done:false` so the
            // shared poll loop keeps retrying.
            if ([400, 401, 403, 404, 422].includes(res.status)) {
                const errBody = await res.text();
                const mapped = mapLtxError(res.status, errBody);
                throw new Error(mapped.userMessage);
            }
            // Transient (429 / 5xx) — let the shared poll loop retry rather than failing hard.
            console.warn(`[ltx-direct] Poll non-ok: HTTP ${res.status}`);
            return { done: false };
        }

        const data = await res.json() as {
            status: 'pending' | 'processing' | 'completed' | 'failed';
            result?: Record<string, string>;
            error?: { type: string; message: string };
        };

        if (data.status === 'failed') {
            throw new ProviderJobFailedError(`LTX generation failed: ${data.error?.message || data.error?.type || 'Unknown error'}`);
        }

        if (data.status === 'completed') {
            return { done: true, result: data.result };
        }

        // 'pending' or 'processing' — keep polling
        return { done: false };
    },
};

// ─── The Manifest ───

export const ltxDirectManifest: ProviderManifest = {
    id: 'ltx-direct',
    name: 'LTX Video · Direct API',
    organization: 'LTX',
    description: 'LTX-2.5 (Fast/Pro) via the direct LTX Video API (V2 async job endpoints).',

    brandColor: 'hsl(45, 70%, 50%)',

    // Surface 1: Capabilities
    // M3.3: Added keyframed-start-end (M3.2v-verified: uses last_frame_uri)
    // No extend-video: LTX-2.5 does not support retake/extend/reframe
    // (docs.ltx.io/models — only ltx-2-3-pro has those endpoints). We do
    // not claim the capability rather than silently falling back to 2.3.
    // audio-to-video: /v2/audio-to-video (async job, same V2 submit→poll
    // pattern as text/image-to-video), verified against
    // research/ltx/openapi.json + report-1-cloud-api.md §1.3 (kanban t_be4b265c).
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'audio-to-video'],
    priority: 2, // Preferred over fal.ai LTX queue when key is present

    // ltx-direct rejects PCM WAV (pcm_s16le). The runner slices audio as
    // 16-bit PCM WAV; the bridge transcodes to mp3 (preferred, fastest) for
    // this provider before the request leaves the server.
    acceptedAudioMimes: ['audio/mpeg', 'audio/aac', 'audio/opus', 'audio/flac'],

    // M3.3: Resolution + Wire Verification
    resolutions: ['720p', '1080p', '1440p', '4k'] as Resolution[],
    aspectRatios: Object.keys(LTX_SHAPES), // F-11b: the shapes LTX makes (the transformer's own table)
    resolutionFormat: formatLtxResolution,  // Shared with requestTransformer (fast-tier ceiling; pro clamps internally)
    wireVerified: true,  // V2 request/response shapes verified 2026-10-16 against docs.ltx.io/openapi.json

    // Surface 2: Auth
    auth: {
        type: 'apiKey',
        envVar: 'LTX_DIRECT_API_KEY',
        clientField: 'ltxDirectKey',
        signupUrl: 'https://ltx.video',
        validate: validateLtxKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Bearer ${key}` },
        }),
    },

    // Surface 3: Models
    // Pricing: docs.ltx.io/pricing (verified 2026-10-12; unchanged by V1→V2)
    models: [
        {
            id: 'ltx-2-5-pro',
            name: 'LTX-2.5 Pro',
            sourceUrl: 'https://docs.ltx.io/models/ltx-2-5',
            checkedAt: '2026-11-24',
            costPerUnit: 0.17,    // $0.17/sec at 1080p (0.12 @720p, 0.25 @1440p, 0.39 @4K — docs.ltx.io/pricing 2026-10-18)
            unit: 'per-second',
            supportedFeatures: ['image-to-video', 'text-to-video', '720p', '1080p', '1440p', '4k'],
        },
        {
            id: 'ltx-2-5-fast',
            name: 'LTX-2.5 Fast',
            sourceUrl: 'https://docs.ltx.io/models/ltx-2-5',
            checkedAt: '2026-11-24',
            costPerUnit: 0.13,    // $0.13/sec at 1920×1080 (0.09 @720p, 0.19 @1440p, 0.30 @4K)
            unit: 'per-second',
            supportedFeatures: ['image-to-video', 'text-to-video', '720p', '1080p', '1440p', '4k'],
        },
    ],

    // Surface 4: Request Transformer
    // Builds the V2 request body. `url` here is the conceptual submit URL
    // (used for the "sent" disclosure + as a fallback); the async path's
    // actual submit() call re-derives the endpoint from body.__ltxEndpoint
    // because executeManifest only forwards the body to asyncLifecycle.submit.
    requestTransformer: (req: GenerationRequest) => {
        // This manifest only handles video capabilities — narrow the union
        const vidReq = req as VideoGenerationRequest;
        const isI2V = req.capability === 'image-to-video' || req.capability === 'keyframed-start-end';
        const isA2V = req.capability === 'audio-to-video';
        const tier = resolveTier(req);
        const modelId = modelIdForTier(tier);
        const endpoint = endpointForCapability(req.capability);

        const resolutionPixels = formatLtxResolutionForTier(vidReq.resolution || '1080p', tier, req.aspectRatio);

        if (isA2V) {
            // audio-to-video: required audio_uri; output length = the audio's
            // length (no `duration` field on this endpoint — per
            // research/ltx/openapi.json AudioToVideoRequest). Must send
            // `prompt` or `image_uri` (prompt may be '').
            if (!vidReq.audio && !vidReq.audioUrl) {
                throw new Error('LTX audio-to-video requires an audio clip (audio or audioUrl).');
            }
            // Loud, clear rejection — never silently truncate/clamp the clip.
            const maxSec = maxAudioSecForTier(tier, resolutionPixels);
            if (typeof vidReq.audioDurationSec === 'number' && vidReq.audioDurationSec > maxSec) {
                throw new Error(
                    `This model (${modelId} @ ${resolutionPixels}) makes at most ${maxSec}s from a sound — ` +
                    `split the segment (your clip is ${vidReq.audioDurationSec}s).`
                );
            }

            const body: Record<string, unknown> = {
                model: modelId,
                audio_uri: vidReq.audioUrl || vidReq.audio,
                resolution: resolutionPixels,
                __ltxEndpoint: endpoint, // internal marker — stripped by asyncLifecycle.submit before the wire
            };
            // audio-to-video requires prompt OR image_uri — prompt may be ''.
            if (req.prompt) body.prompt = req.prompt;
            if (vidReq.firstFrame) {
                body.image_uri = vidReq.firstFrame;
                if (!req.prompt) body.prompt = '';
            }
            if (!body.prompt && !body.image_uri) {
                throw new Error('LTX audio-to-video requires either a prompt or a first-frame image.');
            }
            if (vidReq.cameraMotion) body.camera_motion = vidReq.cameraMotion;
            if (vidReq.fps && [24, 25, 48, 50].includes(vidReq.fps)) body.fps = vidReq.fps;
            if (req.capability === 'audio-to-video' && vidReq.lastFrame && vidReq.firstFrame) {
                body.last_frame_uri = vidReq.lastFrame;
            }

            return {
                url: `${LTX_BASE}/v2/${endpoint}`,
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
            };
        }

        const clampedDuration = clampDuration(vidReq.duration || 6, tier, resolutionPixels, vidReq.fps);

        const body: Record<string, unknown> = {
            prompt: req.prompt,
            model: modelId,
            duration: clampedDuration,
            resolution: resolutionPixels,
            // Synced sound: the shot's switch (providerOptions.generateAudio). LTX's own default is ON
            // (openapi generate_audio default true); off only when the user turned it off.
            generate_audio: req.providerOptions?.generateAudio !== false,
            __ltxEndpoint: endpoint, // internal marker — stripped by asyncLifecycle.submit before the wire
        };

        // Camera motion — wired on the wire per docs.ltx.io camera_motion enum.
        if (vidReq.cameraMotion) {
            body.camera_motion = vidReq.cameraMotion;
        }
        // Frame rate — LTX 2.5: 24, 25, 48, 50 (docs table). Anything else is refused loudly.
        if (vidReq.fps) {
            if (![24, 25, 48, 50].includes(vidReq.fps)) throw new Error(`LTX makes 24, 25, 48 or 50 fps — not ${vidReq.fps}.`);
            body.fps = vidReq.fps;
        }

        // M3.2v-B: Image-to-video / keyframed: resolve image_uri
        // LTX-direct requires publicly-accessible URLs (no data URIs)
        // hostFrame() will be called by the Bridge intercept in video-router.ts
        // before the manifest sees the request — firstFrame should already be a URL
        if (isI2V && vidReq.firstFrame) {
            body.image_uri = vidReq.firstFrame;
        }

        // M3.2v: keyframed-start-end — last_frame_uri (NOT end_image_url)
        if (req.capability === 'keyframed-start-end' && vidReq.lastFrame) {
            body.last_frame_uri = vidReq.lastFrame;
            console.log(`[ltx-direct manifest] keyframed: last_frame_uri set`);
        }

        return {
            url: `${LTX_BASE}/v2/${endpoint}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body,
        };
    },

    // Surface 5: Response Transformer
    // Receives the completed V2 job's `result` object — e.g. { video_url }.
    // Called by the shared executor once asyncLifecycle.poll reports done:true.
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const tier = resolveTier(req);
        const resolutionPixels = formatLtxResolutionForTier(vidReq.resolution || '1080p', tier, req.aspectRatio);
        const perSec = pricePerSec(tier, resolutionPixels);
        // audio-to-video bills per second of INPUT audio, not output duration
        // (research/ltx/report-1-cloud-api.md §1.3 "Billing | Per second of input audio").
        const billableDurationSec = req.capability === 'audio-to-video'
            ? (vidReq.audioDurationSec ?? vidReq.duration ?? 6)
            : (vidReq.duration ?? 6);
        const result = raw as { video_url?: string } | undefined;

        if (!result?.video_url) {
            throw new Error('LTX V2 job completed but returned no video_url in result');
        }

        return {
            provider: 'ltx-direct',
            capability: req.capability,
            outputUrl: result.video_url,
            cdnUrl: result.video_url, // LTX returns a public (time-limited) output URL
            cost: billableDurationSec * perSec,
            metadata: {
                durationSec: billableDurationSec,
                resolution: resolutionPixels,
                tier,
                responseMode: 'v2-async',
            },
        };
    },

    // Surface 5b: Response Type — default (JSON). V2 is always JSON; no more
    // content-type sniffing (that was only needed for V1's binary-or-JSON path).

    // Surface 6: Async Lifecycle — V2 is job-based (submit → poll → result.video_url).
    asyncLifecycle: ltxAsyncLifecycle,

    // Surface 7: Cost Estimator
    // Pricing: docs.ltx.io/pricing (verified 2026-10-12; unchanged by V1→V2).
    // audio-to-video bills per second of INPUT audio (report-1-cloud-api.md §1.3),
    // not output duration.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const tier = resolveTier(req);
        const resolutionPixels = formatLtxResolutionForTier(vidReq.resolution || '1080p', tier, req.aspectRatio);
        const duration = req.capability === 'audio-to-video'
            ? (vidReq.audioDurationSec ?? 6)
            : (vidReq.duration || 6);
        const perSec = pricePerSec(tier, resolutionPixels);

        return {
            min: duration * perSec,
            max: duration * perSec,
            unit: `${duration}s × $${perSec.toFixed(2)}/sec (${modelIdForTier(tier)})`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapLtxError,
};
