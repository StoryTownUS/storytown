/* ═══════════════════════════════════════════════════════════════
   Capture helpers for the owner's LOCAL dev MCP bridge (scripts/ad-mcp-live-bridge.ts, server `storytown`).
   Owner 2026-11-27: one run makes the video material AND the how-to pictures. Dev-only, local-only, never shipped.

   Copied approach: ~/StoryTown/boards/cdp.mjs (`shot` = Page.captureScreenshot png → file; `hover` = a real
   Input.dispatchMouseEvent mouseMoved). The bridge's recorder is now `startTabRecorder` (bottom: the TAB, any workspace).
   The older screen recorder: gpu-screen-recorder's own region mode
   (`-w region -region WxH+X+Y`, `man gpu-screen-recorder`; SIGINT = stop and save) on the window `hyprctl clients -j` reports.
   ═══════════════════════════════════════════════════════════════ */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn as nodeSpawn, execFileSync, type ChildProcess } from 'node:child_process';

export const RUNS_ROOT = path.join(os.homedir(), 'StoryTown', 'docs', 'how-to', 'runs');

/** A CDP page session: raw `send` (result or throws on a CDP error). */
export type CdpSend = (method: string, params?: Record<string, unknown>) => Promise<any>;

export const slug = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'shot';

const today = (now: Date) => now.toISOString().slice(0, 10);

/** `folder` given → `<date>-<slug>` (kept as-is if it already starts with a date); none → today's `<date>-run`. */
export function runFolderName(folder: string | undefined, now = new Date()): string {
    if (folder && /^\d{4}-\d{2}-\d{2}/.test(folder)) return slug(folder);
    return `${today(now)}-${folder ? slug(folder) : 'run'}`;
}

/** Next NN in the folder: one past the highest `NN-…` file already there (01 when empty). Shots and videos share it. */
export function nextNumber(dir: string): number {
    if (!fs.existsSync(dir)) return 1;
    const nums = fs.readdirSync(dir).map((f) => /^(\d{2,})-/.exec(f)?.[1]).filter(Boolean).map(Number);
    return (nums.length ? Math.max(...nums) : 0) + 1;
}

export function captureFile(dir: string, name: string, ext: 'png' | 'mp4'): string {
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, `${String(nextNumber(dir)).padStart(2, '0')}-${slug(name)}.${ext}`);
}

export interface LastCall { tool: string; note: string }

/** One line per capture so the how-to writer knows what each file shows. */
export function runLogLine(o: { time: Date; step?: string; file: string; last?: LastCall | null; extra?: string }): string {
    const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
    const last = o.last ? `${o.last.tool} — ${flat(o.last.note || '(no note)')}` : '(no tool called yet)';
    return `- ${o.time.toISOString()} · step: ${o.step ? flat(o.step) : '—'} · ${path.basename(o.file)} · last tool: ${last}${o.extra ? ` · ${flat(o.extra)}` : ''}\n`;
}

export function appendRunLog(dir: string, line: string) {
    const log = path.join(dir, 'run-log.md');
    if (!fs.existsSync(log)) fs.writeFileSync(log, `# Run log — ${path.basename(dir)}\n\n`);
    fs.appendFileSync(log, line);
}

/* ── Screenshot ── */

const MEDIA_WAIT_MS = 8_000;

