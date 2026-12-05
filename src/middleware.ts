import { NextRequest, NextResponse } from 'next/server';
import { isPersonalMode } from '@/lib/personal-mode';
import { PAGE_SESSION_COOKIE, PAGE_SESSION_GRACE_S } from '@/lib/page-session-cookie';

/* ─── Pipeline verification: 2026-06-28 ──────────────────────
 * Full CI/CD pipeline: branch protection → typecheck CI → auto-deploy
 * Verified: GitHub (StoryTownUS/story-town) → Vercel Pro
 * ──────────────────────────────────────────────────────────── */

/* ─── Origin lockdown ─────────────────────────────────────────
 * Cloudflare adds a Transform Rule that injects a secret header on
 * every proxied request. Middleware checks for it. Requests that
 * bypass Cloudflare (hitting *.vercel.app directly) won't have it
 * → 403.
 *
 * This protects:
 *   - cf-connecting-ip trust (rate limiting depends on it)
 *   - Cloudflare WAF / DDoS protection (can't be skipped)
 *   - Bot Fight Mode (can't be bypassed)
 *
 * SETUP:
 *   1. Generate a random secret: `openssl rand -hex 32`
 *   2. Add to Vercel env vars: CF_ORIGIN_SECRET=<secret>
 *   3. Cloudflare → Rules → Transform Rules → Modify Request Header:
 *      Action: Set static
 *      Header: x-origin-verify
 *      Value: <same secret>
 *      Apply to: All incoming requests
 *
 * FAIL-OPEN in dev: if CF_ORIGIN_SECRET is not set, the check is
 * skipped (local dev, preview deploys without the var).
 */
const ORIGIN_SECRET = process.env.CF_ORIGIN_SECRET;
const ORIGIN_HEADER = 'x-origin-verify';
// Lockdown only BLOCKS when explicitly armed. Until CF_ORIGIN_LOCKDOWN_ENFORCE
// is "true", a missing/mismatched header is LOGGED and ALLOWED (observe mode),
// so a Cloudflare misconfig can never 403 the whole site on deploy again.
const ORIGIN_ENFORCE = process.env.CF_ORIGIN_LOCKDOWN_ENFORCE === 'true';

/**
 * Returns a 403 response ONLY when lockdown is armed AND the request bypassed
 * Cloudflare (no matching secret header). Otherwise returns null (allow).
 * Observe mode logs the miss so you can confirm Cloudflare coverage before arming.
 */
function originGate(request: NextRequest): NextResponse | null {
    if (!ORIGIN_SECRET) return null;                                   // unconfigured → skip
    if (request.headers.get(ORIGIN_HEADER) === ORIGIN_SECRET) return null; // verified → allow
    if (!ORIGIN_ENFORCE) {
        console.warn(
            `[origin-lockdown] OBSERVE: missing/mismatched ${ORIGIN_HEADER} — allowing. ` +
            `host=${request.headers.get('host')} path=${request.nextUrl.pathname}`,
        );
        return null;                                                   // observe → allow
    }
    return new NextResponse('Forbidden', {
        status: 403,
        headers: { 'Content-Type': 'text/plain' },
    });
}

/* ─── Security headers ────────────────────────────────────────
 * Applied to every response. CSP is ENFORCED (owner 2026-11-27, security-hardening-2) and a STRICTER copy
 * (no bare `https:` in connect-src) is sent as Report-Only so the reports keep teaching us which hosts the
 * browser really calls. KILL SWITCH: CSP_ENFORCE=false (Vercel env) → only the report-only header is sent
 * (the old behaviour), so a page the shield breaks can be fixed with one env flip + redeploy.
 */
