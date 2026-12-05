/* ─── AI Operations — Centralized Types ─── */
/* Types shared across the AI infrastructure layer. */

// ════════════════════════════════════════════════
// ▸ CHANNEL — what kind of AI generation
// ════════════════════════════════════════════════
export type AIChannel = 'text' | 'image' | 'video' | 'voice' | 'sfx' | 'music' | 'lipsync' | 'perf-transfer' | 'segment' | 'upscale-image' | 'upscale-video';

// ════════════════════════════════════════════════
// ▸ TASK — product-level intent (not route name)
// ════════════════════════════════════════════════
export type AITask =
    // Text tasks (LLM agents)
    | 'bible-extractor'
    | 'entity-extractor-v2'   // Bible deep-extraction Pass 2 (per-entity semantic)
    | 'logline-writer'        // Generate a faithful logline from a screenplay
    | 'story-writer'
    | 'enricher'
    | 'narrator'
    | 'vision-analyzer'
    | 'continuity'
    | 'continuity-fixer'
    | 'film-spell-check'       // Shootability validation (cheap classification)
    | 'cinematographer'
    | 'shot-breakdown'
    | 'beat-classifier'
    | 'screenplay'
    | 'condense-screenplay'
    | 'redigest-scenes'
    | 'document-extractor'
    | 'photo-analyzer'
    | 'import-enrich'
    | 'import-summary'
    | 'vo-writer'
    | 'open-thought'
    | 'continuity-eye'
    | 'ad-chat-summary'
    | 'technical-script'
    | 'technical-script-auto'
    | 'room-reader'
    | 'develop-chat'
    | 'training-caption'      // Training Studio "Caption all (AI)": Gemini watches one clip with its sound → a draft caption
    // Image tasks
    | 'world-builder'
    | 'storyboard-image'
    | 'hero-image'
    // Video tasks
    | 'video-generation'
    // Catch-all
    | 'general';

// Backward compat alias
export type LLMTask = AITask;

// ════════════════════════════════════════════════
// ▸ MODEL TIER — the portable routing vocabulary
// ════════════════════════════════════════════════
// A task declares which tier it needs; the resolver maps (tier × provider) → model.
// Defined here (shared types) so both llmModels and model-tiers can reference it
// without a circular import. See model-tiers.ts for the TIER_MODELS matrix.
export type ModelTier = 'flagship' | 'standard' | 'economy';

// ─── Provider Abstraction ───
export type LLMProvider = 'openai' | 'google' | 'anthropic' | 'openrouter' | 'fal' | 'ollama';

// ─── Model Capabilities ───
export interface ModelCapabilities {
    /** GPT-5/o1/o3 use max_completion_tokens instead of max_tokens */
    usesMaxCompletionTokens: boolean;
    /** GPT-5 does not support custom temperature */
    supportsTemperature: boolean;
    /** Whether the model supports response_format: json_object */
    supportsJsonMode: boolean;
}

// ─── Normalized Response ───
export interface NormalizedLLMResponse {
    /** The extracted text content */
    text: string | null;
    /** Raw API response for debugging */
    raw: unknown;
    /** Why the model stopped (e.g., 'stop', 'length') */
    finishReason?: string | null;
    /** Brain: Auto moved on (the first brain is out of credits / bad key / no access): the plain line to show. */
    switched?: string;
    /** Usage metadata for client-side recording (auto-populated by generateText) */
    _usage?: {
        channel: 'text';
        task: string;
        provider: string;
        model: string;
        latencyMs: number;
        estimatedCost: number;
        success: boolean;
    };
}

// ─── LLM Key Bag (multi-provider) ───
export interface LLMKeyBag {
    openaiKey?: string;
    googleKey?: string;
    anthropicKey?: string;
    openrouterKey?: string;
    /** fal.ai API key — ALSO drives llm-chat/llm-vision via the fal-llm manifest
     *  (t_18de244f): "Brain via fal.ai", one key for Claude/GPT/Gemini when the
     *  user holds no direct/OpenRouter key. */
    falKey?: string;
    /** Optional local Ollama base URL (default http://localhost:11434). Presence enables local. */
    ollamaBaseUrl?: string;
}

// ─── Generate Text Options ───
export interface GenerateTextOptions {
    /** API key — takes priority over env var (backward compat: treated as OpenAI key) */
    apiKey?: string;
    /** Multi-provider key bag — preferred over single apiKey */
    llmKeys?: LLMKeyBag;
    /** Explicit brain pick from Brain Picker (e.g. "google:gemini-3.6-flash") */
    brain?: string;
    /** LLM provider (default: auto-resolved from keys) */
    provider?: LLMProvider;
    /** Task for per-task model routing */
    task?: AITask;
    /** Explicit model override (skips task routing) */
    model?: string;
    /** Phase-2 tier→model overrides (forward hook; unused today) */
    tierOverrides?: Partial<Record<ModelTier, string>>;
    /** System prompt */
    system?: string;
    /** User prompt — string or content array (for vision) */
    prompt: string | unknown[];
    /** Max tokens for completion */
    maxTokens?: number;
    /** Temperature (ignored if model doesn't support it) */
    temperature?: number;
    /** Enable JSON output mode */
    jsonMode?: boolean;
    /**
     * Opt-in escape hatch: when true, a length cut-off (finishReason
     * length/max_tokens/MAX_TOKENS) with non-empty text is returned to the
     * caller as-is instead of throwing LLMError('CUT_OFF'). Default false —
     * per the house rule (ai-reply-limits-audit.md), a cut-off is loud by
     * default; only a caller that genuinely wants partial text (e.g. a
     * future auto-continue) should set this.
     */
    allowPartialOnCutoff?: boolean;
    /** Request timeout in ms (default: 120000) */
    timeoutMs?: number;
    /** NextRequest — enables Supabase usage recording via the user's JWT (MGP FINISH) */
    request?: import('next/server').NextRequest;
}

