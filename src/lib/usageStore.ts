/* ═══════════════════════════════════════════════════════════════
   Usage Store — Client-Side Per-User AI Usage Tracking
   
   Stores AI call events in localStorage, scoped per user via
   scopedKey(). This is the user's OWN data — never sent to any
   server, never mixed with other users.
   
   The server-side llmLogger.ts keeps an in-memory ring buffer
   for the current-session dashboard; this store provides the
   PERSISTENT view that survives deploys and page refreshes.
   
   Architecture:
   - Client calls recordUsageEvent() after each AI API call returns
   - Events are appended to a ring buffer in localStorage
   - getUsageStats() computes byProvider / byCategory aggregations
   - SettingsPanel reads from this store, not from /api/llm-logs
   ═══════════════════════════════════════════════════════════════ */

import { scopedKey } from '@/lib/user-storage';
import { useProjectStore } from '@/stores/project-store';

const STORAGE_KEY = 'storytown-usage-log';
const MAX_EVENTS = 500; // more generous for client; localStorage has ~5MB

/** Where the app keeps the identity of the project that is open right now.
 *  Written by project-store on every open/new; it is the SAME `projectId` the
 *  rest of the app uses (apiFetch sends it as x-project-id). */
const ACTIVE_PROJECT_KEY = 'storytown-active-project-id';

/**
 * The project a usage event belongs to — the ONE door both the ledger and the
 * AD budget read from. Prefers the live store (the project open in this tab);
 * falls back to the remembered active-project id when the store isn't loaded
 * yet (e.g. a call fired during hydration). Never throws: an unreadable source
 * yields undefined, and the event simply carries no project (it is still
 * counted in the user's totals).
 *
 * ⚠️ WHY HERE AND NOT AT THE CALL SITES: `fetchAI` / `OpenThoughtPanel` never
 * passed a projectId, so every one of the ledger's events was unattributed and
 * `sumProjectSpend` (→ the AD's per-project cap) always read $0 spent — the cap
 * could never trip. Filling it in ONE place (the recorder) means no call site
 * can forget again.
 */
export function currentProjectIdForUsage(): string | undefined {
    try {
        // The project store imports nothing from here, so a static import is safe
        // (no cycle). Read through the store so the open project always wins.
        const id = useProjectStore.getState().project?.id;
        if (id) return String(id);
    } catch { /* store not ready yet — fall through to the remembered id */ }
    try {
        // The remembered id is a browser-only fallback (hydration raced the store).
        if (typeof window === 'undefined') return undefined;
        const remembered = localStorage.getItem(ACTIVE_PROJECT_KEY);
        return remembered ? String(remembered) : undefined;
    } catch { return undefined; }
}

// ── Event Type ──

export interface UsageEvent {
    id: string;
    timestamp: number;
    channel: 'text' | 'image' | 'video' | 'audio';
    task: string;
    provider: string;
    model?: string;
    latencyMs: number;
    estimatedCost: number;
    success: boolean;
    error?: string;
    projectId?: string;
    /** Provider credits this call used, when the provider counts in credits (World Labs 3D set, t_b58d8805). */
    credits?: number;
    /** The maker's own generation id for this call (authorship-ledger-v1 §3), when the provider gave us one. */
    generationId?: string;
    /** "1280x720·5s" — what was made, so the job estimate compares like with like (job-status, 2026-11-13). */
    size?: string;
    /** FIX N1 (KC9-7, 2026-11-18): the time the director REALLY waited for this video — the make's start → the finished
     *  take saved, stamped on finish (`stampFinishedWait`). `latencyMs` on a video row is only the server call: a job that
     *  outlived the route's poll loop counted only from that give-up to the finished poll (4–15 s for a 1–2 min wait).
     *  Rows without `waitKind: 'finished'` are never read as a wait (ad-background-job `pastRunsWait`). */
    waitMs?: number;
    waitKind?: 'finished';
}

