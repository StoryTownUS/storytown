import { describe, it, expect } from 'vitest';
import { googleLLMManifest, answerCapFor } from '@/lib/studio-bridge/manifests/google-llm';

/* L-1 (live 2026-11-23): Prompt Composer on Gemini 3.1 Pro said "The AI ran out of room before finishing" every time —
   maxTokens 700 went out as maxOutputTokens, which Google counts as thinking + answer. A caller's maxTokens = the
   ANSWER's room; the Google door adds the thinking room the maker documents (or leaves the cap off). Thinking is never
   lowered: no thinkingConfig is sent. https://ai.google.dev/gemini-api/docs/thinking */
const sent = (model: string, maxTokens: number) => googleLLMManifest.requestTransformer({
    type: 'llm', capability: 'llm-chat', prompt: 'P', system: 'S', model, maxTokens,
    messages: [{ role: 'user', content: 'Rough shot' }],
} as never).body as { generationConfig: Record<string, unknown> };

describe('Gemini thinking room (L-1)', () => {
    it('Gemini 3 (Composer 700 / Enhance 200): no cap that thinking can eat, thinking left at the maker default', () => {
        for (const m of ['gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.5-flash-lite']) {
            const g = sent(m, 700).generationConfig;
            expect(g.maxOutputTokens, m).toBeUndefined();
            expect(g.thinkingConfig, m).toBeUndefined();
        }
    });
    it('Gemini 2.5: the answer room + the documented max thinkingBudget', () => {
        expect(sent('gemini-2.5-flash', 200).generationConfig.maxOutputTokens).toBe(200 + 24_576);
        expect(answerCapFor('gemini-2.5-pro', 700)).toBe(700 + 32_768);
    });
    it('a model that does not think keeps the caller\'s number; no number = no cap', () => {
        expect(answerCapFor('gemini-2.0-flash', 200)).toBe(200);
        expect(answerCapFor('gemini-3.1-pro-preview')).toBeUndefined();
    });
});

describe('OpenAI reasoning room (L-1, same trap)', () => {
    it('a GPT-5.6 (always reasons) gets the answer room + OpenAI\'s 25,000 reasoning reserve; gpt-5.4 keeps the number', async () => {
        const { openaiLLMManifest, OPENAI_REASONING_ROOM } = await import('@/lib/studio-bridge/manifests/openai-llm');
        const body = (model: string) => openaiLLMManifest.requestTransformer({
            type: 'llm', capability: 'llm-chat', prompt: 'P', model, maxTokens: 700, messages: [{ role: 'user', content: 'x' }],
        } as never).body as Record<string, unknown>;
        expect(body('gpt-5.6-sol').max_completion_tokens).toBe(700 + OPENAI_REASONING_ROOM);
        expect(OPENAI_REASONING_ROOM).toBe(25_000);
        expect(body('gpt-5.4').max_completion_tokens).toBe(700);
    });
});
