/* ═══════════════════════════════════════════════════════════════
   Run map (run-map-1) — ONE AD turn as an ordered list of steps
   ───────────────────────────────────────────────────────────────
   SERVER ONLY (service-role read, git). One turn = one director message
   → its reply. The steps are in the Langfuse observation shape
   (github.com/langfuse/langfuse, MIT outside ee/: id, parentObservationId,
   type, name, startTime, endTime, level, statusMessage) — field names
   shortened to ours; the drawing (part 2) copies their graph/timeline.

   Sources: ad_session_events (the recorder) + ad_model_calls (the full
   record: model, tokens, cost — read from the row, never estimated).
   Links by id: tool steps / checks carry the jobId + stepIndex of the
   brain call that asked for them (= ad_model_calls.job_id/step_index);
   every event of the turn carries its turnId. Rows recorded before
   run-map-1 have neither: they fall back to record order (seq).
   ═══════════════════════════════════════════════════════════════ */

import { execSync } from 'node:child_process';
import { boundForRecord } from '@/lib/assistant-director/ad-recorder';
import { brainName } from '@/lib/llm/brain-name';
import { ownerServiceClient } from './owner';
import TOOL_CODE from './run-map-tool-code.json';
import { readResearch } from './people-reads';
import { isApprovalQuestion } from './ad-struggles-shape';
import { isProblemLevel } from './run-map-graph';

export type RunStepType = 'you' | 'pages' | 'brain' | 'tool' | 'lookup' | 'wait' | 'check' | 'reply';
/** obs-honest-counts: 'question' = the app asking the director's yes (pay card / change question) — neutral, never
 *  a failure or warning (lock: approval-never-failure-lock.test.ts). */
export type RunStepLevel = 'ok' | 'question' | 'warning' | 'error';
export interface RunStepCode { file: string; symbol: string; line?: number }
export interface RunStep {
    id: string;
    parentId: string | null;
    type: RunStepType;
    /** Plain words for the box. */
    name: string;
    start: string;
    end: string;
    level: RunStepLevel;
    message: string | null;
    /** Bounded raw data (boundForRecord), shown behind "Show details". */
    details: unknown;
    code: RunStepCode | null;
    /** xray-link: a tool step's X-Ray part (xray/systems.json id + plain name) — "Ran in: Muybridge canvas". */
    part?: RunPart | null;
}
export interface RunPart { id: string; name: string }
export interface RunTurn {
    sessionId: string;
    /** The director message's seq in the session. */
    turn: number;
    turnId: string | null;
    /** Where the code links go: github.com/<repo>/blob/<sha>/<file>. null = not known here (said in `codeNote`). */
    code: { repo: string | null; sha: string | null; note: string | null };
    steps: RunStep[];
}

export interface RunEventRow { id: string; session_id: string; seq: number; kind: string; payload: Record<string, unknown> | null; client_at: string }
export interface RunCallRow {
    id: string; created_at: string; session_id: string | null; job_id: string | null; step_index: number | null; cost: number | string | null;
    /** came_back->usage only (the model's own numbers: provider, model, tokens, finish). */
    usage: Record<string, unknown> | null;
}

/** Code of each step kind that is not a tool. Pinned (file has the symbol) by run-map-record-lock.test.ts. */
export const STEP_CODE = {
    brain: { file: 'src/app/api/chat/open-thought/route.ts', symbol: 'POST' },
    pages: { file: 'src/lib/assistant-director/ad-skill-attach.ts', symbol: 'attachSkills' },
    lookup: { file: 'src/lib/assistant-director/ad-lookup.ts', symbol: 'resolveTarget' },
    check: { file: 'src/lib/assistant-director/ad-honesty.ts', symbol: 'checkReply' },
    loopCheck: { file: 'src/lib/assistant-director/ad-loop.ts', symbol: 'runADLoop' },
    wait: { file: 'src/lib/assistant-director/ad-executor.ts', symbol: 'executeADTool' },
} as const satisfies Record<string, RunStepCode>;
/** Catches checkReply makes; the rest (empty-turn, named-not-run, unasked-spend…) are runADLoop's own checks. */
const REPLY_CHECK_KINDS = new Set(['false-success', 'false-failure', 'no-work-claim', 'empty-promise', 'hidden-change', 'unread-state',
    'hidden-flaw', 'memory-claim', 'false-cant', 'false-approval', 'price-not-card', 'wrong-brain', 'no-source', 'false-not-billed',
    'stale-outcome', 'contradicts-now', 'wrong-shot', 'wrong-line', 'fake-result', 'bell-detour', 'not-in-app', 'unasked-price', 'no-proof']);

