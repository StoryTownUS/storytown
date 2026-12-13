/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-recraft-v4 (typography / title-card T2I)

   Provider: fal.ai · Recraft V4 [pro]
   Capability: text-to-image (designer-grade generation — true typography, brand
               systems, title cards, production-ready plates)
   Auth: API key (FAL_KEY)  — BYOK, house law 1 (reuses the fal key)

   Endpoint verified against fal's official model page (2026-09-29):
     POST https://fal.run/fal-ai/recraft/v4/pro/text-to-image
       (Endpoint ID: fal-ai/recraft/v4/pro/text-to-image)
     https://fal.ai/models/fal-ai/recraft/v4/pro/text-to-image/api
   Input:  { prompt, image_size }  — image_size enum:
             square_hd | square | portrait_4_3 | portrait_16_9 |
             landscape_4_3 | landscape_16_9  (or a { width, height } object).
   Output: { images: [{ url, width, height, content_type }] }
   Cost:   $0.25 / image (fal.ai/models/fal-ai/recraft/v4/pro/text-to-image, 2026-09-29).

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-nano-banana.
   wireVerified: TRUE — live-verified 2026-10-12 by headdev, real fal generation
   (3072×1536 webp, "STORY TOWN" neon spelled right, the owner's key via executeManifest).

   NODE-SAFE: no Node-only imports (no sharp/fs/child_process/process.env).
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { pictureApiFields, type PictureValues } from '@/lib/picture-settings';

// ─── Hex text → the maker's RGBColor ({ r, g, b }) ───
// The spec holds colors as hex TEXT (no color/list kind exists in the shared
// shape; this card forbids adding one). Accepts '#rgb' and '#rrggbb', with or
// without the '#'. Malformed input fails LOUDLY here — never silently dropped.
interface RGBColor { r: number; g: number; b: number }

function parseHexColor(raw: string, fieldLabel: string): RGBColor {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw.trim());
    if (!m) throw new Error(`Recraft V4: ${fieldLabel} must be a hex color like #4a90d9 (got "${raw}").`);
    let hex = m[1];
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    const n = parseInt(hex, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Comma-separated hex list from the spec's `colors` text field → RGBColor[]
 *  for the wire. Blank/whitespace-only = not set = null (omit the optional
 *  field; the maker's documented default is [] — equivalent on the wire). */
function parseColorsList(raw: string): RGBColor[] | null {
    const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return null;
    return parts.map((p) => parseHexColor(p, 'Preferred colors'));
}

// ─── Aspect ratio → Recraft image_size enum ───
const IMAGE_SIZE_MAP: Record<string, string> = {
    '1:1': 'square_hd',
    '16:9': 'landscape_16_9',
    '4:3': 'landscape_4_3',
    '9:16': 'portrait_16_9',
    '3:4': 'portrait_4_3',
};

// ─── Key Validation (same lightweight fal auth-check as the other fal manifests) ───
// ─── Error Mapping (fal) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    if (b.includes('content') && (b.includes('filter') || b.includes('policy') || b.includes('safety'))) return { category: 'content_filtered', userMessage: 'fal.ai content filter triggered. Revise the prompt.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai Recraft V4 error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falRecraftV4Manifest: ProviderManifest = {
    id: 'fal-recraft-v4',
    name: 'Recraft V4 [pro]',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/recraft/v4/pro/text-to-image'],
    description: 'Designer-grade text-to-image with true typography for title cards, brand systems and production plates (Recraft V4 [pro]) via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['text-to-image'],
    priority: 5, // behind the cheaper/general T2I engines; owner picks for typography/brand

    resolutions: ['1080p'],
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
            id: 'recraft-v4-pro',
            name: 'Recraft V4 Pro',
            sourceUrl: 'https://www.recraft.ai/docs/recraft-models/recraft-V4.md',
            checkedAt: '2026-11-24',
            technicalName: 'recraft/v4/pro/text-to-image · via fal.ai',
            costPerUnit: 0.25,
            unit: 'per-image',
            supportedFeatures: ['typography', 'brand-system', 'title-card', 'vector-style'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Request: fal-ai/recraft/v4/pro/text-to-image { prompt, image_size, colors?,
    // background_color?, enable_safety_checker? } — the settings come from the shared
    // spec (lib/picture-settings), always sent explicitly; blank colors /
    // background_color are omitted (optional in the maker's schema), the safety
    // checker is ALWAYS sent (its maker default is true).
    requestTransformer: (req: GenerationRequest) => {
        const imageSize = IMAGE_SIZE_MAP[req.aspectRatio || '16:9'] || 'landscape_16_9';
        const po = (req.providerOptions ?? {}) as PictureValues;
        const settings = pictureApiFields('fal-recraft-v4', po);
        if (!settings) throw new Error('fal-recraft-v4 has no picture-settings spec — refusing to send hidden maker defaults.');
        const colors = parseColorsList(String(settings.colors));
        const colorExtras: Record<string, unknown> = {};
        if (colors) colorExtras.colors = colors;
        if (String(settings.background_color).trim()) {
            colorExtras.background_color = parseHexColor(String(settings.background_color), 'Background color');
        }
        return {
            url: 'https://fal.run/fal-ai/recraft/v4/pro/text-to-image',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                prompt: req.prompt,
                image_size: imageSize,
                enable_safety_checker: settings.enable_safety_checker,
                ...colorExtras,
            },
        };
    },

    // Response: { images: [{ url }] } (fallback image.url)
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { images?: Array<{ url?: string }>; image?: { url?: string } };
        const url = data?.images?.[0]?.url || data?.image?.url || '';
        if (!url) throw new Error('fal.ai Recraft V4 [pro] returned no image URL');
        return {
            provider: 'fal-recraft-v4',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.25,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    costEstimator: (): CostEstimate => ({ min: 0.25, max: 0.25, unit: 'per image' }),

    errorMapper: mapFalError,
};
