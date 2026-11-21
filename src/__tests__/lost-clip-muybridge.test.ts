/**
 * Lost-clip fix, Muybridge side (t_f88a92d1): the counterpart to the Bridge-side fix
 * (t_3f253758) — when a video job's async poll deadline fires, the already-billed job must
 * be resumed, never lost. Covers:
 *  - a pending result persists on the SEGMENT (keyed by id, never array position) and the
 *    AD/card never say "failed" while it's set;
 *  - `parsePollResult` turns a `/api/studio-bridge` `mode:'poll'` response into pending /
 *    failed (the maker's own reason, loud) / done;
 *  - `shouldLandResume` makes landing exactly-once safe: a job already cleared (or replaced
 *    by a different one) is never landed twice, so a concurrent/duplicate sweep tick never
 *    double-writes or double-bills.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useSegments } from '@/stores/segment-store';
import type { Segment, PendingTakeJob } from '@/lib/segments';
import { shotLines, buildTimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { parsePollResult, shouldLandResume, pendingEngineName } from '@/components/vpb/ltx/use-segment-runner';

const baseSeg = (over: Partial<Segment> = {}): Segment => ({
    id: 's1', timelineId: 'tl', trackId: 'tV1', job: 'image-to-video', start: 0, duration: 5,
    status: 'generating', prompt: 'a shot', source: { kind: 'none' }, clipId: null,
    ...over,
} as Segment);

const pendingJob = (over: Partial<PendingTakeJob> = {}): PendingTakeJob => ({
    jobId: 'job-1', pollToken: 'tok-1', manifestId: 'fal-seedance-2.5', message: 'Seedance 2.5 is still being made — StoryTown will bring it in when it lands.',
    isNewTake: false, startedAt: Date.now(),
    ...over,
});

describe('lost-clip fix (Muybridge side): pending persists on the segment', () => {
    beforeEach(() => { useSegments.setState({ projectId: 'p', segments: [], openId: null, selectedIds: [] }); });

    it('persists pendingJob on the SEGMENT by id (never array position), status stays generating', () => {
        const segs = [baseSeg({ id: 'a' }), baseSeg({ id: 'b' }), baseSeg({ id: 'c' })];
        useSegments.getState().setAll(segs);
        // Reorder the array (simulates a timeline reshuffle) — identity must follow the id, not the slot.
        useSegments.setState({ segments: [segs[2], segs[0], segs[1]] });
        useSegments.getState().update('b', { pendingJob: pendingJob() });

        const found = useSegments.getState().segments.find(s => s.id === 'b')!;
        expect(found.pendingJob?.jobId).toBe('job-1');
        expect(found.status).not.toBe('failed'); // still 'generating' — never surfaced as a failure

        const others = useSegments.getState().segments.filter(s => s.id !== 'b');
        expect(others.every(s => !s.pendingJob)).toBe(true);
    });

    it('a simulated reload (fresh store, same persisted segments) keeps the pending job intact', () => {
        useSegments.getState().setAll([baseSeg({ id: 'a', pendingJob: pendingJob() })]);
        const persisted = useSegments.getState().segments;
        // "Reload": a brand-new store hydrated from the same persisted array.
        useSegments.setState({ projectId: 'p', segments: [], openId: null, selectedIds: [] });
        useSegments.getState().setAll(persisted);
        expect(useSegments.getState().segments[0].pendingJob?.jobId).toBe('job-1');
    });

    it('the AD/card never say "failed" for a shot that is only still being made', () => {
        const seg = baseSeg({ id: 'a', status: 'generating', pendingJob: pendingJob() });
        expect(shotLines([seg])[0]).toContain('still being made');
        expect(shotLines([seg])[0]).not.toContain('failed');

        const snap = buildTimelineSnapshot(
            { editorModel: { timelines: [{ id: 'tl', name: 'Timeline', tracks: [] }] }, session: { transport: { currentTime: 0, timelineInOutMap: {} } } } as unknown as Parameters<typeof buildTimelineSnapshot>[0],
            [seg],
            { activeTimelineId: 'tl' },
        );
        expect(snap.segments[0].status).not.toBe('failed');
        expect(snap.segments[0].stillBeingMade).toBe(true);
    });

    it('once a take actually fails for real, pendingJob is gone and status says failed', () => {
        useSegments.getState().setAll([baseSeg({ id: 'a', pendingJob: pendingJob() })]);
        useSegments.getState().update('a', { status: 'failed', error: 'fal: content policy violation', pendingJob: undefined });
        const seg = useSegments.getState().segments[0];
        expect(seg.pendingJob).toBeUndefined();
        expect(shotLines([seg])[0]).toContain('failed');
    });
});

describe('parsePollResult: /api/studio-bridge mode:poll response → outcome', () => {
    it('still running: {done:false} → pending (nothing landed, nothing lost)', () => {
        expect(parsePollResult(true, 200, { done: false })).toEqual({ kind: 'pending' });
    });

    it('done with a CDN URL → done, carries the url', () => {
        expect(parsePollResult(true, 200, { done: true, cdnUrl: 'https://cdn/x.mp4', outputUrl: 'blob:ignored' }))
            .toEqual({ kind: 'done', url: 'https://cdn/x.mp4' });
    });

    it('done with only base64 output → done, carries a data: url', () => {
        const out = parsePollResult(true, 200, { done: true, outputBase64: 'AAA' });
        expect(out.kind).toBe('done');
        expect((out as { url: string }).url).toBe('data:video/mp4;base64,AAA');
    });

    it('an HTTP failure surfaces the MAKER\'S OWN reason, loud — never "check your dashboard"', () => {
        const out = parsePollResult(false, 422, { friendly: 'fal: content policy violation (prompt).' });
        expect(out).toEqual({ kind: 'failed', message: 'fal: content policy violation (prompt).' });
    });

    it('a failure body with no friendly text falls back to the raw error, never a generic dashboard message', () => {
        expect(parsePollResult(false, 500, { error: 'provider 500' })).toEqual({ kind: 'failed', message: 'provider 500' });
    });

    it('"done" with no url at all is a failure, not a silent success', () => {
        expect(parsePollResult(true, 200, { done: true })).toEqual({ kind: 'failed', message: 'The maker reported done but sent no video.' });
    });
});

describe('shouldLandResume: landing is exactly once, even with overlapping sweep ticks', () => {
    it('lands when the segment still carries the SAME pending job', () => {
        const seg = baseSeg({ pendingJob: pendingJob({ jobId: 'job-1' }) });
        expect(shouldLandResume(seg, 'job-1')).toBe(true);
    });

    it('refuses once another tick already cleared pendingJob (already landed) — no double-write', () => {
        const seg = baseSeg({ pendingJob: undefined });
        expect(shouldLandResume(seg, 'job-1')).toBe(false);
    });

    it('refuses when a DIFFERENT job has since started on this shot — never lands a stale result', () => {
        const seg = baseSeg({ pendingJob: pendingJob({ jobId: 'job-2' }) });
        expect(shouldLandResume(seg, 'job-1')).toBe(false);
    });

    it('refuses when the segment itself is gone', () => {
        expect(shouldLandResume(undefined, 'job-1')).toBe(false);
    });
});

describe('pendingEngineName: a still-running take speaks the MODEL\'s name, never a code id', () => {
    it('engineName set (the normal case, run() just filled it from provider.name) → it', () => {
        expect(pendingEngineName(pendingJob({ engineName: 'MiniMax H3 Max', modelId: 'minimax-h3-max', manifestId: 'fal-minimax' })))
            .toBe('MiniMax H3 Max');
    });

    it('old saved job with no engineName → falls back to modelId', () => {
        expect(pendingEngineName(pendingJob({ engineName: undefined, modelId: 'minimax-h3-max', manifestId: 'fal-minimax' })))
            .toBe('minimax-h3-max');
    });

    it('neither engineName nor modelId → \u2018The model\u2019, never undefined/blank', () => {
        expect(pendingEngineName(pendingJob({ engineName: undefined, modelId: undefined, manifestId: 'fal-minimax' })))
            .toBe('The model');
    });

    it('never returns the manifestId, even when it is the only id around', () => {
        const name = pendingEngineName(pendingJob({ engineName: undefined, modelId: undefined, manifestId: 'fal-minimax' }));
        expect(name).not.toBe('fal-minimax');
    });

    it('null/undefined pending job → \u2018The model\u2019 (never throws)', () => {
        expect(pendingEngineName(undefined)).toBe('The model');
        expect(pendingEngineName(null)).toBe('The model');
    });
});
