/* Coverage C10 (t_ed0f5b45): background groups on the floor plan + the close-up-on-extra check (pure). */

import { describe, it, expect } from 'vitest';
import {
    addSetup, addLine, emptySceneCoverage, setGroupArea, clearGroupArea, addWalkPath, removeWalkPath,
    defaultGroupArea, checkScene, markRuleOnPurpose, defaultActorSpots, needsBlocking, sceneCharactersOf,
    FILM_RULES, COVERAGE_RULE_IDS, RULE_TEXT, defaultFloorPlan, groupAreaCentre, roomBounds,
    type SceneCoverage, type CameraSetup, type SceneCharacter,
} from '@/lib/coverage';
import type { ScreenplayLine } from '@/lib/screenplay-model';

const plan = () => defaultFloorPlan({ id: 'scene-1', heading: 'INT. CONCERT HALL - NIGHT' });
const base = (): SceneCoverage => emptySceneCoverage('scene-1', plan());

function setup(id: string, label: string, framing: CameraSetup['framing'], subjectIds: string[], order: number): CameraSetup {
    return { id, label, framing, lens: 'none', x: 1, y: 5, aim: { x: 0, y: -1 }, subjectIds, lineIds: [], order };
}

describe('old coverage loads unchanged', () => {
    it('no groupAreas / paths fields → nothing added, nothing breaks', () => {
        const c = base();
        expect(c.groupAreas).toBeUndefined();
        expect(c.paths).toBeUndefined();
        expect('groupAreas' in c).toBe(false);
    });
});

