/* ═══════════════════════════════════════════════════════════════
   The ONE job list (owner decision 2026-11-13 — honest job progress).

   Every runner REPORTS here (startJob → reportJob → finishJob | failJob); the cards, the top bar
   (JobsIndicator) and the AD only READ it. Keyed by job id; each job names its target by id.
   A done job leaves the list (its card shows the result); a failed job stays, red, until the
   same target starts again or it is dismissed. Words come from src/lib/job-status/job-status.ts.
   Never persisted: after a reload the runners that can resume a job re-enter it (segment resume),
   the rest say plainly they were cut off (use-segment-runner's mount sweep).
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import { estimateFromRuns, type EstimateMatch, type Job, type JobBilled, type JobPhase, type JobTarget } from '@/lib/job-status/job-status';
import { getUsageEvents } from '@/lib/usageStore';
import { recordGpuRun } from '@/lib/job-status/gpu-runs';

/** A GPU run that ended (landed / failed) — the "Done recently" rows of the GPU line (src/lib/job-status/gpu-line.ts). */
export interface GpuDone { id: string; what: string; ok: boolean; reason?: string; promptId?: string; comfyUrl: string; startedAt: number; endedAt: number }
/** How many ended GPU runs are kept (newest first). */
export const GPU_DONE_KEPT = 10;

interface JobStatusState {
    jobs: Record<string, Job>;
    /** Ended GPU runs, newest first (in memory, like the jobs). */
    gpuDone: GpuDone[];
}

export const useJobStatus = create<JobStatusState>(() => ({ jobs: {}, gpuDone: [] }));

/** A job that ran on a GPU (it has a comfyUrl) → one "Done recently" row. Not a GPU job → the list unchanged. */
function endedOnGpu(list: GpuDone[], j: Job | undefined, ok: boolean, reason?: string): GpuDone[] {
    if (!j?.comfyUrl) return list;
    const row: GpuDone = { id: j.id, what: j.what, ok, ...(reason ? { reason } : {}), ...(j.promptId ? { promptId: j.promptId } : {}),
        comfyUrl: j.comfyUrl, startedAt: j.startedAt, endedAt: Date.now() };
    return [row, ...list].slice(0, GPU_DONE_KEPT);
}

export interface StartJob {
    id: string;
    kind: string;
    engine: string;
    what: string;
    target: JobTarget;
    phase?: JobPhase;
    /** Which past runs count for "usually about …" (the Usage ledger). Omit = time only. */
    estimate?: EstimateMatch;
    /** A resumed job keeps its real start (pendingJob.startedAt), never "0:00" again. */
    startedAt?: number;
    note?: string;
}

/** The user's own past runs → the estimate. A ledger that can't be read = no estimate (time only, never a guess). */
function estimateFor(m: EstimateMatch | undefined): Pick<Job, 'estimateS' | 'estimateN' | 'estimateAnySize'> {
    if (!m) return {};
    try {
        const e = estimateFromRuns(getUsageEvents(m.channel), m);
        return e ? { estimateS: e.seconds, estimateN: e.n, estimateAnySize: e.anySize } : {};
    } catch (err) {
        console.warn('[job-status] the Usage ledger could not be read for an estimate — showing time only', err);
        return {};
    }
}

export function startJob(s: StartJob): void {
    const now = Date.now();
    const startedAt = s.startedAt ?? now;
    useJobStatus.setState((st) => {
        const jobs = { ...st.jobs };
        // A new run on the same thing replaces its old red FAILURE only. R2d (GPU smoke 2026-11-15): a live job on the
        // same target (Clean Plate still in line when Day to Night starts on that clip) is NEVER dropped.
        for (const [id, j] of Object.entries(jobs)) if (j.phase === 'failed' && j.target.id === s.target.id && j.target.kind === s.target.kind) delete jobs[id];
        jobs[s.id] = { id: s.id, kind: s.kind, engine: s.engine, what: s.what, target: s.target, phase: s.phase ?? 'making',
            startedAt, phaseAt: now, ...((s.phase ?? 'making') === 'making' ? { ranAt: startedAt } : {}), ...(s.note ? { note: s.note } : {}), ...estimateFor(s.estimate) };
        return { jobs };
    });
}

