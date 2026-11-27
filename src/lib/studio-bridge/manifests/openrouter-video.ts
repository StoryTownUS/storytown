/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: openrouter-video

   Provider:  OpenRouter (Video generation)
   Endpoint:  POST https://openrouter.ai/api/v1/videos (async)
   Key:       OPENROUTER_API_KEY
   Caps:      text-to-video, image-to-video, keyframed-start-end

   Verified against: OpenRouter official docs (2026-06-29)
   + live model discovery: GET /api/v1/videos/models (2026-06-30)

   Default model: bytedance/seedance-2.0 (confirmed slug from live API)
   Also available: google/veo-3.1, kwaivgi/kling-v3.0-pro, etc.

   VERIFIED corrections applied:
   - duration is INTEGER (not string)
   - frame_images are NESTED: { type:'image_url', image_url:{ url }, frame_type }
   - result comes from unsigned_urls[0] in the poll response
   - statuses are lowercase: pending | in_progress | completed | failed
   - usage.cost is authoritative — use it directly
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
} from '../types';
import { videoCostUsd, VIDEO_PRICING } from '../video-pricing';
import { sizeText } from '../pixel-table';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Per-model rules for the same-model doors (OR-DOORS, 2026-11-06) ───
// From GET https://openrouter.ai/api/v1/videos/models (2026-11-06). These models are a SECOND
// door for a model the user picked on fal (VIDEO_SAME_MODEL_DOORS in video-router.ts). What
// OpenRouter can't do for that model fails LOUDLY here — never a silent up/down-scale, a
// clipped duration, or a dropped end frame. Prices live in VIDEO_PRICING under the same id.
export interface OpenRouterVideoSpec {
    /** Plain model name for messages — the MAKER's documented name (model-names-docs). */
    name: string;
    /** The maker's page the name was read on (+ date) — ModelSpec.sourceUrl/checkedAt. */
    sourceUrl: string;
    checkedAt: string;
    /** Our Resolution → the string OpenRouter wants. Missing = OpenRouter can't make it. */
    resolutions: Partial<Record<Resolution, string>>;
    /** Whole seconds OpenRouter accepts, inclusive. */
    durationSec: [number, number];
    /** Accepts a last_frame image (start+end frame shots). */
    lastFrame: boolean;
    /** Model makes sound (generate_audio is only sent when true). */
    audio: boolean;
    /** Extra $ per input image (Grok: 1¢). */
    perInputImageUsd?: number;
}
export const OPENROUTER_VIDEO_SPECS: Record<string, OpenRouterVideoSpec> = {
    'black-forest-labs/flux-3-video': {
        name: 'FLUX 3 Video',
        sourceUrl: 'https://docs.bfl.ai/flux_3/flux3_video', checkedAt: '2026-11-24',
        resolutions: { '720p': '720p', '1080p': '1080p', '1440p': '2K', '4k': '4K' },
        durationSec: [5, 20], lastFrame: true, audio: true,
    },
    'minimax/hailuo-3': {
        name: 'MiniMax H3', // MiniMax's own name; 'hailuo-3' is only OpenRouter's id
        sourceUrl: 'https://minimax.io/blog/minimax-h3', checkedAt: '2026-11-24',
        resolutions: { '1440p': '2K' },               // OpenRouter sells Hailuo 3 at 2K ONLY
        durationSec: [5, 15], lastFrame: true, audio: true,
    },
    'minimax/hailuo-3-max': {
        name: 'MiniMax H3 Max',
        sourceUrl: 'https://design.minimax.io/tools/minimax-h3-max', checkedAt: '2026-11-24',
        resolutions: { '480p': '480p', '720p': '768p' }, // our 720p = MiniMax's 768p (same as the fal manifest)
        durationSec: [5, 15], lastFrame: true, audio: false,
    },
    'x-ai/grok-imagine-video-1.5': {
        name: 'Grok Imagine Video 1.5',
        sourceUrl: 'https://x.ai/news/grok-imagine-video-1-5', checkedAt: '2026-11-24',
        resolutions: { '480p': '480p', '720p': '720p', '1080p': '1080p' },
        durationSec: [1, 15], lastFrame: false, audio: true, perInputImageUsd: 0.01,
    },
};

