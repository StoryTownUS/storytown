/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: openrouter-llm (NEW)
   
   Provider: OpenRouter (LLM)
   Capabilities: llm-chat, llm-vision
   Auth: API key (OPENROUTER_API_KEY) — Bearer header
   Billing: https://openrouter.ai/credits
   
   OpenRouter is OpenAI-compatible: same request/response shape,
   only the base URL and auth header differ. Curated model list
   (not the full 300+ catalog) with accurate per-model pricing
   from openrouter.ai/api/v1/models (verified 2026-06-14).
   
   wireVerified: true — OpenAI-compatible chat/completions, verified against docs.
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

// ─── Key Validation ───
// t_2dabb7c8 (KEY-OR1 item 0): GET /api/v1/models is PUBLIC — a fake key still gets
// a 200, so this check used to lie ("Working" for any garbage string). GET
// /api/v1/key is free (no generation) and keyed to the caller: a bad key gets a real
// 401 with OpenRouter's own message. This is the ONE check both the paste door and
// the Connect OAuth door use.
async function validateKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) return { ok: false, reason: 'Key too short' };
    try {
        const res = await fetch('https://openrouter.ai/api/v1/key', {
            headers: { 'Authorization': `Bearer ${key}` },
        });
        if (res.status === 401 || res.status === 403) {
            let reason = 'OpenRouter says: invalid key';
            try {
                const body = await res.json();
                const msg = body?.error?.message;
                if (msg) reason = `OpenRouter says: ${msg}`;
            } catch { /* non-JSON error body — keep the generic reason */ }
            return { ok: false, reason };
        }
        if (!res.ok) {
            return { ok: false, reason: `OpenRouter says: request failed (${res.status})` };
        }
        return { ok: true };
    } catch (err) {
        // A check that couldn't reach the provider says NOTHING about the key —
        // never a silent pass ("accepted by format"). The real network error is
        // the honest reason (settings-ui.ts isNetworkReason() reads it as "couldn't
        // check from here", never "Didn't work").
        return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
}

// ─── The Manifest ───

