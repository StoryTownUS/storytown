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
    description: 'Gemini 3.5 — Writing, screenplay, chat.',

    billingUrl: 'https://console.cloud.google.com/billing',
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
        { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro (preview)', costPerUnit: 0.0037, inputCostPerUnit: 2.00, outputCostPerUnit: 12.00, cachedInputCostPerUnit: 0.20, unit: 'per-1k-tokens' },
        { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash', costPerUnit: 0.00025, inputCostPerUnit: 0.15, outputCostPerUnit: 0.60, unit: 'per-1k-tokens' },
        { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', costPerUnit: 0.00015, inputCostPerUnit: 0.10, outputCostPerUnit: 0.40, unit: 'per-1k-tokens' },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const llmReq = req as LLMGenerationRequest;
        const model = llmReq.model || 'gemini-3.5-flash';

        // Build Gemini contents format
        const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
        for (const msg of llmReq.messages) {
            const role = msg.role === 'assistant' ? 'model' : msg.role;
            if (msg.role === 'system') continue; // handled via systemInstruction
            contents.push({ role, parts: toGeminiParts(msg.content) });
        }

        const generationConfig: Record<string, unknown> = {};
        if (llmReq.maxTokens) generationConfig.maxOutputTokens = llmReq.maxTokens;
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
        const dispatchedModel = llmReq.model || 'gemini-3.5-flash';
        const modelSpec = googleLLMManifest.models.find(m => dispatchedModel.startsWith(m.id))
                       || googleLLMManifest.models.find(m => m.id === 'gemini-3.5-flash')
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