/** Owner rule (2026-11-06): say the REAL pixel size a model makes, never '720p' / '2K' / '4K'.
 *  16:9 sizes MEASURED from real OpenRouter runs (ffprobe). A exact size shown after the first take is named as
 *  OpenRouter's own setting word, flagged as unmeasured — never a guessed pixel number. */
// Sizes live in the one table (pixel-table.ts, P1 real pixels) — 16:9 is what we measured.
function sizeLabel(model: string, ourRes: string, wire: string): string {
    const t = sizeText('openrouter-video', model, ourRes, '16:9');
    return t.includes('×') ? t : `OpenRouter's "${wire}" setting (exact size shown after the first take)`;
}

function pickedModel(req: GenerationRequest): string {
    const po = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    return (po?.model as string) || 'bytedance/seedance-2.0';
}

/** Checks a request against a spec'd model; throws a plain message on anything OpenRouter can't do.
 *  Returns the wire resolution + whole-second duration. */
export function checkOpenRouterVideoRequest(model: string, req: GenerationRequest): { resolution: string; duration: number } | undefined {
    const spec = OPENROUTER_VIDEO_SPECS[model];
    if (!spec) return undefined;
    const vidReq = req as VideoGenerationRequest;
    const keyframes = (req as unknown as Record<string, unknown>).keyframes;
    if (req.capability === 'keyframed-multi' || (Array.isArray(keyframes) && keyframes.length > 0)) {
        throw new Error(`${spec.name} on OpenRouter can't do several-keyframes shots (only a first frame${spec.lastFrame ? ' and a last frame' : ''}). Use a fal.ai key for that. StoryTown won't swap in a different video model.`);
    }
    if (vidReq.lastFrame && req.capability === 'keyframed-start-end' && !spec.lastFrame) {
        throw new Error(`${spec.name} on OpenRouter only takes a first frame — it can't use an end frame. Remove the end frame. StoryTown won't swap in a different video model.`);
    }
    const asked = (vidReq.resolution || '720p') as Resolution;
    const wireRes = spec.resolutions[asked];
    if (!wireRes) {
        const can = Object.entries(spec.resolutions).map(([r, w]) => sizeLabel(model, r, String(w))).join(', ');
        throw new Error(`${spec.name} on OpenRouter doesn't make the size you picked — it only makes ${can}. Pick ${Object.keys(spec.resolutions).length > 1 ? 'one of those' : 'that'} size. StoryTown won't resize it for you.`);
    }
    const dur = Math.ceil(vidReq.duration ?? 8);
    const [lo, hi] = spec.durationSec;
    if (dur < lo || dur > hi) {
        throw new Error(`${spec.name} on OpenRouter makes ${lo}–${hi} second clips — ${dur}s isn't possible. Change the shot length. StoryTown won't cut or stretch it for you.`);
    }
    return { resolution: wireRes, duration: dur };
}

/** OpenRouter's own price for a model (rate × whole seconds + input-image fee), else null.
 *  Only requires a VIDEO_PRICING entry — NOT a full OPENROUTER_VIDEO_SPECS validation entry,
 *  so a model can be priced for the AD's grid before its size/duration limits are spec'd. */
export function openRouterVideoCostUsd(model: string, req: GenerationRequest): number | null {
    if (!VIDEO_PRICING[model]) return null;
    const spec = OPENROUTER_VIDEO_SPECS[model];
    const vidReq = req as VideoGenerationRequest;
    const dur = Math.ceil(vidReq.duration ?? 8);
    let usd = videoCostUsd(model, dur, vidReq.resolution || '720p');
    if (spec?.perInputImageUsd) {
        const images = (vidReq.firstFrame ? 1 : 0) + (vidReq.lastFrame && req.capability === 'keyframed-start-end' ? 1 : 0);
        usd += images * spec.perInputImageUsd;
    }
    return +usd.toFixed(4);
}

// ─── Shared error mapper ───

