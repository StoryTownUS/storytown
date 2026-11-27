/* ═══════════════════════════════════════════════════════════════
   X-Ray job 4 — trace recorder (developer-only, server-side).

   start(name) subscribes to the EXISTING pipeline bus (src/lib/pipeline-bus.ts — no second event
   system); stop() unsubscribes and writes xray/traces/<timestamp>-<name>.json with every event seen
   in between, in order. Driven by the dev-only route src/app/dev/xray/trace/route.ts.

   Safety (house rules, xray/README.md §1):
   - Never stores a field whose NAME looks like a key, token, secret, password or credential.
   - Never stores text longer than 120 characters: long text becomes { summary (≤120 chars), length }.
   - Every kept string goes through redactString (src/lib/redact-keys.ts) to catch key-shaped values.
   State lives on globalThis so separate route module instances in `next dev` share one recording.
   ═══════════════════════════════════════════════════════════════ */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { subscribePipeline, type PipelineEvent } from '@/lib/pipeline-bus';
import { redactString } from '@/lib/redact-keys';

export const TEXT_LIMIT = 120;
const MAX_DEPTH = 4;
const MAX_ITEMS = 20;
const MAX_EVENTS = 5000;

/** Field names that may hold credentials. Matched case-insensitively anywhere in the name. */
export const SECRET_NAME = /key|token|secret|passw|credential|authoriz|cookie|bearer|jwt/i;

export type TraceText = string | { summary: string; length: number };

export interface TraceEvent {
    seq: number;
    /** ms since the recording started */
    t: number;
    at: string;
    type: PipelineEvent['type'];
    nodeId: string;
    nodeName: string;
    wireFrom?: string;
    wireTo?: string;
    shotIndex?: number;
    durationMs?: number;
    estimatedCost?: number;
    error?: TraceText;
    prompt?: TraceText;
    input?: unknown;
    output?: unknown;
    added?: unknown;
    dropped?: unknown;
}

export interface Trace {
    format: 'xray-trace/1';
    name: string;
    startedAt: string;
    endedAt: string;
    eventCount: number;
    /** true if more than MAX_EVENTS arrived; the rest were not kept */
    truncated: boolean;
    note: string;
    events: TraceEvent[];
}

interface RecorderState {
    name: string;
    startedAt: number;
    events: TraceEvent[];
    truncated: boolean;
    unsubscribe: () => void;
}

const g = globalThis as unknown as { __xrayTraceRecorder?: RecorderState | null };

/** Long text → { summary, length }; short text kept (after key redaction). */
export function summarizeText(s: string): TraceText {
    const clean = redactString(s);
    return clean.length <= TEXT_LIMIT ? clean : { summary: clean.slice(0, TEXT_LIMIT), length: s.length };
}

/** Deep copy that drops secret-named fields, shortens text and caps size. Never throws. */
export function sanitize(value: unknown, depth = 0): unknown {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return summarizeText(value);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'function' || typeof value === 'symbol') return undefined;
    if (depth >= MAX_DEPTH) return Array.isArray(value) ? `[array of ${value.length}]` : '[object]';
    if (Array.isArray(value)) {
        const out = value.slice(0, MAX_ITEMS).map((v) => sanitize(v, depth + 1));
        if (value.length > MAX_ITEMS) out.push(`[+${value.length - MAX_ITEMS} more]`);
        return out;
    }
    if (typeof value === 'object') {
        const out: Record<string, unknown> = {};
        let n = 0;
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            if (SECRET_NAME.test(k)) continue;
            if (n++ >= MAX_ITEMS) { out['…'] = `+${Object.keys(value as object).length - MAX_ITEMS} more fields`; break; }
            const s = sanitize(v, depth + 1);
            if (s !== undefined) out[k] = s;
        }
        return out;
    }
    return undefined;
}

function toTraceEvent(e: PipelineEvent, seq: number, startedAt: number): TraceEvent {
    const ev: TraceEvent = {
        seq,
        t: e.timestamp - startedAt,
        at: new Date(e.timestamp).toISOString(),
        type: e.type,
        nodeId: redactString(e.nodeId),
        nodeName: redactString(e.nodeName),
    };
    if (e.wireFrom) ev.wireFrom = e.wireFrom;
    if (e.wireTo) ev.wireTo = e.wireTo;
    if (typeof e.shotIndex === 'number') ev.shotIndex = e.shotIndex;
    if (typeof e.durationMs === 'number') ev.durationMs = e.durationMs;
    if (typeof e.estimatedCost === 'number') ev.estimatedCost = e.estimatedCost;
    if (e.error) ev.error = summarizeText(e.error);
    if (e.promptSnapshot) ev.prompt = summarizeText(e.promptSnapshot);
    if (e.input) ev.input = sanitize(e.input);
    if (e.output) ev.output = sanitize(e.output);
    if (e.added) ev.added = sanitize(e.added);
    if (e.dropped) ev.dropped = sanitize(e.dropped);
    return ev;
}

export function isRecording(): { name: string; startedAt: string; events: number } | null {
    const s = g.__xrayTraceRecorder;
    return s ? { name: s.name, startedAt: new Date(s.startedAt).toISOString(), events: s.events.length } : null;
}

/** Trace names become file names: letters, digits, dot, dash, underscore only. */
export function safeName(name: string): string {
    const n = String(name || '').trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    if (!n) throw new Error('A trace needs a name (letters, digits, - or _).');
    return n;
}

export function startTrace(name: string): { name: string; startedAt: string } {
    if (g.__xrayTraceRecorder) throw new Error(`Already recording "${g.__xrayTraceRecorder.name}". Stop it first.`);
    const state: RecorderState = { name: safeName(name), startedAt: Date.now(), events: [], truncated: false, unsubscribe: () => {} };
    state.unsubscribe = subscribePipeline((e) => {
        if (state.events.length >= MAX_EVENTS) { state.truncated = true; return; }
        state.events.push(toTraceEvent(e, state.events.length + 1, state.startedAt));
    });
    g.__xrayTraceRecorder = state;
    return { name: state.name, startedAt: new Date(state.startedAt).toISOString() };
}

/** Stops recording and writes the trace file. Returns the trace and the file path (relative to the repo). */
export async function stopTrace(opts: { dir?: string } = {}): Promise<{ trace: Trace; file: string }> {
    const s = g.__xrayTraceRecorder;
    if (!s) throw new Error('Not recording. Start a trace first.');
    s.unsubscribe();
    g.__xrayTraceRecorder = null;
    const endedAt = Date.now();
    const trace: Trace = {
        format: 'xray-trace/1',
        name: s.name,
        startedAt: new Date(s.startedAt).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        eventCount: s.events.length,
        truncated: s.truncated,
        note: `Pipeline-bus events between start and stop, in order. Text over ${TEXT_LIMIT} characters is kept only as a summary plus its length; fields named like keys, tokens or secrets are never stored.`,
        events: s.events,
    };
    const stamp = new Date(s.startedAt).toISOString().replace(/[:]/g, '').replace(/\..*/, '').replace('T', '-');
    const dir = opts.dir ?? join(process.cwd(), 'xray', 'traces');
    await mkdir(dir, { recursive: true });
    const fileName = `${stamp}-${s.name}.json`;
    await writeFile(join(dir, fileName), JSON.stringify(trace, null, 1) + '\n');
    return { trace, file: opts.dir ? join(dir, fileName) : `xray/traces/${fileName}` };
}

/** Drop a recording without writing anything (e.g. a test or a dev reload). */
export function abortTrace(): void {
    g.__xrayTraceRecorder?.unsubscribe();
    g.__xrayTraceRecorder = null;
}
