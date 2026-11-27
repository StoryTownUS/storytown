'use client';
/* ═══════════════════════════════════════════════════════════════
   OVERRUN CHECK (owner 2026-11-15, item 17). A GPU job running longer than OVERRUN_FACTOR × its usual time (gpu-runs:
   own runs ≥2, else the benchmark) is not just "may be stuck": the app CHECKS the pod and says what it found.
   The check, all READ-ONLY GETs (serial ComfyUI law — it never submits and never posts):
     /queue          is our job still running (or waiting)?
     the websocket   is the step count still moving, and when was the last step? (comfy-watch's live events on the job)
     /history/<id>   did it error? (comfyFailureReason — node + exception)
     /system_stats   is the GPU's memory in use?
     /gate/status    is the pod alive? (a rented pod only)
   Verdict = ONE of four, in these words (lock: gpu-runtime-lock):
     "still working — step 41 of 60, moving" · "no progress for 4 min — it looks stuck" · "it failed: <reason>" ·
     "the GPU isn't answering".
   It goes on the job (`overrun`) → the GPU menu's Now row + the jobs line the AD reads, and to the Bell (amber while it
   works; red when stuck / failed / not answering) with the job id (the Bell row's Cancel — asks first). NEVER cancels.
   Re-checked every RECHECK_MIN while it overruns. comfy-watch's tick calls `checkOverruns`.
   ═══════════════════════════════════════════════════════════════ */
import { useJobStatus, reportJob } from '@/stores/job-status-store';
import { comfyAuthHeaders } from '@/lib/studio-bridge/comfy-auth';
import { bell } from '@/stores/error-log-store';
import type { Job, OverrunVerdict } from './job-status';
import { halfMinutes, type GpuUsual } from './gpu-runs';

/** Overrun = running longer than this × usual (7½ min usual → ~13½ min). */
export const OVERRUN_FACTOR = 1.8;
/** While it overruns, the check runs again this often. */
export const RECHECK_MIN = 3;
/** With live steps: no step / event for this long = "no progress … it looks stuck". */
export const NO_PROGRESS_MIN = 3;
/** Without live steps: GPU memory in use above this (GB) counts as working. */
export const VRAM_BUSY_GB = 2;

export interface OverrunFacts {
  /** /queue: our prompt running · waiting · not on the pod any more · null = /queue did not answer. */
  queue: 'running' | 'waiting' | 'gone' | null;
  /** /history: the pod's own failure reason, if it errored. */
  failed?: string;
  /** The websocket's steps on this job (live only). */
  live: boolean;
  step?: number; of?: number; node?: string;
  /** Minutes since the last live event / step change. */
  quietMin?: number;
  /** /system_stats: GB of GPU memory in use (undefined = not read). */
  vramGb?: number;
  /** /gate/status: true alive · false not answering · undefined = no gate (your own GPU). */
  gate?: boolean;
}

/** Pure: the facts → ONE verdict + its plain words. */
export function overrunVerdict(f: OverrunFacts): { verdict: OverrunVerdict; words: string } {
  if (f.failed) return { verdict: 'failed', words: `it failed: ${f.failed}` };
  if (f.queue === null || f.gate === false) return { verdict: 'no-answer', words: 'the GPU isn\'t answering' };
  if (f.queue === 'waiting') return { verdict: 'working', words: 'still working — it is waiting in line on the GPU, not running yet' };
  if (f.queue === 'gone') return { verdict: 'working', words: 'still working — the GPU finished it; the app is saving and checking it' };
  if (f.live) {
    const m = Math.floor(f.quietMin ?? 0);
    if (m >= NO_PROGRESS_MIN) return { verdict: 'stuck', words: `no progress for ${m} min — it looks stuck` };
    const at = f.step != null && f.of ? `step ${f.step} of ${f.of}` : f.node ? `on ${f.node}` : 'the GPU is busy with it';
    return { verdict: 'working', words: `still working — ${at}, moving` };
  }
  // No live steps (polling): the GPU's memory says whether it is doing anything.
  if (f.vramGb !== undefined && f.vramGb < VRAM_BUSY_GB) return { verdict: 'stuck', words: `no progress for ${Math.floor(f.quietMin ?? 0)} min — it looks stuck (the GPU's memory is idle)` };
  return { verdict: 'working', words: `still working — it is running on the GPU${f.vramGb !== undefined ? ` (${Math.round(f.vramGb)} GB of GPU memory in use)` : ''}, moving` };
}

/** Pure: does this job overrun now, and is a (re)check due? */
export function overrunDue(j: Job, now: number): boolean {
  if (j.phase !== 'making' || !j.comfyUrl || !j.usual) return false;
  const ran = now - (j.ranAt ?? j.phaseAt);
  if (ran <= OVERRUN_FACTOR * j.usual.seconds * 1000) return false;
  return !j.overrun || now - j.overrun.at >= RECHECK_MIN * 60_000;
}

