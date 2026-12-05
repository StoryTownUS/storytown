/* ═══════════════════════════════════════════════════════════════
   cloud-retry — ONE answer to "could the server reach the cloud?"
   ───────────────────────────────────────────────────────────────
   Contract shared by the silent-recording-loss jobs (owner 2026-12-01,
   handoffs/silent-recording-loss-plan-2026-12-01.md). Keep this API:

     isCloudConnectionError(e)  → true when the failure is "we could not
         talk to Supabase" (fetch failed, a destroyed HTTP/2 session, a
         reset/refused/timeout socket, Supabase's AuthRetryableFetchError),
         false when Supabase ANSWERED with a real "no" (bad token, RLS).
         "Can't check" must never be answered like "no".
     withCloudRetry(label, run) → run once; on a connection error run ONE
         more time on a FRESH connection (`cloudFetch(attempt)`), then rethrow
         the error — never swallow it. RESET_AFTER failures in a row replace
         the server's shared pool. `cloudReachable()` says the state.

   Supabase-js mostly RETURNS errors ({ error }) instead of throwing: the
   caller passes that error object to isCloudConnectionError.
   ═══════════════════════════════════════════════════════════════ */

const CONNECTION_MARKERS = [
    'fetch failed',
    'err_http2_invalid_session',
    'the session has been destroyed',
    'err_http2',
    'econnreset',
    'econnrefused',
    'etimedout',
    'enotfound',
    'eai_again',
    'und_err',
    'socket hang up',
    'network error',
    'networkerror',
];

function textsOf(e: unknown, depth = 0): string[] {
    if (e == null || depth > 3) return [];
    if (typeof e === 'string') return [e];
    if (typeof e !== 'object') return [String(e)];
    const o = e as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown };
    const own = [o.name, o.message, o.code].filter((v): v is string => typeof v === 'string');
    return [...own, ...textsOf(o.cause, depth + 1)];
}

/* ─── Record health: what the server could NOT save, so the browser can say it out loud ───
   Server-side records (AD model calls, usage rows) are written after the reply, where no toast can reach the
   director. They note each failure / success here; GET /api/ad-record?status=1 hands `cloudRecordHealth()` to the
   browser, which turns a failing kind into a Bell line + pop-up. Per server process (a dev server = one process;
   on Vercel per instance, best effort) — the LOUD signal, not the durable copy. */

export type CloudRecordKind = 'ad-events' | 'ad-model-calls' | 'usage' | 'app-events';

export interface CloudRecordHealthRow {
    kind: CloudRecordKind;
    /** Failures since the last success. 0 = fine. */
    failing: number;
    lastError: string | null;
    lastErrorAt: string | null;
    lastOkAt: string | null;
}

/* On globalThis: Next can bundle this module once per route, and the status route must see the chat route's notes. */
const HEALTH_KEY = '__storytownCloudRecordHealth';
const g = globalThis as unknown as Record<string, Map<CloudRecordKind, CloudRecordHealthRow> | undefined>;
const health: Map<CloudRecordKind, CloudRecordHealthRow> = g[HEALTH_KEY] ?? (g[HEALTH_KEY] = new Map());

function rowOf(kind: CloudRecordKind): CloudRecordHealthRow {
    let r = health.get(kind);
    if (!r) { r = { kind, failing: 0, lastError: null, lastErrorAt: null, lastOkAt: null }; health.set(kind, r); }
    return r;
}

export function noteCloudRecordFailure(kind: CloudRecordKind, reason: string): void {
    const r = rowOf(kind);
    r.failing += 1;
    r.lastError = reason.slice(0, 300);
    r.lastErrorAt = new Date().toISOString();
}

export function noteCloudRecordOk(kind: CloudRecordKind): void {
    const r = rowOf(kind);
    r.failing = 0;
    r.lastOkAt = new Date().toISOString();
}

/** Every kind that has been seen, failing or not. */
export function cloudRecordHealth(): CloudRecordHealthRow[] {
    return [...health.values()].map((r) => ({ ...r }));
}

/** Tests only. */
export function __resetCloudRecordHealth(): void { health.clear(); }

/** True when the server could not TALK to the cloud (as opposed to the cloud saying no). */
export function isCloudConnectionError(e: unknown): boolean {
    if (!e) return false;
    const all = textsOf(e).join(' ').toLowerCase();
    if (all.includes('authretryablefetcherror')) return true;
    return CONNECTION_MARKERS.some((m) => all.includes(m));
}

/* ─── Self-heal (H5): a dead shared connection is replaced, never waited out until a restart ───
   WHY a fresh `createClient` kept failing (live 2026-12-01, 28,524 × `fetch failed` ← ERR_HTTP2_INVALID_SESSION):
   supabase-js uses the global `fetch`, and Node's fetch sends EVERY request through ONE shared connection pool
   (undici's global dispatcher, kept on globalThis). A new client = same pool = same destroyed HTTP/2 session.
   Fix, Node built-in only (`undici` is not a dependency of ours — only a transitive copy, a different major than
   Node's own): build new pools with the constructor of Node's OWN live dispatcher.
     • `cloudFetch(attempt)` — attempt ≥ 1 = a fetch bound to a brand-new one-off pool (Node's fetch takes the
       `dispatcher` init option; Next's patched fetch passes it through). Hand it to createClient's `global.fetch`.
     • after RESET_AFTER connection failures in a row, the SHARED pool itself is replaced
       (`resetCloudConnection`), so every caller heals — records, owner checks, sign-in checks.
   Copied: the store-on-globalThis logic of undici's `setGlobalDispatcher` (lib/global.js,
   https://github.com/nodejs/undici/blob/main/lib/global.js — MIT, © Matteo Collina and Undici contributors). */

