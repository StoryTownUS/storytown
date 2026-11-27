/** The Training page, live (owner 2026-11-20): previews as one filmstrip row per test in step order, the pod's step rows
 *  in plain words, and the stuck rule (no new output for 10 min while it runs → the amber line). */
import { describe, expect, it } from 'vitest';
import { lastActivityLine, previewRows, trainStepLines, trainStuckLine, TRAIN_QUIET_MIN } from '@/lib/training/training-live';
import type { TrainStatus } from '@/lib/training/training-gate';

const f = (step: number, index: number, ext = 'mp4') => ({ step, index, url: `/gate/train/j/file?path=samples/step_${String(step).padStart(6, '0')}_${index}.${ext}` });
const base: TrainStatus = { jobId: 'j', phase: 'training', step: 412, total: 2000, metrics: {}, s_per_step: null, previews: [], checkpoints: [], error: null, started: 1000 };

describe('previewRows — one row per test, step order', () => {
  it('groups by the trainer\'s sample number and sorts each row 0 → 250 → 500, whatever order the pod lists', () => {
    const rows = previewRows({ previews: [f(500, 2), f(0, 1), f(250, 1), f(0, 2), f(500, 1), f(250, 2)] });
    expect(rows.map((r) => r.index)).toEqual([1, 2]);
    expect(rows[0].cells.map((c) => c.step)).toEqual([0, 250, 500]);
    expect(rows[1].cells.map((c) => c.step)).toEqual([0, 250, 500]);
    expect(rows[1].cells[0].url).toContain('step_000000_2.mp4');
  });
  it('a row for every asked preview even before its first file; the round being made = a "making…" cell where its file is missing', () => {
    const rows = previewRows({ previews: [f(0, 1)], previews_at: 0 }, { preset: 'look', trigger: 'T', previews: ['a red door', 'a blue sky', 'rain'] });
    expect(rows.map((r) => [r.index, r.prompt, r.cells.length, r.making])).toEqual([[1, 'a red door', 1, null], [2, 'a blue sky', 0, 0], [3, 'rain', 0, 0]]);
  });
  it('no round running → no making cell; non-video files are not cells', () => {
    const rows = previewRows({ previews: [f(0, 1), f(0, 1, 'wav')], previews_at: null });
    expect(rows[0].cells).toHaveLength(1);
    expect(rows[0].making).toBeNull();
  });
  it('the original = the job\'s stored test clip for that row (tests[index - 1], by id); none stored → null', () => {
    const rows = previewRows({ previews: [] }, { preset: 'music', trigger: 'T', previews: [{ prompt: 'p', audio: 'tests/take3.mp4.wav' }, { prompt: 'q', audio: 'tests/x.mp4.wav' }] },
      [{ id: 'c3', path: 'u/ds/take3.mp4' }]);
    expect(rows.map((r) => [r.clipId, r.clipPath])).toEqual([['c3', 'u/ds/take3.mp4'], [null, null]]);
  });
});

describe('the stuck rule', () => {
  const now = 5_000_000;
  const at = (quietMin: number, phase: TrainStatus['phase'] = 'training'): TrainStatus => ({ ...base, phase, last_output: 2000, quiet_s: quietMin * 60, seen_at: now });
  it(`running and quiet for ${TRAIN_QUIET_MIN} min → amber line; 9 min → none`, () => {
    expect(trainStuckLine(at(10), now)).toBe('No progress for 10 min — it may be stuck');
    expect(trainStuckLine(at(9), now)).toBeNull();
  });
  it('counts the time since the page read it too (the pod answered 8 min quiet, 3 min ago)', () => {
    expect(trainStuckLine(at(8), now + 3 * 60_000)).toBe('No progress for 11 min — it may be stuck');
  });
  it('never on an ended run or an old pod (no quiet_s)', () => {
    for (const p of ['done', 'failed', 'stopped'] as const) expect(trainStuckLine(at(60, p), now)).toBeNull();
    expect(trainStuckLine({ ...base, seen_at: now }, now)).toBeNull();
    expect(lastActivityLine({ ...base }, now)).toBeNull();
  });
  it('"Last activity: 20 s ago" / "… 3 min ago"', () => {
    expect(lastActivityLine({ ...base, quiet_s: 20, seen_at: now }, now)).toBe('Last activity: 20 s ago');
    expect(lastActivityLine({ ...base, quiet_s: 180, seen_at: now }, now)).toBe('Last activity: 3 min ago');
  });
});

describe('the step rows, in plain words', () => {
  it('✓ with time per stage, ● Training — step N of T with the now line, ○ pending, ✗ failed', () => {
    const s: TrainStatus = { ...base, now: 'Making previews 2 of 3 (step 250)', last_output: 4000, quiet_s: 0, seen_at: 0,
      steps: [{ id: 'download', label: 'Download clips', state: 'done', started: 1000, ended: 1180 },
        { id: 'prepare', label: 'Prepare clips', state: 'done', started: 1180, ended: 1300 },
        { id: 'load', label: 'Load LTX', state: 'done', started: 1300, ended: 1400 },
        { id: 'train', label: 'Training', state: 'running', started: 1400, ended: null },
        { id: 'finish', label: 'Save the last version', state: 'pending', started: null, ended: null }] };
    expect(trainStepLines(s, 0)).toEqual(['✓ Download clips · 3 min', '✓ Prepare clips · 2 min', '✓ Load LTX · 2 min',
      '● Training — step 412 of 2000 · Making previews 2 of 3 (step 250) · 43 min so far', '○ Save the last version']);
    expect(trainStepLines({ ...s, now: 'Training' }, 0)[3]).toBe('● Training — step 412 of 2000 · 43 min so far');
    const failed = { ...s, phase: 'failed' as const, steps: s.steps!.map((x) => x.id === 'train' ? { ...x, state: 'failed' as const } : x) };
    expect(trainStepLines(failed, 0)[3]).toBe('✗ Training · failed after 43 min');
    expect(trainStepLines({ ...failed, phase: 'stopped' }, 0)[3]).toBe('■ Training · stopped after 43 min');
  });
});
