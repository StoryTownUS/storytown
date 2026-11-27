// READY-TO-TRAIN LOCK — Train stays disabled while any line is open, AI captions never count as reviewed,
// actor training needs likeness consent, and the reason is always said.
import { describe, expect, it } from 'vitest';
import { isReady, notReadyReason, pickHoldOut, readiness, trainingClips, type DatasetClip } from '@/lib/training/training-readiness';

const clip = (i: number, o: Partial<DatasetClip> = {}): DatasetClip => ({ id: `c${i}`, name: `take${i}.mp4`, seconds: 6,
  hasVoice: true, people: 1, caption: 'x', captionBy: 'person', reviewed: true, leftOut: false, heldOut: false, uploaded: true, ...o });
const set = (n: number, o: Partial<DatasetClip> = {}) => Array.from({ length: n }, (_, i) => clip(i, o));
// an actor = Subject + "This is a real person" + their voice (owner 2026-11-19: checks key off those, not the preset name)
const go = { preset: 'actor' as const, person: true, voice: true, consent: true, podReady: true };

describe('ready to train', () => {
  it('25 reviewed single-person clips with consent and a GPU → ready', () => expect(isReady(readiness(set(25), go))).toBe(true));
  it('AI captions not reviewed by a person block training, with the reason', () => {
    const l = readiness(set(25, { captionBy: 'ai', reviewed: false }), go);
    expect(isReady(l)).toBe(false);
    expect(notReadyReason(l)).toContain('not reviewed by a person');
  });
  it('actor training without consent is blocked', () => expect(notReadyReason(readiness(set(25), { ...go, consent: false }))).toContain('consent'));
  it('too few clips is blocked', () => expect(notReadyReason(readiness(set(5), go))).toContain('20+ needed'));
  it('two-person clips block actor training until left out', () => {
    const clips = [...set(25), clip(99, { people: 2 })];
    expect(isReady(readiness(clips, go))).toBe(false);
    clips[25].leftOut = true;
    expect(isReady(readiness(clips, go))).toBe(true);
  });
  it('no GPU → blocked, said plainly', () => expect(notReadyReason(readiness(set(25), { ...go, podReady: false }))).toContain('GPU'));
  it('held-out clips are never trained on', () => {
    const clips = set(25);
    for (const id of pickHoldOut(clips, go)) clips.find((c) => c.id === id)!.heldOut = true;
    expect(trainingClips(clips)).toHaveLength(22);
  });
});

describe('music → picture needs the sound', () => {
  const music = { preset: 'music' as const, consent: false, podReady: true };
  it('clips with sound → ready (no likeness consent asked)', () => expect(isReady(readiness(set(25, { hasSound: true }), music))).toBe(true));
  it('clips without sound block Train, said plainly with the count', () => {
    const clips = [...set(22, { hasSound: true }), clip(90, { hasSound: false }), clip(91, { hasSound: false })];
    expect(notReadyReason(readiness(clips, music))).toBe('2 clips have no sound — music → picture needs the sound');
  });
  it('sound not checked → blocked too (never trained on a guess)', () =>
    expect(notReadyReason(readiness(set(25), music))).toContain('not checked for sound'));
  it('other presets never ask for sound', () => expect(isReady(readiness(set(25, { hasSound: false }), go))).toBe(true));
});

describe('clip lengths are said plainly', () => {
  const lens = { ...go, lengths: [49, 97, 121] };
  const line = (clips: DatasetClip[], o = lens) => readiness(clips, o).find((l) => l.id === 'lengths')!.text;
  it('says how many clips fit each length', () => {
    const clips = [...set(10, { seconds: 2.5 }), ...set(10, { seconds: 4.5 }).map((c, i) => ({ ...c, id: `b${i}` })), ...set(5).map((c, i) => ({ ...c, id: `d${i}` }))];
    expect(line(clips)).toContain('49 frames (2 s): 10 · 97 frames (4 s): 10 · 121 frames (5 s): 5');
  });
  it('clips too short for every length are named, skipped, and not counted', () => {
    const clips = [...set(20), clip(70, { name: 'tiny.mp4', seconds: 1 })];
    expect(line(clips)).toContain('1 too short for every length (under 2 s), skipped: tiny.mp4');
    expect(readiness(clips, lens)[0].text).toBe('20 clips to train on (20+ needed)');
  });
  it('a too-short clip can drop the run below the minimum → blocked', () =>
    expect(notReadyReason(readiness([...set(19), clip(70, { seconds: 1 })], lens))).toContain('20+ needed'));
});

describe('the AD reads the same music + lengths lines the page shows', () => {
  it('names "Music → picture", the lengths, and the no-sound reason', async () => {
    const { trainingLines } = await import('@/lib/training/training-report');
    const out = trainingLines({ target: { kind: 'music', entityId: 'e1', name: 'Klotho orchestra' }, consent: false, podReady: true, paid: true,
      clips: [...set(24, { hasSound: true }), clip(99, { hasSound: false })], job: null, kept: [],
      choices: { preset: 'music', trigger: 'KLOTHO_ORCH', buckets: [[1280, 704, 49], [1280, 704, 97], [1280, 704, 121]] } }).join('\n');
    expect(out).toContain('what to train Music → picture');
    expect(out).toContain('49 / 97 / 121 frames');
    expect(out).toContain('1 clips have no sound — music → picture needs the sound');
  });
});
