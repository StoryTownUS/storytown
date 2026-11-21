/**
 * Owner 2026-10-30: "the AD needs to say it… bring it to the attention of the user, and if the user says yes
 * redo it" + "looking at the image must be a real step". The APP runs the look (not the AD's choice), the AD
 * says what's wrong, then the app puts up one Redo card per wrong picture — never pre-approved.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: Array<{ tool: string; args: Record<string, unknown>; opts?: unknown }> = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string; args: Record<string, unknown> }, opts?: unknown) => {
        calls.push({ tool: call.tool, args: call.args, opts });
        if (call.tool === 'bibleStatus') return { status: 'done', result: { ok: true, message: 'West: does NOT match.', data: { look: true, redoOffer: [
            { call: { tool: 'makeBiblePicture', args: { location: 'loc', side: 'west' } }, lead: 'The West wall doesn\'t match the main picture: curved booth. Redo it?' },
            { call: { tool: 'makeBiblePicture', args: { location: 'loc', side: 'north' } }, lead: 'The North wall doesn\'t match. Redo it?' },
        ] } } };
        return { status: 'needs-approval', tool: call.tool, args: call.args, prompt: 'Make it?' };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: name.startsWith('make') ? 'costly' : 'read' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/stores/project-store', () => ({ useProjectStore: { getState: () => ({ project: { bibleEntities: [
    { id: 'loc', name: "Rosie's Diner", type: 'location' },
    { id: 'maya', name: 'Maya', type: 'character' },
] } }) } }));

import { runADLoop, clearRedoOffers, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';

async function ask(director: string, replies: string[]) {
    const leads: string[] = []; let asked = 0;
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    const stop = await runADLoop({
        askModel: async () => replies[Math.min(asked++, replies.length - 1)],
        addTurn: (t) => { turns.push(t); }, onApproval: (_o, lead) => { leads.push(lead); }, getTurns: () => turns,
    });
    return { stop, leads, asked, turns };
}

describe('looking is a real step; wrong pictures get a Redo card', () => {
    beforeEach(() => { calls.length = 0; clearRedoOffers(); });

    const LOOK = '```ad-action\n' + JSON.stringify({ tool: 'bibleStatus', args: { lookAtAll: 'yes' } }) + '\n```';
    it('"do the walls match?" → the AD\'s own look (for the director\'s ask) → its words, then the app\'s Redo card', async () => {
        const r = await ask("Do Rosie's Diner's walls match the main picture?", ['Looking. ' + LOOK, 'No — the West wall has a curved booth.']);
        expect(calls[0]).toMatchObject({ tool: 'bibleStatus', args: { lookAtAll: 'yes' } });
        expect(r.stop).toBe('needs-approval');
        expect(r.turns.some((t) => t.role === 'assistant' && /curved booth/.test(t.content))).toBe(true);
        expect(r.leads[0]).toMatch(/West wall doesn't match the main picture: curved booth\. Redo it\?/);
        expect(calls.find((c) => c.tool === 'makeBiblePicture')?.opts).toEqual({ mustAsk: true }); // never pre-approved
    });

    it('H-RT-16: the app never starts a paid look from words — not the director\'s, not the AD\'s verdict', async () => {
        await ask("Do Rosie's Diner's walls match? Check continuity.", ['All four walls match the main picture; continuity is consistent.']);
        expect(calls.length).toBe(0);
    });

    it('after the director answers one card, the next wrong picture is offered before the model is asked', async () => {
        await ask('Do the walls match?', [LOOK, 'West is wrong.']);
        const leads: string[] = []; let asked = 0;
        await runADLoop({ askModel: async () => { asked++; return 'Done.'; }, addTurn: () => {}, onApproval: (_o, lead) => { leads.push(lead); } });
        expect(leads[0]).toMatch(/North wall/);
        expect(asked).toBe(0);
    });

    it('a wrong picture is never redone without the director\'s yes — not even after an opening "go ahead" (live: 9 pictures, none asked)', async () => {
        const redo = '```ad-action\n' + JSON.stringify({ tool: 'makeBiblePicture', args: { location: 'loc', side: 'west' } }) + '\n```';
        const r = await ask('Do the walls match? Go ahead and fix them.', [LOOK, 'West is wrong — redoing it now. ' + redo]);
        expect(r.stop).toBe('needs-approval');
        expect(r.leads[0]).toMatch(/West wall .*Redo it\?/);
        expect(calls.filter((c) => c.tool === 'makeBiblePicture').every((c) => (c.opts as { mustAsk?: boolean })?.mustAsk === true)).toBe(true);
    });
});
