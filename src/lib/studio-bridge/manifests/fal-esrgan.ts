/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-esrgan (image upscale)

   Provider: fal.ai · Real-ESRGAN
   Capability: upscale (image up-res, 2× / 4×)
   Auth: API key (FAL_KEY)

   Mirrors the existing esrgan-fal provider in post-processing-router.ts so the
   Upscale tool can route through Studio Bridge (HANDOFF_STUDIO_BRIDGE_WIRING Step 4)
   and work with whatever upscaler key the user has. scale + face are passed via
   req.providerOptions.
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

// ─── Key Validation (same lightweight fal auth-check as fal-nano-banana) ───
// ─── Error Mapping (fal) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai upscale error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falEsrganManifest: ProviderManifest = {
    id: 'fal-esrgan',
    name: 'Real-ESRGAN',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/esrgan'],
    description: 'Real-ESRGAN image upscaling (2× / 4×) via fal.ai, with optional face enhancement.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['upscale'],
    priority: 1, // primary upscaler when a fal key is present

    resolutions: ['1080p', '4k'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true,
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
            id: 'esrgan',
            name: 'Real-ESRGAN',
            sourceUrl: 'https://github.com/xinntao/Real-ESRGAN',
            checkedAt: '2026-11-24',
            costPerUnit: 0.005,
            unit: 'per-image',
            supportedFeatures: ['upscale-2x', 'upscale-4x', 'face-enhance'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
            // GRID-OUT (2026-11-07): `output_format` enum, verbatim from fal's llms.txt.
            // Output follows the source image's size scaled by `scale` (no own pixel-size enum).
            outputOptions: {
                manifestId: 'fal-esrgan',
                modelId: 'esrgan',
                formats: ['PNG (.png)', 'JPEG (.jpeg)'],
                sourceUrl: 'https://fal.ai/models/fal-ai/esrgan/llms.txt',
                checkedAt: '2026-11-07',
            },
        },
    ],

    // Request: fal-ai/esrgan { image_url, scale, model, face, output_format }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { scale?: number; face?: boolean; outputFormat?: string };
        const scale: 2 | 4 = opts.scale === 4 ? 4 : 2;
        const face = opts.face === true;
        const model = face
            ? 'RealESRGAN_x4plus'
            : scale === 4 ? 'RealESRGAN_x4plus' : 'RealESRGAN_x2plus';
        const imageUrl = imgReq.image || imgReq.imageUrl || '';
        // Output pick (TOOLS-B8/t_acc6dcdc): the card writes the maker's OWN format word
        // ('PNG (.png)' | 'JPEG (.jpeg)') into providerOptions.outputFormat; map it to the
        // wire enum ('png'/'jpeg'). Anything else (stale pick, none) OMITS the field so the
        // maker's own default (png) runs — never a silently wrong hardcoded value.
        const output_format = opts.outputFormat === 'PNG (.png)' ? 'png' : opts.outputFormat === 'JPEG (.jpeg)' ? 'jpeg' : undefined;
        return {
            url: 'https://fal.run/fal-ai/esrgan',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: { image_url: imageUrl, scale, model, face, ...(output_format ? { output_format } : {}) },
        };
    },

    // Response: { image: { url, width, height } } (fallback output.url)
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { image?: { url?: string }; output?: { url?: string } };
        const url = data?.image?.url || data?.output?.url || '';
        if (!url) throw new Error('fal.ai Real-ESRGAN returned no image URL');
        return {
            provider: 'fal-esrgan',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.005,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    costEstimator: (): CostEstimate => ({ min: 0.005, max: 0.005, unit: 'per image' }),

    errorMapper: mapFalError,
};
