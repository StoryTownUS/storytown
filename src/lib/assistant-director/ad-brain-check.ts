/* ad-brain-check.ts — KEEP-3: "does the AD have a writer (a chat model) to think with?"
   The Studio Bridge answers (canRun 'llm-chat'), from the user's own LLM key bag (getLLMKeyBag in the
   browser). Never a hand list of key boxes here. BYOK: keys only from that bag, never process.env, never logged.
   Pure + synchronous (client-safe), so the overlay and tests share it. */

import { canRun } from '@/lib/studio-bridge/key-access';
import { buildKeyBag, type KeyBag } from '@/lib/ai/key-bag';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';

/** The plain line the AD window shows when no writer is reachable (the overlay spells it out, lead in
 *  gold; ad-brain-check.test pins the two together). */
export const AD_NO_BRAIN_LINE = {
    lead: 'I need an AI key to work.',
    rest: 'Add one in Settings — or turn on local AI.',
} as const;

/**
 * The user's LLM key bag → the Bridge's KeyBag. buildKeyBag is the one field → name mapping (it trims and
 * skips masked keys). Ollama: getLLMKeyBag already sets ollamaBaseUrl ONLY when local AI is on (a boolean);
 * buildKeyBag's own gate wants the STRING 'true', so the bag's URL is carried over here — the same rule the
 * AD's server route uses (open-thought route.ts).
 */
export function adKeyBag(llm: LLMKeyBag): KeyBag {
    const bag = buildKeyBag(llm as unknown as Record<string, string | undefined>);
    if (llm.ollamaBaseUrl) bag['OLLAMA_BASE_URL'] = llm.ollamaBaseUrl;
    return bag;
}

/** True when the Bridge can run a chat model with these keys (cloud key or local AI on). */
export function adHasBrain(llm: LLMKeyBag): boolean {
    return canRun('llm-chat', adKeyBag(llm));
}

/** '' when the AD has a writer; otherwise the plain "no writer" line. */
export function adNoBrainLine(llm: LLMKeyBag): string {
    return adHasBrain(llm) ? '' : `${AD_NO_BRAIN_LINE.lead} ${AD_NO_BRAIN_LINE.rest}`;
}
