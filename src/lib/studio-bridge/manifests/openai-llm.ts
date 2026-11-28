/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: openai-llm
   
   Provider: OpenAI (LLM)
   Capabilities: llm-chat
   Auth: API key (OPENAI_API_KEY)
   
   MGP FINISH: Real requestTransformer / responseTransformer.
   route() dispatches LLM requests through this manifest.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    GenerationResult,
    LLMGenerationRequest,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';

async function validateKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) return { ok: false, reason: 'Key too short' };
    try {
        const res = await fetch('https://api.openai.com/v1/models', {
            headers: { 'Authorization': `Bearer ${key}` },
        });
        if (res.status === 401) return { ok: false, reason: 'Invalid API key' };
        if (res.status === 403) return { ok: false, reason: 'API key lacks permissions' };
        return { ok: true };
    } catch {
        return key.startsWith('sk-') || key.length > 30
            ? { ok: true, reason: 'Network error, accepted by format' }
            : { ok: false, reason: 'Network error during validation' };
    }
}

/** OpenAI's own reasoning reserve (reasoning guide). */
export const OPENAI_REASONING_ROOM = 25_000;

export const openaiLLMManifest: ProviderManifest = {
    id: 'openai-llm',
    name: 'OpenAI',
    organization: 'OpenAI',
    // useful-error-popups: the maker's own add-credits page — per developers.openai.com/api/docs/guides/error-codes (credit_balance_exhausted)
    billingUrl: 'https://platform.openai.com/settings/organization/billing',
    description: 'GPT-5.6 (Sol/Terra/Luna), GPT-5.4 — Writing, screenplay, chat.',

    brandColor: 'hsl(170, 55%, 42%)',

    capabilities: ['llm-chat', 'llm-vision'],
    priority: 1, // DEFAULT LLM — ChatGPT. Auto-resolve still falls through to whatever key the user has (Google-only → Gemini).

    resolutions: [],
    wireVerified: true,

    auth: {
        type: 'apiKey',
        envVar: 'OPENAI_API_KEY',
        clientField: 'openaiKey',
        signupUrl: 'https://platform.openai.com/api-keys',
        validate: validateKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Bearer ${key}` },
        }),
    },

    models: [
        // Tier models (must match TIER_MODELS.openai in model-tiers.ts so the LIVE
        // resolveManifestLLM path and getModelPlan() agree — see fix/wire-tiers-into-runtime).
        //
        // supportsTemperature: false on the whole GPT-5.6 lineup — verified live
        // 2026-10-12 against the real OpenAI API: gpt-5.6-terra returns
        // 400 "Unsupported value: 'temperature' does not support 0.2 with this
        // model. Only the default (1) value is supported." Docs:
        // https://developers.openai.com/api/docs/guides/latest-model (GPT-5.6/6
        // migration guide: "When reasoning effort is not none, remove temperature,
        // top_p, and top_logprobs"). GPT-5.6 always reasons, so always drop it.
        { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-5.6-sol', checkedAt: '2026-11-24', costPerUnit: 0.005, inputCostPerUnit: 5.00, outputCostPerUnit: 30.00, unit: 'per-1k-tokens', supportsTemperature: false },     // flagship
        { id: 'gpt-5.6-terra', name: 'GPT-5.6 Terra', sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-5.6-terra', checkedAt: '2026-11-24', costPerUnit: 0.002, inputCostPerUnit: 2.00, outputCostPerUnit: 12.00, unit: 'per-1k-tokens', supportsTemperature: false }, // standard
        { id: 'gpt-5.6-luna', name: 'GPT-5.6 Luna', sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-5.6-luna', checkedAt: '2026-11-24', costPerUnit: 0.0002, inputCostPerUnit: 0.20, outputCostPerUnit: 1.20, unit: 'per-1k-tokens', supportsTemperature: false },    // economy
        // gpt-5.4 kept callable for explicit brain picks. gpt-4o (shut down Feb 2026)
        // and gpt-4.1-nano (retires Oct 2026) REMOVED — dead ids, superseded by the
        // GPT-5.6 tier lineup above. gpt-5.4 DOES accept temperature (confirmed via
        // Azure OpenAI reasoning model support matrix, learn.microsoft.com/en-us/azure/
        // foundry/openai/how-to/reasoning — gpt-5.4 is not in the no-temperature set).
        { id: 'gpt-5.4', name: 'GPT-5.4', sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-5.4', checkedAt: '2026-11-24', costPerUnit: 0.01, inputCostPerUnit: 10.00, outputCostPerUnit: 30.00, unit: 'per-1k-tokens', supportsTemperature: true },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const llmReq = req as LLMGenerationRequest;
        const model = llmReq.model || 'gpt-5.6-terra';

        // Look up model spec for feature flags
        const modelSpec = openaiLLMManifest.models.find(m => model.startsWith(m.id));

        const params: Record<string, unknown> = { model };

        // Token limit
        if (llmReq.maxTokens) {
            // GPT-4o and newer use max_completion_tokens
            if (model.includes('4o') || model.includes('o1') || model.includes('o3') || model.includes('5')) {
                // L-1 (2026-11-23): maxTokens = the ANSWER's room. OpenAI: max_completion_tokens is "An upper bound for
                // the number of tokens that can be generated for a completion, including visible output tokens and
                // reasoning tokens" (developers.openai.com/api/reference/resources/chat), and "OpenAI recommends
                // reserving at least 25,000 tokens for reasoning and outputs" (developers.openai.com/api/docs/guides/
                // reasoning, read 2026-11-23). A model that always reasons (supportsTemperature false) gets that room on top.
                params.max_completion_tokens = llmReq.maxTokens + (modelSpec?.supportsTemperature === false ? OPENAI_REASONING_ROOM : 0);
            } else {
                params.max_tokens = llmReq.maxTokens;
            }
        }

        // Temperature — only if model supports it (reasoning models reject this)
        if (llmReq.temperature != null && (modelSpec?.supportsTemperature !== false)) {
            params.temperature = llmReq.temperature;
        }

        // JSON mode
        if (llmReq.jsonMode) {
            params.response_format = { type: 'json_object' };
        }

        // Build messages
        const messages: Array<{ role: string; content: unknown }> = [];
        if (llmReq.system) {
            messages.push({ role: 'system', content: llmReq.system });
        }
        messages.push(...llmReq.messages);

        return {
            url: 'https://api.openai.com/v1/chat/completions',
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: { ...params, messages },
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as Record<string, unknown>;

        // Extract text from multiple possible response shapes
        const text =
            (data?.choices as Array<{ message?: { content?: string } }>)?.[0]?.message?.content
            || (typeof data?.output_text === 'string' ? data.output_text as string : null)
            // Responses shape: the MESSAGE item, never output[0] (that can be a reasoning item = private thinking).
            || (data?.output as Array<{ type?: string; content?: Array<{ text?: string }> }> | undefined)
                ?.find?.((o) => o.type === 'message')?.content?.map((c) => c.text ?? '').join('')
            || (typeof data?.output === 'string' ? data.output as string : null)
            || null;

        const finishReason =
            (data?.choices as Array<{ finish_reason?: string }>)?.[0]?.finish_reason
            || null;

        // Extract token usage. prompt_tokens_details.cached_tokens is a SUBSET of
        // prompt_tokens (OpenAI auto-caches a repeated prompt prefix) — never add
        // it on top, or cached tokens get billed twice.
        const usage = data?.usage as {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            prompt_tokens_details?: { cached_tokens?: number };
        } | undefined;

        const inputTokens = usage?.prompt_tokens || 0;
        const outputTokens = usage?.completion_tokens || 0;
        const cachedInputTokens = usage?.prompt_tokens_details?.cached_tokens || 0;

        // Cost from model spec — look up actual dispatched model
        const llmReq = req as LLMGenerationRequest;
        const dispatchedModel = llmReq.model || 'gpt-5.6-terra';
        const modelSpec = openaiLLMManifest.models.find(m => dispatchedModel.startsWith(m.id))
                       || openaiLLMManifest.models[0];
        const inputPrice = modelSpec.inputCostPerUnit ?? 2.50;
        const outputPrice = modelSpec.outputCostPerUnit ?? 10.00;
        // Honest cached pricing: bill the cached slice at the maker's cached rate
        // (default 10% of input when the manifest has no explicit rate), and only
        // the REMAINING non-cached input at full price — prompt_tokens already
        // includes the cached count, so subtracting avoids double-billing it.
        const nonCachedInputTokens = Math.max(0, inputTokens - cachedInputTokens);
        const cost = (nonCachedInputTokens / 1_000_000) * inputPrice
                   + (cachedInputTokens / 1_000_000) * (modelSpec.cachedInputCostPerUnit ?? inputPrice * 0.10)
                   + (outputTokens / 1_000_000) * outputPrice;

        return {
            provider: 'openai-llm',
            capability: req.capability,
            outputUrl: '',
            cost,
            metadata: {
                text,
                finishReason,
                inputTokens,
                outputTokens,
                cachedInputTokens,
                totalTokens: usage?.total_tokens || (inputTokens + outputTokens),
            },
        };
    },

    costEstimator: (): CostEstimate => ({ min: 0.001, max: 0.05, unit: 'per call' }),
    errorMapper: (status: number, body?: string): MappedError => {
        // H-RUN-100: OpenAI answers an EMPTY account with 429 too ("insufficient_quota" / "You have no credits
        // remaining") — that is not busy and never comes back on a retry.
        const broke = status === 429 && /insufficient_quota|no credits|exceeded your current quota/i.test(body || '');
        return {
            // AD-R1: 5xx (incl. OpenAI's own "overloaded"/"server_error" bodies) is the
            // provider being busy, not a broken request — tag it 'model_unavailable' so
            // the AD's chat route can map it to a distinct, retryable HTTP status (503)
            // instead of the generic 'unknown' bucket.
            category: broke ? 'insufficient_credits' : status === 401 ? 'auth_failed' : status === 429 ? 'rate_limited' : status >= 500 ? 'model_unavailable' : 'unknown',
            userMessage: `OpenAI error (${status}): ${(body || '').slice(0, 200)}`,
            retryable: !broke && (status >= 500 || status === 429),
        };
    },
};

