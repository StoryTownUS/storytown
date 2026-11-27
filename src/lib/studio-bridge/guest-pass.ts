/* ═══════════════════════════════════════════════════════════════
   Guest pass (KEY-G1/G1b) — StoryTown-provided AI keys for guest test accounts.
   Owner-approved 2026-11-05, BUDGET MODEL per owner change 2026-11-05 18:50
   (supersedes an earlier daily-cap / env-var draft — see
   ~/StoryTown/boards/cards/key-G1-guest-pass.md "CHANGE from the owner").
   A DELIBERATE, NARROW exception to BYOK: ONLY accounts with an active row
   in `guest_passes` ever get a StoryTown-owned key. Every other signed-in
   or anonymous caller is unaffected — their own clientBag (BYOK) passes
   through unchanged.

   ── THIS IS THE ONLY FILE ALLOWED TO READ process.env.GUEST_KEYS_SECRET ──
   (the AES decryption passphrase — it is NOT a provider key, it unlocks
   `guest_keys.key_cipher` rows). The actual provider keys live ENCRYPTED
   in the `guest_keys` table, set by the owner through the admin API
   (/api/observability/guests), never a Vercel env var, never the browser,
   never a log line, never an error, never ad_metrics.
   Regression test: src/__tests__/guest-pass.test.ts asserts
   "process.env.GUEST_KEYS_SECRET" appears nowhere else in src/, and that
   no response/error from this module ever contains a decrypted key.

   WIRING (KEY-G1b):
   - KeyBag-shaped routes: `const keyBag = await resolveKeyBag(req, keyBagFromRequest(body));`
   - LLMKeyBag-shaped routes: `const llmKeys = await resolveLLMKeyBag(req, llmKeysFromBody);`
   Both throw loudly (GuestPassInactiveError / GuestBudgetExceededError /
   GuestKeysNotSetError) BEFORE any provider call — every route's catch
   block should call `guestErrorResponse(err)` first and return it when non-null.

   METERING (KEY-G1b): resolveKeyBag/resolveLLMKeyBag tag the RETURNED guest
   bag with an enumerable Symbol key `GUEST_METER` whose value is `{userId}`.
   It survives `{...bag}` (symbols are copied by spread), never appears in
   `Object.keys`/`JSON.stringify` (symbols are skipped by both), and is a
   no-op to read for a non-guest bag (no tag present). `meterGuestCost(bag,
   costUsd)` reads that tag and, only when present, calls the atomic
   `guest_add_spend` Postgres RPC — ONE update + ONE log insert, no
   read-then-write race. Called from exactly 3 places app-wide:
     1. studio-bridge routing.ts route() — after a successful sync call.
     2. studio-bridge routing.ts pollAsyncJob() — once, when a job completes.
     3. llm/llmClient.ts generateText() — after a successful text completion.
   (app/api/chat/route.ts was a 4th until bridge-cleanup-1 — it now goes through route().)
   No other call site may call meterGuestCost — that would double-count.
   ═══════════════════════════════════════════════════════════════ */

import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { NextResponse, after } from 'next/server';
import { verifyJWT } from '@/lib/jwt-verify';
import type { KeyBag } from '@/lib/ai/key-bag';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';
import { GUEST_PROVIDERS } from '@/lib/guest-pass-providers';

/** Loud, plain — never a generic "try again". */
export class GuestBudgetExceededError extends Error {
    constructor() {
        super('This guest pass has used its budget. Ask the person who invited you for more.');
        this.name = 'GuestBudgetExceededError';
    }
}

/** Loud, plain. */
export class GuestPassInactiveError extends Error {
    constructor() {
        super('This guest pass is turned off.');
        this.name = 'GuestPassInactiveError';
    }
}

/** Loud, plain — an active guest with NO usable key: guest_keys empty, GUEST_KEYS_SECRET
 *  missing, or every decrypt failed. NEVER return an empty bag for this case (that shows
 *  a confusing "add your own key" to someone who cannot). */
export class GuestKeysNotSetError extends Error {
    constructor() {
        super("Guest AI isn't set up yet. Ask the person who invited you.");
        this.name = 'GuestKeysNotSetError';
    }
}

interface GuestPassRow {
    user_id: string;
    label: string;
    active: boolean;
    budget_cents: number;
    spent_cents: number;
}

/** guest_keys.provider ↔ the KeyBag env-var name a manifest/router reads.
 *  KEY-G1d Part A: derived from the ONE provider list (guest-pass-providers.ts)
 *  — covers EVERY key Settings → Access offers, not a hand-kept subset. */
