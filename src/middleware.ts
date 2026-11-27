import { NextRequest, NextResponse } from 'next/server';
import { isPersonalMode } from '@/lib/personal-mode';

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
 * Applied to every response. CSP starts as report-only (Phase 1.3
 * will flip to enforcing after monitoring).
 */
const CSP_DIRECTIVES = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'self'",
    // Next.js needs inline/eval for hydration & streaming; tighten with nonces in Phase 2.4.
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.posthog.com https://static.cloudflareinsights.com https://models.storytown.us",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "worker-src 'self' blob:",
    // Local ComfyUI (Directives #68/#72, owner-approved): the browser talks to the
    // user's own server directly via Tailscale MagicDNS — never a raw IP (a re-IP
    // must not break the app). ComfyUI serves plain HTTP on 8188, and CSP schemes
    // don't cross-match, so both http://*.ts.net:8188 and https://*.ts.net (future
    // tailscale-serve TLS) are listed. http://localhost:* = dev.
    // t_e4209a44: a rented cloud GPU's ComfyUI is NOT on the owner's tailnet — it's
    // an arbitrary https host the user types into Settings → ComfyUI URL, and BOTH
    // the browser (comfyui-client.ts/comfyui-run.ts, direct render calls) and the
    // server (studio-bridge/manifests/comfyui.ts's asyncLifecycle, via /api/studio-bridge)
    // call it. CSP can't allowlist a host it doesn't know ahead of time, so the only
    // sound fix is `https:` (any https origin) in connect-src — this is SAFE here,
    // not a blanket exfil hole, because comfy-auth.ts's assertComfyAuthorized()
    // refuses (loudly, before any request) to call ANY https host that isn't
    // localhost/*.ts.net unless the user has set a bearer token for it; the public-
    // internet case this widens access to is already gated by that token, same as
    // every other BYOK provider's connect-src entry below being "the one host that
    // key reaches".
    "connect-src 'self' https://*.supabase.co https://*.posthog.com https://generativelanguage.googleapis.com https://api.openai.com https://api.anthropic.com https://*.fal.ai https://fal.run https://api.replicate.com https://api.elevenlabs.io https://api.klingai.com https://api.dev.runwayml.com https://static.cloudflareinsights.com https://*.ts.net http://*.ts.net:8188 http://localhost:* https:",
    // Report violations to our collector so we can observe before enforcing.
    // Browsers send a POST to this URL with the violation details.
    "report-uri /api/csp-report",
].join('; ');

const SECURITY_HEADERS: Record<string, string> = {
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-DNS-Prefetch-Control': 'on',
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    // Phase 1.3: flip to 'Content-Security-Policy' after monitoring
    'Content-Security-Policy-Report-Only': CSP_DIRECTIVES,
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
 *   /api/bridge-test     — connectivity diagnostic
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
    '/api/bridge-test',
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

    // Dev bypass (never on the live site). Still REPORT calls that would be refused live, so a
    // call site that forgot the token shows up in the dev log before it ships.
    if (process.env.AUTH_GUARD_BYPASS === 'true' && process.env.VERCEL_ENV !== 'production') {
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


export async function middleware(request: NextRequest) {
    // ── Origin lockdown (observe → enforce; never blocks unless armed) ──
    const blocked = originGate(request);
    if (blocked) return blocked;

    // ── API auth gate (Tier C — requires valid JWT on /api/* routes) ──
    const authBlocked = await apiAuthGate(request);
    if (authBlocked) return authBlocked;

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
