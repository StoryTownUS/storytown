/* ─── LLM Gateway — Model Tier System ─── */
/* THE portable vocabulary between AI tasks and the resolver.                       */
/*                                                                                  */
/* A TASK declares which TIER it needs (our craft judgment — the user never sets    */
/* this per task). The resolver maps (tier × active provider) → a concrete model.   */
/* This generalizes the old 2-tier Sol/Luna split to a named 3-tier system.         */
/*                                                                                  */
/* PURITY: this module is safe to import from a React CLIENT component. No fetch,    */
/* no process.env, no Node-only imports (fs/child_process/sharp). getModelPlan()    */
/* reads ONLY the passed keyBag (BYOK) and never throws on a missing key.           */

import type { LLMProvider, LLMKeyBag, AITask, ModelTier } from './llmTypes';
import { TASK_MODELS, TASK_TIERS, TASK_CHANNELS } from './llmModels';
import { getLLMPricing, TASK_DISPLAY_NAMES } from './llmPricing';

// ════════════════════════════════════════════════
// ▸ TIER TYPE  (defined in llmTypes to avoid a circular import; re-exported here)
// ════════════════════════════════════════════════
export type { ModelTier } from './llmTypes';

/** Human labels for the tiers (UI-facing). */
export const TIER_LABELS: Record<ModelTier, string> = {
    flagship: 'Flagship',
    standard: 'Standard',
    economy:  'Economy',
};

// ════════════════════════════════════════════════
// ▸ OpenRouter id conversion  (direct maker id → the id fal.ai's OpenRouter-router
//   proxy expects: `<maker>/<id>`). Anthropic's direct ids use dashed version
//   numbers (claude-opus-5-5); OpenRouter's namespace uses dots (claude-opus-5.5)
//   — verified against the ids Axon live-tested 2026-11-03 (claude-sonnet-5.5,
//   claude-opus-5.5). OpenAI/Google direct ids already match OpenRouter's form.
// ════════════════════════════════════════════════
export function toFalModelId(maker: 'openai' | 'anthropic' | 'google', directId: string): string {
    if (maker === 'anthropic') {
        return `anthropic/${directId.replace(/-(\d+)-(\d+)$/, '-$1.$2')}`;
    }
    return `${maker}/${directId}`;
}

// ════════════════════════════════════════════════
// ▸ TIER × PROVIDER MATRIX  (tier → concrete model id)
// ════════════════════════════════════════════════
// Every id below is either present in a studio-bridge LLM manifest or doc-verified
// live 2026-09-28. Ids confirmed by headdev + reviewed/corrected by the owner.
//   OpenAI:    Sol/Terra/Luna — mirrors studio-bridge openai-llm.ts + platform.openai.com/docs/pricing
//   Google:    ai.google.dev/gemini-api/docs/models (+ /deprecations)
//   Anthropic: platform.claude.com/docs/en/models/overview
//   OpenRouter: openrouter.ai/models (Llama 4 family)
const OPENAI_TIERS: Record<ModelTier, string> = {
    flagship: 'gpt-5.6-sol',    // creative / complex structured output
    standard: 'gpt-5.6-terra',  // balanced workhorse
    economy:  'gpt-5.6-luna',   // high-volume extraction / classification
};
const GOOGLE_TIERS: Record<ModelTier, string> = {
    // gemini-3.5-pro is NOT yet callable (Google slipped it) — 3.1 Pro (preview) is the
    // real flagship id. VERIFY still current at build time: ai.google.dev/gemini-api/docs/models
    flagship: 'gemini-3.1-pro-preview',
    standard: 'gemini-3.6-flash',       // GA workhorse — RETIRED-MODELS-SWAP 2026-11-24: Google routes 3.5 Flash here (aistudio.google.com/docs/deprecations)
    economy:  'gemini-3.5-flash-lite',  // GA, cost-effective, high-volume
};
const ANTHROPIC_TIERS: Record<ModelTier, string> = {
    // platform.claude.com/docs/en/models/overview (Sept 2026)
    flagship: 'claude-opus-5-5',    // Claude Opus 5.5 ($4/$20) — recommended default
    standard: 'claude-sonnet-5-5',  // Claude Sonnet 5.5 ($2/$10) — replaces stale claude-sonnet-4-6
    economy:  'claude-haiku-4-5',   // Claude Haiku 4.5 ($1/$5) — clean alias, not the dated form
};

