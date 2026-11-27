import { describe, it, expect } from 'vitest';
import { pieceKindOf, pieceGroups, isRoundTable } from '@/lib/coverage/piece-kind';

describe('piece kind from its name (drawing only)', () => {
    it('reads the last word; unknown → other', () => {
        expect(pieceKindOf('corner booth')).toBe('booth');
        expect(pieceKindOf('long counter')).toBe('counter');
        expect(pieceKindOf('stool')).toBe('stool');
        expect(pieceKindOf('kitchen')).toBe('zone');
        expect(pieceKindOf('Table')).toBe('table');
        expect(pieceKindOf('bench')).toBe('seat');
        expect(pieceKindOf('jukebox')).toBe('other');
        expect(pieceKindOf('')).toBe('other');
    });
    it('round table by word or square footprint', () => {
        expect(isRoundTable({ name: 'round table' })).toBe(true);
        expect(isRoundTable({ name: 'table', w: 0.9, d: 0.9 })).toBe(true);
        expect(isRoundTable({ name: 'table', w: 2, d: 0.9 })).toBe(false);
    });
    it('groups: counts, stools join the one counter', () => {
        const pcs = [
            ...Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, name: 'booth' })),
            { id: 'c', name: 'counter' },
            ...Array.from({ length: 17 }, (_, i) => ({ id: `s${i}`, name: 'stool' })),
            { id: 'k', name: 'kitchen' }, { id: 'j', name: 'jukebox' },
        ];
        const g = pieceGroups(pcs);
        expect(g.map((x) => x.words)).toEqual(['10 booths', 'counter · 17 stools', 'kitchen', 'jukebox']);
        expect(g[1].ids).toHaveLength(18);
        // two counters → stools keep their own label
        expect(pieceGroups([{ id: 'a', name: 'counter' }, { id: 'b', name: 'counter' }, { id: 's', name: 'stool' }]).map((x) => x.words))
            .toEqual(['2 counters', 'stool']);
    });
});
