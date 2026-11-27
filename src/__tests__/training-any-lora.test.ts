// ANY-LoRA LOCK (owner 2026-11-19) — "A LoRA can be anything: an orchestra, ants digging, dramatic skies."
// Person checks (people count, one person, voice 80%, consent) are Actor-only; every other kind gets only the generic
// checks. One clipFlag for the card, the Flagged filter and the AD read; hold-out per kind, stable by id.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/training/training-storage', () => ({ uploadClip: vi.fn(async () => 'u1/d1/clips/x.mp4') }));

import { clipFlag, HOLD_OUT, isReady, notReadyReason, pickHoldOut, readiness, type DatasetClip } from '@/lib/training/training-readiness';
import { trainingLines } from '@/lib/training/training-report';
import { useTrainingStore, type StudioClip } from '@/stores/training-store';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';

const clip = (i: number, o: Partial<StudioClip> = {}): StudioClip => ({ id: `c${i}`, name: `take${i}.mp4`, scene: 'S', seconds: 6,
  hasVoice: true, people: 1, caption: 'x', captionBy: 'person', reviewed: true, leftOut: false, heldOut: false, uploaded: true, ...o });
const set = (n: number, o: Partial<StudioClip> = {}) => Array.from({ length: n }, (_, i) => clip(i, o));
// the run's checks (training-readiness `Checks`): an actor = Subject + "This is a real person" + their voice
const K = { actor: { preset: 'actor', person: true, voice: true }, music: { preset: 'music' }, look: { preset: 'look' }, performance: { preset: 'performance' } } as const;
const go = (preset: keyof typeof K) => ({ ...K[preset], consent: preset === 'actor', podReady: true });
const PERSON_LINES = ['checked', 'people', 'voice', 'consent'];

describe('readiness per kind', () => {
  it('music: 30 people + sound in every clip → ready, no person line at all', () => {
    const l = readiness(set(25, { people: 30, hasVoice: false, hasSound: true }), go('music'));
    expect(isReady(l)).toBe(true);
    expect(l.map((x) => x.id).filter((id) => PERSON_LINES.includes(id))).toEqual([]);
  });
  it('film look: people never counted (null) + no voice → ready (the checklist never waits on a count it never makes)', () =>
    expect(isReady(readiness(set(25, { people: null, hasVoice: false }), { ...go('look'), consent: false }))).toBe(true));
  it('actor: a clip with 2 people is flagged and blocks', () => {
    const clips = [...set(25), clip(99, { people: 2 })];
    expect(clipFlag(clips[25], K.actor, [121])).toBe('two people');
    expect(notReadyReason(readiness(clips, go('actor')))).toContain('more than one person');
  });
  it('actor: people not checked yet still blocks', () =>
    expect(notReadyReason(readiness(set(25, { people: null }), go('actor')))).toContain('not checked yet'));
});

describe('clipFlag — one flag per clip', () => {
  const L = [121];
  it('every kind: upload error, caption failed, too short', () => {
    for (const p of ['actor', 'music', 'look', 'performance'] as const) {
      expect(clipFlag(clip(1, { uploadError: 'refused' }), K[p], L)).toBe('refused');
      expect(clipFlag(clip(1, { captionError: 'boom' }), K[p], L)).toBe('caption failed');
      expect(clipFlag(clip(1, { seconds: 1, hasSound: true }), K[p], L)).toBe('too short');
    }
  });
  it('person flags are Actor-only', () => {
    const crowd = clip(1, { people: 40, hasVoice: false, hasSound: true });
    expect(clipFlag(crowd, K.actor, L)).toBe('two people');
    expect(clipFlag(clip(1, { hasVoice: false }), K.actor, L)).toBe('no voice');
    for (const p of ['music', 'look', 'performance'] as const) expect(clipFlag(crowd, K[p], L)).toBe('');
  });
  it('music: no sound / not checked for sound', () => {
    expect(clipFlag(clip(1, { hasSound: false }), K.music, L)).toBe('no sound');
    expect(clipFlag(clip(1, { hasSound: null }), K.music, L)).toBe('not checked for sound');
    expect(clipFlag(clip(1, { hasSound: false }), K.look, L)).toBe('');
    // still waiting in the upload line: sound not read yet — not flagged (owner 2026-11-20: 80 of 81 orchestra clips said Flagged)
    expect(clipFlag(clip(1, { uploaded: false }), K.music, L)).toBe('');
    expect(clipFlag(clip(1, { uploaded: false, hasSound: null }), K.music, L)).toBe('not checked for sound');
  });
});