export const TIER_MODELS: Record<LLMProvider, Record<ModelTier, string>> = {
    openai: OPENAI_TIERS,
    google: GOOGLE_TIERS,
    anthropic: ANTHROPIC_TIERS,
    openrouter: {
        flagship: 'meta-llama/llama-4-maverick',
        standard: 'meta-llama/llama-4-maverick',
        economy:  'meta-llama/llama-4-scout',
    },
    // fal.ai — "Brain via fal.ai" (t_18de244f): proxies OpenRouter's router at
    // fal.run/openrouter/router/openai/v1/chat/completions. DERIVED from the same
    // *_TIERS tables above (one source) via toFalModelId — never a hand copy.
    // Fixed card: 2026-11-03 Axon live test found the OLD hand-copied ids
    // (claude-sonnet-4.6, gpt-4.1, gemini-2.5-flash) stale enough to break the AD's
    // honesty check. One maker per tier mirrors the old tier shape; the maker picked
    // per tier is arbitrary diversity, not a ranking — Auto's real per-task/per-maker
    // pick lives in pickFalModelForTask() below, which always resolves through the
    // SAME *_TIERS tables, never through this fixed-maker-per-tier shortcut.
    fal: {
        flagship: toFalModelId('anthropic', ANTHROPIC_TIERS.flagship),
        standard: toFalModelId('openai', OPENAI_TIERS.standard),
        economy:  toFalModelId('google', GOOGLE_TIERS.economy),
    },
    ollama: {
        // Local models are $0 / BYO-hardware; single local model serves every tier.
        flagship: 'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M',
        standard: 'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M',
        economy:  'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M',
    },
};

// ════════════════════════════════════════════════
// ▸ OPTIONAL "ULTRA" MODELS  (Phase-2 opt-in, NOT a default tier)
// ════════════════════════════════════════════════
// A mythos-class model ABOVE flagship, with prompt-rerouting safeguards. Never a
// default; surfaced only as an opt-in the user can select via a future tier override.
// Exported for the forward hook — intentionally unused by the resolver today.
export const ULTRA_MODELS: Partial<Record<LLMProvider, string>> = {
    anthropic: 'claude-fable-5-1',   // Claude Fable 5.1 ($10/$50)
};

// ════════════════════════════════════════════════
// ▸ HUMAN MODEL LABELS  (id → display name; falls back to the id)
// ════════════════════════════════════════════════
export const MODEL_LABELS: Record<string, string> = {
    'gpt-5.6-sol':                              'GPT-5.6 Sol',
    'gpt-5.6-terra':                            'GPT-5.6 Terra',
    'gpt-5.6-luna':                             'GPT-5.6 Luna',
    'gemini-3.1-pro-preview':                   'Gemini 3.1 Pro (preview)',
    'gemini-3.6-flash':                         'Gemini 3.6 Flash',
    'gemini-3.5-flash-lite':                    'Gemini 3.5 Flash Lite',
    'claude-opus-5-5':                          'Claude Opus 5.5',
    'claude-sonnet-5-5':                        'Claude Sonnet 5.5',
    'claude-haiku-4-5':                         'Claude Haiku 4.5',
    'claude-fable-5-1':                         'Claude Fable 5.1',
    'meta-llama/llama-4-maverick':              'Llama 4 Maverick',
    'meta-llama/llama-4-scout':                 'Llama 4 Scout',
    // fal.ai (via fal.run/openrouter/router) twins — 2026-11-03 Axon live test: SAME
    // current ids as the direct manifests, OpenRouter id form (toFalModelId). Never
    // hand-copy a stale id here again (card: fal brain = same current models as direct keys).
    'openai/gpt-5.6-sol':                       'GPT-5.6 Sol (via fal.ai)',
    'openai/gpt-5.6-terra':                     'GPT-5.6 Terra (via fal.ai)',
    'openai/gpt-5.6-luna':                      'GPT-5.6 Luna (via fal.ai)',
    'anthropic/claude-opus-5.5':                'Claude Opus 5.5 (via fal.ai)',
    'anthropic/claude-sonnet-5.5':              'Claude Sonnet 5.5 (via fal.ai)',
    'anthropic/claude-haiku-4.5':               'Claude Haiku 4.5 (via fal.ai)',
    'google/gemini-3.1-pro-preview':            'Gemini 3.1 Pro preview (via fal.ai)',
    'google/gemini-3.6-flash':                  'Gemini 3.6 Flash (via fal.ai)',
    'google/gemini-3.5-flash-lite':             'Gemini 3.5 Flash Lite (via fal.ai)',
    'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M': 'Hermes 4 14B (local)',
};

