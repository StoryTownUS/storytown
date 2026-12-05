// @vitest-environment jsdom
/* LOCK (owner 2026-11-30, read-gone-shot-dup — "the app must protect the user's intention; what the question says is
   what lands"). A script line DELETED from a scene: the automatic read asked "1 new shot, 1 gone", then the gone line's
   machine shot landed on the line before it as a DUPLICATE (1B = a second "Maya pours coffee."). Now: a machine shot
   whose lines are all gone is gone; a shot with the user's work stays, moved to the nearest line and marked "check this
   shot" (needs_review). The question's counts = the shots that really land / go. No paid call: the transport is fake
   (same as script-read-locks). */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/develop' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { parseScreenplayTextToLines, type ScreenplayLine } from '@/lib/screenplay-model';
import { readIfScriptChanged, _setTechPostForTests, _setReadAskForTests, type TechPost } from '@/lib/technical-script/run';
import { linesOfShot } from '@/lib/technical-script/tech-lines';
import { storyboardShotName } from '@/lib/assistant-director/ad-plain-names';
import type { ShotRow } from '@/lib/schema';

/** Fake model: one technical line per action line (the script-read-locks fake). */
const fakePost: TechPost = async ({ lines }) => {
    const scenes: Array<{ sceneHeadingLineId: string; lines: Array<{ kind: 'action'; text: string; sourceLineIds: string[]; presence: Record<string, never> }> }> = [];
    for (const l of lines) {
        if (l.type === 'scene-heading') scenes.push({ sceneHeadingLineId: l.id, lines: [] });
        else if (l.type === 'action' && l.text.trim()) scenes[scenes.length - 1]?.lines.push({ kind: 'action', text: l.text.trim(), sourceLineIds: [l.id], presence: {} });
    }
    return { answer: { entities: [], scenes }, model: 'fake', provider: 'fake' };
};
const asked: string[] = [];

const SCRIPT = 'INT. KITCHEN - DAY\n\nMaya pours coffee.\n\nSal flips eggs.\n\nDeke reads.\n\nINT. HALL - DAY\n\nMaya walks out.\n';
const lines = () => useScreenplayStore.getState().document!.lines;
const setLines = (l: ScreenplayLine[]) => useScreenplayStore.getState().updateLines(l);
const drop = (...texts: string[]) => setLines(lines().filter((l) => !texts.includes(l.text.trim())));
const addAfter = (find: string, text: string) => { const i = lines().findIndex((x) => x.text.trim() === find) + 1; setLines([...lines().slice(0, i), { id: `x-${text}`, type: 'action', text }, ...lines().slice(i)]); };
const project = () => useProjectStore.getState().project!;
const scene1 = () => [...project().scenes].sort((a, b) => a.order - b.order)[0];
const shots = () => project().shotRows.filter((r) => r.sceneId === scene1().id).sort((a, b) => a.order - b.order);
const shotOf = (action: string) => shots().find((s) => s.action === action)!;
const names = () => shots().map((s) => `${storyboardShotName(s.id, project()).replace('Storyboard Shot ', '')}=${s.action}`);
const patch = (id: string, p: Partial<ShotRow>) => useProjectStore.getState().restoreProjectFields({ shotRows: project().shotRows.map((r) => (r.id === id ? { ...r, ...p } : r)) });

async function readOnce() {
    useProjectStore.getState().newProject('Gone');
    useScreenplayStore.getState().reset?.();
    setLines(parseScreenplayTextToLines(SCRIPT));
    const r = await readIfScriptChanged();
    expect(r?.ok, r?.message).toBe(true);
    asked.length = 0;
}

/** Read again (Go ahead) and return what the question said + which shot ids came / went. */
async function readAgain() {
    const ids = new Set(shots().map((s) => s.id));
    const r = await readIfScriptChanged();
    expect(r?.ok, r?.message).toBe(true);
    const now = shots().map((s) => s.id);
    return { said: asked.splice(0).join(' | '), added: now.filter((id) => !ids.has(id)).length, gone: [...ids].filter((id) => !now.includes(id)).length };
}

/** No technical line is covered by two shots unless the user made it so. */
function noTwoOnOneLine() {
    const seen = shots().flatMap((s) => linesOfShot(s));
    expect(new Set(seen).size, names().join(', ')).toBe(seen.length);
}

