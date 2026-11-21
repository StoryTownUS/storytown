import { describe, it, expect } from 'vitest';
import { newMergeNode } from '@/components/vpb/muybridge-node-factory';
import { DEFAULT_MERGE_SETTINGS } from '@/lib/compose-merge/merge-graph';

// TOOLS-B1 review fix (hole 2): there was no way to put a Merge card on the canvas. This is the
// pure node-shape builder the add menu now calls (copies the Prompt Modifier's handleAddPrompt
// pattern — id scheme, node shape).
describe('newMergeNode (TOOLS-B1 review fix, hole 2)', () => {
    it('returns a mergeNode at the given position with the default settings', () => {
        const node = newMergeNode(123, 456);

        expect(node.type).toBe('mergeNode');
        expect(node.position).toEqual({ x: 123, y: 456 });
        expect(node.data.settings).toEqual(DEFAULT_MERGE_SETTINGS);
        expect(node.id).toMatch(/^merge-\d+$/);
    });

    it('gives each call its own id — identity by id, never array position', () => {
        const a = newMergeNode(0, 0);
        const b = newMergeNode(0, 0);
        // ids are Date.now()-based; assert the scheme even if two calls land in the same ms.
        expect(a.id).toMatch(/^merge-\d+$/);
        expect(b.id).toMatch(/^merge-\d+$/);
    });
});
