/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-bria-rmbg (remove background, commercial-safe)

   Provider: fal.ai · Bria RMBG 2.0
   Capability: remove-background (commercial-licensed subject cut-out → transparent PNG)
   Auth: API key (FAL_KEY)  — BYOK, house law 1 (reuses the fal key)

   Endpoint verified against fal's official model page (2026-09-29):
     POST https://fal.run/fal-ai/bria/background/remove
       (Endpoint ID: fal-ai/bria/background/remove)
     https://fal.ai/models/fal-ai/bria/background/remove/api
   Input:  { image_url }  — Bria is trained exclusively on licensed data (safe for
           commercial use). Complements BiRefNet (higher edge fidelity, lower cost).
   Output: { image: { url, width, height, content_type } }
   Cost:   $0.018 / image (fal.ai/models/fal-ai/bria/background/remove, 2026-09-29).

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-birefnet.
   wireVerified: TRUE — live-verified 2026-10-12 by headdev, real fal generation
   (3072×1536 PNG w/ alpha, clean cutout, the owner's key via executeManifest).

   NODE-SAFE: no Node-only imports (no sharp/fs/child_process/process.env).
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

// ─── Key Validation (same lightweight fal auth-check as the other fal manifests) ───
// ─── Error Mapping (fal) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai Bria RMBG error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falBriaRmbgManifest: ProviderManifest = {
    id: 'fal-bria-rmbg',
    name: 'Bria RMBG 2.0',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/bria/background/remove'],
    description: 'Commercial-safe background removal / subject cut-out to transparent PNG (Bria RMBG 2.0, licensed-data trained) via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['remove-background'],
    priority: 2, // alternative to BiRefNet — owner picks (commercial licensing vs edge fidelity)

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
            id: 'bria-rmbg-2.0',
            name: 'Bria RMBG 2.0',
            sourceUrl: 'https://docs.bria.ai/image-editing/editing/background-remove.md',
            checkedAt: '2026-11-24',
            technicalName: 'bria/background/remove · via fal.ai',
            costPerUnit: 0.018,
            unit: 'per-image',
            supportedFeatures: ['remove-background', 'transparent-png', 'commercial-safe'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/bria/background/remove { image_url }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        return {
            url: 'https://fal.run/fal-ai/bria/background/remove',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                image_url: imgReq.image || imgReq.imageUrl || '',
            },
        };
    },

    // Response: { image: { url } } (fallback images[0].url)
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { image?: { url?: string }; images?: Array<{ url?: string }> };
        const url = data?.image?.url || data?.images?.[0]?.url || '';
        if (!url) throw new Error('fal.ai Bria RMBG 2.0 returned no image URL');
        return {
            provider: 'fal-bria-rmbg',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.018,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    costEstimator: (): CostEstimate => ({ min: 0.018, max: 0.018, unit: 'per image' }),

    errorMapper: mapFalError,
};
