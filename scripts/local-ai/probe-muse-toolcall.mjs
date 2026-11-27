// Standalone probe: does local Muse emit a valid ad-action tool call?
// Mirrors the ollamaAdapter request shape + the AD directive protocol.
// Run with: node scripts/local-ai/probe-muse-toolcall.mjs

const BASE = process.env.STORYTOWN_LOCAL_MODEL_URL || 'http://localhost:11434';
const MODEL = process.env.STORYTOWN_LOCAL_MODEL || 'muse:latest';

const directive = `
## Acting in the app (Assistant Director tools)
When the director asks you to DO something a tool covers, emit a fenced block:

\`\`\`ad-action
{ "tool": "<toolKey>", "args": { ... } }
\`\`\`

Rules:
- Emit at most ONE ad-action block per reply, as the LAST thing in the message.
- Use the exact key and argument names from the catalog.
- Add a short sentence before the block saying what you are doing.

Available tools:
- openSection(section:enum(develop|bible|storyboard|muybridge|studio)) [reversible] — Navigate the app to a section.
- setDirectorStyle(style:string) [reversible] — Set the project-wide directing style preset.
- addScene(heading:string) [reversible] — Create a new scene from a slugline heading.
`;

const system = `You are the Assistant Director inside Story Town, a filmmaking app. You can operate the app.${directive}`;

const body = {
    model: MODEL,
    stream: false,
    temperature: 0.4,
    messages: [
        { role: 'system', content: system },
        { role: 'user', content: 'Take me to the story bible.' },
    ],
};

const FENCE = /```ad-action\s*([\s\S]*?)```/;

const t0 = Date.now();
const res = await fetch(`${BASE.replace(/\/$/, '')}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
});
if (!res.ok) {
    console.error('HTTP', res.status, await res.text());
    process.exit(1);
}
const data = await res.json();
const text = data?.choices?.[0]?.message?.content ?? '';
const secs = ((Date.now() - t0) / 1000).toFixed(1);

console.log(`\n--- Muse replied in ${secs}s ---\n`);
console.log(text);
console.log('\n--- parse ---');
const m = FENCE.exec(text);
if (!m) {
    console.log('RESULT: NO ad-action block found.');
    process.exit(2);
}
try {
    const call = JSON.parse(m[1].trim());
    const ok = call.tool === 'openSection' && call.args?.section === 'bible';
    console.log('Parsed tool call:', JSON.stringify(call));
    console.log(ok ? 'RESULT: PASS — correct tool + args.' : 'RESULT: PARTIAL — emitted a block but not the expected call.');
    process.exit(ok ? 0 : 3);
} catch (e) {
    console.log('RESULT: FAIL — block present but JSON invalid:', e.message);
    process.exit(4);
}
