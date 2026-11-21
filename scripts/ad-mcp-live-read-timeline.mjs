// Live MCP check for readTimeline (handoff step 1): the REAL MCP live bridge → his signed-in tab.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
    command: 'node',
    args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-live-bridge.ts', '--cdp-port=9400'],
    cwd: process.cwd(),
});
const client = new Client({ name: 'read-timeline-check', version: '0.1.0' });
await client.connect(transport);
const tools = await client.listTools();
console.log('bridge tools:', tools.tools.map((t) => t.name).join(', '));
const who = await client.callTool({ name: 'liveWhoAmI', arguments: {} });
console.log('whoAmI:', JSON.stringify(who.content?.[0]?.text ?? who).slice(0, 400));
const r = await client.callTool({ name: 'liveCallTool', arguments: { tool: 'readTimeline', args: {} } });
const txt = r.content?.[0]?.text ?? JSON.stringify(r);
console.log('readTimeline:', txt.slice(0, 2500));
await client.close();
process.exit(0);
