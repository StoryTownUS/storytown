/* LOCK (live GPU test 2026-11-15, ~/StoryTown/handoffs/gpu-smoke-2026-11-15.md; AD brain = Claude Haiku 4.5).
   Each block copies the real path of one hole:
   R2d  LOST JOBS — Clean Plate, Day to Night, Sound Effects started on the SAME clip: only the last stayed listed.
   R2a  HONESTY — one runGpuTool ran, the reply said eight more were "queued after Clean Plate", the check passed it.
   R2e/f TOOL WORDS — "Instant Shave" ran Sound Effects; Restore / Colorize / Relight: every plain name → its id.
   R2b  UPSCALE / REFINE — the AD said "Upscale 2x doesn't exist": the GPU upscale / refine recipes are runGpuTool rows.
   T1/R2c ENGINE NAMES — the "Single-Stage" engine ran a two-stage graph; the real LTX drafts are engines.
   R1d  SIZE — the AD said 1280×512, the file was 2560×1088: the Started line says the size the run makes.
   R1/R1b ENGINE WORDS — "our cloud GPU" never picks LTX's paid service; no engine / tool ids to the director; no raw JSON call.
   P2   PROGRESS — "0 of 76 nodes done" after 4 min: executed + cached nodes count. */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { registerGpuToolRunner, registerClipKeyReader } from '@/components/vpb/ltx/muybridge-handle';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useJobStatus, startJob, reportJob } from '@/stores/job-status-store';
import { gpuToolJobStart, gpuId } from '@/lib/job-status/segment-jobs';
import { checkReply, claimedStarted, sendBackNote, giveUpMessage, type ADReceipt } from '@/lib/assistant-director/ad-honesty';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
function deferred<T>() { let resolve!: (v: T) => void; const p = new Promise<T>((r) => { resolve = r; }); return { p, resolve }; }

beforeEach(() => { useJobStatus.setState({ jobs: {} }); });

describe('R2d — every started GPU job stays in line, keyed by job id, never by clip', () => {
    it('Clean Plate, then Day to Night, then Sound Effects on the SAME clip → three jobs on the list, each with its own id', async () => {
        registerClipKeyReader((id) => (id === 'c1' ? { kind: 'video', mediaKey: 'k1', width: 1280, height: 704, seconds: 4 } : null));
        const names: Record<string, string> = { 'clean-plate': 'Clean Plate', 'day-to-night': 'Day to Night', foley: 'Sound Effects' };
        const hold = deferred<unknown>();
        const seen: string[] = [];
        // The real runner's first step: its job row (gpuToolJobStart) under the id the door handed it, then minutes of GPU.
        registerGpuToolRunner(async (tool, clipId, o) => { seen.push(o!.jobId!); gpuToolJobStart(o!.jobId!, clipId, names[tool], undefined, tool); return (await hold.p) as never; });
        try {
            const says: string[] = [];
            for (const tool of ['clean-plate', 'day-to-night', 'foley']) says.push((await getADTool('runGpuTool')!.run({ tool, clipId: 'c1' })).say ?? '');
            expect(says.every((s) => s.startsWith('Started —'))).toBe(true);
            expect(new Set(seen).size).toBe(3);
            const jobs = Object.values(useJobStatus.getState().jobs);
            expect(jobs.map((j) => j.what).sort()).toEqual(['Clean Plate on a clip', 'Day to Night on a clip', 'Sound Effects on a clip']);
            expect(jobs.every((j) => j.phase === 'waiting')).toBe(true);
        } finally { registerClipKeyReader(null); registerGpuToolRunner(null); }
    });
    it('startJob on a target only replaces its old RED failure — a live job on the same clip is kept', () => {
        const t = { kind: 'clip' as const, id: 'c1', page: 'muybridge' as const };
        startJob({ id: 'gpu:c1:a', kind: 'gpu-tool', engine: 'your GPU', what: 'Clean Plate', target: t, phase: 'waiting' });
        startJob({ id: 'gpu:c1:b', kind: 'gpu-tool', engine: 'your GPU', what: 'Day to Night', target: t, phase: 'waiting' });
        expect(Object.keys(useJobStatus.getState().jobs).sort()).toEqual(['gpu:c1:a', 'gpu:c1:b']);
        reportJob('gpu:c1:a', { phase: 'failed', error: 'x' });
        startJob({ id: 'gpu:c1:c', kind: 'gpu-tool', engine: 'your GPU', what: 'Water', target: t, phase: 'waiting' });
        expect(Object.keys(useJobStatus.getState().jobs).sort()).toEqual(['gpu:c1:b', 'gpu:c1:c']);
    });
    it('gpuId is per RUN (two calls on one clip never share an id); the runner never builds `gpu:${clip.id}` itself', () => {
        expect(gpuId('c1')).not.toBe(gpuId('c1'));
        expect(gpuId('c1')).toMatch(/^gpu:c1:/);
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).not.toMatch(/jobId: `gpu:\$\{clip\.id\}`/);
        expect(runner).toMatch(/const jobId = opts\.jobId \?\? gpuId\(clipId\)/);
    });
});

