/* ─── LLM Gateway — Response Normalization ─── */

import type { NormalizedLLMResponse } from './llmTypes';

// ════════════════════════════════════════════════
// ▸ NORMALIZED RESPONSE EXTRACTION
// ════════════════════════════════════════════════
/**
 * Extract text content from any OpenAI response format:
 * - Chat Completions API: data.choices[0].message.content
 * - Responses API: data.output[0].content[0].text or data.output_text
 * - Future formats: data.output (string)
 */
export function extractLLMResponse(data: unknown): NormalizedLLMResponse {
    const d = data as Record<string, unknown>;

    const text =
        // Chat Completions format (GPT-4o, GPT-5 via /v1/chat/completions)
        (d?.choices as Array<{ message?: { content?: string }; finish_reason?: string }>)?.[0]
            ?.message?.content
        // Responses API: output_text shorthand
        || (typeof d?.output_text === 'string' ? d.output_text as string : null)
        // Responses API: output[0].content[0].text
        || (d?.output as Array<{ content?: Array<{ text?: string }>; finish_reason?: string }>)?.[0]
            ?.content?.[0]?.text
        // Responses API: output as raw string
        || (typeof d?.output === 'string' ? d.output as string : null)
        // Nothing found
        || null;

    const finishReason =
        (d?.choices as Array<{ finish_reason?: string }>)?.[0]?.finish_reason
        || (d?.output as Array<{ finish_reason?: string }>)?.[0]?.finish_reason
        || null;

    return { text, raw: data, finishReason };
}

// ════════════════════════════════════════════════
// ▸ STRUCTURED ERROR CLASS
// ════════════════════════════════════════════════
export type LLMErrorCode =
    | 'MISSING_KEY'
    | 'BAD_RESPONSE'
    | 'RATE_LIMIT'
    | 'UPSTREAM_FAILURE'
    | 'NO_CONTENT'
    | 'CUT_OFF'
    | 'TIMEOUT'
    | 'PARSE_ERROR'
    | 'LLM_ERROR';

// ════════════════════════════════════════════════
// ▸ CUT-OFF DETECTION (shared — llmClient + the AD chat route)
// ════════════════════════════════════════════════
/**
 * The ONE place that recognizes a length-limit cut-off across providers:
 * OpenAI/OpenRouter/Ollama send 'length', Anthropic sends 'max_tokens',
 * Google sends 'MAX_TOKENS'. Every caller must use this instead of
 * re-deriving the regex, or a provider's exact casing will slip through
 * silently (per the ai-reply-limits-audit.md cross-cutting finding).
 */
export function isLengthCutOff(finishReason: string | null | undefined): boolean {
    return /^(length|max_tokens)$/i.test(finishReason || '');
}

/** The one loud, user-facing message for a length cut-off. Never re-worded per route. */
export const CUT_OFF_MESSAGE =
    'The AI ran out of room before finishing — try again, or ask for a smaller piece.';

export class LLMError extends Error {
    code: LLMErrorCode;
    status?: number;
    details?: unknown;

    constructor(
        message: string,
        opts?: { code?: LLMErrorCode; status?: number; details?: unknown },
    ) {
        super(message);
        this.name = 'LLMError';
        this.code = opts?.code ?? 'LLM_ERROR';
        this.status = opts?.status;
        this.details = opts?.details;
    }
}

// ════════════════════════════════════════════════
// ▸ TOLERANT JSON EXTRACTOR
// ════════════════════════════════════════════════
/**
 * Extract JSON from LLM text output, tolerating:
 * 1. Pure JSON text
 * 2. Markdown ```json ... ``` fences (anchored)
 * 3. Preamble text before a ```json fence (Claude often does this)
 * 4. First { … last } span as a last resort
 */
export function extractJSON<T = unknown>(text: string): T {
    let cleaned = text.trim();

    // 1. Try raw JSON.parse first (cheapest path, handles OpenAI jsonMode)
    try { return JSON.parse(cleaned); } catch { /* continue */ }

    // 2. Strip anchored ```json ... ``` fences
    const anchoredFence = cleaned.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```\s*$/);
    if (anchoredFence) {
        try { return JSON.parse(anchoredFence[1].trim()); } catch { /* continue */ }
    }

    // 3. Find ```json ... ``` anywhere (preamble before the fence)
    const anyFence = cleaned.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
    if (anyFence) {
        try { return JSON.parse(anyFence[1].trim()); } catch { /* continue */ }
    }

    // 4. First { … last } span (most aggressive)
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
        const extracted = cleaned.slice(firstBrace, lastBrace + 1);
        try { return JSON.parse(extracted); } catch { /* fall through to throw */ }
    }

    // 5. Nothing worked — throw with context
    throw new SyntaxError(`extractJSON: could not find valid JSON in text (${cleaned.length} chars)`);
}
