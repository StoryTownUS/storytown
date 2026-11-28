import { describe, it, expect, vi } from 'vitest';
import {
    buildMergeFilterGraph, buildMergeArgs, assertMatteMatches, validateMergeSettings, mergeOutputSize,
    MERGE_MODES, DEFAULT_MERGE_SETTINGS, type MergeSettings,
} from '@/lib/compose-merge/merge-graph';
import { mergeClips, mergeResultKey, type MergeDeps, type MediaFacts } from '@/lib/compose-merge/merge-clips';
import { mediaRole } from '@/lib/bin-grouping';

const BG = { width: 1920, height: 1080 };
const s = (p: Partial<MergeSettings> = {}): MergeSettings => ({ ...DEFAULT_MERGE_SETTINGS, ...p });
const graph = (p: Partial<MergeSettings> = {}, extra: { hasMatte?: boolean; video?: boolean; background?: typeof BG } = {}) =>
    buildMergeFilterGraph({ settings: s(p), hasMatte: extra.hasMatte ?? false, background: extra.background ?? BG, video: extra.video ?? true });

describe('merge filter graph — modes', () => {
    it('Over = plain overlay at the position, no blend, ends with the background', () => {
        expect(graph({ x: 100, y: 50 })).toBe(
            '[1:v]format=rgba,setsar=1[bg];' +
            '[0:v]format=rgba,tpad=stop=-1:stop_mode=clone[fga];' +
            '[fga]null[fgl];' +
            '[bg][fgl]overlay=x=100:y=50:shortest=1:format=auto,format=yuv420p[out]',
        );
    });

    const expected: Record<string, string> = {
        'screen': '[lrgb][brgb]blend=all_mode=screen',
        'multiply': '[lrgb][brgb]blend=all_mode=multiply',
        'overlay': '[brgb][lrgb]blend=all_mode=overlay',      // base on top: ffmpeg overlay keys on A
        'soft-light': '[brgb][lrgb]blend=all_mode=softlight', // base on top
        'lighten': '[lrgb][brgb]blend=all_mode=lighten',
        'darken': '[lrgb][brgb]blend=all_mode=darken',
        'color-dodge': '[lrgb][brgb]blend=all_mode=dodge',    // fg on top: dodge = B/(1−A)
    };
    for (const [mode, blend] of Object.entries(expected)) {
        it(`${mode} blends colours only under the foreground's alpha`, () => {
            const g = graph({ mode: mode as MergeSettings['mode'] });
            expect(g).toContain(`${blend}:shortest=1[mix]`);
            expect(g).toContain('[bgc]colorchannelmixer=aa=0[clr]');
            expect(g).toContain('[clr][fgl]overlay=x=0:y=0:shortest=1:format=auto[layer]');
            expect(g).toContain('[mix][lalpha]alphamerge[mixa]');
            expect(g.endsWith('[bgk][mixa]overlay=0:0:shortest=1:format=auto,format=yuv420p[out]')).toBe(true);
        });
    }

    it('covers all 8 modes', () => {
        expect(MERGE_MODES).toHaveLength(8);
        for (const m of MERGE_MODES) expect(graph({ mode: m })).toMatch(/\[out\]$/);
    });

    it('is pure — same settings, same string', () => {
        expect(graph({ mode: 'screen', opacity: 0.5 })).toBe(graph({ mode: 'screen', opacity: 0.5 }));
    });
});

