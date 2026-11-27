/* Coverage C7 — the ONE film-rules text file, checkScene (all checks for a scene), and the
   "on purpose" record. Pure: no store, no React. */

import { describe, it, expect } from 'vitest';
import {
    FILM_RULES, FILM_RULE_GROUPS, COVERAGE_RULE_IDS, filmRule, findFilmRule, RULE_TEXT,
    checkScene, speakingPairs, ruleBreakKey, markRuleOnPurpose, clearRuleOnPurpose,
    type CameraSetup, type CoverageLine, type SceneCoverage, type SceneCharacter,
} from '@/lib/coverage';
import type { ScreenplayLine } from '@/lib/screenplay-model';

export const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAESTRO faces VIOLA across the stand.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'c2', type: 'character', text: 'VIOLA' },
    { id: 'd2', type: 'dialogue', text: 'Again?' },
];
export const CAST: SceneCharacter[] = [
    { id: 'ent-maestro', name: 'Maestro' },
    { id: 'ent-viola', name: 'Viola' },
];

function setup(id: string, label: string, framing: CameraSetup['framing'], x: number, y: number, aim: { x: number; y: number }, subjectIds: string[], order: number): CameraSetup {
    return { id, label, framing, lens: '50mm', x, y, aim, subjectIds, lineIds: [], order };
}
function line(id: string, setupId: string, size: CoverageLine['size'], from: string, to: string): CoverageLine {
    return { id, sceneId: 'scene-1', setupId, size, start: { lineId: from, sentenceIndex: 0 }, end: { lineId: to, sentenceIndex: 0 }, status: 'approved' };
}

/** Maestro (2,3) faces Viola (6,3); every camera below the line (y > 3) = one side. */
export function cleanCoverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan-scene-1', walls: [], actors: [] },
        actorPositions: {
            'ent-maestro': { id: 'ent-maestro', name: 'Maestro', x: 2, y: 3, facingDeg: 0 },
            'ent-viola': { id: 'ent-viola', name: 'Viola', x: 6, y: 3, facingDeg: 180 },
        },
        setups: [
            setup('setup-w', '1A', 'WS', 4, 6, { x: 4, y: 3 }, ['ent-maestro', 'ent-viola'], 1),
            setup('setup-m1', '1B', 'MS', 2, 5, { x: 2, y: 3 }, ['ent-maestro'], 2),
            setup('setup-m2', '1C', 'MS', 6, 5, { x: 6, y: 3 }, ['ent-viola'], 3),
        ],
        lines: [
            line('cl-w', 'setup-w', 'WS', 'h1', 'd2'),
            line('cl-m1', 'setup-m1', 'MS', 'c1', 'd1'),
            line('cl-m2', 'setup-m2', 'MS', 'c2', 'd2'),
        ],
    };
}

/** 1C jumps to the other side of the Maestro–Viola line. */
function crossed(): SceneCoverage {
    const c = cleanCoverage();
    return { ...c, setups: c.setups.map((s) => (s.id === 'setup-m2' ? { ...s, x: 6, y: 1 } : s)) };
}

const SCRIPT = { lines: LINES };

