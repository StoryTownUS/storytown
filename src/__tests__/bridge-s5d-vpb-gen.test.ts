// @vitest-environment jsdom
/* ─── BRIDGE-S5d — Shot/Visualize generation sends the WHOLE key bag ───
 * Owner rule (2026-11-05, "One door"): every AI job runs on whatever keys the user brings.
 * The shot/orbit/sub-shot picture paths used to map the active provider id to ONE key
 * (`userApiKey`) and post a hand-picked list of key fields; the shot video path picked Veo
 * when a Google key box was filled and LTX when fal was; "Extract characters" sent the
 * Google key only. These checks pin the new shape so it can't drift back. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));

import { saveProviderConfig, type UserProviderConfig } from '@/lib/providerStore';
import { initUserScope } from '@/lib/user-storage';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const HAND_KEYS = /\b(openai|google|anthropic|openrouter|fal|stability|kling|ltxApi|bfl|replicate|siliconflow)Key\s*[:,}]/;

describe('BRIDGE-S5d · extract-shot-characters sends llmKeys (the whole LLM bag)', () => {
    beforeEach(() => {
        initUserScope('test-user-bridge-s5d');
        saveProviderConfig({ preferredCloud: 'nano-banana', comfyEnabled: false, googleKey: 'g-test', openaiKey: 'o-test' } as UserProviderConfig);
    });

    it('posts llmKeys with every held LLM key and no top-level googleKey', async () => {
        const calls: { url: string; body: Record<string, unknown> }[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
            return new Response(JSON.stringify({ error: 'stub stop' }), { status: 400 });
        }));
        const { extractShotCharacters } = await import('@/lib/extract-shot-characters');
        const n = await extractShotCharacters({ imageUrl: 'data:image/png;base64,AAAA', shotNumber: 3, worldContext: 'w' });
        expect(n).toBe(0); // the stub's error is reported loud (toast) and resolves 0
        expect(calls).toHaveLength(1);
        expect(calls[0].url).toBe('/api/bible/extract-individuals');
        expect(calls[0].body.googleKey).toBeUndefined();
        expect(calls[0].body.llmKeys).toMatchObject({ googleKey: 'g-test', openaiKey: 'o-test' });
        vi.unstubAllGlobals();
    });

    it('the route reads that shape: llmKeysFromBody({ llmKeys }) yields the Google key', () => {
        expect(llmKeysFromBody({ llmKeys: { googleKey: 'g-test' } }).googleKey).toBe('g-test');
        // legacy callers (ImageEditLightbox) that still send top-level googleKey keep working
        expect(llmKeysFromBody({ googleKey: 'g-legacy' }).googleKey).toBe('g-legacy');
    });

    it('extract-individuals route builds its bag with llmKeysFromBody (not a hand-picked googleKey)', () => {
        const src = read('src/app/api/bible/extract-individuals/route.ts');
        expect(src).toMatch(/resolveLLMKeyBag\(req, llmKeysFromBody\(body\)\)/);
        expect(src).not.toMatch(/googleKey:\s*bodyKey/);
    });
});

describe('BRIDGE-S5d · picture + video paths carry no hand key list', () => {
    const FILES = [
        'src/hooks/use-vpb-generation.ts',
        'src/hooks/vpb-video-generation.ts',
        'src/components/VisualPromptBuilder.tsx',
        'src/lib/extract-shot-characters.ts',
    ];

    it.each(FILES)('%s has no hand-picked key fields and no provider→one-key map', (f) => {
        const src = read(f);
        expect(src).not.toMatch(HAND_KEYS);
        expect(src).not.toMatch(/\buserApiKey\b/);
    });

    it('shot video: no engine choice from which key boxes are filled; sends the whole bag', () => {
        const src = read('src/hooks/vpb-video-generation.ts');
        expect(src).not.toMatch(/userConfig\.(googleKey|falKey)/);
        expect(src).not.toMatch(/'veo'|'ltx'/);
        expect(src).toMatch(/providerKeys: getProviderConfig\(\)/);
    });

    it('orbit + shot pictures: cloud goes through /api/studio-bridge with providerKeys: getProviderConfig()', () => {
        const src = read('src/hooks/use-vpb-generation.ts');
        const bridgePosts = src.match(/fetch\('\/api\/studio-bridge'/g) ?? [];
        expect(bridgePosts.length).toBeGreaterThanOrEqual(2); // shot + orbit
        // every legacy /api/generate-image post (local ComfyUI road) carries the whole bag
        const legacy = src.split("fetch('/api/generate-image'").slice(1);
        expect(legacy.length).toBeGreaterThan(0);
        for (const chunk of legacy) expect(chunk.slice(0, 1200)).toMatch(/providerKeys: getProviderConfig\(\)/);
    });

    it('sub-shot picture: cloud goes through /api/studio-bridge with the whole bag', () => {
        const src = read('src/components/VisualPromptBuilder.tsx');
        expect(src).toMatch(/fetch\('\/api\/studio-bridge'/);
        const legacy = src.split("fetch('/api/generate-image'").slice(1);
        for (const chunk of legacy) expect(chunk.slice(0, 800)).toMatch(/providerKeys: getProviderConfig\(\)/);
    });
});
