/* DFR ENGINE LOCK (owner 2026-11-12: "LTX 2.5 · Fidelity (DFR) · your GPU" is an ENGINE on the shot card).
   Pins: the request the card builds passes the pod's own rules (dfr_api.check, copied in dfr-engine dfrCheck);
   1920×1080 → 1920×1088 said before the click; the frames math; the row is grayed by a REAL gate answer (old pod 404 /
   profile 503 / busy 409), never "an address was typed"; never best available; a failed / refused / wrong-file answer
   is never a green take; the Generate button and the AD's generateVideo run the same function; the AD always asks. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    dfrCheck, dfrSize, dfrFrames, dfrSeconds, dfrOutFrames, dfrDoorBlocked, runDfr, mp4Facts, dfrResultProblems,
    DfrError, DFR_PICK, DFR_OLD_POD, DFR_NO_PIPELINES, type DfrBody,
} from '@/lib/dfr-engine';
import { videoCell, videoCellLine, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { costlyGate } from '@/lib/assistant-director/ad-executor';
import { DFR_NOT_READY, type TruthContext } from '@/lib/studio-bridge/cell-truth';
import { statusWord } from '@/lib/assistant-director/ad-model-catalog';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const bytes = (p: string) => new Uint8Array(readFileSync(join(process.cwd(), p)));
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const ctx = (dfrBlocked?: string | null, gpuReachable = true): TruthContext =>
    ({ keyBag: new Set(['comfyUrl']), gpuReachable, today: '2026-11-12', ...(dfrBlocked !== undefined ? { dfrBlocked } : {}) });
const ok = (a: Awaited<ReturnType<typeof videoCell>>): VideoCell => { if ('error' in a) throw new Error(a.error); return a; };
const bodyOf = (c: VideoCell): DfrBody => ({ prompt: 'a red ball bounces', width: c.send.width!, height: c.send.height!,
    frames: c.send.dfr!.frames, temporal: c.send.dfr!.temporal, spatial: c.send.dfr!.spatial, fps: 24, seed: 7 });

afterEach(() => vi.unstubAllGlobals());

describe("the pod's rules (dfr_api.check), copied", () => {
    const base = { prompt: 'x', width: 1920, height: 1088, frames: 121 };
    it('accepts what the pod accepts and refuses what it refuses, with its words', () => {
        expect(dfrCheck(base)).toBeNull();
        expect(dfrCheck({ ...base, width: 3840, height: 2176, spatial: 2, temporal: 2, seed: 0, fps: 24, image: { name: 'first-frame.png', url: 'https://x' } })).toBeNull();
        expect(dfrCheck({ ...base, height: 1080 })).toMatch(/^width\/height: multiples of 64/);
        expect(dfrCheck({ ...base, width: 3840, height: 2160 })).toMatch(/4K is 3840×2176, not 2160/);
        expect(dfrCheck({ ...base, spatial: 2 })).toMatch(/^width\/height: multiples of 128/); // 1088 is not /128
        expect(dfrCheck({ ...base, frames: 120 })).toMatch(/^frames: 8n\+1/);
        expect(dfrCheck({ ...base, frames: 265 })).toMatch(/^frames/);
        expect(dfrCheck({ ...base, temporal: 3 })).toMatch(/^temporal/);
        expect(dfrCheck({ ...base, spatial: true })).toMatch(/^spatial/);
        expect(dfrCheck({ ...base, extra: 1 })).toMatch(/^body is/);
        expect(dfrCheck({ ...base, prompt: '' })).toMatch(/^prompt/);
        expect(dfrCheck({ ...base, prompt: 'x'.repeat(4001) })).toMatch(/^prompt/);
        expect(dfrCheck({ ...base, seed: -1 })).toMatch(/^seed/);
        expect(dfrCheck({ ...base, fps: 96 })).toMatch(/^fps/); // playback fps comes from temporal, the wire fps stays 8–60
        expect(dfrCheck({ ...base, image: { name: 'a.webp', url: 'https://x' } })).toMatch(/^image/);
        expect(dfrCheck({ ...base, image: { name: '../a.png', url: 'https://x' } })).toMatch(/^image/);
    });
    it('the copy stays line-for-line with the pod: every message the pod can say is in dfrCheck', () => {
        const src = read('src/lib/dfr-engine.ts');
        for (const m of ['body is {prompt, width, height, frames, temporal?, spatial?, seed?, fps?, image?}', 'prompt: 1–4000 characters',
            'spatial: 1 or 2', 'temporal: 0, 1 or 2 (each doubles the playback frame rate)', '256–3840, at most 3840×2176 (4K is 3840×2176, not 2160)',
            'frames: 8n+1 between 9 and 257 (121 ≈ 5 s at 24 fps)', 'seed: integer 0–2147483647', 'fps: 8–60 (temporal rounds double it on playback)',
            'image: {name (plain .png/.jpg), url}']) expect(src).toContain(m);
    });
});

describe('size + frames — snapped to the grid and SAID before the click', () => {
    it('1920×1080 → 1920×1088, 3840×2160 → 3840×2176, 1280×720 → 1280×704', () => {
        expect(dfrSize(1920, 1080)).toEqual({ width: 1920, height: 1088 });
        expect(dfrSize(3840, 2160)).toEqual({ width: 3840, height: 2176 });
        expect(dfrSize(3840, 2160, 2)).toEqual({ width: 3840, height: 2176 });
        expect(dfrSize(1280, 720)).toEqual({ width: 1280, height: 704 });
        expect(dfrSize(1920, 1080, 2)).toEqual({ width: 1920, height: 1024 });
        expect(dfrSize(7680, 4320)).toEqual({ width: 3840, height: 2176 }); // 8K asked → scaled (shape kept) into the pod's cap
        expect(dfrSize(4000, 4000)).toEqual({ width: 2880, height: 2880 }); // square: the area cap, not a side
    });
    it('every size the card can make passes the pod (every shape × size × path)', () => {
        for (const spatial of [1, 2] as const) for (const [w, h] of [[1280, 720], [1920, 1080], [3840, 2160], [720, 1280], [1080, 1920], [1080, 1080], [2160, 3840], [300, 200], [9000, 9000]]) {
            const s = dfrSize(w, h, spatial);
            expect(dfrCheck({ prompt: 'x', ...s, frames: 121, spatial }), `${w}×${h} spatial ${spatial} → ${s.width}×${s.height}`).toBeNull();
        }
    });
    it('frames: 8n+1 at 24 fps (5 s → 121), temporal rounds double the frames, same seconds', () => {
        expect(dfrFrames(5)).toBe(121);
        expect(dfrSeconds(121)).toBe(5);
        expect(dfrFrames(0)).toBe(9);
        expect(dfrFrames(60)).toBe(257);
        for (let s = 0; s <= 12; s += 0.25) expect((dfrFrames(s) - 1) % 8).toBe(0);
        expect(dfrOutFrames(121, 0)).toBe(121);
        expect(dfrOutFrames(121, 1)).toBe(241);
        expect(dfrOutFrames(121, 2)).toBe(481);
    });
    it('the decider (videoCell) sends exactly the pod-valid body, and the card line says 1920×1088 before the click', async () => {
        const c = ok(await videoCell({ job: 'text-to-video', want: DFR_PICK, seconds: 5, resolution: '1920×1080', aspect: '16:9', fps: 48 }, { ctx: ctx(null), filmResolution: '1080p' }));
        expect(c.pick).toBe(DFR_PICK);
        expect(c.local).toBe(true);
        expect(c.sizeText).toBe('1920×1088');
        expect(c.notes.join(' ')).toContain('1920×1088, not 1920×1080');
        expect(c.send).toMatchObject({ seconds: 5, width: 1920, height: 1088, fps: 48, dfr: { frames: 121, temporal: 1, spatial: 1 } });
        expect(videoCellLine(c)).toContain('1920×1088');
        expect(dfrCheck(bodyOf(c))).toBeNull();
        const k4 = ok(await videoCell({ job: 'image-to-video', want: 'LTX 2.5 · Fidelity (DFR)', seconds: 5, resolution: '4k', aspect: '16:9', fps: 96, spatial: 2 }, { ctx: ctx(null), filmResolution: '1080p' }));
        expect(k4.send).toMatchObject({ width: 3840, height: 2176, fps: 96, dfr: { temporal: 2, spatial: 2 } });
        expect(dfrCheck(bodyOf(k4))).toBeNull();
        const odd = ok(await videoCell({ job: 'text-to-video', want: DFR_PICK, seconds: 5, resolution: '720p', fps: 30 }, { ctx: ctx(null) }));
        expect(odd.send.fps).toBe(24);
        expect(odd.notes.join(' ')).toContain('24, 48 or 96 fps — it will be made at 24 fps, not 30');
    });
});

describe('grayed WITH the real reason — a real gate answer, never "an address was typed"', () => {
    it('the probe POSTs an empty body (starts nothing) and reads the gate: 400 ready · 404 old pod · 503 profile · 409 busy', async () => {
        const seen: Array<{ url: string; body: unknown; auth?: string }> = [];
        let answer = json({ error: 'body is {...}' }, 400);
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            seen.push({ url, body: init?.body, auth: (init?.headers as Record<string, string>)?.Authorization });
            return answer;
        }));
        expect(await dfrDoorBlocked('https://pod-8888.proxy.runpod.net/', 'tok')).toBeNull();
        expect(seen[0]).toEqual({ url: 'https://pod-8888.proxy.runpod.net/gate/dfr', body: '{}', auth: 'Bearer tok' });
        answer = json({ error: 'no such gate call' }, 404); // MEASURED 2026-11-12 on the live pre-DFR pod (GET /gate/dfr/x)
        expect(await dfrDoorBlocked('https://p', 'tok')).toBe(DFR_OLD_POD);
        answer = json({ error: 'this pod has no LTX-2 pipelines (rent it with profile both or train)' }, 503);
        expect(await dfrDoorBlocked('https://p', 'tok')).toBe(DFR_NO_PIPELINES);
        answer = json({ error: 'a training run is using the GPU (20261112-1)' }, 409);
        expect(await dfrDoorBlocked('https://p', 'tok')).toBe('your GPU is busy: a training run is using the GPU (20261112-1)');
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
        expect(await dfrDoorBlocked('https://p', 'tok')).toMatch(/did not answer/);
    });
    it('the decider refuses with the gate\'s words: old pod, profile, busy, not asked, GPU not connected', async () => {
        const ask = { job: 'text-to-video', want: DFR_PICK, seconds: 5 };
        const err = async (c: TruthContext) => { const a = await videoCell(ask, { ctx: c, filmResolution: '720p' }); return 'error' in a ? a.error : 'RAN'; };
        expect(await err(ctx(DFR_OLD_POD))).toContain('set up before Fidelity (DFR) existed — rent a new one with profile both');
        expect(await err(ctx(DFR_NO_PIPELINES))).toContain('profile render');
        expect(await err(ctx('your GPU is busy: a DFR render is already running (j1)'))).toContain('busy: a DFR render is already running');
        expect(await err(ctx(undefined))).toContain('has not asked'); // never asked = never green
        expect(await err(ctx(null, false))).toContain('not answering');
    });
    it('the AD shelf says "door not ready" for a blocked DFR door — never "GPU not connected" while the GPU answers', () => {
        expect(statusWord({ status: 'needs-gpu', state: DFR_NOT_READY })).toBe(DFR_NOT_READY);
        expect(statusWord({ status: 'needs-gpu', state: 'GPU not connected' })).toBe('GPU not connected');
    });
    it('never "best available" — slow by design, it runs only when named', async () => {
        const a = await videoCell({ job: 'text-to-video', seconds: 5 }, { ctx: ctx(null), filmResolution: '720p' });
        if (!('error' in a)) expect(a.pick).not.toBe(DFR_PICK);
    });
    it('the browser context asks the door through the gate only when the GPU answers', () => {
        const src = read('src/lib/studio-bridge/browser-truth.ts');
        expect(src).toMatch(/gpuReachable \? parseComfyKey/);
        expect(src).toContain('dfrDoorNow(at.baseUrl, at.token)');
    });
});

/** A fake gate: the pod's real routes + shapes (dfr_api.py), plus ComfyUI's /upload/image behind it. */
function fakeGate(o: { start?: Response; phases?: Array<Record<string, unknown> | number>; file?: Uint8Array } = {}) {
    const calls: Array<{ method: string; url: string; body?: unknown; auth?: string }> = [];
    const phases = [...(o.phases ?? [{ phase: 'rendering', elapsed_s: 15 }, { phase: 'done', elapsed_s: 30 }])];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
        calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body, auth });
        if (auth !== 'Bearer tok') return json({ error: 'unauthorized' }, 401);
        if (url.endsWith('/upload/image')) return json({ name: 'storytown_dfr_first_frame_1.png', subfolder: '', type: 'input' });
        if (url.endsWith('/gate/dfr') && method === 'POST') return o.start ?? json({ jobId: 'job-1' }, 201);
        if (url.endsWith('/gate/dfr/job-1/file')) return new Response(o.file ?? bytes('src/__tests__/fixtures/dfr/dfr-512x256-17f-48fps.mp4'));
        if (url.endsWith('/gate/dfr/job-1')) { const p = phases.shift() ?? { phase: 'done', elapsed_s: 99 }; return typeof p === 'number' ? json({ error: 'x' }, p) : json(p); }
        return json({ error: 'no such gate call' }, 404);
    }));
    return calls;
}
const run = (body: Partial<DfrBody> = {}, picture?: Blob, onStatus?: (l: string) => void) => runDfr({
    url: 'https://pod-8888.proxy.runpod.net', token: 'tok', body: { prompt: 'a red ball', width: 512, height: 256, frames: 9, temporal: 1, fps: 24, seed: 3, ...body },
    picture, onStatus, sleep: async () => {}, pollMs: 15_000,
});

