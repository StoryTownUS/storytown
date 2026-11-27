// 2026-11-13 — Arrange = the storyboard wall, ROUND 2 (found LIVE by Axon, "AD Full Run", 78 cards, Arrange→Timeline):
// 1. every card on a fixed 480 px pitch → 668 px pictures / 501 px shot / 516 px Grade overlapped the card below;
// 2. a 15-card finishing tail made one 7 000 px column and every later line started below it;
// 3. after Arrange + Fit the wall sat at the far right of the pane (the fit added padding on top of centring);
// 4. lines of columns must follow the pane so the whole wall fits at the largest zoom.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    planWall, sizesByKind, fitViewportFor, fitZoomFor, boundsOfCards, ARRANGE_GAP, WALL_MAX_DEEP,
    type WallCard, type WallEdge, type WallOpts,
} from '@/components/vpb/muybridge-row-layout';

const O: WallOpts = { cardW: 480, cardH: 270, gapX: ARRANGE_GAP.x, gapY: ARRANGE_GAP.y };
type P = Map<string, { x: number; y: number }>;
const boxes = (cards: WallCard[], pos: P) => cards.filter(c => pos.has(c.id))
    .map(c => ({ id: c.id, ...pos.get(c.id)!, w: c.w ?? O.cardW, h: c.h ?? O.cardH }));
const overlaps = (cards: WallCard[], pos: P) => {
    const bs = boxes(cards, pos), bad: string[] = [];
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i], b = bs[j];
        if (Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y)) bad.push(`${a.id}×${b.id}`);
    }
    return bad;
};
const src = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');

