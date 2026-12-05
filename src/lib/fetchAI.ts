/* ═══════════════════════════════════════════════════════════════
   fetchAI — Client-Side AI API Wrapper
   
   Drop-in replacement for fetch() when calling AI routes.
   Extracts _usage metadata from the JSON response and records
   it in the per-user client-side usage store (localStorage).
   
   NOTE: localStorage is a LOCAL CACHE only. The authoritative
   usage record lives in Supabase (usage_events table), written
   server-side by respondWithUsage(). This cache provides instant
   UI feedback before the Supabase round-trip completes.
   
   Usage:
     import { fetchAI } from '@/lib/fetchAI';
     const res = await fetchAI('/api/generate-image', { method: 'POST', ... });
     // Usage is automatically recorded if the response contains _usage
   
   For streaming routes (SSE), use fetchAIStream() which reads a
   final [USAGE] event from the SSE stream.
   ═══════════════════════════════════════════════════════════════ */

import { recordUsageEvent } from '@/lib/usageStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

/**
 * Fetch an AI API route, automatically recording usage if the
 * response contains a _usage field.
 * 
 * Returns the parsed JSON response (without the _usage field).
 */
export async function fetchAI(
    url: string,
    init?: RequestInit,
): Promise<Response> {
    // Inject auth headers so server-side usage recorder can identify the user
    const authHeaders = await getAuthHeaders();
    const mergedInit: RequestInit = {
        ...init,
        headers: {
            ...authHeaders,
            ...(init?.headers || {}),
        },
    };
    const res = await fetch(url, mergedInit);
    // COST RECORDS NEVER VANISH: the server says some of this director's cost rows wait unsaved → keep them here too.
    if (res.headers.get('x-usage-waiting')) void import('@/lib/usage-outbox').then((m) => m.pullWaitingUsage());

    // Clone the response so the caller can still read it
    // We'll peek at the JSON to extract _usage
    if (res.ok) {
        try {
            const cloned = res.clone();
            const json = await cloned.json();
            if (json && json._usage) {
                const u = json._usage;
                recordUsageEvent({
                    channel: u.channel || 'text',
                    task: u.task || 'general',
                    provider: u.provider || 'unknown',
                    model: u.model,
                    latencyMs: u.latencyMs || 0,
                    estimatedCost: u.estimatedCost || 0,
                    success: u.success !== false,
                    generationId: u.generationId,
                });
            }
        } catch {
            // Not JSON or parse error — that's fine, skip usage recording
        }
    }

    return res;
}

/**
 * Lightweight: record usage from a response that's already been parsed.
 * Use when you've already called res.json() and have the data.
 */
export function recordUsageFromResponse(data: Record<string, unknown>, extra?: { size?: string }): string | undefined {
    if (!data || !data._usage) return undefined;
    const u = data._usage as Record<string, unknown>;
    return recordUsageEvent({
        channel: (u.channel as 'text' | 'image' | 'video' | 'audio') || 'text',
        task: (u.task as string) || 'general',
        provider: (u.provider as string) || 'unknown',
        model: u.model as string | undefined,
        latencyMs: (u.latencyMs as number) || 0,
        estimatedCost: (u.estimatedCost as number) || 0,
        success: u.success !== false,
        generationId: u.generationId as string | undefined,
        ...(extra?.size ? { size: extra.size } : {}),
    });
}
