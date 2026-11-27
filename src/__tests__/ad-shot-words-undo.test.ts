import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';
import { __resetADSteps, handleADUndoKey, undoLastADStep, type UndoResult } from '@/lib/undo/ad-step-undo';
import { __resetUndoOrder, markUndoable } from '@/lib/undo/undo-order';
import { setShotPrompt } from '@/lib/assistant-director/ad-canvas-card-tools';

/** LIVE BUG 2026-11-09: setShotPrompt promised "Ctrl+Z brings them back" — a real Ctrl+Z did not. */
const ctrlZ = () => ({
    key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: null,
    preventDefault() {}, stopImmediatePropagation() {},
}) as unknown as KeyboardEvent;

const shot = (id: string, prompt: string) => ({ id, timelineId: 't', trackId: 'v1', start: 0, duration: 4, job: 'text-to-video', source: 'blank', prompt } as unknown as Segment);
const words = (id: string) => useSegments.getState().segments.find((s) => s.id === id)?.prompt;

describe('the AD writes a shot\'s words → one Ctrl+Z brings the old words back', () => {
    beforeEach(() => {
        __resetUndoOrder(); __resetADSteps();
        useProjectStore.getState().newProject('Words undo');
        const pid = useProjectStore.getState().project!.id;
        useSegments.setState({ projectId: pid, segments: [shot('s1', 'Close-Up on Sal'), shot('s2', 'Wide on the diner')] });
    });

    it('the ask card\'s promise names Ctrl+Z (it is now true)', () => {
        expect(setShotPrompt.destroys!({ segmentId: 's1', words: 'New words' })).toMatch(/Ctrl\+Z brings them back/);
    });

    it('setShotPrompt then Ctrl+Z → old words back (by id), the other shot untouched, read back in the message', async () => {
        const out = await executeADTool({ tool: 'setShotPrompt', args: { segmentId: 's1', words: 'Two-shot, Sal and Rosa' } }, { approved: true });
        expect(out.status).toBe('done');
        expect(words('s1')).toBe('Two-shot, Sal and Rosa');
        // a later hand edit on ANOTHER shot must not block or be wiped
        useSegments.getState().update('s2', { prompt: 'Wide, rain outside' });
        let said: UndoResult | null = null;
        expect(handleADUndoKey(ctrlZ(), (r) => { said = r; })).toBe(true);
        expect(said!.ok).toBe(true);
        expect(said!.message).toContain('words are back: “Close-Up on Sal”');
        expect(words('s1')).toBe('Close-Up on Sal');
        expect(words('s2')).toBe('Wide, rain outside');
    });

    it('works when the shots are ordered differently by undo time (identity by id)', async () => {
        await executeADTool({ tool: 'setShotPrompt', args: { segmentId: 's2', words: 'Insert: the coffee cup' } }, { approved: true });
        useSegments.setState((st) => ({ segments: [...st.segments].reverse() }));
        expect(undoLastADStep().ok).toBe(true);
        expect(words('s2')).toBe('Wide on the diner');
        expect(words('s1')).toBe('Close-Up on Sal');
    });

    it('the director edited those words since → LOUD refusal, his words untouched', async () => {
        await executeADTool({ tool: 'setShotPrompt', args: { segmentId: 's1', words: 'AD words' } }, { approved: true });
        useSegments.getState().update('s1', { prompt: 'Director\'s own words' });
        const r = undoLastADStep();
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/you've changed .*words since/);
        expect(words('s1')).toBe('Director\'s own words');
    });

    it('the shot was removed since → loud refusal, nothing changed', async () => {
        await executeADTool({ tool: 'setShotPrompt', args: { segmentId: 's1', words: 'AD words' } }, { approved: true });
        useSegments.getState().remove('s1');
        const r = undoLastADStep();
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/gone now/);
    });

    it('a read-back miss is said out loud, never a green "Undid"', async () => {
        await executeADTool({ tool: 'setShotPrompt', args: { segmentId: 's1', words: 'AD words' } }, { approved: true });
        const real = useSegments.getState().update;
        useSegments.setState({ update: (id, patch) => real(id, { ...patch, prompt: 'something re-derived' }) });
        const r = undoLastADStep();
        useSegments.setState({ update: real });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/words did not come back/);
    });

    it('the mirror (project.muybridgeCut) alone is never an AD step — an older step is not undone by mistake', async () => {
        // An older timeline step is the newest real step; a tool that only touched the mirror records nothing.
        markUndoable('timeline');
        const pid = useProjectStore.getState().project!.id;
        useProjectStore.setState((s) => ({ project: { ...s.project!, muybridgeCut: { savedAt: 1, cut: {}, segments: [], segmentsSavedAt: 1 } } as never }));
        await executeADTool({ tool: 'setShotPrompt', args: { segmentId: 's1', words: 'AD words' } }, { approved: true });
        expect(useProjectStore.getState().project!.id).toBe(pid);
        // exactly one AD step (the words), and undoing it does not touch anything else
        expect(undoLastADStep().ok).toBe(true);
        expect(undoLastADStep()).toEqual({ ok: false, message: 'Nothing from the AD to undo.' });
    });
});

describe('audit 2026-11-09: no AD text promises a Ctrl+Z that does not happen', () => {
    it('reworded promises say the truth', async () => {
        const { describeADTools } = await import('@/lib/assistant-director/ad-tools');
        const all = describeADTools();
        expect(all).not.toMatch(/One Ctrl\+Z puts any cut back/);
        expect(all).not.toMatch(/charged; Ctrl\+Z puts them back/);
        expect(all).not.toMatch(/Reversible: Ctrl\+Z switches it back/);
        expect(all).not.toMatch(/Reversible, no money/);
        expect(all).toMatch(/Ctrl\+Z does NOT put them back/);
        expect(all).toMatch(/TWO Ctrl\+Z to undo/);
        const { deleteGap } = await import('@/lib/assistant-director/ad-delete-tools');
        expect(String(deleteGap.destroys?.({ track: 'V1', start: 1, end: 2 }) ?? '')).not.toMatch(/Ctrl\+Z brings it back/);
    });
});
