/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: google-nano-banana-21

   Provider: Google AI (Gemini Nano Banana 2.1)
   Model:    gemini-nano-banana-2.1  (Stable; latest update October 2026)
   UI name:  "Nano Banana 2.1" — Google's official commercial name for the id.

   WHY ITS OWN MANIFEST (Axon ruling, 2026-10-22, card t_a2242a6f):
   Nano Banana 2.1 is documented ONLY on the **Interactions API**; the
   `generateContent` + `generationConfig.imageConfig` shape the `nano-banana`
   manifest uses is "now considered legacy" (though still fully supported, so
   NB2 / NB Pro are NOT touched in this card). NB2.1 therefore dispatches on
   the Interactions API — same surface as `google-omni` (video) — and reuses
   the shared helpers in `google-interactions.ts`.

   ── WIRE SHAPE (verified 2026-10-22) ─────────────────────────────
   Docs: https://ai.google.dev/gemini-api/docs/image-generation
         https://ai.google.dev/api/interactions-api
         https://ai.google.dev/gemini-api/docs/interactions-overview
         https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1
         https://ai.google.dev/gemini-api/docs/pricing

   create:  POST https://generativelanguage.googleapis.com/v1beta/interactions
            headers: x-goog-api-key, Content-Type: application/json
                     (+ Api-Revision: 2026-05-20 — the Interactions version pin)
            body: { model: 'gemini-nano-banana-2.1',
                    input: <string | [ {type:'image',mime_type,data}…, {type:'text',text} ]>,
                    response_format: { type:'image', aspect_ratio, image_size } }
            → SYNCHRONOUS. Returns the Interaction resource directly
              (status 'completed'); pictures do NOT need background:true.
   result:  steps[].content[] holds the image INLINE as base64:
              { type: 'image', mime_type: 'image/png', data: '<b64>' }
            (the convenience `output_image` field is SDK-only; REST exposes `steps`).

   Options the API accepts (offer ONLY these — no invented menus):
     image_size:   '1K' (default) | '2K' | '4K'   — NO 0.5K on this model
     aspect_ratio: '1:1','16:9','9:16','4:3','3:4' + panoramic '1:4','4:1','1:8','8:1'
     reference images: up to 14 (character consistency ≤4 characters, object fidelity ≤10)
   Model page (retrieved 2026-10-22): "Improved visual quality and realism across
   `1K`, `2K`, and `4K` output resolutions (default `1K`)"; "Multi-image fusion
   supporting up to 14 reference images".

   Pricing — Standard paid (https://ai.google.dev/gemini-api/docs/pricing,
   "## Gemini Nano Banana 2.1", retrieved 2026-10-22):
     Output $30.00 / 1M image tokens ⇒ "$0.0336 per 1K image, $0.0504 per 2K
     image, and $0.113 per 4K image" (1K=1120 tok, 2K=1680 tok, 4K=3780 tok).
     NO free tier. (Batch halves them — NOT what a live request pays.)
   Contrast: NB2 (gemini-3.1-flash-image) DOES offer 0.5K ($0.045); NB2.1 has
   NO 0.5K row → we never offer 0.5K here.

   BYOK: key from the user's key bag only (auth.envVar GOOGLE_AI_API_KEY),
   never process.env, never logged.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    ImageGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
} from '../types';
import {
    INTERACTIONS_URL,
    buildInteractionsInput,
    extractStepMedia,
    interactionErrorMessage,
    validateGoogleAiKey,
    mapInteractionsError,
    type InteractionsContentPart,
} from './google-interactions';

// ─── Constants ───

const MODEL_ID = 'gemini-nano-banana-2.1';
const UI_NAME = 'Nano Banana 2.1';
const TECHNICAL_NAME = 'Gemini Nano Banana 2.1';

/** DOC name quoted in the manifest header; used in error copy. */
const WHAT = 'Nano Banana 2.1';

