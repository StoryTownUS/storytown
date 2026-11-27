/* ═══════════════════════════════════════════════════════════════
   X-Ray job 5 — the one-line markers at the big crossings (approved by the owner, 2026-11-07).

     xrayStep('ai-hub', 'Provider chosen', { capability, provider })
     xrayDone('ai-hub', 'Model replied', { provider, ms })

   - The first argument is a SYSTEM ID from xray/systems.json: that box lights on the map.
   - Silent outside development: Next.js inlines NODE_ENV, so in a production build every call is an early
     return and the dynamic imports below are dropped. Nothing reaches the live site.
   - Uses the EXISTING pipeline bus (no second event system): on the server it calls pipelineStart/Done directly;
     in the browser it posts to /api/dev/pipeline-emit (the route pipeline-client.ts uses), one at a time so the
     steps arrive in the order they happened.
   - Pass counts, ids and short labels only. The trace recorder also drops key/token/secret fields and shortens text.
   - Never throws: a marker can't break the app.
   ═══════════════════════════════════════════════════════════════ */

type Meta = Record<string, unknown>;
let browserQueue: Promise<unknown> = Promise.resolve();

function emit(kind: 'start' | 'done', system: string, step: string, meta?: Meta): void {
    if (process.env.NODE_ENV !== 'development') return;
    try {
        if (typeof window === 'undefined') {
            void import('@/lib/pipeline-bus').then((bus) => {
                if (kind === 'start') bus.pipelineStart(system, step, meta);
                else bus.pipelineDone(system, step, { output: meta });
            }).catch(() => { /* the X-Ray is optional */ });
        } else {
            // Same request pipeline-client.ts sends, but awaited in turn so the bus receives the steps in order.
            const body = JSON.stringify({ action: kind, nodeId: system, label: step, meta: kind === 'done' ? { output: meta } : meta });
            browserQueue = browserQueue
                .then(() => fetch('/api/dev/pipeline-emit', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }))
                .catch(() => { /* the X-Ray is optional */ });
        }
    } catch { /* never let a marker break the app */ }
}

/** A step started (or simply happened) in this system. */
export function xrayStep(system: string, step: string, meta?: Meta): void { emit('start', system, step, meta); }

/** A step finished in this system. */
export function xrayDone(system: string, step: string, meta?: Meta): void { emit('done', system, step, meta); }
