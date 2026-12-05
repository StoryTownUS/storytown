/* ═══════════════════════════════════════════════════════════════
   GET /api/observability/ad-struggles?range=24h|7d|30d  (OBS-3) — owner only
   ───────────────────────────────────────────────────────────────
   "Where the AD struggles" on the AD tab: one line per moment the AD
   failed (tool failed, tool call garbled, said it can't, asked again,
   stopped / errored), newest first, + totals per kind + the 5 tools that
   fail most. Computed from the record that already exists:
     ad_session_events  (director-message / ad-reply / tool-step, payloads)
     ad_model_calls     (list columns + came_back->toolCalls, for garbled)
     ad_metrics         (job-end rows: outcome stopped / error / brake)
   → buildStruggles (ad-struggles.ts, pure). Records are already scrubbed
   of keys; research-off people's words never leave (only kind + tool +
   reason code).
   1. Owner check FIRST (owner.ts). Anyone else / signed out → plain 404.
   2. Any failed read answers with the real reason (never an empty list
      that looks like "no problems"). Names / research / tool labels are
      extras: a failed read keeps the lines and says why in `notes`.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { notFoundResponse, ownerRequestUserId, ownerServiceClient } from '@/lib/observability/owner';
import { isReportRange, REPORT_RANGES, DAY_MS } from '@/lib/observability/ad-report';
import { buildStruggles, type JobEndRowIn, type StruggleCallIn } from '@/lib/observability/ad-struggles';
import type { EventRowIn } from '@/lib/observability/conversations';
import { readOwnerName, readProjectNames, readResearch } from '@/lib/observability/people-reads';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 1000;
const MAX_ROWS = 50_000;
const EVENT_KINDS = ['director-message', 'ad-reply', 'tool-step'];
const MIGRATION: Record<string, string> = {
    ad_session_events: '005_ad_session_events.sql',
    ad_model_calls: '018_ad_full_record.sql',
    ad_metrics: '017_ad_metrics.sql',
};

function answer(status: number, body: Record<string, unknown>) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function cloudError(table: string, message: string) {
    console.error(`[observability] reading ${table} failed: ${message}`);
    const missing = message.includes(table) && /(does not exist|schema cache|Could not find)/i.test(message);
    return answer(502, {
        ok: false,
        error: missing
            ? `The AD record table ${table} is not set up in the StoryTown cloud yet (run supabase/migrations/${MIGRATION[table]}).`
            : `The StoryTown cloud refused the read of ${table}: ${message}`,
    });
}

/** Read every page of a query (newest first), capped; `truncated` = the cap was hit. */
async function readAll<T>(make: () => { range(from: number, to: number): PromiseLike<{ data: unknown; error: { message: string } | null }> }): Promise<{ rows: T[]; truncated: boolean } | { error: string }> {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await make().range(from, from + PAGE_SIZE - 1);
        if (error) return { error: error.message };
        const batch = (data ?? []) as T[];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) return { rows, truncated: false };
        if (rows.length >= MAX_ROWS) return { rows, truncated: true };
    }
}

export async function GET(req: NextRequest) {
    const ownerId = await ownerRequestUserId(req);
    if (!ownerId) return notFoundResponse(req);

    const range = req.nextUrl.searchParams.get('range') ?? '7d';
    if (!isReportRange(range)) return answer(400, { ok: false, error: `The range must be 24h, 7d or 30d (got "${range.slice(0, 20)}").` });

    const svc = ownerServiceClient();
    if ('error' in svc) return answer(500, { ok: false, error: svc.error });
    const since = new Date(Date.now() - REPORT_RANGES[range] * DAY_MS).toISOString();

    const events = await readAll<EventRowIn>(() => svc.sb.from('ad_session_events')
        .select('id,user_id,session_id,project_id,seq,kind,payload,client_at')
        .gte('client_at', since).in('kind', EVENT_KINDS).order('client_at', { ascending: false }));
    if ('error' in events) return cloudError('ad_session_events', events.error);
    const calls = await readAll<StruggleCallIn>(() => svc.sb.from('ad_model_calls')
        .select('id,user_id,created_at,session_id,job_id,step_index,project_id,toolCalls:came_back->toolCalls')
        .gte('created_at', since).order('created_at', { ascending: false }));
    if ('error' in calls) return cloudError('ad_model_calls', calls.error);
    const ends = await readAll<JobEndRowIn>(() => svc.sb.from('ad_metrics')
        .select('created_at,user_id,job_id,project_id,payload')
        .gte('created_at', since).eq('kind', 'job-end').order('created_at', { ascending: false }));
    if ('error' in ends) return cloudError('ad_metrics', ends.error);

    const notes: string[] = [];
    if (events.truncated || calls.truncated || ends.truncated) notes.push(`Only the newest ${MAX_ROWS.toLocaleString('en-US')} rows of a table were read; older moments in this range are not shown.`);
    const projectIds = [...new Set([...events.rows.map((e) => e.project_id), ...calls.rows.map((c) => c.project_id), ...ends.rows.map((j) => j.project_id)].filter((x): x is string => !!x))];
    const names = await readProjectNames(svc.sb, projectIds);
    if ('error' in names) notes.push(`The project names could not be read: ${names.error}`);
    const userIds = [...new Set([...events.rows.map((e) => e.user_id), ...calls.rows.map((c) => c.user_id)])];
    const research = await readResearch(svc.sb, userIds);
    if ('error' in research) notes.push(`The research switch could not be read (${research.error}); only your own words are shown.`);
    const ownerName = await readOwnerName(svc.sb, ownerId);
    if ('error' in ownerName) notes.push(`Your name could not be read (${ownerName.error}); you show as "You".`);

    // Tool names come from the record itself (the tool-step's label); older steps show the tool's inside
    // name in plain words. The route never loads the AD tool registry (browser stores) on the server.
    const report = buildStruggles(events.rows, calls.rows, ends.rows, {
        ownerId,
        ownerName: 'error' in ownerName ? null : ownerName.name,
        projectNames: 'error' in names ? new Map() : names.map,
        research: 'error' in research ? new Map() : research.map,
    });
    return answer(200, { ok: true, range, ...report, notes });
}
