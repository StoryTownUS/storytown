/* ════════════════════════════════════════════════════════════════
   /api/chat/open-thought — Assistant Director cognition endpoint

   Layer 4: Cognition, routed through the STUDIO BRIDGE.

   Owner directive: ALL AI communication goes through the studio-bridge.
   This route builds an LLMGenerationRequest and dispatches it via
   `route()` — the single provider spine — instead of calling a
   provider adapter directly. Local (Ollama/Muse) is just another
   manifest in that spine, so the free/local AD travels the same path
   as every cloud provider.

   Persona: a sharp creative collaborator + Assistant Director that can
   operate the app (see the appended adDirective / ad-protocol).
   ════════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse, after } from 'next/server';
import { route, AllProvidersFailedError } from '@/lib/studio-bridge';
import { getVerifiedProvidersForCapability, getProviderById } from '@/lib/studio-bridge/registry';
import { MODEL_LABELS } from '@/lib/llm/model-tiers';
import { classifyADTurn, adBrainModel, type ADBrainKind } from '@/lib/llm/ad-brain-tiers';
import { isOutOfCredits, outOfCreditsLine, switchedBrainLine, brainName, thisTurnBrainLine } from '@/lib/assistant-director/ad-brain-down';
import type { LLMProvider } from '@/lib/llm/llmTypes';
import type { LLMGenerationRequest } from '@/lib/studio-bridge';
import type { KeyBag } from '@/lib/ai/key-bag';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { buildADSystemPromptParts } from '@/lib/assistant-director/ad-persona';
import { NOTEBOOK_BLOCK_MAX } from '@/lib/assistant-director/ad-notebook-sizes';
import { modelCallPayload, ID_RE, PAGE_RE, UUID_RE } from '@/lib/assistant-director/ad-metrics';
import { bearerOf, recordModelCallMetric } from '@/lib/assistant-director/ad-metrics-server';
import { withContextOnLatest, endOnUser } from '@/lib/assistant-director/ad-send-order';
import { recordModelCallFull } from '@/lib/assistant-director/ad-full-record-server';
import type { ModelCallInput } from '@/lib/assistant-director/ad-full-record';
import { isLengthCutOff, CUT_OFF_MESSAGE } from '@/lib/llm/llmNormalize';
import { recordTextUsage } from '@/lib/usage-recorder';
import { classifyChatError } from './chat-error-kind';

/** USAGE-BRAIN: the AD brain's task name in Settings → Usage ("Assistant Director"). Brain: Auto adds the
 *  turn's level ("assistant-director:working" → "Assistant Director · working"); a named brain stays plain. */
const AD_USAGE_TASK = 'assistant-director';
const usageTask = (kind: ADBrainKind | undefined) => kind ? `${AD_USAGE_TASK}:${kind}` : AD_USAGE_TASK;

// AD-S2: voice, character, house rules (operations) and STORY_CRAFT live in ad-persona*.ts;
// buildADSystemPrompt stacks them in the fixed order with the language line and the rules + tools.

/** Map a brain provider name → the studio-bridge manifest id. */
const PROVIDER_TO_MANIFEST: Record<string, string> = {
    openai: 'openai-llm',
    anthropic: 'anthropic-llm',
    google: 'google-llm',
    openrouter: 'openrouter-llm',
    fal: 'fal-llm',
    ollama: 'ollama-llm',
};

/** Parse a "provider:model" brain string on the FIRST colon (model may contain ':'). */
function parseBrain(brain?: string): { provider?: string; model?: string } {
    if (!brain) return {};
    const i = brain.indexOf(':');
    if (i === -1) return { provider: brain };
    return { provider: brain.slice(0, i), model: brain.slice(i + 1) };
}

/**
 * The AD's model for THIS turn (owner lock 2026-11-11, ad-brain-tiers.ts): the turn's kind of work → tier →
 * model, for whichever LLM manifest the bridge will dispatch to — the preferred one if reachable, else the
 * highest-priority verified manifest the user has a key for (route()'s order). Returns undefined when nothing
 * is reachable; route() then throws its loud MissingKeyError, unchanged.
 */
