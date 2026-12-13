/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: kling

   Provider: Kling AI
   Capabilities: text-to-video, image-to-video, motion-control
   Auth: JWT from accessKey:secretKey (KLING_API_KEY)
   Pricing: ~$0.03/sec (kling-v2-6 std mode, estimated from API docs)

   Kling uses a custom JWT auth flow: the stored API key is in
   "accessKey:secretKey" format. The manifest parses it and generates
   a short-lived JWT via HMAC-SHA256 signing within injectAuth().

   Uses asyncLifecycle (submit → poll) because Kling returns a
   task_id that must be polled until completion.

   Extracted from: src/lib/ai/video-router.ts lines 509-569 ('kling')
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
    AsyncLifecycle,
} from '../types';
import { parseKlingKey, generateKlingJwt } from '@/lib/ai/provider-utils';
import { ProviderJobFailedError } from '../provider-job-failed';
import { videoCostUsd } from '../video-pricing';

// ─── Constants ───

const KLING_BASE_URL = 'https://api.klingai.com/v1';
const DEFAULT_MODEL = 'kling-v2-6';
const MOTION_MODEL = 'kling-v3';

// ─── JWT Cache ───
// Kling JWTs are valid for 30 minutes. Cache to avoid regenerating on every poll.
let cachedJwt: { token: string; expiresAt: number } | null = null;

async function getOrRefreshJwt(apiKey: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    // Refresh 60s before expiry
    if (cachedJwt && cachedJwt.expiresAt > now + 60) {
        return cachedJwt.token;
    }
    const { accessKey, secretKey } = parseKlingKey(apiKey);
    const token = await generateKlingJwt(accessKey, secretKey);
    cachedJwt = { token, expiresAt: now + 1800 }; // 30 min validity
    return token;
}

// ─── Key Validation ───
async function validateKlingKey(key: string): Promise<ValidationResult> {
    if (!key || !key.includes(':')) {
        return { ok: false, reason: 'Kling key must be in "accessKey:secretKey" format' };
    }
    try {
        const jwt = await getOrRefreshJwt(key);
        // Lightweight check: list recent tasks
        const res = await fetch(`${KLING_BASE_URL}/videos?pageSize=1`, {
            headers: { 'Authorization': `Bearer ${jwt}` },
        });
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Invalid or expired Kling API credentials' };
        }
        return { ok: true };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('accessKey:secretKey')) {
            return { ok: false, reason: msg };
        }
        // Network error — accept if format looks reasonable
        if (key.includes(':') && key.length > 20) {
            return { ok: true, reason: 'Network error during validation, accepted by format' };
        }
        return { ok: false, reason: `Validation error: ${msg}` };
    }
}

