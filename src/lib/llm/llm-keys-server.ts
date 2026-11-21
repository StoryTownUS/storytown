/* ─── Story Town — Server helper: build the user's whole LLM key bag from a route body ─── */
/* BRIDGE-S1a (owner rule, 2026-11-05): every writing route runs on WHATEVER keys the user
   brings. Before this file, ~12 routes each hand-mapped 5 fields inline:
     { openaiKey: body.openaiKey || body.llmKeys?.openaiKey, googleKey: ..., ... }
   — easy to typo, easy to forget a field (ollamaBaseUrl was never included anywhere),
   and every copy had to be kept in sync by hand. ONE helper now, used everywhere:
     const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody(body));
   */

import type { LLMKeyBag } from './llmTypes';

/** Every field LLMKeyBag carries — the single source of truth for what this merges. */
const LLM_KEY_FIELDS: (keyof LLMKeyBag)[] = [
    'openaiKey',
    'googleKey',
    'anthropicKey',
    'openrouterKey',
    'falKey',
    'ollamaBaseUrl',
];

/** Trim a value and treat an empty/whitespace-only string as absent. Never throws. */
function clean(v: unknown): string | undefined {
    if (typeof v !== 'string') return undefined;
    const t = v.trim();
    return t.length > 0 ? t : undefined;
}

/**
 * Build an LLMKeyBag from a route's already-parsed JSON body, merging — in priority
 * order — every shape the app has ever sent writing keys through:
 *   1. body.llmKeys       — the LLMKeyBag shape most routes already send
 *   2. body.providerKeys  — the FULL client provider config (Settings → providerKeys),
 *                           for callers that forward their whole config instead of a
 *                           pre-shaped llmKeys object
 *   3. legacy top-level fields (body.openaiKey, body.googleKey, ...) for old callers
 *      that never adopted llmKeys/providerKeys at all
 * First non-empty value wins per field. Always pass the RESULT through
 * `resolveLLMKeyBag(request, llmKeysFromBody(body))` — this helper never gates
 * guest-pass budgets itself.
 */
export function llmKeysFromBody(body: Record<string, unknown> | null | undefined): LLMKeyBag {
    const b = body ?? {};
    const llmKeysField = (b.llmKeys ?? {}) as Partial<Record<keyof LLMKeyBag, unknown>>;
    const providerKeys = (b.providerKeys ?? {}) as Record<string, unknown>;

    const bag: LLMKeyBag = {};
    // The full client config (providerKeys) always carries ollamaBaseUrl, even when the user
    // turned local AI OFF — only take it from there when localAiEnabled is on (same gate as
    // getLLMKeyBag / buildKeyBag), or a saved-but-off Ollama would silently become the brain.
    const pkLocalOn = providerKeys.localAiEnabled === true || providerKeys.localAiEnabled === 'true';
    for (const field of LLM_KEY_FIELDS) {
        const fromPk = field === 'ollamaBaseUrl' && !pkLocalOn ? undefined : clean(providerKeys[field]);
        const val = clean(llmKeysField[field]) ?? fromPk ?? clean(b[field]);
        if (val) bag[field] = val;
    }
    return bag;
}
