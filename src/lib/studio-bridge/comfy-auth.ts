/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — ComfyUI remote-auth key encoding (t_e4209a44)

   The manifest registry carries exactly ONE "key" string per provider
   (resolveKey(keyBag, manifest.auth.envVar)) all the way through
   requestTransformer / asyncLifecycle.submit / asyncLifecycle.poll.
   ComfyUI's "key" is the server URL, not a secret (Directive #68) —
   so an optional bearer token rides inside that same string as a
   fragment, encoded/decoded here. One tiny file, no side effects, so
   key-bag.ts (used by every provider, client+server) can build the
   composite string without pulling in comfyui.ts's heavier deps
   (comfyui-run.ts, comfy-serial.ts, server hooks, etc).

   Format: "<url>#x-storytown-token=<encodeURIComponent(token)>"
   A literal '#' can't appear earlier in a ComfyUI base URL (no query/
   fragment of its own), so the marker is an unambiguous split point.

   House law enforced here: an https ComfyUI address that is NOT
   localhost and NOT a Tailscale (*.ts.net) host is "public" — it must
   carry a token, or every call refuses loudly before any request
   leaves the server. localhost and *.ts.net are already private by
   construction (loopback / tailnet-only), so they stay token-optional,
   matching the laptop workflow that already works today.
   ═══════════════════════════════════════════════════════════════ */

const TOKEN_MARKER = '#x-storytown-token=';

/** Builds the composite key-bag value from the user's (url, token) Settings fields. */
export function encodeComfyKey(url: string, token?: string): string {
    const base = (url || '').trim().replace(/\/+$/, '');
    const tok = (token || '').trim();
    if (!tok) return base;
    return `${base}${TOKEN_MARKER}${encodeURIComponent(tok)}`;
}

/** Splits the composite key-bag value back into the base URL + optional token.
 *  Safe on a plain URL with no token (returns { baseUrl, token: undefined }). */
export function parseComfyKey(key: string): { baseUrl: string; token?: string } {
    const raw = key || '';
    const idx = raw.indexOf(TOKEN_MARKER);
    if (idx === -1) return { baseUrl: raw.trim().replace(/\/+$/, '') };
    const baseUrl = raw.slice(0, idx).trim().replace(/\/+$/, '');
    const encoded = raw.slice(idx + TOKEN_MARKER.length);
    const token = encoded ? decodeURIComponent(encoded) : undefined;
    return { baseUrl, token: token && token.length > 0 ? token : undefined };
}

/** https + not localhost + not *.ts.net = reachable from the open internet.
 *  http is either local dev (localhost) or an already-private tailnet address
 *  (http://*.ts.net:8188, per the existing laptop pattern) — never "public". */
export function isPublicComfyHost(baseUrl: string): boolean {
    try {
        const u = new URL(baseUrl);
        if (u.protocol !== 'https:') return false;
        const host = u.hostname.toLowerCase();
        if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
        if (host.endsWith('.ts.net')) return false;
        return true;
    } catch {
        return false; // unparseable — let the real connection attempt surface the actual error
    }
}

/** True only on a Vercel SERVER (never the browser, never a personal / local install): where a private-network
 *  ComfyUI address must be refused (security hardening 2026-11-27; comfyui.ts guardComfyUrl). Lives here, not in
 *  the manifest — manifests never read process.env (new-provider-door-lock). */
export function onVercelServer(): boolean {
    return typeof window === 'undefined' && !!process.env.VERCEL;
}

/** Loud, named refusal — never a silent open-internet call. */
export class ComfyUnauthorizedPublicHostError extends Error {}

export function assertComfyAuthorized(baseUrl: string, token: string | undefined): void {
    if (isPublicComfyHost(baseUrl) && !token) {
        throw new ComfyUnauthorizedPublicHostError(
            `This ComfyUI address is public (${baseUrl}) — add its access token in Settings → Run Locally before using it. ` +
            'An unauthenticated ComfyUI on the internet lets anyone run jobs on your GPU and read your outputs.',
        );
    }
}

/** Merges an Authorization header in when a token is present; returns `extra` unchanged otherwise. */
export function comfyAuthHeaders(token: string | undefined, extra: Record<string, string> = {}): Record<string, string> {
    return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

/** Appends an `access_token` query param for GET-only links a <img>/fetch will load directly
 *  (ComfyUI's /view output URL) — the browser never attaches an Authorization header to a plain
 *  image load, so the auth proxy in front of a remote box must also accept this query param on
 *  /view (documented for Axon's Caddy config; never used for /prompt, /upload/image, or /history,
 *  which always go through comfyAuthHeaders instead). */
export function withComfyAccessTokenParam(url: string, token: string | undefined): string {
    if (!token) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}access_token=${encodeURIComponent(token)}`;
}

/** GPU-APP-FIXES (2026-11-11): a GET route that must reach the user's GPU (status check, proxy-media,
 *  Look training poll, Look recipes) can't carry the key bag in a body, so the browser sends the SAME
 *  composite key (`encodeComfyKey(url, token)`) in this header. Never a query param (logged). */
export const COMFY_KEY_HEADER = 'x-storytown-comfy';

/** True when `raw` is a ComfyUI `/view` output link on exactly this machine (same origin, under its base
 *  path). The ONLY shape /api/proxy-media fetches from a user's GPU — never an open proxy. */
export function isComfyViewUrl(raw: string, baseUrl: string): boolean {
    try {
        const u = new URL(raw);
        const b = new URL(baseUrl);
        const basePath = b.pathname.replace(/\/+$/, '');
        return u.origin === b.origin && u.pathname === `${basePath}/view`;
    } catch {
        return false;
    }
}
