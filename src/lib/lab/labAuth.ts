/* ═══════════════════════════════════════════════════════════════
   LAB AUTH — Server-side auth guard for Lab API routes
   ═══════════════════════════════════════════════════════════════
   Verifies the request comes from an authorized user by checking
   the Supabase session via the Authorization header.
   ═══════════════════════════════════════════════════════════════ */

import { createClient } from '@supabase/supabase-js';
import { isAdminEmail } from '@/lib/admin-accounts';

/**
 * Verify the request is from an authorized Lab user.
 * Returns the user email if authorized, or null if not.
 *
 * Client sends: Authorization: Bearer <access_token>
 */
export async function verifyLabAccess(request: Request): Promise<{ email: string } | null> {
    try {
        const authHeader = request.headers.get('authorization');
        if (!authHeader?.startsWith('Bearer ')) return null;

        const token = authHeader.slice(7);
        if (!token) return null;

        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!supabaseUrl || !supabaseKey) return null;

        const supabase = createClient(supabaseUrl, supabaseKey);
        const { data: { user }, error } = await supabase.auth.getUser(token);

        if (error || !user?.email) return null;
        if (!isAdminEmail(user.email)) return null;

        return { email: user.email };
    } catch {
        return null;
    }
}
