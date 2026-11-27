/* Coverage C6a (t_742d97f1): placement words for a shot — pure, from saved plan data only.
   Room: 8 × 6 m interior, North up (northDeg 0), wall 1 (top) has words.
   LEO (2,3) faces +x, MARA (4,3) faces -x: they face each other across the 180° line (y = 3). */

import { describe, it, expect } from 'vitest';
import { defaultFloorPlan, emptySceneCoverage, facingDetail, placementWords, rectSides, type Actor, type CameraSetup, type SceneCoverage } from '@/lib/coverage';

const NAMES: Record<string, string> = { mara: 'MARA', leo: 'LEO', ana: 'ANA' };
const ctx = { characterName: (id: string) => NAMES[id] };

const actor = (id: string, x: number, y: number, facingDeg: number, pronoun?: Actor['pronoun']): Actor => ({ id, name: id, x, y, facingDeg, pronoun });

const SOUTH: CameraSetup = {
    id: 'set-a', label: '1A', framing: 'MS', lens: '35mm', x: 3, y: 5.8, aim: { x: 3, y: 3 },
    subjectIds: ['mara', 'leo'], lineIds: [], order: 1,
};
/** Same lens and distance, across the line (north side, looking down the plan). */
const NORTH: CameraSetup = { ...SOUTH, id: 'set-b', label: '1B', y: 0.2, aim: { x: 3, y: 3 }, order: 2 };

function scene(setups: CameraSetup[] = [SOUTH, NORTH], actors: Actor[] = [actor('leo', 2, 3, 0, 'he'), actor('mara', 4, 3, 180, 'she')]): SceneCoverage {
    const plan = defaultFloorPlan({ id: 'sc1', heading: 'INT. FLAT - NIGHT' }, { widthM: 8, depthM: 6 });
    plan.walls = plan.walls.map((w) => (w.id === 'wall-1' ? { ...w, description: 'tall windows over the harbour' } : w));
    const cov = emptySceneCoverage('sc1', plan);
    return { ...cov, setups, actorPositions: Object.fromEntries(actors.map((a) => [a.id, a])) };
}

describe('placementWords: the whole sentence', () => {
    it('a two-shot from the south side of the line', () => {
        const p = placementWords(scene(), 'set-a', ctx);
        expect(p.text).toBe(
            'Medium shot of LEO and MARA, 3 m away, 35 mm. ' +
            'LEO is in the left third of the frame, in profile, looking toward frame-right. ' +
            'MARA is in the right third of the frame, in profile, looking toward frame-left. ' +
            'Behind the subject we see the North side, tall windows over the harbour.',
        );
        expect(p.parts.missing).toEqual([]);
        expect(p.parts.lensMm).toBe(35);
        expect(p.parts.middle.map((m) => m.id)).toEqual(['leo', 'mara']);
        expect(p.parts.background.sideIds).toEqual(['wall-1']);
    });
    it('a bad setup id is a loud error', () => {
        expect(() => placementWords(scene(), 'nope', ctx)).toThrow(/camera setup/i);
    });
});

describe('180° line: frame sides flip when the camera crosses the line', () => {
    it('south side: LEO left, MARA right; north side: MARA left, LEO right', () => {
        const s = placementWords(scene(), 'set-a', ctx).parts;
        const n = placementWords(scene(), 'set-b', ctx).parts;
        const third = (ps: typeof s, id: string) => ps.middle.find((m) => m.id === id)!.third;
        expect([third(s, 'leo'), third(s, 'mara')]).toEqual(['left', 'right']);
        expect([third(n, 'leo'), third(n, 'mara')]).toEqual(['right', 'left']);
        // they still look at each other: each looks toward the other one's side of frame
        const looks = (ps: typeof s, id: string) => ps.middle.find((m) => m.id === id)!.looks;
        expect([looks(s, 'leo'), looks(s, 'mara')]).toEqual(['right', 'left']);
        expect([looks(n, 'leo'), looks(n, 'mara')]).toEqual(['left', 'right']);
        // the background is the other wall now (the South side)
        expect(n.background.sideIds).toEqual(['wall-3']);
        expect(n.background.text).toContain('the South side');
    });
    it('a single names the side of the subject the camera is on, and it flips', () => {
        const single = (cam: CameraSetup) => placementWords(scene([{ ...cam, subjectIds: ['mara'] }]), cam.id, ctx);
        expect(single(SOUTH).parts.camera).toBe("Medium shot of MARA from her left side, 3 m away, 35 mm.");
        expect(single(NORTH).parts.camera).toBe("Medium shot of MARA from her right side, 3 m away, 35 mm.");
    });
});

