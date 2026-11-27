/**
 * AD-F17 (hole #46, live run 3): the director asked for two things ("Expand all round, then rename the three
 * layers"). The AD did the Expand, said "Next I would rename the three layers." and STOPPED — no tool, no question —
 * until asked again. "I would" is not a promise to the honesty check, and there was no planJob plan, so nothing
 * sent it back. The loop now treats an announced next step with no action and no question as unfinished work:
 * it sends the reply back (hidden) once or twice so the AD carries on in the same turn. A paid step still asks
 * first: the AD calls it and the app's own OK card comes up (the executor's gate, unchanged).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
const PAID = new Set(['generateImage']);
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string; args?: Record<string, unknown> }) => {
        if (PAID.has(call.tool)) {
            return { status: 'needs-approval', call, tool: { key: call.tool, label: call.tool }, prompt: 'Make the picture?' };
        }
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: PAID.has(name) ? 'costly' : 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));

import { runADLoop, announcedNextStep, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';

const action = (tool: string, args: Record<string, unknown> = {}) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
const LIVE_STOP = 'Expanded the picture all round. Next I would rename the three layers.';

async function run(said: string, replies: string[]) {
    const move = beginADMove();
    const turns: ADLoopTurn[] = [{ role: 'user', content: said }];
    let i = 0;
    let approvals = 0;
    const stop = await runADLoop({
        askModel: async () => replies[Math.min(i++, replies.length - 1)],
        addTurn: (t) => { turns.push(t); },
        onApproval: () => { approvals += 1; },
        getTurns: () => turns,
    });
    endADMove();
    void move;
    return {
        stop, turns, asked: i, approvals,
        notes: turns.filter((t) => t.hidden && t.role === 'user' && /\[studio:continue\]/.test(t.content)).map((t) => t.content),
        shown: turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content),
    };
}

describe('AD-F17 · finish every part of the ask', () => {
    beforeEach(() => { ran.length = 0; __resetADJobs(); });

    it('two-part request: both tools are called in ONE turn (the live stop is sent back, not shown)', async () => {
        const r = await run('Expand all round, then rename the three layers.', [
            action('expandPicture'),
            LIVE_STOP,
            action('renameBinItem', { id: 'ba-1', name: 'Sky' }),
            'Expanded all round and renamed the three layers.',
        ]);
        expect(ran).toEqual(['expandPicture', 'renameBinItem']);
        expect(r.stop).toBe('talked');
        expect(r.notes).toHaveLength(1);
        expect(r.notes[0]).toMatch(/rename the three layers/);
        expect(r.shown).not.toContain(LIVE_STOP); // held back, never shown
        expect(r.shown.at(-1)).toBe('Expanded all round and renamed the three layers.');
        expect(r.turns.some((t) => t.step && /next step/i.test(t.step))).toBe(true); // visible in Show work
    });

    it('paid second part: the AD calls it and the app ASKS first (no money spent without the OK)', async () => {
        const r = await run('Rename the layers, then a new picture of Sal in the rain.', [
            action('renameBinItem', { id: 'ba-1', name: 'Sky' }),
            'Renamed the layers. Next I would make the new picture of Sal in the rain.',
            action('generateImage', { prompt: 'Sal in the rain' }),
        ]);
        expect(ran).toEqual(['renameBinItem']);
        expect(r.stop).toBe('needs-approval');
        expect(r.approvals).toBe(1);
        expect(r.notes[0]).toMatch(/costs money.*asks the director/i);
    });

    it('a question to the director goes straight through (ends the turn on purpose)', async () => {
        const r = await run('Expand all round, then rename the layers.', [
            action('expandPicture'),
            'Expanded all round. Next I would rename the layers — which names do you want?',
        ]);
        expect(r.notes).toEqual([]);
        expect(r.asked).toBe(2);
    });

    it('sends back at most twice, then lets the reply through (never an endless loop)', async () => {
        const r = await run('Expand all round, then rename the layers.', [action('expandPicture'), LIVE_STOP]);
        expect(r.notes).toHaveLength(2);
        expect(r.asked).toBe(4);
        expect(r.shown.at(-1)).toBe(LIVE_STOP);
    });

    it('a finished reply with no next step ends the turn as before', async () => {
        const r = await run('Expand all round.', [action('expandPicture'), 'Expanded the picture all round.']);
        expect(r.notes).toEqual([]);
        expect(r.asked).toBe(2);
    });

    it('a three-part read ("Now sound…" after two reads) carries on to the third in the SAME turn', async () => {
        const r = await run('List every video, picture and sound model.', [
            action('listModels', { medium: 'video' }),
            action('listModels', { medium: 'picture' }),
            'Read the video and picture shelves. Now sound…',
            action('listModels', { medium: 'sound' }),
            'Here are all three shelves: …',
        ]);
        expect(ran).toEqual(['listModels', 'listModels', 'listModels']);
        expect(r.stop).toBe('talked');
        expect(r.notes).toHaveLength(1);
        expect(r.notes[0]).toMatch(/\("sound"\)/);
        expect(r.shown.at(-1)).toBe('Here are all three shelves: …');
        expect(r.shown).not.toContain('Read the video and picture shelves. Now sound…');
    });
});

describe('announcedNextStep (what counts as "said the next step and stopped")', () => {
    it.each([
        ['Next I would rename the three layers.', 'rename the three layers'],
        ['Next, I’d rename the three layers.', 'rename the three layers'],
        ['Then I would like to rename the layers.', 'rename the layers'],
        ['After that I can rename the three layers.', 'rename the three layers'],
        ['The next step is to rename the three layers.', 'rename the three layers'],
        ['Next up: renaming the three layers.', 'renaming the three layers'],
        ['Luego renombraría las tres capas.', 'renombraría las tres capas'],
        // Axon's grid check 2026-11-07: it read video + pictures, said this and ended the turn
        ['Read the video and picture shelves. Now sound…', 'sound'],
        ['Now the sound shelf...', 'the sound shelf'],
        ['Now I will read the sound shelf.', 'read the sound shelf'],
    ])('%s → %s', (text, what) => {
        expect(announcedNextStep(text)).toBe(what);
    });
    it.each([
        'Expanded the picture all round.',
        'Next I would suggest a darker sky.',
        'Next I would be happy to help with the sound.',
        'Next I would rename the layers, if you want.',
        'I would rename the layers next time.',
        'Next time you open it, the layers are there.',
        'Now the sky is darker.',
        'Now I have all three shelves.',
        'Now it is done…',
        'Now, which shelf first…?',
    ])('not a next step: %s', (text) => {
        expect(announcedNextStep(text)).toBeNull();
    });
});
