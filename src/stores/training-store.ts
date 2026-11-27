/**
 * Training Studio state + actions. ONE action per job, called by BOTH the page's buttons and the AD's tools
 * (one action, two doors — HONESTY.md). Map: src/lib/training/MAP.md.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { bucketsOf, checkChoices, type TrainChoices, type TrainPreset } from '@/lib/training/training-choices';
import {
  extendPod, fetchPreview, installLoraFromUrl, installVersion, podMinutesLeft, publishVersion, RESUME_FILES, startTraining, stopTraining, trainingStatus, TrainError,
  uploadResumeSet, type Pod, type ResumeFile, type TrainStatus,
} from '@/lib/training/training-gate';
import { fitCheck, n, pauseWarning, runEstimate, type Measured } from '@/lib/training/training-time';
import { bootRecipe, extendCloudGpu, rentalAt, rentalOf, roleOf, setupMinutes, stopCloudGpu } from '@/lib/cloud-gpu/cloud-gpu';
import { bell, sayInADChat } from '@/stores/error-log-store';
import { checksOf, isReady, notReadyReason, pickHoldOut, previewsFor, readiness, tooShort, trainingClips, type DatasetClip } from '@/lib/training/training-readiness';
import { triggerFrom } from '@/lib/training/lora-kinds';
import { planFor } from '@/lib/plans';
import { usePersonaAccountStore } from '@/lib/assistant-director/ad-persona-switch';
import { clipDownloadUrls, removeStored, resumeUploadUrls, savePreview, storedSize, uploadClip, versionUploadUrl } from '@/lib/training/training-storage';
import { captionForTrainer, captionWithPreview, type CaptionProgress, type CaptionSummary } from '@/lib/training/training-captions';

/** `person` = Subject + "This is a real person" (the person checks + consent); `voice` false = "Include their voice?"
 *  no; `trigger` = the entry's own word. All from the "What do you want to train?" menu (lib/training/lora-kinds.ts). */
export interface TrainTarget { kind: TrainPreset; entityId: string; name: string; person?: boolean; voice?: boolean; trigger?: string }
export interface StudioClip extends DatasetClip {
  scene: string; // grouping label (folder name or "Unsorted")
  storagePath?: string;
  progress?: { sent: number; total: number };
  uploadError?: string;
  captionError?: string; // the last "Caption all (AI)" failure for this clip, said on its card
}
export interface PublishedVersion { step: number; path: string; bytes: number }
export interface TrainJob {
  jobId: string;
  datasetId: string;
  startedAt: number; // ms, this computer
  status?: TrainStatus;
  published: Record<number, PublishedVersion>;
  publishErrors: Record<number, string>;
  /** previews copied to storage, by file name (step_<n>_<i>.mp4) — read back with sizes; the GPU's copy dies with it */
  previewsSaved?: Record<string, { path: string; bytes: number }>;
  previewErrors?: Record<string, string>;
  /** step → the file name the GPU gave it ("Put on my GPU") — a kept version of a project LoRA remembers it. */
  installed?: Record<number, string>;
  // ── the run record (owner 2026-11-19): enough to continue tomorrow, after a reload, on another GPU ──
  /** the settings + clips this run trained with — Continue re-sends exactly these (Lightricks' resume fingerprint) */
  choices?: TrainChoices;
  clips?: { name: string; path: string; caption: string }[];
  /** the held-out test clips, BY ID, in preview order: Lightricks' sample N (step_*_N.mp4) = `tests[N-1]` (filmstrip row N's original) */
  tests?: { id: string; name: string; path: string; caption: string }[];
  podUrl?: string;
  rented?: boolean; // the pod is the app's own rental (its end = the run pauses)
  /** the NEWEST saved step whose resume set (weights + state.pt + metadata.json) is in storage, read back with sizes */
  resume?: { step: number; paths: Record<ResumeFile, string>; bytes: number };
  resumeError?: string;
  continuedFrom?: number;
  /** ended without finishing: 'paused' = the GPU went away. Said ONCE (Bell + AD chat): `announced`. */
  ended?: 'done' | 'failed' | 'stopped' | 'paused';
  announced?: boolean;
  warned?: string; // the last "GPU stops soon" warning key (said once per next save)
  /** GPU split: the training GPU was asked to stop after the run ended (once) / was kept because a version isn't stored. */
  gpuStopped?: boolean;
  gpuKept?: boolean;
}
export interface KeptVersion { step: number; path: string; bytes: number; name: string; keptAt: string; consent: boolean }

