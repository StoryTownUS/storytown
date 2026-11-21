import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
    command: 'node',
    args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-live-bridge.ts', '--cdp-port=9401'],
    cwd: process.cwd(),
});
const client = new Client({ name: 'live-bridge-smoke-test', version: '0.1.0' });
await client.connect(transport);

const who = await client.callTool({ name: 'liveWhoAmI', arguments: {} });
console.log('liveWhoAmI:', JSON.stringify(who, null, 2));

const nav = await client.callTool({ name: 'liveCallTool', arguments: { tool: 'openSection', args: { section: 'bible' } } });
console.log('liveCallTool(openSection):', JSON.stringify(nav, null, 2));

await client.close();
process.exit(0);
