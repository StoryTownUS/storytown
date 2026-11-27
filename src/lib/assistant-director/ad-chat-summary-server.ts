/* ad-chat-summary-server.ts — AD-M1: the server half of the chat summary (/api/ad-chat-summary):
   the user's keys → a KeyBag, and the cheapest text model those keys reach. SERVER ONLY. BYOK: keys come from
   the request body, never env, never logged. The call itself goes through the Studio Bridge route(). */

import { getVerifiedProvidersForCapability } from '@/lib/studio-bridge/registry';
import { resolveModelForTask } from '@/lib/llm/model-tiers';
import { getLLMPricing } from '@/lib/llm/llmPricing';
import type { LLMProvider } from '@/lib/llm/llmTypes';
import type { KeyBag } from '@/lib/ai/key-bag';

/** The summary's task (economy tier in TASK_TIERS; Usage shows it as "AD chat summary"). */
export const SUMMARY_TASK = 'ad-chat-summary' as const;

export interface SummaryBody {
    previous?: string | null;
    transcript?: string;
    projectId?: string;
    llmKeys?: { openaiKey?: string; anthropicKey?: string; googleKey?: string; openrouterKey?: string; falKey?: string; ollamaBaseUrl?: string };
}

/** The user's own keys (from the body) → the bridge's KeyBag. */
export function keyBagOf(k: SummaryBody['llmKeys']): KeyBag {
    const bag: KeyBag = {};
    if (!k) return bag;
    if (k.openaiKey) bag['OPENAI_API_KEY'] = k.openaiKey;
    if (k.anthropicKey) bag['ANTHROPIC_API_KEY'] = k.anthropicKey;
    if (k.googleKey) bag['GOOGLE_AI_API_KEY'] = k.googleKey;
    if (k.openrouterKey) bag['OPENROUTER_API_KEY'] = k.openrouterKey;
    if (k.falKey) bag['FAL_KEY'] = k.falKey;
    if (k.ollamaBaseUrl) bag['OLLAMA_BASE_URL'] = k.ollamaBaseUrl;
    return bag;
}

/**
 * The cheapest text model the user's keys reach for the summary: each reachable provider's model for the
 * economy-tier summary task, ranked by the price table (a summary reads ~10× what it writes). A local model
 * (Ollama) is used only when no cloud key is reachable; a model with no known price ranks after priced ones.
 */
export function cheapestSummaryModel(keyBag: KeyBag): { providerId: string; model: string } | null {
    const ranked = getVerifiedProvidersForCapability('llm-chat', keyBag).map((m) => {
        const provider = m.id.replace(/-llm$/, '') as LLMProvider;
        const model = resolveModelForTask(provider, SUMMARY_TASK);
        const p = getLLMPricing(model);
        return { providerId: m.id, model, local: provider === 'ollama', price: p ? p.input * 10 + p.output : Number.POSITIVE_INFINITY };
    });
    const cloud = ranked.filter((r) => !r.local).sort((a, b) => a.price - b.price);
    const pick = cloud[0] ?? ranked[0];
    return pick ? { providerId: pick.providerId, model: pick.model } : null;
}