interface TrainingState {
  target: TrainTarget | null;
  datasetId: string;
  clips: StudioClip[];
  choices: TrainChoices;
  consent: boolean;
  job: TrainJob | null;
  chosenStep: number | null;
  kept: Record<string, KeptVersion[]>; // by Bible entry id: every kept version, newest last
  captioning: CaptionProgress | null; // "Caption all (AI)" running now (not saved)
  /** The first captions waiting for the director's read: shown in Review mode NEXT TO their playing clip (owner 2026-11-20:
   *  "I can't know if the caption is correct if it is not directly on the video"). Not saved. */
  previewing: { ids: string[]; rest: number } | null;
  answerPreview: (yes: boolean) => void;
  setTarget: (t: TrainTarget) => void;
  addFiles: (files: { file: File; scene: string }[]) => Promise<void>;
  updateClip: (id: string, patch: Partial<StudioClip>) => void;
  /** Delete clips for good: out of the studio AND out of storage (owner 2026-11-20: "can you delete them" — the TV-logo clips). */
  removeClips: (ids: string[]) => Promise<number>;
  approve: (ids: string[], on?: boolean) => void;
  captionAll: () => Promise<CaptionSummary>;
  stopCaptioning: () => void;
  setChoices: (patch: Partial<TrainChoices>) => void;
  setConsent: (on: boolean) => void;
  start: () => Promise<string>;
  /** Continue a run that ended early from its newest saved step (Lightricks' load_checkpoint). Page button + AD. */
  continueTraining: () => Promise<string>;
  /** measured on this account's last run: wall seconds per step + start-to-first-step minutes (the hours check) */
  measured: Measured | null;
  refresh: () => Promise<TrainStatus>;
  _refresh: () => Promise<TrainStatus>; // the read itself — call refresh() (one read at a time)
  stop: () => Promise<void>;
  /** Re-sends every saved version (+ the continue set) that failed to reach storage, then the normal read-back. */
  saveAgain: () => Promise<TrainStatus>;
  extend: (hours: number) => Promise<number>;
  keepVersion: (step: number, name: string) => Promise<KeptVersion>;
  tryVersion: (step: number) => Promise<string>;
}

const files = new Map<string, File>(); // the picked files, this tab only (never persisted; storage holds the copy)
/** The picked file behind a clip, for the in-tab preview only (null after a reload — the copy is in storage). */
export const clipFile = (id: string) => files.get(id) ?? null;
const POD_EXT = ['.mp4', '.mov', '.webm', '.mkv']; // what the pod accepts (train_api.py CLIP_EXT)
let captionStop: AbortController | null = null;
let previewAnswer: ((yes: boolean) => void) | null = null; // the open "read the first captions" question
let refreshing: Promise<TrainStatus> | null = null; // the studio + the top bar both poll: one read at a time
const RUN_ENDED = ['done', 'failed', 'stopped'];
/** "Continue from step N" is offered: the run ended early and its newest resume set is in storage. */
export function canContinue(job: TrainJob | null): job is TrainJob & { resume: NonNullable<TrainJob['resume']> } {
  if (!job?.resume || !job.choices || !job.clips) return false;
  const total = job.status?.total;
  const early = job.ended === 'paused' || job.status?.phase === 'failed' || job.status?.phase === 'stopped';
  return early && (!total || job.resume.step < total);
}
const sameSettings = (a: TrainChoices, b: TrainChoices) => {
  const k = (o: TrainChoices) => JSON.stringify(Object.keys(o).sort().map((x) => [x, o[x as keyof TrainChoices]]));
  return k(a) === k(b);
};
/** The GPU's time left (the gate's own clock) vs this run → a plain refusal with "Add N hours". */
async function checkHours(pod: Pod, steps: number, fromStep: number, measured: Measured | null) {
  const r = rentalAt(pod.url);
  const setupMin = r && r.phase !== 'ready' ? setupMinutes(r.gpu, bootRecipe(r)) : 0;
  const est = runEstimate({ steps, fromStep, measured, setupMin });
  const fit = fitCheck(est.minutes, await podMinutesLeft(pod), est.measured);
  if (!fit.fits) throw new TrainError(fit.line, 'too-long', fit.addHours);
}
/** A run's end, said ONCE in both places (Bell + AD chat), like the GPU clock's announceGpuEnd. */
function endLine(job: TrainJob): { line: string; kind: 'success' | 'warning' | 'error' } {
  const s = job.status;
  const at = job.resume ? ` Continue from step ${n(job.resume.step)} in the Training Studio.` : ' No resumable step was saved, so it would start over.';
  if (job.ended === 'done') return { line: `Training finished — ${n(s?.total ?? s?.step ?? 0)} steps. Pick a version in the Training Studio.`, kind: 'success' };
  if (job.ended === 'paused') return { line: `Training paused at step ${n(job.resume?.step ?? s?.step ?? 0)} — the GPU stopped.${at}`, kind: 'warning' };
  if (job.ended === 'stopped') return { line: `Training stopped at step ${n(s?.step ?? 0)}.${job.resume ? at : ''}`, kind: 'warning' };
  return { line: `Training failed: ${s?.error ?? 'no reason given by the trainer'}.${at}`, kind: 'error' };
}
/** GPU split idle rule (owner 2026-11-20): the run ended (done / failed / stopped) and EVERY saved version is in storage
 *  (+ the continue set for an early end) → the TRAINING GPU stops itself; stopCloudGpu reads back gone. Once per run.
 *  A version not in storage keeps the GPU (stopping would lose it) — said loudly. A failed stop is loud (it bills). */
