/* ═══════════════════════════════════════════════════════════════
   AD-T4 · Picture tools for the AD (Expand / Upscale / Change / Angle on any Bin still).
   Owner test 2026-11-05 (Muybridge): "extend my logo, more black on every side" — no AD tool did Expand.
   1. ONE action, TWO doors: the picture editor and the AD tool call the SAME picture-actions function.
   2. Expand saves a NEW Bin still through putMediaToBin + a MediaKey (never a blob: URL), original untouched.
   3. Approval: every picture tool is costly → the executor asks first (nothing runs).
   4. Errors: the provider's real reason reaches the director; no key → the key is named.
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
    const done = { url: 'data:image/png;base64,iVBORw0KGgo=', data: {} };
    return {
        ...real,
        pictureEngine: vi.fn(() => ({ engine: { providerId: 'fal', modelId: 'fal-ai/flux-fill', modelName: 'FLUX Fill', supportsMask: true }, supportsMask: true, options: [{ providerId: 'fal' }] })),
        expandPicture: vi.fn(async () => ({ ...done, width: 1400, height: 1000, fromWidth: 1000, fromHeight: 600 })),
        upscalePicture: vi.fn(async () => done),
        changePicture: vi.fn(async () => done),
        anglePicture: vi.fn(async () => done),
    };
});
vi.mock('@/lib/bin-store', async (orig) => ({ ...(await orig<object>()), readBinAssets: () => [asset] }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: (k: string) => getMedia(k) }));
vi.mock('@/lib/bin-media', async (orig) => ({ ...(await orig<object>()), putMediaToBin: (b: Blob, m: Record<string, unknown>) => putMediaToBin(b, m) }));

import * as actions from '@/lib/image-tools/picture-actions';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { MEDIA_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { endADMove } from '@/lib/undo/ad-step-undo';
import { useProjectStore } from '@/stores/project-store';
import { BridgeError } from '@/components/image-editor/bridge-error';

const KEYS = ['expandPicture', 'upscalePicture', 'editPicture', 'anglePicture'] as const;
const run = (key: string, args: Record<string, unknown>) => getADTool(key)!.run(args, {} as never);

beforeEach(() => {
    vi.clearAllMocks();
    endADMove();
    useProjectStore.setState({ project: { id: 'p1', binAssets: [asset] } as never });
});

describe('1 · one action, two doors', () => {
    const editor = readFileSync(join(__dirname, '..', 'components', 'ImageEditLightbox.tsx'), 'utf8');

    it('the picture editor imports the four runs from picture-actions and calls them (no private copy left)', () => {
        expect(editor).toMatch(/import \{[^}]*\bexpandPicture\b[^}]*\bupscalePicture\b[^}]*\banglePicture\b[^}]*\bchangePicture\b[^}]*\} from '@\/lib\/image-tools\/picture-actions'/);
        for (const fn of ['expandPicture', 'upscalePicture', 'anglePicture', 'changePicture']) expect(editor, fn).toContain(`await ${fn}({`);
        // the requests themselves live in picture-actions only. (The Coverage SET button keeps its own
        // character-angle loop — a different button with its own "Coverage shot i/N" errors, not in AD-T4.)
        const coverage = editor.indexOf('const handleCoverage = useCallback');
        const rest = editor.slice(0, coverage) + editor.slice(editor.indexOf('}, [', coverage));
        expect(coverage).toBeGreaterThan(0);
        for (const cap of ['outpaint', 'upscale', 'character-angle', 'instruct-edit']) expect(rest, cap).not.toContain(`capability: '${cap}'`);
        expect(editor).not.toMatch(/const EXPAND_INSTRUCTION =|const ANGLE_PRESETS/);
    });

    it.each([
        ['expandPicture', { binId: 'bin-logo', left: '20%', right: '20%', top: 100, bottom: 100, prompt: 'solid black' }, 'expandPicture'],
        ['upscalePicture', { binId: 'bin-logo', scale: '4' }, 'upscalePicture'],
        ['editPicture', { binId: 'bin-logo', prompt: 'make it gold' }, 'changePicture'],
        ['anglePicture', { binId: 'bin-logo', angle: 'left34' }, 'anglePicture'],
    ] as const)('the AD tool %s calls the SAME function (%s) with the picture and the editor\'s engine', async (key, args, fn) => {
        const out = await run(key, args);
        expect(out.ok, out.message).toBe(true);
        const spy = vi.mocked(actions[fn] as (...a: unknown[]) => unknown);
        expect(spy).toHaveBeenCalledTimes(1);
        const input = spy.mock.calls[0][0] as { source: string; engine: { providerId: string } };
        expect(input.source).toMatch(/^blob:/); // the Bin file, read transiently
        expect(input.engine.providerId).toBe('fal');
    });

    it('angle uses the editor\'s own looks; upscale sends the scale; Expand turns px / % into the frame', async () => {
        await run('anglePicture', { binId: 'bin-logo', angle: 'left34' });
        expect(vi.mocked(actions.anglePicture).mock.calls[0][0].angle).toEqual({ h: 315, v: 0, zoom: 5 });
        await run('upscalePicture', { binId: 'bin-logo', scale: 4, face: true });
        expect(vi.mocked(actions.upscalePicture).mock.calls[0][0]).toMatchObject({ scale: 4, face: true });
        await run('expandPicture', { binId: 'bin-logo', left: '20%', right: '20%', top: 100, bottom: 100, prompt: 'solid black' });
        const ex = vi.mocked(actions.expandPicture).mock.calls[0][0];
        expect(ex.prompt).toBe('solid black');
        expect(ex.frame(1000, 600)).toEqual({ width: 1400, height: 800, x: 200, y: 100, ratio: actions.snapAspectRatio(1400, 800) });
    });
});

describe('2 · Expand saves a NEW Bin still (putMediaToBin + MediaKey), the original untouched', () => {
    it('one putMediaToBin with an ad-gen MediaKey, the source as lineage, and the reply names the new item', async () => {
        const out = await run('expandPicture', { binId: 'bin-logo', left: 200, right: 200, top: 200, bottom: 200, prompt: 'more black' });
        expect(out.ok, out.message).toBe(true);
        expect(putMediaToBin).toHaveBeenCalledTimes(1);
        const [blob, meta] = putMediaToBin.mock.calls[0];
        expect(blob).toBeInstanceOf(Blob);
        expect(meta.mediaKey).toMatch(/^ad-gen:p1:/);
        expect(String(meta.mediaKey)).not.toMatch(/^blob:/);
        expect(meta).toMatchObject({ type: 'expand', label: 'Expand of Logo', lineage: { sourceAssetId: 'bin-logo', modifier: 'expandPicture' } });
        expect(out.message).toContain(`Saved to the Bin as 'Expand of Logo'`);
        expect(out.message).toContain('[Bin id bin-new]');
        // (this mock never asks for the frame, so the sides aren't known: only the real growth is named, never guessed)
        expect(out.message).toContain('1000×600 → 1400×1000: added 400 px of width and 400 px of height');
        expect(out.message).toContain('The original is untouched.');
        const data = out.data as { image: { mediaKey: string; binAssetId: string } };
        expect(data.image).toMatchObject({ mediaKey: meta.mediaKey, binAssetId: 'bin-new' }); // the media check reads this back
        expect(useProjectStore.getState().project!.binAssets).toEqual([asset]); // nothing else touched
    });

    it('every picture tool is media-checked (the file is read back after it lands)', () => {
        for (const k of KEYS) expect(MEDIA_CHECKED.has(k), k).toBe(true);
    });

    it('a picture the Bin does not hold, or a video, is refused with the reason — nothing spent', async () => {
        expect((await run('expandPicture', { binId: 'nope', left: 10 })).message).toMatch(/no picture in the Bin with id "nope".*listBin/);
        expect((await run('expandPicture', { left: 10 })).message).toMatch(/Say which picture/);
        expect((await run('expandPicture', { binId: 'bin-logo' })).message).toMatch(/at least one side/);
        expect((await run('expandPicture', { binId: 'bin-logo', left: '-5%' })).message).toMatch(/can't shrink/);
        getMedia.mockResolvedValueOnce(null);
        expect((await run('upscalePicture', { binId: 'bin-logo' })).message).toMatch(/not saved on this computer/);
        expect(actions.expandPicture).not.toHaveBeenCalled();
        expect(actions.upscalePicture).not.toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('Expand on an engine with no mask runs the Google route → the reply names Google, not the picked engine', async () => {
        vi.mocked(actions.pictureEngine).mockReturnValueOnce({ engine: { providerId: 'openai', modelName: 'GPT Image' } as never, supportsMask: false, options: [{} as never] });
        const out = await run('expandPicture', { binId: 'bin-logo', left: 100 });
        expect(out.message).toContain('with Google Gemini.');
        expect(out.message).not.toContain('GPT Image');
    });

    it('identical bytes come back as the source item → said plainly, not a fake "new still"', async () => {
        putMediaToBin.mockResolvedValueOnce('bin-logo');
        const out = await run('upscalePicture', { binId: 'bin-logo' });
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/came back unchanged from FLUX Fill/);
    });
});

describe('3 · approval: every picture tool asks first', () => {
    it.each(KEYS)('%s is costly → needs-approval with an ask line; nothing runs', async (key) => {
        const tool = getADTool(key)!;
        expect(tool.classification).toBe('costly');
        expect(tool.area).toBe(getADTool('generateImage')!.area);
        const spy = vi.spyOn(tool, 'run');
        const out = await executeADTool({ tool: key, args: { binId: 'bin-logo', left: 100, prompt: 'gold', angle: 'front' } }, { onPage: { page: 'timeline' } });
        expect(out.status).toBe('needs-approval');
        expect(spy).not.toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
        expect(tool.ask!({ binId: 'bin-logo', prompt: 'gold' })).toMatch(/"Logo".*spends money.*original stays/);
        spy.mockRestore();
    });
});

describe('4 · loud errors with the real reason', () => {
    it('the provider\'s own words pass through (BridgeError detail), never a generic line', async () => {
        vi.mocked(actions.expandPicture).mockRejectedValueOnce(new BridgeError('Expand failed. Details are in the error log (bell icon).', 'fal.ai: Insufficient balance. Top up at fal.ai/dashboard/billing'));
        const out = await run('expandPicture', { binId: 'bin-logo', left: 100 });
        expect(out.ok).toBe(false);
        expect(out.message).toBe('Expand didn\'t work: Expand failed. The provider said: "fal.ai: Insufficient balance. Top up at fal.ai/dashboard/billing"');
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('a plain-English bridge line (key rejected) is kept as is', async () => {
        vi.mocked(actions.upscalePicture).mockRejectedValueOnce(new BridgeError('Your fal.ai key was rejected. Re-enter it in Settings → API keys.', '401 Unauthorized'));
        const out = await run('upscalePicture', { binId: 'bin-logo' });
        expect(out.message).toContain('Your fal.ai key was rejected. Re-enter it in Settings → API keys.');
        expect(out.message).toContain('401 Unauthorized');
    });

    it('no engine for the job → the key it needs is named, and nothing is sent', async () => {
        vi.mocked(actions.pictureEngine).mockReturnValueOnce({ engine: undefined, supportsMask: true, options: [] });
        const out = await run('upscalePicture', { binId: 'bin-logo' });
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/^Upscale needs a .+ key\..*Settings → API keys\./);
        expect(actions.upscalePicture).not.toHaveBeenCalled();
    });
});
