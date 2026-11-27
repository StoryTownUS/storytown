/* The licence agreement door (lib/personal-account/licence-server.ts).
   Personal copy: GET = the LICENSE text (read-only, shown in the first-launch screen); POST = forwarded with the
   account token to the live site. Live site: POST = record it on the signed-in person's account; GET = 404. */

import { NextRequest, NextResponse } from 'next/server';
import { isPersonalMode } from '@/lib/personal-mode';
import { requireUser } from '@/lib/auth-guard';
import { forwardToAccount } from '@/lib/personal-account/forward';
import { licenceText, recordOnAccount } from '@/lib/personal-account/licence-server';

export async function GET() {
    if (!isPersonalMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    try {
        return new NextResponse(await licenceText(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    } catch (err) { return NextResponse.json({ error: (err as Error).message }, { status: 500 }); }
}

export async function POST(request: NextRequest) {
    if (isPersonalMode()) return forwardToAccount(request, '/api/personal-account/licence');
    const auth = await requireUser(request);
    if ('error' in auth) return auth.error;
    if (auth.userId === 'dev-bypass') return NextResponse.json({ error: 'A real Story Town account is needed' }, { status: 401 });
    let raw: unknown;
    try { raw = await request.json(); } catch { return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 }); }
    return recordOnAccount(auth.userId, raw);
}
