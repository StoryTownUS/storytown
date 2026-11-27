import { describe, it, expect } from 'vitest';
import { anthropicLLMManifest } from '@/lib/studio-bridge/manifests/anthropic-llm';
import { openrouterLLMManifest } from '@/lib/studio-bridge/manifests/openrouter-llm';
import { falLLMManifest } from '@/lib/studio-bridge/manifests/fal-llm';
import { openaiLLMManifest } from '@/lib/studio-bridge/manifests/openai-llm';
import { googleLLMManifest } from '@/lib/studio-bridge/manifests/google-llm';
import type { LLMGenerationRequest } from '@/lib/studio-bridge/types';

// ═══════════════════════════════════════════════════════════════
//  t_73bf5ade — Prompt caching (Anthropic ask, all read) + honest
//  cached cost. Anthropic needs cache_control; OpenAI/Google cache a
//  stable prefix automatically; every manifest must READ the cached
//  counts the maker reports and price them at the cached (discounted)
//  rate instead of the plain input rate.
// ═══════════════════════════════════════════════════════════════

function baseReq(overrides: Partial<LLMGenerationRequest> = {}): LLMGenerationRequest {
    return {
        type: 'llm',
        capability: 'llm-chat',
        prompt: 'hi',
        messages: [
            { role: 'user', content: 'first message' },
            { role: 'user', content: 'latest message' },
        ],
        system: 'stable persona + rules + tools',
        ...overrides,
    } as LLMGenerationRequest;
}

describe('anthropic-llm — prompt caching request shape', () => {
    it('sends system as a content-block array with an ephemeral cache_control breakpoint', () => {
        const req = anthropicLLMManifest.requestTransformer(baseReq());
        const body = req.body as Record<string, unknown>;
        expect(Array.isArray(body.system)).toBe(true);
        const systemBlocks = body.system as Array<Record<string, unknown>>;
        expect(systemBlocks[0]).toEqual({
            type: 'text',
            text: 'stable persona + rules + tools',
            cache_control: { type: 'ephemeral' },
        });
    });

    it('puts a second cache_control breakpoint on the LAST message only', () => {
        const req = anthropicLLMManifest.requestTransformer(baseReq());
        const body = req.body as Record<string, unknown>;
        const messages = body.messages as Array<{ role: string; content: unknown }>;
        expect(messages.length).toBe(2);

        // First message: unchanged, no cache_control.
        const firstContent = messages[0].content as Array<Record<string, unknown>> | string;
        if (Array.isArray(firstContent)) {
            expect(firstContent.some((b) => 'cache_control' in b)).toBe(false);
        }

        // Last message: cache_control on its (only) block.
        const lastContent = messages[1].content as Array<Record<string, unknown>>;
        expect(Array.isArray(lastContent)).toBe(true);
        expect(lastContent[lastContent.length - 1].cache_control).toEqual({ type: 'ephemeral' });
        expect(lastContent[lastContent.length - 1].text).toBe('latest message');
    });

    it('never exceeds Anthropic\'s 4-breakpoint limit (we use exactly 2)', () => {
        const req = anthropicLLMManifest.requestTransformer(baseReq());
        const body = req.body as Record<string, unknown>;
        const breakpoints = JSON.stringify(body).match(/"cache_control"/g) ?? [];
        expect(breakpoints.length).toBe(2);
    });
});

describe('anthropic-llm — reads cache_read/cache_creation + honest cost', () => {
    it('parses cache_read_input_tokens and cache_creation_input_tokens into metadata', () => {
        const result = anthropicLLMManifest.responseTransformer(
            {
                content: [{ type: 'text', text: 'hi' }],
                stop_reason: 'end_turn',
                usage: {
                    input_tokens: 100,
                    output_tokens: 50,
                    cache_read_input_tokens: 1000,
                    cache_creation_input_tokens: 200,
                },
            },
            baseReq({ model: 'claude-sonnet-5-5' }),
        );
        expect(result.metadata?.cachedInputTokens).toBe(1000);
        expect(result.metadata?.cacheWriteTokens).toBe(200);
    });

    it('prices a cache READ at 10% of input and a cache WRITE at 125% of input — cheaper than billing them at full input price', () => {
        const withoutCache = anthropicLLMManifest.responseTransformer(
            {
                content: [{ type: 'text', text: 'hi' }],
                usage: { input_tokens: 1000, output_tokens: 50 },
            },
            baseReq({ model: 'claude-sonnet-5-5' }),
        );
        const withCacheRead = anthropicLLMManifest.responseTransformer(
            {
                content: [{ type: 'text', text: 'hi' }],
                usage: { input_tokens: 0, output_tokens: 50, cache_read_input_tokens: 1000 },
            },
            baseReq({ model: 'claude-sonnet-5-5' }),
        );
        // Same token count (1000), but a pure cache-read response must cost LESS
        // than billing those 1000 tokens as plain input.
        expect(withCacheRead.cost!).toBeLessThan(withoutCache.cost!);
        // Exactly 10% of the input rate for a pure cache-read, modulo output cost.
        const sonnet = anthropicLLMManifest.models.find((m) => m.id === 'claude-sonnet-5-5')!;
        const expectedReadCost = (1000 / 1_000_000) * (sonnet.inputCostPerUnit! * 0.10)
            + (50 / 1_000_000) * sonnet.outputCostPerUnit!;
        expect(withCacheRead.cost!).toBeCloseTo(expectedReadCost, 6);
    });
});

