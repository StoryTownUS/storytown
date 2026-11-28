/* ─── Story Town — Distributed Rate Limiter ─── */
/* Per-route, sliding-window rate limiting via Upstash Redis.
 *
 * DESIGN DECISIONS:
 * - Upstash Redis (HTTP-based, serverless) — correct under Vercel's stateless,
 *   horizontally-scaled functions. In-memory counters would silently not hold.
 * - Per-route helper, not middleware — routes already resolve Supabase sessions,
 *   so we can key on userId where available and fall back to IP where we can't.
 * - Fail-open — if Redis is unreachable or unconfigured, requests pass through. Unreachable = LOUD: one line to
 *   #app-errors per server instance per 6 h (speedLimiterAlarm).
 *   Post-BYOK the threat is endpoint hammering (Vercel bill), not provider bill.
 * - Cost-weighted limits — video/image generation is expensive, chat/LLM cheap.
 * - TRANSIENT 429 ONLY — sliding window throttles abuse safely. No permanent
 *   flags; humans hit rate limits (double-clicks, retry loops, power users).
 *   The window resets naturally. Persistent abusers can be handled at the
 *   Vercel Firewall / WAF level, not in application code.
 *
 * ENV VARS (infrastructure, not provider keys — BYOK-compliant):
 *   Vercel KV integration (auto-created):
 *     KV_REST_API_URL    — from Vercel dashboard → Storage → Upstash
 *     KV_REST_API_TOKEN  — from Vercel dashboard → Storage → Upstash
 *   Standalone Upstash (also accepted):
 *     UPSTASH_REDIS_REST_URL   — from Upstash console
 *     UPSTASH_REDIS_REST_TOKEN — from Upstash console
 */

import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
// A cycle on purpose (discord-server reads getRedisOrNull from here); both are used only at call time.
import { sendErrorReport } from '@/lib/reports/discord-server';
import { APP_VERSION } from '@/lib/version';

/* ── Route-specific limits (sliding window) ─────────────────────
 * Cost-weighted: expensive operations get tighter windows.
 * Sliding window is fairer than fixed window (no burst-at-boundary).
 */
export type RateLimitedRoute =
    | 'generate-video'
    | 'generate-image'
    | 'bible-auto-roll'
    | 'chat'
    | 'lab'
    | 'enhance-shot-prompt'
    | 'analyze-mood-board'
    | 'condense-screenplay'
    | 'claim-sign'
    | 'report-bug'
    | 'report-error'
    | 'studio-bridge'
    | 'transcribe'
    | 'extract'
    | 'tts'
    | 'worldlabs'
    | 'proxy-media';

const ROUTE_LIMITS: Record<RateLimitedRoute, { requests: number; window: `${number}${'s' | 'm' | 'h' | 'd'}` }> = {
    'generate-video':      { requests: 10,  window: '1m' },   // most expensive
    'generate-image':      { requests: 30,  window: '1m' },   // expensive
    'bible-auto-roll':     { requests: 5,   window: '1m' },   // batched — each call = many images
    'chat':                { requests: 60,  window: '1m' },   // LLM — cheap but chattable
    'lab':                 { requests: 20,  window: '1m' },   // experimental — moderate
    'enhance-shot-prompt': { requests: 60,  window: '1m' },   // LLM text — cheap
    'analyze-mood-board':  { requests: 10,  window: '1m' },   // vision — moderate
    'condense-screenplay': { requests: 10,  window: '1m' },   // LLM — moderate
    'claim-sign':          { requests: 120, window: '1m' },   // Content Credentials: one per exported file (batch downloads)
    'report-bug':          { requests: 5,   window: '10m' },  // REPORTS-A: a user filing the same bug repeatedly is abuse, not help
    'report-error':        { requests: 30,  window: '1m' },   // REPORTS-A: automatic error reports can fire in a loop (retry storms)
    // Security hardening 2026-11-27 — GENEROUS per-user ceilings (abuse only; normal work never gets near them).
    'studio-bridge':       { requests: 120, window: '1m' },   // every bridge job (AD batches fan out)
    'transcribe':          { requests: 30,  window: '1m' },   // Whisper: mic + imports
    'extract':             { requests: 60,  window: '1m' },   // extract-bibles / -document / -entities-v2 / -pdf-text share one bucket
    'tts':                 { requests: 60,  window: '1m' },   // voice lines (a scene read-through)
    'worldlabs':           { requests: 30,  window: '1m' },   // Marble submit + resume polls
    'proxy-media':         { requests: 1200, window: '1m' },  // media playback: thumbnails + Range seeks on a busy timeline
};

/* ── Redis + Limiter singletons (module-scoped, survives warm instances) ── */
let redis: Redis | null = null;
const limiters = new Map<string, Ratelimit>();

function getRedis(): Redis | null {
    if (redis) return redis;
    // Vercel KV integration creates KV_REST_API_* env vars;
    // standalone Upstash creates UPSTASH_REDIS_REST_* env vars.
    // Accept either.
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return null;
    redis = new Redis({ url, token });
    return redis;
}

/**
 * The same Redis client `rateLimit()` uses, for callers that need Redis for something other
 * than a sliding-window limiter (e.g. REPORTS-A's error de-dupe store). Returns null when
 * Redis isn't configured — callers must have a non-Redis fallback (a module-level Map works
 * on one server; see src/lib/reports/MAP.md for the trap).
 */
export function getRedisOrNull(): Redis | null {
    return getRedis();
}

