/**
 * Training Studio settings — the ONE place the page, the AD and the pod request agree on.
 *
 * Every list here mirrors the pod's own refusal rules (`gpu-pod/train/make_config.py` `check_choices` on branch
 * `lab/ltx`, CI-locked there through Lightricks' trainer checker). `checkChoices` refuses exactly what the pod
 * refuses, so a bad value fails on the page, not after a GPU is rented. Lock: `src/__tests__/training-choices.test.ts`.
 */

export type TrainPreset = 'actor' | 'look' | 'performance' | 'music';
/** THE "What to train" list — the page's picker, the AD's "?" text and the report all read this one list. */
export const PRESET_CHOICES: { id: TrainPreset; label: string; hint: string }[] = [
  { id: 'actor', label: 'Actor — face + voice', hint: 'The person and how they sound.' },
  { id: 'performance', label: 'Performance transfer', hint: 'Your take → this character (IC-LoRA). Needs paired clips.' },
  { id: 'look', label: 'Film look', hint: 'Grade, lenses, light.' },
  // Lightricks' A2V mode (configs/a2v_lora.yaml): the clip's sound is the frozen condition, only the picture is learned.
  { id: 'music', label: 'Music → picture', hint: 'Your real music goes in; the model learns how players and the conductor move to it. Best for concerts and music videos.' },
];
export const presetLabel = (id: TrainPreset) => PRESET_CHOICES.find((p) => p.id === id)?.label ?? id;
export type Bucket = [number, number, number];
export const DEFAULT_BUCKET: Bucket = [1280, 704, 121];
/** The clip size a run uses when none was picked by hand. Music → picture = 768×448 · 97 (4.04 s at 24 fps, owner
 *  2026-11-19): Lightricks docs/dataset-preparation.md — "For longer, motion-focused videos: use smaller spatial
 *  dimensions with more frames" (their example 768x448x89). Same function on the pod: make_config.py `default_bucket`. */
export const defaultBucket = (preset: TrainPreset): Bucket => (preset === 'music' ? [768, 448, 97] : DEFAULT_BUCKET);
/** At most this many clip sizes in one run (Lightricks: several buckets need batch 1). */
export const MAX_BUCKETS = 3;
export type TrainLength = 'short' | 'normal' | 'long';
export type TrainStrength = 'light' | 'normal' | 'strong';

export const STEPS: Record<TrainLength, number> = { short: 1000, normal: 2000, long: 4000 };
export const RANK: Record<TrainStrength, number> = { light: 16, normal: 32, strong: 64 };
export const LEARNING_RATES = [2e-5, 5e-5, 1e-4, 2e-4, 3e-4] as const;
export const RANKS = [8, 16, 32, 64, 128] as const;
export const BATCHES = [1, 2, 4] as const;
export const ACCUMULATIONS = [1, 2, 4, 8] as const;

/** What the page sends as `choices` in `POST /gate/train` (exact keys; the pod refuses any other). */
export interface TrainChoices {
  preset: TrainPreset;
  trigger: string;
  length?: TrainLength;
  strength?: TrainStrength;
  bucket?: Bucket;
  /** Several clip sizes (1–3, batch 1 when more than one). Each clip goes to the longest one it fills — Lightricks'
   *  preprocessing, `media.py _get_resolution_bucket_for_item`. Never sent together with `bucket`. */
  buckets?: Bucket[];
  /** performance: {prompt, reference_video} · music: {prompt, audio} (job-relative path whose sound drives the preview). */
  previews?: string[] | { prompt: string; reference_video: string }[] | { prompt: string; audio: string }[];
  preview_every?: number;
  learning_rate?: (typeof LEARNING_RATES)[number];
  steps?: number;
  rank?: (typeof RANKS)[number];
  alpha?: (typeof RANKS)[number];
  layers?: 'attention' | 'attention+ff';
  voice?: boolean;
  start_frame?: boolean;
  batch?: (typeof BATCHES)[number];
  accumulation?: (typeof ACCUMULATIONS)[number];
  preview_steps?: number;
  guidance?: number;
  seed?: number;
  /** 'full' = 80 GB, full quality (default) · 'low' = 32–48 GB GPUs (Lightricks' own low-VRAM memory settings). */
  vram?: 'full' | 'low';
}

