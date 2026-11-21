/* ═══════════════════════════════════════════════════════════════
   RUN-TIME MEMORY (owner 2026-11-15, items 11 · 16 · 17): every finished GPU run teaches the app how long things take.
   ONE small store of runs (recipe, GPU type, output size, seconds of video, model build, wall time start → landed,
   how long it waited in line) — the same record for app runs (this browser, `st-gpu-runs`) and smoke runs
   (gpu-benchmarks.ts, appended by scripts/ltx-recipes/smoke.ts). Boot time = recipe 'boot' (rent → READY FOR VIDEO, what
   every "typical ~16 min" setup line uses) + 'boot-all' (rent → all ready, the training kit too).
   "Usual" = the median RUN time (wall − wait) of matching runs (same recipe + GPU type, the nearest size / length):
   the director's own once there are ≥2, else the benchmark ("typical on an A100"), else none ("first run of this").
   Read by job-status (start line, the GPU menu's Now row, the overrun check) and the AD (the same words).
   ═══════════════════════════════════════════════════════════════ */
import { GPU_BENCHMARKS } from './gpu-benchmarks';
import { median, usualWords, gpuShort, OWN_GPU } from './job-status';
export { OWN_GPU, gpuShort, halfMinutes, usualWords, elapsedOfUsual, NO_USUAL } from './job-status';

export interface GpuRunKey { recipe: string; gpu: string; width?: number; height?: number; seconds?: number; build?: string }
export interface GpuRunRecord extends GpuRunKey { wallS: number; waitS: number; at: string; source: 'app' | 'smoke' }
export interface GpuUsual { seconds: number; n: number; from: 'yours' | 'typical'; gpu: string }

const KEY = 'st-gpu-runs';
/** Kept runs in this browser (newest last). ponytail: a fixed cap; per-recipe caps if one recipe floods it. */
export const RUNS_KEPT = 100;
/** Runs this far apart in size/length (log scale) count as "the nearest" together. */
const NEAR = 0.1;

/** Which GPU runs a job on `comfyUrl` now: the rented pod's type, else your own GPU. cloud-gpu.ts registers the reader
 *  (the setGpuShareWords pattern — this file never imports the cloud store). */
let gpuTypeReader: (comfyUrl: string | undefined) => string = () => OWN_GPU;
export function setGpuTypeReader(f: (comfyUrl: string | undefined) => string): void { gpuTypeReader = f; }
export const gpuTypeFor = (comfyUrl: string | undefined) => gpuTypeReader(comfyUrl);
/** Is the GPU at `comfyUrl` a rented pod still SETTING UP (gpu-fixes-3 item 2)? Then nothing asks it its queue — the
 *  words are "Jobs can start once it's ready." Registered by cloud-gpu.ts (same pattern as the type reader). */
let podSetupReader: (comfyUrl: string) => boolean = () => false;
export function setPodSetupReader(f: (comfyUrl: string) => boolean): void { podSetupReader = f; }
export const podSettingUp = (comfyUrl: string) => podSetupReader(comfyUrl);
export const SETTING_UP_WORDS = 'Your GPU is still setting up. Jobs can start once it’s ready.';

export function ownRuns(): GpuRunRecord[] {
  try { return typeof localStorage === 'undefined' ? [] : JSON.parse(localStorage.getItem(KEY) ?? '[]'); }
  catch (e) { console.warn('[gpu-runs] the run-time memory could not be read — no usual times from your runs', e); return []; }
}
/** Record one finished run (a failure or a cancel is never a run time). */
export function recordGpuRun(r: Omit<GpuRunRecord, 'at' | 'source'> & { at?: string; source?: GpuRunRecord['source'] }): void {
  if (!(r.wallS > 0) || !r.recipe || !r.gpu) return;
  try {
    const all = [...ownRuns(), { ...r, at: r.at ?? new Date().toISOString(), source: r.source ?? 'app' }].slice(-RUNS_KEPT);
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(all));
  } catch (e) { console.warn('[gpu-runs] could not keep this run time', e); }
}

