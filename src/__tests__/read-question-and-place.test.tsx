// @vitest-environment jsdom
/* LOCK (owner 2026-12-01, read-question-and-place — live Maya Test: "Sal hums." added after 1C landed as 1Q AFTER 1P).
   (1) "it needs to be where the actual screenplay section is, it cannot just appear at the end": a new shot from a
       script read sits right after the shot of the nearest line ABOVE its own (first in the scene if none). Its NAME is
       the next letter (stored letters) — every shot already there keeps its id, its letter and its order.
   (2) "1 gone — add them?" is confusing: the read's question lists, shot by shot, in the script's own words, exactly
       what will happen. One wording (`readQuestion`) for the pop-up, the Bell and the AD chat.
   No paid call: the transport is a fake (same as read-gone-shot-dup). */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/develop' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { parseScreenplayTextToLines, type ScreenplayLine } from '@/lib/screenplay-model';
import { readIfScriptChanged, _setTechPostForTests, _setReadAskForTests, type TechPost } from '@/lib/technical-script/run';
import { READ_NOT_NOW, READ_QUESTION_TITLE } from '@/lib/technical-script/apply';
import { storyboardShotName } from '@/lib/assistant-director/ad-plain-names';
import type { TechEntity } from '@/lib/technical-script/tech-script';

/** Fake model: one technical line per action line; `entities` = the cards it names. */
let entities: TechEntity[] = [];
const fakePost: TechPost = async ({ lines }) => {
    const scenes: Array<{ sceneHeadingLineId: string; lines: Array<{ kind: 'action'; text: string; sourceLineIds: string[]; presence: Record<string, never> }> }> = [];
    for (const l of lines) {
        if (l.type === 'scene-heading') scenes.push({ sceneHeadingLineId: l.id, lines: [] });
        else if (l.type === 'action' && l.text.trim()) scenes[scenes.length - 1]?.lines.push({ kind: 'action', text: l.text.trim(), sourceLineIds: [l.id], presence: {} });
    }
    return { answer: { entities, scenes }, model: 'fake', provider: 'fake' };
};
const asked: Array<{ title: string; message: string }> = [];
let answer = true;

const SCRIPT = 'INT. KITCHEN - DAY\n\nMaya pours coffee.\n\nSal flips eggs.\n\nDeke reads.\n\nINT. HALL - DAY\n\nMaya walks out.\n';
const lines = () => useScreenplayStore.getState().document!.lines;
const setLines = (l: ScreenplayLine[]) => useScreenplayStore.getState().updateLines(l);
const addAfter = (find: string, ...texts: string[]) => { const i = lines().findIndex((x) => x.text.trim() === find) + 1; setLines([...lines().slice(0, i), ...texts.map((text) => ({ id: `x-${text}`, type: 'action' as const, text })), ...lines().slice(i)]); };
const project = () => useProjectStore.getState().project!;
const scene1 = () => [...project().scenes].sort((a, b) => a.order - b.order)[0];
const shots = () => project().shotRows.filter((r) => r.sceneId === scene1().id).sort((a, b) => a.order - b.order);
const name = (id: string) => storyboardShotName(id, project()).replace('Storyboard Shot ', '');
/** The storyboard, in order: "1A=Maya pours coffee." … */
const board = () => shots().map((s) => `${name(s.id)}=${s.action}`);
const idsAndNames = () => shots().map((s) => `${s.id}:${name(s.id)}`);

async function readOnce() {
    useProjectStore.getState().newProject('Place');
    useScreenplayStore.getState().reset?.();
    setLines(parseScreenplayTextToLines(SCRIPT));
    const r = await readIfScriptChanged();
    expect(r?.ok, r?.message).toBe(true);
    expect(board()).toEqual(['1A=Maya pours coffee.', '1B=Sal flips eggs.', '1C=Deke reads.']);
    asked.length = 0;
}
/** Read again; every shot that was there keeps id + name + relative order. */
async function readAgain() {
    const before = idsAndNames();
    const r = await readIfScriptChanged();
    const kept = idsAndNames().filter((x) => before.includes(x));
    expect(kept, 'existing shots keep id, name and order').toEqual(before.filter((x) => kept.includes(x)));
    return { r, said: asked.splice(0).map((a) => a.message) };
}

