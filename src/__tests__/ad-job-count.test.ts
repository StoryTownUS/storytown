/* AD-F6 #2 (★3, v2.8 ship test): the job line said "7 of 8 planned steps done — not done: bring in the pasted
   three-scene screenplay (not started)" while the script WAS in (3 scenes, 6 shots, honesty passed).
   (a) planJobFor rebuilt every step as "not started", wiping steps tickJob had already ticked (a step run before
       planJob, or a re-plan mid-job) → carried over now, matched by tool + ranAs first, never by position alone.
   (b) tickJob compared the plan's label (s.what) with a target key — never equal → compares ranAs now.
   (c) a planned step whose OUTCOME is in (the script came in, by another tool or in the new project) counts
       done, and the line says how ("done another way: …"), never "not started" for work that is in. */
import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { jobOf, jobLine, unfinishedLine, tickJob, planJobFor, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { nextNotStarted } from '@/lib/assistant-director/ad-loop';
import { __resetADActionLog } from '@/lib/assistant-director/ad-action-log';
import { beginADMove, endADMove, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { useProjectStore } from '@/stores/project-store';

const TWO_DELETES = [
    { tool: 'deleteStoryboardShot', what: 'delete Shot 1' },
    { tool: 'deleteStoryboardShot', what: 'delete Shot 2' },
];

describe('AD-F6 #2: the job line never under-counts work that is done', () => {
    let a: { id: string }, b: { id: string };
    beforeEach(() => {
        __resetADJobs(); __resetADActionLog(); __resetADSteps(); __resetUndoOrder();
        useProjectStore.getState().newProject('Job count');
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        a = useProjectStore.getState().addShotRow(sceneId, 'One');
        b = useProjectStore.getState().addShotRow(sceneId, 'Two');
    });

    it('a step run BEFORE planJob stays done: delete, plan 2 deletes, delete the 2nd → 2 of 2', async () => {
        const move = beginADMove();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        await executeADTool({ tool: 'planJob', args: { steps: TWO_DELETES } });
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: b.id } }, { approved: true });
        endADMove();
        const job = jobOf(move)!;
        expect(job.steps.map((s) => s.state)).toEqual(['done', 'done']);
        expect(job.steps.every((s) => !s.unplanned)).toBe(true);
        expect(jobLine(job)).toBe('Job · 2 of 2 steps done');
    });

    it('re-planning mid-job keeps a done step done (and its record)', async () => {
        const move = beginADMove();
        await executeADTool({ tool: 'planJob', args: { steps: TWO_DELETES } });
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        const firstAction = jobOf(move)!.steps[0].actionId;
        await executeADTool({ tool: 'planJob', args: { steps: TWO_DELETES } });
        const job = jobOf(move)!;
        expect(job.steps.map((s) => s.state)).toEqual(['done', 'not-started']);
        expect(job.steps[0].actionId).toBe(firstAction);
        expect(nextNotStarted(job)?.what).toBe('delete Shot 2');
        endADMove();
    });

    it('a done step the new plan does not list is kept (unplanned) and still counts', () => {
        const move = beginADMove();
        tickJob(move, 'renameProject', 'done', 'A1', false, 'renameProject', 'Rename the project');
        planJobFor(move, TWO_DELETES);
        const job = jobOf(move)!;
        expect(job.steps.map((s) => [s.tool, s.state, !!s.unplanned])).toEqual([
            ['deleteStoryboardShot', 'not-started', false],
            ['deleteStoryboardShot', 'not-started', false],
            ['renameProject', 'done', true],
        ]);
        expect(unfinishedLine(job)).toMatch(/^Job · 1 of 3 planned steps done/);
        endADMove();
    });

    it('tickJob with a target key ticks the row waiting under THAT key, not the first one', () => {
        const move = beginADMove();
        planJobFor(move, TWO_DELETES);
        tickJob(move, 'deleteStoryboardShot', 'waiting-for-ok', 'A1', false, 'deleteStoryboardShot s1');
        tickJob(move, 'deleteStoryboardShot', 'waiting-for-ok', 'A2', false, 'deleteStoryboardShot s2');
        tickJob(move, 'deleteStoryboardShot', 'done', 'A3', false, 'deleteStoryboardShot s2');
        const job = jobOf(move)!;
        expect(job.steps.map((s) => s.state)).toEqual(['waiting-for-ok', 'done']);
        expect(job.steps[1].ranAs).toBe('deleteStoryboardShot s2');
        endADMove();
    });

    it('the script came in another way (an import tool the plan did not name) → the import step is done', () => {
        const move = beginADMove();
        planJobFor(move, [
            { tool: 'createProject', what: 'make the project' },
            { tool: 'ingestDocument', what: 'bring in the pasted three-scene screenplay' },
        ]);
        tickJob(move, 'createProject', 'done', 'A1', false, 'createProject');
        tickJob(move, 'importScreenplay', 'done', 'A2', true, 'importScreenplay', 'Bring in a screenplay');
        const job = jobOf(move)!;
        expect(job.steps.map((s) => s.state)).toEqual(['done', 'done']);
        expect(jobLine(job)).toBe('Job · 2 of 2 steps done');
    });

    it('the scenes are in (in a new project) though no planned tool ran → done, and the line says so plainly', () => {
        useProjectStore.getState().newProject('Empty before');
        const move = beginADMove();
        planJobFor(move, [
            { tool: 'createProject', what: 'make the project' },
            { tool: 'ingestDocument', what: 'bring in the pasted three-scene screenplay' },
        ]);
        tickJob(move, 'createProject', 'done', 'A1', false, 'createProject');
        // the script lands by other steps (3 scenes)
        for (const h of ['INT. KITCHEN - NIGHT', 'EXT. STREET - NIGHT', 'INT. CAR - NIGHT']) useProjectStore.getState().addScene(h);
        const job = jobOf(move)!;
        expect(nextNotStarted(job)).toBeNull();
        const line = jobLine(job)!;
        expect(line).not.toMatch(/not started/);
        expect(line).toMatch(/^Job · 2 of 2 steps done/);
        expect(line).toMatch(/done another way: bring in the pasted three-scene screenplay \(3 scenes are in\)/);
        endADMove();
    });

    it('a project that ALREADY had its scenes when planned does not count the import as done', () => {
        const move = beginADMove();
        planJobFor(move, [
            { tool: 'renameProject', what: 'rename it' },
            { tool: 'ingestDocument', what: 'bring in the new draft' },
        ]);
        tickJob(move, 'renameProject', 'done', 'A1', false, 'renameProject');
        expect(unfinishedLine(jobOf(move))).toBe('Job · 1 of 2 planned steps done — not done: bring in the new draft (not started)');
        endADMove();
    });
});
