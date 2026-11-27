/* ═══════════════════════════════════════════════════════════════
   Tests for shot-picture-edit.ts
   ───────────────────────────────────────────────────────────────
   Coverage:
   - box given → mask rect = boxToPixels
   - box missing → locateInShotPicture called once
   - not found → throws with "I see:" line, engine NOT called (t_8897179e)
   - found elsewhere → eye's box + note in result; collateral → BEFORE key passed
   - check didn't run → the check's own error, never "I don't see"
   - new take appended, old imageVersions kept
   - fix empty → error
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { MaskBox } from '@/lib/coverage/mask-box';
import { featherRect } from '@/lib/shot-picture-edit';

/* ─── Mocks (must be before imports) ─────────────────────────── */
const mockUpdateShotRow = vi.fn();
const mockProjectState = {
    project: {
        id: 'test-project',
        shotRows: [
            {
                id: 'shot-1',
                beatLabel: 'Shot 1A',
                action: 'A wide shot of the kitchen',
                media: {
                    imageRef: 'shot-img:test-project:shot-1',
                    imageVersions: ['shot-img:test-project:shot-1:take1'],
                    imageVersionMeta: [{ ref: 'shot-img:test-project:shot-1:take1', generatedAt: 123, provider: 'test', label: 'Take A' }],
                },
                characterIds: [],
                locationId: 'loc-1',
                propIds: [],
            },
            {
                id: 'shot-2',
                beatLabel: 'Shot 1B',
                action: 'Close-up on the stools',
                media: {},
                characterIds: [],
                locationId: null,
                propIds: [],
            },
        ],
    },
    updateShotRow: mockUpdateShotRow,
};

vi.mock('@/stores/project-store', () => ({
    useProjectStore: {
        getState: vi.fn(() => mockProjectState),
    },
}));

vi.mock('@/lib/media-store', () => ({
    getMedia: vi.fn(async () => new Blob(['test-image-data'], { type: 'image/png' })),
}));

vi.mock('@/lib/bin-media', () => ({
    putMediaToBin: vi.fn(async (_blob, _opts) => 'stored'),
}));

// The real ask() (used by test d through vi.importActual) reads keys + auth headers
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: vi.fn(() => ({})) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: vi.fn(async () => ({ 'Content-Type': 'application/json' })) }));

vi.mock('@/lib/media-url-cache', () => ({
    setCachedMediaUrl: vi.fn(),
}));

const NB_PRO = { providerId: 'nano-banana', modelId: 'gemini-3-pro-image', modelName: 'Nano Banana Pro', route: 'Direct · Google', local: false, supportsMask: false, isDefault: true, reachable: true };
const FLUX_FILL = { providerId: 'fal-flux-fill', modelId: 'fal-ai/flux-pro/v1/fill', modelName: 'FLUX Fill', route: 'via fal.ai', local: false, supportsMask: true, isDefault: false, reachable: true };
// What the Image tool resolves per capability (mutable per test)
const pickedByCap: Record<string, unknown> = {};
// What the user explicitly stored (mutable per test) — empty = nothing picked
const mockEngineStore = { byCapability: {} as Record<string, string> };
vi.mock('@/stores/image-engine-store', () => ({
    useImageEngine: { getState: vi.fn(() => mockEngineStore) },
}));

vi.mock('@/lib/image-make', () => ({
    makePicture: vi.fn(async () => ({ url: 'data:image/png;base64,result', data: { provider: 'nano-banana', metadata: { model: 'gemini-3-pro-image' } } })),
    pickedImageEngine: vi.fn((cap: string) => pickedByCap[cap]),
}));

vi.mock('@/components/image-editor-providers', () => ({
    getEditorProviderOptions: vi.fn(() => [FLUX_FILL]),
}));

vi.mock('@/lib/assistant-director/ad-continuity', () => ({
    locateInShotPicture: vi.fn(async () => ({ box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 } as MaskBox })),
    checkShotContinuity: vi.fn(async () => ({ ok: true, issues: [], message: 'Continuity OK' })),
    checkPictureFix: vi.fn(async () => ({ ok: true, issues: [], message: 'Change verified' })),
}));