describe('merge filter graph — settings', () => {
    it('matte → alphamerge, held on last frame', () => {
        const g = graph({}, { hasMatte: true });
        expect(g).toContain('[2:v]format=gray,tpad=stop=-1:stop_mode=clone[mat]');
        expect(g).toContain('[fgc][mat]alphamerge[fga]');
    });
    it('edge grow = dilation passes, shrink = erosion passes, soften = blur — all on the matte', () => {
        expect(graph({ edgeGrow: 2 }, { hasMatte: true })).toContain('[2:v]format=gray,tpad=stop=-1:stop_mode=clone,dilation,dilation[mat]');
        expect(graph({ edgeGrow: -3 }, { hasMatte: true })).toContain(',erosion,erosion,erosion[mat]');
        expect(graph({ edgeGrow: 1, edgeSoften: 2.5 }, { hasMatte: true })).toContain(',dilation,gblur=sigma=2.5[mat]');
    });
    it('no matte + edge settings → works on the foreground\'s own alpha', () => {
        const g = graph({ edgeSoften: 4 });
        expect(g).toContain('[0:v]format=rgba,tpad=stop=-1:stop_mode=clone,split[fgc][fgs]');
        expect(g).toContain('[fgs]alphaextract,gblur=sigma=4[mat]');
    });
    it('opacity and scale act on the foreground', () => {
        expect(graph({ opacity: 0.35, scale: 0.5 })).toContain(
            "[fga]scale=w='max(1,trunc(iw*0.5))':h='max(1,trunc(ih*0.5))',colorchannelmixer=aa=0.35[fgl]",
        );
    });
    it('output size defaults to the background; a given size scales the background', () => {
        expect(graph()).not.toContain('scale=');
        expect(graph({ size: { width: 1280, height: 720 } })).toContain('[1:v]format=rgba,scale=1280:720,setsar=1[bg]');
    });
    it('odd background size is rounded down to even for video, kept for a picture', () => {
        expect(mergeOutputSize({ width: 1281, height: 721 }, undefined, true)).toEqual({ width: 1280, height: 720 });
        expect(mergeOutputSize({ width: 1281, height: 721 }, undefined, false)).toEqual({ width: 1281, height: 721 });
    });
    it('picture output: no hold, no yuv, one frame', () => {
        const g = graph({}, { video: false });
        expect(g).not.toContain('tpad');
        expect(g).not.toContain('yuv420p');
        const args = buildMergeArgs({
            settings: s(), hasMatte: false, background: BG, video: false,
            fgStill: true, matteStill: false, fgExt: 'png', bgExt: 'png', matteExt: 'png', outName: 'o.png',
        });
        expect(args).toContain('-frames:v');
        expect(args).not.toContain('-loop');
    });
    it('video output loops a still foreground/matte and keeps the background sound', () => {
        const args = buildMergeArgs({
            settings: s(), hasMatte: true, background: BG, video: true,
            fgStill: true, matteStill: true, fgExt: 'png', bgExt: 'mp4', matteExt: 'png', outName: 'o.mp4',
        });
        expect(args.slice(0, 4)).toEqual(['-loop', '1', '-i', 'merge_fg.png']);
        expect(args).toContain('merge_matte.png');
        expect(args).toContain('1:a?');
        expect(args.at(-1)).toBe('o.mp4');
    });
    it('bad settings → plain errors', () => {
        expect(() => validateMergeSettings(s({ mode: 'add' as never }))).toThrow(/not a Merge mode/);
        expect(() => validateMergeSettings(s({ opacity: 1.5 }))).toThrow(/opacity must be between 0 and 1/);
        expect(() => validateMergeSettings(s({ edgeGrow: 1.5 }))).toThrow(/whole number/);
        expect(() => validateMergeSettings(s({ scale: 0 }))).toThrow(/scale must be above 0/);
        expect(() => validateMergeSettings(s({ size: { width: 0, height: 10 } }))).toThrow(/output size/);
    });
});

describe('matte size', () => {
    it('mismatch → loud plain message', () => {
        expect(() => assertMatteMatches({ width: 1920, height: 1080 }, { width: 1280, height: 720 })).toThrow(
            'Merge: the matte is 1280×720 but the foreground is 1920×1080. A matte must be exactly the same size as its foreground — use the matte made from this foreground.',
        );
        expect(() => assertMatteMatches(BG, BG)).not.toThrow();
    });
});

/* ─── mergeClips with fake vault + fake ffmpeg ─── */

function fakeDeps(facts: Record<string, MediaFacts>, opts: { exitCode?: number } = {}) {
    const files = new Map<string, Uint8Array>();
    const exec = vi.fn(async (args: string[]) => { files.set(args.at(-1)!, new Uint8Array([1, 2, 3])); return opts.exitCode ?? 0; });
    const putMediaToBin = vi.fn(async () => 'ba-merge1');
    const deps: MergeDeps = {
        getMedia: async (key) => (facts[key] ? new Blob([new Uint8Array([9])], { type: facts[key].kind === 'video' ? 'video/mp4' : 'image/png' }) : null),
        putMediaToBin,
        probe: async (_b, key) => facts[key],
        loadFFmpeg: async () => ({
            writeFile: async (n: string, d: Uint8Array) => { files.set(n, d); },
            readFile: async (n: string) => files.get(n)!,
            deleteFile: async (n: string) => { files.delete(n); },
            exec,
        }),
        newId: () => 'abc123',
    };
    return { deps, exec, putMediaToBin, files };
}

