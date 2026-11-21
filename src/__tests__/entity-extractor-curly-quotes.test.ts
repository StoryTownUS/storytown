import { describe, it, expect } from 'vitest';
import { extractEntities } from '@/lib/entity-extractor';
import type { ScreenplayLine } from '@/lib/screenplay-model';

// Owner OK 2026-11-01: a script pasted with curly quotes (“BOB”, BOB’S — Word / Final Draft) must find the
// same characters as the same script typed with straight quotes. Before, curly-quoted intros were missed.
const script = (q: { open: string; close: string; apos: string }): ScreenplayLine[] => [
    { id: 'h', type: 'scene-heading' as ScreenplayLine['type'], text: 'INT. DINER - DAY' },
    { id: 'a1', type: 'action' as ScreenplayLine['type'], text: `${q.open}MARGO${q.close} walks in, shaking off the rain.` },
    { id: 'a2', type: 'action' as ScreenplayLine['type'], text: `She takes WALT${q.apos}S stool at the counter.` },
    { id: 'a3', type: 'action' as ScreenplayLine['type'], text: 'Margo orders coffee. Walt glares at her.' },
];

const names = (lines: ScreenplayLine[]) =>
    extractEntities(lines).characters.map(c => c.name.toUpperCase()).sort();

describe('character intros with curly quotes', () => {
    it('curly and straight quotes find the same characters', () => {
        const straight = names(script({ open: '"', close: '"', apos: "'" }));
        const curly = names(script({ open: '“', close: '”', apos: '’' }));
        expect(curly).toEqual(straight);
    });

    it('finds the curly-quoted and possessive names', () => {
        const curly = names(script({ open: '“', close: '”', apos: '’' }));
        expect(curly).toContain('MARGO');
        expect(curly).toContain('WALT');
        expect(curly.some(n => n.includes('’') || n.endsWith("'S"))).toBe(false);
    });
});
