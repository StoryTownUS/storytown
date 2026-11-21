/* HONEST JOB PROGRESS lock (owner decision 2026-11-13). LOCKS.md row "Honest job progress".
   1. No invented %: a % shows ONLY when the engine reported real steps; no ramp anywhere (the old
      GenerationProgress `simulatedPercent` / use-generation-state `genProgress` "stuck at 99 %").
   2. Phases in plain words, in order: In line · 2nd → Making · 47% (+ Stage · step) | Making · 1:12 + "usually about
      2 min on <engine> (your last N runs)" → "taking longer than usual" → Saving and checking → Didn't work + billed?
   3. Estimates = median of the user's OWN successful runs (Usage ledger), same engine (+ size), <2 runs = none.
   4. ONE job list by id; runners report, cards / top bar / AD read (source scan).
   5. Top bar on every page = ONE mount line in AppHeader; hidden when nothing runs.
   6. The AD reads the job list in its state report.
   7. No Stop button (GPU jobs: Cancel, owner GO 2026-11-15 — gpu-activity-lock).
   8. After a reload: resumable shots re-enter the list with their real start; cut-off shots say so (never frozen).
   Also: your GPU's place in line (ComfyUI /queue) and real steps (websocket), fal's queue position through the
   bridge's own poll answer. No network, no paid calls. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const createFalClient = vi.fn();
vi.mock('@fal-ai/client', () => ({ createFalClient: (...a: unknown[]) => createFalClient(...a), fal: { config: vi.fn() } }));

import { phaseLine, jobLine, jobsSummary, jobLinesForAD, estimateFromRuns, median, ordinal, about, normalModel, shownJobs, FAILED_SHOWN_MS, type Job, type LedgerRun } from '@/lib/job-status/job-status';
import { useJobStatus, startJob, reportJob, finishJob, failJob, jobForTarget } from '@/stores/job-status-store';
import { comfyPlace, readQueue, watchComfyJob, _onSocket, _resetComfyWatch } from '@/lib/job-status/comfy-watch';
import { orphanedShots, shotJobId, sizeKey, CUT_OFF } from '@/lib/job-status/segment-jobs';
import { fallbackLine } from '@/components/shared/GenerationProgress';
import { falQueue, takeFalQueueState } from '@/lib/studio-bridge/fal-queue';
import { buildStateReport } from '@/lib/assistant-director/ad-state-report';
import type { Segment } from '@/lib/segments';

const T0 = 1_700_000_000_000;
const job = (p: Partial<Job> = {}): Job => ({ id: 'j1', kind: 'video', engine: 'Kling 4.0 Flash · fal.ai', what: 'Shot E',
    target: { kind: 'shot', id: 's1', page: 'muybridge' }, phase: 'making', startedAt: T0, phaseAt: T0, ...p });
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

function files(dir: string, out: string[] = []): string[] {
    for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) { if (!/vendor|__tests__|_legacy|academy/.test(n)) files(p, out); }
        else if (/\.(tsx?|css)$/.test(n)) out.push(p);
    }
    return out;
}

beforeEach(() => { useJobStatus.setState({ jobs: {} }); _resetComfyWatch(); });

describe('1 · no invented percent', () => {
    it('the old ramps are gone from the source', () => {
        const gp = read('src/components/shared/GenerationProgress.tsx');
        const hook = read('src/hooks/use-generation-state.ts');
        for (const s of [gp, hook]) {
            expect(s).not.toMatch(/Math\.exp\(/);
            expect(s).not.toMatch(/Math\.min\(\s*9\d\s*,/);
        }
        expect(gp).not.toMatch(/simulatedPercent\s*=/);
        expect(hook).not.toMatch(/genProgress\s*[:=]/);
        expect(hook).not.toMatch(/'(Rendering details|Almost done)/);
    });

    it('nowhere in the app does a percent grow from the clock alone', () => {
        const bad: string[] = [];
        for (const f of files(join(process.cwd(), 'src'))) {
            const s = readFileSync(f, 'utf8');
            s.split('\n').forEach((line, i) => {
                // a percent computed from elapsed time (ramp) — the exact shape of the fakes this lock removed
                if (/Math\.exp\(\s*-\s*\(?\s*\w*[eE]lapsed/.test(line) || /(gen)?[eE]lapsed\w*\s*\/\s*\d+\s*\)\s*\)\s*\*\s*100/.test(line)) bad.push(`${f}:${i + 1}`);
            });
        }
        expect(bad).toEqual([]);
    });

    it('a job with no reported steps never shows a %; with real steps it does', () => {
        expect(phaseLine(job(), T0 + 72_000).title).toBe('Making · 1:12');
        expect(phaseLine(job({ estimateS: 120, estimateN: 6 }), T0 + 72_000).title).not.toMatch(/%/);
        const real = phaseLine(job({ step: 14, of: 30, stage: 2, stages: 2 }), T0 + 72_000);
        expect(real.title).toBe('Making · 47%');
        expect(real.sub).toBe('Stage 2 of 2 · step 14 of 30 · 1:12 so far');
        expect(real.bar).toEqual({ kind: 'real', pct: 47 });
    });

    it('a card with no job listed shows time only — never a guessed %', () => {
        expect(fallbackLine({ status: 'running', startedAt: T0 }, T0 + 65_000)).toEqual({ title: 'Making · 1:05', sub: '', bar: { kind: 'sweep' } });
        expect(fallbackLine({ status: 'idle' }, T0)).toBeNull();
    });
});

describe('2 · phases in plain words, in order', () => {
    it('In line · 2nd', () => {
        const p = phaseLine(job({ phase: 'waiting', place: 2, ahead: 'your GPU is making Shot E' }), T0);
        expect(p.title).toBe('In line · 2nd');
        expect(p.sub).toBe('your GPU is making Shot E');
        expect(phaseLine(job({ phase: 'waiting' }), T0).title).toBe('In line');
        expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd']);
    });
    it('Making · time + "usually about 2 min on <engine> (your last 6 runs)", then "taking longer than usual"', () => {
        const j = job({ estimateS: 120, estimateN: 6 });
        expect(phaseLine(j, T0 + 72_000).sub).toBe('usually about 2 min on Kling 4.0 Flash · fal.ai (your last 6 runs)');
        expect(phaseLine(j, T0 + 72_000).bar).toEqual({ kind: 'estimate', pct: 60 });
        const late = phaseLine(j, T0 + 220_000);
        expect(late.title).toBe('Making · 3:40');
        expect(late.sub).toBe('taking longer than usual (usually about 2 min)');
        expect(phaseLine(job({ estimateS: 120, estimateN: 3, estimateAnySize: true }), T0).sub).toContain('(your last 3 runs, any size)');
        expect(about(40)).toBe('about 40 s');
        expect(about(4200)).toBe('about 1 h 10 min');
    });
    it('Saving and checking', () => {
        expect(phaseLine(job({ phase: 'saving', note: '1280×704 · 5 s · sound…' }), T0).title).toBe('Saving and checking');
    });
    it('Didn\'t work: the plain reason AND whether anything was billed', () => {
        expect(phaseLine(job({ phase: 'failed', error: 'your GPU stopped answering after 2:10', billed: 'no' }), T0).sub)
            .toBe('your GPU stopped answering after 2:10 — nothing was billed');
        expect(phaseLine(job({ phase: 'failed', error: 'x', billed: 'yes' }), T0).sub).toMatch(/billed — see Settings → Usage/);
        expect(phaseLine(job({ phase: 'failed', error: 'x', billed: 'unknown' }), T0).sub).toMatch(/may have been billed/);
    });
});

describe('3 · estimates from the user\'s own Usage ledger', () => {
    const run = (latencyS: number, p: Partial<LedgerRun> = {}): LedgerRun => ({ channel: 'video', task: 'video-generation', provider: 'fal',
        model: 'kling-4-flash', latencyMs: latencyS * 1000, success: true, timestamp: T0 + latencyS,
        // FIX O1 (KC10-4): a cloud video counts only with its finished wait (job-status `waitRuns`) — the runner stamps it
        waitKind: 'finished', waitMs: latencyS * 1000, ...p });
    it('median, successful runs only, same engine; fewer than 2 = none', () => {
        expect(median([1, 9, 3])).toBe(3);
        expect(median([1, 3, 5, 100])).toBe(4);
        const runs = [run(100), run(120), run(500), run(10, { success: false }), run(10, { model: 'other' })];
        expect(estimateFromRuns(runs, { channel: 'video', model: 'kling-4-flash' })).toEqual({ seconds: 120, n: 3, anySize: false });
        expect(estimateFromRuns([run(100)], { channel: 'video', model: 'kling-4-flash' })).toBeNull();
        expect(estimateFromRuns([run(100, { success: false }), run(90, { success: false })], { channel: 'video', model: 'kling-4-flash' })).toBeNull();
    });
    it('size/length change time: same-size runs first, else any size (labelled)', () => {
        const runs = [run(100, { size: '1280x720·5s' }), run(110, { size: '1280x720·5s' }), run(400, { size: '1920x1080·10s' })];
        expect(estimateFromRuns(runs, { channel: 'video', model: 'kling-4-flash', size: '1280x720·5s' })).toEqual({ seconds: 105, n: 2, anySize: false });
        expect(estimateFromRuns(runs, { channel: 'video', model: 'kling-4-flash', size: '3840x2160·5s' })?.anySize).toBe(true);
        expect(sizeKey({ width: 1280, height: 720, seconds: 5 })).toBe('1280x720·5s');
        expect(sizeKey({ resolution: '720p', seconds: 4.6 })).toBe('720p·5s');
    });
    it('your GPU\'s per-run "measured" tail is not a different engine', () => {
        expect(normalModel('your GPU time · LTX 2.5 Fidelity (DFR) · 412 s measured on the GPU')).toBe('your GPU time · LTX 2.5 Fidelity (DFR)');
    });
});

describe('4 · ONE job list by id; runners report, surfaces read', () => {
    it('start → report → finish; a failure stays red; a new run on the same target replaces it', () => {
        startJob({ id: 'shot:a', kind: 'video', engine: 'E', what: 'Shot A', target: { kind: 'shot', id: 'a', page: 'muybridge' } });
        reportJob('shot:a', { phase: 'making', step: 3, of: 10 });
        expect(jobForTarget(useJobStatus.getState().jobs, 'a')?.step).toBe(3);
        reportJob('shot:a', { phase: 'saving' });
        expect(useJobStatus.getState().jobs['shot:a'].step).toBeUndefined(); // Saving has no %
        failJob('shot:a', 'boom', 'no');
        expect(useJobStatus.getState().jobs['shot:a'].phase).toBe('failed');
        startJob({ id: 'shot:a', kind: 'video', engine: 'E', what: 'Shot A', target: { kind: 'shot', id: 'a', page: 'muybridge' } });
        expect(useJobStatus.getState().jobs['shot:a'].phase).toBe('making');
        finishJob('shot:a');
        expect(useJobStatus.getState().jobs).toEqual({});
    });
    it('every surface reads the store; no surface keeps its own progress copy', () => {
        expect(read('src/components/shared/GenerationProgress.tsx')).toMatch(/useJobFor\(/);
        expect(read('src/components/JobsIndicator.tsx')).toMatch(/useJobStatus\(/);
        expect(read('src/components/vpb/SegmentCard.tsx')).toMatch(/useJobFor\(seg\?\.id\)/);
        expect(read('src/lib/assistant-director/ad-state-report.ts')).toMatch(/jobLinesForAD\(/);
        expect(read('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/jobForTarget\(/);
        // The runners report (one door each).
        for (const [f, re] of [
            ['src/components/vpb/ltx/use-segment-runner.ts', /shotJobStart\(/],
            ['src/hooks/use-vpb-generation.ts', /startJob\(\{ id: `sb:/],
            ['src/components/bible/BibleStudio.tsx', /startJob\(\{ id: `bible:/],
            ['src/lib/bible-picture.ts', /startJob\(\{ id: jobId/],
            ['src/lib/image-make.ts', /startJob\(\{ id: jobId/],
            ['src/components/vpb/MuybridgePanel.tsx', /startJob\(\{ id: jobId/],
            ['src/lib/ai/comfyui-client.ts', /watchComfyJob\(/],
        ] as const) expect(read(f), f).toMatch(re);
    });
});

describe('5 · top bar on every page', () => {
    it('"2 making · 1 waiting"; nothing running = hidden', () => {
        expect(jobsSummary([job(), job({ id: 'b', phase: 'saving' }), job({ id: 'c', phase: 'waiting' }), job({ id: 'd', phase: 'failed' })])).toBe('2 making · 1 waiting');
        expect(jobsSummary([])).toBe('');
        expect(read('src/components/JobsIndicator.tsx')).toMatch(/if \(!summary && !open\) return null/);
    });
    it('AppHeader carries exactly ONE mount line + import (another agent\'s fence)', () => {
        const h = read('src/components/AppHeader.tsx');
        expect(h.match(/<JobsIndicator \/>/g)?.length).toBe(1);
        expect(h.match(/import \{ JobsIndicator \} from '@\/components\/JobsIndicator';/g)?.length).toBe(1);
    });
    it('failed rows show 10 minutes, running rows always', () => {
        const f = job({ id: 'f', phase: 'failed', phaseAt: T0 });
        expect(shownJobs([f, job()], T0 + 60_000).map((j) => j.id).sort()).toEqual(['f', 'j1']);
        expect(shownJobs([f], T0 + FAILED_SHOWN_MS + 1)).toEqual([]);
    });
});

describe('6 · the AD reads the job list', () => {
    it('the state report carries the SAME lines as the top bar', () => {
        const lines = jobLinesForAD([job({ step: 14, of: 30 })], T0 + 72_000);
        expect(lines[1]).toContain(jobLine(job({ step: 14, of: 30 }), T0 + 72_000));
        const r = buildStateReport({ projectName: 'P', path: '/muybridge', timeline: null, openShotId: null, selectedShotIds: [], scenes: 0,
            storyboardShots: 0, storyboardShotsWithPicture: 0, askedAboutShot: null, jobs: lines });
        expect(r).toContain('Shot E · Kling 4.0 Flash · fal.ai · Making · 47% — step 14 of 30 · 1:12 so far');
    });
});

describe('7 · no Stop button (owner: not needed) — superseded for GPU jobs by the owner\'s Cancel GO 2026-11-15', () => {
    it('no Stop anywhere; the top bar\'s only cancel is the GPU one (gpu-activity-lock.test.tsx)', () => {
        for (const f of ['src/components/shared/GenerationProgress.tsx', 'src/components/JobsIndicator.tsx']) {
            expect(read(f)).not.toMatch(/>\s*Stop\s*</);
            expect(read(f)).not.toMatch(/cancelJob|stopJob/);
        }
        expect(read('src/components/shared/GenerationProgress.tsx')).not.toMatch(/askCancelGpuJob/);
    });
});

describe('8 · after a reload', () => {
    const seg = (p: Partial<Segment>): Segment => ({ id: 'x', status: 'generating', ...p } as Segment);
    it('a shot saved "making" that nothing runs or resumes is cut off — said plainly, never frozen', () => {
        const segs = [seg({ id: 'a' }), seg({ id: 'b', pendingJob: { jobId: 'j', pollToken: 't', manifestId: 'm', message: '', isNewTake: false, startedAt: T0 } }),
            seg({ id: 'c', status: 'done' }), seg({ id: 'd' })];
        const jobs = { [shotJobId('d')]: job({ id: shotJobId('d') }) };
        expect(orphanedShots(segs, jobs).map((s) => s.id)).toEqual(['a']);
        expect(CUT_OFF).toMatch(/reloaded.*can’t be picked back up.*make it again/);
    });
    it('a resumable shot re-enters with its real start time (rehydrate + resume both call shotJobPending)', () => {
        const src = read('src/lib/job-status/segment-jobs.ts');
        expect(src).toMatch(/startedAt: pj\.startedAt/);
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/shotJobPending\(seg\)/);
        expect(read('src/components/JobsIndicator.tsx')).toMatch(/rehydrateShotJobs\(\)/);
    });
});

describe('your GPU: place in line + real steps, read-only', () => {
    it('reads ComfyUI\'s /queue in run order and places a job', () => {
        const q = readQueue({ queue_running: [[5, 'run1', {}]], queue_pending: [[9, 'p2', {}], [7, 'p1', {}]] });
        expect(q).toEqual({ running: ['run1'], pending: ['p1', 'p2'] });
        expect(comfyPlace(q, 'p2', 0)).toEqual({ phase: 'waiting', place: 3 });
        expect(comfyPlace(q, 'run1', 0)).toEqual({ phase: 'making' });
        expect(comfyPlace(q, undefined, 1)).toEqual({ phase: 'waiting', place: 5 }); // not submitted yet: behind all of it + our own earlier job
        expect(comfyPlace(q, 'gone', 0)).toBeNull();
    });
    it('the websocket\'s progress events become real steps on the job with that prompt id', () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }));
        startJob({ id: 'gpu:c', kind: 'gpu-tool', engine: 'your GPU', what: 'Relight on Shot B', target: { kind: 'clip', id: 'c', page: 'muybridge' }, phase: 'waiting' });
        watchComfyJob('gpu:c', 'http://gpu.local:8188', undefined, true);
        reportJob('gpu:c', { promptId: 'p9' });
        _onSocket('http://gpu.local:8188', JSON.stringify({ type: 'progress', data: { value: 14, max: 30, prompt_id: 'p9', node: '12' } }));
        let j = useJobStatus.getState().jobs['gpu:c'];
        expect([j.phase, j.step, j.of, j.stage]).toEqual(['making', 14, 30, undefined]);
        _onSocket('http://gpu.local:8188', JSON.stringify({ type: 'progress', data: { value: 2, max: 20, prompt_id: 'p9', node: '40' } }));
        j = useJobStatus.getState().jobs['gpu:c'];
        expect([j.step, j.of, j.stage]).toEqual([2, 20, 2]);
        _onSocket('http://gpu.local:8188', JSON.stringify({ type: 'progress', data: { value: 5, max: 9, prompt_id: 'someone-else' } }));
        expect(useJobStatus.getState().jobs['gpu:c'].step).toBe(2);
        fetchSpy.mockRestore();
    });
    it('watching never submits or holds the GPU (GET /queue only, no /prompt)', () => {
        const src = read('src/lib/job-status/comfy-watch.ts');
        expect(src).not.toMatch(/\/prompt|submitSerial/);
        // Its ONE POST is the gate's websocket ticket (GPU activity 2026-11-15) — never to ComfyUI.
        expect(src.match(/method:\s*'POST'/g)).toHaveLength(1);
        expect(src).toMatch(/fetch\(`\$\{url\}\/gate\/ws-ticket`, \{ method: 'POST'/);
        // A token never goes into a websocket URL (a failed connect prints the URL): a one-time ticket does.
        expect(src).not.toMatch(/access_token|withComfyAccessTokenParam/);
        expect(src).toMatch(/&ticket=\$\{encodeURIComponent\(ticket\)\}/);
    });
});

describe('fal: place in line through the bridge\'s own poll answer', () => {
    it('the SAME status call the manifest makes records IN_QUEUE + position; the bridge turns it into place (1 = next)', async () => {
        createFalClient.mockReturnValue({ queue: { status: vi.fn().mockResolvedValue({ status: 'IN_QUEUE', queue_position: 2 }) } });
        await falQueue('k', 'fal-ai/x').status('req1');
        expect(takeFalQueueState('req1')).toEqual({ status: 'IN_QUEUE', queuePosition: 2 });
        expect(takeFalQueueState('req1')).toBeUndefined(); // read once
        const routing = read('src/lib/studio-bridge/routing.ts');
        expect(routing).toMatch(/place: seen\.queuePosition \+ 1/);
        expect(read('src/app/api/studio-bridge/route.ts')).toMatch(/done: false, \.\.\.\(outcome\.state/);
    });
});
