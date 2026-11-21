// Shot names (2026-10-18): unique; storyboard code when a storyboard picture feeds the shot, else A, B, C in film order.
import { describe, it, expect } from 'vitest';
import { nameShots, type Segment } from '@/lib/segments';

const s = (id: string, start: number, extra: Partial<Segment> = {}) =>
    ({ id, start, timelineId: 'tl', job: 'text-to-video', createdAt: 0, ...extra }) as Segment;

describe('nameShots', () => {
    it('letters in timeline order, drafts last, never by store position', () => {
        const n = nameShots([s('c', 20), s('a', 0), s('d', 0, { timelineId: '' }), s('b', 5)], () => undefined);
        expect([n.get('a'), n.get('b'), n.get('c'), n.get('d')]).toEqual(['A', 'B', 'C', 'D']);
    });
    it('three "Shot D" drafts get three different names (his screenshot)', () => {
        const n = nameShots([s('x', 0, { timelineId: '', createdAt: 1 }), s('y', 0, { timelineId: '', createdAt: 2 }), s('z', 0, { timelineId: '', createdAt: 3 })], () => undefined);
        expect(new Set(n.values()).size).toBe(3);
    });
    it('storyboard code wins; the same board twice → 2C, 2C-2; letters skip nothing', () => {
        const code: Record<string, string> = { a: '1A', b: '2C', c: '2C' };
        const n = nameShots([s('a', 0), s('b', 5), s('c', 10), s('d', 15)], (id) => code[id]);
        expect([n.get('a'), n.get('b'), n.get('c'), n.get('d')]).toEqual(['1A', '2C', '2C-2', 'A']);
    });
    it('sound shots have their own run (SA, SB) and never take a storyboard code', () => {
        const n = nameShots([s('v', 0), s('m', 0, { job: 'text-to-music' }), s('vo', 4, { job: 'text-to-speech' })], () => '1A');
        expect([n.get('v'), n.get('m'), n.get('vo')]).toEqual(['1A', 'SA', 'SB']);
    });
});
