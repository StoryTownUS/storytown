'use client';

/* ═══════════════════════════════════════════════════════════════
   ConversationsTab (AD-O1c; OBS-2 = the People tab) — fetching + state.
   Every byte comes from GET /api/observability/conversations, which checks
   the owner on the server first and groups the People tree there.
   PeopleView + ConversationsView render it (pure).
   A part's exact text is fetched only when it is opened (?parts=hash).
   Errors are shown as the server's real reason, never "try again".
   ═══════════════════════════════════════════════════════════════ */

import { useCallback, useEffect, useState } from 'react';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type { Conversation, ConversationLine, RecordedJob } from '@/lib/observability/conversations';
import type { ReportRange } from '@/lib/observability/ad-report';
import type { PersonRow } from '@/lib/observability/people-shape';
import { ConversationDetail, RecordedJobsList } from './ConversationsView';
import { Crumbs, PeopleList, PersonProjects, ProjectConversations, TimeZoneLine } from './PeopleView';
import { LoadingLine } from '@/components/ui/loading-line';

async function getJSON<T>(url: string): Promise<{ ok: true; body: T } | { ok: false; error: string }> {
    try {
        const res = await fetch(url, { headers: await getAuthHeaders(), cache: 'no-store' });
        const body = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
        if (!res.ok || !body?.ok) return { ok: false, error: body?.error ?? `The server answered ${res.status}.` };
        return { ok: true, body };
    } catch (e) {
        return { ok: false, error: `The conversations could not load: ${e instanceof Error ? e.message : String(e)}` };
    }
}

/** The list URL; `userId` (KEY-G2) adds `&user=` so the server lists only that person. */
export function conversationListUrl(range: ReportRange, userId?: string | null): string {
    return `/api/observability/conversations?range=${range}${userId ? `&user=${encodeURIComponent(userId)}` : ''}`;
}

/** The recorded sessions + jobs (+ OBS-2 People tree) for a range; `userId` (KEY-G2, Guests tab) = only that person's. */
export function useConversationList(range: ReportRange, userId?: string | null) {
    const [state, setState] = useState<{ loading: boolean; error: string | null; sessions: ConversationLine[]; jobs: RecordedJob[]; people: PersonRow[] | null; notes: string[] }>({
        loading: true, error: null, sessions: [], jobs: [], people: [], notes: [],
    });
    useEffect(() => {
        let live = true;
        setState((s) => ({ ...s, loading: true }));
        void getJSON<{ sessions: ConversationLine[]; jobs: RecordedJob[]; people?: PersonRow[]; notes?: string[] }>(conversationListUrl(range, userId)).then((r) => {
            if (!live) return;
            setState(r.ok
                ? { loading: false, error: null, sessions: r.body.sessions, jobs: r.body.jobs, people: Array.isArray(r.body.people) ? r.body.people : null, notes: r.body.notes ?? [] }
                : { loading: false, error: r.error, sessions: [], jobs: [], people: [], notes: [] });
        });
        return () => { live = false; };
    }, [range, userId]);
    return state;
}

/** The AD tab's "Jobs with a full record" (newest 20), each opening its conversation. */
export function RecordedJobsLinks({ range, onOpen }: { range: ReportRange; onOpen: (sessionId: string) => void }) {
    const list = useConversationList(range);
    if (list.error) return <p className="mb-6 text-[12px] text-[#f3a3a3]">Jobs with a full record: {list.error}</p>;
    return <RecordedJobsList jobs={list.jobs.slice(0, 20)} onOpen={onOpen} />;
}

/** OBS-2 · The People tab (tab id stays `conversations`): person → their projects → that project's
 *  conversations → one conversation (ConversationDetail). Which person / project is open lives HERE (by key,
 *  never by row position) so "←" from a conversation lands back on the project it was opened from.
 *  `userId` (KEY-G2): set by clicking a guest's name on the Guests tab → the server lists only that person,
 *  who opens straight away, with a plain "Showing Guest 2 · show everyone" line; `onClearPerson` clears it. */
