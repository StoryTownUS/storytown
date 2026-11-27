/* The server's daily Bitcoin check (server-ots-upgrade, owner GO 2026-11-21). SERVER ONLY.
   Sibling of route.ts (a route file may export only Next's own names).
   - who: Vercel Cron (Authorization: Bearer $CRON_SECRET — https://vercel.com/docs/cron-jobs/manage-cron-jobs#securing-cron-jobs)
     or the signed-in owner (owner.ts). No CRON_SECRET on the server → everyone gets 401 ("not set up").
   - what: cloud chains with a waiting stamp → lib/authorship/server-upgrade.ts (the existing upgrade()) → write back
     ONLY seals + ots, and only if the row didn't change since it was read (updated_at). Migrations 014/015 refuse
     anything but added receipts. Never reads lines, keys or story content.
   - loud: every run is a row in authorship_stamp_runs (migration 030), shown in the Observatory Authorship tab. */

import { timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ownerRequestUserId } from '@/lib/observability/owner';
import type { Fetch } from '@/lib/authorship/ots/calendar';
import { isWaiting, upgradeRow } from '@/lib/authorship/server-upgrade';
import type { Seal } from '@/lib/authorship/types';

/** Batch limits per run (Vercel function: maxDuration 60 s in route.ts). */
export const MAX_CHAINS = 200;
export const MAX_STAMPS = 100;
export const TIME_BUDGET_MS = 45_000;
const CALENDAR_TIMEOUT_MS = 10_000;
const WORKERS = 4;

export type RunBy = 'cron' | 'owner';
export interface RunCounts { chains: number; checked: number; confirmed: number; waiting: number; errors: number; left_over: number; error_notes: string[] }

/** 'cron' | 'owner' | null (refuse). `notSetUp` = CRON_SECRET missing on this server. */
export async function whoIsAsking(req: { headers: { get(name: string): string | null } }): Promise<{ by: RunBy } | { refused: string; notSetUp?: boolean }> {
    const secret = process.env.CRON_SECRET;
    if (!secret) return { refused: 'The server Bitcoin check is not set up: CRON_SECRET is missing on this server.', notSetUp: true };
    const got = Buffer.from(req.headers.get('authorization') ?? '');
    const want = Buffer.from(`Bearer ${secret}`);
    if (got.length === want.length && timingSafeEqual(got, want)) return { by: 'cron' };
    if (await ownerRequestUserId(req)) return { by: 'owner' };
    return { refused: 'Not allowed.' };
}

interface ChainRow { chain: string; seals: string; ots: Record<string, string> | null; updated_at: string }

const waitingIn = (seals: string) => seals.split('\n').filter(l => {
    try { return l && isWaiting(JSON.parse(l) as Seal); } catch { return false; }
}).length;

/** One run. Never throws for a single stamp or chain; a failed READ throws (the route answers 502). */
export async function runStampUpgrade(sb: SupabaseClient, by: RunBy, fetch: Fetch, now = () => Date.now()):
    Promise<{ counts: RunCounts; recorded: boolean; recordProblem?: string }> {
    const deadline = now() + TIME_BUDGET_MS;
    const { data, error } = await sb.from('authorship_chains').select('chain,seals,ots,updated_at')
        .like('seals', '%"state":"pending"%').order('updated_at', { ascending: true }).range(0, MAX_CHAINS - 1);
    if (error) throw new Error(`reading authorship_chains failed: ${error.message}`);
    const counts: RunCounts = { chains: 0, checked: 0, confirmed: 0, waiting: 0, errors: 0, left_over: 0, error_notes: [] };

    // Reserve each chain's share of the batch up front, so parallel workers never pass MAX_STAMPS.
    let budget = MAX_STAMPS;
    const queue: { row: ChainRow; limit: number }[] = [];
    for (const row of (data ?? []) as ChainRow[]) {
        const n = waitingIn(row.seals);
        const limit = Math.min(n, budget);
        budget -= limit;
        counts.left_over += n - limit;
        if (limit) queue.push({ row, limit });
    }

    const worker = async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
            if (now() > deadline) { counts.left_over += job.limit; continue; }
            const { row, limit } = job;
            counts.chains++;
            const r = await upgradeRow(row, { fetch, limit, timeoutMs: CALENDAR_TIMEOUT_MS });
            counts.checked += r.checked; counts.waiting += r.waiting; counts.errors += r.errors.length;
            counts.error_notes.push(...r.errors);
            if (!r.seals) continue;
            // Only if nobody (the author's browser) wrote this chain since we read it; else next run.
            const up = await sb.from('authorship_chains').update({ seals: r.seals, ots: r.ots })
                .eq('chain', row.chain).eq('updated_at', row.updated_at).select('chain');
            if (up.error) {
                counts.errors++; counts.waiting += r.confirmed;
                counts.error_notes.push(`chain ${row.chain.slice(0, 8)}: the cloud refused the added receipts: ${up.error.message}`);
            } else if (!up.data?.length) {
                counts.waiting += r.confirmed; // changed meanwhile → not written; the next run (or the browser) gets it
                counts.error_notes.push(`chain ${row.chain.slice(0, 8)}: changed while checking, left for the next run`);
            } else counts.confirmed += r.confirmed;
        }
    };
    await Promise.all(Array.from({ length: WORKERS }, worker));
    counts.error_notes = counts.error_notes.slice(0, 50);

    const ins = await sb.from('authorship_stamp_runs').insert({ by, ...counts });
    if (ins.error) {
        const recordProblem = `This run's counts couldn't be saved (authorship_stamp_runs, migration 030): ${ins.error.message}`;
        console.error(`[authorship] ${recordProblem}`);
        return { counts, recorded: false, recordProblem };
    }
    return { counts, recorded: true };
}
