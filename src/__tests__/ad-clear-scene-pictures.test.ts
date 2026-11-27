import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { registerSceneImageClearer } from '@/hooks/vpb-scene-clear-door';
import { useProjectStore } from '@/stores/project-store';

/** clearScenePictures = the scene header's Clear button (one action, two doors). The app's own box asks. */
describe('AD clearScenePictures uses the Clear button door', () => {
    let sceneId = '';
    let rowId = '';
    beforeEach(() => {
        useProjectStore.getState().newProject('Clear test');
        sceneId = useProjectStore.getState().addScene('INT. KITCHEN - DAY').id;
        rowId = useProjectStore.getState().addShotRow(sceneId, 'Maya opens the fridge').id;
    });
    afterEach(() => registerSceneImageClearer(null));

    it('storyboard closed → refuses loudly, never "done"', async () => {
        const out = await executeADTool({ tool: 'clearScenePictures', args: { sceneId } });
        expect(out.status).not.toBe('done');
    });

    it('calls the SAME registered function with the scene id, and reports the real count', async () => {
        const calls: string[] = [];
        // truth checks: the read-back reads the storyboard CARDS (shotStates) — the fake clearer clears them like the real one.
        const { syncVpbStates } = await import('@/hooks/use-auto-save');
        syncVpbStates(['a', 'b', 'c'].map((id) => ({ shotRowId: id, image: { url: 'x' } })), []);
        registerSceneImageClearer(async (id) => {
            calls.push(id); syncVpbStates(['a', 'b', 'c'].map((x) => ({ shotRowId: x, image: null })), []);
            return { ok: true, cleared: 3, shotIds: ['a', 'b', 'c'] };
        });
        const out = await executeADTool({ tool: 'clearScenePictures', args: { shotId: rowId } });
        expect(calls).toEqual([sceneId]); // resolved shot → its scene
        expect(out.status).toBe('done');
        if (out.status === 'done') expect(out.result.message).toMatch(/3 pictures/);
    });

    it('does not ask a second time itself (the app box asks) — no needs-approval step', async () => {
        registerSceneImageClearer(async () => ({ ok: true, cleared: 1, shotIds: ['a'] }));
        const out = await executeADTool({ tool: 'clearScenePictures', args: { sceneId } });
        expect(out.status).not.toBe('needs-approval');
    });

    it('director says no / nothing cleared → not done', async () => {
        registerSceneImageClearer(async () => ({ ok: false, message: 'Nothing cleared — you said no.' }));
        const no = await executeADTool({ tool: 'clearScenePictures', args: { sceneId } });
        expect(no.status).not.toBe('done');
        registerSceneImageClearer(async () => ({ ok: true, cleared: 0, shotIds: [] }));
        const zero = await executeADTool({ tool: 'clearScenePictures', args: { sceneId } });
        expect(zero.status).not.toBe('done');
    });

    it('an unknown scene refuses without calling the door', async () => {
        let called = false;
        registerSceneImageClearer(async () => { called = true; return { ok: true, cleared: 1, shotIds: ['a'] }; });
        const out = await executeADTool({ tool: 'clearScenePictures', args: { sceneId: 'nope' } });
        expect(out.status).not.toBe('done');
        expect(called).toBe(false);
    });
});