// ════════════════════════════════════════════════
// ▸ DEFAULT MODEL PER PROVIDER  (no task, no override)
// ════════════════════════════════════════════════
export const DEFAULT_MODELS: Record<LLMProvider, string> = {
    openai:     TIER_MODELS.openai.standard,
    google:     TIER_MODELS.google.standard,
    anthropic:  TIER_MODELS.anthropic.standard,
    openrouter: TIER_MODELS.openrouter.flagship,
    fal:        TIER_MODELS.fal.flagship,
    ollama:     TIER_MODELS.ollama.standard,
};

// ════════════════════════════════════════════════
// ▸ PROVIDER SELECTION  (pure; mirrors resolveLLM's provider pick)
// ════════════════════════════════════════════════
// Owner-set order (2026-06): OpenAI is the default; auto-resolve falls through to
// whatever key the user DOES have, so a Google-only user runs on Gemini automatically.
// 'fal' sits LAST among cloud providers (t_18de244f): a direct/OpenRouter key always
// wins unchanged; Auto only reaches fal when the user holds ONLY a fal key.
export const PROVIDER_PRIORITY: LLMProvider[] = ['openai', 'anthropic', 'google', 'openrouter', 'fal'];

// ════════════════════════════════════════════════
// ▸ PER-TIER PROVIDER PREFERENCE  (multi-key users only, no brain picked)
// ════════════════════════════════════════════════
// Optional override of PROVIDER_PRIORITY for a specific tier. Used ONLY when the
// user holds more than one reachable key and did not pick an explicit brain —
// resolveManifestLLM's auto-resolve step (3) consults this before falling back to
// manifest.priority. A single-key user always gets their own provider regardless.
// the owner confirmed (2026-10-12): Gemini Flash gives the best Film Spell-Check
// judgments, so 'standard' prefers google first. Every other tier is left on
// manifest priority (no behaviour change) by omitting it from this map.
export const TIER_PROVIDER_PREFERENCE: Partial<Record<ModelTier, LLMProvider[]>> = {
    standard: ['google', 'anthropic', 'openai', 'openrouter'],
};

// ════════════════════════════════════════════════
// ▸ FAL MAKER ROUTING  (t_18de244f step 3, owner amendment 2026-11-03)
// ════════════════════════════════════════════════
// "with a fal key, Claude AND GPT AND Gemini must all be available via fal.ai —
// in the brain menu AND to Auto. Auto makes the SAME per-task choice it makes
// with direct keys (any maker), routed through fal when that maker's direct key
// is missing; a direct key for a maker still wins for that maker." This is ONLY
// consulted when the user holds NO direct/OpenRouter key (see resolveLLM step 3b
// / resolveManifestLLM step 3a) — it never out-competes an existing direct key.

/** Direct, maker-held providers — excludes the gateways (openrouter, fal) and local (ollama). */
export const DIRECT_MAKERS: LLMProvider[] = ['openai', 'anthropic', 'google'];

// One representative (flagship-tier) model id per maker, routed via fal — DERIVED
// from TIER_MODELS (one source), not hand-copied. Kept for "which makers are
// fal-routable" checks / UI; pickFalModelForTask below resolves the REAL per-task
// tier through TIER_MODELS directly, so Auto's fal pick always matches the direct
// pick for that task's tier, not just the flagship default.
export const FAL_MODEL_BY_MAKER: Partial<Record<LLMProvider, string>> = {
    anthropic: toFalModelId('anthropic', TIER_MODELS.anthropic.flagship),
    openai: toFalModelId('openai', TIER_MODELS.openai.flagship),
    google: toFalModelId('google', TIER_MODELS.google.flagship),
};

// Owner amendment 2026-11-03 ("fal brain: cost icon + cheaper Auto"): a flagship
// call via fal.ai runs ~$.40/msg — too costly for ordinary use. fal-only Auto no
// longer mirrors the task's own tier; it is PINNED to 'standard' regardless of
// task, with this fixed maker order. Never task-dependent again — if a cheaper/
// pricier default is wanted later, change FAL_ONLY_AUTO_TIER / _MAKER_ORDER here,
// not per-call-site.
const FAL_ONLY_AUTO_TIER: ModelTier = 'standard';
const FAL_ONLY_AUTO_MAKER_ORDER: ReadonlyArray<'anthropic' | 'google' | 'openai'> = ['anthropic', 'google', 'openai'];

