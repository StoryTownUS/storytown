/* ═══════════════════════════════════════════════════════════════
   sign-in-check — "who is this token?" with THREE answers, never two.
   SERVER ONLY (route handlers).
   ───────────────────────────────────────────────────────────────
   rec-never-silent (owner GO 2026-12-01): when Node could not TALK to
   Supabase (fetch failed, destroyed HTTP/2 session…), "could not check"
   must never be answered like "not signed in" / "not allowed".
     { user }        — Supabase verified the token.
     { no, why }     — Supabase ANSWERED no (expired / bad token): a real 401.
     { unreachable } — could not reach the cloud (after ONE withCloudRetry).
   supabase-js RETURNS most errors ({ error: AuthRetryableFetchError }) —
   both the returned and the thrown kind are classified (cloud-retry.ts).
   ═══════════════════════════════════════════════════════════════ */

import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { isCloudConnectionError, withCloudRetry } from '@/lib/cloud-retry';

export type SignInCheck =
    | { user: User }
    | { no: true; why: string }
    | { unreachable: true; detail: string };

/** The plain words every "can't reach" answer carries (owner's wording). */
export const CLOUD_UNREACHABLE = "StoryTown can't reach the cloud right now";

const errText = (e: unknown): string => (e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e));

/** Verify `token` with Supabase. `sb` defaults to an anon client (tests pass their own). */
export async function checkSignIn(token: string, sb?: SupabaseClient): Promise<SignInCheck> {
    if (!token) return { no: true, why: 'not signed in' };
    let client = sb;
    if (!client) {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!url || !anon) return { unreachable: true, detail: 'the StoryTown cloud is not configured on this server' };
        client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    }
    const c = client;
    try {
        const user = await withCloudRetry('sign-in check', async () => {
            const { data, error } = await c.auth.getUser(token);
            // A RETURNED connection error is thrown so withCloudRetry tries once more (trap 1).
            if (error && isCloudConnectionError(error)) throw error;
            return error || !data.user?.id ? null : data.user;
        });
        return user ? { user } : { no: true, why: 'the sign-in was refused — sign in again' };
    } catch (e) {
        if (isCloudConnectionError(e)) return { unreachable: true, detail: errText(e) };
        throw e;
    }
}

/** 503 with plain words; `offline: true` lets a browser sender read it as "offline, keep it and retry". */
export function cloudUnreachableResponse(detail: string, extra: Record<string, unknown> = {}): NextResponse {
    return NextResponse.json({ ...extra, error: CLOUD_UNREACHABLE, detail, offline: true }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

/** The token's `email` claim, decoded WITHOUT verifying. Only ever used to pick error WORDING, never to grant access. */
export function unverifiedEmailClaim(token: string): string | null {
    try {
        const part = token.split('.')[1];
        if (!part) return null;
        const json = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as { email?: unknown };
        return typeof json.email === 'string' ? json.email.toLowerCase() : null;
    } catch {
        return null; // not a JWT → no claim (the caller answers the plain 404)
    }
}
