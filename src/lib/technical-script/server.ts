/* ═══════════════════════════════════════════════════════════════
   THE TECHNICAL SCRIPT — the server half (/api/technical-script). SERVER ONLY.
   The model = the 'technical-script' task's tier (TASK_TIERS: flagship) on the app's ONE Auto maker order
   (PROVIDER_PRIORITY = the bridge manifests' priority, what the AD walks on Auto) — never the priciest maker
   (owner 2026-11-27: "make sure we're not just calling the most expensive just because"). The director's AD brain's
   maker wins first when its key is there. Never the AD's light brain. The call goes
   THROUGH the Studio Bridge route(); BYOK (the body's keys), never env, never logged. repairTechScript fixes what is
   safe, then the lock (checkTechScript): one retry with the problems sent back only if problems remain, repair again,
   then a loud error with the real problems.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { LLMGenerationRequest } from '@/lib/studio-bridge';
import type { KeyBag } from '@/lib/ai/key-bag';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';
import type { LLMProvider } from '@/lib/llm/llmTypes';
import { extractJSON } from '@/lib/llm/llmNormalize';
import { getKeyForProvider, getModelTier, resolveTierModel, PROVIDER_PRIORITY } from '@/lib/llm/model-tiers';
import { TASK_TIERS } from '@/lib/llm/llmModels';
import { buildTechScriptRequest, checkTechScript, repairTechScript, readTechAnswer, toLineIds, LONG_SCRIPT_CHARS, type TechAnswer } from './tech-script';

export const TECH_TASK = 'technical-script' as const;
/** script-read-on-need (owner 2026-11-27): the app's own automatic read = its own task (middle tier, its own Usage line). */
export const TECH_AUTO_TASK = 'technical-script-auto' as const;
export type TechTask = typeof TECH_TASK | typeof TECH_AUTO_TASK;
/** The body's task: `auto: true` (the app read on its own) = the middle tier; anything else = the director's read (top tier). */
export const techTaskOf = (body: Pick<TechBody, 'auto'>): TechTask => (body.auto === true ? TECH_AUTO_TASK : TECH_TASK);
/** Room for the JSON of a ~40k-character batch (a cut-off answer is a loud error, never half a script). */
export const TECH_MAX_TOKENS = 32_000;

export interface TechBody {
    lines?: Array<{ id: string; type: string; text: string }>;
    entities?: Array<{ kind: string; name: string }>;
    brain?: string;
    projectId?: string;
    auto?: boolean;
    /** shot-box-tie Part 1: the whole scene, read-only context around `lines` (= only the changed lines). */
    context?: Array<{ id: string; type: string; text: string }>;
}

/**
 * The text model this read runs on: the task's tier on the first maker in PROVIDER_PRIORITY the keys reach (see the header). The brain ("provider:model") wins
 * only when its key is there AND its model is the task's tier. A direct maker key beats fal (fal = only when it is the
 * one cloud key); local Ollama last. null = no text key.
 */
export function techModelPick(llmKeys: LLMKeyBag, brain: string | undefined, task: TechTask = TECH_TASK): { providerId: string; model: string } | null {
    const tier = TASK_TIERS[task];
    const sep = brain ? brain.indexOf(':') : -1;
    if (brain && sep > 0) {
        const p = brain.slice(0, sep) as LLMProvider;
        const m = brain.slice(sep + 1);
        if (m && getKeyForProvider(llmKeys, p) && getModelTier(m) === tier) return { providerId: `${p}-llm`, model: m };
        // Same ACCOUNT the director's AD already runs on (a key that is known to work), its flagship model —
        // never a different maker picked by price (live 2026-11-16: price chose an OpenAI key with no credits).
        const own = getKeyForProvider(llmKeys, p) ? resolveTierModel(p, tier) : null;
        if (own) return { providerId: `${p}-llm`, model: own };
    }
    const reach = (ps: readonly LLMProvider[]) => ps.filter((p) => getKeyForProvider(llmKeys, p));
    const direct = reach(PROVIDER_PRIORITY.filter((p) => p !== 'fal'));
    const pool = direct.length ? direct : reach(['fal']).length ? (['fal'] as LLMProvider[]) : reach(['ollama']);
    // Order, never price (owner 2026-11-27). A maker out of credits → routeWithCreditSwitch moves to the next one.
    const p = pool[0];
    return p ? { providerId: `${p}-llm`, model: resolveTierModel(p, tier) } : null;
}

