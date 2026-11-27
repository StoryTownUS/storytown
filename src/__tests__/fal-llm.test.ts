import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { falLLMManifest } from '@/lib/studio-bridge/manifests/fal-llm';
import { falAdapter } from '@/lib/llm/llm-adapters';
import { generateText } from '@/lib/llm/llmClient';
import { pickFalModelForTask, FAL_MODEL_BY_MAKER, TIER_MODELS, toFalModelId } from '@/lib/llm/model-tiers';
import { routeFor } from '@/components/settings/BrainPicker';
import { resolveManifestForCapability, route, MissingKeyError } from '@/lib/studio-bridge/routing';
import type { KeyBag } from '@/lib/ai/key-bag';

// ═══════════════════════════════════════════════════════════════
//  t_18de244f — "Brain via fal.ai": AD + every writing tool can think
//  with ONLY a fal key.
//
//  Proven wire shape (Axon, 2026-11-03, owner's real key, from the browser):
//    POST https://fal.run/openrouter/router/openai/v1/chat/completions
//    Authorization: Key <falKey>, Content-Type: application/json
//    body = OpenAI chat-completions shape.
// ═══════════════════════════════════════════════════════════════

function jsonResponse(status: number, body: unknown): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
        text: async () => JSON.stringify(body),
    } as unknown as Response;
}

describe('fal-llm manifest — registration + shape', () => {
    it('is registered in PROVIDERS exactly once', () => {
        const hits = PROVIDERS.filter((p) => p.id === 'fal-llm');
        expect(hits.length).toBe(1);
        expect(hits[0]).toBe(falLLMManifest);
    });

    it('declares llm-chat + llm-vision, auth FAL_KEY, organization fal.ai', () => {
        expect(falLLMManifest.capabilities).toContain('llm-chat');
        expect(falLLMManifest.capabilities).toContain('llm-vision');
        expect(falLLMManifest.auth.envVar).toBe('FAL_KEY');
        expect(falLLMManifest.auth.clientField).toBe('falKey');
        expect(falLLMManifest.organization).toBe('fal.ai');
    });

    it('sits behind every direct/OpenRouter LLM manifest in priority (Auto never jumps the user\'s own key)', () => {
        const direct = PROVIDERS.filter((p) =>
            p.capabilities.includes('llm-chat') &&
            ['openai-llm', 'anthropic-llm', 'google-llm', 'openrouter-llm'].includes(p.id)
        );
        for (const m of direct) {
            expect(falLLMManifest.priority).toBeGreaterThan(m.priority);
        }
    });

    it('reuses the shared validateFalKey — never re-implements its own key check', () => {
        const src = readFileSync(
            join(process.cwd(), 'src/lib/studio-bridge/manifests/fal-llm.ts'),
            'utf-8',
        );
        expect(src).toContain("from '../fal-key-check'");
        expect(src).not.toMatch(/function\s+validateFalKey/);
        expect(falLLMManifest.auth.validate).toBeDefined();
    });
});

