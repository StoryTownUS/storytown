/* ─── AI Operations — Activity Logger ─── */
/* Channel-agnostic AI telemetry: text, image, video.               */
/* In-memory ring buffer for live operational visibility.            */
/* Storage: in-memory only (server-side). Persistent per-user       */
/* usage lives client-side in localStorage (see usageStore.ts).     */

import { estimateCost } from './llmPricing';
import type { AIChannel, AITask } from './llmTypes';

// Re-export types so existing imports from './llmLogger' still work
export type { AIChannel, AITask };

// ════════════════════════════════════════════════
// ▸ LOG ENTRY TYPE
// ════════════════════════════════════════════════
export interface AICallLog {
    id: string;
    timestamp: number;

    // What kind of generation
    channel: AIChannel;

    // Product-level intent
    task: AITask;

    // Route/component/panel that triggered this call
    source?: string;

    // Provider & model (stable internal IDs, not display names)
    provider: string;
    model?: string;

    // Performance
    latencyMs: number;

    // Cost (label as "Est." in any UI)
    estimatedCost: number;

    // Result
    success: boolean;
    error?: string;
    errorCode?: NormalizedErrorCode;
    status?: 'started' | 'completed' | 'failed';

    // Token usage (text channel only)
    usage?: {
        inputTokens?: number;
        outputTokens?: number;
        totalTokens?: number;
        inputChars?: number;
    };

    // Channel-specific extras
    metadata?: {
        // Text-specific
        finishReason?: string;
        // Image-specific
        imageSize?: string;
        entityName?: string;
        entityType?: string;
        // Video-specific
        videoDuration?: number;
        videoResolution?: string;
    };
}

// Backward compatibility alias
export type LLMCallLog = AICallLog;

export type NormalizedErrorCode =
    | 'auth_error'
    | 'rate_limit'
    | 'timeout'
    | 'network_error'
    | 'provider_error'
    | 'no_content'
    | 'cut_off'
    | 'unknown_error';

// ════════════════════════════════════════════════
// ▸ AGGREGATED STATS
// ════════════════════════════════════════════════
export interface TaskStats {
    task: AITask;
    channel: AIChannel;
    totalCalls: number;
    successCount: number;
    failureCount: number;
    successRate: number;        // 0-100
    avgLatencyMs: number;
    totalEstCost: number;
    totalTokens: number;
}

export interface ProviderStats {
    provider: string;
    totalCalls: number;
    totalEstCost: number;
    successRate: number;
}

export interface CategoryStats {
    category: AIChannel;
    totalCalls: number;
    totalEstCost: number;
    successRate: number;
}

export interface AggregatedStats {
    totalCalls: number;
    totalEstCost: number;
    avgLatencyMs: number;
    successRate: number;
    byTask: TaskStats[];
    byProvider: ProviderStats[];
    byCategory: CategoryStats[];
}

// ════════════════════════════════════════════════
// ▸ ERROR NORMALIZATION
// ════════════════════════════════════════════════
export function normalizeErrorCode(errorCode?: string, errorMessage?: string): NormalizedErrorCode {
    const code = (errorCode || '').toLowerCase();
    const msg = (errorMessage || '').toLowerCase();

    if (code === 'missing_key' || msg.includes('api key') || msg.includes('unauthorized') || msg.includes('401')) {
        return 'auth_error';
    }
    if (code === 'rate_limit' || msg.includes('429') || msg.includes('rate limit')) {
        return 'rate_limit';
    }
    if (code === 'timeout' || msg.includes('timeout') || msg.includes('abort') || msg.includes('etimedout')) {
        return 'timeout';
    }
    if (msg.includes('fetch failed') || msg.includes('network') || msg.includes('econnrefused') || msg.includes('dns')) {
        return 'network_error';
    }
    if (code === 'no_content') {
        return 'no_content';
    }
    if (code === 'cut_off') {
        return 'cut_off';
    }
    if (code === 'upstream_failure' || msg.includes('http 5')) {
        return 'provider_error';
    }
    return 'unknown_error';
}

// ════════════════════════════════════════════════
// ▸ RING BUFFER (in-memory only — no disk I/O)
// ════════════════════════════════════════════════
const MAX_ENTRIES = 200;
let logs: AICallLog[] = [];