function adTurnModel(keyBag: KeyBag, kind: ADBrainKind, preferredProvider?: string): string | undefined {
    const available = getVerifiedProvidersForCapability('llm-chat', keyBag);
    const chosen = available.find((m) => m.id === preferredProvider) ?? available[0];
    if (!chosen) return undefined;
    return adBrainModel(chosen.id.replace(/-llm$/, '') as LLMProvider, kind);
}

/**
 * AD-O1a: one 'model-call' row in ad_metrics — NUMBERS only (tokens, cost, the size of each prompt part,
 * ids). Built now (cheap), written AFTER the reply is sent (`after`), with the user's own token (RLS).
 * Signed out → nothing. A failure anywhere here is console.error with the reason and never touches the reply.
 */
function scheduleModelCallMetric(req: NextRequest, a: {
    usage: { provider: string; model: string | null; inputTokens: number; outputTokens: number; cachedInputTokens: number;
        cost: number | null; finish: string | null; systemChars: number; messageChars: number };
    system: ReturnType<typeof buildADSystemPromptParts>['parts'];
    sentChars: number;
    adJobId: unknown; adStepIndex: unknown; adProjectId: unknown; adPage: unknown;
    /** AD-M1: the size of the app's summary of the older chat inside `messages` (the client knows it). */
    adSummaryChars?: unknown;
    /** AD-M2a: the size of the notebooks block at the end of the system prompt. */
    memoryChars: number;
}): void {
    try {
        const token = bearerOf(req);
        if (!token) return; // signed out → AD numbers are off
        const payload = modelCallPayload({
            provider: a.usage.provider,
            model: a.usage.model,
            inputTokens: a.usage.inputTokens,
            cachedInputTokens: a.usage.cachedInputTokens,
            outputTokens: a.usage.outputTokens,
            cost: a.usage.cost,
            finish: a.usage.finish,
            stepIndex: Number.isInteger(a.adStepIndex) && (a.adStepIndex as number) >= 0 ? a.adStepIndex as number : null,
            system: a.system,
            systemChars: a.usage.systemChars,
            historyChars: a.usage.messageChars,
            sentChars: a.sentChars,
            summaryChars: Number.isInteger(a.adSummaryChars) && (a.adSummaryChars as number) > 0 ? a.adSummaryChars as number : 0,
            memoryChars: a.memoryChars,
        });
        const row = {
            kind: 'model-call' as const,
            job_id: typeof a.adJobId === 'string' && UUID_RE.test(a.adJobId) ? a.adJobId : null,
            project_id: typeof a.adProjectId === 'string' && ID_RE.test(a.adProjectId) ? a.adProjectId : null,
            page: typeof a.adPage === 'string' && PAGE_RE.test(a.adPage) ? a.adPage : null,
            payload,
        };
        after(() => recordModelCallMetric(token, row));
    } catch (e) {
        console.error(`[ad-metrics] model-call row not scheduled: ${e instanceof Error ? e.message : String(e)}`);
    }
}

/**
 * AD-O1c: the FULL record of this call (exact prompt parts, messages, tool list, the reply) — only for the
 * owner and users whose research switch is on; ad-full-record-server decides, the database re-checks.
 * Runs AFTER the reply is sent, never blocks or changes it; failures are console.error with the reason.
 */
function scheduleFullRecord(req: NextRequest, a: Omit<ModelCallInput, 'sessionId' | 'jobId' | 'stepIndex' | 'projectId' | 'page'> & {
    adSessionId: unknown; adJobId: unknown; adStepIndex: unknown; adProjectId: unknown; adPage: unknown;
}): void {
    try {
        const token = bearerOf(req);
        if (!token) return; // signed out → no record
        const input: ModelCallInput = {
            system: a.system,
            memory: a.memory,
            messages: a.messages,
            sentMessages: a.sentMessages,
            reply: a.reply,
            usage: a.usage,
            sessionId: typeof a.adSessionId === 'string' && UUID_RE.test(a.adSessionId) ? a.adSessionId : null,
            jobId: typeof a.adJobId === 'string' && UUID_RE.test(a.adJobId) ? a.adJobId : null,
            stepIndex: Number.isInteger(a.adStepIndex) && (a.adStepIndex as number) >= 0 ? a.adStepIndex as number : null,
            projectId: typeof a.adProjectId === 'string' && ID_RE.test(a.adProjectId) ? a.adProjectId : null,
            page: typeof a.adPage === 'string' && PAGE_RE.test(a.adPage) ? a.adPage : null,
        };
        after(async () => { await recordModelCallFull(token, input); });
    } catch (e) {
        console.error(`[ad-full-record] model call not scheduled: ${e instanceof Error ? e.message : String(e)}`);
    }
}

