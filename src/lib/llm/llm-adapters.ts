/* ─── LLM Gateway — Provider Adapters ─── */
/* Per-provider request/response adapters for OpenAI, Google Gemini, and Anthropic Claude. */
/* Each adapter knows how to build requests, parse responses, and parse SSE stream chunks. */

import type { NormalizedLLMResponse } from './llmTypes';

// ════════════════════════════════════════════════
// ▸ ADAPTER INTERFACE
// ════════════════════════════════════════════════

export interface AdapterInput {
    model: string;
    messages: Array<{ role: string; content: unknown }>;
    system?: string;
    maxTokens?: number;
    temperature?: number;
    jsonMode?: boolean;
    apiKey: string;
    /** When true, the adapter builds a STREAMING request using that provider's
     *  own mechanism (OpenAI/Anthropic: body flag; Gemini: a different endpoint).
     *  The route never needs to know which — it just sets stream and fetches. */
    stream?: boolean;
}

export interface LLMAdapter {
    /** Build fetch params from normalized options */
    buildRequest(input: AdapterInput): {
        url: string;
        headers: Record<string, string>;
        body: unknown;
    };
    /** Extract text from provider-specific response */
    extractResponse(data: unknown): NormalizedLLMResponse;
    /** Parse a single SSE data line for streaming. Returns text chunk or null. */
    parseStreamChunk(data: string): string | null;
    /**
     * Parse a single SSE data line for the provider's finish/stop reason, if this
     * chunk carries one (most chunks don't — only the terminal chunk does).
     * Returns null when absent. Used to detect a length cut-off on a STREAMED
     * response, where there is no single final JSON body to inspect (per
     * ai-reply-limits-audit.md: streaming routes were structurally blind to this).
     */
    parseStreamFinishReason(data: string): string | null;
}

// ════════════════════════════════════════════════
// ▸ OPENAI ADAPTER
// ════════════════════════════════════════════════

import { getModelCapabilities } from './llmModels';

export const openaiAdapter: LLMAdapter = {
    buildRequest(input: AdapterInput) {
        const caps = getModelCapabilities(input.model);
        const params: Record<string, unknown> = { model: input.model };

        // Token limit — model-specific param name
        if (input.maxTokens) {
            if (caps.usesMaxCompletionTokens) {
                params.max_completion_tokens = input.maxTokens;
            } else {
                params.max_tokens = input.maxTokens;
            }
        }

        // Temperature — only if model supports it
        if (input.temperature != null && caps.supportsTemperature) {
            params.temperature = input.temperature;
        }

        // JSON mode
        if (input.jsonMode && caps.supportsJsonMode) {
            params.response_format = { type: 'json_object' };
        }

        // Streaming — OpenAI signals via a body flag
        if (input.stream) {
            params.stream = true;
        }

        // Build messages — system goes as a message for OpenAI
        const messages: Array<{ role: string; content: unknown }> = [];
        if (input.system) {
            messages.push({ role: 'system', content: input.system });
        }
        messages.push(...input.messages);

        return {
            url: 'https://api.openai.com/v1/chat/completions',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${input.apiKey}`,
            },
            body: { ...params, messages },
        };
    },

    extractResponse(data: unknown): NormalizedLLMResponse {
        const d = data as Record<string, unknown>;
        const text =
            (d?.choices as Array<{ message?: { content?: string } }>)?.[0]?.message?.content
            || (typeof d?.output_text === 'string' ? d.output_text as string : null)
            || (d?.output as Array<{ content?: Array<{ text?: string }> }>)?.[0]?.content?.[0]?.text
            || (typeof d?.output === 'string' ? d.output as string : null)
            || null;

        const finishReason =
            (d?.choices as Array<{ finish_reason?: string }>)?.[0]?.finish_reason
            || (d?.output as Array<{ finish_reason?: string }>)?.[0]?.finish_reason
            || null;

        return { text, raw: data, finishReason };
    },

    parseStreamChunk(data: string): string | null {
        if (data === '[DONE]') return null;
        try {
            const parsed = JSON.parse(data);
            return parsed.choices?.[0]?.delta?.content || null;
        } catch {
            return null;
        }
    },

    parseStreamFinishReason(data: string): string | null {
        if (data === '[DONE]') return null;
        try {
            const parsed = JSON.parse(data);
            return parsed.choices?.[0]?.finish_reason || null;
        } catch {
            return null;
        }
    },
};

// ════════════════════════════════════════════════
// ▸ GOOGLE GEMINI ADAPTER
// ════════════════════════════════════════════════

export const geminiAdapter: LLMAdapter = {
    buildRequest(input: AdapterInput) {
        // Gemini uses "contents" with "parts" format
        const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];

        for (const msg of input.messages) {
            // Gemini uses 'user' and 'model' roles (not 'assistant')
            const role = msg.role === 'assistant' ? 'model' : msg.role;
            // Skip system messages — they go into systemInstruction
            if (msg.role === 'system') continue;

            const text = typeof msg.content === 'string'
                ? msg.content
                : JSON.stringify(msg.content);
            contents.push({ role, parts: [{ text }] });
        }

        const generationConfig: Record<string, unknown> = {};
        if (input.maxTokens) {
            generationConfig.maxOutputTokens = input.maxTokens;
        }
        if (input.temperature != null) {
            generationConfig.temperature = input.temperature;
        }
        if (input.jsonMode) {
            generationConfig.responseMimeType = 'application/json';
        }

        const body: Record<string, unknown> = { contents, generationConfig };

        // System instruction — Gemini puts it as a top-level field
        const systemText = input.system || '';
        if (systemText) {
            body.systemInstruction = { parts: [{ text: systemText }] };
        }

        const model = input.model || 'gemini-3.5-flash';
        // Gemini signals streaming via the ENDPOINT (:streamGenerateContent?alt=sse),
        // NOT a body field — adding `stream` to the body 400s ("Unknown name stream").
        const method = input.stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
        return {
            url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:${method}`,
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': input.apiKey,
            },
            body,
        };
    },

    extractResponse(data: unknown): NormalizedLLMResponse {
        const d = data as Record<string, unknown>;
        const candidates = d?.candidates as Array<{
            content?: { parts?: Array<{ text?: string }> };
            finishReason?: string;
        }> | undefined;

        const text = candidates?.[0]?.content?.parts?.[0]?.text || null;
        const finishReason = candidates?.[0]?.finishReason || null;

        return { text, raw: data, finishReason };
    },

    parseStreamChunk(data: string): string | null {
        try {
            const parsed = JSON.parse(data);
            return parsed.candidates?.[0]?.content?.parts?.[0]?.text || null;
        } catch {
            return null;
        }
    },

    parseStreamFinishReason(data: string): string | null {
        try {
            const parsed = JSON.parse(data);
            return parsed.candidates?.[0]?.finishReason || null;
        } catch {
            return null;
        }
    },
};

