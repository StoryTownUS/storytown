/* @vitest-environment jsdom */
/* LOCK — AD-FIX G3 (Klotho rerun 3, 2026-11-17), scripted brain, no paid call:
   KR3-1  a state claim with NO tool step ("Take 2 is now selected on line 23", "The Story Bible is being built… still
          reading") is held, re-asked ("run it or say it isn't done"), then the director reads "I haven't done that yet.";
          the same words after a REAL tool step pass.
   KR3-14 a reply Manners holds (only a story question) never ends the turn on nothing: re-asked once, then a plain line.
   KR3-13 before a picture/video card the AD's text is one short line — its own picture paragraph is held. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: `Take 2 is now the selected read of line 23. Checked: the line's selected read is that take.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, pictureLead, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { checkReply, saysStateNow, NOT_DONE_LINE } from '@/lib/assistant-director/ad-honesty';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function run(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    let i = 0;
    beginADMove();
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    const shown = turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
    return { turns, shown, asks: i };
}

const TAKE2 = 'Take 2 is now selected on line 23.';
const STILL = "The Story Bible is being built from the script right now — it's still reading.";

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners();
});

describe('KR3-1 — a state claim with no tool step is held', () => {
    it('the two live sentences are state claims; a past / admitted / asked one is not', () => {
        expect(saysStateNow(TAKE2)).toBe(true);
        expect(saysStateNow(STILL)).toBe(true);
        expect(saysStateNow("I've sent it to Muybridge.")).toBe(true);
        expect(saysStateNow('The picture is ready.')).toBe(true);
        expect(saysStateNow('Take 2 is not selected yet.')).toBe(false);
        expect(saysStateNow('Take 2 was already selected earlier.')).toBe(false);
        expect(saysStateNow('Want me to make take 2 the selected one?')).toBe(false);
    });
    it('checkReply: held with no tool step; passes after a real tool step; "still reading" passes while a job runs', () => {
        for (const s of [TAKE2, STILL]) {
            const v = checkReply(s, []);
            expect(v.ok).toBe(false);
            expect(v.ok === false && v.kind === 'no-work-claim' && v.stateClaim).toBe(true);
        }
        expect(checkReply(TAKE2, [{ tool: 'pickLineRead', ok: true, message: 'Take 2 is now the selected read.' }]).ok).toBe(true);
        expect(checkReply(STILL, [], undefined, { gpuRented: false, unreadReds: [], jobs: ['Script read'] }).ok).toBe(true);
    });
    it('"Pick take 2." answered with the claim and no tool → re-asked in-loop; the 2nd miss shows "I haven\'t done that yet."', async () => {
        const { turns, shown, asks } = await run('Pick take 2.', [TAKE2, TAKE2]);
        expect(asks).toBe(2);
        expect(turns.some((t) => t.hidden && t.role === 'user' && t.content.includes(`You claimed "${TAKE2}" but ran no tool — run it or say it isn't done`))).toBe(true);
        expect(shown).toEqual([NOT_DONE_LINE]);
        expect(shown.join('\n')).not.toContain('now selected');
    });
    it('the "still reading" claim is held the same way', async () => {
        const { shown } = await run('Where are we with the Story Bible?', [STILL, STILL]); // FIX R1: a "needs a picture" question now gets the free read first
        expect(shown).toEqual([NOT_DONE_LINE]);
    });
    it('re-asked, the brain runs the tool → the same true sentence after the real step is shown', async () => {
        const { shown } = await run('Pick take 2.', [TAKE2, action('pickLineRead', { line: 23, take: 2 }), TAKE2]);
        expect(ran).toEqual(['pickLineRead']);
        expect(shown).toContain(TAKE2);
        expect(shown).not.toContain(NOT_DONE_LINE);
    });
});

describe('KR3-14 — a held reply never ends the turn on nothing', () => {
    const Q = 'What does the Conductor believe about himself that isn\'t true?';
    it('only a story question before the job → re-asked once with the reason; the answer is shown', async () => {
        const { turns, shown, asks } = await run('Make the Story Bible picture for the CONDUCTOR.', [Q, 'I need the card first — which Bible card is the Conductor?']);
        expect(asks).toBe(2);
        expect(turns.some((t) => t.hidden && t.content.startsWith('[manners]'))).toBe(true);
        expect(shown).toEqual(['I need the card first — which Bible card is the Conductor?']);
    });
    it('the re-ask is a story question again → the director reads the plain line, never an empty turn', async () => {
        const { shown } = await run('Make the Story Bible picture for the CONDUCTOR.', [Q, Q]);
        expect(shown).toEqual([NOT_DONE_LINE]);
    });
    it('honesty held, then the brain came back EMPTY → the plain line, never an empty turn', async () => {
        const { shown } = await run('Pick take 2.', [TAKE2, '']);
        expect(shown).toEqual([NOT_DONE_LINE]);
    });
});

describe('KR3-13 — one short line before a picture card', () => {
    const PARA = 'A conductor alone in a glorious symphony hall, lit from above like a figure in a painting—wise, still, utterly present. The light catches silver in his hair.';
    it('pictureLead: a paragraph is held; one short line stays; other tools untouched', () => {
        expect(pictureLead('makeBiblePicture', PARA)).toEqual({ text: '', cut: PARA });
        expect(pictureLead('makeShotPicture', "Shot 1A's storyboard picture, smallest size.  A wide shot of the hall, the orchestra seated in sections.").text)
            .toBe("Shot 1A's storyboard picture, smallest size.");
        expect(pictureLead('makeShotPicture', "I'll make shot 1A's picture at smallest size.")).toEqual({ text: "I'll make shot 1A's picture at smallest size.", cut: '' });
        expect(pictureLead('generateVideo', PARA).text).toBe('');
        expect(pictureLead('renameTrack', PARA)).toEqual({ text: PARA, cut: '' });
    });
    it('in the loop: the paragraph before makeBiblePicture is never shown; a Picture talk step says why', async () => {
        const { turns, shown } = await run('Make the CONDUCTOR picture, smallest size.', [PARA + '\n\n' + action('makeBiblePicture', { cardId: 'conductor', mode: 'smallest' }), 'Made.']);
        expect(ran).toEqual(['makeBiblePicture']);
        expect(shown.join('\n')).not.toContain('silver in his hair');
        expect(turns.some((t) => t.step?.startsWith('Picture talk · held back'))).toBe(true);
    });
});
