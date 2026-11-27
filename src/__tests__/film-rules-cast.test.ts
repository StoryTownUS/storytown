/* t_15ae9f00 — loud cast checks (Maya diner). Owner 2026-10-30: if someone "belongs to this scene but she's not
   on this shot, she still needs to be in the scene somehow." Never a quiet picture without her.
     1. a scene cast member with NO spot on the floor plan → Film Rules line + the picture is refused (same words)
     2. a name the scene's script uses that is not in its cast → Film Rules line + one-click fix (addToSceneCast)
     3. "Maya walks … to the booth" with no move set on the shots covering that line → warning (never blocks)
   Each line names the shots it affects. */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach } from 'vitest';
import type { BibleEntity, Project, Scene } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { Actor, CameraSetup, SceneCoverage } from '@/lib/coverage';
import { checkSceneCast, pictureCastStop, CAST_RULE_WORDS, FILM_RULES, CAST_RULE_IDS } from '@/lib/coverage';
import { useProjectStore } from '@/stores/project-store';
import { addToSceneCast, coverageCheckOf, markOnPurpose } from '@/components/coverage/coverage-actions';
import RuleNotesDrawer from '@/components/coverage/RuleNotesDrawer';

const ent = (id: string, name: string): BibleEntity => ({ id, name, type: 'character' } as unknown as BibleEntity);
const BIBLE = [ent('maya', 'Maya'), ent('sal', 'Sal'), ent('walt', 'Walt'), ent('june', 'June'), ent('deke', 'Deke')];

const LINES = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - DAY" },
    { id: 'a1', type: 'action', text: 'A 1950s diner. SAL (50s) works the grill. DEKE (40s) reads. WALT (70s) and JUNE (70s) share pancakes.' },
    { id: 'a2', type: 'action', text: 'MAYA (30s) walks past the counter to the booth, coffee in hand.' },
    { id: 'c1', type: 'character', text: 'SAL' },
    { id: 'd1', type: 'dialogue', text: 'The usual, Maya?' },
] as unknown as ScreenplayLine[];
const SCRIPT = { lines: LINES };

const actor = (id: string, name: string, x: number, y: number, facingDeg = 90): Actor => ({ id, name, x, y, facingDeg });
const PLAN: Record<string, Actor> = {
    maya: actor('maya', 'Maya', 7, 4.5),
    sal: actor('sal', 'Sal', 7, 7.15),
    deke: actor('deke', 'Deke', 7.1, 5.5),
    walt: actor('walt', 'Walt', 4.5, 0.65),
    june: actor('june', 'June', 4.5, 1.35),
};
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const setup = (id: string, label: string, order: number): CameraSetup =>
    ({ id, label, x: 7, y: 8.5, aim: { x: 7, y: 4.5 }, subjectIds: [], lineIds: [], order });

function cov(actors: Record<string, Actor> = PLAN, extra: Partial<SceneCoverage> = {}): SceneCoverage {
    return {
        sceneId: 'sc1',
        floorPlan: { id: 'fp', walls: [], actors: [] },
        setups: [setup('set-1a', '1A', 1), setup('set-1b', '1B', 2), setup('set-1c', '1C', 3)],
        lines: [
            { id: 'cl-1a', sceneId: 'sc1', setupId: 'set-1a', status: 'approved', start: at('a1'), end: at('d1') },
            { id: 'cl-1b', sceneId: 'sc1', setupId: 'set-1b', status: 'approved', start: at('c1'), end: at('d1') },
            { id: 'cl-1c', sceneId: 'sc1', setupId: 'set-1c', status: 'approved', start: at('a2'), end: at('a2') },
        ],
        actorPositions: actors,
        ...extra,
    };
}
const ALL = ['maya', 'sal', 'deke', 'walt', 'june'];
const scene = (characterIds = ALL) => ({ id: 'sc1', heading: "INT. ROSIE'S DINER - DAY", characterIds, order: 0 }) as unknown as Scene;
const noWalt = () => Object.fromEntries(Object.entries(PLAN).filter(([id]) => id !== 'walt'));
const mayaMove = { 'cl-1c': { maya: { x: 3, y: 2, facingDeg: 0 } } };

