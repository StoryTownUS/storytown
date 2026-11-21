// @vitest-environment jsdom
/* AD-T6 (owner's go 2026-11-06) — deleteScene removes ONE scene's lines from the script through the editor's
   OWN line action (screenplay-store updateLines, source 'editor' — what a writer's select + Delete does), never
   the old timeline DeleteSceneCommand. Identity by id (never a position); two scenes with the same heading → a
   loud "which one?"; asks first (heading + lines + shots/pictures on it); Ctrl+Z brings the same line ids back. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { sceneToDelete } from '@/lib/assistant-director/ad-scene-delete-tool';
import { cantClaimOf, checkReply } from '@/lib/assistant-director/ad-honesty';
import { beginADMove, endADMove, undoLastADStep, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { materializeScenesFromScreenplay } from '@/lib/materialize-scenes';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { ShotRow } from '@/lib/schema';

const lines = () => useScreenplayStore.getState().document?.lines ?? [];
const ids = () => lines().map((l) => l.id);

const SEED: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KITCHEN - DAY' },
    { id: 'a1', type: 'action', text: 'Mara cuts bread.' },
    { id: 'c1', type: 'character', text: 'MARA' },
    { id: 'd1', type: 'dialogue', text: 'Not now.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. ROOF - NIGHT' },
    { id: 'a2', type: 'action', text: 'Wind.' },
    { id: 'h3', type: 'scene-heading', text: 'INT. HALL - DAY' },
    { id: 'a3', type: 'action', text: 'Steps.' },
];

function seed(ls: ScreenplayLine[] = SEED) {
    useScreenplayStore.getState().updateLines(structuredClone(ls), 'editor');
    materializeScenesFromScreenplay(lines());
}
const sceneId = (heading: string) => useProjectStore.getState().project!.scenes.find((s) => s.heading === heading)!.id;

beforeEach(() => {
    __resetADSteps();
    useProjectStore.getState().newProject('blank');
    useScreenplayStore.getState().loadForProject(useProjectStore.getState().project!.id);
    seed();
});

describe('one action, two doors: the editor\'s own line action', () => {
    it('removes the scene\'s lines through updateLines(…, \'editor\') once; every other line keeps its id and place', async () => {
        const spy = vi.spyOn(useScreenplayStore.getState(), 'updateLines');
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: 'h2' } }, { approved: true });
        expect(o.status).toBe('done');
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0][1]).toBe('editor');
        expect(ids()).toEqual(['h1', 'a1', 'c1', 'd1', 'h3', 'a3']);
        for (const l of SEED.filter((x) => !['h2', 'a2'].includes(x.id))) expect(lines().find((x) => x.id === l.id)).toEqual(l);
        expect(o.status === 'done' && o.result.message).toMatch(/^Deleted the scene "EXT\. ROOF - NIGHT" \(2 lines\) from the script\./);
        spy.mockRestore();
    });

    it('the scene list follows the script (the empty scene is gone from the project)', async () => {
        const roof = sceneId('EXT. ROOF - NIGHT');
        await executeADTool({ tool: 'deleteScene', args: { scene: roof } }, { approved: true });
        expect(useProjectStore.getState().project!.scenes.some((s) => s.id === roof)).toBe(false);
    });

    it('never the old timeline DeleteSceneCommand', () => {
        const src = readFileSync(join(__dirname, '..', 'lib', 'assistant-director', 'ad-scene-delete-tool.ts'), 'utf8');
        expect(src).not.toMatch(/import[^;]*commands\/scene/);
        expect(src).toMatch(/updateLines\(next, 'editor'\)/);
    });
});

describe('asks first', () => {
    it('without a yes → needs-approval, the script untouched; the card names heading, lines and shots', async () => {
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: 'h1' } });
        expect(o.status).toBe('needs-approval');
        expect(ids()).toEqual(SEED.map((l) => l.id));
        if (o.status !== 'needs-approval') return;
        expect(o.prompt).toMatch(/^Delete the scene "INT\. KITCHEN - DAY" from the script\? The heading and its 3 lines go\./);
        expect(o.prompt).toMatch(/Ctrl\+Z brings it back\.$/);
    });

    it('the card counts the shots and pictures that hang on the scene, and says they stay when they hold work', () => {
        const p = useProjectStore.getState().project!;
        const kitchen = sceneId('INT. KITCHEN - DAY');
        const rows = [
            { sceneId: kitchen, media: { imageRef: 'media:pic-1' } },
            { sceneId: kitchen, media: null },
            { sceneId: sceneId('INT. HALL - DAY'), media: { imageRef: 'media:pic-2' } },
        ];
        const s = sceneToDelete(lines(), 'h1', { scenes: p.scenes, shotRows: rows });
        expect('error' in s).toBe(false);
        if ('error' in s) return;
        expect([s.shots, s.pictures, s.shotsGo]).toEqual([2, 1, false]);
        const q = getADTool('deleteScene')!.destroys!({ scene: 'h1' });
        expect(q).toMatch(/^Delete the scene "INT\. KITCHEN - DAY"/);
    });
});

describe('identity by id, never a position', () => {
    it('after a reorder, the heading line id still deletes the right scene', async () => {
        // the writer moves the Hall scene to the top (same ids, new order)
        const byId = new Map(SEED.map((l) => [l.id, l]));
        seed(['h3', 'a3', 'h1', 'a1', 'c1', 'd1', 'h2', 'a2'].map((i) => byId.get(i)!));
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: 'h1' } }, { approved: true });
        expect(o.status).toBe('done');
        expect(ids()).toEqual(['h3', 'a3', 'h2', 'a2']);
    });

    it('after a reorder, the project scene id still deletes the right scene', async () => {
        const hall = sceneId('INT. HALL - DAY');
        const byId = new Map(SEED.map((l) => [l.id, l]));
        seed(['h3', 'a3', 'h1', 'a1', 'c1', 'd1', 'h2', 'a2'].map((i) => byId.get(i)!));
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: hall } }, { approved: true });
        expect(o.status).toBe('done');
        expect(ids()).toEqual(['h1', 'a1', 'c1', 'd1', 'h2', 'a2']);
    });

    it('a number is not a scene ("2" deletes nothing)', async () => {
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: '2' } }, { approved: true });
        expect(o.status).toBe('error');
        expect(ids()).toEqual(SEED.map((l) => l.id));
    });
});

describe('two scenes with the same heading → ask which, never pick one', () => {
    it('heading words that fit two scenes → a loud error listing both by id; nothing deleted; no ask card', async () => {
        seed([...SEED, { id: 'h4', type: 'scene-heading', text: 'INT. KITCHEN - DAY' }, { id: 'a4', type: 'action', text: 'Later. Crumbs.' }]);
        expect(getADTool('deleteScene')!.destroys!({ scene: 'int. kitchen - day' })).toBeNull();
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: 'int. kitchen - day' } }, { approved: true });
        expect(o.status).toBe('error');
        const msg = o.status === 'error' ? o.result.message : '';
        expect(msg).toMatch(/There are 2 scenes called "int\. kitchen - day"/);
        expect(msg).toContain('heading line id h1 — starts "Mara cuts bread."');
        expect(msg).toContain('heading line id h4 — starts "Later. Crumbs."');
        expect(msg).toMatch(/Ask the director which one/);
        expect(ids()).toHaveLength(10);
        // the id picks exactly one
        const ok = await executeADTool({ tool: 'deleteScene', args: { scene: 'h4' } }, { approved: true });
        expect(ok.status).toBe('done');
        expect(ids()).toEqual(SEED.map((l) => l.id));
    });
});

describe('Ctrl+Z brings the scene back with the same line ids', () => {
    it('one AD step: undo restores every line, same ids, same words, same place; the scene comes back', async () => {
        const roof = sceneId('EXT. ROOF - NIGHT');
        beginADMove();
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: 'h2' } }, { approved: true });
        endADMove();
        expect(o.status).toBe('done');
        expect(ids()).not.toContain('h2');
        const u = undoLastADStep();
        expect(u.ok, u.message).toBe(true);
        expect(lines()).toEqual(SEED);
        expect(useProjectStore.getState().project!.scenes.some((s) => s.id === roof)).toBe(true);
    });
});

describe('loud errors', () => {
    it('an unknown scene says so and deletes nothing', async () => {
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: 'INT. MOON - NIGHT' } }, { approved: true });
        expect(o.status).toBe('error');
        expect(o.status === 'error' ? o.result.message : '').toMatch(/Nothing was deleted|nothing was deleted/);
        expect(ids()).toEqual(SEED.map((l) => l.id));
    });
    it('the whole script is one scene → refused (a script is never left empty)', async () => {
        seed(SEED.slice(0, 4));
        const o = await executeADTool({ tool: 'deleteScene', args: { scene: 'h1' } }, { approved: true });
        expect(o.status).toBe('error');
        expect(o.status === 'error' ? o.result.message : '').toMatch(/whole script/);
        expect(ids()).toEqual(['h1', 'a1', 'c1', 'd1']);
    });
});

describe('honesty', () => {
    it('a false "I can\'t delete a scene" is caught; "removing text" stays an honest refusal', () => {
        expect(cantClaimOf("I can't delete that scene for you.")?.key).toBe('deleteScene');
        expect(cantClaimOf("I'm unable to remove the kitchen scene.")?.key).toBe('deleteScene');
        expect(cantClaimOf("I can't delete the shots in that scene.")).toBeUndefined();
        expect(checkReply("I can't do that at this time — removing text in the script isn't open to me yet. You can do it yourself in the Write tab.", []).ok).toBe(true);
    });
});

/* AD-F1 (live ★2, 2026-11-06): import → deleteScene → Ctrl+Z gave back 6 storyboard shots, not 7. Real import path. */
const STAR2 = `INT. ROOFTOP - NIGHT

MAYA (30s) stands at the edge, city lights below. Biscuit the dog sits beside her.

MAYA
You think they saw us?

Biscuit whines.

EXT. STREET - DAWN

Maya walks Biscuit past a closed bakery. A pigeon named Coo lands on the bench.

MAYA
Morning, Coo.

INT. BAKERY - DAY

The baker unlocks the door. Maya hesitates outside, then steps in.
`;

