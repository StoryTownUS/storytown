/* ═══════════════════════════════════════════════════════════════
   Story Town — Model Registry
   Single source of truth for ALL model IDs, capabilities,
   deprecation mappings, and pricing.

   Usage:
     import { resolveModel, migrateModel } from '@/lib/ai/model-registry';
     const modelId = resolveModel('image', 'composite');
     // → 'gemini-3.1-flash-image'

   When a model is deprecated or updated, change ONE line here.
   ═══════════════════════════════════════════════════════════════ */

// ─── Image Capabilities ───
// These describe WHAT you need, not which model to use.

export type ImageCapability =
    | 'composite'      // character-in-location composite generation
    | 'preview'        // newer preview model (bleeding edge)
    | 'segment'        // face/object segmentation
    | 'inpaint'        // inpainting / outpainting (FLUX)
    | 'angles'         // multi-angle generation (FLUX LoRA gallery / Qwen multi-angle / H3 Max camera-controls)
    | 'edit';          // general image editing

// ─── Video Capabilities ───

export type VideoCapability =
    | 'default'        // highest quality (Veo)
    | 'fast'           // fast generation (LTX direct)
    | 'local'          // local/fal.ai generation (LTX via queue)
    | 'extend';        // extend existing video

// ─── The Registry ───

// Default Gemini image id is the GA "Nano Banana 2" (gemini-3.1-flash-image). The -preview
// id it used to be (gemini-3.1-flash-image-preview) was shut down 2026-06-25 (Google
// deprecations page, footer 2026-10-09 UTC) — a default naming it would 404.
const IMAGE_MODELS: Record<ImageCapability, string> = {
    composite:   'gemini-3.1-flash-image',  // Nano Banana 2 — default; native 4K, honors imageSize
    preview:     'gemini-3.1-flash-image',
    segment:     'gemini-3.1-flash-image',
    inpaint:     'flux-2-max',
    angles:      'flux-2-lora-gallery',
    edit:        'gemini-3.1-flash-image',
};

const VIDEO_MODELS: Record<VideoCapability, string> = {
    // 'default' (highest quality) = Google's current cloud video model. The three
    // Veo preview ids were shut down 2026-10-22 (ai.google.dev/gemini-api/docs/
    // deprecations, Veo table) — replacement gemini-omni-1.1-flash (GA, no shutdown
    // date announced). Dispatched via the studio-bridge `google-omni` manifest.
    default:     'gemini-omni-1.2-flash',
    fast:        'ltx-2-5-pro',
    local:       'ltx-2-5-fast',
    extend:      'ltx-2-5-pro',
};

// ─── Deprecation Map ───
// Old model IDs that should be auto-migrated to current equivalents.
// Add entries here when a model is sunset — consumers call migrateModel().

const DEPRECATED_MODELS: Record<string, string> = {
    'fal-imagen':                                'fal-nano-banana',
    // Alias targets MUST be live ids. Nano Banana 2's GA id is gemini-3.1-flash-image
    // (the -preview id was shut down 2026-06-25 — deprecations page, footer 2026-10-09 UTC).
    // Old saved projects referencing the preview/2.5/preview-generation ids migrate forward.
    'gemini-3.1-flash-image-preview':            'gemini-3.1-flash-image',  // retired preview → GA
    'gemini-2.5-flash-image-preview':            'gemini-3.1-flash-image',
    'gemini-2.5-flash-image':                    'gemini-3.1-flash-image',
    'gemini-2.0-flash-preview-image-generation': 'gemini-3.1-flash-image',
    'gemini-3-pro-image-preview':               'gemini-3-pro-image',      // retired preview → GA
    'imagen-3.0-generate-002':                   'gemini-3.1-flash-image',
    // Every Google Veo preview id Google shut down (2026-10-22) → its named
    // successor gemini-omni-1.1-flash. The studio-bridge `google-veo*` manifests
    // are now alias-only (manifests/google-omni.ts is the ONE Google dispatcher);
    // these rows keep old saved projects resolving to a LIVE id.
    // (ai.google.dev/gemini-api/docs/deprecations, Veo + Gemini Omni Flash tables.)
    'veo-3.1-generate-preview':                  'gemini-omni-1.2-flash',
    'veo-3.1-fast-generate-preview':             'gemini-omni-1.2-flash',
    'veo-3.1-lite-generate-preview':             'gemini-omni-1.2-flash',
    'veo-3-generate-preview':                    'gemini-omni-1.2-flash',
    'veo-3.0-generate-preview':                  'gemini-omni-1.2-flash',
    'gemini-omni-flash-preview':                 'gemini-omni-1.2-flash',  // preview → GA
    'gemini-omni-1.1-flash':                     'gemini-omni-1.2-flash',  // Google retires 1.1 2026-12-03 (owner: 1.2 only)
};