describe('1. every card on its REAL height (never one pitch for all)', () => {
    const heights = [306, 355, 668, 501, 516];
    const cards: WallCard[] = [
        { id: 'pic', type: 'cardNode', w: 460, h: 668 },
        { id: 'seg', type: 'segmentNode', w: 480, h: 501 },
        { id: 'up', type: 'upscaleNode', w: 380, h: 306 },
        { id: 'grade', type: 'gradeNode', w: 380, h: 516 },
        { id: 'snd', type: 'soundNode', w: 380, h: 355 },
    ];
    const edges: WallEdge[] = [{ source: 'pic', target: 'seg' }, { source: 'seg', target: 'up' }, { source: 'up', target: 'grade' }, { source: 'grade', target: 'snd' }];

    it(`mixed heights ${heights.join('/')} → zero overlaps, gap = ARRANGE_GAP.y`, () => {
        const r = planWall(cards, edges, ['seg'], O);
        expect(overlaps(cards, r.pos)).toEqual([]);
        const y = (id: string) => r.pos.get(id)!.y;
        const h = (id: string) => cards.find(c => c.id === id)!.h!;
        expect(y('seg') - (y('pic') + h('pic'))).toBe(ARRANGE_GAP.y);
        expect(y('up') - (y('seg') + h('seg'))).toBe(ARRANGE_GAP.y);
        expect(y('grade') - (y('up') + h('up'))).toBe(ARRANGE_GAP.y);
        expect(y('snd') - (y('grade') + h('grade'))).toBe(ARRANGE_GAP.y);
    });

    it('a never-rendered card takes the real size of its OWN kind, not one fallback for all', () => {
        const s = sizesByKind([
            { id: 'a', type: 'cardNode', w: 460, h: 668 }, { id: 'b', type: 'cardNode' },
            { id: 'c', type: 'upscaleNode', w: 380, h: 306 }, { id: 'd', type: 'upscaleNode' },
            { id: 'e', type: 'matteNode' },
        ], { w: 480, h: 270 });
        expect(s.get('b')).toEqual({ w: 460, h: 668 });
        expect(s.get('d')).toEqual({ w: 380, h: 306 });
        expect(s.get('e')).toEqual({ w: 480, h: 270 });
    });

    it('the canvas plans on real sizes (internal measure → user measure → DOM) and re-plans once they land', () => {
        expect(src).toMatch(/getInternalNode\(n\.id\)\?\.measured \?\? n\.measured/);
        // DOM last: one card by id, or (open-speed 2026-11-13) ONE scan of the drawn cards per task (`drawnCard`)
        expect(src).toMatch(/querySelector(All)?<HTMLElement>\([`']\.react-flow__node\[data-id/);
        expect(src).toMatch(/const el = drawnCard\(n\.id\);/);
        expect(src).toMatch(/const sizes = sizesByKind\(movers\.map\(n => \(\{ id: n\.id, type: n\.type, \.\.\.realSize\(n\) \}\)\)/);
        expect(src).toMatch(/if \(changed\) handleAutoLayout\(s\.inputsAbove, true\)/);
    });
});

describe('2. a long tail wraps into a compact block', () => {
    // shot A has 15 finishing cards in a chain; shots B, C have one each
    const cards: WallCard[] = [{ id: 'A', type: 'segmentNode' }, { id: 'B', type: 'segmentNode' }, { id: 'C', type: 'segmentNode' }];
    const edges: WallEdge[] = [];
    const tail: string[] = [];
    for (let i = 0; i < 15; i++) {
        const id = `f${i}`;
        tail.push(id);
        cards.push({ id, type: 'gradeNode', w: 380, h: i % 2 ? 516 : 306 });
        edges.push({ source: i ? `f${i - 1}` : 'A', target: id });
    }
    cards.push({ id: 'b1', type: 'upscaleNode' }, { id: 'c1', type: 'upscaleNode' });
    edges.push({ source: 'B', target: 'b1' }, { source: 'C', target: 'c1' });

    it(`at most ${WALL_MAX_DEEP} deep, then the next sub-column to the right; cable order reads top→bottom, left→right`, () => {
        const r = planWall(cards, edges, ['A', 'B', 'C'], { ...O, gridWidth: 100_000 });
        expect(overlaps(cards, r.pos)).toEqual([]);
        const p = (id: string) => r.pos.get(id)!;
        const xs = [...new Set(tail.map(id => p(id).x))];
        expect(xs.length).toBe(Math.ceil(15 / WALL_MAX_DEEP));
        for (let i = 0; i < 15; i++) {
            const sub = Math.floor(i / WALL_MAX_DEEP);
            expect(p(tail[i]).x).toBe(xs[sub]);
            if (i % WALL_MAX_DEEP) expect(p(tail[i]).y).toBeGreaterThan(p(tail[i - 1]).y);
        }
        expect([...xs].sort((a, b) => a - b)).toEqual(xs);
        // the column widened: B sits right of A's whole tail block
        expect(p('B').x).toBeGreaterThan(Math.max(...tail.map(id => p(id).x + 380)));
        // the board is not 7 000 px tall
        expect(r.maxY).toBeLessThan(270 + 3 * (516 + ARRANGE_GAP.y) + 300);
    });

    it('a shot\'s INPUTS wrap the same way (one layout, 2026-11-13)', () => {
        const gc: WallCard[] = [{ id: 'S', type: 'segmentNode' }];
        const ge: WallEdge[] = [];
        for (let i = 0; i < 10; i++) { gc.push({ id: `i${i}`, type: 'cardNode' }); ge.push({ source: `i${i}`, target: 'S' }); }
        const r = planWall(gc, ge, ['S'], O);
        expect(overlaps(gc, r.pos)).toEqual([]);
        expect(new Set(gc.slice(1).map(c => r.pos.get(c.id)!.y)).size).toBeLessThanOrEqual(WALL_MAX_DEEP);
    });

    it('each line of shot columns is only as tall as ITS OWN tallest column', () => {
        // A's block fills line 1 at the px budget; B and C share line 2, which starts right under line 1
        const r = planWall(cards, edges, ['A', 'B', 'C'], { ...O, gridWidth: 10 });
        const p = (id: string) => r.pos.get(id)!;
        const line1Bottom = Math.max(...['A', ...tail].map(id => p(id).y + (cards.find(c => c.id === id)!.h ?? O.cardH)));
        expect(p('B').y).toBe(line1Bottom + ARRANGE_GAP.y);
        expect(p('C').y).toBe(p('B').y);
        expect(r.maxY).toBe(p('b1').y + O.cardH);
    });
});

describe('3. Fit view frames exactly the arranged cards', () => {
    it('the board is centred in the pane (no extra padding offset)', () => {
        const b = { minX: 0, minY: 0, maxX: 8000, maxY: 2000 };
        const v = fitViewportFor(b, 1880, 420)!;
        const left = b.minX * v.zoom + v.x, right = b.maxX * v.zoom + v.x;
        const top = b.minY * v.zoom + v.y, bottom = b.maxY * v.zoom + v.y;
        expect(left).toBeCloseTo(1880 - right, 6);
        expect(top).toBeCloseTo(420 - bottom, 6);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(top).toBeGreaterThanOrEqual(0);
    });

    it('the canvas fit uses fitViewportFor and runs after the arranged positions are committed (not a timer guess)', () => {
        const fit = src.slice(src.indexOf('const fitAllCards = useCallback'), src.indexOf('}, []);', src.indexOf('const fitAllCards = useCallback')));
        expect(fit).toMatch(/fitViewportFor\(boundsOfCards\(cards\)/);
        expect(fit).not.toMatch(/PADDING \* v[wh]/);
        const auto = src.slice(src.indexOf('const handleAutoLayout'), src.indexOf('const arrangeCanvas = useCallback'));
        expect(auto).not.toMatch(/setTimeout\(\(\) => fitAllCards/);
        expect(auto).toMatch(/fitAfterArrangeRef\.current = true/);
    });
});

describe('4. lines of columns follow the pane so the whole wall fits at the largest zoom', () => {
    const board = () => {
        const cards: WallCard[] = [], edges: WallEdge[] = [], order: string[] = [];
        for (let i = 0; i < 24; i++) {
            cards.push({ id: `s${i}`, type: 'segmentNode', h: 501 }, { id: `p${i}`, type: 'cardNode', w: 460, h: 668 });
            edges.push({ source: `p${i}`, target: `s${i}` });
            for (let k = 0; k < (i === 0 ? 15 : 1); k++) { cards.push({ id: `f${i}-${k}`, type: 'gradeNode', w: 380, h: 516 }); edges.push({ source: k ? `f${i}-${k - 1}` : `s${i}`, target: `f${i}-${k}` }); }
            order.push(`s${i}`);
        }
        for (let i = 0; i < 6; i++) cards.push({ id: `bible${i}`, type: 'bibleNode', w: 380, h: 420, order: i });
        for (let i = 0; i < 10; i++) cards.push({ id: `loose${i}`, type: 'cardNode', w: 460, h: 668 });
        return { cards, edges, order };
    };
    const zoomOf = (r: { pos: P }, cards: WallCard[], vw: number, vh: number) =>
        fitZoomFor(boundsOfCards(boxes(cards, r.pos)), vw, vh, 100)!;

    for (const [vw, vh] of [[1880, 420], [1200, 800], [600, 900]]) it(`pane ${vw}×${vh}: no other line length fits bigger; never one long line or one tall column`, () => {
        const { cards, edges, order } = board();
        const chosen = planWall(cards, edges, order, { ...O, paneAspect: vw / vh, gridWidth: vw });
        expect(overlaps(cards, chosen.pos)).toEqual([]);
        const z = zoomOf(chosen, cards, vw, vh);
        const shots = order.map(id => chosen.pos.get(id)!);
        const lines = new Set(shots.map(p => p.y)).size;
        if (vw / vh < 3) expect(lines).toBeGreaterThan(1);   // a very wide pane may keep one line
        expect(lines).toBeLessThan(order.length);
        // a one-line wall and a one-column wall never fit bigger
        expect(z).toBeGreaterThanOrEqual(zoomOf(planWall(cards, edges, order, { ...O, gridWidth: 1_000_000 }), cards, vw, vh));
        expect(z).toBeGreaterThan(zoomOf(planWall(cards, edges, order, { ...O, gridWidth: 1 }), cards, vw, vh));
    });
});
