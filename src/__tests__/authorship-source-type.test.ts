/* Phase 4 step 5: what made an exported file (app/source-type.ts). Never guesses; identity by id. */
import { describe, expect, it } from 'vitest';
import type { BinAsset } from '@/lib/schema';
import { digitalSourceForAsset, digitalSourceForFilm } from '@/lib/authorship/app/source-type';

const A = (id: string, type: BinAsset['type'], src?: string, recipe = false): BinAsset => ({
    id, type, mediaKey: `image:${id}`, usedOnTimeline: false, createdAt: 0,
    ...(src || recipe ? { lineage: { ...(src ? { sourceAssetId: src } : {}), ...(recipe ? { recipe: { tool: 't', params: {}, engine: 'x', timestamp: 0 } } : {}) } } : {}),
});
const bin = (...xs: BinAsset[]) => (id: string) => xs.find(x => x.id === id);

describe('digitalSourceForAsset', () => {
    it('made by AI in the app → AI; an edit of it stays AI', () => {
        const shot = A('s', 'shot'), up = A('u', 'upscale', 's'), crop = A('c', 'reframe', 'u');
        const f = bin(shot, up, crop);
        expect(digitalSourceForAsset(shot, f)).toBe('trainedAlgorithmicMedia');
        expect(digitalSourceForAsset(crop, f)).toBe('trainedAlgorithmicMedia');
        expect(digitalSourceForAsset(A('g', 'bible', undefined, true), f)).toBe('trainedAlgorithmicMedia');
    });
    it('an import is never called camera or AI; an AI change of it is a composite; a crop of it stays unknown', () => {
        const imp = A('i', 'import'), exp = A('e', 'expand', 'i'), crop = A('c', 'reframe', 'i');
        const f = bin(imp, exp, crop);
        expect(digitalSourceForAsset(imp, f)).toBeUndefined();
        expect(digitalSourceForAsset(exp, f)).toBe('compositeWithTrainedAlgorithmicMedia');
        expect(digitalSourceForAsset(crop, f)).toBeUndefined();
        expect(digitalSourceForAsset(A('c2', 'reframe', 'e'), bin(imp, exp))).toBe('compositeWithTrainedAlgorithmicMedia');
    });
    it('missing link, a loop, a Bible picture without recipe, sound → unknown (never a guess)', () => {
        expect(digitalSourceForAsset(A('x', 'upscale', 'gone'), bin())).toBeUndefined();
        const a = A('a', 'edit', 'b'), b = A('b', 'edit', 'a');
        expect(digitalSourceForAsset(a, bin(a, b))).toBeUndefined();
        expect(digitalSourceForAsset(A('bb', 'bible'), bin())).toBeUndefined();
        expect(digitalSourceForAsset(A('au', 'audio', undefined, true), bin())).toBeUndefined();
    });
});

describe('digitalSourceForFilm', () => {
    it('any AI clip → composite with AI; all imports or unknown clips → unknown', () => {
        const imp = A('i', 'import'), shot = A('s', 'shot');
        const f = bin(imp, shot);
        expect(digitalSourceForFilm([imp, shot], f)).toBe('compositeWithTrainedAlgorithmicMedia');
        expect(digitalSourceForFilm([imp, undefined], f)).toBeUndefined();
        expect(digitalSourceForFilm([], f)).toBeUndefined();
    });
});
