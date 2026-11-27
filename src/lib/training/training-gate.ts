/**
 * Talks to the training door on a Storytown GPU pod (the token gate, `gpu-pod/gate/train_api.py` on `lab/ltx`).
 * One function per pod call; the page's buttons and the AD's tools both call THESE (one action, two doors).
 * Every failure is a typed, loud TrainError — never a silent catch. Lock: `src/__tests__/training-gate.test.ts`.
 */
import { checkChoices, type TrainChoices } from './training-choices';
import type { TrainStep } from './training-live';

export type TrainErrorKind = 'bad-input' | 'gate-auth' | 'busy' | 'not-found' | 'network' | 'pod-refused' | 'not-paid' | 'no-gpu'
  | 'too-long' | 'settings-changed';
export class TrainError extends Error {
  readonly kind: TrainErrorKind; // a declared field, not a constructor parameter property (Node strip-only TS can't run those)
  /** 'too-long': the hours to add so the run fits the GPU's lifetime (the "Add N hours" offer). */
  readonly addHours?: number;
  constructor(message: string, kind: TrainErrorKind, addHours?: number) {
    super(message);
    this.kind = kind;
    this.addHours = addHours;
  }
}

export interface Pod { url: string; token: string }
/** `test` = a held-out clip: the pod downloads it to `tests/<name>` for the previews, never into dataset.json (not trained on). */
export interface TrainClip { name: string; url: string; caption: string; reference?: { name: string; url: string }; test?: boolean }
export type TrainPhase = 'queued' | 'downloading' | 'configuring' | 'preprocessing' | 'training' | 'done' | 'failed' | 'stopped';
export interface TrainStatus {
  jobId: string;
  phase: TrainPhase;
  step: number;
  total: number | null;
  metrics: { loss?: number; [k: string]: unknown };
  s_per_step: number | null;
  previews: { step: number; index: number; url: string }[];
  checkpoints: number[];
  /** saved steps that also hold Lightricks' resume state (state.pt + metadata.json) — a run can continue from them */
  resumable?: number[];
  /** WALL seconds per step, measured by run_train.py (null before the second step) */
  wall_s_per_step?: number | null;
  first_step_ts?: number | null; // unix seconds, pod clock: the run's first step
  save_every?: number | null;
  resumed_from?: number | null; // a continued run: the step it started from
  error: string | null;
  started: number; // unix seconds, pod clock
  // ── LIVE (owner 2026-11-20; absent on an old pod → the phase chips, as before). Pod clock, unix seconds. ──
  /** the step rows ✓/●/○ (Download clips · Prepare clips · Load LTX · Training · Save the last version) */
  steps?: TrainStep[];
  /** what it is doing now, the trainer's own words ("Preparing clips 30 of 68", "Making previews 2 of 3 (step 0)") */
  now?: string | null;
  /** the step whose previews are being made right now (null otherwise) */
  previews_at?: number | null;
  last_output?: number | null; // newest log/progress write
  quiet_s?: number | null; // seconds since it, when the pod answered
  log_tail?: string | null; // last 15 log lines, scrubbed on the pod (no tokens, no signed-link queries)
  /** browser ms when this status was read (set by the store, not the pod) — turns quiet_s into "N s ago" */
  seen_at?: number;
}
/** Lightricks' checkpoint dir (checkpoint_manager.py) — what a continued run needs. */
export const RESUME_FILES = ['weights.safetensors', 'state.pt', 'metadata.json'] as const;
export type ResumeFile = (typeof RESUME_FILES)[number];

// The pod's own rules (train_api.py NAME / CLIP_EXT / _check_body) — refused here so nothing is sent that it would refuse.
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const CLIP_EXT = ['.mp4', '.mov', '.webm', '.mkv'];
const isHttps = (u: unknown) => typeof u === 'string' && u.startsWith('https://');
const plainClip = (n: unknown) => typeof n === 'string' && NAME.test(n) && CLIP_EXT.some((e) => n.toLowerCase().endsWith(e));

export function checkTrainBody(choices: TrainChoices, clips: TrainClip[]): void {
  checkChoices(choices);
  if (!Array.isArray(clips) || clips.length < 1 || clips.length > 1000) throw new TrainError('clips: 1–1000 items', 'bad-input');
  const seen = new Set<string>();
  for (const c of clips) {
    if (!plainClip(c.name) || seen.has(c.name)) throw new TrainError(`bad or duplicate clip name: ${String(c.name).slice(0, 80)}`, 'bad-input');
    seen.add(c.name);
    if (!isHttps(c.url)) throw new TrainError(`clip ${c.name}: url must be https`, 'bad-input');
    if (typeof c.caption !== 'string' || c.caption.length < 1 || c.caption.length > 4000)
      throw new TrainError(`clip ${c.name}: caption must be 1–4000 characters`, 'bad-input');
    if (c.reference && !(plainClip(c.reference.name) && isHttps(c.reference.url)))
      throw new TrainError(`clip ${c.name}: reference must be {name, url} with a plain name and an https url`, 'bad-input');
    if (c.test !== undefined && typeof c.test !== 'boolean') throw new TrainError(`clip ${c.name}: test must be true/false`, 'bad-input');
  }
  if (clips.every((c) => c.test)) throw new TrainError('clips: at least one clip to train on (not a test clip)', 'bad-input');
}

