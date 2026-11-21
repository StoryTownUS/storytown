'use client';
/* ═══════════════════════════════════════════════════════════════
   Cancel a job on your GPU (owner GO 2026-11-15, GPU activity). ONE function for every door: the GPU clock
   menu, the "N making" list, the Bell's "Seems stuck" row and the AD's cancelGpuJob tool.

   By prompt id (identity by id, never "whatever runs now"):
   - running on the pod  → POST /interrupt {prompt_id} (ComfyUI only stops THAT prompt);
   - waiting on the pod  → POST /queue {delete: [prompt_id]};
   - held by the app (not on the pod yet) / saving / another engine → refused in plain words, nothing sent.
   Then the pod's /queue is read BACK until the prompt is gone (else a loud error — never a green "cancelled").
   After: the job says "Cancelled by you" + its run time, and the GPU time it used gets its Usage row ($0 here — the
   rental's own row carries the money). The pod token comes from the rental state (or the director's saved machine),
   only in the Authorization header — never printed.
   ═══════════════════════════════════════════════════════════════ */

import { useJobStatus, markJobCancelled } from '@/stores/job-status-store';
import { comfyAuthHeaders } from '@/lib/studio-bridge/comfy-auth';
import { recordGpuCancel, GPU_CANCELLED } from '@/lib/usageStore';
import { fetchComfyQueue } from './comfy-watch';
import { clock, type Job } from './job-status';

export interface CancelDone { jobId: string; what: string; how: 'interrupt' | 'queue-delete'; ranS: number; gpuS: number; words: string }

/** The token for this GPU: the rental's (cloud pod) or the director's saved machine's. */
export async function tokenFor(url: string): Promise<string | undefined> {
    const { useCloudGpuStore } = await import('@/lib/cloud-gpu/cloud-gpu');
    const r = useCloudGpuStore.getState().rental;
    if (r?.url && r.url.replace(/\/+$/, '') === url) return r.token;
    const { comfyUrl, comfyToken } = await import('@/lib/ai/comfyui-client');
    return comfyUrl() === url ? comfyToken() : undefined;
}

/** Pure: can this job be cancelled from the app, and how? A string = the plain reason it can't. */
export function cancelPlan(j: Job | undefined, q: { running: string[]; pending: string[] } | null): { how: 'interrupt' | 'queue-delete' } | string {
    if (!j) return 'that job is not in the list any more — it already ended';
    if (!j.comfyUrl) return `${j.what} runs at ${j.engine}; jobs there can't be stopped from the app`;
    if (j.phase === 'saving') return `${j.what} already finished on the GPU — it is being saved`;
    if (j.phase !== 'making' && j.phase !== 'waiting') return `${j.what} is not running`;
    if (!j.promptId) return `${j.what} is not on the GPU yet (the app holds it until the GPU is free) — it can be cancelled once it reaches the GPU’s queue`;
    if (!q) return 'your GPU did not answer its queue, so nothing was sent';
    if (q.running.includes(j.promptId)) return { how: 'interrupt' };
    if (q.pending.includes(j.promptId)) return { how: 'queue-delete' };
    return `${j.what} already left the GPU’s queue (it is finishing)`;
}