// Hosts the BROWSER itself fetches (not the server): Supabase (REST + realtime wss), PostHog, the BYOK maker
// APIs it calls direct, maker result CDNs (same list as /api/proxy-media ALLOWED_HOSTS), ffmpeg.wasm core
// (unpkg, compose-grade / compose-merge), the user's own ComfyUI (tailnet / localhost, http + ws).
const CONNECT_KNOWN = [
    "'self'", 'data:', 'blob:',
    'https://*.supabase.co', 'wss://*.supabase.co', 'https://*.posthog.com', 'https://static.cloudflareinsights.com',
    'https://generativelanguage.googleapis.com', 'https://storage.googleapis.com', 'https://api.openai.com', 'https://api.anthropic.com',
    'https://*.fal.ai', 'https://fal.run', 'https://*.fal.run', 'https://*.fal.media', 'https://fal.media', 'https://api.replicate.com', 'https://*.replicate.delivery',
    'https://api.elevenlabs.io', 'https://api.klingai.com', 'https://api.dev.runwayml.com', 'https://*.bfl.ai', 'https://*.worldlabs.ai',
    'https://d3u0tzju9qaucj.cloudfront.net', 'https://dnznrvs05pmza.cloudfront.net', 'https://storage.cdn-luma.com',
    'https://unpkg.com', 'https://challenges.cloudflare.com',
    // OpenTimestamps calendars (authorship stamps, browser-side) — bare hosts, a *. wildcard never matches the apex.
    'https://*.calendar.opentimestamps.org', 'https://*.pool.opentimestamps.org', 'https://*.eternitywall.com',
    'https://*.ts.net', 'wss://*.ts.net', 'http://*.ts.net:8188', 'ws://*.ts.net:8188', 'http://localhost:*', 'ws://localhost:*',
];
function cspDirectives(strict: boolean): string {
    return [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'self'",
        "form-action 'self'",
        // Next.js needs inline/eval for hydration & streaming (nonces = a later job). 'wasm-unsafe-eval': c2pa-web,
        // onnxruntime, ffmpeg.wasm. blob:: ffmpeg.wasm's worker importScripts() its core from a blob: URL (toBlobURL).
        // challenges.cloudflare.com: the Turnstile robot check at sign-up.
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://*.posthog.com https://static.cloudflareinsights.com https://models.storytown.us https://challenges.cloudflare.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' data: blob: https:",
        "worker-src 'self' blob:",
        // Turnstile's widget iframe; WorldLabs' Marble viewer (Step Inside, worldUrl = marble.worldlabs.ai).
        "frame-src 'self' https://challenges.cloudflare.com https://marble.worldlabs.ai",
        // A rented cloud GPU's ComfyUI is an arbitrary https host the user types (t_e4209a44), so the ENFORCED copy
        // keeps bare `https:` — safe because comfy-auth.ts assertComfyAuthorized() refuses any non-tailnet/localhost
        // https host without the user's bearer token. The strict (report-only) copy drops it to learn the real list.
        `connect-src ${CONNECT_KNOWN.join(' ')}${strict ? '' : ' https:'}`,
        "report-uri /api/csp-report",
    ].join('; ');
}

const CSP_ENFORCED = process.env.CSP_ENFORCE !== 'false';

const SECURITY_HEADERS: Record<string, string> = {
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-DNS-Prefetch-Control': 'on',
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    ...(CSP_ENFORCED
        ? { 'Content-Security-Policy': cspDirectives(false), 'Content-Security-Policy-Report-Only': cspDirectives(true) }
        : { 'Content-Security-Policy-Report-Only': cspDirectives(false) }),
    // Permissions Policy — disable features we never use. The microphone IS used (the AD's mic:
    // Whisper + browser dictation), so it's allowed for our own pages only ("self"). Blocking it
    // here made the browser refuse silently — no "Allow" prompt ever appeared (2026-10-15).
    'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(), interest-cohort=()',
};

function applySecurityHeaders(response: NextResponse): void {
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
        response.headers.set(key, value);
    }
}

/* ─── Hostname routing ────────────────────────────────────────
 * www.storytown.us / storytown.us → /landing (marketing page)
 * app.storytown.us               → / (the app, unchanged)
 * localhost                       → / (dev mode, app by default)
 *
 * Public marketing pages live physically under src/app/landing/*
 * but are served at clean top-level URLs.
 */
const PUBLIC_PAGES = ['/api-keys', '/letter', '/bill-of-rights', '/privacy', '/faq', '/credits', '/history', '/terms', '/verify', '/learn'];

