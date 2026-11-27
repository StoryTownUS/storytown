// TRAINING SETTINGS LOCK — the page refuses exactly what the GPU pod refuses (gpu-pod/train/make_config.py on lab/ltx,
// itself locked through Lightricks' trainer checker). Same cases as the pod's test_make_config.py.
import { describe, expect, it } from 'vitest';
import { autoLengths, bucketsOf, checkChoices, defaultBucket, clipFrames, FRAME_CHOICES, HELP, lengthFor, PRESET_CHOICES, RESOLUTIONS, type TrainChoices } from '@/lib/training/training-choices';
import shared from '../../gpu-pod/train/choice-cases.json';
import { checkTrainBody, minutesLeft, TrainError, type TrainStatus } from '@/lib/training/training-gate';

const ok: TrainChoices = { preset: 'actor', trigger: 'ANA_OBJ' };
const refused = (c: unknown) => {
  try {
    checkChoices(c as TrainChoices);
    return false;
  } catch {
    return true;
  }
};

describe('training settings refuse what the pod refuses', () => {
  it.each([
    ['unknown choice', { ...ok, optimizer_type: 'sgd' }],
    ['bad preset', { ...ok, preset: 'full_finetune' }],
    ['trigger with spaces', { ...ok, trigger: 'ana obj' }],
    ['bucket not multiple of 32', { ...ok, bucket: [1000, 704, 121] }],
    ['frames not 8n+1', { ...ok, bucket: [1280, 704, 120] }],
    ['over 1920×1088 pixels', { ...ok, bucket: [3840, 2176, 121] }],
    ['portrait over the pixel cap', { ...ok, bucket: [1280, 1920, 121] }],
    ['5 previews', { ...ok, previews: ['a', 'a', 'a', 'a', 'a'] }],
    ['performance preview escaping the job', { preset: 'performance', trigger: 'P_K', previews: [{ prompt: 'x', reference_video: '../../etc/passwd' }] }],
    ['learning rate off the list', { ...ok, learning_rate: 1 }],
    ['rank off the list', { ...ok, rank: 48 }],
    ['steps out of range', { ...ok, steps: 20 }],
    ['layers off the list', { ...ok, layers: 'everything' }],
    ['voice on a look', { preset: 'look', trigger: 'L_K', voice: true }],
    ['start frame on performance', { preset: 'performance', trigger: 'P_K', start_frame: true }],
    ['batch 3', { ...ok, batch: 3 }],
    ['guidance 9', { ...ok, guidance: 9 }],
    ['seed as text', { ...ok, seed: '42' }],
    ['vram not full/low', { ...ok, vram: 'tiny' }],
  ])('refuses: %s', (_n, c) => expect(refused(c)).toBe(true));

  it('accepts portrait and every advanced knob from the lists', () => {
    expect(refused({ ...ok, bucket: [704, 1280, 121] })).toBe(false);
    expect(checkChoices({ ...ok, bucket: [704, 1280, 121], learning_rate: 5e-5, steps: 3000, rank: 64, alpha: 32,
      layers: 'attention+ff', start_frame: true, batch: 2, accumulation: 4, preview_every: 500, preview_steps: 40,
      guidance: 4, seed: 7, vram: 'low', previews: ['she turns'] })).toEqual({ steps: 3000, every: 500 });
  });

  // The SAME file the pod's settings lock (gpu-pod/train/test_make_config.py) runs — both sides must agree on every case.
  it.each(shared.cases.map((c) => [c.name, c] as const))('shared with the pod: %s', (_n, c) => {
    expect(refused(c.choices)).toBe(c.refused);
    if ('buckets' in c) expect(bucketsOf(c.choices as TrainChoices)).toEqual(c.buckets); // same clip sizes as the pod resolves
  });

  it('Music → picture defaults to 768×448 · 97 (owner 2026-11-19); every other preset keeps 1280×704 · 121', () => {
    expect(defaultBucket('music')).toEqual([768, 448, 97]);
    for (const p of ['actor', 'look', 'performance'] as const) expect(defaultBucket(p)).toEqual([1280, 704, 121]);
    expect(RESOLUTIONS).toContainEqual({ w: 768, h: 448, shape: 'landscape' });
    expect(HELP.preset).toContain('trains on the first 4 seconds of each clip at 768×448 — clips must be at least 4.1 s');
    expect(autoLengths([{ seconds: 6 }], defaultBucket('music')[2])).toEqual([97]);
  });

  it('every preset in the "What to train" list is one the pod accepts, and its "?" text names it', () => {
    for (const p of PRESET_CHOICES) expect(refused({ preset: p.id, trigger: 'T_K' })).toBe(false);
    expect(PRESET_CHOICES.map((p) => p.id)).toContain('music');
    expect(HELP.preset).toContain('Music → picture');
    expect(HELP.preset).toContain('players and the conductor move');
  });

  it('every size and length the Advanced menu offers is one the pod accepts', () => {
    for (const r of RESOLUTIONS) for (const f of FRAME_CHOICES) expect(refused({ ...ok, bucket: [r.w, r.h, f] })).toBe(false);
  });

  it('every setting shown has its plain-words help', () => {
    for (const k of ['preset', 'trigger', 'length', 'strength', 'learning_rate', 'steps', 'rank', 'layers', 'bucket',
      'frames', 'lengths', 'voice', 'start_frame', 'batch', 'preview_every', 'preview_steps', 'seed', 'vram']) expect(HELP[k]?.length).toBeGreaterThan(20);
  });
});

