/* LOCK (owner 2026-11-11): "The AD has a personality — it talks, remembers, brings things up. That stays.
   It may NOT change anything in the app without being asked or approved."
   LOCKS.md row "The AD talks freely but changes only on request/approval". Guards:
     1. production-book notes only on "note it" / "remember" (or a yes to an offered note) — H-RUN-34;
     2. "show me first" / "wait" / "don't do it yet" beats Smart mode's cap pre-approval; no claimed Go ahead — H-RUN-80;
     3. a change outside the call's scope is flagged loudly, with ONE Undo — H-RUN-21/23/29/37/45/89;
     4. story questions stay, but never before the job, never twice per project, none after "no questions" — H-RUN-2;
     5. clutter: thinking never in the reply (H-RUN-49), an idea names its source (H-RUN-14). */
import { describe, it, expect, beforeEach } from 'vitest';
import { asksForBook, approvesOfferedNote, markBookWanted, __resetBookFiling } from '@/lib/assistant-director/ad-notebook-filing';
import { rememberInProductionBook } from '@/lib/assistant-director/ad-notebook-tools';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { costlyGate, withUnasked } from '@/lib/assistant-director/ad-executor';
import { askedToSeeFirst, directorMessages, recordStep, unaskedLine } from '@/lib/assistant-director/ad-loop';
import { checkReply } from '@/lib/assistant-director/ad-honesty';
import { worldOf, diffWorld, unasked, changeWords, snapshotWorld } from '@/lib/assistant-director/ad-world';
import { gateStoryQuestions, isStoryQuestion, __resetManners } from '@/lib/assistant-director/ad-manners';
import { splitThinking } from '@/lib/assistant-director/ad-thinking';
import { AD_OPERATIONS } from '@/lib/assistant-director/ad-persona-operations';
import { useProjectStore } from '@/stores/project-store';

describe('1 · production-book notes only when asked (H-RUN-34)', () => {
    beforeEach(() => __resetBookFiling());
    it('"note it" / "remember" ask; a make, a setting or "don\'t note it" do not', () => {
        expect(asksForBook('Note it in the production book: Sal is 60.')).toBe(true);
        expect(asksForBook('Remember that Maya never smiles.')).toBe(true);
        expect(asksForBook('Make shot 2 a close-up.')).toBe(false);
        expect(asksForBook('Set the frame to 16:9.')).toBe(false);
        expect(asksForBook("Don't note it, just change it.")).toBe(false);
    });
    it('a yes to a note the AD offered counts; a yes to anything else does not', () => {
        expect(approvesOfferedNote('yes', 'Done. Want me to note 16:9 in the production book?')).toBe(true);
        expect(approvesOfferedNote('yes please', 'Want a second take?')).toBe(false);
        expect(approvesOfferedNote('make it wider', 'Want me to note that?')).toBe(false);
    });
    it('inside an AD move the book tool refuses unless the director asked', async () => {
        beginADMove();
        try {
            const r = await rememberInProductionBook.run({ text: 'Frame: 16:9.' });
            expect(r.ok).toBe(false);
            expect(r.message).toMatch(/only when the director asks/);
        } finally { endADMove(); }
    });
    it('the asked case passes the gate (the save itself is the notebook store\'s job)', async () => {
        const move = beginADMove();
        try {
            markBookWanted(move);
            const r = await rememberInProductionBook.run({ text: 'Frame: 16:9.' });
            expect(r.message).not.toMatch(/only when the director asks/);
        } finally { endADMove(); }
    });
});

