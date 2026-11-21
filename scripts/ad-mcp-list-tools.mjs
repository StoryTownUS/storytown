import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const transport = new StdioClientTransport({ command: 'node', args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-server.ts'], cwd: process.cwd() });
const client = new Client({ name: 'list', version: '0.1.0' });
await client.connect(transport);
const { tools } = await client.listTools();
console.log(tools.map(t=>t.name).join('\n'));
await client.close();
process.exit(0);
