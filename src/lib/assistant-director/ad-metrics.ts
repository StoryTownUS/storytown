/* ═══════════════════════════════════════════════════════════════
   AD metrics (AD-O1a) — NUMBERS about every AD model call and job
   ───────────────────────────────────────────────────────────────
   For EVERY signed-in user (not only the research account): how big
   each part of the AD's prompt is, tokens + cost before/after the
   provider's cache, how long a job ran and how it ended, honesty
   catches, Good / Not right verdicts, "I already told you" repeats.
   Read by the owner-only report page (AD-O1b) from table `ad_metrics`
   (supabase/migrations/017_ad_metrics.sql).

   PRIVACY (hard rule): numbers, ids and fixed words ONLY. Every payload
   key is checked against METRIC_PAYLOAD below — an unknown key, a free
   string, a nested object that isn't the fixed part-size block → the row
   is refused. No message, reply, note, tool argument or title ever goes in.

   Three things live here (shared by the server routes and the client):
     1. the allow-list + checkers (checkMetricPayload, checkMetricEvent),
     2. modelCallPayload (the server's 'model-call' row) + repeatRule,
     3. the client side: the job tracker + a small fire-and-forget queue
        sent once per job to POST /api/ad-metrics (off when signed out).
   React-free and store-free (the headless MCP graph reaches it via ad-recorder).
   ═══════════════════════════════════════════════════════════════ */

import type { HonestyCatchKind } from './ad-honesty';

/** Every kind the table accepts (migration 017 check constraint). */
export const AD_METRIC_KINDS = ['model-call', 'job-end', 'honesty-catch', 'verdict', 'repeat', 'memory'] as const;
export type ADMetricKind = (typeof AD_METRIC_KINDS)[number];
/** Kinds the CLIENT may send. 'model-call' is written only by the chat route (the client can't forge cost); 'memory'
 *  (AD-M1: the chat summary's cost) only by /api/ad-chat-summary, for the same reason. */
export const CLIENT_METRIC_KINDS: readonly ADMetricKind[] = ['job-end', 'honesty-catch', 'verdict', 'repeat'];

/** How a job ended. done = the AD finished talking · stopped = Stop pressed · error = the run threw · brake = the app stopped it (step limit / same failure). */
export const JOB_OUTCOMES = ['done', 'stopped', 'error', 'brake'] as const;
export type ADJobOutcome = (typeof JOB_OUTCOMES)[number];

/** Honesty-check catch ids (ad-honesty HonestyCatchKind + the loop's own catches). */
export const HONESTY_RULE_IDS = [
    'false-success', 'no-work-claim', 'empty-promise', 'hidden-change', 'unread-state', 'hidden-flaw',
    'garbled-call', 'verdict-without-look', 'plan-not-started', 'redo-without-yes', 'claimed-before-run', 'same-failure',
    'memory-claim', // AD-M2a: "I'll remember / noted" with no notebook save in the message
    'false-cant', // AD-T3: "I can't / only Y is available" while a tool does it from any page
    'promised-before-ok', // AD-F5: "Creating it now" held back while the OK card waits (askLeadIn)
    'false-failure', // truth checks 2026-11-11: "it failed / did not appear" while every tool reported done
    'price-not-card', // H-RUN-88: a price / size / length other than the pay card's line, or "estimated"
    'next-not-run', // AD-F17: "Next I would…" with no action and no question, sent back to carry on (ad-loop)
    'no-source', // H-RUN-14: a Surprise-me idea passed on without its source (article / artwork title)
    'false-not-billed', // GPU BILLING TRUTH 2026-11-14: "nothing is billed yet" while a cloud GPU rental exists
    'stale-outcome', // 2026-11-14: "failed / refused" said as news with no tool step in this message
    'contradicts-now', // 2026-11-14: a reply against WHAT'S HAPPENING NOW (GPU said running while none; "all fine" with an unread red)
    'wrong-line', // line-read guard 2026-11-16: "Read Teresa's "What happened?"" while the tool's result quotes Amanda's "Josh left me."
    'wrong-shot', // Step 4b 2026-11-16: "Shot 1A's picture is made" while the tool's result says it made shot 1C
    'fake-result', // H6/KF-15 2026-11-17: "[studio] … done" / "Checked: …" written by the AD with no tool step behind it
    'bell-detour', // KR-4 2026-11-17: "clear the errors first" while the director asked for another job
    'unrun-call', // H6(b) 2026-11-17: a call written in another format (<function_calls>, bare JSON) that could not run
    'wrong-brain', // H-RUN-102: the AD named another AI as its own brain ("I'm running on OpenAI" while Gemini answered)
    // FIX N1 (KC9-5, 2026-11-18): every catch the checker / the loop can record — a missing one was REFUSED by the client
    // validator (console error, the catch never counted: 4 of 6 lost in Klotho check 9). The rule rides in the jsonb
    // payload (ad_metrics has no DB check on it — migration 017 checks `kind` only), so no migration is needed.
    'not-in-app', // AD-FIX H2: a fact the app doesn't have (ad-honesty-grounded)
    'no-proof', // AD CLAIM PROOF 2026-11-24: a count / pay card / done / saved claim no tool of this turn backs (ad-claim-proof)
    'unasked-price', // FIX S1 (KC14-2, 2026-11-18): a "$" amount when the director's message didn't ask about cost
    'false-approval', // H-RUN-98: "you gave the Go ahead" with no click / "ran without approval" after the click
    'empty-turn', // AD-FIX H2: the brain sent nothing for the director's message (ad-loop)
    'job-not-started', // AD-FIX H2: the director asked for a job; the reply neither started it nor asked (ad-loop)
    'unasked-spend', // a paid step the director did not ask for in this message (ad-loop)
    'words-not-args', // AD-FIX I2: the words said a setting the call does not send (ad-loop)
    'picture-not-asked', // slips-2 2026-11-26: a card that starts from / uses a picture when the director said words only (ad-loop)
    'named-not-run', // leo-script-read 2026-11-23: the director named an action ("read the script again") and its tool never ran (ad-loop)
] as const;
export type HonestyRuleId = (typeof HONESTY_RULE_IDS)[number];
/** FIX N1: a catch kind the checker can produce but this list lacks fails the type-check (never a silent drop again). */
const EVERY_CATCH_IS_ALLOWED: Exclude<HonestyCatchKind, HonestyRuleId> extends never ? true : never = true;
void EVERY_CATCH_IS_ALLOWED;