beforeEach(() => {
    entities = [];
    answer = true;
    _setTechPostForTests(fakePost);
    _setReadAskForTests(async (title, message) => { asked.push({ title, message }); return answer; });
});
afterAll(() => { _setTechPostForTests(null); _setReadAskForTests(null); });

describe('Part 1 — a new shot sits where its line is', () => {
    it('a line in the middle (the live repro) → right after the shot above it, named with the next letter', async () => {
        await readOnce();
        addAfter('Sal flips eggs.', 'Sal hums.');
        const { r, said } = await readAgain();
        expect(r?.ok, r?.message).toBe(true);
        expect(board()).toEqual(['1A=Maya pours coffee.', '1B=Sal flips eggs.', '1D=Sal hums.', '1C=Deke reads.']);
        expect(said).toEqual(['Scene 1 · new line “Sal hums.” → new shot 1D, after 1B']);
    });

    it('a line at the top → first in the scene', async () => {
        await readOnce();
        addAfter('INT. KITCHEN - DAY', 'Rain on the window.');
        const { said } = await readAgain();
        expect(board()).toEqual(['1D=Rain on the window.', '1A=Maya pours coffee.', '1B=Sal flips eggs.', '1C=Deke reads.']);
        expect(said).toEqual(['Scene 1 · new line “Rain on the window.” → new shot 1D, first in the scene']);
    });

    it('a line at the bottom → last', async () => {
        await readOnce();
        addAfter('Deke reads.', 'June leaves.');
        const { said } = await readAgain();
        expect(board()).toEqual(['1A=Maya pours coffee.', '1B=Sal flips eggs.', '1C=Deke reads.', '1D=June leaves.']);
        expect(said).toEqual(['Scene 1 · new line “June leaves.” → new shot 1D, after 1C']);
    });

    it('two lines in a row → both there, in screenplay order', async () => {
        await readOnce();
        addAfter('Maya pours coffee.', 'Sal hums.', 'Deke sighs.');
        const { said } = await readAgain();
        expect(board()).toEqual(['1A=Maya pours coffee.', '1D=Sal hums.', '1E=Deke sighs.', '1B=Sal flips eggs.', '1C=Deke reads.']);
        expect(said).toEqual(['Scene 1 · new line “Sal hums.” → new shot 1D, after 1A\nScene 1 · new line “Deke sighs.” → new shot 1E, after 1D']);
    });

    it('the director\'s own order of the shots is never re-sorted — only the new shot is slotted in', async () => {
        await readOnce();
        // the director put 1C first by hand
        const [a, b, c] = shots();
        useProjectStore.getState().restoreProjectFields({ shotRows: project().shotRows.map((r) => (r.id === c.id ? { ...r, order: 0 } : r.id === a.id ? { ...r, order: 1 } : r.id === b.id ? { ...r, order: 2 } : r)) });
        expect(board()).toEqual(['1C=Deke reads.', '1A=Maya pours coffee.', '1B=Sal flips eggs.']);
        addAfter('Maya pours coffee.', 'Sal hums.');
        await readAgain();
        expect(board()).toEqual(['1C=Deke reads.', '1A=Maya pours coffee.', '1D=Sal hums.', '1B=Sal flips eggs.']);
    });
});