describe('fal-llm manifest — requestTransformer / responseTransformer', () => {
    it('builds the proven fal.run OpenRouter-router URL with an OpenAI-shaped body', () => {
        const req = falLLMManifest.requestTransformer({
            type: 'llm',
            capability: 'llm-chat',
            prompt: 'hi',
            messages: [{ role: 'user', content: 'hi' }],
            maxTokens: 500,
            temperature: 0.7,
            model: 'anthropic/claude-sonnet-5.5',
        } as never);

        expect(req.url).toBe('https://fal.run/openrouter/router/openai/v1/chat/completions');
        expect(req.method).toBe('POST');
        const body = req.body as Record<string, unknown>;
        expect(body.model).toBe('anthropic/claude-sonnet-5.5');
        expect(body.max_tokens).toBe(500);
        expect(body.temperature).toBe(0.7);
        expect(body.messages).toEqual([{ role: 'user', content: 'hi' }]);
    });

    it('defaults to Claude Sonnet 5.5 (current id) when no model given (owner: "Claude Sonnet first")', () => {
        const req = falLLMManifest.requestTransformer({
            type: 'llm',
            capability: 'llm-chat',
            prompt: 'hi',
            messages: [{ role: 'user', content: 'hi' }],
        } as never);
        expect((req.body as Record<string, unknown>).model).toBe('anthropic/claude-sonnet-5.5');
    });

    it('auth.injectAuth uses "Key <key>" — NOT "Bearer <key>"', () => {
        const authed = falLLMManifest.auth.injectAuth(
            'https://fal.run/openrouter/router/openai/v1/chat/completions',
            { 'Content-Type': 'application/json' },
            'my-fal-key-123',
        );
        expect(authed.headers['Authorization']).toBe('Key my-fal-key-123');
        expect(authed.headers['Authorization']).not.toContain('Bearer');
    });

    it('parses a normal chat.completion response into text + usage', () => {
        const result = falLLMManifest.responseTransformer(
            {
                choices: [{ message: { content: 'hello from fal' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
            },
            {
                type: 'llm',
                capability: 'llm-chat',
                prompt: 'hi',
                messages: [],
                model: 'anthropic/claude-sonnet-5.5',
            } as never,
        );
        expect(result.metadata?.text).toBe('hello from fal');
        expect(result.metadata?.finishReason).toBe('stop');
        expect(result.metadata?.inputTokens).toBe(10);
        expect(result.metadata?.outputTokens).toBe(5);
        expect(result.cost).toBeGreaterThan(0);
    });

    it('errorMapper surfaces a loud, provider-attributed message — never a silent failure', () => {
        const mapped = falLLMManifest.errorMapper(401, '{"error":"bad key"}');
        expect(mapped.category).toBe('auth_failed');
        expect(mapped.userMessage).toContain('fal.ai');
        expect(mapped.userMessage).toContain('bad key');
    });
});

describe('falAdapter (generateTextSync / child-process path)', () => {
    it('builds the same fal.run URL and "Key" auth header', () => {
        const req = falAdapter.buildRequest({
            model: 'openai/gpt-5.6-sol',
            messages: [{ role: 'user', content: 'hi' }],
            apiKey: 'sync-key-abc',
        } as never);
        expect(req.url).toBe('https://fal.run/openrouter/router/openai/v1/chat/completions');
        expect(req.headers['Authorization']).toBe('Key sync-key-abc');
        expect((req.body as Record<string, unknown>).model).toBe('openai/gpt-5.6-sol');
    });
});

describe('generateText() end-to-end — Auto-brain rule (t_18de244f step 3)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('fal key ONLY → dispatches to fal-llm at the proven URL with Key auth', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(
            jsonResponse(200, {
                choices: [{ message: { content: 'fal-only answer' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
            }),
        );
        vi.stubGlobal('fetch', fetchSpy);

        const result = await generateText({
            task: 'film-spell-check',
            prompt: 'check this',
            llmKeys: { falKey: 'fal-only-key' },
        });

        expect(result.text).toBe('fal-only answer');
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url, init] = fetchSpy.mock.calls[0];
        expect(String(url)).toBe('https://fal.run/openrouter/router/openai/v1/chat/completions');
        expect((init.headers as Record<string, string>)['Authorization']).toBe('Key fal-only-key');
        const sentBody = JSON.parse(init.body as string);
        expect(sentBody.messages).toBeDefined();
    });

    it('anthropic key present (even alongside a fal key) → Auto keeps the direct provider, unchanged', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(
            jsonResponse(200, {
                content: [{ type: 'text', text: 'anthropic answer' }],
                usage: { input_tokens: 3, output_tokens: 2 },
            }),
        );
        vi.stubGlobal('fetch', fetchSpy);

        await generateText({
            task: 'film-spell-check',
            prompt: 'check this',
            llmKeys: { anthropicKey: 'sk-ant-real', falKey: 'fal-also-present' },
        });

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url] = fetchSpy.mock.calls[0];
        // Must hit Anthropic's own API — NOT fal's proxy — when a direct key exists.
        expect(String(url)).not.toContain('fal.run');
        expect(String(url)).toContain('anthropic.com');
    });
});

