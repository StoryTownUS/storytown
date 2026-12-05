#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════
   StoryTown AD — LIVE-project MCP bridge (Track B, headdev-only)
   ───────────────────────────────────────────────────────────────
   NOT advertised, NOT shipped to users. Internal dev/training tool,
   companion to scripts/ad-mcp-server.ts (Track A, offline/ephemeral).

   Track A runs the AD's tools against a throwaway in-memory project
   in a bare Node process — fast, zero spend risk, but can't touch a
   REAL project or real BYOK keys.

   Track B is the other half: it calls the SAME tool executor, but
   running INSIDE a real, already-open, signed-in browser tab (CDP),
   via a dev-only window hook (ad-mcp-live-bridge-hook.ts) — never by
   clicking the composer or sending synthetic keystrokes. That hook
   must be ARMED first (NODE_ENV=development AND the tab has set
   localStorage['storytown-ad-mcp-live-bridge']='on' + reloaded) —
   off by default, matching the parked relay plan (t_ecb91477): one
   explicit opt-in, revocable.

   This server holds NO keys and NO project data of its own — it only
   relays `window.__adMcpLiveBridge.callTool(...)` calls into whichever
   tab you point it at. MCP-HONESTY (2026-11-20): a costly tool puts up
   the app's OWN Go-ahead card in the tab and waits (up to 10 min) for
   the director's click — the caller can never approve (`approved` is
   ignored). Every answer carries `stateReport` (what the app shows now)
   and `note` (the AD's own receipt, read by scripts/ad-mcp-reply-check.ts).

   Run: node --import ../scripts/alias-loader.mjs scripts/ad-mcp-live-bridge.ts --cdp-port=9401
   (defaults to port 9400 if --cdp-port is omitted)

   Full writeup: docs/design/ad-mcp-dev-tools.md
   ═══════════════════════════════════════════════════════════════ */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import WebSocket from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import {
    RUNS_ROOT, runFolderName, captureFile, runLogLine, appendRunLog, prepareForShot, screenshotPng, tryFullscreen,
    startTabRecorder, DEFAULT_MAX_MINUTES, type CdpSend, type CdpOn, type LastCall, type RecordingEnd, type TabRecorder,
} from './ad-mcp-capture';

const cdpPortArg = process.argv.find((a) => a.startsWith('--cdp-port='));
const CDP_PORT = cdpPortArg ? Number(cdpPortArg.split('=')[1]) : 9400;
/** The tab waits up to 10 min for a Go-ahead click (APPROVAL_WAIT_MS), then the run; Claude Code needs MCP_TOOL_TIMEOUT ≥ this. */
const CALL_WAIT_MS = 25 * 60_000; // under Claude Code's 30-min stdio idle cap (CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT)

/* ── Minimal CDP client (same shape as /tmp/ax.mjs, kept self-contained so this
   file has no dependency on throwaway /tmp scripts) ── */
interface CdpConn {
    evaluate: (expression: string, timeoutMs?: number) => Promise<unknown>;
    /** Raw CDP call: the `result`, or throws the CDP error (capture tools). */
    send: CdpSend;
    /** CDP events (the tab recorder's Page.screencastFrame). */
    on: CdpOn;
    /** Called once when the tab connection closes (the recorder stops and saves). */
    onClosed: (cb: () => void) => void;
    close: () => void;
}

async function connectCdp(port: number, urlMatch = 'http://localhost'): Promise<CdpConn> {
    const res = await fetch(`http://127.0.0.1:${port}/json`);
    const tabs = (await res.json()) as Array<{ type: string; url: string; webSocketDebuggerUrl: string }>;
    const tab = tabs.find((t) => t.type === 'page' && t.url.startsWith(urlMatch));
    if (!tab) throw new Error(`No StoryTown tab found on CDP port ${port} (looked for url starting with "${urlMatch}"). Is the browser open and on the right origin?`);

    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
    });

    let id = 0;
    const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
    const closedCbs = new Set<() => void>();
    const listeners = new Set<{ method: string; cb: (p: any) => void }>();
    ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.method) for (const l of listeners) if (l.method === msg.method) l.cb(msg.params);
        if (msg.id && pending.has(msg.id)) {
            pending.get(msg.id)!.resolve(msg);
            pending.delete(msg.id);
        }
    });
    // A closed tab answers nothing: fail every waiting call instead of hanging it forever.
    ws.on('error', (e) => console.error(`[ad-mcp-live-bridge] tab connection error: ${e.message}`)); // 'close' always follows
    ws.on('close', () => {
        for (const p of pending.values()) p.reject(new Error('The browser tab connection closed before it answered.'));
        pending.clear();
        for (const cb of closedCbs) cb();
    });
    const send = (method: string, params: Record<string, unknown> = {}) =>
        new Promise<any>((resolve, reject) => {
            if (ws.readyState !== WebSocket.OPEN) return reject(new Error(`The browser tab connection is closed (${method}).`));
            const myId = ++id;
            pending.set(myId, { resolve, reject });
            ws.send(JSON.stringify({ id: myId, method, params }));
        });

    await send('Runtime.enable');

    return {
        evaluate: async (expression: string, timeoutMs = 30_000) => {
            const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: timeoutMs });
            if (r.result?.exceptionDetails) {
                throw new Error(r.result.exceptionDetails.exception?.description ?? 'Evaluate threw.');
            }
            return r.result?.result?.value;
        },
        send: async (method, params) => {
            const r = await send(method, params);
            if (r.error) throw new Error(`CDP ${method} failed: ${r.error.message}`);
            return r.result;
        },
        on: (method, cb) => { const l = { method, cb }; listeners.add(l); return () => { listeners.delete(l); }; },
        onClosed: (cb) => { closedCbs.add(cb); },
        close: () => ws.close(),
    };
}