/** The lines a request may carry (shape-checked; a batch is ≤ LONG_SCRIPT_CHARS, a little slack for one long scene). */
export function linesOfBody(body: TechBody): ScreenplayLine[] {
    const ls = Array.isArray(body.lines) ? body.lines : [];
    const out = ls.filter((l) => l && typeof l.id === 'string' && typeof l.text === 'string' && typeof l.type === 'string')
        .map((l) => ({ id: l.id, type: l.type as ScreenplayLine['type'], text: l.text }));
    if (!out.some((l) => l.text.trim())) throw new Error('there are no screenplay lines to read');
    const size = out.reduce((n, l) => n + l.text.length + 1, 0);
    if (size > LONG_SCRIPT_CHARS * 2) throw new Error(`this part of the script is ${size} characters — too long for one read (the app sends long scripts scene by scene)`);
    return out;
}

export interface TechCallResult { text: string; provider: string; model: string; inputTokens: number; outputTokens: number; cost: number | null; finishReason?: string }

/**
 * Ask, repair what is safe, check; ask once more with the problems only if some remain (repair again), then give up
 * loudly. `call` = one route() call (the route file wires
 * it, with Usage per call). Returns the checked answer with REAL line ids.
 */
export async function readWithLock(lines: readonly ScreenplayLine[], entities: TechBody['entities'], call: (system: string, user: string) => Promise<TechCallResult>, context?: TechBody['context']): Promise<{ answer: TechAnswer; repairs: string[]; tries: number; model: string; provider: string }> {
    let problems: string[] = [];
    let last: TechCallResult | null = null;
    const ctx = Array.isArray(context) ? context.filter((l) => l && typeof l.id === 'string' && typeof l.type === 'string' && typeof l.text === 'string') as ScreenplayLine[] : undefined;
    for (let tries = 1; tries <= 2; tries++) {
        const { system, user } = buildTechScriptRequest(lines, (entities ?? []).filter((e) => e && e.name), problems, ctx);
        last = await call(system, user);
        if (/length|max_tokens/i.test(last.finishReason ?? '')) {
            problems = ['your answer was cut off before the end - answer with the whole JSON (no spaces or line breaks needed)'];
            continue;
        }
        let answer: TechAnswer;
        try {
            answer = toLineIds(readTechAnswer(extractJSON(last.text)), lines);
        } catch (e) {
            problems = [`your answer was not the JSON asked for (${e instanceof Error ? e.message : String(e)})`];
            continue;
        }
        const fixed = repairTechScript(answer, lines);
        const check = checkTechScript(fixed.answer, lines);
        if (check.ok) return { answer: fixed.answer, repairs: fixed.repairs, tries, model: last.model, provider: last.provider };
        problems = check.problems.slice(0, 40);
    }
    const shown = problems.slice(0, 4).join('; ') + (problems.length > 4 ? ` (and ${problems.length - 4} more)` : '');
    throw new TechReadRefused(`the AI's reading of the script broke the technical-script rules twice (${last?.model ?? 'the model'}): ${shown}`);
}

/** The lock said no twice — the route answers 422 with these words. */
export class TechReadRefused extends Error {}

/** route()'s LLM request for one try. */
export function techLLMRequest(system: string, user: string, model: string): LLMGenerationRequest {
    return {
        type: 'llm', capability: 'llm-chat', prompt: user, system,
        messages: [{ role: 'user', content: user }],
        // no temperature: some brains accept only their default (a 400 otherwise)
        maxTokens: TECH_MAX_TOKENS, jsonMode: true, model,
    };
}

/** Carry the guest meter tag (a Symbol on the resolved bag) onto the bag route() gets. */
export function withGuestTag(bag: KeyBag, from: object): KeyBag {
    for (const s of Object.getOwnPropertySymbols(from)) (bag as Record<symbol, unknown>)[s] = (from as Record<symbol, unknown>)[s];
    return bag;
}