/** The how-to step 4: no stray tooltip, nothing focused — then wait (bounded) for on-screen pictures/videos. */
export async function prepareForShot(send: CdpSend): Promise<{ settled: boolean; pending: number }> {
    const vp = (await send('Runtime.evaluate', { expression: '[innerWidth, innerHeight]', returnByValue: true })).result.value as [number, number];
    // ponytail: "empty spot" = 2 px in from the bottom-right corner; pick a coordinate arg if a page puts a button there.
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: vp[0] - 2, y: vp[1] - 2 });
    for (const type of ['rawKeyDown', 'keyUp']) {
        await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    }
    const r = await send('Runtime.evaluate', {
        awaitPromise: true, returnByValue: true,
        expression: `(async () => {
            document.activeElement && document.activeElement.blur && document.activeElement.blur();
            const onScreen = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.bottom > 0 && b.right > 0 && b.top < innerHeight && b.left < innerWidth; };
            const pending = () => [...document.querySelectorAll('img')].filter((i) => onScreen(i) && !i.complete).length
                + [...document.querySelectorAll('video')].filter((v) => onScreen(v) && (v.currentSrc || v.src) && v.readyState < 2).length;
            const end = Date.now() + ${MEDIA_WAIT_MS};
            let n = pending();
            while (n > 0 && Date.now() < end) { await new Promise((r) => setTimeout(r, 200)); n = pending(); }
            await new Promise((r) => setTimeout(r, 400)); // not rAF: it never fires while the window is on a hidden workspace (cdp.mjs hover waits 400 ms too)
            return { settled: n === 0, pending: n };
        })()`,
    });
    return r.result.value;
}

/** Page.captureScreenshot = the page only (no browser bars/tabs), the full viewport. */
export async function screenshotPng(send: CdpSend): Promise<Buffer> {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    if (!r?.data) throw new Error('CDP Page.captureScreenshot returned no picture.');
    return Buffer.from(r.data, 'base64');
}

/** Optional: ask the browser to go fullscreen. Returns what happened (the window manager may refuse). */
export async function tryFullscreen(send: CdpSend): Promise<string> {
    try {
        const { windowId } = await send('Browser.getWindowForTarget');
        await send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } });
        await new Promise((r) => setTimeout(r, 600));
        return 'fullscreen asked for';
    } catch (e) {
        return `fullscreen not allowed: ${(e as Error).message}`;
    }
}

/* ── Recording (gpu-screen-recorder on the Hyprland window of the bridged browser) ── */

interface HyprClient { address: string; pid: number; at: [number, number]; size: [number, number]; workspace: { id: number }; monitor: number; title: string }
interface HyprMonitor { id: number; activeWorkspace: { id: number }; scale: number }

/** The browser window that owns `--remote-debugging-port=<port>`, cropped to the app area (no bars/tabs). */
export function appRegion(
    port: number,
    page: { innerWidth: number; innerHeight: number; dpr: number },
    hypr: (args: string[]) => string = (a) => execFileSync('hyprctl', a, { encoding: 'utf8' }),
    cmdline: (pid: number) => string = (pid) => fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'),
): string {
    let clients: HyprClient[]; let monitors: HyprMonitor[];
    try {
        clients = JSON.parse(hypr(['clients', '-j']));
        monitors = JSON.parse(hypr(['monitors', '-j']));
    } catch (e) {
        const why = process.env.HYPRLAND_INSTANCE_SIGNATURE ? (e as Error).message : 'HYPRLAND_INSTANCE_SIGNATURE is not set in this server\'s environment';
        throw new Error(`No window found: hyprctl failed (${why}). Recording needs Hyprland — start the MCP server from the desktop session.`);
    }
    // Chromium rewrites its argv into ONE space-joined string, so split on NUL and space.
    const win = clients.find((c) => { try { return cmdline(c.pid).split(/[\0 ]/).includes(`--remote-debugging-port=${port}`); } catch { return false; } });
    if (!win) throw new Error(`No window found: no Hyprland window belongs to the browser on CDP port ${port}.`);
    const mon = monitors.find((m) => m.id === win.monitor);
    if (!mon || mon.activeWorkspace.id !== win.workspace.id) {
        throw new Error(`No window found on screen: the browser is on workspace ${win.workspace.id}, which isn't showing — switch to it first (a region recording films what is on screen).`);
    }
    const scale = mon.scale || 1;
    // ponytail: assumes the app fills the window's width; the bars are the top strip above innerHeight.
    const even = (n: number) => Math.floor(n / 2) * 2;
    const appH = Math.min(win.size[1], Math.round((page.innerHeight * page.dpr) / scale));
    const w = even(win.size[0]); const h = even(appH);
    return `${w}x${h}+${win.at[0]}+${win.at[1] + win.size[1] - appH}`;
}