/** "The director is repeating himself" — matched on his message; only the rule id is stored, never the words. */
export const REPEAT_RULES: readonly { id: string; re: RegExp }[] = [
    { id: 'already-told-you', re: /\bI(?:'|’)?ve already told you\b|\bI already told you\b/i },
    { id: 'i-said', re: /\bI said\b/i },
    { id: 'again', re: /\bagain,/i },
    { id: 'ya-te-dije', re: /\bya te (?:lo )?dije\b/i },
    { id: 'como-te-dije', re: /\bc[oó]mo te (?:lo )?dije\b/i },
];
export function repeatRule(text: string): string | null {
    for (const r of REPEAT_RULES) if (r.re.test(text)) return r.id;
    return null;
}

/** The prompt's parts, in send order. `memory` = the AD's notebooks block (AD-M2a; 0 when none was sent).
 *  AD-M1: `summary` = the app-written summary of the older chat (rides at the top of the chat, counted apart
 *  from `history`). Rows written before AD-M1 have no `summary` (read as 0). */
export const PROMPT_PARTS = [
    'voice', 'character', 'operations', 'storyCraft', 'language', 'rulesAndTools', 'memory', 'summary', 'history', 'pageContext',
] as const;
/** Parts an older row may lack (they count as 0). */
const PARTS_ADDED_LATER: readonly string[] = ['summary'];
/** AD-M1 'memory' events (numbers only). */
export const MEMORY_EVENTS = ['summary'] as const;
export type ADPromptPart = (typeof PROMPT_PARTS)[number];
export type ADPartChars = Record<ADPromptPart | 'total', number>;

/* ─── The allow-list ─── */

type Rule =
    | { t: 'num'; nullable?: boolean }
    | { t: 'bool' }
    | { t: 'enum'; values: readonly string[] }
    | { t: 'id'; nullable?: boolean }
    | { t: 'parts' };

const NUM: Rule = { t: 'num' };
/** An id-shaped word (a model id, provider id, finish reason): no spaces, ≤ 80 characters. Never a sentence. */
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,79}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A page key (use-ad-page-context): one lowercase word. */
export const PAGE_RE = /^[a-z][a-z0-9-]{0,39}$/;

export const METRIC_PAYLOAD: Record<ADMetricKind, Record<string, Rule>> = {
    'model-call': {
        provider: { t: 'id' },
        model: { t: 'id', nullable: true },
        brain: { t: 'enum', values: ['direct', 'fal'] },
        inputTokens: NUM,
        cachedInputTokens: NUM,
        outputTokens: NUM,
        cost: { t: 'num', nullable: true },
        finish: { t: 'id', nullable: true },
        stepIndex: { t: 'num', nullable: true },
        chars: { t: 'parts' },
    },
    'job-end': {
        steps: NUM,
        durationMs: NUM,
        outcome: { t: 'enum', values: JOB_OUTCOMES },
        approvalsAsked: NUM,
        approvalsDeclined: NUM,
        /** The job ended with an ask card nobody answered (the director moved on). */
        leftWaiting: { t: 'bool' },
    },
    'honesty-catch': { rule: { t: 'enum', values: HONESTY_RULE_IDS } },
    verdict: { good: { t: 'bool' } },
    repeat: { match: { t: 'enum', values: REPEAT_RULES.map((r) => r.id) } },
    // AD-M1: the chat summary the app wrote (its size and price — never its words).
    memory: {
        event: { t: 'enum', values: MEMORY_EVENTS },
        words: NUM,
        inputTokens: NUM,
        outputTokens: NUM,
        cost: { t: 'num', nullable: true },
        model: { t: 'id', nullable: true },
        provider: { t: 'id' },
    },
};
/** Keys a payload MUST carry (the rest of the allow-list is optional). */
const REQUIRED: Partial<Record<ADMetricKind, string[]>> = {
    'model-call': ['provider', 'brain', 'inputTokens', 'cachedInputTokens', 'outputTokens', 'chars'],
    'job-end': ['steps', 'durationMs', 'outcome', 'approvalsAsked'],
    'honesty-catch': ['rule'],
    verdict: ['good'],
    repeat: ['match'],
    memory: ['event', 'words', 'inputTokens', 'cost'],
};

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e12;

function checkValue(key: string, rule: Rule, v: unknown): string | null {
    if (v === null && (rule.t === 'num' || rule.t === 'id') && rule.nullable) return null;
    switch (rule.t) {
        case 'num': return isCount(v) ? null : `${key} must be a number ≥ 0`;
        case 'bool': return typeof v === 'boolean' ? null : `${key} must be true or false`;
        case 'enum': return typeof v === 'string' && rule.values.includes(v) ? null : `${key} is not one of the allowed words`;
        case 'id': return typeof v === 'string' && ID_RE.test(v) ? null : `${key} is not an id (text is never stored)`;
        case 'parts': {
            if (!v || typeof v !== 'object' || Array.isArray(v)) return `${key} must be the part-size block`;
            const o = v as Record<string, unknown>;
            for (const k of Object.keys(o)) if (k !== 'total' && !(PROMPT_PARTS as readonly string[]).includes(k)) return `${key}.${k} is not a prompt part`;
            for (const k of [...PROMPT_PARTS, 'total']) {
                if (o[k] === undefined && PARTS_ADDED_LATER.includes(k)) continue;
                if (!isCount(o[k])) return `${key}.${k} must be a number ≥ 0`;
            }
            return null;
        }
    }
}

/** Check one payload against the allow-list. Unknown key / free text / wrong type → refused with the reason. */
export function checkMetricPayload(kind: string, payload: unknown): { ok: true } | { ok: false; reason: string } {
    if (!(AD_METRIC_KINDS as readonly string[]).includes(kind)) return { ok: false, reason: `unknown kind "${String(kind).slice(0, 40)}"` };
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, reason: 'payload must be an object' };
    const allowed = METRIC_PAYLOAD[kind as ADMetricKind];
    const p = payload as Record<string, unknown>;
    for (const key of Object.keys(p)) {
        const rule = allowed[key];
        if (!rule) return { ok: false, reason: `"${key.slice(0, 40)}" is not an allowed ${kind} field` };
        const bad = checkValue(key, rule, p[key]);
        if (bad) return { ok: false, reason: bad };
    }
    for (const key of REQUIRED[kind as ADMetricKind] ?? []) if (!(key in p)) return { ok: false, reason: `${kind} needs ${key}` };
    return { ok: true };
}

