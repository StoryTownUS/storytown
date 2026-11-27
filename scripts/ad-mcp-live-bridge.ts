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

const cdpPortArg = process.argv.find((a) => a.startsWith('--cdp-port='));
const CDP_PORT = cdpPortArg ? Number(cdpPortArg.split('=')[1]) : 9400;
/** The tab waits up to 10 min for a Go-ahead click (APPROVAL_WAIT_MS), then the run; Claude Code needs MCP_TOOL_TIMEOUT ≥ this. */
const CALL_WAIT_MS = 25 * 60_000; // under Claude Code's 30-min stdio idle cap (CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT)

/* ── Minimal CDP client (same shape as /tmp/ax.mjs, kept self-contained so this
   file has no dependency on throwaway /tmp scripts) ── */
interface CdpConn {
    evaluate: (expression: string, timeoutMs?: number) => Promise<unknown>;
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
    const pending = new Map<number, (v: unknown) => void>();
    ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.id && pending.has(msg.id)) {
            pending.get(msg.id)!(msg);
            pending.delete(msg.id);
        }
    });
    const send = (method: string, params: Record<string, unknown> = {}) =>
        new Promise<any>((resolve) => {
            const myId = ++id;
            pending.set(myId, resolve);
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
        close: () => ws.close(),
    };
}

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
            'what `result` shows really happened — your final reply is checked against these results.',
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

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error(`[ad-mcp-live-bridge] ready — relaying into CDP port ${CDP_PORT}. The target tab must be ARMED (see liveWhoAmI).`);
}

main().catch((err) => {
    console.error('[ad-mcp-live-bridge] fatal:', err);
    process.exit(1);
});
