/* ─── Lab Queue Status — Poll fal.ai queue ─── */

import { NextResponse } from 'next/server';
import { verifyLabAccess } from '@/lib/lab/labAuth';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
    try {
        const labUser = await verifyLabAccess(request);
        if (!labUser) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        }

        const { requestId, falKey } = await request.json();
        if (!requestId) {
            return NextResponse.json({ error: 'Missing requestId' }, { status: 400 });
        }

        // KEY-G1d Part B: poll-only route — same `inFlightJob` reasoning as lab/result.
        const keyBag = await resolveKeyBag(request, { FAL_KEY: falKey }, { inFlightJob: true });
        const key = keyBag.FAL_KEY;
        if (!key) {
            return NextResponse.json({ error: 'No fal.ai API key' }, { status: 400 });
        }

        const res = await fetch(`https://queue.fal.run/requests/${requestId}/status`, {
            headers: { 'Authorization': `Key ${key}` },
        });

        const data = await res.json();
        return NextResponse.json(data);
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        return NextResponse.json(
            { error: err instanceof Error ? err.message : String(err) },
            { status: 500 },
        );
    }
}