const channelOf = (kind: string): 'image' | 'video' | 'audio' => kind === 'picture' ? 'image' : /sound|audio|voice|music|sfx/i.test(kind) ? 'audio' : 'video';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Cancel `jobId` on its GPU. Throws plain words; resolves only after the pod's queue no longer holds it. */
export async function cancelGpuJob(jobId: string, o: { readBackMs?: number } = {}): Promise<CancelDone> {
    const j = useJobStatus.getState().jobs[jobId];
    const url = j?.comfyUrl;
    const token = url ? await tokenFor(url) : undefined;
    let q: { running: string[]; pending: string[] } | null = null;
    if (url && j?.promptId) {
        try { q = await fetchComfyQueue(url, token); } catch (e) { throw new Error(`Could not cancel: ${(e as Error).message} — nothing was sent.`); }
    }
    const plan = cancelPlan(j, q);
    if (typeof plan === 'string') throw new Error(`Can't cancel: ${plan}.`);
    const pid = j!.promptId!;
    const [path, body] = plan.how === 'interrupt' ? ['/interrupt', { prompt_id: pid }] : ['/queue', { delete: [pid] }];
    const sentAt = Date.now();
    const r = await fetch(`${url}${path}`, { method: 'POST', headers: comfyAuthHeaders(token, { 'Content-Type': 'application/json' }), body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
        .catch((e: Error) => { throw new Error(`Could not reach your GPU to cancel ${j!.what} (${e.name === 'TimeoutError' ? 'no answer in 10 s' : 'not reachable'}).`); });
    if (!r.ok) throw new Error(`Your GPU refused the cancel of ${j!.what} (HTTP ${r.status}).`);
    // Read back: the prompt must leave the pod's queue (an interrupt stops at the next step — a few seconds).
    const until = Date.now() + (o.readBackMs ?? 15_000);
    for (;;) {
        const now = await fetchComfyQueue(url!, token).catch(() => null);
        if (now && !now.running.includes(pid) && !now.pending.includes(pid)) break;
        if (Date.now() > until) throw new Error(`Asked your GPU to cancel ${j!.what}, but it is ${now ? (now.running.includes(pid) ? 'STILL running' : 'STILL queued') : 'not answering, so it could not be checked'}. Try again, or stop the GPU.`);
        await wait(1000);
    }
    const end = Date.now();
    const ranS = Math.round((end - j!.startedAt) / 1000);
    const gpuS = j!.phase === 'making' ? Math.round((end - j!.phaseAt) / 1000) : 0;
    markJobCancelled(jobId, ranS);
    // ONE row per cancel (usageStore.recordGpuCancel): it ran on the GPU → that time is the director's, on the ledger
    // (cost = the rental's row); it only waited → no row. Either way the run's own failed row never makes a second.
    recordGpuCancel(pid, sentAt, plan.how !== 'interrupt' ? null : { channel: channelOf(j!.kind), task: j!.kind === 'gpu-tool' ? 'gpu-tool' : `gpu-${j!.kind}`, provider: 'comfyui',
        model: `your GPU time · ${j!.engine} · ${j!.what} · cancelled by you · ${gpuS} s measured on the GPU`,
        latencyMs: gpuS * 1000, estimatedCost: 0, success: false, error: GPU_CANCELLED, generationId: pid });
    const words = plan.how === 'interrupt'
        ? `Cancelled ${j!.what} — it stopped on your GPU after ${clock(gpuS)} (checked: it is off the GPU). Its GPU time is in Settings → Usage.`
        : `Cancelled ${j!.what} — it left the GPU’s queue before it started (checked).`;
    return { jobId, what: j!.what, how: plan.how, ranS, gpuS, words };
}

/** The button door: asks first (red), then cancels; the result is said in the Bell (success / loud error). */
export async function askCancelGpuJob(jobId: string): Promise<void> {
    const j = useJobStatus.getState().jobs[jobId];
    const [{ askConfirm }, { appToast }] = await Promise.all([import('@/components/ui/confirm-host'), import('@/hooks/use-app-toast')]);
    if (!j) { appToast.error('That job already ended — nothing to cancel.'); return; }
    const yes = await askConfirm({ title: 'Cancel this job?', danger: true, okLabel: 'Cancel this job', cancelLabel: 'Keep it running',
        message: j.phase === 'making' ? `${j.what} stops on your GPU now. What it made so far is lost.` : `${j.what} leaves the GPU’s queue.` });
    if (!yes) return;
    try { appToast.success((await cancelGpuJob(jobId)).words); }
    catch (e) { appToast.error((e as Error).message); }
}
