/**
 * Live 2026-11-10 (Maya Test, Muybridge): the AD's private thinking showed as its REPLY bubble and nothing ran;
 * asked again it said "Three canvas moves: …" and stopped with no tool and no heads-up.
 * Now: thinking → the "Thought" row's detail only (Show work steps); a thought-only or plan-only turn is sent back
 * to act, and the app's "said it would do that but never started" heads-up ends it if the AD still doesn't.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));

import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { splitThinking } from '@/lib/assistant-director/ad-thinking';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';

const ASK = "On the Muybridge canvas: duplicate the 'Nano Banana 2 — A quiet empty roadside diner' card, then add a sticky note that says 'Check the neon colour', then delete the duplicate you made (keep the original). Go ahead without asking, then tell me what you checked.";
const LEAK = 'Three clean canvas moves: copy the diner card, add the note, then remove only that copy and verify the original remains. keeping original. (keeping original is a given, but could mention). Use name exact maybe output truncated but user exact. plan steps. Then subsequent studio. Need action block last. We must ensure one short line preference. Could say "I\'ll..." plus action. Then duplicate. Since 2+ change steps planJob first. Let\'s emit.';
const action = (tool: string) => '```ad-action\n' + JSON.stringify({ tool, args: {} }) + '\n```';

async function run(replies: string[]) {
    beginADMove();
    const turns: ADLoopTurn[] = [{ role: 'user', content: ASK }];
    let i = 0;
    const stop = await runADLoop({
        askModel: async () => replies[Math.min(i++, replies.length - 1)],
        addTurn: (t) => { turns.push(t); },
        onApproval: () => {},
        getTurns: () => turns,
    });
    endADMove();
    return {
        stop, turns,
        shown: turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content),
        thoughts: turns.filter((t) => t.step && /^Thought/.test(t.step)),
    };
}

describe('AD thinking never becomes the reply', () => {
    beforeEach(() => { ran.length = 0; __resetADJobs(); });

    it('the exact leaked text is thinking, not a reply', () => {
        expect(splitThinking(LEAK)).toEqual({ thinking: LEAK, said: '' });
    });

    it('tagged thinking (<think>, gpt-oss analysis channel) goes to the Thought row; the action block stays', () => {
        const a = splitThinking(`<think>plan it</think>Copying the card.\n${action('duplicateCanvasCard')}`);
        expect(a.thinking).toBe('plan it');
        expect(a.said).toMatch(/^Copying the card\.\n```ad-action/);
        const b = splitThinking('<|channel|>analysis<|message|>We need to copy.<|end|><|start|>assistant<|channel|>final<|message|>Copied.');
        expect(b).toEqual({ thinking: 'We need to copy.', said: 'Copied.' });
        const c = splitThinking(`${LEAK}\n${action('planJob')}`);
        expect(c.said).toBe(action('planJob'));
    });

    it('a normal reply is untouched', () => {
        const r = 'Three moves done: copied the diner card, added the note, removed the copy. The original is still there.';
        expect(splitThinking(r)).toEqual({ thinking: '', said: r });
    });

    it('case 1 — the leak as the model reply: never shown, Thought row holds it, sent back, then it acts', async () => {
        const r = await run([LEAK, action('duplicateCanvasCard'), 'Copied the diner card; the original is still there.']);
        expect(r.shown.join('\n')).not.toMatch(/action block|planJob|Let's emit/);
        expect(r.thoughts[0].stepDetail).toBe(LEAK); // visible ONLY in Show work steps
        expect(ran).toEqual(['duplicateCanvasCard']);
        expect(r.turns.some((t) => t.hidden && t.role === 'user' && /called no tool/.test(t.content))).toBe(true);
    });

    it('case 1 twice: the app says the AD never started (never silence, never the thinking)', async () => {
        const r = await run([LEAK]);
        expect(ran).toEqual([]);
        expect(r.shown).toEqual(['Heads-up from the app: the AD said it would do that but never started. Please ask again.']);
    });

    it('case 2 — "Three canvas moves: …" with no tool: sent back, then the heads-up', async () => {
        const PLAN = 'Three canvas moves: copy the diner card, add the note, then remove only that copy.';
        const r = await run([PLAN]);
        expect(ran).toEqual([]);
        expect(r.shown).not.toContain(PLAN);
        expect(r.shown.at(-1)).toMatch(/said it would do that but never started/);
    });
});
