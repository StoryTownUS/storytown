// Bible-card flow smoke test — the thing we were doing by hand over CDP
// yesterday, now headless and instant.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
    command: 'node',
    args: ['--import', './scripts/alias-loader.mjs', 'scripts/ad-mcp-server.ts'],
    cwd: process.cwd(),
});
const client = new Client({ name: 'bible-smoke-test', version: '0.1.0' });
await client.connect(transport);

const frame = await client.callTool({ name: '_seedProject', arguments: { name: 'Fox and Apples' } });
console.log('_seedProject:', JSON.stringify(frame, null, 2));

const frame2 = await client.callTool({ name: 'setFrameShape', arguments: { shape: '16:9' } });
console.log('setFrameShape:', JSON.stringify(frame2, null, 2));

const cards = await client.callTool({
    name: 'addBibleCards',
    arguments: {
        cards: {
            locations: [{ name: 'Apple Orchard', description: 'rolling rows of gnarled trees heavy with red apples' }],
            props: [{ name: 'Wicker Apple Basket', description: 'a woven basket the fox carries apples in', location: 'Apple Orchard' }],
            characters: [
                { name: 'The Fox', description: 'a plump, kindly red fox, bright-eyed' },
                { name: 'Farmer', description: 'a farmer in patched overalls' },
            ],
        },
    },
});
console.log('addBibleCards:', JSON.stringify(cards, null, 2));

const status = await client.callTool({ name: 'bibleStatus', arguments: {} });
console.log('bibleStatus:', JSON.stringify(status, null, 2));

await client.close();
process.exit(0);
