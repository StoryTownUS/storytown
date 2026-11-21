/* Offline AD MCP server — regression test.
   Spawns scripts/ad-mcp-server.ts over real stdio MCP (the actual headless
   path, not a mock), proving: tool registry exposed correctly, the ask-first
   leash holds through the wire for costly tools, bad args are rejected
   loudly BEFORE a tool runs, and a full seed→act→verify chain (the exact
   flow that used to need a live browser) completes headless.
   This spawns a real child process — keep it in its own file so a hang
   doesn't block the rest of the suite; vitest's default timeout covers it. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

let client: Client;

beforeAll(async () => {
    const transport = new StdioClientTransport({
        command: 'node',
        args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-server.ts'],
        cwd: REPO_ROOT,
    });
    client = new Client({ name: 'ad-mcp-offline-test', version: '0.1.0' });
    await client.connect(transport);
}, 20_000);

afterAll(async () => {
    await client?.close();
});

function textOf(result: Awaited<ReturnType<Client['callTool']>>): Record<string, unknown> {
    const first = (result.content as Array<{ type: string; text?: string }>)[0];
    return JSON.parse(first?.text ?? '{}');
}

describe('AD offline MCP server (headless, no browser)', () => {
    it('exposes every AD_TOOLS entry over MCP', async () => {
        const { tools } = await client.listTools();
        // 33 at time of writing; assert "many", not an exact count that'll go stale.
        expect(tools.length).toBeGreaterThan(20);
        expect(tools.some((t) => t.name === 'addBibleCards')).toBe(true);
        expect(tools.some((t) => t.name === '_seedProject')).toBe(true);
    });

    it('rejects a missing required arg BEFORE the tool runs (loud, not silent)', async () => {
        const out = await client.callTool({ name: 'openSection', arguments: {} });
        expect(out.isError).toBe(true);
    });

    it('a reversible tool runs immediately and returns real data', async () => {
        const out = await client.callTool({ name: 'openSection', arguments: { section: 'bible' } });
        const data = textOf(out);
        expect(data.status).toBe('done');
        expect((data.data as { navigateTo: string }).navigateTo).toBe('/bible');
    });

    it('a costly tool is gated behind needs-approval — never auto-runs', async () => {
        const out = await client.callTool({ name: 'generateImage', arguments: { prompt: 'a sailboat at sunset' } });
        const data = textOf(out);
        // S3-25 (owner 2026-11-13): with no key the picture/sound decider refuses BEFORE any card (no Go ahead, nothing spent); with keys, the card asks.
        if (data.status === 'error') expect(String(data.message ?? JSON.stringify(data))).toMatch(/Nothing was spent|needs an? .*key/);
        else { expect(data.status).toBe('needs-approval'); expect(typeof data.question).toBe('string'); }
    });

    it('full headless flow: seed → setFrameShape → addBibleCards → bibleStatus', async () => {
        const seed = textOf(await client.callTool({ name: '_seedProject', arguments: { name: 'MCP Regression Test' } }));
        expect(seed.ok).toBe(true);

        const frame = textOf(await client.callTool({ name: 'setFrameShape', arguments: { shape: '16:9' } }));
        expect(frame.status).toBe('done');

        const cards = textOf(await client.callTool({
            name: 'addBibleCards',
            arguments: {
                cards: {
                    locations: [{ name: 'Apple Orchard', description: 'rolling rows of gnarled trees heavy with red apples' }],
                    characters: [{ name: 'The Fox', description: 'a plump, kindly red fox' }],
                },
            },
        }));
        expect(cards.status).toBe('done');
        expect((cards.data as { cards: unknown[] }).cards.length).toBe(2);

        const status = textOf(await client.callTool({ name: 'bibleStatus', arguments: {} }));
        expect((status.data as { cards: unknown[] }).cards.length).toBe(2);
    });
});