export async function stopTrainingGpuWhenStored(j: TrainJob, checkpoints: number[], patchJob: (p: Partial<TrainJob>) => void): Promise<void> {
  const t = rentalOf('training');
  if (!j.ended || j.ended === 'paused' || j.gpuStopped || !t || t.url !== j.podUrl) return;
  const missing = checkpoints.filter((st) => !j.published[st]);
  const previews = unsavedPreviews(j);
  if (missing.length || previews.length || (j.ended !== 'done' && j.resumeError)) {
    if (j.gpuKept) return;
    patchJob({ gpuKept: true });
    const why = missing.length ? `version${missing.length > 1 ? 's' : ''} ${missing.map(n).join(', ')} did not reach your storage (${missing.map((st) => j.publishErrors[st]).filter(Boolean).join('; ') || 'not sent yet'})`
      : previews.length ? `${previews.length} preview${previews.length > 1 ? 's' : ''} did not reach your storage (${[...new Set(previews.map((f) => j.previewErrors?.[f]).filter(Boolean))].join('; ') || 'not sent yet'})`
      : `the copy to continue from did not reach your storage (${j.resumeError})`;
    bell(`The training GPU is kept running: ${why}. Stopping it would lose that. Stop it yourself when you are done (top bar → Training GPU → Stop) — it is still billing.`, 'error', undefined, 'Training');
    return;
  }
  patchJob({ gpuStopped: true });
  try {
    await stopCloudGpu('training');
    const line = 'The training GPU stopped itself — every saved version is in your storage (checked: the GPU is gone).';
    bell(line, 'success', undefined, 'Training');
    sayInADChat(line);
  } catch (e) {
    bell(`The training GPU did NOT stop: ${(e as Error).message}. It may still be billing — stop it at the top bar → Training GPU → Stop, or runpod.io → Pods.`, 'error', undefined, 'Training');
  }
}
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);

/** Paid plans only (owner 2026-11-12). Same plan source as everything else; the database refuses uploads too (025). */
/** The training GPU still holds a saved version that is NOT in the user's storage (or the run is still going) → no
 *  idle rule may stop it: stopping deletes those versions (run 2, 2026-11-21: the 40-min idle stop overrode the
 *  "kept running" notice and lost 8 versions). Only the user's own Stop, or the pod's lifetime, ends it then. */
/** A preview's file name from its GPU link (`…/file?path=samples/step_000250_1.mp4` → `step_000250_1.mp4`). */
export const previewFile = (rel: string) => (new URLSearchParams(rel.split('?')[1] ?? '').get('path') ?? '').split('/').pop() ?? '';
/** The run's previews (videos/images) that are NOT in storage yet. */
export const unsavedPreviews = (j: TrainJob) => (j.status?.previews ?? []).map((p) => previewFile(p.url))
  .filter((f) => /\.(mp4|png)$/.test(f) && !j.previewsSaved?.[f]);

export function gpuHoldsUnsaved(podUrl: string): boolean {
  const j = useTrainingStore.getState().job;
  if (!j || j.podUrl !== podUrl || j.gpuStopped || j.ended === 'paused') return false;
  if (!j.ended) return true;
  return (j.status?.checkpoints ?? []).some((st) => !j.published[st]) || unsavedPreviews(j).length > 0;
}

export function hasTrainingStudio(): boolean {
  const a = usePersonaAccountStore.getState().account;
  return planFor(a?.tier ?? null, a?.proStorageGb ?? null).trainingStudio;
}
export const PAID_ONLY = 'The Training Studio is part of the Pro plan — Settings → Plan.';
function requirePaid() {
  if (!hasTrainingStudio()) throw new TrainError(PAID_ONLY, 'not-paid');
}

/** The TRAINING GPU (gpu split, owner 2026-11-20: rented from the Training Studio, PROFILE=train), ready — or an old
 *  'both' shots pod from before the split (it trains until it ends). Else a loud no. BYOK: the user's own pod + token. */