function getLimiter(route: RateLimitedRoute): Ratelimit | null {
    const r = getRedis();
    if (!r) return null;

    const existing = limiters.get(route);
    if (existing) return existing;

    const config = ROUTE_LIMITS[route];
    const limiter = new Ratelimit({
        redis: r,
        limiter: Ratelimit.slidingWindow(config.requests, config.window),
        prefix: `storytown:rl:${route}`,
        analytics: true,  // Upstash dashboard analytics
    });
    limiters.set(route, limiter);
    return limiter;
}

/* ── Client IP resolution ──
 * Behind Cloudflare → Vercel, the header priority is:
 *   1. cf-connecting-ip   — Cloudflare sets this to the REAL client IP
 *   2. x-real-ip          — some proxies set this
 *   3. x-forwarded-for    — first hop (may be Cloudflare edge IP, not client)
 *
 * IMPORTANT: x-forwarded-for on Cloudflare→Vercel contains Cloudflare edge
 * IPs, NOT the end user's IP. Using it for rate limiting would bucket all
 * users behind a Cloudflare PoP together. cf-connecting-ip is the correct
 * header for per-user rate limiting behind Cloudflare.
 */
export function getClientIp(req: Request): string {
    // Cloudflare's real client IP — always prefer this
    const cfIp = req.headers.get('cf-connecting-ip');
    if (cfIp) return cfIp.trim();

    // Fallback: x-real-ip (some proxy setups)
    const realIp = req.headers.get('x-real-ip');
    if (realIp) return realIp.trim();

    // Last resort: x-forwarded-for first hop
    const forwarded = req.headers.get('x-forwarded-for');
    if (forwarded) {
        const first = forwarded.split(',')[0].trim();
        if (first) return first;
    }

    return '0.0.0.0';  // unknown — all share one bucket (rare on Vercel)
}

/** The signed-in user's id (`sub`) from the Bearer token, for per-user limits — or null (rateLimit then keys on IP).
 *  Decoded, not verified: middleware.ts already verified this token on the live site; here it only names a bucket. */
export function requestUserKey(req: Request): string | null {
    const auth = req.headers.get('authorization');
    if (!auth?.startsWith('Bearer ')) return null;
    try {
        const part = auth.slice(7).split('.')[1];
        const sub = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))?.sub;
        return typeof sub === 'string' && sub ? `user:${sub}` : null;
    } catch {
        return null;
    }
}

export interface RateLimitResult {
    /** True if the request should be rejected (429) */
    limited: boolean;
    /** Remaining requests in the current window */
    remaining?: number;
    /** Unix timestamp (ms) when the window resets */
    reset?: number;
}

/**
 * Check rate limit for a specific route.
 *
 * Returns a transient 429 if the sliding window is exceeded.
 * The window resets naturally — no permanent flags, no bans.
 * Humans hit rate limits (double-clicks, retries, power users).
 *
 * @param req - The incoming request (used for IP extraction)
 * @param route - Which route tier to apply
 * @param userId - Supabase user ID if available; falls back to client IP
 * @returns RateLimitResult — check `.limited` to decide whether to 429
 *
 * FAIL-OPEN: returns { limited: false } if Redis is unconfigured or unreachable.
 */
export async function rateLimit(
    req: Request,
    route: RateLimitedRoute,
    userId?: string | null,
): Promise<RateLimitResult> {
    const limiter = getLimiter(route);
    if (!limiter) return { limited: false };  // no Redis → pass through

    const identifier = userId || getClientIp(req);

    try {
        const result = await limiter.limit(identifier);
        return {
            limited: !result.success,
            remaining: result.remaining,
            reset: result.reset,
        };
    } catch (err) {
        // Fail-open: Redis blip shouldn't lock out users — but LOUD (live 2026-11-23: the database was gone, 7×/h, nobody noticed).
        const said = (err instanceof Error ? err.message : String(err)).replace(/https?:\/\/\S+/g, '[address]'); // never the URL / token
        console.warn(`[RATE-LIMIT] Redis error on ${route}, failing open:`, said);
        speedLimiterAlarm(req);
        return { limited: false };
    }
}

/* ── The alarm: ONE plain line to #app-errors (the app's own reporter, reports/discord-server sendErrorReport),
 *    at most once per server instance per ALARM_EVERY_MS. Never the URL or token. ── */
export const SPEED_LIMITER_ALARM = "The speed limiter can't reach its database (Upstash) — requests are not limited. Check Vercel → Storage.";
export const ALARM_EVERY_MS = 6 * 60 * 60_000;
let lastAlarmAt = Number.NEGATIVE_INFINITY;
// ponytail: per-instance memory; each warm serverless instance may say it once per 6 h. A shared store is the dead one.
function speedLimiterAlarm(req: Request): void {
    const now = Date.now();
    if (now - lastAlarmAt < ALARM_EVERY_MS) return;
    lastAlarmAt = now;
    const timeUtc = new Date(now).toISOString();
    void sendErrorReport({
        message: SPEED_LIMITER_ALARM, source: 'rate-limit',
        context: { version: APP_VERSION, screen: 'other', browser: 'server', timeUtc, timeLocal: timeUtc },
        host: req.headers.get('host') || '(unknown)',
    })
        .catch((e) => console.error(`[RATE-LIMIT] ${SPEED_LIMITER_ALARM} — and the alarm could not reach #app-errors:`, e instanceof Error ? e.message : e));
}
export function _resetSpeedLimiterAlarmForTests(): void { lastAlarmAt = Number.NEGATIVE_INFINITY; }
