// Quick client-side smoke test for scripts/ad-mcp-server.ts.
// Spawns the server over stdio, lists tools, calls a reversible one
// (openSection) and a costly one (generateImage) to confirm the
// ask-first gate still holds through the MCP wire.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
    command: 'node',
    args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-server.ts'],
    cwd: process.cwd(),
});

const client = new Client({ name: 'smoke-test', version: '0.1.0' });
await client.connect(transport);

const tools = await client.listTools();
console.log('TOOL COUNT:', tools.tools.length);
console.log('SAMPLE TOOL NAMES:', tools.tools.slice(0, 5).map(t => t.name));

const nav = await client.callTool({ name: 'openSection', arguments: { section: 'bible' } });
console.log('openSection RESULT:', JSON.stringify(nav, null, 2));

const gen = await client.callTool({ name: 'generateImage', arguments: { prompt: 'a sailboat at sunset' } });
console.log('generateImage (should need approval) RESULT:', JSON.stringify(gen, null, 2));

const bad = await client.callTool({ name: 'openSection', arguments: {} });
console.log('openSection missing required arg RESULT:', JSON.stringify(bad, null, 2));

await client.close();
process.exit(0);
