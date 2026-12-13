/* grid-locks PART 1 (owner GO 2026-12-08) — the weekly fal check, SERVER half.
   Asks fal (keyless by default, the owner's own fal key when the "Check fal now" button sends it — BYOK, never
   process.env, never logged) about EVERY fal endpoint the app can send (`studio-bridge/fal-endpoints.ts`, derived
   from the manifests), words the differences (`catalog/fal-drift.ts`) and stores ONE row per check in
   `fal_drift_checks` (migration 037, server-written only). It only REPORTS — it never changes a manifest.
   A check that could not reach fal is stored as ok:false + the plain reason (shown "couldn't check fal (…)"). */
import type { SupabaseClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'crypto';
import { ownerRequestUserId } from '@/lib/observability/owner';
import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import { GRID } from '@/lib/studio-bridge/grid';
import { cellPrice, priceThroughBridge, EXAMPLE_SECONDS } from '@/lib/studio-bridge/cell-price';
import { falSentEndpoints, falWireValues } from '@/lib/studio-bridge/fal-endpoints';
import { fetchFalModelsByIds, fetchFalPublicPricing, type FalFindOptions } from '@/lib/studio-bridge/manifests/fal-catalog-door';
import {
    driftLinesFor, parseFalModelFacts, parseFalPublicPrice, priceCheck,
    type FalDriftLine, type FalDriftReport, type FalPriceCheck,
} from '@/lib/studio-bridge/catalog/fal-drift';

export const FAL_DRIFT_TABLE = 'fal_drift_checks';

/** Cron (Bearer CRON_SECRET) or the signed-in owner — the same door as /api/authorship/upgrade-stamps (run.ts whoIsAsking). */
export async function cronOrOwner(req: { headers: { get(name: string): string | null } }): Promise<'cron' | 'owner' | null> {
    const secret = process.env.CRON_SECRET;
    if (secret) {
        const got = Buffer.from(req.headers.get('authorization') ?? '');
        const want = Buffer.from(`Bearer ${secret}`);
        if (got.length === want.length && timingSafeEqual(got, want)) return 'cron';
    }
    return (await ownerRequestUserId(req)) ? 'owner' : null;
}

/** The app's own price for an endpoint, when its manifest is ONE grid cell priced per second / per picture —
 *  at fal's named size when fal names one (the Bridge's own price function), else the cell's first priced size. */
function appPrice(manifestIds: string[], size?: string): { usd: number; unit: 'second' | 'image' } | null {
    const cells = GRID.flatMap((r) => r.cells).filter((c) => manifestIds.includes(c.door.manifestId));
    if (cells.length !== 1 || !cells[0].jobs.length) return null;
    const c = cells[0], job = c.jobs[0];
    const p = cellPrice(c, job);
    if (size && p.priceUnit === 's') {
        const total = priceThroughBridge(getProviderById(c.door.manifestId), c.doorModelId, job, size);
        if (total != null) return { usd: +(total / EXAMPLE_SECONDS).toFixed(4), unit: 'second' };
    }
    if (p.price == null || p.priceListed) return null;
    return p.priceUnit === 's' ? { usd: p.price, unit: 'second' } : p.priceUnit === 'picture' ? { usd: p.price, unit: 'image' } : null;
}

async function inPool<T>(items: T[], n: number, job: (t: T) => Promise<void>) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await job(items[i++]); }));
}

export interface RunFalDriftOptions {
    by: 'cron' | 'owner';
    fetchImpl?: typeof fetch;
    /** The owner's own fal key (BYOK, "Check fal now" only). Never process.env, never logged. */
    ownerFalKey?: string;
    /** The last stored check (for "new switch since last week"). */
    last?: FalDriftReport | null;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
}

