import { ourSupabaseHosts } from '@/lib/supabase-ref';
import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import { COMFY_KEY_HEADER, ComfyUnauthorizedPublicHostError, assertComfyAuthorized, comfyAuthHeaders, isComfyViewUrl, parseComfyKey } from '@/lib/studio-bridge/comfy-auth';
import { assertFetchableUrl, BlockedUrlError } from '@/lib/net-guard';

// ── SSRF guard: only proxy from known result hosts ──
// EXACT hosts (security hardening 2026-11-27: was a suffix match on every entry).
const ALLOWED_HOSTS = [
    'storage.googleapis.com',
    'generativelanguage.googleapis.com',
    // Our OWN Supabase project only — a suffix match on supabase.co let anyone's bucket serve
    // HTML through storytown.us.
    // Both addresses of OUR project (vanity name + permanent <ref>.supabase.co): saved media keeps the old one.
    ...ourSupabaseHosts(),
    // Maker result CDNs (2026-11-09). Exact hosts where the maker names one.
    // Higgsfield Cinema Studio / Genjutsu / Soul `video.url` / `images[].url` — Higgsfield's own
    // CloudFront distribution (one fixed id for the service, not per account; seen on a real paid
    // Cinema Studio 4.0 run 2026-11-09). Exact host, never all of cloudfront.net.
    'd3u0tzju9qaucj.cloudfront.net',
    // Runway task `output[]` (docs.dev.runwayml.com/assets/outputs — signed `_jwt`, expires 24–48 h).
    'dnznrvs05pmza.cloudfront.net',
    // Luma `assets.video` (docs.lumalabs.ai/docs/video-generation).
    'storage.cdn-luma.com',
];

// Whole domain (host or any subdomain) ONLY where the maker hands back changing / sharded subdomains.
const ALLOWED_HOST_SUFFIXES = [
    'fal.run',                // fal API domain: results come back on queue. / cdn. (and fal.run itself)
    'fal.media',              // fal CDN shards: v3.fal.media, v3b.fal.media, … (new shards appear)
    'replicate.delivery',     // Replicate output shards: pbxt., tjzk., … (per-file random prefixes)
    'bfl.ai',                 // BFL `result.sample` — docs.bfl.ai integration guidelines: "allow delivery.*.bfl.ai", region hosts change
    'worldlabs.ai',           // #71 WorldLabs Marble world assets (SPZ splats for Step Inside) — maker's own domain, asset hosts under it
    'worldlabs.dev',
    'r2.cloudflarestorage.com', // <account-id>.r2.cloudflarestorage.com — R2 puts the account in the host, no fixed name exists
];

function isAllowedHost(url: string): boolean {
    try {
        const { hostname } = new URL(url);
        return ALLOWED_HOSTS.includes(hostname)
            || ALLOWED_HOST_SUFFIXES.some(h => hostname === h || hostname.endsWith(`.${h}`));
    } catch {
        return false;
    }
}

// ── Headers to mirror from upstream ──
const MIRROR_HEADERS = [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'etag',
    'last-modified',
];

/**
 * GET /api/proxy-media?url=<encoded remote URL>
 *
 * Streams the upstream media through our origin so the browser sees it
 * as same-origin — no CORS block, real seeking via Range passthrough,
 * and a stable URL that survives reload (unlike session blobs).
 */