describe('film-rules.ts: the ONE rule text', () => {
    it('has a full card for every checked rule, and the two readable-only cards', () => {
        for (const id of COVERAGE_RULE_IDS) {
            const r = FILM_RULES[id];
            expect(r.id).toBe(id);
            expect(r.checked).toBe(true);
            for (const k of ['title', 'rule', 'why', 'breakIt', 'warning'] as const) expect(r[k]?.length ?? 0).toBeGreaterThan(5);
            expect(['warn', 'note']).toContain(r.level);
            expect(FILM_RULE_GROUPS.map((g) => g.id)).toContain(r.group);
        }
        expect(FILM_RULES['triangle'].checked).toBe(false);
        expect(FILM_RULES['closer-with-intensity'].checked).toBe(false);
        expect(FILM_RULES['triangle'].warning).toBeUndefined();
    });
    it('codes follow the plan: S1, S3, S10, S14, C9', () => {
        expect(['180-line', '30-degree', 'uncovered-lines', 'triangle', 'closer-with-intensity'].map((id) => FILM_RULES[id as keyof typeof FILM_RULES].code))
            .toEqual(['S1', 'S3', 'S10', 'S14', 'C9']);
    });
    it('RULE_TEXT in checks.ts IS the film-rules text (one source)', () => {
        for (const id of COVERAGE_RULE_IDS) {
            expect(RULE_TEXT[id].title).toBe(FILM_RULES[id].title);
            expect(RULE_TEXT[id].message).toBe(FILM_RULES[id].warning);
        }
        expect(Object.keys(RULE_TEXT).sort()).toEqual([...COVERAGE_RULE_IDS].sort());
    });
    it('filmRule throws on an unknown rule; findFilmRule reads id, code or title', () => {
        expect(() => filmRule('nope')).toThrow(/no film rule/i);
        expect(findFilmRule('S3')?.id).toBe('30-degree');
        expect(findFilmRule('180° line')?.id).toBe('180-line');
        expect(findFilmRule('jump cut')?.id).toBe('30-degree');
        expect(findFilmRule('Triangle principle')?.id).toBe('triangle');
        expect(findFilmRule('banana')).toBeNull();
    });
});

describe('speakingPairs', () => {
    it('the two characters who answer each other, by Bible id, sorted', () => {
        expect(speakingPairs(LINES, CAST)).toEqual([['ent-maestro', 'ent-viola']]);
    });
    it('one speaker → no pair', () => {
        expect(speakingPairs(LINES.slice(0, 4), CAST)).toEqual([]);
    });
});

describe('checkScene', () => {
    it('a clean scene → []', () => {
        expect(checkScene(cleanCoverage(), SCRIPT, CAST)).toEqual([]);
    });
    it('a camera across the line → one 180° finding naming both setups', () => {
        const f = checkScene(crossed(), SCRIPT, CAST);
        expect(f).toHaveLength(1);
        expect(f[0].ruleId).toBe('180-line');
        expect([...f[0].setupIds].sort()).toEqual(['setup-m2', 'setup-w']);
        expect(f[0].onPurpose).toBe(false);
        expect(f[0].message).toBe(FILM_RULES['180-line'].warning);
    });
    it('same size, under 30° apart, cutting together → 30° finding', () => {
        const c = cleanCoverage();
        const near = setup('setup-m1b', '1D', 'MS', 2.5, 5, { x: 2, y: 3 }, ['ent-maestro'], 2.5);
        const cov = { ...c, setups: [...c.setups, near], lines: [...c.lines, line('cl-m1b', 'setup-m1b', 'MS', 'c1', 'd1')] };
        const f = checkScene(cov, SCRIPT, CAST);
        expect(f.map((x) => [x.ruleId, x.setupIds])).toEqual([['30-degree', ['setup-m1', 'setup-m1b']]]);
    });
    it('a script line no setup covers → uncovered-lines with the line ids', () => {
        const c = cleanCoverage();
        const cov = { ...c, setups: c.setups.filter((s) => s.id !== 'setup-w'), lines: c.lines.filter((l) => l.id !== 'cl-w') };
        const f = checkScene(cov, SCRIPT, CAST);
        expect(f).toHaveLength(1);
        expect(f[0].ruleId).toBe('uncovered-lines');
        expect(f[0].setupIds).toEqual([]);
        expect(f[0].lineIds).toEqual(['a1']); // the heading needs no picture
    });
    it('cameras not placed yet are left out of the 180°/30° math (no blind geometry)', () => {
        const c = cleanCoverage();
        const cov = { ...c, setups: c.setups.map((s) => (s.id === 'setup-m2' ? { ...s, x: 0, y: 0, aim: { x: 0, y: -1 } } : s)) };
        expect(checkScene(cov, SCRIPT, CAST)).toEqual([]);
    });
    it('sorted by rule, then setup ids; same input = same answer', () => {
        const c = crossed();
        const m3 = setup('setup-m3', '1D', 'MS', 6, 5.5, { x: 6, y: 3 }, ['ent-viola'], 4);
        const cov: SceneCoverage = {
            ...c,
            setups: [...c.setups.filter((s) => s.id !== 'setup-w'), m3],
            lines: [...c.lines.filter((l) => l.id !== 'cl-w'), line('cl-m3', 'setup-m3', 'MS', 'c2', 'd2')],
        };
        const f = checkScene(cov, SCRIPT, CAST);
        expect(f.map((x) => [x.ruleId, x.setupIds])).toEqual([
            ['180-line', ['setup-m2', 'setup-m3']],
            ['uncovered-lines', []],
        ]);
        expect(checkScene(cov, SCRIPT, CAST)).toEqual(f);
    });
});

