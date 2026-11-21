/* THE cloud-GPU actions — ONE set behind both doors: the Settings button / top-bar clock AND the AD's tools
   (rentCloudGpu · cloudGpuStatus · stopCloudGpu · extendCloudGpu). No AD-only copies (HONESTY.md).
   Browser side: the RunPod key travels in the key bag to our own routes (server-only RunPod calls); the pod's boot
   phase and lifetime come from the pod's gate, asked directly with the pod token. Map: ./MAP.md. */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { getComfyMachines, getProviderConfig, saveProviderConfig, selectComfyMachine, setComfyMachine } from '@/lib/providerStore';
import { DEFAULT_HF_SECRET_NAME, diskForProfile, diskRefusal } from './providers';
import { planFor } from '@/lib/plans';
import { usePersonaAccountStore } from '@/lib/assistant-director/ad-persona-switch';
import { recordUsageEvent, setGpuShareWords } from '@/lib/usageStore';
import { bell, sayInADChat } from '@/stores/error-log-store';
import { setupOverrunLine } from '@/lib/job-status/gpu-overrun';
import { halfMinutes, recordGpuRun, setGpuTypeReader, setPodSetupReader, setupWords, setupCardWords, usualSetup, OWN_GPU, SETUP_MINUTES_UNMEASURED } from '@/lib/job-status/gpu-runs';

/** Same names as the server's RentFailKind (runpod.ts): provider/timeout = network (may retry once); app-bug = our bug;
 *  refused = RunPod said no; kit-missing = the setup package isn't in our storage. */
export type GpuFailKind = 'not-paid' | 'no-key' | 'bad-input' | 'over-cap' | 'provider' | 'boot-failed' | 'timeout' | 'not-gone' | 'busy' | 'gate-auth'
  | 'app-bug' | 'refused' | 'kit-missing';
export class GpuError extends Error {
  readonly kind: GpuFailKind;
  constructor(message: string, kind: GpuFailKind) {
    super(message);
    this.kind = kind;
  }
}

/** The GPU we have run live end to end — the default pick (the picker offers RunPod's whole live market). */
export const DEFAULT_GPU_ID = 'NVIDIA A100-SXM4-80GB';
export const gpuLabel = (id: string, name?: string) => name || (id === DEFAULT_GPU_ID ? 'A100 SXM 80GB' : id.replace(/^NVIDIA /, ''));
export type GpuFit = 'proven' | 'untested' | 'too-small' | 'not-supported';
export interface GpuOffer { id: string; name: string; memoryGb: number; pricePerHour: number; fit: GpuFit }
/** Only when NO rental was ever measured (no own boot, no benchmark). */
export const SETUP_MINUTES = SETUP_MINUTES_UNMEASURED;
export { usualSetup, setupWords, setupCardWords };
/** Whole minutes for the price card's setup share (the usual; the old 40 only with no measurement at all). */
export const setupMinutes = (gpu: string, recipe?: BootRecipe) => { const u = usualSetup(gpu, recipe); return u ? Math.max(1, Math.round(u.seconds / 60)) : SETUP_MINUTES; };
/** The clock while booting: "Setting up · usually ~16 min · 9 min in". */
export function settingUpLine(r: { gpu: string; rentedAt: string; profile?: Rental['profile'] }, now = Date.now()): string {
  const u = usualSetup(r.gpu, bootRecipe(r));
  const inMin = Math.max(0, Math.floor((now - Date.parse(r.rentedAt)) / 60_000));
  return `Setting up · ${u ? `${u.from === 'yours' ? 'usually' : 'typical'} ${halfMinutes(u.seconds)}` : 'no usual time yet'} · ${inMin} min in`;
}
export const IDLE_WARN_MIN = 20; // owner/Axon contract: idle 20 min → pop-up; +20 → stop (verified gone)
export const IDLE_STOP_MIN = 40;
/** THE SETUP STOP RULE (owner 2026-11-21): activity, not a clock. A setup is stopped when the pod wrote nothing new for
 *  SETUP_QUIET_STOP_MIN (gate quiet_s; never answered = quiet since rented), or when it passes the SETUP_CAP_MIN safety cap.
 *  Replaces the fixed 90 min that killed a live A100 52 min into a working trainer install (2026-11-20). Lock: gpu-stop-honest. */
export const SETUP_QUIET_STOP_MIN = 30;
export const SETUP_CAP_MIN = 180;
export type SetupStopRule = 'quiet' | 'cap';
export function setupStopRule(r: Pick<Rental, 'phase' | 'rentedAt' | 'lastOutputAt'>, now = Date.now()): SetupStopRule | null {
  if (r.phase !== 'booting') return null;
  if (now - Date.parse(r.rentedAt) >= SETUP_CAP_MIN * 60_000) return 'cap';
  return now - (r.lastOutputAt ?? Date.parse(r.rentedAt)) >= SETUP_QUIET_STOP_MIN * 60_000 ? 'quiet' : null;
}
/** GPU BILLING TRUTH (owner live Step 4, 2026-11-14): RunPod bills from the moment the pod is CREATED — setup included.
 *  Every rent / status / clock text that talks about money says it with these words (lock: gpu-billing-truth-lock). */
export const BILLING_STARTED = 'Billing started when it was rented (setup time is billed too).';
export const BILLING_STARTS = 'Billing starts when it is rented (setup time is billed too).';
/** "billing: running since 14:05 (37 min)" — the rental's own rentedAt, local clock time. */
export function billingLine(rentedAt: string, now = Date.now()): string {
  const d = new Date(rentedAt);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `billing: running since ${hhmm} (${Math.max(0, Math.round((now - d.getTime()) / 60_000))} min)`;
}

