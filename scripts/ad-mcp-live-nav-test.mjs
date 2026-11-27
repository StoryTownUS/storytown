import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
    command: 'node',
    args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-live-bridge.ts', '--cdp-port=9401'],
    cwd: process.cwd(),
});
const client = new Client({ name: 'live-nav-test', version: '0.1.0' });
await client.connect(transport);

const who1 = await client.callTool({ name: 'liveWhoAmI', arguments: {} });
console.log('whoAmI before:', JSON.stringify(who1, null, 2));

const nav = await client.callTool({ name: 'liveCallTool', arguments: { tool: 'openSection', args: { section: 'bible' } } });
console.log('openSection call result:', JSON.stringify(nav, null, 2));

// real navigation is a full page reload, so the old CDP connection used by the
// relay server is torn down with it; give the browser a moment, then check a
// FRESH connection to see where the tab actually ended up.
await new Promise((r) => setTimeout(r, 2500));

const who2 = await client.callTool({ name: 'liveWhoAmI', arguments: {} });
console.log('whoAmI after:', JSON.stringify(who2, null, 2));

await client.close();
process.exit(0);