describe('pickFalModelForTask — Auto is NOT Claude-only (owner amendment 2026-11-03)', () => {
    it('"standard" tier (e.g. film-spell-check) picks Gemini via fal — same maker TIER_PROVIDER_PREFERENCE.standard prefers for direct keys, at THAT tier\'s model (not the flagship default)', () => {
        expect(pickFalModelForTask('film-spell-check')).toBe(toFalModelId('google', TIER_MODELS.google.standard));
        expect(pickFalModelForTask('film-spell-check')).toBe('google/gemini-3.6-flash'); // RETIRED-MODELS-SWAP: 3.5 Flash → 3.6 Flash
    });

    it('no task = flagship → steps down to Claude Sonnet 5.5 through fal (owner 2026-11-03)', () => {
        expect(pickFalModelForTask(undefined)).toBe('anthropic/claude-sonnet-5.5');
    });

    it('"flagship" tier (e.g. open-thought) steps DOWN to the mid tier through fal (owner: flagship via fal too expensive) — anthropic/claude-sonnet-5.5', () => {
        expect(pickFalModelForTask('open-thought')).toBe('anthropic/claude-sonnet-5.5');
    });

    it('offers all three makers at flagship tier — never hardcoded to one id regardless of task', () => {
        const ids = new Set(Object.values(FAL_MODEL_BY_MAKER));
        expect(ids.size).toBe(3);
        expect(ids).toContain('anthropic/claude-opus-5.5');
        expect(ids).toContain('openai/gpt-5.6-sol');
        expect(ids).toContain('google/gemini-3.1-pro-preview');
    });
});

describe('generateText() — fal maker-fallback never out-competes an existing direct key', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('google key present (even though openai/anthropic are missing and a fal key exists) → Auto uses the google key directly, never routes google-via-fal', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(
            jsonResponse(200, {
                candidates: [{ content: { parts: [{ text: 'google answer' }] }, finishReason: 'STOP' }],
                usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2 },
            }),
        );
        vi.stubGlobal('fetch', fetchSpy);

        await generateText({
            task: 'general',
            prompt: 'check this',
            llmKeys: { googleKey: 'real-google-key', falKey: 'fal-also-present' },
        });

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url] = fetchSpy.mock.calls[0];
        expect(String(url)).not.toContain('fal.run');
        expect(String(url)).toContain('generativelanguage.googleapis.com');
    });
});

describe('Brain menu — every fal-llm option label carries "via fal.ai" (owner, brain menu wording)', () => {
    it('routeFor(FAL_KEY, ...) always returns "via fal.ai"', () => {
        expect(routeFor('FAL_KEY', 'fal.ai', 'fal-llm')).toBe('via fal.ai');
    });

    it('every model in the fal-llm manifest renders a label containing "via fal.ai"', () => {
        const route = routeFor(falLLMManifest.auth.envVar, falLLMManifest.organization, falLLMManifest.id);
        expect(route).toBe('via fal.ai');
        for (const model of falLLMManifest.models) {
            const renderedLabel = `${model.name} — ${route}`;
            expect(renderedLabel).toContain('via fal.ai');
        }
    });

    it('a direct manifest (e.g. anthropic-llm) never carries "via fal.ai"', () => {
        const anthropicManifest = PROVIDERS.find((p) => p.id === 'anthropic-llm')!;
        const route = routeFor(anthropicManifest.auth.envVar, anthropicManifest.organization, anthropicManifest.id);
        expect(route).not.toContain('via fal.ai');
        expect(route).toContain('Direct ·');
    });
});

