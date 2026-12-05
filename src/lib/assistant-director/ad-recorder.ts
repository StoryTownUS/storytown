/* ═══════════════════════════════════════════════════════════════
   AD recorder — the experience record (core, no React, no stores)
   ───────────────────────────────────────────────────────────────
   Research zone (docs/research/environment-spec.md §6, §9.1). Every
   AD session becomes an ordered list of events:
     director-message → ad-reply → tool-step → approval → verdict →
     director-edit (a later edit, anywhere in the app, to something the
     AD made — linked by id) …
   Each event carries: session id, project id, a per-session sequence
   number (gaps = lost events, checked at export), the time, and its
   SOURCE (the director in the chat, or Axon testing through MCP), so
   test runs can never mix with real teaching (guard 10).

   Recorded at the AD's ONE door: `executeADTool` records every tool
   step, whoever called it (chat, live bridge, offline MCP server).
   The chat hook adds what only it sees (messages, replies, usage).

   This file only builds events and hands them to a SINK. The app's
   sink (ad-record-host.ts) queues them and saves them to the user's
   StoryTown cloud; the offline MCP server can write a local file.
   No sink = nothing recorded (the default; recording is opt-in).
   ═══════════════════════════════════════════════════════════════ */

import { noteADMetric } from './ad-metrics';

export type ADRecordSource = 'director-chat' | 'axon-mcp-live' | 'axon-mcp-offline' | 'test';

export type ADRecordKind =
    | 'session-start'
    | 'director-message'
    | 'document-dropped'
    | 'ad-reply'
    | 'tool-step'
    | 'approval'
    | 'verdict'
    | 'director-edit'
    /** KR3-11: the APP changed an AD-made item on its own (the background script read's Bible fill) — `payload.actor`
     *  names it ("script read"). Never a director-edit. */
    | 'system-edit'
    /** The honesty check caught a reply that didn't match the tools (the hole log). */
    | 'honesty-catch'
    /** run-map-1: the honesty check PASSED — recorded from the same verdict the "Honesty check · passed" line is
     *  built from (ad-honesty verdictStep). Needs migration 031; until then the route stores it as 'verdict' with
     *  payload.recordKind = 'honesty-pass'. */
    | 'honesty-pass';

export interface ADRecordEvent {
    id: string;
    sessionId: string;
    projectId: string | null;
    /** 1, 2, 3… within the session. A gap at export time = an event that never landed. */
    seq: number;
    /** Client time, ISO. */
    at: string;
    kind: ADRecordKind;
    source: ADRecordSource;
    payload: Record<string, unknown>;
}

export type ADRecordSink = (event: ADRecordEvent) => void;

/** What the recorder needs to know about the app, supplied by the host (keeps this file store-free). */
export interface ADRecordContext {
    projectId: () => string | null;
    /** Ids of every shot and Bible card in the open project (to see what a tool made). */
    itemIds: () => { shots: string[]; bible: string[] };
    /** Extra session facts (persona, app version…) captured at session start. */
    sessionFacts?: () => Record<string, unknown>;
}

let sink: ADRecordSink | null = null;
let context: ADRecordContext | null = null;
let session: { id: string; seq: number; projectId: string | null } | null = null;
let adWorkDepth = 0;
/** run-map-1: the open turn (one director message → its reply) and the brain call now running in it. */
let turn: { turnId: string; jobId: string | null; stepIndex: number | null; at?: { sessionId: string; turn: number } } | null = null;
/** Events that come FROM a brain call (a tool it asked for, the check of its reply): they carry its job id + step index. */
const BRAIN_STEP_KINDS: ReadonlySet<ADRecordKind> = new Set(['tool-step', 'approval', 'honesty-catch', 'honesty-pass']);

const uid = (): string =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function setADRecordSink(next: ADRecordSink | null): void { sink = next; }
export function setADRecordContext(next: ADRecordContext | null): void { context = next; }
export function isADRecording(): boolean { return sink !== null; }

/** Start a new session (new conversation, cleared thread, other project). */
export function startADSession(reason: string, source: ADRecordSource = 'director-chat'): string | null {
    if (!sink) return null;
    session = { id: uid(), seq: 0, projectId: context?.projectId() ?? null };
    let facts: Record<string, unknown>;
    try { facts = context?.sessionFacts?.() ?? {}; } catch (e) { facts = { factsError: String(e) }; }
    recordAD('session-start', { reason, ...facts }, source);
    return session.id;
}

export function currentADSessionId(): string | null { return session?.id ?? null; }

/** run-map-1: the brain call now running (= its ad_model_calls job_id + step_index). Every tool step and honesty check
 *  recorded after it (from the director's chat) names it, so the run map links them by id, never by event order. */
export function noteADBrainCall(jobId: string, stepIndex: number): void {
    if (!turn) turn = { turnId: uid(), jobId: null, stepIndex: null };
    turn.jobId = jobId;
    turn.stepIndex = stepIndex;
}

/** app-events: the open turn as the run map names it (session id + the director message's seq); null = none recorded.
 *  It stays until the next message: the caller checks that the AD is still busy. */
export function currentADTurn(): { sessionId: string; turn: number } | null { return turn?.at ?? null; }

/**
 * Record one event. Starts a session if none is open, or if the open project changed.
 * Returns the event id (or null when recording is off). Never throws: a broken sink
 * is the host's to report loudly.
 */
