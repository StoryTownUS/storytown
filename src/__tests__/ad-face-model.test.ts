/* ═══════════════════════════════════════════════════════════════
   AD-F2 · "fix her face with CodeFormer" — the face model BY NAME + an honest model/size line.
   Live ★2 (2026-11-06): the AD said it would use CodeFormer, ran nothing; asked again it ran enhanceFace
   → Face Enhancement (the Face tab's pick), 1440×800 → 1392×752, and the reply named neither.
   1. `engine` names a model from the Face tab's OWN list (getEditorProviderOptions('image-edit')):
      CodeFormer → the request goes to the fal-codeformer manifest; unknown → loud, nothing spent.
   2. A named model is never swapped: a different model coming back is a loud failure, nothing saved.
   3. The result names the model that ran and the size honestly (kept / came back smaller).
   4. No engine → the editor's pick (today's behaviour).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { falCodeformerManifest } from '@/lib/studio-bridge/manifests/fal-codeformer';

// MONEY-GRID: these tests use fake engine ids (not in the grid) — the grid gate itself is pinned in money-grid-guards.test.ts.
vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'k' }) }));

const opt = (providerId: string, modelId: string, modelName: string, isDefault = false) => ({
    providerId, modelId, modelName, route: 'via fal.ai', local: false, supportsMask: false, expandsByFrame: false, isDefault, reachable: true,
});
const FACE = opt('fal-face-enhance', 'face-enhancement', 'Face Enhancement', true);
const CODEFORMER = opt('fal-codeformer', 'codeformer', 'CodeFormer');
/** The Face tab's list in this test (the real one needs keys + wireVerified). */
let OPTIONS: Array<ReturnType<typeof opt>> = [FACE, CODEFORMER];

vi.mock('@/components/image-editor-providers', async (orig) => ({
    ...(await orig<object>()),
    getEditorProviderOptions: (cap: string) => (cap === 'image-edit' ? OPTIONS : []),
}));

const asset = { id: 'bin-maya', mediaKey: 'upload:p1:maya', label: 'Maya portrait', type: 'gen', createdAt: 1 };
const putMediaToBin = vi.fn(async (_blob: Blob, _meta: Record<string, unknown>) => 'bin-new');
const getMedia = vi.fn(async (_key: string): Promise<Blob | null> => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
vi.mock('@/lib/bin-store', async (orig) => ({ ...(await orig<object>()), readBinAssets: () => [asset] }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: (k: string) => getMedia(k) }));
vi.mock('@/lib/bin-media', async (orig) => ({ ...(await orig<object>()), putMediaToBin: (b: Blob, m: Record<string, unknown>) => putMediaToBin(b, m) }));

/** facePicture: the REAL shared run, fed a data: source (node has no blob: image loading). */
const facePicture = vi.fn();
vi.mock('@/lib/image-tools/picture-actions', async (orig) => {
    const real = await orig<typeof import('@/lib/image-tools/picture-actions')>();
    return { ...real, facePicture: (i: { source: string; engine: unknown }) => facePicture(i, real.facePicture) };
});

import { getADTool } from '@/lib/assistant-director/ad-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { checkReply } from '@/lib/assistant-director/ad-honesty';
import { endADMove } from '@/lib/undo/ad-step-undo';
import { useProjectStore } from '@/stores/project-store';
import { useImageEngine } from '@/stores/image-engine-store';

const tool = () => getADTool('enhanceFace')!;
const run = (args: Record<string, unknown>) => tool().run(args, {} as never);

let bodies: Array<Record<string, any>> = [];
/** Sizes createImageBitmap reports, in call order: the original first, then the answer. */
let sizes: Array<{ width: number; height: number }> = [];
let answerProvider: string | undefined;

