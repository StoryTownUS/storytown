/* POST /api/cloud-gpu/key-check — Settings → Run your own server → Cloud GPU "Check" for a rented-GPU provider.
   BYOK: the key comes ONLY from the request's key bag (providerKeys), never process.env.
   Read-only, spends nothing. Never logs the key; answers only { ok, reason }. */

import { NextRequest, NextResponse } from 'next/server';
import { keyBagFromRequest, resolveKey } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { CLOUD_GPU_PROVIDERS, DEFAULT_HF_SECRET_NAME } from '@/lib/cloud-gpu/providers';
import { checkRunpodKey } from '@/lib/cloud-gpu/runpod-key-check';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, reason: 'Bad request body.' }, { status: 400 }); }
    const provider = CLOUD_GPU_PROVIDERS.find(p => p.id === body.provider);
    if (!provider) return NextResponse.json({ ok: false, reason: `Unknown GPU provider "${String(body.provider)}".` }, { status: 400 });
    // Guest-pass aware like every key-bag route: a guest's browser keys are ignored (the guest pass never
    // covers renting a GPU, so a guest gets "Add your RunPod key").
    let bag;
    try { bag = await resolveKeyBag(req, keyBagFromRequest(body)); } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        throw err;
    }
    const key = resolveKey(bag, provider.envVar);
    const secret = typeof body.hfSecretName === 'string' && body.hfSecretName.trim() ? body.hfSecretName : DEFAULT_HF_SECRET_NAME;
    return NextResponse.json(await checkRunpodKey(key, secret));
}
