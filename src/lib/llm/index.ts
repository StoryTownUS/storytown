/* ─── AI Operations — Public API ─── */
/* Clean re-exports. All code imports from '@/lib/llm' */

// Types — LLM specific
export type {
    LLMProvider,
    LLMTask,
    AIChannel,
    AITask,
    ModelCapabilities,
    NormalizedLLMResponse,
    GenerateTextOptions,
} from './llmTypes';

// Types — Unified AI Logger
export type {
    AICallLog,
    LLMCallLog,       // backward compat alias
    TaskStats,
    AggregatedStats,
    NormalizedErrorCode,
} from './llmLogger';

// Models & Capabilities
export {
    DEFAULT_LLM_MODEL,
    TASK_MODELS,
    TASK_TIERS,
    TASK_CHANNELS,
    getModelCapabilities,
    resolveModel,
} from './llmModels';

// Model Tier System — the single source of truth for the Settings "Models" view
export {
    TIER_LABELS,
    TIER_MODELS,
    ULTRA_MODELS,
    MODEL_LABELS,
    DEFAULT_MODELS,
    PROVIDER_PRIORITY,
    getKeyForProvider,
    selectProvider,
    getModelTier,
    resolveTierModel,
    resolveModelForTask,
    getModelPlan,
} from './model-tiers';
export type { ModelTier, TaskModelPlanRow } from './model-tiers';

// Response Normalization & Errors
export {
    extractLLMResponse,
    LLMError,
    extractJSON,
} from './llmNormalize';
export type { LLMErrorCode } from './llmNormalize';

// Transport — the main entry points
export {
    getLLMKey,
    buildLLMParams,
    generateText,
} from './llmClient';

// Activity Logger — unified across channels
export {
    recordAICall,
    recordCall,      // backward compat
    getAILogs,
    getLogs,          // backward compat
    getAIStats,
    getStats,         // backward compat
    clearLogs,
    normalizeErrorCode,
} from './llmLogger';

// Pricing — all channels
export {
    estimateCost,
    estimateImageCost,
    estimateVideoCost,
    formatCost,
    TASK_DISPLAY_NAMES,
    CHANNEL_DISPLAY,
} from './llmPricing';
