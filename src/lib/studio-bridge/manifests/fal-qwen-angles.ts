/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-qwen-angles (multi-angle coverage)

   Provider: fal.ai · Qwen-Image-Edit-2511-Multiple-Angles
   Capability: character-angle (one source image → a precise camera angle)
   Auth: API key (FAL_KEY)

   This is the consistency engine for the Coverage tool. Unlike a per-angle
   text edit (which re-invents the subject each call), this model rotates the
   CAMERA around a locked subject via azimuth/elevation/zoom, so identity and
   geometry stay consistent across the set. One angle per call; Coverage loops
   it once per requested view.

   Camera params (from req.providerOptions):
     horizontal_angle  0°=front, 90°=right, 180°=back, 270°=left
     vertical_angle    -30°=low (up), 0°=eye, 30/60=high, 90°=top-down
     zoom              0=wide … 5=medium … 10=close-up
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
    return { category: 'unknown', userMessage: `fal.ai multi-angle error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falQwenAnglesManifest: ProviderManifest = {
    id: 'fal-qwen-angles',
    name: 'Qwen Multi-Angle',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/qwen-image-edit-2511-multiple-angles'],
    description: 'Qwen-Image-Edit-2511 Multiple-Angles — rotate one image across precise camera angles with strict spatial consistency.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['character-angle'],
    priority: 1, // only provider for character-angle today

    resolutions: ['1080p'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    // MUST be true — route() only executes wire-verified manifests; false silently
    // excludes this provider so 'character-angle' falls to nano-banana (the Qwen-never-ran bug).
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
            id: 'qwen-image-edit-2511-multiple-angles',
            name: 'Qwen-Image-Edit-2511-Multiple-Angles-LoRA',
            sourceUrl: 'https://huggingface.co/Qwen/Qwen-Image-Edit-2511',
            checkedAt: '2026-11-24',
            costPerUnit: 0.04,
            unit: 'per-image',
            supportedFeatures: ['camera-angle', 'azimuth', 'elevation', 'zoom'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/qwen-image-edit-2511-multiple-angles
    //   { image_urls:[…], horizontal_angle, vertical_angle, zoom, … }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            horizontal_angle?: number; vertical_angle?: number; zoom?: number;
            width?: number; height?: number;
        };
        const imageUrl = imgReq.image || imgReq.imageUrl || '';
        // Picture settings — built from the shared spec (lib/picture-settings), always
        // sent explicitly, keyed by the spec's `sendAs`: additional_prompt, guidance_scale,
        // lora_scale, negative_prompt, num_inference_steps, seed. Same values the image
        // tool and the AD see. (lora_scale used to be hardcoded here — the spec owns it now.)
        const settings = pictureApiFields('fal-qwen-angles', (req.providerOptions ?? {}) as PictureValues);
        if (!settings) throw new Error('fal-qwen-angles has no picture-settings spec — refusing to send hidden maker defaults.');
        const body: Record<string, unknown> = {
            image_urls: [imageUrl],
            horizontal_angle: opts.horizontal_angle ?? 0,
            vertical_angle: opts.vertical_angle ?? 0,
            zoom: opts.zoom ?? 5,
            num_images: 1,
            output_format: 'png',
            enable_safety_checker: true,
            ...settings,
        };
        // seed: NO maker default (the maker's page: "Random seed for reproducibility").
        // An empty box is NOT sent (= the maker's documented random); a value goes out
        // as an integer; anything else is a LOUD error, never silently dropped.
        const seedRaw = body.seed;
        if (typeof seedRaw === 'string' && seedRaw.trim() === '') {
            delete body.seed;
        } else if (typeof seedRaw === 'string' && /^-?\d+$/.test(seedRaw.trim())) {
            body.seed = Number(seedRaw.trim());
        } else if (!Number.isInteger(seedRaw)) {
            throw new Error(`Seed must be a whole number (got ${JSON.stringify(seedRaw)}). Leave Seed empty for a random seed.`);
        }
        if (opts.width && opts.height) {
            // Explicit output resolution (Coverage resolution selector) → custom image_size.
            body.image_size = { width: opts.width, height: opts.height };
        } else if (imgReq.aspectRatio) {
            // Else map our aspect → fal image_size enum (fal uses the input image size if omitted)
            const SIZE: Record<string, string> = {
                '1:1': 'square_hd', '16:9': 'landscape_16_9', '9:16': 'portrait_16_9',
                '4:3': 'landscape_4_3', '3:4': 'portrait_4_3',
            };
            const size = SIZE[imgReq.aspectRatio];
            if (size) body.image_size = size;
        }
        return {
            url: 'https://fal.run/fal-ai/qwen-image-edit-2511-multiple-angles',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // Response: { images: [{ url }], prompt, seed }
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { images?: Array<{ url?: string }> };
        const url = data?.images?.[0]?.url || '';
        if (!url) throw new Error('fal.ai Qwen Multi-Angle returned no image URL');
        return {
            provider: 'fal-qwen-angles',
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