/** One full check. Never throws: a fal failure comes back as ok:false + the plain reason. */
export async function runFalDriftCheck(o: RunFalDriftOptions): Promise<FalDriftReport> {
    const fetchImpl = o.fetchImpl ?? fetch;
    const sent = falSentEndpoints(PROVIDERS);
    const checkedAt = (o.now ?? (() => new Date()))().toISOString();
    const base = { checkedAt, by: o.by, endpoints: sent.size, lines: [] as FalDriftLine[], prices: [] as FalPriceCheck[], switches: {} as Record<string, string[]> };

    let answer: Awaited<ReturnType<typeof fetchFalModelsByIds>>;
    try {
        const options: FalFindOptions = { sleep: o.sleep };
        if (o.ownerFalKey) options.falKey = o.ownerFalKey; // BYOK — only when the owner holds one (same as study-shelf.ts)
        answer = await fetchFalModelsByIds([...sent.keys()], fetchImpl, options);
    } catch (e) {
        return { ...base, ok: false, error: e instanceof Error ? e.message : String(e) };
    }

    // What the app sends, per endpoint (merged over every manifest that sends it).
    const wire = new Map<string, Map<string, Set<string>>>();
    for (const ids of new Set([...sent.values()].flat())) {
        const m = getProviderById(ids);
        if (!m) continue;
        for (const [e, fields] of falWireValues(m)) {
            const into = wire.get(e) ?? new Map<string, Set<string>>();
            wire.set(e, into);
            for (const [k, vs] of fields) { if (!into.has(k)) into.set(k, new Set()); vs.forEach((v) => into.get(k)!.add(v)); }
        }
    }

    const lines: FalDriftLine[] = [];
    for (const [endpoint, manifestIds] of sent) {
        const raw = answer.found.get(endpoint);
        let facts = null;
        try { facts = raw ? parseFalModelFacts(raw) : null; }
        catch (e) { return { ...base, ok: false, error: e instanceof Error ? e.message : String(e) }; }
        if (facts) base.switches[endpoint] = facts.switches;
        lines.push(...driftLinesFor(endpoint, manifestIds, facts, wire.get(endpoint), o.last?.ok ? o.last.switches[endpoint] : undefined));
    }

    // Prices: fal's PUBLIC page words, one endpoint at a time (4 at once). A page that fails = "price not checked".
    const live = [...sent].filter(([e]) => answer.found.has(e));
    await inPool(live, 4, async ([endpoint, manifestIds]) => {
        let text: string | null = null;
        try { text = await fetchFalPublicPricing(endpoint, fetchImpl, { sleep: o.sleep }); }
        catch (e) { base.prices.push({ endpoint, state: 'not-checked', why: e instanceof Error ? e.message : String(e) }); return; }
        const fal = text == null ? null : parseFalPublicPrice(text);
        const r = priceCheck(endpoint, manifestIds, fal, appPrice(manifestIds, fal && 'size' in fal ? fal.size : undefined));
        base.prices.push(r.check);
        if (r.line) lines.push(r.line);
    });
    base.prices.sort((a, b) => a.endpoint.localeCompare(b.endpoint));
    lines.sort((a, b) => a.endpoint.localeCompare(b.endpoint) || a.kind.localeCompare(b.kind));
    return { ...base, ok: true, lines };
}

/** Store one check (service role only — the table has no grants). Throws loud on a failed write. */
export async function saveFalDriftReport(sb: SupabaseClient, r: FalDriftReport): Promise<void> {
    const { error } = await sb.from(FAL_DRIFT_TABLE).insert({ checked_at: r.checkedAt, by: r.by, ok: r.ok, error: r.error ?? null, report: r });
    if (error) throw new Error(`saving the fal check failed: ${error.message}`);
}

/** The newest stored check, or null when none was ever run. Throws loud on a failed read (never "no changes"). */
export async function latestFalDriftReport(sb: SupabaseClient): Promise<FalDriftReport | null> {
    const { data, error } = await sb.from(FAL_DRIFT_TABLE).select('report').order('checked_at', { ascending: false }).limit(1);
    if (error) throw new Error(`reading the last fal check failed: ${error.message}`);
    return (data?.[0]?.report as FalDriftReport | undefined) ?? null;
}