describe('R2a — a reply that claims more started / queued jobs than tool calls returned Started is held', () => {
    const started: ADReceipt = { tool: 'runGpuTool', ok: true, message: "Started — Clean Plate on Shot A is in line on your GPU. I'll tell you when it lands. It is NOT made yet." };
    const LIVE_LIST = 'Clean Plate is in line on your GPU. Queued after Clean Plate:\n- Day to Night\n- Water\n- Relight\n- Restore\n- Colorize\n- Deblur\n- SDR to HDR\n- Sound Effects';
    it('the live list form: 1 Started receipt, 8 more claimed → caught, names the 8, sends the AD back to start each', () => {
        const v = checkReply(LIVE_LIST, [started]);
        expect(v.ok).toBe(false);
        if (v.ok) return;
        expect(v.kind).toBe('no-work-claim');
        expect(v.unstarted).toEqual(['Day to Night', 'Water', 'Relight', 'Restore', 'Colorize', 'Deblur', 'SDR to HDR', 'Sound Effects']);
        expect(v.reason).toMatch(/says 9 jobs started or are in line, but only 1 tool call returned Started/);
        expect(sendBackNote(v)).toMatch(/Start each one now with its own tool call — ONE ad-action per step/);
        expect(giveUpMessage(v)).toMatch(/^Heads-up from the app: Day to Night, Water, .* were NOT started/);
    });
    it('the sentence form too ("Day to Night, Water and Relight are queued after it")', () => {
        const v = checkReply('Clean Plate started on your GPU. Day to Night, Water and Relight are queued after it.', [started]);
        expect(!v.ok && v.unstarted).toEqual(['Day to Night', 'Water', 'Relight']);
    });
    it('"Instant Shave is in line" over a Sound Effects receipt is caught (R2e: the wrong tool ran)', () => {
        const foley: ADReceipt = { tool: 'runGpuTool', ok: true, message: 'Started — Sound Effects on Shot A is in line on your GPU.' };
        const v = checkReply('Instant Shave is in line on your GPU.', [foley]);
        expect(!v.ok && v.unstarted).toEqual(['Instant Shave']);
    });
    it('passes when every claimed job has its own result, when a job is on the job list, and for "not started" lines', () => {
        const two: ADReceipt[] = [started, { tool: 'runGpuTool', ok: true, message: 'Started — Day to Night on Shot A is in line on your GPU.' }];
        expect(checkReply('Clean Plate and Day to Night are in line on your GPU.', two).ok).toBe(true);
        expect(checkReply('Water is in line on your GPU.', [], undefined, { gpuRented: true, unreadReds: [], jobs: ['Water on Shot B'] }).ok).toBe(true);
        expect(checkReply('Clean Plate is in line. Relight did not start — it needs an outdoor shot.', [started]).ok).toBe(true);
        expect(checkReply('Clean Plate is in line. Want me to start Relight next?', [started]).ok).toBe(true);
        expect(claimedStarted('Ready tools: Clean Plate, Water, Relight.')).toEqual([]);
    });
});

describe('P2 — the node count moves: executed + cached nodes from the websocket', () => {
    it('progress_state (sent for a prompt with no client id — the server-sent shots) counts every finished node', async () => {
        const { _onSocket } = await import('@/lib/job-status/comfy-watch');
        const URL_ = 'https://pod-1.proxy.runpod.net';
        startJob({ id: 'shot:a', kind: 'video', engine: 'LTX on your GPU', what: 'Shot A', target: { kind: 'shot', id: 'a', page: 'muybridge' }, phase: 'making' });
        reportJob('shot:a', { promptId: 'p1', comfyUrl: URL_ });
        const nodes = Object.fromEntries(Array.from({ length: 76 }, (_, i) => [String(i + 1), { state: i < 40 ? 'finished' : i === 40 ? 'running' : 'pending' }]));
        _onSocket(URL_, JSON.stringify({ type: 'progress_state', data: { prompt_id: 'p1', nodes } }));
        expect(useJobStatus.getState().jobs['shot:a'].nodesDone).toBe(40);
    });
    it('the browser submits with the watch socket\'s client id, so ComfyUI sends it executing / executed / cached', () => {
        expect(read('src/lib/ai/comfyui-run.ts')).toMatch(/client_id: submitClientId/);
        expect(read('src/lib/ai/comfyui-client.ts')).toMatch(/setComfyClientId\(watch\.WATCH_CLIENT_ID\)/);
        expect(read('src/lib/job-status/comfy-watch.ts')).toMatch(/\/ws\?clientId=\$\{WATCH_CLIENT_ID\}/);
    });
});