/* ─── API Auth Gate ───────────────────────────────────────────
 * Requires a valid Supabase JWT on all /api/* routes except
 * read-only/public ones. This is the Tier C auth guard from WO-004.
 *
 * Exempt routes (no auth required):
 *   /api/capabilities   — read-only config check
 *   /api/providers       — read-only provider list
 *   /api/dev/*           — already gated by NODE_ENV in route code
 *
 * FAIL-OPEN in dev: if AUTH_GUARD_BYPASS=true or Supabase is not
 * configured, the check is skipped.
 *
 * OBSERVE → ENFORCE: like origin lockdown, this gate only BLOCKS when
 * explicitly armed (AUTH_GUARD_ENFORCE="true"). Until then a missing or
 * invalid token is LOGGED and ALLOWED, so a deploy can never 401 the whole
 * API before every client call site is confirmed to send the JWT. Arm only
 * after a clean observe window shows zero unexpected misses.
 */
const AUTH_EXEMPT_PREFIXES = [
    '/api/capabilities',
    '/api/dev/',
    '/api/csp-report',   // Browser-sent CSP violation reports (not user-initiated)
    '/api/billing/webhook', // Stripe calls it (no user); the route checks the Stripe SIGNATURE instead (Job 54)
    '/api/observability/',  // Owner-only (AD-O1b): the route verifies the token itself and answers EVERYONE else a plain 404 (a 401 here would confirm it exists)
    '/api/authorship/upgrade-stamps', // Vercel Cron (no user): the route checks CRON_SECRET or the owner itself, else 401
    '/api/report',           // REPORTS-A: signed-out users may file bug/error reports too (keyed by IP); the route does its own per-user/IP rate limiting
];
// Armed on the live site by default (owner 2026-11-01, security audit: the gate had been in log-only mode
// since it was written, so every /api route answered anonymous callers). Explicit `false` disarms.
const AUTH_ENFORCE = process.env.AUTH_GUARD_ENFORCE === 'true'
    || (process.env.VERCEL_ENV === 'production' && process.env.AUTH_GUARD_ENFORCE !== 'false');

function isAuthExempt(pathname: string): boolean {
    return AUTH_EXEMPT_PREFIXES.some(prefix => pathname.startsWith(prefix));
}

/** Block (401) only when armed; otherwise log the miss and allow through. */
function authMiss(reason: string, pathname: string): NextResponse | null {
    if (!AUTH_ENFORCE) {
        console.warn(`[auth-gate] OBSERVE: ${reason} — allowing. path=${pathname}`);
        return null;
    }
    return NextResponse.json(
        { error: 'Authentication required', details: reason },
        { status: 401 },
    );
}

async function apiAuthGate(request: NextRequest): Promise<NextResponse | null> {
    const pathname = request.nextUrl.pathname;

    // Only gate /api/* routes
    if (!pathname.startsWith('/api/')) return null;

    // Skip exempt routes
    if (isAuthExempt(pathname)) return null;

    // Personal mode (personal-mode.ts): one local user, no login — nothing to check.
    if (isPersonalMode()) return null;

    // Dev bypass (never on any Vercel deployment, never in a production build — auth-guard.ts authBypassAllowed). Still REPORT calls that would be refused live, so a
    // call site that forgot the token shows up in the dev log before it ships.
    if (process.env.AUTH_GUARD_BYPASS === 'true' && !process.env.VERCEL && process.env.NODE_ENV !== 'production') {
        if (!request.headers.get('authorization')?.startsWith('Bearer ')) {
            console.warn(`[auth-gate] DEV: would refuse live (no login token) path=${pathname}`);
        }
        return null;
    }

    // Check for Authorization header
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
        return authMiss('Missing Authorization header', pathname);
    }

    const token = authHeader.slice(7);

    // Supabase URL required for JWKS endpoint
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
        // Supabase not configured → allow (local dev)
        return null;
    }

    try {
        // Local JWT verification — no per-request network call.
        // JWKS is fetched once from Supabase and cached in memory.
        const { verifyJWT } = await import('@/lib/jwt-verify');
        const result = await verifyJWT(token);

        if (!result.valid) {
            return authMiss(`JWT: ${result.reason}`, pathname);
        }

        // ── Success signal (observe mode only) ──────────────────────────
        // Critical for arming safety: observe mode must prove the happy
        // path works, not just log failures. Without this, a verifier
        // that rejects 100% of valid tokens looks identical to a working
        // one (both show OBSERVE misses, everything allowed through).
        // Arming criterion: "we see verified-ok AND only genuine misses."
        // Remove this logging once the gate is armed and stable.
        if (!AUTH_ENFORCE) {
            console.log(
                `[auth-gate] OBSERVE: verified ok user=${result.sub.slice(0, 8)}… path=${pathname}`,
            );
        }

        // Valid user — allow through
        return null;
    } catch (err) {
        console.error('[auth-gate] JWT verification error:', err);
        // Armed: fail CLOSED — an unverifiable token is not a login. (Was fail-open.)
        return authMiss(`JWT verification error: ${(err as Error)?.message ?? 'unknown'}`, pathname);
    }
}