export function recordAD(kind: ADRecordKind, payload: Record<string, unknown>, source: ADRecordSource = 'director-chat'): string | null {
    // AD-O1a: every honesty catch also counts as a NUMBER, for every signed-in user (the rule id only —
    // never the sentence/reply). Before the research-record check: the metrics are not research-only.
    if (kind === 'honesty-catch') noteADMetric('honesty-catch', { rule: String(payload.kind) });
    if (!sink) return null;
    const projectId = context?.projectId() ?? null;
    if (!session || (kind !== 'session-start' && session.projectId !== projectId)) {
        if (kind !== 'session-start') startADSession(session ? 'project changed' : 'first event', source);
    }
    if (!session) return null;
    // run-map-1: a director message opens a turn; every chat event until the next one carries its turnId, and the
    // events a brain call asked for carry that call's jobId + stepIndex. The payload's own fields win (ad-reply sets
    // its own). Axon's MCP calls are not part of a director's turn → never stamped.
    if (source === 'director-chat') {
        if (kind === 'director-message') turn = { turnId: uid(), jobId: null, stepIndex: null };
        if (turn) {
            const step = BRAIN_STEP_KINDS.has(kind) && turn.jobId ? { jobId: turn.jobId, stepIndex: turn.stepIndex } : {};
            payload = { turnId: turn.turnId, ...step, ...payload };
        }
    }
    session.seq += 1;
    if (kind === 'director-message' && source === 'director-chat' && turn) turn.at = { sessionId: session.id, turn: session.seq };
    const event: ADRecordEvent = {
        id: uid(),
        sessionId: session.id,
        projectId,
        seq: session.seq,
        at: new Date().toISOString(),
        kind,
        source,
        payload,
    };
    sink(event);
    return event.id;
}

/* ─── What a tool made (by id) ─── */

export interface ItemSnapshot { shots: Set<string>; bible: Set<string>; projectId?: string | null }

export function snapshotItems(): ItemSnapshot | null {
    if (!context) return null;
    try {
        const ids = context.itemIds();
        return { shots: new Set(ids.shots), bible: new Set(ids.bible), projectId: context.projectId() };
    } catch {
        return null;
    }
}

/** Ids that exist now but not in `before` (what the step created). */
export function madeSince(before: ItemSnapshot | null): { shots: string[]; bible: string[] } {
    if (!before || !context) return { shots: [], bible: [] };
    // KR3-11: a step that opened / made ANOTHER project made none of that project's items (openProject used to "make"
    // every shot and Bible card of the project it opened).
    if (before.projectId !== undefined && before.projectId !== context.projectId()) return { shots: [], bible: [] };
    try {
        const now = context.itemIds();
        return {
            shots: now.shots.filter((id) => !before.shots.has(id)),
            bible: now.bible.filter((id) => !before.bible.has(id)),
        };
    } catch {
        return { shots: [], bible: [] };
    }
}

/* ─── "The AD is working" — so its own changes aren't mistaken for the director's edits ─── */

export function beginADWork(): void { adWorkDepth += 1; }
const workEndListeners = new Set<() => void>();
/** Runs just BEFORE the AD's work ends (depth 1 → 0): a save the editor would make later (debounced) is made
 *  now, while the change is still the AD's (the authorship record names it `by: "ad"`). */
export function beforeADWorkEnds(fn: () => void): () => void { workEndListeners.add(fn); return () => { workEndListeners.delete(fn); }; }
export function endADWork(): void {
    if (adWorkDepth === 1) {
        for (const fn of workEndListeners) {
            try { fn(); } catch (e) { console.error("[ad-recorder] saving the AD's last change failed — it will save on the next autosave", e); }
        }
    }
    adWorkDepth = Math.max(0, adWorkDepth - 1);
}
export function isADWorking(): boolean { return adWorkDepth > 0; }

/* ─── KR3-11: the app's own background work (the script read) — recorded as the system, never as the director ─── */
let systemActor: string | null = null;
/** Run `fn` (synchronous) as the app's own work: edits it makes are `system-edit` with `actor`, never director-edit. */
export function asSystemWork<T>(actor: string, fn: () => T): T {
    const was = systemActor;
    systemActor = actor;
    try { return fn(); } finally { systemActor = was; }
}
/** Who is changing things right now when it is the app itself ("script read"), else null. */
export function systemWorkActor(): string | null { return systemActor; }

/* ─── Size guard for stored values (records stay readable; nothing is cut silently) ─── */

/** Longest single string kept in a record. Longer values are cut WITH a marker saying so. */
export const RECORD_STRING_MAX = 20_000;

export function boundForRecord(value: unknown, depth = 0): unknown {
    if (typeof value === 'string') {
        return value.length > RECORD_STRING_MAX
            ? `${value.slice(0, RECORD_STRING_MAX)} […cut for the record: ${value.length - RECORD_STRING_MAX} more characters]`
            : value;
    }
    if (depth > 6 || value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.slice(0, 200).map((v) => boundForRecord(v, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        // Display object URLs die with the tab — never a durable value (house law). Keep the key only.
        if (typeof v === 'string' && v.startsWith('blob:')) { out[k] = '(display url, not stored)'; continue; }
        out[k] = boundForRecord(v, depth + 1);
    }
    return out;
}

/** Test helper: forget the session and the work counter. */
export function resetADRecorder(): void {
    session = null;
    turn = null;
    adWorkDepth = 0;
    systemActor = null;
}
