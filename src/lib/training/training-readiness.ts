/**
 * "Ready to train?" — the checklist that decides whether Train is enabled. The page shows every line; the AD's
 * startTraining tool refuses with the SAME lines. Train is never enabled while a line is open, and the reason is
 * always said. Lock: `src/__tests__/training-readiness.test.ts`.
 */
import { clipFrames, defaultBucket, lengthFor, seconds as secs, type TrainChoices, type TrainPreset } from './training-choices';

/** What a run checks beyond the generic lines (owner 2026-11-19, "What do you want to train?"): `person` = Subject +
 *  "This is a real person" (people count, one person, consent); `voice` = Subject + "Include their voice?" (the voice
 *  line). A dog or a product: neither unless asked. Never keyed off the preset's name alone. */
export interface Checks { preset: TrainPreset; person?: boolean; voice?: boolean }
/** The run's checks from its settings + the target's "This is a real person" (store, page and AD read this one). */
export const checksOf = (c: Pick<TrainChoices, 'preset' | 'voice'>, person: boolean | undefined): Checks =>
  ({ preset: c.preset, person: c.preset === 'actor' && !!person, voice: c.preset === 'actor' && c.voice !== false });

export interface DatasetClip {
  id: string;
  name: string;
  seconds: number;
  hasVoice: boolean;
  /** Has a sound track (read from the file on add). undefined/null = not known — music → picture needs it known. */
  hasSound?: boolean | null;
  /** The clip's own frame rate when the file says it (else training-choices FPS is assumed). */
  fps?: number;
  people: number | null; // null = not checked yet
  caption: string;
  captionBy: 'ai' | 'person';
  reviewed: boolean; // a PERSON approved this caption (AI drafts never count)
  leftOut: boolean;
  heldOut: boolean; // kept out of training to test each version against (owner item 4)
  uploaded: boolean;
}
export interface ReadyLine { id: string; ok: boolean; text: string }

export const MIN_CLIPS = 20;
export const HOLD_OUT = 3;

/** Clips that will really be trained on. */
export const trainingClips = <T extends DatasetClip>(clips: T[]): T[] => clips.filter((c) => !c.leftOut && !c.heldOut);

/** Clips too short for every length (known length only) — the trainer skips them. */
export const tooShort = <T extends DatasetClip>(clips: T[], lengths: readonly number[]): T[] =>
  clips.filter((c) => c.seconds > 0 && lengthFor(clipFrames(c), lengths) === null);

/** Picks the hold-out clips by id (owner item 4), stable across reloads (the clips keep their order). A real person: the
 *  first HOLD_OUT reviewed single-person clips. Anything else (a dog, an orchestra, ants, skies…): the first HOLD_OUT
 *  reviewed clips long enough for a length (music: with sound) — never a person check. Always uploaded. */
export function pickHoldOut(clips: DatasetClip[], k: Checks, lengths: readonly number[] = [defaultBucket(k.preset)[2]]): string[] {
  const short = new Set(tooShort(clips, lengths).map((c) => c.id));
  // uploaded: a test clip goes to the GPU too (its preview needs the file)
  const usable = clips.filter((c) => !c.leftOut && c.reviewed && c.uploaded && (k.person ? c.people === 1 : !short.has(c.id) && (k.preset !== 'music' || c.hasSound === true)));
  // The user's own pick wins (Lightricks' train skill: validation = training-set prompts, "reusing user examples where
  // available"). Usable marked clips are kept as-is (max 4 = their cap); only when none are marked does it auto-pick.
  const marked = usable.filter((c) => c.heldOut);
  if (marked.length) return marked.slice(0, 4).map((c) => c.id);
  return usable.slice(0, HOLD_OUT).map((c) => c.id);
}

/** The run's previews = its held-out test clips, in hold-out order (row N of the filmstrip = `tests[N-1]`, by id). Each is
 *  Lightricks' own validation-sample shape (make_config.py → ltx-trainer validation.samples): music = a2v_lora.yaml's
 *  `{prompt, audio}` (the clip's sound is given, the picture is made — the pod's run_train.py extracts `tests/<name>.wav`
 *  from the clip with ffmpeg); performance = `{prompt, reference_video}`; other kinds = the caption as the prompt.
 *  The clips reach the pod as `test` clips (downloaded to `tests/`, never in dataset.json). Max 4 = their cap. */
export function previewsFor<T extends { id: string; name: string; caption: string }>(preset: TrainPreset, tests: T[]): TrainChoices['previews'] {
  const prompt = (c: T) => c.caption.trim().slice(0, 2000); // ponytail: the pod's string cap; captions are rarely that long
  const t = tests.slice(0, 4);
  if (preset === 'music') return t.map((c) => ({ prompt: prompt(c), audio: `tests/${c.name}.wav` }));
  if (preset === 'performance') return t.map((c) => ({ prompt: prompt(c), reference_video: `tests/${c.name}` }));
  return t.map(prompt);
}

/** THE flag a clip's card shows ('' = none) — the card, the "Flagged" filter and the AD read all use this one.
 *  Person flags: a real person only; voice: "Include their voice?" only (owner 2026-11-19); music: the sound; every
 *  kind: upload / caption / too short. */