/** One event as the client sends it. */
export interface ADMetricEvent {
    kind: ADMetricKind;
    jobId: string | null;
    projectId: string | null;
    page: string | null;
    payload: Record<string, unknown>;
}

/** The route's check for one client event (kind, ids, payload). */
export function checkMetricEvent(e: unknown): { ok: true; event: ADMetricEvent } | { ok: false; reason: string } {
    if (!e || typeof e !== 'object') return { ok: false, reason: 'event must be an object' };
    const x = e as Record<string, unknown>;
    for (const k of Object.keys(x)) if (!['kind', 'jobId', 'projectId', 'page', 'payload'].includes(k)) return { ok: false, reason: `"${k.slice(0, 40)}" is not an event field` };
    if (!CLIENT_METRIC_KINDS.includes(x.kind as ADMetricKind)) return { ok: false, reason: `kind "${String(x.kind).slice(0, 40)}" can't be sent from the app` };
    if (x.jobId != null && !(typeof x.jobId === 'string' && UUID_RE.test(x.jobId))) return { ok: false, reason: 'jobId must be an id' };
    if (x.projectId != null && !(typeof x.projectId === 'string' && ID_RE.test(x.projectId))) return { ok: false, reason: 'projectId must be an id' };
    if (x.page != null && !(typeof x.page === 'string' && PAGE_RE.test(x.page))) return { ok: false, reason: 'page must be a page key' };
    const c = checkMetricPayload(String(x.kind), x.payload ?? {});
    if (!c.ok) return c;
    return {
        ok: true,
        event: {
            kind: x.kind as ADMetricKind,
            jobId: (x.jobId as string | undefined) ?? null,
            projectId: (x.projectId as string | undefined) ?? null,
            page: (x.page as string | undefined) ?? null,
            payload: (x.payload as Record<string, unknown> | undefined) ?? {},
        },
    };
}

