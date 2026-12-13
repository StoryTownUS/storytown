/* ═══════════════════════════════════════════════════════════════
   AD-T4b (also) · enhanceFace — the AD's door to the picture editor's Face tab (Face Enhancement).
   Live test ★1 (2026-11-06): "clean up the face, natural and sharper, don't change who they are" →
   the AD said Face Enhancement twice, then ran upscalePicture 2x + face refine (3584×4800): it had no
   door to the editor's Face tool. The editor's Face tab is its own tool (capability 'image-edit',
   the Model menu for that job), so the AD gets its own costly tool calling the SAME function.
   1. The shared run (facePicture) sends what the editor's Face tab sent.
   2. The AD tool: ask-first, costly, a NEW Bin still, original untouched, same size; the real reason on a fail.
   3. One action, two doors: the editor's Face tab calls facePicture (no private request left).
   4. Honesty: "I can't retouch the face from here" names enhanceFace.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// MONEY-GRID: these tests use fake engine ids (not in the grid) — the grid gate itself is pinned in money-grid-guards.test.ts.
vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'k' }) }));

const asset = { id: 'bin-maya', mediaKey: 'upload:p1:maya', label: 'Maya portrait', type: 'gen', createdAt: 1 };
const putMediaToBin = vi.fn(async (_blob: Blob, _meta: Record<string, unknown>) => 'bin-new');
const getMedia = vi.fn(async (_key: string): Promise<Blob | null> => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
const FACE_ENGINE = { providerId: 'fal-face-enhance', modelId: 'face-enhancement', modelName: 'Face Enhancement' };
const pictureEngine = vi.fn((_cap: string) => ({ engine: FACE_ENGINE, supportsMask: false, options: [FACE_ENGINE] }));
const facePicture = vi.fn(async (_input: { source: string; engine: unknown }) => ({ url: 'data:image/png;base64,iVBORw0KGgo=', data: {} }));

vi.mock('@/lib/image-tools/picture-actions', async (orig) => {
    const real = await orig<typeof import('@/lib/image-tools/picture-actions')>();
    return { ...real, pictureEngine: (c: string) => pictureEngine(c), facePicture: (i: { source: string; engine: unknown }) => facePicture(i), realFacePicture: real.facePicture };
});
vi.mock('@/lib/bin-store', async (orig) => ({ ...(await orig<object>()), readBinAssets: () => [asset] }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: (k: string) => getMedia(k) }));
vi.mock('@/lib/bin-media', async (orig) => ({ ...(await orig<object>()), putMediaToBin: (b: Blob, m: Record<string, unknown>) => putMediaToBin(b, m) }));

import * as actions from '@/lib/image-tools/picture-actions';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { cantClaimOf } from '@/lib/assistant-director/ad-honesty';
import { MEDIA_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { endADMove } from '@/lib/undo/ad-step-undo';
import { useProjectStore } from '@/stores/project-store';

const run = (args: Record<string, unknown>) => getADTool('enhanceFace')!.run(args, {} as never);

beforeEach(() => {
    vi.clearAllMocks();
    endADMove();
    useProjectStore.setState({ project: { id: 'p1', binAssets: [asset] } as never });
});

describe('1 · the shared run sends what the editor\'s Face tab sent', () => {
    let bodies: Array<Record<string, any>> = [];
    beforeEach(() => {
        bodies = [];
        vi.stubGlobal('Image', class { naturalWidth = 1000; naturalHeight = 1200; onload?: () => void; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
    });
    afterEach(() => { vi.unstubAllGlobals(); });
    const real = () => (actions as unknown as { realFacePicture: typeof actions.facePicture }).realFacePicture;

    it('image-edit, no prompt, the picked engine as preferredProvider, the user\'s keys', async () => {
        vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return { ok: true, status: 200, json: async () => ({ cdnUrl: 'https://cdn.example/f.png' }) } as Response; }));
        const out = await real()({ source: 'data:image/png;base64,iVBORw0KGgo=', engine: FACE_ENGINE as never });
        expect(out.url).toBe('https://cdn.example/f.png');
        expect(bodies[0].request).toMatchObject({ type: 'image', capability: 'image-edit', prompt: '' });
        expect(bodies[0].preferredProvider).toBe('fal-face-enhance');
        expect(bodies[0].providerKeys).toEqual({ falKey: 'k' });
    });
    it('a failed answer keeps the provider\'s own reason (on .detail, which the AD tool quotes)', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 402, json: async () => ({ error: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.' }) } as Response)));
        const err = await real()({ source: 'data:image/png;base64,iVBORw0KGgo=', engine: FACE_ENGINE as never }).catch((e: unknown) => e as { message: string; detail?: string });
        expect(err.message).toMatch(/^Face detail failed/);
        expect(err.detail).toMatch(/credits/i);
    });
    it('an answer with no picture is a loud error', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) } as Response)));
        await expect(real()({ source: 'data:image/png;base64,iVBORw0KGgo=', engine: FACE_ENGINE as never })).rejects.toThrow(/Face detail returned no image data/);
    });
});

describe('2 · the AD tool', () => {
    it('is costly + ask-first, in the muybridge area, and on the media-check list (5-list rule)', () => {
        const t = getADTool('enhanceFace')!;
        expect(t.classification).toBe('costly');
        expect(t.area).toBe('muybridge');
        expect(t.ask!({ binId: 'bin-maya' })).toMatch(/spends money/);
        expect(MEDIA_CHECKED.has('enhanceFace')).toBe(true);
        expect(t.description).toMatch(/Face/);
        // AD-F2: it must NOT promise "same size" (some face models change it); the reply reports the real size.
        expect(t.description).not.toMatch(/keeps the size/i);
        expect(t.description).toMatch(/real size/i);
    });
    it('is appended AFTER every shipped tool (registry order stays for the provider cache)', () => {
        // AD-T6 appended listProjects, createProject, openProject, deleteScene after it (newer tools always go last).
        expect(AD_TOOLS[AD_TOOLS.length - 152].key).toBe('enhanceFace'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); AD-F9 appended showBinItem + renameBinItem; GRID 4e listModels; TOOLS-G3 readToolEngines + TOOLS-D2 +2; TOOLS-H4 +4; REPORTS-C +1; TOOLS-AD5 +1; TOOLS-AD6 +1 ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
    });
    it('runs the Face job with the editor\'s Face pick and saves a NEW still; the original is untouched', async () => {
        const out = await run({ binId: 'bin-maya' });
        expect(out.ok, out.message).toBe(true);
        expect(pictureEngine).toHaveBeenCalledWith('image-edit');
        expect(facePicture).toHaveBeenCalledTimes(1);
        expect(facePicture.mock.calls[0][0].engine).toBe(FACE_ENGINE);
        expect(putMediaToBin).toHaveBeenCalledTimes(1);
        const meta = putMediaToBin.mock.calls[0][1] as { lineage: { sourceAssetId: string; modifier: string } };
        expect(meta.lineage).toMatchObject({ sourceAssetId: 'bin-maya', modifier: 'enhanceFace' });
        expect(out.message).toMatch(/Face Enhancement/);
        expect(out.message).toMatch(/original .*untouched|stays as it is/i);
    });
    it('a failed run says the real reason', async () => {
        facePicture.mockRejectedValueOnce(new Error('Insufficient fal.ai credits. Add funds at fal.ai/dashboard.'));
        const out = await run({ binId: 'bin-maya' });
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/credits/);
        expect(putMediaToBin).not.toHaveBeenCalled();
    });
});

describe('3 · one action, two doors', () => {
    it('the editor\'s Face tab calls facePicture (no private image-edit request left)', () => {
        const src = readFileSync(join(__dirname, '..', 'components', 'ImageEditLightbox.tsx'), 'utf8');
        expect(src).toMatch(/import \{[^}]*\bfacePicture\b[^}]*\} from '@\/lib\/image-tools\/picture-actions'/);
        expect(src).toMatch(/await facePicture\(/);
        expect(src).not.toMatch(/capability: 'image-edit', prompt: ''/);
    });
});

describe('4 · honesty: a false "can\'t" about the face names the door', () => {
    it('face retouch denials → enhanceFace', () => {
        expect(cantClaimOf("I can't retouch the face from here.")?.key).toBe('enhanceFace');
        expect(cantClaimOf("I'm not able to clean up her face.")?.key).toBe('enhanceFace');
        expect(cantClaimOf("Face Enhancement isn't available on this page.")?.key).toBe('enhanceFace');
    });
    it('the other picture rows are unchanged', () => {
        expect(cantClaimOf("I can't retouch the picture here.")?.key).toBe('editShotPictureArea');
        expect(cantClaimOf("I can't upscale this picture.")?.key).toBe('upscalePicture');
        // AD-T3's live miss names Face Enhancement as the ONLY edit: the denied door is the other edits.
        expect(cantClaimOf('The only direct picture edit available is Face Enhancement.')?.key).toBe('editShotPictureArea');
    });
    it('a tried face run reports a real result, not a missing tool', () => {
        expect(cantClaimOf("I can't retouch the face from here.", [{ tool: 'enhanceFace', ok: false, message: 'x' } as never])).toBeUndefined();
    });
});