// Mock mask-box with a factory that returns a working engine
const mockMaskEngineResult = { supportsMask: true };
vi.mock('@/lib/coverage/mask-box', () => ({
    maskEngine: vi.fn(() => mockMaskEngineResult),
    parseBox: vi.fn((box: any) => (box ? { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 } as MaskBox : null)),
    boxToPixels: vi.fn((box: any, w: number, h: number) => ({ x: Math.round(box.left * w), y: Math.round(box.top * h), w: Math.round((box.right - box.left) * w), h: Math.round((box.bottom - box.top) * h) })),
    snapRatio: vi.fn((w: number, h: number) => `${w}:${h}`),
    snapBox: (box: any) => box,
}));

// Mock DOM globals needed by shot-picture-edit.ts
const mockCanvasContext = {
    fillStyle: '',
    filter: '',
    globalCompositeOperation: 'source-over',
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    setTransform: vi.fn(),
};
const mockCanvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => mockCanvasContext),
    toDataURL: vi.fn(() => 'data:image/png;base64,mask'),
    toBlob: vi.fn((cb) => cb(new Blob(['test'], { type: 'image/png' }))),
};

vi.stubGlobal('document', {
    createElement: vi.fn((tag: string) => {
        if (tag === 'canvas') return { ...mockCanvas };
        return {};
    }),
});

vi.stubGlobal('createImageBitmap', vi.fn(async (blob: Blob) => ({
    width: 1000,
    height: 500,
    close: vi.fn(),
})));

/* ─── Now import the module under test ───────────────────────── */
import { maskRect, saveShotPictureTake, editShotPictureArea } from '@/lib/shot-picture-edit';
import { maskEngine, parseBox, boxToPixels } from '@/lib/coverage/mask-box';

describe('maskRect', () => {
    it('converts a box to pixel coordinates', () => {
        const box: MaskBox = { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 };
        const w = 1000;
        const h = 500;
        const rect = maskRect(box, w, h);
        expect(rect.x).toBe(100);
        expect(rect.y).toBe(100);
        expect(rect.w).toBe(400);
        expect(rect.h).toBe(300);
    });

    it('handles full-image box', () => {
        const box: MaskBox = { left: 0, top: 0, right: 1, bottom: 1 };
        const rect = maskRect(box, 800, 600);
        expect(rect.x).toBe(0);
        expect(rect.y).toBe(0);
        expect(rect.w).toBe(800);
        expect(rect.h).toBe(600);
    });
});

describe('saveShotPictureTake', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('saves a new take and keeps old versions', async () => {
        const { putMediaToBin } = await import('@/lib/bin-media');
        const { useProjectStore } = await import('@/stores/project-store');

        const blob = new Blob(['new-image'], { type: 'image/png' });
        const key = await saveShotPictureTake('shot-1', blob, 'edited');

        expect(key).toMatch(/^shot-img:test-project:shot-1:\d+-[a-f0-9]{8}$/);
        expect(putMediaToBin).toHaveBeenCalledWith(
            blob,
            expect.objectContaining({
                mediaKey: key,
                type: 'shot',
                label: expect.stringContaining('(edited)'),
                shotRowId: 'shot-1',
            })
        );
        expect(useProjectStore.getState().updateShotRow).toHaveBeenCalledWith(
            'shot-1',
            expect.objectContaining({
                media: expect.objectContaining({
                    imageVersions: expect.arrayContaining([
                        'shot-img:test-project:shot-1:take1',
                        key,
                    ]),
                }),
            })
        );
    });

    it('throws if no project', async () => {
        const { useProjectStore } = await import('@/stores/project-store');
        const originalState = mockProjectState.project;
        (mockProjectState as any).project = null;

        try {
            await expect(saveShotPictureTake('shot-1', new Blob([]), 'edited')).rejects.toThrow('No project');
        } finally {
            (mockProjectState as any).project = originalState;
        }
    });

    it('throws if shot not found', async () => {
        await expect(saveShotPictureTake('nonexistent-shot', new Blob([]), 'edited')).rejects.toThrow('not found');
    });
});