export type Phase = 'renting' | 'booting' | 'ready' | 'failed' | 'stopping';
export interface Rental {
  /** 'both' = an old single pod from before the split (2026-11-20): it is the shots GPU and trains until it ends. */
  podId: string; url: string; token: string; gpu: string; gpuName?: string; costPerHr: number; maxHours: number; profile: 'render' | 'train' | 'both'; diskGb?: number;
  /** Free GB where the pod installs, as the pod itself measured it at boot (gate `free_gb`; pick-root.sh). */
  freeGb?: number;
  /** A failed setup: the pod's step (gate phase after "failed:") and its raw log tail (the Bell's collapsed "Details"). */
  failStep?: string; failLog?: string;
  /** Ready for VIDEO while the training kit still installs ('both' profile, gate phase 'trainer' + ComfyUI answering). */
  kitInstalling?: boolean;
  /** The pod's own setup steps while booting (gate `steps`/`now`/`download`/`quiet_s`/`log_tail`, gpu-pod/progress.sh).
   *  Absent on an old pod → the one `detail` line, as before. `lastOutputAt` = browser ms of the pod's newest log write. */
  steps?: SetupStep[]; stepNow?: string; download?: SetupDownload; lastOutputAt?: number; logTail?: string;
  /** The one amber Bell line for a setup past 2× its usual time was said (gpu-fixes-3 item 4). */
  setupLongBelled?: boolean;
  rentedAt: string; phase: Phase; detail: string; minutesLeft: number | null; busyWith: string[]; idleSince: number | null;
  idleWarned: boolean; lastChecked: number;
}
/** GPU SPLIT (owner 2026-11-20): two rentals, each its own pod / phase / hours / idle, able to run at the same time —
 *  the SHOTS GPU (Settings, PROFILE=render) and the TRAINING GPU (Training Studio, PROFILE=train). Keyed by role; the shots
 *  GPU keeps the field `rental` so every caller that means "the shots GPU" works unchanged. */
export type GpuRole = 'shots' | 'training';
const SLOT = { shots: 'rental', training: 'training' } as const;
const END = { shots: 'lastError', training: 'trainingLastError' } as const;
export const roleOf = (r: Pick<Rental, 'profile'>): GpuRole => (r.profile === 'train' ? 'training' : 'shots');
export const ROLE_NAME: Record<GpuRole, string> = { shots: 'Shots GPU', training: 'Training GPU' };
/** The role in running text — the shots GPU keeps its old words ("cloud GPU"). */
export const ROLE_WORD: Record<GpuRole, string> = { shots: 'cloud GPU', training: 'training GPU' };
const nameOf = (r: Pick<Rental, 'profile'>) => (roleOf(r) === 'training' ? 'training GPU' : 'cloud GPU');
export type BootRecipe = 'boot' | 'boot-train';
/** A training pod's setup (trainer + 4 files) is timed apart from a shots pod's (the whole ComfyUI kit). */
export const bootRecipe = (r: { profile?: Rental['profile'] }): BootRecipe => (r.profile === 'train' ? 'boot-train' : 'boot');
interface GpuState {
  rental: Rental | null; training: Rental | null; lastError: string | null; trainingLastError: string | null;
  set: (patch: Partial<Rental> | null, role?: GpuRole) => void;
}
/** v0 = one rental (profile render | both) → v1 = one per role: render and both → shots (a 'both' pod still trains via
 *  training-store connectedPod until it ends); no training GPU yet. */
export function migrateGpuStore(s: unknown): Pick<GpuState, 'rental' | 'training'> {
  const o = (s ?? {}) as Partial<GpuState>;
  return { rental: o.rental ?? null, training: o.training ?? null };
}

export const useCloudGpuStore = create<GpuState>()(persist((set, get) => ({
  rental: null,
  training: null,
  lastError: null,
  trainingLastError: null,
  set: (patch, role = 'shots') => set({ [SLOT[role]]: patch === null ? null : ({ ...get()[SLOT[role]]!, ...patch }) } as Partial<GpuState>),
}), { name: 'st-cloud-gpu', version: 1, migrate: migrateGpuStore, partialize: (s) => ({ rental: s.rental, training: s.training }) }));
/** The rental of ONE role (null = none) — identity by role, never position. */
export const rentalOf = (role: GpuRole = 'shots'): Rental | null => useCloudGpuStore.getState()[SLOT[role]];
const putRental = (role: GpuRole, rental: Rental | null, end?: string | null) =>
  useCloudGpuStore.setState({ [SLOT[role]]: rental, ...(end !== undefined ? { [END[role]]: end } : {}) } as Partial<GpuState>);
/** The rental (either role) whose pod is at this address. */
export const rentalAt = (url: string): Rental | null => [rentalOf('shots'), rentalOf('training')].find((r) => r?.url === url) ?? null;

/** Pro only (owner 2026-11-13). The SAME plan source as everything else. */
export function canRentGpu(): boolean {
  const a = usePersonaAccountStore.getState().account;
  return planFor(a?.tier ?? null, a?.proStorageGb ?? null).id === 'pro';
}

