/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-birefnet (remove background)

   Provider: fal.ai · BiRefNet (v2)
   Capability: remove-background (subject cut-out → transparent PNG)
   Auth: API key (FAL_KEY)  — BYOK, house law 1 (reuses the fal key)

   Endpoint verified against fal's official docs:
     POST https://fal.run/fal-ai/birefnet/v2  (Endpoint ID: fal-ai/birefnet/v2)
     https://fal.ai/models/fal-ai/birefnet/v2/api
     https://fal.ai/docs/model-api-reference/image-generation-api/birefnet
   Input:  { image_url, model?, operating_resolution?, output_format?, refine_foreground?, sync_mode? }
   Output: { image: { url, width, height, content_type }, mask_image?: {...} }

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-esrgan.
   wireVerified: TRUE — live-verified 2026-10-12 by headdev, real fal generation
   (3072×1536 PNG w/ alpha, clean cutout, the owner's key via executeManifest).

   NODE-SAFE: registry.ts is imported by client components (SettingsPanel), so this
   manifest imports nothing Node-only (no sharp/fs/child_process). Any Node-only work
   stays in the API route.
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

// ─── Key Validation (same lightweight fal auth-check as fal-esrgan) ───
// ─── Error Mapping (fal) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai BiRefNet error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falBirefnetManifest: ProviderManifest = {
    id: 'fal-birefnet',
    name: 'BiRefNet (Remove BG)',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/birefnet/v2'],
    description: 'Background removal / subject cut-out to transparent PNG (BiRefNet v2) via fal.ai — high edge fidelity on hair, glass and fine structure.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['remove-background'],
    priority: 1, // primary background remover when a fal key is present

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
            id: 'birefnet-v2',
            name: 'BiRefNet',
            sourceUrl: 'https://github.com/ZhengPeng7/BiRefNet',
            checkedAt: '2026-11-24',
            costPerUnit: 0.002,
            unit: 'per-image',
            supportedFeatures: ['remove-background', 'transparent-png', 'mask-output'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/birefnet/v2 { image_url, model, operating_resolution, output_format, refine_foreground }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            model?: string;
            operatingResolution?: '1024x1024' | '2048x2048';
            outputFormat?: 'png' | 'webp';
            outputMask?: boolean;
        };
        const imageUrl = imgReq.image || imgReq.imageUrl || '';
        return {
            url: 'https://fal.run/fal-ai/birefnet/v2',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                image_url: imageUrl,
                model: opts.model ?? 'General Use (Light)',
                operating_resolution: opts.operatingResolution ?? '1024x1024',
                output_format: opts.outputFormat ?? 'png', // PNG keeps transparency
                refine_foreground: true,
                output_mask: opts.outputMask === true,
            },
        };
    },

    // Response: { image: { url, width, height }, mask_image?: {...} }
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { image?: { url?: string }; output?: { url?: string } };
        const url = data?.image?.url || data?.output?.url || '';
        if (!url) throw new Error('fal.ai BiRefNet returned no image URL');
        return {
            provider: 'fal-birefnet',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.002,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    costEstimator: (): CostEstimate => ({ min: 0.002, max: 0.002, unit: 'per image' }),

    errorMapper: mapFalError,
};
