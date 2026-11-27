/* GET /api/authorship/upgrade-stamps — the server's daily Bitcoin check of waiting OpenTimestamps stamps
   (server-ots-upgrade, owner GO 2026-11-21). Vercel Cron (vercel.json) or the owner. All logic: ./run.ts. */

import { NextRequest, NextResponse } from 'next/server';
import { ownerServiceClient } from '@/lib/observability/owner';
import { runStampUpgrade, whoIsAsking } from './run';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const answer = (status: number, body: Record<string, unknown>) =>
    NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: NextRequest) {
    const who = await whoIsAsking(req);
    if ('refused' in who) return answer(401, { ok: false, error: who.refused, notSetUp: !!who.notSetUp });
    const svc = ownerServiceClient();
    if ('error' in svc) return answer(500, { ok: false, error: svc.error });
    try {
        const r = await runStampUpgrade(svc.sb, who.by, (url, init) => fetch(url, init as RequestInit));
        return answer(200, { ok: true, by: who.by, ...r });
    } catch (e) {
        console.error(`[authorship] server Bitcoin check failed: ${(e as Error).message}`);
        return answer(502, { ok: false, error: (e as Error).message });
    }
}
