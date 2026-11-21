// 2026-10-18 — Arrange cascades by the wires: what feeds a shot sits LEFT of it, deeper feeders further left,
// inputs keep their port order (first above last), and nothing overlaps.
import { describe, it, expect } from 'vitest';
import { cascadeLayout, groupSegmentsByPicture, type CNode } from '@/lib/canvas-cascade';

const o = { mode: 'row' as const, minShotW: 480, minShotH: 380, colGap: 70, rowGap: 28, blockGapX: 120, blockGapY: 140 };
const n = (id: string, w = 320, h = 200, type = 'x'): CNode => ({ id, w, h, type });
const overlaps = (pos: Map<string, { x: number; y: number }>, nodes: CNode[]) => {
    const r = nodes.filter(x => pos.has(x.id)).map(x => ({ ...pos.get(x.id)!, w: x.w, h: x.h }));
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        const A = r[i], B = r[j];
        if (A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h) return true;
    }
    return false;
};

describe('cascadeLayout', () => {
    it('picture → first and picture → last sit LEFT of the shot, first above last; a prompt into a picture sits further left', () => {
        const shot = n('shot', 480, 380, 'segmentNode');
        const nodes = [shot, n('picA'), n('picB'), n('prompt'), n('sticky', 200, 100, 'stickyNote')];
        const edges = [
            { source: 'picB', target: 'shot', targetHandle: 'last' },
            { source: 'picA', target: 'shot', targetHandle: 'first' },
            { source: 'prompt', target: 'picA', targetHandle: 'prompt' },
            { source: 'sticky', target: 'shot' },
        ];
        const { pos, claimed } = cascadeLayout([shot], nodes, edges, o);
        const S = pos.get('shot')!, A = pos.get('picA')!, B = pos.get('picB')!, P = pos.get('prompt')!;
        expect(A.x + 320).toBeLessThanOrEqual(S.x);          // feeder left of the shot
        expect(B.x + 320).toBeLessThanOrEqual(S.x);
        expect(A.y).toBeLessThan(B.y);                        // first above last
        expect(P.x + 320).toBeLessThanOrEqual(A.x);           // the prompt feeding the picture: one column further left
        expect(claimed.has('sticky')).toBe(false);            // notes are never pulled into a cascade
        expect(overlaps(pos, nodes)).toBe(false);
    });

    it('two shots in a row: blocks never overlap, shots stay in timeline order', () => {
        const s1 = n('s1', 480, 380), s2 = n('s2', 480, 380);
        const nodes = [s1, s2, n('a'), n('b'), n('c')];
        const edges = [{ source: 'a', target: 's1', targetHandle: 'first' }, { source: 'b', target: 's2', targetHandle: 'first' }, { source: 'c', target: 's2', targetHandle: 'last' }];
        const { pos } = cascadeLayout([s1, s2], nodes, edges, o);
        expect(pos.get('s1')!.x).toBeLessThan(pos.get('s2')!.x);
        expect(pos.get('b')!.x).toBeGreaterThan(pos.get('s1')!.x + 480);   // s2's feeders sit after s1, not under it
        expect(overlaps(pos, nodes)).toBe(false);
    });

    it('a card feeding two shots is placed once (with the first shot)', () => {
        const s1 = n('s1', 480, 380), s2 = n('s2', 480, 380);
        const nodes = [s1, s2, n('shared')];
        const edges = [{ source: 'shared', target: 's1' }, { source: 'shared', target: 's2' }];
        // Arrange is ONE layout — Row (t_b894cf47); the card is still placed exactly once.
        const { pos } = cascadeLayout([s1, s2], nodes, edges, o);
        expect(pos.get('shared')!.x + 320).toBeLessThanOrEqual(pos.get('s1')!.x);
    });
});

describe('groupSegmentsByPicture', () => {
    it('1 source + 3 videos → 3 stacked under it', () => {
        const segments = [
            { id: 'segment-1', type: 'segmentNode' },
            { id: 'segment-2', type: 'segmentNode' },
            { id: 'segment-3', type: 'segmentNode' },
        ];
        const picEdges = [
            { source: 'shot-0', target: 'segment-1' },
            { source: 'shot-0', target: 'segment-2' },
            { source: 'shot-0', target: 'segment-3' },
        ];
        const shotIds = new Set(['shot-0']);
        const g = groupSegmentsByPicture(segments, picEdges, shotIds);
        expect(g.wired.get('segment-1')).toBe('shot-0');
        expect(g.wired.get('segment-2')).toBe('shot-0');
        expect(g.wired.get('segment-3')).toBe('shot-0');
        expect(g.unwiredIds.size).toBe(0);
    });

    it('unwired segment → film row (not in wired map)', () => {
        const segments = [
            { id: 'segment-A', type: 'segmentNode' },
            { id: 'segment-B', type: 'segmentNode' },
        ];
        const picEdges = [
            { source: 'shot-1', target: 'segment-A' },
        ];
        const shotIds = new Set(['shot-1']);
        const g = groupSegmentsByPicture(segments, picEdges, shotIds);
        expect(g.wired.get('segment-A')).toBe('shot-1');
        expect(g.wired.has('segment-B')).toBe(false);
        expect(g.unwiredIds.has('segment-B')).toBe(true);
    });

    it('no segments → empty maps', () => {
        const g = groupSegmentsByPicture([], [], new Set(['shot-0']));
        expect(g.wired.size).toBe(0);
        expect(g.unwiredIds.size).toBe(0);
    });

    it('segment with source that is not a shot card → unwired', () => {
        const segments = [{ id: 'segment-X', type: 'segmentNode' }];
        const picEdges = [{ source: 'something-else', target: 'segment-X' }];
        const shotIds = new Set(['shot-0']);
        const g = groupSegmentsByPicture(segments, picEdges, shotIds);
        expect(g.wired.size).toBe(0);
        expect(g.unwiredIds.has('segment-X')).toBe(true);
    });

    it('non-segmentNode types are ignored', () => {
        const segments = [
            { id: 'segment-a', type: 'segmentNode' },
            { id: 'output-1', type: 'output' },
        ];
        const picEdges = [
            { source: 'shot-0', target: 'segment-a' },
            { source: 'shot-0', target: 'output-1' },
        ];
        const shotIds = new Set(['shot-0']);
        const g = groupSegmentsByPicture(segments, picEdges, shotIds);
        expect(g.wired.get('segment-a')).toBe('shot-0');
        expect(g.wired.has('output-1')).toBe(false);
        expect(g.unwiredIds.has('output-1')).toBe(false);
    });
});
