/* ═══════════════════════════════════════════════════════════════
   AD metrics — the server side (AD-O1a). SERVER ONLY (route handlers).
   ───────────────────────────────────────────────────────────────
   Writes rows to `ad_metrics` with the USER'S token (anon key + Bearer,
   so RLS applies — no service-role key), the same pattern as
   /api/ad-record verify(). The user id comes from the verified token,
   never from a body. Every payload is checked against the allow-list
   (ad-metrics.ts checkMetricPayload) right before the insert.
   ═══════════════════════════════════════════════════════════════ */

import { createClient } from '@supabase/supabase-js';
import { checkMetricPayload, type ADMetricKind } from './ad-metrics';

export interface ADMetricRow {
    kind: ADMetricKind;
    job_id: string | null;
    project_id: string | null;
    page: string | null;
    payload: Record<string, unknown>;
}

/** The Bearer token on a request, or '' (signed out). */
export function bearerOf(req: { headers: { get(name: string): string | null } }): string {
    const auth = req.headers.get('authorization');
    return auth?.startsWith('Bearer ') ? auth.slice(7) : '';
}

/** Check the sign-in token → the user id, or the plain reason it failed. */
export async function verifyMetricsUser(token: string): Promise<{ userId: string } | { error: string; status: number }> {
    if (!token) return { error: 'Not signed in — AD numbers are only kept for a signed-in account.', status: 401 };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return { error: 'The StoryTown cloud is not configured on this server.', status: 500 };
    const { data, error } = await createClient(url, anon).auth.getUser(token);
    if (error || !data.user?.id) return { error: `Your sign-in could not be checked${error ? ` (${error.message})` : ''} — sign in again.`, status: 401 };
    return { userId: data.user.id };
}

/** Insert rows for this user (RLS: own rows only). Returns the real reason on failure. */
export async function insertADMetrics(token: string, userId: string, rows: ADMetricRow[]): Promise<{ ok: true } | { ok: false; error: string }> {
    for (const r of rows) {
        const c = checkMetricPayload(r.kind, r.payload);
        if (!c.ok) return { ok: false, error: `a ${r.kind} row was refused: ${c.reason}` };
    }
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { error } = await sb.from('ad_metrics').insert(rows.map((r) => ({ ...r, user_id: userId })));
    if (error) {
        const missing = /ad_metrics/.test(error.message) && /(does not exist|schema cache|Could not find)/i.test(error.message);
        return {
            ok: false,
            error: missing
                ? 'The AD numbers table is not set up in the StoryTown cloud yet (run supabase/migrations/017_ad_metrics.sql).'
                : `The StoryTown cloud refused the AD numbers: ${error.message}`,
        };
    }
    return { ok: true };
}

/**
 * The chat route's 'model-call' row, run AFTER the reply is sent (next/server `after`). Signed out → nothing
 * (metrics are off). Any failure → console.error with the reason; it can never touch the reply.
 */
export async function recordModelCallMetric(token: string, row: ADMetricRow): Promise<void> {
    return recordADMetricRow(token, row);
}

/** Any server-written row (model-call, AD-M1 memory), run after the reply. Signed out → nothing; failure → console.error. */
export async function recordADMetricRow(token: string, row: ADMetricRow): Promise<void> {
    if (!token) return;
    try {
        const who = await verifyMetricsUser(token);
        if ('error' in who) { console.error(`[ad-metrics] ${row.kind} row not saved: ${who.error}`); return; }
        const res = await insertADMetrics(token, who.userId, [row]);
        if (!res.ok) console.error(`[ad-metrics] ${row.kind} row not saved: ${res.error}`);
    } catch (e) {
        console.error(`[ad-metrics] ${row.kind} row not saved: ${e instanceof Error ? e.message : String(e)}`);
    }
}
