/** LOCK — TAKE MAKER HONEST (owner 2026-12-11: old-take recovery put WRONG makers on takes — "worse than blank").
 *  1. A take's maker comes ONLY from a record of THAT take (its media key + its take slot, else the Bin item's recipe
 *     for that key) — never the card, the shot, a neighbour or the size. Two takes made by different cards on one
 *     shot (cards since switched engine) each keep their own maker; a take with no record → "maker not recorded".
 *  2. A key another take of the clip also points at (the old pinAssetPath swap) → no record.
 *  3. Tool-only record ("Upscale") → "Upscale · model not recorded". Header = the MODEL's official name.
 *  4. A Model the first filler guessed (no proof row, before the gate) is a suspect → re-checked.
 *  5. ROOT CAUSE: pinAssetPath never re-pins a path that already has its own key. */
import { describe, it, expect } from 'vitest';
import { recoverTakeMaker, takeHeaderName, takeMakerSuspect, takeNeedsRecipe, MAKER_NOT_RECORDED, MAKER_FOUND_IN } from '@/components/vpb/ltx/take-label';
import { pinAssetPath, rememberAssetMediaKey, rememberPathKey, liveMediaKeyFor } from '@/components/vpb/ltx/ltx-persist';

describe('take-maker-honest-lock', () => {
    // Shot 1A: Take 2 by the Seedance card, Take 3 by the LTX 22B card; both cards since switched to Day to Night.
    const versions = [
        { mediaKey: 'k1', madeBy: 'original', takeIndex: 0 },
        { mediaKey: 'k-seed', madeBy: 'fal-seedance-2.5', takeIndex: 1 },
        { mediaKey: 'k-22b', madeBy: 'LTX-2.3 22B', takeIndex: 2 },
        { mediaKey: 'k-dtn', madeBy: 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night', takeIndex: 3 },
    ];
    const keys = ['k1', 'k-seed', 'k-22b', 'k-dtn'];

    it('two takes by different cards each keep their OWN maker; no record → "maker not recorded"', () => {
        expect(recoverTakeMaker('k-22b', 2, keys, versions, [])).toEqual({ model: 'LTX-2.3 22B', from: 'shot version record' });
        expect(recoverTakeMaker('k-dtn', 3, keys, versions, [])?.model).toBe('LTX 2.3 Quality Day to Night');
        expect(recoverTakeMaker('k-none', 4, [...keys, 'k-none'], versions, [])).toBeUndefined();
        expect(takeHeaderName(4, { settings: {} })).toBe(MAKER_NOT_RECORDED);
        expect(takeHeaderName(2, { settings: { Model: 'LTX-2.3 22B', 'Made with': 'Reimagine' } })).toBe('LTX-2.3 22B');
    });

    it('a version record for the same key in ANOTHER take slot, or a key two takes share, is no record', () => {
        expect(recoverTakeMaker('k-dtn', 4, [...keys, 'k-dtn'], versions, [])).toBeUndefined();   // swapped key
        expect(recoverTakeMaker('k-dtn', 5, ['k1', 'x', 'y', 'z', 'w', 'k-dtn'], versions, [])).toBeUndefined(); // wrong slot
        const bin = [{ id: 'b', mediaKey: 'k-dtn', createdAt: 0, lineage: { recipe: { tool: 't', engine: 'x', timestamp: 0, params: { modelName: 'LTX 2.3 Quality Day to Night' } } } }];
        expect(recoverTakeMaker('k-dtn', 4, [...keys, 'k-dtn'], [], bin as never)).toBeUndefined();
    });

    it('a tool-only record names the tool, never a guessed model', () => {
        const r = recoverTakeMaker('k-up', 1, ['k0', 'k-up'], [{ mediaKey: 'k-up', madeBy: 'Upscale', takeIndex: 1 }], []);
        expect(r).toEqual({ tool: 'Upscale', from: 'shot version record' });
        expect(takeHeaderName(1, { settings: { 'Made with': 'Upscale' } })).toBe('Upscale · model not recorded');
    });

    it('a Model the first filler guessed is re-checked; a proven or stamped one is not', () => {
        const old = Date.parse('2026-12-10T12:00:00Z');
        expect(takeMakerSuspect({ createdAt: old, width: 1, height: 1, settings: { Model: 'LTX 2.3 Quality Day to Night' } })).toBe(true);
        expect(takeNeedsRecipe({ createdAt: old, width: 1, height: 1, settings: { Model: 'Wan2.2-Animate (replace)' } })).toBe(true);
        expect(takeNeedsRecipe({ createdAt: old, width: 1, height: 1, settings: { Model: 'x', [MAKER_FOUND_IN]: 'shot version record' } })).toBe(false);
        expect(takeMakerSuspect({ createdAt: old, settings: { Model: 'Seedance 2.5', Length: '5.0 s' } })).toBe(false);
        expect(takeMakerSuspect({ createdAt: Date.parse('2026-12-12T00:00:00Z'), settings: { Model: 'Seedance 2.5' } })).toBe(false);
    });

    it('ROOT CAUSE: adding a take never re-pins the previous take to the asset\'s load-time key', () => {
        rememberAssetMediaKey('asset-hm', 'k-loaded');   // the key the asset had when the project opened
        rememberPathKey('blob:take18', 'k-take18');      // take 18 lands; the asset's path moves to it
        pinAssetPath('asset-hm', 'blob:take18');         // take 19 lands → pins "what the asset shows now"
        expect(liveMediaKeyFor('blob:take18', undefined, '')).toBe('k-take18');
        pinAssetPath('asset-hm', 'blob:dropped');        // a vault drop with no key of its own still gets pinned
        expect(liveMediaKeyFor('blob:dropped', undefined, '')).toBe('k-loaded');
    });
});