function mapOpenRouterError(status: number, body?: string): MappedError {
    const bl = (body || '').toLowerCase();
    if (status === 401 || status === 403) {
        return { category: 'auth_failed', userMessage: 'Invalid OpenRouter API key.', retryable: false };
    }
    if (status === 402 || bl.includes('insufficient') || bl.includes('credit')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'OpenRouter credits are low — top up at openrouter.ai/credits.',
            retryable: false,
        };
    }
    if (status === 429) {
        return { category: 'rate_limited', userMessage: 'OpenRouter rate limit — wait and retry.', retryable: true };
    }
    return {
        category: 'unknown',
        userMessage: `OpenRouter video error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Key Validation ───

async function validateKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) return { ok: false, reason: 'Key too short' };
    try {
        const res = await fetch('https://openrouter.ai/api/v1/models', {
            headers: { 'Authorization': `Bearer ${key}` },
        });
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Invalid OpenRouter API key' };
        }
        return { ok: true };
    } catch {
        return key.length > 20
            ? { ok: true, reason: 'Network error, accepted by format' }
            : { ok: false, reason: 'Network error during validation' };
    }
}

// ─── The Manifest ───

export const openrouterVideoManifest: ProviderManifest = {
    id: 'openrouter-video',
    name: 'OpenRouter · Video',
    organization: 'OpenRouter',
    description: 'Video generation via OpenRouter — Seedance 2.0, Veo 3.1, Kling 3.0, Wan 2.7, and more with one key.',

    billingUrl: 'https://openrouter.ai/credits',
    brandColor: 'hsl(250, 65%, 55%)',

    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 5, // Behind direct providers (google-veo=1, ltx=2, fal-seedance=2, kling=2, runway=3)

    resolutions: ['720p', '1080p'],
    wireVerified: true, // PROVEN 2026-11-06 (Axon S5): OpenRouter key only — Veo 3.1 Lite 4s 720p (37s) + Wan 3.0 4s 480p (121s), real video; file fetched with the key → data URL // Flip after live test with real key
    // PROVEN 2026-11-06 (Axon OR-doors): OpenRouter key only — Flux 3 5s 720p (79s), Hailuo 3 5s 2K 2560x1440 (175s), Hailuo 3 Max 5s 480p (17s), Grok Imagine 1.5 2s 480p (40s), real video
    aggregator: true,

    auth: {
        type: 'apiKey',
        envVar: 'OPENROUTER_API_KEY',
        clientField: 'openrouterKey',
        signupUrl: 'https://openrouter.ai/keys',
        validate: validateKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Bearer ${key}` },
        }),
    },

    models: [
        {
            id: 'bytedance/seedance-2.0',
            name: 'Seedance 2.0 (via OpenRouter)',
            sourceUrl: 'https://arxiv.org/pdf/2604.14148',
            checkedAt: '2026-11-24',
            costPerUnit: 0.25,
            unit: 'per-generation',
            supportedFeatures: ['image-to-video', 'keyframed-start-end'],
            supportedAspectRatios: ['16:9', '9:16', '1:1'],
        },
        {
            id: 'bytedance/seedance-2.0-fast',
            name: 'Seedance 2.0 Fast (via OpenRouter)',
            sourceUrl: 'https://arxiv.org/pdf/2604.14148',
            checkedAt: '2026-11-24',
            costPerUnit: 0.15,
            unit: 'per-generation',
            supportedFeatures: ['image-to-video'],
            supportedAspectRatios: ['16:9', '9:16', '1:1'],
            // OpenRouter makes 2.0 Fast at 480p/720p ONLY (supported_resolutions, https://openrouter.ai/api/v1/videos/models,
            // read 2026-11-12) — never offer 1080p here (owner 2026-11-13). 1080p Seedance = the full 2.0 / fal doors.
            resolutions: ['480p', '720p'],
        },
        // Same-model doors (OR-DOORS): priced at OpenRouter's own base rate; per-resolution
        // rates are in VIDEO_PRICING and used by costEstimator.
        ...Object.entries(OPENROUTER_VIDEO_SPECS).map(([id, spec]) => ({
            id,
            name: `${spec.name} (via OpenRouter)`,
            sourceUrl: spec.sourceUrl,
            checkedAt: spec.checkedAt,
            costPerUnit: VIDEO_PRICING[id]?.perSecond ?? 0,
            unit: 'per-second' as const,
            supportedFeatures: ['text-to-video', 'image-to-video', ...(spec.lastFrame ? ['keyframed-start-end'] : []), ...(spec.audio ? ['native-audio'] : [])],
            supportedAspectRatios: ['16:9', '9:16', '1:1'],
        })),
    ],

    // ─── Request Transformer ───
    // Verified shape: POST /api/v1/videos
    // duration is INTEGER. frame_images use nested shape.
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const model = pickedModel(req);
        const spec = OPENROUTER_VIDEO_SPECS[model];
        const checked = checkOpenRouterVideoRequest(model, req);   // throws loudly on what OpenRouter can't do
        const own = openrouterVideoManifest.models.find(m => m.id === model)?.resolutions;
        if (!checked && own && vidReq.resolution && !own.includes(vidReq.resolution as Resolution)) {
            throw new Error(`${model} on OpenRouter only makes ${own.join(' or ')} — not ${vidReq.resolution}. Pick one of those sizes. Nothing was sent or spent.`);
        }

        const body: Record<string, unknown> = {
            model,
            prompt: req.prompt || '',
            duration: checked?.duration ?? vidReq.duration ?? 8,            // INTEGER seconds (verified)
            resolution: checked?.resolution ?? vidReq.resolution ?? '720p',
            aspect_ratio: vidReq.aspectRatio || '16:9',
        };
        if (spec) {
            // Only send generate_audio to models that make sound (Hailuo 3 Max has none).
            // OR-8 (2026-11-13): sound unless the shot says Off — the shot's "Synced sound" defaults On and the fal
            // twins default true; `=== true` sent false for every default shot, so Flux 3 came back silent. Same price.
            if (spec.audio) body.generate_audio = providerOptions?.generateAudio !== false;
        } else if (!/gemini-omni/.test(model)) {
            // Real run 2026-11-06 (Axon): Gemini Omni always makes sound with the video — OpenRouter
            // 400s "generate_audio cannot be set to false" — so only ask for silence where it's allowed.
            body.generate_audio = false;
        }

        // ── frame_images — NESTED shape (verified) ──
        // { type: 'image_url', image_url: { url }, frame_type: 'first_frame'|'last_frame' }
        const frameImages: Array<Record<string, unknown>> = [];

        if (vidReq.firstFrame) {
            frameImages.push({
                type: 'image_url',
                image_url: { url: vidReq.firstFrame },
                frame_type: 'first_frame',
            });
        }

        if (vidReq.lastFrame && req.capability === 'keyframed-start-end') {
            frameImages.push({
                type: 'image_url',
                image_url: { url: vidReq.lastFrame },
                frame_type: 'last_frame',
            });
        }

        if (frameImages.length > 0) {
            body.frame_images = frameImages;
        }

        return {
            url: 'https://openrouter.ai/api/v1/videos',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'HTTP-Referer': 'https://storytown.app',
                'X-Title': 'Story Town',
            },
            body,
        };
    },

    // ─── Response Transformer ───
    // Called with the poll result after asyncLifecycle.poll returns done=true.
    // The poll result contains unsigned_urls[0] with the video URL.
    // usage.cost is authoritative.
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as {
            unsigned_urls?: string[];
            usage?: { cost?: number };
            error?: string;
        };

        const videoUrl = data?.unsigned_urls?.[0];
        if (!videoUrl) {
            throw new Error(`OpenRouter video: no video URL in response.${data?.error ? ` Error: ${data.error}` : ''}`);
        }

        // usage.cost is authoritative from OpenRouter; else that model's own OpenRouter price.
        const model = pickedModel(req);
        const cost = data.usage?.cost ?? openRouterVideoCostUsd(model, req);

        return {
            provider: 'openrouter-video',
            capability: req.capability,
            outputUrl: videoUrl,
            cdnUrl: videoUrl,
            cost,
            metadata: {
                // BRIDGE-S5 (#5): the model actually sent (providerOptions.model), not a constant.
                model,
                source: 'openrouter',
            },
        };
    },

    responseType: 'json',

    // ─── Async Lifecycle (submit → poll) ───
    // Verified: POST returns 202 with { id, polling_url, status:'pending' }
    // Poll GET {polling_url} → statuses are LOWERCASE: pending, in_progress, completed, failed
    // Result: unsigned_urls[0] in the completed poll response
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const res = await fetch('https://openrouter.ai/api/v1/videos', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${key}`,
                    'Content-Type': 'application/json',
                    'HTTP-Referer': 'https://storytown.app',
                    'X-Title': 'Story Town',
                },
                body: JSON.stringify(reqBody),
            });

            if (!res.ok) {
                const err = await res.text();
                throw new Error(`OpenRouter video submit error (${res.status}): ${err.slice(0, 300)}`);
            }

            const data = await res.json() as {
                id: string;
                polling_url?: string;
                status?: string;
            };

            const jobId = data.id;
            // polling_url may be absolute or relative
            const pollUrl = data.polling_url?.startsWith('http')
                ? data.polling_url
                : `https://openrouter.ai${data.polling_url || `/api/v1/videos/${jobId}`}`;

            console.log(`[openrouter-video] Submit OK — jobId=${jobId}, status=${data.status}`);

            return { jobId, pollUrl };
        },

        poll: async (pollUrl: string, key: string) => {
            const res = await fetch(pollUrl, {
                headers: {
                    'Authorization': `Bearer ${key}`,
                },
            });

            if (!res.ok) {
                // Transient poll failure — don't throw, just report not done
                console.warn(`[openrouter-video] Poll returned ${res.status}`);
                return { done: false };
            }

            const data = await res.json() as {
                status: string;
                unsigned_urls?: string[];
                usage?: { cost?: number };
                error?: string;
            };

            // VERIFIED: statuses are lowercase
            // ALL terminal states must signal done:true — the bridge's poll loop
            // has no max-timeout and relies entirely on this returning done.
            // Without this, expired/cancelled jobs loop forever.
            const TERMINAL_FAILURE = ['failed', 'expired', 'cancelled'];
            if (TERMINAL_FAILURE.includes(data.status)) {
                throw new ProviderJobFailedError(
                    `OpenRouter video generation ${data.status}: ${data.error || 'No details provided'}`
                );
            }

            if (data.status === 'completed') {
                // Real run 2026-11-06 (Axon): unsigned_urls[0] only opens WITH the OpenRouter key
                // (401 "No cookie auth credentials" without it), so the browser/media vault could
                // never load it. Fetch the bytes here with the key and hand back a self-contained
                // data URL; the client saves it through putMediaToBin like every other video.
                const src = data.unsigned_urls?.[0];
                if (src) {
                    const vid = await fetch(src, { headers: { 'Authorization': `Bearer ${key}` } });
                    if (!vid.ok) throw new Error(`OpenRouter video finished but the file couldn't be downloaded (HTTP ${vid.status}).`);
                    const mime = vid.headers.get('content-type')?.split(';')[0] || 'video/mp4';
                    const bytes = Buffer.from(await vid.arrayBuffer());
                    data.unsigned_urls = [`data:${mime.startsWith('video/') ? mime : 'video/mp4'};base64,${bytes.toString('base64')}`];
                }
                return { done: true, result: data };
            }

            // pending | in_progress → keep polling
            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            // Best-effort cancellation
            try {
                await fetch(`https://openrouter.ai/api/v1/videos/${jobId}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${key}` },
                });
            } catch { /* best-effort */ }
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const dur = vidReq.duration ?? 8;
        const model = pickedModel(req);
        const exact = openRouterVideoCostUsd(model, req);
        if (exact !== null) {
            return { min: exact, max: exact, unit: `${Math.ceil(dur)}s × ${model} (OpenRouter price)` };
        }
        return {
            min: 0.10,
            max: 0.50,
            unit: `~${dur}s video (varies by model)`,
        };
    },

    errorMapper: mapOpenRouterError,
};