const GUEST_PROVIDER_TO_ENV: Record<string, string> = Object.fromEntries(
    GUEST_PROVIDERS.map((p) => [p.id, p.env]),
);

/** guest_keys.provider ↔ the LLMKeyBag field name (src/lib/llm/llmTypes.ts).
 *  Only providers with an `llmField` (openai/google/anthropic/openrouter/fal). */
const GUEST_PROVIDER_TO_LLM_FIELD: Record<string, keyof LLMKeyBag> = Object.fromEntries(
    GUEST_PROVIDERS.filter((p) => p.llmField).map((p) => [p.id, p.llmField as keyof LLMKeyBag]),
);

/** Per-request cache so a guest-gate check isn't repeated in the same request. */
interface GuestContext {
    userId: string;
    isGuest: boolean;
    label?: string;
    budgetCents?: number;
    spentCentsBefore?: number;
}
const GUEST_CONTEXT = new WeakMap<object, GuestContext>();

type ReqLike = { headers: { get(name: string): string | null } } | undefined | null;

/** The Bearer token on a request, or '' (signed out / no header). */
function bearerOf(req: ReqLike): string {
    const auth = req?.headers?.get?.('authorization');
    return auth?.startsWith('Bearer ') ? auth.slice(7) : '';
}

let _admin: SupabaseClient | null = null;
/** Service-role client — bypasses RLS. OUR OWN infra secret, never a provider key. */
function supabaseAdmin(): SupabaseClient | null {
    if (_admin) return _admin;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return null;
    _admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    return _admin;
}

/* ─── guest_keys encryption (AES-256-GCM) ───
   THE ONLY place process.env.GUEST_KEYS_SECRET is read. Ciphertext format:
   base64(iv [12 bytes] || authTag [16 bytes] || ciphertext). */

function secretKey(): Buffer {
    const secret = process.env.GUEST_KEYS_SECRET;
    if (!secret) throw new Error('GUEST_KEYS_SECRET is not set on this server — guest keys cannot be read or written.');
    return crypto.createHash('sha256').update(secret).digest(); // 32 bytes for AES-256
}

/** Encrypt a plaintext provider key for storage in guest_keys.key_cipher. */
export function encryptGuestKey(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
    const enc = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, enc]).toString('base64');
}

/** Decrypt a guest_keys.key_cipher value. Never log or return the result to a client. */
function decryptGuestKey(cipherB64: string): string {
    const buf = Buffer.from(cipherB64, 'base64');
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf-8');
}

/** Masked last-4 of the REAL key, for the owner-only admin API — never the real key. */
export function maskGuestKey(plaintext: string): string {
    if (plaintext.length <= 4) return '••••';
    return `••••${plaintext.slice(-4)}`;
}

/** The last 4 chars of the real key, stored alongside key_cipher so the admin API
 *  never has to mask off the CIPHERTEXT (that was wrong — the ciphertext's last 4
 *  chars have nothing to do with the real key). */
export function lastFourOf(plaintext: string): string {
    return plaintext.length <= 4 ? plaintext : plaintext.slice(-4);
}

/**
 * Build the StoryTown-owned KeyBag from `guest_keys`, decrypting each row.
 * Never logged, never returned to a caller, never put in an error.
 */
async function buildGuestKeyBag(admin: SupabaseClient): Promise<KeyBag> {
    const bag: KeyBag = {};
    const { data, error } = await admin.from('guest_keys').select('provider, key_cipher');
    if (error || !data) return bag;
    for (const row of data as { provider: string; key_cipher: string }[]) {
        const envName = GUEST_PROVIDER_TO_ENV[row.provider];
        if (!envName) continue;
        try {
            bag[envName] = decryptGuestKey(row.key_cipher);
        } catch (e) {
            console.error(`[guest-pass] could not decrypt guest key for provider "${row.provider}":`, e instanceof Error ? e.message : String(e));
        }
    }
    return bag;
}

/** Same as buildGuestKeyBag but shaped as an LLMKeyBag (openaiKey/googleKey/...). */
async function buildGuestLLMKeyBag(admin: SupabaseClient): Promise<LLMKeyBag> {
    const bag: LLMKeyBag = {};
    const { data, error } = await admin.from('guest_keys').select('provider, key_cipher');
    if (error || !data) return bag;
    for (const row of data as { provider: string; key_cipher: string }[]) {
        const field = GUEST_PROVIDER_TO_LLM_FIELD[row.provider];
        if (!field) continue;
        try {
            bag[field] = decryptGuestKey(row.key_cipher);
        } catch (e) {
            console.error(`[guest-pass] could not decrypt guest key for provider "${row.provider}":`, e instanceof Error ? e.message : String(e));
        }
    }
    return bag;
}

