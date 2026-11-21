/* Coverage STEP 6 — link shots, block several shots together, continuity shot to shot: pure checks.
   - item 1/4: linked shots read as words for the Storyboard ("continues from 1A · continues into 1C")
   - item 5: several shots on ONE diagram — one camera per shot (own number), people + room shared
   - item 6: a move across shots — cut into shots, start/end saved per shot, the shots linked
   - item 8: continuity — a shot starts where the previous one ended; a hand change wins; a jump is never silent */

import { describe, it, expect } from 'vitest';
import {
    setActorMoveOp, setActorStartOp, shotStartState, setCameraMoveOp, linkedNextOf, linkedTakes, cameraMoveOf, dropShotMoves,
    blockTogetherState, moveAcrossShotsOp, linkWordsOf, continuityNotes, shotsBetween, applyMarginJoins,
    type SceneCoverage,
} from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const IDS = ['h1', 'a1', 'a2', 'c1', 'd1'];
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
const NAMES: Record<string, string> = { l1: '1A', l2: '1B', l3: '1C' };
const nameOf = (id: string) => NAMES[id] ?? '?';
const actor = (c: SceneCoverage, lineId: string, id = 'conductor') => shotStartState(c, lineId, IDS).actors.find((a) => a.id === id)!;

describe('item 8: continuity — a shot starts where the previous shot ended', () => {
    it('actor end in 1B = start in 1C (and 1B starts where 1A left them)', () => {
        const c = setActorMoveOp(cov(), 'l2', 'conductor', { x: 25, y: 20, facingDeg: 0 });
        expect(actor(c, 'l2').start).toEqual({ x: 20, y: 13.5, facingDeg: -90 });
        expect(actor(c, 'l3').start).toEqual({ x: 25, y: 20, facingDeg: 0 });
        expect(actor(c, 'l3').from).toBe('l2');
        expect(actor(c, 'l3').byHand).toBeUndefined();
        expect(actor(c, 'l3').jumpFrom).toBeUndefined();
        expect(continuityNotes(c, IDS)).toEqual({});
    });
    it('the faint "where they were" is the previous shot\'s end', () => {
        const c = setActorMoveOp(cov(), 'l2', 'conductor', { x: 25, y: 20, facingDeg: 0 });
        expect(actor(c, 'l3').was).toEqual({ x: 25, y: 20, facingDeg: 0 });
        expect(actor(c, 'l1').was).toBeUndefined();         // the first shot: nothing before it
    });
    it('a hand change wins: moving someone earlier never overwrites it — and the jump is said', () => {
        let c = setActorMoveOp(cov(), 'l2', 'conductor', { x: 25, y: 20, facingDeg: 0 });
        c = setActorStartOp(c, 'l3', 'conductor', { x: 10, y: 10, facingDeg: 90 });
        expect(actor(c, 'l3').start).toEqual({ x: 10, y: 10, facingDeg: 90 });
        expect(actor(c, 'l3').byHand).toBe(true);
        expect(actor(c, 'l3').jumpFrom).toBe('l2');
        // moving him again in 1B: 1C keeps the hand spot (orange-dot rule), the faint spot follows
        c = setActorMoveOp(c, 'l2', 'conductor', { x: 30, y: 22, facingDeg: 0 });
        expect(actor(c, 'l3').start).toEqual({ x: 10, y: 10, facingDeg: 90 });
        expect(actor(c, 'l3').was).toEqual({ x: 30, y: 22, facingDeg: 0 });
        expect(continuityNotes(c, IDS)).toEqual({ l3: [{ actorId: 'conductor', name: 'conductor', fromLineId: 'l2' }] });
        expect(linkWordsOf(c, 'l3', nameOf)).toBeNull();
    });
    it('moving someone in shot N updates the later shots that were not changed by hand', () => {
        let c = setActorMoveOp(cov(), 'l1', 'conductor', { x: 22, y: 16, facingDeg: 0 });
        expect(actor(c, 'l2').start).toEqual({ x: 22, y: 16, facingDeg: 0 });
        expect(actor(c, 'l3').start).toEqual({ x: 22, y: 16, facingDeg: 0 });
        c = setActorMoveOp(c, 'l1', 'conductor', { x: 24, y: 17, facingDeg: 0 });
        expect(actor(c, 'l3').start).toEqual({ x: 24, y: 17, facingDeg: 0 });
    });
    it('a hand start with no walk = where they stay: the next shot starts there (no jump note on the next one)', () => {
        const c = setActorStartOp(cov(), 'l2', 'conductor', { x: 12, y: 12, facingDeg: 0 });
        expect(actor(c, 'l2').jumpFrom).toBe('l1');
        expect(actor(c, 'l3').start).toEqual({ x: 12, y: 12, facingDeg: 0 });
        expect(actor(c, 'l3').jumpFrom).toBeUndefined();
        // a hand start on the same spot is not a jump
        const same = setActorStartOp(cov(), 'l2', 'conductor', { x: 20, y: 13.5, facingDeg: -90 });
        expect(actor(same, 'l2').jumpFrom).toBeUndefined();
        expect(continuityNotes(same, IDS)).toEqual({});
    });
    it('back to continuity (null) — and loud errors', () => {
        const c = setActorStartOp(cov(), 'l3', 'conductor', { x: 10, y: 10, facingDeg: 90 });
        const back = setActorStartOp(c, 'l3', 'conductor', null);
        expect(back.actorStarts).toEqual({});
        expect(actor(back, 'l3').start).toEqual({ x: 20, y: 13.5, facingDeg: -90 });
        expect(() => setActorStartOp(back, 'l3', 'conductor', null)).toThrow(/already starts where/);
        expect(() => setActorStartOp(cov(), 'l3', 'nobody', { x: 1, y: 1, facingDeg: 0 })).toThrow(/no spot/);
        expect(() => setActorStartOp(cov(), 'l3', 'conductor', { x: 99, y: 1, facingDeg: 0 })).toThrow(/outside the room/);
        expect(() => setActorStartOp(cov(), 'nope', 'conductor', { x: 1, y: 1, facingDeg: 0 })).toThrow(/not on this scene/);
    });
    it('a removed shot takes its hand starts with it (and a margin join strips them)', () => {
        const c = setActorStartOp(cov(), 'l3', 'conductor', { x: 10, y: 10, facingDeg: 90 });
        expect(dropShotMoves(c, 'l3').actorStarts?.l3).toBeUndefined();
        const joined = applyMarginJoins(c, [{ lineId: 'l2', shotId: 'shot-x', kind: 'same', dropLineIds: ['l3'] }]);
        expect(joined.actorStarts?.l3).toBeUndefined();
    });
    it('pure: same input, same answer', () => {
        const c = setActorStartOp(setActorMoveOp(cov(), 'l2', 'conductor', { x: 25, y: 20, facingDeg: 0 }), 'l3', 'conductor', { x: 10, y: 10, facingDeg: 90 });
        expect(shotStartState(c, 'l3', IDS)).toEqual(shotStartState(JSON.parse(JSON.stringify(c)), 'l3', IDS));
    });
});