// ════════════════════════════════════════════════
// ▸ ANTHROPIC CLAUDE ADAPTER
// ════════════════════════════════════════════════

export const anthropicAdapter: LLMAdapter = {
    buildRequest(input: AdapterInput) {
        // Anthropic: system is a top-level field, NOT in messages
        // Messages only contain 'user' and 'assistant' roles
        const messages: Array<{ role: string; content: string }> = [];

        for (const msg of input.messages) {
            if (msg.role === 'system') continue; // handled separately
            const text = typeof msg.content === 'string'
                ? msg.content
                : JSON.stringify(msg.content);
            messages.push({ role: msg.role, content: text });
        }

        const body: Record<string, unknown> = {
            model: input.model || 'claude-sonnet-5-5',
            max_tokens: input.maxTokens || 4096,
            messages,
        };

        // System prompt — top-level for Anthropic
        if (input.system) {
            body.system = input.system;
        }

        // Temperature
        if (input.temperature != null) {
            body.temperature = input.temperature;
        }

        // No explicit JSON mode for Anthropic — handled by prompting
        // (Anthropic doesn't have response_format: json_object)

        // Streaming — Anthropic signals via a body flag
        if (input.stream) {
            body.stream = true;
        }

        return {
            url: 'https://api.anthropic.com/v1/messages',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': input.apiKey,
                'anthropic-version': '2023-06-01',
            },
            body,
        };
    },

    extractResponse(data: unknown): NormalizedLLMResponse {
        const d = data as Record<string, unknown>;
        const content = d?.content as Array<{ type?: string; text?: string }> | undefined;

        // Anthropic returns content blocks — get the first text block
        const textBlock = content?.find(b => b.type === 'text');
        const text = textBlock?.text || null;
        const finishReason = (d?.stop_reason as string) || null;

        return { text, raw: data, finishReason };
    },

    parseStreamChunk(data: string): string | null {
        try {
            const parsed = JSON.parse(data);
            // Anthropic streaming: event type is in the parsed object
            if (parsed.type === 'content_block_delta') {
                return parsed.delta?.text || null;
            }
            return null;
        } catch {
            return null;
        }
    },

    parseStreamFinishReason(data: string): string | null {
        try {
            const parsed = JSON.parse(data);
            // Anthropic sends stop_reason on the 'message_delta' event's delta.
            if (parsed.type === 'message_delta') {
                return parsed.delta?.stop_reason || null;
            }
            return null;
        } catch {
            return null;
        }
    },
};

// ════════════════════════════════════════════════
// ▸ OPENROUTER ADAPTER (OpenAI-compatible gateway)
// ════════════════════════════════════════════════

