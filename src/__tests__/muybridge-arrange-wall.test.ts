// 2026-11-13 — Arrange = THE STORYBOARD WALL (owner agreed). Live finding (Axon, "AD Full Run",
// 77 cards, Arrange→Timeline): 21 cards (bible 3, upscale 6, grade 5, sound 2, matte 1,
// decompress 2, refine 2) were NEVER MOVED; ~20 unwired pictures piled at the bottom; sound shots
// mixed into the shot row. The wall: Bible shelf on top, one column per shot in cut order (inputs,
// shot, finishing chain), every unwired card parked in one wrapped block. Every node type gets a place.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    planWall, ARRANGE_STAYS, WALL_SHELF_TYPE, WALL_SHOT_TYPE, ARRANGE_GAP, fitZoomFor,
    type WallCard, type WallEdge, type WallOpts,
} from '@/components/vpb/muybridge-row-layout';
import { BIBLE_NODE_TYPE } from '@/components/vpb/bible-canvas';
import { COVERAGE_NODE_TYPE } from '@/components/vpb/coverage-card';

const O: WallOpts = { cardW: 480, cardH: 270, gapX: ARRANGE_GAP.x, gapY: ARRANGE_GAP.y };
const box = (c: WallCard, p: { x: number; y: number }) => ({ id: c.id, x: p.x, y: p.y, w: c.w ?? O.cardW, h: c.h ?? O.cardH });
const overlaps = (cards: WallCard[], pos: Map<string, { x: number; y: number }>, skip: Set<string> = new Set()) => {
    const bs = cards.filter(c => pos.has(c.id) && !skip.has(c.id)).map(c => box(c, pos.get(c.id)!));
    const bad: string[] = [];
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i], b = bs[j];
        if (Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y)) bad.push(`${a.id}×${b.id}`);
    }
    return bad;
};

/** A board shaped like the live finding: 3 picture shots + 1 sound shot, bible, finishing chains, loose cards. */
function liveBoard() {
    const cards: WallCard[] = [
        { id: 'bible-b', type: 'bibleNode', order: 1, w: 300, h: 400 },
        { id: 'bible-a', type: 'bibleNode', order: 0, w: 300, h: 400 },
        { id: 'segment-1', type: 'segmentNode' }, { id: 'segment-2', type: 'segmentNode' },
        { id: 'segment-SA', type: 'segmentNode', h: 160 }, { id: 'segment-3', type: 'segmentNode' },
        { id: 'shot-1', type: 'cardNode', w: 360, h: 480 }, { id: 'imp-1', type: 'importNode' },
        { id: 'shot-2', type: 'cardNode', w: 360, h: 480 }, { id: 'snd-1', type: 'soundNode', h: 120 },
        { id: 'up-1', type: 'upscaleNode', h: 300 }, { id: 'grade-1', type: 'gradeNode', h: 500 },
        { id: 'refine-2', type: 'refineNode' }, { id: 'matte-3', type: 'matteNode' }, { id: 'dec-3', type: 'decompressNode' },
        { id: 'loose-pic', type: 'cardNode', order: 7 }, { id: 'loose-snd', type: 'soundNode' },
        { id: 'loose-up', type: 'upscaleNode' }, { id: 'note', type: 'stickyNote', w: 200, h: 200 },
        { id: 'frame', type: 'groupNode', w: 900, h: 600 },
    ];
    const edges: WallEdge[] = [
        { source: 'shot-1', target: 'segment-1' }, { source: 'imp-1', target: 'segment-1' },
        { source: 'bible-a', target: 'segment-1' },                       // wired, still on the shelf
        { source: 'shot-1', target: 'segment-2' },                        // shared: goes with the FIRST shot
        { source: 'shot-2', target: 'segment-3' }, { source: 'snd-1', target: 'segment-3' },
        { source: 'segment-1', target: 'up-1' }, { source: 'up-1', target: 'grade-1' },   // a finishing chain
        { source: 'segment-2', target: 'refine-2' },
        { source: 'segment-3', target: 'matte-3' }, { source: 'segment-3', target: 'dec-3' },
        { source: 'segment-1', target: 'segment-2' },                     // the gold sequence cable: shot→shot
    ];
    // cut order: the sound shot sits between 2 and 3 on the timeline
    const shotOrder = ['segment-1', 'segment-2', 'segment-SA', 'segment-3'];
    return { cards, edges, shotOrder };
}

