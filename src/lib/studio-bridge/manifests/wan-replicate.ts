/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: wan-replicate

   Provider: Replicate (Wan Video models)
   Capabilities: text-to-video, image-to-video, video-to-video
   Auth: API key (REPLICATE_API_TOKEN) — Bearer header
   Pricing: Pay-per-use via Replicate (no static rate)

   Wan is hosted on Replicate and uses its predictions API.
   Text/image-to-video uses wan-video/wan-2.1.
   Video-to-video uses wan-video/wan-2.2-animate-replace.

   Uses asyncLifecycle (submit → poll) because Replicate returns a
   prediction ID that must be polled until completion.

   Extracted from: src/lib/ai/video-router.ts lines 571-617 ('wan-replicate')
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
    CardSetting,
} from '../types';
import { applyCardSettings } from '../card-settings';

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Replicate's own wan-2.2-animate-replace inputs (maker-docs/replicate-wan-2.2-animate.md,
 *  read 2026-12-09), names / defaults verbatim. Door-owned: video, character_image (Character slot), resolution (Size row);
 *  refert_num / frames_per_second are "Deprecated, will always be set" by Replicate — no row. */
const WAN_ANIMATE_SETTINGS: CardSetting[] = [
    { kind: 'switch', key: 'merge_audio', label: "Keep the clip's sound", sendAs: 'input.merge_audio', def: true },
    { kind: 'switch', key: 'go_fast', label: 'Faster', sendAs: 'input.go_fast', def: false },
    { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'input.seed', integer: true, advanced: true },
];
import { videoCostUsd } from '../video-pricing';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Constants ───

const REPLICATE_BASE_URL = 'https://api.replicate.com/v1';

// Replicate model versions — these are the model identifiers, not version hashes
const WAN_MODELS = {
    standard: 'wan-video/wan-2.1',
    animateReplace: 'wan-video/wan-2.2-animate-replace',
};

const isAnimateReplace = (req: GenerationRequest) =>
    req.providerOptions?.model === 'wan-2.2-animate-replace' || (req.capability as string) === 'performance-transfer';

// ─── Key Validation ───
async function validateReplicateKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 8) {
        return { ok: false, reason: 'Key too short' };
    }
    try {
        // Lightweight check: get account info
        const res = await fetch(`${REPLICATE_BASE_URL}/account`, {
            headers: { 'Authorization': `Bearer ${key}` },
        });
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Invalid or expired Replicate API token' };
        }
        return { ok: true };
    } catch {
        // Network error — accept if format looks reasonable
        if (key.startsWith('r8_') && key.length > 20) {
            return { ok: true, reason: 'Network error during validation, accepted by format' };
        }
        return { ok: false, reason: 'Network error during validation' };
    }
}

// ─── Error Mapping ───
function mapReplicateError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage: 'Replicate API token is invalid or expired. Check Settings.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'Replicate rate limit reached. Wait and retry.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('billing') || bodyLower.includes('payment') || bodyLower.includes('spending')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'Replicate billing issue. Check your account at replicate.com.',
            retryable: false,
        };
    }
    if (bodyLower.includes('nsfw') || bodyLower.includes('safety') || bodyLower.includes('content')) {
        return {
            category: 'content_filtered',
            userMessage: 'Replicate content filter triggered. Revise the prompt.',
            retryable: false,
        };
    }
    if (status === 404 || bodyLower.includes('not found') || bodyLower.includes('model')) {
        return {
            category: 'model_unavailable',
            userMessage: 'Wan model not found on Replicate. The model version may have changed.',
            retryable: false,
        };
    }
    if (status === 422) {
        return {
            category: 'invalid_request',
            userMessage: `Replicate rejected the request: ${(body || 'validation error').slice(0, 150)}`,
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `Replicate error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Async Lifecycle ───
// Replicate uses submit → poll with predictions API.
const replicateAsyncLifecycle: AsyncLifecycle = {
    submit: async (reqBody: Record<string, unknown>, key: string) => {
        const res = await fetch(`${REPLICATE_BASE_URL}/predictions`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${key}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(reqBody),
        });

        if (!res.ok) {
            const err = await res.text();
            const mapped = mapReplicateError(res.status, err);
            throw new Error(mapped.userMessage);
        }

        const data = await res.json() as {
            id: string;
            urls?: { get?: string };
        };
        if (!data.id) throw new Error('Replicate returned no prediction ID');

        return {
            jobId: data.id,
            pollUrl: data.urls?.get || `${REPLICATE_BASE_URL}/predictions/${data.id}`,
        };
    },

    poll: async (pollUrl: string, key: string) => {
        const res = await fetch(pollUrl, {
            headers: { 'Authorization': `Bearer ${key}` },
        });

        if (!res.ok) {
            return { done: false };
        }

        const data = await res.json() as {
            status: string;
            output?: string | string[];
            error?: string;
        };

        if (data.status === 'succeeded') {
            return { done: true, result: data };
        }
        if (data.status === 'failed' || data.status === 'canceled') {
            throw new ProviderJobFailedError(`Replicate prediction failed: ${data.error || 'Unknown error'}`);
        }

        // Still running (starting, processing)
        return { done: false };
    },

    cancel: async (jobId: string, key: string) => {
        await fetch(`${REPLICATE_BASE_URL}/predictions/${jobId}/cancel`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${key}` },
        }).catch(() => {}); // Best-effort cancellation
    },
};

