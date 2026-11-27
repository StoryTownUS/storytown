/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: nano-banana (Google AI / Gemini Direct)
   
   Provider: Google Generative AI · Gemini (direct API)
   Capabilities: text-to-image, character-composite, character-angle, inpaint
   Auth: API key (GOOGLE_AI_API_KEY)
   
   This is the PRIMARY image provider — priority 1.
   Uses the Gemini generateContent endpoint with responseModalities: IMAGE.
   
   t_fae58bc1 (2026-10-12): Nano Banana / Nano Banana 2 / Nano Banana Pro are
   DIFFERENT models at DIFFERENT prices — never collapse them into one flat
   number. Ground truth, cited at point of use below:
     - Nano Banana (original, gemini-2.5-flash-image) — REMOVED 2026-11-06 by the owner
       (Google shuts it down 2027-03-15). No longer sent, priced or used as a fallback.
     - Nano Banana 2    = gemini-3.1-flash-image — tiered by imageSize (GA successor of
       the retired gemini-3.1-flash-image-preview, shut down 2026-06-25)
     - Nano Banana Pro  = gemini-3-pro-image     — tiered by imageSize (GA successor of
       the retired gemini-3-pro-image-preview, shut down 2026-06-25)
   Source: https://ai.google.dev/gemini-api/docs/pricing (retrieved 2026-10-22).
   Dead-model fix (t_8662ae18, 2026-10-22): the manifest used to dispatch the two
   PREVIEW ids, which Google shut down 2026-06-25 (deprecations page, footer
   2026-10-09 UTC) — a live run would have 404'd. Now dispatching the GA ids.
   See GOOGLE_IMAGE_PRICING below for the exact per-tier numbers + citation.
   
   PICKING A MODEL (fix for t_fae58bc1 #5): pass `providerOptions: { model }`
   (or legacy `config.model` / `model`) on the GenerationRequest with one of
   the VALID_GEMINI ids below. Unset/invalid → defaults to Nano Banana 2.
   
   Extracted from:
   - src/lib/ai/image-router.ts lines 139-348 (IMAGE_PROVIDERS['nano-banana'])
   - src/lib/providers/nano-banana.ts (legacy text-to-image)

   ── PICTURE SETTINGS (t_87b4b2fa, 2026-10-22) ──
   Every prompt-affecting setting comes from the shared spec
   (src/lib/picture-settings/nano-banana.ts) and is ALWAYS sent explicitly —
   no hidden maker default — for the models it applies to:
     • thinking_level → generationConfig.thinkingConfig.thinkingLevel
       (generateContent's enum MINIMAL/HIGH, https://ai.google.dev/api/
       generate-content) for gemini-3.1-flash-image ONLY. The maker's page
       ("Controlling thinking levels") lists Nano Banana 2.1, Gemini 3.1
       Flash Image and 3.1 Flash Lite — Pro is NOT in the table (so Pro
       gets nothing rather than an undocumented value), and the same REST
       reference says thinkingLevel "results in an error" on earlier models
       (the original Nano Banana, Gemini 2.5, is removed — see above).

   t_8ddb57e4 (Job 22): search grounding (tools.googleSearch) is NOT wired
   here. The maker's page: grounded responses carry search_suggestions that
   the maker's ToS requires the product to display, and there's no such
   display in the image editor yet. Don't re-add the tools-building code
   below until that UI exists — see picture-settings/nano-banana.ts.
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
import { pictureApiFields, type PictureValues } from '@/lib/picture-settings';
import { DEFAULT_PICTURE_MODEL } from '../default-picture-model';

// ─── Key Validation ───
// Google AI keys start with 'AIza'. Quick validation via a lightweight models list call.
async function validateGoogleKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) {
        return { ok: false, reason: 'Key too short' };
    }
    try {
        const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1`,
            { headers: { 'x-goog-api-key': key } },
        );
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Invalid or expired Google AI API key' };
        }
        if (res.ok) {
            const data = await res.json() as { models?: unknown[] };
            return { ok: true, modelsAvailable: data.models?.length };
        }
        return { ok: true, reason: `Unexpected status ${res.status}, accepted by format` };
    } catch {
        // Network error — accept if format looks right
        if (key.startsWith('AIza') || key.length > 30) {
            return { ok: true, reason: 'Network error during validation, accepted by format' };
        }
        return { ok: false, reason: 'Network error during validation' };
    }
}

// ─── Error Mapping ───
function mapGeminiError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401 || status === 403 || status === 402) {
        // Distinguish billing-gated 403 from bad-key 403
        const isBillingGate = bodyLower.includes('billing account') || bodyLower.includes('enable billing')
            || bodyLower.includes('requires a billing') || bodyLower.includes('without a billing')
            || bodyLower.includes('project has been denied');
        if (isBillingGate) {
            return {
                category: 'billing_required',
                userMessage: 'This image model requires a billing-enabled Google account. Story Town will automatically try free models. To unlock all models, enable billing at console.cloud.google.com/billing.',
                retryable: false,
            };
        }
        return {
            category: 'auth_failed',
            userMessage: 'Google AI API key is invalid or expired. Check Settings.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'Google AI rate limit reached. Wait a moment and try again.',
            retryable: true,
        };
    }
    if (status === 503) {
        return {
            category: 'rate_limited',
            userMessage: 'Google AI is temporarily overloaded. Retrying...',
            retryable: true,
        };
    }
    if (bodyLower.includes('safety') || bodyLower.includes('blocked') || bodyLower.includes('harm')) {
        return {
            category: 'content_filtered',
            userMessage: 'Google AI content safety filter triggered. Revise the prompt.',
            retryable: false,
        };
    }
    if (status === 404 && bodyLower.includes('model')) {
        return {
            category: 'model_unavailable',
            userMessage: 'The selected Gemini model is not available. Check model-registry.ts.',
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `Google AI error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Pricing (t_fae58bc1): real per-model, per-size Google pricing ───
// Source: https://ai.google.dev/gemini-api/docs/pricing — STANDARD PAID, INTERACTIVE
// row, retrieved 2026-10-22. Gemini bills image output per-token; Google's own page
// states the equivalent $/image for each output size. Each model has TWO tables on the
// page (Standard interactive vs Batch/Flex); the numbers below are the STANDARD PAID,
// INTERACTIVE row — the one a live app request is billed at.
//   gemini-3.1-flash-image ("Nano Banana 2"): "$60 per 1,000,000 tokens" — Google states
//     the equivalents directly: $0.045 per 0.5K, $0.067 per 1K, $0.101 per 2K, $0.151 per
//     4K image. (The OTHER table — $30/1M, $0.0336 1K — is the Batch/Flex row, NOT live.)
//   gemini-3-pro-image ("Nano Banana Pro"): "$120 per 1,000,000 tokens" — $0.134 per 1K and
//     2K image, $0.24 per 4K image. (The $0.067/$0.12 numbers are the Batch/Flex row.)
const GOOGLE_IMAGE_PRICING: Record<string, { flat?: number; bySize?: Record<string, number> }> = {
    'gemini-3.1-flash-image': { bySize: { '0.5K': 0.045, '1K': 0.067, '2K': 0.101, '4K': 0.151 } },
    'gemini-3-pro-image': { bySize: { '1K': 0.134, '2K': 0.134, '4K': 0.24 } },
};

/** The size tier actually sent on the wire for THIS request (mirrors requestTransformer's
 *  own imageSize decision) — needed so cost tracks what Google will really bill, not a guess. */
function resolveImageSizeTier(req: GenerationRequest): string {
    const isInPlaceEdit = req.capability === 'inpaint' || req.capability === 'upscale'
        || req.capability === 'relight' || req.capability === 'instruct-edit';
    const resolution = (req as ImageGenerationRequest).resolution;
    if (!isInPlaceEdit) return resolution || '2K'; // fresh generation defaults to 2K (see requestTransformer)
    return resolution || '1K'; // in-place edit with no explicit resolution — Gemini's own default
}

/** Resolves which Gemini model id this request will actually dispatch to — same precedence
 *  the requestTransformer uses (providerOptions.model > legacy config.model/model > DEFAULT_PICTURE_MODEL). */
function resolveRequestedModel(req: GenerationRequest): string {
    const imgReq = req as ImageGenerationRequest;
    // GA ids only — the two -preview ids were shut down 2026-06-25 (deprecations page).
    const VALID_GEMINI = ['gemini-3.1-flash-image', 'gemini-3-pro-image'];
    const requested = (req.providerOptions?.model as string | undefined)
        || (imgReq as unknown as { config?: { model?: string }; model?: string }).config?.model
        || (imgReq as unknown as { model?: string }).model
        || '';
    return VALID_GEMINI.includes(requested) ? requested : DEFAULT_PICTURE_MODEL.byDoor['nano-banana']; // model-names-1: THE one default
}

/** Real cost for a specific dispatched model + size tier. Falls back to the cheapest NB2
 *  tier only if an unrecognized model id somehow reaches here (loud — never a flat guess). */
function priceFor(modelId: string, sizeTier: string): number {
    const table = GOOGLE_IMAGE_PRICING[modelId];
    if (!table) {
        console.warn(`[nano-banana] No pricing entry for model "${modelId}" — falling back to NB2 1K rate.`);
        return GOOGLE_IMAGE_PRICING['gemini-3.1-flash-image'].bySize!['1K'];
    }
    if (table.flat !== undefined) return table.flat;
    return table.bySize?.[sizeTier] ?? table.bySize?.['1K'] ?? 0;
}

/** Commercial display name for a dispatched Gemini image model id (for Usage/metadata) — the models[] entry's own
 *  name (model-names-1), never the door's. A Google modelVersion with a suffix ("gemini-3-pro-image-001") reads its base. */
function displayNameFor(modelId: string): string {
    const m = nanoBananaManifest.models.find((x) => modelId === x.id || modelId.startsWith(`${x.id}-`));
    return m?.name ?? modelId;
}

// ─── The Manifest ───

export const nanoBananaManifest: ProviderManifest = {
    id: 'nano-banana',
    // model-names-1: the DOOR (serves Nano Banana 2 AND Pro) — never one model's name.
    name: 'Nano Banana (Google)',
    organization: 'Google',
    description: 'Gemini multimodal image generation via Google Generative Language API. Primary provider for composites, angles, and inpainting.',

    billingUrl: 'https://console.cloud.google.com/billing',
    brandColor: 'hsl(210, 70%, 50%)',

    // Surface 1: Capabilities
    // 'character-angle' is owned by the fal-qwen-angles specialist (multi-angle LoRA) so
    // Coverage's Qwen engine routes there, not here. Nano Banana coverage uses 'inpaint'.
    capabilities: ['text-to-image', 'character-composite', 'inpaint', 'relight', 'instruct-edit'],
    priority: 1, // Primary provider
    // Owner: the model picked is the model that runs — a Google billing error is shown, never
    // swapped for a cheaper model (the original Nano Banana fallback was removed 2026-11-06).
    freeTierFallback: null,

    // M3.3: Resolution + Wire Verification. Pro model adds 2K/4K (Flash ≈1K).
    resolutions: ['1080p', '4k'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true,

    // Surface 2: Auth
    auth: {
        type: 'apiKey',
        envVar: 'GOOGLE_AI_API_KEY',
        clientField: 'googleKey',
        signupUrl: 'https://aistudio.google.com/app/apikey',
        validate: validateGoogleKey,
        injectAuth: (url, headers, key) => ({
            // Google AI generateContent/models endpoints accept the key via header
            // (x-goog-api-key) — never put it in the URL, which can leak into logs.
            url,
            headers: { ...headers, 'x-goog-api-key': key },
        }),
    },

    // Surface 3: Models
    models: [
        {
            // DEFAULT — Nano Banana 2. Honors imageSize up to native 4K; fast + cost-effective.
            // GA id (predecessor gemini-3.1-flash-image-preview shut down 2026-06-25).
            // costPerUnit = 1K rate (the cheapest resolution a caller will commonly pick); the
            // REAL per-request cost is computed by priceFor() in responseTransformer/costEstimator
            // from the actual size tier. Source: https://ai.google.dev/gemini-api/docs/pricing.
            id: 'gemini-3.1-flash-image',
            name: 'Nano Banana 2',
            sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3.1-flash-image',
            checkedAt: '2026-11-24',
            technicalName: 'Gemini 3.1 Flash Image',
            costPerUnit: 0.067,
            unit: 'per-image',
            supportedFeatures: ['multimodal', 'composite', 'inpaint', 'hi-res'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: ['1024x1024', '2048x2048', '4096x4096'],
        },
        {
            // Opt-in — Nano Banana Pro. Highest detail/quality; slower + pricier. Honors imageSize.
            // GA id (predecessor gemini-3-pro-image-preview shut down 2026-06-25).
            // costPerUnit = 1K/2K rate (both resolutions bill the same per Google's pricing page).
            id: 'gemini-3-pro-image',
            name: 'Nano Banana Pro',
            sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3-pro-image',
            checkedAt: '2026-11-24',
            technicalName: 'Gemini 3 Pro Image',
            costPerUnit: 0.134,
            unit: 'per-image',
            supportedFeatures: ['multimodal', 'composite', 'inpaint', 'hi-res'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: ['1024x1024', '2048x2048', '4096x4096'],
        },
    ],

    // Surface 4: Request Transformer
    // Gemini uses a complex multipart format with inline_data for images.
    // The routing layer calls this to build the fetch payload.
    requestTransformer: (req: GenerationRequest) => {
        // This manifest only handles image capabilities — narrow the union
        const imgReq = req as ImageGenerationRequest;
        // The model = providerOptions.model (the editor's real Pro-vs-2 picker field, t_fae58bc1 #5); none picked →
        // DEFAULT_PICTURE_MODEL (model-names-1 2026-11-26: the SAME default as the fal door and the Storyboard menu —
        // it used to be Nano Banana 2 here while fal and the menu said Pro).
        const modelId = resolveRequestedModel(req);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;
        // NOTE: API key is appended as query param by the routing layer for Google AI

        const parts: Array<Record<string, unknown>> = [];

        // Add reference images as inline_data parts. A named reference (#15) gets a
        // text part `<filename>:` immediately before its image so Gemini knows which
        // picture is which. Unnamed refs are byte-for-byte what they were before.
        if (imgReq.allReferenceImages) {
            for (const ref of imgReq.allReferenceImages) {
                const match = ref.dataUrl.match(/^data:(image\/[^;]+);base64,(.+)$/);
                if (match) {
                    if (ref.filename) parts.push({ text: `${ref.filename}:` });
                    parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
                }
            }
        }
        if (imgReq.image) {
            const match = imgReq.image.match(/^data:(image\/[^;]+);base64,(.+)$/);
            if (match) {
                parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
            }
        }
        if (imgReq.locationImage) {
            const match = imgReq.locationImage.match(/^data:(image\/[^;]+);base64,(.+)$/);
            if (match) {
                parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
            }
        }

        // Masked edit (moved from the old Gemini path, Bridge S3): Gemini has no mask field —
        // send the mask as a second picture and say what it means, or the whole picture changes.
        const maskMatch = req.capability === 'inpaint' && imgReq.mask
            ? imgReq.mask.match(/^data:(image\/[^;]+);base64,(.+)$/)
            : null;
        if (maskMatch) {
            parts.push({ inline_data: { mime_type: maskMatch[1], data: maskMatch[2] } });
            parts.push({ text:
                'The LAST picture is a mask: white = the area to edit, black = keep. ' +
                `Edit ONLY the white area: ${req.prompt}. ` +
                'Keep everything in the black area EXACTLY as it is — same pixels, same lighting, same perspective.' });
        } else {
            // Build prompt
            parts.push({ text: req.prompt });
        }

        // In-place edits (inpaint / upscale / relight / instruct-edit) must PRESERVE the
        // source's shape. NB2 (3.1) strictly honors imageConfig, so forcing a default
        // aspectRatio that doesn't match the source (e.g. 16:9 over a portrait photo) makes
        // it return no image. So on edits we DON'T default the aspect — we only pass
        // aspectRatio if the caller sent the source's own ratio — but we DO still pass
        // imageSize so a 4K edit comes back 4K. Fresh generation always sets both (your
        // format selection).
        const isInPlaceEdit = req.capability === 'inpaint' || req.capability === 'upscale'
            || req.capability === 'relight' || req.capability === 'instruct-edit';
        const resolution = (req as ImageGenerationRequest).resolution;
        const generationConfig: Record<string, unknown> = { responseModalities: ['TEXT', 'IMAGE'] };
        if (!isInPlaceEdit) {
            generationConfig.imageConfig = {
                aspectRatio: req.aspectRatio || '16:9',
                imageSize: resolution || '2K',
            };
        } else {
            const cfg: Record<string, string> = {};
            if (req.aspectRatio) cfg.aspectRatio = req.aspectRatio; // source ratio, when provided
            if (resolution) cfg.imageSize = resolution;             // honor the resolution (e.g. 4K)
            if (Object.keys(cfg).length > 0) generationConfig.imageConfig = cfg;
        }

        // Picture settings — from the shared spec (lib/picture-settings/nano-banana.ts),
        // keyed by the spec's `sendAs`; the person's choice when valid, otherwise the
        // maker's default. Always sent explicitly for the models they apply to — see
        // the header block above for the per-model scope + citations.
        const settings = pictureApiFields('nano-banana', (req.providerOptions ?? {}) as PictureValues);
        if (!settings) throw new Error('nano-banana has no picture-settings spec — refusing to send hidden maker defaults.');

        const body: Record<string, unknown> = {
            contents: [{ parts }],
            generationConfig,
        };

        // Thinking level — sent ONLY for gemini-3.1-flash-image (see header). The spec
        // constrains choices to minimal/high (Gemini 3.1 Flash Image's maker-listed
        // levels); map onto generateContent's MINIMAL/HIGH enum. Anything unexpected
        // fails LOUDLY here, never silently.
        if (modelId === 'gemini-3.1-flash-image') {
            const level = String(settings.thinking_level).toUpperCase();
            if (level !== 'MINIMAL' && level !== 'HIGH') {
                throw new Error(`Nano Banana's Thinking level must be one of the maker's levels (minimal/high), got "${settings.thinking_level}".`);
            }
            generationConfig.thinkingConfig = { thinkingLevel: level };
        }

        // Search grounding (tools.googleSearch) is intentionally NOT wired — see the
        // header comment (t_8ddb57e4 / Job 22): no search_suggestions display exists yet.

        return {
            url,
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
            candidates?: Array<{
                content?: {
                    parts?: Array<{
                        inlineData?: { mimeType: string; data: string };
                        text?: string;
                    }>;
                };
            }>;
            // Gemini's generateContent response carries the model that actually ran
            // (https://ai.google.dev/api/rest/v1beta/models/generateContent — `modelVersion`,
            // output-only). Prefer this ground truth over re-deriving the request's intent,
            // since a tier-fallback retry (freeTierFallback) may have run a DIFFERENT model
            // than the one requestTransformer picked.
            modelVersion?: string;
        };

        const parts = data?.candidates?.[0]?.content?.parts || [];
        const imagePart = parts.find(p => p.inlineData?.mimeType?.startsWith('image/'));

        if (!imagePart?.inlineData) {
            const textPart = parts.find(p => p.text);
            throw new Error(
                textPart?.text
                    ? `Gemini refused: ${textPart.text.slice(0, 200)}`
                    : 'Gemini returned no image data'
            );
        }

        // t_fae58bc1: report the REAL model dispatched + its REAL price for the size that
        // actually ran — never the flat $0.134 guess. modelVersion from the wire wins when
        // present; otherwise fall back to what requestTransformer would have picked.
        const dispatchedModel = data.modelVersion || resolveRequestedModel(req);
        const sizeTier = resolveImageSizeTier(req);
        const cost = priceFor(dispatchedModel, sizeTier);

        return {
            provider: 'nano-banana',
            capability: req.capability,
            outputUrl: `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`,
            outputBase64: imagePart.inlineData.data,
            // Gemini returns inline base64 — no public CDN URL available
            cdnUrl: undefined,
            cost,
            metadata: {
                model: dispatchedModel,
                modelDisplayName: displayNameFor(dispatchedModel),
                imageSize: sizeTier,
            },
        };
    },

    // Surface 6: Async Lifecycle — omitted (Gemini generateContent is synchronous)

    // Surface 7: Cost Estimator (pre-flight UI estimate — real cost is computed in
    // responseTransformer from the model + size that actually ran; see priceFor above)
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const modelId = resolveRequestedModel(req);
        const sizeTier = resolveImageSizeTier(req);
        const cost = priceFor(modelId, sizeTier);
        return {
            min: cost,
            max: cost,
            unit: `per image (${displayNameFor(modelId)}, ${sizeTier})`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapGeminiError,
};
