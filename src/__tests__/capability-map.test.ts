import { describe, it, expect } from 'vitest';
import { fitLength, jobsFor, rankModels, type ModelCapability, type KeyName } from '../lib/capability-map';

// Real numbers: LTX docs (docs.ltx.io/models/ltx-2-5, audio-to-video reference), checked 2026-10-16.
const LTX_FAST: ModelCapability = {
    manifestId: 'ltx-direct', provider: 'LTX', modelId: 'ltx-2-5-fast', name: 'LTX 2.5 Fast', keyNeeded: 'ltx',
    sources: ['https://docs.ltx.io/models/ltx-2-5'], verified: '2026-10-16',
    jobs: [
        { job: 'text-to-video', inputs: ['text'], output: 'video+audio', durationsSec: [6, 8, 10, 12, 14, 16, 18, 20], pricePerSec: 0.13 },
        { job: 'audio-to-video', inputs: ['audio', 'image?', 'text?'], output: 'video+audio', lengthFollowsInput: true, maxSec: 20, pricePerSec: 0.13 },
    ],
};
const PRO_10S: ModelCapability = {
    manifestId: 'x', provider: 'X', modelId: 'x-pro', name: 'X Pro', keyNeeded: 'fal', sources: [], verified: '2026-10-16',
    jobs: [{ job: 'text-to-video', inputs: ['text'], output: 'video', durationsSec: [5, 10], pricePerSec: 0.05 }],
};
const keys = (...k: KeyName[]) => new Set<KeyName>(k);

describe('capability map: length', () => {
    it('a 12 s piece of music fits one LTX sound-to-video clip (length follows the audio)', () => {
        expect(fitLength(LTX_FAST.jobs[1], 12)).toEqual({ kind: 'fits', requestSec: 12 });
    });
    it('30 s of music is split into shots the model can make, never silently cut', () => {
        expect(fitLength(LTX_FAST.jobs[1], 30)).toEqual({ kind: 'split', parts: [15, 15] });
    });
    it('a 7 s segment on a 6/8/10 model asks for 8 s and says how much to trim', () => {
        expect(fitLength({ ...LTX_FAST.jobs[0], durationsSec: [6, 8, 10] }, 7)).toEqual({ kind: 'rounds', requestSec: 8, trimSec: 1 });
    });
    it('splits add up exactly to the segment', () => {
        const f = fitLength(PRO_10S.jobs[0], 23.4);
        expect(f.kind).toBe('split');
        if (f.kind === 'split') expect(f.parts.reduce((a, b) => a + b, 0)).toBeCloseTo(23.4, 6);
    });
    it('unknown limits are reported as unknown, not guessed', () => {
        expect(fitLength({ job: 'text-to-video', inputs: ['text'], output: 'video' }, 9)).toEqual({ kind: 'unknown' });
    });
});

describe('capability map: jobs and models by key', () => {
    it('jobs the user can do vs locked jobs with the key that unlocks them', () => {
        const r = jobsFor([LTX_FAST, PRO_10S], keys('fal'));
        expect(r.available).toEqual(['text-to-video']);
        expect(r.locked).toEqual([{ job: 'audio-to-video', needs: ['ltx'] }]);
    });
    it('ranks unlocked first, then the ones that fit in one clip, then cheaper', () => {
        const r = rankModels([PRO_10S, LTX_FAST], 'text-to-video', keys('fal', 'ltx'), 12);
        expect(r.map(x => x.model.modelId)).toEqual(['ltx-2-5-fast', 'x-pro']); // x-pro needs a split at 12 s
        const r2 = rankModels([PRO_10S, LTX_FAST], 'text-to-video', keys('fal'), 6);
        expect(r2[0].model.modelId).toBe('x-pro');
        expect(r2[1].unlocked).toBe(false);
    });
});