/** Starts gpu-screen-recorder; throws a plain error if it can't start (missing, crashed) — never a fake path. */
export async function startRecorder(file: string, region: string, spawn: typeof nodeSpawn = nodeSpawn, settleMs = 1_500): Promise<ChildProcess> {
    const child = spawn('gpu-screen-recorder', ['-w', 'region', '-region', region, '-f', '30', '-c', 'mp4', '-o', file], { detached: false, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (d) => { stderr += d.toString(); });
    await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => { child.off('exit', onExit); resolve(); }, settleMs);
        const onExit = (code: number | null) => { clearTimeout(t); reject(new Error(`gpu-screen-recorder stopped right away (code ${code}): ${stderr.trim().slice(-400) || 'no output'}`)); };
        child.once('error', (e: NodeJS.ErrnoException) => {
            clearTimeout(t);
            reject(new Error(e.code === 'ENOENT' ? 'No recorder: gpu-screen-recorder is not installed (or not on PATH).' : `Recorder failed to start: ${e.message}`));
        });
        child.once('exit', onExit);
    });
    return child;
}

/** SIGINT = gpu-screen-recorder's "stop and save". Waits for it to finish writing (killed after 10 s). */
export function stopRecorder(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
        const t = setTimeout(() => child.kill('SIGKILL'), 10_000);
        child.once('exit', () => { clearTimeout(t); resolve(); });
        child.kill('SIGINT');
    });
}

/** Real read-back of the saved video (ffprobe): its length and frame count. Throws if missing, empty or unreadable. */
export function videoFacts(file: string): { seconds: number; frames: number } {
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) throw new Error(`The recorder saved nothing at ${file}.`);
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets:format=duration', '-of', 'json', file], { encoding: 'utf8', timeout: 60_000 });
    const j = JSON.parse(out);
    const seconds = Number(j.format?.duration), frames = Number(j.streams?.[0]?.nb_read_packets);
    if (!(seconds > 0)) throw new Error(`ffprobe can't read a length from ${file}: ${out.trim()}`);
    if (!(frames > 0)) throw new Error(`ffprobe finds no frames in ${file}: ${out.trim()}`);
    return { seconds, frames };
}
export const videoSeconds = (file: string) => videoFacts(file).seconds;

/* ── Recording the TAB (rehearsal2 G3, 2026-11-27): the screen recorder above films the SCREEN, so a browser on another
   workspace recorded nothing. This films the tab itself — CDP Page.startScreencast frames → ffmpeg mp4 — whatever
   workspace or window is showing.
   COPIED from Puppeteer's ScreenRecorder (page.screencast): `countFrames`, the ffmpeg args (its 'mp4' case), the frame
   ack, the stop's fill-to-now. https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/node/ScreenRecorder.ts
   — Apache-2.0, Copyright 2023 Google Inc. Changes: no rxjs (plain listener), output to the file not stdout, and the
   stop's fill repeats the NEWEST frame (Puppeteer's repeats the last one written — an empty buffer when the page sent
   one frame only, i.e. a still page). */

const CRF_VALUE = 30;
const DEFAULT_FPS = 30;

/** Puppeteer verbatim: how many encoder frames a captured frame spanning [previousTimestamp, timestamp] gets, on a
 *  constant-`fps` grid anchored at `startTimestamp` (seconds, CDP screencastFrame metadata timestamps). */
export function countFrames(startTimestamp: number, previousTimestamp: number, timestamp: number, fps: number): number {
    const end = Math.round((timestamp - startTimestamp) * fps);
    const start = Math.round((previousTimestamp - startTimestamp) * fps);
    return Math.max(0, end - start);
}

