/* ═══════════════════════════════════════════════════════════════
   AD struggles (OBS-3) — PURE. The stored AD record in → "Where the AD
   struggles": one plain line per moment, newest first, + totals per kind
   + the 5 tools that fail most.
   ───────────────────────────────────────────────────────────────
   Kinds (ad-struggles-shape.ts):
     tool-failed  a `tool-step` event whose result was ok:false / status error
     garbled      a model call whose reply held a tool call that could not be
                  read (ad_model_calls.came_back.toolCalls[].garbled)
     cant         an `ad-reply` that LOOKS LIKE "I can't" (saidItCant — a small
                  honest phrase list; false positives beat silent misses)
     asked-again  a `director-message` that repeats / rephrases one of the
                  director's previous 2 messages in the same conversation
                  (askedAgain), or says "I said…" (repeatRule, ad-metrics)
     stopped      an `ad_metrics` job-end with outcome stopped / error / brake,
                  for people who are recorded
   Privacy: the owner's own account and research-on people show their words;
   anyone else (research off / unknown) shows only the kind + tool label +
   reason code (errorKind), never what they or the AD wrote.
   Each line carries the conversation + the exact turn to open
   (`turn-<seq>` / `call-<id>`, the ids ConversationsView puts on elements).
   SERVER ONLY (personLabel hashes with node:crypto).
   ═══════════════════════════════════════════════════════════════ */

import type { RecordedToolCall } from '@/lib/assistant-director/ad-full-record';
import { repeatRule } from '@/lib/assistant-director/ad-metrics';
import { personLabel, type EventRowIn } from './conversations';
import { NAME_NOT_SAVED, NO_PROJECT } from './people-shape';
import { boardLabelsIn } from '@/lib/assistant-director/ad-honesty-grounded';
import {
    callAnchor, CATEGORY_BUCKET, isApprovalQuestion, STRUGGLE_BUCKETS, STRUGGLE_KINDS, turnAnchor,
    type FailingTool, type FailureCategory, type StruggleBucket, type StruggleKind, type StruggleLine, type StrugglesReport,
} from './ad-struggles-shape';

export * from './ad-struggles-shape';

/* ─── OBS-4: splitting "Tool failed" into real problems vs honest no's ─── */

/** errorKind values that already type a `tool-step` failure (no message guess needed). */
const HONEST_NO_KINDS = new Set(['permission-denied', 'tool-unavailable']);
const ASKED_WRONGLY_KINDS = new Set(['unsupported', 'bad-params', 'wrong-target', 'not-loaded']);
const QUALITY_CHECK_KINDS = new Set(['output-invalid', 'verification-failed']);

/** The app's own rules/limits refusing on purpose (owner's examples: "model not proven", "music too
 *  short", "engine can't do that job") — never a crash, never the provider. */
