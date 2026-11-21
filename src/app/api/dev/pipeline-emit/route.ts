/* ─── Story Town — API Route: /api/dev/pipeline-emit ─── */
/* Bridge for client-side code to emit pipeline events to the server-side bus. */
/* Fire-and-forget: the client doesn't need the response. */

import { NextRequest, NextResponse } from 'next/server';
import { pipelineStart, pipelineDone, pipelineError, pipelineWire } from '@/lib/pipeline-bus';

// ── Production guard: dev tooling must not be public ──
const IS_PROD = process.env.NODE_ENV === 'production';

interface EmitRequest {
    action: 'start' | 'done' | 'error' | 'wire';
    nodeId: string;
    label: string;
    meta?: Record<string, unknown>;
    /** For wire action */
    targetId?: string;
}

export async function POST(request: NextRequest) {
    if (IS_PROD) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    try {
        const body: EmitRequest = await request.json();
        const { action, nodeId, label, meta, targetId } = body;

        switch (action) {
            case 'start':
                pipelineStart(nodeId, label, meta);
                break;
            case 'done':
                pipelineDone(nodeId, label, meta);
                break;
            case 'error':
                pipelineError(nodeId, label, (meta?.message as string) || 'Unknown error');
                break;
            case 'wire':
                if (targetId) {
                    const wireData = (meta?.data as Record<string, unknown>) || meta || {};
                    pipelineWire(nodeId, targetId, wireData);
                }
                break;
        }

        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error('[pipeline-emit] Error:', error);
        return NextResponse.json({ error: 'Failed to emit event' }, { status: 500 });
    }
}