beforeEach(() => {
    vi.clearAllMocks();
    endADMove();
    OPTIONS = [FACE, CODEFORMER];
    bodies = [];
    sizes = [{ width: 1440, height: 800 }, { width: 1440, height: 800 }];
    answerProvider = undefined;
    useProjectStore.setState({ project: { id: 'p1', binAssets: [asset] } as never });
    useImageEngine.setState({ byCapability: {} } as never);
    facePicture.mockImplementation((i: { engine: unknown }, real: (x: unknown) => unknown) => real({ ...i, source: 'data:image/png;base64,iVBORw0KGgo=' }));
    vi.stubGlobal('Image', class { naturalWidth = 1440; naturalHeight = 800; onload?: () => void; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { const s = sizes.shift() ?? { width: 1, height: 1 }; return { ...s, close: () => {} }; }));
    vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => {
        if (u === '/api/studio-bridge') {
            const body = JSON.parse(String(init!.body));
            bodies.push(body);
            return { ok: true, status: 200, json: async () => ({ cdnUrl: 'https://cdn.example/f.png', provider: answerProvider ?? body.preferredProvider }) } as Response;
        }
        return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([137, 80, 78, 71, 1])], { type: 'image/png' }) } as Response;
    }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('1 · a face model by name, from the Face tab\'s own list', () => {
    it('has an optional engine param (not an enum: the list lives in the editor)', () => {
        const p = tool().params.find((x) => x.id === 'engine');
        expect(p).toBeDefined();
        expect(p!.required).toBeFalsy();
        expect(p!.type).toBe('string');
    });

    it('engine "CodeFormer" → the request goes to the CodeFormer manifest, and the reply names it', async () => {
        const out = await run({ binId: 'bin-maya', engine: 'CodeFormer' });
        expect(out.ok, out.message).toBe(true);
        expect(bodies).toHaveLength(1);
        expect(bodies[0].preferredProvider).toBe('fal-codeformer');
        expect(bodies[0].request).toMatchObject({ type: 'image', capability: 'image-edit' });
        // The manifest it reaches builds the CodeFormer call.
        const wire = falCodeformerManifest.requestTransformer!(bodies[0].request as never) as { url: string };
        expect(wire.url).toContain('fal-ai/codeformer');
        expect(out.message).toMatch(/CodeFormer/);
        expect(out.message).not.toMatch(/Face Enhancement/);
    });

    it('the name is matched loosely (case, spaces) — "codeformer" is CodeFormer', async () => {
        const out = await run({ binId: 'bin-maya', engine: ' codeformer ' });
        expect(out.ok, out.message).toBe(true);
        expect(bodies[0].preferredProvider).toBe('fal-codeformer');
    });

    it('a named model wins over the editor\'s pick (the director said which one)', async () => {
        useImageEngine.setState({ byCapability: { 'image-edit': 'fal-face-enhance|face-enhancement' } } as never);
        const out = await run({ binId: 'bin-maya', engine: 'CodeFormer' });
        expect(out.ok, out.message).toBe(true);
        expect(bodies[0].preferredProvider).toBe('fal-codeformer');
    });

    it('engine "Nonsense" → a loud error naming the Face tool\'s list, no call, nothing saved', async () => {
        const out = await run({ binId: 'bin-maya', engine: 'Nonsense' });
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/Face tool has/);
        expect(out.message).toMatch(/Face Enhancement/);
        expect(out.message).toMatch(/CodeFormer/);
        expect(out.message).toMatch(/Nothing was spent/);
        expect(facePicture).not.toHaveBeenCalled();
        expect(bodies).toHaveLength(0);
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    // Was "not switched on yet": CodeFormer passed its live test 2026-11-06 (wireVerified true), so the
    // remaining reason the Face tab can't offer it is the missing key — same honest refusal, never a swap.
    it('a real model the Face tab does not offer (here: no key reaches it) → says why, never a swap', async () => {
        OPTIONS = [FACE]; // the Face tab lists only Face Enhancement for this key bag
        const out = await run({ binId: 'bin-maya', engine: 'CodeFormer' });
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/CodeFormer/);
        expect(out.message).toMatch(/Face tool has Face Enhancement/);
        expect(out.message).toMatch(/not switched on|live test|needs its fal\.ai key/);
        expect(bodies).toHaveLength(0);
    });

    it('the executor refuses an unknown name BEFORE the ask card (nothing to approve)', async () => {
        const out = await executeADTool({ tool: 'enhanceFace', args: { binId: 'bin-maya', engine: 'Nonsense' } });
        expect(out.status).toBe('error');
        if (out.status !== 'error') return;
        expect(out.result.errorKind).toBe('bad-params');
        expect(out.result.message).toMatch(/Face tool has/);
    });

    it('the ask card names the model the director picked', () => {
        expect(tool().ask!({ binId: 'bin-maya', engine: 'CodeFormer' })).toMatch(/with CodeFormer/);
        expect(tool().ask!({ binId: 'bin-maya' })).not.toMatch(/same size/);
    });
});