/* ─── The server's model-call row ─── */

/** System-prompt part sizes as buildADSystemPromptParts returns them (separators counted in the part they open). */
export type ADSystemPartChars = Pick<ADPartChars, 'voice' | 'character' | 'operations' | 'storyCraft' | 'language' | 'rulesAndTools'>;

/**
 * The 'model-call' payload: what the route already knows about this answer (X-AD-Usage) + the size of each
 * prompt part. `historyChars` = the chat as the app sent it; `sentChars` = the chat as it went to the model
 * (page context added on the latest message), so pageContext = sent − history and the parts sum to the total.
 */
export function modelCallPayload(a: {
    provider: string;
    model: string | null;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    cost: number | null;
    finish: string | null;
    stepIndex: number | null;
    system: ADSystemPartChars;
    systemChars: number;
    historyChars: number;
    sentChars: number;
    /** AD-M1: how much of historyChars is the app's summary of the older chat (0 = none sent). */
    summaryChars?: number;
    /** AD-M2a: the notebooks block at the end of the system prompt (0 = none sent). Part of systemChars. */
    memoryChars?: number;
}): Record<string, unknown> {
    const summary = Math.min(Math.max(0, a.summaryChars ?? 0), a.historyChars);
    const chars: ADPartChars = {
        ...a.system,
        memory: Math.max(0, a.memoryChars ?? 0),
        summary,
        history: a.historyChars - summary,
        pageContext: Math.max(0, a.sentChars - a.historyChars),
        total: a.systemChars + a.sentChars,
    };
    return {
        provider: a.provider,
        model: a.model,
        brain: /^fal(-|$)/.test(a.provider) ? 'fal' : 'direct',
        inputTokens: a.inputTokens,
        cachedInputTokens: a.cachedInputTokens,
        outputTokens: a.outputTokens,
        cost: a.cost,
        finish: a.finish,
        stepIndex: a.stepIndex,
        chars,
    };
}

/* ─── Client: the job tracker ─── */

interface MetricsJob {
    id: string;
    move: number | null;
    startedAt: number;
    steps: number;
    approvalsAsked: number;
    approvalsDeclined: number;
    projectId: string | null;
    page: string | null;
}
let job: MetricsJob | null = null;
let queue: ADMetricEvent[] = [];
/** Most events held between sends (a run that never ends must not grow forever). */
export const METRICS_QUEUE_MAX = 200;
let warnedFull = false;

const newId = (): string =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : '00000000-0000-4000-8000-000000000000'.replace(/0/g, () => Math.floor(Math.random() * 16).toString(16));

/**
 * The job for this AD move (one director message = one move; an approved card resumes the same move).
 * Opens one if none is open. A job still open for an OLDER move (an ask card nobody answered) is ended
 * first, flagged leftWaiting.
 */
export function metricsJobFor(move: number | null, where: { projectId?: string | null; page?: string | null } = {}): MetricsJob {
    if (job && job.move !== move) endMetricsJob('stopped', { leftWaiting: true });
    if (!job) {
        job = { id: newId(), move, startedAt: Date.now(), steps: 0, approvalsAsked: 0, approvalsDeclined: 0, projectId: null, page: null };
    }
    if (where.projectId !== undefined) job.projectId = where.projectId && ID_RE.test(where.projectId) ? where.projectId : null;
    if (where.page !== undefined) job.page = where.page && PAGE_RE.test(where.page) ? where.page : null;
    return job;
}

