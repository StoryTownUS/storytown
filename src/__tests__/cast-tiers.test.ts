/* Cast tiers (owner 2026-10-30): principal · supporting · background. A tier is for ONE person;
   a crowd is a background GROUP, not a tier. The card menu and the AD share one door (setCastTier). */
import { describe, it, expect, beforeEach } from 'vitest';
import { castTierOf, speakingNames } from '@/lib/background-cast';
import { setCastTier } from '@/lib/bible-actions';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useProjectStore } from '@/stores/project-store';
import { autoBlockScene, emptySceneCoverage, proposeCoverage, type SceneScript } from '@/lib/coverage';
import type { ScreenplayLine } from '@/lib/screenplay-model';

const DINER: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - DAY" },
    { id: 'a1', type: 'action', text: 'MAYA watches the door. SAL at the grill. DEKE, WALT and JUNE eat.' },
    { id: 'c1', type: 'character', text: 'SAL' },
    { id: 'd1', type: 'dialogue', text: 'You waiting on someone, hon?' },
    { id: 'c2', type: 'character', text: 'MAYA' },
    { id: 'd2', type: 'dialogue', text: 'Not anymore.' },
    { id: 'a2', type: 'action', text: 'She sits in the window booth.' },
];
const script: SceneScript = { sceneId: 's1', number: 1, heading: DINER[0].text, lines: DINER };

describe('the tier guess and the director’s pick', () => {
    const spoken = speakingNames(DINER);
    it('speaks → principal, silent → background; a set tier always wins', () => {
        expect([...spoken].sort()).toEqual(['MAYA', 'SAL']);
        expect(castTierOf({ name: 'Maya' }, spoken)).toBe('principal');
        expect(castTierOf({ name: 'Deke' }, spoken)).toBe('background');
        expect(castTierOf({ name: 'Sal', castTier: 'supporting' }, spoken)).toBe('supporting');
        expect(castTierOf({ name: 'Walt', castTier: 'principal' }, spoken)).toBe('principal');
        expect(castTierOf({ name: 'Anyone' }, new Set())).toBe('principal'); // no script yet: nothing to judge by
    });
});

describe('one door: the card menu and the AD both set the tier', () => {
    beforeEach(() => useProjectStore.getState().newProject('Untitled'));
    const add = (name: string, extra: object = {}) => {
        return useProjectStore.getState().addBibleEntity('character', name, undefined, extra).id;
    };
    it('setCastTier saves and reads back; a crowd has no tier', () => {
        const sal = add('Sal');
        expect(setCastTier(sal, 'supporting').castTier).toBe('supporting');
        const crowd = add('Diner crowd', { castKind: 'background-group', headcount: 12 });
        expect(() => setCastTier(crowd, 'principal')).toThrow(/crowd/);
        expect(() => setCastTier(sal, 'star' as never)).toThrow(/Principal, Supporting or Background/);
    });
    it('the AD tool is the same action, by name', async () => {
        const deke = add('Deke');
        const r = await getADTool('setCastTier')!.run({ name: 'deke', tier: 'background' });
        expect(r.ok).toBe(true);
        expect(useProjectStore.getState().project!.bibleEntities.find((e) => e.id === deke)!.castTier).toBe('background');
        expect((await getADTool('setCastTier')!.run({ name: 'Nobody', tier: 'background' })).ok).toBe(false);
    });
});

describe('the scene plan reads the tiers', () => {
    const chars = [
        { id: 'maya', name: 'Maya' }, { id: 'sal', name: 'Sal' },
        { id: 'deke', name: 'Deke', extra: true as const }, { id: 'walt', name: 'Walt', extra: true as const },
    ];
    it('background people are in the Wide only — no Medium, no Close', () => {
        const p = proposeCoverage(script, emptySceneCoverage('s1'), chars);
        const wide = p.setups.find((s) => s.subjectIds.length > 1)!;
        expect(wide.subjectIds).toEqual(expect.arrayContaining(['deke', 'walt']));
        const singles = p.setups.filter((s) => s.subjectIds.length === 1).flatMap((s) => s.subjectIds);
        expect(singles).not.toContain('deke');
        expect(singles).not.toContain('walt');
        expect(new Set(singles)).toEqual(new Set(['maya', 'sal']));
    });
    it('background people stand behind the action, and the cameras are placed around the action only', () => {
        const p = proposeCoverage(script, emptySceneCoverage('s1'), chars);
        const cov = autoBlockScene({ ...emptySceneCoverage('s1'), setups: p.setups }, { id: 's1' }, chars);
        const pos = cov.actorPositions;
        expect(Object.keys(pos).sort()).toEqual(['deke', 'maya', 'sal', 'walt']);
        // behind = further from the cameras' side (cameras sit down the plan, larger y)
        expect(Math.max(pos.deke.y, pos.walt.y)).toBeLessThan(Math.min(pos.maya.y, pos.sal.y));
        expect(autoBlockScene(cov, { id: 's1' }, chars)).toBe(cov); // stable: nothing left to do
    });
});

describe('the Bible view: hide tiers (a view only, one door with the AD)', () => {
    it('showCastTiers sets the same hidden list the arrange menu uses', async () => {
        const { useBibleViewStore } = await import('@/stores/bible-view-store');
        const r = await getADTool('showCastTiers')!.run({ show: 'principal, supporting' });
        expect(r.ok).toBe(true);
        expect(useBibleViewStore.getState().hiddenTiers).toEqual(['background']);
        useBibleViewStore.getState().toggleTier('background');
        expect(useBibleViewStore.getState().hiddenTiers).toEqual([]);
        expect((await getADTool('showCastTiers')!.run({ show: 'stars' })).ok).toBe(false);
    });
});
