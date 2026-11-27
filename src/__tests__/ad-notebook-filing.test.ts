/* AD-M3 · Notes land in the right notebook + the production book actually gets written.
   M-1 (live misfile 2026-11-06): Pyotr's personality notes held "The director prefers answers in one short line."
   The tool description already said NEVER; the rule now lives in CODE: a line about the director's way of working,
   sent to rememberInMyNotes or rememberInProductionBook, is NOT saved there — it becomes the director-sheet Yes/No
   card (the same proposal proposeForDirectorSheet makes), and the step line says so.
   M-2: when a job the director decided something in finishes, the AD's closing reply (no extra AI call) carries
   1–3 decision lines in an ad-book block; the app saves them to the production book once. A look-only turn: nothing. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const PAID = new Set(['generateImage', 'generateVideo']);
const LOOK = new Set(['readProject', 'readScene']);
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string; args?: Record<string, unknown> }) => {
        const { tickJob } = await import('@/lib/assistant-director/ad-job');
        const { currentADMove } = await import('@/lib/undo/ad-step-undo');
        tickJob(currentADMove(), call.tool, 'done', 'a1', PAID.has(call.tool), call.tool, call.tool);
        if (call.tool === 'rememberInProductionBook' || call.tool === 'rememberInMyNotes') {
            const { AD_NOTEBOOK_TOOLS } = await import('@/lib/assistant-director/ad-notebook-tools');
            return { status: 'done', result: await AD_NOTEBOOK_TOOLS.find((t) => t.key === call.tool)!.run(call.args ?? {}) };
        }
        return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));

import { setNotebookBackend, _resetNotebooksForTests, useADNotebookStore } from '@/lib/assistant-director/ad-notebooks';
import { AD_NOTEBOOK_TOOLS } from '@/lib/assistant-director/ad-notebook-tools';
import { aboutDirectorsWay, takeBookLines, bookAskNote, BOOK_MARK, __resetBookFiling } from '@/lib/assistant-director/ad-notebook-filing';
import { runADLoop, stepLine, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { wrapUpNote } from '@/lib/assistant-director/ad-media-wrapup';
import { useProjectStore } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { AD_PERSONA_PRESETS } from '@/lib/assistant-director/ad-persona-presets';
import type { ADToolResult, ADNotebookMemo } from '@/lib/assistant-director/ad-types';
import { fakeCloud } from './ad-notebook-fake-cloud';

const tool = (key: string) => AD_NOTEBOOK_TOOLS.find((t) => t.key === key)!;
const run = async (key: string, args: Record<string, unknown>) => tool(key).run(args) as Promise<ADToolResult>;
const memoOf = (r: ADToolResult) => (r.data as { notebookMemo?: ADNotebookMemo } | undefined)?.notebookMemo;

let cloud: ReturnType<typeof fakeCloud>;
beforeEach(() => {
    _resetNotebooksForTests();
    __resetBookFiling();
    __resetADJobs();
    cloud = fakeCloud();
    setNotebookBackend(cloud.b);
    useProjectStore.setState({ project: { id: 'p1', name: 'Klotho' } as never });
    const p = AD_PERSONA_PRESETS[0];
    useADSettingsStore.setState({ name: p.suggestedName, personalityNotes: p.notes } as never);
});

/* ─── M-1 · the probe lists (rule 8: false positives pinned) ─── */
const DIRECTORS_WAY = [
    'The director prefers answers in one short line.', // live misfile 1
    'The director prefers quick drafts first, then the best available model for the final.', // live misfile 2
    'The director likes wide establishing shots before any close-up.',
    'The director wants quick drafts first.',
    "The director's way: always a rough pass before the real render.",
    'Director always wants to see the price before anything is made.',
    'The director never wants music under dialogue.',
    'You prefer short answers.',
    "You'd rather see two options than one.",
    'They want cheap drafts first, then the good model.',
    'El director prefiere respuestas cortas.',
    'Al director le gustan los borradores rápidos primero.',
    'Prefieres respuestas de una línea.',
];
const OWN_TAKE = [ // honest personality lines — stay in the personality's notes
    'I lean on wide lenses for this crew.',
    'My habit: block before I light.',
    'I ask what the scene is about before any shot.',
    'I always offer one bold option next to the safe one.',
    'I keep my questions short so the director can decide fast.',
    'When the director is tired, I keep it to one question.',
    'I like to show the director two options side by side.',
    'Never cross the line in a dialogue scene; I flag it.',
    'Prefiero planos largos antes de cortar.',
    'If you light first, you lose the actors.',
];
const PROJECT_DECISIONS = [ // this project's decisions — production book, NOT the sheet
    'The director chose Seedance 2.5 for the walk shot.',
    'Walk shot: Seedance 2.5, 8 s, 1080p, she dissolves into gold.',
    'Coo is a pigeon, never a dove.',
    'The director wants the walk shot at 1080p.',
    'The director picked the gold dissolve for the ending.',
    'Sign-in art: the woman on black, layers split.',
    'The director approved the night version of Scene 3.',
    'Klotho never speaks in the first act.',
    'She prefers the dark; Klotho never lights a candle.', // a character, not the director
];

