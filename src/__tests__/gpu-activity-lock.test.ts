// @vitest-environment jsdom
/* GPU ACTIVITY lock (owner GO 2026-11-15: "if the user has no way to know what's happened then they might think this is
   stuck… the only way that we can know what's happening is if we tell the user"). LOCKS.md row "GPU activity".
   A FAKE websocket feed (comfy-watch _onSocket) + a fake pod (fetch) — no network, no GPU. Checks:
   1. progress words from the pod's own events: "Step 12 of 30 · Sampler (stage 2) · 3 of 9 nodes done", graph titles, never a class id;
   2. stuck after N min (a setting, default 5) → "Seems stuck" + ONE amber Bell line with the job id; NOT while a model loads;
   3. Cancel = POST /interrupt {prompt_id} for the running job, POST /queue {delete} for a waiting one, read back off the queue;
   4. the cancelled job says "Cancelled by you" + its run time and gets its Usage row;
   5. the AD's feed (jobLinesForAD / the GPU line) carries the SAME line; the AD cancel = the same function, asks first;
   6. websocket down → "progress not available — checking every few seconds";
   7. never a fake %. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { useJobStatus, startJob, reportJob, failJob } from '@/stores/job-status-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { phaseLine, jobLinesForAD, gpuStuck, setStuckMinutes, POLLING_WORDS, LOADING_FIRST_RUN, DEFAULT_STUCK_MIN, type Job } from '@/lib/job-status/job-status';
import { watchComfyJob, _onSocket, _tick, _resetComfyWatch, graphInfo } from '@/lib/job-status/comfy-watch';
import { cancelGpuJob, cancelPlan } from '@/lib/job-status/gpu-cancel';
import { buildGpuLine, gpuLineWords } from '@/lib/job-status/gpu-line';
import { getUsageEvents, recordUsageEvent } from '@/lib/usageStore';
import { useCloudGpuStore } from '@/lib/cloud-gpu/cloud-gpu';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

const URL_ = 'https://pod-8888.proxy.runpod.net';
const TOKEN = 'tok-' + 'x'.repeat(40);
const read = (f: string) => readFileSync(f, 'utf8');

/** The graph the pod holds (API format), as /queue returns it: titles = the recipe's own stage names. */
const GRAPH = {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: {}, _meta: { title: 'Load LTX 2.5' } },
    '2': { class_type: 'LoadImage', inputs: { image: 'storytown/shot-a.png [input]' }, _meta: { title: 'First frame' } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: 'Mara walks into the rain, camera follows' }, _meta: { title: 'Prompt' } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: 'blurry' }, _meta: { title: 'Negative prompt' } },
    '5': { class_type: 'EmptyLatent', inputs: {}, _meta: { title: 'Size' } },
    '6': { class_type: 'KSamplerAdvanced', inputs: {}, _meta: { title: 'Sampler' } },
    '7': { class_type: 'KSamplerAdvanced', inputs: {}, _meta: { title: 'Sampler' } },
    '8': { class_type: 'VAEDecode', inputs: {}, _meta: { title: 'Decode' } },
    '9': { class_type: 'SaveVideo', inputs: {}, _meta: { title: 'Save' } },
};
const queueBody = (running: string[], pending: string[]) => ({
    queue_running: running.map((p, i) => [i, p, GRAPH, {}, []]), queue_pending: pending.map((p, i) => [10 + i, p, GRAPH, {}, []]),
});
const ev = (type: string, data: Record<string, unknown>) => _onSocket(URL_, JSON.stringify({ type, data }));

let pod: { running: string[]; pending: string[] };
let calls: { url: string; method: string; body?: string; auth?: string }[];
function fakePod(o: { ticket?: number } = {}) {
    calls = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input), method = init?.method ?? 'GET';
        calls.push({ url, method, body: init?.body as string | undefined, auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
        if (url.endsWith('/gate/ws-ticket')) return new Response('{"error":"no such gate call"}', { status: o.ticket ?? 404 });
        if (url.endsWith('/queue') && method === 'GET') return new Response(JSON.stringify(queueBody(pod.running, pod.pending)));
        if (url.endsWith('/interrupt')) { const pid = JSON.parse(String(init?.body)).prompt_id; pod.running = pod.running.filter((p) => p !== pid); return new Response('{}'); }
        if (url.endsWith('/queue') && method === 'POST') { const del: string[] = JSON.parse(String(init?.body)).delete; pod.pending = pod.pending.filter((p) => !del.includes(p)); return new Response('{}'); }
        return new Response('{}', { status: 404 });
    });
}
const gpuJob = (id: string, what: string, phase: 'waiting' | 'making' = 'waiting') =>
    startJob({ id, kind: 'video', engine: 'LTX 2.5 on your GPU', what, target: { kind: 'shot', id: id.replace('shot:', ''), page: 'muybridge' }, phase });