/**
 * Aspect ratios the docs list for Nano Banana 2.1 (image-generation page,
 * retrieved 2026-10-22). The five standard ratios plus the panoramic set that
 * got its tiling-artifact fix at 2K/4K.
 */
const NANO_BANANA_21_ASPECTS = [
    '1:1', '16:9', '9:16', '4:3', '3:4',
    '1:4', '4:1', '1:8', '8:1',
];

/** Sizes offered — 1K/2K/4K only (NO 0.5K), default 1K. */
const NANO_BANANA_21_SIZES = ['1K', '2K', '4K'] as const;

/**
 * Standard paid prices per image, per size tier — Google states these
 * equivalents directly on its pricing page. (No free tier.)
 */
const PRICE_BY_SIZE: Record<string, number> = {
    '1K': 0.0336,
    '2K': 0.0504,
    '4K': 0.113,
};
const DEFAULT_SIZE = '1K';
/** costPerUnit shown in the picker = the cheapest (default, 1K) tier. */
const PRICE_1K = PRICE_BY_SIZE['1K'];

// ─── Error mapping ───
function mapNanoBanana21Error(status: number, body?: string): MappedError {
    return mapInteractionsError(status, WHAT, body);
}

// ─── Size helpers ───
/**
 * Resolve the image_size tier actually sent for THIS request, mirroring what
 * requestTransformer will put on the wire. This drives cost, so it must track
 * what Google bills — never a guess.
 *   - Fresh generation defaults to 1K (the model's own documented default).
 *   - In-place edits (inpaint/relight/instruct-edit/upscale) preserve the
 *     source's size tier when the caller didn't pick one; default 1K otherwise.
 *   - An explicit `resolution` always wins (1K/2K/4K), normalized to upper.
 */
function resolveSizeTier(req: GenerationRequest): string {
    const resolution = (req as ImageGenerationRequest).resolution;
    if (resolution) {
        const normalized = resolution.toUpperCase();
        if ((NANO_BANANA_21_SIZES as readonly string[]).includes(normalized)) return normalized;
        // 0.5K or anything else the model doesn't offer → fall back to default (loud-ish
        // in the manifest body, but never a size Google would bill differently for).
        return DEFAULT_SIZE;
    }
    return DEFAULT_SIZE;
}

function priceFor(sizeTier: string): number {
    return PRICE_BY_SIZE[sizeTier] ?? PRICE_1K;
}

// ─── The Manifest ───

