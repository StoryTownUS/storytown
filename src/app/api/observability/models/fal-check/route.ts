/* /api/observability/models/fal-check — the weekly fal check (grid-locks, owner GO 2026-12-08).
   GET  + Bearer CRON_SECRET (Vercel Cron, vercel.json, Mondays 07:00 UTC) → run the check keyless + store it.
   GET  by the owner → the last stored check (null = never run).
   POST by the owner ("Check fal now") → run with the owner's own fal key when held (BYOK, key bag in the body) + store.
   Anyone else: the same plain 404 as the rest of /observability. All logic: lib/observability/fal-drift-check.ts. */
import { NextRequest, NextResponse } from 'next/server';
import { notFoundResponse, ownerServiceClient } from '@/lib/observability/owner';
import { cronOrOwner, latestFalDriftReport, runFalDriftCheck, saveFalDriftReport } from '@/lib/observability/fal-drift-check';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // fal's keyless list waits 40-46 s per rate limit; ~110 endpoints + their price pages

const answer = (status: number, body: Record<string, unknown>) =>
    NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function runAndStore(by: 'cron' | 'owner', ownKey?: string) {
    const svc = ownerServiceClient();
    if ('error' in svc) return answer(500, { ok: false, error: svc.error });
    const last = await latestFalDriftReport(svc.sb);
    const report = await runFalDriftCheck({ by, last, ownerFalKey: ownKey });
    await saveFalDriftReport(svc.sb, report);
    if (!report.ok) console.error(`[fal-check] couldn't check fal: ${report.error}`);
    return answer(200, { ok: true, report });
}

export async function GET(req: NextRequest) {
    const who = await cronOrOwner(req);
    if (!who) return notFoundResponse(req);
    try {
        if (who === 'cron') return await runAndStore('cron');
        const svc = ownerServiceClient();
        if ('error' in svc) return answer(500, { ok: false, error: svc.error });
        return answer(200, { ok: true, report: await latestFalDriftReport(svc.sb) });
    } catch (e) {
        console.error(`[fal-check] ${(e as Error).message}`);
        return answer(502, { ok: false, error: (e as Error).message });
    }
}

export async function POST(req: NextRequest) {
    if ((await cronOrOwner(req)) !== 'owner') return notFoundResponse(req);
    try {
        let body: Record<string, unknown> = {};
        try { body = (await req.json()) as Record<string, unknown>; } catch { /* no body -> keyless, fine */ }
        const keyBag = await resolveKeyBag(req, keyBagFromRequest(body));
        return await runAndStore('owner', keyBag['FAL_KEY']);
    } catch (e) {
        const guestErr = guestErrorResponse(e);
        if (guestErr) return guestErr;
        return answer(502, { ok: false, error: (e as Error).message });
    }
}