describe('item 5: block several shots together on ONE diagram', () => {
    it('shows N cameras (one per shot, numbered in time order); people and room shared', () => {
        const t = blockTogetherState(cov(), ['l3', 'l1', 'l2'], IDS);
        expect(t.lineIds).toEqual(['l1', 'l2', 'l3']);
        expect(t.cameras.map((c) => [c.lineId, c.label, c.n])).toEqual([['l1', '1A', 1], ['l2', '1B', 2], ['l3', '1C', 3]]);
        expect(t.actors.map((a) => a.id).sort()).toEqual(['conductor', 'horns']);
        // the people start where the FIRST shot starts; a walk inside the block ends at the last shot's end
        const c2 = setActorMoveOp(cov(), 'l2', 'conductor', { x: 25, y: 20, facingDeg: 0 });
        const t2 = blockTogetherState(c2, ['l1', 'l2', 'l3'], IDS);
        const con = t2.actors.find((a) => a.id === 'conductor')!;
        expect(con.start).toEqual({ x: 20, y: 13.5, facingDeg: -90 });
        expect(con.end).toEqual({ x: 25, y: 20, facingDeg: 0 });
        expect(t2.actors.find((a) => a.id === 'horns')!.end).toBeUndefined();
    });
    it('needs two shots or more, all on this scene (loud)', () => {
        expect(() => blockTogetherState(cov(), ['l1'], IDS)).toThrow(/two shots or more/);
        expect(() => blockTogetherState(cov(), ['l1', 'l1'], IDS)).toThrow(/two shots or more/);
        expect(() => blockTogetherState(cov(), ['l1', 'zz'], IDS)).toThrow(/not on this scene/);
    });
    it('shotsBetween: "1A to 1C" = every shot from one to the other in time order', () => {
        expect(shotsBetween(cov(), 'l1', 'l3', IDS)).toEqual(['l1', 'l2', 'l3']);
        expect(shotsBetween(cov(), 'l3', 'l2', IDS)).toEqual(['l2', 'l3']);
    });
});