export function ConversationsTab({ range, sessionId, onOpen, userId, personLabel, onClearPerson, anchor }: {
    range: ReportRange; sessionId: string | null; onOpen: (id: string | null) => void;
    userId?: string | null; personLabel?: string; onClearPerson?: () => void;
    /** OBS-3: the turn to scroll to once the conversation is shown (`turn-<seq>` / `call-<id>`). */
    anchor?: string | null;
}) {
    const list = useConversationList(range, userId);
    const [personKey, setPersonKey] = useState<string | null>(null);
    const [projectKey, setProjectKey] = useState<string | null>(null);
    const [conv, setConv] = useState<{ loading: boolean; error: string | null; data: Conversation | null; notes: string[] }>({ loading: false, error: null, data: null, notes: [] });
    const [texts, setTexts] = useState<Record<string, string>>({});
    const [open, setOpen] = useState<Set<string>>(new Set());
    const [partError, setPartError] = useState<string | null>(null);
    // obs-buttons: why one part's text could not be shown, by hash — said in place of the endless "Loading".
    const [partFailed, setPartFailed] = useState<Record<string, string>>({});

    // A new Guests-tab person (or "show everyone") starts from the top.
    useEffect(() => { setPersonKey(null); setProjectKey(null); }, [userId]);

    useEffect(() => {
        if (!sessionId) { setConv({ loading: false, error: null, data: null, notes: [] }); return; }
        let live = true;
        setConv({ loading: true, error: null, data: null, notes: [] });
        setOpen(new Set());
        void getJSON<{ conversation: Conversation; notes?: string[] }>(`/api/observability/conversations?session=${encodeURIComponent(sessionId)}`).then((r) => {
            if (!live) return;
            setConv(r.ok ? { loading: false, error: null, data: r.body.conversation, notes: r.body.notes ?? [] } : { loading: false, error: r.error, data: null, notes: [] });
        });
        return () => { live = false; };
    }, [sessionId]);

    // OBS-3: opened from "Where the AD struggles" → scroll that exact turn into view once it is on screen.
    const shown = conv.data?.sessionId ?? null;
    useEffect(() => {
        if (!anchor || !shown || shown !== sessionId) return;
        const el = document.getElementById(anchor);
        if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' });
    }, [anchor, shown, sessionId]);

    const onToggle = useCallback((key: string, hash: string) => {
        setOpen((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key); else next.add(key);
            return next;
        });
        // obs-buttons: only "Show" asks the server — "Hide" on a part that failed used to ask again.
        if (open.has(key) || texts[hash] !== undefined) return;
        setPartFailed((f) => { const n = { ...f }; delete n[hash]; return n; });
        void getJSON<{ parts: Record<string, string>; missing: string[] }>(`/api/observability/conversations?parts=${hash}`).then((r) => {
            if (!r.ok) { setPartError(r.error); setPartFailed((f) => ({ ...f, [hash]: r.error })); return; }
            if (r.body.missing?.length) {
                setPartError('That text is no longer stored (its author turned research off).');
                if (r.body.missing.includes(hash)) setPartFailed((f) => ({ ...f, [hash]: 'That text is no longer stored (its author turned research off).' }));
            } else setPartError(null);
            setTexts((t) => ({ ...t, ...r.body.parts }));
        });
    }, [texts, open]);

    // From the Guests tab the list holds just that person: open them straight away.
    const people = list.people ?? [];
    const openKey = personKey ?? (userId && people.length === 1 ? people[0].key : null);
    const person = openKey ? people.find((p) => p.key === openKey) ?? null : null;
    const project = person && projectKey !== null ? person.projects.find((p) => p.key === projectKey) ?? null : null;
    const toPeople = () => { setPersonKey(null); setProjectKey(null); if (userId) onClearPerson?.(); };
    const toPerson = () => setProjectKey(null);

    if (sessionId) {
        const back = project ? `← ${project.name}` : person ? `← ${person.label}` : '← People';
        if (conv.loading) return <p className="text-[13px] text-muted-foreground"><LoadingLine /></p>;
        if (conv.error) {
            return (
                <div className="text-[13px]">
                    <button type="button" className="mb-3 text-[12px] text-muted-foreground hover:text-foreground" onClick={() => onOpen(null)}>{back}</button>
                    <p className="text-[#f3a3a3]">{conv.error}</p>
                </div>
            );
        }
        if (!conv.data) return null;
        return (
            <>
                {conv.notes.map((n) => <p key={n} className="mb-2 text-[12px] text-[#f3a3a3]">{n}</p>)}
                {partError && <p className="mb-2 text-[12px] text-[#f3a3a3]">{partError}</p>}
                <ConversationDetail conversation={conv.data} x={{ texts, open, onToggle, failed: partFailed }} onBack={() => onOpen(null)} backLabel={back} here={anchor ?? null} />
            </>
        );
    }
    const showing = userId ? (
        <p data-testid="conv-person" className="mb-3 text-[13px]">
            Showing {personLabel || 'one person'} ·{' '}
            <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => onClearPerson?.()}>show everyone</button>
        </p>
    ) : null;
    if (list.loading) return <>{showing}<p className="text-[13px] text-muted-foreground"><LoadingLine /></p></>;
    if (list.error) return <>{showing}<p className="text-[13px] text-[#f3a3a3]">{list.error}</p></>;
    if (!list.people) return <>{showing}<p className="text-[13px] text-[#f3a3a3]">The server sent the conversations without the People list (it may be running an older version — reload the page).</p></>;
    const notes = list.notes.map((n) => <p key={n} data-testid="people-note" className="mb-2 text-[12px] text-[#f3a3a3]">{n}</p>);

    if (openKey && !person) {
        return (
            <>{showing}<TimeZoneLine />
                <Crumbs steps={[{ label: 'People', onClick: toPeople }]} />
                <p className="text-[13px] text-muted-foreground">This person has nothing recorded in this range.</p>
            </>
        );
    }
    if (person && projectKey !== null && !project) {
        return (
            <>{showing}<TimeZoneLine />
                <Crumbs steps={[{ label: 'People', onClick: toPeople }, { label: person.label, onClick: toPerson }]} />
                <p className="text-[13px] text-muted-foreground">This project has nothing recorded in this range.</p>
            </>
        );
    }
    if (person && project) {
        return (
            <>{showing}<TimeZoneLine />{notes}
                <Crumbs steps={[{ label: 'People', onClick: toPeople }, { label: person.label, onClick: toPerson }, { label: project.name }]} />
                <ProjectConversations project={project} onOpen={(id) => onOpen(id)} />
            </>
        );
    }
    if (person) {
        return (
            <>{showing}<TimeZoneLine />{notes}
                <Crumbs steps={[{ label: 'People', onClick: toPeople }, { label: person.label }]} />
                <PersonProjects person={person} onOpen={(k) => { setPersonKey(person.key); setProjectKey(k); }} />
            </>
        );
    }
    return <>{showing}<TimeZoneLine />{notes}<PeopleList people={people} onOpen={(k) => { setPersonKey(k); setProjectKey(null); }} /></>;
}