/** True if any guest key is configured (for the "has a key / pick a model" checks). */
export async function guestHasAnyKey(): Promise<boolean> {
    const admin = supabaseAdmin();
    if (!admin) return false;
    const { count } = await admin.from('guest_keys').select('provider', { count: 'exact', head: true });
    return (count ?? 0) > 0;
}

/** Provider NAMES only (never a key) of every guest_keys row — for GET /api/guest-pass. */
async function guestKeyProviderNames(admin: SupabaseClient): Promise<string[]> {
    const { data } = await admin.from('guest_keys').select('provider');
    return ((data ?? []) as { provider: string }[]).map((r) => r.provider);
}

async function lookupGuestPassRow(userId: string, admin: SupabaseClient): Promise<GuestPassRow | null> {
    const { data, error } = await admin
        .from('guest_passes')
        .select('user_id, label, active, budget_cents, spent_cents')
        .eq('user_id', userId)
        .maybeSingle<GuestPassRow>();
    if (error || !data) return null;
    return data;
}

async function verifiedUserId(req: ReqLike): Promise<string | null> {
    const token = bearerOf(req);
    if (!token) return null;
    const verified = await verifyJWT(token);
    return verified.valid ? verified.sub : null;
}

/**
 * Shared gate: null → not a guest (caller should return clientBag unchanged, BYOK).
 * A real guest userId → caller must build the StoryTown key bag.
 * Throws GuestPassInactiveError / GuestBudgetExceededError before any provider call.
 */
async function guestGate(req: ReqLike, opts?: { inFlightJob?: boolean }): Promise<string | null> {
    const userId = await verifiedUserId(req);
    if (!userId) return null;

    const admin = supabaseAdmin();
    if (!admin) return null; // our infra not configured — BYOK untouched

    const pass = await lookupGuestPassRow(userId, admin);
    if (!pass) return null; // not a guest

    if (req && typeof req === 'object') {
        GUEST_CONTEXT.set(req as object, {
            userId,
            isGuest: true,
            label: pass.label,
            budgetCents: pass.budget_cents,
            spentCentsBefore: pass.spent_cents,
        });
    }

    // ── A2 (KEY-G1c): an already-running, already-paid-for job must be allowed to
    // finish and be metered even if the guest crossed budget or got turned off
    // WHILE it was in flight — refusing the poll would lose a result the provider
    // was already paid for. Still returns the userId (so the key bag + meter tag
    // are built normally) — only the active/budget GATE is skipped. Use ONLY for
    // studio-bridge's `mode: 'poll'`. ──
    if (opts?.inFlightJob) return userId;

    if (!pass.active) throw new GuestPassInactiveError();
    if (pass.spent_cents >= pass.budget_cents) throw new GuestBudgetExceededError();

    return userId;
}

/** Enumerable Symbol tag carried on a guest-resolved bag (never on a BYOK clientBag).
 *  Survives `{...bag}` spread, is invisible to Object.keys()/JSON.stringify(). */
export const GUEST_METER = Symbol('guest-meter');
export interface GuestMeterTag { userId: string }
type Taggable<T> = T & { [GUEST_METER]?: GuestMeterTag };

/**
 * The ONE call every KeyBag-shaped /api route makes instead of using
 * `keyBagFromRequest`'s result directly:
 *   const keyBag = await resolveKeyBag(req, keyBagFromRequest(body));
 *
 * - No token / not signed in / no guest_passes row → returns `clientBag` unchanged (BYOK).
 * - Active pass, under budget → returns the StoryTown guest key bag (tagged with
 *   GUEST_METER), IGNORING `clientBag`.
 * - Active pass, budget used up → throws GuestBudgetExceededError (loud, no provider call).
 * - Inactive pass → throws GuestPassInactiveError (loud, no provider call).
 * - Active pass but no usable guest key → throws GuestKeysNotSetError (never an empty bag).
 */
