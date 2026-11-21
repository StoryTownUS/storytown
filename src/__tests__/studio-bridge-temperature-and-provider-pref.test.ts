import { describe, it, expect, vi, afterEach } from 'vitest';
import { openaiLLMManifest } from '@/lib/studio-bridge/manifests/openai-llm';
import type { LLMGenerationRequest } from '@/lib/studio-bridge/types';
import { generateText } from '@/lib/llm/llmClient';
import { LLMError } from '@/lib/llm/llmNormalize';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';

/* ═══════════════════════════════════════════════════════════════
   BUG 1 — gpt-5.6-terra (and the rest of the GPT-5.6 lineup) rejects
   'temperature' with a live 400. The openai-llm requestTransformer must
   drop it for those models and keep it for a model without the flag.
   ═══════════════════════════════════════════════════════════════ */
describe('openai-llm requestTransformer — supportsTemperature gating', () => {
    const baseReq: LLMGenerationRequest = {
        type: 'llm',
        capability: 'llm-chat',
        prompt: 'hi',
        messages: [{ role: 'user', content: 'hi' }],
        temperature: 0.2,
        model: 'gpt-5.6-terra',
    };

    it('omits temperature for gpt-5.6-terra (verified live 400 on the real API)', () => {
        const wire = openaiLLMManifest.requestTransformer(baseReq);
        expect(wire.body).not.toHaveProperty('temperature');
    });

    it('omits temperature for every GPT-5.6 model (sol/terra/luna)', () => {
        for (const id of ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna']) {
            const wire = openaiLLMManifest.requestTransformer({ ...baseReq, model: id });
            expect(wire.body, `model=${id}`).not.toHaveProperty('temperature');
        }
    });

    it('keeps temperature for a model WITHOUT the flag (gpt-5.4)', () => {
        const wire = openaiLLMManifest.requestTransformer({ ...baseReq, model: 'gpt-5.4' });
        expect((wire.body as Record<string, unknown>).temperature).toBe(0.2);
    });
});

/* ═══════════════════════════════════════════════════════════════
   Loud errors — a 4xx from the provider must surface the provider's own
   error.message (not just "HTTP 400"), never the key/headers.
   ═══════════════════════════════════════════════════════════════ */
describe('generateText — loud 4xx errors include the provider message', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('surfaces the OpenAI temperature-rejection message in the thrown error', async () => {
        vi.stubGlobal('fetch', async () => ({
            ok: false,
            status: 400,
            text: async () => JSON.stringify({
                error: {
                    message: "Unsupported value: 'temperature' does not support 0.2 with this model. Only the default (1) value is supported.",
                    type: 'invalid_request_error',
                    param: 'temperature',
                    code: 'unsupported_value',
                },
            }),
        }));

        await expect(generateText({
            task: 'film-spell-check',
            prompt: 'hi',
            temperature: 0.2,
            llmKeys: { openaiKey: 'sk-test' },
        })).rejects.toThrow(/temperature.*does not support 0\.2/);
    });
});

/* ═══════════════════════════════════════════════════════════════
   JOB 2 — per-tier provider preference for multi-key users.
   'standard' tier (film-spell-check) prefers google when the user holds
   more than one key and picked no brain. Single-key users always get
   their own provider regardless of preference.
   ═══════════════════════════════════════════════════════════════ */
describe('resolveManifestLLM — per-tier provider preference (multi-key only)', () => {
    const SENTINEL = 'CAPTURED_PROVIDER_STOP';

    async function resolvedProviderFor(
        task: 'film-spell-check' | 'general',
        keys: LLMKeyBag,
        brain?: string,
    ): Promise<string> {
        let captured = '';
        vi.stubGlobal('fetch', async (input: unknown, init?: { headers?: Record<string, string> }) => {
            const url = typeof input === 'string' ? input : (input as { url: string }).url;
            if (url.includes('openai.com')) captured = 'openai';
            else if (url.includes('generativelanguage.googleapis.com')) captured = 'google';
            else if (url.includes('anthropic.com')) captured = 'anthropic';
            else if (url.includes('openrouter.ai')) captured = 'openrouter';
            throw new LLMError(SENTINEL, { code: 'NO_CONTENT' });
        });
        try {
            await generateText({ task, prompt: 'hi', llmKeys: keys, brain });
        } catch (err) {
            if (!(err instanceof Error) || !err.message.includes(SENTINEL)) throw err;
        } finally {
            vi.unstubAllGlobals();
        }
        return captured;
    }

    it('keys {openai, google} + task film-spell-check (standard tier) → google', async () => {
        const provider = await resolvedProviderFor('film-spell-check', {
            openaiKey: 'sk-test', googleKey: 'g-test',
        });
        expect(provider).toBe('google');
    });

    it('keys {openai} only → openai (single-key always wins, no preference applied)', async () => {
        const provider = await resolvedProviderFor('film-spell-check', { openaiKey: 'sk-test' });
        expect(provider).toBe('openai');
    });

    it("brain 'openai:gpt-5.6-terra' with both keys → openai (explicit brain overrides preference)", async () => {
        const provider = await resolvedProviderFor(
            'film-spell-check',
            { openaiKey: 'sk-test', googleKey: 'g-test' },
            'openai:gpt-5.6-terra',
        );
        expect(provider).toBe('openai');
    });

    it("a tier WITHOUT a preference (economy/'general') keeps manifest-priority order (openai first)", async () => {
        const provider = await resolvedProviderFor('general', {
            openaiKey: 'sk-test', googleKey: 'g-test',
        });
        expect(provider).toBe('openai');
    });
});
