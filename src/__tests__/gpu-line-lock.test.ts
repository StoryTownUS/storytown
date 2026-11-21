/* LOCK (owner GO 2026-11-14, after the live A100 test): "See what the cloud GPU is doing".
   ONE line of the GPU (src/lib/job-status/gpu-line.ts readGpuLine) — the clock menu AND the AD read it:
   Now (+ minutes, usually ~N, longer than usual at > 3×) · Waiting in order with places (app-held + pod pending) ·
   Done recently with the GPU's REAL failure reason (/history execution_error: node type + exception message).
   A waiting GPU take never says "making". The 20-min idle reminder is a notice, not an error. Read-only. */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildGpuLine, gpuLineWords, SLOW_FACTOR } from '@/lib/job-status/gpu-line';
import { claimRunning } from '@/lib/job-status/comfy-watch';
import { comfyFailureReason, throwIfJobFailed } from '@/lib/ai/comfyui-run';
import { phaseLine, type Job } from '@/lib/job-status/job-status';
import { useJobStatus, startJob, reportJob, finishJob, failJob } from '@/stores/job-status-store';
import { gpuLineRows } from '@/components/CloudGpuClock';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
const T0 = 1_700_000_000_000;
const GPU = 'https://pod.example:8188';
const job = (p: Partial<Job>): Job => ({ id: 'x', kind: 'gpu-tool', engine: 'your GPU', what: 'X', target: { kind: 'clip', id: p.id ?? 'x' },
    phase: 'waiting', startedAt: T0, phaseAt: T0, comfyUrl: GPU, ...p });

/** A real-shaped ComfyUI /history/<id> body for a failed run (ComfyUI 0.3.x execution.py). */
const FAILED_HISTORY = { 'p-fail': { prompt: [7, 'p-fail', {}, {}, ['30']], outputs: {}, status: { status_str: 'error', completed: false, messages: [
    ['execution_start', { prompt_id: 'p-fail', timestamp: 1 }],
    ['execution_cached', { nodes: ['1', '2'], prompt_id: 'p-fail', timestamp: 2 }],
    ['execution_error', { prompt_id: 'p-fail', node_id: '41', node_type: 'MMAudioSampler', executed: ['1', '2'],
        exception_message: 'CUDA out of memory. Tried to allocate 2.00 GiB', exception_type: 'torch.OutOfMemoryError',
        traceback: ['  File "execution.py", line 323\n', 'torch.OutOfMemoryError: CUDA out of memory.\n'], current_inputs: {}, current_outputs: {}, timestamp: 3 }],
] } } };

beforeEach(() => useJobStatus.setState({ jobs: {}, gpuDone: [] }));

