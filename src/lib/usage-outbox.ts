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
        for (const row of q) {
            const { error } = await supabase.from('usage_events').insert(row);
            if (error && error.code !== ALREADY_SAVED) throw new Error(error.message);
            sent += 1;
            save(load().filter((r) => r.id !== row.id));
        }
        failures = 0;
        warned = false;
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
    timer = null; sending = false; failures = 0; warned = false;
}