describe('the run — start, poll every 15 s, download through the gate; loud on every failure', () => {
    it('sends the picture as an https gate /view link the pod can fetch with the token, and a pod-valid body', async () => {
        const calls = fakeGate();
        const lines: string[] = [];
        const out = await run({}, new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), (l) => lines.push(l));
        expect(calls.map((c) => `${c.method} ${c.url.replace('https://pod-8888.proxy.runpod.net', '')}`)).toEqual([
            'POST /upload/image', 'POST /gate/dfr', 'GET /gate/dfr/job-1', 'GET /gate/dfr/job-1', 'GET /gate/dfr/job-1/file']);
        expect(calls.every((c) => c.auth === 'Bearer tok')).toBe(true);
        const sent = calls[1].body as DfrBody;
        expect(dfrCheck(sent)).toBeNull();
        expect(sent.image).toEqual({ name: 'first-frame.png',
            url: 'https://pod-8888.proxy.runpod.net/view?filename=storytown_dfr_first_frame_1.png&type=input&access_token=tok' });
        expect(lines).toEqual(['rendering · 15s on the GPU', 'done · 30s on the GPU']);
        expect(out).toMatchObject({ jobId: 'job-1', elapsedS: 30 });
        expect(out.blob.size).toBeGreaterThan(1000);
    });
    it('no picture on the shot → no image field (never an invented one)', async () => {
        const calls = fakeGate();
        await run();
        expect((calls[0].body as DfrBody).image).toBeUndefined();
        expect(calls.some((c) => c.url.endsWith('/upload/image'))).toBe(false);
    });
    it('refusals are typed and say "nothing was started": 400 bad-params · 409 busy · 503 profile · 404 old pod', async () => {
        const kind = async (start: Response) => { fakeGate({ start }); try { await run(); return 'RAN'; } catch (e) { return `${(e as DfrError).kind}: ${(e as Error).message}`; } };
        expect(await kind(json({ error: 'frames: 8n+1 between 9 and 257 (121 ≈ 5 s at 24 fps)' }, 400))).toMatch(/^bad-params: your GPU refused these settings: frames.*nothing was started/);
        expect(await kind(json({ error: 'a training run is using the GPU (t1)' }, 409))).toMatch(/^tool-unavailable: your GPU is busy: a training run/);
        expect(await kind(json({ error: 'x' }, 503))).toMatch(/^tool-unavailable: .*profile render/);
        expect(await kind(json({ error: 'no such gate call' }, 404))).toMatch(/^tool-unavailable: .*set up before Fidelity/);
    });
    it('a body that breaks the pod rules is never sent', async () => {
        const calls = fakeGate();
        await expect(run({ height: 270 })).rejects.toMatchObject({ kind: 'bad-params' });
        expect(calls).toHaveLength(0);
    });
    it('failed / stopped on the GPU → loud, with the pod\'s reason and log tail — never a file', async () => {
        fakeGate({ phases: [{ phase: 'failed', elapsed_s: 40, error: 'DFR ended with code 1 and no video', log: 'CUDA out of memory' }] });
        await expect(run()).rejects.toThrow(/job-1 failed: DFR ended with code 1 and no video \(GPU log: CUDA out of memory\)/);
        fakeGate({ phases: [{ phase: 'stopped', elapsed_s: 4 }] });
        await expect(run()).rejects.toMatchObject({ kind: 'tool-failed' });
    });
    it('a GPU that can\'t be read is said on every poll, and after a minute it is a loud network failure naming the job', async () => {
        fakeGate({ phases: [502, 502, 502, 502] });
        const lines: string[] = [];
        await expect(run({}, undefined, (l) => lines.push(l))).rejects.toThrow(/could not be read for 60 s — Fidelity job job-1 may still be running/);
        expect(lines[0]).toBe("can't read your GPU (HTTP 502) — trying again");
    });
});

