/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: google-llm
   
   Provider: Google (LLM)
   Capabilities: llm-chat
   Auth: API key (GOOGLE_AI_API_KEY)
   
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
import { currentModelId } from '../retired-models';
import { GEMINI_36_FLASH_PRICE } from '@/lib/llm/gemini-36-flash-price';

// ─── OpenAI-style content parts → Gemini `parts` ───
// AD/continuity-check builds messages the OpenAI way:
//   { type: 'text', text }  |  { type: 'image_url', image_url: { url: 'data:<mime>;base64,<data>' } }
// Gemini wants:
//   { text }  |  { inline_data: { mime_type, data } }
// Non-data URLs (http/https) are NOT supported by inline_data — dropped with a loud
// console.error so the failure is visible, never silently swallowed.
function toGeminiParts(content: unknown): Array<Record<string, unknown>> {
    if (typeof content === 'string') return [{ text: content }];

    if (!Array.isArray(content)) return [{ text: JSON.stringify(content) }];

    const parts: Array<Record<string, unknown>> = [];
    for (const part of content as Array<Record<string, unknown>>) {
        if (!part || typeof part !== 'object') continue;

        if (part.type === 'text' && typeof part.text === 'string') {
            parts.push({ text: part.text });
            continue;
        }

        if (part.type === 'image_url') {
            const imageUrl = part.image_url as { url?: string } | undefined;
            const url = imageUrl?.url;
            // No regex over the payload (owner 2026-11-20): a 12 MB clip is a ~16M-char string and `(.+)$` blew the
            // stack, so a training clip never reached Gemini and it captioned from the words alone. Plain indexOf.
            const cut = typeof url === 'string' && url.startsWith('data:') ? url.indexOf(';base64,') : -1;
            const match = cut > 5 ? [url, (url as string).slice(5, cut), (url as string).slice(cut + 8)] : null;
            if (match && match[2]) {
                parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
            } else {
                console.error('[google-llm] image_url part is not a base64 data URL — dropped (Gemini inline_data requires data:<mime>;base64,<data>):', url);
            }
            continue;
        }

        console.error('[google-llm] unknown content part shape, dropped:', part);
    }
    return parts;
}

/* L-1 (live 2026-11-23: Prompt Composer on Gemini 3.1 Pro "ran out of room" every time).
   A caller's maxTokens = the ANSWER's room. Google counts thinking inside maxOutputTokens:
   "max_output_tokens applies to the combined total of thinking tokens and output tokens" — Thinking (generateContent),
   https://ai.google.dev/gemini-api/docs/thinking (now served at aistudio.google.com/docs/thinking.md?generate-content=true),
   read 2026-11-23. The thinking itself is NEVER lowered (owner quality rule): no thinkingConfig is sent, so each model
   keeps the maker's default (thinkingLevel "high" on 3.1 Pro; dynamic thinkingBudget -1 on 2.5).
   - Gemini 3+ (thinkingLevel models): Google documents no thinking size for a level → the cap is left off
     (maxOutputTokens is Optional; default = the model's output_token_limit, 65,536 on 3.1 Pro).
   - Gemini 2.5 (thinkingBudget models): the answer's room + the model's documented MAX thinkingBudget
     ("Thinking budgets" table: 2.5 Pro 128–32768, 2.5 Flash 0–24576, 2.5 Flash Lite 512–24576).
   - Anything else (no thinking): the caller's number as is. */
export function answerCapFor(model: string, maxTokens?: number): number | undefined {
    if (!maxTokens) return undefined;
    if (/^gemini-([3-9]|\d{2,})/.test(model)) return undefined;
    if (model.startsWith('gemini-2.5-pro')) return maxTokens + 32_768;
    if (model.startsWith('gemini-2.5-')) return maxTokens + 24_576;
    return maxTokens;
}

