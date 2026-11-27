/* ═══════════════════════════════════════════════════════════════
   People (OBS-2) — PURE. Rows in → the People tab's tree:
   person → their projects (by NAME) → that project's conversations.
   ───────────────────────────────────────────────────────────────
   groupPeople(calls, events, ownerId, ctx)  → one PersonRow per user,
       newest seen first. The owner = his own name + " (you)" (or "You");
       anyone else = "Person 1234" (personLabel: 4 digits from a hash of
       the id — never the id, an e-mail or a name).
   A project's title comes from `projects.title` (ctx.projectNames, read
   by the route); not readable → NAME_NOT_SAVED, never the raw id.
   `key` fields are opaque hashes (person) / the project id (project) —
   identity for the client's clicks, never shown.
   Later (one-record plan step 5): a person's project also carries their
   steps on Write / Visualize / Muybridge — add them to PersonProject.
   SERVER ONLY (node:crypto via sha256Hex).
   ═══════════════════════════════════════════════════════════════ */

import { sha256Hex } from '@/lib/assistant-director/ad-full-record';
import { listConversations, personLabel, type CallRowIn, type ConversationLine, type EventRowIn } from './conversations';
import { NAME_NOT_SAVED, NO_PROJECT, type PersonProject, type PersonRow } from './people-shape';

export { personLabel, NAME_NOT_SAVED, NO_PROJECT };
export type { PersonProject, PersonRow };

export interface PeopleContext {
    /** project id → its saved title. */
    projectNames: ReadonlyMap<string, string>;
    /** user id → research on/off. A user missing here = unknown (null). */
    research: ReadonlyMap<string, boolean>;
    /** The owner's own name (auth metadata), or null. */
    ownerName: string | null;
    /** user id → the personal copy line (people-reads readPersonalCopies). Missing = no personal copy. */
    personalCopy?: ReadonlyMap<string, string>;
}

/** The opaque key a person row is clicked by (never the id). */
export function personKey(userId: string): string {
    return sha256Hex(`person-key:${userId}`).slice(0, 16);
}

const num = (v: unknown): number => {
    const n = typeof v === 'string' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};
const later = (a: string, b: string | null | undefined) => (b && b > a ? b : a);
const newestFirst = <T>(at: (x: T) => string) => (x: T, y: T) => (at(x) < at(y) ? 1 : at(x) > at(y) ? -1 : 0);

export function groupPeople(calls: CallRowIn[], events: EventRowIn[], ownerId: string, ctx: PeopleContext): PersonRow[] {
    // Who owns each session, and when it was last touched.
    const sessionUser = new Map<string, string>();
    const sessionLast = new Map<string, string>();
    for (const e of events) {
        if (!e.session_id) continue;
        if (!sessionUser.has(e.session_id)) sessionUser.set(e.session_id, e.user_id);
        sessionLast.set(e.session_id, later(sessionLast.get(e.session_id) ?? '', e.client_at));
    }
    for (const c of calls) {
        if (!c.session_id) continue;
        if (!sessionUser.has(c.session_id)) sessionUser.set(c.session_id, c.user_id);
        sessionLast.set(c.session_id, later(sessionLast.get(c.session_id) ?? '', c.created_at));
    }

    interface Acc { jobs: Set<string>; cost: number; last: string; projects: Map<string, { jobs: Set<string>; sessions: ConversationLine[]; last: string; cost: number }> }
    const people = new Map<string, Acc>();
    const person = (uid: string): Acc => {
        let p = people.get(uid);
        if (!p) { p = { jobs: new Set(), cost: 0, last: '', projects: new Map() }; people.set(uid, p); }
        return p;
    };
    // Person totals = every AD call of theirs in range (also calls outside a recorded session).
    for (const c of calls) {
        const p = person(c.user_id);
        if (c.job_id) p.jobs.add(c.job_id);
        p.cost += num(c.cost);
        p.last = later(p.last, c.created_at);
    }
    for (const e of events) person(e.user_id).last = later(person(e.user_id).last, e.client_at);

    const sessionJobs = new Map<string, Set<string>>();
    for (const c of calls) {
        if (!c.session_id || !c.job_id) continue;
        sessionJobs.set(c.session_id, (sessionJobs.get(c.session_id) ?? new Set()).add(c.job_id));
    }
    const { sessions } = listConversations(calls, events, ownerId);
    for (const s of sessions) {
        const uid = sessionUser.get(s.sessionId);
        if (!uid) continue;
        const key = s.projectId ?? '';
        const p = person(uid);
        let pr = p.projects.get(key);
        if (!pr) { pr = { jobs: new Set(), sessions: [], last: '', cost: 0 }; p.projects.set(key, pr); }
        pr.sessions.push(s);
        pr.cost += s.cost;
        pr.last = later(pr.last, sessionLast.get(s.sessionId) ?? s.startedAt);
        for (const j of sessionJobs.get(s.sessionId) ?? []) pr.jobs.add(j);
    }

    const rows: PersonRow[] = [...people.entries()].map(([uid, p]) => {
        const projects: PersonProject[] = [...p.projects.entries()].map(([key, pr]) => ({
            key,
            name: !key ? NO_PROJECT : (ctx.projectNames.get(key)?.trim() || NAME_NOT_SAVED),
            conversations: pr.sessions.length,
            jobs: pr.jobs.size,
            cost: pr.cost,
            lastSeen: pr.last,
            sessions: [...pr.sessions].sort(newestFirst((s) => s.startedAt)),
        })).sort(newestFirst((x) => x.lastSeen));
        const isYou = uid === ownerId;
        return {
            key: personKey(uid),
            label: isYou ? (ctx.ownerName ? `${ctx.ownerName} (you)` : 'You') : personLabel(uid),
            isYou,
            research: ctx.research.has(uid) ? ctx.research.get(uid)! : null,
            conversations: projects.reduce((a, x) => a + x.conversations, 0),
            jobs: p.jobs.size,
            cost: p.cost,
            lastSeen: p.last,
            projects,
            ...(ctx.personalCopy?.has(uid) ? { personalCopy: ctx.personalCopy.get(uid)! } : {}),
        };
    });
    return rows.sort(newestFirst((x) => x.lastSeen));
}
