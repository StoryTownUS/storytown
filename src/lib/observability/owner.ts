/* ═══════════════════════════════════════════════════════════════
   Observability — the owner gate + the cross-user reader (AD-O1b).
   SERVER ONLY (route handlers). NEVER import from client code.
   ───────────────────────────────────────────────────────────────
   Who: ONLY the accounts in OBSERVABILITY_OWNERS. The check runs on the
   server, on the VERIFIED sign-in token (anon key + getUser), never on
   anything the browser says about itself. Signed out, a bad token, any
   other account, or sign-in not set up → the SAME plain 404, so the
   page's existence isn't confirmed to anyone else.

   rec-never-silent (H4, 2026-12-01): when the server could not REACH
   sign-in (not "Supabase said no"), `notFoundResponse(req)` answers a 503
   with plain words — but ONLY when the token's UNVERIFIED email claim is
   an admin / X-Ray viewer. The claim only changes the error TEXT; it never
   grants access (no data is read on a 503). Everyone else: the same 404.

   Reading across all users needs StoryTown's own SUPABASE_SERVICE_ROLE_KEY
   (infra, not a user's AI key). It is read ONLY after the owner check
   passed, never sent to the client, never logged.
   ═══════════════════════════════════════════════════════════════ */

import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ADMIN_EMAILS, isXRayViewerEmail } from '@/lib/admin-accounts';
import { checkSignIn, unverifiedEmailClaim } from '@/lib/sign-in-check';

/** The only accounts that may open /observability (= the app's admin list, src/lib/admin-accounts.ts). */
export const OBSERVABILITY_OWNERS = ADMIN_EMAILS;

type Req = { headers: { get(name: string): string | null } };

/** Requests whose sign-in check could not reach the cloud → the token's unverified email claim (wording only). */
const cannotCheck = new WeakMap<object, string | null>();

export const SIGN_IN_UNREACHABLE = "StoryTown can't reach sign-in right now — your data is safe; this page will work again when the connection is back.";

/**
 * The one answer every non-owner gets: a plain 404 (same body Next's own not-found route sends).
 * Pass `req`: if ITS sign-in check could not reach the cloud and its (unverified) email claim is an admin /
 * X-Ray viewer, answer 503 with plain words instead. Words only — the caller has already refused access.
 */
export function notFoundResponse(req?: Req): NextResponse {
    const claim = req ? cannotCheck.get(req) : undefined;
    // X-Ray viewers include every admin; they already know the page exists (its X-Ray tab).
    if (claim && isXRayViewerEmail(claim)) {
        return NextResponse.json({ ok: false, error: SIGN_IN_UNREACHABLE }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    return new NextResponse('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
}

/** true only for a verified, signed-in owner. Any doubt → false. */
export async function isOwnerRequest(req: Req): Promise<boolean> {
    return (await ownerRequestUserId(req)) !== null;
}

/** The verified owner's user id (AD-O1c: their own sessions show as "You"), or null. Any doubt → null. */
export async function ownerRequestUserId(req: Req): Promise<string | null> {
    const who = await verifiedRequestUser(req);
    return who && (OBSERVABILITY_OWNERS as readonly string[]).includes(who.email) ? who.id : null;
}

/** true only for a verified, signed-in X-Ray viewer (the admins + the X-Ray developer; admin-accounts.ts).
 *  Opens the X-Ray tab ONLY — every other /observability route stays isOwnerRequest. Any doubt → false. */
export async function isXRayViewerRequest(req: Req): Promise<boolean> {
    const who = await verifiedRequestUser(req);
    return !!who && isXRayViewerEmail(who.email);
}

/** The signed-in user behind the request's Bearer token, verified with Supabase (never trusted from the browser). Any doubt → null.
 *  Could not reach sign-in → also null, but noted for `notFoundResponse(req)` (its words, never access). */
async function verifiedRequestUser(req: Req): Promise<{ id: string; email: string } | null> {
    const auth = req.headers.get('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) return null;
    try {
        const who = await checkSignIn(token);
        if ('unreachable' in who) {
            console.error(`[observability] could not reach sign-in: ${who.detail}`);
            cannotCheck.set(req, unverifiedEmailClaim(token));
            return null;
        }
        if ('no' in who) return null;
        return { id: who.user.id, email: (who.user.email ?? '').toLowerCase() };
    } catch (e) {
        console.error(`[observability] the sign-in check failed: ${e instanceof Error ? e.message : String(e)}`);
        return null;
    }
}

/** The service-role client (bypasses RLS). Call ONLY after isOwnerRequest() said yes. */
export function ownerServiceClient(): { sb: SupabaseClient } | { error: string } {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return { error: "The report can't read everyone's numbers: the server's Supabase service key is not set (SUPABASE_SERVICE_ROLE_KEY)." };
    return { sb: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) };
}
