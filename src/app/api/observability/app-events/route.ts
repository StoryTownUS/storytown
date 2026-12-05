/* GET /api/observability/app-events?days=1|7|30 (xray-app-events, X-Ray step 2b) — owner only.
   The app's own records per X-Ray part (lib/observability/app-events-read.ts). Its own request: a failed read here
   never hides the AD numbers. Owner check FIRST: anyone else → the plain 404, nothing read. */

import { NextRequest, NextResponse } from 'next/server';
import { notFoundResponse, ownerRequestUserId } from '@/lib/observability/owner';
import { listAppUse } from '@/lib/observability/app-events-read';

export const dynamic = 'force-dynamic';

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: NextRequest) {
    const owner = await ownerRequestUserId(req);
    if (!owner) return notFoundResponse(req);
    const days = Number(req.nextUrl.searchParams.get('days') ?? 7);
    if (![1, 7, 30].includes(days)) return answer(400, { ok: false, error: 'The range must be 1, 7 or 30 days.' });
    try {
        return answer(200, { ok: true, use: await listAppUse(days, owner) });
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error(`[observability] app records read failed: ${message}`);
        return answer(502, { ok: false, error: message });
    }
}