async function call<T>(pod: Pod, path: string, init: RequestInit = {}): Promise<T> {
  if (!isHttps(pod.url)) throw new TrainError('the GPU address must start with https://', 'bad-input');
  let r: Response;
  try {
    r = await fetch(pod.url.replace(/\/+$/, '') + path, {
      ...init,
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${pod.token}` },
    });
  } catch (e) {
    throw new TrainError(`the GPU did not answer (${(e as Error).message})`, 'network');
  }
  const body = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (r.ok) return body;
  const why = body?.error ?? `HTTP ${r.status}`;
  if (r.status === 401) throw new TrainError('the GPU refused the access token', 'gate-auth');
  if (r.status === 409) throw new TrainError(why, 'busy');
  if (r.status === 404) throw new TrainError(why, 'not-found');
  if (r.status === 400) throw new TrainError(why, 'bad-input');
  throw new TrainError(why, 'pod-refused');
}

/** Starts a run. Checks the body against the pod's rules BEFORE sending. → jobId. `resume` = continue a run from its
 *  saved step (Lightricks' load_checkpoint): signed download links to that step's three files. */
export async function startTraining(pod: Pod, choices: TrainChoices, clips: TrainClip[],
  resume?: { step: number; files: Record<ResumeFile, string> }): Promise<string> {
  try {
    checkTrainBody(choices, clips);
    if (resume && !(Number.isInteger(resume.step) && resume.step > 0 && RESUME_FILES.every((f) => isHttps(resume.files[f]))))
      throw new TrainError('resume needs a saved step and an https link for each of its three files', 'bad-input');
  } catch (e) {
    throw e instanceof TrainError ? e : new TrainError((e as Error).message, 'bad-input');
  }
  const { jobId } = await call<{ jobId: string }>(pod, '/gate/train', { method: 'POST', body: JSON.stringify({ choices, clips, ...(resume ? { resume } : {}) }) });
  return jobId;
}
/** The pod PUTs one saved step's resume set (weights + state.pt + metadata.json) to signed upload links. */
export const uploadResumeSet = (pod: Pod, jobId: string, step: number, urls: Record<ResumeFile, string>) => {
  if (!RESUME_FILES.every((f) => isHttps(urls[f]))) throw new TrainError('resume upload links must be https', 'bad-input');
  return call<{ bytes: Record<ResumeFile, number> }>(pod, `/gate/train/${encodeURIComponent(jobId)}/resume-upload`, { method: 'POST', body: JSON.stringify({ step, urls }) });
};
/** The GPU's own clock: minutes before it stops itself (null = no time limit). */
export const podMinutesLeft = async (pod: Pod) => {
  const g = await call<{ minutes_left?: number | null }>(pod, '/gate/status');
  return typeof g.minutes_left === 'number' ? g.minutes_left : null;
};

export const trainingStatus = (pod: Pod, jobId: string) => call<TrainStatus>(pod, `/gate/train/${encodeURIComponent(jobId)}`);
export const stopTraining = (pod: Pod, jobId: string) =>
  call<{ stopping: boolean }>(pod, `/gate/train/${encodeURIComponent(jobId)}/stop`, { method: 'POST' });
/** One preview file off the GPU (`/gate/train/<id>/file?path=samples/…`, the same door the page plays) → its bytes. */
export async function fetchPreview(pod: Pod, rel: string): Promise<Blob> {
  if (!isHttps(pod.url)) throw new TrainError('the GPU address must start with https://', 'bad-input');
  let r: Response;
  try { r = await fetch(pod.url.replace(/\/+$/, '') + rel, { headers: { Authorization: `Bearer ${pod.token}` } }); }
  catch (e) { throw new TrainError(`the GPU did not answer (${(e as Error).message})`, 'network'); }
  if (!r.ok) throw new TrainError(`the GPU refused the preview (HTTP ${r.status})`, 'pod-refused');
  const b = await r.blob();
  if (!b.size) throw new TrainError('the GPU sent an empty preview', 'pod-refused');
  return b;
}
/** Uploads one saved version to a signed https URL (Storytown storage). */
export const publishVersion = (pod: Pod, jobId: string, step: number, uploadUrl: string) => {
  if (!isHttps(uploadUrl)) throw new TrainError('uploadUrl must be https', 'bad-input');
  return call<{ bytes: number }>(pod, `/gate/train/${encodeURIComponent(jobId)}/publish`, { method: 'POST', body: JSON.stringify({ step, uploadUrl }) });
};
/** Puts one saved version into the pod's ComfyUI (models/loras/storytown/) so a test render can use it. */
export const installVersion = (pod: Pod, jobId: string, step: number) =>
  call<{ lora_name: string; bytes: number }>(pod, `/gate/train/${encodeURIComponent(jobId)}/install`, { method: 'POST', body: JSON.stringify({ step }) });
/** A stored LoRA into the pod's ComfyUI models/loras/storytown/ — the gate's own door (`POST /gate/loras`, train_api.py
 *  `_lora`: https only, a real safetensors file, plain name). The pod never holds storage credentials: `url` is signed. */
export const installLoraFromUrl = (pod: Pod, name: string, url: string) => {
  if (!isHttps(url)) throw new TrainError('the LoRA link must be https', 'bad-input');
  return call<{ lora_name: string; bytes: number }>(pod, '/gate/loras', { method: 'POST', body: JSON.stringify({ name, url }) });
};
export const extendPod = (pod: Pod, hours: number) => {
  if (!(hours > 0 && hours <= 12)) throw new TrainError('hours must be between 0 and 12', 'bad-input');
  return call<{ minutes_left: number }>(pod, `/gate/extend?hours=${hours}`, { method: 'POST' });
};

/** Time left from WALL time (pod clock `started` + measured progress), never the trainer's s_per_step (2026-11-12 trap). */
export function minutesLeft(s: TrainStatus, nowSec: number): number | null {
  if (s.phase !== 'training' || !s.total || s.step < 1) return null; // not measured yet — say so, don't guess
  const perStep = (nowSec - s.started) / s.step;
  return Math.round(((s.total - s.step) * perStep) / 60);
}