/** Merge what the runner learned (phase, place, steps, note…). Unknown id = ignored (the job already ended). */
export function reportJob(id: string, patch: Partial<Omit<Job, 'id' | 'startedAt'>>): void {
    useJobStatus.setState((st) => {
        const j = st.jobs[id];
        if (!j) return st;
        const phaseAt = patch.phase && patch.phase !== j.phase ? Date.now() : j.phaseAt;
        const ranAt = j.ranAt ?? (patch.phase === 'making' ? Date.now() : undefined);
        // Leaving "making" drops the step counter (Saving has no %).
        const steps = patch.phase && patch.phase !== 'making' ? { step: undefined, of: undefined } : {};
        return { jobs: { ...st.jobs, [id]: { ...j, ...steps, ...patch, phaseAt, ...(ranAt ? { ranAt } : {}) } } };
    });
}

/** Done: the job leaves the list (the card now shows the result). A GPU run teaches the run-time memory (gpu-runs). */
export function finishJob(id: string): void {
    const done = useJobStatus.getState().jobs[id];
    if (done?.gpuRun && done.phase !== 'failed') {
        const now = Date.now();
        recordGpuRun({ ...done.gpuRun, wallS: (now - done.startedAt) / 1000, waitS: Math.max(0, ((done.ranAt ?? done.startedAt) - done.startedAt) / 1000) });
    }
    useJobStatus.setState((st) => {
        if (!st.jobs[id]) return st;
        const jobs = { ...st.jobs };
        delete jobs[id];
        return { jobs, gpuDone: st.jobs[id].phase === 'failed' ? st.gpuDone : endedOnGpu(st.gpuDone, st.jobs[id], true) };
    });
}

/** Loud, red, with the plain reason AND whether anything was billed. Creates the row if the job wasn't listed yet. */
export function failJob(id: string, error: string, billed: JobBilled, fallback?: Omit<StartJob, 'id'>): void {
    useJobStatus.setState((st) => {
        const j = st.jobs[id];
        if (j?.cancelled) return st; // the director cancelled it: the runner's "interrupted" failure never overwrites that
        const base: Job | undefined = j ?? (fallback ? { id, kind: fallback.kind, engine: fallback.engine, what: fallback.what, target: fallback.target,
            phase: 'failed', startedAt: fallback.startedAt ?? Date.now(), phaseAt: Date.now() } : undefined);
        if (!base) return st;
        return { jobs: { ...st.jobs, [id]: { ...base, phase: 'failed', error, billed, phaseAt: Date.now(), step: undefined, of: undefined } },
            gpuDone: j?.phase === 'failed' ? st.gpuDone : endedOnGpu(st.gpuDone, j, false, error) };
    });
}

/** The director cancelled it on the GPU (lib/job-status/gpu-cancel.ts, after the pod confirmed): "Cancelled by you",
 *  its run time, a "Done" row on the GPU line. The runner's later failure keeps these words (failJob). */
export function markJobCancelled(id: string, ranS: number): void {
    useJobStatus.setState((st) => {
        const j = st.jobs[id];
        if (!j) return st;
        return { jobs: { ...st.jobs, [id]: { ...j, phase: 'failed', cancelled: { ranS }, error: 'Cancelled by you', billed: 'unknown', phaseAt: Date.now(), step: undefined, of: undefined } },
            gpuDone: endedOnGpu(st.gpuDone, j, false, 'Cancelled by you') };
    });
}

/** Dismiss a (red) row — not a "landed" GPU run. */
export function dismissJob(id: string): void {
    useJobStatus.setState((st) => {
        if (!st.jobs[id]) return st;
        const jobs = { ...st.jobs };
        delete jobs[id];
        return { jobs };
    });
}

export function allJobs(): Job[] {
    return Object.values(useJobStatus.getState().jobs).sort((a, b) => a.startedAt - b.startedAt);
}

/** The job making this target right now (or its red failure), by id. */
export function jobForTarget(jobs: Record<string, Job>, targetId: string | undefined): Job | undefined {
    if (!targetId) return undefined;
    return Object.values(jobs).find((j) => j.target.id === targetId);
}

export function useJobFor(targetId: string | undefined): Job | undefined {
    return useJobStatus((s) => jobForTarget(s.jobs, targetId));
}