// ─── Error Mapping ───
function mapKlingError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage: 'Kling API credentials invalid or expired. Check Settings.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'Kling rate limit reached. Wait and retry.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('insufficient') || bodyLower.includes('credit') || bodyLower.includes('quota')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'Insufficient Kling credits. Top up at klingai.com.',
            retryable: false,
        };
    }
    if (bodyLower.includes('content') && (bodyLower.includes('policy') || bodyLower.includes('safety') || bodyLower.includes('moderation'))) {
        return {
            category: 'content_filtered',
            userMessage: 'Kling content moderation triggered. Revise the prompt.',
            retryable: false,
        };
    }
    if (status === 422 || bodyLower.includes('invalid') || bodyLower.includes('parameter')) {
        return {
            category: 'invalid_request',
            userMessage: `Kling rejected the request: ${(body || 'validation error').slice(0, 150)}`,
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `Kling error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Async Lifecycle ───
// Kling uses a submit → poll pattern. Submit returns a task_id,
// poll checks task status until 'succeed' or 'failed'.
const klingAsyncLifecycle: AsyncLifecycle = {
    submit: async (reqBody: Record<string, unknown>, key: string) => {
        const jwt = await getOrRefreshJwt(key);
        const endpoint = (reqBody._endpoint as string) || '/videos/text2video';
        const { _endpoint: _, ...cleanBody } = reqBody;

        const res = await fetch(`${KLING_BASE_URL}${endpoint}`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${jwt}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(cleanBody),
        });

        if (!res.ok) {
            const err = await res.text();
            const mapped = mapKlingError(res.status, err);
            throw new Error(mapped.userMessage);
        }

        const data = await res.json() as { data?: { task_id?: string } };
        const taskId = data.data?.task_id;
        if (!taskId) throw new Error('Kling returned no task_id');

        // Store the raw API key in the pollUrl metadata so poll() can regenerate JWT
        return {
            jobId: taskId,
            // Motion control is queried on its own path (GET /v1/videos/motion-control/{task_id}).
            pollUrl: endpoint === '/videos/motion-control' ? `${KLING_BASE_URL}${endpoint}/${taskId}` : `${KLING_BASE_URL}/videos/${taskId}`,
        };
    },

    poll: async (pollUrl: string, key: string) => {
        const jwt = await getOrRefreshJwt(key);
        const res = await fetch(pollUrl, {
            headers: { 'Authorization': `Bearer ${jwt}` },
        });

        if (!res.ok) {
            return { done: false };
        }

        const data = await res.json() as {
            data?: {
                task_status: string;
                task_result?: {
                    videos?: { url: string; duration: string }[];
                };
                task_status_msg?: string;
            };
        };

        if (data.data?.task_status === 'succeed') {
            return { done: true, result: data };
        }
        if (data.data?.task_status === 'failed') {
            throw new ProviderJobFailedError(`Kling generation failed: ${data.data.task_status_msg || 'Unknown error'}`);
        }

        // Still running
        return { done: false };
    },
};

// ─── The Manifest ───

export const klingManifest: ProviderManifest = {
    id: 'kling',
    name: 'Kling AI · v2',
    organization: 'Kling',
    description: 'Kling AI video generation (v2-6). JWT auth with accessKey:secretKey. Async submit/poll lifecycle.',

    brandColor: 'hsl(340, 60%, 50%)',

    // Surface 1: Capabilities
    capabilities: ['text-to-video', 'image-to-video', 'motion-control'],
    priority: 2,

    // M3.3: Resolution + Wire Verification
    resolutions: ['720p', '1080p'],
    wireVerified: false,  // NOT live-tested through Bridge executor yet

    // Surface 2: Auth
    auth: {
        type: 'jwt',
        envVar: 'KLING_API_KEY',
        clientField: 'klingKey',
        signupUrl: 'https://klingai.com',
        validate: validateKlingKey,
        injectAuth: (url, headers, key) => {
            // JWT generation is async, but injectAuth is sync.
            // For the sync path (routing.ts executeManifest), auth injection happens
            // BEFORE the fetch. Since Kling uses asyncLifecycle, the sync path is
            // never used — submit/poll handle auth internally.
            // This implementation is a best-effort fallback.
            // The key is stored as accessKey:secretKey — we can't generate JWT synchronously.
            // Return the raw key; the async lifecycle handles JWT generation properly.
            return {
                url,
                headers: {
                    ...headers,
                    'X-Kling-Raw-Key': key, // Marker — never actually sent to Kling
                },
            };
        },
    },

    // Surface 3: Models
    models: [
        {
            id: 'kling-v2-6',
            name: 'Kling 2.6',
            sourceUrl: 'https://kling.ai/document-api/updates/api.md',
            checkedAt: '2026-11-24',
            costPerUnit: 0.03,
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'motion-control'],
        },
        // Kling 3.0 Motion Control — performance transfer (character picture + driving video). VIDEO-GRID
        // (2026-11-11): sent by THIS manifest through route() to POST /v1/videos/motion-control (model_name
        // 'kling-v3'); the perf router's old direct call (to /videos/image2video, the wrong endpoint) is gone.
        {
            id: 'kling-v3',
            // previs-4-card (2026-11-30): + 'motion-control' — the flag its own supportedFeatures already state (a driving video
            // drives the motion); read by the Muybridge Movement row (previs-card movementReader). Adds no shot job.
            capabilities: ['performance-transfer', 'motion-control', 'reimagine-performance'],
            // Maker's own name: Kling's docs title the feature "Motion Control" (kling.ai/document-api).
            name: 'Kling 3.0 Motion Control',
            sourceUrl: 'https://kling.ai/document-api/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'kling-v3 — POST /v1/videos/motion-control',
            // Kling's own price table (kling.ai/document-api/pricing/base/video.md, read 2026-11-11): Kling 3.0 Motion
            // Control, per second of output: 720P 0.9 units ($0.126)/s, 1080P 1.2 units ($0.168)/s. VIDEO_PRICING['kling-v3-motion'].
            costPerUnit: 0.126,
            unit: 'per-second',
            supportedFeatures: ['performance-transfer', 'motion-control', 'driving-video'],
            ownProofOnly: true, // wire new 2026-11-11, never run — the door's wireVerified never covers it
        },
    ],

    // Surface 4: Request Transformer
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        let endpoint: string;

        // Kling 3.0 Motion Control (performance transfer). Fields per Kling's motion-control API: image_url
        // (character picture — URL or RAW base64, no data: prefix), video_url (driving clip), character_orientation
        // ('video' = follow the clip, 3–30 s), mode std (720P) | pro (1080P), model_name, prompt, keep_original_sound.
        if ((req.capability as string) === 'performance-transfer' || req.providerOptions?.model === MOTION_MODEL) {
            if (!vidReq.sourceVideo) throw new Error('Kling Motion Control needs the performance (driving) video.');
            const keyframes = req.providerOptions?.keyframes as Array<{ imageUrl?: string; imageData?: string }> | undefined;
            const pic = vidReq.firstFrame || keyframes?.[0]?.imageUrl || keyframes?.[0]?.imageData;
            if (!pic) throw new Error('Kling Motion Control needs a character picture.');
            const controls = req.providerOptions?.controls as { trajectory?: { enabled?: boolean } } | undefined;
            const mb: Record<string, unknown> = {
                model_name: MOTION_MODEL,
                image_url: pic.replace(/^data:[^,]*;base64,/, ''),
                video_url: vidReq.sourceVideo,
                character_orientation: 'video',
                mode: vidReq.resolution === '1080p' ? 'pro' : 'std',
                keep_original_sound: 'yes',
                _endpoint: '/videos/motion-control',
            };
            const words = `${controls?.trajectory?.enabled ? '[static camera, locked tripod] ' : ''}${req.prompt || ''}`.trim();
            if (words) mb.prompt = words.slice(0, 2500);
            return { url: `${KLING_BASE_URL}/videos/motion-control`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: mb };
        }

        const body: Record<string, unknown> = {
            model_name: DEFAULT_MODEL,
            prompt: req.prompt,
            duration: String(vidReq.duration || 5),
            aspect_ratio: req.aspectRatio || '16:9',
            mode: 'std',
        };

        if (req.capability === 'text-to-video') {
            endpoint = '/videos/text2video';
        } else if (req.capability === 'image-to-video') {
            endpoint = '/videos/image2video';
            if (vidReq.firstFrame) body.image = vidReq.firstFrame;
        } else {
            // motion-control
            endpoint = '/videos/image2video';
            if (vidReq.sourceVideo) body.driving_video = vidReq.sourceVideo;
            if (vidReq.firstFrame) body.character_image = vidReq.firstFrame;
        }

        // Internal marker for asyncLifecycle.submit
        body._endpoint = endpoint;

        return {
            url: `${KLING_BASE_URL}${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // Surface 5: Response Transformer
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const data = raw as {
            data?: {
                task_status: string;
                task_result?: {
                    videos?: { url: string; duration: string }[];
                };
                task_status_msg?: string;
            };
        };

        if (data.data?.task_status === 'failed') {
            throw new ProviderJobFailedError(`Kling generation failed: ${data.data.task_status_msg || 'Unknown error'}`);
        }

        const videoUrl = data.data?.task_result?.videos?.[0]?.url;
        if (!videoUrl) {
            throw new Error('Kling returned no video URL');
        }

        const duration = vidReq.duration || 5;
        const motion = (req.capability as string) === 'performance-transfer' || req.providerOptions?.model === MOTION_MODEL;
        const resolution = motion && vidReq.resolution === '1080p' ? '1080p' : '720p';

        return {
            provider: 'kling',
            capability: req.capability,
            outputUrl: videoUrl,
            cost: motion ? videoCostUsd('kling-v3-motion', duration, resolution) : duration * 0.03,
            metadata: {
                ...(motion ? { model: MOTION_MODEL } : {}),
                durationSec: duration,
                resolution,
                responseMode: 'async-poll',
            },
        };
    },

    // Surface 6: Async Lifecycle
    asyncLifecycle: klingAsyncLifecycle,

    // Surface 7: Cost Estimator
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const duration = vidReq.duration || 5;
        if ((req.capability as string) === 'performance-transfer' || req.providerOptions?.model === MOTION_MODEL) {
            const res = vidReq.resolution === '1080p' ? '1080p' : '720p';
            const c = videoCostUsd('kling-v3-motion', duration, res);
            return { min: c, max: c, unit: `${Math.ceil(duration)}s × Kling 3.0 Motion Control ${res} rate (kling.ai price table)` };
        }
        const costPerSec = 0.03;

        return {
            min: duration * costPerSec,
            max: duration * costPerSec,
            unit: `${duration}s x $0.03/sec (kling-v2-6)`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapKlingError,
};
