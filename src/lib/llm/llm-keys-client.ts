/* ─── LLM Key Helpers (client-side) ─── */
/* Extracts LLM-relevant keys from the provider config for sending to API routes. */

import { getProviderConfig } from '@/lib/providerStore';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';

/**
 * Build the LLM key bag from the user's provider config.
 * Call this client-side to include in API route request bodies.
 */
export function getLLMKeyBag(): LLMKeyBag {
    const cfg = getProviderConfig();
    return {
        openaiKey: cfg.openaiKey,
        googleKey: cfg.googleKey,
        anthropicKey: cfg.anthropicKey,
        openrouterKey: cfg.openrouterKey,
        falKey: cfg.falKey,
        // Local AD: only enable the Ollama fallback when the user turned it on.
        ollamaBaseUrl: cfg.localAiEnabled ? (cfg.ollamaBaseUrl || 'http://localhost:11434') : undefined,
    };
}

/**
 * Get the stored brain selection (provider:model).
 * Returns undefined if no explicit brain is selected (auto-resolve).
 */
export function getSelectedBrain(): string | undefined {
    if (typeof window === 'undefined') return undefined;
    try {
        return localStorage.getItem('storytown-selected-brain') || undefined;
    } catch {
        return undefined;
    }
}

/**
 * Set the brain selection.
 */
export function setSelectedBrain(brain: string | undefined): void {
    if (typeof window === 'undefined') return;
    try {
        if (brain) {
            localStorage.setItem('storytown-selected-brain', brain);
        } else {
            localStorage.removeItem('storytown-selected-brain');
        }
    } catch { /* quota */ }
    // ai-out-of-credits: another door (the "Use Claude Opus" offer) sets the brain → Settings' BrainPicker in THIS tab
    // re-reads it too (it listens to 'storage', which the browser only fires in OTHER tabs).
    try { window.dispatchEvent(new StorageEvent('storage', { key: 'storytown-selected-brain' })); } catch { /* old browser */ }
}