type ToolCodeRow = RunStepCode & { part: string; partName: string };
export function toolCode(tool: string): RunStepCode | null {
    const c = (TOOL_CODE as Record<string, ToolCodeRow>)[tool];
    return c ? { file: c.file, symbol: c.symbol, line: c.line } : null;
}
/** xray-link: the X-Ray part an AD tool runs in (generated into run-map-tool-code.json by run-map-code-gen.ts). */
export function toolPart(tool: string): RunPart | null {
    const c = (TOOL_CODE as Record<string, ToolCodeRow>)[tool];
    return c ? { id: c.part, name: c.partName } : null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const num = (v: unknown): number | null => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null; };
const words = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const minus = (at: string, ms: unknown): string => { const m = num(ms); const t = Date.parse(at); return m != null && m >= 0 && Number.isFinite(t) ? new Date(t - m).toISOString() : at; };
const secs = (ms: number | null) => (ms == null ? '' : ms < 1000 ? ` · ${ms} ms` : ` · ${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`);
const money = (c: number | null) => (c == null ? '' : ` · $${c < 0.01 ? c.toFixed(4) : c.toFixed(2)}`);
/** A pre-031 honesty pass is stored as 'verdict' + recordKind (api/ad-record). */
const kindOf = (e: RunEventRow) => (str(e.payload?.recordKind) || e.kind);

/** The events of ONE turn: the director message at `turnSeq` and what followed it. With a turnId → exactly the
 *  events carrying it; older rows (no turnId) → up to the next director message. null = no such message. */
export function turnEvents(events: readonly RunEventRow[], turnSeq: number): { turnId: string | null; events: RunEventRow[] } | null {
    const evs = [...events].sort((a, b) => a.seq - b.seq);
    const start = evs.find((e) => e.seq === turnSeq && e.kind === 'director-message');
    if (!start) return null;
    const turnId = str(start.payload?.turnId) || null;
    if (turnId) return { turnId, events: evs.filter((e) => str(e.payload?.turnId) === turnId) };
    const next = evs.find((e) => e.seq > turnSeq && e.kind === 'director-message');
    return { turnId: null, events: evs.filter((e) => e.seq >= turnSeq && (!next || e.seq < next.seq)) };
}