/* Capture state (owner 2026-11-27): the run folder sticks for the life of this server; the last liveCallTool goes in run-log.md. */
let runDir: string | null = null;
let lastCall: LastCall | null = null;
let recording: { file: string; rec: TabRecorder } | null = null;
let starting = false; // two starts at once would leave a recorder nobody can stop
/** A recording a limit stopped, not yet told to the caller: the next start/stopRecording says it. */
let untold: RecordingEnd | null = null;
const useRunDir = (folder?: string) => {
    if (folder || !runDir) runDir = path.join(RUNS_ROOT, runFolderName(folder));
    return runDir;
};
const textResult = (o: unknown, isError = false) => ({ content: [{ type: 'text' as const, text: JSON.stringify(o, null, 2) }], isError });
const failure = (e: unknown) => textResult({ ok: false, message: (e as Error).message }, true);

const server = new McpServer({ name: 'storytown-ad-live-bridge', version: '0.1.0' });

server.registerTool(
    'liveWhoAmI',
    {
        title: 'Which real project is open in the bridged tab?',
        description: 'Checks the bridge is ARMED and reports the real project currently open in the signed-in tab. Call this FIRST. ' +
            'Its stateReport is what the app shows right now (the AD\'s own state report + WHAT\'S HAPPENING NOW) — read it before answering.',
        inputSchema: {},
    },
    async () => {
        const conn = await connectCdp(CDP_PORT);
        try {
            const armed = await conn.evaluate('typeof window.__adMcpLiveBridge !== "undefined"');
            if (!armed) {
                return {
                    content: [{
                        type: 'text' as const,
                        text: JSON.stringify({
                            ok: false,
                            message: "The bridge isn't armed in this tab. In the tab's devtools console: " +
                                "localStorage.setItem('storytown-ad-mcp-live-bridge','on'); location.reload();",
                        }, null, 2),
                    }],
                    isError: true,
                };
            }
            const who = await conn.evaluate('window.__adMcpLiveBridge.whoAmI()');
            return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, ...(who as object) }, null, 2) }] };
        } finally {
            conn.close();
        }
    },
);

