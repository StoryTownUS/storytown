/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifests: Skin / Face Detail engines (fal.ai)

   Three engines so the owner can compare on the same image:
   - fal-face-enhance   (fal-ai/image-editing/face-enhancement) — pure face retouch,
                         keeps size. capability 'image-edit'. Settings come from its
                         own picture-settings spec (fal-face-enhance).
   - fal-recraft-upscale (fal-ai/recraft/upscale/crisp) — crisp upscale, natural skin
                         texture. capability 'upscale'.
   - fal-clarity-upscale (fal-ai/clarity-upscaler) — detail/realism upscale, vivid;
                         `upscale_factor` (maker key, range 1–4) controls the factor.
                         capability 'upscale'.

   All fal.run (sync), API key auth. The Skin handler forces the provider per engine
   via preferredProvider (no silent cross-provider fallback — see no-silent-fallbacks).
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

// ─── Shared fal helpers (same lightweight checks as the other fal manifests) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}
const FAL_AUTH = {
    type: 'apiKey' as const,
    envVar: 'FAL_KEY',
    clientField: 'falKey',
    signupUrl: 'https://fal.ai/dashboard/keys',
    validate: validateFalKey,
    injectAuth: (url: string, headers: Record<string, string>, key: string) => ({
        url,
        headers: { ...headers, 'Authorization': `Key ${key}` },
    }),
};
/** fal upscale/edit models all return { images:[{url}] } or { image:{url} }. */
function falImageUrl(raw: unknown): string {
    const d = raw as { images?: Array<{ url?: string }>; image?: { url?: string } };
    return d?.images?.[0]?.url || d?.image?.url || '';
}