export class ChoiceRefused extends Error {
  readonly kind = 'bad-input' as const;
}

const ALLOWED = new Set<string>([
  'preset', 'trigger', 'length', 'strength', 'bucket', 'buckets', 'previews', 'preview_every', 'learning_rate', 'steps', 'rank',
  'alpha', 'layers', 'voice', 'start_frame', 'batch', 'accumulation', 'preview_steps', 'guidance', 'seed', 'vram',
]);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const jobPath = (v: unknown) => typeof v === 'string' && v.length > 0 && !v.includes('..') && !v.startsWith('/');

/** The clip sizes a run uses: `buckets`, else `[bucket]`, else the preset's default (so switching the preset moves the
 *  size only while the person has not picked one by hand). */
export const bucketsOf = (c: Pick<TrainChoices, 'preset' | 'bucket' | 'buckets'>): Bucket[] => c.buckets ?? [c.bucket ?? defaultBucket(c.preset)];

function checkBucket(b: unknown) {
  if (!(Array.isArray(b) && b.length === 3 && b.every(isInt))) throw new ChoiceRefused('bucket must be [width, height, frames]');
  const [w, h, f] = b as Bucket;
  if (w % 32 || h % 32 || w < 256 || w > 1920 || h < 256 || h > 1920 || w * h > 1920 * 1088)
    throw new ChoiceRefused('bucket width/height must be multiples of 32, 256–1920 each, at most 1920×1088 pixels');
  if ((f - 1) % 8 || f < 9 || f > 257) throw new ChoiceRefused('bucket frames must be 8n+1 between 9 and 257');
}

/** Throws ChoiceRefused with the pod's own wording; returns the step count the run will do. */
export function checkChoices(c: TrainChoices): { steps: number; every: number } {
  const extra = Object.keys(c).filter((k) => !ALLOWED.has(k));
  if (extra.length) throw new ChoiceRefused(`unknown choices: ${extra.sort().join(', ')}`);
  if (!PRESET_CHOICES.some((p) => p.id === c.preset)) throw new ChoiceRefused('preset must be actor, look, music or performance');
  if (!/^[A-Za-z0-9_]{2,32}$/.test(String(c.trigger ?? ''))) throw new ChoiceRefused('trigger must be 2–32 letters, digits or _');
  if (c.length !== undefined && !(c.length in STEPS)) throw new ChoiceRefused('length must be short, normal or long');
  if (c.strength !== undefined && !(c.strength in RANK)) throw new ChoiceRefused('strength must be light, normal or strong');
  if (c.bucket !== undefined && c.buckets !== undefined) throw new ChoiceRefused('send bucket or buckets, not both');
  if (c.buckets !== undefined && !(Array.isArray(c.buckets) && c.buckets.length >= 1 && c.buckets.length <= MAX_BUCKETS))
    throw new ChoiceRefused('buckets: 1–3 clip sizes');
  const buckets = bucketsOf(c);
  buckets.forEach(checkBucket);
  if (new Set(buckets.map((b) => b.join('x'))).size !== buckets.length) throw new ChoiceRefused('buckets: each size only once');
  const previews = c.previews ?? [];
  if (previews.length > 4) throw new ChoiceRefused('previews: at most 4');
  for (const p of previews) {
    if (c.preset === 'performance') {
      if (typeof p !== 'object' || !('reference_video' in p) || Object.keys(p).length !== 2 || typeof p.prompt !== 'string' || !jobPath(p.reference_video))
        throw new ChoiceRefused('performance previews need {prompt, reference_video} (job-relative path)');
    } else if (c.preset === 'music') {
      if (typeof p !== 'object' || !('audio' in p) || Object.keys(p).length !== 2 || typeof p.prompt !== 'string' || !jobPath(p.audio))
        throw new ChoiceRefused('music previews need {prompt, audio} (job-relative path to the sound)');
    } else if (typeof p !== 'string' || p.length === 0 || p.length > 2000) {
      throw new ChoiceRefused('previews must be prompt strings (≤ 2000 chars)');
    }
  }
  const pick = (key: keyof TrainChoices, ok: (v: unknown) => boolean, why: string) => {
    if (c[key] !== undefined && !ok(c[key])) throw new ChoiceRefused(`${key}: ${why}`);
  };
  pick('learning_rate', (v) => (LEARNING_RATES as readonly unknown[]).includes(v), `one of ${LEARNING_RATES.join(', ')}`);
  pick('steps', (v) => isInt(v) && v >= 50 && v <= 10000, 'integer 50–10000');
  pick('rank', (v) => (RANKS as readonly unknown[]).includes(v), `one of ${RANKS.join(', ')}`);
  pick('alpha', (v) => (RANKS as readonly unknown[]).includes(v), `one of ${RANKS.join(', ')}`);
  pick('layers', (v) => v === 'attention' || v === 'attention+ff', '"attention" or "attention+ff"');
  pick('voice', (v) => typeof v === 'boolean' && (c.preset === 'actor' || v === false), 'true/false, actor only');
  pick('start_frame', (v) => typeof v === 'boolean' && (c.preset !== 'performance' || v === false), 'true/false, actor, look or music only');
  pick('batch', (v) => (BATCHES as readonly unknown[]).includes(v) && (buckets.length === 1 || v === 1), '1, 2 or 4 (1 with several clip sizes)');
  pick('accumulation', (v) => (ACCUMULATIONS as readonly unknown[]).includes(v), '1, 2, 4 or 8');
  pick('preview_steps', (v) => isInt(v) && v >= 20 && v <= 50, 'integer 20–50');
  pick('guidance', (v) => typeof v === 'number' && v >= 1 && v <= 7, '1.0–7.0');
  pick('seed', (v) => isInt(v) && v >= 0 && v <= 2147483647, 'integer 0–2147483647');
  pick('vram', (v) => v === 'full' || v === 'low', '"full" or "low"');
  const steps = c.steps ?? STEPS[c.length ?? 'normal'];
  const every = c.preview_every ?? Math.max(50, Math.round(steps / 8 / 50) * 50);
  if (!isInt(every) || every < 10 || every > steps) throw new ChoiceRefused('preview_every must be an integer between 10 and the number of steps');
  return { steps, every };
}

