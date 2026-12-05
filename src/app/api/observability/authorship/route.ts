/* ═══════════════════════════════════════════════════════════════
   GET /api/observability/authorship  (obs-authorship, owner GO 2026-11-21) — owner only, READ-ONLY
   ───────────────────────────────────────────────────────────────
   The Authorship tab: totals, Bitcoin stamps, the newest 50 ledger events,
   failures. Same owner check + paging as ad-struggles (owner.ts → plain 404
   for anyone else, nothing read). Service-role reads ONLY after that check.
   Reads ONLY counting columns — never hash, lines, key_records, ots bytes,
   step/refs/provider, project ids or witness signatures:
     authorship_fingerprints  user_id, chain, received_at          (013)
     authorship_chains        chain, user_id, created_at, updated_at, seals (013/014)
     authorship_witnesses     user_id, chain, seal, created_at     (026)
     authorship_stamp_runs    the newest run's counts               (030, server Bitcoin check)
   seals is parsed in authorship-report.ts for seal number/time/ots states only.
   A missing table (migration not run) is named in `missing`, never a silent 0.
   Any other failed read → 502 with the real reason (never an empty green).
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { notFoundResponse, ownerRequestUserId, ownerServiceClient } from '@/lib/observability/owner';
import { buildAuthorshipReport, type ChainRowIn, type FpRowIn, type ServerCheck, type WitnessRowIn } from '@/lib/observability/authorship-report';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 1000;
const MAX_ROWS = 100_000;
const MIGRATION: Record<string, string> = {
    authorship_fingerprints: '013_authorship.sql',
    authorship_chains: '013_authorship.sql + 014 + 015',
    authorship_witnesses: '026_authorship_witnesses.sql',
};
/** Where failures COULD be recorded — said out loud so "none" is never read as "checked everywhere". */
const FAILURE_SOURCE = 'The server keeps no log of failed authorship requests: /api/authorship/log, /witness and the seal upload only answer the author\'s browser (the Bell shows it there). Checked: the reads of authorship_fingerprints, authorship_chains and authorship_witnesses, and every seal line in the cloud copies.';

function answer(status: number, body: Record<string, unknown>) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function isMissing(table: string, e: { code?: string; message?: string }): boolean {
    const m = e.message ?? '';
    return e.code === 'PGRST205' || e.code === '42P01' || (m.includes(table) && /(does not exist|schema cache|Could not find)/i.test(m));
}

type Read<T> = { rows: T[]; truncated: boolean } | { missing: true } | { error: string };

/** Every page of a query (newest first), capped; same as ad-struggles' readAll + the missing-table case. */
async function readAll<T>(table: string, make: () => { range(from: number, to: number): PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> }): Promise<Read<T>> {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await make().range(from, from + PAGE_SIZE - 1);
        if (error) {
            if (isMissing(table, error)) return { missing: true };
            console.error(`[observability] reading ${table} failed: ${error.message}`);
            return { error: `The StoryTown cloud refused the read of ${table}: ${error.message}` };
        }
        const batch = (data ?? []) as T[];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) return { rows, truncated: false };
        if (rows.length >= MAX_ROWS) return { rows, truncated: true };
    }
}

/** The newest run of the server's Bitcoin check (/api/authorship/upgrade-stamps, migration 030). Counts only. */
async function lastServerCheck(sb: SupabaseClient): Promise<ServerCheck> {
    const set = !!process.env.CRON_SECRET;
    const { data, error } = await sb.from('authorship_stamp_runs')
        .select('ran_at,by,chains,checked,confirmed,waiting,errors,left_over,error_notes').order('ran_at', { ascending: false }).range(0, 0);
    if (error) return isMissing('authorship_stamp_runs', error) ? { set, last: null, missing: true } : { set, last: null, error: error.message };
    return { set, last: ((data ?? []) as ServerCheck['last'][])[0] ?? null };
}

export async function GET(req: NextRequest) {
    const ownerId = await ownerRequestUserId(req);
    if (!ownerId) return notFoundResponse(req);
    const svc = ownerServiceClient();
    if ('error' in svc) return answer(500, { ok: false, error: svc.error });
    const sb = svc.sb;

    const [fps, chains, wits] = await Promise.all([
        readAll<FpRowIn>('authorship_fingerprints', () => sb.from('authorship_fingerprints').select('user_id,chain,received_at').order('received_at', { ascending: false })),
        readAll<ChainRowIn>('authorship_chains', () => sb.from('authorship_chains').select('chain,user_id,created_at,updated_at,seals').order('updated_at', { ascending: false })),
        readAll<WitnessRowIn>('authorship_witnesses', () => sb.from('authorship_witnesses').select('user_id,chain,seal,created_at').order('created_at', { ascending: false })),
    ]);
    const reads = { authorship_fingerprints: fps, authorship_chains: chains, authorship_witnesses: wits };
    for (const r of Object.values(reads)) if ('error' in r) return answer(502, { ok: false, error: r.error });

    const missing = Object.entries(reads).filter(([, r]) => 'missing' in r).map(([table]) => ({ table, migration: MIGRATION[table] }));
    const rows = <T,>(r: Read<T>) => ('rows' in r ? r.rows : []);
    const notes: string[] = [];
    for (const [table, r] of Object.entries(reads)) if ('truncated' in r && r.truncated) notes.push(`Only the newest ${MAX_ROWS.toLocaleString('en-US')} rows of ${table} were read; older ones are not counted.`);

    // People by account email (like the Guests tab: one admin lookup per author; author lists are small).
    const userIds = [...new Set([...rows(fps), ...rows(chains), ...rows(wits)].map((r) => r.user_id))];
    const emails = new Map<string, string>();
    await Promise.all(userIds.map(async (id) => {
        try {
            const { data } = await sb.auth.admin.getUserById(id);
            emails.set(id, data?.user?.email ?? '(no email)');
        } catch { emails.set(id, '(email not readable)'); }
    }));

    const serverCheck = await lastServerCheck(sb);
    const report = buildAuthorshipReport(rows(fps), rows(chains), rows(wits), (id) => emails.get(id) ?? '(unknown account)', Date.now());
    return answer(200, { ok: true, ...report, missing, failureSource: FAILURE_SOURCE, notes, serverCheck });
}