/**
 * fal-only Auto (owner 2026-11-03: "$.40 per call is very expensive… do we need that for most use? no").
 * Through fal there is no cheap direct price, so Auto NEVER picks a flagship: a flagship task steps DOWN to
 * the mid tier (Claude Sonnet first, then Gemini, then GPT — owner-set order). Standard and economy tasks keep
 * the same per-task pick the direct keys make (never stepped UP). The director can still pick any model by hand.
 */
export function pickFalModelForTask(task?: AITask): string {
    return pickFalModelForTier(task ? (TASK_TIERS[task] ?? 'flagship') : 'flagship');
}

/** The same fal-only Auto rule, for a caller that already knows its TIER (the AD brain — ad-brain-tiers.ts). */
export function pickFalModelForTier(taskTier: ModelTier): string {
    if (taskTier === 'flagship') {
        const maker = FAL_ONLY_AUTO_MAKER_ORDER.find(m => TIER_MODELS[m]?.[FAL_ONLY_AUTO_TIER]) ?? 'anthropic';
        return toFalModelId(maker, TIER_MODELS[maker][FAL_ONLY_AUTO_TIER]);
    }
    let makerOrder: LLMProvider[] = [...DIRECT_MAKERS];
    const preference = TIER_PROVIDER_PREFERENCE[taskTier];
    if (preference) {
        const fromTier = preference.filter((p): p is LLMProvider => (DIRECT_MAKERS as readonly LLMProvider[]).includes(p));
        makerOrder = [...fromTier, ...DIRECT_MAKERS.filter(m => !fromTier.includes(m))];
    }
    const maker = (makerOrder.find(m => TIER_MODELS[m]?.[taskTier]) ?? 'anthropic') as 'openai' | 'anthropic' | 'google';
    return toFalModelId(maker, TIER_MODELS[maker][taskTier]);
}

/** Which key-bag field backs a provider. Ollama's base URL acts as its "key". */
export function getKeyForProvider(keys: LLMKeyBag, provider: LLMProvider): string | undefined {
    switch (provider) {
        case 'openai':      return keys.openaiKey;
        case 'google':      return keys.googleKey;
        case 'anthropic':   return keys.anthropicKey;
        case 'openrouter':  return keys.openrouterKey;
        case 'fal':         return keys.falKey;
        case 'ollama':      return keys.ollamaBaseUrl;
    }
}

/**
 * Select the active provider from the key bag: explicit override (if reachable),
 * else highest-priority reachable cloud provider, else local Ollama, else null.
 * Never throws — reporting-safe.
 */
export function selectProvider(
    keys: LLMKeyBag,
    opts?: { provider?: LLMProvider },
): LLMProvider | null {
    if (opts?.provider && getKeyForProvider(keys, opts.provider)) return opts.provider;
    for (const provider of PROVIDER_PRIORITY) {
        if (getKeyForProvider(keys, provider)) return provider;
    }
    if (keys.ollamaBaseUrl) return 'ollama';
    return null;
}

// ════════════════════════════════════════════════
// ▸ TIER INFERENCE FROM A MODEL NAME
// ════════════════════════════════════════════════
/**
 * Infer a tier from a raw model id (used only for explicit-model-override tier
 * mapping across providers). Prefer TASK_TIERS over this string-sniff for tasks.
 *   economy:  nano / mini / lite / luna / haiku / scout
 *   standard: flash / sonnet / terra / small
 *   flagship: everything else (opus, sol, pro, maverick, …)
 * NOTE: 'lite' is checked before 'flash' so 'gemini-3.5-flash-lite' → economy.
 */
export function getModelTier(model: string): ModelTier {
    const m = model.toLowerCase();
    if (/nano|mini|lite|luna|haiku|scout/.test(m)) return 'economy';
    if (/flash|sonnet|terra|small/.test(m)) return 'standard';
    return 'flagship';
}

// ════════════════════════════════════════════════
// ▸ TIER → CONCRETE MODEL RESOLUTION
// ════════════════════════════════════════════════
/**
 * Resolve a tier to a concrete model id for a provider. A Phase-2 tierOverrides
 * map (3 knobs, never 18) can redirect a tier's backing model with zero call-site
 * changes — the forward hook. Left optional + honored here; unused today.
 */
