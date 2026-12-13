/* AD-M2a · The AD's notebooks: director sheet, personality notes, production book.
   Engine (ad-notebooks.ts), the AD's door (ad-notebook-tools.ts), the block at the END of the
   instructions, the honesty catch, the app's "Saved · Undo" / "Yes · No" lines. The cloud is a fake. */
import { describe, it, expect, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import {
    NOTEBOOK_LIMITS, SECRET_REFUSAL, SIGNED_OUT_REFUSAL, setNotebookBackend, _resetNotebooksForTests,
    useADNotebookStore, notebookBlock, notebookBlockFor, saveNotebookLine, answerDirectorProposal,
    archiveNotebookLine, ensureNotebooks, fullMessage, shortLineId,
    type NotebookLine,
} from '@/lib/assistant-director/ad-notebooks';
import { NOTEBOOK_BLOCK_MAX } from '@/lib/assistant-director/ad-notebook-sizes';
import { AD_NOTEBOOK_TOOLS } from '@/lib/assistant-director/ad-notebook-tools';
import { AD_TOOLS, toolsFor } from '@/lib/assistant-director/ad-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { SELF_CHECKED, READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { checkReply, claimsMemory } from '@/lib/assistant-director/ad-honesty';
import { recordStep } from '@/lib/assistant-director/ad-loop';
import { buildADSystemPromptParts } from '@/lib/assistant-director/ad-persona';
import { modelCallPayload } from '@/lib/assistant-director/ad-metrics';
import { useProjectStore } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { AD_PERSONA_PRESETS } from '@/lib/assistant-director/ad-persona-presets';
import type { ADTurn } from '@/stores/ad-conversation-store';
import type { ADToolResult, ADNotebookMemo } from '@/lib/assistant-director/ad-types';
import { ADNotebookLines, notebookMemosFor } from '@/components/assistant-director/ADNotebookLines';

/* ─── A fake cloud: rows in memory, the same filters as the real query (shared with the M2b tests) ─── */
import { fakeCloud } from './ad-notebook-fake-cloud';

const tool = (key: string) => AD_NOTEBOOK_TOOLS.find((t) => t.key === key)!;
const run = async (key: string, args: Record<string, unknown>) => tool(key).run(args) as Promise<ADToolResult>;
const memoOf = (r: ADToolResult) => (r.data as { notebookMemo?: ADNotebookMemo } | undefined)?.notebookMemo;

function openProject(id: string | null) {
    useProjectStore.setState({ project: id ? ({ id, name: `Film ${id}` } as never) : null });
}
/** Pick an AD personality the way Settings does (activeCharacterId = the preset whose notes are saved). */
function pickPersona(index: number) {
    const p = AD_PERSONA_PRESETS[index];
    useADSettingsStore.setState({ name: p.suggestedName, personalityNotes: p.notes } as never);
    return { id: p.id, name: p.suggestedName };
}

let cloud: ReturnType<typeof fakeCloud>;
let pyotr: { id: string; name: string };
beforeEach(() => {
    _resetNotebooksForTests();
    cloud = fakeCloud();
    setNotebookBackend(cloud.b);
    openProject('p1');
    pyotr = pickPersona(0);
});

describe('the tools save and archive (one door: ad-notebooks)', () => {
    it('rememberInProductionBook saves at once, author ad, this project; returns the line id', async () => {
        const r = await run('rememberInProductionBook', { text: 'Coo is a pigeon, never a dove' });
        expect(r.ok).toBe(true);
        expect(cloud.rows).toHaveLength(1);
        expect(cloud.rows[0]).toMatchObject({ notebook: 'production', projectId: 'p1', personaId: null, author: 'ad', text: 'Coo is a pigeon, never a dove' });
        expect((r.data as { lineId: string }).lineId).toBe(cloud.rows[0].id);
        expect(memoOf(r)).toEqual({ kind: 'saved', notebook: 'production', lineId: cloud.rows[0].id, text: 'Coo is a pigeon, never a dove', where: 'the production book' });
    });

    it("rememberInMyNotes saves to this personality's notes, no project", async () => {
        // AD-M3: a line about the director's way ("The director likes short answers") now becomes the sheet card.
        const r = await run('rememberInMyNotes', { text: 'I keep my answers short' });
        expect(r.ok).toBe(true);
        expect(cloud.rows[0]).toMatchObject({ notebook: 'personality', personaId: pyotr.id, projectId: null, author: 'ad' });
        expect(memoOf(r)).toMatchObject({ where: `${pyotr.name}'s notes` });
    });

    it('forgetLine archives (never a delete), by the full or the short id', async () => {
        await run('rememberInProductionBook', { text: 'one' });
        await run('rememberInProductionBook', { text: 'two' });
        const [a, b] = cloud.rows;
        expect((await run('forgetLine', { id: a.id })).ok).toBe(true);
        const short = await run('forgetLine', { id: shortLineId(b.id) });
        expect(short.ok).toBe(true);
        expect(short.message).toContain("'two'");
        expect(cloud.rows).toHaveLength(2); // still there
        expect(cloud.rows.every((r) => !!r.archivedAt)).toBe(true);
        expect(useADNotebookStore.getState().lines).toEqual([]);
        // twice → loud
        const again = await archiveNotebookLine(a.id);
        expect(again.ok).toBe(false);
    });

    it('registered for every page, after every older tool (order fixed for the cache), and self-checked', () => {
        const keys = AD_NOTEBOOK_TOOLS.map((t) => t.key);
        expect(keys).toEqual(['rememberInProductionBook', 'rememberInMyNotes', 'proposeForDirectorSheet', 'forgetLine']);
        // KEY-G2 appended the 2 guest tools after these, AD-T4 the 4 picture tools, AD-K1 openSkill, AD-T4b enhanceFace, AD-T6 4 project/scene tools (newer tools always go last: the cache order stays). TOOLS-H4 +4 after that, REPORTS-C +1.
        expect(AD_TOOLS.slice(-163, -159).map((t) => t.key)).toEqual(keys); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); TOOLS-AD5 setToolCard +1; TOOLS-AD6 readToolCards +1 ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-2 +17 ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        for (const page of AD_PAGES) for (const k of keys) expect(toolsFor(page).some((t) => t.key === k), `${k} on ${page}`).toBe(true);
        for (const k of keys) expect(!!SELF_CHECKED[k] || READ_ONLY.has(k), k).toBe(true); // proposeForDirectorSheet only shows a card → read-only
    });
});

