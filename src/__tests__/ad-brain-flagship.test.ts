/* The AD runs on the top tier the user's keys allow (the owner, 2026-10-14).
   Pure check of the resolution the open-thought route uses: verified llm-chat
   manifests in bridge priority order → resolveModelForTask(provider, 'open-thought'). */
import { describe, it, expect } from 'vitest';
import { getVerifiedProvidersForCapability } from '@/lib/studio-bridge/registry';
import { resolveModelForTask, TIER_MODELS } from '@/lib/llm/model-tiers';
import { TASK_TIERS } from '@/lib/llm/llmModels';
import type { LLMProvider } from '@/lib/llm/llmTypes';

function adModel(keyBag: Record<string, string>, preferred?: string) {
    const available = getVerifiedProvidersForCapability('llm-chat', keyBag);
    const chosen = available.find((m) => m.id === preferred) ?? available[0];
    if (!chosen) return undefined;
    return resolveModelForTask(chosen.id.replace(/-llm$/, '') as LLMProvider, 'open-thought');
}

describe('Assistant Director brain = flagship tier', () => {
    it("'open-thought' is a flagship task", () => {
        expect(TASK_TIERS['open-thought']).toBe('flagship');
    });
    it('Anthropic-only key → the Anthropic flagship', () => {
        expect(adModel({ ANTHROPIC_API_KEY: 'k' })).toBe(TIER_MODELS.anthropic.flagship);
    });
    it('Google-only key → the Google flagship', () => {
        expect(adModel({ GOOGLE_AI_API_KEY: 'k' })).toBe(TIER_MODELS.google.flagship);
    });
    it('OpenAI-only key → the OpenAI flagship', () => {
        expect(adModel({ OPENAI_API_KEY: 'k' })).toBe(TIER_MODELS.openai.flagship);
    });
    it('a brain pick of a provider still gets that provider\'s flagship', () => {
        expect(adModel({ OPENAI_API_KEY: 'k', ANTHROPIC_API_KEY: 'k' }, 'anthropic-llm'))
            .toBe(TIER_MODELS.anthropic.flagship);
    });
    it('no key → undefined (the bridge then raises its loud missing-key error)', () => {
        expect(adModel({})).toBeUndefined();
    });
});