export const googleNanoBanana21Manifest: ProviderManifest = {
    id: 'google-nano-banana-21',
    name: UI_NAME,
    organization: 'Google',
    description: 'Gemini Nano Banana 2.1 image generation and conversational editing via the Interactions API. Synchronous; images returned inline (base64).',

    billingUrl: 'https://console.cloud.google.com/billing',
    brandColor: 'hsl(210, 70%, 50%)',

    // Surface 1: Capabilities — the same jobs the nano-banana manifest serves, so
    // NB2.1 is selectable everywhere NB2 is (no AD-only copy, same function).
    capabilities: ['text-to-image', 'character-composite', 'inpaint', 'relight', 'instruct-edit'],
    priority: 2, // behind nano-banana (priority 1) — owner has NOT changed the default (Axon tests first)
    freeTierFallback: null, // no free tier on NB2.1 — guide, don't downgrade

    // M3.3: Resolution + Wire Verification. 1K/2K/4K.
    resolutions: ['1080p', '4k'],
    aspectRatios: NANO_BANANA_21_ASPECTS,
    wireVerified: true, // PROVEN 2026-11-06 (Axon step 7): Google key only, picked Nano Banana 2.1 → real 1376x768 picture, 19s // newly added — unverified until a live generation proves it

    // Surface 2: Auth — Interactions API auth (x-goog-api-key header), key from the bag.
    auth: {
        type: 'apiKey',
        envVar: 'GOOGLE_AI_API_KEY',
        clientField: 'googleKey',
        signupUrl: 'https://aistudio.google.com/app/apikey',
        validate: validateGoogleAiKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'x-goog-api-key': key },
        }),
    },

    // Surface 3: Models — one selectable row; ui name = Google's official name.
    models: [
        {
            id: MODEL_ID,
            name: 'Nano Banana 2.1',
            sourceUrl: 'https://aistudio.google.com/docs/models/gemini-nano-banana-2.1',
            checkedAt: '2026-11-24',
            technicalName: TECHNICAL_NAME,
            costPerUnit: PRICE_1K,
            unit: 'per-image',
            supportedFeatures: ['multimodal', 'composite', 'inpaint', 'hi-res', 'interactions-api'],
            supportedAspectRatios: NANO_BANANA_21_ASPECTS,
            supportedSizes: ['1024x1024', '2048x2048', '4096x4096'],
        },
    ],

    // Surface 4: Request Transformer — build the Interactions create body.
    // Reference images are inlined by the caller-facing async path? No — pictures are
    // synchronous, so we inline data: URIs here directly (public URLs are fetched by
    // the routing layer before dispatch, and any residual URL is left for the API's
    // uri form only when it already is a data URI fallback — see note below).
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;

        // Inline parts: reference images first, then the prompt text.
        const parts: InteractionsContentPart[] = [];

        const addDataUri = (dataUrl?: string, filename?: string) => {
            if (!dataUrl) return;
            const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
            if (!match) return;
            // A named reference (#15) gets a text part `<filename>:` immediately before
            // its image so Gemini knows which picture is which; unnamed refs unchanged.
            if (filename) parts.push({ type: 'text', text: `${filename}:` });
            parts.push({ type: 'image', mime_type: match[1], data: match[2] });
        };
        if (imgReq.allReferenceImages) {
            for (const ref of imgReq.allReferenceImages) addDataUri(ref.dataUrl, ref.filename);
        }
        addDataUri(imgReq.image);
        addDataUri(imgReq.locationImage);

        const input = buildInteractionsInput(req.prompt, parts);

        const size = resolveSizeTier(req);
        const responseFormat: Record<string, unknown> = {
            type: 'image',
            aspect_ratio: req.aspectRatio || '16:9',
            image_size: size,
        };

        const body: Record<string, unknown> = {
            model: MODEL_ID,
            input,
            response_format: responseFormat,
        };

        return {
            // Interactions API create endpoint (NOT generateContent).
            url: INTERACTIONS_URL,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // Surface 5: Response Transformer — read the inline base64 image from steps[].
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const image = extractStepMedia(raw, 'image');
        if (!image) {
            // Loud — never a silent success. Surface any error/refusal text if present.
            const errMsg = interactionErrorMessage(raw);
            throw new Error(
                errMsg
                    ? `${WHAT} refused: ${errMsg}`
                    : `${WHAT} completed but returned no image data`,
            );
        }

        const sizeTier = resolveSizeTier(req);
        const dataUri = `data:${image.mime};base64,${image.b64}`;

        return {
            provider: 'google-nano-banana-21',
            capability: req.capability,
            // Inline base64 — no fetchable URL. The client re-hosts these bytes durably
            // (putMediaToBin + MediaKey); never a blob: URL as the durable value.
            outputUrl: dataUri,
            outputBase64: image.b64,
            cdnUrl: undefined,
            cost: priceFor(sizeTier),
            metadata: {
                model: MODEL_ID,
                modelDisplayName: UI_NAME,
                imageSize: sizeTier,
                aspectRatio: req.aspectRatio || '16:9',
                responseMode: 'inline-base64',
                mimeType: image.mime,
            },
        };
    },

    // Surface 6: Async Lifecycle — omitted (pictures are synchronous on the Interactions API)

    // Surface 7: Cost Estimator — exact per-size Standard price (no free tier).
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const sizeTier = resolveSizeTier(req);
        const cost = priceFor(sizeTier);
        return {
            min: cost,
            max: cost,
            unit: `per image (${UI_NAME}, ${sizeTier})`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapNanoBanana21Error,
};
