/* ═══════════════════════════════════════════════════════════════
   GET /api/observability/conversations  (AD-O1c) — owner only
   ───────────────────────────────────────────────────────────────
     ?range=24h|7d|30d          → { sessions, jobs }  the recorded sessions
                                   (date, project, "You" / "Person 1234",
                                   jobs, calls, cost) + recorded jobs (the AD
                                   tab links a job to its session).
       &user=<uuid>             → (KEY-G2) only that person's sessions + jobs
                                   (the Guests tab: click a guest's name).
                                   The id comes IN from the owner's page; it
                                   still never goes OUT.
                                (OBS-2) + { people, notes }: the People tab's
                                   tree, grouped HERE — person ("the owner
                                   (you)" / "Person 1234", research on/off) →
                                   projects by NAME (projects.title) →
                                   conversations, newest first (people.ts).
                                   A failed name/research read → `notes`.
     ?session=<uuid>            → { conversation }    the chat in order, each
                                   AD reply with what was sent / came back
                                   (part hashes + sizes).
     ?parts=<hash>,<hash>…      → { parts: {hash: text} }  the exact texts
                                   (at most 40 per ask; the view expands one).
   1. Owner check FIRST (server, verified token, owner.ts). Anyone else /
      signed out → the plain 404, and nothing is read.
   2. Then the service-role client reads ad_model_calls / ad_session_events /
      ad_prompt_parts (migration 018 + 005). No user id or e-mail leaves:
      people are "You" (the People row: the owner's own name) or "Person 1234".
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { notFoundResponse, ownerRequestUserId, ownerServiceClient } from '@/lib/observability/owner';
import { isReportRange, REPORT_RANGES, DAY_MS } from '@/lib/observability/ad-report';
import { conversationOf, listConversations, type CallRowIn, type EventRowIn } from '@/lib/observability/conversations';
import { UUID_RE } from '@/lib/assistant-director/ad-metrics';
import { groupPeople } from '@/lib/observability/people';
import { readOwnerName, readPersonalCopies, readProjectNames, readResearch } from '@/lib/observability/people-reads';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 1000;
const MAX_ROWS = 50_000;
const MAX_PARTS = 40;
const HASH_RE = /^[0-9a-f]{64}$/;
const LIST_CALL_COLS = 'id,user_id,created_at,session_id,job_id,step_index,project_id,page,cost';
const LIST_EVENT_COLS = 'id,user_id,session_id,project_id,seq,kind,client_at';

function answer(status: number, body: Record<string, unknown>) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function cloudError(table: string, message: string) {
    console.error(`[observability] reading ${table} failed: ${message}`);
    const missing = /(ad_model_calls|ad_prompt_parts|ad_session_events)/.test(message) && /(does not exist|schema cache|Could not find)/i.test(message);
    return answer(502, {
        ok: false,
        error: missing
            ? `The AD conversation tables are not set up in the StoryTown cloud yet (run supabase/migrations/${table === 'ad_session_events' ? '005_ad_session_events.sql' : '018_ad_full_record.sql'}).`
            : `The StoryTown cloud refused the read of ${table}: ${message}`,
    });
}

/** Read every page of a query (newest first), capped. */
async function readAll<T>(make: () => { range(from: number, to: number): PromiseLike<{ data: unknown; error: { message: string } | null }> }): Promise<{ rows: T[] } | { error: string }> {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await make().range(from, from + PAGE_SIZE - 1);
        if (error) return { error: error.message };
        const batch = (data ?? []) as T[];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE || rows.length >= MAX_ROWS) break;
    }
    return { rows };
}