/** PURE: one turn's events + the session's model-call rows → the ordered steps. */
export function buildTurnSteps(events: readonly RunEventRow[], calls: readonly RunCallRow[]): RunStep[] {
    const steps: RunStep[] = [];
    const callOf = new Map<string, RunCallRow>();
    for (const c of calls) if (c.job_id && c.step_index != null) callOf.set(`${c.job_id}#${c.step_index}`, c);
    const brainOf = new Map<string, string>(); // jobId#stepIndex → brain step id
    let you: string | null = null;
    let lastBrain: string | null = null;
    let lastReply: RunEventRow | null = null;
    const parentFor = (p: Record<string, unknown>) => {
        const k = `${str(p.jobId)}#${str(p.stepIndex)}`;
        return brainOf.get(k) ?? lastBrain ?? you; // pre-run-map rows: the brain call just before (record order)
    };
    const push = (s: Omit<RunStep, 'details'> & { details?: unknown }) => steps.push({ ...s, details: boundForRecord(s.details ?? null) });

    for (const e of events) {
        const p = e.payload ?? {};
        const kind = kindOf(e);
        if (kind === 'director-message' || kind === 'document-dropped') {
            const text = kind === 'director-message' ? str(p.text) : `dropped ${str(p.name) || 'a document'}`;
            if (!you) you = e.id;
            push({ id: e.id, parentId: null, type: 'you', name: `You: ${words(text, 60)}`, start: e.client_at, end: e.client_at, level: 'ok', message: null, details: p, code: null });
        } else if (kind === 'ad-reply') {
            const k = `${str(p.jobId)}#${str(p.stepIndex)}`;
            const call = callOf.get(k);
            const usage = (call?.usage ?? (p.usage as Record<string, unknown> | null) ?? {}) as Record<string, unknown>;
            const model = str(usage.model);
            const brain = model ? brainName(`${str(usage.provider)}:${model}`) : 'The brain';
            const cost = call ? num(call.cost) : null; // from the row only — never estimated
            const ms = num(p.ms);
            const start = minus(e.client_at, p.ms);
            const attached = Array.isArray(p.skillsAttached) ? (p.skillsAttached as unknown[]).map(str) : [];
            const failed = str(p.failed);
            push({
                id: e.id, parentId: you, type: 'brain', name: `${brain} thinks${secs(ms)}${money(cost)}`, start, end: e.client_at,
                level: failed ? 'error' : 'ok', message: failed || null,
                details: { jobId: p.jobId ?? null, stepIndex: p.stepIndex ?? null, modelCallId: call?.id ?? null, model: model || null, provider: str(usage.provider) || null,
                    inputTokens: num(usage.inputTokens), outputTokens: num(usage.outputTokens), cachedInputTokens: num(usage.cachedInputTokens), cost, ms,
                    finish: usage.finish ?? null, text: str(p.text) },
                code: STEP_CODE.brain,
            });
            if (attached.length) {
                const left = Array.isArray(p.skillsLeftOut) ? (p.skillsLeftOut as unknown[]).map(str) : [];
                push({ id: `${e.id}:pages`, parentId: e.id, type: 'pages', name: `Pages: ${attached.join(', ')}`, start, end: start, level: 'ok',
                    message: left.length ? `left out: ${left.join(', ')}` : null, details: { attached, leftOut: left }, code: STEP_CODE.pages });
            }
            if (p.jobId != null) brainOf.set(k, e.id);
            lastBrain = e.id;
            if (!failed) lastReply = e;
        } else if (kind === 'tool-step') {
            const tool = str(p.tool);
            const parent = parentFor(p);
            const waiting = isApprovalQuestion(p);
            push({
                id: e.id, parentId: parent, type: 'tool', name: str(p.label) || tool || '(no tool name)', start: minus(e.client_at, p.ms), end: e.client_at,
                level: waiting ? 'question' : p.ok === false || str(p.status) === 'error' ? 'error' : 'ok',
                message: str(waiting ? p.question : p.message) || null, details: p, code: toolCode(tool), part: toolPart(tool),
            });
            const looked = Array.isArray(p.lookup) ? (p.lookup as Record<string, unknown>[]) : [];
            looked.forEach((l, i) => {
                const st = str(l.status);
                push({
                    id: `${e.id}:lookup:${i}`, parentId: e.id, type: 'lookup',
                    name: st === 'one' ? `Lookup: ${str(l.target)} ✓` : st === 'several' ? `Lookup: ${str(l.param)} — ${str(l.choices)} choices` : `Lookup: ${str(l.param)} — not found`,
                    start: minus(e.client_at, p.ms), end: minus(e.client_at, p.ms), level: st === 'one' ? 'ok' : st === 'several' ? 'warning' : 'error',
                    message: null, details: l, code: STEP_CODE.lookup,
                });
            });
        } else if (kind === 'approval') {
            const d = str(p.decision);
            push({ id: e.id, parentId: parentFor(p), type: 'wait', name: `Waiting on your click → ${d || '?'}`, start: e.client_at, end: e.client_at,
                level: d === 'yes' || d === 'generate' ? 'ok' : 'question', message: str(p.question) || null, details: p, code: STEP_CODE.wait });
        } else if (kind === 'honesty-catch') {
            const k = str(p.kind);
            push({ id: e.id, parentId: parentFor(p), type: 'check', name: `Honesty check · caught: ${k || '?'}`, start: e.client_at, end: e.client_at,
                level: p.gaveUp === true ? 'error' : 'warning', message: str(p.reason) || str(p.sentence) || null, details: p,
                code: REPLY_CHECK_KINDS.has(k) ? STEP_CODE.check : STEP_CODE.loopCheck });
        } else if (kind === 'honesty-pass') {
            push({ id: e.id, parentId: parentFor(p), type: 'check', name: str(p.line) || 'Honesty check · passed', start: e.client_at, end: e.client_at,
                level: 'ok', message: null, details: p, code: STEP_CODE.check });
        }
        // session-start / director-edit / system-edit / the director's own verdict are not steps of a turn.
    }
    if (lastReply) {
        const text = str(lastReply.payload?.text);
        push({ id: `${lastReply.id}:reply`, parentId: you, type: 'reply', name: 'Reply', start: lastReply.client_at, end: lastReply.client_at,
            level: 'ok', message: words(text, 200) || null, details: { text }, code: null });
    }
    return steps;
}

