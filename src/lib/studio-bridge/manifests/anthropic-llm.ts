/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: anthropic-llm
   
   Provider: Anthropic (LLM)
   Capabilities: llm-chat
   Auth: API key (ANTHROPIC_API_KEY)
   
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

// ─── OpenAI-style content parts → Anthropic content blocks ───
// AD/continuity-check builds messages the OpenAI way:
//   { type: 'text', text }  |  { type: 'image_url', image_url: { url: 'data:<mime>;base64,<data>' } }
// Anthropic wants:
//   { type: 'text', text }  |  { type: 'image', source: { type: 'base64', media_type, data } }
// Non-data URLs (http/https) are NOT supported by Anthropic's base64 source — dropped with a
// loud console.error so the failure is visible, never silently swallowed.
function toAnthropicContent(content: unknown): string | Array<Record<string, unknown>> {
    if (typeof content === 'string') return content; // unchanged — house rule

    if (!Array.isArray(content)) return JSON.stringify(content);

    const blocks: Array<Record<string, unknown>> = [];
    for (const part of content as Array<Record<string, unknown>>) {
        if (!part || typeof part !== 'object') continue;

        if (part.type === 'text' && typeof part.text === 'string') {
            blocks.push({ type: 'text', text: part.text });
            continue;
        }

        if (part.type === 'image_url') {
            const imageUrl = part.image_url as { url?: string } | undefined;
            const url = imageUrl?.url;
            const match = typeof url === 'string' ? url.match(/^data:([^;]+);base64,(.+)$/) : null;
            if (match) {
                blocks.push({
                    type: 'image',
                    source: { type: 'base64', media_type: match[1], data: match[2] },
                });
            } else {
                console.error('[anthropic-llm] image_url part is not a base64 data URL — dropped (Anthropic base64 source requires data:<mime>;base64,<data>):', url);
            }
            continue;
        }

        // Unknown part shape — surface it instead of silently dropping.
        console.error('[anthropic-llm] unknown content part shape, dropped:', part);
    }
    return blocks;
}

// ─── Add an Anthropic cache_control breakpoint to the LAST content block ───
// String content becomes a one-block array; an existing block array gets the
// breakpoint appended to its last block (never its first — Anthropic reads the
// cache forward from the START, so the breakpoint must sit at the END of what
// should be cached).
function withCacheControl(
    content: string | Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
    if (typeof content === 'string') {
        return [{ type: 'text', text: content, cache_control: { type: 'ephemeral' } }];
    }
    if (content.length === 0) return content;
    const blocks = [...content];
    blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: 'ephemeral' } };
    return blocks;
}

async function validateKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) return { ok: false, reason: 'Key too short' };
    // Anthropic keys start with sk-ant-
    if (key.startsWith('sk-ant-') || key.length > 30) {
        return { ok: true, reason: 'Accepted by format' };
    }
    return { ok: false, reason: 'Anthropic keys start with sk-ant-' };
}