// ─── The Manifest ───

export const wanReplicateManifest: ProviderManifest = {
    id: 'wan-replicate',
    name: 'Replicate',
    organization: 'Replicate',
    description: 'Open-source model platform — 1000+ models (Flux, SDXL, Wan, audio, LLMs). Currently: Wan Video.',

    billingUrl: 'https://replicate.com/account/billing',
    brandColor: 'hsl(220, 55%, 50%)',

    // Surface 1: Capabilities
    // NOTE: Replicate hosts 1000+ models across image/video/audio/LLM.
    // Currently only Wan Video is integrated. Expanding to Flux, SDXL, etc.
    // is a high-value follow-up — one key unlocks everything.
    // models-page-fixes (2026-12-11): 'text-to-image' removed — no model here makes a picture (Wan2.1 = T2V/I2V, its
    // requestTransformer has no picture path), and the claim put both Wan models in the picture editor's Generate list.
    capabilities: ['text-to-video', 'image-to-video', 'video-to-video'],
    priority: 4, // Lowest priority cloud video provider

    // M3.3: Resolution + Wire Verification
    resolutions: ['720p'],
    wireVerified: false,
    aggregator: true,

    // Surface 2: Auth
    auth: {
        type: 'apiKey',
        envVar: 'REPLICATE_API_TOKEN',
        clientField: 'replicateKey',
        signupUrl: 'https://replicate.com',
        validate: validateReplicateKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Bearer ${key}` },
        }),
    },

    // Surface 3: Models
    models: [
        {
            id: 'wan-2.1',
            name: 'Wan2.1',
            sourceUrl: 'https://huggingface.co/Wan-AI/Wan2.1-T2V-14B',
            checkedAt: '2026-11-24',
            costPerUnit: 0,  // Pay-per-use, no static rate
            unit: 'per-generation',
            supportedFeatures: ['text-to-video', 'image-to-video'],
        },
        {
            // VIDEO-GRID (2026-11-11): Replace Character / Recast engine — sent by THIS manifest through route()
            // (was the perf router's own Replicate call). Inputs per replicate.com/wan-video/wan-2.2-animate-replace
            // (llms.txt): video, character_image, resolution '480'|'720', merge_audio.
            id: 'wan-2.2-animate-replace',
            name: 'Wan2.2-Animate (replace)',
            sourceUrl: 'https://huggingface.co/Wan-AI/Wan2.2-Animate-14B',
            checkedAt: '2026-11-24',
            capabilities: ['video-to-video', 'performance-transfer', 'reimagine-performance'],
            cardSettings: WAN_ANIMATE_SETTINGS,
            // Replicate's own billing tiers for this model (read 2026-11-11): $0.02/s of output at 480, $0.05/s at 720.
            costPerUnit: 0.05,
            unit: 'per-second',
            supportedFeatures: ['video-to-video'],
            ownProofOnly: true, // wire new 2026-11-11, never run — the door's wireVerified never covers it
        },
    ],

    // Surface 4: Request Transformer
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        if (isAnimateReplace(req)) {
            if (!vidReq.sourceVideo) throw new Error('Wan 2.2 Animate Replace needs the clip whose character is replaced.');
            if (!vidReq.firstFrame) throw new Error('Wan 2.2 Animate Replace needs the new character picture.');
            return {
                url: `${REPLICATE_BASE_URL}/predictions`,
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: applyCardSettings({ version: WAN_MODELS.animateReplace, input: { video: vidReq.sourceVideo, character_image: vidReq.firstFrame, resolution: vidReq.resolution === '480p' ? '480' : '720', merge_audio: true } } as Record<string, unknown>,
                    'Wan 2.2 Animate (Replicate)', WAN_ANIMATE_SETTINGS, req.providerOptions?.cardSettings),
            };
        }
        const isV2V = req.capability === 'video-to-video';
        const model = isV2V ? WAN_MODELS.animateReplace : WAN_MODELS.standard;

        const input: Record<string, unknown> = {
            prompt: req.prompt,
            num_frames: (vidReq.duration || 5) * 16,
        };

        if (req.capability === 'image-to-video' && vidReq.firstFrame) {
            input.image = vidReq.firstFrame;
        }
        if (isV2V && vidReq.sourceVideo) {
            input.image = vidReq.sourceVideo; // Replicate uses 'image' for source video too
        }

        return {
            url: `${REPLICATE_BASE_URL}/predictions`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: {
                version: model,
                input,
            },
        };
    },

    // Surface 5: Response Transformer
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const data = raw as {
            status: string;
            output?: string | string[];
            error?: string;
        };

        if (data.status === 'failed' || data.status === 'canceled') {
            throw new ProviderJobFailedError(`Replicate prediction failed: ${data.error || 'Unknown error'}`);
        }

        const outputUrl = Array.isArray(data.output) ? data.output[0] : data.output;
        if (!outputUrl) {
            throw new Error('Replicate returned no output');
        }

        if (isAnimateReplace(req)) {
            const res = vidReq.resolution === '480p' ? '480p' : '720p';
            const secs = vidReq.duration || 5;
            return { provider: 'wan-replicate', capability: req.capability, outputUrl, cost: videoCostUsd('wan-2.2-animate-replace', secs, res), metadata: { model: 'wan-2.2-animate-replace', durationSec: secs, resolution: res, responseMode: 'async-poll' } };
        }
        return {
            provider: 'wan-replicate',
            capability: req.capability,
            outputUrl,
            // Manifest only ever sends 720p (resolutions: ['720p'], line 201) — the
            // metadata here used to hardcode '480p' and the cost call omitted
            // resolution entirely, so videoCostUsd fell back to the 480p base rate
            // ($0.09/s) for a clip actually billed at the 720p rate ($0.25/s) —
            // underpriced ~2.8x. Both must say what was really sent.
            cost: videoCostUsd('wan-2.1', vidReq.duration || 5, '720p'),
            metadata: {
                durationSec: vidReq.duration || 5,
                resolution: '720p',
                responseMode: 'async-poll',
            },
        };
    },

    // Surface 6: Async Lifecycle
    asyncLifecycle: replicateAsyncLifecycle,

    // Surface 7: Cost Estimator
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const duration = vidReq.duration || 5;
        if (isAnimateReplace(req)) {
            const res = vidReq.resolution === '480p' ? '480p' : '720p';
            const c = videoCostUsd('wan-2.2-animate-replace', duration, res);
            return { min: c, max: c, unit: `${Math.ceil(duration)}s × Replicate's ${res} rate (wan-2.2-animate-replace)` };
        }
        const cost = videoCostUsd('wan-2.1', duration, '720p');
        return {
            min: cost,
            max: cost,
            unit: `${duration}s × $0.25/sec (wan-2.1 via Replicate, 720p)`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapReplicateError,
};