describe('mergeClips', () => {
    const facts: Record<string, MediaFacts> = {
        'shot-video:fg': { kind: 'video', width: 1920, height: 1080 },
        'shot-video:bg': { kind: 'video', width: 1920, height: 1080 },
        'matte-video:m': { kind: 'video', width: 1920, height: 1080 },
        'matte-video:small': { kind: 'video', width: 960, height: 540 },
    };

    it('saves the result through putMediaToBin as a MediaKey (never blob:)', async () => {
        const { deps, putMediaToBin, exec, files } = fakeDeps(facts);
        const r = await mergeClips({ foreground: 'shot-video:fg', background: 'shot-video:bg', matte: 'matte-video:m', mode: 'screen' }, deps);
        expect(r).toEqual({ mediaKey: 'merge-video:abc123', binAssetId: 'ba-merge1', kind: 'video', size: { width: 1920, height: 1080 }, settings: expect.objectContaining({ mode: 'screen' }) });
        expect(r.mediaKey.startsWith('blob:')).toBe(false);
        expect(mediaRole(r.mediaKey)).toBe('video');
        const [blob, meta] = putMediaToBin.mock.calls[0] as unknown as [Blob, { mediaKey: string; lineage: { recipe: { params: Record<string, unknown> } } }];
        expect(blob.type).toBe('video/mp4');
        expect(meta.mediaKey).toBe('merge-video:abc123');
        expect(meta.lineage.recipe.params).toMatchObject({ foreground: 'shot-video:fg', matte: 'matte-video:m', mode: 'screen' });
        expect(exec.mock.calls.at(-1)![0]).toContain('-filter_complex'); // rehearsal 5: Auto spill reads the screen first
        expect(files.size).toBe(0); // wasm disk cleaned
    });

    it('picture background → picture result key', async () => {
        const { deps } = fakeDeps({ 'bible-img:a': { kind: 'image', width: 800, height: 600 }, 'bible-img:b': { kind: 'image', width: 1000, height: 500 } });
        const r = await mergeClips({ foreground: 'bible-img:a', background: 'bible-img:b' }, deps);
        expect(r.mediaKey).toBe(mergeResultKey('image', 'abc123'));
        expect(mediaRole(r.mediaKey)).toBe('image');
        expect(r.size).toEqual({ width: 1000, height: 500 });
    });

    it('matte-size mismatch → loud error, ffmpeg never runs, nothing saved', async () => {
        const { deps, exec, putMediaToBin } = fakeDeps(facts);
        await expect(mergeClips({ foreground: 'shot-video:fg', background: 'shot-video:bg', matte: 'matte-video:small' }, deps))
            .rejects.toThrow('Merge: the matte is 960×540 but the foreground is 1920×1080.');
        expect(exec).not.toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('refuses URLs and missing files with plain words', async () => {
        const { deps } = fakeDeps(facts);
        await expect(mergeClips({ foreground: 'blob:http://x/1', background: 'shot-video:bg' }, deps)).rejects.toThrow(/web address/);
        await expect(mergeClips({ foreground: '', background: 'shot-video:bg' }, deps)).rejects.toThrow(/foreground is missing/);
        await expect(mergeClips({ foreground: 'shot-video:gone', background: 'shot-video:bg' }, deps)).rejects.toThrow(/not in this project's media/);
    });

    it('ffmpeg failure → loud error, nothing saved', async () => {
        const { deps, putMediaToBin } = fakeDeps(facts, { exitCode: 1 });
        await expect(mergeClips({ foreground: 'shot-video:fg', background: 'shot-video:bg' }, deps)).rejects.toThrow(/exit code 1/);
        expect(putMediaToBin).not.toHaveBeenCalled();
    });
});