// ── Aggregation Types ──

export interface UsageProviderStats {
    provider: string;
    totalCalls: number;
    totalEstCost: number;
    successRate: number;
}

export interface UsageCategoryStats {
    category: string;
    totalCalls: number;
    totalEstCost: number;
    successRate: number;
}

export interface UsageTaskStats {
    task: string;
    channel: string;
    totalCalls: number;
    successRate: number;
    avgLatencyMs: number;
    totalEstCost: number;
}

export interface UsageProjectStats {
    projectId: string;
    projectName: string;
    totalCalls: number;
    totalEstCost: number;
}

export interface UsageStats {
    totalCalls: number;
    totalEstCost: number;
    avgLatencyMs: number;
    successRate: number;
    byTask: UsageTaskStats[];
    byProvider: UsageProviderStats[];
    byCategory: UsageCategoryStats[];
    byProject: UsageProjectStats[];
}

// ── Storage Helpers ──

function loadEvents(): UsageEvent[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem(scopedKey(STORAGE_KEY));
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveEvents(events: UsageEvent[]): void {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(events));
    } catch { /* quota exceeded — silently drop oldest */ }
}

// ── Public API ──

/**
 * Record a usage event (call from client after API response).
 *
 * ONE DOOR for project attribution: when the caller didn't name a project, we
 * stamp the project that is open right now (currentProjectIdForUsage). Callers
 * that DO know their project (and pass one) keep it — we never overwrite.
 * Without this the ledger's events carried no projectId and the AD's
 * per-project cap read $0 spent forever.
 */
/** GPU TEST H3: a GPU run's share of the cloud GPU rental, in words (registered by cloud-gpu.ts — it imports this
 *  module, so it hands the rule in rather than this file importing it). '' = no rental (a local GPU). */
let gpuShareWords: ((ms: number) => string) | null = null;
export function setGpuShareWords(fn: ((ms: number) => string) | null): void { gpuShareWords = fn; }

/** A GPU run (ok or failed) says what part of the rental it used; the money itself stays on the rental's ONE row. */
function withGpuShare(event: Omit<UsageEvent, 'id' | 'timestamp'>): Omit<UsageEvent, 'id' | 'timestamp'> {
    const share = event.provider === 'comfyui' && gpuShareWords ? gpuShareWords(event.latencyMs) : '';
    return share ? { ...event, model: `${event.model ?? 'your GPU time'} · ${share}` } : event;
}

export const GPU_CANCELLED = 'Cancelled by you';
const CANCEL_WINDOW_MS = 120_000;
/** Cancels whose run may still write its own failed row (the runner / Bridge poll sees "interrupted" after the cancel). */
const armedCancels: { promptId: string; until: number }[] = [];
const isGpuFail = (e: Pick<UsageEvent, 'provider' | 'success' | 'error'>) => e.provider === 'comfyui' && !e.success && e.error !== GPU_CANCELLED;
const sameRun = (promptId: string, generationId?: string) => !generationId || generationId === promptId;

/** GPU activity: ONE cancel = ONE Usage row (`row`; null = it never ran on the GPU → no row). The run's own failure
 *  path (the SAME `recordUsageEvent` failed row, GPU test H3) may land before the cancel's read-back ends → that row
 *  is REPLACED; or after → it is dropped. ponytail: a failed row with no generationId inside the 2-min window
 *  is taken as this cancel's — carry the prompt id on every GPU row if two GPU jobs fail together for real. */
export function recordGpuCancel(promptId: string, sentAt: number, row: Omit<UsageEvent, 'id' | 'timestamp'> | null): void {
    const events = loadEvents();
    const i = events.findIndex((e) => e.timestamp >= sentAt && isGpuFail(e) && sameRun(promptId, e.generationId));
    if (i >= 0) {
        if (row) events[i] = { ...withGpuShare(row), ...(events[i].projectId ? { projectId: events[i].projectId } : {}), id: events[i].id, timestamp: events[i].timestamp };
        else events.splice(i, 1);
        saveEvents(events);
    } else if (row) recordUsageEvent(row);
    armedCancels.push({ promptId, until: Date.now() + CANCEL_WINDOW_MS });
}

