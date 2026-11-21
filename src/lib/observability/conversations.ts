/* ═══════════════════════════════════════════════════════════════
   Conversations (AD-O1c) — PURE. Rows in → the Conversations tab's data.
   ───────────────────────────────────────────────────────────────
   listConversations(calls, events, ownerId)  → one line per recorded
       session: date, project, who ("You" / "Person 1234"),
       jobs, calls, cost. Newest first.
   conversationOf(sessionId, events, calls, ownerId)  → the chat in order
       (director, AD, tool steps, approvals, verdicts…) with each AD step's
       full record (what was sent: part refs + sizes; what came back).
   Anonymized: a contributor is a short hash of their id, never an e-mail
   or a name, and no user id leaves the route. The owner is "You".
   SERVER ONLY (node:crypto via sha256Hex).
   ═══════════════════════════════════════════════════════════════ */

import { sha256Hex, type ModelCallRow } from '@/lib/assistant-director/ad-full-record';

/** An `ad_model_calls` row as the route reads it. */
export interface CallRowIn {
    id: string;
    user_id: string;
    created_at: string;
    session_id: string | null;
    job_id: string | null;
    step_index: number | null;
    project_id: string | null;
    page: string | null;
    cost: number | string | null;
    sent?: ModelCallRow['sent'];
    came_back?: ModelCallRow['came_back'];
}

/** An `ad_session_events` row as the route reads it. */
export interface EventRowIn {
    id: string;
    user_id: string;
    session_id: string;
    project_id: string | null;
    seq: number;
    kind: string;
    payload: Record<string, unknown> | null;
    client_at: string;
}

export interface ConversationLine {
    sessionId: string;
    startedAt: string;
    projectId: string | null;
    who: string;
    jobs: number;
    calls: number;
    cost: number;
}

export interface RecordedJob {
    jobId: string;
    sessionId: string | null;
    at: string;
    calls: number;
    cost: number;
    who: string;
}

export interface ConversationCall {
    id: string;
    at: string;
    jobId: string | null;
    stepIndex: number | null;
    page: string | null;
    cost: number | null;
    sent: ModelCallRow['sent'] | null;
    cameBack: ModelCallRow['came_back'] | null;
}

export interface ConversationItem {
    seq: number;
    at: string;
    kind: string;
    payload: Record<string, unknown>;
    /** For an AD reply: the model call(s) behind it (same job id + step index). */
    calls: ConversationCall[];
}

export interface Conversation {
    sessionId: string;
    who: string;
    projectId: string | null;
    /** OBS-2: the project's saved title (the route fills it); null = it could not be read. */
    projectName?: string | null;
    startedAt: string | null;
    items: ConversationItem[];
    /** Calls in this session no AD reply event points to (e.g. the reply was empty, or the event never arrived). */
    unmatchedCalls: ConversationCall[];
    cost: number;
}

/** OBS-2: "Person 1234" — 4 digits from a hash of the id: stable, never the id, an e-mail or a name.
 *  The People tab (people.ts) and every conversation use this ONE name, so a person reads the same everywhere. */
export function personLabel(userId: string): string {
    return `Person ${1000 + (parseInt(sha256Hex(`person:${userId}`).slice(0, 8), 16) % 9000)}`;
}

/** "You" for the owner; anyone else `personLabel` (OBS-2; was "Contributor <6 hex>"). */
export function whoLabel(userId: string, ownerId: string): string {
    return userId === ownerId ? 'You' : personLabel(userId);
}

const num = (v: unknown): number => {
    const n = typeof v === 'string' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};
const earlier = (a: string | null, b: string | null): string | null => (!a ? b : !b ? a : a < b ? a : b);

