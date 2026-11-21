import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { jobOf, unfinishedLine, tickJob, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetADActionLog } from '@/lib/assistant-director/ad-action-log';
import { beginADMove, endADMove, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { useProjectStore } from '@/stores/project-store';

describe('JOB STATE (honesty list #10): a multi-step ask is a real job ticked by the app, not the reply', () => {
    beforeEach(() => {
        __resetADJobs(); __resetADActionLog(); __resetADSteps(); __resetUndoOrder();
        useProjectStore.getState().newProject('Job test');
    });

    it('planJob is free, changes nothing, and needs a director message to belong to', async () => {
        const before = JSON.stringify(useProjectStore.getState().project);
        const outside = await executeADTool({ tool: 'planJob', args: { steps: [{ tool: 'deleteStoryboardShot', what: 'delete Shot 1' }] } });
        expect(outside.status === 'done' && outside.result.ok).toBe(false);
        const move = beginADMove();
        const out = await executeADTool({ tool: 'planJob', args: { steps: [{ tool: 'deleteStoryboardShot', what: 'delete Shot 1' }] } });
        endADMove();
        expect(out.status).toBe('done');
        if (out.status === 'done') expect(out.result.ok).toBe(true);
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);
        expect(jobOf(move)?.steps).toHaveLength(1);
    });

    it('real results tick the plan; a skipped step is reported by the app as NOT done', async () => {
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'One');
        useProjectStore.getState().addShotRow(sceneId, 'Two');
        const move = beginADMove();
        await executeADTool({ tool: 'planJob', args: { steps: [
            { tool: 'deleteStoryboardShot', what: 'delete Shot 1' },
            { tool: 'deleteStoryboardShot', what: 'delete Shot 2' },
        ] } });
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        endADMove();
        const job = jobOf(move)!;
        expect(job.steps.map((s) => s.state)).toEqual(['done', 'not-started']);
        expect(job.steps[0].actionId).toMatch(/^A\d+$/);
        expect(unfinishedLine(job)).toBe('Job · 1 of 2 planned steps done — not done: delete Shot 2 (not started)');
    });

    it('a failed step stays failed (never counted done); a finished job shows no line', async () => {
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'One');
        const move = beginADMove();
        await executeADTool({ tool: 'planJob', args: { steps: [{ tool: 'deleteStoryboardShot', what: 'delete Shot 9' }] } });
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: 'no-such-shot' } }, { approved: true });
        expect(unfinishedLine(jobOf(move))).toMatch(/0 of 1 .*delete Shot 9 \(failed\)/);
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        endADMove();
        expect(unfinishedLine(jobOf(move))).toBeNull();
    });

    it('"Not now" on an ask card leaves that step NOT done, in plain words', async () => {
        const move = beginADMove();
        await executeADTool({ tool: 'planJob', args: { steps: [{ tool: 'deleteStoryboardShot', what: 'delete Shot 20' }] } });
        tickJob(move, 'deleteStoryboardShot', 'declined');
        endADMove();
        expect(unfinishedLine(jobOf(move))).toBe('Job · 0 of 1 planned steps done — not done: delete Shot 20 (you said not now)');
    });

    it('no plan = no job line (single-step asks are untouched)', () => {
        expect(unfinishedLine(jobOf(beginADMove()))).toBeNull();
        endADMove();
    });
});
