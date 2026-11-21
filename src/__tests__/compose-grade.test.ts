/* TOOLS-B7 — the Grade card's Exact engine (src/lib/compose-grade) + its Make it path.
   Pure ffmpeg strings (owner quality rule: high-precision work format + dither + CRF ≤ 12),
   the big-move warning test, loud errors, vault-only output, and the AI path going
   through the ONE finishing door (runFinishingTool). No ffmpeg, no browser. */
import { describe, it, expect, vi } from 'vitest';
import {
    buildGradeArgs, buildGradeFilterGraph, gradeSettingsFrom, isBigGradeMove, validateGradeSettings,
    DEFAULT_GRADE_SETTINGS, GRADE_CRF, GRADE_WORK_PIX_FMT, GRADE_FILES,
} from '@/lib/compose-grade/grade-graph';
import { gradeClip, addLutToBin, type GradeFFmpeg } from '@/lib/compose-grade/grade-clip';

const runFinishingTool = vi.fn();
vi.mock('@/lib/studio-bridge/finishing-tool', () => ({
    runFinishingTool: (...a: unknown[]) => runFinishingTool(...a),
    resumeFinishingTool: vi.fn(),
    FinishingJobLinkLostError: class extends Error {},
    FinishingToolBugError: class extends Error {},
}));
import { runGradeCard } from '@/components/vpb/ltx/grade-card-run';
import { TOOL_CARD_TYPES } from '@/components/vpb/tool-card-data-write';
import { FINISH_HANDLES } from '@/components/vpb/muybridge-connect';

const S = (o: Record<string, number>) => gradeSettingsFrom(o);

describe('grade-graph — the ffmpeg filter string', () => {
    it('always works in 16-bit RGB with accurate rounding and dithers on the way out', () => {
        for (const [s, lut] of [[{}, false], [{ gain: 40 }, false], [{ saturation: -30, temperature: 20 }, true], [{ lutStrength: 60 }, true]] as const) {
            const g = buildGradeFilterGraph({ settings: S(s), hasLut: lut });
            expect(g).toContain(`format=${GRADE_WORK_PIX_FMT}`);
            expect(GRADE_WORK_PIX_FMT).toBe('gbrp16le');
            expect(g).toContain('accurate_rnd');
            expect(g).toContain('sws_dither=ed');
            // high precision BEFORE any colour maths; dither AFTER it
            const hp = g.indexOf('gbrp16le');
            for (const f of ['lutrgb', 'colorchannelmixer', 'lut3d']) if (g.includes(f)) expect(g.indexOf(f)).toBeGreaterThan(hp);
            expect(g.lastIndexOf('sws_dither')).toBeGreaterThan(Math.max(g.lastIndexOf('lutrgb'), g.lastIndexOf('colorchannelmixer'), g.lastIndexOf('lut3d')));
            expect(g.startsWith('[0:v]')).toBe(true);
            expect(g.endsWith('[out]')).toBe(true);
        }
    });

    it('lift/gamma/gain → one lutrgb curve; sat/temp/tint → one matrix; neutral → neither', () => {
        expect(buildGradeFilterGraph({ settings: S({}), hasLut: false })).not.toMatch(/lutrgb|colorchannelmixer|lut3d/);
        const g = buildGradeFilterGraph({ settings: S({ lift: 20, gain: -10, saturation: -100 }), hasLut: false });
        expect(g.match(/lutrgb=/g)).toHaveLength(1);
        expect(g).toContain('colorchannelmixer=rr=0.2126:rg=0.7152:rb=0.0722');
    });

    it('LUT: tetrahedral lut3d; under 100 % blended over the graded picture', () => {
        const full = buildGradeFilterGraph({ settings: S({ lutStrength: 100 }), hasLut: true });
        expect(full).toContain(`lut3d=file=${GRADE_FILES.lut}:interp=tetrahedral`);
        expect(full).not.toContain('blend');
        const part = buildGradeFilterGraph({ settings: S({ lutStrength: 40 }), hasLut: true });
        expect(part).toContain('split[ga][gb]');
        expect(part).toContain('blend=all_mode=normal:all_opacity=0.4');
        expect(buildGradeFilterGraph({ settings: S({ lutStrength: 0 }), hasLut: true })).not.toContain('lut3d');
    });

    it('encodes at high quality: libx264 CRF ≤ 12, keeps sound', () => {
        const a = buildGradeArgs({ settings: S({ gain: 10 }), hasLut: false, inExt: 'mp4', outName: 'o.mp4' });
        expect(GRADE_CRF).toBeLessThanOrEqual(12);
        expect(a.join(' ')).toContain(`-c:v libx264 -crf ${GRADE_CRF}`);
        expect(a).toContain('0:a?');
        expect(a[a.length - 1]).toBe('o.mp4');
    });

    it('big-move test (8-bit source): |slider| > 50 or LUT > 50 %', () => {
        expect(isBigGradeMove(S({ gain: 50 }), false)).toBe(false);
        expect(isBigGradeMove(S({ gain: -51 }), false)).toBe(true);
        expect(isBigGradeMove(S({ saturation: 80 }), false)).toBe(true);
        expect(isBigGradeMove(S({ lutStrength: 100 }), false)).toBe(false); // no LUT picked
        expect(isBigGradeMove(S({ lutStrength: 60 }), true)).toBe(true);
        expect(isBigGradeMove(S({ gain: 90 }), false, false)).toBe(false); // not an 8-bit source
    });

    it('loud on out-of-range settings', () => {
        expect(() => validateGradeSettings({ ...DEFAULT_GRADE_SETTINGS, gamma: 150 })).toThrow('Grade: Gamma must be a number from -100 to 100 (got 150).');
        expect(() => validateGradeSettings({ ...DEFAULT_GRADE_SETTINGS, lutStrength: -1 })).toThrow(/LUT strength/);
    });
});