export async function GET(request: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(request, 'proxy-media', requestUserKey(request))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    const url = request.nextUrl.searchParams.get('url');

    if (!url) {
        return NextResponse.json({ error: 'Missing ?url= parameter' }, { status: 400 });
    }

    // GPU-APP-FIXES: a finished result on the user's OWN GPU. The browser names its configured machine
    // (address + token, the key-bag shape) in a header; only a ComfyUI /view link on exactly that machine
    // is fetched, with its token as a header, no redirects, live-site private network refused.
    const comfyKey = request.headers.get(COMFY_KEY_HEADER);
    if (comfyKey && !isAllowedHost(url)) return proxyComfyView(request, url, comfyKey);

    if (!isAllowedHost(url)) {
        console.warn('[proxy-media] Blocked non-allowlisted host:', url.slice(0, 80));
        return NextResponse.json({ error: 'Host not allowed' }, { status: 400 });
    }

    // BYOK fix (key-in-URL leak): a URL carrying ?key=<apiKey> means a key already leaked into
    // this request's query string (logged by Next/Vercel, visible in browser history/network
    // panel) before it even got here. Reject loudly instead of quietly forwarding it — keys
    // travel in headers/bodies only, never query strings. (The caller should download
    // server-side with a header and hand this route a key-free URL — see routeVideo().)
    if (new URL(url).searchParams.has('key')) {
        console.error('[proxy-media] Rejected URL carrying key= query param (BYOK leak guard):', url.slice(0, 80));
        return NextResponse.json(
            { error: 'URLs with a key= query parameter are not allowed — keys must never travel in a query string.' },
            { status: 400 },
        );
    }

    try {
        // Build upstream request — pass through Range header for seeking
        const upstreamHeaders: HeadersInit = {};
        const rangeHeader = request.headers.get('range');
        if (rangeHeader) {
            upstreamHeaders['Range'] = rangeHeader;
        }

        // Follow redirects (Veo URIs may redirect) — but every hop must stay on the allowlist.
        let upstream: Response | null = null;
        let hopUrl = url;
        for (let hop = 0; hop < 5; hop++) {
            if (!isAllowedHost(hopUrl)) {
                return NextResponse.json({ error: 'Redirect to a host that is not allowed' }, { status: 403 });
            }
            const res = await fetch(hopUrl, { headers: upstreamHeaders, redirect: 'manual' });
            const loc = res.headers.get('location');
            if (res.status >= 300 && res.status < 400 && loc) { hopUrl = new URL(loc, hopUrl).href; continue; }
            upstream = res;
            break;
        }
        if (!upstream) return NextResponse.json({ error: 'Too many redirects' }, { status: 502 });

        if (!upstream.ok && upstream.status !== 206) {
            console.error('[proxy-media] Upstream error:', upstream.status, url.slice(0, 80));
            return NextResponse.json(
                { error: `Upstream returned ${upstream.status}` },
                { status: upstream.status }
            );
        }

        return mediaResponse(upstream);
    } catch (err) {
        console.error('[proxy-media] Fetch error:', err);
        return NextResponse.json(
            { error: 'Failed to fetch upstream media' },
            { status: 502 }
        );
    }
}

/** A ComfyUI /view result from the machine named in the header — nothing else. */
async function proxyComfyView(request: NextRequest, url: string, comfyKey: string): Promise<Response> {
    const { baseUrl, token } = parseComfyKey(comfyKey);
    if (!isComfyViewUrl(url, baseUrl)) {
        console.warn('[proxy-media] Refused: not a /view link on the configured GPU');
        return NextResponse.json({ error: 'Only a finished result (/view) on your own GPU address can be fetched.' }, { status: 400 });
    }
    try {
        assertComfyAuthorized(baseUrl, token);
        await assertFetchableUrl(url);
    } catch (err) {
        if (err instanceof ComfyUnauthorizedPublicHostError || err instanceof BlockedUrlError) {
            return NextResponse.json({ error: err.message }, { status: 400 });
        }
        throw err;
    }
    // The token rides as a header; the access_token copy on the link is dropped (never sent twice, never logged).
    const upstreamUrl = new URL(url);
    upstreamUrl.searchParams.delete('access_token');
    const range = request.headers.get('range');
    try {
        const upstream = await fetch(upstreamUrl, { headers: comfyAuthHeaders(token, range ? { Range: range } : {}), redirect: 'manual' });
        if (!upstream.ok && upstream.status !== 206) {
            console.error('[proxy-media] GPU /view error:', upstream.status, upstreamUrl.origin);
            return NextResponse.json({ error: `Your GPU answered ${upstream.status} for this result` }, { status: upstream.status >= 400 ? upstream.status : 502 });
        }
        return mediaResponse(upstream, 'private, max-age=3600'); // a private GPU result: never a shared CDN copy
    } catch (err) {
        console.error('[proxy-media] GPU fetch error:', upstreamUrl.origin, err);
        return NextResponse.json({ error: `Could not reach your GPU at ${upstreamUrl.origin}` }, { status: 502 });
    }
}

/** Stream an upstream media answer back: mirrored headers, media types only, sandboxed. */
function mediaResponse(upstream: Response, cacheControl = 'public, max-age=3600, immutable'): Response {
    // Build response headers — mirror relevant upstream headers
    const responseHeaders = new Headers();
    for (const name of MIRROR_HEADERS) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
    }

    // Media only: anything else (HTML, SVG, JS) would run on storytown.us. Serve it as a download-only blob.
    const ct = (responseHeaders.get('content-type') || '').toLowerCase();
    const safeMedia = /^(image\/(png|jpe?g|webp|gif|avif)|video\/|audio\/|application\/octet-stream)/.test(ct);
    if (!safeMedia) responseHeaders.set('content-type', 'application/octet-stream');
    responseHeaders.set('X-Content-Type-Options', 'nosniff');
    responseHeaders.set('Content-Security-Policy', 'sandbox; default-src \'none\'');

    // Cache for 1 hour — these are generated videos, stable URLs
    responseHeaders.set('Cache-Control', cacheControl);

    // Stream the body through (don't buffer the whole file)
    const status = upstream.status === 206 ? 206 : 200;
    return new Response(upstream.body, {
        status,
        headers: responseHeaders,
    });
}
