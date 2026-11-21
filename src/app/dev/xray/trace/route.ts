/* X-Ray job 4 — dev-only trace recorder control.
   GET  /dev/xray/trace                         → { recording: null | { name, startedAt, events } }
   POST /dev/xray/trace { action: 'start', name } → starts recording pipeline-bus events
   POST /dev/xray/trace { action: 'stop' }        → writes xray/traces/<timestamp>-<name>.json
   404 outside development. Errors are loud (status 4xx/5xx with the reason). */

import { notFound } from 'next/navigation';
import { isRecording, startTrace, stopTrace } from '@/lib/xray/trace-recorder';

export async function GET() {
    if (process.env.NODE_ENV !== 'development') notFound();
    return Response.json({ recording: isRecording() });
}

export async function POST(request: Request) {
    if (process.env.NODE_ENV !== 'development') notFound();
    let body: { action?: string; name?: string };
    try { body = await request.json(); } catch { return Response.json({ error: 'Body must be JSON: { action, name? }' }, { status: 400 }); }
    try {
        if (body.action === 'start') return Response.json({ ok: true, recording: startTrace(body.name ?? '') });
        if (body.action === 'stop') {
            const { trace, file } = await stopTrace();
            return Response.json({ ok: true, file, name: trace.name, eventCount: trace.eventCount, truncated: trace.truncated });
        }
        return Response.json({ error: `Unknown action "${body.action}". Use "start" or "stop".` }, { status: 400 });
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        const status = /Already recording|Not recording|needs a name/.test(message) ? 409 : 500;
        return Response.json({ error: message }, { status });
    }
}
