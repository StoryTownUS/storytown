/* ═══════════════════════════════════════════════════════════════
   BRIDGE-S1a — llmKeysFromBody: merges body.llmKeys / body.providerKeys /
   legacy top-level fields into one LLMKeyBag, in that priority order.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

describe('llmKeysFromBody', () => {
    it('reads from body.llmKeys', () => {
        const bag = llmKeysFromBody({ llmKeys: { openaiKey: 'sk-abc' } });
        expect(bag).toEqual({ openaiKey: 'sk-abc' });
    });

    it('reads from body.providerKeys (full client config) when llmKeys is absent', () => {
        const bag = llmKeysFromBody({ providerKeys: { googleKey: 'g-123', unrelatedField: 'x' } });
        expect(bag).toEqual({ googleKey: 'g-123' });
    });

    it('reads legacy top-level fields when neither llmKeys nor providerKeys carry them', () => {
        const bag = llmKeysFromBody({ anthropicKey: 'ak-1', openrouterKey: 'or-1' });
        expect(bag).toEqual({ anthropicKey: 'ak-1', openrouterKey: 'or-1' });
    });

    it('merges across all three sources per-field, llmKeys winning over providerKeys winning over top-level', () => {
        const bag = llmKeysFromBody({
            llmKeys: { openaiKey: 'from-llmKeys' },
            providerKeys: { openaiKey: 'from-providerKeys', googleKey: 'from-providerKeys-google' },
            openaiKey: 'from-top-level',
            falKey: 'from-top-level-fal',
        });
        expect(bag).toEqual({
            openaiKey: 'from-llmKeys',
            googleKey: 'from-providerKeys-google',
            falKey: 'from-top-level-fal',
        });
    });

    it('carries ollamaBaseUrl (previously dropped by every hand-built bag)', () => {
        const bag = llmKeysFromBody({ llmKeys: { ollamaBaseUrl: 'http://localhost:11434' } });
        expect(bag).toEqual({ ollamaBaseUrl: 'http://localhost:11434' });
    });

    it('trims whitespace', () => {
        const bag = llmKeysFromBody({ llmKeys: { openaiKey: '  sk-abc  ' } });
        expect(bag.openaiKey).toBe('sk-abc');
    });

    it('ignores empty/whitespace-only values, falling through to the next source', () => {
        const bag = llmKeysFromBody({
            llmKeys: { openaiKey: '   ' },
            providerKeys: { openaiKey: 'real-key' },
        });
        expect(bag.openaiKey).toBe('real-key');
    });

    it('ignores non-string values', () => {
        const bag = llmKeysFromBody({ llmKeys: { openaiKey: 12345 as unknown as string } });
        expect(bag.openaiKey).toBeUndefined();
    });

    it('returns an empty bag for a missing/null body', () => {
        expect(llmKeysFromBody(null)).toEqual({});
        expect(llmKeysFromBody(undefined)).toEqual({});
        expect(llmKeysFromBody({})).toEqual({});
    });
});

describe('llmKeysFromBody — Ollama gate on the full config (Axon review)', () => {
    it('ignores providerKeys.ollamaBaseUrl when local AI is off', () => {
        expect(llmKeysFromBody({ providerKeys: { ollamaBaseUrl: 'http://localhost:11434', localAiEnabled: false } }).ollamaBaseUrl).toBeUndefined();
    });
    it('takes it when local AI is on', () => {
        expect(llmKeysFromBody({ providerKeys: { ollamaBaseUrl: 'http://box:11434', localAiEnabled: true } }).ollamaBaseUrl).toBe('http://box:11434');
    });
});