describe('2 · "show me first" beats the cap; no claimed Go ahead (H-RUN-80)', () => {
    const fits = { kind: 'fits', estimateUsd: 0.5, capUsd: 5, remainingUsd: 4, spentUsd: 1, withinLine: 'Within your budget', overPrompt: '' } as never;
    it('Smart mode: a cap that fits pre-approves only when the director did not ask to see it first', () => {
        expect('run' in costlyGate(fits, 'smart', true, () => 'Make it?', false)).toBe(true);
        expect('ask' in costlyGate(fits, 'smart', true, () => 'Make it?', true)).toBe(true);
    });
    it.each([
        'Show me the engine, provider, size and price BEFORE making it.',
        'Wait for my click.',
        'wait, let me see the card',
        "Don't do it yet.",
        'Ask me first.',
        'Hold on — show me the card.',
    ])('"%s" = show first', (w) => expect(askedToSeeFirst(w)).toBe(true));
    it('"go ahead and make it" is not a show-first', () => expect(askedToSeeFirst('Go ahead and make it.')).toBe(false));
    it('it still holds when the director\'s next message only answered a question (last two messages)', () => {
        const turns = [
            { role: 'user' as const, content: 'Make shot 1 with Seedance — show me the card first.' },
            { role: 'assistant' as const, content: 'Which shape, 16:9 or 9:16?' },
            { role: 'user' as const, content: '16:9' },
        ];
        expect(directorMessages(turns, 2).some(askedToSeeFirst)).toBe(true);
    });
    it('"Go ahead received" with nothing run (the card is waiting) is held back', () => {
        const v = checkReply('Go ahead received — making shot 1 now.', []);
        expect(v.ok).toBe(false);
        expect(!v.ok && v.kind).toBe('false-approval');
    });
});

describe('3 · a change outside the request is flagged, with ONE Undo', () => {
    const row = (id: string, sceneId: string, extra: Record<string, unknown> = {}) => ({ id, sceneId, ...extra });
    it('a camera change that loses another shot names the lost shot (H-RUN-23)', () => {
        const before = worldOf({ project: { shotRows: [row('2B', 'S2'), row('2D', 'S2', { shotFraming: 'CU' })] } });
        const after = worldOf({ project: { shotRows: [row('2B', 'S2', { angle: 'low' })] } });
        expect(unasked(diffWorld(before, after), new Set(['2B'])).map(changeWords)).toEqual(['the storyboard shot 2D was removed']);
    });
    // H-RUN-29 (a camera link inside the named shot's own move record) is fixed at the source: ad-unasked-coverage.test.ts.
    it('a new script line or track the call never named is flagged (H-RUN-21/37); other additions are the product', () => {
        const d1 = diffWorld(worldOf({ script: { lines: [{ id: 'l1' }] } }), worldOf({ script: { lines: [{ id: 'l1' }, { id: 'l2' }] } }));
        expect(unasked(d1, new Set()).map(changeWords)).toEqual(['the script line l2 was added']);
        const d2 = diffWorld(worldOf({ timeline: { tracks: [{ id: 'V1' }] } }), worldOf({ timeline: { tracks: [{ id: 'V1' }, { id: 'V5' }] } }));
        expect(unasked(d2, new Set()).map(changeWords)).toEqual(['the timeline track V5 was added']);
        expect(unasked(d2, new Set(), (k) => /^timeline\.tracks/.test(k))).toEqual([]); // addTrack's own product
        const d3 = diffWorld(worldOf({ timeline: { clips: [{ id: 'c1' }] } }), worldOf({ timeline: { clips: [{ id: 'c1' }, { id: 'c2' }] } }));
        expect(unasked(d3, new Set())).toEqual([]);
    });
    it('the executor puts the unasked change on the result; the loop shows it loudly with an Undo', async () => {
        useProjectStore.getState().newProject('Manners');
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, shotRows: [row('A', 'S1'), row('B', 'S1')] as never } });
        const before = await snapshotWorld();
        useProjectStore.setState({ project: { ...useProjectStore.getState().project!, shotRows: [row('A', 'S1', { shotFraming: 'CU' })] as never } });
        const r = await withUnasked('setShotCamera', { shotId: 'A' }, { ok: true, message: 'Shot A is a close-up.' }, before);
        expect(r.unasked).toMatch(/1 storyboard shot removed/); // Step 3b: plain words, no ids in the chat
        expect(r.message).toMatch(/⚠ Check this:/);
        const turns: Record<string, unknown>[] = [];
        recordStep({ addTurn: (t) => turns.push(t as never) }, { tool: 'setShotCamera', args: { shotId: 'A' } }, r);
        const loud = turns.find((t) => t.undoOffer);
        expect(loud).toMatchObject({ appLine: true, undoOffer: true, step: unaskedLine(r.unasked!) });
        expect(turns.filter((t) => t.undoOffer)).toHaveLength(1);
    });
    it('the house rules tell every AD to talk freely but change only on request', () => {
        expect(AD_OPERATIONS).toMatch(/Talk freely; change only what the director asked for or approved/);
    });
});

