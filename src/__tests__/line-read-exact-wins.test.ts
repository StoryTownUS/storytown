/* Line-read guard: an EXACT line beats a line that only CONTAINS the words (live 2026-11-16, QTD Test 4: "For another
   woman." is scene 1 line 11 word for word and also sits inside line 28 → the AD asked "which one?"). */
import { describe, it, expect } from 'vitest';
import { linesMatching, lineMismatch } from '@/lib/line-reads';
import type { Project, Scene, TechLine } from '@/lib/schema';

const line = (id: string, text: string): TechLine => ({ id, kind: 'dialogue', text, speaker: 'auto-amanda', sourceLineIds: [] } as unknown as TechLine);
const scene = { id: 's1', techLines: [
    line('l11', 'For another woman.'),
    line('l28', 'I just told you my husband left me for another woman, and the first thing you ask is who she is?'),
] } as unknown as Scene;
const p = { scenes: [scene], bibleEntities: [{ id: 'auto-amanda', type: 'character', name: 'Amanda' }] } as unknown as Project;

describe('line-read guard: exact words win', () => {
    it('the line that IS the words is the one, not "which one?"', () => {
        expect(linesMatching(p, [scene], { words: 'For another woman.', speaker: 'Amanda' })).toEqual(['l11']);
    });
    it('a 3-word piece found only inside a longer line still finds it', () => {
        expect(linesMatching(p, [scene], { words: 'who she is', speaker: 'Amanda' })).toEqual(['l28']);
    });
    it('the longer line\'s id with the exact words of another line → a plain refusal', () => {
        expect(lineMismatch(p, 'l28', { words: 'For another woman.' })).toMatch(/you asked for/);
        expect(lineMismatch(p, 'l11', { words: 'For another woman.' })).toBeNull();
    });
});
