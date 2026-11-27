/* ═══════════════════════════════════════════════════════════════
   getAuthHeaders — Isomorphic Auth Token Helper

   Returns the HTTP headers needed for AI generation requests:
   - Content-Type: application/json  (always)
   - Authorization: Bearer <token>   (when user is logged in)

   The server-side usage-recorder.ts reads this Authorization
   header to identify the user and insert RLS-safe usage rows.

   ISOMORPHIC: safe to import from any context (client or server).
   On the server side it returns Content-Type only — the recorder
   reads cookies directly, so no JWT is needed in that direction.

   Usage:
     const headers = await getAuthHeaders();
     const res = await fetch('/api/generate-image', { headers, ... });

   One helper, used everywhere — prevents new call sites from
   silently skipping the auth token.
   ═══════════════════════════════════════════════════════════════ */

// NO 'use client' — this module is imported by both client components
// and server-side lib files (e.g. rebuild-shots.ts, pipeline-client.ts).
// The supabase import is dynamic and window-guarded so it never executes
// on the server.

/**
 * Get auth headers for AI API requests.
 * Includes the user's Supabase session token so the server
 * can record usage under their account.
 *
 * Safe to call from server context — just returns Content-Type.
 * Safe to call when not logged in — just omits Authorization.
 */
export async function getAuthHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
    };

    // Server context: skip — recorder reads cookies directly
    if (typeof window === 'undefined') return headers;

    const { isPersonalMode } = await import('@/lib/personal-mode');
    if (!isPersonalMode()) try {
        const { supabase } = await import('@/lib/supabase'); // client-only, dynamic
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) {
            headers['Authorization'] = `Bearer ${session.access_token}`;
        }
    } catch {
        // Not logged in or Supabase unavailable — proceed without auth
    }

    // Inject active project ID for usage tracking (zero-touch for all call sites)
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        const projectId = useProjectStore.getState().project?.id;
        if (projectId) {
            headers['x-project-id'] = projectId;
        }
    } catch { /* store not initialized */ }

    return headers;
}

/**
 * Synchronous version — returns cached token if available.
 * Use when you can't await (rare). Falls back to no auth.
 */
let _cachedToken: string | null = null;

// Refresh the cached token on auth state changes (client-only)
if (typeof window !== 'undefined') {
    (async () => {
        try {
            if ((await import('@/lib/personal-mode')).isPersonalMode()) return; // no login → no token to cache
            const { supabase } = await import('@/lib/supabase');
            supabase.auth.onAuthStateChange((_event, session) => {
                _cachedToken = session?.access_token || null;
            });
            // Initial fetch
            const { data: { session } } = await supabase.auth.getSession();
            _cachedToken = session?.access_token || null;
        } catch { /* SSR safety */ }
    })();
}

export function getAuthHeadersSync(): Record<string, string> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
    };
    if (_cachedToken) {
        headers['Authorization'] = `Bearer ${_cachedToken}`;
    }
    // Inject active project ID for usage tracking
    try {
        const { useProjectStore } = require('@/stores/project-store');
        const projectId = useProjectStore.getState().project?.id;
        if (projectId) {
            headers['x-project-id'] = projectId;
        }
    } catch { /* store not initialized */ }
    return headers;
}
