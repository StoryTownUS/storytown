/* Coverage C1 — 30° rule, 180° line, uncovered script lines. Pure, never throws. */

import { describe, it, expect } from 'vitest';
import {
    check180Line, check30Degree, checkUncoveredLines, runCoverageChecks, RULE_TEXT,
} from '@/lib/coverage';
import type { CameraSetup } from '@/lib/coverage';
import { HALL, SETUP_1B } from './coverage-fixture';

const conductor = HALL.actors.find(a => a.id === 'conductor')!;

/** A setup on a circle around the conductor at `deg`, 5 m out, aimed at him. */
function around(id: string, deg: number, framing: CameraSetup['framing'], order: number, lineIds = ['l1']): CameraSetup {
    const r = (deg * Math.PI) / 180;
    return {
        id, label: id.toUpperCase(), framing, lens: '50mm',
        x: conductor.x + 5 * Math.cos(r), y: conductor.y + 5 * Math.sin(r),
        aim: { x: conductor.x, y: conductor.y }, subjectIds: ['conductor'], lineIds, order,
    };
}

describe('rule text table', () => {
    it('has a title + one sentence per rule', () => {
        for (const id of ['180-line', '30-degree', 'uncovered-lines'] as const) {
            expect(RULE_TEXT[id].title.length).toBeGreaterThan(0);
            expect(RULE_TEXT[id].message.endsWith('.')).toBe(true);
        }
    });
});

describe('180° line (conductor ↔ horns)', () => {
    // line runs conductor (20,13.5) → horns (13,4.5)
    const a = { ...SETUP_1B, id: 'a', label: '2A', x: 30, y: 5, lineIds: ['l1', 'l2'], order: 1 };
    const sameSide = { ...SETUP_1B, id: 'b', label: '2B', x: 25, y: 3, lineIds: ['l2'], order: 2 };
    const otherSide = { ...SETUP_1B, id: 'c', label: '2C', x: 5, y: 12, lineIds: ['l2'], order: 2 };

    it('overlapping setups on opposite sides → 1 finding with a fix', () => {
        const f = check180Line(HALL, 'conductor', 'horns', [a, otherSide]);
        expect(f).toHaveLength(1);
        expect(f[0].ruleId).toBe('180-line');
        expect(f[0].severity).toBe('warn');
        expect(f[0].setupIds).toEqual(['a', 'c']);
        expect(f[0].fix).toMatch(/^move 2C to the (left|right) side$/);
    });
    it('same side → 0', () => {
        expect(check180Line(HALL, 'conductor', 'horns', [a, sameSide])).toEqual([]);
    });
    it('opposite sides but no shared script line → 0', () => {
        expect(check180Line(HALL, 'conductor', 'horns', [a, { ...otherSide, lineIds: ['l9'] }])).toEqual([]);
    });
    it('unknown actor → no findings, no throw', () => {
        expect(check180Line(HALL, 'nobody', 'horns', [a, otherSide])).toEqual([]);
    });
});

describe('30° rule', () => {
    it('two Medium setups 10° apart, cutting together → jump cut', () => {
        const f = check30Degree(HALL, [around('m1', 60, 'MS', 1), around('m2', 70, 'MS', 2)]);
        expect(f).toHaveLength(1);
        expect(f[0].ruleId).toBe('30-degree');
        expect(f[0].setupIds).toEqual(['m1', 'm2']);
        expect(f[0].message.toLowerCase()).toContain('jump cut');
    });
    it('40° apart → none', () => {
        expect(check30Degree(HALL, [around('m1', 60, 'MS', 1), around('m2', 100, 'MS', 2)])).toEqual([]);
    });
    it('10° apart but Wide vs Close → none', () => {
        expect(check30Degree(HALL, [around('m1', 60, 'WS', 1), around('m2', 70, 'CU', 2)])).toEqual([]);
    });
    it('angles wrap across ±180°', () => {
        expect(check30Degree(HALL, [around('m1', 175, 'MS', 1), around('m2', -175, 'MS', 2)])).toHaveLength(1);
    });
    it('not adjacent in cut order → none', () => {
        const f = check30Degree(HALL, [
            around('m1', 60, 'MS', 1), around('x', 150, 'CU', 2), around('m2', 70, 'MS', 3),
        ]);
        expect(f).toEqual([]);
    });
});

describe('uncovered script lines', () => {
    it('lines [a,b,c], setups cover [a],[c] → [b]', () => {
        const f = checkUncoveredLines(['a', 'b', 'c'], [
            { ...SETUP_1B, id: 's1', lineIds: ['a'] }, { ...SETUP_1B, id: 's2', lineIds: ['c'] },
        ]);
        expect(f.uncoveredLineIds).toEqual(['b']);
        expect(f.findings).toHaveLength(1);
        expect(f.findings[0].ruleId).toBe('uncovered-lines');
        expect(f.findings[0].setupIds).toEqual([]);
    });
    it('everything covered → no finding', () => {
        expect(checkUncoveredLines(['a'], [{ ...SETUP_1B, lineIds: ['a'] }]).findings).toEqual([]);
    });
});

describe('runCoverageChecks', () => {
    it('collects all three, all warnings', () => {
        const f = runCoverageChecks(HALL, [around('m1', 60, 'MS', 1), around('m2', 70, 'MS', 2)], {
            lineIds: ['l1', 'l2'], axis: { actorAId: 'conductor', actorBId: 'horns' },
        });
        expect(f.map(x => x.ruleId).sort()).toEqual(['30-degree', 'uncovered-lines']);
        expect(f.every(x => x.severity === 'warn')).toBe(true);
    });
});