describe('the line: now / waiting / done, by id', () => {
    it('Now = the prompt the pod runs; Waiting = pod pending in queue order, then app-held jobs by ask time; places count the running one as 1st', () => {
        const jobs = [ // store order scrambled on purpose — identity by prompt id / job id, never position
            job({ id: 'gpu:c3', what: 'Reimagine on Shot C', startedAt: T0 + 30 }),
            job({ id: 'shot:s1', what: 'Shot A', phase: 'making', phaseAt: T0 + 60_000, startedAt: T0, promptId: 'p-run', estimateS: 200 }),
            job({ id: 'gpu:c2', what: 'Sound Effects on Shot B', startedAt: T0 + 20, promptId: 'p-q2' }),
            job({ id: 'gpu:c4', what: 'Relight on Shot D', startedAt: T0 + 10 }),
        ];
        const l = buildGpuLine({ jobs, queue: { running: ['p-run'], pending: ['p-other', 'p-q2'] }, done: [], now: T0 + 60_000 + 5 * 60_000 });
        expect(l.now).toMatchObject({ id: 'shot:s1', minutes: 5, usualMin: 3, slow: false }); // 5 min < 1.8 × 200 s
        expect(l.waiting.map((w) => [w.place, w.id, w.where])).toEqual([
            [2, 'gpu-prompt:p-other', 'gpu'], [3, 'gpu:c2', 'gpu'], [4, 'gpu:c4', 'app'], [5, 'gpu:c3', 'app']]);
        const words = gpuLineWords(l, T0 + 6 * 60_000).join('\n');
        expect(words).toMatch(/Now: Shot A — running 5 min \(usually ~3 min\)/);
        expect(words).toMatch(/4th · Relight on Shot D — held by the app until the GPU is free/);
        expect(words).not.toMatch(/\d+%/); // no fake progress
    });
    it(`running > ${SLOW_FACTOR}× its usual time = "longer than usual — it may be stuck"; no estimate = no flag`, () => {
        const j = job({ id: 'gpu:f', what: 'Sound Effects on Shot B', phase: 'making', promptId: 'p', estimateS: 240 });
        const l = buildGpuLine({ jobs: [j], queue: { running: ['p'], pending: [] }, done: [], now: T0 + 27 * 60_000 });
        expect(l.now?.slow).toBe(true);
        // item 17 (owner 2026-11-15): past 1.8× the pod is CHECKED — until the verdict is in, it says it is checking
        expect(gpuLineWords(l, T0).join('\n')).toMatch(/running 27 min \(usually ~4 min\) · longer than usual \(over 1\.8×\) — checking your GPU…/);
        expect(buildGpuLine({ jobs: [{ ...j, estimateS: undefined }], queue: { running: ['p'], pending: [] }, done: [], now: T0 + 27 * 60_000 }).now?.slow).toBe(false);
    });
    it('the pod unreadable → the app’s own list, said so', () => {
        const l = buildGpuLine({ jobs: [job({ id: 'a', phase: 'making', what: 'Shot A' }), job({ id: 'b', what: 'Shot B', startedAt: T0 + 1 })], queue: null, done: [], now: T0 });
        expect([l.now?.id, l.waiting.map((w) => w.id), l.queueRead]).toEqual(['a', ['b'], false]);
        expect(gpuLineWords(l, T0)[0]).toMatch(/app’s own list only/);
    });
    it('a server-sent shot (no prompt id in the browser) claims the prompt the pod runs: the OLDEST one; the rest wait', () => {
        const jobs = [job({ id: 'shot:b', startedAt: T0 + 5, phase: 'making' }), job({ id: 'shot:a', startedAt: T0, phase: 'making' }), job({ id: 'gpu:z', startedAt: T0 - 9 })];
        expect(claimRunning({ running: ['p9'], pending: [] }, jobs, (id) => id === 'gpu:z')).toEqual({ jobId: 'shot:a', promptId: 'p9' });
        expect(claimRunning({ running: ['p9'], pending: [] }, [{ ...jobs[0], promptId: 'p9' }], () => false)).toBeNull(); // already owned
    });
});

