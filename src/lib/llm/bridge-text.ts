/* ═══════════════════════════════════════════════════════════════
   bridgeText — ONE writing call THROUGH the Studio Bridge route(). SERVER ONLY.
   Step 4 (owner 2026-11-16, a tester S2/S21): the Prompt Composer and Film Check used generateText (the Bridge's
   executor, but not route()), and the Composer skipped the guest key bag → "OpenRouter not authenticated" on a
   fal-only guest. Now: the request's keys (resolveLLMKeyBag — guest pass included) → the writer for this task
   (`pickWriter`: the user's brain, else the tier's Auto pick, fal when it is the only key) → route() → one Usage row.
   Same shape as /api/technical-script and /api/ad-chat-summary.
   BYOK: keys from the request body only — never env, never logged. Errors: the maker's real reason, thrown.
   ═══════════════════════════════════════════════════════════════ */

import { NextResponse, type NextRequest } from 'next/server';
import { routeWithCreditSwitch, OutOfCreditsError } from '@/lib/studio-bridge/credit-switch';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { estimateCost } from '@/lib/llm/llmPricing';
import { recordTextUsage } from '@/lib/usage-recorder';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';
import { resolveLLMKeyBag } from '@/lib/studio-bridge/guest-pass';
import { withGuestTag } from '@/lib/technical-script/server';
import { pickWriter } from '@/lib/llm/llmClient';
import { isLengthCutOff, CUT_OFF_MESSAGE } from '@/lib/llm/llmNormalize';
import type { AITask } from '@/lib/llm/llmTypes';

export interface BridgeTextJob {
    task: AITask;
    system: string;
    prompt: string;
    maxTokens: number;
    temperature?: number;
    jsonMode?: boolean;
    /** The user message as content parts (text + a clip as a data: URL part) instead of `prompt` alone. */
    content?: unknown;
    /** The brain the USER picked in Settings ("provider:model") — it runs, like every writing call (H-RT-22). */
    brain?: unknown;
    /** The whole conversation (multi-turn chat, /api/chat) instead of one user message built from `prompt`/`content`. */
    messages?: Array<{ role: string; content: unknown }>;
    /** Return a reply the length limit cut off (`cutOff: true`) instead of throwing — the caller shows the notice. */
    keepCutOff?: boolean;
    /** The Usage row's task name when it is not the tier task (the screenplay chat's row stays 'chat'). */
    usageTask?: string;
}

export interface BridgeTextResult {
    text: string;
    provider: string;
    model: string;
    cost: number | null;
    /** Brain: Auto moved on (the first brain is out of credits): the plain line to show ("OpenAI is out of credits — using …"). */
    switched?: string;
    /** The length limit cut the reply off (only with `keepCutOff`). */
    cutOff?: boolean;
    /** The Bridge's free-tier fallback ran instead of the picked model (a free Google key): the model that ran. */
    freeTierModel?: string;
    /** For fetchAI's local Usage cache (the authoritative row is recordTextUsage, server side). */
    _usage: { channel: 'text'; task: string; provider: string; model: string; latencyMs: number; estimatedCost: number; success: true };
}