/* ─── Developer / owner pages (security hardening 2026-11-27) ──────────
 * On production, /dev/* and /observability* answer a plain 404 to anyone not signed in (no genuine
 * st-page-session token — page-session-cookie.ts). Page level only: the owner checks in the API routes stay.
 */
function isPrivatePagePath(pathname: string): boolean {
    return pathname === '/dev' || pathname.startsWith('/dev/') || pathname.startsWith('/observability');
}

async function privatePageGate(request: NextRequest): Promise<NextResponse | null> {
    if (process.env.VERCEL_ENV !== 'production' || !isPrivatePagePath(request.nextUrl.pathname)) return null;
    const token = request.cookies.get(PAGE_SESSION_COOKIE)?.value;
    if (token) {
        try {
            const { verifyJWT } = await import('@/lib/jwt-verify');
            if ((await verifyJWT(token, { clockToleranceS: PAGE_SESSION_GRACE_S })).valid) return null;
        } catch { /* any doubt → 404 */ }
    }
    return new NextResponse('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
}

export async function middleware(request: NextRequest) {
    // ── Origin lockdown (observe → enforce; never blocks unless armed) ──
    const blocked = originGate(request);
    if (blocked) return blocked;

    // ── API auth gate (Tier C — requires valid JWT on /api/* routes) ──
    const authBlocked = await apiAuthGate(request);
    if (authBlocked) return authBlocked;

    // ── /dev/* and /observability* pages: signed-in only on production ──
    const pageBlocked = await privatePageGate(request);
    if (pageBlocked) return pageBlocked;

    const hostname = request.headers.get('host') || '';
    const pathname = request.nextUrl.pathname;

    // Clean public-page URLs → /landing/* (any host)
    if (PUBLIC_PAGES.includes(pathname) || pathname.startsWith('/history/') || pathname.startsWith('/learn/')) {
        const url = request.nextUrl.clone();
        url.pathname = `/landing${pathname}`;
        const response = NextResponse.rewrite(url);
        applySecurityHeaders(response);
        return response;
    }

    // Only the root path is host-rewritten for the marketing domain
    if (pathname !== '/') {
        const response = NextResponse.next();
        applySecurityHeaders(response);
        return response;
    }

    const isMarketingDomain =
        hostname === 'storytown.us' ||
        hostname === 'www.storytown.us' ||
        hostname.startsWith('storytown.us:');

    if (isMarketingDomain) {
        const url = request.nextUrl.clone();
        url.pathname = '/landing';
        const response = NextResponse.rewrite(url);
        applySecurityHeaders(response);
        return response;
    }

    // All other domains (app.storytown.us, localhost) → serve app as-is
    const response = NextResponse.next();
    applySecurityHeaders(response);
    return response;
}

export const config = {
    // Match all paths so security headers + origin lock apply everywhere.
    // Exclude static assets and Next.js internals for performance.
    matcher: [
        '/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot)).*)',
        // API paths are ALWAYS gated, even when they end in .png/.jpg (e.g. /api/project/media/x.png).
        '/api/:path*',
    ],
};