/** One line per session that has a full record (calls and/or chat events). Newest first. */
export function listConversations(calls: CallRowIn[], events: EventRowIn[], ownerId: string): { sessions: ConversationLine[]; jobs: RecordedJob[] } {
    interface Acc { user: string; started: string | null; project: string | null; jobs: Set<string>; calls: number; cost: number }
    const by = new Map<string, Acc>();
    const acc = (sid: string, user: string): Acc => {
        let a = by.get(sid);
        if (!a) { a = { user, started: null, project: null, jobs: new Set(), calls: 0, cost: 0 }; by.set(sid, a); }
        return a;
    };
    for (const e of events) {
        if (!e.session_id) continue;
        const a = acc(e.session_id, e.user_id);
        a.started = earlier(a.started, e.client_at);
        if (!a.project && e.project_id) a.project = e.project_id;
    }
    const jobs = new Map<string, RecordedJob>();
    for (const c of calls) {
        if (c.session_id) {
            const a = acc(c.session_id, c.user_id);
            a.started = earlier(a.started, c.created_at);
            if (!a.project && c.project_id) a.project = c.project_id;
            if (c.job_id) a.jobs.add(c.job_id);
            a.calls += 1;
            a.cost += num(c.cost);
        }
        if (c.job_id) {
            const j = jobs.get(c.job_id) ?? { jobId: c.job_id, sessionId: c.session_id, at: c.created_at, calls: 0, cost: 0, who: whoLabel(c.user_id, ownerId) };
            j.calls += 1;
            j.cost += num(c.cost);
            if (c.created_at < j.at) j.at = c.created_at;
            if (!j.sessionId && c.session_id) j.sessionId = c.session_id;
            jobs.set(c.job_id, j);
        }
    }
    const sessions = [...by.entries()].map(([sessionId, a]) => ({
        sessionId,
        startedAt: a.started ?? '',
        projectId: a.project,
        who: whoLabel(a.user, ownerId),
        jobs: a.jobs.size,
        calls: a.calls,
        cost: a.cost,
    }));
    sessions.sort((x, y) => (x.startedAt < y.startedAt ? 1 : x.startedAt > y.startedAt ? -1 : 0));
    const jobList = [...jobs.values()].sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
    return { sessions, jobs: jobList };
}

function toCall(c: CallRowIn): ConversationCall {
    return {
        id: c.id,
        at: c.created_at,
        jobId: c.job_id,
        stepIndex: c.step_index,
        page: c.page,
        cost: c.cost == null ? null : num(c.cost),
        sent: c.sent ?? null,
        cameBack: c.came_back ?? null,
    };
}

/** One session, in order, each AD reply with the call(s) behind it (job id + step index). */
export function conversationOf(sessionId: string, events: EventRowIn[], calls: CallRowIn[], ownerId: string): Conversation | null {
    const evs = events.filter((e) => e.session_id === sessionId).sort((a, b) => a.seq - b.seq);
    const cs = calls.filter((c) => c.session_id === sessionId).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    if (evs.length === 0 && cs.length === 0) return null;
    const userId = evs[0]?.user_id ?? cs[0].user_id;
    const key = (job: unknown, step: unknown) => `${String(job)}#${String(step)}`;
    const byStep = new Map<string, CallRowIn[]>();
    for (const c of cs) {
        if (!c.job_id || c.step_index == null) continue;
        const k = key(c.job_id, c.step_index);
        byStep.set(k, [...(byStep.get(k) ?? []), c]);
    }
    const used = new Set<string>();
    const items: ConversationItem[] = evs.map((e) => {
        const payload = e.payload && typeof e.payload === 'object' ? e.payload : {};
        let linked: CallRowIn[] = [];
        if (e.kind === 'ad-reply' && typeof payload.jobId === 'string' && Number.isInteger(payload.stepIndex)) {
            linked = byStep.get(key(payload.jobId, payload.stepIndex)) ?? [];
            for (const c of linked) used.add(c.id);
        }
        return { seq: e.seq, at: e.client_at, kind: e.kind, payload, calls: linked.map(toCall) };
    });
    const unmatched = cs.filter((c) => !used.has(c.id)).map(toCall);
    let started: string | null = null;
    for (const e of evs) started = earlier(started, e.client_at);
    for (const c of cs) started = earlier(started, c.created_at);
    return {
        sessionId,
        who: whoLabel(userId, ownerId),
        projectId: evs.find((e) => e.project_id)?.project_id ?? cs.find((c) => c.project_id)?.project_id ?? null,
        startedAt: started,
        items,
        unmatchedCalls: unmatched,
        cost: cs.reduce((a, c) => a + num(c.cost), 0),
    };
}