export async function GET(req: NextRequest) {
    const ownerId = await ownerRequestUserId(req);
    if (!ownerId) return notFoundResponse(req);

    const q = req.nextUrl.searchParams;
    const session = q.get('session');
    const partsAsk = q.get('parts');
    const range = q.get('range') ?? '7d';
    const user = q.get('user');
    if (user !== null && !UUID_RE.test(user)) return answer(400, { ok: false, error: 'The person must be one user id.' });
    if (session !== null && !UUID_RE.test(session)) return answer(400, { ok: false, error: 'The session must be one session id.' });
    if (partsAsk !== null) {
        const hashes = [...new Set(partsAsk.split(',').map((h) => h.trim()).filter(Boolean))];
        if (hashes.length === 0 || hashes.length > MAX_PARTS || !hashes.every((h) => HASH_RE.test(h))) {
            return answer(400, { ok: false, error: `Ask for 1 to ${MAX_PARTS} part hashes (64 hex characters each).` });
        }
        const svc = ownerServiceClient();
        if ('error' in svc) return answer(500, { ok: false, error: svc.error });
        const { data, error } = await svc.sb.from('ad_prompt_parts').select('hash,text').in('hash', hashes);
        if (error) return cloudError('ad_prompt_parts', error.message);
        const parts: Record<string, string> = {};
        for (const r of (data ?? []) as { hash: string; text: string }[]) parts[r.hash] = r.text;
        const missing = hashes.filter((h) => !(h in parts));
        return answer(200, { ok: true, parts, missing });
    }
    if (session === null && !isReportRange(range)) return answer(400, { ok: false, error: `The range must be 24h, 7d or 30d (got "${range.slice(0, 20)}").` });

    const svc = ownerServiceClient();
    if ('error' in svc) return answer(500, { ok: false, error: svc.error });

    if (session !== null) {
        const ev = await readAll<EventRowIn>(() => svc.sb.from('ad_session_events')
            .select('id,user_id,session_id,project_id,seq,kind,payload,client_at').eq('session_id', session).order('seq', { ascending: true }));
        if ('error' in ev) return cloudError('ad_session_events', ev.error);
        const calls = await readAll<CallRowIn>(() => svc.sb.from('ad_model_calls')
            .select(`${LIST_CALL_COLS},sent,came_back`).eq('session_id', session).order('created_at', { ascending: true }));
        if ('error' in calls) return cloudError('ad_model_calls', calls.error);
        const conversation = conversationOf(session, ev.rows, calls.rows, ownerId);
        if (!conversation) return answer(404, { ok: false, error: 'No recorded conversation with that id (it may have been deleted when its author turned research off).' });
        // OBS-2: the project's name (never its id) for the header; a failed read is said, not hidden.
        let note: string | null = null;
        if (conversation.projectId) {
            const names = await readProjectNames(svc.sb, [conversation.projectId]);
            if ('error' in names) note = `The project name could not be read: ${names.error}`;
            conversation.projectName = 'error' in names ? null : names.map.get(conversation.projectId) ?? null;
        } else conversation.projectName = null;
        return answer(200, { ok: true, conversation, notes: note ? [note] : [] });
    }

    const since = new Date(Date.now() - REPORT_RANGES[range as keyof typeof REPORT_RANGES] * DAY_MS).toISOString();
    // KEY-G2: `user` narrows BOTH list reads to one person (the same filter on each, so jobs and sessions agree).
    const calls = await readAll<CallRowIn>(() => {
        const qb = svc.sb.from('ad_model_calls').select(LIST_CALL_COLS).gte('created_at', since);
        return (user ? qb.eq('user_id', user) : qb).order('created_at', { ascending: false });
    });
    if ('error' in calls) return cloudError('ad_model_calls', calls.error);
    const events = await readAll<EventRowIn>(() => {
        const qb = svc.sb.from('ad_session_events').select(LIST_EVENT_COLS).gte('client_at', since);
        return (user ? qb.eq('user_id', user) : qb).order('client_at', { ascending: false });
    });
    if ('error' in events) return cloudError('ad_session_events', events.error);
    const { sessions, jobs } = listConversations(calls.rows, events.rows, ownerId);

    // OBS-2: the People tree, grouped here (the list gets long). Names / research / the owner's name are
    // extras: a failed read keeps the list and says why in `notes` (never a silent "name not saved").
    const notes: string[] = [];
    const projectIds = [...new Set([...calls.rows.map((c) => c.project_id), ...events.rows.map((e) => e.project_id)].filter((x): x is string => !!x))];
    const names = await readProjectNames(svc.sb, projectIds);
    if ('error' in names) notes.push(`The project names could not be read: ${names.error}`);
    const userIds = [...new Set([...calls.rows.map((c) => c.user_id), ...events.rows.map((e) => e.user_id)])];
    const research = await readResearch(svc.sb, userIds);
    if ('error' in research) notes.push(`The research switch could not be read: ${research.error}`);
    const ownerName = userIds.includes(ownerId) ? await readOwnerName(svc.sb, ownerId) : { name: null };
    if ('error' in ownerName) notes.push(`Your name could not be read (${ownerName.error}); you show as "You".`);
    const people = groupPeople(calls.rows, events.rows, ownerId, {
        projectNames: 'error' in names ? new Map() : names.map,
        research: 'error' in research ? new Map() : research.map,
        ownerName: 'error' in ownerName ? null : ownerName.name,
        // The personal copy line (version · last opened · licence); a failed read is that person's line, never hidden.
        personalCopy: await readPersonalCopies(svc.sb, userIds),
    });
    return answer(200, { ok: true, range, sessions, jobs, people, notes });
}