server.registerTool(
    'liveCallTool',
    {
        title: 'Call a real AD tool in the live, signed-in tab',
        description:
            'Runs one AD tool against the REAL open project and REAL BYOK keys in the bridged browser tab. ' +
            'A costly tool (money/GPU) puts the app\'s own Go-ahead card up in the tab and WAITS (up to 10 min) for the ' +
            'director\'s click: Go ahead runs it once; Not now or no click returns "Not approved by the director — nothing was spent." ' +
            'You cannot approve a run yourself. Read `stateReport` (what the app shows right now) before answering, and say only ' +
            'what `result` shows really happened — your final reply is checked against these results. ' +
            'When making a how-to, use captureScreenshot after each visible step.',
        inputSchema: {
            tool: z.string().describe('The AD tool key, e.g. "addBibleCards", "setFrameShape", "generateImage".'),
            args: z.record(z.string(), z.unknown()).optional().describe('The tool\'s arguments.'),
            approved: z.boolean().optional().describe('IGNORED — approval comes only from the director\'s click in the app.'),
        },
    },
    async (input) => {
        const { tool, args, approved } = input as { tool: string; args?: Record<string, unknown>; approved?: boolean };
        const conn = await connectCdp(CDP_PORT);
        try {
            const armed = await conn.evaluate('typeof window.__adMcpLiveBridge !== "undefined"');
            if (!armed) {
                return {
                    content: [{ type: 'text' as const, text: JSON.stringify({ ok: false, message: 'Bridge not armed in this tab. See liveWhoAmI.' }, null, 2) }],
                    isError: true,
                };
            }
            const call = { tool, args: args ?? {} };
            // MCP-HONESTY 1: the caller's approval is never passed on; the tab says it was ignored.
            const opts = { approved: approved === true };
            const expression = `window.__adMcpLiveBridge.callTool(${JSON.stringify(call)}, ${JSON.stringify(opts)})`;
            // Long enough for the director's click (the tab waits 10 min) + the run itself.
            const outcome = await conn.evaluate(expression, CALL_WAIT_MS) as Record<string, unknown>;
            lastCall = { tool, note: typeof outcome?.note === 'string' ? outcome.note : `(no note; status ${String(outcome?.status)})` };
            return { content: [{ type: 'text' as const, text: JSON.stringify(outcome, null, 2) }], isError: outcome.status === 'error' };
        } finally {
            conn.close();
        }
    },
);

server.registerTool(
    'liveListTools',
    {
        title: 'List the AD tools reachable through the live bridge',
        description: 'Every AD tool (the internal registry, Muybridge included) — the same list the AD itself has. Internal only.',
        inputSchema: {},
    },
    async () => {
        const conn = await connectCdp(CDP_PORT);
        try {
            const armed = await conn.evaluate('typeof window.__adMcpLiveBridge !== "undefined"');
            if (!armed) {
                return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: false, message: 'Bridge not armed in this tab.' }, null, 2) }], isError: true };
            }
            const tools = await conn.evaluate('window.__adMcpLiveBridge.listTools()');
            return { content: [{ type: 'text' as const, text: JSON.stringify(tools, null, 2) }] };
        } finally {
            conn.close();
        }
    },
);

server.registerTool(
    'captureScreenshot',
    {
        title: 'Take a picture of the app (bridged tab only)',
        description: 'PNG of the bridged tab\'s page only (no browser bars), full viewport. Clears stray tooltips/focus first and waits ' +
            '(up to 8 s) for on-screen pictures/videos. Saves ~/StoryTown/docs/how-to/runs/<run>/NN-<name>.png and a run-log.md line. ' +
            'Read-only: it changes nothing in the project. If `mediaSettled` is false, say the picture may be half-loaded.',
        inputSchema: {
            name: z.string().describe('What the picture shows, e.g. "bible-loras" → 03-bible-loras.png.'),
            step: z.string().optional().describe('The how-to step this shows (goes in run-log.md).'),
            folder: z.string().optional().describe('Run folder name; default today\'s run (e.g. 2026-11-27-run). Sticks for later captures.'),
            fullscreen: z.boolean().optional().describe('Ask the browser window to go fullscreen first (the window manager may refuse; the answer says).'),
        },
    },
    async ({ name, step, folder, fullscreen }) => {
        let conn: CdpConn | null = null;
        try {
            conn = await connectCdp(CDP_PORT);
            const full = fullscreen ? await tryFullscreen(conn.send) : undefined;
            const media = await prepareForShot(conn.send);
            const png = await screenshotPng(conn.send);
            const dir = useRunDir(folder);
            const file = captureFile(dir, name, 'png');
            fs.writeFileSync(file, png);
            const bytes = fs.statSync(file).size; // read-back: what is really on disk
            const warn = media.settled ? undefined : `${media.pending} picture(s)/video(s) still loading — may be half-loaded`;
            appendRunLog(dir, runLogLine({ time: new Date(), step, file, last: lastCall, extra: warn }));
            return textResult({ ok: true, file, bytes, mediaSettled: media.settled, ...(warn ? { warning: warn } : {}), ...(full ? { fullscreen: full } : {}) });
        } catch (e) {
            return failure(e);
        } finally {
            conn?.close();
        }
    },
);

