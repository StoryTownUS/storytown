/* ═══════════════════════════════════════════════════════════════
   AD-T4b · expandPicture target shape ("make it 16:9") — the editor's OWN ratio math.
   Live test ★1 (2026-11-06): "extend the newest picture to 16:9 with solid black" → the AD only had
   per-side sizes, guessed, and got 544×256 (2.125:1). Now `ratio` (+ `place`) runs the editor's
   Expand frame: frameFromPlace(w, h, ratio, placeForRatio(w, h, ratio, place)).
   1. The math: grow only, never crop; tall → sides added, wide → top/bottom added, centred by default.
   2. The AD tool: ratio → that frame; ratio + sides → loud error; reply says the real size AND the shape.
   3. One action, two doors: the editor imports the same list + helper (no private copy left).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const asset = { id: 'bin-logo', mediaKey: 'upload:p1:logo', label: 'Logo', type: 'gen', createdAt: 1 };
const putMediaToBin = vi.fn(async (_blob: Blob, _meta: Record<string, unknown>) => 'bin-new');
const getMedia = vi.fn(async (_key: string): Promise<Blob | null> => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));

// MONEY-GRID: these tests use fake engine ids (not in the grid) — the grid gate itself is pinned in money-grid-guards.test.ts.
vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/image-tools/picture-actions', async (orig) => {
    const real = await orig<typeof import('@/lib/image-tools/picture-actions')>();
    return {
        ...real,
        pictureEngine: vi.fn(() => ({ engine: { providerId: 'fal', modelId: 'fal-ai/flux-fill', modelName: 'FLUX Fill', supportsMask: true }, supportsMask: true, options: [{ providerId: 'fal' }] })),
        // runs the REAL frame callback on a 544×256 source, like the live test picture
        expandPicture: vi.fn(async (input: { frame: (w: number, h: number) => { width: number; height: number } }) => {
            const f = input.frame(544, 256);
            return { url: 'data:image/png;base64,iVBORw0KGgo=', data: {}, width: f.width, height: f.height, fromWidth: 544, fromHeight: 256 };
        }),
    };
});
const bin: Array<Record<string, unknown>> = [asset];
vi.mock('@/lib/bin-store', async (orig) => ({ ...(await orig<object>()), readBinAssets: () => bin }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: (k: string) => getMedia(k) }));
vi.mock('@/lib/bin-media', async (orig) => ({ ...(await orig<object>()), putMediaToBin: (b: Blob, m: Record<string, unknown>) => putMediaToBin(b, m) }));

import * as actions from '@/lib/image-tools/picture-actions';
import { EXPAND_RATIOS, EXPAND_PLACES, placeForRatio, shapeWords } from '@/lib/image-tools/expand-frame';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { endADMove } from '@/lib/undo/ad-step-undo';
import { useProjectStore } from '@/stores/project-store';

const { frameFromPlace } = actions;
const frame = (w: number, h: number, r: string, p?: (typeof EXPAND_PLACES)[number]) => frameFromPlace(w, h, r, placeForRatio(w, h, r, p));
const run = (args: Record<string, unknown>) => getADTool('expandPicture')!.run(args, {} as never);

beforeEach(() => {
    vi.clearAllMocks();
    endADMove();
    bin.splice(0, bin.length, asset);
    useProjectStore.setState({ project: { id: 'p1', binAssets: [asset] } as never });
});

describe('1 · the editor\'s ratio math (grow only, never crop)', () => {
    it('544×256 → 16:9: exact 16:9 frame, original full size and centred (top + bottom added)', () => {
        const f = frame(544, 256, '16:9');
        expect(f).toEqual({ width: 544, height: 306, x: 0, y: 25, ratio: '16:9', exact: true });
        expect(f.width * 9).toBe(f.height * 16);
    });
    it('a tall picture → 16:9 adds left + right; the height grows only to the next EXACT 16:9 size (AD-F4)', () => {
        const f = frame(576, 1024, '16:9');
        expect(f.height).toBe(1026); // 114 × 9: the smallest exact 16:9 that holds 576×1024 (was 1821×1024 = 1.778, not 16:9)
        expect(f.width).toBe(1824); // 114 × 16
        expect(Math.abs(f.x - (1824 - 576) / 2)).toBeLessThanOrEqual(1); // centred (to the pixel)
        expect(f.y).toBe(1); // the 2 px the exact size adds are centred
    });
    it('a very wide picture → 16:9 adds top + bottom; the width grows only to the next exact 16:9 size', () => {
        const f = frame(3000, 1000, '16:9');
        expect(f).toMatchObject({ width: 3008, height: 1692, x: 4 });
        expect(f.y).toBe(346);
        expect(f.width * 9).toBe(f.height * 16);
    });
    it('never crops, for every ratio and odd sizes (the original always fits inside)', () => {
        for (const r of EXPAND_RATIOS) for (const [w, h] of [[544, 256], [577, 1023], [1001, 999], [33, 1700], [1700, 33], [512, 512]]) {
            for (const p of EXPAND_PLACES) {
                const f = frame(w, h, r, p);
                expect(f.width, `${w}x${h} ${r} ${p}`).toBeGreaterThanOrEqual(w);
                expect(f.height, `${w}x${h} ${r} ${p}`).toBeGreaterThanOrEqual(h);
                expect(f.x + w, `${w}x${h} ${r} ${p}`).toBeLessThanOrEqual(f.width);
                expect(f.y + h, `${w}x${h} ${r} ${p}`).toBeLessThanOrEqual(f.height);
                expect(f.x).toBeGreaterThanOrEqual(0); expect(f.y).toBeGreaterThanOrEqual(0);
            }
        }
    });
    it('place = where the original sits (left → new space on the right; bottom → new space on top)', () => {
        expect(frame(576, 1024, '16:9', 'left')).toMatchObject({ x: 0, y: 1 });
        expect(frame(576, 1024, '16:9', 'right')).toMatchObject({ x: 1824 - 576 });
        expect(frame(544, 256, '16:9', 'top')).toMatchObject({ y: 0 });
        expect(frame(544, 256, '16:9', 'bottom')).toMatchObject({ y: 50 });
    });
    it('the shape words: the ratio when it matches, the honest shape when it does not', () => {
        expect(shapeWords(1024, 576, '16:9')).toBe('16:9');
        expect(shapeWords(544, 256, '16:9')).toMatch(/not 16:9.*2\.13:1/);
    });
});

describe('2 · the AD tool takes a target shape', () => {
    it('ratio 16:9 on the 544×256 picture → the editor frame, and the reply says the size AND the shape', async () => {
        const out = await run({ binId: 'bin-logo', ratio: '16:9', prompt: 'solid black' });
        expect(out.ok, out.message).toBe(true);
        const input = vi.mocked(actions.expandPicture).mock.calls[0][0];
        expect(input.frame(544, 256)).toEqual({ width: 544, height: 306, x: 0, y: 25, ratio: '16:9', exact: true });
        expect(input.prompt).toBe('solid black');
        expect(out.message).toContain('544×306, 16:9');
    });
    it('the ratio param offers exactly the editor\'s list; place offers center/left/right/top/bottom', () => {
        const ps = getADTool('expandPicture')!.params;
        expect(ps.find((p) => p.id === 'ratio')!.options).toBe(EXPAND_RATIOS);
        expect(ps.find((p) => p.id === 'place')!.options).toBe(EXPAND_PLACES);
    });
    it('ratio + per-side sizes together → a loud error asking for one or the other; nothing runs', async () => {
        const out = await run({ binId: 'bin-logo', ratio: '16:9', left: 100 });
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/either a shape \(ratio "16:9"\) or sizes per side/i);
        expect(actions.expandPicture).not.toHaveBeenCalled();
    });
    it('an unknown ratio or place is refused with the real list', async () => {
        expect((await run({ binId: 'bin-logo', ratio: '21:9' })).message).toMatch(/16:9, 9:16, 1:1, 4:3, 3:4/);
        expect((await run({ binId: 'bin-logo', ratio: '16:9', place: 'middle' })).message).toMatch(/center, left, right, top, bottom/);
        expect(actions.expandPicture).not.toHaveBeenCalled();
    });
    it('a picture already that shape → said plainly before anything is spent', async () => {
        vi.mocked(actions.expandPicture).mockImplementationOnce(async (input) => { input.frame(1024, 576); throw new Error('unreachable'); });
        const out = await run({ binId: 'bin-logo', ratio: '16:9' });
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/already 16:9 \(1024×576\)/);
    });
    it('the per-side door still works and still says the size', async () => {
        const out = await run({ binId: 'bin-logo', left: 100 });
        expect(out.ok, out.message).toBe(true);
        expect(out.message).toContain('544×256 → 644×256: added 100 px of width (on the left)');
    });
});

describe('4 · listBin says a still\'s size from what the asset carries (a recipe size is never decoded)', () => {
    it('a still made by a picture tool shows WxH; one whose file can\'t be read says so (AD-F13), never a blank', async () => {
        const made = { ...asset, id: 'bin-made', mediaKey: 'ad-gen:p1:x', label: 'Expand of Logo', lineage: { recipe: { tool: 'expandPicture', params: { ratio: '16:9', width: 544, height: 306 }, engine: 'fal', timestamp: 1 } } };
        bin.splice(0, bin.length, asset, made);
        useProjectStore.setState({ project: { id: 'p1', binAssets: [asset, made] } as never });
        const out = await getADTool('listBin')!.run({ kind: 'still' }, {} as never);
        expect(out.ok, out.message).toBe(true);
        const lines: string[] = out.message.split('\n');
        expect(lines.find((l) => l.includes('[id bin-made]'))).toContain('(544x306, ');
        expect(lines.find((l) => l.includes('[id bin-logo]'))).not.toMatch(/\d+x\d+/);
        expect(lines.find((l) => l.includes('[id bin-logo]'))).toContain("couldn't read the file");
    });
});

describe('3 · one action, two doors: the editor uses the same list and helper', () => {
    const editor = readFileSync(join(__dirname, '..', 'components', 'ImageEditLightbox.tsx'), 'utf8');
    it('imports EXPAND_RATIOS + placeForRatio + frameFromPlace from picture-actions and keeps no private list', () => {
        expect(editor).toMatch(/import \{[^}]*\bEXPAND_RATIOS\b[^}]*\} from '@\/lib\/image-tools\/picture-actions'/);
        expect(editor).toMatch(/import \{[^}]*\bplaceForRatio\b[^}]*\} from '@\/lib\/image-tools\/picture-actions'/);
        expect(editor).toContain('frameFromPlace(w, h, expandRatio, place)');
        expect(editor).toContain('placeForRatio(naturalDims.w, naturalDims.h, expandRatio)');
        expect(editor).not.toMatch(/'16:9' \| '9:16' \| '1:1' \| '4:3' \| '3:4'/);
        expect(editor).not.toMatch(/\['16:9', '9:16', '1:1', '4:3', '3:4'\]/);
        expect(actions.EXPAND_RATIOS).toBe(EXPAND_RATIOS);
        expect(actions.placeForRatio).toBe(placeForRatio);
    });
});

describe('5 · hole #42: the AD door passes the editor\'s "all round" choice', () => {
    it('allRound "20%" → the SAME frameAllRound frame the editor uses; equal margins; reply says all round', async () => {
        const out = await run({ binId: 'bin-logo', allRound: '20%', prompt: 'solid black' });
        expect(out.ok, out.message).toBe(true);
        const input = vi.mocked(actions.expandPicture).mock.calls[0][0];
        const f = input.frame(544, 256);
        expect(f).toEqual(actions.frameAllRound(544, 256, '20%'));
        expect(f).toMatchObject({ width: 762, height: 358, x: 109, y: 51 });
        expect(input.prompt).toBe('solid black');
        expect(out.message).toContain('544×256 → 762×358 (20% more space all round): added 218 px of width (109 on the left, 109 on the right) and 102 px of height (51 on top, 51 at the bottom)');
        expect(putMediaToBin.mock.calls[0][1]).toMatchObject({ lineage: { recipe: { params: expect.objectContaining({ allRound: '20%' }) } } });
    });
    it('the param is offered and the ask names it', () => {
        const tool = getADTool('expandPicture')!;
        expect(tool.params.find((p) => p.id === 'allRound')).toBeTruthy();
        expect(tool.ask!({ binId: 'bin-logo', allRound: '15' }, {} as never)).toMatch(/15% more space all round/);
    });
    it('allRound with ratio, sides or place → loud error; a bad percent → its plain reason; nothing runs', async () => {
        expect((await run({ binId: 'bin-logo', allRound: '20%', ratio: '16:9' })).message).toMatch(/only one of/i);
        expect((await run({ binId: 'bin-logo', allRound: '20%', left: 10 })).message).toMatch(/only one of/i);
        expect((await run({ binId: 'bin-logo', allRound: '20%', place: 'left' })).message).toMatch(/centre/);
        expect((await run({ binId: 'bin-logo', allRound: '0' })).message).toMatch(/more than 0%/);
        expect((await run({ binId: 'bin-logo', allRound: '500%' })).message).toMatch(/up to 100%/);
        expect(actions.expandPicture).not.toHaveBeenCalled();
    });
});
