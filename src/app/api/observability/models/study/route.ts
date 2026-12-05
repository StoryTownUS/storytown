/* ═══════════════════════════════════════════════════════════════
   /api/observability/models/study — the "To study" shelf (GRID 5b).
   Its OWN request so fal's model sheet never slows the matrix.
   Owner check FIRST: anyone else gets the same plain 404 as the rest of /observability.
   POST (GRID 5b review fix, 2026-11-07): the owner's key bag rides in the body — same shape every
   other key-reading route uses (`{ providerKeys: getProviderConfig() }`) — so fal's category
   requests can carry `Authorization: Key <falKey>` when the owner holds one (BYOK; a missing/empty
   body is fine too, keyless as before). `resolveKeyBag`/`guestErrorResponse` are the same KEY-G1b/
   KEY-G1c wiring every other key-reading route uses — required by the guest-pass static scan even
   though this route is owner-only (an owner is never a guest, but the wiring must still be present).
   → { ok, toStudy: StudyShelfRow[], toStudyError? } (lib/observability/study-shelf.ts,
         cached 1 hour in module memory; a fal failure falls back to the last good shelf + a plain
         reason, never an empty list).
   ═══════════════════════════════════════════════════════════════ */
import { NextRequest, NextResponse } from 'next/server';
import { isOwnerRequest, notFoundResponse } from '@/lib/observability/owner';
import { loadStudyShelf } from '@/lib/observability/study-shelf';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
    if (!(await isOwnerRequest(req))) return notFoundResponse(req);
    try {
        let body: Record<string, unknown> = {};
        try { body = (await req.json()) as Record<string, unknown>; } catch { /* no body -> keyless, fine */ }
        const keyBag = await resolveKeyBag(req, keyBagFromRequest(body));
        const shelf = await loadStudyShelf(fetch, Date.now(), keyBag['FAL_KEY']);
        return NextResponse.json({ ok: true, ...shelf }, { headers: NO_STORE });
    } catch (e) {
        const guestErr = guestErrorResponse(e);
        if (guestErr) return guestErr;
        const why = e instanceof Error ? e.message : String(e);
        return NextResponse.json({ ok: false, error: why }, { status: 500, headers: NO_STORE });
    }
}
