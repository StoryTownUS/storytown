/* ─── Lab Queue Result — Fetch completed fal.ai queue result ─── */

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

        // KEY-G1d Part B: poll-only route — continuing an already-submitted,
        // already-billed fal.ai queue job, so `inFlightJob` skips the
        // active/budget gate (never re-meters; no new provider charge here).
        const keyBag = await resolveKeyBag(request, { FAL_KEY: falKey }, { inFlightJob: true });
        const key = keyBag.FAL_KEY;
        if (!key) {
            return NextResponse.json({ error: 'No fal.ai API key' }, { status: 400 });
        }

        const res = await fetch(`https://queue.fal.run/requests/${requestId}`, {
            headers: { 'Authorization': `Key ${key}` },
        });

        if (!res.ok) {
            const errText = await res.text();
            return NextResponse.json(
                { error: `Failed to fetch result: ${errText.slice(0, 300)}` },
                { status: res.status },
            );
        }

        const data = await res.json();
        return NextResponse.json({ success: true, data });
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        return NextResponse.json(
            { error: err instanceof Error ? err.message : String(err) },
            { status: 500 },
        );
    }
}
