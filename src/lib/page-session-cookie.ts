/* Page-level sign-in hint for the middleware (security hardening 2026-11-27).
   The session lives in localStorage, which a page request never carries — so the app copies the access token into
   this cookie on every sign-in / refresh / sign-out (auth.tsx). middleware.ts checks its SIGNATURE (verifyJWT,
   expiry allowed up to PAGE_SESSION_GRACE_S) before serving /dev/* and /observability* on production.
   It only decides whether the page shell loads — every data route keeps its own owner check. The API never reads
   it (it wants the Bearer header), so it adds no cookie-auth / CSRF door. Same token as localStorage: no new exposure. */
export const PAGE_SESSION_COOKIE = 'st-page-session';
/** An expired-but-genuine token still opens the page shell for 30 days (laptop asleep, token not yet refreshed). */
export const PAGE_SESSION_GRACE_S = 30 * 24 * 60 * 60;

export function writePageSessionCookie(accessToken: string | null | undefined): void {
    if (typeof document === 'undefined') return;
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = accessToken
        ? `${PAGE_SESSION_COOKIE}=${accessToken}; Path=/; Max-Age=${PAGE_SESSION_GRACE_S}; SameSite=Lax${secure}`
        : `${PAGE_SESSION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}