/** One model call in the job: returns what the client sends with the step (job id, step index, project, page). */
export function metricsStep(move: number | null, where: { projectId: string | null; page: string | null }): {
    adJobId: string; adStepIndex: number; adProjectId: string | null;
} {
    const j = metricsJobFor(move, where);
    const stepIndex = j.steps;
    j.steps += 1;
    return { adJobId: j.id, adStepIndex: stepIndex, adProjectId: j.projectId };
}

export function currentMetricsJobId(): string | null { return job?.id ?? null; }

/** The loop paused on an ask card: the job stays open (the card's yes resumes it). */
export function metricsApprovalAsked(): void { if (job) job.approvalsAsked += 1; }
/** "Not now" on an ask card. */
export function metricsApprovalDeclined(): void { if (job) job.approvalsDeclined += 1; }

/** End the open job: queue its 'job-end' row and send the job's batch. No open job → nothing. */
export function endMetricsJob(outcome: ADJobOutcome, extra: { leftWaiting?: boolean } = {}): void {
    const j = job;
    if (!j) return;
    job = null;
    noteADMetric('job-end', {
        steps: j.steps,
        durationMs: Math.max(0, Date.now() - j.startedAt),
        outcome,
        approvalsAsked: j.approvalsAsked,
        approvalsDeclined: j.approvalsDeclined,
        ...(extra.leftWaiting ? { leftWaiting: true } : {}),
    }, j);
    void flushADMetrics();
}

/** runADLoop's stop reason → the job-end outcome; null = the job is not over (waiting for an ask card). */
export function outcomeOfLoopStop(stop: string): ADJobOutcome | null {
    switch (stop) {
        case 'needs-approval': return null;
        case 'talked': return 'done';
        case 'stopped': return 'stopped';
        case 'max-steps':
        case 'repeated-failure': return 'brake';
        default: return 'error';
    }
}

/**
 * Queue one client event (checked against the allow-list here too — a bad payload is a code bug:
 * console.error with the reason, never sent). Sent with the job's batch (endMetricsJob) or flushADMetrics().
 */
export function noteADMetric(kind: ADMetricKind, payload: Record<string, unknown>, forJob: MetricsJob | null = job): boolean {
    // Only the app in a browser sends numbers (the headless MCP/live-test runs don't count as a director's job).
    if (typeof window === 'undefined') return false;
    const ev = { kind, jobId: forJob?.id ?? null, projectId: forJob?.projectId ?? null, page: forJob?.page ?? null, payload };
    const c = checkMetricEvent(ev);
    if (!c.ok) {
        console.error(`[ad-metrics] not recorded (${kind}): ${c.reason}`);
        return false;
    }
    if (queue.length >= METRICS_QUEUE_MAX) {
        queue.shift();
        if (!warnedFull) { warnedFull = true; console.error(`[ad-metrics] more than ${METRICS_QUEUE_MAX} numbers waiting to be sent — the oldest are being dropped`); }
    }
    queue.push(c.event);
    return true;
}

/** Test/inspection: what is queued right now. */
export function pendingADMetrics(): readonly ADMetricEvent[] { return queue; }

/**
 * Send what's queued, fire and forget. Signed out (no sign-in token) or not in a browser → the numbers are
 * not kept (metrics are off for a signed-out director). A refused send → console.error with the real reason.
 */
export async function flushADMetrics(): Promise<{ sent: number; error?: string }> {
    if (queue.length === 0) return { sent: 0 };
    const batch = queue;
    queue = [];
    if (typeof window === 'undefined' || typeof fetch !== 'function') return { sent: 0 };
    let headers: Record<string, string>;
    try {
        const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
        headers = await getAuthHeaders();
    } catch (e) {
        const error = `could not read the sign-in: ${e instanceof Error ? e.message : String(e)}`;
        console.error(`[ad-metrics] ${batch.length} numbers not sent — ${error}`);
        return { sent: 0, error };
    }
    if (!headers.Authorization) return { sent: 0 }; // signed out → metrics off
    try {
        const res = await fetch('/api/ad-metrics', {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ events: batch }),
        });
        const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || !body.ok) throw new Error(body.error || `HTTP ${res.status}`);
        return { sent: batch.length };
    } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        console.error(`[ad-metrics] ${batch.length} numbers not sent — ${error}`);
        return { sent: 0, error };
    }
}

/** Test helper. */
export function resetADMetrics(): void { job = null; queue = []; warnedFull = false; }
