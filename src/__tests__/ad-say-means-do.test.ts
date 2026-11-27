// @vitest-environment jsdom
/* AD-F5 · say means do (ship blocker, ★3 2026-11-06). Live: "Creating and opening the empty project
   "Ship Test 3" now." and the project never came. createProject ASKS FIRST (it swaps the open project),
   so the reply carried the action and the loop stopped on the ask card — but (1) the words before the
   card said it was happening NOW while nothing runs until the OK, and (2) on an empty project the welcome
   doors covered the whole chat, the ask card with it, so the director never saw the question.
   Fixes pinned here: the lead-in that says "now" is held back while the card waits (askLeadIn); a
   no-action "…now" reply is caught in every personality; the voice rules say progress lines go WITH the
   action; the welcome never hides a chat that has messages (or a waiting card / work under way). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ran: string[] = [];
const exec = vi.hoisted(() => ({ mode: 'done' as 'done' | 'ask' }));
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string; args: Record<string, unknown> }) => {
        if (exec.mode === 'ask' && call.tool === 'createProject') {
            return { status: 'needs-approval', tool: call.tool, args: call.args, prompt: `Make a new project "${call.args.name}" and open it?` };
        }
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: 'Made and opened Ship Test 3.' } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));

import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { checkReply, askLeadIn } from '@/lib/assistant-director/ad-honesty';
import { PERSONALITY_VOICE_RULES, buildCharacter } from '@/lib/assistant-director/ad-persona-character';
import { adWelcomeShows } from '@/components/assistant-director/ad-welcome';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';

const ROOT = join(__dirname, '..', '..');
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const LIVE_1 = 'Creating and opening the empty project “Ship Test 3” now.';
const LIVE_2 = 'It was not created. Creating and opening “Ship Test 3” now; once it lands, I’ll bring in the script.';
const PLANNED = [
    { tool: 'classifyDocument', ok: true, message: 'This reads as a screenplay.' },
    { tool: 'planJob', ok: true, message: 'Plan: 1. create and open the empty project Ship Test 3 2. bring the pasted screenplay in' },
];
const action = (tool: string, args: Record<string, unknown>) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';

async function loop(replies: string[]) {
    const turns: ADLoopTurn[] = [{ role: 'user', content: 'Here\'s my script, bring it in as "Ship Test 3": INT. ROOFTOP - NIGHT …' }];
    const approvals: { tool: string; lead: string }[] = [];
    let i = 0;
    const stop = await runADLoop({
        askModel: async () => replies[Math.min(i++, replies.length - 1)],
        addTurn: (t) => { turns.push(t); },
        onApproval: (o, lead) => { if (o.status === 'needs-approval') approvals.push({ tool: o.tool, lead }); },
        getTurns: () => turns,
    });
    return { stop, turns, approvals, asked: i };
}

beforeEach(() => { ran.length = 0; exec.mode = 'done'; __resetADJobs(); });

describe('AD-F5 · a "…now" reply with no action is caught', () => {
    it('the two live lines, after classifyDocument + planJob and with no tool at all', () => {
        expect(checkReply(LIVE_1, PLANNED)).toMatchObject({ ok: false, kind: 'empty-promise' });
        // OR-4 (2026-11-13): with ZERO tool calls an "-ing" action line is a claim → "no tool ran — nothing changed".
        expect(checkReply(LIVE_2, [])).toMatchObject({ ok: false, kind: 'no-work-claim' });
        expect(checkReply('Creating and opening X now.', [])).toMatchObject({ ok: false, kind: 'no-work-claim' });
    });

    it('the loop holds it back and sends it to act (no personality switch in the loop: Pyotr and plain AD alike)', async () => {
        const r = await loop([LIVE_1, action('createProject', { name: 'Ship Test 3' }), 'Ship Test 3 is open.']);
        expect(ran).toEqual(['createProject']);
        expect(r.turns.some((t) => !t.hidden && t.content === LIVE_1)).toBe(false);
        expect(r.turns.some((t) => t.hidden && t.role === 'user' && /promise|never started|no tool/i.test(t.content))).toBe(true);
        // The loop and the honesty check never read the personality: one rule for every character.
        for (const f of ['src/lib/assistant-director/ad-loop.ts', 'src/lib/assistant-director/ad-honesty.ts']) {
            expect(src(f)).not.toMatch(/persona|ad-persona-character|activeCharacterId|pyotr/i);
        }
    });
});

describe('AD-F5 · the ask card: words before it never say it is happening now', () => {
    it('the live shape: the action IS in the reply, createProject asks first, the loop stops on the card', async () => {
        exec.mode = 'ask';
        const r = await loop([`${LIVE_1}\n${action('createProject', { name: 'Ship Test 3' })}`]);
        expect(r.stop).toBe('needs-approval');
        // FIX R1 (KC13-1): the loop itself holds the "…now" line before the card (state: the card waits) — the chat gets none
        expect(r.approvals).toEqual([{ tool: 'createProject', lead: '' }]);
        expect(r.turns.some((t) => t.step && /held back words beside the card/.test(t.step) && t.stepDetail?.includes(LIVE_1))).toBe(true);
        expect(ran).toEqual([]); // nothing ran: it waits for the OK
    });

    it('askLeadIn holds back the "…now" line (nothing runs until the OK) and keeps the rest', () => {
        const prompt = 'Make a new project "Ship Test 3" and open it?';
        const a = askLeadIn(`A rooftop at night, three lean scenes. ${LIVE_1}`, prompt);
        expect(a.kept).toBe('A rooftop at night, three lean scenes.');
        expect(a.heldBack).toEqual([LIVE_1]);
        expect(a.kind).toBe('promised-before-ok');
        expect(askLeadIn(LIVE_2.split('. ')[1], prompt).heldBack.length).toBe(1);
        expect(askLeadIn('Bringing it in now…', prompt).kept).toBe('');
        expect(askLeadIn('Ahora creo el proyecto, voy a abrirlo ahora mismo.', prompt).heldBack.length).toBe(1);
        expect(askLeadIn('Je vais créer le projet maintenant.', prompt).heldBack.length).toBe(1);
    });

    it('a "done" line is still held back; a plain description and a future "I\'ll" stay', () => {
        const prompt = 'Make a picture?';
        expect(askLeadIn('I\'ve made the project.', prompt)).toMatchObject({ kept: '', kind: 'claimed-before-run' });
        const d = askLeadIn('A woman at a rain-streaked window, neon spill on her face. I\'ll make it once you say yes.', prompt);
        expect(d.heldBack).toEqual([]);
        expect(d.kind).toBeNull();
        expect(askLeadIn(prompt, prompt)).toEqual({ kept: '', heldBack: [], kind: null }); // the card already says it
    });

    it('the chat hook uses askLeadIn for the waiting card (one rule, tested here)', () => {
        const hook = src('src/lib/assistant-director/use-assistant-director.ts');
        expect(hook).toMatch(/askLeadIn\(replyText, outcome\.prompt[,)]/); // model-names-1: + pictureModelNames()
    });
});

describe('AD-F5 · voice rules: progress lines go WITH the action', () => {
    it('the shared voice rules say a progress line rides with its action block, never instead of it', () => {
        expect(PERSONALITY_VOICE_RULES).toMatch(/Progress lines while working \("Bringing it in now…"\) go WITH the step: in the same reply as its action block, never instead of it\./);
        expect(buildCharacter({ id: 'pyotr', name: 'Pyotr', notes: 'Old Moscow theatre hand.' })).toContain('never instead of it');
    });
});

describe('AD-F5 · the welcome never hides a chat', () => {
    it('an empty project with no chat → the welcome; with messages, a waiting card or work under way → the chat', () => {
        const base = { hasBrain: true, overlayMode: 'doors' as const, projectEmpty: true };
        expect(adWelcomeShows({ ...base, hasChat: false })).toBe(true);
        expect(adWelcomeShows({ ...base, hasChat: true })).toBe(false);
    });

    it('on reload, an empty project whose chat has messages is not put in the welcome posture', () => {
        useADConversationStore.setState({
            welcomedProjectId: null, overlayOpen: false, overlayMode: 'converse', activeProjectId: 'p-chat',
            byProject: { 'p-chat': [{ role: 'user', content: 'Here is my script' }, { role: 'assistant', content: 'Reading it.' }] },
            turns: [{ role: 'user', content: 'Here is my script' }, { role: 'assistant', content: 'Reading it.' }],
        });
        expect(useADConversationStore.getState().welcomeEmptyProject({ id: 'p-chat', concepts: [], scenes: [] })).toBe(false);
        expect(useADConversationStore.getState().overlayMode).toBe('converse');
        // only hidden notes / step lines → still a fresh chat → the welcome
        useADConversationStore.setState({ byProject: { 'p-new': [{ role: 'user', hidden: true, content: '[studio] x' }] } });
        expect(useADConversationStore.getState().welcomeEmptyProject({ id: 'p-new', concepts: [], scenes: [] })).toBe(true);
    });

    it('the overlay passes hasChat from the live thread (messages, the waiting card, busy, streaming)', () => {
        const o = src('src/components/assistant-director/AssistantDirectorOverlay.tsx');
        expect(o).toMatch(/adWelcomeShows\(\{ hasBrain, overlayMode, projectEmpty, hasChat \}\)/);
        expect(o).toMatch(/const hasChat = chatBlocksWelcome\(turns, \{ pending: !!pending, busy, streaming: !!streaming \}\)/);
    });
});
