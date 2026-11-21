/* ═══════════════════════════════════════════════════════════════
   Observability — the owner gate + the cross-user reader (AD-O1b).
   SERVER ONLY (route handlers). NEVER import from client code.
   ───────────────────────────────────────────────────────────────
   Who: ONLY the accounts in OBSERVABILITY_OWNERS. The check runs on the
   server, on the VERIFIED sign-in token (anon key + getUser), never on
   anything the browser says about itself. Signed out, a bad token, any
   other account, or sign-in not set up → the SAME plain 404, so the
   page's existence isn't confirmed to anyone else.

   Reading across all users needs StoryTown's own SUPABASE_SERVICE_ROLE_KEY
   (infra, not a user's AI key). It is read ONLY after the owner check
   passed, never sent to the client, never logged.
   ═══════════════════════════════════════════════════════════════ */

import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ADMIN_EMAILS, isXRayViewerEmail } from '@/lib/admin-accounts';

/** The only accounts that may open /observability (= the app's admin list, src/lib/admin-accounts.ts). */
export const OBSERVABILITY_OWNERS = ADMIN_EMAILS;

/** The one answer every non-owner gets: a plain 404 (same body Next's own not-found route sends). */
export function notFoundResponse(): NextResponse {
    return new NextResponse('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
}

/** true only for a verified, signed-in owner. Any doubt → false. */
export async function isOwnerRequest(req: { headers: { get(name: string): string | null } }): Promise<boolean> {
    return (await ownerRequestUserId(req)) !== null;
}

/** The verified owner's user id (AD-O1c: their own sessions show as "You"), or null. Any doubt → null. */
export async function ownerRequestUserId(req: { headers: { get(name: string): string | null } }): Promise<string | null> {
    const who = await verifiedRequestUser(req);
    return who && (OBSERVABILITY_OWNERS as readonly string[]).includes(who.email) ? who.id : null;
}

/** true only for a verified, signed-in X-Ray viewer (the admins + the X-Ray developer; admin-accounts.ts).
 *  Opens the X-Ray tab ONLY — every other /observability route stays isOwnerRequest. Any doubt → false. */
export async function isXRayViewerRequest(req: { headers: { get(name: string): string | null } }): Promise<boolean> {
    const who = await verifiedRequestUser(req);
    return !!who && isXRayViewerEmail(who.email);
}

/** The signed-in user behind the request's Bearer token, verified with Supabase (never trusted from the browser). Any doubt → null. */
async function verifiedRequestUser(req: { headers: { get(name: string): string | null } }): Promise<{ id: string; email: string } | null> {
    const auth = req.headers.get('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) return null;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) {
        console.error('[observability] sign-in is not set up on this server (Supabase URL / anon key missing): everyone gets a 404.');
        return null;
    }
    try {
        const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data, error } = await sb.auth.getUser(token);
        if (error || !data.user?.id) return null;
        const email = (data.user.email ?? '').toLowerCase();
        return { id: data.user.id, email };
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
