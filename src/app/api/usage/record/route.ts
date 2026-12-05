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
import { waitingUsageRows } from '@/lib/usage-recorder';

export async function GET(req: NextRequest) {
    const auth = req.headers.get('authorization');
    if (!auth?.startsWith('Bearer ')) return NextResponse.json({ ok: false, error: 'Sign in to see your waiting cost rows.' }, { status: 401 });
    const who = await verifyJWT(auth.slice(7));
    if (!who.valid) {
        const offline = isCloudConnectionError(who.reason);
        return NextResponse.json(
            { ok: false, error: offline ? `Your sign-in could not be checked — StoryTown can't reach the cloud (${who.reason}).` : `Your sign-in was refused (${who.reason}) — sign in again.` },
            { status: offline ? 503 : 401 },
        );
    }
    return NextResponse.json({ ok: true, rows: waitingUsageRows(who.sub) });
}