describe('"on purpose" record', () => {
    const at = 1793073600000;
    it('mark → the finding comes back onPurpose (not dropped); ids matched as a sorted set', () => {
        const cov = markRuleOnPurpose(crossed(), { id: 'rb-1', ruleId: '180-line', setupIds: ['setup-w', 'setup-m2'].reverse(), reason: 'The reveal', by: 'director', at });
        const f = checkScene(cov, SCRIPT, CAST);
        expect(f).toHaveLength(1);
        expect(f[0].onPurpose).toBe(true);
        expect(f[0].breakId).toBe('rb-1');
        expect(f[0].reason).toBe('The reveal');
        expect(ruleBreakKey('180-line', ['b', 'a'])).toBe(ruleBreakKey('180-line', ['a', 'b']));
    });
    it('a different setup pair still warns', () => {
        const c = crossed();
        const m3 = setup('setup-m3', '1D', 'MS', 2, 1, { x: 2, y: 3 }, ['ent-maestro'], 4);
        let cov: SceneCoverage = { ...c, setups: [...c.setups, m3], lines: [...c.lines, line('cl-m3', 'setup-m3', 'MS', 'c1', 'd1')] };
        cov = markRuleOnPurpose(cov, { id: 'rb-1', ruleId: '180-line', setupIds: ['setup-m2', 'setup-w'], by: 'director', at });
        const f = checkScene(cov, SCRIPT, CAST).filter((x) => x.ruleId === '180-line');
        const byKey = Object.fromEntries(f.map((x) => [[...x.setupIds].sort().join('+'), x.onPurpose]));
        expect(byKey['setup-m2+setup-w']).toBe(true);
        expect(Object.values(byKey).filter((v) => v === false).length).toBeGreaterThan(0);
    });
    it('clear → warns again; bad ids fail loudly', () => {
        const marked = markRuleOnPurpose(crossed(), { id: 'rb-1', ruleId: '180-line', setupIds: ['setup-m2', 'setup-w'], by: 'AD', at });
        const cleared = clearRuleOnPurpose(marked, 'rb-1');
        expect(cleared.ruleBreaks).toEqual([]);
        expect(checkScene(cleared, SCRIPT, CAST)[0].onPurpose).toBe(false);
        expect(() => clearRuleOnPurpose(cleared, 'rb-1')).toThrow(/not marked/i);
        expect(() => markRuleOnPurpose(crossed(), { id: 'rb-2', ruleId: '180-line', setupIds: ['setup-w', 'ghost'], by: 'director', at })).toThrow(/ghost/);
        expect(() => markRuleOnPurpose(crossed(), { id: 'rb-3', ruleId: 'triangle' as never, setupIds: [], by: 'director', at })).toThrow(/rule/i);
    });
    it('marking the same rule + setups again replaces the old mark (one per finding)', () => {
        let cov = markRuleOnPurpose(crossed(), { id: 'rb-1', ruleId: '180-line', setupIds: ['setup-m2', 'setup-w'], by: 'director', at });
        cov = markRuleOnPurpose(cov, { id: 'rb-2', ruleId: '180-line', setupIds: ['setup-w', 'setup-m2'], reason: 'better words', by: 'director', at });
        expect(cov.ruleBreaks!.map((b) => b.id)).toEqual(['rb-2']);
    });
    it('old coverage with no ruleBreaks field checks fine', () => {
        const c = crossed();
        expect('ruleBreaks' in c).toBe(false);
        expect(checkScene(c, SCRIPT, CAST)[0].onPurpose).toBe(false);
    });
});
