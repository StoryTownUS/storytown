/* ─── AI Operations — Pricing Map ─── */
/* Single source of truth for cost estimation across all channels.     */
/* Import this, never hardcode prices. Always label as "Est." in UI. */

import type { AITask } from './llmTypes';
import { GEMINI_36_FLASH_PRICE } from './gemini-36-flash-price';

// ════════════════════════════════════════════════
// ▸ LLM PRICING PER 1M TOKENS (USD)
// ════════════════════════════════════════════════
const LLM_PRICING: Record<string, { input: number; output: number }> = {
    // ── OpenAI ── (verified platform.openai.com/docs/deprecations + pricing 2026-09-28;
    //              mirrors the studio-bridge openai-llm.ts manifest. gpt-4o/gpt-4o-mini removed.)
    'gpt-5.6-sol':         { input: 5.00,   output: 30.00 },
    'gpt-5.6-terra':       { input: 2.00,   output: 12.00 },
    'gpt-5.6-luna':        { input: 0.20,   output: 1.20  },
    'gpt-5.5':             { input: 5.00,   output: 30.00 },
    'gpt-5.4':             { input: 10.00,  output: 30.00 },
    'gpt-5':               { input: 10.00,  output: 30.00 },
    'o3':                  { input: 10.00,  output: 40.00 },
    'o3-mini':             { input: 1.10,   output: 4.40  },
    // ── Google Gemini ──
    // gemini-3.1-pro-preview: flagship. Paid tier, prompts <= 200k tokens (AD turns are ~25k):
    // $2.00 in / $12.00 out (incl. thinking) / $0.20 cached per 1M — Google's published page
    // https://ai.google.dev/gemini-api/docs/pricing (→ aistudio.google.com/docs/pricing), read 2026-11-11.
    // Prompts > 200k bill $4 / $18 (not modelled).
    'gemini-3.1-pro-preview': { input: 2.00, output: 12.00 },
    // RETIRED-MODELS-SWAP (2026-11-24): Google routes gemini-3.5-flash to gemini-3.6-flash (aistudio.google.com/docs/
    // deprecations) — it runs AND bills as 3.6 Flash, so an old log of 3.5 Flash prices as 3.6.
    'gemini-3.6-flash':    GEMINI_36_FLASH_PRICE,
    'gemini-3.5-flash':    GEMINI_36_FLASH_PRICE,
    'gemini-3.5-flash-lite': { input: 0.10, output: 0.40  },
    'gemini-2.5-pro':      { input: 1.25,   output: 10.00 },
    // gemini-2.0-flash removed (t_8662ae18) — Google shut it down 2026-06-01; replacement
    // gemini-3.6-flash (ai.google.dev/gemini-api/docs/deprecations, footer 2026-10-09 UTC).
    'gemini-1.5-flash':    { input: 0.075,  output: 0.30  },
    'gemini-1.5-pro':      { input: 1.25,   output: 5.00  },
    // ── Anthropic Claude ── (platform.claude.com/docs/en/models/overview, Sept 2026)
    'claude-opus-5-5':     { input: 4.00,   output: 20.00 },  // flagship
    'claude-sonnet-5-5':   { input: 2.00,   output: 10.00 },  // standard (replaces claude-sonnet-4-6)
    'claude-haiku-4-5':    { input: 1.00,   output: 5.00  },  // economy
    'claude-fable-5-1':    { input: 10.00,  output: 50.00 },  // mythos-class ultra (opt-in, not a default tier)
    // Legacy Claude ids kept for cost estimation of historical logs.
    'claude-sonnet-4':     { input: 3.00,   output: 15.00 },
    'claude-opus-4':       { input: 15.00,  output: 75.00 },
    'claude-3.5-sonnet':   { input: 3.00,   output: 15.00 },
    'claude-3-haiku':      { input: 0.25,   output: 1.25  },
    'claude-3-opus':       { input: 15.00,  output: 75.00 },
};

/**
 * Look up per-1M-token pricing for a model id (exact, then prefix match).
 * Returns null when unknown — callers must NOT invent a price. Used by the model
 * plan surface to show honest "—" for models with no documented pricing.
 */
export function getLLMPricing(model: string): { input: number; output: number } | null {
    if (LLM_PRICING[model]) return LLM_PRICING[model];
    for (const [key, p] of Object.entries(LLM_PRICING)) {
        if (model.startsWith(key)) return p;
    }
    return null;
}

