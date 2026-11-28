/* ─── LLM Gateway — Model Policy ─── */
/* THE ONE PLACE to change when swapping models */

import type { LLMTask, AITask, AIChannel, ModelTier, ModelCapabilities } from './llmTypes';

// ════════════════════════════════════════════════
// ▸ DEFAULT MODEL — change this ONE line to swap
// ════════════════════════════════════════════════
export const DEFAULT_LLM_MODEL = 'gpt-5.6-terra';

// ════════════════════════════════════════════════
// ▸ PER-TASK MODEL OVERRIDES
// ════════════════════════════════════════════════
// Two tiers: GPT-5.6 Sol for creative/complex structured output,
// GPT-5.6 Luna for extraction/classification (25x cheaper input).
// Updated 2026-09-28: gpt-4o (shut down Feb 2026) and gpt-4.1-nano (retires Oct 2026)
// replaced by the GPT-5.6 lineup — verified platform.openai.com/docs/deprecations.
export const TASK_MODELS: Partial<Record<LLMTask, string>> = {
    // ── TIER 1: GPT-5.6 Sol — Creative / Complex Structured Output ──
    // Excellent JSON adherence, strong reasoning.
    'story-writer':       'gpt-5.6-sol',    // Pass 1 — scene graph, beat sheet, story structure
    'screenplay':         'gpt-5.6-sol',    // Pass 2 — dialogue, screenplay formatting (was gpt-5.4; needs top FILMABILITY adherence — see screenplayBuilder.ts ACTION LINE RULES)
    'enricher':           'gpt-5.6-sol',    // Story enrichment — adds depth to scenes
    'narrator':           'gpt-5.6-sol',    // VO narration generation
    'shot-breakdown':     'gpt-5.6-sol',    // SLVD — sentence-level visual decomposition, strict JSON
    'cinematographer':    'gpt-5.6-sol',    // Shot planning — creative, structured output
    'open-thought':       'gpt-5.6-sol',    // Open Thought — creative collaborator, needs best model
    'continuity-eye':     'gpt-5.6-sol',    // AD continuity check — LOOKS at pictures (vision); judgment
    'develop-chat':       'gpt-5.6-sol',    // Develop chat — AD creative producer. Needs strong ---EXTRACT--- block adherence (Issue #36)

    // ── TIER 2: GPT-5.6 Luna — Extraction / Classification ──
    // $0.20/$1.20 per 1M tokens — reliable parsing, no creative intelligence needed.
    'bible-extractor':    'gpt-5.6-luna',  // Extract characters/locations/props from screenplay
    'vision-analyzer':    'gpt-5.6-luna',  // Analyze uploaded images
    'photo-analyzer':     'gpt-5.6-luna',  // Analyze event photos for narrative beats
    // Tier 1 — structured extraction from real-world document images needs the strong model.
    // The original nano routing failed for image input even though the architecture was
    // correct (April 2026 root cause analysis). Don't re-optimize to a cheaper tier without
    // re-running the manual E2E with a real-world document image (IMG_6877.jpg).
    'document-extractor': 'gpt-5.6-sol',
    'continuity':         'gpt-5.6-luna',  // Check continuity errors (classification)
    'continuity-fixer':   'gpt-5.6-luna',  // Suggest fixes for continuity issues
    'import-summary':     'gpt-5.6-luna',  // Logline + narrative summary from imported screenplay
    'import-enrich':      'gpt-5.6-luna',  // Enrich imported screenplay with missing context
    'general':            'gpt-5.6-luna',  // Fallback for misc tasks

    // ── Reconciliation: tasks in the AITask union not previously routed here. ──
    // Added so TASK_MODELS (OpenAI concrete ids) agrees with TASK_TIERS below for
    // every text task: standard→terra, economy→luna, flagship→sol.
    'beat-classifier':    'gpt-5.6-luna',  // economy — classification
    'condense-screenplay':'gpt-5.6-terra', // standard — balanced rewrite
    'redigest-scenes':    'gpt-5.6-terra', // standard — balanced re-parse
    'vo-writer':          'gpt-5.6-sol',   // flagship — creative VO
    'film-spell-check':   'gpt-5.6-terra', // standard — shootability JUDGMENT: needs reasoning, not creativity (route passes provider-only; tier picks the model)
};

