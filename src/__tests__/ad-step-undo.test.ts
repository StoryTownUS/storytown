import { describe, it, expect, beforeEach, vi } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { useProjectStore } from '@/stores/project-store';
import { __resetADSteps, handleADUndoKey, undoLastADStep, type UndoResult } from '@/lib/undo/ad-step-undo';
import { __resetUndoOrder, markUndoable, unmarkUndoable, mayUndo } from '@/lib/undo/undo-order';

/** Owner rule (2026-10-25): anything the AD does, ONE Ctrl+Z undoes the whole step. */
const ctrlZ = (target: unknown = null) => ({
    key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target,
    preventDefault() {}, stopImmediatePropagation() {},
}) as unknown as KeyboardEvent;

describe('one Ctrl+Z undoes one whole AD step (project data)', () => {
    beforeEach(() => { __resetUndoOrder(); __resetADSteps(); useProjectStore.getState().newProject('Undo test'); });

    const seed = () => {
        const sceneId = useProjectStore.getState().addScene('INT. KITCHEN - DAY').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'Maya opens the fridge');
        const b = useProjectStore.getState().addShotRow(sceneId, 'She freezes');
        return { a, b };
    };
    const ids = () => useProjectStore.getState().project!.shotRows.map((r) => r.id);

    it('AD deletes a storyboard shot → Ctrl+Z brings it back in its place', async () => {
        const { a, b } = seed();
        const out = await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        expect(out.status).toBe('done');
        expect(ids()).toEqual([b.id]);
        let said: UndoResult | null = null;
        expect(handleADUndoKey(ctrlZ(), (r) => { said = r; })).toBe(true);
        expect(said!.ok).toBe(true);
        expect(ids()).toEqual([a.id, b.id]);
        // nothing left: the next Ctrl+Z is not the AD's
        expect(handleADUndoKey(ctrlZ(), () => {})).toBe(false);
    });

    it('the deleted shot\'s picture is HELD while undo is possible (not deleted)', async () => {
        const { a } = seed();
        useProjectStore.getState().updateShotRow(a.id, { media: { imageRef: 'media://held-pic' } } as never);
        const media = await import('@/lib/media-store');
        const spy = vi.spyOn(media, 'deleteMedia').mockResolvedValue();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        await new Promise((r) => setTimeout(r, 20));
        expect(spy).not.toHaveBeenCalled();
        undoLastADStep();
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === a.id)?.media?.imageRef).toBe('media://held-pic');
        spy.mockRestore();
    });

    it('AD-F1: undo READS BACK what it restored — a shot that does not come back is said out loud, never a green "Undid"', async () => {
        const { a, b } = seed();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        const st = useProjectStore.getState();
        const real = st.restoreProjectFields;
        // something re-derives the storyboard right as the fields go back, and drops a shot
        const spy = vi.spyOn(st, 'restoreProjectFields').mockImplementation((f) => {
            real(f);
            useProjectStore.setState((s) => ({ project: { ...s.project!, shotRows: s.project!.shotRows.filter((r) => r.id !== b.id) } }));
        });
        const r = undoLastADStep();
        spy.mockRestore();
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/the storyboard did not come back as it was: 1 of 2 shots are back/);
        expect(r.message).not.toMatch(/^Undid/);
    });

    it('refuses LOUDLY if the user changed the same thing after the AD (never wipes their edit)', async () => {
        const { a, b } = seed();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        useProjectStore.getState().updateShotRow(b.id, { action: 'My own edit' } as never);
        const r = undoLastADStep();
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/you've changed the storyboard since/);
        expect(useProjectStore.getState().project!.shotRows.find((x) => x.id === b.id)?.action).toBe('My own edit');
    });

    it('a step that ALSO touched the timeline is left to the timeline undo (stage 1 limit)', async () => {
        const { a } = seed();
        const mod = await import('@/lib/undo/ad-step-undo');
        mod.beginADStep('mixed');
        useProjectStore.getState().deleteShotRow(a.id);
        markUndoable('timeline');
        mod.endADStep();
        unmarkUndoable('timeline');
        expect(handleADUndoKey(ctrlZ(), () => {})).toBe(false);
    });

    it('look-only AD tools record no step', async () => {
        seed();
        await executeADTool({ tool: 'readProject', args: {} }, { approved: true });
        expect(handleADUndoKey(ctrlZ(), () => {})).toBe(false);
    });

    it('typing in a text box keeps its own undo', async () => {
        const { a } = seed();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        const input = { tagName: 'TEXTAREA' };
        expect(handleADUndoKey(ctrlZ(input), () => {})).toBe(false);
    });

    it('a newer timeline step wins: Ctrl+Z goes to the timeline first, then the AD step', async () => {
        const { a } = seed();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        markUndoable('timeline');
        expect(handleADUndoKey(ctrlZ(), () => {})).toBe(false);
        unmarkUndoable('timeline'); // the timeline undid its step
        expect(handleADUndoKey(ctrlZ(), () => {})).toBe(true);
    });
});

