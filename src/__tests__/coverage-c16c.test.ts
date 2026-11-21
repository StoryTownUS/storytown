/* Coverage C16c — owner's review: pure checks.
   - item 3: ONE shot list — a margin-only line sits once, in script order, between the right rows, with its words
   - item 12: link shots into one sequence — link / unlink / the whole linked path / linked takes
   - item 10: crew move words → the shot's movement word + a starting move (drag records the rest) */

import { describe, it, expect } from 'vitest';
import {
    placeMarginRows, marginRowsAfter, marginLineWords,
    linkNextOp, unlinkNextOp, linkedNextOf, linkedPathOf, linkedTakes, nextShotOf, setMoveTermOp, cameraMoveOf, holdsStill,
    setCameraMoveOp, MOVE_TERMS, parseMoveTerm, moveForTerm, shotMoveTerm, termOfMovement, moveTermInfo,
    type SceneCoverage,
} from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const SCRIPT = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton. The hall goes still.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const IDS = SCRIPT.map((l) => l.id);
const at = (lineId: string, sentenceIndex = 0) => ({ lineId, sentenceIndex });

function cov(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a2'), end: at('a2'), status: 'approved' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('d1'), end: at('d1'), status: 'approved' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}

describe('item 3: ONE shot list — margin lines in script order', () => {
    const rows = [
        { id: 'r1', at: { line: 1, sentence: 0 } },
        { id: 'r2', at: { line: 2, sentence: 0 } },
        { id: 'r3', at: { line: 4, sentence: 0 } },
    ];
    it('a margin-only line shows once, between the right rows', () => {
        const where = placeMarginRows(rows, [{ id: 'm', at: { line: 1, sentence: 1 } }]);
        expect(where).toEqual({ m: 'r1' });
        const grouped = marginRowsAfter(rows, [{ id: 'm', at: { line: 1, sentence: 1 } }]);
        expect([...grouped.values()].flat().map((x) => x.id)).toEqual(['m']);
    });
    it('a line on the scene heading comes before every row; one at a row\'s own spot comes after that row', () => {
        expect(placeMarginRows(rows, [{ id: 'h', at: { line: 0, sentence: 0 } }])).toEqual({ h: null });
        expect(placeMarginRows(rows, [{ id: 'x', at: { line: 2, sentence: 0 } }])).toEqual({ x: 'r2' });
        expect(placeMarginRows(rows, [{ id: 'z', at: { line: 9, sentence: 0 } }])).toEqual({ z: 'r3' });
        expect(placeMarginRows(rows, [{ id: 'off', at: null }])).toEqual({ off: 'r3' });
    });
    it('several margin lines after one row keep script order', () => {
        const g = marginRowsAfter(rows, [{ id: 'b', at: { line: 3, sentence: 0 } }, { id: 'a', at: { line: 2, sentence: 1 } }]);
        expect(g.get('r2')!.map((x) => x.id)).toEqual(['a', 'b']);
    });
    it('its own script words, never "—"', () => {
        expect(marginLineWords({ start: at('a1', 1), end: at('a1', 1) }, SCRIPT)).toBe('The hall goes still.');
        expect(marginLineWords({ start: at('a1'), end: at('a2') }, SCRIPT)).toBe('The conductor raises the baton. The hall goes still. The horns rise.');
        expect(marginLineWords({ start: at('h1'), end: at('h1') }, SCRIPT)).toBe('INT. KLOTHO HALL - NIGHT');
        expect(marginLineWords({ start: at('c1'), end: at('d1') }, SCRIPT)).toBe('Again.');
        expect(marginLineWords({ start: at('gone'), end: at('gone') }, SCRIPT)).toBe('');
    });
});

const push = (c: SceneCoverage, id: string) =>
    setCameraMoveOp(c, id, { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'straight' });

describe('item 12: link shots into one sequence', () => {
    it('link to next shot: its END becomes the next shot\'s START', () => {
        expect(nextShotOf(cov(), 'l1', IDS)).toBe('l2');
        const { cov: c, next } = linkNextOp(push(cov(), 'l1'), 'l1', IDS);
        expect(next).toBe('l2');
        expect(linkedNextOf(c, 'l1')).toBe('l2');
        expect(cameraMoveOf(c, 'l2')!.start).toEqual({ x: 20, y: 18, aim: { x: 20, y: 13.5 } });
        expect(linkedPathOf(c, 'l2').map((x) => x.lineId)).toEqual(['l1', 'l2']);
    });
    it('a chain of three is one linked take; the path runs unbroken', () => {
        let c = linkNextOp(push(cov(), 'l1'), 'l1', IDS).cov;
        c = setCameraMoveOp(c, 'l2', { ...c.cameraMoves!.l2, end: { x: 22, y: 16, aim: { x: 20, y: 13.5 } } });
        c = linkNextOp(c, 'l2', IDS).cov;
        const path = linkedPathOf(c, 'l3');
        expect(path.map((x) => x.lineId)).toEqual(['l1', 'l2', 'l3']);
        for (let i = 1; i < path.length; i++) expect(path[i].start).toEqual(path[i - 1].end);
        expect(linkedTakes(c, IDS)).toEqual([['l1', 'l2', 'l3']]);
    });
    it('unlink: the next shot gets its own camera back as it was before the link (H-RT-24, owner 2026-11-13)', () => {
        const linked = linkNextOp(push(cov(), 'l1'), 'l1', IDS).cov;
        const c = unlinkNextOp(linked, 'l1');
        expect(linkedNextOf(c, 'l1')).toBeNull();
        expect(c.cameraMoves!.l2).toBeUndefined(); // l2 had no move: its camera stands at its setup spot again
        expect(cameraMoveOf(c, 'l2')).toBeNull();
        expect(linkedTakes(c, IDS)).toEqual([]);
    });
    it('loud: a still camera, the last shot, nothing to unlink', () => {
        expect(() => linkNextOp(cov(), 'l1', IDS)).toThrow(/holds still/);
        expect(() => linkNextOp(push(cov(), 'l3'), 'l3', IDS)).toThrow(/last shot/);
        expect(() => unlinkNextOp(cov(), 'l1')).toThrow(/not linked/);
    });
});

describe('item 10: industry camera moves', () => {
    it('the menu: the crew\'s words, one table', () => {
        expect(MOVE_TERMS.map((t) => t.label)).toEqual([
            'Static', 'Pan', 'Tilt', 'Push in', 'Pull out', 'Dolly left', 'Dolly right', 'Track (follow subject)',
            'Crane up', 'Crane down', 'Arc (orbit)', 'Handheld', 'Zoom',
        ]);
    });
    it('said any way → the term; saved as the shot\'s movement word', () => {
        expect(parseMoveTerm('push in')).toBe('push-in');
        expect(parseMoveTerm('Dolly Left')).toBe('dolly-left');
        expect(parseMoveTerm('orbit')).toBe('arc');
        expect(parseMoveTerm('follow')).toBe('track');
        expect(parseMoveTerm('wobble')).toBeNull();
        expect(moveTermInfo('dolly-left').movement).toBe('dolly');
        expect(moveTermInfo('arc').movement).toBe('dolly');
        expect(termOfMovement('tracking')).toBe('track');
        expect(termOfMovement('dolly')).toBeNull();
        expect(shotMoveTerm('dolly', 'dolly-right')).toBe('dolly-right');
        expect(shotMoveTerm('static', 'dolly-right')).toBe('static');   // the movement word changed: the term goes
    });
    it('a fresh move per term (a starting guess, inside the room)', () => {
        const s = { x: 20, y: 25, aim: { x: 20, y: 15 } };
        expect(moveForTerm('static', s, HALL)).toBeNull();
        expect(moveForTerm('zoom', s, HALL)).toBeNull();
        expect(moveForTerm('push-in', s, HALL)!.end).toEqual({ x: 20, y: 21, aim: { x: 20, y: 15 } });
        expect(moveForTerm('pull-out', s, HALL)!.end).toEqual({ x: 20, y: 29, aim: { x: 20, y: 15 } });
        // facing up the plan, the camera's left is smaller x
        expect(moveForTerm('dolly-left', s, HALL)!.end.x).toBeLessThan(20);
        expect(moveForTerm('dolly-right', s, HALL)!.end.x).toBeGreaterThan(20);
        expect(moveForTerm('pan', s, HALL)!.path).toBe('turn');
        const arc = moveForTerm('arc', s, HALL)!;
        expect(arc.path).toBe('circle');
        expect(Math.hypot(arc.end.x - 20, arc.end.y - 15)).toBeCloseTo(10, 2);   // same distance round the subject
    });
    it('setMoveTermOp: a travel word adds a move with its term; Static removes it; a linked shot stays linked', () => {
        let c = setMoveTermOp(cov(), 'l1', 'dolly-left', (st) => moveForTerm('dolly-left', st, HALL));
        expect(c.cameraMoves!.l1.term).toBe('dolly-left');
        expect(c.cameraMoves!.l1.start).toEqual({ x: SETUP_1A.x, y: SETUP_1A.y, aim: SETUP_1A.aim });
        c = linkNextOp(c, 'l1', IDS).cov;
        c = setMoveTermOp(c, 'l2', 'push-in', (st) => moveForTerm('push-in', st, HALL));
        expect(c.cameraMoves!.l2.chainFrom).toBe('l1');
        expect(c.cameraMoves!.l2.term).toBe('push-in');
        c = setMoveTermOp(c, 'l1', 'static', () => null);
        // H-RUN-29 (owner 2026-11-13): l2 continues from l1, so l1 keeps a HOLD (still) and the link stays
        expect(holdsStill(cameraMoveOf(c, 'l1'))).toBe(true);
        expect(c.cameraMoves!.l2.chainFrom).toBe('l1');
        expect(() => setMoveTermOp(cov(), 'l1', 'wobble' as never, () => null)).toThrow(/not a camera move/);
    });
});
