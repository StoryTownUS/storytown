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
   ai-out-of-credits (owner 2026-11-27, live: the script read said "answered 502" on OpenAI's "no credits remaining"):
     - The same switch for a bad key and for no access to that model (`deadReason`), each said in its own words.
     - A NAMED brain that is dead → `.offers` = the other brains the keys reach (the client shows
       "Use Claude Opus 5.5" + Settings); none → "…and none of your other keys can <doing>. Add a key in Settings → AI keys."
     - Busy (429 that is not credits) → one short wait + one retry on the same door, then "<maker> is busy" (`.said`).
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
import type { AiFix, AiFixReason, BrainOffer } from '@/lib/llm/brain-offer';
import { isOutOfCredits, switchedBrainLine, brainName, deadLine, type DeadReason } from '@/lib/assistant-director/ad-brain-down';

/** How long an Auto door that ran out of credits is skipped before it is tried again (credit may come back). */
export const DEAD_DOOR_MS = 10 * 60_000;

/** The maker of an LLM door, as the director knows it ("OpenAI"). */
export const makerOf = (door: string | undefined) => (door && getProviderById(door)?.organization) || 'The AI service';

/** The call ran out of credits (any maker's words or the bridge's own category). */
export const outOfCredits = (e: unknown) =>
    e instanceof OutOfCreditsError ||
    isOutOfCredits(e instanceof AllProvidersFailedError ? e.category : undefined, e instanceof Error ? e.message : String(e));

/** The maker's words for a bad key / no access to the model (the manifests' errorMapper words + raw bodies). */
const BAD_KEY = /invalid[_ ]api[_ ]key|incorrect api key|api key not valid|invalid x-api-key|authentication_error|invalid or expired (?:api )?key/i;
const NO_ACCESS = /does not exist or you do not have access|do not have access to (?:the )?model|model_not_found|not_found_error|permission_denied|not allowed to (?:use|sample from) this model|is not found for api version/i;

/** WHY a failed call can't come back this run — out of credits, bad key, no access — or undefined (anything else). */
export function deadReason(e: unknown): DeadReason | undefined {
    if (outOfCredits(e)) return 'credits';
    if (e instanceof OutOfCreditsError) return e.reason;
    const msg = e instanceof Error ? e.message : String(e);
    if ((e instanceof AllProvidersFailedError && e.category === 'auth_failed') || BAD_KEY.test(msg)) return 'key';
    if (NO_ACCESS.test(msg)) return 'access';
    return undefined;
}

/** useful-error-popups: WHY in the pop-up's words + the maker + its add-credits page (manifest `billingUrl`, never typed here). */
export function fixFor(reason: AiFixReason, door: string | undefined, model?: string): AiFix {
    const maker = makerOf(door);
    const why = reason === 'credits' ? `${maker} says your account has no credits left`
        : reason === 'busy' ? `${maker} is busy right now` : deadLine(reason, maker, model);
    const billingUrl = door ? getProviderById(door)?.billingUrl : undefined;
    return { reason, why, maker, ...(billingUrl ? { billingUrl } : {}) };
}

/** A brain the keys reach, offered instead of the named one: `brain` = what Settings stores ("anthropic:claude-…"). */
export type { BrainOffer };

const CATEGORY: Record<DeadReason, string> = { credits: 'insufficient_credits', key: 'auth_failed', access: 'no_model_access' };

/** The brain can't answer (out of credits / bad key / no access) and nothing switched — named brain, or every door
 *  dead. `.said` = the plain sentence for the user; `.offers` = other brains the keys reach (named brain only).
 *  (Name kept from H-RUN-100: every door already imports it.) */
export class OutOfCreditsError extends Error {
    readonly category: string;
    readonly retryable = false;
    constructor(readonly said: string, cause: unknown, readonly reason: DeadReason = 'credits', readonly offers: BrainOffer[] = [], readonly fix?: AiFix) {
        super(cause instanceof Error ? cause.message : String(cause));
        this.name = 'OutOfCreditsError';
        this.category = CATEGORY[reason];
    }
}

/** A busy maker (429 that is NOT an empty account) — waited for once, then said plainly. */
const isBusy = (e: unknown) => e instanceof AllProvidersFailedError && e.category === 'rate_limited' && !outOfCredits(e);
/** The short wait before the one busy retry (the maker's Retry-After when it sent one, capped). */
export const BUSY_WAIT_MS = 2_000;
const BUSY_WAIT_MAX_MS = 8_000;

const deadDoors = new Map<string, { until: number; reason: DeadReason }>();
const doorKey = (door: string, keyBag: KeyBag): string | undefined => {
    const env = getProviderById(door)?.auth.envVar;
    const key = env ? (keyBag as Record<string, string | undefined>)[env] : undefined;
    return key ? `${door}:${createHash('sha256').update(key).digest('hex').slice(0, 16)}` : undefined;
};
const isDead = (k: string | undefined) => {
    const until = k ? deadDoors.get(k)?.until : undefined;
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
    /** What the work is, for "none of your other keys can <doing>" (default "do this"). */
    doing?: string;
}

export interface CreditSwitchResult {
    result: GenerationResult;
    /** Set when Auto moved to another brain: the plain line, the model + door + name that answered. */
    switched?: { line: string; model: string; door: string; name: string };
}

export async function routeWithCreditSwitch(job: CreditSwitchJob): Promise<CreditSwitchResult> {
    const sendOnce = job.send ?? ((r, door) => route(r, job.keyBag, door ? { preferredProvider: door } : undefined));
    const send = async (r: LLMGenerationRequest, door: string | undefined): Promise<GenerationResult> => {
        try {
            return await sendOnce(r, door);
        } catch (e) {
            if (!isBusy(e)) throw e;
            const wait = Math.min((e as AllProvidersFailedError).retryAfterMs ?? BUSY_WAIT_MS, BUSY_WAIT_MAX_MS);
            console.warn(`[credit-switch] ${makerOf(door)} is busy — one retry in ${wait} ms`);
            await new Promise((ok) => setTimeout(ok, wait));
            try {
                return await sendOnce(r, door);
            } catch (e2) {
                if (isBusy(e2)) throw Object.assign(e2 as Error, { said: `${makerOf(door)} is busy right now — try again in a minute`, fix: fixFor('busy', door) });
                throw e2;
            }
        }
    };
    const firstKey = job.firstDoor ? doorKey(job.firstDoor, job.keyBag) : undefined;
    const others = getVerifiedProvidersForCapability(job.req.capability, job.keyBag).filter((x) => x.id !== job.firstDoor); // a picture job only switches to brains that see
    const firstModel = MODEL_LABELS[job.req.model ?? ''] ?? job.req.model;
    const none = (line: string) => `${line}, and none of your other keys can ${job.doing ?? 'do this'}. Add a key in Settings → AI keys.`;
    let firstErr: unknown;
    let why: DeadReason = 'credits';
    // Skip a remembered-empty door only when there is somewhere else to go (one key = always try it).
    if (!job.named && others.length && isDead(firstKey)) {
        why = deadDoors.get(firstKey!)!.reason;
        console.warn(`[credit-switch] ${deadLine(why, makerOf(job.firstDoor), firstModel)} a few minutes ago — skipping it this call (retried after ${DEAD_DOOR_MS / 60_000} min)`);
        firstErr = new Error(`${makerOf(job.firstDoor)}: ${deadLine(why, makerOf(job.firstDoor), firstModel)} (remembered)`);
    } else {
        try {
            return { result: await send(job.req, job.firstDoor) };
        } catch (e) {
            const reason = deadReason(e);
            if (!reason) throw e;
            why = reason;
            const line = deadLine(reason, makerOf(job.firstDoor), firstModel);
            if (job.named) {
                // Never switch silently: offer the brains the keys reach (same kind of work's model there).
                const offers = others.filter((m) => !isDead(doorKey(m.id, job.keyBag))).map((m): BrainOffer => {
                    const p = m.id.replace(/-llm$/, '') as LLMProvider;
                    const model = job.modelFor(p);
                    return { brain: `${p}:${model}`, label: MODEL_LABELS[model] ?? model, maker: m.organization };
                });
                throw new OutOfCreditsError(offers.length ? `${line}. Use ${offers[0].label} (${offers[0].maker}) instead?` : none(line), e, reason, offers, fixFor(reason, job.firstDoor, firstModel));
            }
            if (firstKey) deadDoors.set(firstKey, { until: Date.now() + DEAD_DOOR_MS, reason });
            console.warn(`[credit-switch] ${line} — trying the next brain the keys reach`);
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
            const line = switchedBrainLine(makerOf(job.firstDoor), label, m.organization, why, firstModel);
            console.warn(`[credit-switch] ${line}`);
            return { result, switched: { line, model, door: m.id, name } };
        } catch (e2) {
            const r2 = deadReason(e2);
            if (!r2) throw e2;
            if (k) deadDoors.set(k, { until: Date.now() + DEAD_DOOR_MS, reason: r2 }); // that one is dead too — try the next
        }
    }
    throw new OutOfCreditsError(none(deadLine(why, makerOf(job.firstDoor), firstModel)), firstErr, why, [], fixFor(why, job.firstDoor, firstModel));
}