describe('the storyboard wall (2026-11-13)', () => {
    it('the shelf type IS the Bible card type', () => {
        expect(WALL_SHELF_TYPE).toBe(BIBLE_NODE_TYPE);
        expect(WALL_SHOT_TYPE).toBe('segmentNode');
    });

    it('live finding: every card gets a place — bible, finishing and sound cards are no longer skipped', () => {
        const { cards, edges, shotOrder } = liveBoard();
        const r = planWall(cards, edges, shotOrder, O);
        for (const c of cards) {
            if (ARRANGE_STAYS.has(c.type!)) expect(r.pos.has(c.id), c.id).toBe(false);
            else expect(r.pos.has(c.id), c.id).toBe(true);
        }
    });

    it('shelf on top in Story Bible order; columns in cut order (sound shot = its own column)', () => {
        const { cards, edges, shotOrder } = liveBoard();
        const r = planWall(cards, edges, shotOrder, { ...O, gridWidth: 100_000 });   // one line
        expect(r.shelf).toEqual(['bible-a', 'bible-b']);
        expect(r.columns.map(c => c.shot)).toEqual(shotOrder);
        const shelfBottom = Math.max(...r.shelf.map(id => r.pos.get(id)!.y + 400));
        for (const c of cards) if (!r.shelf.includes(c.id) && r.pos.has(c.id)) expect(r.pos.get(c.id)!.y).toBeGreaterThan(shelfBottom);
        const xs = shotOrder.map(id => r.pos.get(id)!.x);
        expect([...xs].sort((a, b) => a - b)).toEqual(xs);
        // shots line up on one row
        expect(new Set(shotOrder.map(id => r.pos.get(id)!.y)).size).toBe(1);
    });

    it('a column = inputs above, the shot, finishing below in cable order; a shared input goes with the first shot', () => {
        const { cards, edges, shotOrder } = liveBoard();
        const r = planWall(cards, edges, shotOrder, O);
        const col = (s: string) => r.columns.find(c => c.shot === s)!;
        expect(col('segment-1').inputs.sort()).toEqual(['imp-1', 'shot-1']);
        expect(col('segment-2').inputs).toEqual([]);
        expect(col('segment-1').finishing).toEqual(['up-1', 'grade-1']);
        expect(col('segment-3').inputs.sort()).toEqual(['shot-2', 'snd-1']);
        expect(col('segment-3').finishing.sort()).toEqual(['dec-3', 'matte-3']);
        const y = (id: string) => r.pos.get(id)!.y;
        expect(y('shot-1')).toBeLessThan(y('segment-1'));
        expect(y('up-1')).toBeGreaterThan(y('segment-1'));
        expect(y('grade-1')).toBeGreaterThan(y('up-1'));
        expect(r.parked.sort()).toEqual(['loose-pic', 'loose-snd', 'loose-up', 'note'].sort());
    });

    it('unwired cards are parked in one block under the last line of columns', () => {
        const { cards, edges, shotOrder } = liveBoard();
        const r = planWall(cards, edges, shotOrder, O);
        const wallBottom = Math.max(...r.columns.flatMap(c => [c.shot, ...c.inputs, ...c.finishing])
            .map(id => r.pos.get(id)!.y + (cards.find(k => k.id === id)!.h ?? O.cardH)));
        for (const id of r.parked) expect(r.pos.get(id)!.y).toBeGreaterThanOrEqual(wallBottom + O.gapY);
    });

    for (const inputsAbove of [true, false]) {
        it(`${inputsAbove ? '▲' : '▼'}: nothing overlaps, inputs sit on the inputs side, finishing on the other`, () => {
            const { cards, edges, shotOrder } = liveBoard();
            const r = planWall(cards, edges, shotOrder, { ...O, inputsAbove });
            expect(overlaps(cards, r.pos)).toEqual([]);
            const y = (id: string) => r.pos.get(id)!.y;
            const sign = inputsAbove ? -1 : 1;
            expect(Math.sign(y('shot-1') - y('segment-1'))).toBe(sign);
            expect(Math.sign(y('up-1') - y('segment-1'))).toBe(-sign);
            // round 2: a finishing tail is a block read top→bottom, left→right in cable order, on either side
            expect(y('grade-1')).toBeGreaterThan(y('up-1'));
        });
    }

    it('77 cards in a wide pane: the board is bounded, so Fit View stays readable', () => {
        const cards: WallCard[] = [];
        const edges: WallEdge[] = [];
        const shotOrder: string[] = [];
        for (let i = 0; i < 25; i++) {
            cards.push({ id: `segment-${i}`, type: 'segmentNode' }, { id: `shot-${i}`, type: 'cardNode' }, { id: `up-${i}`, type: 'upscaleNode' });
            edges.push({ source: `shot-${i}`, target: `segment-${i}` }, { source: `segment-${i}`, target: `up-${i}` });
            shotOrder.push(`segment-${i}`);
        }
        cards.push({ id: 'b0', type: 'bibleNode' }, { id: 'b1', type: 'bibleNode' });
        const r = planWall(cards, edges, shotOrder, { ...O, gridWidth: 1900, paneAspect: 1880 / 420 });
        expect(r.pos.size).toBe(77);
        const zoom = fitZoomFor({ minX: 0, minY: 0, maxX: r.maxX, maxY: r.maxY }, 1880, 420)!;
        expect(zoom).toBeGreaterThan(0.03);
        expect(r.maxX / r.maxY).toBeGreaterThan(1);
    });
});

