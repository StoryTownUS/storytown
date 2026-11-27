#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════
   StoryTown AD — offline MCP tool server (Track A, headdev-only)
   ───────────────────────────────────────────────────────────────
   NOT advertised, NOT a user-facing feature. This is an internal dev/
   training tool: it exposes the AD's own tool registry (AD_TOOLS via
   ad-outside.ts's derivation — one source of truth, never a second
   copy) over stdio MCP, running HEADLESS in plain Node — no browser,
   no DOM, no pixel clicks, no CDP.

   Why this exists (the owner, 2026-10-17): driving the AD through the
   live browser GUI (even with full DOM access + screenshots) was slow
   and fragile — missed clicks, silently-failed synthetic keystrokes,
   a composer that briefly vanished between turns. Testing/training the
   AD's tool LOGIC should never depend on a pixel landing correctly.
   This server calls `executeADTool` directly against the real Zustand
   stores (same path the live app's AD uses) — same correctness, zero
   GUI fragility.

   Scope (Track A only): runs against an EPHEMERAL in-memory project in
   this Node process. No real browser, no real BYOK keys, no real AI
   spend — costly tools surface `needs-approval` exactly like the live
   app and are never auto-approved. This is NOT the live-project bridge
   (Track B, parked) which would reach into a real signed-in browser
   tab with real keys and real spend; that's a separate, bigger build.

   House laws still apply: costly tools stay gated (never silently
   approved from this server), loud errors (every failure carries the
   real reason), identity by id.

   Run: node --import ./scripts/alias-loader.mjs scripts/ad-mcp-server.ts
   (stdio transport — point an MCP-speaking client at this process)

   Full writeup: docs/design/ad-mcp-dev-tools.md
   ═══════════════════════════════════════════════════════════════ */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import type { ADToolParam } from '@/lib/assistant-director/ad-types';
import { useProjectStore } from '@/stores/project-store';
import { holdDroppedText } from '@/lib/assistant-director/ad-reading-tools';
import { setADRecordSink, setADRecordContext } from '@/lib/assistant-director/ad-recorder';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Optional local experience record for test-bench runs (research zone). Set
// AD_RECORD_FILE=/path/run.jsonl to get one JSON event per line, every one tagged
// source:'axon-mcp-offline' so it can never be mixed with the director's teaching.
const RECORD_FILE = process.env.AD_RECORD_FILE;
if (RECORD_FILE) {
    mkdirSync(dirname(RECORD_FILE), { recursive: true });
    setADRecordContext({
        projectId: () => useProjectStore.getState().project?.id ?? null,
        itemIds: () => {
            const p = useProjectStore.getState().project;
            return { shots: (p?.shotRows ?? []).map((r) => r.id), bible: (p?.bibleEntities ?? []).map((e) => e.id) };
        },
    });
    setADRecordSink((ev) => {
        try { appendFileSync(RECORD_FILE, JSON.stringify(ev) + '\n'); }
        catch (e) { console.error(`[ad-mcp-server] could not write the record file ${RECORD_FILE}:`, e); process.exitCode = 1; }
    });
}

/** Map one AD param to a zod schema fragment (mirrors ad-outside.ts's JSON_TYPE mapping). */
function zodForParam(p: ADToolParam): z.ZodTypeAny {
    let base: z.ZodTypeAny;
    switch (p.type) {
        case 'number':
            base = z.number();
            break;
        case 'boolean':
            base = z.boolean();
            break;
        case 'enum':
            base = p.options && p.options.length > 0 ? z.enum(p.options as [string, ...string[]]) : z.string();
            break;
        case 'object':
            base = z.record(z.string(), z.unknown());
            break;
        default:
            base = z.string();
    }
    return p.required ? base.describe(p.description) : base.optional().describe(p.description);
}

const server = new McpServer({ name: 'storytown-ad-offline', version: '0.1.0' });

// Harness-only tool (NOT a real AD_TOOLS entry): seeds an ephemeral in-memory
// project so the rest of the registry has something to act on. Mirrors what
// the live app does on "New Project" (useProjectStore.newProject), minus any
// browser/IndexedDB persistence — this process's state dies when it exits.
server.registerTool(
    '_seedProject',
    {
        title: 'Seed a blank test project (harness-only, not a real AD tool)',
        description: 'Creates a blank in-memory project so other tools have something to act on. Call this FIRST, once, before any Bible/storyboard/script tool.',
        inputSchema: { name: z.string().optional().describe('Project name. Defaults to "MCP Test Project".') },
    },
    async (args) => {
        const name = (args.name as string | undefined) ?? 'MCP Test Project';
        useProjectStore.getState().newProject(name);
        const project = useProjectStore.getState().project;
        return {
            content: [{
                type: 'text' as const,
                text: JSON.stringify({ ok: true, message: `Seeded project "${name}".`, projectId: project?.id }, null, 2),
            }],
        };
    },
);

// Harness-only: hand the server a script as if the director had dropped it in the chat,
// so the reading tools (scriptMap / readScene / findInScript, from="dropped") can open it.
server.registerTool(
    '_dropDocument',
    {
        title: 'Drop a script/document (harness-only, not a real AD tool)',
        description: 'Holds a document as if the director dropped it in the AD chat (not imported). Then use scriptMap / readScene / findInScript with from="dropped".',
        inputSchema: {
            fileName: z.string().describe('A name for the document, e.g. "test-script-B.txt".'),
            text: z.string().describe('The full text.'),
        },
    },
    async (args) => {
        holdDroppedText(String(args.fileName), String(args.text));
        return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, message: `Holding "${args.fileName}" (${String(args.text).length} characters).` }) }] };
    },
);

// Register EVERY AD_TOOLS entry (full registry — not the narrower outside-door
// allow-list from ad-outside.ts, which is for a future advertised relay). This
// server is internal-only and never ships, so we want the whole surface for
// training/testing, including tools the GUI's outside door keeps closed.
for (const tool of AD_TOOLS) {
    const shape: Record<string, z.ZodTypeAny> = {};
    for (const p of tool.params) shape[p.id] = zodForParam(p);

    server.registerTool(
        tool.key,
        {
            title: tool.label,
            description: tool.description + (tool.classification === 'costly'
                ? ' [COSTLY — call again with approved:true after confirming with the human operator]'
                : ''),
            inputSchema: {
                ...shape,
                approved: z.boolean().optional().describe('Pass true to confirm a costly tool after the operator has agreed. Ignored by reversible tools.'),
            },
        },
        async (args) => {
            const { approved, ...rest } = args as Record<string, unknown> & { approved?: boolean };
            const outcome = await executeADTool({ tool: tool.key, args: rest }, { approved: approved === true, source: 'axon-mcp-offline' });

            if (outcome.status === 'needs-approval') {
                return {
                    content: [{
                        type: 'text' as const,
                        text: JSON.stringify({
                            status: 'needs-approval',
                            question: outcome.prompt,
                            note: 'This tool is costly (spends money/GPU or changes work). Call it again with approved:true once the human operator has said yes.',
                        }, null, 2),
                    }],
                };
            }

            const result = outcome.result;
            return {
                content: [{ type: 'text' as const, text: JSON.stringify({ status: outcome.status, ...result }, null, 2) }],
                isError: !result.ok,
            };
        },
    );
}

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error(`[ad-mcp-server] ready — ${AD_TOOLS.length} tools registered, headless, no browser.`);
}

main().catch((err) => {
    console.error('[ad-mcp-server] fatal:', err);
    process.exit(1);
});