export function clipFlag(c: DatasetClip & { uploadError?: string; captionError?: string }, k: Checks, lengths: readonly number[]): string {
  if (c.uploadError) return c.uploadError;
  if (c.captionError) return 'caption failed';
  if (tooShort([c], lengths).length) return 'too short';
  if (k.person && c.people !== null && c.people > 1) return 'two people';
  if (k.voice && !c.hasVoice) return 'no voice';
  // A clip still waiting in the upload line has not had its sound read yet (read when its turn comes) — not a flag.
  if (k.preset === 'music' && c.hasSound === undefined && !c.uploaded) return '';
  if (k.preset === 'music') return c.hasSound === false ? 'no sound' : c.hasSound == null ? 'not checked for sound' : '';
  return '';
}

/** `lengths` = the frames of each clip size the run uses (`bucketsOf(choices)`); default = the preset's own length (`defaultBucket`). */
export function readiness(clips: DatasetClip[], o: Checks & { consent: boolean; podReady: boolean; lengths?: readonly number[] }): ReadyLine[] {
  const lengths = o.lengths?.length ? o.lengths : [defaultBucket(o.preset)[2]];
  const all = trainingClips(clips);
  const short = tooShort(all, lengths);
  const used = all.filter((c) => !short.includes(c));
  const notUploaded = used.filter((c) => !c.uploaded).length;
  const notReviewed = used.filter((c) => !c.reviewed).length;
  const lines: ReadyLine[] = [
    { id: 'count', ok: used.length >= MIN_CLIPS, text: `${used.length} clips to train on (${MIN_CLIPS}+ needed)` },
    { id: 'uploaded', ok: notUploaded === 0, text: notUploaded ? `${notUploaded} clips still uploading` : 'Every clip uploaded' },
    { id: 'reviewed', ok: notReviewed === 0, text: notReviewed ? `${notReviewed} captions not reviewed by a person yet` : 'Every caption reviewed' },
  ];
  // Clip lengths: how many clips go to each length; clips too short for all of them are skipped (said, not blocking).
  const per = lengths.map((l) => `${l} frames (${secs(l)} s): ${used.filter((c) => c.seconds > 0 && lengthFor(clipFrames(c), lengths) === l).length}`);
  const unknown = used.filter((c) => !(c.seconds > 0)).length;
  const names = short.slice(0, 3).map((c) => c.name).join(', ') + (short.length > 3 ? ` +${short.length - 3} more` : '');
  lines.push({ id: 'lengths', ok: true, text: `Clips per length — ${per.join(' · ')}${unknown ? ` · ${unknown} of unknown length` : ''}`
    + (short.length ? `. ${short.length} too short for every length (under ${secs(Math.min(...lengths))} s), skipped: ${names}` : '') });
  if (o.preset === 'music') {
    const silent = used.filter((c) => c.hasSound === false).length;
    const unread = used.filter((c) => c.hasSound == null).length;
    lines.push({ id: 'sound', ok: silent === 0 && unread === 0, text: silent ? `${silent} clips have no sound — music → picture needs the sound`
      : unread ? `${unread} clips not checked for sound yet — music → picture needs the sound (add them again to check)` : 'Sound in every clip' });
  }
  // Person checks: Subject + "This is a real person" only (owner 2026-11-19) — no people count for a dog, a product, a crowd.
  if (o.person) {
    const crowded = used.filter((c) => c.people !== null && c.people > 1).length;
    const unchecked = used.filter((c) => c.people === null).length;
    lines.push({ id: 'checked', ok: unchecked === 0, text: unchecked ? `${unchecked} clips not checked yet` : 'Every clip checked' });
    lines.push({ id: 'people', ok: crowded === 0, text: crowded ? `${crowded} clips show more than one person — leave them out` : 'One person in every clip' });
  }
  if (o.voice) { // "Include their voice?"
    const voiced = used.filter((c) => c.hasVoice).length;
    // ponytail: 80% is a judgment call (a few silent reaction shots are fine); make it a setting if actors differ
    lines.push({ id: 'voice', ok: used.length > 0 && voiced >= 0.8 * used.length, text: `Voice heard in ${voiced} of ${used.length} (80%+ needed to learn the voice)` });
  }
  if (o.person) lines.push({ id: 'consent', ok: o.consent, text: o.consent ? 'Likeness consent confirmed' : 'Likeness consent not confirmed' });
  const held = clips.some((c) => c.heldOut) ? clips.filter((c) => c.heldOut).length : pickHoldOut(clips, o, lengths).length;
  const why = o.person ? 'reviewed, one person' : o.preset === 'music' ? 'reviewed, long enough, with sound' : 'reviewed, long enough';
  lines.push({ id: 'holdout', ok: true, text: held >= HOLD_OUT ? `${HOLD_OUT} clips kept aside to test each version`
    : held ? `Only ${held} of ${HOLD_OUT} test clips (${why}) — each version is tested on fewer`
    : `No previews: no test clips set aside (${HOLD_OUT} ${why} clips needed)` });
  lines.push({ id: 'gpu', ok: o.podReady, text: o.podReady ? 'Training GPU ready' : 'Training GPU: not rented or not ready yet' });
  return lines;
}

export const isReady = (lines: ReadyLine[]) => lines.every((l) => l.ok);
/** The plain reason Train is disabled (first open line), or null when ready. */
export const notReadyReason = (lines: ReadyLine[]) => lines.find((l) => !l.ok)?.text ?? null;
