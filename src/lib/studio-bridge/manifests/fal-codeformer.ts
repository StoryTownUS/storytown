/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-codeformer (face repair / restoration)

   Provider: fal.ai · CodeFormer
   Capability: image-edit (same picker surface as Face Enhancement —
   fal-skin.ts — so it is offered next to it; copies that file's shape).
   Auth: API key (FAL_KEY) — BYOK, house law 1 (reuses the fal key).

   Endpoint verified against fal's official schema (2026-11-06):
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/codeformer
     POST https://fal.run/fal-ai/codeformer   (Endpoint ID: fal-ai/codeformer)
     https://fal.ai/models/fal-ai/codeformer/api
   "CodeFormer: High Quality AI Face Restoration + Image Enhancement."
   Input:  { image_url (required), fidelity? (0-1, default 0.5 — keep-the-person
             -recognisable weight), upscale_factor? (default 2), aligned? (default
             false), only_center_face? (default false), face_upscale? (default true),
             seed? }
   Output: { image: { url, width, height, ... }, seed }

   Price verified (2026-11-06) against https://fal.ai/models/fal-ai/codeformer —
   "Your request will cost $0.0021 per megapixel."

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-skin.ts's engines.
   wireVerified: true — live-verified 2026-11-06 (Axon, through the AD on Maya Test:
   face pass on a 1536 px send came back 3072×1714 — CodeFormer upscales 2× by default).

   NODE-SAFE: no sharp/fs/child_process import (registry.ts is imported by the client
   bundle via SettingsPanel). Any Node-only work stays in the API route.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureValues } from '@/lib/picture-settings';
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
    return { category: 'unknown', userMessage: `fal.ai CodeFormer error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

export const falCodeformerManifest: ProviderManifest = {
    id: 'fal-codeformer',
    name: 'CodeFormer',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/codeformer'],
    description: 'AI face restoration — repairs degraded/damaged faces while preserving identity (fidelity dial).',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // Same surface as Face Enhancement (fal-skin.ts): both are 'image-edit' face
    // tools the picker offers side-by-side. Priority 2 keeps Face Enhancement
    // (priority 1) the deterministic default; CodeFormer is the explicit pick
    // for repairing a damaged/low-quality face rather than a general retouch.
    capabilities: ['image-edit'],
    priority: 2,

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
            id: 'codeformer',
            name: 'CodeFormer',
            sourceUrl: 'https://github.com/sczhou/CodeFormer',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/codeformer',
            costPerUnit: 0.0021, // $0.0021 per megapixel (fal's own rate, 2026-11-06)
            unit: 'per-image',
            supportedFeatures: ['face-repair', 'face-restoration'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/codeformer { image_url, fidelity, upscale_factor, aligned, only_center_face, face_upscale }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const opts = (req.providerOptions ?? {}) as PictureValues & {
            fidelity?: number;
            upscaleFactor?: number;
            aligned?: boolean;
            onlyCenterFace?: boolean;
            faceUpscale?: boolean;
            seed?: number;
        };
        const imageUrl = imgReq.image || imgReq.imageUrl || '';
        if (!imageUrl) throw new Error('fal-codeformer requires an image (req.image / req.imageUrl).');
        // fidelity (keep-the-person-recognisable weight) — fal default 0.5, always
        // sent explicitly so the caller's dial (or the maker default) is honest on
        // the wire, never a silently-omitted field.
        const fidelity = typeof opts.fidelity === 'number' ? opts.fidelity : 0.5;
        const upscaleFactor = typeof opts.upscaleFactor === 'number' ? opts.upscaleFactor : 2;
        return {
            url: 'https://fal.run/fal-ai/codeformer',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                image_url: imageUrl,
                fidelity,
                upscale_factor: upscaleFactor,
                aligned: opts.aligned ?? false,
                only_center_face: opts.onlyCenterFace ?? false,
                face_upscale: opts.faceUpscale ?? true,
                ...(typeof opts.seed === 'number' ? { seed: opts.seed } : {}),
            },
        };
    },

    // Response: { image: { url }, seed }
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { image?: { url?: string; width?: number; height?: number }; images?: Array<{ url?: string }> };
        const url = data?.image?.url || data?.images?.[0]?.url || '';
        if (!url) throw new Error('fal.ai CodeFormer returned no image URL');
        // MONEY-GRID (2026-11-11): fal bills OUTPUT megapixels ("$0.0021 per megapixels",
        // fal.ai/models/fal-ai/codeformer/llms.txt, re-checked 2026-11-11). The old flat 0.0021 logged 1 MP for a
        // 3072×1714 answer (6 MP = $0.0126). No size in the answer → null, and routing's withBilledCost prices
        // the request as sent (the estimator's honest worst case) — never a 1-MP under-count.
        const w = data?.image?.width, h = data?.image?.height;
        const billed = w && h ? +(Math.ceil((w * h) / 1_000_000) * 0.0021).toFixed(4) : null;
        return {
            provider: 'fal-codeformer',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: billed,
        };
    },

    // Review fix (t_fba68122, 2026-11-07): fal bills OUTPUT megapixels, and CodeFormer upscales
    // 2× by default (a 1536px send comes back 3072×1714 ≈ 5.3 MP — see the file header's
    // live-verified note) — a flat 1-MP quote under-quotes a real job by ~5×. Price the
    // OUTPUT size: (input width/height × upscaleFactor) on each side, Math.ceil the MP (fal
    // rounds up), × $0.0021. With no known input size, quote the LARGEST send we make
    // (1536px long side, worst case square, × the default upscale factor) — never 1 MP.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const opts = (req.providerOptions ?? {}) as { width?: number; height?: number; upscaleFactor?: number };
        const upscaleFactor = typeof opts.upscaleFactor === 'number' ? opts.upscaleFactor : 2;
        const rawW = typeof opts.width === 'number' && opts.width > 0 ? opts.width : undefined;
        const rawH = typeof opts.height === 'number' && opts.height > 0 ? opts.height : undefined;
        const MAX_SEND_SIDE = 1536; // the largest long side we send CodeFormer today

        let outW: number;
        let outH: number;
        let known: boolean;
        if (rawW && rawH) {
            outW = rawW * upscaleFactor;
            outH = rawH * upscaleFactor;
            known = true;
        } else {
            // Unknown input — worst case is a square at our max send side (maximizes MP for a
            // given long-side cap), so this never under-quotes an unknown real send.
            outW = MAX_SEND_SIDE * upscaleFactor;
            outH = MAX_SEND_SIDE * upscaleFactor;
            known = false;
        }
        const megapixels = Math.ceil((outW * outH) / 1_000_000);
        const cost = +(megapixels * 0.0021).toFixed(4);
        return {
            min: cost,
            max: cost,
            unit: known
                ? `${outW}×${outH} output (${rawW}×${rawH} in × ${upscaleFactor}), ceil(${megapixels} MP) × $0.0021`
                : `unknown input size — quoted at the largest send (${MAX_SEND_SIDE}px long side × ${upscaleFactor}), ceil(${megapixels} MP) × $0.0021`,
        };
    },

    errorMapper: mapFalError,
};
