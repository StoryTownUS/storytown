/* ═══════════════════════════════════════════════════════════════
   requireUser — Server-side auth guard for API routes

   Validates the Authorization: Bearer <token> header against
   Supabase and returns the authenticated user's ID.

   Usage in any API route:
     import { requireUser } from '@/lib/auth-guard';

     export async function POST(req: NextRequest) {
         const auth = await requireUser(req);
         if (auth.error) return auth.error; // 401 response
         const userId = auth.userId;        // guaranteed string
         ...
     }

   Returns { userId } on success, { error: NextResponse } on failure.
   The error is a ready-to-return 401 JSON response.

   BYPASS: Set AUTH_GUARD_BYPASS=true in .env.local to skip auth
   in development (so localhost works without login).
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { isPersonalMode, PERSONAL_USER_ID } from '@/lib/personal-mode';

type AuthSuccess = { userId: string; error?: never };
type AuthFailure = { userId?: never; error: NextResponse };
export type AuthResult = AuthSuccess | AuthFailure;

/**
 * Extract and validate the JWT from the Authorization header.
 * Returns the user's Supabase ID on success, a 401 response on failure.
 */
export async function requireUser(req: NextRequest): Promise<AuthResult> {
    // Personal mode (personal-mode.ts): one local user, no login — the same id the browser uses.
    if (isPersonalMode()) return { userId: PERSONAL_USER_ID };

    // Dev bypass: skip auth in local development
    if (process.env.AUTH_GUARD_BYPASS === 'true') {
        return { userId: 'dev-bypass' };
    }

    const authHeader = req.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
        return {
            error: NextResponse.json(
                { error: 'Authentication required', details: 'Missing or invalid Authorization header' },
                { status: 401 },
            ),
        };
    }

    const token = authHeader.slice(7); // strip "Bearer "

    try {
        const { createClient } = await import('@supabase/supabase-js');
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

        if (!supabaseUrl || !supabaseKey) {
            // Supabase not configured — allow through (local dev without Supabase)
            return { userId: 'no-supabase' };
        }

        const supabase = createClient(supabaseUrl, supabaseKey);
        const { data: { user }, error } = await supabase.auth.getUser(token);

        if (error || !user?.id) {
            return {
                error: NextResponse.json(
                    { error: 'Unauthorized', details: 'Invalid or expired session' },
                    { status: 401 },
                ),
            };
        }

        return { userId: user.id };
    } catch (err) {
        console.error('[auth-guard] Token verification failed:', err);
        return {
            error: NextResponse.json(
                { error: 'Auth check failed', details: 'Could not verify session' },
                { status: 401 },
            ),
        };
    }
}
