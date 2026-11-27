/* v1.13 — the look timeline: where each look is worn, shared by the desk and the strip.
   Run: npx vitest run src/__tests__/look-timeline.test.ts */

import { describe, it, expect } from 'vitest';
import {
    emptyBoard, addLook, toggleScene, wear, splitScene, wearTimeline, lookAt, keysOfScene, normalizeBoard, hasWear,
    slotKey, removeLook,
} from '@/lib/department-board';

const two = () => {
    const b = addLook(emptyBoard());
    return { b, l1: b.columns[0].id, l2: b.columns[1].id };
};

describe('look timeline', () => {
    it('one look per scene: wearing Look 2 in a scene takes it from Look 1', () => {
        let { b, l1, l2 } = two();
        b = wear(b, l1, ['sc1', 'sc2', 'sc3']);
        b = toggleScene(b, l2, 'sc3');
        expect(lookAt(b, 'sc3')?.id).toBe(l2);
        expect(b.columns[0].sceneIds).toEqual(['sc1', 'sc2']);
        b = toggleScene(b, l2, 'sc3');
        expect(lookAt(b, 'sc3')).toBeUndefined();
        expect(hasWear(b)).toBe(true);
    });
    it('a whole story day in one go', () => {
        let { b, l1, l2 } = two();
        b = wear(b, l1, ['sc1', 'sc2', 'sc3', 'sc4']);
        b = wear(b, l2, ['sc3', 'sc4']); // "Day 4"
        expect(wearTimeline(b, ['sc1', 'sc2', 'sc3', 'sc4', 'sc5']).map((c) => c.lookId)).toEqual([l1, l1, l2, l2, undefined]);
    });
    it('montage: split a scene into shots, each wearing its own look; join keeps shot a', () => {
        let { b, l1, l2 } = two();
        b = wear(b, l1, ['sc1', 'sc4']);
        b = splitScene(b, 'sc4', 3);
        expect(keysOfScene(b, 'sc4')).toEqual([slotKey('sc4', 0), slotKey('sc4', 1), slotKey('sc4', 2)]);
        // the scene's look is copied onto every shot
        expect(wearTimeline(b, ['sc4'])[0].slots?.map((s) => s.lookId)).toEqual([l1, l1, l1]);
        b = wear(b, l2, [slotKey('sc4', 1)]);
        expect(wearTimeline(b, ['sc4'])[0].slots?.map((s) => s.lookId)).toEqual([l1, l2, l1]);
        // fewer shots drops the extra ones
        b = splitScene(b, 'sc4', 2);
        expect(wearTimeline(b, ['sc4'])[0].slots?.map((s) => s.lookId)).toEqual([l1, l2]);
        // join back: shot a's look wins, no stray slot keys left behind
        b = splitScene(b, 'sc4', 1);
        expect(wearTimeline(b, ['sc4'])[0]).toEqual({ sceneId: 'sc4', lookId: l1 });
        expect(b.columns.flatMap((c) => c.sceneIds).some((k) => k.includes('#'))).toBe(false);
    });
    it('deleting a look frees its scenes', () => {
        let { b, l1, l2 } = two();
        b = wear(wear(b, l1, ['sc1']), l2, ['sc2']);
        b = removeLook(b, l2);
        expect(wearTimeline(b, ['sc1', 'sc2']).map((c) => c.lookId)).toEqual([l1, undefined]);
    });
    it('an older board with a scene on two looks is repaired (the first look keeps it)', () => {
        const { b, l1, l2 } = two();
        const broken = { ...b, columns: b.columns.map((c) => (c.kind === 'look' ? { ...c, sceneIds: ['sc1', 'sc2'] } : c)) };
        const n = normalizeBoard(broken);
        expect(lookAt(n, 'sc1')?.id).toBe(l1);
        expect(n.columns.find((c) => c.id === l2)?.sceneIds).toEqual([]);
        expect(n.splits).toEqual({});
    });
});
