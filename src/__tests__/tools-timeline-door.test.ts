/* TOOLS-D1: the timeline Tools (Matte/Merge) door's PURE plan — `planToolCardForClip`.
 * Render-free: no @testing-library, no new dependencies. */
import { describe, it, expect } from 'vitest';
import { planToolCardForClip, type ToolDoorNode, type ToolDoorSegment } from '@/components/vpb/ltx/tool-card-door';
import { MATTE_HANDLES, MERGE_HANDLES, resolveMergeConnection } from '@/components/vpb/muybridge-connect';

function shotNode(id: string, x = 100, y = 200): ToolDoorNode {
    return { id: `segment-${id}`, type: 'segmentNode', position: { x, y }, measured: { width: 480, height: 270 } };
}

describe('planToolCardForClip', () => {
    it('matte: wires the shot clip output into the Matte card\'s one clip input', () => {
        const segments: ToolDoorSegment[] = [{ id: 'seg-1', clipId: 'clip-A' }];
        const nodes: ToolDoorNode[] = [shotNode('seg-1')];
        const plan = planToolCardForClip('matte', 'clip-A', nodes, segments);
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.node.type).toBe('matteNode');
        expect(plan.edge.source).toBe('segment-seg-1');
        expect(plan.edge.target).toBe(plan.node.id);
        expect(plan.edge.targetHandle).toBe(MATTE_HANDLES.clipIn);
        // placed to the right of the shot card
        expect(plan.node.position.x).toBeGreaterThan(nodes[0].position.x);
    });

    it('merge: wires the shot clip output into the Merge card\'s Foreground handle', () => {
        const segments: ToolDoorSegment[] = [{ id: 'seg-1', clipId: 'clip-A' }];
        const nodes: ToolDoorNode[] = [shotNode('seg-1')];
        const plan = planToolCardForClip('merge', 'clip-A', nodes, segments);
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.node.type).toBe('mergeNode');
        expect(plan.edge.targetHandle).toBe(MERGE_HANDLES.fgIn);
    });

    it('finds the shot by clip id even after the segments array is reordered', () => {
        const segments: ToolDoorSegment[] = [
            { id: 'seg-9', clipId: 'clip-Z' },
            { id: 'seg-1', clipId: 'clip-A' },
            { id: 'seg-5', clipId: 'clip-M' },
        ];
        // nodes array order also scrambled relative to segments — identity must be by id, not position
        // card-lands-clear: the other shots sit far off, so the free spot beside seg-1 is its own top row.
        const nodes: ToolDoorNode[] = [shotNode('seg-5', 3000, 10), shotNode('seg-1', 100, 20), shotNode('seg-9', 5000, 30)];
        const plan = planToolCardForClip('matte', 'clip-A', nodes, segments);
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.edge.source).toBe('segment-seg-1');
        expect(plan.node.position.y).toBe(20); // beside the seg-1 shot, not seg-5 or seg-9
    });

    it('a clip with no shot card (e.g. an imported file) refuses with a plain reason', () => {
        const plan = planToolCardForClip('matte', 'clip-does-not-exist', [], []);
        expect(plan.ok).toBe(false);
        if (plan.ok) return;
        expect(typeof plan.error).toBe('string');
        expect(plan.error.length).toBeGreaterThan(0);
    });

    it('a shot that exists in segments but is not open on the canvas also refuses loudly', () => {
        const segments: ToolDoorSegment[] = [{ id: 'seg-1', clipId: 'clip-A' }];
        const plan = planToolCardForClip('merge', 'clip-A', [], segments);
        expect(plan.ok).toBe(false);
        if (plan.ok) return;
        expect(plan.error.length).toBeGreaterThan(0);
    });

    it('the resulting edge passes resolveMergeConnection (the same rule a user drag uses)', () => {
        const segments: ToolDoorSegment[] = [{ id: 'seg-1', clipId: 'clip-A' }];
        const nodes: ToolDoorNode[] = [shotNode('seg-1')];
        const plan = planToolCardForClip('merge', 'clip-A', nodes, segments);
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        const resolved = resolveMergeConnection({
            sourceNodeId: plan.edge.source,
            targetNodeId: plan.edge.target,
            sourceKind: 'shot',
            targetHandle: plan.edge.targetHandle as string,
        });
        expect(resolved.ok).toBe(true);
    });
});