/** Generate a unique ID */
function makeId(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** Record any AI call — text, image, or video */
export function recordAICall(entry: Omit<AICallLog, 'id' | 'timestamp'>): void {
    const log: AICallLog = {
        ...entry,
        id: makeId(),
        timestamp: Date.now(),
    };

    logs.push(log);

    // Trim to ring buffer size
    if (logs.length > MAX_ENTRIES) {
        logs = logs.slice(logs.length - MAX_ENTRIES);
    }
}

/**
 * Backward compat: old LLM-only recordCall signature.
 * Maps flat token fields into the new { usage, metadata } shape.
 */
export function recordCall(entry: {
    task: AITask;
    model: string;
    provider: string;
    source?: string;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    inputChars?: number;
    success: boolean;
    error?: string;
    normalizedErrorCode?: NormalizedErrorCode;
    finishReason?: string;
}): void {
    recordAICall({
        channel: 'text',
        task: entry.task,
        source: entry.source,
        provider: entry.provider,
        model: entry.model,
        latencyMs: entry.latencyMs,
        estimatedCost: estimateCost(entry.model, entry.inputTokens, entry.outputTokens),
        success: entry.success,
        error: entry.error,
        errorCode: entry.normalizedErrorCode,
        usage: {
            inputTokens: entry.inputTokens,
            outputTokens: entry.outputTokens,
            totalTokens: entry.totalTokens,
            inputChars: entry.inputChars,
        },
        metadata: {
            finishReason: entry.finishReason,
        },
    });
}

/** Get all logged calls (newest first) */
export function getAILogs(channelFilter?: AIChannel): AICallLog[] {
    const result = channelFilter
        ? logs.filter(l => l.channel === channelFilter)
        : logs;
    return [...result].reverse();
}
/** Backward compat alias */
export const getLogs = getAILogs;

/** Get aggregated stats */
export function getAIStats(channelFilter?: AIChannel): AggregatedStats {
    const filtered = channelFilter ? logs.filter(l => l.channel === channelFilter) : logs;

    if (filtered.length === 0) {
        return { totalCalls: 0, totalEstCost: 0, avgLatencyMs: 0, successRate: 100, byTask: [], byProvider: [], byCategory: [] };
    }

    const totalCalls = filtered.length;
    const successCount = filtered.filter(l => l.success).length;
    const totalEstCost = filtered.reduce((sum, l) => sum + l.estimatedCost, 0);
    const avgLatencyMs = Math.round(filtered.reduce((sum, l) => sum + l.latencyMs, 0) / totalCalls);

    // Per-task aggregation (keyed by task+channel)
    const taskMap = new Map<string, AICallLog[]>();
    for (const log of filtered) {
        const key = `${log.channel}:${log.task}`;
        const arr = taskMap.get(key) || [];
        arr.push(log);
        taskMap.set(key, arr);
    }

    const byTask: TaskStats[] = [];
    for (const [, taskLogs] of taskMap) {
        const tc = taskLogs.length;
        const sc = taskLogs.filter(l => l.success).length;
        const first = taskLogs[0];
        byTask.push({
            task: first.task,
            channel: first.channel,
            totalCalls: tc,
            successCount: sc,
            failureCount: tc - sc,
            successRate: Math.round((sc / tc) * 100),
            avgLatencyMs: Math.round(taskLogs.reduce((s, l) => s + l.latencyMs, 0) / tc),
            totalEstCost: taskLogs.reduce((s, l) => s + l.estimatedCost, 0),
            totalTokens: taskLogs.reduce((s, l) => (l.usage?.totalTokens || 0) + s, 0),
        });
    }

    // Sort by total calls descending
    byTask.sort((a, b) => b.totalCalls - a.totalCalls);

    // Per-provider aggregation
    const providerMap = new Map<string, AICallLog[]>();
    for (const log of filtered) {
        const arr = providerMap.get(log.provider) || [];
        arr.push(log);
        providerMap.set(log.provider, arr);
    }
    const byProvider: ProviderStats[] = [];
    for (const [provider, pLogs] of providerMap) {
        const pc = pLogs.length;
        const psc = pLogs.filter(l => l.success).length;
        byProvider.push({
            provider,
            totalCalls: pc,
            totalEstCost: pLogs.reduce((s, l) => s + l.estimatedCost, 0),
            successRate: Math.round((psc / pc) * 100),
        });
    }
    byProvider.sort((a, b) => b.totalEstCost - a.totalEstCost);

    // Per-category (channel) aggregation
    const catMap = new Map<AIChannel, AICallLog[]>();
    for (const log of filtered) {
        const arr = catMap.get(log.channel) || [];
        arr.push(log);
        catMap.set(log.channel, arr);
    }
    const byCategory: CategoryStats[] = [];
    for (const [category, cLogs] of catMap) {
        const cc = cLogs.length;
        const csc = cLogs.filter(l => l.success).length;
        byCategory.push({
            category,
            totalCalls: cc,
            totalEstCost: cLogs.reduce((s, l) => s + l.estimatedCost, 0),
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
    };
}
/** Backward compat alias */
export const getStats = getAIStats;

/** Clear all logs */
export function clearLogs(): void {
    logs = [];
}
