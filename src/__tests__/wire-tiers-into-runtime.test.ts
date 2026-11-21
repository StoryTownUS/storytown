/* ─── Acceptance: tier system wired into the LIVE runtime path ───
 *
 * Proves that generateText() -> resolveManifestLLM() picks the model from the
 * task's TIER (opts.task -> TIER_MODELS[provider][tier]) — NOT blindly
 * manifest.models[0] — and that the LIVE path AGREES with getModelPlan() for
 * every text task on every cloud provider.
 *
 * Strategy: mock global.fetch to CAPTURE the model actually placed on the wire
 * (OpenAI/Anthropic put it in the JSON body; Google puts it in the URL), then
 * throw a sentinel so we never touch a real provider. BYOK is honored — each
 * run passes only one provider's key in llmKeys.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateText } from '@/lib/llm/llmClient';
import { getModelPlan, resolveModelForTask } from '@/lib/llm/model-tiers';
import { TASK_TIERS, TASK_CHANNELS } from '@/lib/llm/llmModels';
import { LLMError } from '@/lib/llm/llmNormalize';
import type { AITask, LLMProvider, LLMKeyBag } from '@/lib/llm/llmTypes';

const SENTINEL = 'CAPTURED_MODEL_STOP';

/** Capture the model dispatched to the wire on the LIVE path, without a real call. */
async function wireModelFor(task: AITask, keys: LLMKeyBag): Promise<string> {
    let captured = '';
    // Throw an LLMError (non-retryable) so generateText rethrows immediately —
    // no retry backoff, no real provider call.
    vi.stubGlobal('fetch', async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input.url;
        const urlMatch = /\/models\/([^:?/]+):generateContent/.exec(url);
        let bodyModel = '';
        try { bodyModel = JSON.parse(init?.body ?? '{}').model ?? ''; } catch { /* ignore */ }
        captured = bodyModel || (urlMatch ? urlMatch[1] : '');
        throw new LLMError(SENTINEL, { code: 'NO_CONTENT' });
    });
    try {
        await generateText({ task, prompt: 'hi', llmKeys: keys });
    } catch (err) {
        if (!(err instanceof Error) || !err.message.includes(SENTINEL)) throw err;
    } finally {
        vi.unstubAllGlobals();
    }
    return captured;
}

const KEY_BAGS: Record<LLMProvider, LLMKeyBag> = {
    openai:     { openaiKey: 'sk-test-openai' },
    google:     { googleKey: 'test-google' },
    anthropic:  { anthropicKey: 'sk-ant-test' },
    openrouter: { openrouterKey: 'sk-or-test' },
    ollama:     { ollamaBaseUrl: 'http://localhost:11434' },
};

const TEXT_TASKS = (Object.keys(TASK_TIERS) as AITask[]).filter(t => TASK_CHANNELS[t] === 'text');

afterEach(() => vi.restoreAllMocks());

describe('LIVE resolveManifestLLM honors task->tier (not manifest.models[0])', () => {
    // Spot-check the three headdev-named tiers on OpenAI.
    it('OpenAI: story-writer=flagship(sol), a standard task=terra, bible-extractor=economy(luna)', async () => {
        expect(await wireModelFor('story-writer', KEY_BAGS.openai)).toBe('gpt-5.6-sol');
        expect(await wireModelFor('condense-screenplay', KEY_BAGS.openai)).toBe('gpt-5.6-terra');
        expect(await wireModelFor('bible-extractor', KEY_BAGS.openai)).toBe('gpt-5.6-luna');
    });

    it('Google: flagship/standard/economy route to the Gemini tier ids', async () => {
        expect(await wireModelFor('story-writer', KEY_BAGS.google)).toBe('gemini-3.1-pro-preview');
        expect(await wireModelFor('condense-screenplay', KEY_BAGS.google)).toBe('gemini-3.5-flash');
        expect(await wireModelFor('bible-extractor', KEY_BAGS.google)).toBe('gemini-3.5-flash-lite');
    });

    it('Anthropic: flagship/standard/economy route to the Claude tier ids', async () => {
        expect(await wireModelFor('story-writer', KEY_BAGS.anthropic)).toBe('claude-opus-5-5');
        expect(await wireModelFor('condense-screenplay', KEY_BAGS.anthropic)).toBe('claude-sonnet-5-5');
        expect(await wireModelFor('bible-extractor', KEY_BAGS.anthropic)).toBe('claude-haiku-4-5');
    });
});

describe('LIVE path AGREES with getModelPlan() for every text task × provider', () => {
    for (const provider of ['openai', 'google', 'anthropic'] as LLMProvider[]) {
        it(`${provider}: getModelPlan == wire model for all ${TEXT_TASKS.length} text tasks`, async () => {
            const plan = getModelPlan(KEY_BAGS[provider], { provider });
            const planByTask = new Map(plan.map(r => [r.task, r.model]));
            for (const task of TEXT_TASKS) {
                const planModel = planByTask.get(task);
                const wireModel = await wireModelFor(task, KEY_BAGS[provider]);
                expect(wireModel, `task=${task} provider=${provider}`).toBe(planModel);
                // sanity: also equals the pure resolver
                expect(wireModel).toBe(resolveModelForTask(provider, task));
            }
        });
    }
});

describe('SAFETY: tier model absent from a manifest falls back to models[0] + loud warn', () => {
    it('warns and falls back when TIER model is not served by the manifest', async () => {
        // Monkeypatch the OpenAI manifest to DROP the tier id story-writer resolves to
        // (gpt-5.6-sol), forcing the drift branch. Restore after.
        const { PROVIDERS } = await import('@/lib/studio-bridge/registry');
        const openai = PROVIDERS.find(m => m.id === 'openai-llm')!;
        const original = openai.models;
        const drifted = original.filter(m => m.id !== 'gpt-5.6-sol');
        // put a non-tier model first so fallback is observable and distinct
        (openai as { models: typeof original }).models = drifted;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const wire = await wireModelFor('story-writer', KEY_BAGS.openai);
            expect(wire).toBe(drifted[0].id);        // fell back to models[0]
            expect(wire).not.toBe('gpt-5.6-sol');    // did NOT send the unserved tier id
            expect(warn).toHaveBeenCalled();          // loud
            const msg = warn.mock.calls.map(c => String(c[0])).join('\n');
            expect(msg).toMatch(/drift/i);
            expect(msg).toMatch(/gpt-5\.6-sol/);
        } finally {
            (openai as { models: typeof original }).models = original;
            warn.mockRestore();
        }
    });
});