beforeEach(() => {
    _setTechPostForTests(fakePost);
    // shot-box-tie Part 2: the per-shot question ("remove the shot, or keep it?") is answered Keep here
    _setReadAskForTests(async (_t, message) => { asked.push(message); return !/Remove shot \w+, or keep it\?/.test(message); });
});
afterAll(() => { _setTechPostForTests(null); _setReadAskForTests(null); });

describe('a deleted line\'s machine shot GOES (never a copy of the shot before it)', () => {
    it('the repro: delete "Sal flips eggs.", add "June leaves." → 1A Maya, 1B Deke, 1C June; the question\'s counts land', async () => {
        await readOnce();
        expect(names()).toEqual(['1A=Maya pours coffee.', '1B=Sal flips eggs.', '1C=Deke reads.']);
        const sal = shotOf('Sal flips eggs.').id;
        drop('Sal flips eggs.');
        addAfter('Deke reads.', 'June leaves.');
        const r = await readAgain();
        expect(r.said).toBe('Scene 1 · new line “June leaves.” → new shot 1D, after 1C\nScene 1 · line deleted “Sal flips eggs.” → shot 1B is removed (nothing was made for it yet)');
        // shot-box-tie Part 3: names are stored — 1C stays 1C, the new shot takes the next letter
        expect(names()).toEqual(['1A=Maya pours coffee.', '1C=Deke reads.', '1D=June leaves.']);
        expect(project().shotRows.some((s) => s.id === sal)).toBe(false);
        expect({ added: r.added, gone: r.gone }).toEqual({ added: 1, gone: 1 });
        noTwoOnOneLine();
    });

    it('the first line and the last line of a scene', async () => {
        await readOnce();
        drop('Maya pours coffee.');
        let r = await readAgain();
        expect(r.said).toBe('Scene 1 · line deleted “Maya pours coffee.” → shot 1A is removed (nothing was made for it yet)');
        expect({ added: r.added, gone: r.gone }).toEqual({ added: 0, gone: 1 });
        expect(names()).toEqual(['1B=Sal flips eggs.', '1C=Deke reads.']);
        noTwoOnOneLine();
        drop('Deke reads.');
        r = await readAgain();
        expect({ added: r.added, gone: r.gone }).toEqual({ added: 0, gone: 1 });
        expect(names()).toEqual(['1B=Sal flips eggs.']);
        noTwoOnOneLine();
    });

    it('two deletions in a row (two reads), and two at once', async () => {
        await readOnce();
        drop('Sal flips eggs.');
        expect((await readAgain()).gone).toBe(1);
        drop('Deke reads.');
        expect((await readAgain()).gone).toBe(1);
        expect(names()).toEqual(['1A=Maya pours coffee.']);
        noTwoOnOneLine();

        await readOnce();
        drop('Sal flips eggs.', 'Deke reads.');
        const r = await readAgain();
        expect(r.said.split('\n')).toHaveLength(2);
        expect(r.said).not.toMatch(/gone|add them/);
        expect({ added: r.added, gone: r.gone }).toEqual({ added: 0, gone: 2 });
        expect(names()).toEqual(['1A=Maya pours coffee.']);
    });
});

describe('a deleted line under a shot with the USER\'S work: the shot stays, flagged "check this shot"', () => {
    const cases: Array<[string, Partial<ShotRow>]> = [
        ['a picture', { media: { imageRef: 'media:pic-1' } as ShotRow['media'] }],
        ['notes', { notes: 'hold on the eggs' }],
        ['its own words', { action: 'Sal flips eggs, badly.' }],
    ];
    for (const [what, work] of cases) {
        it(`with ${what}`, async () => {
            await readOnce();
            const sal = shotOf('Sal flips eggs.').id;
            patch(sal, work);
            drop('Sal flips eggs.');
            await readAgain();
            const kept = project().shotRows.find((s) => s.id === sal)!;
            expect(kept, 'user work is never lost').toBeTruthy();
            expect(kept.screenplaySyncStatus).toBe('needs_review');
            expect(kept.reviewNote).toBe("can't find its words");
            expect(linesOfShot(kept)).toEqual([shotOf('Maya pours coffee.').techLineIds![0]]);
            expect(shots()).toHaveLength(3);
        });
    }
});
