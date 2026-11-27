/* POST /api/cloud-gpu/gpus — RunPod's live GPU market for the rent picker (owner 2026-11-13: "offer current market
   rates, not only the A100"): every secure-cloud GPU, its memory, rate now, and whether it can run the Storytown pod
   (proven / untested / too small / not supported). Read-only, spends nothing. Key from the key bag. */
import { NextRequest, NextResponse } from 'next/server';
import { gpuCatalog } from '@/lib/cloud-gpu/runpod';
import { gpuKeyFromBag, failResponse } from '../_shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, kind: 'bad-input', reason: 'Bad request body.' }, { status: 400 }); }
    const key = await gpuKeyFromBag(req, body);
    if (key instanceof NextResponse) return key;
    if (!key) return NextResponse.json({ ok: false, kind: 'no-key', reason: 'Add your RunPod key first (Settings → Run your own server → Cloud GPU).' }, { status: 401 });
    try {
        return NextResponse.json({ ok: true, gpus: await gpuCatalog(key), at: new Date().toISOString() });
    } catch (e) {
        return failResponse(e);
    }
}
