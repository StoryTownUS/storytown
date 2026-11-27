/* ─── API Route: /api/llm-logs ─── */
/* Serves AI activity data to the dashboard (all channels) */

import { NextRequest, NextResponse } from 'next/server';
import { getAILogs, getAIStats, clearLogs } from '@/lib/llm';
import type { AIChannel } from '@/lib/llm';

// ── Production guard: dev tooling must not be public ──
const IS_PROD = process.env.NODE_ENV === 'production';
const PROD_404 = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

/** GET — return logs + aggregated stats, optionally filtered by channel */
export async function GET(request: NextRequest) {
    if (IS_PROD) return PROD_404();
    try {
        const channel = request.nextUrl.searchParams.get('channel') as AIChannel | null;
        const validChannel = channel && ['text', 'image', 'video'].includes(channel) ? channel : undefined;

        return NextResponse.json({
            logs: getAILogs(validChannel),
            stats: getAIStats(validChannel),
        });
    } catch (err) {
        console.error('[llm-logs] GET failed:', err);
        return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to load logs' }, { status: 500 });
    }
}

/** DELETE — clear all logs */
export async function DELETE() {
    if (IS_PROD) return PROD_404();
    try {
        clearLogs();
        return NextResponse.json({ cleared: true });
    } catch (err) {
        console.error('[llm-logs] DELETE failed:', err);
        return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to clear logs' }, { status: 500 });
    }
}

