import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import { drawResultInBox } from '@/lib/shot-picture-edit';
import { editShotPictureArea as editShotPictureAreaTool } from '@/lib/assistant-director/ad-shot-picture';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';

// Mock the project store (vi.mock is hoisted, so define inside factory)
vi.mock('@/stores/project-store', () => ({
    useProjectStore: {
        getState: vi.fn(() => ({
            project: {
                id: 'test-project',
                shotRows: [
                    { id: 'shot-1', sceneId: 'scene-1', beatLabel: 'Shot 1A', media: { imageRef: 'test-key' } },
                ],
                scenes: [{ id: 'scene-1' }],
                bibleEntities: [],
            },
        })),
        subscribe: vi.fn(),
    },
}));

// Mock the shot-picture-edit library - only editShotPictureArea, NOT drawResultInBox (we test the real one)
vi.mock('@/lib/shot-picture-edit', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...(actual as object),
        editShotPictureArea: vi.fn(),
    };
});

// Mock window for browser check
const originalWindow = (global as any).window;
beforeAll(() => {
    (global as any).window = { location: { pathname: '/storyboard' } };
});
afterAll(() => {
    (global as any).window = originalWindow;
});

describe('editShotPictureArea AD tool', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('is registered in AD_TOOLS', () => {
        const found = AD_TOOLS.some((t) => t.key === 'editShotPictureArea');
        expect(found).toBe(true);
    });

    it('drawResultInBox calls ctx methods in correct order: save, beginPath, rect, clip, drawImage(result,0,0,w,h), restore', () => {
        const fakeCtx = {
            save: vi.fn(),
            beginPath: vi.fn(),
            rect: vi.fn(),
            clip: vi.fn(),
            drawImage: vi.fn(),
            restore: vi.fn(),
        };
        const fakeResult = { width: 100, height: 100 } as unknown as ImageBitmap;
        const rect = { x: 10, y: 20, w: 50, h: 60 };
        const w = 800;
        const h = 600;

        drawResultInBox(fakeCtx as unknown as CanvasRenderingContext2D, fakeResult, rect, w, h);

        expect(fakeCtx.save).toHaveBeenCalled();
        expect(fakeCtx.beginPath).toHaveBeenCalled();
        expect(fakeCtx.rect).toHaveBeenCalledWith(10, 20, 50, 60);
        expect(fakeCtx.clip).toHaveBeenCalled();
        expect(fakeCtx.drawImage).toHaveBeenCalledWith(fakeResult, 0, 0, w, h);
        expect(fakeCtx.restore).toHaveBeenCalled();

        // Verify order
        const callOrder = [
            fakeCtx.save.mock.invocationCallOrder?.[0],
            fakeCtx.beginPath.mock.invocationCallOrder?.[0],
            fakeCtx.rect.mock.invocationCallOrder?.[0],
            fakeCtx.clip.mock.invocationCallOrder?.[0],
            fakeCtx.drawImage.mock.invocationCallOrder?.[0],
            fakeCtx.restore.mock.invocationCallOrder?.[0],
        ];
        expect(callOrder).toEqual([...callOrder].sort((a, b) => a - b));
    });

    it('tool.run passes {shotId, fix, box} through to the mocked editShotPictureArea', async () => {
        const { editShotPictureArea: mockEdit } = await import('@/lib/shot-picture-edit');
        vi.mocked(mockEdit).mockResolvedValue({ pictureKey: 'test-key', fixDone: true, box: { left: 0, top: 0, right: 1, bottom: 1 } });

        const result = await editShotPictureAreaTool.run({
            shotId: 'shot-1',
            fix: 'remove the stool',
            box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.6 },
        });

        expect(mockEdit).toHaveBeenCalledWith({
            shotId: 'shot-1',
            fix: 'remove the stool',
            box: { left: 0.1, top: 0.2, right: 0.5, bottom: 0.6 },
        });
        expect(result.ok).toBe(true);
    });

    it('a thrown error becomes ok:false with the error message inside', async () => {
        const { editShotPictureArea: mockEdit } = await import('@/lib/shot-picture-edit');
        vi.mocked(mockEdit).mockRejectedValue(new Error('Inpaint engine failed'));

        const result = await editShotPictureAreaTool.run({
            shotId: 'shot-1',
            fix: 'remove the stool',
        });

        expect(result.ok).toBe(false);
        expect(result.message).toContain('Inpaint engine failed');
    });

    it('returns ok:false when fixDone is false (edit ran but did not take)', async () => {
        const { editShotPictureArea: mockEdit } = await import('@/lib/shot-picture-edit');
        vi.mocked(mockEdit).mockResolvedValue({
            pictureKey: 'test-key',
            box: { left: 0, top: 0, right: 1, bottom: 1 },
            fixDone: false,
            fixNote: 'stools still there',
        });

        const result = await editShotPictureAreaTool.run({
            shotId: 'shot-1',
            fix: 'remove the stool',
        });

        expect(result.ok).toBe(false);
        expect(result.message).toContain("didn't take");
        expect(result.message).toContain('stools still there');
    });

    it('returns ok:true when fixDone is true', async () => {
        const { editShotPictureArea: mockEdit } = await import('@/lib/shot-picture-edit');
        vi.mocked(mockEdit).mockResolvedValue({
            pictureKey: 'test-key',
            box: { left: 0, top: 0, right: 1, bottom: 1 },
            fixDone: true,
            fixNote: 'Change verified',
        });

        const result = await editShotPictureAreaTool.run({
            shotId: 'shot-1',
            fix: 'remove the stool',
        });

        expect(result.ok).toBe(true);
        expect(result.message).toContain('Fixed that part');
    });
});