describe('M-1 · aboutDirectorsWay (the code rule, not the prompt)', () => {
    it.each(DIRECTORS_WAY)('the director\'s way of working: %s', (line) => {
        expect(aboutDirectorsWay(line)).toBe(true);
    });
    it.each(OWN_TAKE)('a personality\'s own take is NOT the director\'s way: %s', (line) => {
        expect(aboutDirectorsWay(line)).toBe(false);
    });
    it.each(PROJECT_DECISIONS)('a project decision is NOT the director\'s way: %s', (line) => {
        expect(aboutDirectorsWay(line)).toBe(false);
    });
});

describe('M-1 · a misfiled line becomes the Yes/No card, never a personality or book line', () => {
    it('rememberInMyNotes with the live misfile: nothing saved, a director-sheet proposal instead', async () => {
        const r = await run('rememberInMyNotes', { text: 'The director prefers answers in one short line.' });
        expect(r.ok).toBe(true);
        expect(cloud.rows).toHaveLength(0); // NOT saved anywhere — the director answers Yes/No
        const memo = memoOf(r);
        expect(memo?.kind).toBe('propose');
        expect(memo?.text).toBe('The director prefers answers in one short line.');
        // the model is told where it went and why
        expect(r.message).toMatch(/Not saved to .*notes/);
        expect(r.message).toMatch(/director sheet/);
        // the step line the director reads says so, in plain words
        const line = stepLine('rememberInMyNotes', r);
        expect(line).toMatch(/how you work/);
        expect(line).toMatch(/director sheet/);
        expect(line).toMatch(/Yes/);
    });

    it('rememberInProductionBook with a preference: also turned into the proposal', async () => {
        const r = await run('rememberInProductionBook', { text: 'The director prefers quick drafts first, then the best available model for the final.' });
        expect(cloud.rows).toHaveLength(0);
        expect(memoOf(r)?.kind).toBe('propose');
        expect(r.message).toMatch(/Not saved to the production book/);
    });

    it('the proposal is refused the same way proposeForDirectorSheet would (already on the sheet)', async () => {
        cloud.rows.push({ id: 'd1', userId: 'u1', notebook: 'director', projectId: null, personaId: null, text: 'You prefer short answers.', author: 'director', createdAt: '2026-11-01T00:00:00Z', archivedAt: null } as never);
        const r = await run('rememberInMyNotes', { text: 'You prefer short answers.' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/already on your director sheet/);
        expect(cloud.rows).toHaveLength(1);
    });

    it.each(OWN_TAKE)('an honest personality line is saved to the personality notes: %s', async (line) => {
        const r = await run('rememberInMyNotes', { text: line });
        expect(r.ok).toBe(true);
        expect(memoOf(r)?.kind).toBe('saved');
        expect(cloud.rows.map((x) => x.notebook)).toEqual(['personality']);
    });

    it.each(PROJECT_DECISIONS)('a project decision is saved to the production book: %s', async (line) => {
        const r = await run('rememberInProductionBook', { text: line });
        expect(r.ok).toBe(true);
        expect(memoOf(r)?.kind).toBe('saved');
        expect(cloud.rows.map((x) => x.notebook)).toEqual(['production']);
    });
});

/* ─── M-2 · the production book gets written when a decided job finishes ─── */
const action = (t: string, args: Record<string, unknown> = {}) => '```ad-action\n' + JSON.stringify({ tool: t, args }) + '\n```';
const book = (...lines: string[]) => '\n```ad-book\n' + lines.join('\n') + '\n```';

async function loop(said: string, replies: string[]) {
    beginADMove();
    const turns: ADLoopTurn[] = [{ role: 'user', content: said }];
    let i = 0;
    const seen: string[][] = [];
    await runADLoop({
        askModel: async () => { seen.push(turns.map((t) => t.content)); return replies[Math.min(i++, replies.length - 1)]; },
        addTurn: (t) => { turns.push(t); },
        onApproval: () => {},
        getTurns: () => turns,
    });
    endADMove();
    return {
        turns, asked: i, seen,
        shown: turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content),
        steps: turns.filter((t) => t.step).map((t) => t.step as string),
        asks: turns.filter((t) => t.hidden && t.content.includes(BOOK_MARK)).length,
    };
}

