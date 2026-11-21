/* ════════════════════════════════════════════════════════════════
   /api/local-ai/pull — download a model into the local Ollama server,
   streaming progress back to the app so the user sees a real progress
   bar instead of a terminal. Ollama's /api/pull streams NDJSON with
   {status, completed, total}. We forward a compact progress stream.

   This only works once Ollama itself is installed + running (the
   double-click setup file handles that one OS-level step). Everything
   after — the big model download — happens here, in-app.
   ════════════════════════════════════════════════════════════════ */

import { NextRequest } from 'next/server';
import { DEFAULT_LOCAL_MODEL } from '@/lib/assistant-director/local-ai-config';
import { assertFetchableUrl } from '@/lib/net-guard';

export async function POST(req: NextRequest) {
    const body = await req.json().catch(() => ({}));
    const baseUrl: string = (body?.baseUrl && typeof body.baseUrl === 'string')
        ? body.baseUrl
        : 'http://localhost:11434';
    const model: string = (body?.model && typeof body.model === 'string')
        ? body.model
        : DEFAULT_LOCAL_MODEL;

    const encoder = new TextEncoder();

    const stream = new ReadableStream({
        async start(controller) {
            const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + '\n'));
            try {
                await assertFetchableUrl(`${baseUrl.replace(/\/$/, '')}/api/pull`);
                const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/pull`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ model, stream: true }),
                });
                if (!res.ok || !res.body) {
                    send({ error: `Ollama not reachable (${res.status}). Is the local server running?` });
                    controller.close();
                    return;
                }

                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buf = '';
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buf += decoder.decode(value, { stream: true });
                    const lines = buf.split('\n');
                    buf = lines.pop() || '';
                    for (const line of lines) {
                        if (!line.trim()) continue;
                        try {
                            const j = JSON.parse(line) as { status?: string; completed?: number; total?: number; error?: string };
                            if (j.error) { send({ error: j.error }); continue; }
                            const pct = j.total && j.completed ? Math.round((j.completed / j.total) * 100) : undefined;
                            send({ status: j.status, pct, completed: j.completed, total: j.total });
                        } catch { /* skip partial line */ }
                    }
                }
                send({ status: 'success', pct: 100, done: true });
                controller.close();
            } catch (err) {
                const msg = err instanceof Error ? err.message : 'unreachable';
                send({ error: `${msg}. Make sure the local AI setup file has been run.` });
                controller.close();
            }
        },
    });

    return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } });
}