export function connectedPod(): Pod {
  const t = rentalOf('training');
  const old = rentalOf('shots');
  const r = t?.phase === 'ready' ? t : old?.profile === 'both' && old.phase === 'ready' && !old.kitInstalling ? old : null;
  if (!r) throw new TrainError(t ? `The training GPU is ${t.phase === 'failed' ? 'not working (setup failed)' : t.phase === 'stopping' ? 'stopping' : 'still setting up'}`
    : 'No training GPU rented — Training Studio → Ready to train? → Rent a training GPU', 'no-gpu');
  return { url: r.url, token: r.token };
}
/** The SHOTS GPU (ComfyUI), ready — where a trained version is USED. Else the plain loud no (never a silent no-op). */
export function shotsPod(): Pod {
  const r = rentalOf('shots');
  if (!r) throw new TrainError('Rent a shots GPU to use it (Settings → Cloud GPU).', 'no-gpu');
  if (r.phase !== 'ready') throw new TrainError(`The shots GPU is ${r.phase === 'failed' ? 'not working (setup failed)' : r.phase === 'stopping' ? 'stopping' : 'still setting up'} — put the version on it once it is ready.`, 'no-gpu');
  return { url: r.url, token: r.token };
}
/** "Put on my GPU" after the GPU split: the version FROM STORAGE (the publish step put it there) onto the shots GPU through
 *  the gate's own LoRA door (`/gate/loras`, a signed link) — same loras/storytown/train-<job>-step<N> name the old install
 *  used. An old 'both' shots pod that ran this job still has the file: its own `/install`. Returns ComfyUI's lora name. */
export async function putVersionOnShotsGpu(v: { jobId: string; step: number; path?: string; podUrl?: string }): Promise<string> {
  const pod = shotsPod();
  if (v.podUrl === pod.url && rentalOf('shots')?.profile === 'both') return (await installVersion(pod, v.jobId, v.step)).lora_name;
  if (!v.path) throw new TrainError(`Version ${v.step} is not in your storage yet — it goes on the shots GPU from storage.`, 'not-found');
  const url = (await clipDownloadUrls([v.path]))[v.path];
  return (await installLoraFromUrl(pod, `train-${v.jobId}-step${v.step}.safetensors`, url)).lora_name;
}
export const podConnected = () => {
  try {
    connectedPod();
    return true;
  } catch {
    return false;
  }
};