// ─── Face Enhancement (no upscale) ───
export const falFaceEnhanceManifest: ProviderManifest = {
    id: 'fal-face-enhance',
    name: 'Face Enhancement',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/image-editing/face-enhancement'],
    description: 'Professional face retouching that keeps a natural, realistic look (no upscale).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',
    capabilities: ['image-edit'],
    priority: 1,
    resolutions: ['1080p'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true,
    aggregator: true,
    auth: FAL_AUTH,
    models: [{ id: 'face-enhancement', name: 'Face Enhancement', sourceUrl: 'https://fal.ai/models/fal-ai/image-editing/face-enhancement/llms.txt', checkedAt: '2026-11-24', costPerUnit: 0.04, unit: 'per-image', supportedFeatures: ['face-retouch'], supportedAspectRatios: ['1:1', '16:9', '9:16'], supportedSizes: [] }],
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        // Prompt strength + Steps — built from this endpoint's OWN spec
        // (lib/picture-settings/fal-face-enhance; NOT the Clarity finisher's),
        // always sent explicitly, keyed by the spec's `sendAs`. safety_tolerance
        // "1"–"6" is the output safety-checker level (not fed to the model), sent
        // at the maker default "2" explicitly; output_format is pinned 'png'.
        // No hidden maker defaults on the wire.
        const settings = pictureApiFields('fal-face-enhance', (req.providerOptions ?? {}) as PictureValues);
        if (!settings) throw new Error('fal-face-enhance has no picture-settings spec — refusing to send hidden maker defaults.');
        return {
            url: 'https://fal.run/fal-ai/image-editing/face-enhancement',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: { image_url: imgReq.image || imgReq.imageUrl || '', output_format: 'png', safety_tolerance: '2', ...settings },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = falImageUrl(raw);
        if (!url) throw new Error('fal.ai Face Enhancement returned no image URL');
        return { provider: 'fal-face-enhance', capability: req.capability, outputUrl: url, cdnUrl: url.startsWith('http') ? url : undefined, cost: 0.04 };
    },
    costEstimator: (): CostEstimate => ({ min: 0.04, max: 0.04, unit: 'per image' }),
    errorMapper: mapFalError,
};

// ─── Recraft Crisp Upscale (natural skin, fixed crisp upscale) ───
export const falRecraftUpscaleManifest: ProviderManifest = {
    id: 'fal-recraft-upscale',
    name: 'Recraft Crisp Upscale',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/recraft/upscale/crisp'],
    description: 'Crisp upscale that refines small detail + faces while preserving natural skin texture.',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',
    capabilities: ['upscale'],
    priority: 2,
    resolutions: ['1080p', '4k'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true,
    aggregator: true,
    auth: FAL_AUTH,
    models: [{ id: 'recraft-crisp-upscale', name: 'Recraft Crisp Upscale', sourceUrl: 'https://www.recraft.ai/docs/api-reference/tools/upscale.md', checkedAt: '2026-11-24', costPerUnit: 0.006, unit: 'per-image', supportedFeatures: ['upscale', 'face-detail'], supportedAspectRatios: ['1:1', '16:9', '9:16'], supportedSizes: [] }],
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        return {
            url: 'https://fal.run/fal-ai/recraft/upscale/crisp',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: { image_url: imgReq.image || imgReq.imageUrl || '' },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = falImageUrl(raw);
        if (!url) throw new Error('fal.ai Recraft Crisp Upscale returned no image URL');
        return { provider: 'fal-recraft-upscale', capability: req.capability, outputUrl: url, cdnUrl: url.startsWith('http') ? url : undefined, cost: 0.006 };
    },
    costEstimator: (): CostEstimate => ({ min: 0.006, max: 0.006, unit: 'per image' }),
    errorMapper: mapFalError,
};

// ─── Clarity Upscaler (vivid detail/realism, `scale` factor) ───
export const falClarityUpscaleManifest: ProviderManifest = {
    id: 'fal-clarity-upscale',
    name: 'Clarity Upscaler',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/clarity-upscaler'],
    description: 'Detail/realism upscaler — vivid surface + eye detail; the upscale factor (1–4) controls the finish.',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',
    capabilities: ['upscale'],
    priority: 3,
    resolutions: ['1080p', '4k'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true,
    aggregator: true,
    auth: FAL_AUTH,
    models: [{ id: 'clarity-upscaler', name: 'Clarity Upscaler', sourceUrl: 'https://github.com/philz1337x/clarity-upscaleractive', checkedAt: '2026-11-24', costPerUnit: 0.013, unit: 'per-image', supportedFeatures: ['upscale', 'detail'], supportedAspectRatios: ['1:1', '16:9', '9:16'], supportedSizes: [] }],
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        // Prompt + Avoid + prompt-following dials — built from the shared spec
        // (lib/picture-settings/fal-clarity-upscale), always sent explicitly, keyed by
        // the spec's `sendAs`. No hidden maker defaults on the wire.
        const opts = (req.providerOptions ?? {}) as PictureValues & { scale?: number; upscaleFactor?: number };
        // Maker key is `upscale_factor` (https://fal.ai/models/fal-ai/clarity-upscaler —
        // float, default 2, range 1–4). The old wire key `scale` is NOT in the maker's
        // schema, so fal ignored it and every run silently executed at the default 2×.
        // We send the caller's exact value; `scale` is kept as a legacy alias for old
        // saved options (the Skin handler computes it in run-modifier.ts).
        const upscaleFactor =
            typeof opts.upscaleFactor === 'number' ? opts.upscaleFactor :
            typeof opts.scale === 'number' ? opts.scale :
            2;
        // Reconcile the alias into the spec values FIRST so the spread and the explicit
        // key below carry the SAME number — never two sources of truth for the factor.
        const settings = pictureApiFields('fal-clarity-upscale', { ...opts, upscaleFactor } as PictureValues);
        if (!settings) throw new Error('fal-clarity-upscale has no picture-settings spec — refusing to send hidden maker defaults.');
        return {
            url: 'https://fal.run/fal-ai/clarity-upscaler',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                image_url: imgReq.image || imgReq.imageUrl || '',
                enable_safety_checker: true,
                ...settings,
                upscale_factor: upscaleFactor,
            },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = falImageUrl(raw);
        if (!url) throw new Error('fal.ai Clarity Upscaler returned no image URL');
        return { provider: 'fal-clarity-upscale', capability: req.capability, outputUrl: url, cdnUrl: url.startsWith('http') ? url : undefined, cost: 0.013 };
    },
    costEstimator: (): CostEstimate => ({ min: 0.013, max: 0.013, unit: 'per image' }),
    errorMapper: mapFalError,
};
