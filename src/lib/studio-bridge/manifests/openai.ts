/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: openai
   
   Provider: OpenAI
   Capabilities: text-to-image
   Auth: API key (OPENAI_API_KEY)

   ── TTS SPLIT (t_4d00c360, 2026-10-17) ──
   text-to-speech used to live HERE, sharing this manifest's single
   wireVerified:false flag (set for the unverified gpt-image-2 model). Because
   getVerifiedProvidersForCapability() filters the WHOLE manifest on that one
   flag, it silently blocked verified-grade OpenAI voice for any user holding
   only an OPENAI_API_KEY — a MissingKeyError fired even with a valid key
   present. TTS now lives in its own manifest (./openai-tts.ts, wireVerified:
   true) so an unverified image model can never gate a verified audio one.
   Do NOT re-add 'text-to-speech' to this manifest's capabilities.

   ── STALE-MODEL FIX (2026-09-29) ──
   gpt-image-1 (retires 2026-10-23) and gpt-image-1-mini (retires 2026-12-01) are
   being deprecated. gpt-image-2 is OpenAI's current, non-deprecated flagship image
   model — see the official model page + deprecations:
     Model ID:    gpt-image-2   (documented snapshot: gpt-image-2-2026-04-21)
     Generate:    POST https://api.openai.com/v1/images/generations
     Edit:        POST https://api.openai.com/v1/images/edits  (image[+mask] → image)
     https://developers.openai.com/api/docs/models/gpt-image-2
     https://developers.openai.com/api/docs/guides/image-generation
   gpt-image-2 is token-billed (no flat per-image price); the tiered numbers below are
   OpenAI's published per-1024² Standard output ESTIMATES (low/med/high), not fixed
   prices — kept honest at zero margin for BYOK.

   wireVerified: FALSE — gpt-image-1's live verification does NOT transfer to a new
   model id. The generations wire (endpoint/params/b64_json response) is unchanged,
   but gpt-image-2 has not been live-run through this manifest yet. headdev + the owner
   live-test, then flip. Do NOT blind-flip.

   Extracted from: src/lib/providers/openai.ts

   ── PICTURE SETTINGS (t_e5565b89, 2026-10-22) ──
   Every prompt-affecting setting now comes from the shared spec
   (src/lib/picture-settings/openai.ts) and is ALWAYS sent explicitly —
   no hidden maker default: quality, moderation, background, output_format.
   Sourced from OpenAI's own pages (generate/edit references + image guide).
   Verified prompt handling: NOTHING on the Image API rewrites the prompt
   and `revised_prompt` is "Not returned by GPT image models" — prompt
   revision exists only on the Responses API image tool (not used here).
   The edit reference also says: for gpt-image-2, OMIT input_fidelity —
   we never send it. Quality's spec default is 'high' (the value this
   manifest always sent before), not OpenAI's 'auto', so the per-tier
   price estimate stays exact; see the spec header for the reasoning.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';
import { pictureApiFields, type PictureValues } from '@/lib/picture-settings';
import { currentModelId } from '../retired-models';

// ─── Size Mapping ───
// GPT Image: 1024x1024, 1536x1024 (landscape), 1024x1536 (portrait)
function mapSize(aspectRatio: string | undefined): string {
    switch (aspectRatio) {
        case '9:16': return '1024x1536';
        case '16:9': return '1536x1024';
        case '1:1': return '1024x1024';
        default: return '1536x1024';
    }
}