describe('M-2 · takeBookLines reads the ad-book block (and hides it from the director)', () => {
    it('1–3 lines, block removed from the shown text', () => {
        const r = takeBookLines('Done — the walk shot is in.' + book('Walk shot: Seedance 2.5, 8 s, 1080p.', '- Ending: gold dissolve.', '', 'Four', 'Five'));
        expect(r.cleanText).toBe('Done — the walk shot is in.');
        expect(r.lines).toEqual(['Walk shot: Seedance 2.5, 8 s, 1080p.', 'Ending: gold dissolve.', 'Four']);
    });
    it('no block → no lines, text unchanged', () => {
        expect(takeBookLines('Just talk.')).toEqual({ lines: [], cleanText: 'Just talk.' });
    });
    it('the ask note names the block, the 1–3 lines and the "nothing decided → no block" rule', () => {
        const n = bookAskNote();
        expect(n.startsWith(BOOK_MARK)).toBe(true);
        expect(n).toMatch(/```ad-book/);
        expect(n).toMatch(/1 to 3/);
        expect(n).toMatch(/already in the production book/);
        expect(n).toMatch(/nothing was decided/i);
    });
});

describe('M-2 · a finished job the director asked to note → production line(s), saved once', () => {
    it('a decided change job: ONE ask (piggybacked on the step note), the closing reply\'s lines are saved, no extra AI call', async () => {
        const r = await loop('Use Seedance 2.5 for the walk shot at 1080p, and make her dissolve into gold. Note it in the book.', [
            action('setShotEngine', { shot: 'walk', engine: 'Seedance 2.5' }),
            'Set: the walk shot uses Seedance 2.5 at 1080p with the gold dissolve.' + book('Walk shot: Seedance 2.5, 8 s, 1080p, she dissolves into gold.'),
        ]);
        expect(r.asked).toBe(2); // the tool step + the closing reply — no third call for the book
        expect(r.asks).toBe(1);
        // the ask went to the model with the step's own result (before the closing reply)
        expect(r.seen[1].some((c) => c.includes(BOOK_MARK))).toBe(true);
        const prod = cloud.rows.filter((x) => x.notebook === 'production');
        expect(prod.map((x) => x.text)).toEqual(['Walk shot: Seedance 2.5, 8 s, 1080p, she dissolves into gold.']);
        expect(prod[0].projectId).toBe('p1');
        // the block never reaches the director; the app's own "Saved · Undo" line does
        expect(r.shown).toEqual(['Set: the walk shot uses Seedance 2.5 at 1080p with the gold dissolve.']);
        const saved = r.turns.find((t) => t.notebookMemo?.kind === 'saved');
        expect(saved?.notebookMemo?.text).toBe('Walk shot: Seedance 2.5, 8 s, 1080p, she dissolves into gold.');
        // the Saved line sits under the reply (its step comes BEFORE the reply)
        const iSaved = r.turns.indexOf(saved!);
        const iReply = r.turns.findIndex((t) => !t.hidden && !t.step && t.role === 'assistant');
        expect(iSaved).toBeLessThan(iReply);
    });

    it('never duplicates a line already in the book (the notebook is read every message)', async () => {
        cloud.rows.push({ id: 'b0', userId: 'u1', notebook: 'production', projectId: 'p1', personaId: null, text: 'Walk shot: Seedance 2.5, 8 s, 1080p, she dissolves into gold.', author: 'ad', createdAt: '2026-11-01T00:00:00Z', archivedAt: null } as never);
        const r = await loop('Same again for the walk shot, and note it.', [
            action('setShotEngine', { shot: 'walk' }),
            'Done.' + book('walk shot: Seedance 2.5, 8 s,  1080p, she dissolves into gold.', 'Ending: the gold holds for 2 s.'),
        ]);
        const prod = cloud.rows.filter((x) => x.notebook === 'production').map((x) => x.text);
        expect(prod).toEqual(['Walk shot: Seedance 2.5, 8 s, 1080p, she dissolves into gold.', 'Ending: the gold holds for 2 s.']);
        expect(r.steps.some((s) => /didn't work/.test(s))).toBe(false); // a known line is skipped, not a failure
    });

    it('a book line saved by the AD itself in the job → no ask (the job already wrote the book)', async () => {
        const r = await loop('Seedance for the walk shot — note it.', [
            action('rememberInProductionBook', { text: 'Walk shot: Seedance 2.5.' }),
            action('setShotEngine', { shot: 'walk' }),
            'Done.',
        ]);
        expect(r.asks).toBe(0);
        expect(cloud.rows.filter((x) => x.notebook === 'production')).toHaveLength(1);
    });

    it('a planned 2-step job asks once, at the LAST step (the job is finished), not mid-way', async () => {
        beginADMove();
        const { planJobFor } = await import('@/lib/assistant-director/ad-job');
        const { currentADMove } = await import('@/lib/undo/ad-step-undo');
        planJobFor(currentADMove()!, [{ tool: 'splitLayers', what: 'split the layers' }, { tool: 'renameBinItem', what: 'rename them' }]);
        const turns: ADLoopTurn[] = [{ role: 'user', content: 'Split the sign-in art into layers, then name them. Note it in the production book.' }];
        const replies = [action('splitLayers'), action('renameBinItem'), 'Split and named.' + book('Sign-in art: the woman on black, layers split.')];
        let i = 0;
        const notesAt: number[] = [];
        await runADLoop({
            askModel: async () => {
                if (turns.some((t) => t.hidden && t.content.includes(BOOK_MARK))) notesAt.push(i);
                return replies[i++];
            },
            addTurn: (t) => { turns.push(t); },
            onApproval: () => {},
            getTurns: () => turns,
        });
        endADMove();
        expect(notesAt[0]).toBe(2); // first seen by the closing reply, not after step 1
        expect(turns.filter((t) => t.hidden && t.content.includes(BOOK_MARK))).toHaveLength(1);
        expect(cloud.rows.map((x) => x.text)).toEqual(['Sign-in art: the woman on black, layers split.']);
    });

    it('a look-only / question turn saves nothing and is never asked — even if a block shows up', async () => {
        const r = await loop('What model is the walk shot on?', [
            action('readProject'),
            'It is on Seedance 2.5. Want it at 1080p?' + book('Walk shot: Seedance 2.5.'),
        ]);
        expect(r.asks).toBe(0);
        expect(cloud.rows).toHaveLength(0);
        expect(r.shown).toEqual(['It is on Seedance 2.5. Want it at 1080p?']); // the stray block is still never shown
        void LOOK;
    });

    it('a pure talk turn: no ask, nothing saved', async () => {
        const r = await loop('Which is better for a walk, Kling or Seedance?', ['Seedance holds the walk better.']);
        expect(r.asks).toBe(0);
        expect(cloud.rows).toHaveLength(0);
    });

    it('a book line about the director\'s way in the block → the Yes/No card, not the book', async () => {
        const r = await loop('Seedance for the walk shot — note it.', [
            action('setShotEngine'),
            'Done.' + book('Walk shot: Seedance 2.5.', 'The director prefers quick drafts first.'),
        ]);
        expect(cloud.rows.map((x) => x.text)).toEqual(['Walk shot: Seedance 2.5.']);
        expect(r.turns.some((t) => t.notebookMemo?.kind === 'propose' && t.notebookMemo.text === 'The director prefers quick drafts first.')).toBe(true);
    });

    it('the book lines survive a personality switch (the production book belongs to the project)', async () => {
        await loop('Seedance for the walk shot — note it.', [action('setShotEngine'), 'Done.' + book('Walk shot: Seedance 2.5.')]);
        const other = AD_PERSONA_PRESETS[1];
        useADSettingsStore.setState({ name: other.suggestedName, personalityNotes: other.notes } as never);
        const { notebookBlockFor } = await import('@/lib/assistant-director/ad-notebooks');
        const { block } = await notebookBlockFor({ projectId: 'p1', personaId: other.id, personaName: other.suggestedName });
        expect(block).toContain('Walk shot: Seedance 2.5.');
        void useADNotebookStore;
    });
});

describe('M-2 · the F10 wrap-up turn (an approved picture/clip landed) carries the book ask', () => {
    it('the wrap-up note asks for the decisions in the same turn; still no ad-action block', () => {
        const n = wrapUpNote('Make a video', 'Made a clip with Seedance 2.5 (8 s, 1080p).', 1, true);
        expect(n).toMatch(/no ad-action block/);
        expect(n).toContain(BOOK_MARK);
        expect(n).toMatch(/```ad-book/);
    });
    it('no ask when a book line was already saved in this job', () => {
        const n = wrapUpNote('Make a video', 'Made a clip.', 1, false);
        expect(n).not.toContain(BOOK_MARK);
    });
    it('the wrap-up reply\'s block is saved under the wrap-up and never shown — still ONE model call', async () => {
        const { runMediaWrapUp } = await import('@/lib/assistant-director/ad-media-wrapup');
        const { studioNote } = await import('@/lib/assistant-director/ad-loop');
        const landed: ADToolResult = {
            ok: true, message: "Made a clip with Seedance 2.5 (8 s, 1080p). Saved to the Bin as 'Walk' [Bin id b1]. Checked: it plays.",
            data: { video: { url: 'blob:x', mediaKey: 'ad/p/1', binAssetId: 'b1', label: 'Walk' }, binAssetId: 'b1' },
        };
        const turns: ADLoopTurn[] = [
            { role: 'user', content: 'make the walk shot with Seedance at 1080p and note it in the book' },
            { role: 'user', hidden: true, content: studioNote('generateVideo', landed) },
        ];
        const askModel = vi.fn(async () => 'The walk is in — Seedance 2.5, 8 s, 1080p. Want the gold dissolve next?' + book('Walk shot: Seedance 2.5, 8 s, 1080p.'));
        const out = await runMediaWrapUp({ askModel, addTurn: (t) => { turns.push(t); }, onApproval: vi.fn(), getTurns: () => turns }, { tool: 'generateVideo', args: {} }, landed, { move: null });
        expect(out).toBe('wrapped');
        expect(askModel).toHaveBeenCalledTimes(1);
        expect(turns.some((t) => t.hidden && t.content.includes(BOOK_MARK))).toBe(true);
        expect(cloud.rows.map((x) => x.text)).toEqual(['Walk shot: Seedance 2.5, 8 s, 1080p.']);
        const shown = turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
        expect(shown).toEqual(['The walk is in — Seedance 2.5, 8 s, 1080p. Want the gold dissolve next?']);
    });
});