describe('training request body refuses what the pod refuses', () => {
  const clip = { name: 'take03.mp4', url: 'https://x.supabase.co/s/take03.mp4', caption: 'ANA_OBJ, close-up' };
  const bad = (clips: unknown[]) => {
    try {
      checkTrainBody(ok, clips as never);
      return null;
    } catch (e) {
      return (e as TrainError).kind;
    }
  };
  it('accepts a good clip', () => expect(bad([clip])).toBeNull());
  it.each([
    ['no clips', []],
    ['http url', [{ ...clip, url: 'http://x/a.mp4' }]],
    ['path in name', [{ ...clip, name: '../a.mp4' }]],
    ['not a video name', [{ ...clip, name: 'a.txt' }]],
    ['duplicate names', [clip, clip]],
    ['empty caption', [{ ...clip, caption: '' }]],
  ])('refuses: %s (as bad input)', (_n, clips) => expect(bad(clips)).toBe('bad-input'));
});

describe('time left is measured, never guessed', () => {
  const s = (o: Partial<TrainStatus>): TrainStatus => ({ jobId: 'j', phase: 'training', step: 100, total: 2000, metrics: {},
    s_per_step: 74.9, previews: [], checkpoints: [], error: null, started: 0, ...o });
  it('says nothing before the first step', () => expect(minutesLeft(s({ step: 0 }), 100)).toBeNull());
  it('uses wall time, not the trainer s_per_step', () => expect(minutesLeft(s({}), 1500)).toBe(Math.round((1900 * 15) / 60)));
});

describe('clip lengths: Auto (fit my clips)', () => {
  const c = (seconds: number, fps?: number) => ({ seconds, fps });
  it('a clip goes to the longest length it fills; shorter than all → skipped', () => {
    expect(lengthFor(130, [49, 97, 121])).toBe(121);
    expect(lengthFor(100, [49, 97, 121])).toBe(97);
    expect(lengthFor(40, [49, 97, 121])).toBeNull();
  });
  it('frames = the clip\'s own rate (24 assumed when unknown): 5.0 s at 24 fps is 120 frames, one short of 121', () => {
    expect(clipFrames(c(5))).toBe(120);
    expect(clipFrames(c(121 / 24))).toBe(121);
    expect(clipFrames(c(5, 30))).toBe(150);
  });
  it('all clips long enough → the one longest length (no extra lengths for nothing)', () => {
    expect(autoLengths([c(6), c(8), c(10)])).toEqual([121]);
  });
  it('mixed 2–5 s clips → up to 3 lengths that keep the most footage', () => {
    expect(autoLengths([c(2.1), c(2.2), c(4.1), c(4.2), c(5.2), c(6)])).toEqual([49, 97, 121]);
  });
  it('never more than 3, never longer than the picked frames, unknown lengths ignored', () => {
    const many = [c(2.1), c(4.1), c(5.2), c(6.8), c(11), c(0)];
    const all = autoLengths(many, 257);
    expect(all.length).toBeLessThanOrEqual(3);
    expect(Math.max(...autoLengths(many))).toBeLessThanOrEqual(121);
    expect(autoLengths([c(0)])).toEqual([121]);
  });
  it('whatever Auto picks, the pod accepts (batch 1)', () => {
    const ls = autoLengths([c(2.1), c(4.1), c(5.2)]);
    expect(refused({ preset: 'music', trigger: 'T_K', buckets: ls.map((f) => [1280, 704, f]) })).toBe(false);
  });
});
