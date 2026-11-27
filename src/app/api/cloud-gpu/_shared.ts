/* Shared by the cloud-GPU routes: the user's RunPod key from the request's key bag (BYOK, guest-pass aware — a guest
   pass never covers renting, so a guest gets "add your RunPod key"), and one honest error shape. Never logs the key. */
import { NextRequest, NextResponse } from 'next/server';
import { keyBagFromRequest, resolveKey } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { RentFail } from '@/lib/cloud-gpu/runpod';

export async function gpuKeyFromBag(req: NextRequest, body: Record<string, unknown>): Promise<string | NextResponse> {
    try {
        const bag = await resolveKeyBag(req, keyBagFromRequest(body));
        return resolveKey(bag, 'RUNPOD_API_KEY') ?? '';
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        throw err;
    }
}

export function failResponse(e: unknown): NextResponse {
    if (e instanceof RentFail) {
        const status = e.kind === 'no-key' ? 401 : e.kind === 'bad-input' ? 400 : e.kind === 'over-cap' ? 409
            : e.kind === 'app-bug' ? 500 : e.kind === 'kit-missing' ? 503 : 502;
        return NextResponse.json({ ok: false, kind: e.kind, reason: e.message }, { status });
    }
    return NextResponse.json({ ok: false, kind: 'provider', reason: e instanceof Error ? e.message.slice(0, 300) : 'unknown error' }, { status: 500 });
}