describe('Part 2 — the question says what will happen, in plain words', () => {
    it('add / change / delete in one read: one line each, by shot name and the script\'s words; never "gone", never "add them"', async () => {
        await readOnce();
        setLines(lines().filter((l) => l.text.trim() !== 'Deke reads.').map((l) => (l.text.trim() === 'Sal flips eggs.' ? { ...l, text: 'Sal flips two eggs.' } : l)));
        addAfter('Maya pours coffee.', 'Sal hums.');
        const { said } = await readAgain();
        expect(asked).toEqual([]);
        expect(said).toEqual([[
            'Scene 1 · new line “Sal hums.” → new shot 1D, after 1A',
            'Scene 1 · line changed “Sal flips two eggs.” → shot 1B is updated',
            'Scene 1 · line deleted “Deke reads.” → shot 1C is removed (nothing was made for it yet)',
        ].join('\n')]);
        expect(said[0]).not.toMatch(/gone|add them/);
        // the counts match what landed: 1 new, 1 updated, 1 removed
        expect(board()).toEqual(['1A=Maya pours coffee.', '1D=Sal hums.', '1B=Sal flips two eggs.']);
    });

    it('the title and the buttons; the Bell says the same words', async () => {
        await readOnce();
        addAfter('Deke reads.', 'June leaves.');
        const r = await readIfScriptChanged();
        expect(r?.ok).toBe(true);
        expect(asked[0].title).toBe(READ_QUESTION_TITLE);
        expect(READ_QUESTION_TITLE).toBe('Your script changed — update the storyboard?');
        expect(useErrorLogStore.getState().entries.some((e) => e.message === `${READ_QUESTION_TITLE}\n${asked[0].message}`)).toBe(true);
        const src = readFileSync(resolve(__dirname, '../lib/technical-script/run.ts'), 'utf8');
        expect(src).toMatch(/askDirector\(READ_QUESTION_TITLE, question, 'Update storyboard', 'Not now'\)/);
        expect(src).toMatch(/sayInADChat\(`\$\{READ_QUESTION_TITLE\}\\n\$\{question\}`\)/);
    });

    it('Story Bible lines: a new card, and which empty field a card gets', async () => {
        await readOnce();
        useProjectStore.getState().addBibleEntity('character', 'Maya', '');
        entities = [{ kind: 'character', name: 'MAYA', description: { age: '34' } }, { kind: 'prop', name: 'KEY' }];
        addAfter('Deke reads.', 'Maya finds a key.');
        const { said } = await readAgain();
        expect(said).toEqual([[
            'Scene 1 · new line “Maya finds a key.” → new shot 1D, after 1C',
            'Story Bible · Maya: age filled in',
            'Story Bible · new card: KEY',
        ].join('\n')]);
    });

    it('a long list shows the first 6 lines + "and N more"', async () => {
        await readOnce();
        addAfter('Deke reads.', ...Array.from({ length: 9 }, (_, i) => `Beat ${i + 1}.`));
        const { said } = await readAgain();
        const shown = said[0].split('\n');
        expect(shown).toHaveLength(7);
        expect(shown[6]).toBe('and 3 more');
        expect(shots()).toHaveLength(12); // all 9 landed
    });

    it('Not now: "Nothing changed. The storyboard and Story Bible stay as they were."', async () => {
        await readOnce();
        const before = JSON.stringify(shots());
        answer = false;
        addAfter('Deke reads.', 'June leaves.');
        const r = await readIfScriptChanged();
        expect(r?.message).toBe(READ_NOT_NOW);
        expect(READ_NOT_NOW).toBe('Nothing changed. The storyboard and Story Bible stay as they were.');
        expect(JSON.stringify(shots())).toBe(before);
    });

    it('the per-shot question for a deleted line under a shot with work', async () => {
        await readOnce();
        const b = shots()[1];
        useProjectStore.getState().restoreProjectFields({ shotRows: project().shotRows.map((r) => (r.id === b.id ? { ...r, media: { imageRef: 'media:p', videoRef: 'media:v' } as typeof r.media } : r)) });
        setLines(lines().filter((l) => l.text.trim() !== 'Sal flips eggs.'));
        await readIfScriptChanged();
        expect(asked.map((a) => a.message)).toEqual([
            'Scene 1 · line deleted “Sal flips eggs.” → 1B has a picture and a video: you choose next to keep or remove it',
            'The line for 1B was deleted. 1B has a picture and a video. Remove shot 1B, or keep it?',
        ]);
        expect(asked[1].title).toBe('The line for 1B was deleted');
    });
});
