/* F1 × F3 merge lock (2026-11-17): the executor refuses unknown setting names before a tool runs (F3, KR-9), and
   makeShotPicture's go-ahead-anyway / size must still arrive under the names the brains really sent (F1, H4/H8). */
import { describe, it, expect } from 'vitest';
import { checkArgNames } from '@/lib/assistant-director/ad-executor';
import { shotPictureArgs } from '@/lib/assistant-director/ad-shot-picture';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';

const tool = AD_TOOLS.find((t) => t.key === 'makeShotPicture')!;

describe('makeShotPicture setting names survive the unknown-setting check', () => {
    it.each(['goAhead', 'go_ahead', 'force', 'withoutBiblePictures'])('%s → anyway', (k) => {
        const r = checkArgNames(tool, { shot: '1A', [k]: 'yes' });
        expect('args' in r).toBe(true);
        if ('args' in r) expect(shotPictureArgs(r.args).anyway).toBe(true);
    });
    it('resolution → size', () => {
        const r = checkArgNames(tool, { shot: '1A', resolution: '1K' });
        expect('args' in r && shotPictureArgs(r.args).size).toBe('1K');
    });
    it('a made-up name is still refused', () => {
        expect('refused' in checkArgNames(tool, { shot: '1A', colourGrade: 'warm' })).toBe(true);
    });
});
