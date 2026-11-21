import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { findGaps } from '@/lib/assistant-director/ad-delete-tools';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import { useProjectStore } from '@/stores/project-store';

/** Plan rule 14: the AD deletes anything the director can — ALWAYS asking first (red Delete on its own card). */
describe('AD deletes ask first, every time', () => {
    beforeEach(() => { useProjectStore.getState().newProject('Delete test'); });

    it('a storyboard shot: asks with its plain name, deletes nothing until yes, then it is gone + checked', async () => {
        const st = useProjectStore.getState();
        const sceneId = st.addScene('INT. KITCHEN - DAY').id;
        const row = useProjectStore.getState().addShotRow(sceneId, 'Maya opens the fridge');
        const ask = await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: row.id } });
        expect(ask.status).toBe('needs-approval');
        if (ask.status === 'needs-approval') expect(ask.prompt).toMatch(/Storyboard Shot 1A .*Maya opens the fridge/);
        expect(useProjectStore.getState().project!.shotRows.some((r) => r.id === row.id)).toBe(true);
        const done = await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: row.id } }, { approved: true });
        expect(done.status).toBe('done');
        expect(useProjectStore.getState().project!.shotRows.some((r) => r.id === row.id)).toBe(false);
        const v = await confirmChange('deleteStoryboardShot', { shotId: row.id }, { ok: true, message: 'x' });
        expect(v.ok).toBe(true);
        expect(v.message).toMatch(/Checked/);
    });

    it('an unknown id refuses loudly (never "Done" over nothing)', async () => {
        const out = await executeADTool({ tool: 'deleteBibleCard', args: { cardId: 'nope' } }, { approved: true });
        expect(out.status).not.toBe('done');
    });

    it('timeline delete with Muybridge closed refuses (does not pretend)', async () => {
        const out = await executeADTool({ tool: 'deleteFromTimeline', args: { shotIds: 'x' } }, { approved: true });
        expect(out.status).not.toBe('done');
    });
});

describe('findGaps: the empty space between two clips on one track', () => {
    const c = (trackId: string, start: number, end: number) => ({ trackId, trackName: trackId.toUpperCase(), start, end });
    it('finds a gap between clips, per track, not before the first clip', () => {
        expect(findGaps([c('v1', 2, 4), c('v1', 6, 8), c('a1', 0, 8)])).toEqual([{ trackId: 'v1', trackName: 'V1', start: 4, end: 6 }]);
    });
    it('overlapping clips leave no false gap', () => {
        expect(findGaps([c('v1', 0, 5), c('v1', 1, 2), c('v1', 5, 7)])).toEqual([]);
    });
});
