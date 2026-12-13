/* ═══════════════════════════════════════════════════════════════
   GET /api/usage/record — your cost rows the SERVER could not save yet
   ───────────────────────────────────────────────────────────────
   COST RECORDS NEVER VANISH (owner 2026-12-01, docs/usage-recording.md).
   The server's outbox lives only as long as the server process. This
   hands the signed-in director's waiting rows (no tokens) to their
   browser, which keeps them (src/lib/usage-outbox.ts) and inserts them
   with its OWN cloud connection. Each row has its own id → a row saved
   twice (server + browser) is refused by the primary key: billed once.
   Sign-in checked locally (verifyJWT); "can't check" = 503, never "no".
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { verifyJWT } from '@/lib/jwt-verify';
import { isCloudConnectionError } from '@/lib/cloud-retry';
import { waitingUsageRows, confirmSavedUsage } from '@/lib/usage-recorder';

/** LTX-RUN-FIX-2: the browser saved these rows itself ({ ids }) — they leave the server's waiting list. */
export async function DELETE(req: NextRequest) {
    const who = await signedIn(req);
    if ('res' in who) return who.res;
    const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string') : [];
    return NextResponse.json({ ok: true, dropped: confirmSavedUsage(who.sub, ids) });
}

export async function GET(req: NextRequest) {
    const who = await signedIn(req);
    if ('res' in who) return who.res;
    return NextResponse.json({ ok: true, rows: waitingUsageRows(who.sub) });
}

async function signedIn(req: NextRequest): Promise<{ sub: string } | { res: NextResponse }> {
    const auth = req.headers.get('authorization');
    if (!auth?.startsWith('Bearer ')) return { res: NextResponse.json({ ok: false, error: 'Sign in to see your waiting cost rows.' }, { status: 401 }) };
    const who = await verifyJWT(auth.slice(7));
    if (!who.valid) {
        const offline = isCloudConnectionError(who.reason);
        return { res: NextResponse.json(
            { ok: false, error: offline ? `Your sign-in could not be checked — StoryTown can't reach the cloud (${who.reason}).` : `Your sign-in was refused (${who.reason}) — sign in again.` },
            { status: offline ? 503 : 401 },
        ) };
    }
    return { sub: who.sub };
}
