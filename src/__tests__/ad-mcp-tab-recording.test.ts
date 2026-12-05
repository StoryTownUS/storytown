/* LOCK — rehearsal2 G3 (2026-11-27): the connector's startRecording filmed the SCREEN, so a browser on another workspace
   recorded nothing. It films the TAB (CDP Page.startScreencast → ffmpeg, copied from Puppeteer's ScreenRecorder).
   Live check (the owner's :9400 browser, its window NOT showing): LIVE_CDP=9400 npx vitest run src/__tests__/ad-mcp-tab-recording.test.ts */
import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import WebSocket from 'ws';
import { countFrames, startTabRecorder, videoSeconds, type CdpOn, type CdpSend } from '../../scripts/ad-mcp-capture';

describe('tab recording', () => {
    it('Puppeteer\'s countFrames: the frame total follows the clock, not the capture rate', () => {
        let n = 0, prev = 10;
        for (let t = 10.01; t <= 12.0001; t += 0.01) { n += countFrames(10, prev, t, 30); prev = t; }
        expect(n).toBe(60);
    });
    it('no ffmpeg / a tab that sends no picture → a plain error, never a fake path', async () => {
        const send: CdpSend = async () => ({});
        const on: CdpOn = () => () => {};
        const roomy = { freeBytes: async () => 100e9 }; // not this machine's disk
        await expect(startTabRecorder(send, on, '/x/01-a.mp4', { width: 10, height: 10 },
            ((...a: Parameters<typeof spawn>) => spawn('no-such-ffmpeg-xyz', a[1] as string[], a[2] as never)) as typeof spawn, 300, roomy)).rejects.toThrow(/No recorder|no picture/);
        // 2026-11-28: GitHub's test machine has no ffmpeg (the connector only runs on the owner's computer, which does),
        // so the "no picture" half needs a real ffmpeg; without one the first half above already proves the plain error.
        if (spawnSync('ffmpeg', ['-version']).status === 0) {
            await expect(startTabRecorder(send, on, join(mkdtempSync(join(os.tmpdir(), 'tabrec-')), '01-a.mp4'), { width: 10, height: 10 }, spawn, 300, roomy)).rejects.toThrow(/sent no picture/);
        }
    });
    it('the connector\'s startRecording uses the tab recorder, not the screen one', () => {
        const src = readFileSync(join(process.cwd(), 'scripts/ad-mcp-live-bridge.ts'), 'utf8');
        expect(src).toMatch(/startTabRecorder\(c\.send, c\.on, file, size,/);
        expect(src).not.toMatch(/startRecorder\(|appRegion\(/);
    });

    const port = process.env.LIVE_CDP;
    it.skipIf(!port)('LIVE: records ≥ 2 s from the :9400 tab while its window is not visible', async () => {
        const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json() as Array<{ type: string; url: string; webSocketDebuggerUrl: string }>;
        const tab = tabs.find((t) => t.type === 'page' && t.url.startsWith('http://localhost'))!;
        const ws = new WebSocket(tab.webSocketDebuggerUrl);
        await new Promise((r) => ws.once('open', r));
        let id = 0; const waits = new Map<number, (m: any) => void>(); const ls = new Set<{ m: string; cb: (p: any) => void }>();
        ws.on('message', (raw) => { const msg = JSON.parse(raw.toString()); if (msg.id) waits.get(msg.id)?.(msg); else for (const l of ls) if (l.m === msg.method) l.cb(msg.params); });
        const send: CdpSend = (method, params = {}) => new Promise((r) => { const i = ++id; waits.set(i, (m) => r(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
        let frames = 0;
        const on: CdpOn = (m, cb) => { const l = { m, cb: (p: any) => { if (m === 'Page.screencastFrame') frames++; cb(p); } }; ls.add(l); return () => { ls.delete(l); }; };
        const vis = await send('Runtime.evaluate', { expression: 'document.visibilityState', returnByValue: true });
        const file = join(mkdtempSync(join(os.tmpdir(), 'tabrec-')), '01-live.mp4');
        const rec = await startTabRecorder(send, on, file, { width: 1280, height: 720 });
        await new Promise((r) => setTimeout(r, 3_000));
        expect((await rec.stop()).ok).toBe(true);
        ws.close();
        const s = videoSeconds(file);
        process.stdout.write(`[live] tab visibility ${vis?.result?.value}; ${file}: ${s.toFixed(2)} s, ${frames} frames\n`);
        expect(s).toBeGreaterThanOrEqual(2);
        expect(frames).toBeGreaterThan(10); // real frames from the hidden window, not one picture held for 3 s
    }, 30_000);
});
