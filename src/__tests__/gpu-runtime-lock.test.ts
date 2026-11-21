/* @vitest-environment jsdom */
/* LOCK — RUN-TIME MEMORY + BENCHMARKS + OVERRUN CHECK + REAL BOOT TIME (owner 2026-11-15, job gpu-smoke-fixes-2,
   items 11 · 16 · 17 · 19). LOCKS.md row "GPU RUN-TIME MEMORY".
   - ONE store of GPU runs (gpu-runs.ts): app runs (finishJob of a job with `gpuRun`) + smoke runs (gpu-benchmarks.ts,
     appended by smoke.ts) — recipe, GPU type, size, length, build, wall time, wait in line.
   - "Usual" = median of the nearest matching runs: the director's own once ≥2 ("usually ~7½ min on your A100"), else
     the benchmark ("typical on an A100: ~7½ min" — never "your usual"), else "first run of this, no usual time yet".
   - Overrun = > 1.8× usual → a READ-ONLY check of the pod → one of four verdicts in fixed words → Bell (amber working,
     red stuck / failed / not answering) with the job id; re-checked every 3 min; never cancels.
   - Boot (rent → ready) is recipe 'boot' in the same store: "Setting up · typical ~16 min · 9 min in"; ready → ONE
     green Bell line "Your GPU is ready …" and the boot is recorded. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { GPU_BENCHMARKS, A100_ID } from '@/lib/job-status/gpu-benchmarks';
import { usualGpuTime, usualWords, elapsedOfUsual, recordGpuRun, ownRuns, setupWords, setupCardWords, NO_USUAL, type GpuRunRecord } from '@/lib/job-status/gpu-runs';
import { OVERRUN_FACTOR, RECHECK_MIN, NO_PROGRESS_MIN, overrunVerdict, overrunDue, checkOverruns } from '@/lib/job-status/gpu-overrun';
import { gpuStuck, phaseLine, type Job } from '@/lib/job-status/job-status';
import { useJobStatus, startJob, reportJob, finishJob } from '@/stores/job-status-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { startedResult } from '@/lib/assistant-director/ad-background-job';
import { benchmarkLine, appendBenchmark, BENCH_MARKER } from '../../scripts/ltx-recipes/smoke-benchmark';

const TS = 'ltx-2.5-two-stage-hires-v1';
const mine = (p: Partial<GpuRunRecord>): GpuRunRecord => ({ recipe: TS, gpu: A100_ID, width: 1920, height: 1088, seconds: 5, wallS: 400, waitS: 0, at: '2026-11-16', source: 'app', ...p });

beforeEach(() => { localStorage.clear(); useJobStatus.setState({ jobs: {}, gpuDone: [] }); useErrorLogStore.setState({ entries: [], unreadCount: 0 }); });

describe('16/17 · the benchmark table is seeded with the 2026-11-15 A100 runs', () => {
  it('every measured run is in it (recipe · size · length · seconds)', () => {
    const has = (recipe: string, w: number | undefined, s: number | undefined, wallS: number) =>
      expect(GPU_BENCHMARKS.some((r) => r.recipe === recipe && r.gpu === A100_ID && r.width === w && r.seconds === s && r.wallS === wallS), `${recipe} ${wallS}`).toBe(true);
    has(TS, 1920, 5, 458); has(TS, 2560, 2, 163);
    has('ltx-2.5-text-image-to-video-v2-draft', 960, 5, 163);
    has('ltx-2.5-upscale-2x', 1920, 5, 414);
    has('ltx-extend', 2560, 5.4, 833);
    has('ltx-long-shot', 1280, 20, 991);
    has('ltx-cross-eyed', 1280, 2, 314);
    has('ltx-2.5-text-image-to-video-v2', 2560, 2, 240);
    has('boot', undefined, undefined, 960); // B1: rented 12:34 → ready 12:51
    expect(readFileSync('src/lib/job-status/gpu-benchmarks.ts', 'utf8')).toContain(BENCH_MARKER);
  });
});

describe('16 · usual = real runs, labelled by whose they are', () => {
  it('no own runs → the benchmark, "typical on an A100" (never "your usual"); nearest size/length wins', () => {
    const u = usualGpuTime({ recipe: TS, gpu: A100_ID, width: 1920, height: 1088, seconds: 5 }, []);
    expect(u).toMatchObject({ seconds: 458, from: 'typical' });
    expect(usualWords(u)).toBe('typical on an A100: ~7½ min');
    expect(usualGpuTime({ recipe: TS, gpu: A100_ID, width: 2560, height: 1088, seconds: 2 }, [])?.seconds).toBe(163);
  });
  it('one own run is not enough; two are "usually … on your A100" (run time = wall − wait)', () => {
    const k = { recipe: TS, gpu: A100_ID, width: 1920, height: 1088, seconds: 5 };
    expect(usualGpuTime(k, [mine({})])?.from).toBe('typical');
    const u = usualGpuTime(k, [mine({ wallS: 480, waitS: 30 }), mine({ wallS: 450 })]);
    expect(u).toMatchObject({ from: 'yours', seconds: 450, n: 2 });
    expect(usualWords(u)).toBe('usually ~7½ min on your A100');
  });
  it('nothing known → "first run of this, no usual time yet"', () => {
    expect(usualGpuTime({ recipe: 'ltx-never-run', gpu: A100_ID }, [])).toBeNull();
    expect(usualWords(null)).toBe(NO_USUAL);
    expect(NO_USUAL).toBe('first run of this, no usual time yet');
  });
  it('the Now row: "3:10 of usually ~7½ min"; the start line: "Started — … (usually ~7½ min on your A100)"', () => {
    expect(elapsedOfUsual(190, { seconds: 450, n: 3, from: 'yours', gpu: A100_ID })).toBe('3:10 of usually ~7½ min');
    expect(elapsedOfUsual(190, null)).toBe('3:10 · first run of this, no usual time yet');
    const r = startedResult({ what: 'Shot A', engine: 'LTX on your GPU', jobId: 'shot:a', usual: 'usually ~7½ min on your A100', aboutS: 999 }, Promise.resolve({ ok: true, message: '' }));
    expect(r.say).toBe('Started — Shot A is making on LTX on your GPU (usually ~7½ min on your A100). I\'ll tell you when it lands.');
  });
  it('a finished GPU run is recorded (recipe, GPU, size, wall time, wait in line); a failure is not', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    startJob({ id: 'gpu:c:1', kind: 'gpu-tool', engine: 'your GPU', what: 'Extend on Shot A', target: { kind: 'clip', id: 'c' }, phase: 'waiting' });
    reportJob('gpu:c:1', { gpuRun: { recipe: 'ltx-extend', gpu: A100_ID, width: 2560, height: 1088, seconds: 5.4 } });
    vi.setSystemTime(1_000_000 + 60_000); reportJob('gpu:c:1', { phase: 'making' });
    vi.setSystemTime(1_000_000 + 60_000 + 800_000); finishJob('gpu:c:1');
    expect(ownRuns()).toEqual([expect.objectContaining({ recipe: 'ltx-extend', gpu: A100_ID, width: 2560, wallS: 860, waitS: 60, source: 'app' })]);
    recordGpuRun({ recipe: 'ltx-extend', gpu: A100_ID, wallS: 0, waitS: 0 }); // no time = never a run
    expect(ownRuns()).toHaveLength(1);
    vi.useRealTimers();
  });
  it('the shared doors set the run: GPU tools, shots on your GPU, Make it 4K (use-segment-runner → gpuJobRun)', () => {
    const r = readFileSync('src/components/vpb/ltx/use-segment-runner.ts', 'utf8');
    expect(r).toMatch(/gpuToolJobStart\(jobId, clip\.id, name, seg\?\.id, toolId, spec\.recipe\)/);
    expect(r).toMatch(/gpuJobRun\(jobId, \{ recipe: spec\.recipe, width: makes\.width/);
    expect(r).toMatch(/gpuJobRun\(shotJobId\(seg\.id\), \{ recipe: cell\.modelId/);
    expect(readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8').match(/usual: usualWords\(job\.usual\)/g)).toHaveLength(3);
  });
});

describe('17 · overrun = 1.8× usual → the pod is CHECKED; four verdicts, fixed words; never cancels', () => {
  it('thresholds', () => {
    expect([OVERRUN_FACTOR, RECHECK_MIN, NO_PROGRESS_MIN]).toEqual([1.8, 3, 3]);
  });
  it('the four verdicts', () => {
    expect(overrunVerdict({ queue: 'running', live: true, step: 41, of: 60, quietMin: 0.5 })).toEqual({ verdict: 'working', words: 'still working — step 41 of 60, moving' });
    expect(overrunVerdict({ queue: 'running', live: true, step: 41, of: 60, quietMin: 4.2 })).toEqual({ verdict: 'stuck', words: 'no progress for 4 min — it looks stuck' });
    expect(overrunVerdict({ queue: 'gone', live: true, failed: 'it stopped at MMAudioSampler (node 41): CUDA out of memory' }))
      .toEqual({ verdict: 'failed', words: 'it failed: it stopped at MMAudioSampler (node 41): CUDA out of memory' });
    expect(overrunVerdict({ queue: null, live: false })).toEqual({ verdict: 'no-answer', words: 'the GPU isn\'t answering' });
    expect(overrunVerdict({ queue: 'running', live: true, gate: false })).toEqual({ verdict: 'no-answer', words: 'the GPU isn\'t answering' });
  });
  const job = (p: Partial<Job>): Job => ({ id: 'shot:a', kind: 'video', engine: 'LTX', what: 'Shot A', target: { kind: 'shot', id: 'a' }, phase: 'making',
    startedAt: 0, phaseAt: 0, ranAt: 0, comfyUrl: 'https://pod', promptId: 'p1', usual: { seconds: 450, n: 2, from: 'yours', gpu: A100_ID }, ...p });
  it('due only past 1.8× usual, then again every 3 min; no usual = never', () => {
    expect(overrunDue(job({}), 1.8 * 450_000 - 1)).toBe(false);
    expect(overrunDue(job({}), 1.8 * 450_000 + 1)).toBe(true);
    expect(overrunDue(job({ overrun: { verdict: 'working', words: '', at: 900_000 } }), 900_000 + 60_000)).toBe(false);
    expect(overrunDue(job({ overrun: { verdict: 'working', words: '', at: 900_000 } }), 900_000 + 3 * 60_000)).toBe(true);
    expect(overrunDue(job({ usual: null }), 99_999_999)).toBe(false);
  });
  it('with a usual time there is no fixed 5-min "seems stuck" — the overrun check owns it; the card line says the verdict', () => {
    expect(gpuStuck(job({ watch: 'live', lastEventAt: 0 }), 10 * 60_000)).toBeNull();
    expect(gpuStuck(job({ watch: 'live', lastEventAt: 0, usual: undefined }), 10 * 60_000)?.kind).toBe('stuck'); // no usual: the old rule
    const p = phaseLine(job({ overrun: { verdict: 'working', words: 'still working — step 41 of 60, moving', at: 1 } }), 900_000);
    expect(p.title).toBe('Longer than usual · 15:00');
    expect(p.sub).toBe('checked: still working — step 41 of 60, moving (usually ~7½ min on your A100)');
  });
  it('the check asks the pod READ-ONLY (queue · history · system_stats · gate) and rings ONE red Bell line with the job id', async () => {
    const asked: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (u: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? 'GET'} ${u.replace('https://pod', '')}`);
      const body = u.endsWith('/queue') ? { queue_running: [[1, 'p1', {}]], queue_pending: [] }
        : u.endsWith('/system_stats') ? { devices: [{ vram_total: 80e9, vram_free: 20e9 }] } : { phase: 'ready' };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    useJobStatus.setState({ jobs: { 'shot:a': job({ watch: 'live', lastEventAt: 0, step: 41, of: 60 }) }, gpuDone: [] });
    await checkOverruns('https://pod', 'T', 'https://pod', 15 * 60_000);
    expect(asked.every((a) => a.startsWith('GET '))).toBe(true);
    expect(asked.some((a) => /\/(prompt|interrupt)/.test(a))).toBe(false);
    expect(asked).toEqual(expect.arrayContaining(['GET /queue', 'GET /system_stats', 'GET /gate/status']));
    const j = useJobStatus.getState().jobs['shot:a'];
    expect(j.overrun).toMatchObject({ verdict: 'stuck', words: 'no progress for 15 min — it looks stuck' });
    expect(j.phase).toBe('making'); // never cancelled by the check
    const e = useErrorLogStore.getState().entries;
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ kind: 'error', jobId: 'shot:a' });
    expect(e[0].message).toMatch(/^Shot A: Taking longer than usual \(15:00, usually ~7½ min\) — checked: no progress for 15 min — it looks stuck$/);
    globalThis.fetch = realFetch;
  });
  it('the watcher runs it on every tick (also when /queue fails); the source never posts', () => {
    const w = readFileSync('src/lib/job-status/comfy-watch.ts', 'utf8');
    expect(w.match(/overrunCheck\(url, w\)/g)).toHaveLength(2);
    const o = readFileSync('src/lib/job-status/gpu-overrun.ts', 'utf8');
    expect(o).not.toMatch(/\/prompt\b|\/interrupt|method:\s*'POST'|cancelGpuJob/);
  });
});

describe('11 · boot time = real (same store, recipe "boot")', () => {
  it('"typical on an A100: ~16 min" from the benchmark; the clock line "Setting up · typical ~16 min · 9 min in"', async () => {
    expect(setupWords(A100_ID)).toBe('typical on an A100: ~16 min');
    expect(setupCardWords(A100_ID)).toBe('about 16 min to set up (typical on an A100)');
    const { settingUpLine, readyLine, rentCardLine } = await import('@/lib/cloud-gpu/cloud-gpu');
    expect(settingUpLine({ gpu: A100_ID, rentedAt: new Date(Date.now() - 9 * 60_000 - 5000).toISOString() })).toBe('Setting up · typical ~16 min · 9 min in');
    expect(readyLine({ gpu: A100_ID }, 16 * 60)).toBe('Your GPU is ready — A100 SXM 80GB, set up in 16 min.');
    recordGpuRun({ recipe: 'boot', gpu: A100_ID, wallS: 14 * 60, waitS: 0 });
    recordGpuRun({ recipe: 'boot', gpu: A100_ID, wallS: 12 * 60, waitS: 0 });
    expect(setupWords(A100_ID)).toBe('usually ~13 min on your A100');
    expect(rentCardLine({ maxHours: 2, diskGb: 350 })).not.toMatch(/about 40/);
  });
  it('ready → the boot is recorded + ONE green Bell line; no "about 40 min" left in the app', () => {
    const c = readFileSync('src/lib/cloud-gpu/cloud-gpu.ts', 'utf8');
    expect(c).toMatch(/recordGpuRun\(\{ recipe: 'boot', gpu: r\.gpu, wallS: bootS, waitS: 0 \}\);\s*bell\(readyLine\(r, bootS(, videoReady)?\), 'success'/);
    for (const f of ['src/lib/cloud-gpu/cloud-gpu.ts', 'src/lib/assistant-director/ad-cloud-gpu-tools.ts', 'src/components/settings/RentGpuPanel.tsx']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/about 40 min|\(about 40|SETUP_MINUTES\} min/);
    }
  });
});

describe('17 · smoke.ts appends each measured PASS to the benchmark table', () => {
  it('one line above the marker (on a copy)', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'bench-')), 'b.ts');
    writeFileSync(f, `export const X = [\n${BENCH_MARKER}\n];\n`);
    appendBenchmark(f, benchmarkLine({ recipe: TS, gpu: A100_ID, width: 1920, height: 1088, seconds: 5.04, wallS: 457.6, at: '2026-11-16' }));
    expect(readFileSync(f, 'utf8')).toBe(`export const X = [\n  { recipe: "${TS}", gpu: "${A100_ID}", width: 1920, height: 1088, seconds: 5.04, wallS: 458, waitS: 0, at: '2026-11-16', source: 'smoke' }, // smoke.ts\n${BENCH_MARKER}\n];\n`);
    expect(readFileSync('scripts/ltx-recipes/smoke.ts', 'utf8')).toMatch(/if \(ok\) \{[\s\S]*appendBenchmark\(resolve\('src\/lib\/job-status\/gpu-benchmarks\.ts'\), line\)/);
  });
});

describe('19 · the clock label mirrors the REAL pod', () => {
  it('the aria label reads the gate\'s live answer (rental.detail), never the menu\'s last read; a closed menu forgets it', () => {
    const c = readFileSync('src/components/CloudGpuClock.tsx', 'utf8');
    expect(c).toMatch(/const liveLabel = rental\.phase === 'ready' \? rental\.detail/);
    expect(c).not.toMatch(/line\.line\.now \? '1 running'/);
    expect(c).toMatch(/if \(!open\) \{ setLine\(null\); return; \}\s*void cloudGpuStatus\((role)?\)/); // gpu split: one clock per GPU role
  });
});