function fakeFF(code = 0, out: Uint8Array = new Uint8Array([1, 2, 3])) {
    const files = new Map<string, Uint8Array>();
    const ff: GradeFFmpeg & { args?: string[] } = {
        writeFile: async (n, d) => { files.set(n, d); },
        readFile: async () => out,
        deleteFile: async (n) => { files.delete(n); },
        exec: async (args) => { ff.args = args; return code; },
    };
    return { ff, files };
}
const CUBE = 'LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n';

describe('gradeClip — vault in, vault out, loud errors', () => {
    it('grades a clip with a LUT → putMediaToBin with a grade-video: key and the recipe', async () => {
        const { ff, files } = fakeFF();
        const putMediaToBin = vi.fn(async () => 'asset-1');
        const media: Record<string, Blob> = {
            'clip:a': new Blob([new Uint8Array(10)], { type: 'video/mp4' }),
            'lut:x': new Blob([CUBE], { type: 'text/plain' }),
        };
        const res = await gradeClip({ clip: 'clip:a', lut: 'lut:x', gain: 20, lutStrength: 50 }, {
            getMedia: async (k) => media[k] ?? null, putMediaToBin, loadFFmpeg: async () => ff, newId: () => 'id1',
        });
        expect(res).toEqual({ mediaKey: 'grade-video:id1', binAssetId: 'asset-1' });
        expect(ff.args!.join(' ')).toContain('lut3d=file=grade_look.cube');
        expect(files.size).toBe(0); // virtual disk cleaned
        const meta = (putMediaToBin.mock.calls[0] as unknown as [Blob, { mediaKey: string; lineage: { recipe: { tool: string; engine: string } } }])[1];
        expect(meta.mediaKey).toBe('grade-video:id1');
        expect(meta.lineage.recipe).toMatchObject({ tool: 'grade', engine: 'ffmpeg-wasm' });
    });

    it('refuses blob: URLs, missing media, pictures, bad LUTs and ffmpeg failures — loudly', async () => {
        const base = { putMediaToBin: async () => 'x', loadFFmpeg: async () => fakeFF().ff, newId: () => 'i' };
        await expect(gradeClip({ clip: 'blob:http://x/1' }, { ...base, getMedia: async () => null })).rejects.toThrow(/not a saved file/);
        await expect(gradeClip({ clip: 'clip:gone', gain: 5 }, { ...base, getMedia: async () => null })).rejects.toThrow(/not in this project's media/);
        await expect(gradeClip({ clip: 'img:1', gain: 5 }, { ...base, getMedia: async () => new Blob(['x'], { type: 'image/png' }) })).rejects.toThrow(/is a picture/);
        const vid = new Blob(['x'], { type: 'video/mp4' });
        await expect(gradeClip({ clip: 'c', lut: 'l' }, { ...base, getMedia: async (k) => k === 'c' ? vid : new Blob(['nope']) })).rejects.toThrow(/not a 3D .cube LUT/);
        await expect(gradeClip({ clip: 'c', gain: 5 }, { ...base, getMedia: async () => vid, loadFFmpeg: async () => fakeFF(1).ff })).rejects.toThrow('Grade: ffmpeg could not grade the clip (exit code 1).');
        await expect(gradeClip({ clip: 'c', gain: 5 }, { ...base, getMedia: async () => vid, loadFFmpeg: async () => fakeFF(0, new Uint8Array()).ff })).rejects.toThrow(/empty file/);
    });

    it('addLutToBin: only .cube files with LUT_3D_SIZE go into the Bin as lut: keys', async () => {
        const put = vi.fn(async () => 'a');
        await expect(addLutToBin(new File([CUBE], 'Warm.cube'), { putMediaToBin: put, newId: () => 'w' })).resolves.toBe('lut:w');
        expect((put.mock.calls[0] as unknown as [Blob, { tags: string[]; label: string }])[1]).toMatchObject({ tags: ['lut'], label: 'Warm.cube' });
        await expect(addLutToBin(new File([CUBE], 'Warm.png'), { putMediaToBin: put })).rejects.toThrow(/not a .cube/);
        await expect(addLutToBin(new File(['hi'], 'x.cube'), { putMediaToBin: put })).rejects.toThrow(/LUT_3D_SIZE/);
    });
});

describe('runGradeCard — Make it', () => {
    const edge = { id: 'e', source: 'shot', target: 'g', targetHandle: FINISH_HANDLES.clipIn };
    function deps(card: Record<string, unknown>, gradeClipFn = vi.fn(async () => ({ mediaKey: 'grade-video:r', binAssetId: 'b' }))) {
        const patches: Record<string, unknown>[] = [];
        return {
            patches, gradeClipFn,
            d: {
                getNodes: () => [{ id: 'shot', type: 'segment', data: {} }, { id: 'g', type: 'gradeNode', data: card }],
                getEdges: () => [edge],
                updateCardData: (_: string, p: Record<string, unknown>) => { patches.push(p); },
                clipKeyOfNode: (id: string) => id === 'shot' ? 'clip:shot' : undefined,
                gradeClip: gradeClipFn,
            },
        };
    }

    it('gradeNode is a tool card type (settings stick)', () => {
        expect(TOOL_CARD_TYPES.has('gradeNode')).toBe(true);
    });

    it('Exact: wired + moved → gradeClip with the clip key + settings → result + version', async () => {
        const { d, patches, gradeClipFn } = deps({ grade: { gain: 30, lutKey: 'lut:x', lutStrength: 40 } });
        const r = await runGradeCard('g', d as never);
        expect(r).toEqual({ ok: true, mediaKey: 'grade-video:r' });
        expect(gradeClipFn).toHaveBeenCalledWith(expect.objectContaining({ clip: 'clip:shot', gain: 30, lut: 'lut:x', lutStrength: 40 }));
        expect(patches.at(-1)).toMatchObject({ resultMediaKey: 'grade-video:r' });
        expect(runFinishingTool).not.toHaveBeenCalled();
    });

    it('Exact: neutral settings → loud error on the card, nothing runs', async () => {
        const { d, patches, gradeClipFn } = deps({});
        const r = await runGradeCard('g', d as never);
        expect(r.ok).toBe(false);
        expect(patches.at(-1)!.error).toMatch(/nothing to change yet/);
        expect(gradeClipFn).not.toHaveBeenCalled();
    });

    it('Exact: an engine failure lands on the card', async () => {
        const { d, patches } = deps({ grade: { gain: 30 } }, vi.fn(async () => { throw new Error('Grade: ffmpeg could not grade the clip (exit code 1).'); }));
        await runGradeCard('g', d as never);
        expect(patches.at(-1)!.error).toBe('Grade: ffmpeg could not grade the clip (exit code 1).');
    });

    it('AI engine: goes through the ONE finishing door (runFinishingTool) with job grade + Prompt/Strength', async () => {
        runFinishingTool.mockResolvedValueOnce({ ok: true, mediaKey: 'ai:1' });
        const { d, gradeClipFn } = deps({ engine: { manifestId: 'fal', modelId: 'look' }, settings: { prompt: 'warm film', strength: 0.6 } });
        await runGradeCard('g', d as never);
        expect(gradeClipFn).not.toHaveBeenCalled();
        expect(runFinishingTool).toHaveBeenCalledTimes(1);
        const arg = JSON.stringify(runFinishingTool.mock.calls[0]);
        expect(arg).toContain('"grade"');
        expect(arg).toContain('warm film');
        expect(arg).toContain('0.6');
    });
});
