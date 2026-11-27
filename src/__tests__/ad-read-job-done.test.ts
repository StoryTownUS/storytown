/* @vitest-environment jsdom */
/* L-4 (live 2026-11-23): "Read the Leo and Witch cards." → 4 read steps worked, the honesty check passed, then the app
   appended "I didn't get that done — say it again…". A READ job done by read tools is done. A make job answered
   with only a read is still re-asked (KR-7). Scripted brain, no paid call. */
import { describe, it, expect, vi } from 'vitest';

const ran: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: 'Leo: age 10, rocket pyjamas. Witch: 60s, pointy hat.' } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible', reads: true }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, DIDNT_GET_IT_LINE, asksOnlyToRead, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';

const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function run(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    let i = 0;
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    return { shown: turns.slice(1).filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content), asks: i };
}

describe('L-4 — a done read job never gets "I didn\'t get that done"', () => {
    it('read the cards → reads ran → the answer, no false line, no re-ask', async () => {
        const r = await run('Read the Leo and Witch cards.', [action('readBibleEntry', { name: 'Leo' }), 'Leo is 10 and wears rocket pyjamas; the Witch is in her 60s with a pointy hat.']);
        expect(ran).toEqual(['readBibleEntry']);
        expect(r.shown).not.toContain(DIDNT_GET_IT_LINE);
        expect(r.asks).toBe(2);
    });
    it('which asks are only reads', () => {
        expect(asksOnlyToRead('Read the Leo and Witch cards.')).toBe(true);
        expect(asksOnlyToRead('Read the screenplay again.')).toBe(false);
        expect(asksOnlyToRead('Read line 23 aloud.')).toBe(false);
        expect(asksOnlyToRead('Read the card. Make the picture.')).toBe(false);
    });
});
