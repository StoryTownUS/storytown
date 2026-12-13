/* ═══════════════════════════════════════════════════════════════
   Usage Recorder — Server-Side Supabase Insert

   Authoritative usage tracking. Called by respondWithUsage() and
   recordAICall() after each AI generation completes.

   Extracts the user's JWT from the NextRequest, creates an
   RLS-safe Supabase client, and inserts one usage_events row.

   Design:
   - Fire-and-forget (never blocks/delays the API response)
   - Never crashes a generation, and NEVER drops a row silently (COST RECORDS NEVER VANISH,
     owner 2026-12-01, docs/usage-recording.md): retried on a fresh connection (withCloudRetry),
     a failure is noted loud (noteCloudRecordFailure('usage') → the director's Bell), the row is
     kept in the server outbox and re-sent, and the browser can pull it (GET /api/usage/record).
   - Every row carries its own `id` (uuid) → a re-send can never bill twice (primary key).
   - Skips insert for unauthenticated (anon) requests
   - Uses the user's own token → RLS enforced → no service role needed
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { withCloudRetry, cloudFetch, isCloudConnectionError, noteCloudRecordFailure, noteCloudRecordOk } from '@/lib/cloud-retry';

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
            } catch { /* not JSON — not a session cookie, look at the next one (no row is lost) */ }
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
            } catch { /* not a base64 JSON session — look at the next cookie (no row is lost) */ }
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
        return null; // not a readable JWT → anonymous here (the caller skips; no account to bill)
    }
}

/** One `usage_events` row as inserted. `id` + `created_at` are set when the call is recorded: a late re-send lands
 *  at the call's real time, and a second insert of the same id is refused by the primary key (never billed twice). */
export interface UsageRow {
    id: string;
    created_at: string;
    user_id: string;
    channel: UsageInsert['channel'];
    task: string;
    provider: string;
    model: string;
    latency_ms: number;
    units: number;
    est_cost: number;
    success: boolean;
    error: string | null;
    project_id: string | null;
}

/** Postgres "unique violation": this row id is already in usage_events = already saved. */
export const ALREADY_SAVED = '23505';

function cloudEnv(): { url: string; anon: string } | null {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return url && anon ? { url, anon } : null;
}

/**
 * Record a usage event to Supabase.
 * Returns a promise so callers (e.g. next/server `after()`) can
 * keep the serverless function alive until the write completes.
 * It never rejects: a row that could not be saved is noted loud and kept (see header).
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
    const env = cloudEnv();
    if (!env) return Promise.resolve();

    const token = extractToken(request);
    if (!token) return Promise.resolve(); // Unauthenticated — no account to bill (the browser ledger has the call)

    const userId = extractUserId(token);
    if (!userId) return Promise.resolve();

    const row: UsageRow = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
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
        // Prefer explicit projectId from caller, fall back to x-project-id header
        project_id: usage.projectId ?? request.headers.get('x-project-id') ?? null,
    };
    return saveUsageRow(env, token, row).then(
        () => noteCloudRecordOk('usage'),
        (err: unknown) => keepForLater(row, token, err),
    );
}

/** ONE insert, retried once on a fresh connection when the cloud can't be reached. Throws on any failure. */
async function saveUsageRow(env: { url: string; anon: string }, token: string, row: UsageRow): Promise<void> {
    await withCloudRetry(`usage row (${row.task})`, async (attempt) => {
        const fresh = cloudFetch(attempt);
        const supabase = createClient(env.url, env.anon, {
            global: { headers: { Authorization: `Bearer ${token}` }, ...(fresh ? { fetch: fresh } : {}) },
            auth: { persistSession: false, autoRefreshToken: false },
        });
        const { error } = await supabase.from('usage_events').insert(row);
        if (error && error.code !== ALREADY_SAVED) throw Object.assign(new Error(error.message), { code: error.code, details: error.details });
    });
}

/* ─── The server outbox: rows the cloud didn't take yet ───
   ponytail: in memory on globalThis — it survives ONLY while this server process lives (a dev server restart or a
   Vercel instance ending loses it). The durable copy is the browser's: GET /api/usage/record hands these rows to
   the signed-in director's browser (src/lib/usage-outbox.ts), which keeps them in localStorage until saved. */

interface WaitingUsage { row: UsageRow; token: string; refused: string | null }
const OUTBOX_MAX = 500;
const RETRY_FIRST_MS = 5_000;
const RETRY_MAX_MS = 300_000;
const OUTBOX_KEY = '__storytownUsageOutbox';
type Outbox = { rows: Map<string, WaitingUsage>; round: number; timer: ReturnType<typeof setTimeout> | null };
const go = globalThis as unknown as Record<string, Outbox | undefined>;
const outbox: Outbox = go[OUTBOX_KEY] ?? (go[OUTBOX_KEY] = { rows: new Map(), round: 0, timer: null });

