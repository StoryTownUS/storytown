import { getAuthHeaders } from '@/lib/getAuthHeaders';
/* ─── Client-side Pipeline Bus Helper ─── */
/* Fire-and-forget fetch calls to /api/dev/pipeline-emit */
/* Used by client-side hooks to emit events to the server-side bus */

async function emit(body: Record<string, unknown>) {
    // Fire-and-forget — don't await, don't block the UI
    fetch('/api/dev/pipeline-emit', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(body),
    }).catch(() => { /* swallow — debugger is optional */ });
}

export function clientPipelineStart(nodeId: string, label: string, meta?: Record<string, unknown>) {
    emit({ action: 'start', nodeId, label, meta });
}

export function clientPipelineDone(nodeId: string, label: string, meta?: Record<string, unknown>) {
    emit({ action: 'done', nodeId, label, meta });
}

export function clientPipelineError(nodeId: string, label: string, message: string) {
    emit({ action: 'error', nodeId, label, meta: { message } });
}

export function clientPipelineWire(fromId: string, toId: string, data?: Record<string, unknown>) {
    emit({ action: 'wire', nodeId: fromId, targetId: toId, meta: { data } });
}
