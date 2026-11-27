/* The personal copy's account door (lib/personal-account/forward.ts). Personal mode only — the live site answers 404
   (it never needs it). POST = token exchange / refresh; GET = who is this token (the connected check). */

import { NextRequest, NextResponse } from 'next/server';
import { isPersonalMode } from '@/lib/personal-mode';
import { tokenExchange, userInfo } from '@/lib/personal-account/forward';

const notHere = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function POST(request: NextRequest) {
    if (!isPersonalMode()) return notHere();
    let raw: Record<string, unknown>;
    try { raw = await request.json(); } catch { return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 }); }
    return tokenExchange(raw ?? {});
}

export async function GET(request: NextRequest) {
    if (!isPersonalMode()) return notHere();
    return userInfo(request);
}