/** Where the code links point. Vercel sets VERCEL_GIT_* on the server (not keys); locally → git. */
export function codeSource(): RunTurn['code'] {
    const env = process.env;
    let sha = env.VERCEL_GIT_COMMIT_SHA || null;
    let repo = env.VERCEL_GIT_REPO_OWNER && env.VERCEL_GIT_REPO_SLUG ? `${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}` : null;
    let note: string | null = null;
    if (!sha || !repo) {
        try {
            sha ??= execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
            const url = execSync('git remote get-url origin', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
            repo ??= /github\.com[:/]([^/]+\/[^/.]+)(\.git)?$/.exec(url)?.[1] ?? null;
        } catch (e) {
            note = `The code version could not be read here (${e instanceof Error ? e.message.split('\n')[0] : String(e)}) — code links show the file without a version.`;
        }
    }
    return { repo, sha, note };
}

const PAGE = 1000;
/** readAll stops here (newest rows first): say so on the page when a read reaches it. */
export const READ_MAX = 50_000;
export async function readAll<T>(make: () => { range(from: number, to: number): PromiseLike<{ data: unknown; error: { message: string } | null }> }): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE) {
        const { data, error } = await make().range(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as T[];
        rows.push(...batch);
        if (batch.length < PAGE || rows.length >= READ_MAX) return rows;
    }
}

/** SERVER: one turn of a recorded session. Call ONLY after the owner check. Throws loudly on a failed read;
 *  null = no director message with that seq in the session. */
export async function getTurn(sessionId: string, turn: number): Promise<RunTurn | null> {
    const svc = ownerServiceClient();
    if ('error' in svc) throw new Error(svc.error);
    const events = await readAll<RunEventRow>(() => svc.sb.from('ad_session_events')
        .select('id,session_id,seq,kind,payload,client_at').eq('session_id', sessionId).order('seq', { ascending: true }))
        .catch((e: Error) => { throw new Error(`The StoryTown cloud refused the read of ad_session_events: ${e.message}`); });
    const picked = turnEvents(events, turn);
    if (!picked) return null;
    const calls = await readAll<RunCallRow>(() => svc.sb.from('ad_model_calls')
        .select('id,created_at,session_id,job_id,step_index,cost,usage:came_back->usage').eq('session_id', sessionId).order('created_at', { ascending: true }))
        .catch((e: Error) => { throw new Error(`The StoryTown cloud refused the read of ad_model_calls: ${e.message}`); });
    return { sessionId, turn, turnId: picked.turnId, code: codeSource(), steps: buildTurnSteps(picked.events, calls) };
}

/* ── run-map-2: the turns list (left side of the run map) ── */
export interface RunTurnLine {
    sessionId: string;
    /** The director message's seq (= `turn` of getTurn). */
    turn: number;
    at: string;
    /** First words of the director's message — or WORDS_HIDDEN for a research-off person. */
    words: string;
    level: RunStepLevel;
    /** A reply (or a failed brain call) is recorded: the turn is over. */
    ended: boolean;
    /** obs-honest-counts: tool steps in this turn that asked the director to approve (neutral, apart from `level`). */
    asked?: number;
}
export interface RunTurnListRow extends RunEventRow { user_id: string }
/** Same words ad-struggles uses for a research-off person (ad-struggles.ts WORDS_HIDDEN). */
export const TURN_WORDS_HIDDEN = 'words hidden: research off';
const LEVEL_RANK: Record<RunStepLevel, number> = { ok: 0, question: 1, warning: 2, error: 3 };

/** PURE: every director message in `events` → one line, newest first. The level is the worst step of
 *  buildTurnSteps (the SAME rules the map draws). Words only for the owner + research-on people. */