// ─── Valid Model Lists ───
// Used for preflight validation in API routes.

const VALID_IMAGE_MODELS: string[] = [
    ...Object.values(IMAGE_MODELS),
    'gemini-3-pro-image',       // Nano Banana Pro — user-selectable hi-res/quality option (GA id)
    'gemini-nano-banana-2.1',   // Nano Banana 2.1 — Interactions API (t_a2242a6f)
].filter((v, i, a) => a.indexOf(v) === i); // deduplicate

const VALID_VIDEO_MODELS: string[] = Object.values(VIDEO_MODELS)
    .filter((v, i, a) => a.indexOf(v) === i);

// ─── Pricing (per unit) ───
// Images: $ per image.  Video: $ per second.  LLM: see llmPricing.ts

const IMAGE_PRICING: Record<string, number> = {
    // Nano Banana prices from https://ai.google.dev/gemini-api/docs/pricing — STANDARD
    // PAID, INTERACTIVE row (retrieved 2026-10-22):
    //   gemini-3.1-flash-image (NB2): $0.067 per 1K image (0.5K $0.045, 2K $0.101, 4K $0.151).
    //   gemini-3-pro-image (Pro): $0.134 per 1K and 2K image; $0.24 per 4K.
    //   gemini-2.5-flash-image (original Nano Banana): REMOVED 2026-11-06 (owner; shutdown 2027-03-15).
    // (The $0.034 / $0.067 figures are the Batch/Flex row — NOT what a live request pays.)
    // Dead rows removed (t_8662ae18): dall-e-3 + gpt-image-1 (OpenAI, shut down 2026-05-12 / 2026-10-23),
    // and the retired gemini-3.1-flash-image-preview / gemini-3-pro-image-preview ids (2026-06-25).
    'gemini-3.1-flash-image':          0.067,  // Nano Banana 2 (1K tier)
    'gemini-nano-banana-2.1':          0.0336, // Nano Banana 2.1 (1K tier; 2K $0.0504, 4K $0.113) — Standard paid
    'gemini-3-pro-image':              0.134,  // Nano Banana Pro (1K/2K tier)
    'flux-2-max':                      0.04,
    'flux-2-lora-gallery':             0.04,
    'flux-kontext-pro':                0.04,
    'civic-standard-v1':               0,       // local ComfyUI
    'black-forest-labs/FLUX.1-schnell': 0,
    'black-forest-labs/FLUX.1-dev':    0.014,
};

const VIDEO_PRICING: Record<string, number> = {
    // gemini-omni-1.1-flash: $/second (≈$0.10/s @720p effective — ai.google.dev/
    // gemini-api/docs/pricing, retrieved 2026-10-22). Replaced the dead Veo id.
    'gemini-omni-1.1-flash':     0.07,  // retired → runs as 1.2
    'gemini-omni-1.2-flash':     0.07,  // $12/1M tokens ≈ $0.07/s @720p (pricing page 2026-11-06)
    'ltx-2-5-pro':                0.17,   // per second (1080p; 0.12 @720p)
    'ltx-2-5-fast':               0.13,   // per second (1080p; 0.09 @720p, 0.30 @4K)
};

// ═══════════════════════════════════════════════
// ▸ PUBLIC API
// ═══════════════════════════════════════════════

/** Resolve a capability to its current model ID. */
export function resolveModel(domain: 'image', capability: ImageCapability): string;
export function resolveModel(domain: 'video', capability: VideoCapability): string;
export function resolveModel(domain: 'image' | 'video', capability: string): string {
    if (domain === 'image') {
        return IMAGE_MODELS[capability as ImageCapability] ?? IMAGE_MODELS.composite;
    }
    return VIDEO_MODELS[capability as VideoCapability] ?? VIDEO_MODELS.default;
}

/** Auto-migrate a model ID if it's been deprecated. Returns the input unchanged if not deprecated. */
export function migrateModel(modelId: string): string {
    return DEPRECATED_MODELS[modelId] ?? modelId;
}

/** Check if a model ID is in the valid set for a domain. */
export function isValidModel(domain: 'image' | 'video', modelId: string): boolean {
    const list = domain === 'image' ? VALID_IMAGE_MODELS : VALID_VIDEO_MODELS;
    return list.includes(modelId);
}

/** Get all valid model IDs for a domain. */
export function getValidModels(domain: 'image' | 'video'): string[] {
    return domain === 'image' ? [...VALID_IMAGE_MODELS] : [...VALID_VIDEO_MODELS];
}

/** Get the estimated cost for a model. Returns 0 for unknown models. */
export function getModelPrice(modelId: string): number {
    return IMAGE_PRICING[modelId] ?? VIDEO_PRICING[modelId] ?? 0;
}

/** Get all entries from the deprecation map. */
export function getDeprecationMap(): Record<string, string> {
    return { ...DEPRECATED_MODELS };
}
