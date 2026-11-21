/* POST /api/cloud-gpu/stop — terminate the pod and READ BACK that it is gone. { ok, gone }: gone:false is loud
   ("still exists — check the RunPod console"), never a green "stopped". */
import { NextRequest, NextResponse } from 'next/server';
import { terminatePod } from '@/lib/cloud-gpu/runpod';
import { gpuKeyFromBag, failResponse } from '../_shared';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, kind: 'bad-input', reason: 'Bad request body.' }, { status: 400 }); }
    const key = await gpuKeyFromBag(req, body);
    if (key instanceof NextResponse) return key;
    try {
        const { gone } = await terminatePod(key, String(body.podId ?? ''));
        return NextResponse.json({ ok: gone, gone, reason: gone ? undefined : 'RunPod still lists the pod — check runpod.io → Pods.' }, { status: gone ? 200 : 502 });
    } catch (e) {
        return failResponse(e);
    }
}