/** Clip-size choices shown in Advanced (all pass checkChoices). */
export const RESOLUTIONS: { w: number; h: number; shape: 'landscape' | 'portrait' | 'square' | '4:3' }[] = [
  { w: 768, h: 448, shape: 'landscape' }, { w: 960, h: 544, shape: 'landscape' }, { w: 1280, h: 704, shape: 'landscape' }, { w: 1920, h: 1088, shape: 'landscape' },
  { w: 544, h: 960, shape: 'portrait' }, { w: 704, h: 1280, shape: 'portrait' }, { w: 1088, h: 1920, shape: 'portrait' },
  { w: 512, h: 512, shape: 'square' }, { w: 768, h: 768, shape: 'square' }, { w: 1024, h: 1024, shape: 'square' },
  { w: 1024, h: 768, shape: '4:3' },
];
/** Frames per clip (8n+1) with seconds at 24 fps (2 / 4 / 5 / 6.7 / 10.7 s). */
export const FRAME_CHOICES = [49, 97, 121, 161, 257] as const;
/** The frame rate assumed when a clip's own rate is unknown (film rate; a 30/60 fps clip has MORE frames, so it fits at least as well). */
export const FPS = 24;
export const seconds = (frames: number) => Math.round((frames / FPS) * 10) / 10;
/** Frames in a clip — the trainer counts the clip's own frames (no resampling) and keeps the first N. */
export const clipFrames = (clip: { seconds: number; fps?: number }) => Math.floor(clip.seconds * (clip.fps || FPS) + 1e-6);
/** The length a clip is trained at: the longest of `lengths` it fills (Lightricks' bucket rule), or null = too short, skipped. */
export function lengthFor(frames: number, lengths: readonly number[]): number | null {
  const fit = lengths.filter((l) => l <= frames);
  return fit.length ? Math.max(...fit) : null;
}

/**
 * "Clip lengths: Auto (fit my clips)": up to MAX_BUCKETS lengths from FRAME_CHOICES (none longer than `maxFrames`,
 * the Frames-per-clip setting, so Auto never asks for more GPU memory than that) that keep the most footage — total
 * frames trained, each clip at the longest length it fills. Ties → fewer lengths. Clips of unknown length are ignored.
 * `maxFrames` defaults to the actor/look default (121); pass `defaultBucket(preset)[2]` for a preset's own.
 * ponytail: brute force over ≤ 25 sets; fine while FRAME_CHOICES stays a handful.
 */