const POOL_KEY = Symbol.for('undici.globalDispatcher.2');
const LEGACY_POOL_KEY = Symbol.for('undici.globalDispatcher.1');
type Pool = { dispatch: unknown; close?: () => Promise<void> };
type PoolClass = new (arg?: unknown) => Pool;
const pools = globalThis as unknown as Record<symbol, Pool | undefined>;

/** After this many connection failures in a row, the server's shared pool is replaced. */
export const RESET_AFTER = 3;
/** ponytail: at most one shared-pool replacement per this many ms (a real cloud outage must not churn pools). */
const RESET_FLOOR_MS = 10_000;

interface ConnState { failing: number; since: string | null; lastError: string | null; resets: number; lastResetAt: number }
const CONN_KEY = '__storytownCloudConnection';
const gc = globalThis as unknown as Record<string, ConnState | undefined>;
const conn: ConnState = gc[CONN_KEY] ?? (gc[CONN_KEY] = { failing: 0, since: null, lastError: null, resets: 0, lastResetAt: 0 });

function poolClass(key: symbol): PoolClass | null {
    const live = pools[key];
    return live && typeof live.dispatch === 'function' ? (live.constructor as PoolClass) : null;
}

/** A fresh pool, or null before Node's fetch ever ran (then there is no shared pool to be dead either). */
function newPool(): Pool | null {
    const Agent = poolClass(POOL_KEY);
    if (!Agent) return null;
    try { return new Agent(); } catch { return null; } // a test double without a usable constructor → keep the shared pool
}

/**
 * The fetch for try number `attempt`: 0 → undefined (supabase-js uses the normal global fetch);
 * ≥ 1 → a fetch on a genuinely NEW connection pool, so a retry never reuses a destroyed session.
 */
export function cloudFetch(attempt: number): typeof fetch | undefined {
    if (attempt < 1) return undefined;
    const dispatcher = newPool();
    if (!dispatcher) return undefined;
    return ((input: RequestInfo | URL, init?: RequestInit) =>
        fetch(input, { ...init, dispatcher } as RequestInit)) as typeof fetch;
}

/** Replace the server's SHARED fetch pool (all callers). Old pool is closed gently (its open calls finish). */
export function resetCloudConnection(reason: string): boolean {
    const old = pools[POOL_KEY];
    const fresh = newPool();
    if (!old || !fresh) return false;
    // Copied from undici setGlobalDispatcher (see header): writable, non-enumerable, non-configurable.
    Object.defineProperty(globalThis, POOL_KEY, { value: fresh, writable: true, enumerable: false, configurable: false });
    const Legacy = poolClass(LEGACY_POOL_KEY);
    if (Legacy) {
        try {
            Object.defineProperty(globalThis, LEGACY_POOL_KEY, { value: new Legacy(fresh), writable: true, enumerable: false, configurable: false });
        } catch (e) {
            console.error('[cloud-retry] the legacy fetch pool could not be replaced (new fetches still use the fresh pool):', e);
        }
    }
    conn.resets += 1;
    conn.lastResetAt = Date.now();
    console.error(`[cloud-retry] the server's cloud connection was replaced with a fresh one (${reason})`);
    void old.close?.().catch((e: unknown) => console.error('[cloud-retry] closing the dead connection pool failed:', e));
    return true;
}

function noteConnectionFailure(e: unknown): void {
    conn.failing += 1;
    conn.since ??= new Date().toISOString();
    conn.lastError = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    if (conn.failing >= RESET_AFTER && Date.now() - conn.lastResetAt >= RESET_FLOOR_MS) resetCloudConnection(`${conn.failing} connection failures in a row: ${conn.lastError}`);
}

function noteConnectionOk(): void {
    if (conn.failing > 0) {
        console.info(`[cloud-retry] the cloud is reachable again (was failing since ${conn.since}, ${conn.failing} failure(s)).`);
    }
    conn.failing = 0;
    conn.since = null;
    conn.lastError = null;
}

/** Can the server reach the cloud right now? From the same tracking `withCloudRetry` keeps. `since` = failing since. */
export function cloudReachable(): { ok: boolean; since: string | null; lastError: string | null } {
    return { ok: conn.failing === 0, since: conn.since, lastError: conn.lastError };
}

/** Tests only. */
export function __resetCloudConnectionState(): void { Object.assign(conn, { failing: 0, since: null, lastError: null, resets: 0, lastResetAt: 0 }); }

/**
 * Run `run`; if it throws a connection error, run it ONE more time (`attempt` 1 — pass `cloudFetch(attempt)` to
 * createClient's `global.fetch` for a fresh connection); any error after that is rethrown (with the label in a
 * console.error so the server log says which record could not reach the cloud).
 */
export async function withCloudRetry<T>(label: string, run: (attempt: number) => Promise<T>): Promise<T> {
    try {
        const out = await run(0);
        noteConnectionOk();
        return out;
    } catch (e) {
        if (!isCloudConnectionError(e)) throw e;
        noteConnectionFailure(e);
        console.warn(`[cloud-retry] ${label}: could not reach the cloud, trying once more on a fresh connection — ${e instanceof Error ? e.message : String(e)}`);
        try {
            const out = await run(1);
            noteConnectionOk();
            return out;
        } catch (e2) {
            if (isCloudConnectionError(e2)) noteConnectionFailure(e2);
            console.error(`[cloud-retry] ${label}: still can't reach the cloud — ${e2 instanceof Error ? e2.message : String(e2)}`);
            throw e2;
        }
    }
}