export const openrouterLLMManifest: ProviderManifest = {
    id: 'openrouter-llm',
    name: 'OpenRouter',
    organization: 'OpenRouter',
    // useful-error-popups: the maker's own add-credits page — per openrouter.ai/docs/faq (Credits page)
    billingUrl: 'https://openrouter.ai/settings/credits',
    description: 'OpenAI-compatible gateway — access Llama, Mistral, DeepSeek, Qwen, and more with one key.',

    brandColor: 'hsl(250, 65%, 55%)',

    capabilities: ['llm-chat', 'llm-vision'],
    priority: 4, // Behind Anthropic (1), OpenAI (2), Google (3)

    resolutions: [],
    wireVerified: true, // OpenAI-compatible chat/completions — verified against docs
    aggregator: true,

    auth: {
        type: 'apiKey',
        envVar: 'OPENROUTER_API_KEY',
        clientField: 'openrouterKey',
        signupUrl: 'https://openrouter.ai/keys',
        validate: validateKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Bearer ${key}` },
        }),
    },

    // ─── Curated Model List ───
    // Pricing from openrouter.ai/api/v1/models (verified 2026-06-14)
    // Per-1M-token rates → per-1k-tokens for unit consistency with other LLM manifests
    // costPerUnit = blended estimate; inputCostPerUnit/outputCostPerUnit are exact
    // Tools (OR-4, 2026-11-13): GET https://openrouter.ai/api/v1/models — a model is an AD brain only when its
    // `supported_parameters` lists "tools" (snapshot: __tests__/fixtures/openrouter-catalog/brain-tools-2026-11-13.json)
    // AND it was not caught never calling a tool. `toolCalling: false` = chat only (greyed in the brain menu).
    models: [
        // ── Llama ──
        {
            id: 'meta-llama/llama-4-maverick',
            name: 'Llama 4 Maverick',
            sourceUrl: 'https://dev.meta.ai/llama/models/llama-4/',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0004,
            inputCostPerUnit: 0.15,
            outputCostPerUnit: 0.60,
            unit: 'per-1k-tokens',
            supportedFeatures: ['vision'],
        },
        {
            id: 'meta-llama/llama-4-scout',
            name: 'Llama 4 Scout',
            sourceUrl: 'https://dev.meta.ai/llama/models/llama-4/',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0002,
            inputCostPerUnit: 0.10,
            outputCostPerUnit: 0.30,
            unit: 'per-1k-tokens',
            supportedFeatures: ['vision'],
            // Live check 2026-11-06 (Axon): Scout's only response_format endpoint on OpenRouter is
            // BYOK-only (Google Vertex) → asking for it = 404 "No endpoints found". Without it: 200.
            supportsJsonMode: false,
        },
        // ── DeepSeek ──
        {
            id: 'deepseek/deepseek-chat-v3.1',
            name: 'DeepSeek-V3.1',
            sourceUrl: 'https://api-docs.deepseek.com/news/news250821',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0005,
            inputCostPerUnit: 0.21,
            outputCostPerUnit: 0.79,
            unit: 'per-1k-tokens',
            // OpenRouter lists "tools" for it, but the paid run 2026-11-13 (OR-4) proved it never calls the app's
            // tools as the AD brain: "Renaming…" with no rename, invented track counts. Field proof wins.
            toolCalling: false,
        },
        {
            id: 'deepseek/deepseek-r1',
            name: 'DeepSeek-R1',
            sourceUrl: 'https://huggingface.co/deepseek-ai/DeepSeek-R1',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0016,
            inputCostPerUnit: 0.70,
            outputCostPerUnit: 2.50,
            unit: 'per-1k-tokens',
            supportedFeatures: ['reasoning'],
            supportsTemperature: false,
            toolCalling: false, // not on OpenRouter's models list 2026-11-13 — no "tools" in its data
        },
        // ── Qwen ──
        {
            id: 'qwen/qwen3.7-max',
            name: 'Qwen3.7-Max',
            sourceUrl: 'https://www.alibabacloud.com/help/en/model-studio/qwen3-7-max',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0025,
            inputCostPerUnit: 1.25,
            outputCostPerUnit: 3.75,
            unit: 'per-1k-tokens',
        },
        {
            id: 'qwen/qwen3.6-flash',
            name: 'Qwen3.6-Flash',
            sourceUrl: 'https://www.alibabacloud.com/help/model-studio/newly-released-models',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0007,
            inputCostPerUnit: 0.19,
            outputCostPerUnit: 1.13,
            unit: 'per-1k-tokens',
        },
        // ── Mistral ──
        {
            id: 'mistralai/mistral-large-2512',
            name: 'Mistral Large 3',
            sourceUrl: 'https://docs.mistral.ai/models',
            checkedAt: '2026-11-24',
            costPerUnit: 0.001,
            inputCostPerUnit: 0.50,
            outputCostPerUnit: 1.50,
            unit: 'per-1k-tokens',
        },
        {
            id: 'mistralai/mistral-small-2603',
            name: 'Mistral Small 4',
            sourceUrl: 'https://docs.mistral.ai/models',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0004,
            inputCostPerUnit: 0.15,
            outputCostPerUnit: 0.60,
            unit: 'per-1k-tokens',
        },
        // ── Thinking Machines ──
        // Owner GO 2026-11-24 ("we could give it a test"). Name/date/licence: maker's model card (Apache 2.0, text+image
        // in → text out, 1M context). Price = OpenRouter's listed price (GET https://openrouter.ai/api/v1/models
        // 2026-11-24: prompt $0.075/M, completion $0.30/M, cache read $0.015/M; "tools" in supported_parameters).
        {
            id: 'thinkingmachines/inkling-2-mini',
            name: 'Inkling 2 Mini',
            sourceUrl: 'https://thinkingmachines.ai/model-card/inkling-2-mini/',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0002,
            inputCostPerUnit: 0.075,
            outputCostPerUnit: 0.30,
            cachedInputCostPerUnit: 0.015,
            unit: 'per-1k-tokens',
            supportedFeatures: ['vision', 'reasoning'],
        },
        // Owner GO 2026-11-24 (compare the bigger model) — copy of the Mini row. Name/date/licence: maker's model card
        // (Inkling 2 Small, Nov 5 2026, Apache 2.0, text+image in → text out, 1M context). Price = OpenRouter's listed
        // price (GET https://openrouter.ai/api/v1/models 2026-11-24: prompt $0.30/M, completion $1.00/M, cache read
        // $0.03/M; "tools" in supported_parameters; reasoning.mandatory: true — it always thinks).
        {
            id: 'thinkingmachines/inkling-2-small',
            name: 'Inkling 2 Small',
            sourceUrl: 'https://thinkingmachines.ai/model-card/inkling-2-small/',
            checkedAt: '2026-11-24',
            costPerUnit: 0.0007,
            inputCostPerUnit: 0.30,
            outputCostPerUnit: 1.00,
            cachedInputCostPerUnit: 0.03,
            unit: 'per-1k-tokens',
            supportedFeatures: ['vision', 'reasoning'],
        },
        // ── Free tier ──
        {
            id: 'meta-llama/llama-3.3-70b-instruct:free',
            name: 'Llama 3.3 70B Instruct (free)',
            sourceUrl: 'https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct',
            checkedAt: '2026-11-24',
            costPerUnit: 0,
            inputCostPerUnit: 0,
            outputCostPerUnit: 0,
            unit: 'free',
            supportedFeatures: ['free-tier', 'rate-limited'],
            toolCalling: false, // not on OpenRouter's models list 2026-11-13 — no "tools" in its data
        },
    ],

    // ─── Request Transformer ───
    // OpenAI-compatible: same shape, different base URL
    requestTransformer: (req: GenerationRequest) => {
        const llmReq = req as LLMGenerationRequest;
        const model = llmReq.model || 'meta-llama/llama-4-maverick';

        // Look up model spec for feature flags
        const modelSpec = openrouterLLMManifest.models.find(m => model.startsWith(m.id));

        const params: Record<string, unknown> = { model };

        if (llmReq.maxTokens) {
            params.max_tokens = llmReq.maxTokens;
        }
        // Temperature — only if model supports it (reasoning models like DeepSeek R1 reject this)
        if (llmReq.temperature != null && (modelSpec?.supportsTemperature !== false)) {
            params.temperature = llmReq.temperature;
        }
        if (llmReq.jsonMode && modelSpec?.supportsJsonMode !== false) {
            params.response_format = { type: 'json_object' };
        }

        const messages: Array<{ role: string; content: unknown }> = [];
        if (llmReq.system) {
            // Prompt caching (OpenRouter's documented way to ask Anthropic to cache,
            // t_73bf5ade): Claude via OpenRouter only caches when the system message
            // is sent as content PARTS with cache_control — a plain string system
            // message does NOT cache. OpenAI/Gemini models through this route cache
            // their stable prefix automatically — no request change for them.
            if (model.startsWith('anthropic/')) {
                messages.push({
                    role: 'system',
                    content: [{ type: 'text', text: llmReq.system, cache_control: { type: 'ephemeral' } }],
                });
            } else {
                messages.push({ role: 'system', content: llmReq.system });
            }
        }
        messages.push(...llmReq.messages);

        return {
            url: 'https://openrouter.ai/api/v1/chat/completions',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'HTTP-Referer': 'https://storytown.app',
                'X-Title': 'Story Town',
            },
            body: { ...params, messages },
        };
    },

    // ─── Response Transformer ───
    // OpenAI-compatible response shape
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as Record<string, unknown>;

        const text =
            (data?.choices as Array<{ message?: { content?: string } }>)?.[0]?.message?.content
            || null;

        const usage = data?.usage as {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            prompt_tokens_details?: { cached_tokens?: number };
            cost?: number;
        } | undefined;

        const inputTokens = usage?.prompt_tokens || 0;
        const outputTokens = usage?.completion_tokens || 0;
        const cachedInputTokens = usage?.prompt_tokens_details?.cached_tokens || 0;

        // Cost from model spec
        const llmReq = req as LLMGenerationRequest;
        const dispatchedModel = llmReq.model || 'meta-llama/llama-4-maverick';
        const modelSpec = openrouterLLMManifest.models.find(m => dispatchedModel.startsWith(m.id))
                       || openrouterLLMManifest.models[0];
        // OpenRouter can echo the REAL billed cost on usage.cost — prefer it over
        // our own estimate (it already reflects any cache discount it applied).
        let cost: number;
        if (typeof usage?.cost === 'number') {
            cost = usage.cost;
        } else {
            const inputPrice = modelSpec.inputCostPerUnit ?? 0.15;
            const outputPrice = modelSpec.outputCostPerUnit ?? 0.60;
            const nonCachedInputTokens = Math.max(0, inputTokens - cachedInputTokens);
            cost = (nonCachedInputTokens / 1_000_000) * inputPrice
                 + (cachedInputTokens / 1_000_000) * (modelSpec.cachedInputCostPerUnit ?? inputPrice * 0.10)
                 + (outputTokens / 1_000_000) * outputPrice;
        }

        return {
            provider: 'openrouter-llm',
            capability: req.capability,
            outputUrl: '',
            cost,
            metadata: {
                text,
                inputTokens,
                outputTokens,
                cachedInputTokens,
                totalTokens: usage?.total_tokens || (inputTokens + outputTokens),
            },
        };
    },

    costEstimator: (): CostEstimate => ({ min: 0, max: 0.02, unit: 'per call (varies by model)' }),
    errorMapper: (status: number, body?: string): MappedError => ({
        // AD-R1: >= 500 (OpenRouter passes through the underlying maker's overloaded/
        // 5xx, e.g. Anthropic's 529) is the provider being busy — tag 'model_unavailable'.
        category: status === 401 ? 'auth_failed' : status === 429 ? 'rate_limited' : status === 402 ? 'insufficient_credits' : status >= 500 ? 'model_unavailable' : 'unknown',
        userMessage: `OpenRouter error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500 || status === 429,
    }),
};
