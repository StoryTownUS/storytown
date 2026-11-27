/**
 * The Training page, LIVE (owner 2026-11-20: "as the model trains… can we see this as it's happening?"): what the trainer
 * is doing now (the pod's own step rows + `now` words, gpu-pod/gate/train_api.py `_live`), the stuck rule, and the
 * previews as a filmstrip per test prompt. Pure — the page and its test read the same functions.
 * Same look and words as the GPU setup list (lib/cloud-gpu `setupStepLines` / `lastActivityLine` / `setupStuckLine`).
 */
import type { TrainChoices } from './training-choices';
import type { TrainStatus } from './training-gate';

export interface TrainStep { id: string; label: string; state: 'pending' | 'running' | 'done' | 'failed'; started: number | null; ended: number | null }
/** No new output from the trainer for this long → "No progress for N min — it may be stuck" (same as GPU setup). */
export const TRAIN_QUIET_MIN = 10;
const ACTIVE = ['queued', 'downloading', 'configuring', 'preprocessing', 'training'];
/** The row's own default words — not repeated after its label ("● Load LTX", not "● Load LTX · Loading LTX"). */
const OWN_WORDS: Record<string, string> = { load: 'Loading LTX', train: 'Training' };

/** The pod's clock now: its newest write + how quiet it was when read + the time since this page read it. */
const podNow = (s: TrainStatus, nowMs: number) =>
  s.last_output != null && s.quiet_s != null && s.seen_at != null ? s.last_output + s.quiet_s + (nowMs - s.seen_at) / 1000 : null;
const mins = (from: number | null, to: number | null) => `${Math.max(0, Math.round(((to ?? from ?? 0) - (from ?? to ?? 0)) / 60))} min`;

/** One plain line per step: "✓ Download clips · 3 min" · "● Training — step 412 of 2000 · Making previews 2 of 3 (step 250) ·
 *  14 min so far" · "○ Save the last version" · "✗ Prepare clips · failed after 2 min" (stopped: "■ … · stopped after"). */
export function trainStepLines(s: TrainStatus, nowMs = Date.now()): string[] {
  const now = podNow(s, nowMs);
  return (s.steps ?? []).map((st) => {
    if (st.state === 'done') return `✓ ${st.label} · ${mins(st.started, st.ended)}`;
    if (st.state === 'pending') return `○ ${st.label}`;
    if (st.state === 'failed') {
      const stopped = s.phase === 'stopped';
      return `${stopped ? '■' : '✗'} ${st.label} · ${stopped ? 'stopped' : 'failed'}${st.started ? ` after ${mins(st.started, st.ended ?? now)}` : ''}`;
    }
    const head = st.id === 'train' && s.total ? `${st.label} — step ${s.step} of ${s.total}` : st.label;
    const what = s.now && s.now !== OWN_WORDS[st.id] ? ` · ${s.now}` : '';
    return `● ${head}${what} · ${mins(st.started, now)} so far`;
  });
}

const quietMs = (s: TrainStatus, nowMs: number) => (s.quiet_s == null || s.seen_at == null ? null : s.quiet_s * 1000 + (nowMs - s.seen_at));

/** "Last activity: 20 s ago" (the trainer's newest log/progress write), or null on an old pod. */
export function lastActivityLine(s: TrainStatus, nowMs = Date.now()): string | null {
  const q = quietMs(s, nowMs);
  if (q === null) return null;
  const sec = Math.max(0, Math.round(q / 1000));
  return `Last activity: ${sec < 90 ? `${sec} s` : `${Math.round(sec / 60)} min`} ago`;
}

/** THE stuck rule: still running and no new output for TRAIN_QUIET_MIN → the loud amber line; else null. */
export function trainStuckLine(s: TrainStatus, nowMs = Date.now()): string | null {
  const q = quietMs(s, nowMs);
  if (q === null || !ACTIVE.includes(s.phase)) return null;
  const min = Math.floor(q / 60_000);
  return min >= TRAIN_QUIET_MIN ? `No progress for ${min} min — it may be stuck` : null;
}

export interface PreviewCell { step: number; url: string }
export interface PreviewRow {
  /** Lightricks' sample number (step_<N>_<index>.mp4 = their validation sample index + 1) — the trainer's own id for the prompt */
  index: number;
  prompt: string | null;
  /** the held-out clip this preview tests (music: its sound drives it; performance: its reference; else its caption) —
   *  by the job's stored `tests[index - 1]`, never guessed from names. null = an old run without test clips. */
  clipId: string | null;
  clipPath: string | null;
  cells: PreviewCell[]; // step order, oldest left
  /** that round is being made right now and this row's file is not there yet → a "making…" cell */
  making: number | null;
}

/** The previews grouped into one row per test prompt, each row in step order (0 → 250 → 500 …). A row exists for every
 *  preview the run asked for (even before its first file) and for every index the pod shows. Videos only (.mp4). */
/** `tests` = the job's held-out clips in preview order (training-store `TrainJob.tests`): row N's original = `tests[N-1]`. */
export function previewRows(s: Pick<TrainStatus, 'previews' | 'previews_at'>, choices?: TrainChoices, tests: { id: string; path: string }[] = []): PreviewRow[] {
  const asked = (choices?.previews ?? []) as (string | { prompt: string; reference_video?: string; audio?: string })[];
  const byIndex = new Map<number, PreviewCell[]>();
  asked.forEach((_, i) => byIndex.set(i + 1, []));
  for (const p of s.previews) {
    if (!/\.mp4(\b|$)/.test(p.url)) continue;
    if (!byIndex.has(p.index)) byIndex.set(p.index, []);
    byIndex.get(p.index)!.push({ step: p.step, url: p.url });
  }
  return [...byIndex.entries()].sort(([a], [b]) => a - b).map(([index, cells]) => {
    const a = asked[index - 1];
    const sorted = [...cells].sort((x, y) => x.step - y.step);
    const at = s.previews_at ?? null;
    return { index, prompt: typeof a === 'string' ? a : a?.prompt ?? null,
      clipId: tests[index - 1]?.id ?? null, clipPath: tests[index - 1]?.path ?? null,
      cells: sorted, making: at !== null && !sorted.some((c) => c.step === at) ? at : null };
  });
}