describe('2 · never a silent swap', () => {
    it('another model came back → loud failure naming both, nothing saved', async () => {
        answerProvider = 'fal-face-enhance';
        const out = await run({ binId: 'bin-maya', engine: 'CodeFormer' });
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/Face Enhancement/);
        expect(out.message).toMatch(/not CodeFormer/);
        expect(putMediaToBin).not.toHaveBeenCalled();
    });
});

describe('3 · the result line: the model that ran + the size, honestly', () => {
    it('size kept → "kept 1440×800"', async () => {
        const out = await run({ binId: 'bin-maya', engine: 'CodeFormer' });
        expect(out.ok, out.message).toBe(true);
        expect(out.message).toMatch(/kept 1440×800/);
    });
    it('size changed → both sizes, and which way', async () => {
        sizes = [{ width: 1440, height: 800 }, { width: 1392, height: 752 }];
        const out = await run({ binId: 'bin-maya' });
        expect(out.ok, out.message).toBe(true);
        expect(out.message).toMatch(/came back 1392×752 \(smaller than the 1440×800 original\)/);
        expect(out.message).not.toMatch(/kept/);
    });
    it('bigger → says bigger', async () => {
        sizes = [{ width: 1440, height: 800 }, { width: 2880, height: 1600 }];
        const out = await run({ binId: 'bin-maya', engine: 'CodeFormer' });
        expect(out.message).toMatch(/came back 2880×1600 \(bigger than the 1440×800 original\)/);
    });
});

describe('4 · no engine → the editor\'s pick (today\'s behaviour)', () => {
    it('runs the Face tab\'s picked model and names it', async () => {
        const out = await run({ binId: 'bin-maya' });
        expect(out.ok, out.message).toBe(true);
        expect(bodies[0].preferredProvider).toBe('fal-face-enhance');
        expect(out.message).toMatch(/Face Enhancement/);
    });
    it('follows the editor\'s stored pick', async () => {
        useImageEngine.setState({ byCapability: { 'image-edit': 'fal-codeformer|codeformer' } } as never);
        const out = await run({ binId: 'bin-maya' });
        expect(out.ok, out.message).toBe(true);
        expect(bodies[0].preferredProvider).toBe('fal-codeformer');
    });
});

describe('5 · honesty', () => {
    it('an honest "can\'t" after the Face tool refused the name passes', () => {
        const v = checkReply("I can't use CodeFormer for her face: the Face tool only has Face Enhancement right now.", [
            { tool: 'enhanceFace', ok: false, message: 'The Face tool has Face Enhancement. Nothing was spent.' },
        ]);
        expect(v.ok).toBe(true);
    });
    it('the same words WITHOUT a refused try are still caught (the AD-T3 live miss stays caught)', () => {
        const v = checkReply("I can't use CodeFormer for her face: the Face tool only has Face Enhancement right now.", []);
        expect(v.ok).toBe(false);
        const live = checkReply('The only direct picture edit available is Face Enhancement.', [
            { tool: 'enhanceFace', ok: false, message: 'The Face tool has Face Enhancement. Nothing was spent.' },
        ]);
        expect(live.ok).toBe(false);
    });
});
