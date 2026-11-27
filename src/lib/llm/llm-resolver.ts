/* ─── LLM Gateway — Multi-Provider Resolver ─── */
/* Resolves which LLM provider + model to use based on available keys and user preference. */
/* BYOK invariant: keys come ONLY from the user, per request. No env fallback. */

import type { LLMProvider, LLMKeyBag, AITask } from './llmTypes';
import type { LLMAdapter } from './llm-adapters';
import { getAdapter } from './llm-adapters';
import { LLMError } from './llmNormalize';
import { currentBrain } from '@/lib/studio-bridge/retired-models';
import type { ModelTier } from './model-tiers';
import {
    DEFAULT_MODELS,
    getKeyForProvider,
    getModelTier,
    resolveTierModel,
    resolveModelForTask,
    pickFalModelForTask,
} from './model-tiers';

// ════════════════════════════════════════════════
// ▸ PROVIDER PRIORITY TABLE
// ════════════════════════════════════════════════
// Owner-set order (2026-06): OpenAI (ChatGPT) is the DEFAULT. When the user has no
// explicit brain pick, this decides — and crucially, auto-resolve below falls through
// to whatever key they DO have, so a Google-only user runs on Gemini automatically.
// 'fal' sits LAST among cloud providers (t_18de244f "Brain via fal.ai"): a direct or
// OpenRouter key always wins unchanged; Auto only reaches fal when the user holds
// ONLY a fal key.
const PROVIDER_PRIORITY: LLMProvider[] = ['openai', 'anthropic', 'google', 'openrouter', 'fal'];

// ════════════════════════════════════════════════
// ▸ RESOLVED RESULT
// ════════════════════════════════════════════════
export interface ResolvedLLM {
    provider: LLMProvider;
    model: string;
    key: string;
    adapter: LLMAdapter;
}

// ════════════════════════════════════════════════
// ▸ resolveLLM() — THE RESOLVER
// ════════════════════════════════════════════════
/**
 * Resolve which LLM provider, model, and adapter to use.
 *
 * Resolution algorithm:
 * 1. If brain is set (e.g. "google:gemini-3.6-flash") and reachable → use it
 * 2. If provider is explicitly set and reachable → use it with default model
 * 3. Pick highest-priority reachable provider from the priority table
 * 4. If no provider reachable → throw MISSING_KEY error
 *
 * Model selection:
 * - Explicit model override → use it
 * - Task-based routing → map OpenAI model tier to provider equivalent
 * - Fallback → provider default
 */