describe('1. a scene cast member with no spot on the floor plan', () => {
    it('Walt → a Film Rules line naming every shot of the scene, and it blocks the picture', () => {
        const f = checkSceneCast(cov(noWalt(), { actorMoves: mayaMove }), SCRIPT, scene(), BIBLE);
        expect(f).toHaveLength(1);
        expect(f[0].ruleId).toBe('cast-no-spot');
        expect(f[0].message).toBe('Walt belongs to this scene but has no spot on the floor plan.');
        expect(f[0].characterId).toBe('walt');
        expect(f[0].blocks).toBe(true);
        expect([...f[0].setupIds].sort()).toEqual(['set-1a', 'set-1b', 'set-1c']);
    });
    it('the picture refusal says the SAME words; everyone placed → no refusal', () => {
        const p = (c: SceneCoverage) => ({ scenes: [scene()], bibleEntities: BIBLE, coverage: { sc1: c } });
        expect(pictureCastStop(p(cov(noWalt())), 'sc1')).toBe('Walt belongs to this scene but has no spot on the floor plan.');
        expect(pictureCastStop(p(cov()), 'sc1')).toBeNull();
        // blocking not started (nobody placed) or no Coverage → this check has nothing to say (the old road)
        expect(pictureCastStop(p(cov({})), 'sc1')).toBeNull();
        expect(pictureCastStop({ scenes: [scene()], bibleEntities: BIBLE, coverage: {} }, 'sc1')).toBeNull();
    });
});

describe('2. named in the script of the scene, but not in its cast', () => {
    it('Maya missing from the cast → a rule line naming the shots where the script names her, with a fix', () => {
        const f = checkSceneCast(cov(PLAN, { actorMoves: mayaMove }), SCRIPT, scene(ALL.filter((x) => x !== 'maya')), BIBLE);
        expect(f).toHaveLength(1);
        expect(f[0].ruleId).toBe('cast-missing');
        expect(f[0].message).toBe('Maya is in the script of this scene but not in its cast.');
        expect(f[0].characterId).toBe('maya');
        expect(f[0].fix).toBe(CAST_RULE_WORDS.addToCast('Maya'));
        expect([...f[0].setupIds].sort()).toEqual(['set-1a', 'set-1c']); // the shots covering a2 (1B doesn't)
        expect(f[0].lineIds).toEqual(['a2']);
    });
    describe('the one-click fix (store)', () => {
        beforeEach(() => {
            useProjectStore.setState({ project: { id: 'p1', name: 'Maya', scenes: [scene(ALL.filter((x) => x !== 'maya'))], bibleEntities: BIBLE, shotRows: [], coverage: { sc1: cov(PLAN, { actorMoves: mayaMove }) } } as unknown as Project });
        });
        it('addToSceneCast puts her back by id, and the line goes', () => {
            const p0 = useProjectStore.getState().project!;
            expect(coverageCheckOf(p0, 'sc1', p0.coverage!.sc1, SCRIPT).findings.map((x) => x.ruleId)).toContain('cast-missing');
            addToSceneCast('sc1', 'maya');
            const p1 = useProjectStore.getState().project!;
            expect(p1.scenes[0].characterIds).toContain('maya');
            expect(coverageCheckOf(p1, 'sc1', p1.coverage!.sc1, SCRIPT).findings.map((x) => x.ruleId)).not.toContain('cast-missing');
            addToSceneCast('sc1', 'maya'); // twice = no duplicate
            expect(useProjectStore.getState().project!.scenes[0].characterIds.filter((x) => x === 'maya')).toHaveLength(1);
        });
        it('loud on a bad id; cast lines cannot be marked "on purpose"', () => {
            expect(() => addToSceneCast('sc1', 'nobody')).toThrow(/Story Bible/);
            expect(() => addToSceneCast('nope', 'maya')).toThrow(/scene/);
            expect(() => markOnPurpose('sc1', 'cast-missing', ['set-1a'], undefined, 'director')).toThrow(/fix/i);
        });
    });
});