// ════════════════════════════════════════════════
// ▸ IMAGE PRICING PER IMAGE (USD)
// ════════════════════════════════════════════════
const IMAGE_PRICING: Record<string, number> = {
    // Provider ID : Model ID → cost per image
    // Prices from https://ai.google.dev/gemini-api/docs/pricing — STANDARD PAID, INTERACTIVE
    // row (retrieved 2026-10-22). (The $0.034 figure is the Batch/Flex row — not live.)
    // Dead rows removed (t_8662ae18): dall-e-3 (2026-05-12) + gpt-image-1 (2026-10-23) — OpenAI
    // deprecations; imagen-3.0-generate-002 (2025-11-10) + imagen-3.0-fast-generate-002 and the
    // retired gemini-3.1-flash-image-preview id (2026-06-25) — Google deprecations page.
    // gemini-2.5-flash-image (original Nano Banana) REMOVED 2026-11-06 by the owner.
    'gemini-3.1-flash-image':         0.067,     // Nano Banana 2 (1K) — GA id
    'gemini-nano-banana-2.1':         0.0336,    // Nano Banana 2.1 (1K; 2K $0.0504, 4K $0.113) — Standard paid, Interactions API
    'fal-nano-banana':                0.039,     // provider-keyed fallback
    'black-forest-labs/FLUX.1-schnell': 0,       // free tier
    'black-forest-labs/FLUX.1-dev': 0.014,
    'civic-standard-v1': 0,                       // local ComfyUI
};

// ════════════════════════════════════════════════
// ▸ VIDEO PRICING PER GENERATION (USD)
// ════════════════════════════════════════════════
const VIDEO_PRICING: Record<string, number> = {
    // gemini-omni-1.1-flash — ≈$0.10/s @720p (ai.google.dev/gemini-api/docs/pricing,
    // retrieved 2026-10-22). Replaced veo-3.1-generate-preview (shut down 2026-10-22).
    'gemini-omni-1.1-flash': 0.07, // retired → runs as 1.2
    'gemini-omni-1.2-flash': 0.07,
    'ltx-video-2.1': 0.10,
};

// ════════════════════════════════════════════════
// ▸ ESTIMATORS
// ════════════════════════════════════════════════

/** Estimate cost for an LLM text call (token-based). */
export function estimateCost(model: string, inputTokens: number, outputTokens: number): number {
    // Try exact match, then prefix match
    let pricing = LLM_PRICING[model];
    if (!pricing) {
        for (const [key, p] of Object.entries(LLM_PRICING)) {
            if (model.startsWith(key)) { pricing = p; break; }
        }
    }
    // Unknown model — assume gpt-5.6-terra pricing as safe default
    if (!pricing) pricing = LLM_PRICING['gpt-5.6-terra'];

    const inputCost = (inputTokens / 1_000_000) * pricing.input;
    const outputCost = (outputTokens / 1_000_000) * pricing.output;
    return Math.round((inputCost + outputCost) * 1_000_000) / 1_000_000; // 6 decimal places
}

/** Estimate cost for an image generation call. Looks up by model ID. */
export function estimateImageCost(modelId: string): number {
    return IMAGE_PRICING[modelId] ?? 0;
}

/** Estimate cost for a video generation call. Looks up by model ID. */
export function estimateVideoCost(modelId: string): number {
    return VIDEO_PRICING[modelId] ?? 0;
}

/** Get human-readable cost string */
export function formatCost(cost: number): string {
    if (cost === 0) return 'Free';
    if (cost < 0.01) return `$${cost.toFixed(4)}`;
    return `$${cost.toFixed(2)}`;
}

// ════════════════════════════════════════════════
// ▸ TASK DISPLAY NAMES
// ════════════════════════════════════════════════
export const TASK_DISPLAY_NAMES: Record<AITask, string> = {
    // Text
    'bible-extractor': 'Bible Extractor',
    'entity-extractor-v2': 'Entity Extractor v2',
    'logline-writer': 'Logline Writer',
    'story-writer': 'Story Writer',
    'enricher': 'Enricher',
    'narrator': 'Narrator',
    'vision-analyzer': 'Vision Analyzer',
    'continuity': 'Continuity',
    'continuity-fixer': 'Continuity Fixer',
    'film-spell-check': 'Film Spell-Check',
    'cinematographer': 'Cinematographer',
    'shot-breakdown': 'Shot Breakdown',
    'beat-classifier': 'Beat Classifier',
    'screenplay': 'Screenplay',
    'condense-screenplay': 'Condense',
    'redigest-scenes': 'Re-digest',
    'document-extractor': 'Doc Extractor',
    'photo-analyzer': 'Photo Analyzer',
    'import-enrich': 'Import Enrichment',
    'import-summary': 'Import Summary',
    'vo-writer': 'VO Writer',
    'open-thought': 'Open Thought',
    'continuity-eye': 'Continuity check',
    'ad-chat-summary': 'AD chat summary',
    'technical-script': 'Script read (technical script)',
    'technical-script-auto': 'Script read (automatic)',
    'training-caption': 'Training clip captions',
    'room-reader': 'Read the room',
    'develop-chat': 'Develop Chat',
    // Image
    'world-builder': 'Story Bible',
    'storyboard-image': 'Storyboard Image',
    'hero-image': 'Hero Image',
    // Video
    'video-generation': 'Video Generation',
    // General
    'general': 'General',
};

// ════════════════════════════════════════════════
// ▸ CHANNEL DISPLAY NAMES
// ════════════════════════════════════════════════
export const CHANNEL_DISPLAY: Record<string, { label: string; emoji: string }> = {
    text:  { label: 'Text',  emoji: '💬' },
    image: { label: 'Image', emoji: '🖼️' },
    video: { label: 'Video', emoji: '🎬' },
    audio: { label: 'Audio', emoji: '🔊' },
};