export function recordUsageEvent(event: Omit<UsageEvent, 'id' | 'timestamp'>): string | undefined {
    if (isGpuFail(event)) {
        const now = Date.now();
        const k = armedCancels.findIndex((c) => c.until > now && sameRun(c.promptId, event.generationId));
        if (k >= 0) { armedCancels.splice(k, 1); return undefined; } // that run was cancelled — its ONE row is the cancel's
    }
    event = withGpuShare(event);
    const events = loadEvents();
    const projectId = event.projectId || currentProjectIdForUsage();
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    events.push({
        ...event,
        ...(projectId ? { projectId } : {}),
        id,
        timestamp: Date.now(),
    });
    // Trim ring buffer
    const trimmed = events.length > MAX_EVENTS
        ? events.slice(events.length - MAX_EVENTS)
        : events;
    saveEvents(trimmed);
    // Authorship record: every AI result is a line in the creator's record (listener: use-authorship-capture).
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('st:ai-result', { detail: { ...event, ...(projectId ? { projectId } : {}) } }));
    }
    return id;
}

/** FIX N1 (KC9-7): the video row `id` (what `recordUsageEvent` returned for that run) gets the director's REAL wait —
 *  `startedAt` (the make started) → now (the finished take is saved) — marked `waitKind: 'finished'`. Loud when the row
 *  is gone (the wait is then simply not counted — never a guessed one). */
export function stampFinishedWait(id: string | undefined, startedAt: number, now = Date.now()): boolean {
    const events = loadEvents();
    const e = id ? events.find((x) => x.id === id) : undefined;
    if (!e || !(startedAt > 0) || now < startedAt) {
        console.warn('[usage] the video\'s wait was not recorded — its Usage row was not found', { id, startedAt });
        return false;
    }
    e.waitMs = now - startedAt;
    e.waitKind = 'finished';
    saveEvents(events);
    return true;
}

/** Get all events (newest first), optionally filtered by channel */
export function getUsageEvents(channelFilter?: string): UsageEvent[] {
    const events = loadEvents();
    const filtered = channelFilter
        ? events.filter(e => e.channel === channelFilter)
        : events;
    return [...filtered].reverse();
}

/** Get aggregated stats from the client-side log */
export function getUsageStats(channelFilter?: string): UsageStats {
    const events = loadEvents();
    const filtered = channelFilter
        ? events.filter(e => e.channel === channelFilter)
        : events;

    if (filtered.length === 0) {
        return {
            totalCalls: 0, totalEstCost: 0, avgLatencyMs: 0,
            successRate: 100, byTask: [], byProvider: [], byCategory: [], byProject: [],
        };
    }

    const totalCalls = filtered.length;
    const successCount = filtered.filter(e => e.success).length;
    const totalEstCost = filtered.reduce((s, e) => s + e.estimatedCost, 0);
    const avgLatencyMs = Math.round(
        filtered.reduce((s, e) => s + e.latencyMs, 0) / totalCalls
    );

    // Per-task
    const taskMap = new Map<string, UsageEvent[]>();
    for (const e of filtered) {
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
    for (const e of filtered) {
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
    for (const e of filtered) {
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

    return {
        totalCalls,
        totalEstCost,
        avgLatencyMs,
        successRate: Math.round((successCount / totalCalls) * 100),
        byTask,
        byProvider,
        byCategory,
        byProject: [],
    };
}

/** Clear all usage data for the current user */
export function clearUsageEvents(): void {
    if (typeof window === 'undefined') return;
    try {
        localStorage.removeItem(scopedKey(STORAGE_KEY));
    } catch { /* ignore */ }
}