describe('facing relative to the camera', () => {
    // camera south of the actor, looking up the page: frame-right = +x
    const cam: CameraSetup = { ...SOUTH, x: 0, y: 5, aim: { x: 0, y: 0 } };
    const f = (deg: number) => facingDetail(cam, actor('a', 0, 0, deg));
    it('toward / three-quarter / profile / three-quarter away / away', () => {
        expect(f(90)).toEqual({ facing: 'toward', looks: null });
        expect(f(50)).toEqual({ facing: 'three-quarter-toward', looks: 'right' });
        expect(f(130)).toEqual({ facing: 'three-quarter-toward', looks: 'left' });
        expect(f(0)).toEqual({ facing: 'profile', looks: 'right' });
        expect(f(180)).toEqual({ facing: 'profile', looks: 'left' });
        expect(f(-40)).toEqual({ facing: 'three-quarter-away', looks: 'right' });
        expect(f(-90)).toEqual({ facing: 'away', looks: null });
    });
    it('the words for each, with pronouns', () => {
        const words = (deg: number, pronoun?: Actor['pronoun']) =>
            placementWords(scene([{ ...cam, subjectIds: ['a'] }], [actor('a', 0.01, 0.01, deg, pronoun)]), cam.id, { characterName: () => 'MARA' }).parts.middle[0].text;
        expect(words(90)).toContain('facing the camera');
        expect(words(50)).toContain('three-quarter to the camera, looking toward frame-right');
        expect(words(-40)).toContain('three-quarter away from the camera, looking toward frame-right');
        expect(words(-90, 'she')).toContain('with her back to the camera');
        expect(words(-90)).toContain('with their back to the camera');
    });
});

describe('depth layers', () => {
    it('someone between the camera and the subject is the foreground; the subject is the middle', () => {
        const cam = { ...SOUTH, subjectIds: ['mara'] };
        const p = placementWords(scene([cam], [actor('leo', 2, 3, 0, 'he'), actor('mara', 4, 3, 180, 'she'), actor('ana', 3.4, 4.8, -90, 'she')]), cam.id, ctx).parts;
        expect(p.foreground.map((x) => x.id)).toEqual(['ana']);
        expect(p.foreground[0].facing).toBe('away');
        expect(p.middle.map((x) => x.id)).toEqual(['leo', 'mara']);
        expect(p.middle.find((x) => x.id === 'mara')!.subject).toBe(true);
        expect(p.middle.find((x) => x.id === 'leo')!.subject).toBe(false);
        expect(p.foreground[0].text).toBe('In the foreground, ANA is in the right third of the frame, with her back to the camera.');
        const t = placementWords(scene([cam], [actor('leo', 2, 3, 0), actor('mara', 4, 3, 180, 'she'), actor('ana', 3.4, 4.8, -90, 'she')]), cam.id, ctx).text;
        expect(t.indexOf('In the foreground')).toBeGreaterThan(t.indexOf('MARA is'));
        expect(t.indexOf('Behind the subject')).toBeGreaterThan(t.indexOf('In the foreground'));
    });
    it('nobody named as the subject: everyone in frame is the middle, nobody is foreground', () => {
        const cam = { ...SOUTH, subjectIds: [] };
        const p = placementWords(scene([cam], [actor('leo', 2, 3, 0), actor('mara', 4, 3, 180), actor('ana', 3.4, 4.8, -90)]), cam.id, ctx).parts;
        expect(p.foreground).toEqual([]);
        expect(p.middle.map((x) => x.id).sort()).toEqual(['ana', 'leo', 'mara']);
        expect(p.camera).toBe('Medium shot, 35 mm.');
    });
    it('a subject outside the frame is said, never placed', () => {
        const cam = { ...SOUTH, aim: { x: 7.5, y: 5.8 }, subjectIds: ['mara'] }; // looking along the wall, away from them
        const p = placementWords(scene([cam]), cam.id, ctx);
        expect(p.parts.middle).toEqual([]);
        expect(p.parts.outOfFrame.map((o) => o.id)).toEqual(['mara']);
        expect(p.text).toContain('MARA is not in the frame.');
    });
});

describe('exterior: compass sides', () => {
    it('the background is named by compass side (North turned to the right)', () => {
        const ground = defaultFloorPlan({ id: 'sc2', heading: 'EXT. QUAY - DAWN' });
        const plan = { ...ground, northDeg: 90, walls: rectSides({ minX: 0, minY: 0, maxX: 12, maxY: 9 }, 'exterior', { 1: 'the harbour' }) };
        const cam: CameraSetup = { ...SOUTH, x: 1, y: 4.5, aim: { x: 8, y: 4.5 }, subjectIds: ['mara'] };
        const cov: SceneCoverage = { ...emptySceneCoverage('sc2', plan), setups: [cam], actorPositions: { mara: actor('mara', 5, 4.5, 180, 'she') } };
        const p = placementWords(cov, cam.id, ctx);
        expect(p.parts.background.sideIds[0]).toBe('side-east'); // biggest share first
        expect(p.text).toContain('looking North: the harbour');
        expect(p.parts.middle[0].facing).toBe('toward');
    });
});

