/**
 * Maya test hole #7 (seen 4x, 2026-10-30): the AD planned "Sal, Deke, Maya, Walt, June", then replied with a
 * DESCRIPTION ("Sal first: a heavyset bald cook…") and no action. No promise words, so the honesty check passed
 * it and the turn ended with every planned step "not started". The loop now sends it back to run the next step.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => { ran.push(call.tool); return { status: 'done', result: { ok: true, message: 'Made it.' } }; }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));

import { runADLoop, nextNotStarted, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { planJobFor, jobOf, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';

const action = (tool: string) => '```ad-action\n' + JSON.stringify({ tool, args: {} }) + '\n```';
const LIVE_STALL = 'Sal first: a clearly human, heavyset bald cook in his fifties with a grey moustache, white T-shirt, white apron, and paper cook’s cap.';

async function run(replies: string[], plan = true) {
    const move = beginADMove();
    if (plan) planJobFor(move, [{ tool: 'makeBiblePicture', what: 'make Sal' }, { tool: 'makeBiblePicture', what: 'make Deke' }]);
    const turns: ADLoopTurn[] = [{ role: 'user', content: 'Make Sal and Deke.' }];
    let i = 0;
    await runADLoop({
        askModel: async () => replies[Math.min(i++, replies.length - 1)],
        addTurn: (t) => { turns.push(t); },
        onApproval: () => {},
        getTurns: () => turns,
    });
    endADMove();
    return { turns, asked: i, notes: turns.filter((t) => t.hidden && t.role === 'user' && /next step has not started/.test(t.content)).map((t) => t.content) };
}

describe('plan follow-through (hole #7)', () => {
    beforeEach(() => { ran.length = 0; __resetADJobs(); });

    it('the live stall: a description with no action is sent back, and the AD then runs the step', async () => {
        const r = await run([LIVE_STALL, action('makeBiblePicture'), 'Sal is made.']);
        expect(r.notes[0]).toMatch(/next step has not started: "make Sal"/);
        expect(ran).toEqual(['makeBiblePicture']);
        expect(r.turns.some((t) => !t.hidden && t.content === LIVE_STALL)).toBe(false); // held back, never shown
    });

    it('sends back at most twice, then lets the reply through (no endless loop)', async () => {
        const r = await run([LIVE_STALL]);
        expect(r.notes.filter((n) => /next step has not started/.test(n)).length).toBe(2);
        expect(r.asked).toBe(3);
    });

    it('a question to the director always goes through', async () => {
        const r = await run(['Before I start: should Sal wear the cap?']);
        expect(r.notes).toEqual([]);
        expect(r.asked).toBe(1);
    });

    it('no plan → no send-back', async () => {
        const r = await run([LIVE_STALL], false);
        expect(r.notes).toEqual([]);
    });

    it('a step waiting for the director\'s OK is not a stall', () => {
        planJobFor(99, [{ tool: 'makeBiblePicture', what: 'make Sal' }]);
        jobOf(99)!.steps[0].state = 'waiting-for-ok';
        expect(nextNotStarted(jobOf(99))).toBeNull();
    });
});

import { directorAskedFor } from '@/lib/assistant-director/ad-loop';
describe('the director\'s own "go" is the OK (owner 2026-10-30)', () => {
    beforeEach(() => { __resetADJobs(); });
    const withPlan = (words: string) => {
        const move = beginADMove();
        planJobFor(move, [{ tool: 'makeBiblePicture', what: 'make Sal' }]);
        const r = (tool: string) => directorAskedFor([{ role: 'user', content: words }], tool);
        return { r, end: () => endADMove() };
    };
    it('"Make Sal, Deke… go ahead" + planned step → no second button', () => {
        const t = withPlan('Make the five people now, go ahead.'); expect(t.r('makeBiblePicture')).toBe(true); t.end();
    });
    it('a step that is not in the plan still asks', () => {
        const t = withPlan('Go ahead.'); expect(t.r('makeShotVideo')).toBe(false); t.end();
    });
    it('no plan declared → the go still counts', () => {
        expect(directorAskedFor([{ role: 'user', content: 'Remake all five people now. Go ahead.' }], 'makeBiblePicture')).toBe(true);
    });
    it('a question is not a go', () => {
        const t = withPlan('What would Sal look like if we make him older?'); expect(t.r('makeBiblePicture')).toBe(false); t.end();
    });
});
