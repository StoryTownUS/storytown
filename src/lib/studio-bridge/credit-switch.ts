/* ═══════════════════════════════════════════════════════════════
   Out-of-credits switch — ONE place for every writing call (ai-fallback-honest, owner GO 2026-11-23). SERVER ONLY.
   Live v2.15.1: the Prompt Composer failed "HTTP 502" ×3 on "openai-llm: OpenAI error (429) You have no credits
   remaining" while the AD chat (H-RUN-100 c) already moved on. That switch lived only in the AD route; it is now
   here and both `bridgeText` and /api/chat/open-thought call it (no twin).
   Rules (unchanged from H-RUN-100 c):
     - ONLY Brain: Auto switches (nothing named). A named brain throws its credit error as-is.
     - The next brain is the next verified LLM door the user's keys reach; its model comes from the CALLER
       (`modelFor`: the AD brain table / the task's tier) — never a hand id here.
     - It is loud: the result carries the plain line ("OpenAI is out of credits — using X via Y now").
     - Nothing to switch to → `OutOfCreditsError` (plain words in `.said`, the maker's words in `.message`).
   Memory: an Auto door that just said "no credits" is skipped for DEAD_DOOR_MS (one wasted call per step saved),
   logged every time. Keyed by door + a SHA-256 of the key — never the key itself, never logged.
   ponytail: per-server-instance Map; on serverless each warm instance learns it once. Shared store if it matters.
   ═══════════════════════════════════════════════════════════════ */

import { createHash } from 'node:crypto';
// Through the package door (not './routing') — the one route() every caller and test sees.
import { route, AllProvidersFailedError } from '@/lib/studio-bridge';
import type { GenerationResult, LLMGenerationRequest } from '@/lib/studio-bridge';
import type { KeyBag } from '@/lib/ai/key-bag';
import { getVerifiedProvidersForCapability, getProviderById } from './registry';
import { MODEL_LABELS } from '@/lib/llm/model-tiers';
import type { LLMProvider } from '@/lib/llm/llmTypes';
import { isOutOfCredits, outOfCreditsLine, switchedBrainLine, brainName } from '@/lib/assistant-director/ad-brain-down';

/** How long an Auto door that ran out of credits is skipped before it is tried again (credit may come back). */
export const DEAD_DOOR_MS = 10 * 60_000;

/** The maker of an LLM door, as the director knows it ("OpenAI"). */
export const makerOf = (door: string | undefined) => (door && getProviderById(door)?.organization) || 'The AI service';

/** The call ran out of credits (any maker's words or the bridge's own category). */
export const outOfCredits = (e: unknown) =>
    e instanceof OutOfCreditsError ||
    isOutOfCredits(e instanceof AllProvidersFailedError ? e.category : undefined, e instanceof Error ? e.message : String(e));

/** No brain the keys reach has credits (or the brain was named). `.said` = the plain sentence for the user. */
export class OutOfCreditsError extends Error {
    readonly category = 'insufficient_credits' as const;
    readonly retryable = false;
    constructor(readonly said: string, cause: unknown) {
        super(cause instanceof Error ? cause.message : String(cause));
        this.name = 'OutOfCreditsError';
    }
}

const deadDoors = new Map<string, number>();
const doorKey = (door: string, keyBag: KeyBag): string | undefined => {
    const env = getProviderById(door)?.auth.envVar;
    const key = env ? (keyBag as Record<string, string | undefined>)[env] : undefined;
    return key ? `${door}:${createHash('sha256').update(key).digest('hex').slice(0, 16)}` : undefined;
};
const isDead = (k: string | undefined) => {
    const until = k ? deadDoors.get(k) : undefined;
    if (until === undefined) return false;
    if (until > Date.now()) return true;
    deadDoors.delete(k!);
    return false;
};
export function _forgetDeadDoorsForTests(): void { deadDoors.clear(); }

export interface CreditSwitchJob {
    req: LLMGenerationRequest;
    keyBag: KeyBag;
    /** The door the call goes to first (the named brain's, or Auto's pick). */
    firstDoor: string | undefined;
    /** The user named a brain → never switch. */
    named: boolean;
    /** The SAME kind of work's model on another door (caller's table: AD brain tiers / the task's tier). */
    modelFor: (provider: LLMProvider) => string;
    /** Change the request for the new brain (the AD tells it its own name). Default: just the model. */
    forBrain?: (r: LLMGenerationRequest, model: string, name: string) => LLMGenerationRequest;
    /** The one call (default `route()`); the AD's adds its temperature retry. */
    send?: (r: LLMGenerationRequest, door: string | undefined) => Promise<GenerationResult>;
}

export interface CreditSwitchResult {
    result: GenerationResult;
    /** Set when Auto moved to another brain: the plain line, the model + door + name that answered. */
    switched?: { line: string; model: string; door: string; name: string };
}

export async function routeWithCreditSwitch(job: CreditSwitchJob): Promise<CreditSwitchResult> {
    const send = job.send ?? ((r, door) => route(r, job.keyBag, door ? { preferredProvider: door } : undefined));
    const firstKey = job.firstDoor ? doorKey(job.firstDoor, job.keyBag) : undefined;
    const others = getVerifiedProvidersForCapability('llm-chat', job.keyBag).filter((x) => x.id !== job.firstDoor);
    let firstErr: unknown;
    // Skip a remembered-empty door only when there is somewhere else to go (one key = always try it).
    if (!job.named && others.length && isDead(firstKey)) {
        console.warn(`[credit-switch] ${makerOf(job.firstDoor)} ran out of credits a few minutes ago — skipping it this call (retried after ${DEAD_DOOR_MS / 60_000} min)`);
        firstErr = new Error(`${makerOf(job.firstDoor)}: no credits remaining (remembered)`);
    } else {
        try {
            return { result: await send(job.req, job.firstDoor) };
        } catch (e) {
            if (!outOfCredits(e)) throw e;
            if (job.named) throw new OutOfCreditsError(outOfCreditsLine(makerOf(job.firstDoor)), e);
            if (firstKey) deadDoors.set(firstKey, Date.now() + DEAD_DOOR_MS);
            console.warn(`[credit-switch] ${makerOf(job.firstDoor)} is out of credits — trying the next brain the keys reach`);
            firstErr = e;
        }
    }
    for (const m of others) {
        const k = doorKey(m.id, job.keyBag);
        if (isDead(k)) continue;
        const model = job.modelFor(m.id.replace(/-llm$/, '') as LLMProvider);
        const label = MODEL_LABELS[model] ?? model;
        const name = brainName(label, m.organization);
        try {
            const result = await send(job.forBrain ? job.forBrain(job.req, model, name) : { ...job.req, model }, m.id);
            const line = switchedBrainLine(makerOf(job.firstDoor), label, m.organization);
            console.warn(`[credit-switch] ${line}`);
            return { result, switched: { line, model, door: m.id, name } };
        } catch (e2) {
            if (!outOfCredits(e2)) throw e2;
            if (k) deadDoors.set(k, Date.now() + DEAD_DOOR_MS); // that one is empty too — try the next
        }
    }
    throw new OutOfCreditsError(outOfCreditsLine(makerOf(job.firstDoor)), firstErr);
}