/** Bigger than NEAR, so another model build is never 'near'. */
const DEV_GAP = 10;
const lnGap = (a?: number, b?: number) => (a && b ? Math.abs(Math.log(a / b)) : a || b ? 1 : 0);
/** How far a run is from the asked size/length (0 = the same). */
export function runDistance(k: GpuRunKey, r: GpuRunKey): number {
  const px = (x: GpuRunKey) => (x.width && x.height ? x.width * x.height : undefined);
  // No build named = LTX's default (Distilled): a Dev run (~12 min) must never be averaged into Two-Stage's usual
  // ~7½ min (review 2026-11-15: the 730 s Dev smoke made it say ~10 min). 'dev' only matches 'dev'.
  const b = (x: GpuRunKey) => (x.build === 'dev' ? 'dev' : 'default');
  return lnGap(px(k), px(r)) + lnGap(k.seconds, r.seconds) + (b(k) !== b(r) ? DEV_GAP : 0);
}
/** The nearest runs of this recipe on this GPU (all within NEAR of the closest), newest 10. */
function nearest(k: GpuRunKey, rows: readonly GpuRunRecord[], anyGpu = false): GpuRunRecord[] {
  const same = rows.filter((r) => r.recipe === k.recipe && (anyGpu || r.gpu === k.gpu) && r.wallS > 0);
  if (!same.length) return [];
  const d = same.map((r) => runDistance(k, r));
  const best = Math.min(...d);
  return same.filter((_, i) => d[i] <= best + NEAR).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
}
const runS = (r: GpuRunRecord) => Math.max(1, r.wallS - (r.waitS || 0));

/** THE usual time. Own runs (≥2 nearest) → 'yours'; else the benchmark → 'typical'; else null. `anyGpu`: a boot on a GPU
 *  with no rentals yet falls back to every GPU's boot (setup is mostly downloads, not the card). */
export function usualGpuTime(k: GpuRunKey, own: readonly GpuRunRecord[] = ownRuns(), bench: readonly GpuRunRecord[] = GPU_BENCHMARKS, anyGpu = false): GpuUsual | null {
  const mine = nearest(k, own);
  if (mine.length >= 2) return { seconds: median(mine.map(runS)), n: mine.length, from: 'yours', gpu: k.gpu };
  let b = nearest(k, bench);
  if (!b.length && anyGpu) b = nearest(k, [...own, ...bench], true);
  return b.length ? { seconds: median(b.map(runS)), n: b.length, from: 'typical', gpu: b[0].gpu } : null;
}


/** Fallback setup minutes, ONLY when no rental was ever measured (live 2026-11-11/12: ~30–40 min). */
export const SETUP_MINUTES_UNMEASURED = 40;
/** B1 (GPU smoke 2026-11-15: ready in 16 min, the app said "about 40"): the usual rent → ready time of THIS GPU type =
 *  the median of the real ones (recipe 'boot': own rentals ≥2, else the benchmark; a GPU never rented → every GPU's). */
/** `recipe` 'boot-train' = a training-only pod (PROFILE=train, gpu split 2026-11-20), timed apart from a shots pod. */
export const usualSetup = (gpu: string, recipe: 'boot' | 'boot-train' = 'boot'): GpuUsual | null => usualGpuTime({ recipe, gpu }, undefined, undefined, true);
/** "usually ~16 min on your A100" / "typical on an A100: ~16 min" — the setup words every rent / clock / AD text says. */
export const setupWords = (gpu: string, recipe?: 'boot' | 'boot-train') => { const u = usualSetup(gpu, recipe); return u ? usualWords(u) : `about ${SETUP_MINUTES_UNMEASURED} min (not measured yet)`; };
/** The rent card's words: "about 16 min to set up (typical on an A100)" / "(your usual on this GPU)" / "(not measured yet)". */
export function setupCardWords(gpu: string, recipe?: 'boot' | 'boot-train'): string {
  const u = usualSetup(gpu, recipe);
  if (!u) return `about ${SETUP_MINUTES_UNMEASURED} min to set up (not measured yet)`;
  const g = gpuShort(u.gpu);
  return `about ${Math.max(1, Math.round(u.seconds / 60))} min to set up (${u.from === 'yours' ? 'your usual on this GPU' : `typical on ${/^[AEFHLMNRSX]\d/.test(g) ? 'an' : 'a'} ${g}`})`;
}