describe('result check on the SAVED file (HONESTY step 3) — a real MP4 (ffmpeg fixture, ffprobe-agreed)', () => {
    const file = bytes('src/__tests__/fixtures/dfr/dfr-512x256-17f-48fps.mp4');
    it('reads W×H, frames, fps and sound from the bytes', () => {
        expect(mp4Facts(file)).toEqual({ width: 512, height: 256, frames: 17, fps: 48, sound: true, codec: 'avc1', seconds: 17 / 48 });
        expect(mp4Facts(bytes('src/__tests__/fixtures/ltx-readback/nosound.mp4'))).toMatchObject({ width: 16, height: 16, frames: 5, sound: false });
    });
    it('passes only when W×H = asked, frames = (frames−1)×2^temporal+1 (±1), fps = 24×2^temporal, sound present', () => {
        expect(dfrResultProblems(file, { width: 512, height: 256, frames: 9, temporal: 1 })).toEqual([]);
        expect(dfrResultProblems(file, { width: 512, height: 320, frames: 9, temporal: 1 })).toEqual(['it is 512×256, asked 512×320']);
        expect(dfrResultProblems(file, { width: 512, height: 256, frames: 9, temporal: 0 })).toEqual(['it has 17 frames, asked 9', 'it plays at 48 fps, asked 24']);
        expect(dfrResultProblems(bytes('src/__tests__/fixtures/ltx-readback/nosound.mp4'), { width: 16, height: 16, frames: 5, temporal: 0 }).join()).toContain('no sound track');
        expect(dfrResultProblems(new Uint8Array([1, 2, 3]), { width: 1, height: 1, frames: 9, temporal: 0 })).toEqual(['the saved file does not open as an MP4 video']);
        expect(dfrResultProblems(null, { width: 1, height: 1, frames: 9, temporal: 0 })).toEqual(['the saved file does not open as an MP4 video']);
    });
});

