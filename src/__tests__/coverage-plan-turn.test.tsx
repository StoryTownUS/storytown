// t_f0a9ede0: a long room turns 90° to fit a wide panel — VIEW ONLY (saved plan never changes).
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
    planViewTurn, turnedView, planToView, viewToPlan, viewDeltaToPlan, uprightAt, turnTransform,
} from '@/lib/coverage/plan-turn';
import type { SceneCoverage } from '@/lib/coverage/model';
import type { FloorPlan } from '@/lib/coverage/types';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';

const ROSIE: FloorPlan = {     // 7 m wide (x), 18 m deep (y)
    id: 'rosie',
    walls: [
        { id: '1', name: 'north', a: { x: 0, y: 0 }, b: { x: 7, y: 0 } },
        { id: '2', name: 'east', a: { x: 7, y: 0 }, b: { x: 7, y: 18 } },
        { id: '3', name: 'south', a: { x: 7, y: 18 }, b: { x: 0, y: 18 } },
        { id: '4', name: 'west', a: { x: 0, y: 18 }, b: { x: 0, y: 0 } },
    ],
    actors: [],
    northDeg: 0,
};
const cov = (plan: FloorPlan = ROSIE): SceneCoverage => ({ sceneId: 'scene-1', floorPlan: plan, setups: [], lines: [], actorPositions: {} });
const noop = () => {};

describe('planViewTurn: the rule', () => {
    it('long room (d > w × 1.3) in a wide panel → 90', () => {
        expect(planViewTurn({ w: 7, d: 18 }, { w: 900, h: 500 })).toBe(90);
    });
    it('stays upright: tall panel, square-ish room, exactly 1.3, unmeasured panel, wide room', () => {
        expect(planViewTurn({ w: 7, d: 18 }, { w: 400, h: 800 })).toBe(0);
        expect(planViewTurn({ w: 7, d: 18 }, { w: 600, h: 600 })).toBe(0);
        expect(planViewTurn({ w: 8, d: 6 }, { w: 900, h: 500 })).toBe(0);
        expect(planViewTurn({ w: 10, d: 13 }, { w: 900, h: 500 })).toBe(0);
        expect(planViewTurn({ w: 18, d: 7 }, { w: 900, h: 500 })).toBe(0);
        expect(planViewTurn({ w: 7, d: 18 }, { w: 0, h: 0 })).toBe(0);
    });
});

describe('screen ↔ plan through the SAME turn', () => {
    const pts = [{ x: 0, y: 0 }, { x: 7, y: 18 }, { x: 3.25, y: -1.5 }, { x: -2, y: 11.7 }];
    it('plan → view → plan and view → plan → view are exact, both turns', () => {
        for (const t of [0, 90] as const) for (const p of pts) {
            expect(viewToPlan(planToView(p, t), t)).toEqual(p);
            expect(planToView(viewToPlan(p, t), t)).toEqual(p);
        }
    });
    it('turn 0 changes nothing', () => {
        expect(planToView({ x: 2, y: 5 }, 0)).toEqual({ x: 2, y: 5 });
        expect(turnTransform(0)).toBeUndefined();
        expect(uprightAt(0, 1, 2)).toBeUndefined();
    });
    it('matches SVG rotate(90): plan East runs down the screen, the plan top runs right', () => {
        expect(turnTransform(90)).toBe('rotate(90)');
        expect(planToView({ x: 1, y: 0 }, 90)).toEqual({ x: -0, y: 1 });      // East → down
        expect(planToView({ x: 0, y: -1 }, 90)).toEqual({ x: 1, y: 0 });      // plan top (North at 0°) → right
    });
    it('a drag right on screen moves the camera the way it is drawn (toward the plan top)', () => {
        const grab = planToView({ x: 3, y: 9 }, 90);
        const drop = viewToPlan({ x: grab.x + 2, y: grab.y }, 90);           // 2 m right on screen
        expect(drop.x).toBeCloseTo(3); expect(drop.y).toBeCloseTo(7);
        expect(viewDeltaToPlan({ x: 0.1, y: 0 }, 90)).toEqual({ x: 0, y: -0.1 });   // arrow right
        expect(viewDeltaToPlan({ x: 0, y: 0.1 }, 90)).toEqual({ x: 0.1, y: -0 });   // arrow down
    });
    it('the turned viewBox holds every plan corner, with w and h swapped', () => {
        const v = { x: -1, y: -1, w: 9, h: 20 };
        const t = turnedView(v, 90);
        expect([t.w, t.h]).toEqual([20, 9]);
        for (const c of [{ x: -1, y: -1 }, { x: 8, y: -1 }, { x: 8, y: 19 }, { x: -1, y: 19 }]) {
            const q = planToView(c, 90);
            expect(q.x).toBeGreaterThanOrEqual(t.x - 1e-9); expect(q.x).toBeLessThanOrEqual(t.x + t.w + 1e-9);
            expect(q.y).toBeGreaterThanOrEqual(t.y - 1e-9); expect(q.y).toBeLessThanOrEqual(t.y + t.h + 1e-9);
        }
        expect(turnedView(v, 0)).toEqual(v);
    });
});

describe('the two diagrams draw it turned (saved plan untouched)', () => {
    const fp = (panelSize: { w: number; h: number }, c = cov()) => renderToStaticMarkup(
        <FloorPlanPanel coverage={c} panelSize={panelSize} onSetSetting={noop} onRotateCompass={noop} onDescribeSide={noop} onResizeRoom={noop} />);
    it('Floor plan: wide panel → one turned <g>, wide viewBox, compass N turns with it, labels upright', () => {
        const c = cov();
        const before = JSON.stringify(c);
        const h = fp({ w: 900, h: 400 }, c);
        expect(h).toContain('data-plan-turn="90"');
        expect(h).toContain('transform="rotate(90)"');
        const vb = /viewBox="([^"]+)"/.exec(h)![1].split(' ').map(Number);
        expect(vb[2]).toBeGreaterThan(vb[3]);
        expect(h).toContain('data-north-deg="0"');                     // the saved North, unchanged
        expect(h).toMatch(/<text[^>]*transform="rotate\(-90 [^"]+\)"[^>]*>N<\/text>/);
        expect(JSON.stringify(c)).toBe(before);
    });
    it('Floor plan: tall panel → upright as before', () => {
        const h = fp({ w: 300, h: 700 });
        expect(h).toContain('data-plan-turn="0"');
        expect(h).not.toContain('rotate(90)');
    });
    const bd = (panelSize: { w: number; h: number }) => renderToStaticMarkup(
        <BlockingDiagram coverage={cov()} start={null} shot={null} modelGets={null} chainChoices={[]} panelSize={panelSize}
            fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop}
            onChain={noop} onSetActorMove={noop} />);
    it('Blocking: wide panel → turned, wide viewBox, an N mark shows where North is', () => {
        const h = bd({ w: 1000, h: 450 });
        expect(h).toContain('data-plan-turn="90"');
        expect(h).toContain('transform="rotate(90)"');
        const vb = /viewBox="([^"]+)"/.exec(h)![1].split(' ').map(Number);
        expect(vb[2]).toBeGreaterThan(vb[3]);
        expect(h).toContain('data-north-mark=""');
    });
    it('Blocking: tall panel → upright, the N arrow still shows (no side words in the Blueprint look)', () => {
        const h = bd({ w: 400, h: 800 });
        expect(h).toContain('data-plan-turn="0"');
        expect(h).not.toContain('rotate(90)');
        expect(h).toContain('data-north-mark=""');
    });
});