describe('sizes: overflow refuses loudly with the numbers (never truncates)', () => {
    it('the limits are 4,000 / 3,000 / 8,000', () => {
        expect(NOTEBOOK_LIMITS).toEqual({ director: 4000, personality: 3000, production: 8000 });
    });
    it('a save past the size is refused with "<used> / <limit>", nothing saved', async () => {
        await saveNotebookLine('director', 'x'.repeat(3980), 'director', { projectId: 'p1', personaId: pyotr.id, personaName: pyotr.name });
        const r = await saveNotebookLine('director', 'one more preference here', 'director', { projectId: 'p1', personaId: pyotr.id, personaName: pyotr.name });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toBe('The director sheet is full (3,980 / 4,000). Tidy it or move old lines to the archive.');
        expect(cloud.rows).toHaveLength(1);
    });
    it('the AD tool gets the same refusal; archived lines do not count', async () => {
        await run('rememberInMyNotes', { text: 'y'.repeat(2990) });
        const r = await run('rememberInMyNotes', { text: 'a longer note' });
        expect(r.ok).toBe(false);
        expect(r.message).toBe(`${pyotr.name}'s notes are full (2,990 / 3,000). Tidy it or move old lines to the archive.`);
        await run('forgetLine', { id: cloud.rows[0].id });
        expect((await run('rememberInMyNotes', { text: 'a longer note' })).ok).toBe(true);
    });
    it('fullMessage wording for the production book', () => {
        expect(fullMessage('production', 7990, 'Pyotr')).toBe('The production book is full (7,990 / 8,000). Tidy it or move old lines to the archive.');
    });
    it('the route refuses a block bigger than every notebook full (no silent cut)', () => {
        expect(NOTEBOOK_BLOCK_MAX).toBeGreaterThan(4000 + 3000 + 8000);
    });
});