describe('done: landed / failed with the GPU’s real reason', () => {
    it('a real-shaped /history execution_error → node type + exception message, never "no message"', () => {
        const why = comfyFailureReason(FAILED_HISTORY['p-fail']);
        expect(why).toBe('it stopped at MMAudioSampler (node 41): CUDA out of memory. Tried to allocate 2.00 GiB');
        expect(() => throwIfJobFailed(FAILED_HISTORY['p-fail'])).toThrow(/MMAudioSampler \(node 41\): CUDA out of memory/);
        expect(comfyFailureReason({ status: { status_str: 'error', messages: [['execution_interrupted', { node_id: '9', node_type: 'KSampler' }]] } }))
            .toMatch(/interrupted\) at KSampler \(node 9\)/);
        expect(comfyFailureReason({ status: { status_str: 'error', messages: [['execution_error', { node_id: '3', node_type: 'VAEDecode', exception_type: 'RuntimeError' }]] } }))
            .toMatch(/VAEDecode \(node 3\): RuntimeError/);
        expect(comfyFailureReason({ status: { status_str: 'success', completed: true, messages: [] } })).toBeNull();
        expect(read('src/lib/ai/comfyui-run.ts')).not.toMatch(/with no message/);
    });
    it('a GPU job that ends lands in "Done recently" (newest first, reason kept); a non-GPU job does not', () => {
        startJob({ id: 'gpu:a', kind: 'gpu-tool', engine: 'your GPU', what: 'Relight on Shot A', target: { kind: 'clip', id: 'a' } });
        reportJob('gpu:a', { comfyUrl: GPU, promptId: 'pa' });
        startJob({ id: 'gpu:b', kind: 'gpu-tool', engine: 'your GPU', what: 'Sound Effects on Shot B', target: { kind: 'clip', id: 'b' } });
        reportJob('gpu:b', { comfyUrl: GPU, promptId: 'p-fail' });
        startJob({ id: 'shot:k', kind: 'video', engine: 'Kling', what: 'Shot K', target: { kind: 'shot', id: 'k' } });
        finishJob('gpu:a');
        failJob('gpu:b', 'ComfyUI workflow failed — it stopped at MMAudioSampler (node 41): CUDA out of memory', 'no');
        finishJob('shot:k');
        const d = useJobStatus.getState().gpuDone;
        expect(d.map((x) => [x.id, x.ok, x.promptId])).toEqual([['gpu:b', false, 'p-fail'], ['gpu:a', true, 'pa']]);
        const rows = gpuLineRows(buildGpuLine({ jobs: [], queue: { running: [], pending: [] }, done: d, now: Date.now() }), Date.now(), false);
        expect(rows).toEqual(expect.arrayContaining([expect.stringMatching(/^Done · Failed · Sound Effects on Shot B · just now — .*MMAudioSampler/), expect.stringMatching(/^Done · Landed · Relight on Shot A/)]));
    });
});

describe('waiting ≠ making', () => {
    it('a waiting GPU take says "Waiting · 3rd in line on your GPU" — never "making"', () => {
        const p = phaseLine(job({ place: 3 }), T0);
        expect(p.title).toBe('Waiting · 3rd in line on your GPU');
        expect(`${p.title} ${p.sub}`).not.toMatch(/making/i);
        expect(phaseLine(job({}), T0).title).toBe('Waiting for your GPU');
    });
    it('the watcher places server-sent GPU jobs too (not only browser submits)', () => {
        const src = read('src/lib/job-status/comfy-watch.ts');
        expect(src).toMatch(/claimRunning\(q, jobs/);
        expect(src).not.toMatch(/const mine = jobs\.filter\(\(j\) => placed\.has/);
    });
});

describe('one line, two doors; read-only; notices', () => {
    it('the clock menu and the AD both read readGpuLine — no second copy', () => {
        expect(read('src/components/CloudGpuClock.tsx')).toMatch(/readGpuLine\(\)/);
        const ad = read('src/lib/assistant-director/ad-cloud-gpu-tools.ts');
        expect(ad).toMatch(/readGpuLine\(\)/);
        expect(ad).toMatch(/what is running \/ what is waiting \/ why did it fail/);
        expect(read('src/lib/assistant-director/ad-honesty.ts')).toMatch(/'cloudGpuStatus', \/\/ Cloud GPU/); // LOOK_ONLY
    });
    it('the line never submits, never holds the GPU, never prints the token; no prices in the clock section', () => {
        const src = read('src/lib/job-status/gpu-line.ts');
        expect(src).not.toMatch(/\/prompt\b|submitSerial|method:\s*'POST'/);
        expect(src).not.toMatch(/console\.\w+\([^)]*token/);
        expect(gpuLineRows.toString()).not.toMatch(/cost|price|billing|\/h\b/i);
    });
    it('the 20-min idle reminder is a notice (appToast.info), not an error-log entry; the 40-min stop stays', () => {
        const clock = read('src/components/CloudGpuClock.tsx');
        expect(clock).toMatch(/appToast\.info\(`The cloud GPU has been idle \$\{IDLE_WARN_MIN\} min/);
        expect(clock).not.toMatch(/appToast\.(warning|error)\(`The cloud GPU has been idle/);
        expect(clock).toMatch(/if \(d === 'stop'\) return void stopNow\('idle'\)/);
    });
});
