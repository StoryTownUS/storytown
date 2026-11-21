/* ─── Story Town — SSE: Pipeline Events Stream ─── */
/* Streams real-time agent lifecycle events to the debugger UI. */

import {
    subscribePipeline,
    getPipelineEvents,
    NODE_REGISTRY,
    WIRE_REGISTRY,
} from '@/lib/pipeline-bus';
import type { PipelineEvent } from '@/lib/pipeline-bus';
import { NextResponse } from 'next/server';

// ── Production guard: dev tooling must not be public ──
const IS_PROD = process.env.NODE_ENV === 'production';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * GET /api/dev/pipeline-events
 * SSE endpoint using Response + ReadableStream with async pull pattern.
 * This keeps the connection open indefinitely in Next.js Turbopack.
 */
export async function GET(): Promise<Response> {
    if (IS_PROD) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const encoder = new TextEncoder();

    // Use a shared queue to bridge between the pipeline subscriber and the stream pull
    let resolveWait: (() => void) | null = null;
    const queue: string[] = [];
    let closed = false;

    // 1. Queue the init payload
    const initPayload = JSON.stringify({
        type: 'init',
        nodes: NODE_REGISTRY,
        wires: WIRE_REGISTRY,
    });
    queue.push(`data: ${initPayload}\n\n`);

    // 2. Queue buffered historical events
    const history = getPipelineEvents();
    for (const event of history) {
        queue.push(`data: ${JSON.stringify(event)}\n\n`);
    }

    // 3. Subscribe to live events — push into queue
    const unsubscribe = subscribePipeline((event: PipelineEvent) => {
        if (closed) return;
        queue.push(`data: ${JSON.stringify(event)}\n\n`);
        // Wake up the pull() if it's waiting
        if (resolveWait) {
            resolveWait();
            resolveWait = null;
        }
    });

    // 4. Keep-alive — push comment into queue every 10s
    const keepAlive = setInterval(() => {
        if (closed) {
            clearInterval(keepAlive);
            return;
        }
        queue.push(`: keepalive\n\n`);
        if (resolveWait) {
            resolveWait();
            resolveWait = null;
        }
    }, 10000);

    const stream = new ReadableStream({
        async pull(controller) {
            // Wait for data if queue is empty
            while (queue.length === 0 && !closed) {
                await new Promise<void>((resolve) => {
                    resolveWait = resolve;
                });
            }

            // Drain the queue
            while (queue.length > 0) {
                const chunk = queue.shift()!;
                controller.enqueue(encoder.encode(chunk));
            }
        },

        cancel() {
            closed = true;
            clearInterval(keepAlive);
            unsubscribe();
            if (resolveWait) {
                resolveWait();
                resolveWait = null;
            }
        },
    });

    return new Response(stream, {
        headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no',
        },
    });
}
