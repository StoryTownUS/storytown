/* ═══════════════════════════════════════════════════════════════
   installApiAuthFetch — every call to OUR OWN /api/* carries the signed-in
   user's token, from one place.

   Why: the server's login gate (middleware.ts apiAuthGate) refuses /api/*
   calls without a valid Supabase token in production. ~70 places in the app
   call /api/*; many were written before the gate and never attached the
   token (getAuthHeaders). Patching each call site is how one gets missed —
   so the browser's fetch is wrapped ONCE: same-origin /api/* requests that
   don't already carry an Authorization header get `Bearer <access_token>`.

   Never touches requests to other hosts (provider APIs keep the user's own
   key headers exactly as built — BYOK unchanged). Never logs the token.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { appEventHeader, APP_EVENT_HEADER } from '@/lib/app-events/shape';

let installed = false;

function isOwnApi(url: URL): boolean {
    return url.origin === window.location.origin && url.pathname.startsWith('/api/');
}

async function currentAccessToken(): Promise<string | null> {
    // Personal mode: no login, no token — the server lets this computer's one user through (auth-guard.ts).
    if ((await import('@/lib/personal-mode')).isPersonalMode()) return null;
    try {
        const { getSupabase } = await import('@/lib/supabase');
        const { data } = await getSupabase().auth.getSession();
        return data.session?.access_token ?? null;
    } catch (err) {
        // Loud, not silent: the request still goes out and the server answers 401 if it needs a login.
        console.warn('[api-auth-fetch] could not read the login session:', (err as Error)?.message);
        return null;
    }
}

export function installApiAuthFetch(): void {
    if (installed || typeof window === 'undefined') return;
    installed = true;
    const original = window.fetch.bind(window);

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        let url: URL;
        try {
            const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
            url = new URL(raw, window.location.href);
        } catch {
            return original(input, init);
        }
        if (!isOwnApi(url)) return original(input, init);

        let finalInput: RequestInfo | URL = input;
        let finalInit: RequestInit | undefined = init;
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        let changed = false;
        if (!headers.has('authorization')) {
            const token = await currentAccessToken();
            if (token) { headers.set('authorization', `Bearer ${token}`); changed = true; }
        }
        // app-events: a recorded person's call says which tab / page / AD turn it came from (nothing for anyone else).
        const from = appEventHeader();
        if (from) { headers.set(APP_EVENT_HEADER, from); changed = true; }
        // Personal copy: the disk projects folder is one subfolder per account — say which account is asking.
        const projectCall = url.pathname.startsWith('/api/project/');
        const pm = projectCall ? await import('@/lib/personal-mode') : null;
        if (pm?.isPersonalMode()) {
            const us = await import('@/lib/user-storage');
            const account = us.personalAccountToken();
            if (account) { headers.set(pm.PROJECT_ACCOUNT_HEADER, account); changed = true; }
            if (us.getUserId() === pm.PERSONAL_USER_ID) { headers.set(pm.PROJECT_OLD_HEADER, '1'); changed = true; }
        }
        if (changed) {
            if (input instanceof Request && !init) {
                finalInput = new Request(input, { headers });
            } else {
                finalInit = { ...init, headers };
            }
        }

        const response = await original(finalInput, finalInit);
        // Refused for no account (projectDisk.ts) → loud, on the Bell — never a silent empty Load menu.
        if (pm?.isPersonalMode() && response.status === 401) {
            import('@/stores/error-log-store').then(m => m.useErrorLogStore.getState().log(
                "Projects folder: no account", pm.PROJECT_NO_ACCOUNT_LINE, 'Account', 'error')).catch(() => {});
        }
        // KEY-G1c B1: a guest's budget/active status can flip server-side between page loads
        // (another tab spent it, the owner turned the pass off) — a 402 from ANY /api/* call
        // is the signal that the cached mirror (guest-pass-client.ts) is stale. Refresh it so
        // getProviderConfig()'s overlay (and the Settings line) catch up; never await it here —
        // this wrapper must stay a pass-through for every caller's own error handling.
        if (response.status === 402) {
            import('@/lib/guest-pass-client').then(m => m.refreshGuestPassStatus()).catch(() => {});
        }
        return response;
    };
}

/** Test hook. */
export function _resetApiAuthFetchForTests(): void {
    installed = false;
}