async function route<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const cfg = getProviderConfig();
  let r: Response;
  try {
    r = await fetch(`/api/cloud-gpu/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, providerKeys: cfg }) });
  } catch (e) {
    throw new GpuError(`The app could not reach its server: ${(e as Error).message}`, 'provider');
  }
  const j = await r.json().catch(() => null);
  if (!j) throw new GpuError(`No answer from the app (HTTP ${r.status})`, 'provider');
  if (!j.ok && path !== 'stop') throw new GpuError(j.reason ?? `HTTP ${r.status}`, (j.kind as GpuFailKind) ?? 'provider');
  return j as T;
}

async function gate<T>(rental: Rental, path: string, init: RequestInit = {}): Promise<{ status: number; body: T | null }> {
  try {
    const r = await fetch(rental.url + path, { ...init, headers: { Authorization: `Bearer ${rental.token}` }, signal: AbortSignal.timeout(10_000) });
    return { status: r.status, body: (await r.json().catch(() => null)) as T | null };
  } catch {
    return { status: 0, body: null }; // not reachable yet (booting) — said as such, never as "ready"
  }
}

/** The ask-card line (the AD's card carries no price — Axon's contract; the Settings picker shows the live rate). */
export function rentCardLine(o: { gpu?: string; gpuName?: string; maxHours: number; diskGb?: number; role?: GpuRole }): string {
  return `${gpuLabel(o.gpu ?? DEFAULT_GPU_ID, o.gpuName)} · RunPod · up to ${o.maxHours} h · ${o.diskGb ?? diskForProfile(o.role === 'training' ? 'train' : 'render', getProviderConfig())} GB disk · ${setupCardWords(o.gpu ?? DEFAULT_GPU_ID, o.role === 'training' ? 'boot-train' : 'boot')} · ${BILLING_STARTS}`;
}

/** RunPod's live market for the picker (and the AD when asked): memory, rate now, and whether it runs the pod. */
export async function listGpus(): Promise<GpuOffer[]> {
  return (await route<{ gpus: GpuOffer[] }>('gpus', {})).gpus;
}

/** THE GPU pick — the ONE rule the rent and its ask card's price both run (never a second guess). `want` = a name or
 *  id from the live market; empty = the default (A100 SXM). Returns the offer that WILL be rented, or the plain refusal. */
export function pickGpu(offers: GpuOffer[], want?: string): GpuOffer | { error: string } {
  const w = String(want ?? '').trim().toLowerCase();
  const hit = !w ? offers.find((o) => o.id === DEFAULT_GPU_ID)
    : offers.find((o) => o.id.toLowerCase() === w) ?? offers.find((o) => o.name.toLowerCase() === w)
      ?? offers.filter((o) => o.name.toLowerCase().includes(w)).sort((a, b) => a.pricePerHour - b.pricePerHour)[0];
  if (hit) return hit;
  const onOffer = offers.filter((o) => o.fit === 'proven' || o.fit === 'untested').map((o) => o.name).join(', ');
  return { error: `RunPod has no ${w ? `GPU called "${String(want).trim()}"` : gpuLabel(DEFAULT_GPU_ID)} on offer right now. On offer now: ${onOffer || 'none'}.` };
}

/** The rent's ask card WITH RunPod's live rate (owner 2026-11-14: the same exception as the Settings rent picker —
 *  NO-PRICES lock, pinned there). `hours` = the most it may run (rent) or the hours added (extend). */
export function rentPriceCard(o: { id?: string; name: string; memoryGb?: number; pricePerHour: number }, hours: number, extend = false): string {
  const mins = setupMinutes(o.id ?? DEFAULT_GPU_ID);
  const rate = `$${o.pricePerHour.toFixed(2)}/h`;
  const most = `$${(o.pricePerHour * hours).toFixed(2)}`;
  const setup = `$${(o.pricePerHour * mins / 60).toFixed(2)}`; // the SAME picked rate × the setup time (billed too)
  return extend
    ? `Keep ${o.name} · RunPod · ${rate} · ${hours} more h (at most ${most} more). It keeps billing on your own RunPod account until stopped or the time is up.`
    : `Rent ${o.name}${o.memoryGb ? ` · ${o.memoryGb} GB` : ''} · RunPod · ${rate} · up to ${hours} h (at most ${most}) · setup about ${mins} min (≈ ${setup} of it). ${BILLING_STARTS} Runs on your own RunPod account until stopped or the time is up.`;
}

/** RENT one role's GPU (shots = PROFILE render, training = PROFILE train). Refuses before any spend (plan, key, hours,
 *  cap, that role's GPU already running). The other role's GPU is never looked at. */
export async function rentCloudGpu(o: { maxHours: number; maxPricePerHour: number; role?: GpuRole; gpu?: string; diskGb?: number }): Promise<Rental> {
  const role = o.role ?? 'shots';
  if (!canRentGpu()) throw new GpuError('Renting a cloud GPU is part of the Pro plan — Settings → Plan.', 'not-paid');
  const cur = rentalOf(role);
  if (cur && cur.phase !== 'failed') throw new GpuError(`A ${ROLE_WORD[role]} is already ${cur.phase === 'ready' ? 'running' : 'setting up'} (pod ${cur.podId}). Stop it first.`, 'busy');
  const cfg = getProviderConfig();
  if (!cfg.runpodKey) throw new GpuError('Add your RunPod key first: Settings → Run your own server → Cloud GPU.', 'no-key');
  const profile = role === 'training' ? 'train' : 'render';
  const diskGb = o.diskGb ?? diskForProfile(profile, cfg); // shots: Settings → Cloud GPU → Disk space; training: what training needs
  const tooSmall = diskRefusal(diskGb, profile);
  if (tooSmall) throw new GpuError(tooSmall, 'bad-input');
  const j = await route<{ pod: Omit<Rental, 'phase' | 'detail' | 'minutesLeft' | 'busyWith' | 'idleSince' | 'idleWarned' | 'lastChecked'> }>('rent', {
    maxHours: o.maxHours, maxPricePerHour: o.maxPricePerHour, profile, gpu: o.gpu ?? DEFAULT_GPU_ID,
    hfSecretName: cfg.runpodHfSecret || DEFAULT_HF_SECRET_NAME, diskGb,
  });
  const rental: Rental = { ...j.pod, phase: 'booting', detail: `pod created — installing (${setupWords(j.pod.gpu, bootRecipe(j.pod))})`, minutesLeft: null, busyWith: [],
    idleSince: null, idleWarned: false, lastChecked: Date.now() };
  putRental(role, rental, null);
  return rental;
}

/** The gate's live ComfyUI state (gpu-pod/gate/gate.py `live`), asked at each status read. */
export interface GateLive { comfy: 'answering' | 'not answering'; running: number | null; pending: number | null; /** pod: every LTX file the profile needs is in (sent by a future gate; absent = not confirmed) */ models?: 'ready' }
/** "ready · ComfyUI: 1 running, 2 waiting" / "ready · ComfyUI is not answering" (an older gate: "ready"). */
export function liveWords(l: GateLive | undefined): string {
  if (!l) return 'ready';
  if (l.comfy !== 'answering') return 'ready · ComfyUI is not answering (it may be restarting) — renders can’t start';
  return `ready · ComfyUI: ${l.running ? `${l.running} running` : 'nothing running'}${l.pending ? `, ${l.pending} waiting` : ''}`;
}

/** STATUS — read-only: RunPod's word (exists?) + the pod's own gate (boot phase, lifetime, busy). Advances the phase. */
export async function cloudGpuStatus(role: GpuRole = 'shots'): Promise<Rental | null> {
  const r = rentalOf(role);
  if (!r) return null;
  const { state } = await route<{ state: { exists: boolean; status: string } }>('status', { podId: r.podId });
  if (!state.exists) { // gone (self-deleted at its lifetime, or stopped elsewhere): record what it cost, clear, say so
    finishRental(r, 'the pod is gone (it stopped itself or was stopped in RunPod)');
    announceGpuEnd(r.minutesLeft !== null && r.minutesLeft <= 2 ? 'lifetime' : 'gone', r);
    throw new GpuError(`The ${nameOf(r)} (pod ${r.podId}) is no longer running.`, 'not-gone');
  }
  const g = await gate<{ phase: string; ok: boolean; detail?: string; minutes_left?: number; busy?: boolean; busy_with?: string[]; free_gb?: number; live?: GateLive }>(r, '/gate/status');
  const patch: Partial<Rental> = { lastChecked: Date.now() };
  if (g.status === 401) throw new GpuError('The GPU refused this app’s token — it was rented by another browser or app.', 'gate-auth');
  if (g.body) {
    // the pod's last word (steps / now / quiet_s / log_tail) is kept on EVERY read, so any auto-stop that follows still has it
    Object.assign(patch, setupProgressPatch(g.body as Record<string, unknown>));
    patch.minutesLeft = typeof g.body.minutes_left === 'number' ? g.body.minutes_left : null;
    patch.busyWith = g.body.busy_with ?? [];
    if (typeof g.body.free_gb === 'number') patch.freeGb = g.body.free_gb;
    const allReady = g.body.phase === 'ready' && g.body.ok;
    const failed = String(g.body.phase).startsWith('failed');
    // gpu-fixes-3 item 3: 'both' profile — ComfyUI answers while the training kit installs ('trainer', then the last
    // download wait / check) → ready for VIDEO now; once video-ready it stays so until the gate says ready or failed.
    const videoReady = !allReady && !failed && ((r.phase === 'ready' && r.kitInstalling) || (g.body.phase === 'trainer' && g.body.live?.comfy === 'answering' && g.body.live?.models === 'ready'));
    // REVIEW (Axon, 2026-11-15): in 'trainer' the LTX downloads can still be running (boot.sh waits for them AFTER the
    // trainer), so ComfyUI answering is NOT enough — a job could fail on a missing file. Early video needs the pod to say
    // its models are in (live.models === 'ready'); today's gate doesn't send it yet, so the GPU waits for 'ready' (safe).
    if (allReady || videoReady) {
      const bootS = (Date.now() - Date.parse(r.rentedAt)) / 1000;
      if (r.phase !== 'ready') { // ready → the app's existing GPU machine becomes this pod: every GPU tool works unchanged
        // (the SHOTS GPU only — the training GPU has no ComfyUI; the Training Studio asks it by role)
        if (role === 'shots') saveProviderConfig(selectComfyMachine(setComfyMachine(getProviderConfig(), 'cloud', { url: r.url, token: r.token }), 'cloud'));
        // B1: the real rent → VIDEO-ready time teaches "usually ~N min" for this GPU type; ONE green Bell line says it.
        if (role === 'training') recordGpuRun({ recipe: 'boot-train', gpu: r.gpu, wallS: bootS, waitS: 0 }); // timed apart
        else recordGpuRun({ recipe: 'boot', gpu: r.gpu, wallS: bootS, waitS: 0 });
        bell(readyLine(r, bootS, videoReady), 'success', undefined, 'Cloud GPU');
      }
      if (allReady && role === 'shots' && (r.phase !== 'ready' || r.kitInstalling)) recordGpuRun({ recipe: 'boot-all', gpu: r.gpu, wallS: bootS, waitS: 0 });
      if (allReady && r.kitInstalling) bell(`The training kit is installed — your GPU is all ready (${Math.max(1, Math.round(bootS / 60))} min).`, 'success', undefined, 'Cloud GPU');
      patch.phase = 'ready';
      patch.kitInstalling = videoReady;
      patch.detail = role === 'training' ? `ready to train${g.body.busy_with?.length ? ` · busy: ${g.body.busy_with.join(', ')}` : ''}` // no ComfyUI on it
        : liveWords(g.body.live); // the pod's LIVE state (asked now), never the boot script's last line
      const busy = !!g.body.busy || videoReady; // installing the kit is not idle (the idle stop must not kill it)
      patch.idleSince = busy ? null : (r.idleSince ?? Date.now());
      if (busy) patch.idleWarned = false;
    } else if (String(g.body.phase).startsWith('failed')) {
      patch.phase = 'failed';
      patch.detail = `setup failed (${g.body.phase}): ${String(g.body.detail ?? '').slice(-300)}`;
      patch.failStep = String(g.body.phase).replace(/^failed:?/, '');
      patch.failLog = String(g.body.detail ?? '');
    } else {
      // with steps: what is running, in the pod's own words ("Installing add-ons: Installing add-on 7 of 9: …")
      const running = patch.steps?.filter((st) => st.state === 'running' && st.id !== 'models').map((st) => st.label).join(' + ');
      const step = running ? `${running}${patch.stepNow ? `: ${patch.stepNow}` : ''}`
        : SETUP_STEPS[String(g.body.phase)] ?? (/^[a-z ]+$/.test(String(g.body.phase)) ? g.body.phase : 'installing');
      patch.detail = `setting up — ${step}${typeof g.body.free_gb === 'number' ? ` · ${g.body.free_gb} GB free` : ''}`; // plain words, never the pod's step code
      const long = setupLongLine({ ...r, detail: patch.detail });
      if (long && !r.setupLongBelled) { patch.setupLongBelled = true; bell(long, 'warning', `It is still setting up (and billing). The app keeps checking; it stops it only after ${SETUP_QUIET_STOP_MIN} min with no new setup output, or at ${SETUP_CAP_MIN} min in all.`, 'Cloud GPU'); }
    }
  } else if (r.phase === 'booting') {
    patch.detail = 'setting up — the pod is not answering yet';
  }
  const stopRule = patch.phase ? null : setupStopRule({ ...r, ...patch }); // the pod's own failure / ready wins
  if (stopRule) {
    patch.phase = 'failed';
    patch.failStep = stopRule;
    patch.detail = `setup stopped: ${setupStepWords(stopRule)}`;
  }
  useCloudGpuStore.getState().set(patch, role);
  return rentalOf(role);
}

export interface SetupStep { id: string; label: string; state: 'pending' | 'running' | 'done' | 'failed'; started: number | null; ended: number | null }
export interface SetupDownload { done_gb: number; total_gb: number; files_done: number; files_total: number }
/** No new output from the pod's setup for this long → the loud "it may be stuck" line (owner 2026-11-20). */
export const SETUP_QUIET_MIN = 10;
const STEP_STATES = ['pending', 'running', 'done', 'failed'];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The gate's step fields → the rental's (pure). An old pod (no valid `steps`) → {} (it keeps today's one line). */
export function setupProgressPatch(b: Record<string, unknown>, nowMs = Date.now()): Partial<Rental> {
  if (!Array.isArray(b.steps)) return {};
  const steps = (b.steps as Record<string, unknown>[]).filter((x) => x && typeof x.id === 'string' && typeof x.label === 'string' && STEP_STATES.includes(String(x.state)))
    .map((x) => ({ id: String(x.id), label: String(x.label), state: x.state as SetupStep['state'], started: num(x.started), ended: num(x.ended) }));
  if (!steps.length) return {};
  const d = b.download as Record<string, unknown> | undefined;
  const dl = d && [d.done_gb, d.total_gb, d.files_done, d.files_total].every((v) => num(v) !== null) ? d as unknown as SetupDownload : undefined;
  const quiet = num(b.quiet_s);
  return { steps, stepNow: typeof b.now === 'string' ? b.now : undefined, download: dl,
    lastOutputAt: quiet === null ? undefined : nowMs - quiet * 1000, logTail: typeof b.log_tail === 'string' ? b.log_tail : undefined };
}
const dlWords = (d: SetupDownload) => `${d.done_gb.toFixed(1)} of ${Math.round(d.total_gb)} GB · ${d.files_done} of ${d.files_total} files`;
/** One plain line per step: "✓ Getting ComfyUI · 3 min" · "● Downloading LTX models · 12.4 of 61 GB · 8 of 58 files" ·
 *  "● Installing add-ons · Installing add-on 7 of 9: ComfyUI-KJNodes" · "○ Checking everything works" · "✗ … · failed". */
export function setupStepLines(r: Pick<Rental, 'steps' | 'stepNow' | 'download'>, nowMs = Date.now()): string[] {
  return (r.steps ?? []).map((st) => {
    const mins = (to: number) => `${Math.max(0, Math.round((to - (st.started ?? to)) / 60))} min`;
    if (st.state === 'done') return `✓ ${st.label} · ${mins(st.ended ?? st.started ?? 0)}`;
    if (st.state === 'failed') return `✗ ${st.label} · failed${st.started ? ` after ${mins(st.ended ?? nowMs / 1000)}` : ''}`;
    if (st.state === 'pending') return `○ ${st.label}`;
    const what = st.id === 'models' ? (r.download ? dlWords(r.download) : '') : (r.stepNow ?? '');
    return `● ${st.label}${what ? ` · ${what}` : ''} · ${mins(nowMs / 1000)} so far`;
  });
}
/** "Last activity: 20 s ago" (the pod's newest log/download write), or null on an old pod. */
export function lastActivityLine(r: Pick<Rental, 'lastOutputAt'>, nowMs = Date.now()): string | null {
  if (r.lastOutputAt === undefined) return null;
  const s = Math.max(0, Math.round((nowMs - r.lastOutputAt) / 1000));
  return `Last activity: ${s < 90 ? `${s} s` : `${Math.round(s / 60)} min`} ago`;
}
/** THE stuck rule: setting up and no new output for SETUP_QUIET_MIN → the loud amber line; else null. */
export function setupStuckLine(r: Pick<Rental, 'phase' | 'lastOutputAt'>, nowMs = Date.now()): string | null {
  if (r.phase !== 'booting' || r.lastOutputAt === undefined) return null;
  const min = Math.floor((nowMs - r.lastOutputAt) / 60_000);
  return min >= SETUP_QUIET_MIN ? `No progress for ${min} min — it may be stuck` : null;
}

/** THE ready line (one green Bell line): "Your GPU is ready — A100 SXM 80GB, set up in 16 min."
 *  `videoOnly`: "Your GPU is ready for video — …, set up in 16 min. The training kit is still installing." */
export const readyLine = (r: Pick<Rental, 'gpu' | 'gpuName'> & { profile?: Rental['profile'] }, bootS: number, videoOnly = false) =>
  `Your ${r.profile === 'train' ? 'training ' : ''}GPU is ready${videoOnly ? ' for video' : ''} — ${gpuLabel(r.gpu, r.gpuName)}, set up in ${Math.max(1, Math.round(bootS / 60))} min.${videoOnly ? ' The training kit is still installing.' : ''}`;
/** The pill / clock fact while video runs and the training kit installs. */
export const VIDEO_READY_WORDS = 'Ready for video · training kit still installing';
/** Setup past 2× its usual rent → video-ready time (gpu-overrun's SETUP_OVERRUN_FACTOR) → the plain line, else null.
 *  "Setup is taking longer than usual (32 min, typical ~16 min) — still installing: installing the trainer" */
export function setupLongLine(r: Pick<Rental, 'phase' | 'gpu' | 'rentedAt' | 'detail'> & { profile?: Rental['profile'] }, now = Date.now()): string | null {
  if (r.phase !== 'booting') return null;
  return setupOverrunLine((now - Date.parse(r.rentedAt)) / 1000, usualSetup(r.gpu, bootRecipe(r)), r.detail.replace(/^setting up — /, '').replace(/ · \d+ GB free$/, ''));
}

/** RunPod's own answer: does this pod exist? (read-backs ask this, by id) */
export async function podExists(podId: string): Promise<boolean> {
  const { state } = await route<{ state: { exists: boolean } }>('status', { podId });
  return state.exists;
}

/** GPU TEST H3 (pure): a run's share of a rental — "≈$0.20 of the cloud GPU rental ($2.40/h × 5.0 min)"; '' = no rental
 *  running (a local GPU costs no rental). Said on the run's own Usage row; billed once, on the rental's row. */
export function gpuShareLine(ms: number, rental: Pick<Rental, 'phase' | 'costPerHr'> | null): string {
  if (!rental || !(rental.costPerHr > 0) || !(ms > 0) || !['ready', 'stopping'].includes(rental.phase)) return '';
  const mins = ms / 60_000;
  const took = mins < 1 ? `${Math.round(ms / 1000)} s` : `${mins.toFixed(mins < 10 ? 1 : 0)} min`;
  return `≈$${(rental.costPerHr * ms / 3_600_000).toFixed(2)} of the cloud GPU rental ($${rental.costPerHr.toFixed(2)}/h × ${took})`;
}
setGpuShareWords((ms) => gpuShareLine(ms, useCloudGpuStore.getState().rental));
// RUN-TIME MEMORY: a job on the rented pod's address (or no address yet while a rental is ready) ran on ITS GPU type.
// gpu-fixes-3 item 2: a pod still setting up is never asked its queue (the rental's url, or the cloud machine it replaces).
setPodSetupReader((url) => {
  const r = useCloudGpuStore.getState().rental;
  if (!r || (r.phase !== 'booting' && r.phase !== 'renting')) return false;
  const cfg = getProviderConfig();
  return url === r.url || (cfg.comfyActive === 'cloud' && url === cfg.comfyUrl?.trim().replace(/\/$/, ''));
});
setGpuTypeReader((url) => { const r = useCloudGpuStore.getState().rental; return r && r.phase === 'ready' && (!url || url === r.url) ? r.gpu : OWN_GPU; });

/** Usage: ONE row per rental (failed boots too — they were billed), model = the GPU that ran, cost by time. */
function finishRental(r: Rental, why: string, endNote?: string) {
  const ms = Date.now() - Date.parse(r.rentedAt);
  recordUsageEvent({ channel: 'video', task: 'cloud-gpu', provider: 'runpod', model: r.gpu, latencyMs: ms,
    estimatedCost: Math.round(r.costPerHr * (ms / 3_600_000) * 100) / 100, success: r.phase === 'ready' || r.phase === 'stopping',
    error: endNote ?? (r.phase === 'failed' ? r.detail : undefined) }); // an auto-stop: its end line (rule · it was at · billed)
  const cfg = getProviderConfig(); // the pod's token goes with the pod
  if (getComfyMachines(cfg).cloud.url === r.url) {
    const cleared = setComfyMachine(cfg, 'cloud', { url: '', token: '' });
    saveProviderConfig(cfg.comfyActive === 'cloud' ? selectComfyMachine(cleared, 'local') : cleared);
  }
  putRental(roleOf(r), null, why); // only THIS role's slot — the other GPU is never touched
}

/** STOP one role's GPU — terminate and READ BACK gone. gone:false is loud and the rental stays listed (never a green
 *  "stopped"). The other role's GPU is never touched. */
export async function stopCloudGpu(role: GpuRole = 'shots', endNote?: string): Promise<{ podId: string; gone: true }> {
  const r = rentalOf(role);
  if (!r) throw new GpuError(`No ${ROLE_WORD[role]} is running.`, 'bad-input');
  // a failed setup keeps its reason (it goes into the Usage row) — only a normal stop shows "stopping…"
  useCloudGpuStore.getState().set(r.phase === 'failed' ? { detail: r.detail } : { phase: 'stopping', detail: 'stopping…' }, role);
  const j = await route<{ ok: boolean; gone?: boolean; reason?: string; kind?: GpuFailKind }>('stop', { podId: r.podId });
  if (!j.gone) {
    useCloudGpuStore.getState().set({ detail: `STILL RUNNING — ${j.reason ?? 'RunPod still lists it'}` }, role);
    throw new GpuError(j.reason ?? `Pod ${r.podId} did not stop — check runpod.io → Pods.`, j.kind ?? 'not-gone');
  }
  finishRental(rentalOf(role)!, 'stopped', endNote);
  return { podId: r.podId, gone: true };
}

/** EXTEND the pod's lifetime (the gate owns it; hard cap 24 h after boot). Read-back = the gate's minutes_left. */
export async function extendCloudGpu(hours: number, role: GpuRole = 'shots'): Promise<number> {
  const r = rentalOf(role);
  if (!r || r.phase !== 'ready') throw new GpuError(`No ready ${ROLE_WORD[role]} to extend.`, 'bad-input');
  if (!(hours > 0 && hours <= 12)) throw new GpuError('Add between 0 and 12 hours.', 'bad-input');
  const g = await gate<{ minutes_left?: number; error?: string }>(r, `/gate/extend?hours=${hours}`, { method: 'POST' });
  if (g.status !== 200 || typeof g.body?.minutes_left !== 'number') throw new GpuError(g.body?.error ?? `The GPU did not take the extra time (HTTP ${g.status})`, 'provider');
  useCloudGpuStore.getState().set({ minutesLeft: g.body.minutes_left }, role);
  return g.body.minutes_left;
}

/** The idle rule, decided from the pod's own "busy" answer (never a guess): warn at 20 min, stop at 40. */
export function idleDecision(r: Rental, now = Date.now()): 'none' | 'warn' | 'stop' {
  if (r.phase !== 'ready' || r.idleSince === null) return 'none';
  const min = (now - r.idleSince) / 60_000;
  return min >= IDLE_STOP_MIN ? 'stop' : min >= IDLE_WARN_MIN ? 'warn' : 'none';
}
export const keepGpu = (role: GpuRole = 'shots') => useCloudGpuStore.getState().set({ idleSince: Date.now(), idleWarned: false }, role);

/** What a rental has billed so far: its RunPod rate × the time since it was rented (setup included). */
export const billedSoFar = (r: Rental, now = Date.now()) => r.costPerHr * Math.max(0, now - Date.parse(r.rentedAt)) / 3_600_000;

/** The pod's boot steps (gpu-pod/boot.sh `fail <step>`, fetch-kit.sh "failed:kit") in plain words. */
const SETUP_STEPS: Record<string, string> = {
  kit: 'the setup package did not pass its check', disk: 'not enough disk space', setup: 'installing the GPU software',
  trainer: 'installing the trainer', package: 'downloading the models', check: 'the final check', git: 'installing git',
  'clone ComfyUI': 'downloading ComfyUI', 'ComfyUI pin': 'setting up ComfyUI',
  quiet: `no new setup output for ${SETUP_QUIET_STOP_MIN} min (the no-activity rule)`,
  cap: `it passed the ${SETUP_CAP_MIN} min safety cap`, timeout: 'it did not finish within 90 min (the old fixed limit)',
};
export const setupStepWords = (step?: string) => (step && SETUP_STEPS[step]) || (step ? `the "${step}" step` : 'an unknown step');

/** The pod's last word, kept before any auto-stop: "it was at: Installing the trainer: uv sync · last activity 52 min ago"
 *  ('' when the pod never said anything). */
export function endSnapshotLine(r: Pick<Rental, 'steps' | 'stepNow' | 'lastOutputAt'>, now = Date.now()): string {
  const st = r.steps?.find((x) => x.state === 'failed') ?? r.steps?.find((x) => x.state === 'running');
  const at = st ? `${st.label}${r.stepNow ? `: ${r.stepNow}` : ''}` : r.stepNow;
  const act = lastActivityLine(r, now)?.replace(/^Last activity:/, 'last activity');
  return [at && `it was at: ${at}`, act].filter(Boolean).join(' · ');
}
/** The Bell's collapsed "Details": the step list + the pod's last log lines (or the gate's failure text). */
export const endDetails = (r: Rental) =>
  [setupStepLines(r).join('\n'), r.failLog || r.logTail].filter(Boolean).join('\n\n') || undefined;

export type GpuEnd = 'setup-failed' | 'idle' | 'lifetime' | 'gone';
/** THE plain line for a rented GPU that ended without the director's Stop — the Bell notice AND the AD's chat line
 *  (owner 2026-11-14). `stopError` = the auto-stop itself failed (then it is NOT gone and it says so). */
export function gpuEndLine(end: GpuEnd, r: Rental, stopError?: string, now = Date.now()): string {
  const billed = `billed ≈ $${billedSoFar(r, now).toFixed(2)}`;
  const nm = nameOf(r);
  let what = end === 'setup-failed' ? `${nm[0].toUpperCase()}${nm.slice(1)} setup failed: ${setupStepWords(r.failStep)}`
    : end === 'idle' ? `The ${nm} (${gpuLabel(r.gpu, r.gpuName)}) was idle for ${IDLE_STOP_MIN} min`
    : end === 'lifetime' ? `The ${nm} (${gpuLabel(r.gpu, r.gpuName)}) reached its time limit and stopped itself`
    : `The ${nm} (${gpuLabel(r.gpu, r.gpuName)}, pod ${r.podId}) is no longer running — RunPod no longer lists it`;
  const snap = end === 'setup-failed' || end === 'idle' ? endSnapshotLine(r, now) : '';
  if (snap) what = `${what} (${snap})`;
  if (stopError) return `${what} — stopping it FAILED: ${stopError}. It may still be billing (${billed} so far) — stop it at runpod.io → Pods.`;
  return end === 'lifetime' || end === 'gone' ? `${what} (checked: gone), ${billed}.` : `${what} — it's stopped (checked: gone), ${billed}.`;
}
/** Bell kind: a failure (setup / vanished / stop failed) is red; an expected auto-stop (idle, time limit) is amber. */
export const gpuEndKind = (end: GpuEnd, stopError?: string): 'error' | 'warning' =>
  stopError || end === 'setup-failed' || end === 'gone' ? 'error' : 'warning';

/** Say a GPU end ONCE, in both places: the Bell (raw setup log collapsed under "Details") and the AD's chat (an app
 *  line — no AI call). Also kept as `lastError` so the AD's cloudGpuStatus can repeat it. */
export function announceGpuEnd(end: GpuEnd, r: Rental, stopError?: string): string {
  const line = gpuEndLine(end, r, stopError);
  useCloudGpuStore.setState({ [END[roleOf(r)]]: line } as Partial<GpuState>);
  const kind = gpuEndKind(end, stopError);
  bell(line, kind, end === 'setup-failed' || end === 'idle' ? endDetails(r) ?? r.detail : undefined, 'Cloud GPU');
  // a red reaches the AD chat through the Bell (error-log-store: every new red, once); an amber auto-stop is said here
  if (kind !== 'error') sayInADChat(line);
  return line;
}

/** Plain lines for the AD (state report + cloudGpuStatus tool) — the same state the clock shows. */
export function cloudGpuLines(r: Rental | null, now = Date.now(), lastEnd?: string | null, role: GpuRole = r ? roleOf(r) : 'shots'): string[] {
  if (lastEnd === undefined) lastEnd = useCloudGpuStore.getState()[END[role]];
  if (!r) return role === 'training' ? ['Training GPU: none rented. (rentCloudGpu for=training asks the director first; Pro only.)', ...(lastEnd ? [`The last training GPU: ${lastEnd}`] : [])]
    : ['Cloud GPU: none rented. (rentCloudGpu asks the director first; Pro only.)', ...(lastEnd ? [`The last one: ${lastEnd}`] : [])];
  const mins = Math.round((now - Date.parse(r.rentedAt)) / 60_000);
  const idle = r.idleSince ? Math.round((now - r.idleSince) / 60_000) : 0;
  return [`${role === 'training' ? 'Training GPU' : 'Cloud GPU'}: ${gpuLabel(r.gpu, r.gpuName)} on RunPod (pod ${r.podId}) · ${r.phase} · running ${Math.floor(mins / 60)} h ${mins % 60} min`
    + `${r.minutesLeft !== null ? ` · stops itself in ${r.minutesLeft} min` : ''}`
    + `${r.busyWith.length ? ` · busy: ${r.busyWith.join(', ')}` : r.phase === 'ready' && !r.kitInstalling ? ` · idle ${idle} min` : ''} · ${r.detail}`
    + `${r.phase === 'ready' && r.kitInstalling ? ` · ${VIDEO_READY_WORDS} (video jobs can start; training can't yet)` : ''}`
    + `${r.phase === 'booting' ? ` · ${settingUpLine(r, now)} (${setupWords(r.gpu, bootRecipe(r))}, from real rentals)${setupLongLine(r, now) ? ` · ${setupLongLine(r, now)}` : ''}${setupStuckLine(r, now) ? ` · ${setupStuckLine(r, now)}` : ''}` : ''}`
    + ` · ${billingLine(r.rentedAt, now)}. ${BILLING_STARTED}`];
}