/* GUARD: every node type the canvas registers gets a place in Arrange — wired into a shot, taking a
   shot's video, or wired to nothing. Only ARRANGE_STAYS (group frames) may stay where they are. */
describe('every registered canvas node type gets a place (guard)', () => {
    // The registry moved out of the graph into its own module (ONE CARD, 2026-11-13).
    const src = readFileSync(resolve(__dirname, '../components/vpb/canvas-node-types.ts'), 'utf8');
    const block = src.slice(src.indexOf('const nodeTypes = {'), src.indexOf('};', src.indexOf('const nodeTypes = {')));
    const types = [...block.matchAll(/^\s*(\w+|\[\w+\]):/gm)].map(m => m[1])
        .map(t => t === '[BIBLE_NODE_TYPE]' ? BIBLE_NODE_TYPE : t === '[COVERAGE_NODE_TYPE]' ? COVERAGE_NODE_TYPE : t === '[PREVIS_NODE_TYPE]' ? 'previsNode' : t); // previs-4-card

    it('reads the registry', () => {
        expect(types).toContain('segmentNode');
        expect(types).toContain('upscaleNode');
        expect(types).toContain(BIBLE_NODE_TYPE);
        expect(types.every(t => !t.startsWith('['))).toBe(true);
        expect(types.length).toBeGreaterThan(15);
    });

    it('Arrange places every type (or it is a declared stay)', () => {
        for (const t of types) {
            if (ARRANGE_STAYS.has(t)) continue;
            const cards: WallCard[] = [
                { id: 'segment-a', type: 'segmentNode' },
                { id: 'in', type: t }, { id: 'out', type: t }, { id: 'loose', type: t },
            ];
            const edges = [{ source: 'in', target: 'segment-a' }, { source: 'segment-a', target: 'out' }];
            const r = planWall(cards, edges, ['segment-a'], O);
            for (const c of cards) expect(r.pos.has(c.id), `${t} (${c.id}) was skipped`).toBe(true);
        }
    });

    it('the canvas hands every card but the stays and grouped cards to the wall', () => {
        const graph = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
        const auto = graph.slice(graph.indexOf('const handleAutoLayout'), graph.indexOf('const arrangeCanvas = useCallback'));
        expect(auto).toMatch(/const movers = prev\.filter\(n => !inGroup\.has\(n\.id\) && !ARRANGE_STAYS\.has\(n\.type \?\? ''\)\)/);
        expect(auto).toMatch(/planWall\(\s*movers\.map\(/);
    });
});
