/* ═══════════════════════════════════════════════════════════════
   useUsageData — React Hook for Usage Tab / Live Statement

   Source of truth: Supabase `usage_events` table (RLS-scoped).
   Fallback: localStorage `usageStore` for anonymous users.

   Usage:
     const { stats, events, loading, refresh, clear } = useUsageData('image', 'month');
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { isPersonalMode } from '@/lib/personal-mode';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import {
    clearUsageEvents,
    type UsageEvent,
    type UsageStats,
    type UsageTaskStats,
    type UsageProviderStats,
    type UsageCategoryStats,
    type UsageProjectStats,
} from '@/lib/usageStore';
// The ONE usage ledger door lives in a plain `.ts` module (no React/jsx) so the
// headless AD MCP server can import it too — see src/hooks/usage-events.ts.
import { loadUsageEvents, sumProjectSpend } from '@/hooks/usage-events';

export { loadUsageEvents, sumProjectSpend };
import { getProjects } from '@/lib/projectStore';
import { useProjectStore } from '@/stores/project-store';

export type UsagePeriod = 'today' | 'week' | 'month' | 'all';

interface UseUsageDataReturn {
    stats: UsageStats | null;
    events: UsageEvent[];
    loading: boolean;
    /** The read failed: the plain line to show (USAGE_READ_ERROR_LINE). null = the read answered. */
    error: string | null;
    refresh: () => void;
    clear: () => Promise<void>;
}

/** Settings → Usage when the ledger read fails (loud, plain words; the detail goes to console.error). */
export const USAGE_READ_ERROR_LINE = "Couldn't read your usage — check your connection, then press Refresh.";

/** Max events to show in the recent-calls list */
const MAX_RECENT = 30;

/** Get the start-of-period timestamp for a given period */
function periodStart(period: UsagePeriod): number {
    if (period === 'all') return 0;
    const now = new Date();
    if (period === 'today') {
        return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    }
    if (period === 'week') {
        const day = now.getDay();
        const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Monday
        return new Date(now.getFullYear(), now.getMonth(), diff).getTime();
    }
    // month
    return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

/** Build a project_id → name lookup from localStorage + active project */
function buildProjectNameMap(): Map<string, string> {
    const map = new Map<string, string>();
    try {
        const projects = getProjects();
        for (const p of projects) {
            if (p.id && p.name) map.set(p.id, p.name);
        }
    } catch { /* non-fatal */ }
    // Merge the active (loaded) project — it may not be in the saved list yet
    try {
        const active = useProjectStore.getState().project;
        if (active?.id && active?.name) map.set(active.id, active.name);
    } catch { /* non-fatal — SSR guard */ }
    return map;
}

/**
 * React hook that fetches usage data from Supabase for authenticated users,
 * falling back to localStorage for anonymous sessions.
 *
 * @param channelFilter - 'all' | 'text' | 'image' | 'video' | 'audio'
 * @param period - 'today' | 'week' | 'month' | 'all' (default: 'month')
 */
export function useUsageData(channelFilter?: string, period: UsagePeriod = 'month'): UseUsageDataReturn {
    const { user } = useAuth();
    const [allEvents, setAllEvents] = useState<UsageEvent[]>([]);
    const [loading, setLoading] = useState(true); // the first read starts at mount: never "no calls" before it answers
    const [error, setError] = useState<string | null>(null);

    // Project name map (stable across renders unless projects change)
    const projectNameMap = useMemo(() => buildProjectNameMap(), []);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            // COST RECORDS NEVER VANISH: rows the server couldn't save are fetched + saved by this browser (usage-outbox.ts),
            // in the background (the read never waits on it); when any landed, the list is read once more.
            if (user?.id && !isPersonalMode()) {
                const uid = user.id;
                void import('@/lib/usage-outbox').then(async (m) => {
                    await m.pullWaitingUsage();
                    if ((await m.flushUsageOutbox()).sent > 0) setAllEvents(await loadUsageEvents({ userId: uid, channel: channelFilter }));
                }).catch((e) => console.error('[usage] waiting cost rows could not be sent:', e));
            }
            // ONE door — the plain loader the AD budget also calls.
            const events = await loadUsageEvents({ userId: user?.id, channel: channelFilter });
            setAllEvents(events);
            setError(null);
        } catch (err) {
            // never "no calls" for a read that failed (loading-everywhere leftover, owner 2026-11-29)
            console.error('[usage] the usage read failed:', err);
            setAllEvents([]);
            setError(USAGE_READ_ERROR_LINE);
        }
        setLoading(false);
    }, [user?.id, channelFilter]);

    useEffect(() => {
        load();
    }, [load]);

    // ── Period-filtered events (client-side) ──
    const filteredEvents = useMemo(() => {
        const start = periodStart(period);
        if (start === 0) return allEvents;
        return allEvents.filter(e => e.timestamp >= start);
    }, [allEvents, period]);

    // ── Compute stats from filtered events ──
    const stats = useMemo(() => {
        if (filteredEvents.length === 0) {
            return {
                totalCalls: 0, totalEstCost: 0, avgLatencyMs: 0,
                successRate: 100, byTask: [], byProvider: [], byCategory: [], byProject: [],
            };
        }
        return aggregateStats(filteredEvents, projectNameMap);
    }, [filteredEvents, projectNameMap]);

    // ── Recent events (for the ledger) ──
    const events = useMemo(() => filteredEvents.slice(0, MAX_RECENT), [filteredEvents]);

    const clear = useCallback(async () => {
        if (user?.id && !isPersonalMode()) {
            await supabase
                .from('usage_events')
                .delete()
                .eq('user_id', user.id);
        }
        clearUsageEvents();
        setAllEvents([]);
    }, [user?.id]);

    return { stats: error ? null : stats, events, loading, error, refresh: load, clear };
}