// ─── Pricing ───
// Per-image at 1024², USD. gpt-image-2 is TOKEN-billed — these are OpenAI's published
// per-1024² Standard output ESTIMATES (low/med/high) from the image pricing guide,
// verified 2026-09-29. Older gpt-image-1 / gpt-image-1-mini removed (retiring
// 2026-10-23 / 2026-12-01). BYOK: user's own-key cost at zero margin — keep it exact.
//   https://developers.openai.com/api/docs/guides/image-generation (pricing)
type ImgQuality = 'low' | 'medium' | 'high';
const GPT_IMAGE_PRICING: Record<string, Record<ImgQuality, number>> = {
    // GPT Image 2.5 / 2.6 (Flare + Sunburst): OpenAI's pricing page (2026-11-06) lists the
    // SAME token rates as gpt-image-2 (image in $8 / out $30 per 1M, text in $5 per 1M), so
    // the same per-1024² estimates apply. xhigh / max quality exist on these models but
    // OpenAI publishes no per-image estimate for them → not offered here (no invented price).
    'gpt-image-2.5-flare':    { low: 0.006, medium: 0.053, high: 0.211 },
    'gpt-image-2.5-sunburst': { low: 0.006, medium: 0.053, high: 0.211 },
    'gpt-image-2.6-flare':    { low: 0.006, medium: 0.053, high: 0.211 },
    'gpt-image-2.6-sunburst': { low: 0.006, medium: 0.053, high: 0.211 },
};
// RETIRED-MODELS-SWAP: the default + what an old 'gpt-image-2' runs (retired-models.ts).
const DEFAULT_MODEL = 'gpt-image-2.6-sunburst';
const modelOf = (req: GenerationRequest) => currentModelId('openai', (req.providerOptions?.model as string) || DEFAULT_MODEL);
const DEFAULT_QUALITY: ImgQuality = 'high';

function imgQuality(req: GenerationRequest): ImgQuality {
    const q = req.providerOptions?.quality as ImgQuality | undefined;
    return q === 'low' || q === 'medium' || q === 'high' ? q : DEFAULT_QUALITY;
}
function imgPrice(modelId: string, quality: ImgQuality): number {
    return (GPT_IMAGE_PRICING[modelId] ?? GPT_IMAGE_PRICING[DEFAULT_MODEL])[quality];
}

// ─── Picture Settings (shared spec) ───
// quality / moderation / background / output_format — built from the shared spec
// (lib/picture-settings), always sent explicitly, keyed by the spec's `sendAs`.
// The person's valid choice wins; anything missing/invalid falls back to the
// maker's documented default. Returns null only if the spec vanished.
function imgPictureSettings(req: GenerationRequest): Record<string, unknown> {
    const po = (req.providerOptions ?? {}) as PictureValues;
    const settings = pictureApiFields('openai', po);
    if (!settings) throw new Error('openai has no picture-settings spec — refusing to send hidden maker defaults.');
    return settings;
}

const OUTPUT_MIME: Record<string, string> = {
    png: 'image/png',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
};

// ─── Key Validation ───
async function validateOpenAIKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) {
        return { ok: false, reason: 'Key too short' };
    }
    try {
        // Hit the models list endpoint — lightweight, auth-only
        const res = await fetch('https://api.openai.com/v1/models', {
            headers: { 'Authorization': `Bearer ${key}` },
        });
        if (res.status === 401) {
            return { ok: false, reason: 'Invalid API key' };
        }
        if (res.status === 403) {
            return { ok: false, reason: 'API key lacks permissions' };
        }
        return { ok: true };
    } catch {
        if (key.startsWith('sk-') || key.length > 30) {
            return { ok: true, reason: 'Network error, accepted by format' };
        }
        return { ok: false, reason: 'Network error during validation' };
    }
}

