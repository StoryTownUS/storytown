import { describe, it, expect } from 'vitest';
import { activeTakeIndexOf } from '@/lib/bin-grouping';
import type { BinAsset } from '@/lib/schema';

const take = (id: string, createdAt: number, activeTakeId?: string): BinAsset => ({
    id, mediaKey: `k:${id}`, type: 'shot', usedOnTimeline: false, createdAt, activeTakeId,
});

describe('#34 activeTakeIndexOf', () => {
    it('falls back to the newest take when nothing is chosen', () => {
        const takes = [take('c', 3), take('b', 2), take('a', 1)];
        expect(activeTakeIndexOf(takes[0], takes)).toBe(0);
    });

    it('finds the chosen take', () => {
        const takes = [take('c', 3), take('b', 2), take('a', 1)];
        expect(activeTakeIndexOf(take('c', 3, 'a'), takes)).toBe(2);
    });

    it('holds the chosen take when a newer one lands — the reason we store an id, not an index', () => {
        const chosen = take('c', 3, 'a');
        const before = [take('c', 3), take('b', 2), take('a', 1)];
        expect(activeTakeIndexOf(chosen, before)).toBe(2);
        // A new take arrives and the list re-sorts newest-first; a saved index of 2 would
        // now point at 'b'. The id still points at 'a'.
        const after = [take('d', 4), take('c', 3), take('b', 2), take('a', 1)];
        expect(after[activeTakeIndexOf(chosen, after)].id).toBe('a');
    });

    it('falls back to newest when the chosen take was deleted', () => {
        const takes = [take('c', 3), take('b', 2)];
        expect(activeTakeIndexOf(take('c', 3, 'gone'), takes)).toBe(0);
    });
});
