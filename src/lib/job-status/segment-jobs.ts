/* ═══════════════════════════════════════════════════════════════
   Muybridge shots → the job list. The ONE place the shot runner (use-segment-runner.ts) reports
   through, so its hunks stay one line each. Job id = `shot:<segment id>` (a shot has one run at a time).
   Also: after a page reload, shots the app resumes (pendingJob, the lost-clip resume) re-enter the
   list in their phase; shots stuck "making" that NOTHING can resume say so plainly (never a frozen card).
   ═══════════════════════════════════════════════════════════════ */

import { startJob, reportJob, finishJob, failJob, useJobStatus } from '@/stores/job-status-store';
import { useSegments } from '@/stores/segment-store';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import type { Segment } from '@/lib/segments';
import type { EstimateMatch, Job, JobBilled, JobPhase } from './job-status';
import { gpuTypeFor, usualGpuTime, type GpuRunKey } from './gpu-runs';

export const shotJobId = (segmentId: string) => `shot:${segmentId}`;
const target = (id: string) => ({ kind: 'shot' as const, id, page: 'muybridge' as const });
const what = (id: string) => shotName(id, useSegments.getState().segments);

export { sizeKey } from './job-status';

export function shotJobStart(segmentId: string, o: { engine: string; kind?: string; estimate?: EstimateMatch; phase?: JobPhase; startedAt?: number; note?: string }): void {
    startJob({ id: shotJobId(segmentId), kind: o.kind ?? 'video', engine: o.engine, what: what(segmentId), target: target(segmentId),
        ...(o.estimate ? { estimate: o.estimate } : {}), ...(o.phase ? { phase: o.phase } : {}), ...(o.startedAt ? { startedAt: o.startedAt } : {}), ...(o.note ? { note: o.note } : {}) });
}
export const shotJobReport = (segmentId: string, patch: Partial<Omit<Job, 'id' | 'startedAt'>>) => reportJob(shotJobId(segmentId), patch);
export const shotJobSaving = (segmentId: string, note?: string) => reportJob(shotJobId(segmentId), { phase: 'saving', note: note ?? 'downloading, saving to your media and reading the file back' });
export const shotJobDone = (segmentId: string) => finishJob(shotJobId(segmentId));
export function shotJobFail(segmentId: string, error: string, billed: JobBilled, engine = 'the engine'): void {
    failJob(shotJobId(segmentId), error, billed, { kind: 'video', engine, what: what(segmentId), target: target(segmentId) });
}

/** After landSavedTake (resume / Try saving again): the segment says how it ended — done leaves the list, a failure
 *  stays red (the take was made at the maker, so it was billed). */
export function settleShotJob(segmentId: string, engine: string): void {
    const s = useSegments.getState().segments.find((x) => x.id === segmentId);
    if (s?.status === 'failed') shotJobFail(segmentId, s.error ?? 'the made take could not be put on the shot', 'yes', engine);
    else shotJobDone(segmentId);
}

/* ─── LTX GPU tools on a clip (Tiled Fusion, Alpha Matte …): job id `gpu:<clip id>:<run>`, your GPU = never billed.
   R2d (GPU smoke 2026-11-15): ONE id PER RUN, never per clip — Clean Plate, then Day to Night, then Sound Effects on
   the SAME clip are three jobs that each stay in line until they run or are cancelled. ─── */
let gpuRun = 0;
/** A fresh job id for one GPU-tool run on this clip. */
export const gpuId = (clipId: string) => `gpu:${clipId}:${Date.now().toString(36)}${(++gpuRun).toString(36)}`;
export function gpuToolJobStart(jobId: string, clipId: string, toolName: string, segmentId: string | undefined, toolId: string, recipe?: string): void {
    startJob({ id: jobId, kind: 'gpu-tool', engine: 'your GPU', what: `${toolName} on ${segmentId ? what(segmentId) : 'a clip'}`,
        target: { kind: 'clip', id: clipId, page: 'muybridge' }, phase: 'waiting', ...(recipe ? {} : { estimate: { channel: 'video' as const, task: `gpu-${toolId}` } }) });
    if (recipe) gpuJobRun(jobId, { recipe });
}

/** RUN-TIME MEMORY (owner 2026-11-15): THIS GPU run's recipe + size/length → the job carries it (its finish is recorded,
 *  gpu-runs) and its usual time (own ≥2 runs, else the benchmark; null = none yet). Call again when the size is known. */