export function resolveTierModel(
    provider: LLMProvider,
    tier: ModelTier,
    tierOverrides?: Partial<Record<ModelTier, string>>,
): string {
    return tierOverrides?.[tier] ?? TIER_MODELS[provider][tier];
}

/**
 * Resolve the model a TASK routes to on a given provider.
 * - OpenAI keeps its concrete TASK_MODELS realization (Sol/Terra/Luna ids).
 * - Every other provider routes via TASK_TIERS[task] → TIER_MODELS[provider][tier].
 * - Unknown task → provider default.
 */
export function resolveModelForTask(
    provider: LLMProvider,
    task: AITask,
    tierOverrides?: Partial<Record<ModelTier, string>>,
): string {
    // fal: ONE rule for every caller (AD route, llmClient, resolver) — pickFalModelForTask (flagship steps
    // down; owner 2026-11-03). Without this the AD route got TIER_MODELS.fal.flagship = Opus via fal.
    if (provider === 'fal' && !tierOverrides) return pickFalModelForTask(task);
    if (provider === 'openai') {
        const concrete = TASK_MODELS[task];
        if (concrete) return concrete;
    }
    const tier = TASK_TIERS[task];
    if (tier) return resolveTierModel(provider, tier, tierOverrides);
    return DEFAULT_MODELS[provider];
}

// ════════════════════════════════════════════════
// ▸ THE EXPOSURE API — single source of truth for the Settings "Models" view
// ════════════════════════════════════════════════
export interface TaskModelPlanRow {
    task: AITask;
    taskLabel: string;                // from TASK_DISPLAY_NAMES
    channel: 'text' | 'image' | 'video';
    tier: ModelTier;
    tierLabel: string;                // 'Flagship' | 'Standard' | 'Economy'
    provider: LLMProvider;            // the active/resolved provider
    model: string;                    // concrete resolved model id
    modelLabel: string;               // human name if known, else the id
    costPer1MInput: number | null;    // from llmPricing (null if unknown)
    costPer1MOutput: number | null;
}

/**
 * Read-only report of the model each TEXT task WOULD resolve to for the active
 * provider. PURE + BYOK: reads only the passed keyBag, never throws on a missing
 * key — returns [] so the UI can show an "add a key" empty state.
 *
 * @param keys  the user's key bag (never process.env)
 * @param opts.provider        force a specific provider (else auto-resolved)
 * @param opts.tierOverrides   Phase-2 forward hook (unused today)
 */
export function getModelPlan(
    keys: LLMKeyBag,
    opts?: { provider?: LLMProvider; tierOverrides?: Partial<Record<ModelTier, string>> },
): TaskModelPlanRow[] {
    const provider = selectProvider(keys, opts);
    if (!provider) return [];   // no reachable provider — UI shows empty / "add a key"

    // H-RT-10 (2026-11-13): the plan = what the LIVE writer door runs. With more than one direct key (and no forced
    // provider) resolveManifestLLM walks the tier's TIER_PROVIDER_PREFERENCE first — the plan said GPT (OpenAI, out of
    // credit) on the Film Check card while Google + OpenAI keys sent the standard tier to Gemini.
    const direct = (['openai', 'anthropic', 'google', 'openrouter'] as LLMProvider[]).filter((p) => getKeyForProvider(keys, p));
    const providerFor = (tier: ModelTier): LLMProvider => {
        const pref = TIER_PROVIDER_PREFERENCE[tier];
        if (opts?.provider || !pref || direct.length < 2) return provider;
        return pref.find((p) => direct.includes(p)) ?? provider;
    };
    const rows: TaskModelPlanRow[] = [];
    for (const task of Object.keys(TASK_TIERS) as AITask[]) {
        if (TASK_CHANNELS[task] !== 'text') continue;   // text channel only
        const tier = TASK_TIERS[task];
        const rowProvider = providerFor(tier);
        const model = resolveModelForTask(rowProvider, task, opts?.tierOverrides);
        const pricing = getLLMPricing(model);
        rows.push({
            task,
            taskLabel: TASK_DISPLAY_NAMES[task],
            channel: 'text',
            tier,
            tierLabel: TIER_LABELS[tier],
            provider: rowProvider,
            model,
            modelLabel: MODEL_LABELS[model] ?? model,
            costPer1MInput: pricing ? pricing.input : null,
            costPer1MOutput: pricing ? pricing.output : null,
        });
    }
    return rows;
}
