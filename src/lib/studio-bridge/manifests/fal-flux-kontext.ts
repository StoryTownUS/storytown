/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-flux-kontext (instruct edit)

   Provider: fal.ai · FLUX.1 Kontext [pro]
   Capability: image-edit (text + reference-image instruct edit; preserves
               character/style across edits)
   Auth: API key (FAL_KEY)  — BYOK, house law 1 (reuses the fal key)

   Endpoint verified against fal's official model page (2026-09-29):
     POST https://fal.run/fal-ai/flux-pro/kontext   (Endpoint ID: fal-ai/flux-pro/kontext)
     https://fal.ai/models/fal-ai/flux-pro/kontext/api
   Input:  { prompt, image_url }  — prompt is the edit instruction; image_url is the
           reference frame to transform. Character/style preserved by the model.
   Output: { images: [{ url, width, height, content_type }] }
   Cost:   $0.04 / image (fal.ai/models/fal-ai/flux-pro/kontext, 2026-09-29).

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-birefnet/fal-esrgan.
   wireVerified: TRUE — live-verified 2026-10-12 by headdev, real fal generation
   (1456×720, made it sunny per instruction; model quality note — dropped a kept sign,
   not a wire defect — the owner's key via executeManifest).

   NODE-SAFE: no Node-only imports (no sharp/fs/child_process/process.env).
   ═══════════════════════════════════════════════════════════════ */

import { pictureApiFields, type PictureValues } from '@/lib/picture-settings';
import type {
    ProviderManifest,
    GenerationRequest,
    ImageGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';
import { validateFalKey } from '../fal-key-check';

// ─── Key Validation (same lightweight fal auth-check as the other fal manifests) ───
// ─── Error Mapping (fal) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    if (b.includes('content') && (b.includes('filter') || b.includes('policy') || b.includes('safety'))) return { category: 'content_filtered', userMessage: 'fal.ai content filter triggered. Revise the prompt.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai FLUX.1 Kontext error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falFluxKontextManifest: ProviderManifest = {
    id: 'fal-flux-kontext',
    name: 'FLUX.1 Kontext [pro]',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/flux-pro/kontext'],
    description: 'Instruct-edit an image from a text prompt + reference frame, preserving character and style (FLUX.1 Kontext [pro]) via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['instruct-edit'],
    priority: 2, // behind nano-banana (priority 1) for instruct-edit

    resolutions: ['1080p'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true, // live-verified 2026-10-12 by headdev, real fal generation
    aggregator: true,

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
            id: 'flux-pro-kontext',
            name: 'FLUX.1 Kontext [pro]',
            sourceUrl: 'https://docs.bfl.ml/api-reference/models/edit-or-create-an-image-with-flux1-kontext-[pro',
            checkedAt: '2026-11-24',
            technicalName: 'flux-pro/kontext · via fal.ai',
            costPerUnit: 0.04,
            unit: 'per-image',
            supportedFeatures: ['instruct-edit', 'reference-image', 'character-preserve', 'style-preserve'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/flux-pro/kontext { prompt, image_url }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const imageUrl = imgReq.image || imgReq.imageUrl || '';
        const po = (req.providerOptions ?? {}) as PictureValues;
        // Prompt strength + Prompt rewrite — built from the shared spec (lib/picture-settings), always
        // sent explicitly, keyed by the spec's `sendAs`. Same 2 API fields, same values as before.
        const settings = pictureApiFields('fal-flux-kontext', po);
        if (!settings) throw new Error('fal-flux-kontext has no picture-settings spec — refusing to send hidden maker defaults.');
        return {
            url: 'https://fal.run/fal-ai/flux-pro/kontext',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                prompt: req.prompt,
                image_url: imageUrl,
                output_format: 'png',
                ...settings,
            },
        };
    },

    // Response: { images: [{ url }] } (fallback image.url)
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { images?: Array<{ url?: string }>; image?: { url?: string } };
        const url = data?.images?.[0]?.url || data?.image?.url || '';
        if (!url) throw new Error('fal.ai FLUX.1 Kontext returned no image URL');
        return {
            provider: 'fal-flux-kontext',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.04,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    costEstimator: (): CostEstimate => ({ min: 0.04, max: 0.04, unit: 'per image' }),

    errorMapper: mapFalError,
};