describe('one function, two doors · never a green take on a failure · the AD always asks', () => {
    const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
    const shot = runner.slice(runner.indexOf('async function runDfrShot'), runner.indexOf('/** Lost-clip fix (t_f88a92d1) in-flight guard'));
    it('runDfrShot is reached only through `run` — the card\'s Make it AND the AD (registerSegmentMaker → run)', () => {
        expect(runner.match(/runDfrShot\(/g)).toHaveLength(2); // its definition + the one call inside `run`
        expect(runner).toMatch(/isDfrModel\(cell\.modelId\)\s*\?\s*await runDfrShot\(/);
        expect(runner).toMatch(/registerSegmentMaker\(\(id, pin\) => \{[\s\S]{0,200}return run\(id,/);
    });
    it('saved durably (keepResult = putMediaToBin + MediaKey), the SAVED bytes read back before success, Usage = your GPU time', () => {
        expect(shot).toContain('await keepResult(out.blob');
        expect(shot).not.toMatch(/createObjectURL|blob:/);
        expect(shot.indexOf('dfrResultProblems(')).toBeGreaterThan(shot.indexOf('getMedia(key)'));
        expect(shot.indexOf('usage(true')).toBeGreaterThan(shot.indexOf('if (problems.length)'));
        expect(shot).toContain("model: `your GPU time · LTX 2.5 Fidelity (DFR)");
        expect(shot).toContain('measured on the GPU');
        expect(shot).toMatch(/catch \(e\) \{\s*usage\(false\);\s*throw e;/);
    });
    it('a refusal reaches the chat with its type (bad-params / tool-unavailable)', () => {
        expect(runner).toContain('...(e instanceof DfrError ? { errorKind: e.kind } : {})');
        expect(read('src/lib/assistant-director/ad-muybridge-tools.ts')).toContain("...('errorKind' in res && res.errorKind ? { errorKind: res.errorKind } : {})");
    });
    it('the AD card always asks for a DFR shot, even with approval Off ($0 is not "free" here)', () => {
        expect(read('src/lib/assistant-director/ad-budget.ts')).toContain("...(cell.send.dfr ? { mustClick: 'Fidelity (DFR) spends your GPU time");
        const gate = costlyGate({ kind: 'no-cap', estimateUsd: 0, mustClick: 'Fidelity (DFR) spends your GPU time and is slow by design' } as never, 'off', true, () => 'Make it?');
        expect(gate).toHaveProperty('ask');
    });
});
