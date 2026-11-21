import { describe, it, expect } from 'vitest';
import { promptRewriteChoices, promptRewriteDefault } from '@/lib/shot-choices';

// One source for the panel's Prompt rewrite row AND the AD's setShotSettings (owner rule 2026-10-22).
describe('shot choices: Prompt rewrite', () => {
    it('MiniMax H3 kind = Off / Balanced / Quality, default Off', () => {
        expect(promptRewriteChoices('off-balanced-quality').map(c => c.v)).toEqual(['off', 'balanced', 'quality']);
        expect(promptRewriteDefault('off-balanced-quality')).toBe('off');
    });
    it('Wan kind = Off / On, default Off', () => {
        expect(promptRewriteChoices('off-on').map(c => c.v)).toEqual(['off', 'on']);
        expect(promptRewriteDefault('off-on')).toBe('off');
    });
    it('FLUX kind = Low / High (no true off), default Low', () => {
        expect(promptRewriteChoices('low-high').map(c => c.v)).toEqual(['low', 'high']);
        expect(promptRewriteDefault('low-high')).toBe('low');
    });
    it('no rewrite = nothing to offer', () => {
        expect(promptRewriteChoices(false)).toEqual([]);
        expect(promptRewriteDefault(false)).toBeUndefined();
    });
});

import { resolutionLabel, resolutionFromWord } from '@/lib/shot-choices';
describe('sizes in the maker\'s words', () => {
    it('MiniMax H3 Max calls its 720-class tier 768p, both ways', () => {
        expect(resolutionLabel('fal-minimax-h3-max', '720p')).toBe('768p');
        expect(resolutionFromWord('fal-minimax-h3-max', '768P')).toBe('720p');
        expect(resolutionLabel('fal-flux-3-max', '720p')).toBe('720p');
        expect(resolutionLabel(undefined, '4k')).toBe('4K');
        expect(resolutionFromWord(undefined, '2160p')).toBe('4k');
    });
});
