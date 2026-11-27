/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: openrouter-image

   Provider:  OpenRouter (Image generation)
   Endpoint:  POST https://openrouter.ai/api/v1/images
   Key:       OPENROUTER_API_KEY
   Caps:      text-to-image

   Verified against: OpenRouter official docs (2026-06-29)
   + live model discovery: GET /api/v1/images/models (2026-06-30)

   IMPORTANT: OpenRouter image returns BASE64 (data[0].b64_json),
   NOT a URL. The responseTransformer builds a data URI from it.
   usage.cost is authoritative — use it, don't estimate.

   ── PICTURE SETTINGS (t_87b4b2fa, 2026-10-22) — deliberately NONE ──
   The Gemini image models' settings (thinking level, Google Search
   grounding) would have to travel through OpenRouter's per-provider
   passthrough, and OpenRouter only forwards what each endpoint's
   `allowed_passthrough_parameters` lists. Live check of BOTH Gemini
   image models' endpoints (GET /api/v1/images/models/google/
   gemini-3.1-flash-image/endpoints and …/gemini-3-pro-image/endpoints,
   2026-10-22): EVERY endpoint (google-vertex/us, google-ai-studio,
   google-vertex/global, google-ai-studio/global) lists ONLY
   ["cachedContent"]. Sending thinking_level / google_search anyway
   would be an undocumented parameter. The same settings ARE available
   on the direct 'nano-banana' provider (its spec:
   src/lib/picture-settings/nano-banana.ts). If OpenRouter widens the
   allowlist, wire the shared spec here and re-verify.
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

// ─── Shared error mapper (used across all OpenRouter manifests) ───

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
        userMessage: `OpenRouter image error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Key Validation ───

async function validateKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) return { ok: false, reason: 'Key too short' };
    // Lightweight: fetch models list (no generation cost)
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

// ─── Price (see costEstimator) ───
const OPENROUTER_NB2_USD_PER_TOKEN = 0.00006;
const NB2_OUTPUT_TOKENS: Record<string, number> = { '1K': 1120, '2K': 1680, '4K': 2520 };

// ─── The Manifest ───

export const openrouterImageManifest: ProviderManifest = {
    id: 'openrouter-image',
    name: 'Image (multi-model)',
    organization: 'OpenRouter',
    description: 'Image generation via OpenRouter — Nano Banana 2, GPT Image, Seedream, FLUX, and more with one key.',

    billingUrl: 'https://openrouter.ai/credits',
    brandColor: 'hsl(250, 65%, 55%)',

    capabilities: ['text-to-image'],
    priority: 5, // Behind direct providers (nano-banana=1, fal=2, openai=3)

    resolutions: [],
    wireVerified: true, // PROVEN 2026-11-06 (Axon): OpenRouter key only, Nano Banana 2 → real picture, HTTP 200 in 14s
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
            id: 'google/gemini-3.1-flash-image',
            name: 'Nano Banana 2 (via OpenRouter)',
            sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3.1-flash-image',
            checkedAt: '2026-11-24',
            costPerUnit: 0.04,
            unit: 'per-image',
            supportedFeatures: ['text-to-image'],
            supportedAspectRatios: ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'],
        },
    ],

    // ─── Request Transformer ───
    // Verified shape: POST /api/v1/images
    // input_references uses nested { type: 'image_url', image_url: { url } }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const model = (providerOptions?.model as string) || 'google/gemini-3.1-flash-image';

        const body: Record<string, unknown> = {
            model,
            prompt: req.prompt || '',
            n: 1,
            aspect_ratio: imgReq.aspectRatio || '16:9',
        };

        // Resolution — OpenRouter uses tier strings: '512', '1K', '2K', '4K'
        // Map from our Resolution type if present
        if (imgReq.resolution) {
            body.resolution = imgReq.resolution;
        } else {
            body.resolution = '1K';
        }

        // Input references — for image-to-image / edit
        // Verified nested shape: { type: 'image_url', image_url: { url } }
        const refImage = imgReq.image || imgReq.imageUrl;
        if (refImage) {
            body.input_references = [
                { type: 'image_url', image_url: { url: refImage } },
            ];
        }

        return {
            url: 'https://openrouter.ai/api/v1/images',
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
    // VERIFIED: OpenRouter returns base64 in data[0].b64_json, NOT a URL.
    // usage.cost is authoritative — use it directly, no estimation needed.
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as {
            data?: Array<{ b64_json?: string; url?: string }>;
            usage?: { cost?: number };
        };

        if (!data?.data?.[0]) {
            throw new Error('OpenRouter image: no image data in response.');
        }

        const entry = data.data[0];
        let outputUrl: string;
        let outputBase64: string | undefined;

        if (entry.b64_json) {
            // Primary path: base64 response (verified as the real contract)
            outputBase64 = entry.b64_json;
            outputUrl = `data:image/png;base64,${entry.b64_json}`;
        } else if (entry.url) {
            // Fallback: some models may return a URL instead
            outputUrl = entry.url;
        } else {
            throw new Error('OpenRouter image: response has neither b64_json nor url.');
        }

        // usage.cost is authoritative from OpenRouter — no estimation
        const cost = data.usage?.cost ?? null;

        return {
            provider: 'openrouter-image',
            capability: req.capability,
            outputUrl,
            outputBase64,
            cost,
            metadata: {
                model: 'google/gemini-3.1-flash-image',
                source: 'openrouter',
            },
        };
    },

    responseType: 'json',

    // No asyncLifecycle — image generation is synchronous on OpenRouter

    // OpenRouter bills google/gemini-3.1-flash-image by OUTPUT TOKENS: image_output $0.00006/token
    // (GET https://openrouter.ai/api/v1/models, read 2026-11-11). Output tokens per tier are Google's
    // (https://ai.google.dev/gemini-api/docs/pricing, 3.1 Flash Image: 1K 1120 / 2K 1680 / 4K 2520).
    // H-RUN-77: the old flat $0.067 (1K) quoted a 2K send that billed 1680 x $0.00006 = $0.1008.
    // Priced from the SAME `resolution` the requestTransformer sends (none -> '1K'); an unknown tier
    // prices as 4K (never under-quote). The real cost (data.usage?.cost) still rides the response.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const tier = (req as ImageGenerationRequest).resolution || '1K';
        const tokens = NB2_OUTPUT_TOKENS[tier] ?? NB2_OUTPUT_TOKENS['4K'];
        const usd = Math.round(tokens * OPENROUTER_NB2_USD_PER_TOKEN * 10000) / 10000;
        return { min: usd, max: usd, unit: `$${usd} per image at ${tier} (OpenRouter, Nano Banana 2: ${tokens} output tokens)` };
    },

    errorMapper: mapOpenRouterError,
};