export function resolveLLM(
    keys: LLMKeyBag,
    opts?: {
        brain?: string;
        provider?: LLMProvider;
        task?: AITask;
        model?: string;
        /** Phase-2 forward hook: redirect a tier's backing model (3 knobs, never 18). */
        tierOverrides?: Partial<Record<ModelTier, string>>;
    },
): ResolvedLLM {
    // ── 1. Explicit brain pick: "provider:model" ──
    // RETIRED-MODELS-SWAP: a saved retired brain runs its maker's replacement (retired-models.ts).
    const pickedBrain = currentBrain(opts?.brain).brain;
    if (pickedBrain) {
        // Split on the FIRST colon only — the model half may itself contain a
        // colon (e.g. Ollama tags like "ollama:muse:latest").
        const sep = pickedBrain.indexOf(':');
        const brainProvider = sep === -1 ? pickedBrain : pickedBrain.slice(0, sep);
        const brainModel = sep === -1 ? undefined : pickedBrain.slice(sep + 1);
        const provider = brainProvider as LLMProvider;
        const key = getKeyForProvider(keys, provider);
        if (key) {
            return {
                provider,
                model: brainModel || DEFAULT_MODELS[provider],
                key,
                adapter: getAdapter(provider),
            };
        }
        // Brain pick requested but no key for that provider — fall through to auto
    }

    // ── 2. Explicit provider override ──
    if (opts?.provider) {
        const key = getKeyForProvider(keys, opts.provider);
        if (key) {
            const model = resolveModelForProvider(opts.provider, opts);
            return {
                provider: opts.provider,
                model,
                key,
                adapter: getAdapter(opts.provider),
            };
        }
        // Explicit provider but no key — fall through to auto
    }

    // ── 3. Auto-resolve: highest-priority reachable DIRECT/OpenRouter provider ──
    // 'fal' is deliberately NOT in this walk — it is a fallback ROUTE for a maker,
    // never a provider that out-competes a maker's own direct key (t_18de244f step 3).
    const DIRECT_PROVIDER_PRIORITY = PROVIDER_PRIORITY.filter(p => p !== 'fal');
    for (const provider of DIRECT_PROVIDER_PRIORITY) {
        const key = getKeyForProvider(keys, provider);
        if (key) {
            const model = resolveModelForProvider(provider, opts);
            return {
                provider,
                model,
                key,
                adapter: getAdapter(provider),
            };
        }
    }

    // ── 3b. fal-only fallback (t_18de244f step 3, owner amendment 2026-11-03) ──
    // No direct/OpenRouter key reachable, but a fal key is: Auto picks the SAME
    // per-task MAKER it would pick with direct keys (Claude/GPT/Gemini — default
    // openai-first), just routed through fal. Never Claude-only.
    const falKey = getKeyForProvider(keys, 'fal');
    if (falKey) {
        const model = opts?.model || pickFalModelForTask(opts?.task);
        return {
            provider: 'fal',
            model,
            key: falKey,
            adapter: getAdapter('fal'),
        };
    }

    // ── 4. Free-to-use fallback: local Ollama, if enabled ──
    // No cloud key? If the user installed a local model (Settings sets
    // ollamaBaseUrl), run the AD locally instead of failing. This is the
    // free-by-procedure guarantee.
    if (keys.ollamaBaseUrl) {
        return {
            provider: 'ollama',
            model: resolveModelForProvider('ollama', opts),
            key: keys.ollamaBaseUrl,
            adapter: getAdapter('ollama'),
        };
    }

    // ── 5. No provider reachable ──
    throw new LLMError(
        'No AI configured. Go to Settings → add an OpenAI, Google, Anthropic, ' +
        'OpenRouter, or fal.ai key, or install the free Local (Ollama) model.',
        { code: 'MISSING_KEY' },
    );
}

// ════════════════════════════════════════════════
// ▸ MODEL RESOLUTION PER PROVIDER
// ════════════════════════════════════════════════
function resolveModelForProvider(
    provider: LLMProvider,
    opts?: { model?: string; task?: AITask; tierOverrides?: Partial<Record<ModelTier, string>> },
): string {
    // Explicit model override — use it directly (may be provider-specific).
    // If it's an OpenAI model requested on a non-OpenAI provider, map by inferred
    // tier → that provider's model (tier is the portable intent).
    if (opts?.model) {
        if (provider !== 'openai' && isOpenAIModel(opts.model)) {
            const tier = getModelTier(opts.model);
            return resolveTierModel(provider, tier, opts.tierOverrides);
        }
        return opts.model;
    }

    // Task-based routing — resolve via TASK_TIERS × provider (OpenAI keeps its
    // concrete TASK_MODELS realization). See model-tiers.resolveModelForTask.
    if (opts?.task) {
        return resolveModelForTask(provider, opts.task, opts?.tierOverrides);
    }

    return DEFAULT_MODELS[provider];
}

function isOpenAIModel(model: string): boolean {
    return model.startsWith('gpt-') || model.startsWith('o1') || model.startsWith('o3');
}

// ════════════════════════════════════════════════
// ▸ UTILITY: Build LLMKeyBag from legacy apiKey
// ════════════════════════════════════════════════
/**
 * Build an LLMKeyBag from opts, handling backward compat.
 * If llmKeys is provided, use it. Otherwise treat apiKey as openaiKey.
 */
export function buildLLMKeyBag(opts: { apiKey?: string; llmKeys?: LLMKeyBag }): LLMKeyBag {
    if (opts.llmKeys) return opts.llmKeys;
    if (opts.apiKey) return { openaiKey: opts.apiKey };
    return {};
}
