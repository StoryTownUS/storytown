/* ═══════════════════════════════════════════════════════════════
   GET /api/guest-pass  (KEY-G1)
   ───────────────────────────────────────────────────────────────
   What a signed-in guest's OWN client asks to show their pass status.
   {guest:false} for anyone without an active (or inactive) guest_passes
   row — i.e. every real BYOK user. {guest:true,...} for a guest, whether
   active or not (so the UI can show "turned off" too).
   Never returns a key, a provider name, or anything from guest_keys.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { getGuestPassStatus } from '@/lib/studio-bridge/guest-pass';

export async function GET(req: NextRequest) {
    const status = await getGuestPassStatus(req);
    return NextResponse.json(status, { headers: { 'Cache-Control': 'no-store' } });
}