describe('AD-F1: Ctrl+Z of a scene delete gives back EXACTLY the storyboard shots', () => {
    async function importStar2() {
        __resetADSteps();
        useProjectStore.getState().newProject('Star2 Test');
        useScreenplayStore.getState().loadForProject(useProjectStore.getState().project!.id);
        const { importScreenplayFile } = await import('@/lib/screenplay-import');
        const r = await importScreenplayFile(new File([STAR2], 'star2.fountain', { type: 'text/plain' }));
        expect(r.ok, r.error).toBe(true);
    }
    const snap = () => {
        const p = useProjectStore.getState().project!;
        return { rowIds: p.shotRows.map((r) => r.id), rows: structuredClone(p.shotRows), scenes: structuredClone(p.scenes), lines: structuredClone(lines()) };
    };
    const headingId = (words: string) => lines().find((l) => l.type === 'scene-heading' && l.text.startsWith(words))!.id;

    for (const [name, words] of [['STREET', 'EXT. STREET'], ['ROOFTOP', 'INT. ROOFTOP']] as const) {
        it(`${name}: 7 shots → delete → undo → the same 7 rows (ids, order, data), and a re-materialize keeps them`, async () => {
            await importStar2();
            const was = snap();
            expect(was.scenes).toHaveLength(3);
            expect(was.rowIds).toHaveLength(7);
            const sceneOf = useProjectStore.getState().project!.scenes.find((s) => s.heading.startsWith(words))!.id;
            const onIt = was.rows.filter((r) => r.sceneId === sceneOf).length;
            expect(onIt).toBeGreaterThan(0);

            beginADMove();
            const o = await executeADTool({ tool: 'deleteScene', args: { scene: headingId(words) } }, { approved: true });
            endADMove();
            expect(o.status, o.status === 'error' ? o.result.message : '').toBe('done');
            // Only the deleted scene's shots go; every other shot stays EXACTLY as it was (same id, scene, lines, order).
            const left = useProjectStore.getState().project!.shotRows;
            expect(left).toHaveLength(7 - onIt);
            expect(left).toEqual(was.rows.filter((r: ShotRow) => r.sceneId !== sceneOf));

            // ShotListPanel's populate (same options it passes; one hash cache for the mounted panel) fires 0.8 s
            // after the edit — OUTSIDE the AD step — and again after the undo.
            const panelCache = new Map<string, string>();
            const panelPass = () => materializeScenesFromScreenplay(lines(), {
                directingStyleId: 'classical', styleVector: null, hashCache: panelCache, forceResyncSceneIds: new Set(), derivationChanged: false,
            });
            panelPass();
            expect(useProjectStore.getState().project!.shotRows).toEqual(left);

            const u = undoLastADStep();
            expect(u.ok, u.message).toBe(true);
            const back = snap();
            expect(back.rowIds).toEqual(was.rowIds);
            expect(back.rows).toEqual(was.rows);
            expect(back.scenes).toEqual(was.scenes);
            expect(back.lines).toEqual(was.lines);

            // What re-derives after the undo must not change the restored rows (identity by id).
            panelPass();
            materializeScenesFromScreenplay(lines());
            const after = snap();
            expect(after.rowIds).toEqual(was.rowIds);
            expect(after.rows).toEqual(was.rows);
            expect(after.scenes.map((s) => s.id)).toEqual(was.scenes.map((s) => s.id));
        });
    }
});