export const openrouterAdapter: LLMAdapter = {
    buildRequest(input: AdapterInput) {
        const caps = getModelCapabilities(input.model);
        const params: Record<string, unknown> = { model: input.model };

        // Token limit
        if (input.maxTokens) {
            if (caps.usesMaxCompletionTokens) {
                params.max_completion_tokens = input.maxTokens;
            } else {
                params.max_tokens = input.maxTokens;
            }
        }

        // Temperature — only if model supports it
        if (input.temperature != null && caps.supportsTemperature) {
            params.temperature = input.temperature;
        }

        // JSON mode
        if (input.jsonMode && caps.supportsJsonMode) {
            params.response_format = { type: 'json_object' };
        }

        // Streaming — OpenAI-compatible body flag
        if (input.stream) {
            params.stream = true;
        }

        // Build messages — system goes as a message (OpenAI-compatible)
        const messages: Array<{ role: string; content: unknown }> = [];
        if (input.system) {
            messages.push({ role: 'system', content: input.system });
        }
        messages.push(...input.messages);

        return {
            url: 'https://openrouter.ai/api/v1/chat/completions',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${input.apiKey}`,
                'HTTP-Referer': 'https://storytown.app',
                'X-Title': 'Story Town',
            },
            body: { ...params, messages },
        };
    },

    // OpenAI-compatible response shape
    extractResponse: openaiAdapter.extractResponse,

    // OpenAI-compatible SSE streaming
    parseStreamChunk: openaiAdapter.parseStreamChunk,
    parseStreamFinishReason: openaiAdapter.parseStreamFinishReason,
};

// ════════════════════════════════════════════════
// ▸ FAL.AI ADAPTER (OpenAI-compatible, proxies OpenRouter's router — t_18de244f)
// ════════════════════════════════════════════════
// "Brain via fal.ai": lets the AD + writing tools think with ONLY a fal key.
// Same wire shape as OpenRouter (fal proxies openrouter/router), but fal's OWN
// auth scheme is "Authorization: Key <key>" — NOT "Bearer <key>" — and no
// HTTP-Referer/X-Title. Live-verified by Axon 2026-11-03 with a real key.

export const falAdapter: LLMAdapter = {
    buildRequest(input: AdapterInput) {
        const caps = getModelCapabilities(input.model);
        const params: Record<string, unknown> = { model: input.model };

        if (input.maxTokens) {
            if (caps.usesMaxCompletionTokens) {
                params.max_completion_tokens = input.maxTokens;
            } else {
                params.max_tokens = input.maxTokens;
            }
        }

        if (input.temperature != null && caps.supportsTemperature) {
            params.temperature = input.temperature;
        }

        if (input.jsonMode && caps.supportsJsonMode) {
            params.response_format = { type: 'json_object' };
        }

        if (input.stream) {
            params.stream = true;
        }

        const messages: Array<{ role: string; content: unknown }> = [];
        if (input.system) {
            messages.push({ role: 'system', content: input.system });
        }
        messages.push(...input.messages);

        return {
            url: 'https://fal.run/openrouter/router/openai/v1/chat/completions',
            headers: {
                'Content-Type': 'application/json',
                // fal's OWN scheme — "Key <key>", never "Bearer <key>".
                'Authorization': `Key ${input.apiKey}`,
            },
            body: { ...params, messages },
        };
    },

    // OpenAI-compatible response shape + SSE streaming (same as OpenRouter).
    extractResponse: openaiAdapter.extractResponse,
    parseStreamChunk: openaiAdapter.parseStreamChunk,
    parseStreamFinishReason: openaiAdapter.parseStreamFinishReason,
};

// ════════════════════════════════════════════════
// ▸ ADAPTER REGISTRY
// ════════════════════════════════════════════════

import type { LLMProvider } from './llmTypes';

// ════════════════════════════════════════════════
// ▸ OLLAMA (LOCAL) ADAPTER
// ════════════════════════════════════════════════
// Ollama exposes an OpenAI-compatible /v1/chat/completions endpoint, so this
// mirrors the OpenAI adapter but points at the local server and needs NO auth.
// This is what lets the Assistant Director run free/offline (e.g. Muse).
// The base URL travels in the apiKey slot (resolver puts ollamaBaseUrl there).

const OLLAMA_DEFAULT_URL = 'http://localhost:11434';

export const ollamaAdapter: LLMAdapter = {
    buildRequest(input: AdapterInput) {
        const base = (input.apiKey && input.apiKey.startsWith('http')) ? input.apiKey : OLLAMA_DEFAULT_URL;
        const messages: Array<{ role: string; content: unknown }> = [];
        if (input.system) messages.push({ role: 'system', content: input.system });
        messages.push(...input.messages);

        const params: Record<string, unknown> = { model: input.model, messages };
        if (input.stream) params.stream = true;
        if (input.temperature != null) params.temperature = input.temperature;
        if (input.maxTokens) params.max_tokens = input.maxTokens;
        if (input.jsonMode) params.response_format = { type: 'json_object' };

        return {
            url: `${base.replace(/\/$/, '')}/v1/chat/completions`,
            headers: { 'Content-Type': 'application/json' },
            body: params,
        };
    },

    // Same OpenAI-compatible response/stream shapes.
    extractResponse: openaiAdapter.extractResponse,
    parseStreamChunk: openaiAdapter.parseStreamChunk,
    parseStreamFinishReason: openaiAdapter.parseStreamFinishReason,
};

const ADAPTERS: Record<LLMProvider, LLMAdapter> = {
    openai: openaiAdapter,
    google: geminiAdapter,
    anthropic: anthropicAdapter,
    openrouter: openrouterAdapter,
    fal: falAdapter,
    ollama: ollamaAdapter,
};

export function getAdapter(provider: LLMProvider): LLMAdapter {
    return ADAPTERS[provider];
}
