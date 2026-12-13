/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-topaz-upscale (pro generative upscale)

   Provider: fal.ai · Topaz Generative Upscale (Wonder 3.5)
   Capability: upscale (pro delivery-grade upscaler that reconstructs/invents detail)
   Auth: API key (FAL_KEY)  — BYOK, house law 1 (reuses the fal key)

   Endpoint (from the t_afc42f79 catalog report, 2026-09-29; schema
   re-verified against the maker's llms.txt page 2026-10-22):
     POST https://fal.run/topaz/upscale/image/generative
       (Endpoint ID: topaz/upscale/image/generative)
     https://fal.ai/models/topaz/upscale/image/generative
   Input:  { image_url, model?, upscale_factor?, crop_to_fill?,
             output_format?, subject_detection?, face_enhancement?,
             face_enhancement_creativity?, face_enhancement_strength?,
             enhancement_strength?, creativity? (Redefine),
             texture? (Redefine), prompt? (Redefine, ≤1024 chars),
             autoprompt? (Redefine), sharpen? (Redefine),
             denoise? (Redefine), detail? (Recovery V2),
             enable_safety_checker? }
   Output: { image: { url, width, height, content_type } }
   Cost:   base $0.08 / started job, up to $0.48 with the Wonder model
           (per the t_afc42f79 report, 2026-09-29). Reported as a min/max band.

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-esrgan.
   wireVerified: TRUE — live-verified 2026-10-12 by headdev, real fal generation
   (6144×3072, correct 2×, the owner's key via executeManifest).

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
    return { category: 'unknown', userMessage: `fal.ai Topaz Upscale error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falTopazUpscaleManifest: ProviderManifest = {
    id: 'fal-topaz-upscale',
    name: 'Topaz Generative Upscale',
    organization: 'fal.ai',
    falEndpoints: ['topaz/upscale/image/generative'],
    description: 'Pro delivery-grade generative upscaler that reconstructs and invents detail (Topaz Generative / Wonder) via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['upscale'],
    priority: 4, // premium upscaler alongside ESRGAN / Recraft / Clarity — owner picks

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
            id: 'topaz-generative-upscale',
            name: 'Topaz Generative Upscale',
            sourceUrl: 'https://developer.topazlabs.com/image-models/upscaling-and-enhancement/generative.md',
            checkedAt: '2026-11-24',
            technicalName: 'topaz/upscale/image/generative · via fal.ai',
            costPerUnit: 0.08, // base per started job; Wonder tier scales up (see costEstimator)
            unit: 'per-image',
            supportedFeatures: ['generative-upscale', 'detail-reconstruction', 'delivery-grade'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
            // GRID-OUT (2026-11-07): `output_format` enum + the `model` enum (10 real named
            // Topaz tiers, priced differently — Wonder 3/3.5 at $0.08/8MP vs the other 8 tiers
            // at $0.08/4MP, see costEstimator), verbatim from fal's llms.txt. No own pixel-size
            // enum — output is the input scaled by `upscale_factor`.
            outputOptions: {
                manifestId: 'fal-topaz-upscale',
                modelId: 'topaz-generative-upscale',
                formats: ['JPEG (.jpeg)', 'PNG (.png)'],
                tiers: ['Wonder 4', 'Wonder 3.5', 'Wonder 3', 'Wonder 2', 'Wonder', 'Recover 3', 'Standard MAX', 'Redefine', 'Recovery V2', 'Recovery'],
                sourceUrl: 'https://fal.ai/models/topaz/upscale/image/generative/llms.txt',
                checkedAt: '2026-11-07',
            },
        },
    ],

    // Request: topaz/upscale/image/generative { image_url, model, upscale_factor,
    //          output_format, creativity, prompt, autoprompt }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { upscaleFactor?: number; outputFormat?: string } & PictureValues;
        // Clamp the factor into the endpoint's 1–4 range; default 2×.
        const rawFactor = typeof opts.upscaleFactor === 'number' ? opts.upscaleFactor : 2;
        const upscaleFactor = Math.min(4, Math.max(1, rawFactor));
        // Model choice + Creativity + Prompt + Autoprompt — built from the shared spec
        // (lib/picture-settings), always sent explicitly, keyed by the spec's `sendAs`.
        // (The Output card's Tier pick lands in providerOptions.model, which the spec's
        // `model` field already reads by the same key — no separate wiring needed.)
        const settings = pictureApiFields('fal-topaz-upscale', opts);
        if (!settings) throw new Error('fal-topaz-upscale has no picture-settings spec — refusing to send hidden maker defaults.');
        // Output pick (TOOLS-B8/t_acc6dcdc): the card writes the maker's OWN format word
        // ('JPEG (.jpeg)' | 'PNG (.png)') into providerOptions.outputFormat; map it to the
        // wire enum ('jpeg'/'png') and send it ONLY when it is one of those two words —
        // anything else (stale pick, none) keeps today's default ('png').
        const outputFormat = opts.outputFormat === 'JPEG (.jpeg)' ? 'jpeg' : opts.outputFormat === 'PNG (.png)' ? 'png' : 'png';
        return {
            url: 'https://fal.run/topaz/upscale/image/generative',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                image_url: imgReq.image || imgReq.imageUrl || '',
                upscale_factor: upscaleFactor,
                output_format: outputFormat,
                ...settings,
                // An instruction the caller typed wins over the spec's prompt setting —
                // nothing the person wrote is silently dropped.
                ...(req.prompt && req.prompt.trim() ? { prompt: req.prompt.trim() } : {}),
            },
        };
    },

    // Response: { image: { url } } (fallback images[0].url)
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { image?: { url?: string }; images?: Array<{ url?: string }> };
        const url = data?.image?.url || data?.images?.[0]?.url || '';
        if (!url) throw new Error('fal.ai Topaz Generative Upscale returned no image URL');
        return {
            provider: 'fal-topaz-upscale',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            // Honest base cost; the Wonder tier can raise it (band reported by costEstimator).
            cost: 0.08,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    // Base $0.08/job → up to $0.48 with the Wonder model (t_afc42f79 report, 2026-09-29).
    costEstimator: (): CostEstimate => ({ min: 0.08, max: 0.48, unit: 'per image (base → Wonder)' }),

    errorMapper: mapFalError,
};