export async function bridgeText(req: NextRequest, body: Record<string, unknown>, job: BridgeTextJob): Promise<BridgeTextResult> {
    const llmKeys = await resolveLLMKeyBag(req, llmKeysFromBody(body));
    const brain = typeof job.brain === 'string' && job.brain ? job.brain : undefined;
    const pick = pickWriter(llmKeys, { task: job.task, brain });
    const keyBag = withGuestTag(buildKeyBag(llmKeys as Record<string, string | undefined>), llmKeys);
    const started = Date.now();
    // ai-fallback-honest (2026-11-23): the SAME out-of-credits switch as the AD chat (studio-bridge/credit-switch.ts):
    // Brain: Auto moves to the next brain the keys reach (this task's tier model there); a named brain never switches.
    const { result, switched } = await routeWithCreditSwitch({
        req: {
            type: 'llm', capability: 'llm-chat', prompt: job.prompt, system: job.system,
            messages: job.messages ?? [{ role: 'user', content: job.content ?? job.prompt }],
            maxTokens: job.maxTokens, model: pick.model,
            ...(job.temperature !== undefined ? { temperature: job.temperature } : {}),
            ...(job.jsonMode ? { jsonMode: true } : {}),
        },
        keyBag, firstDoor: pick.providerId, named: !!brain,
        modelFor: (p) => pickWriter(llmKeys, { task: job.task, brain: p }).model,
    });
    const text = String((result.metadata?.text as string) ?? '').trim();
    const model = String((result.metadata?.model as string) ?? switched?.model ?? pick.model);
    const inputTokens = Number(result.metadata?.inputTokens) || 0;
    const outputTokens = Number(result.metadata?.outputTokens) || 0;
    const cost = typeof result.cost === 'number' ? result.cost : (inputTokens || outputTokens ? estimateCost(model, inputTokens, outputTokens) : null);
    const latencyMs = Date.now() - started;
    const projectId = req.headers.get('x-project-id') || undefined;
    // Settings → Usage — as soon as the maker answered (an empty answer was paid too).
    recordTextUsage(req, {
        task: job.usageTask ?? job.task, provider: String(result.provider), model, cost, latencyMs,
        success: !!text, ...(text ? {} : { error: 'empty answer' }), projectId, units: inputTokens + outputTokens,
    });
    if (!text) throw new Error(`the writing model (${model}) came back empty`);
    const cutOff = isLengthCutOff((result.metadata?.finishReason as string) ?? null);
    if (cutOff && !job.keepCutOff) throw new Error(CUT_OFF_MESSAGE);
    // routing.ts's tier fallback re-stamps metadata.sent.model with the model that really ran.
    const ran = (result.metadata?.sent as { model?: string } | null | undefined)?.model;
    const freeTierModel = ran && ran !== model && ran === getProviderById(String(result.provider))?.freeTierFallback ? ran : undefined;
    return {
        text, provider: String(result.provider), model, cost, ...(switched ? { switched: switched.line } : {}),
        ...(cutOff ? { cutOff } : {}), ...(freeTierModel ? { freeTierModel } : {}),
        _usage: { channel: 'text', task: job.task, provider: String(result.provider), model, latencyMs, estimatedCost: cost ?? 0, success: true },
    };
}

/** The kind the Bridge already knows (AllProvidersFailedError / a mapped error carries `category`) as `{ category }`,
 *  else nothing. Every AI route's failure answer spreads it in (with status 500 — never 502, see below). */
export function aiErrorKind(err: unknown): { category?: string } {
    const c = err && typeof err === 'object' ? (err as { category?: unknown }).category : undefined;
    return typeof c === 'string' && c ? { category: c } : {};
}

/**
 * The failure every bridgeText route answers with (ai-fallback-honest): plain words in `error`, the kind in
 * `category` (out of credits is never "network", never retryable), the maker's own words in `detail`.
 * Never a 502: a proxy in front of us (Cloudflare) can swap a 502 for its own HTML page and the reason is lost —
 * live v2.15.1 the Composer showed only "HTTP 502" and the AD called an empty OpenAI account a network hiccup.
 */
export function bridgeTextFailure(err: unknown, tag: string, noReason: string): NextResponse {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[${tag}]`, message);
    if (err instanceof OutOfCreditsError) {
        return NextResponse.json({ error: err.said, said: err.said, category: err.category, reason: err.reason, offers: err.offers, fix: err.fix, retryable: false, detail: message }, { status: 402 });
    }
    // ai-out-of-credits: a maker still busy after the switch's one retry → its plain line, the maker's words in detail.
    const said = (err as { said?: unknown } | null)?.said;
    if (typeof said === 'string') return NextResponse.json({ error: said, said, detail: message, ...aiErrorKind(err), fix: (err as { fix?: unknown }).fix, retryable: true }, { status: 429 });
    return NextResponse.json({ error: message || noReason, ...aiErrorKind(err) }, { status: 500 });
}

/** ai-switch-offer (owner GO 2026-11-29): the switch's own final answer (out of credits / bad key / no access → 402 +
 *  `offers` + `fix`; a maker still busy → 429) as `bridgeTextFailure` says it — else undefined (the route words it).
 *  Every generateText route's catch asks this FIRST, so the client gets the plain line + [Use X] (brain-offer.ts). */
export function aiSwitchFailure(err: unknown, tag: string): NextResponse | undefined {
    const said = err instanceof OutOfCreditsError || typeof (err as { said?: unknown } | null)?.said === 'string';
    return said ? bridgeTextFailure(err, tag, '') : undefined;
}