describe('R2e / R2f — every plain tool name the director says reaches the right GPU tool id', () => {
    const PLAIN: Array<[string, string]> = [
        ['Restore', 'restore'], ['Colorize', 'colorize'], ['Relight', 'relight'], ['Instant Shave', 'instant-shave'],
        ['Sound effects', 'foley'], ['Sound Effects', 'foley'], ['Clean Plate', 'clean-plate'], ['Day to Night', 'day-to-night'],
        ['Water', 'water'], ['Deblur', 'deblur'], ['SDR to HDR', 'hdr'], ['Alpha Matte', 'alpha-gen'], ['New Lines', 'dub-it'],
        ['Reimagine', 'gpu-reimagine'], ['Union Control', 'union-control'], ['4K / 8K', 'tiled-4k'], ['Reframe', 'reframe'],
        ['Upscale 2x', 'gpu-upscale-x2'], ['Upscale 4x', 'gpu-upscale-x4'], ['Refine Details', 'gpu-refine'], ['Cross-Eyed', 'cross-eyed'],
        ['Finish in high quality', 'finish-hq'],
    ];
    it.each(PLAIN)('"%s" → %s (the executor\'s repair, before anything runs)', async (said, id) => {
        const { repairArgs } = await import('@/lib/assistant-director/ad-executor');
        const r = await repairArgs(getADTool('runGpuTool')!, { tool: said, clipId: 'c1' });
        expect('args' in r && r.args.tool).toBe(id);
    });
    it('a refusal / result line says the plain name, never the id', async () => {
        const r = await getADTool('runGpuTool')!.run({ tool: 'instant-shave', clipId: 'c1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/^Instant Shave isn't available yet: /);
        expect(r.message).not.toMatch(/instant-shave/);
    });
});

describe('R2b — Upscale / Refine are runGpuTool rows (one action, two doors: the clip menu + the AD)', () => {
    it('the recipes the canvas cards name are in the ONE GPU table; Upscale 2x runs, the others say why not', async () => {
        const { LTX_GPU_TOOLS, gpuToolMakes } = await import('@/lib/ltx-gpu-tools');
        expect(LTX_GPU_TOOLS['gpu-upscale-x2']?.recipe).toBe('ltx-upscale-x2');
        expect(LTX_GPU_TOOLS['gpu-upscale-x4']?.recipe).toBe('ltx-upscale-x4');
        expect(LTX_GPU_TOOLS['gpu-refine']?.recipe).toBe('ltx-refine-details');
        expect(LTX_GPU_TOOLS['gpu-upscale-x2']?.ready).toBe(true);
        expect(gpuToolMakes(LTX_GPU_TOOLS['gpu-upscale-x2']!, { width: 384, height: 192 })).toMatchObject({ width: 768, height: 384 }); // its smoke
        expect(gpuToolMakes(LTX_GPU_TOOLS['gpu-upscale-x4']!, { width: 960, height: 540 })).toMatchObject({ height: 2176 }) // 4 × 540 = 2160 → the recipe's /32 step;
        const list = await getADTool('listGpuTools')!.run({});
        expect(list.message).toMatch(/gpu-upscale-x2 — Upscale 2x \(your GPU\): ready/);
        expect(list.message).toMatch(/gpu-refine — Refine Details \(your GPU\): NOT available — /);
        expect(getADTool('runGpuTool')!.params[0].options).toEqual(expect.arrayContaining(['gpu-upscale-x2', 'gpu-upscale-x4', 'gpu-refine']));
    });
});

describe('R1d — the Started line says the size the run really makes (the send the read-back checks)', () => {
    it('makeSegment → "Started — … It makes 2560×1088 · 5.0 s."', async () => {
        const { useSegments } = await import('@/stores/segment-store');
        const { registerSegmentMaker, registerMuybridgeReader, registerSegmentAdder } = await import('@/components/vpb/ltx/muybridge-handle');
        registerSegmentAdder(() => ({ ok: false, error: 'not used' }) as never);
        const { shotJobStart, shotJobReport } = await import('@/lib/job-status/segment-jobs');
        registerMuybridgeReader(() => ({ shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [], clips: [], segments: [], pictures: [],
            drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0 }) as never);
        useSegments.setState({ segments: [] } as never);
        useSegments.getState().add({ id: 'seg-a', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', prompt: 'a lighthouse', source: {}, status: 'idle' } as never);
        const hold = deferred<unknown>();
        registerSegmentMaker(async (id) => { shotJobStart(id, { engine: 'LTX-2.5 22B Distilled · Two-Stage · your GPU' }); shotJobReport(id, { makes: '2560×1088 · 5.0 s' }); return (await hold.p) as never; });
        try {
            const r = await getADTool('makeSegment')!.run({ segmentId: 'seg-a' });
            expect(r.say, r.message).toMatch(/^Started — .* It makes 2560×1088 · 5\.0 s\. I'll tell you when it lands\.$/);
        } finally { registerSegmentMaker(null as never); }
        // …and the runner fills `makes` from the video cell's send (the same numbers the take's read-back checks).
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/const makesPx = cell\.send\.width && cell\.send\.height \? `\$\{cell\.send\.width\}×\$\{cell\.send\.height\}` : cell\.sizeText;/);
    });
});

describe('R1b — no engine / tool id and no raw JSON call reaches the director; a loose JSON call is still RUN', () => {
    it('shown lines: engine ids → plain names, GPU tool ids → names, a raw tool call → gone', async () => {
        const { plainEngineWords } = await import('@/lib/assistant-director/ad-plain-names');
        expect(plainEngineWords('I picked comfyui|ltx-2.5-text-image-to-video-v2 for it.')).toBe('I picked LTX-2.5 22B Distilled · Two-Stage Template · your GPU for it.');
        expect(plainEngineWords('Tools: tiled-4k, gpu-reimagine, `restore`.')).toBe('Tools: 4K / 8K, Reimagine, Restore.');
        expect(plainEngineWords('Running it.\n{"tool": "runGpuTool", "args": {"tool": "clean-plate", "clipId": "c1"}}')).toBe('Running it.');
        expect(plainEngineWords('Restore the water in the shot.')).toBe('Restore the water in the shot.'); // plain words stay
        expect(plainEngineWords('ltx-direct|ltx-2-5-fast')).not.toMatch(/ltx-direct\|/);
    });
    it('a ```json block or a bare {"tool": …} line naming a real tool is read as the action, not shown', async () => {
        const { readADAction } = await import('@/lib/assistant-director/ad-protocol');
        const a = readADAction('Starting Clean Plate.\n```json\n{ "tool": "runGpuTool", "args": { "tool": "clean-plate", "clipId": "c1" } }\n```');
        expect(a.kind === 'action' && [a.call.tool, a.call.args.tool, a.cleanText]).toEqual(['runGpuTool', 'clean-plate', 'Starting Clean Plate.']);
        const b = readADAction('Starting.\n{"tool": "listGpuTools", "args": {}}');
        expect(b.kind === 'action' && b.call.tool).toBe('listGpuTools');
        expect(readADAction('Here is an example: {"tool": "noSuchTool", "args": {}}').kind).toBe('prose');
    });
});

describe('item 10 — an AD tool\'s take that landed while the AD window was closed is in the drawer when it reopens', () => {
    it('the stay counts from the landing, not from when the card shows', async () => {
        const { stayLeft } = await import('@/components/assistant-director/ADTakesDrawer');
        const { STAY_MS } = await import('@/stores/ad-drawer-store');
        const now = 1_000_000;
        expect(stayLeft(undefined, now)).toBe(STAY_MS);            // no landing time = the full stay (as before)
        expect(stayLeft(now - 1000, now)).toBe(STAY_MS - 1000);    // shown 1 s after it landed
        expect(stayLeft(now - 4 * 60_000, now)).toBe(0);           // landed minutes ago, window closed → straight to the drawer
        expect(read('src/components/assistant-director/MakeBox.tsx')).toMatch(/<ToDrawer chatId=\{r\.id\} [^>]*since=\{r\.madeAt\}>/);
        }, 30_000); // cold import of the AD drawer can pass 5 s on a busy box (timed out 1 in 3 runs, never an assertion)
    it('an AD tool\'s take (makeSegment → showTakeInChat → takeResult) carries when it landed', async () => {
        const { takeResult } = await import('@/lib/make-box/make-run');
        const r = await takeResult({ ok: true, clipId: 'c1', segmentId: 's1', take: 1, engine: 'LTX 2.5 Draft · your GPU', seconds: 5 } as never, '',
            { clipKey: () => 'vid:1', probe: async () => ({ opens: true, width: 960, height: 544, durationS: 5 }), hasSound: async () => true } as never);
        expect(typeof r.madeAt).toBe('number');
        expect(Date.now() - r.madeAt!).toBeLessThan(5000);
    });
});