describe('4 · story questions: personality, with manners (H-RUN-2)', () => {
    beforeEach(() => __resetManners());
    const Q = "What does Maya believe about herself that isn't true?";
    const ctx = (over: Partial<Parameters<typeof gateStoryQuestions>[1]> = {}) => ({ projectId: 'p1', directorWords: 'Import this script.', beforeJob: false, ...over });
    it('a story question is a story question; an offer is not', () => {
        expect(isStoryQuestion(Q)).toBe(true);
        expect(isStoryQuestion('Want me to make the close-up next?')).toBe(false);
    });
    it('after the job: kept once; the same question (or a rephrase) again in the project: held back', () => {
        expect(gateStoryQuestions(`Imported: 3 scenes. ${Q}`, ctx()).text).toContain(Q);
        const again = gateStoryQuestions(`Style set to intimate. ${Q}`, ctx());
        expect(again.text).toBe('Style set to intimate.');
        expect(again.dropped[0].why).toMatch(/already asked/);
        expect(gateStoryQuestions("What does Maya believe about herself that isn't really true?", ctx()).dropped).toHaveLength(1);
        expect(gateStoryQuestions(Q, ctx({ projectId: 'p2' })).dropped).toHaveLength(0); // another project
    });
    it('never before the asked job', () => {
        const g = gateStoryQuestions(`Setting the style first. ${Q}`, ctx({ beforeJob: true }));
        expect(g.text).toBe('Setting the style first.');
        expect(g.dropped[0].why).toMatch(/job is not done/);
    });
    it('none after "no questions" — until the director invites them again', () => {
        expect(gateStoryQuestions(`Done. ${Q}`, ctx({ directorWords: 'Make the shots, no questions.' })).dropped).toHaveLength(1);
        expect(gateStoryQuestions('Done. What is Sal hiding from?', ctx({ directorWords: 'Now shot 3.' })).dropped).toHaveLength(1);
        expect(gateStoryQuestions('Done. What is Sal hiding from?', ctx({ directorWords: 'You can ask me questions again.' })).dropped).toHaveLength(0);
    });
});

describe('5 · clutter: thinking and sources', () => {
    it('one machinery sentence inside a true reply goes to the Thought row, never the bubble (H-RUN-49)', () => {
        const s = splitThinking('No shot has more than one clip version. First action open skill.final with block.');
        expect(s.said).toBe('No shot has more than one clip version.');
        expect(s.thinking).toMatch(/skill\.final/);
    });
    it('a screenplay "action block" is not thinking', () => {
        const r = 'The line sits inside the action block of scene 1.';
        expect(splitThinking(r).said).toBe(r);
    });
    it('a Surprise-me idea passed on without its source is held back (H-RUN-14)', () => {
        const receipts = [{ tool: 'surpriseMe', ok: true, message: 'Here\'s a spark — a random Wikipedia article: "Lighthouse of Alexandria". A tower of fire…' }];
        const bad = checkReply('Picture a tower of fire guiding ships home — what if Maya keeps one?', receipts);
        expect(!bad.ok && bad.kind).toBe('no-source');
        expect(checkReply('From the Wikipedia article "Lighthouse of Alexandria": a tower of fire guiding ships.', receipts).ok).toBe(true);
    });
});
