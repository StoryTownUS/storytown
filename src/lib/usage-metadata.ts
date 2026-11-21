/* ═══════════════════════════════════════════════════════════════
   Usage Metadata — Server-Side Helper
   
   Generates a _usage object to attach to API route responses.
   The client-side fetchAI() wrapper extracts this and calls
   recordUsageEvent() to persist it in localStorage.
   
   Usage in routes:
     import { makeUsage } from '@/lib/usage-metadata';
     return NextResponse.json({ ...result, _usage: makeUsage({ ... }) });
   ═══════════════════════════════════════════════════════════════ */

export interface UsageMetadata {
    channel: 'text' | 'image' | 'video' | 'audio';
    task: string;
    provider: string;
    model?: string;
    latencyMs: number;
    estimatedCost: number;
    success: boolean;
    /** The maker's own generation id for this result (authorship-ledger-v1 §3), passed through unchanged. */
    generationId?: string;
}

/** Build a _usage object for the API response */
export function makeUsage(opts: {
    channel: 'text' | 'image' | 'video' | 'audio';
    task: string;
    provider: string;
    model?: string;
    latencyMs: number;
    estimatedCost?: number;
    success?: boolean;
    generationId?: string;
}): UsageMetadata {
    return {
        channel: opts.channel,
        task: opts.task,
        provider: opts.provider,
        model: opts.model,
        latencyMs: opts.latencyMs,
        estimatedCost: opts.estimatedCost ?? 0,
        success: opts.success ?? true,
        generationId: opts.generationId,
    };
}
