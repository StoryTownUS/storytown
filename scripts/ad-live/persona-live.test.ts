/* LIVE: does the Settings personality reach the model? (AD_LIVE=1) */
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { POST } from '@/app/api/chat/open-thought/route';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';

const env = readFileSync(process.cwd() + '/.env.local', 'utf8');
const openaiKey = /^OPENAI_API_KEY=(.*)$/m.exec(env)?.[1]?.trim().replace(/^["']|["']$/g, '');

async function ask(persona: unknown, q: string) {
    const res = await POST(new Request('http://local/api/chat/open-thought', {
        method: 'POST',
        body: JSON.stringify({ messages: [{ role: 'user', content: q }], llmKeys: { openaiKey }, language: 'en', adDirective: buildADDirective(), persona }),
    }) as never);
    return res.text();
}

it.runIf(process.env.AD_LIVE === '1')('persona reaches the model', async () => {
    const q = "Who are you, and what's your take on opening a brand film with a wide of an empty concert hall?";
    const a = await ask({ name: 'AD', presentation: 'unspecified', notes: '' }, q);
    const b = await ask({ name: 'Rita', presentation: 'woman', notes: 'Warm and a bit funny. Talks like a documentary producer. Keep answers short — two or three sentences.' }, q);
    writeFileSync('/tmp/persona-live.txt', `=== DEFAULT (AD) ===\n${a}\n\n=== RITA (woman · warm, a bit funny, documentary producer, short) ===\n${b}\n`);
}, 300_000);