export const anthropicLLMManifest: ProviderManifest = {
    id: 'anthropic-llm',
    name: 'Anthropic',
    organization: 'Anthropic',
    // useful-error-popups: the maker's own add-credits page — per support.claude.com/en/articles/8977456 (Buy credits)
    billingUrl: 'https://platform.claude.com/settings/billing',
    description: 'Claude Sonnet, Haiku — Writing, screenplay, chat.',

    brandColor: 'hsl(25, 75%, 50%)',

    capabilities: ['llm-chat', 'llm-vision'],
    priority: 2, // Behind OpenAI/ChatGPT (the default)

    resolutions: [],
    wireVerified: true,

    auth: {
        type: 'apiKey',
        envVar: 'ANTHROPIC_API_KEY',
        clientField: 'anthropicKey',
        signupUrl: 'https://console.anthropic.com/settings/keys',
        validate: validateKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        }),
    },

    models: [
        // 3-tier lineup (platform.claude.com/docs/en/models/overview, Sept 2026).
        // Mirrors model-tiers.ts TIER_MODELS.anthropic. Fable = opt-in ultra, not a default.
        { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', sourceUrl: 'https://platform.claude.com/docs/en/about-claude/models/overview', checkedAt: '2026-11-24', costPerUnit: 0.004, inputCostPerUnit: 4.00, outputCostPerUnit: 20.00, unit: 'per-1k-tokens' },
        { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', sourceUrl: 'https://platform.claude.com/docs/en/about-claude/models/overview', checkedAt: '2026-11-24', costPerUnit: 0.002, inputCostPerUnit: 2.00, outputCostPerUnit: 10.00, unit: 'per-1k-tokens' },
        { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', sourceUrl: 'https://platform.claude.com/docs/en/about-claude/model-deprecations', checkedAt: '2026-11-24', costPerUnit: 0.001, inputCostPerUnit: 1.00, outputCostPerUnit: 5.00, unit: 'per-1k-tokens' },
        { id: 'claude-fable-5-1', name: 'Claude Fable 5.1 (ultra, opt-in)', sourceUrl: 'https://platform.claude.com/docs/en/about-claude/models/overview', checkedAt: '2026-11-24', costPerUnit: 0.010, inputCostPerUnit: 10.00, outputCostPerUnit: 50.00, unit: 'per-1k-tokens' },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const llmReq = req as LLMGenerationRequest;
        const model = llmReq.model || 'claude-sonnet-5-5';

        // Anthropic: system is top-level, messages are user/assistant only
        const messages: Array<{ role: string; content: string | Array<Record<string, unknown>> }> = [];
        for (const msg of llmReq.messages) {
            if (msg.role === 'system') continue; // handled via body.system
            messages.push({ role: msg.role, content: toAnthropicContent(msg.content) });
        }

        // ─── Prompt caching (owner 2026-11-03, t_73bf5ade) ───
        // Anthropic ONLY caches when the request explicitly asks via cache_control —
        // unlike OpenAI/Google, which cache a stable prefix automatically. Two
        // breakpoints (max 4 allowed): the system block (persona + rules + tools,
        // byte-identical across AD messages) and the LAST message's content, so the
        // stable chat-history prefix BEFORE it caches too. Everything else unchanged.
        if (messages.length > 0) {
            const lastIdx = messages.length - 1;
            messages[lastIdx] = {
                ...messages[lastIdx],
                content: withCacheControl(messages[lastIdx].content),
            };
        }

        const body: Record<string, unknown> = {
            model,
            max_tokens: llmReq.maxTokens || 4096,
            messages,
        };

        if (llmReq.system) {
            body.system = [
                { type: 'text', text: llmReq.system, cache_control: { type: 'ephemeral' } },
            ];
        }
        if (llmReq.temperature != null) body.temperature = llmReq.temperature;
        // No explicit JSON mode for Anthropic — handled by prompting

        return {
            url: 'https://api.anthropic.com/v1/messages',
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as Record<string, unknown>;
        const content = data?.content as Array<{ type?: string; text?: string }> | undefined;

        // ALL text blocks joined (never only the first: a later block can hold the AD's ad-action block);
        // thinking blocks are type 'thinking', never the answer.
        const text = (content ?? []).filter(b => b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('') || null;
        const finishReason = (data?.stop_reason as string) || null;

        // Extract token usage — cache_read/cache_creation are reported SEPARATELY
        // from input_tokens by Anthropic (not a subset of it, unlike OpenAI/Google).
        const usage = data?.usage as {
            input_tokens?: number;
            output_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation_input_tokens?: number;
        } | undefined;

        const inputTokens = usage?.input_tokens || 0;
        const outputTokens = usage?.output_tokens || 0;
        const cachedInputTokens = usage?.cache_read_input_tokens || 0;
        const cacheWriteTokens = usage?.cache_creation_input_tokens || 0;

        // Cost from model spec — look up actual dispatched model
        const llmReq = req as LLMGenerationRequest;
        const dispatchedModel = llmReq.model || 'claude-sonnet-5-5';
        const modelSpec = anthropicLLMManifest.models.find(m => dispatchedModel.startsWith(m.id))
                       || anthropicLLMManifest.models[0];
        const inputPrice = modelSpec.inputCostPerUnit ?? 3.00;
        const outputPrice = modelSpec.outputCostPerUnit ?? 15.00;
        // Honest cached pricing (platform.claude.com/docs — prompt caching): a cache
        // READ bills at 10% of the input rate, a cache WRITE (creation) at 125% of
        // it. Billing either at the plain input rate would overstate the real cost.
        const cost = (inputTokens / 1_000_000) * inputPrice
                   + (outputTokens / 1_000_000) * outputPrice
                   + (cachedInputTokens / 1_000_000) * (modelSpec.cachedInputCostPerUnit ?? inputPrice * 0.10)
                   + (cacheWriteTokens / 1_000_000) * (inputPrice * 1.25);

        return {
            provider: 'anthropic-llm',
            capability: req.capability,
            outputUrl: '',
            cost,
            metadata: {
                text,
                finishReason,
                inputTokens,
                outputTokens,
                cachedInputTokens,
                cacheWriteTokens,
                totalTokens: inputTokens + outputTokens + cachedInputTokens + cacheWriteTokens,
            },
        };
    },

    costEstimator: (): CostEstimate => ({ min: 0.001, max: 0.03, unit: 'per call' }),
    errorMapper: (status: number, body?: string): MappedError => ({
        // AD-R1: Anthropic's "overloaded_error" arrives as HTTP 529 (also plain 5xx) —
        // >= 500 is the provider being busy, not a broken request. Tag 'model_unavailable'
        // so the AD's chat route gives it a distinct, retryable HTTP status (503).
        category: status === 401 ? 'auth_failed' : status === 429 ? 'rate_limited' : status >= 500 ? 'model_unavailable' : 'unknown',
        userMessage: `Anthropic error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500 || status === 429,
    }),
};