/** Puppeteer's ffmpeg command (mp4 = VP9 in fragmented mp4), writing to `file`. */
export function tabRecorderArgs(file: string, width: number, height: number, fps = DEFAULT_FPS): string[] {
    const filters = [`crop='min(${width},iw):min(${height},ih):0:0'`, `pad=${width}:${height}:0:0`];
    return [
        ['-loglevel', 'error'],
        ['-avioflags', 'direct'],
        ['-fpsprobesize', '0', '-probesize', '32', '-analyzeduration', '0', '-fflags', 'nobuffer'],
        ['-framerate', `${fps}`, '-f', 'image2pipe', '-vcodec', 'png', '-i', 'pipe:0'],
        ['-an'],
        ['-threads', '1'],
        ['-b:v', '0'],
        ['-vcodec', 'vp9'], ['-crf', `${CRF_VALUE}`], ['-deadline', 'realtime', '-cpu-used', `${Math.min(os.cpus().length / 2, 8)}`],
        ['-movflags', 'hybrid_fragmented'], ['-f', 'mp4'],
        ['-vf', filters.join()],
        ['-y', file],
    ].flat();
}

/** Listen to one CDP event; returns the un-listen. */
export type CdpOn = (method: string, cb: (params: any) => void) => () => void;

/* ── The limits (2026-12-02: a runaway recording filled the disk). Every one ends the recording, saves it and says why.
   Frames go straight into ffmpeg (no frames folder), so what can grow is the video file and the queue in memory. ── */
const GB = 1e9;
export const DEFAULT_MAX_MINUTES = 30;
export const MIN_FREE_BYTES = 20 * GB;
export const MAX_OUTPUT_BYTES = 10 * GB;
export const MAX_QUEUE_BYTES = 2 * GB;
const gb = (n: number) => `${(n / GB).toFixed(1)} GB`;
const PARENT_PID = process.ppid; // who started this process; a new ppid later = that one is gone

export interface RecorderLimits {
    maxMinutes: number;
    checkMs: number;
    /** A CDP call at stop, and ffmpeg taking no data at stop, may hang this long — never forever. */
    cdpWaitMs: number;
    saveStallMs: number;
    maxQueueBytes: number;
    freeBytes: (dir: string) => Promise<number>;
    outputBytes: (file: string) => number;
    parentAlive: () => boolean;
    /** Calls back when the CDP connection closes. */
    onClosed: (cb: () => void) => void;
    verify: (file: string) => { seconds: number; frames: number };
    /** Told once, when the recording has ended — by stop() or by a limit. */
    onEnd: (end: RecordingEnd) => void;
}
const sizeOf = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
const DEFAULT_LIMITS: RecorderLimits = {
    maxMinutes: DEFAULT_MAX_MINUTES, checkMs: 3_000, cdpWaitMs: 5_000, saveStallMs: 60_000, maxQueueBytes: MAX_QUEUE_BYTES,
    freeBytes: async (dir) => { const s = await fs.promises.statfs(dir); return s.bavail * s.bsize; },
    outputBytes: sizeOf,
    parentAlive: () => process.ppid === PARENT_PID,
    onClosed: () => {}, verify: videoFacts, onEnd: () => {},
};

export type StopReason = 'asked' | 'max-length' | 'disk' | 'connection-lost' | 'parent-exit' | 'ffmpeg' | 'queue';
/** How a recording ended. `ok` = the mp4 was read back by ffprobe. `message` always says why it stopped. */
export interface RecordingEnd { ok: boolean; reason: StopReason; message: string; file: string; bytes: number; seconds?: number; frames?: number }
export interface TabRecorder {
    /** Safe to call twice: the same ending comes back. Never throws — read `ok`. */
    stop: (why?: string) => Promise<RecordingEnd>;
    kill: () => void;
}

/** Why the disk is not safe to record on, or null. A disk that can't be checked is not safe. */
async function diskProblem(file: string, l: RecorderLimits): Promise<string | null> {
    try {
        const free = await l.freeBytes(path.dirname(file));
        if (free < MIN_FREE_BYTES) return `only ${gb(free)} of disk is free (the limit is ${gb(MIN_FREE_BYTES)})`;
        const size = l.outputBytes(file);
        if (size > MAX_OUTPUT_BYTES) return `the video file reached ${gb(size)} (the limit is ${gb(MAX_OUTPUT_BYTES)})`;
        return null;
    } catch (e) {
        return `the disk could not be checked (${(e as Error).message})`;
    }
}

