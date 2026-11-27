import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateText } from '@/lib/llm/llmClient';
import { isLengthCutOff, CUT_OFF_MESSAGE } from '@/lib/llm/llmNormalize';

/* ═══════════════════════════════════════════════════════════════
   Regression test for docs/design/ai-reply-limits-audit.md.

   House rule: a manifest response with finishReason === 'length' (or the
   provider-specific spelling 'max_tokens' / 'MAX_TOKENS') AND non-empty
   partial text must throw a loud, specific CUT_OFF error from
   generateText() — never a silent success with truncated text, and never
   a generic "invalid JSON" / "No content" error that hides the real cause.
   ═══════════════════════════════════════════════════════════════ */
describe('generateText — centralized loud cut-off (ai-reply-limits-audit.md)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('throws CUT_OFF (not success) when OpenAI returns finish_reason=length with partial text', async () => {
        vi.stubGlobal('fetch', async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                choices: [{
                    message: { content: '{"findings": [' }, // visibly truncated mid-JSON
                    finish_reason: 'length',
                }],
                usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
            }),
        }));

        const call = generateText({
            task: 'film-spell-check',
            prompt: 'hi',
            llmKeys: { openaiKey: 'sk-test' },
        });

        await expect(call).rejects.toThrow(CUT_OFF_MESSAGE);
        await expect(call.catch((e) => e)).resolves.toMatchObject({ code: 'CUT_OFF' });
    });

    it('throws CUT_OFF for Anthropic-shaped stop_reason=max_tokens', async () => {
        vi.stubGlobal('fetch', async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                content: [{ type: 'text', text: 'The screenplay opens on INT. KITCHEN' }],
                stop_reason: 'max_tokens',
                usage: { input_tokens: 10, output_tokens: 10 },
            }),
        }));

        const call = generateText({
            task: 'screenplay',
            prompt: 'hi',
            llmKeys: { anthropicKey: 'sk-ant-test' },
        });

        await expect(call).rejects.toThrow(CUT_OFF_MESSAGE);
    });

    it('throws CUT_OFF for Google-shaped finishReason=MAX_TOKENS (case-insensitive)', async () => {
        vi.stubGlobal('fetch', async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                candidates: [{
                    content: { parts: [{ text: 'partial shot list' }] },
                    finishReason: 'MAX_TOKENS',
                }],
                usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, totalTokenCount: 20 },
            }),
        }));

        await expect(generateText({
            task: 'shot-breakdown',
            prompt: 'hi',
            llmKeys: { googleKey: 'g-test' },
        })).rejects.toThrow(CUT_OFF_MESSAGE);
    });

    it('does NOT throw on a normal finish_reason=stop with full text (no false positive)', async () => {
        vi.stubGlobal('fetch', async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                choices: [{
                    message: { content: 'A complete, non-truncated reply.' },
                    finish_reason: 'stop',
                }],
                usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
            }),
        }));

        const result = await generateText({
            task: 'general',
            prompt: 'hi',
            llmKeys: { openaiKey: 'sk-test' },
        });
        expect(result.text).toBe('A complete, non-truncated reply.');
    });

    it('allowPartialOnCutoff opt-in returns the partial text instead of throwing', async () => {
        vi.stubGlobal('fetch', async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                choices: [{
                    message: { content: 'partial but caller wants it' },
                    finish_reason: 'length',
                }],
                usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
            }),
        }));

        const result = await generateText({
            task: 'general',
            prompt: 'hi',
            llmKeys: { openaiKey: 'sk-test' },
            allowPartialOnCutoff: true,
        });
        expect(result.text).toBe('partial but caller wants it');
        expect(result.finishReason).toBe('length');
    });
});

describe('isLengthCutOff — provider spelling coverage', () => {
    it('recognizes every known provider spelling, case-insensitively', () => {
        expect(isLengthCutOff('length')).toBe(true);
        expect(isLengthCutOff('max_tokens')).toBe(true);
        expect(isLengthCutOff('MAX_TOKENS')).toBe(true);
        expect(isLengthCutOff('stop')).toBe(false);
        expect(isLengthCutOff(null)).toBe(false);
        expect(isLengthCutOff(undefined)).toBe(false);
    });
});
