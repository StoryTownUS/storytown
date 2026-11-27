/* ═══════════════════════════════════════════════════════════════
   /api/ad-record — save AD experience-record events (research zone)
   ───────────────────────────────────────────────────────────────
   POST { events: ADRecordEvent[] } with the user's Supabase token.
   GET  ?status=1 → { recording, reason } (is recording on for me?)

   Who is recorded (AD-O1c, owner 2026-11-05): the owner account
   (RECORDED_ACCOUNTS, ad-full-record.ts) ALWAYS, plus any user whose
   research switch on Settings → Plan is ON (user_tiers.research_consent).
   Decided by the SERVER (fullRecordFor), and the database's insert
   policy re-checks it (migration 018). Everyone else gets
   { recording:false } and nothing is stored.

   Loud by design: a failed save answers 5xx with the real reason and
   the client shows it (house law: never a silent catch behind success).
   User id comes from the VERIFIED token, never from the body. Uses the
   anon key + the user's token so RLS applies (no service-role key).
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { fullRecordFor } from '@/lib/assistant-director/ad-full-record-server';
import { scrubDeep } from '@/lib/assistant-director/ad-full-record';

const KINDS = new Set(['session-start', 'director-message', 'document-dropped', 'ad-reply', 'tool-step', 'approval', 'verdict', 'director-edit', 'system-edit', 'honesty-catch', 'honesty-pass']);
const SOURCES = new Set(['director-chat', 'axon-mcp-live', 'axon-mcp-offline', 'test']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** One batch, at most. The client sends small batches; this stops a runaway loop. */
const MAX_EVENTS = 200;
const MAX_BODY_CHARS = 2_000_000;

async function verify(req: NextRequest): Promise<{ userId: string; email: string; token: string } | { error: string; status: number }> {
    const auth = req.headers.get('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) return { error: 'Not signed in — the AD record is only kept for a signed-in account.', status: 401 };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return { error: 'The StoryTown cloud is not configured on this server.', status: 500 };
    const sb = createClient(url, anon);
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user?.id) return { error: 'Your sign-in could not be checked — sign in again.', status: 401 };
    return { userId: data.user.id, email: (data.user.email ?? '').toLowerCase(), token };
}

export async function GET(req: NextRequest) {
    const who = await verify(req);
    if ('error' in who) return NextResponse.json({ recording: false, reason: who.error });
    const rec = await fullRecordFor(who.token);
    return NextResponse.json({ recording: rec.on, reason: rec.on ? (rec.why === 'owner' ? 'research account' : 'research switch is on') : rec.why });
}

export async function POST(req: NextRequest) {
    const who = await verify(req);
    if ('error' in who) return NextResponse.json({ ok: false, error: who.error }, { status: who.status });
    const rec = await fullRecordFor(who.token);
    if (!rec.on) {
        return NextResponse.json({ ok: true, stored: 0, recording: false });
    }

    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) {
        return NextResponse.json({ ok: false, error: `Batch too large (${raw.length} characters).` }, { status: 413 });
    }
    let events: Record<string, unknown>[];
    try {
        const body = JSON.parse(raw) as { events?: unknown };
        if (!Array.isArray(body.events)) throw new Error('events must be a list');
        events = body.events as Record<string, unknown>[];
    } catch (e) {
        return NextResponse.json({ ok: false, error: `Bad batch: ${e instanceof Error ? e.message : String(e)}` }, { status: 400 });
    }
    if (events.length === 0) return NextResponse.json({ ok: true, stored: 0, recording: true });
    if (events.length > MAX_EVENTS) {
        return NextResponse.json({ ok: false, error: `Too many events in one batch (${events.length} > ${MAX_EVENTS}).` }, { status: 413 });
    }

    const rows = [];
    for (const e of events) {
        const bad =
            !UUID.test(String(e.id)) ? 'id' :
            !UUID.test(String(e.sessionId)) ? 'sessionId' :
            !Number.isInteger(e.seq) ? 'seq' :
            !KINDS.has(String(e.kind)) ? 'kind' :
            !SOURCES.has(String(e.source)) ? 'source' :
            Number.isNaN(Date.parse(String(e.at))) ? 'at' : '';
        if (bad) return NextResponse.json({ ok: false, error: `Event has a bad ${bad}.` }, { status: 400 });
        rows.push({
            id: e.id,
            user_id: who.userId,           // from the verified token, never the body
            session_id: e.sessionId,
            project_id: typeof e.projectId === 'string' ? e.projectId : null,
            seq: e.seq,
            kind: e.kind,               // 'honesty-catch' allowed by migration 006 (run on cloud 2026-10-25)
            source: e.source,
            // AD-O1c: the same scrubber as the full record (keys, sign-in tokens, card-like numbers) before saving.
            payload: (e.payload && typeof e.payload === 'object') ? scrubDeep(e.payload as Record<string, unknown>) : {},
            client_at: e.at,
        });
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { headers: { Authorization: `Bearer ${who.token}` } },
    });
    // Re-sending the same event (a retry after a network blip) must not duplicate it.
    let { error } = await sb.from('ad_session_events').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    // G3 'system-edit' needs migration 028, run-map-1 'honesty-pass' migration 031. Until the cloud has them, the kind
    // check refuses the WHOLE batch — keep the record: store those rows under an older kind with payload.recordKind =
    // the real one ('system-edit' → 'director-edit', the actor stays "script read"; 'honesty-pass' → 'verdict' — the
    // director's thumbs are counted from ad_metrics, never from these rows; the run map reads recordKind).
    const OLDER_KIND: Record<string, string> = { 'system-edit': 'director-edit', 'honesty-pass': 'verdict' };
    if (error && /kind_check/.test(error.message) && rows.some((r) => String(r.kind) in OLDER_KIND)) {
        const kept = rows.map((r) => String(r.kind) in OLDER_KIND
            ? { ...r, kind: OLDER_KIND[String(r.kind)], payload: { ...(r.payload as Record<string, unknown>), recordKind: r.kind } } : r);
        ({ error } = await sb.from('ad_session_events').upsert(kept, { onConflict: 'id', ignoreDuplicates: true }));
    }
    if (error) {
        const missing = /ad_session_events/.test(error.message) && /(does not exist|schema cache|Could not find)/i.test(error.message);
        return NextResponse.json({
            ok: false,
            error: missing
                ? 'The AD record table is not set up in the StoryTown cloud yet (run supabase/migrations/005_ad_session_events.sql).'
                : `The StoryTown cloud refused the AD record: ${error.message}`,
        }, { status: 500 });
    }
    return NextResponse.json({ ok: true, stored: rows.length, recording: true });
}