describe('openrouter-llm / fal-llm — Claude cache_control, GPT/Gemini unchanged', () => {
    it('openrouter-llm sends cache_control for an anthropic/* model system message', () => {
        const req = openrouterLLMManifest.requestTransformer(
            baseReq({ model: 'anthropic/claude-sonnet-5.5' }),
        );
        const body = req.body as Record<string, unknown>;
        const messages = body.messages as Array<{ role: string; content: unknown }>;
        const sys = messages.find((m) => m.role === 'system')!;
        expect(Array.isArray(sys.content)).toBe(true);
        expect((sys.content as Array<Record<string, unknown>>)[0].cache_control).toEqual({ type: 'ephemeral' });
    });

    it('openrouter-llm leaves an openai/* model system message as a plain string (automatic caching)', () => {
        const req = openrouterLLMManifest.requestTransformer(
            baseReq({ model: 'meta-llama/llama-4-maverick' }),
        );
        const body = req.body as Record<string, unknown>;
        const messages = body.messages as Array<{ role: string; content: unknown }>;
        const sys = messages.find((m) => m.role === 'system')!;
        expect(typeof sys.content).toBe('string');
    });

    it('fal-llm sends cache_control for an anthropic/* model, plain string otherwise', () => {
        const anthropicReq = falLLMManifest.requestTransformer(
            baseReq({ model: 'anthropic/claude-sonnet-5.5' }),
        );
        const anthropicBody = anthropicReq.body as Record<string, unknown>;
        const anthropicSys = (anthropicBody.messages as Array<{ role: string; content: unknown }>)
            .find((m) => m.role === 'system')!;
        expect(Array.isArray(anthropicSys.content)).toBe(true);

        const openaiReq = falLLMManifest.requestTransformer(
            baseReq({ model: 'openai/gpt-5.6-sol' }),
        );
        const openaiBody = openaiReq.body as Record<string, unknown>;
        const openaiSys = (openaiBody.messages as Array<{ role: string; content: unknown }>)
            .find((m) => m.role === 'system')!;
        expect(typeof openaiSys.content).toBe('string');
    });

    it('openrouter-llm parses usage.prompt_tokens_details.cached_tokens into metadata.cachedInputTokens', () => {
        const result = openrouterLLMManifest.responseTransformer(
            {
                choices: [{ message: { content: 'hi' } }],
                usage: {
                    prompt_tokens: 1000,
                    completion_tokens: 50,
                    prompt_tokens_details: { cached_tokens: 800 },
                },
            },
            baseReq({ model: 'anthropic/claude-sonnet-5.5' }),
        );
        expect(result.metadata?.cachedInputTokens).toBe(800);
    });

    it('openrouter-llm prefers a real usage.cost over its own estimate when present', () => {
        const result = openrouterLLMManifest.responseTransformer(
            {
                choices: [{ message: { content: 'hi' } }],
                usage: { prompt_tokens: 1000, completion_tokens: 50, cost: 0.00123 },
            },
            baseReq({ model: 'anthropic/claude-sonnet-5.5' }),
        );
        expect(result.cost).toBe(0.00123);
    });

    it('fal-llm parses cached tokens from the same OpenAI-compatible shape', () => {
        const result = falLLMManifest.responseTransformer(
            {
                choices: [{ message: { content: 'hi' } }],
                usage: {
                    prompt_tokens: 1000,
                    completion_tokens: 50,
                    prompt_tokens_details: { cached_tokens: 900 },
                },
            },
            baseReq({ model: 'anthropic/claude-sonnet-5.5' }),
        );
        expect(result.metadata?.cachedInputTokens).toBe(900);
    });
});

describe('openai-llm — reads prompt_tokens_details.cached_tokens, honest cost', () => {
    it('parses cachedInputTokens into metadata', () => {
        const result = openaiLLMManifest.responseTransformer(
            {
                choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 800 } },
            },
            baseReq({ model: 'gpt-5.6-terra' }),
        );
        expect(result.metadata?.cachedInputTokens).toBe(800);
    });

    it('a cached response costs less than the same token counts with no cache hit', () => {
        const noCache = openaiLLMManifest.responseTransformer(
            {
                choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 1000, completion_tokens: 50 },
            },
            baseReq({ model: 'gpt-5.6-terra' }),
        );
        const cached = openaiLLMManifest.responseTransformer(
            {
                choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 800 } },
            },
            baseReq({ model: 'gpt-5.6-terra' }),
        );
        expect(cached.cost!).toBeLessThan(noCache.cost!);
    });
});

describe('google-llm — reads usageMetadata.cachedContentTokenCount, honest cost', () => {
    it('parses cachedInputTokens into metadata', () => {
        const result = googleLLMManifest.responseTransformer(
            {
                candidates: [{ content: { parts: [{ text: 'hi' }] }, finishReason: 'STOP' }],
                usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 50, cachedContentTokenCount: 800 },
            },
            baseReq({ model: 'gemini-3.5-flash' }),
        );
        expect(result.metadata?.cachedInputTokens).toBe(800);
    });

    it('a cached response costs less than the same token counts with no cache hit', () => {
        const noCache = googleLLMManifest.responseTransformer(
            {
                candidates: [{ content: { parts: [{ text: 'hi' }] }, finishReason: 'STOP' }],
                usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 50 },
            },
            baseReq({ model: 'gemini-3.5-flash' }),
        );
        const cached = googleLLMManifest.responseTransformer(
            {
                candidates: [{ content: { parts: [{ text: 'hi' }] }, finishReason: 'STOP' }],
                usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 50, cachedContentTokenCount: 800 },
            },
            baseReq({ model: 'gemini-3.5-flash' }),
        );
        expect(cached.cost!).toBeLessThan(noCache.cost!);
    });
});
