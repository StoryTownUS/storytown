/* POST /api/cloud-gpu/status — is the pod still there, in what state, at what rate (RunPod's own answer). Read-only.
   The boot phase itself comes from the pod's gate (/gate/status), which the browser asks directly with the pod token. */
import { NextRequest, NextResponse } from 'next/server';
import { podState } from '@/lib/cloud-gpu/runpod';
import { gpuKeyFromBag, failResponse } from '../_shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, kind: 'bad-input', reason: 'Bad request body.' }, { status: 400 }); }
    const key = await gpuKeyFromBag(req, body);
    if (key instanceof NextResponse) return key;
    try {
        return NextResponse.json({ ok: true, state: await podState(key, String(body.podId ?? '')) });
    } catch (e) {
        return failResponse(e);
    }
}
