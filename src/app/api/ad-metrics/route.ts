/* ═══════════════════════════════════════════════════════════════
   POST /api/ad-metrics — the app's AD NUMBERS (AD-O1a)
   ───────────────────────────────────────────────────────────────
   Body: { events: ADMetricEvent[] } — one job's batch (job-end,
   honesty-catch, verdict, repeat). Signed-in only; written with the
   user's token (anon key + Bearer → RLS: own rows), the same check as
   /api/ad-record. Every event is checked against the allow-list in
   ad-metrics.ts: an unknown key or any free text → the whole batch is
   refused with the reason. 'model-call' rows are written only by the
   chat route (the app can't send them).
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { checkMetricEvent } from '@/lib/assistant-director/ad-metrics';
import { bearerOf, verifyMetricsUser, insertADMetrics, type ADMetricRow } from '@/lib/assistant-director/ad-metrics-server';

/** Most events in one batch. */
const MAX_METRIC_EVENTS = 200;

export async function POST(req: NextRequest) {
    const token = bearerOf(req);
    const who = await verifyMetricsUser(token);
    if ('error' in who) return NextResponse.json({ ok: false, error: who.error }, { status: who.status });

    let body: unknown;
    try {
        body = await req.json();
    } catch (e) {
        return NextResponse.json({ ok: false, error: `The AD numbers could not be read: ${e instanceof Error ? e.message : String(e)}` }, { status: 400 });
    }
    const events = (body as { events?: unknown } | null)?.events;
    if (!Array.isArray(events) || events.length === 0) {
        return NextResponse.json({ ok: false, error: 'No AD numbers were sent (events must be a non-empty list).' }, { status: 400 });
    }
    if (events.length > MAX_METRIC_EVENTS) {
        return NextResponse.json({ ok: false, error: `Too many AD numbers in one send (${events.length}; the most is ${MAX_METRIC_EVENTS}).` }, { status: 400 });
    }
    const rows: ADMetricRow[] = [];
    for (let i = 0; i < events.length; i++) {
        const c = checkMetricEvent(events[i]);
        if (!c.ok) return NextResponse.json({ ok: false, error: `Event ${i + 1} refused: ${c.reason}` }, { status: 400 });
        rows.push({ kind: c.event.kind, job_id: c.event.jobId, project_id: c.event.projectId, page: c.event.page, payload: c.event.payload });
    }
    const res = await insertADMetrics(token, who.userId, rows);
    if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 502 });
    return NextResponse.json({ ok: true, written: rows.length });
}
