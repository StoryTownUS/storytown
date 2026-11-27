/**
 * Long trainings are safe + visible (owner 2026-11-19). Pure: the hours check before Train / Continue, the "GPU stops
 * soon" warning while training, and THE training line (top bar + AD — one reader, like readGpuLine). No prices.
 * Lock: src/__tests__/train-safe-lock.test.ts.
 */
import type { TrainStatus } from './training-gate';

/** Before any run has been measured: 20 s per step. The one live A100 run (2026-11-12, 1280×704 · 121) measured ≈15.5 s
 *  wall per step — rounded UP so the first check errs on the safe side. Replaced by the pod's own `wall_s_per_step`. */
export const DEFAULT_SEC_PER_STEP = 20;
/** Before any run has been measured: 20 min to download the clips + Lightricks' preprocessing (captions → text
 *  embeddings, video → latents). Replaced by the measured time from the run's start to its first step. */
export const DEFAULT_PREP_MIN = 20;
/** Room left over at the end, and the warning's margin (owner: "time to the next saved step + 10 min"). */
export const SAFETY_MIN = 10;
const MAX_ADD_HOURS = 12; // the gate's /gate/extend cap per call

export interface Measured { secPerStep: number; prepMin: number }
export const n = (x: number) => x.toLocaleString('en-US');
export const hoursWords = (min: number) => {
  const m = Math.max(0, Math.round(min));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
};

/** How long a run takes from Train (or Continue) to its last step. `fromStep` = the step a continued run starts at. */
export function runEstimate(o: { steps: number; fromStep?: number; measured?: Measured | null; setupMin?: number }) {
  const sec = o.measured?.secPerStep ?? DEFAULT_SEC_PER_STEP;
  const prep = o.measured?.prepMin ?? DEFAULT_PREP_MIN;
  const trainMin = (Math.max(0, o.steps - (o.fromStep ?? 0)) * sec) / 60;
  return { minutes: Math.ceil((o.setupMin ?? 0) + prep + trainMin), measured: !!o.measured };
}

/** The hours check: does the run fit the GPU's time left? `minutesLeft` null = the GPU has no time limit. */
export function fitCheck(needMin: number, minutesLeft: number | null, measured: boolean):
  { fits: true } | { fits: false; addHours: number; line: string } {
  if (minutesLeft === null || needMin + SAFETY_MIN <= minutesLeft) return { fits: true };
  const addHours = Math.min(MAX_ADD_HOURS, Math.ceil((needMin + SAFETY_MIN - minutesLeft) / 60));
  return { fits: false, addHours,
    line: `This training needs about ${hoursWords(needMin)}${measured ? '' : ' (unknown — the first run measures it; this is a safe guess)'}, `
      + `but the GPU stops itself in ${hoursWords(minutesLeft)}. Add ${addHours} hour${addHours === 1 ? '' : 's'} first — it would not finish.` };
}

/** Wall seconds per step: the pod's own measure, else the run's wall time so far (never the trainer's s_per_step). */
export function secPerStep(s: TrainStatus, nowSec: number): number | null {
  if (s.wall_s_per_step) return s.wall_s_per_step;
  const from = s.resumed_from ?? 0;
  return s.phase === 'training' && s.step > from ? (nowSec - s.started) / (s.step - from) : null;
}

/** Minutes until the run's last step, from wall time (null = not measured yet). */
export function minutesToFinish(s: TrainStatus, nowSec: number): number | null {
  const sps = secPerStep(s, nowSec);
  return sps && s.total ? ((s.total - s.step) * sps) / 60 : null;
}

/** While training: the GPU's time runs out before the next saved step (+10 min)? → the warning words, else null. */
export function pauseWarning(s: TrainStatus, minutesLeft: number | null, every: number, nowSec: number): { line: string; key: string } | null {
  if (minutesLeft === null || s.phase !== 'training' || !s.total) return null;
  const sps = secPerStep(s, nowSec);
  if (!sps) return null;
  const nextSave = Math.min(s.total, (Math.floor(s.step / every) + 1) * every);
  const toNextSave = ((nextSave - s.step) * sps) / 60;
  if (minutesLeft >= toNextSave + SAFETY_MIN) return null;
  const lastSaved = s.checkpoints.length ? Math.max(...s.checkpoints) : 0;
  const finish = minutesToFinish(s, nowSec) ?? 0;
  const add = Math.max(1, Math.min(MAX_ADD_HOURS, Math.ceil((finish + SAFETY_MIN - minutesLeft) / 60)));
  return { key: `${s.jobId}:${nextSave}`, line: `The GPU stops in ${hoursWords(minutesLeft)} — add ${add} hour${add === 1 ? '' : 's'} or the training pauses `
    + `${lastSaved ? `at step ${n(lastSaved)}` : 'before its first saved step'} (you can continue later).` };
}

const PHASE_WORDS: Record<string, string> = { queued: 'starting', downloading: 'downloading clips', configuring: 'setting up', preprocessing: 'preparing clips' };

/** THE training line (top bar + AD read the same words). null = no training running. */
export function trainingLine(job: { startedAt: number; status?: TrainStatus; ended?: string } | null, now = Date.now()): string | null {
  if (!job || job.ended || (job.status && ['done', 'failed', 'stopped'].includes(job.status.phase))) return null;
  const m = Math.max(0, Math.floor((now - job.startedAt) / 60_000));
  const head = `Training ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const s = job.status;
  if (!s) return `${head} · asking the GPU…`;
  if (s.phase !== 'training' || !s.total) return `${head} · ${PHASE_WORDS[s.phase] ?? s.phase}`;
  const left = minutesToFinish(s, now / 1000);
  return `${head} · step ${n(s.step)} of ${n(s.total)} · ${left === null ? 'measuring time left' : `about ${left >= 60 ? hoursWords(left).replace(' min', '') : hoursWords(left)} left`}`;
}