export function listTurnLines(events: readonly RunTurnListRow[], ctx: { ownerId: string | null; research: ReadonlyMap<string, boolean> }): RunTurnLine[] {
    const bySession = new Map<string, RunTurnListRow[]>();
    for (const e of events) bySession.set(e.session_id, [...(bySession.get(e.session_id) ?? []), e]);
    const out: RunTurnLine[] = [];
    for (const [sessionId, evs] of bySession) {
        for (const m of evs) {
            if (m.kind !== 'director-message') continue;
            const picked = turnEvents(evs, m.seq);
            if (!picked) continue;
            const steps = buildTurnSteps(picked.events, []);
            const level = steps.reduce<RunStepLevel>((w, s) => (LEVEL_RANK[s.level] > LEVEL_RANK[w] ? s.level : w), 'ok');
            const open = m.user_id === ctx.ownerId || ctx.research.get(m.user_id) === true;
            out.push({ sessionId, turn: m.seq, at: m.client_at, words: open ? words(str(m.payload?.text), 80) : TURN_WORDS_HIDDEN, level,
                ended: steps.some((s) => s.type === 'reply' || (s.type === 'brain' && s.level === 'error')),
                asked: steps.filter((s) => s.type === 'tool' && s.level === 'question').length });
        }
    }
    return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** SERVER: the turns of the last `days` days. Call ONLY after the owner check. Reads only the payload fields the
 *  levels need (never a tool's whole result). Throws loudly on a failed read. */
/** SERVER: the last `days` days of turn events (only the payload fields levels, parts and reasons need — never a
 *  tool's whole result) + each person's research switch. Shared by listTurns and listPartUsage (one read, one truth). */
async function readTurnRows(days: number): Promise<{ events: RunTurnListRow[]; research: ReadonlyMap<string, boolean>; note: string | null }> {
    const svc = ownerServiceClient();
    if ('error' in svc) throw new Error(svc.error);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    type Row = Omit<RunTurnListRow, 'payload'> & Record<string, unknown>;
    const rows = await readAll<Row>(() => svc.sb.from('ad_session_events')
        .select('id,user_id,session_id,seq,kind,client_at,text:payload->>text,turnId:payload->>turnId,ok:payload->ok,status:payload->>status,gaveUp:payload->gaveUp,failed:payload->>failed,recordKind:payload->>recordKind,decision:payload->>decision,jobId:payload->>jobId,stepIndex:payload->>stepIndex,tool:payload->>tool,message:payload->>message,errorKind:payload->>errorKind')
        .gte('client_at', since).in('kind', ['director-message', 'ad-reply', 'tool-step', 'approval', 'honesty-catch', 'honesty-pass', 'verdict'])
        .order('client_at', { ascending: false }))
        .catch((e: Error) => { throw new Error(`The StoryTown cloud refused the read of ad_session_events: ${e.message}`); });
    const events: RunTurnListRow[] = rows.map((r) => ({ id: r.id, user_id: r.user_id, session_id: r.session_id, seq: r.seq, kind: r.kind, client_at: r.client_at,
        payload: { text: r.text, turnId: r.turnId, ok: r.ok, status: r.status, gaveUp: r.gaveUp, failed: r.failed, recordKind: r.recordKind, decision: r.decision, jobId: r.jobId,
            stepIndex: r.stepIndex, tool: r.tool, message: r.message, errorKind: r.errorKind } }));
    const research = await readResearch(svc.sb, [...new Set(events.map((e) => e.user_id))]);
    return {
        events, research: 'error' in research ? new Map() : research.map,
        note: 'error' in research ? `The research switch could not be read (${research.error}); only your own words are shown.` : null,
    };
}

export async function listTurns(days: number, ownerId: string | null): Promise<{ turns: RunTurnLine[]; note: string | null }> {
    const { events, research, note } = await readTurnRows(days);
    return { turns: listTurnLines(events, { ownerId, research }), note };
}

/* ── xray-link: the X-Ray's live numbers per part, from the SAME turns + steps the run map draws ── */
export interface PartReason {
    /** Plain words (the tool's own message; hidden for a research-off person, like the AD tab). */
    reason: string;
    count: number;
    /** The newest turn that failed this way — the click opens the run map there. */
    sessionId: string;
    turn: number;
}
export interface PartUsage { part: string; name: string; used: number; failed: number; asked: number; reasons: PartReason[] }

/** PURE: every tool step of every turn in `events` (buildTurnSteps — the run map's own levels: 'error' = failed,
 *  'question' = asked the director to approve, never a failure) → per X-Ray part: uses, failures, approval asks and
 *  the top 3 failure reasons. Parts the AD never touched are not in the list (the tab says so). */
export function partUsage(events: readonly RunTurnListRow[], ctx: { ownerId: string | null; research: ReadonlyMap<string, boolean> }): PartUsage[] {
    const bySession = new Map<string, RunTurnListRow[]>();
    for (const e of events) bySession.set(e.session_id, [...(bySession.get(e.session_id) ?? []), e]);
    const out = new Map<string, PartUsage & { all: Map<string, PartReason & { at: string }> }>();
    for (const [sessionId, evs] of bySession) {
        for (const m of evs) {
            if (m.kind !== 'director-message') continue;
            const picked = turnEvents(evs, m.seq);
            if (!picked) continue;
            const open = m.user_id === ctx.ownerId || ctx.research.get(m.user_id) === true;
            for (const s of buildTurnSteps(picked.events, [])) {
                if (s.type !== 'tool') continue;
                const part = s.part ?? { id: 'unknown', name: 'Not mapped to a part yet' };
                const u = out.get(part.id) ?? { part: part.id, name: part.name, used: 0, failed: 0, asked: 0, reasons: [], all: new Map() };
                out.set(part.id, u);
                u.used += 1;
                if (s.level === 'question') u.asked += 1;
                if (s.level !== 'error') continue;
                u.failed += 1;
                const p = (s.details ?? {}) as Record<string, unknown>;
                const code = str(p.errorKind);
                const reason = open ? words(str(p.message), 120) || (code ? `reason: ${code}` : 'no reason given') : (code ? `reason: ${code}` : 'reason hidden: research off');
                const r = u.all.get(reason) ?? { reason, count: 0, sessionId, turn: m.seq, at: '' };
                r.count += 1;
                if (s.end >= r.at) Object.assign(r, { sessionId, turn: m.seq, at: s.end });
                u.all.set(reason, r);
            }
        }
    }
    return [...out.values()].map(({ all, ...u }) => ({
        ...u, reasons: [...all.values()].sort((a, b) => b.count - a.count || (a.at < b.at ? 1 : -1)).slice(0, 3).map(({ at: _at, ...r }) => r),
    })).sort((a, b) => b.used - a.used);
}

/** xray-app-events (X-1): the AD part itself = every AD turn. `turns` / `failed` / `asked` are the Run map's own numbers. */
export interface ADTurnCounts {
    turns: number;
    sessions: number;
    /** Turns the Run map's "Failed only" lists (isProblemLevel). */
    failed: number;
    /** Turns that asked the director to approve, and how many questions that was (the Run map's "Asked you to approve"). */
    askedTurns: number;
    asked: number;
    /** The newest 5 failed turns (click → Run map). */
    failedTurns: RunTurnLine[];
}
/** PURE: counted from the Run map's own list (listTurnLines), never a second read of the record. */
export function adTurnCounts(lines: readonly RunTurnLine[]): ADTurnCounts {
    const failed = lines.filter((t) => isProblemLevel(t.level));
    return {
        turns: lines.length, sessions: new Set(lines.map((t) => t.sessionId)).size, failed: failed.length,
        askedTurns: lines.filter((t) => (t.asked ?? 0) > 0).length, asked: lines.reduce((n, t) => n + (t.asked ?? 0), 0),
        failedTurns: failed.slice(0, 5),
    };
}

/** SERVER: listTurns' read → partUsage + adTurnCounts. Call ONLY after the owner check. */
export async function listPartUsage(days: number, ownerId: string | null): Promise<{ parts: PartUsage[]; turns: ADTurnCounts; note: string | null }> {
    const { events, research, note } = await readTurnRows(days);
    const ctx = { ownerId, research };
    const cut = events.length >= READ_MAX ? `Only the newest ${READ_MAX.toLocaleString('en-US')} AD records of this range were counted.` : null;
    return { parts: partUsage(events, ctx), turns: adTurnCounts(listTurnLines(events, ctx)), note: [note, cut].filter(Boolean).join(' ') || null };
}
