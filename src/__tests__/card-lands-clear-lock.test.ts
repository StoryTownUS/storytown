/* card-lands-clear (owner 2026-12-08, Leo: a Replace Character card covered two other cards): a card added from the
   clip menu lands in FREE canvas space next to the clip's card — its box overlaps no other card's box, and two adds in
   a row don't overlap each other. Both doors use the canvas's ONE free-spot rule (new-picture `freeSpot`). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { planToolCardForClip, TOOL_CARD_W, TOOL_CARD_H, type ToolDoorNode } from '@/components/vpb/ltx/tool-card-door';

type Box = { x: number; y: number; w: number; h: number };
const boxOf = (n: ToolDoorNode): Box => ({ x: n.position.x, y: n.position.y, w: n.measured?.width ?? TOOL_CARD_W, h: n.measured?.height ?? TOOL_CARD_H });
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// A crowded clip: the shot card with big cards right where the old corner test looked (offset > 40 px, so it missed them).
const crowded = (): ToolDoorNode[] => [
    { id: 'segment-s1', type: 'segmentNode', position: { x: 0, y: 0 }, measured: { width: 480, height: 400 } },
    { id: 'big-a', type: 'reframeNode', position: { x: 650, y: 60 }, measured: { width: 520, height: 500 } },
    { id: 'big-b', type: 'matteNode', position: { x: 560, y: 600 }, measured: { width: 480, height: 420 } },
    { id: 'beside', type: 'cardNode', position: { x: 1200, y: -50 }, measured: { width: 460, height: 340 } },
];
const segs = [{ id: 's1', clipId: 'clip-1' }];

describe('a card added from the clip menu lands clear', () => {
    it('next to a crowded clip, the new card overlaps no existing card', () => {
        const nodes = crowded();
        const plan = planToolCardForClip('upscale', 'clip-1', nodes, segs);
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        const mine = boxOf(plan.node as ToolDoorNode);
        for (const n of nodes) expect(overlap(mine, boxOf(n)), `overlaps ${n.id}`).toBe(false);
        expect(mine.x).toBeGreaterThan(480);   // still beside the clip's own card
    });

    it('two adds in a row do not overlap each other (or anything else)', () => {
        const nodes = crowded();
        const first = planToolCardForClip('refine', 'clip-1', nodes, segs);
        if (!first.ok) throw new Error(first.error);
        nodes.push(first.node as ToolDoorNode);
        const second = planToolCardForClip('matte', 'clip-1', nodes, segs);
        if (!second.ok) throw new Error(second.error);
        const b = boxOf(second.node as ToolDoorNode);
        for (const n of nodes) expect(overlap(b, boxOf(n)), `overlaps ${n.id}`).toBe(false);
    });

    it('the Change-it modifier card is placed through freeSpot from the live list', () => {
        const src = readFileSync('src/components/vpb/MuybridgeNodeGraph.tsx', 'utf8');
        expect(src).toMatch(/position: freeSpot\(modifierPos, prev as CardBox\[\]/);
    });
});