describe('hold-out per kind, stable by id', () => {
  it('actor: reviewed single-person clips only', () => {
    const clips = [clip(0, { people: 2 }), clip(1, { reviewed: false }), clip(2), clip(3), clip(4), clip(5)];
    expect(pickHoldOut(clips, K.actor)).toEqual(['c2', 'c3', 'c4']);
  });
  it('other kinds: first 3 reviewed, not left out, long enough — people never looked at', () => {
    const clips = [clip(0, { leftOut: true }), clip(1, { seconds: 1 }), clip(2, { people: null }), clip(3, { people: 12 }), clip(4, { reviewed: false }), clip(5), clip(6)];
    expect(pickHoldOut(clips, K.look, [121])).toEqual(['c2', 'c3', 'c5']);
  });
  it('music: with sound', () => {
    const clips = [clip(0, { hasSound: false }), clip(1, { hasSound: null }), ...[2, 3, 4].map((i) => clip(i, { hasSound: true, people: 30 }))];
    expect(pickHoldOut(clips, K.music, [97])).toEqual(['c2', 'c3', 'c4']);
  });
  it('same ids after a reload and after more clips are added', () => {
    const clips = set(10, { people: null });
    const first = pickHoldOut(clips, K.look, [121]);
    expect(pickHoldOut(JSON.parse(JSON.stringify([...clips, clip(50)])) as DatasetClip[], K.look, [121])).toEqual(first);
  });
  it('fewer than 3 qualify → said plainly, not blocking', () => {
    const clips = set(23, { hasSound: true }).map((c, i) => ({ ...c, reviewed: i < 2 })); // only 2 reviewed
    const line = readiness(clips, go('music')).find((l) => l.id === 'holdout')!;
    expect(line.ok).toBe(true);
    expect(line.text).toBe(`Only 2 of ${HOLD_OUT} test clips (reviewed, long enough, with sound) — each version is tested on fewer`);
    expect(readiness(set(25, { hasSound: true }), go('music')).find((l) => l.id === 'holdout')!.text).toBe('3 clips kept aside to test each version');
  });
});

describe('no people count for any kind but Actor', () => {
  it('approving a music clip never sets a people count; approving an actor clip does', () => {
    useTrainingStore.setState({ clips: [clip(1, { people: null, reviewed: false })], choices: { preset: 'music', trigger: 'ORCH' } });
    useTrainingStore.getState().approve(['c1']);
    expect(useTrainingStore.getState().clips[0]).toMatchObject({ reviewed: true, people: null });
    useTrainingStore.setState({ target: { kind: 'actor', entityId: 'e1', name: 'Ana', person: true }, clips: [clip(1, { people: null, reviewed: false })], choices: { preset: 'actor', trigger: 'ANA' } });
    useTrainingStore.getState().approve(['c1']);
    expect(useTrainingStore.getState().clips[0].people).toBe(1);
  });
  it('adding clips never writes a people count (spy on every clip patch)', async () => {
    setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
    useTrainingStore.setState({ clips: [], choices: { preset: 'look', trigger: 'SKY' } });
    const spy = vi.spyOn(useTrainingStore.getState(), 'updateClip');
    await useTrainingStore.getState().addFiles([{ file: new File(['x'], 'sky.mp4'), scene: 'S' }]);
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    expect(spy.mock.calls.some(([, patch]) => 'people' in patch)).toBe(false);
    expect(useTrainingStore.getState().clips[0].people).toBeNull();
  });
});

describe('the AD reads the same flags the cards show', () => {
  const read = (preset: 'actor' | 'music', clips: StudioClip[]) => trainingLines({ target: { kind: preset, entityId: 'e1', name: 'X', person: preset === 'actor' }, consent: true,
    podReady: true, paid: true, clips, job: null, kept: [], choices: { preset, trigger: 'X_ST' } }).join('\n');
  it('music: no person words, the sound flag named', () => {
    const clips = [...set(24, { people: 30, hasVoice: false, hasSound: true }), clip(90, { name: 'quiet.mp4', hasSound: false })];
    const out = read('music', clips);
    expect(out).toContain(`Flagged: quiet.mp4 (${clipFlag(clips[24], K.music, [97])})`);
    expect(out).not.toMatch(/two people|no voice|one person|consent/i);
  });
  it('actor: the two-people flag is the card\'s own word', () => {
    const clips = [...set(24), clip(90, { name: 'pair.mp4', people: 2 })];
    expect(read('actor', clips)).toContain(`Flagged: pair.mp4 (${clipFlag(clips[24], K.actor, [121])})`);
  });
});