describe('3. a move the script names, with no move set', () => {
    it('"Maya walks … to the booth" with no move → a warning on the shots covering that line (not blocking)', () => {
        const f = checkSceneCast(cov(), SCRIPT, scene(), BIBLE);
        expect(f).toHaveLength(1);
        expect(f[0].ruleId).toBe('move-not-set');
        expect(f[0].message).toBe('Maya walks to the booth here, but no move is set.');
        expect(f[0].blocks).toBeUndefined();
        expect([...f[0].setupIds].sort()).toEqual(['set-1a', 'set-1c']);
        const p = { scenes: [scene()], bibleEntities: BIBLE, coverage: { sc1: cov() } };
        expect(pictureCastStop(p, 'sc1')).toBeNull();
    });
    it('a move set for her on a shot covering that line → no warning', () => {
        expect(checkSceneCast(cov(PLAN, { actorMoves: mayaMove }), SCRIPT, scene(), BIBLE)).toEqual([]);
        // a move for SOMEONE ELSE does not count
        expect(checkSceneCast(cov(PLAN, { actorMoves: { 'cl-1c': { sal: { x: 1, y: 1, facingDeg: 0 } } } }), SCRIPT, scene(), BIBLE)
            .map((x) => x.ruleId)).toEqual(['move-not-set']);
    });
    it('sits / crosses / moves count too; a plain mention does not', () => {
        const lines = (t: string) => ({ lines: [LINES[0], { id: 'a2', type: 'action', text: t }] as unknown as ScreenplayLine[] });
        const words = (t: string) => checkSceneCast(cov(), lines(t), scene(), BIBLE).filter((x) => x.ruleId === 'move-not-set').map((x) => x.message);
        expect(words('Maya sits.')).toEqual(['Maya sits here, but no move is set.']);
        expect(words('Maya slowly crosses to the window.')).toEqual(['Maya crosses to the window here, but no move is set.']);
        expect(words('Sal moves into the kitchen.')).toEqual(['Sal moves into the kitchen here, but no move is set.']);
        expect(words('Maya watches the door.')).toEqual([]);
    });
});

describe('the Film Rules tab shows them (no new panel)', () => {
    it('cards exist for each checked cast rule, in the one rule text', () => {
        for (const id of CAST_RULE_IDS) {
            expect(FILM_RULES[id].checked).toBe(true);
            expect(FILM_RULES[id].warning?.length ?? 0).toBeGreaterThan(5);
        }
    });
    it('the notes list names the shots, offers the cast fix, and has no "On purpose" for a cast line', () => {
        const p = { scenes: [scene(['sal', 'deke', 'june'])], bibleEntities: BIBLE, coverage: { sc1: cov(noWalt()) } };
        const check = coverageCheckOf(p, 'sc1', p.coverage.sc1, SCRIPT);
        const html = renderToStaticMarkup(React.createElement(RuleNotesDrawer, {
            embedded: true, view: { kind: 'notes' }, check, onView: () => {}, onClose: () => {}, onMark: () => {}, onUndo: () => {}, onFixCast: () => {},
        }));
        expect(html).toContain('Maya is in the script of this scene but not in its cast.');
        expect(html).toContain('Walt is in the script of this scene but not in its cast.');
        expect(html).toContain('Add Maya to the cast');
        expect(html).toContain('Maya walks to the booth here, but no move is set.');
        expect(html).toContain('1A, 1C');
        const castItems = html.split('<li').filter((x) => /data-rule-finding="(cast-|move-)/.test(x));
        expect(castItems.length).toBeGreaterThanOrEqual(3);
        for (const li of castItems) expect(li).not.toContain('On purpose');
    });
});
