/* bin-labels lock (owner GO 2026-12-08: "in the bin we need a way to know it").
   1. ROOT BUG (Axon's trace): an Upscale result is a real MP4, but its key ('finishing:upscale-video:…') made the Bin
      file it as a STILL. The file's own bytes decide its kind — when filed (putMediaToBin) and, for old items, once
      from the stored blob (fillBinFacts). Never the key.
   2. Every Bin tile says its real pixels + how it was made in plain words: never "1872p", never a code word with a
      hyphen ("upscale-video"), never a prompt as the name. ONE label function (take-label) for tile / Get Info /
      viewer / download / the AD. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BinAsset } from '@/lib/schema';

let ASSETS: BinAsset[] = [];
const BLOBS = new Map<string, Blob>();
vi.mock('@/stores/project-store', () => {
    const state = () => ({
        project: { id: 'p1', name: 'Leo test', binAssets: ASSETS, binFolders: [], shotRows: [], bibleEntities: [], scenes: [] },
        addBinAsset: (a: BinAsset) => { ASSETS = [...ASSETS, a]; },
        updateBinAsset: (id: string, patch: Partial<BinAsset>) => { ASSETS = ASSETS.map((a) => (a.id === id ? { ...a, ...patch } : a)); },
    });
    const hook = Object.assign((sel?: (s: unknown) => unknown) => (sel ? sel(state()) : state()), { getState: state });
    return { useProjectStore: hook };
});
vi.mock('@/lib/media-store', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/media-store')>()),
    putMedia: async (key: string, b: Blob) => { BLOBS.set(key, b); },
    getContentHash: async () => null,
    getMedia: async (key: string) => BLOBS.get(key) ?? null,
}));

import { putMediaToBin } from '@/lib/bin-media';
import { binAssetKind } from '@/lib/bin-store';
import { fillBinFacts, readFileFacts, fileTypeWords } from '@/lib/bin-file-facts';
import { binItemName, binItemLine, binItemInfo, binDownloadName, toolWordOf } from '@/components/vpb/ltx/take-label';
import { groupBinAssets } from '@/lib/bin-grouping';
import BinAssetCard from '@/components/vpb/BinAssetCard';

const MP4 = readFileSync('src/__tests__/fixtures/dfr/dfr-512x256-17f-48fps.mp4');
const mp4Blob = () => new Blob([MP4], { type: 'video/mp4' });
const UPSCALE_KEY = 'finishing:upscale-video:fal-ai/seedvr/upscale/video:1765200000000';
const SIZE_P = /\d{3,4}p\b/;
const CODE_WORD = /\b[a-z0-9]+-[a-z0-9]+(?:-[a-z0-9]+)*\b/;   // "upscale-video", "video-matte" (a real word like "Lip-Sync" is capitalised)

const upscaled = (over: Partial<BinAsset> = {}): BinAsset => ({
    id: 'ba-up', mediaKey: UPSCALE_KEY, type: 'gen', label: 'upscale-video (fal.ai)', usedOnTimeline: false, createdAt: 1,
    lineage: { modifier: 'upscale-video', recipe: { tool: 'runFinishingTool', params: { job: 'upscale-video', modelId: 'nope', door: 'fal', modelName: 'SeedVR2 Video Upscaler' }, engine: 'fal-upscale', timestamp: 1 } },
    ...over,
});

beforeEach(() => { ASSETS = []; BLOBS.clear(); });

describe('ROOT BUG: a finishing MP4 is a video, by its own bytes', () => {
    it('putMediaToBin files a finishing:upscale-video MP4 as kind video — with an EMPTY mime cache', async () => {
        await putMediaToBin(mp4Blob(), { mediaKey: UPSCALE_KEY, type: 'gen', label: 'upscale-video (fal.ai)' });
        const a = ASSETS.find((x) => x.mediaKey === UPSCALE_KEY)!;
        expect(a.fileKind).toBe('video');
        expect(binAssetKind(a)).toBe('video');
        expect(binAssetKind(a, () => undefined)).toBe('video');
    });
    it('an OLD asset with no kind is read once from its stored blob and saved (never guessed from the key)', async () => {
        BLOBS.set(UPSCALE_KEY, mp4Blob());
        ASSETS = [upscaled()];
        expect(binAssetKind(ASSETS[0])).toBe('still');   // the old key rule — what the Bin showed
        await fillBinFacts(ASSETS[0]);
        const a = ASSETS[0];
        expect(a.fileKind).toBe('video');
        expect(binAssetKind(a)).toBe('video');
        expect([a.width, a.height]).toEqual([512, 256]);
        expect(a.facts).toMatchObject({ checked: true, fps: 48, sound: true, fileType: 'MP4 · H.264', bytes: MP4.length });
    });
    it('reads ProRes and WebM file types in plain words', async () => {
        const mov = await readFileFacts(new Blob([readFileSync('src/__tests__/fixtures/ltx-readback/alpha.mov')]));
        expect(mov.facts.fileType).toBe('ProRes 4444');
        expect(fileTypeWords('webm', 'V_VP8', true)).toBe('WebM with alpha');
        expect(fileTypeWords('mov', 'apch')).toBe('ProRes 422 HQ');
    });
    it('keepResult never files a take as a "Transition" again', () => {
        const src = readFileSync('src/components/vpb/ltx/clip-ai.ts', 'utf8');
        const keep = src.slice(src.indexOf('export async function keepResult'), src.indexOf('export class MadeNotSavedError'));
        expect(keep).not.toContain("'transition'");
    });
});

describe('plain words on every tile', () => {
    it('a code-word name becomes the tool + model; the badge says the menu tool name', () => {
        const a = upscaled({ width: 4420, height: 1872 });
        expect(binItemName(a)).toBe('Upscaled with SeedVR2 Video Upscaler');
        expect(binItemLine(a)).toBe('4420 × 1872 · SeedVR2 Video Upscaler');
        expect(toolWordOf('upscale-video')).toBe('Upscale');
        expect(toolWordOf('video-matte')).toBe('Matte');
        expect(groupBinAssets([a])[0].lineageBadge).toBe('↱ Upscale');
        expect(binItemName({ ...a, label: 'video-matte (VEED) — grayscale matte (white = kept)', lineage: undefined })).toBe('Matte — grayscale matte (white = kept)');
    });
    it('a prompt used as a name → "Reimagined with <model> · Shot 1A · Take 4"; a name the person typed stays', () => {
        const a: BinAsset = { id: 'ba-r', mediaKey: 'edit-take-video:p1:x', type: 'transition', label: 'Reimagine — Keep this shot exactly the', usedOnTimeline: true, createdAt: 1 };
        const where = { clipId: 'clip-1', shot: 'Shot 1A', take: 4, settings: { Model: 'Luma Ray 2 Modify', 'Made with': 'Reimagine' } };
        expect(binItemName(a, where)).toBe('Reimagined with Luma Ray 2 Modify · Shot 1A · Take 4');
        expect(binItemLine({ ...a, width: 4420, height: 1872 }, where, { from: true })).toBe('Shot 1A · Take 4 · 4420 × 1872 · Luma Ray 2 Modify');
        expect(binItemName({ ...a, label: 'Hero walk — final' }, where)).toBe('Hero walk — final');
        expect(binDownloadName({ ...a, width: 4420, height: 1872 }, where, 'Leo test', 'mp4')).toBe('Leo test – Shot 1A – Take 4 – Luma Ray 2 Modify – 4420x1872.mp4');
    });
    it('bin-facts-fix: an app-made "Reimagine — <prompt>" is never the name, even with no record (old item, timeline closed); only a Rename name wins', () => {
        const a: BinAsset = { id: 'ba-o', mediaKey: 'edit-take-video:p1:o', type: 'gen', label: 'Reimagine — Keep this shot exactly the same, same fr…', createdAt: 1 };
        expect(binItemName(a)).toBe('Reimagined clip');
        const where = { clipId: 'clip-1', shot: 'Shot 1A', take: 4, settings: { Model: 'Kling 3.0 Omni Edit (4K)', 'Made with': 'Reimagine' } };
        expect(binItemName(a, where)).toBe('Reimagined with Kling 3.0 Omni Edit (4K) · Shot 1A · Take 4');
        expect(binItemName({ ...a, label: 'Reimagine — my take', labelTyped: true }, where)).toBe('Reimagine — my take');
        expect(readFileSync('src/lib/bin-store.ts', 'utf8')).toMatch(/updateBinAsset\(id, \{ label: to, labelTyped: true \}\)/);
    });
    it('bin-facts-fix: ONE 100% in the main viewer — the Fit menu has no "100%" (that was 1× the fitted frame)', () => {
        const src = readFileSync('src/vendor/ltx-editor/frontend/views/editor/ProgramMonitor.tsx', 'utf8');
        expect(src).not.toMatch(/label: '100%'/);
        expect(src).toMatch(/realPixelZoom/);
    });
    it('an unknown size says "size unknown" — never a guess', () => {
        expect(binItemLine(upscaled())).toBe('size unknown · SeedVR2 Video Upscaler');
    });
    it('Get Info: plain rows from the file itself; Kind is the file kind; no "Media Key" row', () => {
        const a = upscaled({ width: 4420, height: 1872, fileKind: 'video', facts: { checked: true, seconds: 5, fps: 24, sound: false, fileType: 'MP4 · H.264', bytes: 52 * 1024 * 1024 } });
        const rows = Object.fromEntries(binItemInfo(a, 'video').rows);
        expect(rows).toMatchObject({ Kind: 'Video', Size: '4420 × 1872', Length: '5.0 s', 'Frame rate': '24 fps', Sound: 'no', 'File type': 'MP4 · H.264', 'File size': '52 MB', How: 'Upscale' });
        expect(Object.keys(rows)).not.toContain('Media Key');
        expect(Object.fromEntries(binItemInfo({ ...a, facts: undefined, width: undefined }, 'video').rows)).toMatchObject({ Size: 'unknown', Length: 'unknown', 'Frame rate': 'unknown' });
    });
    it('no Bin tile renders a size as "1872p" or a hyphenated code word', () => {
        const tiles = [
            upscaled({ width: 4420, height: 1872, fileKind: 'video' }),
            upscaled({ id: 'ba-m', mediaKey: 'finishing:video-matte:x:1:matte', label: 'video-matte (VEED) — grayscale matte (white = kept)', lineage: { modifier: 'video-matte' } }),
            { id: 'ba-r', mediaKey: 'edit-take-video:p1:x', type: 'gen', label: 'Reimagined with Luma Ray 2 Modify', usedOnTimeline: false, createdAt: 1, width: 1920, height: 1080 } as BinAsset,
        ];
        for (const asset of tiles) {
            const text = renderToStaticMarkup(<BinAssetCard asset={asset} />).replace(/<[^>]*>/g, ' ');
            expect(text, text).not.toMatch(SIZE_P);
            expect(text, text).not.toMatch(CODE_WORD);
        }
    });
    it('the Bin has "Biggest" in its sort list and a "4K and up" chip, and the viewer footer uses the one line', () => {
        const drawer = readFileSync('src/components/vpb/BinDrawer.tsx', 'utf8');
        expect(drawer).toMatch(/<option value="biggest">Biggest<\/option>/);
        expect(drawer).toMatch(/label: '4K and up',\s+match: a => [^\n]*Math\.min\(a\.width, a\.height\) >= 2160/);
        expect(drawer).toMatch(/label: where\?\.shot \? binItemLine\(a, where, \{ from: true \}\)/);
        expect(drawer).not.toMatch(/label: `\$\{binSlateName/);
    });
});

describe('a blank tile is never silent', () => {
    it('a ProRes master says plainly there is no browser preview (tile + viewer, one sentence)', async () => {
        const { binNoPreviewWords } = await import('@/components/vpb/ltx/take-label');
        const prores = upscaled({ id: 'ba-pr', mediaKey: 'merge-master:abc', label: 'Merge (over) — ProRes 422 HQ master', lineage: undefined, fileKind: 'video', facts: { checked: true, fileType: 'ProRes 422 HQ' } });
        expect(binNoPreviewWords(prores)).toBe('No preview for ProRes 422 HQ in the browser — Download to open it');
        const html = renderToStaticMarkup(<BinAssetCard asset={prores} resolvedUrl="blob:x" />);
        expect(html).toContain('No preview for ProRes 422 HQ in the browser');
        expect(readFileSync('src/components/vpb/BinDrawer.tsx', 'utf8')).toContain('noPreview: binNoPreviewWords(a)!');
    });
});