function keepForLater(row: UsageRow, token: string, err: unknown): void {
    const msg = err instanceof Error ? err.message : String(err);
    const offline = isCloudConnectionError(err);
    const reason = offline
        ? `StoryTown can't reach the cloud — the ${row.task} cost row is kept and re-sent when it's back (${msg})`
        : `the cloud refused the ${row.task} cost row (${msg}) — kept so your browser can try with your own sign-in`;
    console.error('[usage-recorder]', reason);
    noteCloudRecordFailure('usage', reason);
    outbox.rows.set(row.id, { row, token, refused: offline ? null : msg });
    if (outbox.rows.size > OUTBOX_MAX) {
        const dropped = outbox.rows.size - OUTBOX_MAX;
        for (const id of [...outbox.rows.keys()].slice(0, dropped)) outbox.rows.delete(id); // oldest go, newest kept
        const line = `${dropped} cost row(s) were dropped from the server's waiting list (more than ${OUTBOX_MAX} waiting) — the cloud has been unreachable too long`;
        console.error('[usage-recorder]', line);
        noteCloudRecordFailure('usage', line);
    }
    if (offline) scheduleRetry();
}

function scheduleRetry(): void {
    if (outbox.timer) return;
    const wait = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** outbox.round);
    outbox.timer = setTimeout(() => { outbox.timer = null; void retryWaitingUsage(); }, wait);
    (outbox.timer as { unref?: () => void }).unref?.();
}

/** Re-send every waiting row once (serially). Stops at the first "can't reach" and backs off. Exported for tests. */
export async function retryWaitingUsage(): Promise<{ saved: number; left: number }> {
    const env = cloudEnv();
    let saved = 0;
    if (!env) return { saved, left: outbox.rows.size };
    for (const [id, w] of [...outbox.rows]) {
        if (w.refused) continue; // a real "no" with this token — only the browser (its own fresh sign-in) tries it again
        try {
            await saveUsageRow(env, w.token, w.row);
            outbox.rows.delete(id);
            saved += 1;
            noteCloudRecordOk('usage');
        } catch (e) {
            if (isCloudConnectionError(e)) {
                outbox.round += 1;
                scheduleRetry();
                return { saved, left: outbox.rows.size };
            }
            w.refused = e instanceof Error ? e.message : String(e);
            const line = `the cloud refused a waiting ${w.row.task} cost row (${w.refused}) — kept so your browser can try with your own sign-in`;
            console.error('[usage-recorder]', line);
            noteCloudRecordFailure('usage', line);
        }
    }
    outbox.round = 0;
    return { saved, left: outbox.rows.size };
}

/** The signed-in user's waiting rows (no tokens) — what GET /api/usage/record hands to their browser. */
export function waitingUsageRows(userId: string): UsageRow[] {
    return [...outbox.rows.values()].filter((w) => w.row.user_id === userId).map((w) => ({ ...w.row }));
}

/** How many of this request's user's cost rows wait on the server (0 for anonymous) — the `x-usage-waiting` header. */
export function waitingUsageCountFor(request: NextRequest | undefined | null): number {
    if (!request || outbox.rows.size === 0) return 0;
    const token = extractToken(request);
    const userId = token ? extractUserId(token) : null;
    return userId ? waitingUsageRows(userId).length : 0;
}

/** LTX-RUN-FIX-2 (live 2026-12-10: the Bell kept "Not being saved: the cost records" after the browser saved the row):
 *  the signed-in user's browser saved these rows itself (DELETE /api/usage/record) → off the waiting list; when no
 *  refused row is left waiting, the cost records are healthy again. Returns how many were dropped. */
export function confirmSavedUsage(userId: string, ids: readonly string[]): number {
    let dropped = 0;
    for (const id of ids) {
        const w = outbox.rows.get(id);
        if (w && w.row.user_id === userId) { outbox.rows.delete(id); dropped += 1; }
    }
    if (![...outbox.rows.values()].some((w) => w.refused)) noteCloudRecordOk('usage');
    return dropped;
}

/** Tests only. */
export function __resetUsageOutbox(): void {
    if (outbox.timer) clearTimeout(outbox.timer);
    outbox.rows.clear(); outbox.round = 0; outbox.timer = null;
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
        return write(); // outside a request scope (tests / scripts) `after()` throws → write now (the write itself is loud)
    }
}