describe('group areas + walk paths save by ids', () => {
    it('one area per group, keyed by the group id; setting it again replaces it', () => {
        const pts = [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 3 }];
        let c = setGroupArea(base(), 'grp-orch', pts);
        c = setGroupArea(c, 'grp-aud', defaultGroupArea(c.floorPlan));
        expect(Object.keys(c.groupAreas!).sort()).toEqual(['grp-aud', 'grp-orch']);
        c = setGroupArea(c, 'grp-orch', [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]);
        expect(c.groupAreas!['grp-orch'].points).toHaveLength(4);
        expect(groupAreaCentre(c.groupAreas!['grp-orch'])).toEqual({ x: 1, y: 1 });
        c = clearGroupArea(c, 'grp-aud');
        expect(Object.keys(c.groupAreas!)).toEqual(['grp-orch']);
    });
    it('areas are checked (loud): 3+ points, real numbers, a group id', () => {
        expect(() => setGroupArea(base(), 'g', [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toThrow(/3 corners/);
        expect(() => setGroupArea(base(), 'g', [{ x: 0, y: 0 }, { x: 1, y: NaN }, { x: 2, y: 0 }])).toThrow(/number/);
        expect(() => setGroupArea(base(), '', defaultGroupArea(plan()))).toThrow(/group/);
        expect(() => clearGroupArea(base(), 'g')).toThrow(/no area/);
    });
    it('the default area sits inside the room, same input = same area', () => {
        const a = defaultGroupArea(plan()), b = defaultGroupArea(plan());
        expect(a).toEqual(b);
        const r = roomBounds(plan()); // C11: a concert hall gets a hall-sized room, not 8 × 6
        for (const p of a) { expect(p.x).toBeGreaterThan(r.minX); expect(p.x).toBeLessThan(r.maxX); expect(p.y).toBeGreaterThan(r.minY); expect(p.y).toBeLessThan(r.maxY); }
    });
    it('walk paths: start → end + the script line where they cross, by path id', () => {
        let c = addWalkPath(base(), { id: 'path-1', groupId: 'grp-aud', start: { x: 0.5, y: 5 }, end: { x: 7.5, y: 5 }, lineId: 'a2' });
        c = addWalkPath(c, { id: 'path-2', groupId: 'grp-aud', start: { x: 7, y: 1 }, end: { x: 1, y: 1 } });
        expect(c.paths!.map((p) => p.id)).toEqual(['path-1', 'path-2']);
        expect(c.paths![0].lineId).toBe('a2');
        expect(() => addWalkPath(c, { id: 'path-1', groupId: 'grp-aud', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } })).toThrow(/already/);
        expect(() => addWalkPath(c, { id: 'p3', groupId: 'grp-aud', start: { x: 1, y: 1 }, end: { x: 1, y: 1 } })).toThrow(/start and end/);
        c = removeWalkPath(c, 'path-1');
        expect(c.paths!.map((p) => p.id)).toEqual(['path-2']);
        expect(() => removeWalkPath(c, 'path-1')).toThrow(/no walk path/);
    });
});

describe('background groups get an area, not an actor dot', () => {
    it('defaultActorSpots / needsBlocking skip background groups; featured members are normal dots', () => {
        const chars: SceneCharacter[] = [
            { id: 'ent-anna', name: 'Anna' }, { id: 'ent-maestro', name: 'Maestro' },
            { id: 'grp-orch', name: 'Orchestra', background: true },
        ];
        const spots = defaultActorSpots(plan(), chars, {});
        expect(spots.map((s) => s.id)).toEqual(['ent-anna', 'ent-maestro']);
        let c = base();
        for (const s of spots) c = { ...c, actorPositions: { ...c.actorPositions, [s.id]: s } };
        expect(needsBlocking(c, chars)).toBe(false);
    });
    it('sceneCharactersOf marks groups background (by Bible id), principals not', () => {
        const p = {
            scenes: [{ id: 'scene-1', characterIds: ['grp-orch', 'ent-anna'] }],
            bibleEntities: [
                { id: 'grp-orch', name: 'Orchestra', type: 'character', castKind: 'background-group' },
                { id: 'ent-anna', name: 'Anna', type: 'character', castKind: 'principal', groupLink: { groupId: 'grp-orch', seatId: 'violins-r2-s3' } },
            ],
        } as never;
        expect(sceneCharactersOf(p, 'scene-1')).toEqual([
            { id: 'ent-anna', name: 'Anna' },
            { id: 'grp-orch', name: 'Orchestra', background: true },
        ]);
    });
});

describe('close-up on an extra (one text table)', () => {
    const LINES: ScreenplayLine[] = [
        { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
        { id: 'a1', type: 'action', text: 'The orchestra tunes.' },
    ];
    const chars: SceneCharacter[] = [{ id: 'ent-anna', name: 'Anna' }, { id: 'grp-orch', name: 'Orchestra', background: true }];
    function cov(): SceneCoverage {
        let c = base();
        c = addSetup(c, setup('s-wide', '1A', 'WS', ['grp-orch'], 1));
        c = addSetup(c, setup('s-cu', '1B', 'CU', ['grp-orch'], 2));
        c = addSetup(c, setup('s-anna', '1C', 'ECU', ['ent-anna'], 3));
        const line = (id: string, setupId: string, size: CameraSetup['framing']) => ({
            id, sceneId: 'scene-1', setupId, size, start: { lineId: 'a1', sentenceIndex: 0 }, end: { lineId: 'a1', sentenceIndex: 0 }, status: 'approved' as const,
        });
        c = addLine(c, line('l1', 's-wide', 'WS'));
        c = addLine(c, line('l2', 's-cu', 'CU'));
        c = addLine(c, line('l3', 's-anna', 'ECU'));
        return c;
    }
    it('the rule lives in the ONE film-rules table and is checked', () => {
        expect(COVERAGE_RULE_IDS).toContain('close-up-on-extra');
        expect(FILM_RULES['close-up-on-extra'].warning).toBe('Close-up on an extra — feature them first');
        expect(RULE_TEXT['close-up-on-extra'].message).toBe(FILM_RULES['close-up-on-extra'].warning);
    });
    it('a Close on a group warns (that setup only); a Wide on the group and an ECU on a featured member do not', () => {
        const f = checkScene(cov(), { lines: LINES }, chars).filter((x) => x.ruleId === 'close-up-on-extra');
        expect(f).toHaveLength(1);
        expect(f[0].setupIds).toEqual(['s-cu']);
        expect(f[0].message).toBe('Close-up on an extra — feature them first');
        expect(f[0].fix).toMatch(/Orchestra/);
    });
    it('an old project (no background flags) gets no such warning', () => {
        const plain = chars.map(({ id, name }) => ({ id, name }));
        expect(checkScene(cov(), { lines: LINES }, plain).some((x) => x.ruleId === 'close-up-on-extra')).toBe(false);
    });
    it('can be marked on purpose on its one setup (a crowd as texture)', () => {
        const c = markRuleOnPurpose(cov(), { id: 'b1', ruleId: 'close-up-on-extra', setupIds: ['s-cu'], by: 'director', at: 1, reason: 'hands clapping' });
        const f = checkScene(c, { lines: LINES }, chars).find((x) => x.ruleId === 'close-up-on-extra')!;
        expect(f.onPurpose).toBe(true);
    });
});
