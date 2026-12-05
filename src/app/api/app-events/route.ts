/* /api/app-events — what the app does, for recorded accounts (X-Ray step 2a).
   POST { user, events } with the sign-in token → app_events rows (service role; the table has no other door).
   GET → { recording, health }: is this account recorded? false ONLY when Supabase really said no; could not
   reach the cloud → 503 { recording: null } (same answers as /api/ad-record).
   Who is recorded = fullRecordFor (the AD record's rule). The user id comes from the checked token; the body's
   `user` only guards against a sign-in change mid-send. */

import { NextRequest, NextResponse } from 'next/server';
import { fullRecordFor } from '@/lib/assistant-director/ad-full-record-server';
import { cloudRecordHealth } from '@/lib/cloud-retry';
import { checkSignIn, cloudUnreachableResponse } from '@/lib/sign-in-check';
import { saveRows, settleHeld, toRow, type AppEventRow } from '@/lib/app-events/server';
import { BATCH_MAX } from '@/lib/app-events/shape';

const MAX_BODY_CHARS = 1_000_000;
const noStore = { headers: { 'Cache-Control': 'no-store' } };
const health = () => cloudRecordHealth().filter((h) => h.kind === 'app-events');

/** Who is asking and whether they are recorded, or the answer to send back. Also settles rows held for them. */
async function ask(req: NextRequest): Promise<{ userId: string; on: boolean } | NextResponse> {
    const auth = req.headers.get('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : '';
    const who = await checkSignIn(token);
    if ('unreachable' in who) return cloudUnreachableResponse(who.detail, { ok: false, recording: null });
    if ('no' in who) return NextResponse.json({ ok: false, error: 'Your sign-in could not be checked — sign in again.' }, { status: 401 });
    const rec = await fullRecordFor(token);
    if (rec.on === null) return cloudUnreachableResponse(rec.why, { ok: false, recording: null });
    await settleHeld(who.user.id, token, rec.on);
    return { userId: who.user.id, on: rec.on };
}

export async function GET(req: NextRequest) {
    const who = await ask(req);
    if (who instanceof NextResponse) return who;
    return NextResponse.json({ recording: who.on, health: health() }, noStore);
}

export async function POST(req: NextRequest) {
    const who = await ask(req);
    if (who instanceof NextResponse) return who;
    if (!who.on) return NextResponse.json({ ok: true, recording: false, stored: 0 });

    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) return NextResponse.json({ ok: false, error: `Batch too large (${raw.length} characters).` }, { status: 413 });
    let body: { user?: unknown; events?: unknown };
    try { body = JSON.parse(raw) as typeof body; } catch (e) {
        return NextResponse.json({ ok: false, error: `Bad batch: ${e instanceof Error ? e.message : String(e)}` }, { status: 400 });
    }
    if (!Array.isArray(body?.events)) return NextResponse.json({ ok: false, error: 'Bad batch: events must be a list.' }, { status: 400 });
    if (body.events.length > BATCH_MAX) return NextResponse.json({ ok: false, error: `Too many events in one batch (${body.events.length} > ${BATCH_MAX}).` }, { status: 413 });
    if (body.user !== who.userId) return NextResponse.json({ ok: false, error: 'These events belong to another sign-in.' }, { status: 409 });

    const rows: AppEventRow[] = [];
    const refused: string[] = [];
    for (const e of body.events) {
        const row = toRow(e);
        if ('bad' in row) refused.push(`an event has a bad ${row.bad}`); else rows.push(row);
    }
    const saved = await saveRows(who.userId, rows);
    if (!saved.ok) {
        return saved.offline ? cloudUnreachableResponse(saved.why, { ok: false })
            : NextResponse.json({ ok: false, error: `The app record could not be saved: ${saved.why}` }, { status: 500 });
    }
    return NextResponse.json({ ok: true, recording: true, stored: rows.length, refused });
}