/** SETUP OVERRUN (gpu-fixes-3 item 4): the same idea for a rented pod still setting up (video not ready yet) — past this
 *  × its usual rent → video-ready time, the GPU menu and ONE amber Bell line say so. */
export const SETUP_OVERRUN_FACTOR = 2;
/** "Setup is taking longer than usual (32 min, typical ~16 min) — still installing: installing the trainer" · null = not over. */
export function setupOverrunLine(ranS: number, usual: GpuUsual | null, still: string): string | null {
  if (!usual || ranS <= SETUP_OVERRUN_FACTOR * usual.seconds) return null;
  return `Setup is taking longer than usual (${Math.floor(ranS / 60)} min, ${usual.from === 'yours' ? 'usually' : 'typical'} ${halfMinutes(usual.seconds)}) — still installing: ${still}`;
}

/** "Taking longer than usual (12:40, usually ~7½ min) — checked: still working — step 41 of 60, moving" */
export function overrunLine(j: Job, now = Date.now()): string {
  const ran = (now - (j.ranAt ?? j.phaseAt)) / 1000;
  const t = `${Math.floor(ran / 60)}:${String(Math.floor(ran % 60)).padStart(2, '0')}`;
  const usual = j.usual ? `${j.usual.from === 'yours' ? 'usually' : 'typical'} ${halfMinutes(j.usual.seconds)}` : '';
  return `Taking longer than usual (${t}${usual ? `, ${usual}` : ''})${j.overrun ? ` — checked: ${j.overrun.words}` : ' — checking the GPU…'}`;
}

async function getJson<T>(url: string, token: string | undefined): Promise<T | null> {
  try {
    const r = await fetch(url, { headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(8000) });
    return r.ok ? (await r.json()) as T : null;
  } catch { return null; }
}

/** Ask the pod (read-only) → the facts for one job. */
export async function readOverrunFacts(j: Job, token: string | undefined, now = Date.now(), gateUrl?: string): Promise<OverrunFacts> {
  const url = j.comfyUrl!;
  const [{ readQueue }, { comfyFailureReason }] = await Promise.all([import('./comfy-watch'), import('@/lib/ai/comfyui-run')]);
  const qb = await getJson<Parameters<typeof readQueue>[0]>(`${url}/queue`, token);
  const q = qb ? readQueue(qb) : null;
  const queue: OverrunFacts['queue'] = !q ? null : !j.promptId ? (q.running.length ? 'running' : 'waiting')
    : q.running.includes(j.promptId) ? 'running' : q.pending.includes(j.promptId) ? 'waiting' : 'gone';
  let failed: string | undefined;
  if (j.promptId && queue !== 'running') {
    const h = await getJson<Record<string, Parameters<typeof comfyFailureReason>[0]>>(`${url}/history/${encodeURIComponent(j.promptId)}`, token);
    failed = (h && h[j.promptId] ? comfyFailureReason(h[j.promptId]) : null) ?? undefined;
  }
  const st = await getJson<{ devices?: { vram_total?: number; vram_free?: number }[] }>(`${url}/system_stats`, token);
  const d = st?.devices?.[0];
  const vramGb = d && typeof d.vram_total === 'number' && typeof d.vram_free === 'number' ? (d.vram_total - d.vram_free) / 1e9 : undefined;
  const g = gateUrl ? await getJson<{ phase?: string }>(`${gateUrl}/gate/status`, token) : undefined;
  return { queue, ...(failed ? { failed } : {}), live: j.watch === 'live', step: j.step, of: j.of, node: j.node,
    quietMin: (now - (j.lastEventAt ?? j.ranAt ?? j.phaseAt)) / 60_000, ...(vramGb !== undefined ? { vramGb } : {}),
    ...(gateUrl ? { gate: !!g } : {}) };
}

const inFlight = new Set<string>();
/** comfy-watch's tick: every job on this GPU that overruns and is due → check → job + Bell. Never cancels. */
export async function checkOverruns(url: string, token: string | undefined, gateUrl?: string, now = Date.now()): Promise<void> {
  for (const j of Object.values(useJobStatus.getState().jobs)) {
    if (j.comfyUrl !== url || inFlight.has(j.id) || !overrunDue(j, now)) continue;
    inFlight.add(j.id);
    try {
      const v = overrunVerdict(await readOverrunFacts(j, token, now, gateUrl));
      const before = useJobStatus.getState().jobs[j.id]?.overrun?.verdict;
      reportJob(j.id, { overrun: { ...v, at: Date.now() } });
      const fresh = useJobStatus.getState().jobs[j.id];
      if (fresh && before !== v.verdict) { // ONE Bell line per verdict change (a re-check that finds the same says nothing new)
        bell(`${j.what}: ${overrunLine(fresh, now)}`, v.verdict === 'working' ? 'warning' : 'error',
          v.verdict === 'working' ? 'It is still running on your GPU. The app checks again every few minutes; it never cancels by itself.'
            : 'You can cancel this job (the app asks first) and try again — or wait; the app checks again every few minutes.', 'Your GPU', j.id);
      }
    } finally { inFlight.delete(j.id); }
  }
}
