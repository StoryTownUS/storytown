/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: ollama-llm (LOCAL, free)

   Provider: Ollama (local LLM server, e.g. Muse)
   Capabilities: llm-chat
   Auth: none — auth.envVar carries the SERVER URL, not a secret.

   This is what lets the Assistant Director run 100% locally and free,
   routed through the SAME studio-bridge as every other AI call. It
   mirrors the ComfyUI local pattern (auth.type 'none', URL as "key")
   and the openai-llm transformers (Ollama exposes an OpenAI-compatible
   /v1/chat/completions endpoint). Cost is always $0 (local GPU).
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

const DEFAULT_URL = 'http://localhost:11434';

async function validateLocalUrl(urlOrKey: string): Promise<ValidationResult> {
    const base = (urlOrKey && urlOrKey.startsWith('http')) ? urlOrKey : DEFAULT_URL;
    try {
        const res = await fetch(`${base.replace(/\/$/, '')}/api/tags`);
        if (!res.ok) return { ok: false, reason: `Local server responded ${res.status}` };
        return { ok: true };
    } catch {
        return { ok: false, reason: 'Local Ollama server not reachable' };
    }
}

export const ollamaLLMManifest: ProviderManifest = {
    id: 'ollama-llm',
    name: 'Local (Ollama)',
    organization: 'Ollama',
    description: 'Muse / any local model — free, private, no API key.',

    brandColor: 'hsl(210, 10%, 50%)',

    capabilities: ['llm-chat'],
    // High number = last resort. Cloud keys win when present; local is the
    // free fallback. The Assistant Director forces this via preferredProvider
    // when the user turns on "Free Local AI".
    priority: 99,

    resolutions: [],
    wireVerified: true,
    local: true,

    // Auth: none. envVar carries the local server URL (like ComfyUI's COMFYUI_URL).
    auth: {
        type: 'none',
        envVar: 'OLLAMA_BASE_URL',
        clientField: 'ollamaBaseUrl',
        signupUrl: 'https://ollama.com/download',
        validate: validateLocalUrl,
        // No credentials. The "key" IS the user's server URL (resolveKey → OLLAMA_BASE_URL):
        // executeManifest never puts it on the request, so the transformer falls back to the
        // default address — swap the user's own server in here (Bridge S2, 2026-11-06).
        injectAuth: (url, headers, base) => ({
            url: base && base.startsWith('http') && url.startsWith(DEFAULT_URL)
                ? base.replace(/\/$/, '') + url.slice(DEFAULT_URL.length)
                : url,
            headers,
        }),
    },

    models: [
        { id: 'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M', name: 'Hermes 4 14B (local)', sourceUrl: 'https://huggingface.co/NousResearch/Hermes-4-14B', checkedAt: '2026-11-24', costPerUnit: 0, unit: 'per-1k-tokens' },
        { id: 'muse:latest', name: 'Muse (local, if installed)', sourceUrl: 'https://dev.meta.ai/models/muse-glimmer/', checkedAt: '2026-11-24', costPerUnit: 0, unit: 'per-1k-tokens' },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const llmReq = req as LLMGenerationRequest;
        // The local server URL arrives in apiKey (resolveKey → OLLAMA_BASE_URL).
        const base = (llmReq.apiKey && llmReq.apiKey.startsWith('http')) ? llmReq.apiKey : DEFAULT_URL;
        const model = llmReq.model || 'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M';

        const params: Record<string, unknown> = { model };
        if (llmReq.maxTokens) params.max_tokens = llmReq.maxTokens;
        if (llmReq.temperature != null) params.temperature = llmReq.temperature;
        if (llmReq.jsonMode) params.response_format = { type: 'json_object' };

        const messages: Array<{ role: string; content: unknown }> = [];
        if (llmReq.system) messages.push({ role: 'system', content: llmReq.system });
        messages.push(...llmReq.messages);

        return {
            url: `${base.replace(/\/$/, '')}/v1/chat/completions`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: { ...params, messages },
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as Record<string, unknown>;
        const text =
            (data?.choices as Array<{ message?: { content?: string } }>)?.[0]?.message?.content
            || (typeof data?.output === 'string' ? (data.output as string) : null)
            || null;
        const finishReason =
            (data?.choices as Array<{ finish_reason?: string }>)?.[0]?.finish_reason || null;
        const usage = data?.usage as { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | undefined;

        return {
            provider: 'ollama-llm',
            capability: req.capability,
            outputUrl: '',
            cost: 0, // local — always free
            metadata: {
                text,
                finishReason,
                inputTokens: usage?.prompt_tokens || 0,
                outputTokens: usage?.completion_tokens || 0,
                totalTokens: usage?.total_tokens || 0,
                local: true,
            },
        };
    },

    costEstimator: (): CostEstimate => ({ min: 0, max: 0, unit: 'free (local)' }),
    errorMapper: (status: number, body?: string): MappedError => ({
        category: status >= 500 ? 'model_unavailable' : status === 0 ? 'timeout' : 'unknown',
        userMessage: `Local model error (${status}): ${(body || '').slice(0, 200)}. Is Ollama running?`,
        retryable: status >= 500,
    }),
};
