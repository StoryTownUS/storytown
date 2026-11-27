/* The AD's QUICK PIECE storyboard (the owner, 2026-10-15): no screenplay, a short
   thing, straight to shots — and every shot carries its picture prompt. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { executeADTool, askFor } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { readQuickPlan, toMovement, QUICK_MAX_SHOTS } from '@/lib/assistant-director/ad-quick-piece';
import { AD_VOICE } from '@/lib/assistant-director/ad-persona';
import { everyHouseRule } from '@/lib/assistant-director/ad-persona-operations';
// AD-S2: the old single persona text = the voice + every house rule (every department open).
const AD_PERSONA_BASE = AD_VOICE + '\n\n' + everyHouseRule();
import { useProjectStore } from '@/stores/project-store';

let scriptLines = 0;
vi.mock('@/stores/screenplay-store', () => ({
    useScreenplayStore: { getState: () => ({ document: { lines: Array.from({ length: scriptLines }, () => ({ type: 'action', text: 'x' })) } }) },
}));

const DOG = 'Biscuit, a scruffy tan terrier with one floppy ear and a red collar';
const KITCHEN = 'a sunny small apartment kitchen, white tiles, morning light through the window, 35mm film look';
const shot = (action: string, extra: Record<string, unknown> = {}) => ({
    action, prompt: `${DOG}, ${action.toLowerCase()}, in ${KITCHEN}`, framing: 'MS', seconds: 3, characters: ['Biscuit'], location: 'Kitchen', ...extra,
});
const PLAN = {
    withoutBiblePictures: true, // these tests are about the storyboard itself; Bible-first is tested in ad-quick-order
    title: 'The Toast Heist',
    idea: 'A dog steals toast while the owner looks away.',
    look: '35mm film, warm morning light',
    characters: [{ name: 'Biscuit', description: DOG }],
    locations: [{ name: 'Kitchen', description: KITCHEN }],
    shots: [
        shot('Biscuit stares up at the toast on the counter', { framing: 'close up', movement: 'slow push in' }),
        shot('The owner turns to the window', { framing: 'wide' }),
        shot('Biscuit leaps and snatches the toast', { movement: 'handheld', seconds: 2 }),
        shot('Biscuit chews innocently under the table', { framing: 'CU', seconds: 4 }),
    ],
};

describe('storyboardQuickPiece — straight to shots, with prompts', () => {
    beforeEach(() => { scriptLines = 0; useProjectStore.getState().newProject('Untitled'); });

    it('asks first, in plain words, with the shot count and running time', async () => {
        expect((await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } })).status).toBe('needs-approval');
        const q = askFor(getADTool('storyboardQuickPiece')!, { plan: PLAN });
        expect(q).toMatch(/^Lay out "The Toast Heist" on the storyboard — 4 shots, about 12 seconds, each with its picture prompt ready\?/);
    });

    it('lays out the shots, EACH with its picture prompt, framing, move and seconds', async () => {
        const out = await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } }, { approved: true });
        expect(out.status).toBe('done');
        const p = useProjectStore.getState().project!;
        expect(p.name).toBe('The Toast Heist');                 // placeholder name takes the title
        expect(p.scenes).toHaveLength(1);
        expect(p.scenes[0].storyboardOnly).toBe(true);       // a real scene, not "not in the script"
        expect(p.shotRows).toHaveLength(4);
        for (const r of p.shotRows) expect(r.prompt).toContain('scruffy tan terrier'); // the look is in every prompt
        expect(p.shotRows[0].shotFraming).toBe('CU');
        expect(p.shotRows[0].movement).toBe('push-in');
        expect(p.shotRows[1].shotFraming).toBe('WS');
        expect(p.shotRows[2].movement).toBe('handheld');
        expect(p.shotRows.map((r) => r.durationSeconds)).toEqual([3, 3, 2, 4]);
        const dog = p.bibleEntities.find((e) => e.name === 'Biscuit')!;
        expect(p.shotRows.every((r) => r.characterIds.includes(dog.id))).toBe(true); // bound by id
        if (out.status === 'done') {
            expect(out.result.message).toMatch(/4 of 4 with a picture prompt/);
            expect((out.result.data as { navigateTo: string }).navigateTo).toBe('/storyboard');
        }
    });

    it('refuses on a project that has a screenplay — the script is the source', async () => {
        scriptLines = 40;
        const out = await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } }, { approved: true });
        expect(out.status).toBe('error');
        expect(useProjectStore.getState().project!.shotRows).toHaveLength(0);
    });

    it('refuses a shot with no picture prompt (nothing half-built)', () => {
        const bad = { ...PLAN, shots: [...PLAN.shots, { action: 'Owner screams', prompt: '' }] };
        const r = readQuickPlan(bad);
        expect('error' in r && r.error).toMatch(/Shot 5 has no picture prompt/);
    });

    it('is only for quick pieces: too many shots → suggests a screenplay', () => {
        const long = { ...PLAN, shots: Array.from({ length: QUICK_MAX_SHOTS + 1 }, (_, i) => shot(`Beat ${i}`)) };
        const r = readQuickPlan(long);
        expect('error' in r && r.error).toMatch(/wants a screenplay first/);
    });

    it('adds after existing scenes and reuses Bible names', async () => {
        const s = useProjectStore.getState();
        s.addScene('EXISTING SCENE');
        s.addBibleEntity('character', 'Biscuit', 'already here');
        await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } }, { approved: true });
        const p = useProjectStore.getState().project!;
        expect(p.scenes.map((x) => x.heading ?? x.title ?? '')[0]).toMatch(/EXISTING SCENE/);
        expect(p.scenes).toHaveLength(2);
        expect(p.bibleEntities.filter((e) => e.name === 'Biscuit')).toHaveLength(1);
    });

    it('clears an empty UNTITLED SCENE placeholder but keeps real or filled scenes', async () => {
        const s = useProjectStore.getState();
        s.addScene('UNTITLED SCENE');
        const q = askFor(getADTool('storyboardQuickPiece')!, { plan: PLAN });
        expect(q).not.toMatch(/goes after your/);              // the placeholder isn't "your scene"
        await executeADTool({ tool: 'storyboardQuickPiece', args: { plan: PLAN } }, { approved: true });
        const heads = useProjectStore.getState().project!.scenes.map((x) => x.heading);
        expect(heads.some((h) => /UNTITLED SCENE/i.test(h))).toBe(false);
    });

    it('camera words map to the app\'s moves', () => {
        expect(toMovement('slow push in')).toBe('push-in');
        expect(toMovement('follow him')).toBe('tracking');
        expect(toMovement('locked off')).toBe('static');
    });

    it('the persona knows when: quick + no screenplay → ask a few questions, then offer', () => {
        expect(AD_PERSONA_BASE).toMatch(/Quick pieces are different/);
        expect(AD_PERSONA_BASE).toMatch(/The storyboard: only then lay out the shots/);
    });
});
