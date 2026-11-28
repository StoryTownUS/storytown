/* ═══════════════════════════════════════════════════════════════
   JWT Verifier — Local signature verification (no network per-request)

   Uses jose to verify Supabase JWTs locally:
     - ES256: Fetches JWKS once from Supabase, caches the keyset
     - Verifies signature, exp, aud locally — zero network on hot path
     - Falls back gracefully if JWKS fetch fails

   This replaces the previous supabase.auth.getUser(token) call which
   made a network request to Supabase on EVERY /api/* request.

   Usage:
     const result = await verifyJWT(token);
     if (!result.valid) return null; // invalid token
     const userId = result.sub;     // guaranteed string
   ═══════════════════════════════════════════════════════════════ */

import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { ourSupabaseHosts } from './supabase-ref';

/** Every `iss` our own project can put in a token: https://<host>/auth/v1 for each address that serves it. */
export function allowedIssuers(): string[] {
    return ourSupabaseHosts().map((h) => `https://${h.trim()}/auth/v1`);
}

type VerifySuccess = { valid: true; sub: string; payload: JWTPayload };
type VerifyFailure = { valid: false; reason: string };
export type VerifyResult = VerifySuccess | VerifyFailure;

/* ─── JWKS cache (module-level singleton) ─── */

let _jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJWKS(): ReturnType<typeof createRemoteJWKSet> | null {
    if (_jwks) return _jwks;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!supabaseUrl) return null;

    // Supabase publishes JWKS at /auth/v1/.well-known/jwks.json
    const jwksUrl = new URL('/auth/v1/.well-known/jwks.json', supabaseUrl);
    _jwks = createRemoteJWKSet(jwksUrl);
    // jose defaults handle JWKS caching and rotation recovery.
    // On unknown kid → re-fetches automatically.

    return _jwks;
}

/**
 * Verify a Supabase JWT locally using the project's JWKS endpoint.
 * No network call per-request — JWKS is fetched once and cached.
 *
 * Returns { valid: true, sub: userId } on success.
 * Returns { valid: false, reason } on failure.
 */
export async function verifyJWT(token: string, opts: { clockToleranceS?: number } = {}): Promise<VerifyResult> {
    const jwks = getJWKS();
    if (!jwks) {
        return { valid: false, reason: 'Supabase URL not configured' };
    }

    try {
        const { payload } = await jwtVerify(token, jwks, {
            // Supabase sets aud to "authenticated" for logged-in users
            audience: 'authenticated',
            // Only tokens minted by OUR Supabase project's auth server, under ANY of its addresses
            // (the vanity name AND the permanent <ref>.supabase.co, which Supabase still writes into
            // `iss`). Checking only the env URL refused every live login after the v2.5.1 vanity switch.
            issuer: allowedIssuers(),
            // Accept up to 30 seconds of clock skew (the page gate passes a wider window: page-session-cookie.ts)
            clockTolerance: opts.clockToleranceS ?? 30,
        });

        const sub = payload.sub;
        if (!sub) {
            return { valid: false, reason: 'Token missing sub claim' };
        }

        return { valid: true, sub, payload };
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown verification error';
        return { valid: false, reason: message };
    }
}
