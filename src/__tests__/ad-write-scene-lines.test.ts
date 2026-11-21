// @vitest-environment jsdom
/* t_b1f894f6 — the AD writes the lines INSIDE a scene (action + dialogue) through the screenplay
   editor's OWN line action (screenplay-store updateLines, source 'editor' — what the editor's Enter/paste
   uses). ADD, NEVER OVERRIDE: written lines keep their ids and words. Unknown scene → a loud failure.
   addScene now puts the heading on the Write page (the script), not only in the project's scene list.
   Runs through executeADTool (change check included), the same path the AD chat uses. */
import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool, getADMenuGroups } from '@/lib/assistant-director/ad-tools';
import { AD_VOICE } from '@/lib/assistant-director/ad-persona';
import { everyHouseRule } from '@/lib/assistant-director/ad-persona-operations';
// AD-S2: the old single persona text = the voice + every house rule (every department open).
const AD_PERSONA_BASE = AD_VOICE + '\n\n' + everyHouseRule();
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import type { ScreenplayLine } from '@/lib/screenplay-model';

const lines = () => useScreenplayStore.getState().document?.lines ?? [];
async function done(tool: string, args: Record<string, unknown>) {
    const o = await executeADTool({ tool, args }, { approved: true });
    if (o.status === 'needs-approval') throw new Error(`${tool}: needs approval`);
    return o;
}

const SEED: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KITCHEN - DAY' },
    { id: 'a1', type: 'action', text: 'Mara cuts bread.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. ROOF - NIGHT' },
    { id: 'a2', type: 'action', text: 'Wind.' },
];

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
    const pid = useProjectStore.getState().project!.id;
    useScreenplayStore.getState().loadForProject(pid);
    useScreenplayStore.getState().updateLines(structuredClone(SEED), 'editor');
});

describe('writeSceneLines — registered on the Direct menu', () => {
    it('is a tool labelled "Write in a scene" in the Direct group', () => {
        const t = getADTool('writeSceneLines');
        expect(t?.label).toBe('Write in a scene');
        const direct = getADMenuGroups().find((g) => g.heading === 'Direct');
        expect(direct?.items.some((i) => i.toolKey === 'writeSceneLines')).toBe(true);
    });
});