export function gpuJobRun(jobId: string, k: Omit<GpuRunKey, 'gpu'> & { gpu?: string }): void {
    const j = useJobStatus.getState().jobs[jobId];
    if (!j) return;
    const run: GpuRunKey = { ...j.gpuRun, ...k, gpu: k.gpu ?? j.gpuRun?.gpu ?? gpuTypeFor(j.comfyUrl) };
    const usual = usualGpuTime(run, undefined, undefined, run.recipe === 'boot');
    reportJob(jobId, { gpuRun: run, usual, ...(usual ? { estimateS: usual.seconds, estimateN: usual.n, estimateAnySize: false } : { estimateS: undefined, estimateN: undefined }) });
}
export const gpuToolJobSaving = (jobId: string) => reportJob(jobId, { phase: 'saving', note: 'downloading from your GPU, saving and reading the file back' });
/** No error = done (leaves the list). An error = red, "nothing was billed" (your GPU). Unknown job = no-op (refused before it started). */
export function gpuToolJobEnd(jobId: string, error?: string): void {
    if (error) failJob(jobId, error, 'no');
    else finishJob(jobId);
}

/** DFR's gate phases (queued | downloading | rendering | done) → the job's phase. */
export function dfrPhase(segmentId: string, phase: string): void {
    if (phase === 'queued') reportJob(shotJobId(segmentId), { phase: 'waiting', ahead: 'your GPU has it queued' });
    else if (phase === 'downloading') reportJob(shotJobId(segmentId), { phase: 'making', note: 'your GPU is loading what it needs' });
    else if (phase === 'rendering') reportJob(shotJobId(segmentId), { phase: 'making', note: undefined });
    else if (phase === 'done') reportJob(shotJobId(segmentId), { phase: 'saving', note: 'downloading from your GPU, saving and reading the file back' });
}

/** A shot whose take is still being made at the maker (lost-clip resume): in the list, real start time kept. */
export function shotJobPending(seg: Pick<Segment, 'id' | 'pendingJob'>): void {
    const pj = seg.pendingJob;
    if (!pj || useJobStatus.getState().jobs[shotJobId(seg.id)]) return;
    shotJobStart(seg.id, { engine: pj.engineName ?? pj.modelId ?? pj.manifestId, startedAt: pj.startedAt,
        estimate: { channel: 'video', ...(pj.modelId ? { model: pj.modelId } : {}) }, note: 'still at the maker — StoryTown brings it in when it lands' });
}

/** The bridge's poll answer for a pending job: `{done:false, place?, state?}` (fal's queue position when it gives one). */
export function shotJobPollTick(segmentId: string, data: { place?: unknown; state?: unknown }): void {
    const place = Number(data.place);
    if (data.state === 'queued') reportJob(shotJobId(segmentId), { phase: 'waiting', ...(Number.isFinite(place) && place > 0 ? { place } : {}), ahead: 'in line at the maker' });
    else if (data.state === 'making') reportJob(shotJobId(segmentId), { phase: 'making', place: undefined, ahead: undefined });
}

/** Pure: shots saved as "making" that nothing in this app session is running or can resume. */
export function orphanedShots(segments: readonly Segment[], jobs: Record<string, Job>): Segment[] {
    return segments.filter((s) => s.status === 'generating' && !s.pendingJob && !s.unsavedTake && !jobs[shotJobId(s.id)]);
}

export const CUT_OFF = 'The page was reloaded while this shot was being made. This kind of run can’t be picked back up, so it stopped here — make it again.';

let watching = false;
/** Once per app: on every project load, pending shots re-enter the list and cut-off shots say so (loud, never frozen). */
export function rehydrateShotJobs(): () => void {
    if (watching) return () => {};
    watching = true;
    const onLoad = () => {
        const st = useSegments.getState();
        for (const s of st.segments) if (s.pendingJob) shotJobPending(s);
        for (const s of orphanedShots(st.segments, useJobStatus.getState().jobs)) {
            const local = /your GPU|DFR|Fidelity/i.test(s.running?.engine ?? '');
            const billed: JobBilled = local ? 'no' : 'unknown';
            st.update(s.id, { status: 'failed', error: CUT_OFF, running: undefined });
            shotJobFail(s.id, CUT_OFF, billed, s.running?.engine);
        }
    };
    onLoad();
    let project = useSegments.getState().projectId;
    const unsub = useSegments.subscribe((st) => {
        if (st.projectId === project) {
            for (const s of st.segments) if (s.pendingJob) shotJobPending(s);
            return;
        }
        project = st.projectId;
        onLoad();
    });
    return () => { unsub(); watching = false; };
}