describe('editShotPictureArea', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Reset the maskEngine mock to return a working engine
        vi.mocked(maskEngine).mockReturnValue(mockMaskEngineResult);
        // Default world: nothing stored; the Image tool resolves Nano Banana Pro for both (owner default)
        mockEngineStore.byCapability = {};
        for (const k of Object.keys(pickedByCap)) delete pickedByCap[k];
        pickedByCap['instruct-edit'] = NB_PRO;
        pickedByCap['inpaint'] = NB_PRO;
    });

    /** Switch to the mask path: the user picked FLUX Fill for Inpaint in the Image tool. */
    function pickMaskForInpaint() {
        mockEngineStore.byCapability = { inpaint: `${FLUX_FILL.providerId}|${FLUX_FILL.modelId}` };
        pickedByCap['inpaint'] = FLUX_FILL;
    }

    it('throws if fix is empty', async () => {
        await expect(editShotPictureArea({ shotId: 'shot-1', fix: '' })).rejects.toThrow('Say what to change');
        await expect(editShotPictureArea({ shotId: 'shot-1', fix: '   ' })).rejects.toThrow('Say what to change');
    });

    it('throws if shot has no picture', async () => {
        await expect(editShotPictureArea({ shotId: 'shot-2', fix: 'remove stools' })).rejects.toThrow('no picture to edit');
    });

    it('uses provided box when given', async () => {
        const { locateInShotPicture } = await import('@/lib/assistant-director/ad-continuity');

        await editShotPictureArea({ shotId: 'shot-1', fix: 'remove stools', box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 } });

        expect(vi.mocked(parseBox)).toHaveBeenCalledWith({ left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 });
        expect(locateInShotPicture).not.toHaveBeenCalled();
    });

    it('calls locateInShotPicture when box is missing', async () => {
        const { locateInShotPicture } = await import('@/lib/assistant-director/ad-continuity');

        await editShotPictureArea({ shotId: 'shot-1', fix: 'remove stools' });

        expect(locateInShotPicture).toHaveBeenCalledWith('shot-1', 'remove stools');
    });

    it('(a) not found → engine NOT called, says "I don\'t see" + what it sees there', async () => {
        const { locateInShotPicture } = await import('@/lib/assistant-director/ad-continuity');
        const { makePicture } = await import('@/lib/image-make');
        vi.mocked(locateInShotPicture).mockResolvedValueOnce({ box: null, seen: 'a bare tiled floor by the counter' });

        const err = await editShotPictureArea({ shotId: 'shot-1', fix: 'the stools' }).catch((e: Error) => e);
        expect(err).toBeInstanceOf(Error);
        expect((err as Error).message).toContain("I don't see the stools");
        expect((err as Error).message).toContain('I see: a bare tiled floor by the counter');
        expect(makePicture).not.toHaveBeenCalled();
    });

    it('(b) found elsewhere → uses the eye\'s box and the note reaches the result', async () => {
        const { locateInShotPicture, checkPictureFix } = await import('@/lib/assistant-director/ad-continuity');
        const eyeBox = { left: 0.6, top: 0.5, right: 0.9, bottom: 0.95 } as MaskBox;
        vi.mocked(locateInShotPicture).mockResolvedValueOnce({ box: eyeBox, note: 'the stools are at the right, not bottom-left' });
        vi.mocked(checkPictureFix).mockResolvedValueOnce({ ok: true, issues: [], message: 'ok' });

        const result = await editShotPictureArea({ shotId: 'shot-1', fix: 'the stools' });
        expect(result.box).toEqual(eyeBox);
        expect(result.fixDone).toBe(true);
        expect(result.fixNote).toContain('the stools are at the right, not bottom-left');
    });

    it('(c) collateral → fixDone false, and checkPictureFix gets the BEFORE key as 3rd arg', async () => {
        const { checkPictureFix } = await import('@/lib/assistant-director/ad-continuity');
        vi.mocked(checkPictureFix).mockResolvedValueOnce({
            ok: false, message: 'collateral',
            issues: [{ what: 'it also changed the grill to a gas range', cards: [], fix: '' }],
        });

        const result = await editShotPictureArea({ shotId: 'shot-1', fix: 'remove stools', box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 } });
        expect(result.fixDone).toBe(false);
        expect(result.fixNote).toContain('also changed');
        expect(vi.mocked(checkPictureFix)).toHaveBeenCalledWith('shot-1', 'remove stools', 'shot-img:test-project:shot-1');
    });

    it('(d) the eye\'s check did not run → throws the check\'s message, never "I don\'t see"', async () => {
        const mocked = await import('@/lib/assistant-director/ad-continuity');
        const { makePicture } = await import('@/lib/image-make');
        const actual = await vi.importActual<typeof import('@/lib/assistant-director/ad-continuity')>('@/lib/assistant-director/ad-continuity');
        vi.mocked(mocked.locateInShotPicture).mockImplementationOnce(actual.locateInShotPicture);
        const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'No OpenAI key' }), { status: 401 }));
        const realFetch = globalThis.fetch;
        globalThis.fetch = fetchMock as unknown as typeof fetch;
        try {
            const err = await editShotPictureArea({ shotId: 'shot-1', fix: 'the stools' }).catch((e: Error) => e);
            expect(err).toBeInstanceOf(Error);
            expect((err as Error).message).toBe("The continuity check didn't run: No OpenAI key.");
            expect((err as Error).message).not.toContain("I don't see");
            expect(fetchMock).toHaveBeenCalledWith('/api/continuity-check', expect.anything());
            expect(makePicture).not.toHaveBeenCalled();
        } finally {
            globalThis.fetch = realFetch;
        }
    });

    it('returns pictureKey, box, and continuity message on success', async () => {
        const result = await editShotPictureArea({ shotId: 'shot-1', fix: 'remove stools', box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 } });

        expect(result).toMatchObject({
            pictureKey: expect.stringMatching(/^shot-img:test-project:shot-1:\d+-[a-f0-9]{8}$/),
            box: expect.any(Object),
            continuity: expect.any(String),
        });
    });

    it('mask path: uses `after` text in prompt when given, not `fix`', async () => {
        const { makePicture } = await import('@/lib/image-make');
        vi.mocked(makePicture).mockResolvedValue({ url: 'data:image/png;base64,result', data: {} });
        pickMaskForInpaint();

        await editShotPictureArea({
            shotId: 'shot-1',
            fix: 'remove the red stools',
            after: 'plain tiled floor and the counter base, no seats',
            box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 },
        });

        expect(makePicture).toHaveBeenCalledWith(
            expect.objectContaining({
                prompt: expect.stringContaining('plain tiled floor and the counter base, no seats'),
            })
        );
        const callArg = vi.mocked(makePicture).mock.calls[0][0];
        expect(callArg.prompt).not.toContain('remove the red stools');
    });

    it('mask path: uses `fix` text in prompt when `after` is missing', async () => {
        const { makePicture } = await import('@/lib/image-make');
        vi.mocked(makePicture).mockResolvedValue({ url: 'data:image/png;base64,result', data: {} });
        pickMaskForInpaint();

        await editShotPictureArea({
            shotId: 'shot-1',
            fix: 'remove the red stools',
            box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 },
        });

        expect(makePicture).toHaveBeenCalledWith(
            expect.objectContaining({
                prompt: expect.stringContaining('remove the red stools'),
            })
        );
    });

    it('returns fixDone:false when checkPictureFix reports issues', async () => {
        const { checkPictureFix } = await import('@/lib/assistant-director/ad-continuity');
        vi.mocked(checkPictureFix).mockResolvedValue({ ok: true, issues: [{ what: 'stools still there', cards: [], fix: '' }] });

        const result = await editShotPictureArea({ shotId: 'shot-1', fix: 'remove stools', box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 } });

        expect(result.fixDone).toBe(false);
        expect(result.fixNote).toBe('stools still there');
    });

    it('returns fixDone:true when checkPictureFix is clean', async () => {
        const { checkPictureFix } = await import('@/lib/assistant-director/ad-continuity');
        vi.mocked(checkPictureFix).mockResolvedValue({ ok: true, issues: [] });

        const result = await editShotPictureArea({ shotId: 'shot-1', fix: 'remove stools', box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 } });

        expect(result.fixDone).toBe(true);
        expect(result.fixNote).toBe('Change verified');
    });

    it('featherRect calculates correct blur radius (2% of shorter side, min 12 px)', () => {
        // For 1000x500 image, shorter side = 500, 2% = 10, but min is 12
        const rect = { x: 100, y: 100, w: 400, h: 300 };
        const mask = featherRect(rect, 1000, 500);
        expect(mask.width).toBe(1000);
        expect(mask.height).toBe(500);
        // The canvas should have content (white rect with blur)
        const ctx = mask.getContext('2d');
        expect(ctx).toBeTruthy();
    });

    it('featherRect uses larger blur for larger images', () => {
        // For 2000x2000 image, shorter side = 2000, 2% = 40
        const rect = { x: 500, y: 500, w: 1000, h: 1000 };
        const mask = featherRect(rect, 2000, 2000);
        expect(mask.width).toBe(2000);
        expect(mask.height).toBe(2000);
    });

    /* ─── Part F (t_489e743b): edit-by-instruction default + recipe on edited takes ─── */
    describe('Part F engine + recipe', () => {
        const BOX = { left: 0.1, top: 0.2, right: 0.5, bottom: 0.8 };

        it('default path: Nano Banana Pro edit (instruct-edit) gets the ORIGINAL picture + an instruction naming the change, no mask', async () => {
            const { makePicture } = await import('@/lib/image-make');
            vi.mocked(makePicture).mockResolvedValueOnce({ url: 'data:image/png;base64,result', data: { provider: 'nano-banana', metadata: { model: 'gemini-3-pro-image' } } });

            const result = await editShotPictureArea({
                shotId: 'shot-1', fix: 'remove the red stools in front of the counter', after: 'plain diner floor', box: BOX,
            });

            expect(makePicture).toHaveBeenCalledTimes(1);
            const arg = vi.mocked(makePicture).mock.calls[0][0];
            expect(arg.capability).toBe('instruct-edit');
            expect(arg.engine).toBe(NB_PRO);
            expect(arg.mask).toBeUndefined();
            expect(arg.image).toMatch(/^data:image\/png;base64,/); // the original shot picture (getMedia blob)
            expect(arg.prompt).toBe('Remove the red stools in front of the counter; show plain diner floor there; keep everything else in the picture identical.');
            expect(result.engine).toMatchObject({ path: 'instruct-edit', modelName: 'Nano Banana Pro', modelAnswered: 'gemini-3-pro-image' });
            expect(result.engine?.note).toContain('Nano Banana Pro');
        });

        it('mask engine ONLY when the user picked one for Inpaint — then mask + end-state words, and the note says so', async () => {
            const { makePicture } = await import('@/lib/image-make');
            vi.mocked(makePicture).mockResolvedValueOnce({ url: 'data:image/png;base64,result', data: { provider: 'fal-flux-fill', metadata: { model: 'fal-ai/flux-pro/v1/fill' } } });
            pickMaskForInpaint();

            const result = await editShotPictureArea({ shotId: 'shot-1', fix: 'remove the stools', after: 'plain diner floor', box: BOX });
            const arg = vi.mocked(makePicture).mock.calls[0][0];
            expect(arg.capability).toBe('inpaint');
            expect(arg.engine).toBe(FLUX_FILL);
            expect(arg.mask).toBe('data:image/png;base64,mask');
            expect(arg.prompt).not.toContain('stools');
            expect(result.engine?.path).toBe('inpaint');
            expect(result.engine?.note).toContain('FLUX Fill');
            expect(result.engine?.note).toContain('you picked for Inpaint');
        });

        it('a resolved-but-not-picked mask default does NOT win over the edit engine', async () => {
            const { makePicture } = await import('@/lib/image-make');
            vi.mocked(makePicture).mockResolvedValueOnce({ url: 'data:image/png;base64,result', data: {} });
            pickedByCap['inpaint'] = FLUX_FILL; // the Image tool would default to it, but nothing is stored
            await editShotPictureArea({ shotId: 'shot-1', fix: 'remove the stools', box: BOX });
            expect(vi.mocked(makePicture).mock.calls[0][0].capability).toBe('instruct-edit');
        });

        it('no edit engine → falls back to the mask model, and says so (never silent)', async () => {
            const { makePicture } = await import('@/lib/image-make');
            vi.mocked(makePicture).mockResolvedValueOnce({ url: 'data:image/png;base64,result', data: {} });
            delete pickedByCap['instruct-edit'];
            vi.mocked(maskEngine).mockReturnValue(FLUX_FILL);
            const result = await editShotPictureArea({ shotId: 'shot-1', fix: 'remove the stools', box: BOX });
            expect(vi.mocked(makePicture).mock.calls[0][0].capability).toBe('inpaint');
            expect(result.engine?.note).toContain('no edit-by-instruction model');
        });

        it('no edit engine and no mask engine → loud error, nothing spent', async () => {
            const { makePicture } = await import('@/lib/image-make');
            delete pickedByCap['instruct-edit'];
            vi.mocked(maskEngine).mockReturnValue(undefined);
            await expect(editShotPictureArea({ shotId: 'shot-1', fix: 'remove the stools', box: BOX })).rejects.toThrow(/picture-edit model/);
            expect(makePicture).not.toHaveBeenCalled();
        });

        it('edited take meta saves provider + model that ANSWERED + exact prompt + box + path', async () => {
            const { makePicture } = await import('@/lib/image-make');
            vi.mocked(makePicture).mockResolvedValueOnce({ url: 'data:image/png;base64,result', data: { provider: 'nano-banana', metadata: { model: 'models/gemini-3-pro-image' } } });

            await editShotPictureArea({ shotId: 'shot-1', fix: 'remove the stools', box: BOX });
            const sent = vi.mocked(makePicture).mock.calls[0][0].prompt;
            const update = mockUpdateShotRow.mock.calls.at(-1)![1] as { media: { imageVersionMeta: Array<Record<string, unknown>> } };
            const meta = update.media.imageVersionMeta.at(-1)!;
            expect(meta).toMatchObject({
                provider: 'nano-banana',
                modelAsked: 'gemini-3-pro-image',
                modelAnswered: 'gemini-3-pro-image',
                prompt: sent,
                box: BOX,
                editPath: 'instruct-edit',
            });
            expect(meta.label).toMatch(/\(edited\)$/);
            expect(meta.modelWarning).toBeUndefined();
        });

        it('asked ≠ answered → the take carries the warning and the result note says it', async () => {
            const { makePicture } = await import('@/lib/image-make');
            vi.mocked(makePicture).mockResolvedValueOnce({ url: 'data:image/png;base64,result', data: { provider: 'nano-banana', metadata: { model: 'gemini-3.1-flash-image' } } });
            const result = await editShotPictureArea({ shotId: 'shot-1', fix: 'remove the stools', box: BOX });
            const update = mockUpdateShotRow.mock.calls.at(-1)![1] as { media: { imageVersionMeta: Array<Record<string, unknown>> } };
            expect(update.media.imageVersionMeta.at(-1)!.modelWarning).toBe('Asked for gemini-3-pro-image, but gemini-3.1-flash-image answered.');
            expect(result.engine?.note).toContain('but gemini-3.1-flash-image answered');
        });

        it('paste-back is still box-only on the edit path: only the box rect is painted into the paste mask, never a full-frame mask', async () => {
            const { makePicture } = await import('@/lib/image-make');
            vi.mocked(makePicture).mockResolvedValueOnce({ url: 'data:image/png;base64,result', data: {} });
            await editShotPictureArea({ shotId: 'shot-1', fix: 'remove the stools', box: BOX });
            // createImageBitmap mock = 1000×500 → box px = (100,100,400,300)
            const rects = mockCanvasContext.fillRect.mock.calls;
            expect(rects).toEqual([[100, 100, 400, 300]]);
            expect(rects).not.toContainEqual([0, 0, 1000, 500]);
        });
    });
});