export async function resolveKeyBag(req: ReqLike, clientBag: KeyBag, opts?: { inFlightJob?: boolean }): Promise<KeyBag> {
    const userId = await guestGate(req, opts);
    if (!userId) return clientBag;

    const admin = supabaseAdmin();
    if (!admin) return clientBag;

    const bag = await buildGuestKeyBag(admin);
    if (Object.keys(bag).length === 0) throw new GuestKeysNotSetError();

    (bag as Taggable<KeyBag>)[GUEST_METER] = { userId };
    return bag;
}

/** Same contract as resolveKeyBag, for the ~29 routes that build an LLMKeyBag
 *  (openaiKey/googleKey/anthropicKey/openrouterKey/falKey) instead of a KeyBag. */
export async function resolveLLMKeyBag(req: ReqLike, clientBag: LLMKeyBag): Promise<LLMKeyBag> {
    const userId = await guestGate(req);
    if (!userId) return clientBag;

    const admin = supabaseAdmin();
    if (!admin) return clientBag;

    const bag = await buildGuestLLMKeyBag(admin);
    if (Object.keys(bag).length === 0) throw new GuestKeysNotSetError();

    (bag as Taggable<LLMKeyBag>)[GUEST_METER] = { userId };
    return bag;
}

/**
 * Meter a guest's AI spend, ATOMICALLY, via the `guest_add_spend` Postgres RPC
 * (one `update ... set spent_cents = spent_cents + cents` + one guest_spend_log
 * insert, no read-then-write race). No-op when `bag` carries no GUEST_METER tag
 * (every non-guest call, i.e. almost all traffic). Called from exactly 4 places
 * — see the file header. Never throws into the caller's response path: a
 * metering failure is logged loudly but never breaks the AI answer itself.
 */
export async function meterGuestCost(bag: unknown, costUsd: number): Promise<void> {
    const tag = (bag as Taggable<Record<string, unknown>> | null | undefined)?.[GUEST_METER];
    if (!tag) return;

    const cents = Math.max(0, Math.ceil((costUsd || 0) * 100));
    if (cents === 0) return;

    const admin = supabaseAdmin();
    if (!admin) return;

    try {
        const { error } = await admin.rpc('guest_add_spend', { p_user: tag.userId, p_cents: cents });
        if (error) throw error;
    } catch (e) {
        console.error('[guest-pass] failed to meter guest spend:', e instanceof Error ? e.message : String(e));
    }
}

/**
 * A3 (KEY-G1c): same metering as `meterGuestCost`, but scheduled via Next's `after()`
 * so the spend write survives a serverless function that returns/freezes right after
 * the response is sent (Vercel can cut off a bare `void meterGuestCost(...)` fire-and-forget
 * before it lands). Falls back to firing immediately when `after()` throws SYNCHRONOUSLY
 * (no real request scope — direct `executeManifest()` callers, tests) — same fallback
 * `route()` already uses. Callers: `pollAsyncJob()` (routing.ts), `generateText()`
 * (llmClient.ts). `route()` keeps its own existing after()-wrapped call; `chat/route.ts`
 * awaits `meterGuestCost` directly before `controller.close()` instead (its stream can't
 * rely on `after()` firing before the response stream is considered done).
 */
export function meterGuestCostLater(bag: unknown, costUsd: number): void {
    try {
        after(() => meterGuestCost(bag, costUsd));
    } catch {
        void meterGuestCost(bag, costUsd);
    }
}

/**
 * The one catch-block helper every wired route calls FIRST: turns a guest-pass
 * error into a loud 402 response with the EXACT message (never a generic "try
 * again"), or returns null for any other error (caller keeps its own handling).
 */
export function guestErrorResponse(err: unknown): NextResponse | null {
    if (err instanceof GuestBudgetExceededError || err instanceof GuestPassInactiveError || err instanceof GuestKeysNotSetError) {
        return NextResponse.json({ error: err.message }, { status: 402, headers: { 'Cache-Control': 'no-store' } });
    }
    return null;
}

/** For GET /api/guest-pass — what the Settings → Access card shows. */
export async function getGuestPassStatus(
    req: ReqLike,
): Promise<{ guest: false } | { guest: true; label: string; budgetCents: number; spentCents: number; active: boolean; providers: string[] }> {
    const userId = await verifiedUserId(req);
    if (!userId) return { guest: false };
    const admin = supabaseAdmin();
    if (!admin) return { guest: false };
    const pass = await lookupGuestPassRow(userId, admin);
    if (!pass) return { guest: false };
    return {
        guest: true,
        label: pass.label,
        budgetCents: pass.budget_cents,
        spentCents: pass.spent_cents,
        active: pass.active,
        providers: await guestKeyProviderNames(admin),
    };
}