/* ─── Aggregation ─── */

function aggregateStats(
    mapped: UsageEvent[],
    projectNameMap: Map<string, string>,
): UsageStats {
    const totalCalls = mapped.length;
    const successCount = mapped.filter(e => e.success).length;
    const totalEstCost = mapped.reduce((s, e) => s + e.estimatedCost, 0);
    const avgLatencyMs = Math.round(
        mapped.reduce((s, e) => s + e.latencyMs, 0) / totalCalls
    );

    // Per-task
    const taskMap = new Map<string, UsageEvent[]>();
    for (const e of mapped) {
        const key = `${e.channel}:${e.task}`;
        const arr = taskMap.get(key) || [];
        arr.push(e);
        taskMap.set(key, arr);
    }
    const byTask: UsageTaskStats[] = [];
    for (const [, taskEvents] of taskMap) {
        const tc = taskEvents.length;
        const sc = taskEvents.filter(e => e.success).length;
        const first = taskEvents[0];
        byTask.push({
            task: first.task,
            channel: first.channel,
            totalCalls: tc,
            successRate: Math.round((sc / tc) * 100),
            avgLatencyMs: Math.round(taskEvents.reduce((s, e) => s + e.latencyMs, 0) / tc),
            totalEstCost: taskEvents.reduce((s, e) => s + e.estimatedCost, 0),
        });
    }
    byTask.sort((a, b) => b.totalCalls - a.totalCalls);

    // Per-provider
    const provMap = new Map<string, UsageEvent[]>();
    for (const e of mapped) {
        const arr = provMap.get(e.provider) || [];
        arr.push(e);
        provMap.set(e.provider, arr);
    }
    const byProvider: UsageProviderStats[] = [];
    for (const [provider, pEvents] of provMap) {
        const pc = pEvents.length;
        const psc = pEvents.filter(e => e.success).length;
        byProvider.push({
            provider,
            totalCalls: pc,
            totalEstCost: pEvents.reduce((s, e) => s + e.estimatedCost, 0),
            successRate: Math.round((psc / pc) * 100),
        });
    }
    byProvider.sort((a, b) => b.totalEstCost - a.totalEstCost);

    // Per-category (channel)
    const catMap = new Map<string, UsageEvent[]>();
    for (const e of mapped) {
        const arr = catMap.get(e.channel) || [];
        arr.push(e);
        catMap.set(e.channel, arr);
    }
    const byCategory: UsageCategoryStats[] = [];
    for (const [category, cEvents] of catMap) {
        const cc = cEvents.length;
        const csc = cEvents.filter(e => e.success).length;
        byCategory.push({
            category,
            totalCalls: cc,
            totalEstCost: cEvents.reduce((s, e) => s + e.estimatedCost, 0),
            successRate: Math.round((csc / cc) * 100),
        });
    }
    byCategory.sort((a, b) => b.totalEstCost - a.totalEstCost);

    // Per-project
    const projMap = new Map<string, UsageEvent[]>();
    for (const e of mapped) {
        const pid = e.projectId || '_unassigned';
        const arr = projMap.get(pid) || [];
        arr.push(e);
        projMap.set(pid, arr);
    }
    const byProject: UsageProjectStats[] = [];
    for (const [projectId, pEvents] of projMap) {
        const name = projectId === '_unassigned'
            ? 'Unassigned'
            : (projectNameMap.get(projectId) || projectId.slice(0, 12));
        byProject.push({
            projectId,
            projectName: name,
            totalCalls: pEvents.length,
            totalEstCost: pEvents.reduce((s, e) => s + e.estimatedCost, 0),
        });
    }
    byProject.sort((a, b) => b.totalEstCost - a.totalEstCost);

    return {
        totalCalls,
        totalEstCost,
        avgLatencyMs,
        successRate: Math.round((successCount / totalCalls) * 100),
        byTask,
        byProvider,
        byCategory,
        byProject,
    };
}