describe('missing data says so, never invents placement', () => {
    it('no actor spots yet', () => {
        const p = placementWords(scene([SOUTH], []), 'set-a', ctx);
        expect(p.parts.missing).toEqual(['actor spots']);
        expect(p.parts.middle).toEqual([]);
        expect(p.parts.unplaced.sort()).toEqual(['leo', 'mara']);
        expect(p.text).toContain('No actor spots yet');
        expect(p.text).not.toContain('frame');
    });
    it('one subject has no spot: the other is placed, the missing one is named', () => {
        const p = placementWords(scene([SOUTH], [actor('leo', 2, 3, 0, 'he')]), 'set-a', ctx);
        expect(p.parts.missing).toEqual(['actor spots']);
        expect(p.parts.unplaced).toEqual(['mara']);
        expect(p.parts.middle.map((m) => m.id)).toEqual(['leo']);
        expect(p.text).toContain('No spot yet for MARA.');
    });
    it('no camera spot (a setup drawn in the margin)', () => {
        const cam = { ...SOUTH, x: 0, y: 0, aim: { x: 0, y: -1 } };
        const p = placementWords(scene([cam]), cam.id, ctx);
        expect(p.parts.missing).toEqual(['camera spot']);
        expect(p.parts.middle).toEqual([]);
        expect(p.parts.background.sideIds).toEqual([]);
        expect(p.text).toBe('Medium shot, 35 mm. No camera spot yet: place the camera on the floor plan.');
    });
    it('no floor plan', () => {
        const cov: SceneCoverage = { ...emptySceneCoverage('sc3'), setups: [SOUTH] };
        const p = placementWords(cov, 'set-a', ctx);
        expect(p.parts.missing).toEqual(['floor plan', 'actor spots']);
        expect(p.text).toContain('No floor plan yet');
    });
});

describe('ids, never positions', () => {
    it('reordering setups and actors changes nothing; names follow ids', () => {
        const a = placementWords(scene([SOUTH, NORTH], [actor('leo', 2, 3, 0, 'he'), actor('mara', 4, 3, 180, 'she')]), 'set-a', ctx);
        const b = placementWords(scene([NORTH, SOUTH], [actor('mara', 4, 3, 180, 'she'), actor('leo', 2, 3, 0, 'he')]), 'set-a', ctx);
        expect(b).toEqual(a);
        const swapped = placementWords(scene(), 'set-a', { characterName: (id) => ({ mara: 'LEO', leo: 'MARA' } as Record<string, string>)[id] });
        expect(swapped.parts.middle.find((m) => m.id === 'mara')!.name).toBe('LEO');
        expect(swapped.parts.middle.find((m) => m.id === 'mara')!.third).toBe('right');
    });
    it('a name the context does not know falls back to the saved spot name', () => {
        const p = placementWords(scene(), 'set-a', { characterName: () => undefined });
        expect(p.parts.middle.map((m) => m.name)).toEqual(['leo', 'mara']);
    });
    it('same input, same answer', () => {
        expect(placementWords(scene(), 'set-b', ctx)).toEqual(placementWords(scene(), 'set-b', ctx));
    });
});

/* C12: a featured member of a background group = the subject (own picture); the GROUP picture = the background layer. */
describe('placementWords: featured member in front of their group (C12)', () => {
    const GROUPS: Record<string, { id: string; name: string }> = { mara: { id: 'grp-orch', name: 'Orchestra' } };
    const gctx = { ...ctx, groupOf: (id: string) => GROUPS[id] ?? null };
    const single: CameraSetup = { ...SOUTH, id: 'set-c', label: '1C', subjectIds: ['mara'], order: 3 };
    it('parts.background names the group (group picture) behind the featured subject', () => {
        const p = placementWords(scene([single]), 'set-c', gctx);
        expect(p.parts.background.groups).toEqual([{ id: 'grp-orch', name: 'Orchestra', subjectIds: ['mara'], text: 'the Orchestra group (group picture)' }]);
        expect(p.text).toContain('Behind MARA: the Orchestra group (group picture).');
        // the wall words are still there, unchanged
        expect(p.parts.background.text).toContain('the North side');
    });
    it('no featured subject (or no groupOf) = no group layer; old callers unchanged', () => {
        expect(placementWords(scene([{ ...single, subjectIds: ['leo'] }]), 'set-c', gctx).parts.background.groups).toEqual([]);
        const plain = placementWords(scene([single]), 'set-c', ctx);
        expect(plain.parts.background.groups).toEqual([]);
        expect(plain.text).not.toContain('group picture');
    });
    it('still said when the plan is not set up yet (words, never a spot)', () => {
        const bare = { ...scene([single]), floorPlan: { ...scene().floorPlan, walls: [] } } as SceneCoverage;
        const p = placementWords(bare, 'set-c', gctx);
        expect(p.parts.missing).toContain('floor plan');
        expect(p.parts.background.groups.map((g) => g.id)).toEqual(['grp-orch']);
    });
});