const J = (id: string) => useJobStatus.getState().jobs[id] as Job;
/** The run's OWN failed row (GPU test H3 path: the runner / Bridge poll sees "interrupted" after the cancel). */
const runnerFailRow = () => recordUsageEvent({ channel: 'video', task: 'gpu-video', provider: 'comfyui', model: 'your GPU time · ltx-2.5', latencyMs: 90_000, estimatedCost: 0, success: false });
const gpuRows = () => getUsageEvents().filter((u) => u.provider === 'comfyui');

beforeEach(() => {
    useJobStatus.setState({ jobs: {}, gpuDone: [] });
    useErrorLogStore.setState({ entries: [], unreadCount: 0 });
    useCloudGpuStore.setState({ rental: { podId: 'pod', url: URL_, token: TOKEN } as never });
    localStorage.clear();
    setStuckMinutes(undefined);
    pod = { running: ['p1'], pending: ['p2'] };
    fakePod();
});
afterEach(() => { _resetComfyWatch(); vi.restoreAllMocks(); });

/** A job running p1 on the pod, its graph read from /queue, the websocket feed live. */
async function runningShotA() {
    gpuJob('shot:a', 'Shot A');
    reportJob('shot:a', { promptId: 'p1' });
    watchComfyJob('shot:a', URL_, TOKEN, true);
    await vi.waitFor(() => expect(J('shot:a').watch).toBe('polling')); // the fake pod has no ticket door: the feed below stands in for the socket
    await _tick(URL_);
    ev('execution_start', { prompt_id: 'p1' });
    ev('execution_cached', { prompt_id: 'p1', nodes: ['1', '2'] });
    ev('executing', { prompt_id: 'p1', node: '6' });
    ev('progress', { prompt_id: 'p1', node: '6', value: 30, max: 30 });
    ev('executing', { prompt_id: 'p1', node: '7' }); // node 6 done → 3 of 9
    ev('progress', { prompt_id: 'p1', node: '7', value: 12, max: 30 });
}

describe('1 · real progress, in plain words', () => {
    it('the fake websocket feed → "Step 12 of 30 · Sampler (stage 2) · 3 of 9 nodes done" — graph titles, never a class id', async () => {
        await runningShotA();
        const j = J('shot:a');
        expect([j.phase, j.watch, j.step, j.of, j.stage, j.nodesDone, j.nodesTotal]).toEqual(['making', 'live', 12, 30, 2, 3, 9]);
        const p = phaseLine(j, Date.now());
        expect(p.sub).toMatch(/^Step 12 of 30 · Sampler \(stage 2\) · 3 of 9 nodes done · \d:\d\d so far$/);
        expect(`${p.title} ${p.sub}`).not.toMatch(/KSampler|CLIPTextEncode|CheckpointLoader/);
        expect(p.title).toBe('Making · 40%'); // 12 / 30 from the engine — the only % there is
    });
    it('what was sent comes from the graph the pod holds: the words + the input picture (no negative prompt)', () => {
        expect(graphInfo(GRAPH).sent).toEqual({ words: 'Mara walks into the rain, camera follows', file: { filename: 'shot-a.png', subfolder: 'storytown', type: 'input', media: 'picture' } });
        expect(graphInfo({ 1: { class_type: 'VHS_LoadVideo', inputs: { video: 'take.mp4' } } }).sent.file).toMatchObject({ filename: 'take.mp4', media: 'clip' });
        expect(graphInfo({ 3: { class_type: 'X', inputs: {} } }).nodes['3'].title).toBe('step 3 of the recipe'); // no title → never the class id
    });
    it('the thumbnail + words show on the running and waiting rows (clock menu + jobs list), token only on the /view link', () => {
        const ind = read('src/components/JobsIndicator.tsx');
        expect(ind).toMatch(/<SentThumb sent=\{j\.sent\} url=\{j\.comfyUrl\} \/>/);
        expect(ind).toMatch(/withComfyAccessTokenParam\(`\$\{url\}\/view\?\$\{q\}`, token\)/);
        expect(read('src/components/CloudGpuClock.tsx')).toMatch(/<SentThumb sent=\{job\.sent\} url=\{job\.comfyUrl\} \/>/);
    });
});