/** A pod-safe file name: letters, digits, . _ - ; unique in the set. */
export function plainName(original: string, taken: Set<string>): string {
  const dot = original.lastIndexOf('.');
  const ext = (dot > 0 ? original.slice(dot) : '').toLowerCase();
  let base = (dot > 0 ? original.slice(0, dot) : original).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[^A-Za-z0-9]+/, '').slice(0, 60) || 'clip';
  let name = `${base}${ext}`;
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}${ext}`;
  return name;
}

function videoSeconds(file: File): Promise<number> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(0);
    const v = document.createElement('video');
    const url = URL.createObjectURL(file); // this tab only, revoked at once — never saved
    v.preload = 'metadata';
    v.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(Number.isFinite(v.duration) ? v.duration : 0); };
    v.onerror = () => { URL.revokeObjectURL(url); resolve(0); }; // e.g. ProRes: the browser can't read it; the GPU can
    v.src = url;
  });
}

/** Sound track + frame rate, read from the file's own container (mediabunny, already used by the exports).
 *  null = the file could not be read here — music → picture then says "not checked for sound" and waits. */
async function soundAndFps(file: File): Promise<{ hasSound: boolean | null; fps?: number }> {
  if (typeof document === 'undefined') return { hasSound: null };
  const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const hasSound = (await input.getPrimaryAudioTrack()) != null;
    const video = await input.getPrimaryVideoTrack();
    const fps = video ? (await video.computePacketStats(60)).averagePacketRate : undefined;
    return { hasSound, fps: fps && Number.isFinite(fps) ? fps : undefined };
  } catch {
    return { hasSound: null }; // said on the readiness line (music only needs it); the GPU reads what the browser can't
  } finally {
    (input as unknown as Disposable)[Symbol.dispose]?.();
  }
}

export const useTrainingStore = create<TrainingState>()(
  persist(
    (set, get) => ({
      target: null,
      datasetId: newId(),
      clips: [],
      choices: { preset: 'actor', trigger: 'ACTOR_TRIGGER', length: 'normal', strength: 'normal' },
      consent: false,
      job: null,
      chosenStep: null,
      kept: {},
      captioning: null,
      previewing: null,
      measured: null,

      setTarget: (t) => {
        const cur = get().target;
        if (cur && cur.entityId === t.entityId && cur.kind === t.kind) return set({ target: t });
        set({ target: t, datasetId: newId(), clips: [], consent: false, job: null, chosenStep: null,
          choices: { preset: t.kind, trigger: t.trigger || triggerFrom(t.name), length: 'normal', strength: 'normal',
            ...(t.kind === 'actor' && t.voice === false ? { voice: false } : {}) } });
      },

      addFiles: async (picked) => {
        requirePaid();
        const taken = new Set(get().clips.map((c) => c.name));
        const added: StudioClip[] = [];
        for (const { file, scene } of picked) {
          const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
          const id = newId();
          const name = plainName(file.name, taken);
          taken.add(name);
          const refused = POD_EXT.includes(ext) ? undefined
            : ext === '.mxf' ? 'MXF is not accepted by the GPU yet — export the take as ProRes MOV or MP4'
            : `not a video the GPU accepts (${POD_EXT.join(', ')})`;
          files.set(id, file);
          added.push({ id, name, scene, seconds: 0, hasVoice: true, people: null, caption: '', captionBy: 'person', reviewed: false,
            leftOut: !!refused, heldOut: false, uploaded: false, uploadError: refused });
        }
        set((s) => ({ clips: [...s.clips, ...added] }));
        // ponytail: uploads one at a time (steady progress, no browser connection pile-up); 2–3 in parallel if slow
        for (const c of added) {
          if (c.uploadError) continue;
          const file = files.get(c.id)!;
          get().updateClip(c.id, { seconds: await videoSeconds(file), ...(await soundAndFps(file)) });
          try {
            const path = await uploadClip(get().datasetId, file, c.name, (sent, total) => get().updateClip(c.id, { progress: { sent, total } }));
            get().updateClip(c.id, { storagePath: path, uploaded: true, uploadError: undefined });
          } catch (e) {
            get().updateClip(c.id, { uploadError: (e as Error).message }); // loud on the card; never marked uploaded
          }
        }
      },

      updateClip: (id, patch) => set((s) => ({ clips: s.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) })),

      // Storage first, loud: a clip leaves the list only once its file is really gone (never a green "deleted" over a kept file).
      removeClips: async (ids) => {
        const gone = new Set(ids);
        const paths = get().clips.filter((c) => gone.has(c.id) && c.storagePath).map((c) => c.storagePath!);
        if (paths.length) await removeStored(paths);
        set((s) => ({ clips: s.clips.filter((c) => !gone.has(c.id)) }));
        return gone.size;
      },

      // A PERSON approving a clip = caption reviewed. A real person (Subject + "This is a real person"): + one person in
      // it (the reviewer is looking at it) — the ONLY people count the studio makes (no AI, no cost); nothing else ever
      // counts people (owner 2026-11-19).
      approve: (ids, on = true) => set((s) => ({
        clips: s.clips.map((c) => (ids.includes(c.id) ? { ...c, reviewed: on && c.caption.trim().length > 0,
          people: on && checksOf(s.choices, s.target?.person).person ? 1 : c.people } : c)),
      })),

      // "Caption all (AI)": the page's button and the AD's tool both run this (training-captions.ts): three clips,
      // shown to the director in full in the app's own box, the rest only on their yes (Lightricks' SKILL.md).
      captionAll: async () => {
        requirePaid();
        if (get().captioning) throw new TrainError('Captioning is already running', 'busy');
        captionStop = new AbortController();
        set({ captioning: { at: 0, total: 0, captioned: 0, failed: 0 } });
        try {
          return await captionWithPreview({ clips: () => get().clips, update: get().updateClip,
            urls: clipDownloadUrls, signal: captionStop.signal, onProgress: (p) => set({ captioning: p }),
            ask: (_message, ids) => new Promise<boolean>((resolve) => {
              previewAnswer = resolve;
              set({ previewing: { ids, rest: get().clips.filter((c) => !c.leftOut && !c.caption.trim()).length } });
            }) });
        } finally {
          captionStop = null;
          previewAnswer?.(false); previewAnswer = null;
          set({ captioning: null, previewing: null });
        }
      },
      stopCaptioning: () => { captionStop?.abort(); previewAnswer?.(false); },
      answerPreview: (yes) => { const r = previewAnswer; previewAnswer = null; set({ previewing: null }); r?.(yes); },

      setChoices: (patch) => {
        const next = { ...get().choices, ...patch };
        for (const k of Object.keys(next) as (keyof TrainChoices)[]) if (next[k] === undefined) delete next[k];
        checkChoices(next); // refuse here, with the pod's own words — never send what it would refuse
        set({ choices: next });
      },
      setConsent: (on) => set({ consent: on }),

      start: async () => {
        requirePaid();
        const s = get();
        if (!s.target) throw new TrainError('Open the Training Studio from a Story Bible card first', 'bad-input');
        if (s.job && s.job.status && !['done', 'failed', 'stopped'].includes(s.job.status.phase))
          throw new TrainError('A training run is already going', 'busy');
        // hold-out (owner item 4): 3 reviewed clips never trained on, to test each version against
        const checks = checksOf(s.choices, s.target.person);
        const heldIds = pickHoldOut(s.clips, checks, bucketsOf(s.choices).map((b) => b[2]));
        const hold = new Set(heldIds);
        const clips = s.clips.map((c) => ({ ...c, heldOut: hold.has(c.id) }));
        const lines = readiness(clips, { ...checks, consent: s.consent, podReady: podConnected(), lengths: bucketsOf(s.choices).map((b) => b[2]) });
        if (!isReady(lines)) throw new TrainError(`Not ready to train: ${notReadyReason(lines)}`, 'bad-input');
        set({ clips });
        const lengths = bucketsOf(s.choices).map((b) => b[2]);
        const short = new Set(tooShort(clips, lengths).map((c) => c.id)); // the trainer would skip them anyway — don't pay to download
        const used = trainingClips(clips).filter((c) => !short.has(c.id));
        const pod = connectedPod();
        await checkHours(pod, checkChoices(s.choices).steps, 0, s.measured); // never start a run the GPU's lifetime kills
        // the trigger reaches the trainer ONCE, as lora_trigger (make_config.py) — never inside the caption too
        const forPod = (c: StudioClip) => ({ name: c.name, path: c.storagePath!, caption: captionForTrainer(c.caption, s.choices.trigger) });
        const sent = used.map(forPod);
        // the previews = the held-out clips, by id (row N = tests[N-1]); none → the Ready panel already said "No previews"
        const tests = heldIds.map((id) => clips.find((c) => c.id === id)!).slice(0, 4).map((c) => ({ id: c.id, ...forPod(c) }));
        const choices: TrainChoices = tests.length ? { ...s.choices, previews: previewsFor(s.choices.preset, tests) } : s.choices;
        const urls = await clipDownloadUrls([...sent, ...tests].map((c) => c.path));
        const jobId = await startTraining(pod, choices, [...sent.map((c) => ({ name: c.name, url: urls[c.path], caption: c.caption })),
          ...tests.map((c) => ({ name: c.name, url: urls[c.path], caption: c.caption, test: true }))]);
        set({ job: { jobId, datasetId: s.datasetId, startedAt: Date.now(), published: {}, publishErrors: {},
          choices, clips: sent, tests, podUrl: pod.url, rented: !!rentalAt(pod.url) }, chosenStep: null });
        return jobId;
      },

      continueTraining: async () => {
        requirePaid();
        const s = get();
        const old = s.job;
        if (!canContinue(old)) throw new TrainError(old?.resume ? 'This run did not end early — nothing to continue' : 'No saved step to continue from yet', 'not-found');
        // Lightricks' resume fingerprint: the same settings, or the trainer silently starts over — refuse plainly instead
        const { previews: _previews, ...oldSettings } = old.choices!; // the previews are the run's test clips, not a setting
        if (!sameSettings(s.choices, oldSettings))
          throw new TrainError(`The settings changed since this run — it can only continue with the same settings. Put them back, or train fresh.`, 'settings-changed');
        const pod = connectedPod();
        await checkHours(pod, checkChoices(old.choices!).steps, old.resume.step, s.measured);
        const tests = old.tests ?? [];
        const urls = await clipDownloadUrls([...old.clips!.map((c) => c.path), ...tests.map((c) => c.path), ...RESUME_FILES.map((f) => old.resume.paths[f])]);
        const files = Object.fromEntries(RESUME_FILES.map((f) => [f, urls[old.resume.paths[f]]])) as Record<ResumeFile, string>;
        // steps stay the run's total: Lightricks counts the restored steps (docs/training-guide.md "Resume Training")
        const jobId = await startTraining(pod, old.choices!, [...old.clips!.map((c) => ({ name: c.name, url: urls[c.path], caption: c.caption })),
          ...tests.map((c) => ({ name: c.name, url: urls[c.path], caption: c.caption, test: true }))], { step: old.resume.step, files });
        set({ job: { jobId, datasetId: old.datasetId, startedAt: Date.now(), published: { ...old.published }, publishErrors: {},
          choices: old.choices, clips: old.clips, tests: old.tests, podUrl: pod.url, rented: !!rentalAt(pod.url),
          resume: old.resume, continuedFrom: old.resume.step } });
        return jobId;
      },

      refresh: () => (refreshing ??= get()._refresh().finally(() => { refreshing = null; })),

      _refresh: async () => {
        const job = get().job;
        if (!job) throw new TrainError('No training run to look at', 'not-found');
        const patchJob = (p: Partial<TrainJob>) => set({ job: { ...get().job!, ...p } });
        const announce = () => {
          const j = get().job!;
          if (!j.ended || j.announced) return;
          const { line, kind } = endLine(j);
          patchJob({ announced: true });
          bell(line, kind, undefined, 'Training');
          if (kind !== 'error') sayInADChat(line); // a red reaches the AD chat through the Bell itself
        };
        let pod: Pod;
        let status: TrainStatus;
        try {
          pod = connectedPod();
          status = { ...(await trainingStatus(pod, job.jobId)), seen_at: Date.now() };
        } catch (e) {
          // the app's own rental is gone (lifetime / stopped), or the pod no longer knows the run → the run PAUSED
          const gone = (job.rented && !rentalAt(job.podUrl ?? '')) || (e instanceof TrainError && e.kind === 'not-found');
          if (gone && !job.ended && job.status && !RUN_ENDED.includes(job.status.phase)) { patchJob({ ended: 'paused' }); announce(); }
          throw e;
        }
        patchJob({ status, ...(RUN_ENDED.includes(status.phase) && !job.ended ? { ended: status.phase as TrainJob['ended'] } : {}) });
        // measured for the next hours check: the pod's wall s/step + start → first step
        if (status.wall_s_per_step && status.first_step_ts)
          set({ measured: { secPerStep: status.wall_s_per_step, prepMin: Math.max(1, (status.first_step_ts - status.started) / 60) } });
        // owner item 1: every saved version goes to Storytown storage as soon as it exists (a dead pod loses nothing)
        for (const step of status.checkpoints) {
          const j = get().job!;
          if (j.published[step] || j.publishErrors[step]) continue;
          try {
            const { path, url } = await versionUploadUrl(j.datasetId, step);
            await publishVersion(pod, j.jobId, step, url);
            const bytes = await storedSize(path); // READ-BACK: in storage, with a size — or it is not saved
            if (!bytes) throw new Error('the upload finished but the file is not in storage');
            set({ job: { ...get().job!, published: { ...get().job!.published, [step]: { step, path, bytes } } } });
          } catch (e) {
            set({ job: { ...get().job!, publishErrors: { ...get().job!.publishErrors, [step]: (e as Error).message } } });
          }
        }
        // every preview goes to storage too, read back — the GPU's copy dies with the GPU (run 2, 2026-11-21 lost all 24)
        for (const p of status.previews) {
          const f = previewFile(p.url);
          const j = get().job!;
          if (!/\.(mp4|png)$/.test(f) || j.previewsSaved?.[f] || j.previewErrors?.[f]) continue;
          // a step's previews are still being WRITTEN while the trainer makes that round (run 3: a 48-byte half file
          // was copied as "saved") → only once that step's round is over
          if (status.previews_at === p.step || (status.now ?? '').includes(`(step ${p.step})`)) continue;
          try {
            const saved = await savePreview(j.datasetId, j.jobId, f, await fetchPreview(pod, p.url));
            patchJob({ previewsSaved: { ...get().job!.previewsSaved, [f]: saved } });
          } catch (e) {
            patchJob({ previewErrors: { ...get().job!.previewErrors, [f]: (e as Error).message } });
          }
        }
        // the NEWEST resume set leaves the GPU (owner 2026-11-19), read back, then the older one is deleted (storage counts)
        const newest = Math.max(0, ...(status.resumable ?? []));
        const j0 = get().job!;
        if (newest > (j0.resume?.step ?? 0)) {
          try {
            const { paths, urls } = await resumeUploadUrls(j0.datasetId, newest);
            await uploadResumeSet(pod, j0.jobId, newest, urls);
            let bytes = 0;
            for (const f of RESUME_FILES) { // READ-BACK: every file in storage with a size, or it is not saved
              const b = await storedSize(paths[f]);
              if (!b) throw new Error(`the upload finished but ${f} is not in storage`);
              bytes += b;
            }
            const older = get().job!.resume;
            patchJob({ resume: { step: newest, paths, bytes }, resumeError: undefined });
            if (older && older.step !== newest) await removeStored(RESUME_FILES.map((f) => older.paths[f]));
          } catch (e) {
            patchJob({ resumeError: `step ${n(newest)}: ${(e as Error).message}` }); // loud on the page + AD line
          }
        }
        announce();
        // the GPU's lifetime: stops before the next saved step (+10 min)? → say it ONCE per next save (Bell + AD chat).
        // A failed read of the time left throws (the page / top bar say "can't read the GPU") — never skipped quietly.
        const every = status.save_every ?? checkChoices(get().job!.choices ?? get().choices).every;
        const w = pauseWarning(status, await podMinutesLeft(pod), every, Date.now() / 1000);
        if (w && get().job!.warned !== w.key) {
          patchJob({ warned: w.key });
          bell(w.line, 'warning', undefined, 'Training');
          sayInADChat(w.line);
        }
        await stopTrainingGpuWhenStored(get().job!, status.checkpoints, patchJob);
        // Money: the GPU's cost is ONE Usage row per pod session (the rental), not per run — money-doors.md.
        return get().job!.status!;
      },

      saveAgain: async () => {
        const job = get().job;
        if (!job) throw new TrainError('No training run', 'not-found');
        set({ job: { ...job, publishErrors: {}, previewErrors: {}, resumeError: undefined, gpuKept: false } }); // gpuKept off: a 2nd failure is said again
        return get().refresh();
      },

      stop: async () => {
        const job = get().job;
        if (!job) throw new TrainError('No training run to stop', 'not-found');
        await stopTraining(connectedPod(), job.jobId);
      },

      // the GPU clock's own Add hours when it is the app's rental (the clock shows it at once); else the gate's extend
      extend: async (hours) => {
        const pod = connectedPod();
        const r = rentalAt(pod.url);
        return r ? extendCloudGpu(hours, roleOf(r)) : (await extendPod(pod, hours)).minutes_left;
      },

      keepVersion: async (step, name) => {
        const s = get();
        if (!s.target || !s.job) throw new TrainError('No training run', 'not-found');
        const pub = s.job.published[step];
        if (!pub) throw new TrainError(`Version ${step} is not in your storage yet${s.job.publishErrors[step] ? `: ${s.job.publishErrors[step]}` : ''}`, 'not-found');
        const bytes = await storedSize(pub.path); // read back again at the moment of keeping
        if (bytes !== pub.bytes) throw new TrainError(`Version ${step} in storage does not match (${bytes ?? 'missing'} vs ${pub.bytes} bytes)`, 'pod-refused');
        const kept: KeptVersion = { step, path: pub.path, bytes, name: name.trim() || `${s.target.name} · step ${step}`,
          keptAt: new Date().toISOString(), consent: s.consent };
        // A project LoRA (Story Bible 'lora' entry, owner 2026-11-19): the version attaches to THAT entry (saved with the
        // project, cloud-saved) and becomes the version in use. Read back by id; a failure is loud.
        const { useProjectStore } = await import('@/stores/project-store');
        const entry = useProjectStore.getState().project?.bibleEntities.find((e) => e.id === s.target!.entityId);
        if (entry?.type === 'lora') {
          const { keepLoraVersion } = await import('@/lib/project-lora');
          const r = await keepLoraVersion(entry.id, { step, path: pub.path, bytes, name: kept.name, keptAt: kept.keptAt, jobId: s.job.jobId,
            ...(s.job.installed?.[step] ? { gpuFile: s.job.installed[step] } : {}) }, s.choices.trigger);
          if (!r.ok) throw new TrainError(r.error, 'not-found');
        }
        set({ chosenStep: step, kept: { ...s.kept, [s.target.entityId]: [...(s.kept[s.target.entityId] ?? []), kept] } });
        return kept;
      },

      tryVersion: async (step) => {
        const job = get().job;
        if (!job) throw new TrainError('No training run', 'not-found');
        const name = await putVersionOnShotsGpu({ jobId: job.jobId, step, path: job.published[step]?.path, podUrl: job.podUrl });
        set({ job: { ...get().job!, installed: { ...(get().job!.installed ?? {}), [step]: name } } });
        // a kept version of a project LoRA at this step now knows its GPU file
        const t = get().target;
        const { useProjectStore } = await import('@/stores/project-store');
        const entry = t ? useProjectStore.getState().project?.bibleEntities.find((e) => e.id === t.entityId && e.type === 'lora') : undefined;
        if (entry?.lora?.versions.some((v) => v.step === step && v.jobId === job.jobId)) {
          useProjectStore.getState().updateBibleEntity(entry.id, { lora: { ...entry.lora, versions: entry.lora.versions.map((v) =>
            (v.step === step && v.jobId === job.jobId ? { ...v, gpuFile: name } : v)) } });
        }
        return name;
      },
    }),
    {
      name: 'st-training-studio',
      partialize: (s) => ({ target: s.target, datasetId: s.datasetId, choices: s.choices, consent: s.consent, job: s.job,
        chosenStep: s.chosenStep, kept: s.kept, measured: s.measured,
        clips: s.clips.map(({ progress: _p, ...c }) => c) }),
    },
  ),
);
