// @vitest-environment jsdom
/* LOCK — shapes-menu (owner GO 2026-11-25: "yes add 4:5 and cinema 2.39:1" to the shape menu; "picture size 4K ok, same
   with 2K"). Pins:
   1. the ONE shape list (aspect-options ASPECTS) has 4:5 and 2.39:1; setFrameShape + Safe lines "Also for" read it;
      a saved shape not on it shows as "Custom (x:y)", never blank;
   2. the EXACT shape reaches the picture (lib/shape-fit): a model that makes the shape gets it untouched; one that doesn't
      is asked its nearest shape and the answer is trimmed to the exact shape (±1 px) before it is saved; nothing close
      enough → a loud refusal BEFORE any money;
   3. picture size: default = the model's TOP size; the director's pick comes only from the maker's own size list;
   4. videos are never trimmed — the pay card names the engine's nearest shapes. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-25' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { ASPECTS, SHOT_ASPECTS, aspectLabel, aspectsWith } from '@/lib/aspect-options';
import { FRAME_SHAPES } from '@/lib/assistant-director/ad-bible-tools';
import { SAFE_ALSO_FOR } from '@/components/vpb/SafeLines';
import { fitShape, fitShapeFrom, pickRequestShape, trimBox, MIN_KEEP, shapeRatio } from '@/lib/shape-fit';
import { pixelOffers } from '@/lib/studio-bridge/pixel-sizes';
import { defaultPictureResolution, filmPictureSize, pictureSizeChoices, PICTURE_SIZE_KEY, makeImageCell } from '@/lib/image-tools/picture-cell';
import { topPictureTier } from '@/lib/resolution-floor';
import { useImageEngine } from '@/stores/image-engine-store';
import { nearestAspects } from '@/components/vpb/ltx/video-cell';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const NB2 = { providerId: 'fal-nano-banana', modelId: 'nano-banana-2', modelName: 'Nano Banana 2' };
const NBPRO = { providerId: 'fal-nano-banana', modelId: 'nano-banana-pro', modelName: 'Nano Banana Pro' };

beforeEach(() => {
    useImageEngine.getState().setPromptSetting('fal-nano-banana', { [PICTURE_SIZE_KEY]: undefined });
});

describe('1 · the ONE shape list', () => {
    it('ASPECTS has 4:5 and 2.39:1; setFrameShape and Safe lines read it', () => {
        const vs = ASPECTS.map((a) => a.v);
        expect(vs).toContain('4:5');
        expect(vs).toContain('2.39:1');
        expect(FRAME_SHAPES).toEqual(ASPECTS.map((a) => a.label));
        expect([...SAFE_ALSO_FOR]).toEqual(SHOT_ASPECTS.map((a) => a.v));
        expect(read('components/vpb/SafeLines.tsx')).not.toMatch(/'4:5'/);   // no separate guide-only 4:5 any more
    });
    it('a saved shape not on the list is "Custom (x:y)" in the menu, never blank', () => {
        expect(aspectLabel('2.39:1')).toBe('2.39:1');
        expect(aspectLabel('2.35:1')).toBe('Custom (2.35:1)');
        expect(aspectsWith('2.35:1').at(-1)).toMatchObject({ v: '2.35:1', label: 'Custom (2.35:1)' });
        expect(aspectsWith('16:9')).toBe(ASPECTS);
    });
});

describe('2 · the exact shape reaches the picture', () => {
    it('Nano Banana 2 (fal) has no 2.39:1 → asked 21:9, trimmed top/bottom to 2.39:1 (±1 px)', () => {
        expect(pickRequestShape(NB2, '2.39:1')).toBe('21:9');
        expect(fitShape(NB2, '2.39:1')).toEqual({ request: '21:9', target: '2.39:1', trim: true });
        const b = trimBox(6336, 2688, '2.39:1');
        expect(b.width).toBe(6336);                                  // top/bottom trimmed, never the sides, never padded
        expect(Math.abs(b.height - 6336 / 2.39)).toBeLessThanOrEqual(1);
        expect(b.y).toBe(Math.floor((2688 - b.height) / 2));        // centred
        const f = filmPictureSize(NB2, '2.39:1');
        expect(f.send.aspectRatio).toBe('21:9');
        expect(f.trimTo).toBe('2.39:1');
        expect(f.text).toBe("6336×2651 — Nano Banana 2 can't make 2.39:1; made at 21:9 (6336×2688), trimmed to 2.39:1");
    });
    it('a model that makes 4:5 gets 4:5 untouched', () => {
        expect(fitShape(NB2, '4:5')).toEqual({ request: '4:5', target: '4:5', trim: false });
        const f = filmPictureSize(NB2, '4:5');
        expect(f.send.aspectRatio).toBe('4:5');
        expect(f.trimTo).toBeUndefined();
        expect(f.text).not.toMatch(/trimmed/);
    });
    it('the nearest shape is never one that would need padding: the trim only ever cuts', () => {
        for (const o of pixelOffers()) for (const t of SHOT_ASPECTS.map((a) => a.v)) {
            const f = fitShapeFrom(o.aspects, t);
            if ('error' in f || !f.trim) continue;
            const b = trimBox(4000, Math.round(4000 / shapeRatio(f.request)), t);
            expect(b.width).toBeLessThanOrEqual(4000);
            expect(Math.abs(b.width / b.height - shapeRatio(t))).toBeLessThan(0.01);
        }
    });
    it('no shape close enough → a loud refusal BEFORE any money', async () => {
        const f = fitShapeFrom(['4:3', '1:1'], '2.39:1', 'Some model');
        expect('error' in f && f.error).toMatch(/Some model can't make 2\.39:1.*Nothing was spent/);
        expect(MIN_KEEP).toBeCloseTo(2 / 3);
        expect(filmPictureSize(NBPRO, '4:1').error).toMatch(/Nothing was spent/);
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        const { makePicture } = await import('@/lib/image-make');
        await expect(makePicture({ prompt: 'x', aspectRatio: '4:1', engine: { ...NBPRO, route: 'via fal' } as never })).rejects.toThrow(/Nothing was spent/);
        expect(fetchSpy).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
        expect('error' in makeImageCell('fal-nano-banana|nano-banana-pro', '4:1').cell).toBe(true);
    });
    it('every picture door fits the shape and trims BEFORE saving', () => {
        const sb = read('hooks/use-vpb-generation.ts');
        expect(sb).toMatch(/if \(fitSize\.error\) throw new Error\(fitSize\.error\);[\s\S]*fetch\('\/api\/studio-bridge'/);
        expect(sb.indexOf('trimUrlToShape(outUrl, fitSize.send.aspectRatio, fitSize.trimTo)')).toBeLessThan(sb.indexOf('await putMediaToBin(blob'));
        expect(read('lib/image-make.ts')).toMatch(/fitShape\(engine, target\)[\s\S]*trimUrlToShape/);
        expect(read('lib/image-tools/picture-actions.ts')).toMatch(/export async function recreatePicture[\s\S]*fitShape\(input\.engine, wantShape\)[\s\S]*trimUrlToShape/);
        expect(read('components/ImageEditLightbox.tsx')).toMatch(/trimmedUrl = made\.shapeNote \? made\.url : ''/);
    });
});

describe('3 · picture size', () => {
    it('size choices come from the maker list (pixelOffers); default = the top size', () => {
        const offer = pixelOffers().find((o) => o.manifestId === NB2.providerId && o.modelId === NB2.modelId)!;
        expect(pictureSizeChoices(NB2)).toEqual(offer.settings);
        expect(pictureSizeChoices({ providerId: 'openai', modelId: 'gpt-image-2.6-sunburst' })).toEqual([]);
        expect(defaultPictureResolution(NB2)).toBe(topPictureTier(NB2.providerId, NB2.modelId));
    });
    it("the director's pick is sent and priced; a size the maker doesn't offer is ignored", () => {
        useImageEngine.getState().setPromptSetting('fal-nano-banana', { [PICTURE_SIZE_KEY]: '2K' });
        expect(defaultPictureResolution(NB2)).toBe('2K');
        expect(filmPictureSize(NB2, '16:9').send.resolution).toBe('2K');
        useImageEngine.getState().setPromptSetting('fal-nano-banana', { [PICTURE_SIZE_KEY]: '8K' });
        expect(defaultPictureResolution(NB2)).toBe(topPictureTier(NB2.providerId, NB2.modelId));
    });
    it('the editor shows a Picture size row with real W×H', () => {
        const src = read('components/ImageEditLightbox.tsx');
        expect(src).toMatch(/<PictureSizeRow choices=\{choices\}/);
        expect(src).toMatch(/pictureSizeChoices\(selectedEngine\)/);
    });
});

describe('4 · videos are never trimmed', () => {
    it('the pay card names the nearest shapes', () => {
        expect(nearestAspects(['16:9', '9:16', '1:1', '21:9', '4:3'], '2.39:1')).toEqual(['21:9', '16:9', '4:3']);
        expect(read('components/vpb/ltx/video-cell.ts')).toMatch(/Its nearest shapes: \$\{nearestAspects\(/);
        expect(read('components/vpb/ltx/video-cell.ts')).not.toMatch(/trimUrlToShape|trimToShape/);
    });
});