export function autoLengths(clips: { seconds: number; fps?: number }[], maxFrames: number = DEFAULT_BUCKET[2]): number[] {
  const frames = clips.filter((c) => c.seconds > 0).map(clipFrames);
  const cands = FRAME_CHOICES.filter((f) => f <= maxFrames);
  if (!frames.length || !cands.length) return [maxFrames];
  let best: number[] = [];
  let bestScore = -1;
  const sets: number[][] = [[]];
  for (const f of cands) for (const s of [...sets]) if (s.length < MAX_BUCKETS) sets.push([...s, f]);
  for (const s of sets) {
    if (!s.length) continue;
    const score = frames.reduce((t, n) => t + (lengthFor(n, s) ?? 0), 0);
    if (score > bestScore || (score === bestScore && s.length < best.length)) [best, bestScore] = [s, score];
  }
  return best;
}

/** Plain-words help for every setting (the page's "?" and the AD read the SAME text). Owner-approved 2026-11-12. */
export const HELP: Record<string, string> = {
  preset: `What the add-on learns. Actor = this person's face and voice. Performance transfer = turn a take you act into this character. Film look = grade, lenses and light. Music → picture = ${PRESET_CHOICES.find((p) => p.id === 'music')!.hint} It trains on the first 4 seconds of each clip at 768×448 — clips must be at least 4.1 s.`,
  trigger: "The word that calls what this LoRA learned. Put it in a prompt and the model uses what it learned; leave it out and it doesn't. Use a made-up word, never a real one.",
  length: 'How long it studies your clips. Longer learns more detail, but too long and it copies your clips instead of learning what they share — then pick an earlier saved version.',
  strength: 'How much the add-on can hold. Light = gentle, works with few clips. Strong = finer detail, needs more clips, can overfit. Normal suits most LoRAs.',
  smartCut: 'Turns full-scene takes into training clips: finds shot changes and each spoken line and cuts ~5 s clips around them — the trainer only reads the first ~5 s of a clip.',
  loss: "How wrong the model's guesses still are. It should drift down and flatten. It is noisy step to step — judge the previews, not the number.",
  learning_rate: 'How big a step it takes each time it learns. Higher learns faster but can "burn": pictures warp, previews get noisy. Lower is safer but slower.',
  steps: 'The exact number of study rounds (Length sets this). More steps = more detail, until it starts memorising your clips.',
  rank: 'Rank = how much the add-on can hold (Strength sets it). Alpha = how strongly that is applied. Keep alpha equal to rank unless you know why not.',
  layers: 'Which parts of the model are adjusted. Attention learns what appears and how it moves. Adding feed-forward learns finer texture, makes a bigger file and overfits sooner.',
  bucket: 'The size each clip is scaled to while learning: landscape, portrait or square. Bigger keeps more fine detail but is slower and uses more GPU memory.',
  frames: 'How much of each clip it learns from, counted from the START (121 frames ≈ 5 s). Everything after is ignored, so the important moment must be early.',
  lengths: 'Up to 3 clip lengths at once, for clips of different lengths: each clip is learned at the longest length it fills, from its start. Auto picks them from your clips. Clips shorter than every length are skipped. Several lengths study one clip at a time.',
  voice: "On: learns picture and sound together, so the actor's voice and delivery come along. Off: picture only.",
  start_frame: 'Also teaches it to start a shot from a still picture (image-to-video). Turn on if you will mostly animate storyboard frames with this LoRA.',
  batch: 'How many clips it studies before each adjustment. Bigger smooths learning but needs more memory; accumulation gives the same without the memory. 1 × 1 is right on an 80 GB GPU.',
  preview_every: 'How often a copy is saved and a preview is made. Every saved step becomes a version you can pick in Result.',
  preview_steps: 'How preview clips are rendered while it trains: more steps = cleaner but slower; guidance = how strictly they follow the prompt. Previews only — it does not change what is learned.',
  seed: 'The random starting point. Same seed + same settings = a repeatable run.',
  vram: 'How much GPU memory the training is set up for. 80 GB = full quality (recommended). Low VRAM = fits 32–48 GB GPUs (cheaper cards) by squeezing the model and optimizer into 8-bit — Lightricks\' own low-memory recipe. A little lower quality, usually slower per step.',
};