const AIM = { x: 20, y: 6 };
describe('item 6: a move across shots — one continuous move, cut into shots', () => {
    it('saves start/end per shot and links them (cut by each shot\'s length on the script)', () => {
        const c = moveAcrossShotsOp(cov(), ['l1', 'l2', 'l3'], { start: { x: 20, y: 30, aim: AIM }, end: { x: 20, y: 18, aim: AIM }, path: 'straight', term: 'push-in' }, IDS);
        expect(cameraMoveOf(c, 'l1')).toMatchObject({ start: { x: 20, y: 30 }, end: { x: 20, y: 26 }, path: 'straight', term: 'push-in' });
        expect(cameraMoveOf(c, 'l2')).toMatchObject({ start: { x: 20, y: 26 }, end: { x: 20, y: 22 }, chainFrom: 'l1' });
        expect(cameraMoveOf(c, 'l3')).toMatchObject({ start: { x: 20, y: 22 }, end: { x: 20, y: 18 }, chainFrom: 'l2' });
        expect(linkedNextOf(c, 'l1')).toBe('l2');
        expect(linkedNextOf(c, 'l2')).toBe('l3');
        expect(linkedTakes(c, IDS)).toEqual([['l1', 'l2', 'l3']]);
        expect(linkWordsOf(c, 'l2', nameOf)).toBe('continues from 1A · continues into 1C');
        expect(linkWordsOf(c, 'l1', nameOf)).toBe('continues into 1B');
        expect(linkWordsOf(c, 'l3', nameOf)).toBe('continues from 1B');
    });
    it('a longer shot gets a longer part of the move', () => {
        const base = cov();
        base.lines = [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', start: at('a1'), end: at('c1'), status: 'approved' },   // 3 script lines
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', start: at('d1'), end: at('d1'), status: 'approved' },   // 1 script line
        ];
        const c = moveAcrossShotsOp(base, ['l1', 'l3'], { start: { x: 20, y: 30, aim: AIM }, end: { x: 20, y: 18, aim: AIM }, path: 'straight' }, IDS);
        expect(cameraMoveOf(c, 'l1')!.end).toMatchObject({ x: 20, y: 21 });
    });
    it('a pan across shots turns in place, the aim cut by angle', () => {
        const c = moveAcrossShotsOp(cov(), ['l1', 'l2'], { start: { x: 20, y: 30, aim: { x: 30, y: 30 } }, end: { x: 20, y: 30, aim: { x: 20, y: 20 } }, path: 'turn' }, IDS);
        const m1 = cameraMoveOf(c, 'l1')!;
        expect(m1.end.x).toBe(20);
        expect(m1.end.y).toBe(30);
        expect(Math.atan2(m1.end.aim.y - 30, m1.end.aim.x - 20) * 180 / Math.PI).toBeCloseTo(-45, 1);
        expect(cameraMoveOf(c, 'l2')!.chainFrom).toBe('l1');
    });
    it('replaces an older chain into the same shots (the other shot keeps its own start)', () => {
        let c = setCameraMoveOp(cov(), 'l2', { start: { x: 10, y: 20, aim: AIM }, end: { x: 12, y: 20, aim: AIM }, path: 'straight' });
        c = setCameraMoveOp(c, 'l3', { end: { x: 14, y: 20, aim: AIM }, path: 'straight', chainFrom: 'l2' });
        const out = moveAcrossShotsOp(c, ['l1', 'l2'], { start: { x: 20, y: 30, aim: AIM }, end: { x: 20, y: 18, aim: AIM }, path: 'straight' }, IDS);
        expect(linkedNextOf(out, 'l1')).toBe('l2');
        expect(cameraMoveOf(out, 'l3')!.chainFrom).toBe('l2');   // 1C still continues 1B (the end of the block)
    });
    it('loud: shots not next to each other, a single shot, a shape that can\'t be cut', () => {
        const m = { start: { x: 20, y: 30, aim: AIM }, end: { x: 20, y: 18, aim: AIM }, path: 'straight' as const };
        expect(() => moveAcrossShotsOp(cov(), ['l1', 'l3'], m, IDS)).toThrow(/l2|in between/);
        expect(() => moveAcrossShotsOp(cov(), ['l1'], m, IDS)).toThrow(/two shots or more/);
        expect(() => moveAcrossShotsOp(cov(), ['l1', 'l2'], { ...m, path: 'curve' }, IDS)).toThrow(/straight/);
        expect(() => moveAcrossShotsOp(cov(), ['l1', 'l2'], { ...m, end: { x: 99, y: 18, aim: AIM } }, IDS)).toThrow(/outside the room/);
    });
});
