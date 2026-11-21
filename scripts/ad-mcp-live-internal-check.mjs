import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
// The LIVE internal MCP (his open app via CDP :9400): list tools + one real Muybridge call (readTimeline) through MCP.
const transport = new StdioClientTransport({ command: 'node', args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-live-bridge.ts', '--cdp-port=9400'], cwd: process.cwd() });
const client = new Client({ name: 'axon-live-check', version: '0.1.0' });
await client.connect(transport);
const list = await client.callTool({ name: 'liveListTools', arguments: {} });
const tools = JSON.parse(list.content[0].text);
console.log('live tools:', Array.isArray(tools) ? tools.length : JSON.stringify(tools).slice(0, 200));
if (Array.isArray(tools)) console.log('muybridge ones:', tools.map(t => t.name).filter(n => /Timeline|Segment|VideoEngine|changeClip/.test(n)).join(', '));
const r = await client.callTool({ name: 'liveCallTool', arguments: { tool: 'readTimeline', args: {} } });
console.log('readTimeline via MCP:', r.content[0].text.slice(0, 300).replace(/\s+/g, ' '));
await client.close();
process.exit(0);
