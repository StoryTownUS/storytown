/* ═══════════════════════════════════════════════════════════════
   usage-events — the ONE usage ledger door (plain, no React)

   Supabase `usage_events` (RLS-scoped) for signed-in users; the local
   `usageStore` for anonymous sessions. Settings → Usage reads it through
   `useUsageData`; the AD's per-project budget reads it through here too,
   so "spent" can never disagree with the Usage panel.

   NO React, NO `@/lib/auth` — this file is imported by the headless AD
   MCP server (scripts/ad-mcp-server.ts), which cannot load `.tsx`.
   Keep it free of JSX/React imports so the server graph stays `.ts`-only.
   ═══════════════════════════════════════════════════════════════ */

import { isPersonalMode } from '@/lib/personal-mode';
import { supabase } from '@/lib/supabase';
import { getUsageEvents, type UsageEvent } from '@/lib/usageStore';
import { MODEL_LABELS } from '@/lib/llm/model-tiers';

/**
 * Load the user's usage events — the SAME data Settings → Usage shows.
 *
 * @param opts.userId      signed-in user id (from useAuth); null/undefined = anon
 * @param opts.channel     'all' | 'text' | 'image' | 'video' | 'audio'
 * @param opts.throwOnError  when true, a Supabase error THROWS instead of
 *                           returning [] — the AD uses this so a failed read
 *                           degrades to ASK (never a silent "$0 spent").
 */
export async function loadUsageEvents(opts: {
    userId?: string | null;
    channel?: string;
    throwOnError?: boolean;
} = {}): Promise<UsageEvent[]> {
    const { userId, channel, throwOnError = false } = opts;
    // Personal mode: usage lives in this browser's usageStore (no cloud table).
    if (userId && !isPersonalMode()) {
        return loadFromSupabase(userId, channel, throwOnError);
    }
    const filter = channel && channel !== 'all' ? channel : undefined;
    return getUsageEvents(filter).slice(0, 500);
}

/** Sum what a single project has spent in a window (USD), from real usage events. */
export function sumProjectSpend(
    events: UsageEvent[],
    projectId: string | null | undefined,
    sinceIso?: string | null,
): number {
    const id = String(projectId || '').trim();
    if (!id) return 0;
    const since = sinceIso ? new Date(sinceIso).getTime() : 0;
    const from = Number.isFinite(since) ? since : 0;
    return events.reduce(
        (sum, e) => (e.projectId === id && e.timestamp >= from ? sum + (e.estimatedCost || 0) : sum),
        0,
    );
}

/** The AD brain's task name in the ledger (open-thought writes one row per turn — USAGE-BRAIN). */
export const AD_BRAIN_TASK = 'assistant-director';

export interface BrainAlarm { spent: number; alarm: number; model: string; line: string }

/**
 * AD brain DAILY ALARM (owner 2026-11-11): today's (local day) assistant-director rows, summed. When they PASS the
 * alarm → the line Settings → Usage shows (the Bell gets a no-amount line: BrainAlarm `bellBrainAlarm`). null = under it, or alarm off (0).
 * A warning only — nothing reads this to block work.
 */
export function brainAlarm(events: UsageEvent[], alarmUsd: number, now = Date.now()): BrainAlarm | null {
    if (!(alarmUsd > 0)) return null;
    const d = new Date(now);
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const byModel = new Map<string, number>();
    let spent = 0;
    for (const e of events) {
        if (!(e.task === AD_BRAIN_TASK || e.task?.startsWith(AD_BRAIN_TASK + ':')) || e.timestamp < dayStart || e.timestamp > now) continue;
        const c = e.estimatedCost || 0;
        spent += c;
        const m = e.model || e.provider || 'an unnamed model';
        byModel.set(m, (byModel.get(m) || 0) + c);
    }
    if (spent <= alarmUsd) return null;
    const model = plainBrainName([...byModel].sort((a, b) => b[1] - a[1])[0][0]);
    const usd = (n: number) => `$${n.toFixed(2)}`;
    return { spent, alarm: alarmUsd, model, line: `The AD has used ${usd(spent)} today (alarm ${usd(alarmUsd)}) — mostly ${model}.` };
}

/** AD-FIX M1 (KC8-5, Klotho check 8: the Bell said "Mostly anthropic/claude-haiku-4.5"): a brain's plain name — the
 *  app's own label (MODEL_LABELS, without its "(via …)" door), else the id made readable ("claude-haiku-4.5" → "Claude
 *  Haiku 4.5"). Never a raw id in words the director reads. Pure (tested). */
export function plainBrainName(id: string): string {
    const label = MODEL_LABELS[id] ?? MODEL_LABELS[id.replace(/^[\w-]+\//, '')];
    if (label) return label.replace(/\s*\(via [^)]+\)\s*$/, '');
    if (/\s/.test(id) && !id.includes('/')) return id; // already words ("an unnamed model")
    const bare = id.replace(/^[\w-]+\//, '').replace(/:.*$/, '');
    const words = (t: string) => t.split(/[-_]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    return /^gpt-/i.test(bare) ? `GPT-${words(bare.slice(4))}` : words(bare);
}

/* ─── Supabase Data Fetching ─── */

async function loadFromSupabase(
    userId: string,
    channelFilter: string | undefined,
    throwOnError = false,
): Promise<UsageEvent[]> {
    let query = supabase
        .from('usage_events')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(500);

    if (channelFilter && channelFilter !== 'all') {
        query = query.eq('channel', channelFilter);
    }

    const { data, error } = await query;

    if (error) {
        console.warn('[usage-events] Supabase query failed:', error.message);
        // Loud (opt-in): the AD budget needs to know the read failed rather
        // than mistake it for "$0 spent" and auto-run on a stale cap.
        if (throwOnError) throw new Error(`usage read failed: ${error.message}`);
        return [];
    }

    if (!data || data.length === 0) return [];

    return data.map((row: any) => ({
        id: row.id,
        timestamp: new Date(row.created_at).getTime(),
        channel: row.channel,
        task: row.task || 'general',
        provider: row.provider,
        model: row.model,
        latencyMs: row.latency_ms || 0,
        estimatedCost: parseFloat(row.est_cost) || 0,
        success: row.success !== false,
        error: row.error || undefined,
        projectId: row.project_id || undefined,
    }));
}