describe('timeline vs canvas: one Ctrl+Z, one step (was: one press undid a step in BOTH)', () => {
    beforeEach(() => __resetUndoOrder());
    it('only the system with the newest step answers', () => {
        markUndoable('timeline'); markUndoable('canvas');
        expect(mayUndo('canvas', ['timeline'])).toBe(true);
        expect(mayUndo('timeline', ['canvas'])).toBe(false);
        unmarkUndoable('canvas');
        expect(mayUndo('timeline', ['canvas'])).toBe(true);
        expect(mayUndo('canvas', ['timeline'])).toBe(false);
    });
});

import { withUndoNote, undoNoteFor } from '@/lib/undo/ad-undo-note';
import { onUndoReport, reportUndo } from '@/lib/undo/undo-order';

describe('HONESTY: the AD knows about every Ctrl+Z', () => {
    it('an AD-step undo leaves a visible line + a hidden note for the model', () => {
        const t = withUndoNote([], { system: 'ad', kind: 'undo', ok: true, message: 'Undid the AD\'s "Delete a storyboard shot".' });
        expect(t[0].step).toBe('Ctrl+Z · Undid the AD\'s "Delete a storyboard shot".');
        expect(t[1].hidden).toBe(true);
        expect(t[1].content).toMatch(/no longer true\. Re-read/);
    });
    it('a refused undo tells the AD nothing changed', () => {
        expect(undoNoteFor({ system: 'ad', kind: 'undo', ok: false, message: 'Can\'t undo.' }, 1)).toMatch(/did NOT undo.*Nothing changed/);
    });
    it('repeated timeline presses fold into ONE line and ONE note', () => {
        const r = { system: 'timeline' as const, kind: 'undo' as const, ok: true, message: 'Undid the last timeline change.' };
        let t = withUndoNote([{ role: 'user', content: 'hi' }], r);
        t = withUndoNote(t, r); t = withUndoNote(t, r);
        expect(t).toHaveLength(3);
        expect(t[1].step).toBe('Ctrl+Z · Undid the last timeline change. ×3');
        expect(t[2].content).toMatch(/3 times in a row/);
    });
    it('the AD-step Ctrl+Z reports to listeners (the overlay writes the note)', async () => {
        __resetUndoOrder(); __resetADSteps(); useProjectStore.getState().newProject('Undo note');
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'A door creaks');
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        const seen: string[] = [];
        const off = onUndoReport((r) => seen.push(`${r.system}:${r.ok}`));
        handleADUndoKey(ctrlZ(), () => {});
        off();
        expect(seen).toEqual(['ad:true']);
        reportUndo({ system: 'canvas', kind: 'undo', ok: true, message: 'x' }); // no listener now: no throw
    });
});

import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
describe('ONE AD move (one director message, many steps) = ONE Ctrl+Z', () => {
    beforeEach(() => { __resetUndoOrder(); __resetADSteps(); useProjectStore.getState().newProject('Move test'); });
    it('two deletes in one move come back together with one Ctrl+Z', async () => {
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'One');
        const b = useProjectStore.getState().addShotRow(sceneId, 'Two');
        const c = useProjectStore.getState().addShotRow(sceneId, 'Three');
        beginADMove();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: c.id } }, { approved: true });
        endADMove();
        expect(useProjectStore.getState().project!.shotRows.map((r) => r.id)).toEqual([b.id]);
        let said: UndoResult | null = null;
        expect(handleADUndoKey(ctrlZ(), (r) => { said = r; })).toBe(true);
        expect(useProjectStore.getState().project!.shotRows.map((r) => r.id)).toEqual([a.id, b.id, c.id]);
        expect(said!.message).toContain("whole move (2 steps: Delete a storyboard shot ×2)");
        expect(undoLastADStep().ok).toBe(false); // nothing left: it was ONE step
    });
    it('steps in DIFFERENT moves stay separate undos', async () => {
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'One');
        const b = useProjectStore.getState().addShotRow(sceneId, 'Two');
        beginADMove(); await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true }); endADMove();
        beginADMove(); await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: b.id } }, { approved: true }); endADMove();
        expect(undoLastADStep().ok).toBe(true);
        expect(useProjectStore.getState().project!.shotRows.map((r) => r.id)).toEqual([b.id]);
        expect(undoLastADStep().ok).toBe(true);
        expect(useProjectStore.getState().project!.shotRows.map((r) => r.id)).toEqual([a.id, b.id]);
    });
});
