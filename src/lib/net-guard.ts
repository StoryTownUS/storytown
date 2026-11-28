/* ═══════════════════════════════════════════════════════════════
   net-guard — server-side fetches of a URL that came from a request or a
   saved project must not reach the server's own private network.

   On the live site (Vercel) a URL such as http://169.254.169.254/… (cloud
   metadata), http://localhost:…, 10.x / 192.168.x / 172.16-31.x, ::1, fc00::/7
   or 100.64/10 is refused — after DNS resolution, so a public name that points
   at a private address is refused too. On a developer's own machine (not
   Vercel) private addresses stay allowed: that's how the app reaches the
   user's local ComfyUI / Ollama.
   ═══════════════════════════════════════════════════════════════ */

import { lookup } from 'node:dns/promises';
import net from 'node:net';

export class BlockedUrlError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'BlockedUrlError';
    }
}

/** True for loopback, private, link-local, CGNAT, unspecified, metadata and IPv6 local ranges. */
export function isPrivateAddress(ip: string): boolean {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 0 || a === 10 || a === 127
            || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && b === 168)
            || (a === 100 && b >= 64 && b <= 127)
            || a >= 224;
    }
    if (net.isIPv6(ip)) {
        const v = ip.toLowerCase();
        if (v === '::' || v === '::1') return true;
        const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (mapped) return isPrivateAddress(mapped[1]);
        return v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9')
            || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
    }
    return true; // not an IP at all → treat as unsafe
}

/** Private targets are allowed only off the live site (a developer's own machine). */
export function privateTargetsAllowed(): boolean {
    return !process.env.VERCEL;
}

/**
 * Throws BlockedUrlError unless `raw` is an http(s) URL whose host resolves only to public addresses
 * (or private targets are allowed here). Returns the parsed URL.
 */
export async function assertFetchableUrl(raw: string, opts: { allowPrivate?: boolean } = {}): Promise<URL> {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new BlockedUrlError('Not a valid URL');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new BlockedUrlError(`Only http(s) URLs can be fetched (got ${url.protocol})`);
    }
    const allowPrivate = opts.allowPrivate ?? privateTargetsAllowed();
    if (allowPrivate) return url;

    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = net.isIP(host)
        ? [host]
        : (await lookup(host, { all: true }).catch(() => [])).map(r => r.address);
    // Plain words to the caller, never the address (security hardening 2026-11-27) — the host goes to the server log only.
    if (addresses.length === 0) {
        console.warn(`[net-guard] could not resolve ${host}`);
        throw new BlockedUrlError('Could not find that web address');
    }
    if (addresses.some(isPrivateAddress)) {
        console.warn(`[net-guard] refused a private network address (${host})`);
        throw new BlockedUrlError('Refusing to fetch a private network address');
    }
    return url;
}

/**
 * fetch() that re-checks every redirect hop with assertFetchableUrl (a public URL must not bounce the
 * server to a private one).
 */
export async function guardedFetch(raw: string, init: RequestInit = {}, opts: { allowPrivate?: boolean; maxRedirects?: number } = {}): Promise<Response> {
    let current = raw;
    for (let hop = 0; hop <= (opts.maxRedirects ?? 5); hop++) {
        await assertFetchableUrl(current, opts);
        const res = await fetch(current, { ...init, redirect: 'manual' });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
            current = new URL(res.headers.get('location')!, current).href;
            continue;
        }
        return res;
    }
    throw new BlockedUrlError('Too many redirects');
}
