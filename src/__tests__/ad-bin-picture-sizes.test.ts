/* ═══════════════════════════════════════════════════════════════
   AD-F13 part 2 · listBin gives every picture's width×height (★3 live, 14:27).
   Asked "what sizes are the pictures in the Bin", the AD said it couldn't: listBin only printed WxH when
   the asset's recipe carried it, and imported / most made pictures carry none.
   1. Every still in listBin carries its real size: read ONCE by decoding the file (the shared
      `readImageSize` from image-recipe — no second copy) and SAVED on the Bin asset (width/height) through
      the project store's own updateBinAsset, so the Bin panel and the AD read the same value and the next
      list does not decode again.
   2. A picture that can't be decoded says "size unknown (couldn't read the file)", never a blank.
   3. The Expand result names before → after and which sides grew ("added 12 px of height"), so the AD
      can't say "widened" when Expand added height.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { BinAsset } from '@/lib/schema';

const S = vi.hoisted(() => ({ assets: [] as BinAsset[] }));

vi.mock('@/stores/project-store', () => {
    const state = () => ({
        project: { id: 'p1', name: 'Film', binAssets: S.assets, binFolders: [], shotRows: [], bibleEntities: [], scenes: [] },
        updateBinAsset: (id: string, patch: Partial<BinAsset>) => {
            S.assets = S.assets.map((a) => (a.id === id ? { ...a, ...patch } : a));
        },
    });
    return { useProjectStore: Object.assign(() => undefined, { getState: state }) };
});

const readImageSize = vi.hoisted(() => vi.fn(async (_url: string): Promise<{ w: number; h: number } | null> => ({ w: 2752, h: 1536 })));
vi.mock('@/lib/image-recipe', async (orig) => ({ ...(await orig<object>()), readImageSize: (u: string) => readImageSize(u) }));

vi.mock('@/lib/media-store', () => ({
    getMedia: async (key: string) => (key === 'missing' ? null : new Blob([new Uint8Array(1024)], { type: 'image/png' })),
}));

import { listBin } from '@/lib/assistant-director/ad-muybridge-tools';
import { expandGrowthWords } from '@/lib/assistant-director/ad-picture-tools';

const still = (over: Partial<BinAsset> & { id: string; mediaKey: string }): BinAsset => ({
    type: 'upload', usedOnTimeline: false, createdAt: 1, label: 'A picture', ...over,
} as BinAsset);
const lineOf = (msg: string, id: string) => msg.split('\n').find((l) => l.includes(`[id ${id}]`)) ?? '';

beforeEach(() => {
    readImageSize.mockClear();
    readImageSize.mockImplementation(async () => ({ w: 2752, h: 1536 }));
});

describe('1 · every still in listBin says its width×height', () => {
    it('an imported still with no recipe size → decoded once, saved on the asset, shown as WxH', async () => {
        S.assets = [still({ id: 'ba-imp', mediaKey: 'upload:p1:imp', label: 'Imported' })];
        const r = await listBin.run({ kind: 'still' }, {} as never);
        expect(r.ok, r.message).toBe(true);
        expect(lineOf(r.message, 'ba-imp')).toContain('2752x1536');
        expect(readImageSize).toHaveBeenCalledTimes(1);
        // saved on the Bin asset itself (the Bin panel reads the same value)
        expect(S.assets[0]).toMatchObject({ width: 2752, height: 1536 });
        const row = (r.data as { rows: Array<{ id: string; width: number | null; height: number | null }> }).rows[0];
        expect(row).toMatchObject({ id: 'ba-imp', width: 2752, height: 1536 });
    });
    it('the second list reads the saved size — no second decode', async () => {
        S.assets = [still({ id: 'ba-imp', mediaKey: 'upload:p1:imp' })];
        await listBin.run({}, {} as never);
        await listBin.run({}, {} as never);
        const r = await listBin.run({}, {} as never);
        expect(readImageSize).toHaveBeenCalledTimes(1);
        expect(lineOf(r.message, 'ba-imp')).toContain('2752x1536');
    });
    it('a saved size wins and is never decoded again', async () => {
        S.assets = [still({ id: 'ba-s', mediaKey: 'upload:p1:s', width: 1024, height: 576 } as Partial<BinAsset> & { id: string; mediaKey: string })];
        const r = await listBin.run({}, {} as never);
        expect(lineOf(r.message, 'ba-s')).toContain('1024x576');
        expect(readImageSize).not.toHaveBeenCalled();
    });
    it('a picture tool\'s recipe size still counts (no decode for those)', async () => {
        S.assets = [still({ id: 'ba-r', mediaKey: 'ad-gen:p1:r', lineage: { recipe: { tool: 'expandPicture', params: { width: 544, height: 306 }, engine: 'fal', timestamp: 1 } } })];
        const r = await listBin.run({}, {} as never);
        expect(lineOf(r.message, 'ba-r')).toContain('544x306');
        expect(readImageSize).not.toHaveBeenCalled();
    });
    it('a file that can\'t be decoded says so plainly — never a silent blank — and nothing is saved', async () => {
        readImageSize.mockImplementation(async () => null);
        S.assets = [still({ id: 'ba-bad', mediaKey: 'upload:p1:bad' })];
        const r = await listBin.run({}, {} as never);
        expect(lineOf(r.message, 'ba-bad')).toContain("size unknown (couldn't read the file)");
        expect(S.assets[0].width).toBeUndefined();
    });
    it('a missing file says the same, honestly', async () => {
        S.assets = [still({ id: 'ba-gone', mediaKey: 'missing' })];
        const r = await listBin.run({}, {} as never);
        expect(lineOf(r.message, 'ba-gone')).toContain("size unknown (couldn't read the file)");
        expect(readImageSize).not.toHaveBeenCalled();
    });
    it('clips and sound are not decoded as pictures', async () => {
        S.assets = [still({ id: 'ba-v', mediaKey: 'shot-video:p1:s:t' }), still({ id: 'ba-a', mediaKey: 'shot-audio:p1:vo:t' })];
        const r = await listBin.run({}, {} as never);
        expect(r.ok).toBe(true);
        expect(readImageSize).not.toHaveBeenCalled();
        expect(r.message).not.toContain("couldn't read the file");
    });
});

describe('3 · the Expand result names before → after and the sides that grew', () => {
    it('only height grew (the ★3 case): says height, never width', () => {
        const w = expandGrowthWords(2752, 1536, 2752, 1548, { x: 0, y: 6, width: 2752, height: 1548 });
        expect(w).toBe('added 12 px of height (6 on top, 6 at the bottom)');
        expect(w).not.toMatch(/width|wide/);
    });
    it('one side only', () => {
        expect(expandGrowthWords(544, 256, 644, 256, { x: 100, y: 0, width: 644, height: 256 })).toBe('added 100 px of width (on the left)');
        expect(expandGrowthWords(544, 256, 544, 306, { x: 0, y: 50, width: 544, height: 306 })).toBe('added 50 px of height (on top)');
    });
    it('both directions', () => {
        expect(expandGrowthWords(544, 256, 762, 358, { x: 109, y: 51, width: 762, height: 358 }))
            .toBe('added 218 px of width (109 on the left, 109 on the right) and 102 px of height (51 on top, 51 at the bottom)');
    });
    it('the engine answered at its own size → the sides are not guessed, the real growth is still named', () => {
        expect(expandGrowthWords(544, 256, 1024, 576, { x: 0, y: 25, width: 544, height: 306 })).toBe('added 480 px of width and 320 px of height');
    });
});