const HONEST_NO_RE = /\b(not\s+proven|can(?:'|’)?t\s+do\s+that\s+(?:job|here|yet)|too\s+short|too\s+long|not\s+(?:supported|available)\s+(?:here|on\s+this\s+(?:page|plan))|plan\s+limit|budget\s+limit|not\s+allowed|disabled\s+here|over\s+(?:the|your)\s+(?:cap|budget))\b/i;
/** The AI maker itself saying no / timing out / sending nothing back. */
const PROVIDER_FAILED_RE = /\b(refused|declined|no\s+output|took\s+too\s+long|didn(?:'|’)?t\s+answer\s+in\s+time|timed?\s*out|rate.?limit(?:ed)?|overloaded|too\s+busy|try\s+again\s+later|unavailable\s+right\s+now)\b/i;

/**
 * OBS-4 · Sort one failed `tool-step` into its real reason. Uses the result's own `errorKind` where
 * the executor already typed it (ad-errors.ts); only the untyped fallback (`'tool-failed'` / missing)
 * reads the message itself, with ONE small pattern list (tests pin it on real messages from the page).
 * Unrecognized stays `'app-crash'` — never guessed into a quieter bucket.
 */
export function classifyToolFailure(errorKind: string | undefined, message: string): FailureCategory {
    if (errorKind === 'test-switch') return 'test-on-purpose';
    if (errorKind === 'app-crash') return 'app-crash'; // AD-CRASH-1: the executor already typed it
    if (errorKind && QUALITY_CHECK_KINDS.has(errorKind)) return 'quality-check';
    if (errorKind && HONEST_NO_KINDS.has(errorKind)) return 'honest-no';
    if (errorKind === 'network') return 'provider-failed';
    if (errorKind && ASKED_WRONGLY_KINDS.has(errorKind)) return 'asked-wrongly';
    // Untyped ('tool-failed' or no errorKind recorded): read the message. Provider wording ("took too
    // long") is checked before the honest-no list so it never gets caught by its "too long" pattern.
    if (PROVIDER_FAILED_RE.test(message)) return 'provider-failed';
    if (HONEST_NO_RE.test(message)) return 'honest-no';
    return 'app-crash';
}

/* ─── Detector: "Said it can't" ─── */

/**
 * The phrases that LOOK LIKE the AD saying it can't do something (English + Spanish — the owner writes both).
 * Deliberately broad: a false "looks like" line costs a glance; a silent miss hides a hole in the AD.
 */
const CANT_PHRASES: readonly RegExp[] = [
    /\bI\s+(?:can(?:'|’)?t|cannot|can\s+not|couldn(?:'|’)?t|could\s+not)\b/i,
    /\b(?:can(?:'|’)?t|cannot)\s+(?:do|make|find|reach|see|open|run|change|edit|move|upscale|render|generate|create|add|delete|use|access|play|export)\b/i,
    /\b(?:unable|not\s+able)\s+to\b/i,
    /\b(?:I\s+(?:have|got)\s+no|there(?:'|’)?s\s+no|there\s+is\s+no|no)\s+(?:way|engine|tool|button|door)\s+(?:to|for|that|here|in)\b/i,
    /\bI\s+don(?:'|’)?t\s+have\s+(?:a|an|the|any)\s+(?:way|tool|engine|button|access)\b/i,
    /\b(?:isn(?:'|’)?t|is\s+not|not)\s+(?:possible|supported|something\s+I\s+can)\b/i,
    /\b(?:outside|beyond)\s+what\s+I\s+can\b/i,
    /\bI(?:'|’)?m\s+not\s+(?:set\s+up|built|wired)\s+to\b/i,
    /\bno\s+(?:puedo|tengo\s+(?:forma|manera|modo|herramienta|motor|acceso))\b/i,
    /\bno\s+es\s+posible\b/i,
];

/** The AD's prose only: the fenced tool-call blocks are not words to the director. */
function prose(text: string): string {
    return text.replace(/```[\s\S]*?```/g, ' ');
}

/**
 * OBS-3 · Does this AD reply look like it says it can't do something? Returns the sentence that matched
 * (trimmed), or null. The ONE place the phrase list lives (tests pin it).
 */
export function saidItCant(reply: string, max = MAX_SHORT): string | null {
    const text = prose(reply);
    for (const re of CANT_PHRASES) {
        const m = re.exec(text);
        if (!m) continue;
        // The sentence around the match.
        const start = Math.max(text.lastIndexOf('.', m.index), text.lastIndexOf('!', m.index), text.lastIndexOf('?', m.index), text.lastIndexOf('\n', m.index)) + 1;
        const ends = ['.', '!', '?', '\n'].map((c) => text.indexOf(c, m.index + m[0].length)).filter((i) => i >= 0);
        const end = ends.length ? Math.min(...ends) + 1 : text.length;
        return short(text.slice(start, end), max);
    }
    return null;
}

/* ─── Detector: "Asked again" ─── */

const words = (t: string): string[] => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9ñ]+/g) ?? [];

/** Word overlap of two messages (Jaccard on word sets), 0..1. */
export function similarity(a: string, b: string): number {
    const x = new Set(words(a));
    const y = new Set(words(b));
    if (x.size === 0 || y.size === 0) return 0;
    let both = 0;
    for (const w of x) if (y.has(w)) both += 1;
    return both / (x.size + y.size - both);
}

/** How alike two director messages must be to count as the same request. */
export const ASKED_AGAIN_SIMILARITY = 0.5;
/** Shorter messages ("yes", "go on", "ok do it") repeat naturally — never flagged on likeness alone. */
const MIN_WORDS = 4;

/** The word right after a target noun ("shot 1A", "card wand", "for wand"), quoted names, and Storyboard labels. */
const TARGET_AFTER = /\b(?:shots?|cards?|scenes?|props?|characters?|locations?|clips?|segments?|for)\s+(?:the\s+)?["“']?([\p{L}\p{N}][\p{L}\p{N}'’-]*)/giu;
/** obs-honest-counts: what a director message names as its target, lower-case. Shot codes via the AD's own reader. */
export function targetsOf(text: string): Set<string> {
    const out = new Set(boardLabelsIn(text.toUpperCase()).map((l) => l.toLowerCase()));
    for (const m of text.matchAll(/["“]([^"”]{1,60})["”]/g)) out.add(m[1].trim().toLowerCase());
    for (const m of text.matchAll(TARGET_AFTER)) if (!/^(?:me|it|this|that|them|now|a|an|all|every|each)$/i.test(m[1])) out.add(m[1].toLowerCase());
    return out;
}
/** Both name a target and the targets differ (shot 1A → shot 1B, card X → card Y) = a new request, not "asked again". */
export function differentTarget(a: string, b: string): boolean {
    const x = targetsOf(a);
    const y = targetsOf(b);
    return x.size > 0 && y.size > 0 && (x.size !== y.size || [...x].some((t) => !y.has(t)));
}

/**
 * OBS-3 · Is `text` the director asking again for one of `previous` (his last messages in the same
 * conversation, oldest first; the caller passes at most 2)? Returns the earlier message it repeats, or
 * the most recent one when the director says so himself ("I said…", "again,"); null = a new request.
 */
export function askedAgain(text: string, previous: readonly string[]): string | null {
    if (previous.length === 0) return null;
    if (words(text).length >= MIN_WORDS) {
        for (let i = previous.length - 1; i >= 0; i--) {
            if (words(previous[i]).length >= MIN_WORDS && similarity(text, previous[i]) >= ASKED_AGAIN_SIMILARITY && !differentTarget(text, previous[i])) return previous[i];
        }
    }
    const last = previous[previous.length - 1];
    return repeatRule(text) && !differentTarget(text, last) ? last : null;
}

/* ─── The report ─── */

/** `ad_model_calls` row (list columns + the reply's tool calls, `came_back->toolCalls`). */
export interface StruggleCallIn {
    id: string;
    user_id: string;
    created_at: string;
    session_id: string | null;
    job_id: string | null;
    step_index: number | null;
    project_id: string | null;
    toolCalls?: RecordedToolCall[] | null;
}

/** `ad_metrics` row of kind 'job-end'. */
export interface JobEndRowIn {
    created_at: string;
    user_id: string;
    job_id: string | null;
    project_id: string | null;
    payload: Record<string, unknown> | null;
}

export interface StrugglesContext {
    ownerId: string;
    /** The owner's own name (auth metadata) → "Name (you)"; null → "You". Same as People. */
    ownerName: string | null;
    projectNames: ReadonlyMap<string, string>;
    /** user id → research switch. Missing = unknown → words hidden. */
    research: ReadonlyMap<string, boolean>;
    /** tool key → its plain label, for records older than the label on the tool-step (default: toolWords). */
    labelOf?: (tool: string) => string;
}

/** A tool key in plain words when no label was recorded: "makeToolCard" → "Make tool card". */
export function toolWords(key: string): string {
    const w = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
    return w ? w[0].toUpperCase() + w.slice(1) : key;
}

const MAX_SHORT = 160;
/** OBS-MORE: what "More" shows (the short line's uncut words, still bounded). */
const FULL_MAX = 2000;
function short(s: string, max = MAX_SHORT): string {
    const t = s.replace(/\s+/g, ' ').trim();
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const newestFirst = (a: { at: string }, b: { at: string }) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
/** Said when someone's words are not shown. */
export const WORDS_HIDDEN = 'words hidden: research off';

export function buildStruggles(events: EventRowIn[], calls: StruggleCallIn[], jobEnds: JobEndRowIn[], ctx: StrugglesContext): StrugglesReport {
    const wordsOk = (uid: string) => uid === ctx.ownerId || ctx.research.get(uid) === true;
    const who = (uid: string) => (uid === ctx.ownerId ? (ctx.ownerName ? `${ctx.ownerName} (you)` : 'You') : personLabel(uid));

    // Each conversation's project (first one seen), for rows that carry none.
    const sessionProject = new Map<string, string>();
    for (const e of events) if (e.session_id && e.project_id && !sessionProject.has(e.session_id)) sessionProject.set(e.session_id, e.project_id);
    for (const c of calls) if (c.session_id && c.project_id && !sessionProject.has(c.session_id)) sessionProject.set(c.session_id, c.project_id);
    const projectName = (projectId: string | null, sessionId: string | null): string => {
        const id = projectId ?? (sessionId ? sessionProject.get(sessionId) ?? null : null);
        return !id ? NO_PROJECT : ctx.projectNames.get(id)?.trim() || NAME_NOT_SAVED;
    };

    const lines: StruggleLine[] = [];
    let approvals = 0;
    const tools = new Map<string, FailingTool>();
    const add = (kind: StruggleKind, at: string, uid: string, projectId: string | null, sessionId: string | null, anchor: string | null, text: string, category?: FailureCategory, full?: string) => {
        const long = full && full !== text ? { full } : {};
        lines.push({ kind, at, person: who(uid), project: projectName(projectId, sessionId), text, sessionId, anchor, category, ...long });
    };

    // Chat events, per conversation in order.
    const bySession = new Map<string, EventRowIn[]>();
    for (const e of events) {
        if (!e.session_id) continue;
        bySession.set(e.session_id, [...(bySession.get(e.session_id) ?? []), e]);
    }
    /** job id + step index → the ad-reply turn showing that step; job id → its last ad-reply turn. */
    const replyTurn = new Map<string, EventRowIn>();
    const jobLastTurn = new Map<string, EventRowIn>();
    for (const [sid, evs] of bySession) {
        evs.sort((a, b) => a.seq - b.seq);
        const asked: string[] = [];
        for (const e of evs) {
            const p = e.payload && typeof e.payload === 'object' ? e.payload : {};
            const open = wordsOk(e.user_id);
            if (e.kind === 'ad-reply') {
                if (typeof p.jobId === 'string') {
                    if (Number.isInteger(p.stepIndex)) replyTurn.set(`${p.jobId}#${String(p.stepIndex)}`, e);
                    jobLastTurn.set(p.jobId, e);
                }
                const said = saidItCant(str(p.text));
                // obs-buttons: "More" shows the whole sentence (the short line cuts it at 160).
                if (said) add('cant', e.client_at, e.user_id, e.project_id, sid, turnAnchor(e.seq), open ? `Looks like it said it can’t: “${said}”` : `Looks like it said it can’t (${WORDS_HIDDEN})`,
                    undefined, open ? `Looks like it said it can’t: “${saidItCant(str(p.text), FULL_MAX)}”` : undefined);
            } else if (e.kind === 'director-message') {
                const text = str(p.text);
                const first = askedAgain(text, asked.slice(-2));
                if (first !== null) add('asked-again', e.client_at, e.user_id, e.project_id, sid, turnAnchor(e.seq), open ? `Asked again: “${short(text, 90)}” (before: “${short(first, 60)}”)` : `Asked again (${WORDS_HIDDEN})`,
                    undefined, open ? `Asked again: “${short(text, FULL_MAX)}” (before: “${short(first, FULL_MAX)}”)` : undefined);
                if (text.trim()) asked.push(text);
            } else if (e.kind === 'tool-step') {
                // obs-honest-counts: the app asking the director's yes is a question, never a failure — counted apart.
                if (isApprovalQuestion(p)) { approvals += 1; continue; }
                const failed = p.ok === false || p.status === 'error';
                // A tool cut short by the director's Stop is not the tool failing (it shows under "Stopped").
                if (!failed || p.errorKind === 'stopped') continue;
                // AD-CALL-1: a step that named no tool is the AD asking wrongly, counted with the unreadable calls.
                if (p.errorKind === 'garbled') {
                    add('garbled', e.client_at, e.user_id, e.project_id, sid, turnAnchor(e.seq),
                        open ? `Sent a step with no tool name: ${short(str(p.message), 100)}` : `Sent a step with no tool name (${WORDS_HIDDEN})`,
                        undefined, open ? `Sent a step with no tool name: ${short(str(p.message), FULL_MAX)}` : undefined);
                    continue;
                }
                const tool = str(p.tool) || 'unknown tool';
                const label = str(p.label) || (ctx.labelOf ?? toolWords)(tool);
                const code = str(p.errorKind);
                const rawMessage = str(p.message);
                const category = classifyToolFailure(code || undefined, rawMessage);
                const reason = open ? short(rawMessage, 120) || (code ? `reason: ${code}` : 'no reason given') : (code ? `reason: ${code}` : 'reason hidden: research off');
                add('tool-failed', e.client_at, e.user_id, e.project_id, sid, turnAnchor(e.seq), `${label} failed — ${reason}`, category,
                    open && rawMessage ? `${label} failed — ${short(rawMessage, FULL_MAX)}` : undefined);
                // OBS-4: the tools-that-fail-most list counts REAL problems only (never honest no's/quality/tests).
                if (CATEGORY_BUCKET[category] === 'real') {
                    // obs-buttons: the reason cell opens on click — `lastFull` is what it opens to (the 120-char cut uncut).
                    const fullReason = open && rawMessage ? short(rawMessage, FULL_MAX) : reason;
                    const t = tools.get(tool) ?? { tool, label, failures: 0, lastReason: reason, lastFull: fullReason, lastAt: e.client_at };
                    t.failures += 1;
                    if (e.client_at >= t.lastAt) { t.lastAt = e.client_at; t.lastReason = reason; t.lastFull = fullReason; }
                    tools.set(tool, t);
                }
            }
        }
    }

    // Garbled tool calls (the model call record), opened at the reply that showed them.
    const jobSession = new Map<string, { sessionId: string; callId: string; at: string }>();
    for (const c of calls) {
        if (c.job_id && c.session_id) {
            const j = jobSession.get(c.job_id);
            if (!j || c.created_at > j.at) jobSession.set(c.job_id, { sessionId: c.session_id, callId: c.id, at: c.created_at });
        }
        const bad = (Array.isArray(c.toolCalls) ? c.toolCalls : []).filter((t) => t && typeof t.garbled === 'string');
        if (bad.length === 0) continue;
        const turn = c.job_id && c.step_index != null ? replyTurn.get(`${c.job_id}#${c.step_index}`) : undefined;
        const anchor = turn ? turnAnchor(turn.seq) : callAnchor(c.id);
        for (const t of bad) {
            add('garbled', c.created_at, c.user_id, c.project_id, c.session_id, c.session_id ? anchor : null,
                wordsOk(c.user_id) ? `Sent a tool call that could not be read: ${short(t.garbled ?? '', 100)}` : `Sent a tool call that could not be read (${WORDS_HIDDEN})`,
                undefined, wordsOk(c.user_id) ? `Sent a tool call that could not be read: ${short(t.garbled ?? '', FULL_MAX)}` : undefined);
        }
    }

    // Stopped / errored jobs — only for people who are recorded (the owner, or anyone with a record here).
    const recorded = new Set<string>([ctx.ownerId, ...events.map((e) => e.user_id), ...calls.map((c) => c.user_id)]);
    for (const j of jobEnds) {
        const outcome = str(j.payload?.outcome);
        if (outcome !== 'stopped' && outcome !== 'error' && outcome !== 'brake') continue;
        if (!recorded.has(j.user_id)) continue;
        let sessionId: string | null = null;
        let anchor: string | null = null;
        const last = j.job_id ? jobLastTurn.get(j.job_id) : undefined;
        const viaCall = j.job_id ? jobSession.get(j.job_id) : undefined;
        if (last) { sessionId = last.session_id; anchor = turnAnchor(last.seq); }
        else if (viaCall) { sessionId = viaCall.sessionId; anchor = callAnchor(viaCall.callId); }
        else {
            // No model call was ever recorded (e.g. the first call failed): the same person's last chat turn
            // in the 30 minutes before the job ended.
            const endMs = Date.parse(j.created_at);
            let best: EventRowIn | null = null;
            for (const e of events) {
                if (e.user_id !== j.user_id) continue;
                const t = Date.parse(e.client_at);
                if (t <= endMs + 5_000 && t >= endMs - 30 * 60_000 && (!best || e.client_at > best.client_at)) best = e;
            }
            if (best) { sessionId = best.session_id; anchor = turnAnchor(best.seq); }
        }
        const text = outcome === 'stopped' ? 'Stopped by the director'
            : outcome === 'error' ? 'Ended in an error'
            : 'The app’s brake stopped it (too many steps, or the same failure again)';
        add('stopped', j.created_at, j.user_id, j.project_id, sessionId, anchor, sessionId ? text : `${text} (no conversation recorded)`);
    }

    lines.sort(newestFirst);
    const totals = Object.fromEntries(STRUGGLE_KINDS.map((k) => [k, 0])) as Record<StruggleKind, number>;
    for (const l of lines) totals[l.kind] += 1;
    // OBS-4: the top line — every kind but 'tool-failed' is always a real problem; 'tool-failed'
    // lines split by their category (never guessed: an uncategorized line stays 'app-crash' = real).
    const buckets = Object.fromEntries(STRUGGLE_BUCKETS.map((b) => [b, 0])) as Record<StruggleBucket, number>;
    for (const l of lines) {
        const bucket: StruggleBucket = l.kind === 'tool-failed' ? CATEGORY_BUCKET[l.category ?? 'app-crash'] : 'real';
        buckets[bucket] += 1;
    }
    const topTools = [...tools.values()]
        .sort((a, b) => b.failures - a.failures || (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0))
        .slice(0, 5);
    return { lines, totals, buckets, topTools, asked: approvals };
}