describe('2 · stuck after N min — not while the model loads', () => {
    const live = (p: Partial<Job>): Job => ({ id: 'shot:a', kind: 'video', engine: 'LTX', what: 'Shot A', target: { kind: 'shot', id: 'a' }, phase: 'making',
        startedAt: 0, phaseAt: 0, comfyUrl: URL_, watch: 'live', lastEventAt: 0, node: 'Sampler', nodeClass: 'KSamplerAdvanced', ...p });
    const MIN = 60_000;
    it(`default ${DEFAULT_STUCK_MIN} min with no event → "Seems stuck — no progress for 5 min on Sampler"; 4 min → nothing`, () => {
        expect(gpuStuck(live({}), 4 * MIN)).toBeNull();
        expect(gpuStuck(live({}), 5 * MIN)).toMatchObject({ kind: 'stuck', words: 'Seems stuck — no progress for 5 min on Sampler' });
        expect(phaseLine(live({}), 5 * MIN)).toMatchObject({ title: expect.stringMatching(/^Seems stuck · /), sub: 'no progress for 5 min on Sampler' });
    });
    it('N is the director\'s setting', () => {
        setStuckMinutes(8);
        expect(gpuStuck(live({}), 5 * MIN)).toBeNull();
        expect(gpuStuck(live({}), 8 * MIN)?.kind).toBe('stuck');
        expect(read('src/components/settings/RentGpuPanel.tsx')).toMatch(/gpuStuckMin: e\.target\.value/);
        expect(read('src/lib/job-status/comfy-watch.ts')).toMatch(/setStuckMinutes\(getProviderConfig\(\)\.gpuStuckMin\)/);
    });
    it('a model loading on a first run says so instead of stuck (up to 15 min)', () => {
        const loading = live({ node: 'Load LTX 2.5', nodeClass: 'CheckpointLoaderSimple', firstRun: true });
        expect(gpuStuck(loading, 6 * MIN)).toMatchObject({ kind: 'loading', words: LOADING_FIRST_RUN });
        expect(phaseLine(loading, 6 * MIN).sub).toBe('Loading the model (first run on this GPU, ~2–4 min)');
        expect(gpuStuck(loading, 15 * MIN)?.kind).toBe('stuck');
        expect(gpuStuck(live({ nodeClass: 'LoadImage' }), 5 * MIN)?.kind).toBe('stuck'); // a picture load is not "the model"
    });
    it('the watcher rings ONE amber Bell line with the job id (the Bell row\'s Cancel this job)', async () => {
        await runningShotA();
        reportJob('shot:a', { lastEventAt: Date.now() - 6 * MIN });
        await _tick(URL_);
        await _tick(URL_);
        const e = useErrorLogStore.getState().entries;
        expect(e).toHaveLength(1);
        expect(e[0]).toMatchObject({ kind: 'warning', jobId: 'shot:a', message: 'Seems stuck — no progress for 6 min on LTX 2.5 on your GPU · Shot A' });
        expect(read('src/components/ErrorLogPanel.tsx')).toMatch(/entry\.jobId && <CancelJobButton jobId=\{entry\.jobId\} \/>/);
    });
});