server.registerTool(
    'startRecording',
    {
        title: 'Start a video of the app tab',
        description: 'Films the bridged TAB itself (CDP Page.startScreencast → ffmpeg mp4; the app area only), so it works whatever ' +
            'workspace or window is showing. One at a time. Saves NN-<name>.mp4 next to the screenshots; stop with stopRecording. ' +
            'Stops and saves by itself at maxMinutes, when the disk runs low (under 20 GB free, or the video over 10 GB), when the tab closes, or when its caller exits.',
        inputSchema: {
            name: z.string().describe('What the video shows, e.g. "train-a-lora".'),
            step: z.string().optional().describe('The how-to step (goes in run-log.md).'),
            folder: z.string().optional().describe('Run folder name (same as captureScreenshot).'),
            maxMinutes: z.number().positive().max(180).optional().describe(`Longest the video may run before it stops by itself. Default ${DEFAULT_MAX_MINUTES}.`),
        },
    },
    async ({ name, step, folder, maxMinutes }) => {
        if (recording || starting) return textResult({ ok: false, message: `Already recording ${recording?.file ?? '(one is just starting)'} — stopRecording first.` }, true);
        starting = true;
        let conn: CdpConn | null = null;
        try {
            conn = await connectCdp(CDP_PORT);
            const page = await conn.evaluate('({ innerWidth, innerHeight, dpr: devicePixelRatio })') as { innerWidth: number; innerHeight: number; dpr: number };
            const size = { width: Math.round(page.innerWidth * page.dpr), height: Math.round(page.innerHeight * page.dpr) };
            const dir = useRunDir(folder);
            const file = captureFile(dir, name, 'mp4');
            const c = conn;
            const minutes = maxMinutes ?? DEFAULT_MAX_MINUTES;
            const rec = await startTabRecorder(c.send, c.on, file, size, undefined, undefined, {
                maxMinutes: minutes, onClosed: c.onClosed,
                onEnd: (end) => {
                    recording = null;
                    if (end.reason !== 'asked') untold = end;
                    c.close();
                    if (end.reason === 'parent-exit') setImmediate(() => process.exit(end.ok ? 0 : 1)); // nobody left to serve
                    appendRunLog(dir, runLogLine({ time: new Date(), file, last: lastCall, extra: end.message }));
                },
            });
            // The recording owns this tab connection until it ends (frames arrive on it).
            recording = { file, rec };
            conn = null;
            const previousRecording = untold; untold = null;
            appendRunLog(dir, runLogLine({ time: new Date(), step, file, last: lastCall, extra: `recording started (the tab, ${size.width}×${size.height}, at most ${minutes} min)` }));
            return textResult({ ok: true, recording: file, size: `${size.width}x${size.height}`, maxMinutes: minutes, ...(previousRecording ? { previousRecording } : {}) });
        } catch (e) {
            return failure(e);
        } finally {
            starting = false;
            conn?.close();
        }
    },
);

server.registerTool(
    'stopRecording',
    {
        title: 'Stop the tab video',
        description: 'Stops the running recording, saves it, and returns its path, length and frame count (read back with ffprobe) and size. ' +
            'If a limit already stopped it, says which one; `ok: false` means the video is not good.',
        inputSchema: {},
    },
    async () => {
        // A limit may have stopped it already (or be saving it now): stop() gives that same ending.
        const end = recording ? await recording.rec.stop() : untold;
        if (!end) return textResult({ ok: false, message: 'No recording is running.' }, true);
        untold = null;
        return textResult(end, !end.ok);
    },
);

/* No orphan recorder: a recording left running is stopped (and saved) when this server goes away. stop() never throws
   and can't hang; a killed server closes ffmpeg's input, so ffmpeg ends too. */
process.on('exit', () => { recording?.rec.kill(); });
const shutDown = async (why: string) => {
    const end = await recording?.rec.stop(why);
    process.exit(end && !end.ok ? 1 : 0);
};
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(sig, () => void shutDown(`the recorder's server got ${sig}`));
process.stdin.on('close', () => void shutDown('the program that started the recorder has gone (its connection closed)'));

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error(`[ad-mcp-live-bridge] ready — relaying into CDP port ${CDP_PORT}. The target tab must be ARMED (see liveWhoAmI).`);
}

main().catch((err) => {
    console.error('[ad-mcp-live-bridge] fatal:', err);
    process.exit(1);
});
