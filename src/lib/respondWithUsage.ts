/* ═══════════════════════════════════════════════════════════════
   respondWithUsage — API Route Response Helper

   Replaces the pattern:
     recordAICall({ channel, task, provider, ... });
     return NextResponse.json(result);

   With:
     return respondWithUsage(result, { channel, task, provider, ... }, request);

   This:
   1. Attaches _usage to the response (client localStorage cache)
   2. Inserts a usage_events row in Supabase (authoritative record)

   MGP FINISH: This is the sole Supabase writer for image/video/audio.
   generateText() is the sole writer for LLM. route() does NOT write —
   it will become the sole writer at Step 5 after legacy paths are gone.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse, after } from 'next/server';
import { recordUsageToSupabase, waitingUsageCountFor } from '@/lib/usage-recorder';

export interface UsageMeta {
    channel: 'text' | 'image' | 'video' | 'audio';
    task: string;
    provider: string;
    model?: string;
    latencyMs: number;
    estimatedCost?: number;
    success?: boolean;
    projectId?: string;
    /** The maker's own generation id for this result (authorship-ledger-v1 §3), passed through unchanged. */
    generationId?: string;
}

/**
 * Return a NextResponse.json() with _usage metadata attached,
 * AND record the event to Supabase via after() (post-flush).
 *
 * after() runs the insert AFTER the response is sent to the client,
 * so there's zero added latency — but Vercel keeps the function alive
 * until the write completes (no more frozen-mid-write on serverless).
 *
 * @param result   - The response body to send to the client
 * @param usage    - Usage metadata (channel, task, provider, cost, etc.)
 * @param request  - The incoming NextRequest (optional; provides auth for Supabase insert)
 */
export function respondWithUsage(
    result: Record<string, unknown> | unknown,
    usage: UsageMeta,
    request?: NextRequest,
    status?: number,
): NextResponse {
    const _usage = {
        channel: usage.channel,
        task: usage.task,
        provider: usage.provider,
        model: usage.model || usage.provider,
        latencyMs: usage.latencyMs,
        estimatedCost: usage.estimatedCost ?? 0,
        success: usage.success ?? true,
        ...(usage.generationId !== undefined ? { generationId: usage.generationId } : {}),
    };

    // Resolve project ID: explicit > x-project-id header (injected by apiFetch)
    const projectId = usage.projectId
        || request?.headers.get('x-project-id')
        || undefined;

    // ── Authoritative: insert into Supabase (post-flush via after()) ──
    after(() => recordUsageToSupabase(request, {
        channel: _usage.channel,
        task: _usage.task,
        provider: _usage.provider,
        model: _usage.model,
        latencyMs: _usage.latencyMs,
        estimatedCost: _usage.estimatedCost,
        success: _usage.success,
        projectId,
    }));

    // KEY-G1b: guest spend metering moved OUT of this generic hook (most routes
    // don't call respondWithUsage, so a guest's budget never moved for them).
    // It now happens in exactly 4 places — see guest-pass.ts's file header —
    // never here, to avoid double-counting a route that calls one of those too.

    // Spread result if it's an object, otherwise wrap it
    const body = typeof result === 'object' && result !== null
        ? { ...(result as Record<string, unknown>), _usage }
        : { result, _usage };

    const res = NextResponse.json(body, status ? { status } : undefined);
    // COST RECORDS NEVER VANISH: earlier rows of this user the server couldn't save → the browser pulls them (usage-outbox.ts).
    const waiting = waitingUsageCountFor(request);
    if (waiting > 0) res.headers.set('x-usage-waiting', String(waiting));
    return res;
}