// ════════════════════════════════════════════════
// ▸ TASK → CHANNEL  (which generation surface a task belongs to)
// ════════════════════════════════════════════════
// getModelPlan() reports only the 'text' channel; image/video tasks route through
// a different dispatch (studio-bridge image/video routers), not the LLM resolver.
export const TASK_CHANNELS: Record<AITask, Extract<AIChannel, 'text' | 'image' | 'video'>> = {
    // ── Text (LLM) ──
    'bible-extractor':    'text',
    'story-writer':       'text',
    'enricher':           'text',
    'narrator':           'text',
    'vision-analyzer':    'text',
    'continuity':         'text',
    'continuity-fixer':   'text',
    'cinematographer':    'text',
    'shot-breakdown':     'text',
    'beat-classifier':    'text',
    'screenplay':         'text',
    'condense-screenplay':'text',
    'redigest-scenes':    'text',
    'film-spell-check':   'text',
    'entity-extractor-v2':'text',
    'logline-writer':     'text',
    'document-extractor': 'text',
    'photo-analyzer':     'text',
    'import-enrich':      'text',
    'import-summary':     'text',
    'vo-writer':          'text',
    'open-thought':       'text',
    'continuity-eye':     'text',
    'ad-chat-summary':    'text',
    'technical-script':   'text',
    'technical-script-auto': 'text',
    'room-reader':        'text',
    'develop-chat':       'text',
    'training-caption':   'text',
    'general':            'text',
    // ── Image ──
    'world-builder':      'image',
    'storyboard-image':   'image',
    'hero-image':         'image',
    // ── Video ──
    'video-generation':   'video',
};

// ════════════════════════════════════════════════
// ▸ TASK → TIER  (our craft judgment — the portable routing intent)
// ════════════════════════════════════════════════
// A task declares ONLY its tier; the resolver maps (tier × active provider) → a
// concrete model (see model-tiers.ts TIER_MODELS). This is the SINGLE SOURCE OF
// TRUTH that a future AI call reads: add one line here (the task's tier) and it
// routes correctly on every provider with zero model-id knowledge at the call site.
//
// For OpenAI the concrete realization lives in TASK_MODELS above; the two AGREE
// (flagship↔sol, standard↔terra, economy↔luna) for every text task.
//
// Image/video tasks get 'standard' as a placeholder — they route through the
// studio-bridge image/video path, NOT this LLM resolver, and getModelPlan() omits
// them (channel !== 'text'). The tier is carried only for completeness/typing.
export const TASK_TIERS: Record<AITask, ModelTier> = {
    // ── flagship — creative / complex structured output (was Sol) ──
    'story-writer':       'flagship',
    'screenplay':         'flagship',
    'enricher':           'flagship',
    'narrator':           'flagship',
    'shot-breakdown':     'flagship',
    'cinematographer':    'flagship',
    'open-thought':       'flagship',
    'continuity-eye':     'flagship',
    'technical-script':   'flagship',  // Step 2 (2026-11-16): ONE read on import → Bible descriptions + technical script + presence (judgement work)
    'technical-script-auto': 'standard', // script-read-on-need (owner 2026-11-27): the app's own automatic read of changed scenes = middle tier
    'ad-chat-summary':    'economy',   // AD-M1: the app's ≤500-word summary of the older AD chat (cheapest model)
    'room-reader':        'flagship',  // "Read the room": LOOKS at the set's panorama + height map, places landmarks in metres (t_6e5c9cf8)
    'develop-chat':       'flagship',
    'document-extractor': 'flagship', // real-world document images need the strong model (April 2026 RCA)
    'vo-writer':          'flagship',
    // ── standard — balanced workhorse (was Terra) ──
    'training-caption':   'standard',  // 2026-11-19: Usage label only — the route runs Lightricks' own model (owner pick = brain), never this tier
    'condense-screenplay':'standard',
    'redigest-scenes':    'standard',
    'film-spell-check':   'standard',  // shootability judgment — reasoning over creativity
    'entity-extractor-v2':'standard',  // Pass-2 per-entity semantic extraction — needs nuance
    'logline-writer':     'standard',  // faithful logline from screenplay
    // ── economy — high-volume extraction / classification (was Luna) ──
    'bible-extractor':    'economy',
    'vision-analyzer':    'economy',
    'photo-analyzer':     'economy',
    'continuity':         'economy',
    'continuity-fixer':   'economy',
    'import-summary':     'economy',
    'import-enrich':      'economy',
    'beat-classifier':    'economy',
    'general':            'economy',
    // ── image/video: placeholder tier; routed elsewhere, omitted from getModelPlan ──
    'world-builder':      'standard',
    'storyboard-image':   'standard',
    'hero-image':         'standard',
    'video-generation':   'standard',
};

