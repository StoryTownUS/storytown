/* ═══════════════════════════════════════════════════════════════
   Usage Recorder — Server-Side Supabase Insert

   Authoritative usage tracking. Called by respondWithUsage() and
   recordAICall() after each AI generation completes.

   Extracts the user's JWT from the NextRequest, creates an
   RLS-safe Supabase client, and inserts one usage_events row.

   Design:
   - Fire-and-forget (never blocks/delays the API response)
   - Fails silently (telemetry never crashes a generation)
   - Skips insert for unauthenticated (anon) requests
   - Uses the user's own token → RLS enforced → no service role needed
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, after } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export interface UsageInsert {
    channel: 'text' | 'image' | 'video' | 'audio';
    task: string;
    provider: string;
    model?: string;
    latencyMs?: number;
    units?: number;
    estimatedCost?: number;
    success?: boolean;
    error?: string;
    projectId?: string;
}

/**
 * Extract the user's JWT from a NextRequest.
 * Checks Authorization header first, then Supabase auth cookies.
 */
function extractToken(request: NextRequest): string | null {
    // 1. Authorization header (Bearer token sent by client fetches)
    const authHeader = request.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
        return authHeader.slice(7);
    }

    // 2. Supabase stores session in cookies for SSR
    // The cookie name follows: sb-<project-ref>-auth-token
    const cookies = request.cookies;
    for (const [name, cookie] of cookies) {
        if (name.startsWith('sb-') && name.endsWith('-auth-token')) {
            try {
                const parsed = JSON.parse(cookie.value);
                if (parsed?.access_token) return parsed.access_token;
            } catch { /* not JSON — skip */ }
        }
    }

    // 3. Supabase v2 stores in sb-<ref>-auth-token-code-verifier + sb-<ref>-auth-token
    // The access_token may be in a base64-encoded cookie chunk
    for (const [name, cookie] of cookies) {
        if (name.includes('auth-token') && cookie.value.startsWith('base64-')) {
            try {
                const decoded = Buffer.from(cookie.value.slice(7), 'base64').toString();
                const parsed = JSON.parse(decoded);
                if (parsed?.access_token) return parsed.access_token;
            } catch { /* skip */ }
        }
    }

    return null;
}

/**
 * Extract user ID from a JWT without full verification.
 * We only need the `sub` claim for the insert — RLS handles authorization.
 */
function extractUserId(token: string): string | null {
    try {
        const parts = token.split('.');
        if (parts.length !== 3) return null;
        const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
        return payload?.sub || null;
    } catch {
        return null;
    }
}

/**
 * Record a usage event to Supabase.
 * Returns a promise so callers (e.g. next/server `after()`) can
 * keep the serverless function alive until the write completes.
 *
 * @param request - The NextRequest (to extract auth token)
 * @param usage - The usage data to record
 */
export function recordUsageToSupabase(
    request: NextRequest | undefined | null,
    usage: UsageInsert,
): Promise<void> {
    // No request → no auth → skip
    if (!request) return Promise.resolve();

    // Check env vars exist
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) return Promise.resolve();

    const token = extractToken(request);
    if (!token) return Promise.resolve(); // Unauthenticated — skip silently

    const userId = extractUserId(token);
    if (!userId) return Promise.resolve();

    return insertRow(supabaseUrl, supabaseAnonKey, token, userId, usage, request)
        .catch((err) => {
            // Telemetry must never crash a generation
            console.warn('[usage-recorder] Insert failed (non-fatal):', (err as Error).message);
        });
}

async function insertRow(
    supabaseUrl: string,
    supabaseAnonKey: string,
    token: string,
    userId: string,
    usage: UsageInsert,
    request: NextRequest,
): Promise<void> {
    // Create an RLS-safe client with the user's token
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
    });

    // Prefer explicit projectId from caller, fall back to x-project-id header
    const projectId = usage.projectId ?? request.headers.get('x-project-id') ?? null;

    const { error } = await supabase.from('usage_events').insert({
        user_id: userId,
        channel: usage.channel,
        task: usage.task || 'general',
        provider: usage.provider,
        model: usage.model || usage.provider,
        latency_ms: usage.latencyMs || 0,
        units: usage.units || 1,
        est_cost: usage.estimatedCost ?? 0,
        success: usage.success ?? true,
        error: usage.error || null,
        project_id: projectId,
    });

    if (error) {
        console.warn('[usage-recorder] Supabase insert error:', error.message);
    }
}

/**
 * USAGE-BRAIN (owner 2026-11-11): THE one server door for a text/LLM call made through the Bridge `route()`
 * (the AD brain, its summary, continuity eye, room reader, chat). Writes the Settings → Usage row AFTER the
 * answer (`after()`), with the result's own cost (the manifest prices cached input). Call it as soon as the
 * maker answered — an empty or cut-off answer was paid too. A failed call (nothing billed) passes `cost: 0`,
 * `success: false`. Outside a request scope (tests) `after()` throws → write now. Never logs a key.
 */
export function recordTextUsage(
    request: NextRequest | undefined | null,
    u: { task: string; provider: string; channel?: UsageInsert['channel']; model?: string | null; cost?: number | null; latencyMs: number; success: boolean; error?: string; projectId?: string; units?: number },
): Promise<void> {
    const write = () => recordUsageToSupabase(request, {
        channel: u.channel ?? 'text', task: u.task, provider: u.provider, model: u.model || undefined,
        latencyMs: u.latencyMs, estimatedCost: u.cost ?? 0, success: u.success,
        ...(u.error ? { error: u.error.slice(0, 300) } : {}),
        ...(u.projectId ? { projectId: u.projectId } : {}),
        ...(u.units ? { units: u.units } : {}),
    });
    try {
        after(write);
        return Promise.resolve();
    } catch {
        return write();
    }
}
