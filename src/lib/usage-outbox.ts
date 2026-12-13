'use client';

/* ═══════════════════════════════════════════════════════════════
   usage-outbox — the browser's durable copy of cost rows the SERVER
   could not save (COST RECORDS NEVER VANISH, owner 2026-12-01,
   docs/usage-recording.md)
   ───────────────────────────────────────────────────────────────
   The server keeps unsaved rows only while its process lives. This
   pulls the signed-in director's waiting rows (GET /api/usage/record)
   into localStorage and inserts them with the BROWSER's own Supabase
   connection (not the server's possibly-dead one). Each row carries its
   own id: a row already saved (by the server or an earlier try) is
   refused by the primary key → counted as saved. One call = one row.
   Pattern copied from src/lib/assistant-director/ad-record-host.ts
   (queue in localStorage + backoff + ONE loud notice per failure streak).
   Pulled when Settings → Usage loads and when a reply says
   `x-usage-waiting` (fetchAI).
   ═══════════════════════════════════════════════════════════════ */

import type { UsageRow } from '@/lib/usage-recorder';

const QUEUE_KEY = 'storytown-usage-outbox';
const FLUSH_MS = 4000;
/** After this many failed sends in a row, tell the director (once per failure streak). */
const LOUD_AFTER = 3;
/** Postgres "unique violation" = this row id is already saved (same as usage-recorder ALREADY_SAVED; not imported: server module). */
const ALREADY_SAVED = '23505';

/** PostgREST's expired / bad sign-in answers (PGRST301 "JWT expired", PGRST303). */
const STALE_SIGN_IN = /PGRST30[13]|jwt expired|jwt.*invalid|invalid jwt/i;
/** When a flush last emptied the outbox (0 = never) — bell-recheck marks the "Not being saved: the cost records" line
 *  fixed when every waiting row was saved after it was posted. */
let usageSavedAt = 0;
export const usageOutboxClearedAt = (): number => usageSavedAt;

/** The rows this browser saved leave the server's waiting list (its health then says fine). Loud on failure; the
 *  rows are saved either way (a re-pull is refused by the primary key, billed once). */
async function confirmToServer(ids: string[]): Promise<void> {
    try {
        const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
        const res = await fetch('/api/usage/record', { method: 'DELETE', headers: (await getAuthHeaders()) as Record<string, string>, body: JSON.stringify({ ids }) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
        console.error('[usage-outbox] saved, but the server could not be told — it may list them as waiting until it restarts', e);
    }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;
let failures = 0;
let warned = false;

function load(): UsageRow[] {
    try { const v = localStorage.getItem(QUEUE_KEY); return v ? (JSON.parse(v) as UsageRow[]) : []; } catch { return []; } // unreadable = nothing kept here (the server still has its copy)
}
function save(q: UsageRow[]): void {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch (e) { void loud(`Waiting cost rows couldn't be kept on this computer: ${String(e)}`); }
}

async function loud(message: string): Promise<void> {
    console.error('[usage-outbox]', message);
    try {
        const { appToast } = await import('@/hooks/use-app-toast');
        appToast.error("Some costs aren't reaching Settings → Usage", message, 'usage');
    } catch { /* toast module missing — the console line above is the fallback */ }
}

function schedule(ms = FLUSH_MS): void {
    if (timer) return;
    timer = setTimeout(() => { timer = null; void flushUsageOutbox(); }, ms);
}

/** Copy the server's waiting rows for this director into the outbox (merged by id), then send. */
export async function pullWaitingUsage(): Promise<number> {
    try {
        const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
        const res = await fetch('/api/usage/record', { headers: (await getAuthHeaders()) as Record<string, string> });
        const body = (await res.json().catch(() => ({}))) as { ok?: boolean; rows?: UsageRow[]; error?: string };
        if (!res.ok || !body.ok) throw new Error(body.error || `HTTP ${res.status}`);
        const rows = body.rows ?? [];
        if (rows.length) {
            const q = load();
            const have = new Set(q.map((r) => r.id));
            save([...q, ...rows.filter((r) => !have.has(r.id))]);
        }
        if (load().length) schedule(0);
        return rows.length;
    } catch (e) {
        void loud(`The server's waiting cost rows could not be fetched: ${e instanceof Error ? e.message : String(e)}`);
        return 0;
    }
}

/** Insert what's waiting (with the browser's own connection). Exported for tests. */
export async function flushUsageOutbox(): Promise<{ sent: number; left: number }> {
    const q = load();
    if (sending || q.length === 0) return { sent: 0, left: q.length };
    sending = true;
    let sent = 0;
    try {
        const { supabase } = await import('@/lib/supabase');
        const saved: string[] = [];
        let refreshed = false;
        for (const row of q) {
            let { error } = await supabase.from('usage_events').insert(row);
            // LTX-RUN-FIX-2 (live 2026-12-10 "JWT expired"): a stale sign-in is refreshed ONCE (supabase-js
            // auth.refreshSession) and the row sent again — never retried on the same dead token.
            if (error && !refreshed && STALE_SIGN_IN.test(`${error.code ?? ''} ${error.message}`)) {
                refreshed = true;
                const r = await supabase.auth.refreshSession();
                if (r.error) throw new Error(`your sign-in ran out and could not be refreshed (${r.error.message}) — sign in again`);
                ({ error } = await supabase.from('usage_events').insert(row));
            }
            if (error && error.code !== ALREADY_SAVED) throw new Error(error.message);
            sent += 1;
            saved.push(row.id);
            save(load().filter((r) => r.id !== row.id));
        }
        failures = 0;
        warned = false;
        if (saved.length) await confirmToServer(saved);
        if (!load().length) {
            usageSavedAt = Date.now();
            void import('@/lib/bell-recheck').then((m) => m.recheckBell()).catch((e) => console.error('[usage-outbox] Bell re-check failed', e));
        }
        return { sent, left: load().length };
    } catch (e) {
        failures += 1;
        const left = load().length;
        if (failures >= LOUD_AFTER && !warned) {
            warned = true;
            void loud(`${left} cost row(s) are waiting to reach Settings → Usage — StoryTown can't reach the cloud. They're kept and sent when it's back. Reason: ${e instanceof Error ? e.message : String(e)}`);
        }
        schedule(Math.min(60_000, FLUSH_MS * 2 ** failures)); // back off, keep everything
        return { sent, left };
    } finally {
        sending = false;
    }
}

/** Tests only. */
export function __resetUsageOutboxBrowser(): void {
    if (timer) clearTimeout(timer);
    timer = null; sending = false; failures = 0; warned = false; usageSavedAt = 0;
}