/** Starts filming the tab. Throws a plain error when the disk is nearly full, ffmpeg is missing or dies, or the tab sends no picture — never a fake path. */
export async function startTabRecorder(send: CdpSend, on: CdpOn, file: string, size: { width: number; height: number },
    spawn: typeof nodeSpawn = nodeSpawn, firstFrameMs = 3_000, limits: Partial<RecorderLimits> = {}): Promise<TabRecorder> {
    const l = { ...DEFAULT_LIMITS, ...limits };
    const full = await diskProblem(file, l);
    if (full) throw new Error(`Recording not started: ${full}.`);
    const fps = DEFAULT_FPS;
    const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
    const child = spawn('ffmpeg', tabRecorderArgs(file, even(size.width), even(size.height), fps), { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (d) => { stderr = (stderr + d.toString()).slice(-4_000); });
    let died: Error | null = null;
    let ready = false, ending: Promise<RecordingEnd> | null = null;
    let release = () => {}; // lets go of the write in progress (writes are one at a time)
    const ffmpegGone = (e: Error) => { died ??= e; release(); if (ready) void end('ffmpeg', died.message); };
    child.once('error', (e: NodeJS.ErrnoException) => ffmpegGone(new Error(e.code === 'ENOENT' ? 'No recorder: ffmpeg is not installed (or not on PATH).' : `Recorder failed: ${e.message}`)));
    child.once('exit', (code, signal) => ffmpegGone(new Error(`ffmpeg stopped (${signal ? `signal ${signal}` : `code ${code}`}): ${stderr.trim().slice(-400) || 'no output'}`)));
    // Without a listener, ffmpeg closing its input would crash this whole process. `exit` above names the reason.
    child.stdin?.on('error', (e) => { stderr += ` [its input closed: ${e.message}]`; });
    let wroteAt = performance.now();
    const write = (b: Buffer) => new Promise<void>((resolve) => {
        if (died || !child.stdin?.writable) return resolve();
        release = resolve;
        child.stdin.write(b, () => { wroteAt = performance.now(); resolve(); });
    });
    /** A CDP call that can neither hang nor fail the stop; a failure is told in the log. */
    const tell = async (method: string, params?: Record<string, unknown>) => {
        let t: NodeJS.Timeout | undefined;
        try {
            await Promise.race([send(method, params), new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`no answer in ${l.cdpWaitMs / 1000} s`)), l.cdpWaitMs); })]);
        } catch (e) {
            console.error(`[recorder] ${method}: ${(e as Error).message}`);
        } finally { clearTimeout(t); }
    };

    let startTs: number | undefined;
    let prev: { buffer: Buffer; timestamp: number } | null = null;
    let lastAt = 0; // performance.now() when the frames written so far end
    let queued = 0; // bytes of pictures waiting in memory for ffmpeg
    let chain = Promise.resolve();
    let gotFirst: () => void = () => {};
    const first = new Promise<void>((r) => { gotFirst = r; });
    const offs = [on('Page.screencastFrame', (e: { sessionId: number; data: string; metadata?: { timestamp?: number } }) => {
        void tell('Page.screencastFrameAck', { sessionId: e.sessionId });
        const timestamp = e.metadata?.timestamp;
        if (timestamp === undefined) return;
        const cur = { buffer: Buffer.from(e.data, 'base64'), timestamp };
        if (prev) {
            startTs ??= prev.timestamp;
            const n = countFrames(startTs, prev.timestamp, timestamp, fps), b = prev.buffer;
            queued += b.length;
            chain = chain.then(async () => { for (let i = 0; i < n; i++) await write(b); queued -= b.length; });
        }
        prev = cur; lastAt = performance.now(); gotFirst();
        if (ready && queued > l.maxQueueBytes) void end('queue', `ffmpeg can't keep up: ${gb(queued)} of pictures are waiting in memory`);
    })];
    let timer: NodeJS.Timeout | undefined;
    const off = () => { clearInterval(timer); for (const o of offs) o(); };
    const kill = () => { off(); child.kill('SIGKILL'); };
    let lost = false;
    const connectionLost = (why: string) => { lost = true; if (ready) void end('connection-lost', why); };
    l.onClosed(() => connectionLost('the connection to the browser tab closed'));
    offs.push(on('Inspector.detached', () => connectionLost('the browser tab let go of the recorder (Inspector.detached)')));
    offs.push(on('Inspector.targetCrashed', () => connectionLost('the browser tab crashed')));
    try {
        // A window that isn't showing (another workspace) draws no frames — focus emulation keeps the tab drawing
        // (measured live 2026-11-27: 0 frames in 2 s without it, 42 with it). Off again at stop.
        await send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await send('Page.startScreencast', { format: 'png' });
        const t = await Promise.race([first.then(() => 'ok'), new Promise<string>((r) => setTimeout(() => r('none'), firstFrameMs))]);
        if (died) throw died;
        if (lost) throw new Error('The connection to the browser tab closed before recording began.');
        if (t === 'none') throw new Error(`The tab sent no picture in ${firstFrameMs / 1000} s (Page.startScreencast) — nothing was recorded.`);
    } catch (e) {
        kill();
        await tell('Page.stopScreencast');
        await tell('Emulation.setFocusEmulationEnabled', { enabled: false });
        throw e;
    }

    /** Let ffmpeg finish the file. Throws when it can't; a stuck ffmpeg is killed, never waited on forever. */
    const save = async () => {
        if (!lost) {
            await tell('Page.stopScreencast'); // flushes the frames
            await tell('Emulation.setFocusEmulationEnabled', { enabled: false });
        }
        off();
        wroteAt = performance.now();
        let stuck = false;
        const stall = setInterval(() => { if (performance.now() - wroteAt > l.saveStallMs) { stuck = true; child.kill('SIGKILL'); } }, Math.min(1_000, l.saveStallMs));
        try {
            await chain;
            // Repeat the newest frame up to now (Puppeteer's fill; see the header for the one change).
            if (prev) for (let i = Math.max(1, Math.round((fps * (performance.now() - lastAt)) / 1000)); i > 0 && !died; i--) await write(prev.buffer);
            if (stuck) throw new Error(`ffmpeg took no data for ${l.saveStallMs / 1000} s while saving, so it was killed`);
            if (died) throw died;
            const closed = new Promise<number | null>((r) => child.once('close', (code) => r(code)));
            child.stdin?.end();
            const code = await closed;
            if (stuck) throw new Error(`ffmpeg did not finish the video in ${l.saveStallMs / 1000} s, so it was killed`);
            if (code !== 0) throw new Error(`ffmpeg could not save the video (code ${code}): ${stderr.trim().slice(-400) || 'no output'}`);
        } finally { clearInterval(stall); }
    };
    function end(reason: StopReason, why: string): Promise<RecordingEnd> {
        return ending ??= (async () => {
            clearInterval(timer);
            let result: RecordingEnd;
            try {
                await save();
                const { seconds, frames } = l.verify(file);
                result = { ok: true, reason, file, bytes: sizeOf(file), seconds, frames, message: `Recording stopped: ${why}. Saved and checked: ${seconds.toFixed(1)} s, ${frames} frames.` };
            } catch (e) {
                off();
                const bytes = sizeOf(file);
                result = { ok: false, reason, file, bytes, message: `Recording stopped: ${why}. THE VIDEO IS NOT GOOD: ${(e as Error).message}. ${bytes ? `The part written so far is kept at ${file} (${bytes} bytes)` : `Nothing was written at ${file}`}.` };
            }
            console.error(`[recorder] ${result.message}`);
            try { l.onEnd(result); } catch (e) { console.error(`[recorder] could not log the ending: ${(e as Error).message}`); }
            return result;
        })();
    }

    const startedAt = performance.now();
    const check = async () => {
        if (!l.parentAlive()) return void end('parent-exit', 'the program that started the recorder has exited');
        if (performance.now() - startedAt >= l.maxMinutes * 60_000) return void end('max-length', `it reached the maximum length of ${l.maxMinutes} minutes`);
        const disk = await diskProblem(file, l);
        if (disk) void end('disk', disk);
    };
    timer = setInterval(() => void check(), l.checkMs);
    ready = true;
    return { kill, stop: (why = 'stop was asked for') => end('asked', why) };
}