describe('3 + 4 · Cancel: /interrupt or /queue delete, read back, "Cancelled by you", its Usage row', () => {
    it('running → POST /interrupt {prompt_id}, Bearer token from the rental; then off the queue, words + Usage row', async () => {
        await runningShotA();
        const r = await cancelGpuJob('shot:a', { readBackMs: 0 });
        const post = calls.filter((c) => c.method === 'POST' && !c.url.endsWith('/gate/ws-ticket'));
        expect(post).toEqual([{ url: `${URL_}/interrupt`, method: 'POST', body: '{"prompt_id":"p1"}', auth: `Bearer ${TOKEN}` }]);
        expect(r.how).toBe('interrupt');
        expect(r.words).toMatch(/^Cancelled Shot A — it stopped on your GPU after \d:\d\d \(checked: it is off the GPU\)/);
        const j = J('shot:a');
        expect(phaseLine(j).title).toBe('Cancelled by you');
        expect(phaseLine(j).sub).toMatch(/^after \d:\d\d — the GPU time it used is in Settings → Usage$/);
        const row = getUsageEvents('video').find((u) => /cancelled by you/.test(u.model ?? ''));
        expect(row).toMatchObject({ provider: 'comfyui', success: false, error: 'Cancelled by you' });
        expect(row!.model).toMatch(/· cancelled by you · \d+ s measured on the GPU/); // (gpu-test-holes may append the rental share after it)
        failJob('shot:a', 'it was stopped on the GPU (interrupted)', 'unknown'); // the runner's later failure
        expect(phaseLine(J('shot:a')).title).toBe('Cancelled by you');
        expect(useJobStatus.getState().gpuDone[0]).toMatchObject({ id: 'shot:a', ok: false, reason: 'Cancelled by you' });
        runnerFailRow(); // ONE cancel = ONE Usage row: the run's own failed row after the cancel makes no second
        expect(gpuRows()).toHaveLength(1);
        expect(gpuRows()[0].error).toBe('Cancelled by you');
    });
    it('the run\'s failed row landed FIRST (before the read-back ended) → it BECOMES the cancel row, still one', async () => {
        await runningShotA();
        vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
            if (String(input).endsWith('/interrupt')) { pod.running = []; runnerFailRow(); }
            return new Response(String(input).endsWith('/queue') && (init?.method ?? 'GET') === 'GET' ? JSON.stringify(queueBody(pod.running, pod.pending)) : '{}');
        });
        await cancelGpuJob('shot:a', { readBackMs: 0 });
        expect(gpuRows()).toHaveLength(1);
        expect(gpuRows()[0]).toMatchObject({ error: 'Cancelled by you', success: false });
        expect(gpuRows()[0].model).toMatch(/· cancelled by you · /);
    });
    it('waiting on the pod → POST /queue {delete:[prompt_id]} (identity by prompt id)', async () => {
        gpuJob('shot:b', 'Shot B');
        reportJob('shot:b', { promptId: 'p2', comfyUrl: URL_ });
        const r = await cancelGpuJob('shot:b', { readBackMs: 0 });
        expect(calls.filter((c) => c.method === 'POST')).toEqual([{ url: `${URL_}/queue`, method: 'POST', body: '{"delete":["p2"]}', auth: `Bearer ${TOKEN}` }]);
        expect(r.words).toMatch(/left the GPU’s queue before it started \(checked\)/);
        expect(pod.running).toEqual(['p1']); // the running job was never touched
        runnerFailRow(); // it never ran on the GPU: no row, and the runner's own failed row is not one either
        expect(gpuRows()).toHaveLength(0);
    });
    it('the pod still holds it → a loud error, never a green "cancelled"', async () => {
        gpuJob('shot:a', 'Shot A', 'making');
        reportJob('shot:a', { promptId: 'p1', comfyUrl: URL_ });
        vi.mocked(globalThis.fetch).mockImplementation(async (input) => new Response(String(input).endsWith('/queue') ? JSON.stringify(queueBody(['p1'], [])) : '{}'));
        await expect(cancelGpuJob('shot:a', { readBackMs: 0 })).rejects.toThrow(/STILL running/);
        expect(J('shot:a').cancelled).toBeUndefined();
    });
    it('what can\'t be cancelled says why and sends nothing', () => {
        const base = { id: 'x', kind: 'video', engine: 'Kling · fal.ai', what: 'Shot C', target: { kind: 'shot' as const, id: 'c' }, startedAt: 0, phaseAt: 0 };
        expect(cancelPlan({ ...base, phase: 'making' }, null)).toMatch(/runs at Kling · fal\.ai; jobs there can't be stopped/);
        expect(cancelPlan({ ...base, phase: 'waiting', comfyUrl: URL_ }, null)).toMatch(/not on the GPU yet/);
        expect(cancelPlan({ ...base, phase: 'saving', comfyUrl: URL_, promptId: 'p' }, null)).toMatch(/already finished on the GPU/);
    });
    it('every door is the ONE function: clock menu, jobs list, Bell row (ask first) and the AD tool', () => {
        for (const f of ['src/components/CloudGpuClock.tsx', 'src/components/JobsIndicator.tsx', 'src/components/ErrorLogPanel.tsx']) expect(read(f)).toMatch(/askCancelGpuJob\(/);
        expect(read('src/lib/job-status/gpu-cancel.ts')).toMatch(/askConfirm\(\{ title: 'Cancel this job\?', danger: true/);
        expect(read('src/lib/assistant-director/ad-cloud-gpu-tools.ts')).toMatch(/const r = await cancelGpuJob\(j\.id\)/);
    });
});

describe('5 · the AD reads the same line, and cancels through the same function', () => {
    it('WHAT\'S HAPPENING NOW (jobLinesForAD) + the GPU line carry the pod\'s progress words', async () => {
        await runningShotA();
        const ad = jobLinesForAD(Object.values(useJobStatus.getState().jobs)).join('\n');
        expect(ad).toMatch(/Shot A · LTX 2.5 on your GPU · Making · 40% — Step 12 of 30 · Sampler \(stage 2\) · 3 of 9 nodes done/);
        const l = buildGpuLine({ jobs: Object.values(useJobStatus.getState().jobs), queue: { running: ['p1'], pending: [] }, done: [], now: Date.now() });
        const words = gpuLineWords(l, Date.now()).join('\n');
        expect(words).toMatch(/Now: Shot A — running 0 min · Step 12 of 30 · Sampler \(stage 2\) · 3 of 9 nodes done/);
        expect(words).toMatch(/Progress is the GPU’s own/);
        expect(read('src/lib/assistant-director/ad-state-report.ts')).toMatch(/return jobLinesForAD\(Object\.values\(useJobStatus\.getState\(\)\.jobs\)\)/);
    });
    it('cancelGpuJob: appended after every older tool (cache order), asks first (red card), one read-back that asks the pod again', async () => {
        const at = (k: string) => AD_TOOLS.findIndex((t) => t.key === k);
        expect(at('cancelGpuJob')).toBeGreaterThan(at('showTakesDrawer')); // later jobs may append after it
        expect(AD_TOOLS.filter((t) => t.key === 'cancelGpuJob')).toHaveLength(1);
        await runningShotA();
        const t = getADTool('cancelGpuJob')!;
        expect(t.destroys?.({ job: 'shot:a' })).toBe('Cancel Shot A on your GPU? It stops now; what it made so far is lost.');
        expect(t.destroys?.({ job: 'a' })).toMatch(/^Cancel Shot A/); // the shot id the jobs line shows works too
        expect('cancelGpuJob' in CONFIRMS).toBe(true);
        expect(read('src/lib/assistant-director/ad-skills.ts')).toMatch(/cancelGpuJob/);
    });
});

describe('6 · websocket down → the polling fallback is said', () => {
    it('an older gate (no ticket door) → watch: polling, "progress not available — checking every few seconds"', async () => {
        gpuJob('shot:a', 'Shot A', 'making');
        reportJob('shot:a', { promptId: 'p1' });
        watchComfyJob('shot:a', URL_, TOKEN, true);
        await vi.waitFor(() => expect(J('shot:a').watch).toBe('polling'));
        const p = phaseLine(J('shot:a'));
        expect(p.sub).toContain(POLLING_WORDS);
        expect(p.title).not.toMatch(/%/);
        expect(gpuStuck({ ...J('shot:a'), phaseAt: 0 }, Date.now())).toBeNull(); // polling can't see progress → never a false "stuck"
        const l = buildGpuLine({ jobs: [J('shot:a')], queue: { running: ['p1'], pending: [] }, done: [], now: Date.now() });
        expect(gpuLineWords(l, Date.now()).join('\n')).toMatch(/progress not available — checking every few seconds/);
        expect(calls.some((c) => /ticket|access_token/.test(c.url) && !c.url.endsWith('/gate/ws-ticket'))).toBe(false); // the token never in a URL
    });
    it('the gate relays /ws behind a one-time ticket (gate lock: gpu-pod/gate/test_gate.py) and the kit carries it', () => {
        const g = read('gpu-pod/gate/gate.py');
        expect(g).toMatch(/request\.path == "\/ws"/);
        expect(g).toMatch(/tickets\.pop\(ticket, None\)/);
        expect(read('gpu-pod/gate/test_gate.py')).toMatch(/a ticket works once only/);
    });
});

describe('7 · never a fake %', () => {
    it('a % appears only as step/of from the engine — not from time, nodes, polling or an estimate', async () => {
        await runningShotA();
        reportJob('shot:a', { step: undefined, of: undefined });
        expect(phaseLine(J('shot:a')).title).not.toMatch(/%/); // nodes done ≠ a percent
        const polled: Job = { ...J('shot:a'), watch: 'polling', estimateS: 60, estimateN: 3 };
        expect(phaseLine(polled, polled.startedAt + 30_000).title).not.toMatch(/%/);
        const l = buildGpuLine({ jobs: [polled], queue: { running: ['p1'], pending: [] }, done: [], now: Date.now() });
        expect(gpuLineWords(l, Date.now()).join('\n')).not.toMatch(/\d+%/);
    });
});
