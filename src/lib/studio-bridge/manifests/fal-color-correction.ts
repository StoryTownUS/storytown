/* ═══════════════════════════════════════════════════════════════
   fal-color-correction.ts — fal Post-Processing "Color Correction" (PICTURES ONLY)
   (Studio Bridge manifest, TOOLS-C3, 2026-11-07, status: NOT TESTED).

   Provider: fal.ai · post-processing
   Capability: 'color-correction' (job 'grade') — PICTURES ONLY. Adjusts
               temperature/brightness/contrast/saturation/gamma on a single
               image. Video is NOT offered by this door — the grid shows it
               greyed "pictures only" under the video column for the 'grade'
               job (see TOOLS-GRID.md).
   Auth: API key (FAL_KEY) — BYOK, house law 1 (reuses the fal key)

   Endpoint (fal's own llms.txt, checked 2026-11-07):
     https://fal.ai/models/fal-ai/post-processing/color-correction/llms.txt
     - fal-run id: `fal-ai/post-processing/color-correction` (category image-to-image)
   Input:  image_url (required) · temperature? (-100..100, default 0) ·
           brightness? (-100..100, default 0) · contrast? (-100..100,
           default 0) · saturation? (-100..100, default 0) · gamma?
           (0.2..2.2, default 1).
   Output: { images: [{ url }] }

   PRICING (fal model page, checked 2026-11-07): $0.001 per image — flat.

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-bria-rmbg.ts.
   wireVerified: FALSE — status 'not tested' per owner card; no paid run made.

   NODE-SAFE: no Node-only imports (no sharp/fs/child_process/process.env).
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    ImageGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
} from '../types';
import { validateFalKey } from '../fal-key-check';

const ENDPOINT = 'fal-ai/post-processing/color-correction';

/** $0.001 / image, flat (fal model page, checked 2026-11-07). */
const USD_PER_IMAGE = 0.001;

function clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
}

function mapColorCorrectionError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai Color Correction error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

export const falColorCorrectionManifest: ProviderManifest = {
    id: 'fal-color-correction',
    name: 'fal Post-Processing Color Correction',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/post-processing/color-correction'],
    description: 'Adjusts temperature/brightness/contrast/saturation/gamma on a picture (fal post-processing) — PICTURES ONLY. $0.001/image. NOT TESTED.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['color-correction'],
    priority: 1,

    resolutions: [],
    wireVerified: false, // status 'not tested' (TOOLS-C3, owner card) — Axon proves it with a real run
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
            id: 'fal-post-processing-color-correction',
            name: 'Color Correction',
            sourceUrl: 'https://fal.ai/models/fal-ai/post-processing/color-correction/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/post-processing/color-correction (via fal.ai)',
            costPerUnit: USD_PER_IMAGE,
            unit: 'per-image',
            supportedFeatures: ['color-correction', 'temperature', 'brightness', 'contrast', 'saturation', 'gamma'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/post-processing/color-correction { image_url, temperature?, brightness?, contrast?, saturation?, gamma? }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const imageUrl = imgReq.image || imgReq.imageUrl || '';
        if (!imageUrl) throw new Error('fal Color Correction needs a picture to grade (no source image was sent).');
        const opts = (req.providerOptions ?? {}) as {
            temperature?: number;
            brightness?: number;
            contrast?: number;
            saturation?: number;
            gamma?: number;
        };
        return {
            url: `https://fal.run/${ENDPOINT}`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                image_url: imageUrl,
                ...(opts.temperature !== undefined ? { temperature: clamp(opts.temperature, -100, 100) } : {}),
                ...(opts.brightness !== undefined ? { brightness: clamp(opts.brightness, -100, 100) } : {}),
                ...(opts.contrast !== undefined ? { contrast: clamp(opts.contrast, -100, 100) } : {}),
                ...(opts.saturation !== undefined ? { saturation: clamp(opts.saturation, -100, 100) } : {}),
                ...(opts.gamma !== undefined ? { gamma: clamp(opts.gamma, 0.2, 2.2) } : {}),
            },
        };
    },

    // Response: { images: [{ url }] }
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { images?: Array<{ url?: string }>; image?: { url?: string } };
        const url = data?.images?.[0]?.url || data?.image?.url || '';
        if (!url) throw new Error('fal Color Correction returned no image URL.');
        return {
            provider: 'fal-color-correction',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: USD_PER_IMAGE,
            metadata: { model: 'fal-post-processing-color-correction', responseMode: 'sync' },
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    costEstimator: (): CostEstimate => ({ min: USD_PER_IMAGE, max: USD_PER_IMAGE, unit: 'per image' }),

    errorMapper: mapColorCorrectionError,
};

export default falColorCorrectionManifest;
