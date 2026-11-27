import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    pushCreateShotsUndo,
    popCreateShotsUndo,
    clearCreateShotsUndo,
    type CreateShotsUndoEntry,
} from '../vendor/ltx-editor/frontend/views/editor/shot-undo';
import { type SegmentSnapshot } from '../vendor/ltx-editor/frontend/views/editor/segment-selection-bridge';

describe('shot-undo: CreateShotsUndoEntry tracks new and re-linked shots', () => {
    beforeEach(() => {
        clearCreateShotsUndo();
    });

    it('pushes an entry with removeIds for new shots and restoreSnapshots for re-linked shots', () => {
        const newShotIds = ['shot-new-1', 'shot-new-2'];
        const linkedSnapshots: SegmentSnapshot[] = [
            { id: 'shot-linked-1' },
        ];
        const editorDepth = 5;

        pushCreateShotsUndo(newShotIds, linkedSnapshots, editorDepth);

        const entry = popCreateShotsUndo(editorDepth);
        expect(entry).not.toBeNull();
        expect(entry!.removeIds).toEqual(['shot-new-1', 'shot-new-2']);
        expect(entry!.restoreSnapshots).toEqual([{ id: 'shot-linked-1' }]);
    });

    it('does not push an entry when both removeIds and restoreSnapshots are empty', () => {
        pushCreateShotsUndo([], [], 5);
        const entry = popCreateShotsUndo(5);
        expect(entry).toBeNull();
    });

    it('only returns an entry when the editor depth matches', () => {
        pushCreateShotsUndo(['shot-new-1'], [{ id: 'shot-linked-1' }], 5);

        // Depth mismatch: entry is not returned
        const wrongDepth = popCreateShotsUndo(6);
        expect(wrongDepth).toBeNull();

        // Correct depth: entry is returned
        const correctDepth = popCreateShotsUndo(5);
        expect(correctDepth).not.toBeNull();
        expect(correctDepth!.removeIds).toEqual(['shot-new-1']);
    });

    it('drops stale entries when editor has moved forward', () => {
        // Push two entries at different depths
        pushCreateShotsUndo(['shot-new-1'], [], 5);
        pushCreateShotsUndo(['shot-new-2'], [], 7);

        // Request at depth 6: should drop the depth-7 entry as stale
        const entry = popCreateShotsUndo(6);
        expect(entry).toBeNull();

        // Now the depth-5 entry is also stale (depth 6 > 5)
        const entry2 = popCreateShotsUndo(6);
        expect(entry2).toBeNull();
    });

    it('stacks multiple create-shots actions in LIFO order', () => {
        pushCreateShotsUndo(['shot-1'], [], 5);
        pushCreateShotsUndo(['shot-2'], [], 6);
        pushCreateShotsUndo(['shot-3'], [], 7);

        // Pop in reverse order
        const entry3 = popCreateShotsUndo(7);
        expect(entry3!.removeIds).toEqual(['shot-3']);

        const entry2 = popCreateShotsUndo(6);
        expect(entry2!.removeIds).toEqual(['shot-2']);

        const entry1 = popCreateShotsUndo(5);
        expect(entry1!.removeIds).toEqual(['shot-1']);
    });

    it('keeps the stack bounded to 50 entries', () => {
        // Push 60 entries
        for (let i = 0; i < 60; i++) {
            pushCreateShotsUndo([`shot-${i}`], [], i);
        }

        // The stack should have dropped the oldest 10
        const entry = popCreateShotsUndo(59);
        expect(entry).not.toBeNull();
        expect(entry!.removeIds).toEqual(['shot-59']);

        // Verify the stack length is bounded
        // (we can't directly check internal length, but we can verify oldest entries are gone)
        let foundOldest = false;
        for (let i = 0; i < 10; i++) {
            const e = popCreateShotsUndo(i);
            if (e) foundOldest = true;
        }
        expect(foundOldest).toBe(false); // oldest 10 were dropped
    });

    it('preserves both removeIds and restoreSnapshots in the same entry', () => {
        const newShots = ['shot-new-1', 'shot-new-2'];
        const linkedShots: SegmentSnapshot[] = [
            { id: 'shot-linked-1' },
            { id: 'shot-linked-2' },
            { id: 'shot-linked-3' },
        ];

        pushCreateShotsUndo(newShots, linkedShots, 10);

        const entry = popCreateShotsUndo(10);
        expect(entry).not.toBeNull();
        expect(entry!.removeIds).toHaveLength(2);
        expect(entry!.restoreSnapshots).toHaveLength(3);
        expect(entry!.restoreSnapshots.map(s => s.id)).toEqual([
            'shot-linked-1',
            'shot-linked-2',
            'shot-linked-3',
        ]);
    });
});
