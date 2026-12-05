/* LOCK — 2026-12-02: a runaway screen recording filled the disk (326 GB). The tab recorder ends by itself, loudly.
   No real browser, no real ffmpeg. Frames stream into ffmpeg: there is no frames folder, so "kept" = the video file. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { spawn } from 'node:child_process';
import { startTabRecorder, DEFAULT_MAX_MINUTES, type RecorderLimits, type RecordingEnd, type CdpOn, type CdpSend } from '../../scripts/ad-mcp-capture';

afterEach(() => { vi.restoreAllMocks(); });

async function film(limits: Partial<RecorderLimits> = {}, o: { exitCode?: number; stuck?: boolean; deadCdp?: boolean } = {}) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
    const file = path.join(dir, '01-a.mp4');
    const stdin = new PassThrough(); stdin.resume();
    if (o.stuck) vi.spyOn(stdin, 'write').mockImplementation((() => true) as never); // its callback never comes
    const child = Object.assign(new EventEmitter(), { stdin, stderr: new EventEmitter(), kill: vi.fn((s: string) => { gone(null, s); return true; }) });
    let over = false;
    const gone = (code: number | null, signal: string | null = null) => { if (over) return; over = true; child.emit('exit', code, signal); child.emit('close', code); };
    stdin.on('finish', () => setImmediate(() => { fs.writeFileSync(file, 'video bytes'); gone(o.exitCode ?? 0); }));
    const ls = new Map<string, (p: any) => void>();
    const on: CdpOn = (m, cb) => { ls.set(m, cb); return () => { ls.delete(m); }; };
    let live = true;
    const frame = (timestamp: number, data = 'cGlj') => ls.get('Page.screencastFrame')?.({ sessionId: 1, data, metadata: { timestamp } });
    const send: CdpSend = (m) => {
        if (!live && o.deadCdp) return new Promise(() => {}); // a dead tab answers nothing
        if (m === 'Page.startScreencast') setImmediate(() => { frame(1); frame(1.1); });
        return Promise.resolve({});
    };
    let close = () => {};
    const ends: RecordingEnd[] = [];
    let told: (e: RecordingEnd) => void;
    const ended = new Promise<RecordingEnd>((r) => { told = r; });
    const rec = await startTabRecorder(send, on, file, { width: 10, height: 10 }, (() => child) as unknown as typeof spawn, 1_000, {
        checkMs: 10, cdpWaitMs: 50, saveStallMs: 100, freeBytes: async () => 100e9, outputBytes: () => 0, parentAlive: () => true,
        onClosed: (cb) => { close = cb; }, verify: () => ({ seconds: 2, frames: 60 }), onEnd: (e) => { ends.push(e); told(e); }, ...limits,
    });
    return { rec, file, child, ends, ended, frame, gone, close: () => close(), cutCdp: () => { live = false; } };
}

describe('the recorder ends by itself and says why', () => {
    it('max length (default 30 min)', async () => {
        expect(DEFAULT_MAX_MINUTES).toBe(30);
        const e = await (await film({ maxMinutes: 0.0005 })).ended;
        expect(e).toMatchObject({ ok: true, reason: 'max-length', seconds: 2, frames: 60 });
        expect(e.message).toMatch(/maximum length/);
    });
    it('no limit reached → keeps going until asked; a second stop gives the same ending', async () => {
        const f = await film();
        await new Promise((r) => setTimeout(r, 60));
        expect(f.ends).toEqual([]);
        const [a, b] = await Promise.all([f.rec.stop(), f.rec.stop()]);
        expect(a).toBe(b);
        expect(a.reason).toBe('asked');
        expect(f.ends).toHaveLength(1);
    });
    it('disk nearly full', async () => {
        let free = 100e9;
        const f = await film({ freeBytes: async () => free });
        free = 19e9;
        const e = await f.ended;
        expect(e).toMatchObject({ ok: true, reason: 'disk' });
        expect(e.message).toMatch(/19\.0 GB of disk is free/);
    });
    it('video file too big', async () => {
        let size = 0;
        const f = await film({ outputBytes: () => size });
        size = 11e9;
        expect((await f.ended).message).toMatch(/video file reached 11\.0 GB/);
    });
    it('a disk that cannot be checked is not safe', async () => {
        let fail = false;
        const f = await film({ freeBytes: async () => { if (fail) throw new Error('EIO'); return 100e9; } });
        fail = true;
        expect((await f.ended).message).toMatch(/could not be checked \(EIO\)/);
    });
    it('will not start on a nearly full disk', async () => {
        await expect(film({ freeBytes: async () => 1e9 })).rejects.toThrow(/not started: only 1\.0 GB/);
    });
    it('lost connection', async () => {
        const f = await film();
        f.close();
        expect(await f.ended).toMatchObject({ ok: true, reason: 'connection-lost' });
    });
    it('parent exit', async () => {
        let alive = true;
        const f = await film({ parentAlive: () => alive });
        alive = false;
        expect(await f.ended).toMatchObject({ ok: true, reason: 'parent-exit' });
    });
    it('ffmpeg dies while filming', async () => {
        const f = await film();
        f.child.stderr.emit('data', 'No space left on device');
        f.gone(1);
        const e = await f.ended;
        expect(e).toMatchObject({ ok: false, reason: 'ffmpeg' });
        expect(e.message).toMatch(/No space left on device/);
    });
    it('pictures piling up in memory', async () => {
        const f = await film({ maxQueueBytes: 2 }, {});
        f.frame(1.2);
        expect((await f.ended).reason).toBe('queue');
    });
    it('a tab that never answers cannot hang the stop', async () => {
        const f = await film({}, { deadCdp: true });
        f.cutCdp();
        expect(await f.rec.stop()).toMatchObject({ ok: true, reason: 'asked' });
    });
    it('a stuck ffmpeg is killed, not waited on forever', async () => {
        const f = await film({}, { stuck: true });
        const e = await f.rec.stop();
        expect(f.child.kill).toHaveBeenCalledWith('SIGKILL');
        expect(e.ok).toBe(false);
    });
});

describe('what was recorded is never thrown away', () => {
    it('ok only after ffmpeg finished AND ffprobe read it back', async () => {
        const order: string[] = [];
        const f = await film({ verify: (p) => { order.push(fs.existsSync(p) ? 'verify' : 'too early'); return { seconds: 2, frames: 60 }; } });
        expect((await f.rec.stop()).ok).toBe(true);
        expect(order).toEqual(['verify']);
    });
    it.each([
        ['ffmpeg fails to save', {}, { exitCode: 1 }, /could not save the video \(code 1\)/],
        ['ffprobe finds no frames', { verify: () => { throw new Error('ffprobe finds no frames'); } }, {}, /no frames/],
    ])('%s → file kept, loud, with path and size', async (_n, limits, o, words) => {
        const f = await film(limits as Partial<RecorderLimits>, o);
        const e = await f.rec.stop();
        expect(e.ok).toBe(false);
        expect(e.message).toMatch(words);
        expect(e.message).toContain(`${f.file} (11 bytes)`);
        expect(fs.existsSync(f.file)).toBe(true);
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining('THE VIDEO IS NOT GOOD'));
    });
    it('the recorder has no frames folder and deletes nothing', () => {
        const src = fs.readFileSync(path.join(process.cwd(), 'scripts/ad-mcp-capture.ts'), 'utf8');
        expect(src).not.toMatch(/\brm(Sync)?\(|unlink|rmdir/);
        expect(src).not.toMatch(/writeFileSync\([^)]*(jpg|png|frame)/i);
    });
});