describe('writeSceneLines — adds after the scene\'s last line, in order, never overriding', () => {
    it('by heading: N new lines land after the scene\'s last line with the right types; written lines unchanged', async () => {
        const o = await done('writeSceneLines', {
            scene: 'int. kitchen - day',
            lines: [
                { type: 'action', text: 'The kettle screams.' },
                { type: 'character', text: 'MARA' },
                { type: 'parenthetical', text: '(quietly)' },
                { type: 'dialogue', text: 'Not now.' },
            ],
        });
        expect(o.status).toBe('done');
        const ls = lines();
        expect(ls.map((l) => l.text)).toEqual([
            'INT. KITCHEN - DAY', 'Mara cuts bread.',
            'The kettle screams.', 'MARA', '(quietly)', 'Not now.',
            'EXT. ROOF - NIGHT', 'Wind.',
        ]);
        expect(ls.slice(2, 6).map((l) => l.type)).toEqual(['action', 'character', 'parenthetical', 'dialogue']);
        // existing lines: same ids, same words, same types
        for (const s of SEED) expect(ls.find((l) => l.id === s.id)).toEqual(s);
        // new ids are fresh and unique
        const ids = ls.map((l) => l.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('by scene id (project scene) and into the LAST scene', async () => {
        const { materializeScenesFromScreenplay } = await import('@/lib/materialize-scenes');
        materializeScenesFromScreenplay(lines());
        const roof = useProjectStore.getState().project!.scenes.find((s) => s.heading === 'EXT. ROOF - NIGHT')!;
        const o = await done('writeSceneLines', { scene: roof.id, lines: [{ type: 'action', text: 'A door slams.' }] });
        expect(o.status).toBe('done');
        expect(lines().map((l) => l.text)).toEqual(['INT. KITCHEN - DAY', 'Mara cuts bread.', 'EXT. ROOF - NIGHT', 'Wind.', 'A door slams.']);
    });

    it('after a named line (afterLineId) inside the scene', async () => {
        const o = await done('writeSceneLines', { scene: 'h1', afterLineId: 'h1', lines: [{ type: 'action', text: 'Morning light.' }] });
        expect(o.status).toBe('done');
        expect(lines().map((l) => l.id).slice(0, 3)).toEqual(['h1', expect.any(String), 'a1']);
        expect(lines()[1]).toMatchObject({ type: 'action', text: 'Morning light.' });
    });

    it('goes through the editor\'s own line action (updateLines, source "editor")', async () => {
        const real = useScreenplayStore.getState().updateLines;
        const seen: unknown[][] = [];
        useScreenplayStore.setState({ updateLines: (...a: Parameters<typeof real>) => { seen.push(a); return real(...a); } } as never);
        try {
            await done('writeSceneLines', { scene: 'EXT. ROOF - NIGHT', lines: [{ type: 'action', text: 'Rain.' }] });
        } finally { useScreenplayStore.setState({ updateLines: real } as never); }
        expect(seen).toHaveLength(1);
        expect(seen[0][1]).toBe('editor');
    });
});

describe('writeSceneLines — loud failures, nothing changes', () => {
    it('unknown scene → fails with a clear message', async () => {
        const o = await executeADTool({ tool: 'writeSceneLines', args: { scene: 'INT. NOWHERE - DAY', lines: [{ type: 'action', text: 'x' }] } }, { approved: true });
        expect(o.status).toBe('error');
        expect(JSON.stringify(o)).toMatch(/INT\. NOWHERE - DAY/);
        expect(lines()).toEqual(SEED);
    });
    it('a bad line type, an empty line list, or an afterLineId outside the scene → fails', async () => {
        for (const args of [
            { scene: 'h1', lines: [{ type: 'scene-heading', text: 'INT. X - DAY' }] },
            { scene: 'h1', lines: [] },
            { scene: 'h1', lines: [{ type: 'action', text: '   ' }] },
            { scene: 'h1', afterLineId: 'a2', lines: [{ type: 'action', text: 'x' }] },
        ]) {
            const o = await executeADTool({ tool: 'writeSceneLines', args }, { approved: true });
            expect(o.status, JSON.stringify(args)).toBe('error');
        }
        expect(lines()).toEqual(SEED);
    });
    it('two scenes with the same heading → asks for the scene id instead of guessing', async () => {
        useScreenplayStore.getState().updateLines([...structuredClone(SEED), { id: 'h3', type: 'scene-heading', text: 'INT. KITCHEN - DAY' }], 'editor');
        const o = await executeADTool({ tool: 'writeSceneLines', args: { scene: 'INT. KITCHEN - DAY', lines: [{ type: 'action', text: 'x' }] } }, { approved: true });
        expect(o.status).toBe('error');
    });
});

describe('addScene → writeSceneLines lands heading + action on the Write page', () => {
    it('the orchestra pit scene: heading line + action line in the screenplay, and a project scene for it', async () => {
        const a = await done('addScene', { heading: 'INT. ORCHESTRA PIT - NIGHT' });
        expect(a.status).toBe('done');
        const head = lines().find((l) => l.type === 'scene-heading' && l.text === 'INT. ORCHESTRA PIT - NIGHT');
        expect(head).toBeTruthy();
        expect(useProjectStore.getState().project!.scenes.some((s) => s.heading === 'INT. ORCHESTRA PIT - NIGHT')).toBe(true);
        const w = await done('writeSceneLines', {
            scene: 'INT. ORCHESTRA PIT - NIGHT',
            lines: [{ type: 'action', text: 'The cellist tunes her strings alone in the dark.' }],
        });
        expect(w.status).toBe('done');
        const ls = lines();
        const i = ls.findIndex((l) => l.id === head!.id);
        expect(ls[i + 1]).toMatchObject({ type: 'action', text: 'The cellist tunes her strings alone in the dark.' });
        for (const s of SEED) expect(ls.find((l) => l.id === s.id)).toEqual(s);
    });

    it('on a blank page the heading fills the one empty line (no stray blank line above it)', async () => {
        useProjectStore.getState().newProject('blank2');
        const pid = useProjectStore.getState().project!.id;
        useScreenplayStore.setState({ document: null } as never);
        useScreenplayStore.getState().loadForProject(pid);
        await done('addScene', { heading: 'INT. ORCHESTRA PIT - NIGHT' });
        expect(lines()[0]).toMatchObject({ type: 'scene-heading', text: 'INT. ORCHESTRA PIT - NIGHT' });
    });
});

describe('persona', () => {
    it('tells the AD to write the scene\'s lines itself, never to make the director type them', () => {
        expect(AD_PERSONA_BASE).toMatch(/writeSceneLines/);
    });
});
