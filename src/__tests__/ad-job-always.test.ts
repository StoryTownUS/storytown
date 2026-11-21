/**
 * Honesty #3 (2026-10-25): job tracking no longer depends on the AD calling planJob.
 * Every request with 2+ change steps gets a true "x of y steps done" line, built by the app
 * from the REAL results.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { jobOf, unfinishedLine, jobLine, tickJob, planJobFor, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { showUnfinishedJob } from '@/lib/assistant-director/ad-loop';
import { __resetADActionLog } from '@/lib/assistant-director/ad-action-log';
import { beginADMove, endADMove, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { useProjectStore } from '@/stores/project-store';

describe('job line on EVERY multi-step request (honesty #3)', () => {
    beforeEach(() => {
        __resetADJobs(); __resetADActionLog(); __resetADSteps(); __resetUndoOrder();
        useProjectStore.getState().newProject('Job always');
    });

    it('no planJob, two real changes → the app builds the job itself: "2 of 2 steps done"', async () => {
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'One');
        const b = useProjectStore.getState().addShotRow(sceneId, 'Two');
        const move = beginADMove();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: b.id } }, { approved: true });
        endADMove();
        const job = jobOf(move)!;
        expect(job.auto).toBe(true);
        expect(job.steps.map((s) => s.state)).toEqual(['done', 'done']);
        expect(unfinishedLine(job)).toBeNull();
        expect(jobLine(job)).toBe('Job · 2 of 2 steps done');
    });

    it('no planJob, one change fails → "1 of 2 steps done — not done: … (failed)", in plain words (no ids)', async () => {
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'One');
        const move = beginADMove();
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: 'no-such-shot' } }, { approved: true });
        endADMove();
        const line = unfinishedLine(jobOf(move))!;
        expect(line).toMatch(/^Job · 1 of 2 steps done — not done: .+ \(failed\)$/);
        expect(line).not.toMatch(/no-such-shot/);
    });

    it('a failed "delete Shot 2" is NOT ticked done by a later, different delete', () => {
        const move = 7;
        tickJob(move, 'deleteStoryboardShot', 'failed', 'A1', false, 'deleteStoryboardShot s2', 'Delete shot');
        tickJob(move, 'deleteStoryboardShot', 'done', 'A2', false, 'deleteStoryboardShot s3', 'Delete shot');
        expect(jobOf(move)!.steps.map((s) => s.state)).toEqual(['failed', 'done']);
    });

    it('a retry of the SAME failed step does tick it done', () => {
        const move = 8;
        tickJob(move, 'moveClip', 'failed', 'A1', false, 'moveClip c1', 'Move clip');
        tickJob(move, 'moveClip', 'done', 'A2', false, 'moveClip c1', 'Move clip');
        expect(jobOf(move)!.steps.map((s) => s.state)).toEqual(['done']);
    });

    it('a planned job: an extra change the plan did not list is added, not ignored', () => {
        const move = 9;
        planJobFor(move, [{ tool: 'moveClip', what: 'move the door sound' }]);
        tickJob(move, 'moveClip', 'done', 'A1', false, 'moveClip c1', 'Move clip');
        tickJob(move, 'deleteClip', 'failed', 'A2', false, 'deleteClip c9', 'Delete clip');
        expect(unfinishedLine(jobOf(move))).toBe('Job · 1 of 2 planned steps done — not done: Delete clip (failed)');
    });

    it('a planned step that failed (wrong id) is finished by its retry with the right id', () => {
        const move = 12;
        planJobFor(move, [{ tool: 'deleteClip', what: 'delete the hum' }, { tool: 'deleteClip', what: 'delete the hiss' }]);
        tickJob(move, 'deleteClip', 'failed', 'A1', false, 'deleteClip bad', 'Delete clip');
        tickJob(move, 'deleteClip', 'done', 'A2', false, 'deleteClip c2', 'Delete clip');
        expect(unfinishedLine(jobOf(move))).toBe('Job · 1 of 2 planned steps done — not done: delete the hum (failed)');
        tickJob(move, 'deleteClip', 'done', 'A3', false, 'deleteClip c1', 'Delete clip');
        expect(unfinishedLine(jobOf(move))).toBeNull();
    });
    it('looks never count as steps; one unplanned change shows no job line (its receipt says it)', () => {
        const move = 10;
        tickJob(move, 'readTimeline', 'done', 'A1', false, 'readTimeline', 'Read timeline');
        tickJob(move, 'moveClip', 'failed', 'A2', false, 'moveClip c1', 'Move clip');
        expect(jobOf(move)!.steps).toHaveLength(1);
        expect(jobLine(jobOf(move))).toBeNull();
    });

    it('"Not now" on a waiting step leaves it not done', () => {
        const move = 11;
        tickJob(move, 'deleteClip', 'done', 'A1', false, 'deleteClip c1', 'Delete clip');
        tickJob(move, 'deleteClip', 'waiting-for-ok', 'A2', false, 'deleteClip c2', 'Delete clip');
        tickJob(move, 'deleteClip', 'declined');
        expect(unfinishedLine(jobOf(move))).toBe('Job · 1 of 2 steps done — not done: Delete clip (you said not now)');
    });

    it('the chat shows the all-done line after a finished 2-step job, with no "unfinished" note to the AD', () => {
        const move = beginADMove();
        tickJob(move, 'moveClip', 'done', 'A1', false, 'moveClip c1', 'Move clip');
        tickJob(move, 'moveClip', 'done', 'A2', false, 'moveClip c2', 'Move clip');
        const turns: { role: string; content: string; step?: string; hidden?: boolean }[] = [];
        showUnfinishedJob((t) => turns.push(t as never));
        endADMove();
        expect(turns).toEqual([{ role: 'assistant', content: '', step: 'Job · 2 of 2 steps done' }]);
    });
});
