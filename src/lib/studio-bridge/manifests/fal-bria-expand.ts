/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-bria-expand (canvas extend, NO mask)

   Provider: fal.ai · Bria Expand Image
   Capability: outpaint (Expand) — but unlike fal-flux-fill, Bria takes NO mask.
   Auth: API key (FAL_KEY) — BYOK, house law 1 (reuses the fal key).

   Endpoint verified against fal's official OpenAPI schema (2026-11-06):
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/bria/expand
     POST https://fal.run/fal-ai/bria/expand   (Endpoint ID: fal-ai/bria/expand)
     https://fal.ai/models/fal-ai/bria/expand/api
   "Bria Expand expands images beyond their borders in high quality."
   Input (BriaExpandInput): { image_url (required), canvas_size (required, [w,h]),
             aspect_ratio?, original_image_size? ([w,h], ignored if aspect_ratio given),
             original_image_location? ([x,y], upper-left of the original on the canvas),
             prompt?, seed?, negative_prompt?, sync_mode? }
   Output (BriaExpandOutput): { image: { url, width, height, content_type }, seed }

   Price verified (2026-11-06) against https://fal.ai/models/fal-ai/bria/expand —
   "Your request will cost $0.04 per generation."

   NO MASK: Bria instead wants the geometry of the expand directly — where the
   original image sits (top-left corner) inside the larger canvas it should fill.
   picture-actions.ts's expandPicture() maps its ExpandFrame {width,height,x,y}
   (the SAME frame every other outpaint engine gets) onto Bria's three fields:
     canvas_size            = [frame.width, frame.height]
     original_image_size    = [sourceWidth, sourceHeight]   (the untouched original)
     original_image_location= [frame.x, frame.y]
   Marked from THIS manifest via the model's `supportedFeatures: ['frame-geometry']`
   tag (see image-editor-providers.ts `expandsByFrame`) — never a provider-id check.

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-bria-rmbg/fal-codeformer
   (the OpenAPI schema's `queue.fal.run` server is fal's generic async form; the
   `fal.run/<id>` shortcut runs the same model synchronously, like every other
   fast fal image endpoint in this registry).
   wireVerified: true — live-verified 2026-11-06 (Axon, through the AD on Maya Test:
   4:3 expand of a 2752×1536 still came back 2752×2064, $0.04; the AD's Expand reached it by name).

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
} from '../types';
import { validateFalKey } from '../fal-key-check';

function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    if (status === 422 || b.includes('canvas') || b.includes('dimension')) return { category: 'invalid_request', userMessage: 'fal.ai Bria Expand rejected the request — check the canvas/original-image geometry.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai Bria Expand error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

export const falBriaExpandManifest: ProviderManifest = {
    id: 'fal-bria-expand',
    name: 'Bria Expand',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/bria/expand'],
    description: 'Canvas-extend / Expand (Bria Expand Image, licensed-data trained, no mask needed — just the frame geometry) via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // outpaint only (Bria Expand has no inpaint mode). priority 3: behind FLUX.1 Fill
    // (priority 2, the mask-driven default) and whatever sits at priority 1 for
    // 'outpaint' today — an explicit alternate pick, never the silent default swap.
    capabilities: ['outpaint'],
    priority: 3,

    resolutions: ['1080p'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true, // live-verified 2026-11-06 by Axon through the AD on Maya Test (one real fal run)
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
            id: 'bria-expand',
            name: 'Bria Expand Image',
            sourceUrl: 'https://docs.bria.ai/image-editing/editing/image-expansion.md',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/bria/expand',
            costPerUnit: 0.04, // $0.04 per generation (fal's own rate, verified 2026-11-06)
            unit: 'per-generation',
            // 'frame-geometry' = this engine takes NO mask; the caller (picture-actions.ts's
            // expandPicture) maps the ExpandFrame directly to canvas_size/original_image_size/
            // original_image_location instead of drawing a mask. See image-editor-providers.ts.
            supportedFeatures: ['outpaint', 'frame-geometry'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/bria/expand { image_url, canvas_size, original_image_size, original_image_location, prompt?, seed?, negative_prompt? }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            frame?: { width: number; height: number; x: number; y: number };
            sourceWidth?: number;
            sourceHeight?: number;
            seed?: number;
            negativePrompt?: string;
        };
        const imageUrl = imgReq.image || imgReq.imageUrl || '';
        if (!imageUrl) throw new Error('fal-bria-expand requires an image (req.image / req.imageUrl).');
        const frame = opts.frame;
        if (!frame) throw new Error('fal-bria-expand requires providerOptions.frame {width,height,x,y} — the ExpandFrame picture-actions.ts built.');
        if (!opts.sourceWidth || !opts.sourceHeight) throw new Error('fal-bria-expand requires providerOptions.sourceWidth/sourceHeight — the original image\'s native size.');
        return {
            url: 'https://fal.run/fal-ai/bria/expand',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                image_url: imageUrl,
                canvas_size: [frame.width, frame.height],
                original_image_size: [opts.sourceWidth, opts.sourceHeight],
                original_image_location: [frame.x, frame.y],
                ...(req.prompt ? { prompt: req.prompt } : {}),
                ...(typeof opts.seed === 'number' ? { seed: opts.seed } : {}),
                ...(opts.negativePrompt ? { negative_prompt: opts.negativePrompt } : {}),
            },
        };
    },

    // Response: { image: { url }, seed }
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { image?: { url?: string }; images?: Array<{ url?: string }> };
        const url = data?.image?.url || data?.images?.[0]?.url || '';
        if (!url) throw new Error('fal.ai Bria Expand returned no image URL');
        return {
            provider: 'fal-bria-expand',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.04,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    costEstimator: (): CostEstimate => ({ min: 0.04, max: 0.04, unit: 'per generation' }),

    errorMapper: mapFalError,
};
