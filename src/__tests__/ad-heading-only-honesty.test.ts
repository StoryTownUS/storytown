/* L-3 (live 2026-11-23): "write this screenplay into the Write page" → the AD ran only addScene (the HEADING) and said
   "Done. The screenplay is in the Write page"; the honesty check passed it. Now: addScene says plainly only the heading
   went in, points to writeSceneLines / importScreenplay, and the ONE honesty check holds "the screenplay is in". */
import { describe, it, expect } from 'vitest';
import { checkReply, saysScriptWordsIn, type ADReceipt } from '@/lib/assistant-director/ad-honesty';
import { getADTool } from '@/lib/assistant-director/ad-tools';

const heading: ADReceipt = { tool: 'addScene', ok: true, message: 'Added only the scene heading "INT. LEO\'S ROOM - NIGHT" at the end of the script (Write) — no action or dialogue lines are under it yet.' };
const lines: ADReceipt = { tool: 'writeSceneLines', ok: true, message: 'Wrote 12 line(s) under "INT. LEO\'S ROOM - NIGHT".' };

describe('L-3 — a heading is not the screenplay', () => {
    it('heading only + "The screenplay is in the Write page" → held, with the plain fact', () => {
        const v = checkReply('Done. The screenplay is in the Write page.', [heading]);
        expect(v.ok).toBe(false);
        if (!v.ok) { expect(v.kind).toBe('not-in-app'); expect(v.fact).toMatch(/only the scene heading/); }
    });
    it('heading + its lines → the same words pass; saying only the heading is in passes', () => {
        expect(checkReply('Done. The screenplay is in the Write page.', [heading, lines]).ok).toBe(true);
        expect(checkReply('I added the scene heading; no lines are under it yet.', [heading]).ok).toBe(true);
    });
    it('the words rule', () => {
        expect(saysScriptWordsIn('The screenplay is in the Write page.')).toBe(true);
        expect(saysScriptWordsIn('I wrote the dialogue for Leo.')).toBe(true);
        expect(saysScriptWordsIn('Added scene "INT. LEO\'S ROOM - NIGHT" to the script.')).toBe(false);
    });
    it('addScene says only the heading, and points to writeSceneLines + importScreenplay', async () => {
        const t = getADTool('addScene')!;
        expect(t.description).toMatch(/ONLY the heading/);
        expect(t.description).toMatch(/writeSceneLines/);
        expect(t.description).toMatch(/importScreenplay/);
    });
});