describe('Studio Bridge route() — the AD\'s llm-chat path (t_54e861a2, bridge-only fix)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('resolveManifestForCapability picks fal-llm for llm-chat with ONLY a FAL_KEY — no MissingKeyError', () => {
        const keyBag: KeyBag = { FAL_KEY: 'fal-only-key' };
        const manifest = resolveManifestForCapability('llm-chat', keyBag);
        expect(manifest.id).toBe('fal-llm');
    });

    it('a bag with NO llm-chat key at all still throws MissingKeyError (sanity: the guard still fires)', () => {
        expect(() => resolveManifestForCapability('llm-chat', {})).toThrow(MissingKeyError);
    });

    it('the MissingKeyError message lists FAL_KEY and never tells the user to use an env var (BYOK)', () => {
        try {
            resolveManifestForCapability('llm-chat', {});
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(MissingKeyError);
            const msg = (e as Error).message;
            expect(msg).toContain('FAL_KEY');
            expect(msg).not.toContain('environment variable');
        }
    });

    it('route() with ONLY a FAL_KEY dispatches an llm-chat request to the fal.run URL (the AD\'s exact path)', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(
            jsonResponse(200, {
                choices: [{ message: { content: 'fal-only via bridge route()' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
            }),
        );
        vi.stubGlobal('fetch', fetchSpy);

        const result = await route(
            {
                type: 'llm',
                capability: 'llm-chat',
                prompt: 'how many scenes does Maya Test have',
                messages: [{ role: 'user', content: 'how many scenes does Maya Test have' }],
            } as never,
            { FAL_KEY: 'fal-only-key' },
        );

        expect(result.provider).toBe('fal-llm');
        expect((result.metadata?.text)).toBe('fal-only via bridge route()');
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url, init] = fetchSpy.mock.calls[0];
        expect(String(url)).toBe('https://fal.run/openrouter/router/openai/v1/chat/completions');
        expect((init.headers as Record<string, string>)['Authorization']).toBe('Key fal-only-key');
    });
});

describe('fal-llm models = SAME current models as the direct keys (t_a61d3891, card: fal brain = same current models as direct keys)', () => {
    const MAKERS = ['openai', 'anthropic', 'google'] as const;
    const TIERS = ['flagship', 'standard', 'economy'] as const;

    it('has exactly 9 models (3 makers × 3 tiers, de-duplicated) — no stray/stale extras', () => {
        expect(falLLMManifest.models.length).toBe(9);
    });

    it('every direct LLM tier model (TIER_MODELS) has a via-fal twin with the same maker/model', () => {
        for (const maker of MAKERS) {
            for (const tier of TIERS) {
                const directId = TIER_MODELS[maker][tier];
                const falId = toFalModelId(maker, directId);
                const twin = falLLMManifest.models.find((m) => m.id === falId);
                expect(twin, `missing fal twin for ${maker} ${tier} (${directId} → ${falId})`).toBeDefined();
            }
        }
    });

    it('never carries the old stale quick-test ids (claude-sonnet-4.6, gpt-4.1, gemini-2.5-flash)', () => {
        const ids = falLLMManifest.models.map((m) => m.id);
        expect(ids).not.toContain('anthropic/claude-sonnet-4.6');
        expect(ids).not.toContain('openai/gpt-4.1');
        expect(ids).not.toContain('google/gemini-2.5-flash');
    });

    it('Auto(fal only, open-thought) steps down to Claude Sonnet 5.5, never a flagship (owner 2026-11-03)', () => {
        expect(pickFalModelForTask('open-thought')).toBe('anthropic/claude-sonnet-5.5');
    });
});

// ═══════════════════════════════════════════════════════════════
//  NOT verified by this route (tell the AD plainly, don't hide it):
//  streaming and tool/function calls were never part of Axon's live
//  proof. This manifest's requestTransformer never sets `stream` or
//  forwards `tools`/`tool_calls` — generateText() here is always a
//  single non-streaming call, same as every manifest-driven LLM call,
//  so this is not a regression — but a future AD feature that NEEDS
//  live token streaming or function-calling through fal specifically
//  must live-verify that path first, the same way Axon did for chat.
// ═══════════════════════════════════════════════════════════════

describe('AD route picks the SAME fal Auto model (owner 2026-11-03: no flagship via fal)', () => {
    it("resolveModelForTask('fal', 'open-thought') === pickFalModelForTask('open-thought')", async () => {
        const { resolveModelForTask } = await import('../lib/llm/model-tiers');
        expect(resolveModelForTask('fal', 'open-thought')).toBe(pickFalModelForTask('open-thought'));
        expect(resolveModelForTask('fal', 'open-thought')).toBe('anthropic/claude-sonnet-5.5');
    });
});
