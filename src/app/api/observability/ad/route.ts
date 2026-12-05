/* ═══════════════════════════════════════════════════════════════
   GET /api/observability/ad?range=24h|7d|30d&page=all|<page>  (AD-O1b)
   ───────────────────────────────────────────────────────────────
   The owner's AD report: aggregates of `ad_metrics` across every user.
   1. Owner check FIRST (server, verified token; src/lib/observability/
      owner.ts). Anyone else / signed out → a plain 404, and nothing is read.
   2. Only then the service-role client reads the rows in the range
      (paged, newest first, capped), and aggregateADReport turns them into
      numbers. No user id / job id / project id leaves this route.
   The middleware lets /api/observability/ through its login gate so a
   signed-out caller gets this route's 404, not a 401 that confirms it.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { isOwnerRequest, notFoundResponse, ownerServiceClient } from '@/lib/observability/owner';
import { aggregateADReport, isReportRange, REPORT_RANGES, DAY_MS, type ADMetricRowIn } from '@/lib/observability/ad-report';
import { PAGE_RE } from '@/lib/assistant-director/ad-metrics';

export const dynamic = 'force-dynamic';

/** Rows per cloud read (PostgREST's default cap) and the most rows one report reads. */
const PAGE_SIZE = 1000;
const MAX_ROWS = 200_000;

function ownerError(status: number, error: string) {
    return NextResponse.json({ ok: false, error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(req: NextRequest) {
    if (!(await isOwnerRequest(req))) return notFoundResponse(req);

    const range = req.nextUrl.searchParams.get('range') ?? '7d';
    const page = req.nextUrl.searchParams.get('page') ?? 'all';
    if (!isReportRange(range)) return ownerError(400, `The range must be 24h, 7d or 30d (got "${range.slice(0, 20)}").`);
    if (page !== 'all' && !PAGE_RE.test(page)) return ownerError(400, 'The page must be "all" or one page name.');

    const svc = ownerServiceClient();
    if ('error' in svc) return ownerError(500, svc.error);

    const now = Date.now();
    const since = new Date(now - REPORT_RANGES[range] * DAY_MS).toISOString();
    const rows: ADMetricRowIn[] = [];
    let truncated = false;
    for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await svc.sb
            .from('ad_metrics')
            .select('created_at,user_id,job_id,kind,page,payload')
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .range(from, from + PAGE_SIZE - 1);
        if (error) {
            const missing = /ad_metrics/.test(error.message) && /(does not exist|schema cache|Could not find)/i.test(error.message);
            console.error(`[observability] reading ad_metrics failed: ${error.message}`);
            return ownerError(502, missing
                ? 'The AD numbers table is not set up in the StoryTown cloud yet (run supabase/migrations/017_ad_metrics.sql).'
                : `The StoryTown cloud refused the read: ${error.message}`);
        }
        const batch = (data ?? []) as ADMetricRowIn[];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
        if (rows.length >= MAX_ROWS) { truncated = true; break; }
    }

    const report = aggregateADReport(rows, { range, page, now, truncated });
    return NextResponse.json({ ok: true, report }, { headers: { 'Cache-Control': 'no-store' } });
}
