/* LIVE harness (not part of the suite): drop KLOTHO into the AD the way the
   browser does — same /api/chat/open-thought route, same persona, same loop,
   same tools — with a real model. Run explicitly:
     AD_LIVE=1 npx vitest run scripts/ad-live/klotho-live.test.ts
   The key comes from the dev .env.local into the request's key bag (BYOK path);
   it is never printed. */
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { POST } from '@/app/api/chat/open-thought/route';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { runADLoop, recordStep, documentNote } from '@/lib/assistant-director/ad-loop';
import { useProjectStore } from '@/stores/project-store';

const live = process.env.AD_LIVE === '1';
const env = readFileSync(process.cwd() + '/.env.local', 'utf8');
const openaiKey = /^OPENAI_API_KEY=(.*)$/m.exec(env)?.[1]?.trim().replace(/^["']|["']$/g, '');

type Turn = { role: 'user' | 'assistant'; content: string; hidden?: boolean; step?: string };
const turns: Turn[] = [];
const transcript: string[] = [];
const show = (s: string) => { transcript.push(s); };

async function askModel(): Promise<{ text: string; model: string | null }> {
    const req = new Request('http://local/api/chat/open-thought', {
        method: 'POST',
        body: JSON.stringify({
            messages: turns.filter((t) => !t.step).map((t) => ({ role: t.role, content: t.content })),
            llmKeys: { openaiKey },
            pageContext: 'User is on: Storyboard',
            projectSummary: useProjectStore.getState().project?.name ?? '',
            language: 'en',
            adDirective: buildADDirective(),
            ...(process.env.AD_PERSONA ? { persona: JSON.parse(process.env.AD_PERSONA) } : {}),
        }),
    });
    const res = await POST(req as never);
    const text = await res.text();
    if (!res.ok) throw new Error(`route ${res.status}: ${text.slice(0, 300)}`);
    return { text, model: res.headers.get('X-AD-Model') };
}

async function loop(): Promise<string> {
    return runADLoop({
        askModel: async () => { const { text, model } = await askModel(); show(`   (model: ${model})`); return text; },
        addTurn: (t) => {
            turns.push(t);
            if (t.step) show(`  · ${t.step}`);
            else if (!t.hidden && t.role === 'assistant' && t.content) show(`AD: ${t.content}`);
        },
        onApproval: (out, leadIn) => {
            if (leadIn) { turns.push({ role: 'assistant', content: leadIn }); show(`AD: ${leadIn}`); }
            show(`[APPROVAL CARD] ${out.prompt}   [Build it] [Not now]`);
            pendingCall = { tool: out.tool, args: out.args };
        },
    });
}
let pendingCall: { tool: string; args: Record<string, unknown> } | null = null;

it.runIf(live)('KLOTHO dropped on the AD — live', async () => {
    if (!openaiKey) throw new Error('no dev OpenAI key in .env.local');
    useProjectStore.getState().newProject('Untitled');
    const doc = readFileSync('/tmp/klotho.txt', 'utf8');
    show('DIRECTOR: 📄 KLOTHO FIRST THEN, EVERYTHING ELSE..pdf');
    show('  · Read “KLOTHO FIRST THEN, EVERYTHING ELSE..pdf” · 3 pages');
    turns.push({ role: 'user', content: '📄 KLOTHO FIRST THEN, EVERYTHING ELSE..pdf' });
    turns.push({ role: 'user', hidden: true, content: documentNote('KLOTHO FIRST THEN, EVERYTHING ELSE..pdf', doc) });
    const r1 = await loop();
    show(`--- stop: ${r1}`);

    // Director says yes.
    show('DIRECTOR: Yes, build it.');
    turns.push({ role: 'user', content: 'Yes, build it.' });
    const r2 = await loop();
    show(`--- stop: ${r2}`);
    if (r2 === 'needs-approval' && pendingCall) {
        show('DIRECTOR clicks [Build it]');
        const out = await executeADTool(pendingCall, { approved: true });
        if (out.status === 'needs-approval') throw new Error('still gated after approval');
        recordStep({ addTurn: (t) => { turns.push(t); if (t.step) show(`  · ${t.step}`); } }, pendingCall, out.result);
        const r3 = await loop();
        show(`--- stop: ${r3}`);
        const p = useProjectStore.getState().project!;
        show(`\n[PROJECT] "${p.name}" scenes=${p.scenes.length} shots=${p.shotRows.length} bible=${p.bibleEntities.map((e) => `${e.type}:${e.name}`).join(', ')}`);
        for (const r of p.shotRows) show(`   [${r.shotFraming}] ${r.action}${r.voiceover ? `  (VO: ${r.voiceover})` : ''}`);
    }
    writeFileSync('/tmp/klotho-live-transcript.txt', transcript.join('\n'));
}, 600_000);