// ════════════════════════════════════════════════
// ▸ MODEL CAPABILITY MAP
// ════════════════════════════════════════════════
// Explicit capabilities — no string hacks.
// Add new models here when they arrive.
const MODEL_CAPS: Record<string, ModelCapabilities> = {
    'gpt-5': {
        usesMaxCompletionTokens: true,
        supportsTemperature: false,
        supportsJsonMode: true,
    },
    'gpt-5.4': {
        usesMaxCompletionTokens: true,   // GPT-5.4 uses max_completion_tokens, not max_tokens
        supportsTemperature: true,
        supportsJsonMode: true,
    },
    // GPT-5.6 lineup (Sol/Terra/Luna) + 5.5 — all use max_completion_tokens.
    // Prefix inference below covers 'gpt-5.6-sol/terra/luna' via the 'gpt-5.6' key.
    // supportsTemperature: false — verified live 2026-10-12: gpt-5.6-terra returns
    // 400 "Unsupported value: 'temperature' does not support 0.2 with this model.
    // Only the default (1) value is supported." Matches the GPT-5.6/6 migration
    // guide (developers.openai.com/api/docs/guides/latest-model): "When reasoning
    // effort is not none, remove temperature, top_p, and top_logprobs." Mirrors
    // openai-llm.ts manifest's per-model supportsTemperature flag.
    'gpt-5.6': {
        usesMaxCompletionTokens: true,
        supportsTemperature: false,
        supportsJsonMode: true,
    },
    'gpt-5.5': {
        usesMaxCompletionTokens: true,
        supportsTemperature: true,
        supportsJsonMode: true,
    },
    'o1': {
        usesMaxCompletionTokens: true,
        supportsTemperature: false,
        supportsJsonMode: false,
    },
    'o3': {
        usesMaxCompletionTokens: true,
        supportsTemperature: false,
        supportsJsonMode: true,
    },
};

/**
 * Get model capabilities — checks explicit map first, then infers from name prefix.
 * Fallback: assume classic API behavior (max_tokens + temperature).
 */
export function getModelCapabilities(model: string): ModelCapabilities {
    // Exact match
    if (MODEL_CAPS[model]) return MODEL_CAPS[model];

    // Prefix-based inference for versioned models (e.g., 'gpt-5-2025-08-06')
    for (const [key, caps] of Object.entries(MODEL_CAPS)) {
        if (model.startsWith(key)) return caps;
    }

    // Safe fallback: assume classic API behavior
    return {
        usesMaxCompletionTokens: false,
        supportsTemperature: true,
        supportsJsonMode: true,
    };
}

/**
 * Resolve which model to use: explicit model > task routing > default
 */
export function resolveModel(opts: { model?: string; task?: LLMTask }): string {
    if (opts.model) return opts.model;
    if (opts.task && TASK_MODELS[opts.task]) return TASK_MODELS[opts.task]!;
    return DEFAULT_LLM_MODEL;
}
