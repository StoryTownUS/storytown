/* GET /api/observability/run-map?session=<uuid>&turn=<seq> (run-map-1) — owner only.
   GET /api/observability/run-map?days=1|7|30 (run-map-2) — the turns list, newest first (listTurns).
   GET /api/observability/run-map?days=1|7|30&parts=1 (xray-link) — the X-Ray's numbers per part (listPartUsage).
   One AD turn (the director message at that seq → its reply) as ordered steps (lib/observability/run-map.ts getTurn).
   Owner check FIRST (owner.ts, same as every /api/observability route): anyone else → the plain 404, nothing read. */

import { NextRequest, NextResponse } from 'next/server';
import { notFoundResponse, isOwnerRequest, ownerRequestUserId } from '@/lib/observability/owner';
import { UUID_RE } from '@/lib/assistant-director/ad-metrics';
import { getTurn, listPartUsage, listTurns } from '@/lib/observability/run-map';

export const dynamic = 'force-dynamic';

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: NextRequest) {
    if (!(await isOwnerRequest(req))) return notFoundResponse(req);
    const q = req.nextUrl.searchParams;
    if (!q.has('session')) {
        const days = Number(q.get('days') ?? 7);
        if (![1, 7, 30].includes(days)) return answer(400, { ok: false, error: 'The range must be 1, 7 or 30 days.' });
        try {
            const owner = await ownerRequestUserId(req);
            return answer(200, { ok: true, ...(q.get('parts') === '1' ? await listPartUsage(days, owner) : await listTurns(days, owner)) });
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            console.error(`[observability] run map turns read failed: ${message}`);
            return answer(502, { ok: false, error: message });
        }
    }
    const session = q.get('session') ?? '';
    const turn = Number(q.get('turn'));
    if (!UUID_RE.test(session)) return answer(400, { ok: false, error: 'The session must be one session id.' });
    if (!Number.isInteger(turn) || turn < 1) return answer(400, { ok: false, error: 'The turn must be the seq number of a director message (1, 2, 3…).' });
    try {
        const run = await getTurn(session, turn);
        if (!run) return answer(404, { ok: false, error: `No director message at seq ${turn} in that session.` });
        return answer(200, { ok: true, ...run });
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error(`[observability] run map read failed: ${message}`);
        return answer(502, { ok: false, error: message });
    }
}
