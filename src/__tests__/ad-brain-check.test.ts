/* KEEP-3: the AD's "no writer" check asks the Studio Bridge (canRun 'llm-chat') with the user's
   LLM key bag (getLLMKeyBag), never a hand list of key boxes. The old draft built the bag with
   buildKeyBag(config), which only turns Ollama on for the STRING 'true' — but localAiEnabled is a
   BOOLEAN, so an Ollama-only user saw "I need an AI key". */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

let cfg: Record<string, unknown> = {};
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => cfg }));

import { getLLMKeyBag } from '@/lib/llm/llm-keys-client';
import { adHasBrain, adNoBrainLine, adKeyBag, AD_NO_BRAIN_LINE } from '@/lib/assistant-director/ad-brain-check';

describe('KEEP-3 · the AD has a brain only when the Bridge can run a chat model', () => {
    beforeEach(() => { cfg = {}; });

    it('Ollama only (local AI on, a real boolean) → the AD has a brain', () => {
        cfg = { localAiEnabled: true, ollamaBaseUrl: 'http://localhost:11434' };
        const bag = getLLMKeyBag();
        expect(adKeyBag(bag)['OLLAMA_BASE_URL']).toBe('http://localhost:11434');
        expect(adHasBrain(bag)).toBe(true);
        expect(adNoBrainLine(bag)).toBe('');
    });

    it('local AI on with no address typed → the default local address, still a brain', () => {
        cfg = { localAiEnabled: true };
        expect(adHasBrain(getLLMKeyBag())).toBe(true);
    });

    it('local AI off, an Ollama address saved → no brain (the switch decides)', () => {
        cfg = { localAiEnabled: false, ollamaBaseUrl: 'http://localhost:11434' };
        expect(adHasBrain(getLLMKeyBag())).toBe(false);
    });

    it('no keys at all → no brain, and the plain "no writer" line', () => {
        cfg = {};
        const bag = getLLMKeyBag();
        expect(adHasBrain(bag)).toBe(false);
        expect(adNoBrainLine(bag)).toBe(`${AD_NO_BRAIN_LINE.lead} ${AD_NO_BRAIN_LINE.rest}`);
        expect(adNoBrainLine(bag)).toMatch(/I need an AI key to work/);
        expect(adNoBrainLine(bag)).not.toMatch(/error|llm|OPENAI|provider/i);
    });

    it('OpenAI key only → brain', () => {
        cfg = { openaiKey: 'sk-test-only' };
        expect(adHasBrain(getLLMKeyBag())).toBe(true);
    });

    it('a masked key (a pasted display value) is no brain', () => {
        cfg = { openaiKey: 'sk-ab...wxyz' };
        expect(adHasBrain(getLLMKeyBag())).toBe(false);
    });

    it('each other writer key alone → brain (Anthropic, Google, OpenRouter, fal)', () => {
        for (const k of ['anthropicKey', 'googleKey', 'openrouterKey', 'falKey']) {
            cfg = { [k]: 'real-key-value' };
            expect(adHasBrain(getLLMKeyBag()), k).toBe(true);
        }
    });

    it('a picture/video-only key (Kling) is no brain', () => {
        cfg = { klingKey: 'real-key-value' };
        expect(adHasBrain(getLLMKeyBag())).toBe(false);
    });
});

describe('KEEP-3 · source checks', () => {
    const root = process.cwd();
    const hook = readFileSync(join(root, 'src/lib/assistant-director/use-assistant-director.ts'), 'utf8');
    const overlay = readFileSync(join(root, 'src/components/assistant-director/AssistantDirectorOverlay.tsx'), 'utf8');

    it('the AD request body carries no separate openaiKey field (the whole llmKeys bag rides)', () => {
        expect(hook).not.toMatch(/\bopenaiKey\s*[,:]/);
        expect(hook).not.toMatch(/const\s+openaiKey\b/);
        expect(hook).toMatch(/\bllmKeys\b/);
    });

    it('the overlay asks the Bridge (adHasBrain over getLLMKeyBag), not a hand list of keys', () => {
        const fn = overlay.slice(overlay.indexOf('function useHasAnyBrain'), overlay.indexOf('function useHasAnyBrain') + 900);
        expect(fn).toMatch(/adHasBrain\(getLLMKeyBag\(\)\)/);
        expect(fn).not.toMatch(/c\.openaiKey\s*\|\|/);
        // the window shows the same words as AD_NO_BRAIN_LINE (lead in gold) — they must not drift apart
        expect(overlay).toContain(`>${AD_NO_BRAIN_LINE.lead}</b> ${AD_NO_BRAIN_LINE.rest}</span>`);
    });

    it('no process.env in the brain check', () => {
        const src = readFileSync(join(root, 'src/lib/assistant-director/ad-brain-check.ts'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        expect(src).not.toMatch(/process\.env/);
        expect(src).not.toMatch(/console\./);
    });
});