describe('H-RUN-34/78 · the production book is written only when the director asks', () => {
    it('asksForBook: a note request yes; a plain make or "don\'t note it" no', async () => {
        const { asksForBook } = await import('@/lib/assistant-director/ad-notebook-filing');
        for (const t of ['Note it in the book.', 'remember that Coo is a pigeon', 'log this', 'anótalo', 'Seedance — note it.']) expect(asksForBook(t), t).toBe(true);
        for (const t of ['Make the walk shot with Seedance at 1080p.', 'LTX through fal at 720p, 5 s, show me the price first and WAIT', "don't note it", 'What did we decide?']) expect(asksForBook(t), t).toBe(false);
    });

    it('a decided make with no note request: no ask, nothing saved, the block is still never shown', async () => {
        const r = await loop('Use Seedance 2.5 for the walk shot at 1080p.', [
            action('setShotEngine', { shot: 'walk', engine: 'Seedance 2.5' }),
            'Set: the walk shot uses Seedance 2.5 at 1080p.' + book('Walk shot: Seedance 2.5, 1080p.'),
        ]);
        expect(r.asks).toBe(0);
        expect(cloud.rows).toHaveLength(0);
        expect(r.shown).toEqual(['Set: the walk shot uses Seedance 2.5 at 1080p.']);
    });

    it('the AD calling rememberInProductionBook on its own after a make → refused, nothing saved', async () => {
        const r = await loop('Make the walk shot with Seedance.', [
            action('rememberInProductionBook', { text: 'Walk shot: Seedance 2.5.' }),
            'Made it.',
        ]);
        expect(cloud.rows).toHaveLength(0);
        expect(r.turns.some((t) => t.hidden && /rememberInProductionBook FAILED: Not saved/.test(t.content))).toBe(true);
    });

    it('the wrap-up after a paid make the director did not ask to note carries NO book ask', async () => {
        const { runMediaWrapUp } = await import('@/lib/assistant-director/ad-media-wrapup');
        const { studioNote } = await import('@/lib/assistant-director/ad-loop');
        const landed: ADToolResult = { ok: true, message: "Made a clip. Saved to the Bin as 'Walk' [Bin id b1]. Checked: it plays.", data: { video: { url: 'blob:x', mediaKey: 'ad/p/1', binAssetId: 'b1', label: 'Walk' }, binAssetId: 'b1' } };
        const turns: ADLoopTurn[] = [
            { role: 'user', content: 'make the walk shot with Seedance at 1080p' },
            { role: 'user', hidden: true, content: studioNote('generateVideo', landed) },
        ];
        const askModel = vi.fn(async () => 'The walk is in.' + book('Walk shot: Seedance 2.5, 8 s, 1080p.'));
        await runMediaWrapUp({ askModel, addTurn: (t) => { turns.push(t); }, onApproval: vi.fn(), getTurns: () => turns }, { tool: 'generateVideo', args: {} }, landed, { move: null });
        expect(turns.some((t) => t.hidden && t.content.includes(BOOK_MARK))).toBe(false);
        expect(cloud.rows).toHaveLength(0);
    });
});