/** H-RUN-100: the maker of an LLM door, as the director knows it ("OpenAI"). */
const makerOf = (manifestId: string | undefined) => (manifestId && getProviderById(manifestId)?.organization) || 'The AI service';
/** The brain call ran out of credits (any maker's words or the bridge's own category). */
const outOfCredits = (e: unknown) => isOutOfCredits(e instanceof AllProvidersFailedError ? e.category : undefined, e instanceof Error ? e.message : String(e));

export async function POST(req: NextRequest) {
    // H-RUN-100: the door the AD's brain call went to first (named or Auto's pick) — the credit line names its maker.
    let firstDoor: string | undefined;
    // USAGE-BRAIN (owner 2026-11-11): every brain turn = ONE Settings → Usage row. A paid answer writes it below
    // (empty / cut off too); a turn that failed with nothing billed writes a $0 failed row in the catch.
    let turn: { model?: string; kind?: ADBrainKind; started: number; projectId?: string; recorded: boolean } | undefined;
    try {
        const body = await req.json();
        const {
            messages,
            openaiKey,
            llmKeys,
            brain,
            pageContext,
            projectSummary,
            storyWorld,
            visualStyle,
            language,
            adDirective,
            persona,
            adPage,
            adLoadedAreas,
            adJobId,
            adStepIndex,
            adProjectId,
            adSessionId,
            adSummaryChars,
            adNotebooks,
            adDirectorLine,
        } = body;

        // AD-M2a: the AD's notebooks (the director's own saved lines, built by ad-notebooks notebookBlock
        // in the browser). Never cut short silently: a block past the notebooks' total size is refused loudly.
        const notebooks = typeof adNotebooks === 'string' ? adNotebooks : '';
        if (notebooks.length > NOTEBOOK_BLOCK_MAX) {
            return NextResponse.json({
                error: `The AD's notebooks are too big to send (${notebooks.length.toLocaleString('en-US')} characters; the most is ${NOTEBOOK_BLOCK_MAX.toLocaleString('en-US')}). Move old lines to the archive.`,
            }, { status: 400 });
        }

        // ── Build the studio-bridge KeyBag (env-var names) ──
        // BYOK: provider keys come only from the client. OLLAMA_BASE_URL is local infra.
        // buildKeyBag (src/lib/ai/key-bag.ts) is the ONE canonical client-field → env-var
        // mapping — never hand-roll a second if/else ladder here (house rule, studio-bridge
        // MAP.md Trap "A route/feature file must ask the Bridge for keys, never build its
        // own llmKeys list"). Pass the WHOLE llmKeys object through — don't relist fields.
        const keys = { ...(llmKeys || {}) };
        if (!keys.openaiKey && openaiKey) keys.openaiKey = openaiKey;
        const rawKeyBag: KeyBag = buildKeyBag(keys as Record<string, string | undefined>);
        // Local Ollama: the AD's body carries a bare ollamaBaseUrl (no localAiEnabled flag,
        // unlike Settings), so this stays an explicit override rather than relying on
        // buildKeyBag's localAiEnabled gate.
        if (keys.ollamaBaseUrl) rawKeyBag['OLLAMA_BASE_URL'] = keys.ollamaBaseUrl;
        // KEY-G1b: the AD's own route — a guest's AD was previously doing nothing
        // because this bag never went through the guest gate. BYOK untouched for
        // everyone without an active guest pass.
        const keyBag = await resolveKeyBag(req, rawKeyBag);

        // ── Choose provider/model from the brain pick ──
        const { provider, model: pickedModel } = parseBrain(brain);
        const preferredProvider = provider ? PROVIDER_TO_MANIFEST[provider] : undefined;

        // ── AD brain BY KIND OF WORK (owner lock 2026-11-11; replaces "always the top tier", 2026-10-14) ──
        // A model the director NAMED is used as-is (no tiering, no level). Otherwise this turn is classified
        // BEFORE the call (director's words + story-writing tools the job reached) and gets that kind's tier:
        // creative = flagship, working = standard (default), on the provider the bridge will dispatch to.
        const kind: ADBrainKind | undefined = pickedModel ? undefined : classifyADTurn(messages, adDirectorLine);
        let model = pickedModel || (kind && adTurnModel(keyBag, kind, preferredProvider));
        firstDoor = preferredProvider ?? getVerifiedProvidersForCapability('llm-chat', keyBag)[0]?.id;
        turn = { model, kind, started: Date.now(), projectId: typeof adProjectId === 'string' && ID_RE.test(adProjectId) ? adProjectId : undefined, recorded: false };

        // ── Assemble the context-aware system prompt ──
        const contextBlock = [
            pageContext ? `\nUser's current context:\n${pageContext}` : '',
            projectSummary ? `\nProject: "${projectSummary}"` : '',
            storyWorld ? `\nStory World: ${storyWorld}` : '',
            visualStyle ? `\nVisual Style: ${visualStyle}` : '',
        ].filter(Boolean).join('');

        const LANGUAGE_NAMES: Record<string, string> = { en: 'English', es: 'Spanish' };
        const langName = LANGUAGE_NAMES[language] || 'English';
        const langDirective = language && language !== 'en'
            ? `\n\nIMPORTANT LANGUAGE RULES:\n- Always respond in ${langName}.\n- Inputs may be multilingual — understand all, respond in ${langName}.`
            : '';

        const p = (persona && typeof persona === 'object') ? persona as { id?: unknown; name?: unknown; presentation?: unknown; notes?: unknown } : {};
        // CACHE ORDER (owner 2026-11-03): everything that NEVER changes between messages comes
        // FIRST, in the same order every time (voice → character → house rules → craft → language →
        // rules + tools), so the maker's prompt cache can re-read it at ~10% of the price. The page
        // context changes on every move, so it rides at the very END (on the latest message) — in the
        // system prompt it broke the cache for the 23k-token rules after it on every single message.
        // AD-S2: `adPage` / `adLoadedAreas` only pick which department procedures the house rules carry.
        // AD-O1a: the same assembly also counts each part's size (for the AD numbers), never re-parsed.
        const fullPrompt = buildADSystemPromptParts({
            id: typeof p.id === 'string' ? p.id : undefined,
            name: typeof p.name === 'string' ? p.name : undefined,
            presentation: typeof p.presentation === 'string' ? p.presentation : undefined,
            voiceNotes: typeof p.notes === 'string' ? p.notes : undefined,
            page: typeof adPage === 'string' ? adPage : null,
            loadedAreas: Array.isArray(adLoadedAreas) ? adLoadedAreas.filter((a: unknown): a is string => typeof a === 'string') : [],
            langDirective,
            adDirective: typeof adDirective === 'string' ? adDirective : undefined,
            notebooks,
        });
        const fullSystemPrompt = fullPrompt.text;
        // H-RUN-102: the AD is told which brain answers THIS turn — the same label + maker the switch line shows —
        // and the client's honesty check reads the same name (X-AD-Brain). Last in the system prompt: changes per turn.
        let brainNow = model ? brainName(MODEL_LABELS[model] ?? model, makerOf(firstDoor)) : '';
        const sentMessages = withContextOnLatest(endOnUser(messages), contextBlock); // H-RT-17: never an assistant prefill

        // ── Build the LLM request and dispatch THROUGH THE BRIDGE ──
        const llmReq: LLMGenerationRequest = {
            type: 'llm',
            capability: 'llm-chat',
            prompt: (messages?.[messages.length - 1]?.content as string) || '',
            messages: sentMessages,
            system: fullSystemPrompt + (brainNow ? thisTurnBrainLine(brainNow) : ''),
            // The AD drives the app: a 20-shot breakdown is a long reply, and reasoning
            // models (GPT-5.6, Gemini Pro) spend part of this budget thinking. 2048 cut
            // the KLOTHO build off mid-plan (empty reply). 16k leaves room for both.
            maxTokens: 16_000,
            temperature: 0.7,
            ...(model ? { model } : {}),
        };

        // Some models (e.g. OpenAI's reasoning models) reject any temperature but the default and
        // answer 400 — the whole AD then failed. Retry ONCE without it; any other error stays loud.
        const send = async (r: LLMGenerationRequest, prefer: string | undefined) => {
            try {
                return await route(r, keyBag, prefer ? { preferredProvider: prefer } : undefined);
            } catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                if (!/temperature/i.test(msg)) throw e;
                console.warn('[AssistantDirector] model rejected temperature — retrying with the model default');
                const { temperature: _t, ...noTemp } = r;
                return await route(noTemp as LLMGenerationRequest, keyBag, prefer ? { preferredProvider: prefer } : undefined);
            }
        };
        let result: Awaited<ReturnType<typeof route>> | undefined;
        let switched = '';
        try {
            result = await send(llmReq, preferredProvider);
        } catch (e) {
            // H-RUN-100 (c): ONLY Brain: Auto (the director named nothing) may move to another brain the user's keys
            // reach — its model from the AD brain table (same kind of work), never a hand id — and the chat says which.
            // A named brain never switches: its credit error goes back to the director as-is.
            if (brain || !outOfCredits(e)) throw e;
            for (const m of getVerifiedProvidersForCapability('llm-chat', keyBag).filter((x) => x.id !== firstDoor)) {
                const alt = adBrainModel(m.id.replace(/-llm$/, '') as LLMProvider, kind ?? 'working');
                const altName = brainName(MODEL_LABELS[alt] ?? alt, m.organization);
                try {
                    result = await send({ ...llmReq, model: alt, system: fullSystemPrompt + thisTurnBrainLine(altName) }, m.id);
                } catch (e2) {
                    if (outOfCredits(e2)) continue; // that one is empty too — try the next
                    throw e2;
                }
                switched = switchedBrainLine(makerOf(firstDoor), MODEL_LABELS[alt] ?? alt, m.organization);
                model = alt;
                brainNow = altName;
                break;
            }
            if (!result) throw e;
        }
        const text = (result.metadata?.text as string) || '';
        const finish = String((result.metadata as Record<string, unknown> | undefined)?.finishReason ?? '');

        console.log(`[AssistantDirector] via studio-bridge → ${result.provider} · ${model ?? 'provider default'} (cost $${result.cost ?? 0})${finish ? ` finish=${finish}` : ''} cached=${Number((result.metadata as Record<string, unknown> | undefined)?.cachedInputTokens) || 0}`);

        // Loud, never a silent empty bubble: an empty reply or a reply cut off by the
        // length limit becomes a plain message the AD shows the director.
        const cutOff = isLengthCutOff(finish);

        // X-AD-Usage: what this answer used, for the experience record (research §9.1 guard 13:
        // equal budgets, measured per run). Counts only — no prompt text, no keys.
        const meta = (result.metadata ?? {}) as Record<string, unknown>;
        const usage = {
            provider: result.provider,
            model: model ?? (typeof meta.model === 'string' ? meta.model : null),
            inputTokens: Number(meta.inputTokens) || 0,
            outputTokens: Number(meta.outputTokens) || 0,
            cachedInputTokens: Number(meta.cachedInputTokens) || 0,
            cost: typeof result.cost === 'number' ? result.cost : null,
            finish: finish || null,
            systemChars: fullSystemPrompt.length,
            messageChars: (messages as { content?: unknown }[]).reduce((a, m) => a + String(m?.content ?? '').length, 0),
            maxTokens: llmReq.maxTokens ?? null,
        };
        // USAGE-BRAIN: the Usage row — the answer was paid for, so it is written even when empty or cut off.
        recordTextUsage(req, {
            task: usageTask(turn.kind), provider: usage.provider, model: usage.model, cost: usage.cost,
            latencyMs: Date.now() - turn.started, success: !!text.trim(),
            ...(text.trim() ? {} : { error: cutOff ? CUT_OFF_MESSAGE : 'empty answer' }),
            projectId: turn.projectId, units: usage.inputTokens + usage.outputTokens,
        });
        turn.recorded = true;
        // AD-O1a: the 'model-call' numbers row — every answered call, the empty ones too (they were paid for).
        scheduleModelCallMetric(req, {
            usage,
            system: fullPrompt.parts,
            sentChars: (sentMessages as { content?: unknown }[]).reduce((a, m) => a + String(m?.content ?? '').length, 0),
            adJobId, adStepIndex, adProjectId, adPage,
            adSummaryChars,
            memoryChars: fullPrompt.memory.chars,
        });
        // AD-O1c: the words themselves, for recorded accounts only (the server decides who).
        scheduleFullRecord(req, {
            system: fullPrompt.texts,
            memory: fullPrompt.memory.text,
            messages: Array.isArray(messages) ? messages : [],
            sentMessages,
            reply: text,
            usage: {
                provider: usage.provider, model: usage.model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
                cachedInputTokens: usage.cachedInputTokens, cost: usage.cost, finish: usage.finish,
            },
            adSessionId, adJobId, adStepIndex, adProjectId, adPage,
        });

        if (!text.trim()) {
            return NextResponse.json(
                { error: cutOff ? CUT_OFF_MESSAGE : 'The AI sent back an empty answer — try again.' },
                { status: 502 },
            );
        }

        // Partial text cut off mid-answer (e.g. mid-shot-breakdown): the audit's
        // whole point is that this used to ship silently as if complete. Append a
        // visible, loud notice instead of a bare half-sentence — the director must
        // not mistake a truncated plan for a finished one.
        const bodyText = cutOff ? `${text}\n\n⚠️ ${CUT_OFF_MESSAGE}` : text;

        // Return plain text. The client reads the body as a stream and accumulates,
        // so a single-shot body works transparently (bridge route() is non-streaming).
        return new Response(bodyText, {
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-AD-Provider': result.provider,
                ...(cutOff ? { 'X-AD-Cutoff': 'true' } : {}),
                ...(model ? { 'X-AD-Model': model } : {}),
                ...(turn.kind ? { 'X-AD-Level': turn.kind } : {}),
                // H-RUN-100 (c): header values are Latin-1 only — the line rides URI-encoded.
                ...(switched ? { 'X-AD-Switched': encodeURIComponent(switched) } : {}),
                ...(brainNow ? { 'X-AD-Brain': encodeURIComponent(brainNow) } : {}),
                'X-AD-Usage': JSON.stringify(usage),
            },
        });
    } catch (err: unknown) {
        // Loud error — never a silent green. AD-R1: the error now also says WHAT
        // KIND of failure this was (category/retryable[/retryAfterMs]) so the AD
        // can tell "busy, safe to retry" apart from a real error. This route does
        // NOT retry — a follow-up AD-side card does that where it can show it.
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const message = err instanceof Error ? err.message : 'Unknown error';
        const { status, category, retryable, retryAfterMs } = classifyChatError(err);
        // USAGE-BRAIN: a turn that reached the brain but got no answer — one failed $0 row (nothing billed).
        if (turn && !turn.recorded && firstDoor) {
            recordTextUsage(req, { task: usageTask(turn.kind), provider: firstDoor, model: turn.model, cost: 0,
                latencyMs: Date.now() - turn.started, success: false, error: category, projectId: turn.projectId }); // the kind, never the maker's raw words (could quote a key)
        }
        // H-RUN-100 (b): out of credits → the plain sentence the chat shows (`said`); the maker's own words stay in `detail`.
        const said = category === 'insufficient_credits' ? outOfCreditsLine(makerOf(firstDoor)) : undefined;
        return NextResponse.json(
            { error: said ?? message, category, retryable, ...(said ? { said, detail: message } : {}), ...(retryAfterMs != null ? { retryAfterMs } : {}) },
            { status },
        );
    }
}
