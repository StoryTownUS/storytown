/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-flux-fill (mask-based inpaint + outpaint)

   Provider: fal.ai · FLUX.1 [pro] Fill
   Capabilities: outpaint (Expand / canvas extend) + inpaint (mask-based edit)
   Auth: API key (FAL_KEY)  — BYOK, house law 1 (reuses the fal key)

   Endpoint verified against fal's official docs:
     POST https://fal.run/fal-ai/flux-pro/v1/fill   (Endpoint ID: fal-ai/flux-pro/v1/fill)
     https://fal.ai/models/fal-ai/flux-pro/v1/fill/api
     https://fal.ai/docs/model-api-reference/image-generation-api/flux-pro-v1
   "FLUX.1 Fill [pro] — next generation inpainting/outpainting model."
   Input:  { prompt, image_url (required), mask_url (required, matching dims),
             num_images?, output_format?, safety_tolerance?, enhance_prompt? }
     mask convention: WHITE = fill/edit region, BLACK = preserve.
   Output: { images: [ { url, width, height, content_type } ], ... }

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-esrgan.
   wireVerified: TRUE — live-verified 2026-10-12 by headdev, real fal generation
   (1440×704, dog painted only in the white mask area, the owner's key via executeManifest).

   NODE-SAFE: no sharp/fs/child_process import (registry.ts is imported by the client
   bundle via SettingsPanel). Any Node-only work stays in the API route.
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
import { validateFalKey } from '../fal-key-check';
import { pictureApiFields, type PictureValues } from '@/lib/picture-settings';

// ─── Key Validation (same lightweight fal auth-check as fal-esrgan) ───
// ─── Error Mapping (fal) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    if (status === 422 || b.includes('mask') || b.includes('dimension')) return { category: 'invalid_request', userMessage: 'fal.ai FLUX Fill rejected the request — mask must be a valid image matching the source dimensions.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai FLUX Fill error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falFluxFillManifest: ProviderManifest = {
    id: 'fal-flux-fill',
    name: 'FLUX.1 Fill (Expand / Inpaint)',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/flux-pro/v1/fill'],
    description: 'Mask-based inpainting & outpainting (FLUX.1 [pro] Fill) via fal.ai — surgical edits and canvas extend, preserving everything outside the mask.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // FLUX Fill is fal's dedicated inpaint/outpaint endpoint — advertise BOTH.
    // priority 1 for 'outpaint' (primary Expand provider — no tie there).
    // priority 2 for 'inpaint': nano-banana (priority 1) ties with this at 'inpaint'
    // and flux-fill throws loudly without a mask (see requestTransformer below), so
    // nano-banana must win the deterministic default; this stays the explicit
    // mask-driven pick when the UI gives the user a mask brush (t_93b112b4).
    capabilities: ['outpaint', 'inpaint'],
    priority: 2,

    resolutions: ['1080p', '4k'],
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
            id: 'flux-pro-v1-fill',
            name: 'FLUX.1 Fill [pro]',
            sourceUrl: 'https://docs.bfl.ai/flux_1_fill',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/flux-pro/v1/fill',
            costPerUnit: 0.05, // $0.05 per megapixel (rounded up)
            unit: 'per-image',
            // 'mask' = editor's mask BRUSH may light up for this model (mask-capable).
            supportedFeatures: ['inpaint', 'outpaint', 'mask', 'png-output'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
            // BRIDGE hole #43: FLUX.1 [pro] Fill (BFL's Fill model, mirrored 1:1 by fal) caps each
            // side at 1440px (BFL Fill API: width/height 256–1440, step 32) — an oversized canvas
            // (e.g. our Expand frame for a wide source) is silently downscaled before it generates,
            // so the answer comes back SMALLER than the original. Declared so expandPicture refuses
            // loudly instead of paying for a shrink. TODO(headdev): re-verify against a live fal call.
            maxDimension: 1440,
        },
    ],

    // Request: fal-ai/flux-pro/v1/fill { prompt, image_url, mask_url, output_format }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            outputFormat?: 'png' | 'jpeg';
            safetyTolerance?: number;
            numImages?: number;
        };
        const imageUrl = imgReq.imageUrl || imgReq.image || '';
        const maskUrl = imgReq.maskUrl || imgReq.mask || '';
        // Prompt rewrite — built from the shared spec (lib/picture-settings), always
        // sent explicitly, keyed by the spec's `sendAs`. The maker's other knobs
        // (num_images / output_format / safety_tolerance / seed / sync_mode) are not
        // feed-or-prompt-adherence settings; see the spec file for where each landed.
        const settings = pictureApiFields('fal-flux-fill', (req.providerOptions ?? {}) as PictureValues);
        if (!settings) throw new Error('fal-flux-fill has no picture-settings spec — refusing to send hidden maker defaults.');
        if (!maskUrl) {
            // Loud error — FLUX Fill is mask-driven; a missing mask is a caller bug, not silent.
            throw new Error('fal-flux-fill requires a mask (req.mask / req.maskUrl) — WHITE = fill region, BLACK = preserve.');
        }
        return {
            url: 'https://fal.run/fal-ai/flux-pro/v1/fill',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                prompt: req.prompt || '',
                image_url: imageUrl,
                mask_url: maskUrl,
                num_images: opts.numImages ?? 1,
                output_format: opts.outputFormat ?? 'png',
                safety_tolerance: opts.safetyTolerance ?? 2,
                // Prompt rewrite (the spec's only field) — always sent explicitly.
                ...settings,
            },
        };
    },

    // Response: { images: [ { url } ] } (fallback image.url / output.url)
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as {
            images?: Array<{ url?: string }>;
            image?: { url?: string };
            output?: { url?: string };
        };
        const url = data?.images?.[0]?.url || data?.image?.url || data?.output?.url || '';
        if (!url) throw new Error('fal.ai FLUX.1 Fill returned no image URL');
        return {
            provider: 'fal-flux-fill',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.05,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    // Review fix (t_fba68122, 2026-11-07): fal bills OUTPUT megapixels and the fill canvas can
    // be up to 1440×1440 (≈2.07 MP → 3 MP rounded up = $0.15) — a flat 1-MP quote under-quotes a
    // real job. Price from the request's width/height, clamped to the SAME 1440px/side cap the
    // model declares (ModelSpec.maxDimension — the maker silently downsizes past it, so pricing
    // past it would overstate nothing but reading past it without clamping would understate
    // nothing either way; clamp here is the one copy, reused, never duplicated). Math.ceil the
    // MP (fal rounds up), × $0.05. Unknown size → quote the 1440×1440 maximum, never 1 MP.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const maxDim = falFluxFillManifest.models[0].maxDimension ?? 1440;
        const opts = (req.providerOptions ?? {}) as { width?: number; height?: number };
        const rawW = typeof opts.width === 'number' && opts.width > 0 ? opts.width : undefined;
        const rawH = typeof opts.height === 'number' && opts.height > 0 ? opts.height : undefined;
        const known = Boolean(rawW && rawH);
        const w = Math.min(rawW ?? maxDim, maxDim);
        const h = Math.min(rawH ?? maxDim, maxDim);
        const megapixels = Math.ceil((w * h) / 1_000_000);
        const cost = +(megapixels * 0.05).toFixed(4);
        return {
            min: cost,
            max: cost,
            unit: known
                ? `${w}×${h} canvas (clamped to ${maxDim}px/side), ceil(${megapixels} MP) × $0.05`
                : `unknown canvas size — quoted at the ${maxDim}×${maxDim} maximum, ceil(${megapixels} MP) × $0.05`,
        };
    },

    errorMapper: mapFalError,
};
