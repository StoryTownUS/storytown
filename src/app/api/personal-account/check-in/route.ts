/* The update check door (lib/personal-account/check-in-server.ts). Copied from ../licence/route.ts.
   Personal copy: POST = forwarded with the account token to the live site. Live site: POST = record the version +
   last-opened date on the signed-in person's account and answer the newest version. GET = 404 everywhere. */

import { NextRequest, NextResponse } from 'next/server';
import { isPersonalMode } from '@/lib/personal-mode';
import { requireUser } from '@/lib/auth-guard';
import { forwardToAccount } from '@/lib/personal-account/forward';
import { recordCheckIn } from '@/lib/personal-account/check-in-server';

export async function GET() {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
}

export async function POST(request: NextRequest) {
    if (isPersonalMode()) return forwardToAccount(request, '/api/personal-account/check-in');
    const auth = await requireUser(request);
    if ('error' in auth) return auth.error;
    if (auth.userId === 'dev-bypass') return NextResponse.json({ error: 'A real Story Town account is needed' }, { status: 401 });
    let raw: unknown;
    try { raw = await request.json(); } catch { return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 }); }
    return recordCheckIn(auth.userId, raw);
}