async function validateKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) return { ok: false, reason: 'Key too short' };
    try {
        const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models`,
            { headers: { 'x-goog-api-key': key } },
        );
        if (res.status === 400 || res.status === 403) return { ok: false, reason: 'Invalid API key' };
        return { ok: true };
    } catch {
        return key.startsWith('AI') || key.length > 30
            ? { ok: true, reason: 'Network error, accepted by format' }
            : { ok: false, reason: 'Network error during validation' };
    }
}

export const googleLLMManifest: ProviderManifest = {
    id: 'google-llm',
    name: 'Google AI',
    organization: 'Google',
    // useful-error-popups: the maker's own add-credits page — per aistudio.google.com/docs/billing (Buy credits)
    billingUrl: 'https://aistudio.google.com/billing',
    description: 'Gemini 3.5 — Writing, screenplay, chat.',

    brandColor: 'hsl(210, 70%, 50%)',

    capabilities: ['llm-chat', 'llm-vision'],
    priority: 3,
    // Free-tier fallback. gemini-2.5-flash is NOT dead: Google's deprecations page lists
    // it with "No shutdown date announced" (deprecations page, footer 2026-10-09 UTC) —
    // so this fallback still resolves. Do NOT "fix" it to a preview id.
    freeTierFallback: 'gemini-2.5-flash',

    resolutions: [],
    wireVerified: true,

    auth: {
        type: 'apiKey',
        envVar: 'GOOGLE_AI_API_KEY',
        clientField: 'googleKey',
        signupUrl: 'https://aistudio.google.com/apikey',
        validate: validateKey,
        injectAuth: (url, headers, key) => ({
            // Google AI generateContent/models endpoints accept the key via header
            // (x-goog-api-key) — never put it in the URL, which can leak into logs.
            url,
            headers: { ...headers, 'x-goog-api-key': key },
        }),
    },

    models: [
        // 3-tier lineup — mirrors model-tiers.ts TIER_MODELS.google.
        // flagship: gemini-3.1-pro-preview (ai.google.dev/gemini-api/docs/models — 3.5-pro not yet
        // callable). Price: https://ai.google.dev/gemini-api/docs/pricing (read 2026-11-11), paid tier,
        // prompts <= 200k: $2 in / $12 out / $0.20 cached per 1M (> 200k = $4 / $18, not modelled).
        { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro Preview', sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3.1-pro-preview', checkedAt: '2026-11-24', costPerUnit: 0.0037, inputCostPerUnit: 2.00, outputCostPerUnit: 12.00, cachedInputCostPerUnit: 0.20, unit: 'per-1k-tokens' },
        // RETIRED-MODELS-SWAP (owner GO 2026-11-24): gemini-3.5-flash is deprecated — Google routes it to gemini-3.6-flash
        // (https://aistudio.google.com/docs/deprecations). 3.6 Flash: GA, 1,048,576 in / 65,536 out, function calling
        // (https://aistudio.google.com/docs/models/gemini-3.6-flash). Price = gemini-36-flash-price.ts (dated).
        // costPerUnit = an 80/20 in/out blend per 1k, the same shape as its siblings (ranking only).
        { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3.6-flash', checkedAt: '2026-11-24', costPerUnit: (0.8 * GEMINI_36_FLASH_PRICE.input + 0.2 * GEMINI_36_FLASH_PRICE.output) / 1000, inputCostPerUnit: GEMINI_36_FLASH_PRICE.input, outputCostPerUnit: GEMINI_36_FLASH_PRICE.output, unit: 'per-1k-tokens' },
        { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3.5-flash-lite', checkedAt: '2026-11-24', costPerUnit: 0.00015, inputCostPerUnit: 0.10, outputCostPerUnit: 0.40, unit: 'per-1k-tokens' },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const llmReq = req as LLMGenerationRequest;
        const model = currentModelId('google-llm', llmReq.model || 'gemini-3.6-flash');

        // Build Gemini contents format
        const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
        for (const msg of llmReq.messages) {
            const role = msg.role === 'assistant' ? 'model' : msg.role;
            if (msg.role === 'system') continue; // handled via systemInstruction
            contents.push({ role, parts: toGeminiParts(msg.content) });
        }

        const generationConfig: Record<string, unknown> = {};
        const cap = answerCapFor(model, llmReq.maxTokens);
        if (cap) generationConfig.maxOutputTokens = cap;
        if (llmReq.temperature != null) generationConfig.temperature = llmReq.temperature;
        if (llmReq.jsonMode) generationConfig.responseMimeType = 'application/json';

        const body: Record<string, unknown> = { contents, generationConfig };
        if (llmReq.system) {
            body.systemInstruction = { parts: [{ text: llmReq.system }] };
        }

        return {
            url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as Record<string, unknown>;
        const candidates = data?.candidates as Array<{
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
            finishReason?: string;
        }> | undefined;

        // ALL answer parts, joined: Gemini 3 splits one answer over several parts (parts[0] only lost the
        // AD's ad-action block at the end, live 2026-11-10). Thought parts (thought: true) are never the answer.
        const text = (candidates?.[0]?.content?.parts ?? [])
            .filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('') || null;

        // Extract token usage for cost calculation. cachedContentTokenCount is a
        // SUBSET of promptTokenCount (Gemini auto-caches a repeated prefix) —
        // never add it on top, or cached tokens get billed twice.
        const meta = data?.usageMetadata as {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
            cachedContentTokenCount?: number;
        } | undefined;
        const inputTokens = meta?.promptTokenCount || 0;
        const outputTokens = meta?.candidatesTokenCount || 0;
        const cachedInputTokens = meta?.cachedContentTokenCount || 0;

        // Cost from model spec (per 1M tokens) — look up actual dispatched model
        // (previously always read models[0], the flagship preview with no
        // documented price, so EVERY other model under-reported as $0 — fixed
        // alongside the honest-cache work since it's the same cost path).
        const llmReq = req as LLMGenerationRequest;
        const dispatchedModel = currentModelId('google-llm', llmReq.model || 'gemini-3.6-flash');
        const modelSpec = googleLLMManifest.models.find(m => dispatchedModel.startsWith(m.id))
                       || googleLLMManifest.models.find(m => m.id === 'gemini-3.6-flash')
                       || googleLLMManifest.models[0];
        const inputPrice = modelSpec.inputCostPerUnit ?? 0.15;
        const outputPrice = modelSpec.outputCostPerUnit ?? 0.60;
        const nonCachedInputTokens = Math.max(0, inputTokens - cachedInputTokens);
        const cost = (nonCachedInputTokens / 1_000_000) * inputPrice
                   + (cachedInputTokens / 1_000_000) * (modelSpec.cachedInputCostPerUnit ?? inputPrice * 0.10)
                   + (outputTokens / 1_000_000) * outputPrice;

        return {
            provider: 'google-llm',
            capability: req.capability,
            outputUrl: '',
            cost,
            metadata: {
                text,
                finishReason: candidates?.[0]?.finishReason,
                inputTokens,
                outputTokens,
                cachedInputTokens,
                totalTokens: (meta?.totalTokenCount || inputTokens + outputTokens),
            },
        };
    },

    costEstimator: (): CostEstimate => ({ min: 0.0001, max: 0.01, unit: 'per call' }),
    errorMapper: (status: number, body?: string): MappedError => {
        const bodyLower = (body || '').toLowerCase();
        // Distinguish billing-gated 403 from bad-key 403
        if (status === 403 || status === 402) {
            const isBillingGate = bodyLower.includes('billing account') || bodyLower.includes('enable billing')
                || bodyLower.includes('requires a billing') || bodyLower.includes('without a billing')
                || bodyLower.includes('project has been denied');
            if (isBillingGate) {
                return {
                    category: 'billing_required',
                    userMessage: 'This model requires a billing-enabled Google account. Your free-tier key can still use chat and image — Story Town will automatically use free models. To unlock all models, enable billing at console.cloud.google.com/billing.',
                    retryable: false,
                };
            }
            return {
                category: 'auth_failed',
                userMessage: `Google AI error (${status}): ${(body || '').slice(0, 200)}`,
                retryable: false,
            };
        }
        return {
            // AD-R1: >= 500 (incl. Gemini's own "overloaded"/UNAVAILABLE 503s) is the
            // provider being busy — tag 'model_unavailable' for a distinct, retryable status.
            category: status === 429 ? 'rate_limited' : status >= 500 ? 'model_unavailable' : 'unknown',
            userMessage: `Google AI error (${status}): ${(body || '').slice(0, 200)}`,
            retryable: status >= 500 || status === 429,
        };
    },
};

