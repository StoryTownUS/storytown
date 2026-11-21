import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
    command: 'node',
    args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-live-bridge.ts', '--cdp-port=9401'],
    cwd: process.cwd(),
});
const client = new Client({ name: 'live-bible-test', version: '0.1.0' });
await client.connect(transport);

const frame = await client.callTool({ name: 'liveCallTool', arguments: { tool: 'setFrameShape', args: { shape: '16:9' } } });
console.log('setFrameShape:', JSON.stringify(frame, null, 2));

const cards = await client.callTool({
    name: 'liveCallTool',
    arguments: {
        tool: 'addBibleCards',
        args: {
            cards: {
                locations: [{ name: 'MCP Bridge Test Orchard', description: 'a test location created via the live MCP bridge' }],
            },
        },
    },
});
console.log('addBibleCards:', JSON.stringify(cards, null, 2));

const status = await client.callTool({ name: 'liveCallTool', arguments: { tool: 'bibleStatus', args: {} } });
console.log('bibleStatus:', JSON.stringify(status, null, 2));

await client.close();
process.exit(0);
