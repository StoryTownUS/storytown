/* ─── Model Lab — fal.ai Proxy ─── */
/* Tests any fal.ai model endpoint with arbitrary parameters */
/* Supports both sync (fal.run) and queue (queue.fal.run) modes */

import { NextResponse } from 'next/server';
import { verifyLabAccess } from '@/lib/lab/labAuth';
import { redactString } from '@/lib/redact-keys';
import { rateLimit } from '@/lib/rate-limit';
import { resolveKeyBag, guestErrorResponse, meterGuestCostLater } from '@/lib/studio-bridge/guest-pass';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
    try {
        const labUser = await verifyLabAccess(request);
        if (!labUser) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        }

        // ── Rate limit (user-keyed — authenticated route) ──
        const rl = await rateLimit(request, 'lab', labUser.email);
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        const body = await request.json();
        const { endpoint, params, falKey, queue } = body;

        if (!endpoint) {
            return NextResponse.json({ error: 'Missing endpoint' }, { status: 400 });
        }

        // KEY-G1d Part B: guest-pass gate before any provider call.
        const keyBag = await resolveKeyBag(request, { FAL_KEY: falKey });
        const key = keyBag.FAL_KEY;
        if (!key) {
            return NextResponse.json(
                { error: 'No fal.ai API key available. Add one in Settings → Access.' },
                { status: 400 },
            );
        }

        // Choose sync vs queue mode
        const baseUrl = queue ? 'https://queue.fal.run' : 'https://fal.run';
        const url = endpoint.startsWith('https://')
            ? endpoint
            : `${baseUrl}/${endpoint}`;

        console.log(`[LAB] ${queue ? 'Queue' : 'Sync'} call: ${url}`);
        console.log(`[LAB] Params:`, redactString(JSON.stringify(params).slice(0, 300)));

        const startTime = Date.now();

        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Key ${key}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(params),
        });

        const elapsed = Date.now() - startTime;

        if (!response.ok) {
            const errText = await response.text();
            console.error(`[LAB] Error (${response.status}):`, redactString(errText.slice(0, 500)));
            return NextResponse.json(
                { error: `fal.ai error (${response.status}): ${errText.slice(0, 300)}` },
                { status: response.status },
            );
        }

        const data = await response.json();
        console.log(`[LAB] Success in ${elapsed}ms`);

        // Queue mode returns request_id for polling
        if (queue && data.request_id) {
            return NextResponse.json({
                success: true,
                requestId: data.request_id,
                meta: { endpoint, elapsed, timestamp: Date.now(), mode: 'queue' },
            });
        }

        // Lab is an experimental sandbox hitting arbitrary fal.ai endpoints with
        // no per-model cost table — meter a flat conservative per-call estimate
        // rather than skip metering entirely for a guest.
        meterGuestCostLater(keyBag, 0.02);
        return NextResponse.json({
            success: true,
            data,
            meta: {
                endpoint,
                elapsed,
                timestamp: Date.now(),
                mode: 'sync',
            },
        });
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[LAB] Unexpected error:`, msg);
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}