describe('the director sheet needs Yes', () => {
    it('proposeForDirectorSheet saves NOTHING; the app line asks; Yes saves (author director), No saves nothing', async () => {
        const r = await run('proposeForDirectorSheet', { text: 'No voice-over, ever' });
        expect(r.ok).toBe(true);
        expect(cloud.rows).toHaveLength(0);
        const memo = memoOf(r)!;
        expect(memo).toMatchObject({ kind: 'propose', text: 'No voice-over, ever' });
        if (memo.kind !== 'propose') throw new Error('not a proposal');
        const scope = { projectId: 'p1', personaId: pyotr.id, personaName: pyotr.name };

        expect((await answerDirectorProposal(memo.id, memo.text, 'no', scope)).ok).toBe(true);
        expect(cloud.rows).toHaveLength(0);

        const r2 = await run('proposeForDirectorSheet', { text: 'Handheld only' });
        const m2 = memoOf(r2)!;
        if (m2.kind !== 'propose') throw new Error('not a proposal');
        expect((await answerDirectorProposal(m2.id, m2.text, 'yes', scope)).ok).toBe(true);
        expect(cloud.rows).toHaveLength(1);
        expect(cloud.rows[0]).toMatchObject({ notebook: 'director', author: 'director', text: 'Handheld only', projectId: null, personaId: null });
        expect(useADNotebookStore.getState().answered[m2.id]).toBe('yes');
    });
    it('a proposal that could never be saved (full) is refused before asking', async () => {
        await saveNotebookLine('director', 'z'.repeat(3995), 'director', { projectId: 'p1', personaId: pyotr.id, personaName: pyotr.name });
        const r = await run('proposeForDirectorSheet', { text: 'Too long to fit' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('(3,995 / 4,000)');
    });
});

describe('secrets and signed out are refused loudly', () => {
    for (const text of [
        'my key is sk-proj-abcdefghijklmnopqrstuvwxyz0123456789',
        'card 4242 4242 4242 4242',
        'my password is hunter22',
    ]) {
        it(`refuses: ${text.slice(0, 24)}…`, async () => {
            for (const k of ['rememberInProductionBook', 'rememberInMyNotes', 'proposeForDirectorSheet']) {
                const r = await run(k, { text });
                expect(r.ok, k).toBe(false);
                expect(r.message).toBe(SECRET_REFUSAL);
            }
            expect(cloud.rows).toHaveLength(0);
        });
    }
    it('ordinary film words are not secrets', async () => {
        expect((await run('rememberInProductionBook', { text: 'The pin is on the map in scene 4' })).ok).toBe(true);
    });
    it('signed out: "Sign in to keep notes." and nothing is sent', async () => {
        _resetNotebooksForTests();
        setNotebookBackend(fakeCloud(null).b);
        const r = await run('rememberInProductionBook', { text: 'anything' });
        expect(r.ok).toBe(false);
        expect(r.message).toBe(SIGNED_OUT_REFUSAL);
        expect((await notebookBlockFor({ projectId: 'p1', personaId: pyotr.id, personaName: pyotr.name })).block).toBe('');
    });
    it('a failed load is a real reason, not silence', async () => {
        _resetNotebooksForTests();
        const c = fakeCloud(); c.state.failLoad = 'the network is down';
        setNotebookBackend(c.b);
        const r = await notebookBlockFor({ projectId: 'p1', personaId: pyotr.id, personaName: pyotr.name });
        expect(r.block).toBe('');
        expect(r.problem).toContain('the network is down');
        expect(useADNotebookStore.getState().error).toBe('the network is down');
        const t = await run('rememberInMyNotes', { text: 'x' });
        expect(t.ok).toBe(false);
        expect(t.message).toContain('the network is down');
    });
});

describe('scopes: notes follow the personality, the book stays with the project', () => {
    it("personality notes follow the persona id across projects; the production book doesn't", async () => {
        await run('rememberInMyNotes', { text: 'I never use jargon' });
        await run('rememberInProductionBook', { text: 'Film one is in black and white' });
        openProject('p2');
        await ensureNotebooks({ projectId: 'p2', personaId: pyotr.id });
        const texts = useADNotebookStore.getState().lines.map((l) => l.text);
        expect(texts).toContain('I never use jargon');
        expect(texts).not.toContain('Film one is in black and white');
    });
    it('the production book stays with the project on a personality switch', async () => {
        await run('rememberInMyNotes', { text: 'first AD own habit' });
        await run('rememberInProductionBook', { text: 'Shoot at dusk' });
        const other = pickPersona(1);
        expect(other.id).not.toBe(pyotr.id);
        await ensureNotebooks({ projectId: 'p1', personaId: other.id });
        const texts = useADNotebookStore.getState().lines.map((l) => l.text);
        expect(texts).toContain('Shoot at dusk');
        expect(texts).not.toContain('first AD own habit');
    });
});

describe('the block sent to the AI: at the END, only non-empty notebooks', () => {
    const line = (notebook: NotebookLine['notebook'], text: string, id: string): NotebookLine =>
        ({ id, notebook, text, author: 'ad', projectId: null, personaId: null, createdAt: '' });

    it('headings in order; empty notebooks omitted; all empty = nothing', () => {
        expect(notebookBlock([], 'Pyotr')).toBe('');
        const only = notebookBlock([line('production', 'Shoot at dusk', 'abcdef12-0000')], 'Pyotr');
        expect(only).toContain('PRODUCTION BOOK (this project)\n- (abcdef12) Shoot at dusk');
        expect(only).not.toContain('DIRECTOR SHEET');
        expect(only).not.toContain("PYOTR'S NOTES");
        const all = notebookBlock([
            line('production', 'Shoot at dusk', 'p'), line('director', 'No voice-over', 'd'), line('personality', 'Keep it short', 'n'),
        ], 'Pyotr');
        const at = ["DIRECTOR SHEET (the director's standing preferences)", "PYOTR'S NOTES", 'PRODUCTION BOOK (this project)'].map((h) => all.indexOf(h));
        expect(at.every((i) => i >= 0)).toBe(true);
        expect(at).toEqual([...at].sort((a, b) => a - b));
    });

    it('rides last in the instructions, after the rules + tools; counted as memory; empty = byte-identical', () => {
        const opts = { name: 'Pyotr', page: 'coverage', adDirective: 'RULES AND TOOLS' };
        const block = notebookBlock([line('director', 'No voice-over', 'd')], 'Pyotr');
        const without = buildADSystemPromptParts(opts);
        const withNb = buildADSystemPromptParts({ ...opts, notebooks: block });
        expect(withNb.text.startsWith(without.text)).toBe(true); // the cached prefix is untouched
        expect(withNb.text.endsWith(block)).toBe(true);
        expect(withNb.text.indexOf('RULES AND TOOLS')).toBeLessThan(withNb.text.indexOf('DIRECTOR SHEET'));
        expect(withNb.memory.chars).toBe(withNb.text.length - without.text.length);
        expect(Object.values(withNb.parts).reduce((a, b) => a + b, 0) + withNb.memory.chars).toBe(withNb.text.length);
        expect(buildADSystemPromptParts({ ...opts, notebooks: '' }).text).toBe(without.text);
        expect(buildADSystemPromptParts({ ...opts, notebooks: '' }).memory.chars).toBe(0);
    });

    it('O1a: chars.memory is the block size and the parts still add up to the total', () => {
        const system = { voice: 10, character: 20, operations: 30, storyCraft: 40, language: 0, rulesAndTools: 50 };
        const p = modelCallPayload({
            provider: 'openai', model: null, inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, cost: null, finish: null, stepIndex: 0,
            system: system as never, systemChars: 150 + 77, historyChars: 100, sentChars: 120, memoryChars: 77,
        }) as { chars: Record<string, number> };
        expect(p.chars.memory).toBe(77);
        const { total, ...parts } = p.chars;
        expect(Object.values(parts).reduce((a, b) => a + b, 0)).toBe(total);
    });

    it('notebookBlockFor sends what is saved in this scope', async () => {
        await run('rememberInProductionBook', { text: 'Shoot at dusk' });
        const { block } = await notebookBlockFor({ projectId: 'p1', personaId: pyotr.id, personaName: pyotr.name });
        expect(block).toContain('PRODUCTION BOOK (this project)');
        expect(block).toContain('Shoot at dusk');
    });
});

describe('honesty: a fake "I\'ll remember" is caught like a false done', () => {
    const fake = ["I'll remember that.", 'Noted. Coo stays a pigeon.', "I've made a note of it.", 'Saved to memory: no voice-over.', 'Noted: no voice-over.', 'Lo anotaré.'];
    for (const reply of fake) {
        it(`caught with no notebook save: ${reply}`, () => {
            const v = checkReply(reply, []);
            expect(v.ok).toBe(false);
            if (!v.ok) expect(v.kind).toBe('memory-claim');
            // a different tool that worked does not cover it
            const v2 = checkReply(reply, [{ tool: 'readProject', ok: true, message: 'read' }]);
            expect(v2.ok).toBe(false);
        });
    }
    it('passes when a remember/propose call succeeded in the same message; a failed one does not count', () => {
        expect(checkReply("I'll remember that.", [{ tool: 'rememberInProductionBook', ok: true, message: 'Saved' }]).ok).toBe(true);
        expect(checkReply("I'll remember that.", [{ tool: 'proposeForDirectorSheet', ok: true, message: 'asked' }]).ok).toBe(true);
        expect(checkReply("I'll remember that.", [{ tool: 'rememberInMyNotes', ok: false, message: 'full' }]).ok).toBe(false);
    });
    it('questions, offers and admissions are not claims', () => {
        for (const s of ['Want me to remember that?', "I can't keep that.", 'If you like, I could note it.', 'Remember the dove scene?']) {
            expect(claimsMemory(s), s).toBe(false);
        }
    });
});

describe("the app's line under the reply (from the tool result, never the AI's words)", () => {
    it('recordStep puts the memo on the step; notebookMemosFor finds it for the next reply', async () => {
        const turns: ADTurn[] = [{ role: 'user', content: 'remember Coo is a pigeon' } as ADTurn];
        const res = await run('rememberInProductionBook', { text: 'Coo is a pigeon' });
        recordStep({ addTurn: (t) => { turns.push(t as ADTurn); } }, { tool: 'rememberInProductionBook', args: {} }, res);
        turns.push({ role: 'assistant', content: 'Done, it is in the production book.' } as ADTurn);
        const memos = notebookMemosFor(turns, turns.length - 1);
        expect(memos).toHaveLength(1);
        const html = renderToStaticMarkup(createElement(ADNotebookLines, { memos }));
        expect(html).toContain('Saved to the production book: &#x27;Coo is a pigeon&#x27;');
        expect(html).toContain('>Undo<');
        // a failed tool carries no line
        const failed = await run('rememberInProductionBook', { text: 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789' });
        const t2: ADTurn[] = [];
        recordStep({ addTurn: (t) => { t2.push(t as ADTurn); } }, { tool: 'rememberInProductionBook', args: {} }, failed);
        expect(t2.some((t) => t.notebookMemo)).toBe(false);
    });
    it('a proposal renders "Add to your director sheet: \'…\'? · Yes · No"', () => {
        const html = renderToStaticMarkup(createElement(ADNotebookLines, { memos: [{ kind: 'propose', id: 'p-1', text: 'No voice-over' }] }));
        expect(html).toContain('Add to your director sheet: &#x27;No voice-over&#x27;?');
        expect(html).toContain('>Yes<');
        expect(html).toContain('>No<');
    });
});