// ─── Error Mapping ───
function mapOpenAIError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401) {
        return {
            category: 'auth_failed',
            userMessage: 'OpenAI API key is invalid. Check Settings.',
            retryable: false,
        };
    }
    // H-RUN-100 (copied from openai-llm.ts errorMapper): OpenAI answers an EMPTY account with 429 too
    // ("insufficient_quota" / "You have no credits remaining") — that is not busy and never comes back on a retry.
    if (status === 429 && /insufficient_quota|no credits|exceeded your current quota/i.test(body || '')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'Your OpenAI account has no credit left. Add credit at OpenAI, then try again.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'OpenAI rate limit reached. Wait and retry.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('billing') || bodyLower.includes('quota')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'OpenAI billing issue. Check your account at platform.openai.com.',
            retryable: false,
        };
    }
    if (bodyLower.includes('safety') || bodyLower.includes('content_policy') || bodyLower.includes('rejected')) {
        return {
            category: 'content_filtered',
            userMessage: 'OpenAI content policy triggered. Revise the prompt.',
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `OpenAI error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── The Manifest ───

export const openaiManifest: ProviderManifest = {
    id: 'openai',
    name: 'GPT Image',
    organization: 'OpenAI',
    description: 'GPT-Image-2.x via OpenAI API (text-to-image + edit).',

    billingUrl: 'https://platform.openai.com/usage',
    brandColor: 'hsl(170, 55%, 42%)',

    // Surface 1: Capabilities
    // text-to-speech moved to ./openai-tts.ts (t_4d00c360) — see header comment.
    capabilities: ['text-to-image'],
    priority: 3, // Behind Gemini (1) and fal.ai (2)

    // M3.3: Resolution + Wire Verification
    resolutions: ['1080p'],
    aspectRatios: ['1:1', '16:9', '9:16'],
    wireVerified: true, // PROVEN 2026-11-06 (Axon step 7): OpenAI key only, picked GPT Image 2 → real 1536x1024 picture, 77s // new model id (gpt-image-2) — live-test before flipping (headdev + the owner)

    // Surface 2: Auth
    auth: {
        type: 'apiKey',
        envVar: 'OPENAI_API_KEY',
        clientField: 'openaiKey',
        signupUrl: 'https://platform.openai.com/api-keys',
        validate: validateOpenAIKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Bearer ${key}` },
        }),
    },

    // Surface 3: Models
    // RETIRED-MODELS-SWAP (owner GO 2026-11-24): gpt-image-2 left the list — OpenAI deprecated it Nov 10, 2026 (shutdown
    // Feb 10, 2027; https://developers.openai.com/api/docs/deprecations). A saved 'gpt-image-2' runs GPT-Image-2.6
    // Sunburst (the default, first here) and the card says so (../retired-models.ts). Token-billed; costs below are
    // OpenAI's per-1024² high-tier Standard output estimate (same token rates for every GPT-Image-2.x).
    models: [
        {
            // developers.openai.com/api/docs/models/gpt-image-2.6-sunburst — /v1/images/generations + /edits.
            id: 'gpt-image-2.6-sunburst',
            name: 'GPT-Image-2.6 Sunburst (finer detail)',
            sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst',
            checkedAt: '2026-11-24',
            technicalName: 'gpt-image-2.6-sunburst',
            costPerUnit: 0.211,   // high tier (default quality), 1024² estimate — same rates as gpt-image-2
            unit: 'per-image',
            supportedFeatures: ['high-quality', 'png-output', 'quality-tiers', 'typography', 'image-edit'],
            supportedAspectRatios: ['1:1', '16:9', '9:16'],
            supportedSizes: ['1024x1024', '1536x1024', '1024x1536'],
        },
        {
            // developers.openai.com/api/docs/models/gpt-image-2.5-flare — /v1/images/generations + /edits.
            id: 'gpt-image-2.5-flare',
            name: 'GPT-Image-2.5 Flare (faster)',
            sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-image-2.5-flare',
            checkedAt: '2026-11-24',
            technicalName: 'gpt-image-2.5-flare',
            costPerUnit: 0.211,   // high tier (default quality), 1024² estimate — same rates as gpt-image-2
            unit: 'per-image',
            supportedFeatures: ['high-quality', 'png-output', 'quality-tiers', 'typography', 'image-edit'],
            supportedAspectRatios: ['1:1', '16:9', '9:16'],
            supportedSizes: ['1024x1024', '1536x1024', '1024x1536'],
        },
        {
            // developers.openai.com/api/docs/models/gpt-image-2.5-sunburst — /v1/images/generations + /edits.
            id: 'gpt-image-2.5-sunburst',
            name: 'GPT-Image-2.5 Sunburst (finer detail)',
            sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst',
            checkedAt: '2026-11-24',
            technicalName: 'gpt-image-2.5-sunburst',
            costPerUnit: 0.211,   // high tier (default quality), 1024² estimate — same rates as gpt-image-2
            unit: 'per-image',
            supportedFeatures: ['high-quality', 'png-output', 'quality-tiers', 'typography', 'image-edit'],
            supportedAspectRatios: ['1:1', '16:9', '9:16'],
            supportedSizes: ['1024x1024', '1536x1024', '1024x1536'],
        },
        {
            // developers.openai.com/api/docs/models/gpt-image-2.6-flare — /v1/images/generations + /edits.
            id: 'gpt-image-2.6-flare',
            name: 'GPT-Image-2.6 Flare (faster)',
            sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-image-2.6-flare',
            checkedAt: '2026-11-24',
            technicalName: 'gpt-image-2.6-flare',
            costPerUnit: 0.211,   // high tier (default quality), 1024² estimate — same rates as gpt-image-2
            unit: 'per-image',
            supportedFeatures: ['high-quality', 'png-output', 'quality-tiers', 'typography', 'image-edit'],
            supportedAspectRatios: ['1:1', '16:9', '9:16'],
            supportedSizes: ['1024x1024', '1536x1024', '1024x1536'],
        },
    ],

    // Surface 4: Request Transformer
    // quality / moderation / background / output_format come from the shared
    // picture-settings spec and are ALWAYS sent explicitly (owner rule). n: 1 and
    // size are not picture-settings fields (n is image count, not prompt-affecting;
    // size is the editor's own top-bar resolution picker).
    requestTransformer: (req: GenerationRequest) => {
        const modelId = modelOf(req);
        const settings = imgPictureSettings(req);

        const body: Record<string, unknown> = {
            model: modelId,
            prompt: req.prompt,
            n: 1,
            size: mapSize(req.aspectRatio),
            ...settings,
        };

        return {
            url: 'https://api.openai.com/v1/images/generations',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body,
        };
    },

    // Surface 5: Response Transformer
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as {
            data?: Array<{
                b64_json?: string;
                url?: string;
                revised_prompt?: string;
            }>;
        };

        const result = data?.data?.[0];
        if (!result) {
            throw new Error('OpenAI returned no image data');
        }

        // The data: URL's mime must match the output_format we actually SENT
        // (png default; jpeg/webp when picked) — never a hardcoded png.
        const settings = imgPictureSettings(req);
        const sentFormat = typeof settings.output_format === 'string' ? settings.output_format : 'png';
        const mime = OUTPUT_MIME[sentFormat] ?? 'image/png';

        const imageUrl = result.b64_json
            ? `data:${mime};base64,${result.b64_json}`
            : result.url || '';

        if (!imageUrl) {
            throw new Error('OpenAI returned empty image result');
        }

        // Cost = the quality tier actually requested (matches requestTransformer).
        const modelId = modelOf(req);
        const cost = imgPrice(modelId, imgQuality(req));

        return {
            provider: 'openai',
            capability: req.capability,
            outputUrl: imageUrl,
            outputBase64: result.b64_json,
            // GPT image models return base64 only (docs); `url` kept for safety on
            // any model that still returns one.
            cdnUrl: result.url?.startsWith('http') ? result.url : undefined,
            cost,
            // Docs (2026-10-22): `revised_prompt` is NOT returned by GPT image
            // models — kept defensively for any future model that returns it.
            metadata: result.revised_prompt ? { revisedPrompt: result.revised_prompt } : undefined,
        };
    },

    // Surface 6: Async Lifecycle — omitted (OpenAI image gen is synchronous)

    // Surface 7: Cost Estimator
    // Per-image price of the quality tier requested (default high), 1024² baseline.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const modelId = modelOf(req);
        const quality = imgQuality(req);
        const price = imgPrice(modelId, quality);
        return { min: price, max: price, unit: `per image (${quality})` };
    },

    // Surface 8: Error Mapper
    errorMapper: mapOpenAIError,
};
