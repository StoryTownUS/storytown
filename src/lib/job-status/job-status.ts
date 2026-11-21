/* ═══════════════════════════════════════════════════════════════
   HONEST JOB PROGRESS — the pure half (owner decision 2026-11-13).

   One job list, by id (src/stores/job-status-store.ts). Every runner REPORTS into it; the cards,
   the top bar (JobsIndicator) and the AD only READ it, through the words built HERE — so every
   surface says the same thing.

   Rules (LOCKS.md "Honest job progress", guard src/__tests__/job-progress-lock.test.ts):
   - A % shows ONLY when the engine reported real steps (`step`/`of`). Never an invented ramp.
   - Phases in order: In line → Making → Saving and checking → done (gone) | Didn't work (red).
   - An estimate is the MEDIAN of the user's OWN successful past runs in the Usage ledger for the
     same engine (+ size when known); fewer than 2 runs = no estimate, time only. Always labelled.
   - Past the estimate it says "taking longer than usual". Time always moves.
   - A failure says the plain reason AND whether anything was billed.
   ═══════════════════════════════════════════════════════════════ */

import type { RouteName } from '@/lib/routes';
import type { GpuRunKey, GpuUsual } from './gpu-runs';


export type JobPhase = 'waiting' | 'making' | 'saving' | 'failed';
/** 'no' = nothing was spent · 'yes' = the maker made it (billed) · 'unknown' = sent; the ledger knows. */
export type JobBilled = 'no' | 'yes' | 'unknown';

/** What is being made, by id (identity by id — never a list position) and the page it lives on. */
export interface JobTarget {
    kind: 'shot' | 'clip' | 'storyboard-shot' | 'bible-entry' | 'card' | 'picture';
    id: string;
    page?: RouteName;
}

/** Which past runs in the Usage ledger count as "the same job" for the estimate. */
export interface EstimateMatch {
    channel: 'text' | 'image' | 'video' | 'audio';
    /** The ledger's `model` (normalised: the GPU's per-run "· 123 s measured" tail is ignored). */
    model?: string;
    task?: string;
    provider?: string;
    /** "1280x720·5s" — when given, only runs of this size count (size/length change time a lot). */
    size?: string;
}

export interface Job {
    id: string;
    kind: string;
    /** The engine in plain words ("Kling 4.0 Flash · fal.ai", "LTX 2.5 on your GPU"). */
    engine: string;
    /** What it is for, in plain words ("Shot E", "Storyboard 1A", "Mara's picture"). */
    what: string;
    target: JobTarget;
    phase: JobPhase;
    /** Place in line, 1 = next. Only when the engine (or our own GPU line) really says so. */
    place?: number;
    /** What is ahead in line, plain words ("your GPU is making Shot E"). */
    ahead?: string;
    /** REAL steps from the engine (ComfyUI's websocket). */
    step?: number;
    of?: number;
    stage?: number;
    stages?: number;
    startedAt: number;
    /** When the current phase began. */
    phaseAt: number;
    /** Median seconds of the user's own past runs (≥2), else absent. */
    estimateS?: number;
    estimateN?: number;
    /** true = the estimate ignored size (no same-size runs yet) — said in the words. */
    estimateAnySize?: boolean;
    /** The engine's own phase words (DFR "loading the model"), or what Saving is checking. */
    note?: string;
    /** R1d (GPU smoke 2026-11-15): what this run makes, said at start — "2560×1088 · 5.0 s" — from the SAME send the
     *  take's read-back checks (the shot's video cell `send`). Absent = not known before the file. */
    makes?: string;
    error?: string;
    billed?: JobBilled;
    /** ComfyUI watcher (your GPU): the box and, once submitted, the prompt id. */
    comfyUrl?: string;
    promptId?: string;
    /* GPU ACTIVITY (owner GO 2026-11-15) — all from the pod's own events, by prompt id (comfy-watch.ts). */
    /** 'live' = ComfyUI's websocket feeds this job · 'polling' = it can't connect; /queue every few seconds. */
    watch?: 'live' | 'polling';
    /** The node running now, by its graph title (never a raw class id) + its class (loader → "Loading the model"). */
    node?: string;
    nodeId?: string;
    nodeClass?: string;
    nodesDone?: number;
    nodesTotal?: number;
    /** Last websocket event or progress change (the stuck check). */
    lastEventAt?: number;
    /** No GPU run landed on this box this session yet (model loading takes longer). */
    firstRun?: boolean;
    /** What went in, read from the graph the pod holds (/queue): the words + the input file on the pod. */
    sent?: GpuSent;
    /** The director cancelled it (gpu-cancel.ts): "Cancelled by you", after `ranS` seconds. */
    cancelled?: { ranS: number };
    /* RUN-TIME MEMORY (owner 2026-11-15, items 16–17; gpu-runs.ts). */
    /** What this GPU run is (recipe = manifest id, GPU type, output size/length): its finish is recorded as a run time. */
    gpuRun?: GpuRunKey;
    /** When it first began making (after any wait in line) — the run's own clock and its wait time. */
    ranAt?: number;
    /** The usual time for THIS run (own ≥2 runs, else the benchmark); null = none yet ("first run of this"). */
    usual?: GpuUsual | null;
    /** The overrun check's last verdict (gpu-overrun.ts), said on the Now row, the Bell and to the AD. */
    overrun?: { verdict: OverrunVerdict; words: string; at: number };
}
export type OverrunVerdict = 'working' | 'stuck' | 'failed' | 'no-answer';

/** An input file on the pod (ComfyUI /view?type=input). The URL is built at show time with the rental's token — never stored. */
export interface GpuSent { words?: string; file?: { filename: string; subfolder?: string; type: string; media: 'picture' | 'clip' } }

export interface PhaseLine {
    title: string;
    sub: string;
    /** pct = REAL percent (steps) · estimate = elapsed ÷ usual (dimmed, no number shown) · sweep = no measure. */
    bar: { kind: 'real' | 'estimate' | 'sweep' | 'full' | 'none'; pct?: number };
}

/** "1:12", "12:05", "1:02:10" */
export function clock(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** "about 40 s", "about 2 min", "about 1 h 10 min" */
export function about(seconds: number): string {
    const s = Math.round(seconds);
    if (s < 60) return `about ${Math.max(5, Math.round(s / 5) * 5)} s`;
    const m = Math.round(s / 60);
    if (m < 60) return `about ${m} min`;
    return `about ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st… */
export function ordinal(n: number): string {
    const t = n % 100;
    if (t >= 11 && t <= 13) return `${n}th`;
    return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

export function billedWords(b: JobBilled | undefined): string {
    if (b === 'no') return 'nothing was billed';
    if (b === 'yes') return 'it was billed — see Settings → Usage';
    return 'it may have been billed — Settings → Usage shows every charge';
}

/** THE words for one job at `now` — the card, the top bar and the AD all show these. */
export function phaseLine(j: Job, now = Date.now()): PhaseLine {
    const ran = (now - j.startedAt) / 1000;
    if (j.phase === 'failed' && j.cancelled) {
        return { title: 'Cancelled by you', sub: `after ${clock(j.cancelled.ranS)} — the GPU time it used is in Settings → Usage`, bar: { kind: 'none' } };
    }
    if (j.phase === 'failed') {
        return { title: 'Didn’t work', sub: `${j.error ?? 'the engine gave no reason'} — ${billedWords(j.billed)}`, bar: { kind: 'none' } };
    }
    if (j.phase === 'waiting' && j.comfyUrl) { // your GPU runs ONE job at a time: a waiting take never says "making"
        return {
            title: j.place && j.place > 1 ? `Waiting · ${ordinal(j.place)} in line on your GPU` : 'Waiting for your GPU',
            sub: j.ahead ?? 'your GPU runs one job at a time',
            bar: { kind: 'sweep' },
        };
    }
    if (j.phase === 'waiting') {
        return {
            title: j.place && j.place > 1 ? `In line · ${ordinal(j.place)}` : 'In line',
            sub: j.ahead ?? (j.place && j.place > 1 ? `waiting for ${j.engine}` : `sending to ${j.engine}`),
            bar: { kind: 'sweep' },
        };
    }
    if (j.phase === 'saving') {
        return { title: 'Saving and checking', sub: j.note ?? `${j.engine} finished`, bar: { kind: 'full' } };
    }
    // making
    if (j.comfyUrl) { // your GPU: the pod's own events (GPU activity, owner GO 2026-11-15)
        // RUN-TIME MEMORY (item 17): past 1.8× the usual time the pod is CHECKED — its verdict is the line.
        const runS = (now - (j.ranAt ?? j.phaseAt)) / 1000;
        if (j.usual && runS > OVERRUN_FACTOR * j.usual.seconds) {
            return { title: `Longer than usual · ${clock(runS)}`, sub: j.overrun ? `checked: ${j.overrun.words} (${usualWords(j.usual)})` : `checking your GPU… (${usualWords(j.usual)})`,
                bar: { kind: 'none' } };
        }
        const st = gpuStuck(j, now);
        const prog = gpuProgressWords(j);
        const real = j.step != null && j.of && j.of > 0 ? Math.max(0, Math.min(100, Math.round((j.step / j.of) * 100))) : null;
        if (st?.kind === 'stuck') return { title: `Seems stuck · ${clock(ran)}`, sub: st.words.replace(/^Seems stuck — /, ''), bar: { kind: 'none' } };
        if (st?.kind === 'loading') return { title: `Making · ${clock(ran)}`, sub: st.words, bar: { kind: 'sweep' } };
        if (j.watch === 'live' && (prog || real !== null)) {
            return { title: real !== null ? `Making · ${real}%` : `Making · ${clock(ran)}`, sub: `${prog} · ${j.usual !== undefined ? elapsedOfUsual(runS, j.usual) : `${clock(ran)} so far`}`,
                bar: real !== null ? { kind: 'real', pct: real } : { kind: 'sweep' } };
        }
        if (j.watch === 'polling') return { title: `Making · ${clock(ran)}`, sub: `${POLLING_WORDS}${j.usual !== undefined ? ` · ${elapsedOfUsual(runS, j.usual)}` : ''}${j.note ? ` · ${j.note}` : ''}`, bar: { kind: 'sweep' } };
        if (j.usual !== undefined) return { title: `Making · ${clock(ran)}`, sub: `${elapsedOfUsual(runS, j.usual)}${j.note ? ` · ${j.note}` : ''}`, bar: { kind: 'sweep' } };
    }
    if (j.step != null && j.of && j.of > 0) {
        const pct = Math.max(0, Math.min(100, Math.round((j.step / j.of) * 100)));
        const stage = j.stage ? `Stage ${j.stage}${j.stages ? ` of ${j.stages}` : ''} · ` : '';
        return { title: `Making · ${pct}%`, sub: `${stage}step ${j.step} of ${j.of} · ${clock(ran)} so far`, bar: { kind: 'real', pct } };
    }
    const t = `Making · ${clock(ran)}`;
    const note = j.note ? ` · ${j.note}` : '';
    if (j.estimateS && j.estimateN) {
        const usual = about(j.estimateS);
        if (ran > j.estimateS) return { title: t, sub: `taking longer than usual (usually ${usual})${note}`, bar: { kind: 'sweep' } };
        const runs = `your last ${j.estimateN} run${j.estimateN === 1 ? '' : 's'}${j.estimateAnySize ? ', any size' : ''}`;
        return { title: t, sub: `usually ${usual} on ${j.engine} (${runs})${note}`, bar: { kind: 'estimate', pct: Math.round((ran / j.estimateS) * 100) } };
    }
    return { title: t, sub: `on ${j.engine}${note}`, bar: { kind: 'sweep' } };
}

/* ─── GPU ACTIVITY (owner GO 2026-11-15: "if the user has no way to know what's happened they might think this is
   stuck… the only way we can know is if we tell the user"). Real events only; never a made-up %. ─── */

/** Said when the pod's websocket can't connect (the watcher falls back to /queue). */
export const POLLING_WORDS = 'progress not available — checking every few seconds';
/** Default "seems stuck" after this many minutes with no event and no progress change (Settings → Cloud GPU). */
export const DEFAULT_STUCK_MIN = 5;
/** Loading a model is known slow (first run on a GPU reads tens of GB): it gets this long before "stuck". */
export const LOADING_STUCK_MIN = 15;
export const LOADING_FIRST_RUN = 'Loading the model (first run on this GPU, ~2–4 min)';
/** A ComfyUI class that loads weights (checkpoint / UNet / CLIP / VAE / LoRA / upscaler) — not a picture/clip/sound file. */
export const isLoaderNode = (cls: string | undefined) => !!cls && /Load/i.test(cls) && !/Image|Video|Audio|Mask/i.test(cls);

let stuckMinSetting = DEFAULT_STUCK_MIN;
/** The director's "seems stuck after N min" (Settings → Cloud GPU). Bad values keep the default. */
export function setStuckMinutes(n: number | undefined): void { stuckMinSetting = n && n >= 1 && n <= 120 ? n : DEFAULT_STUCK_MIN; }
export const stuckMinutes = () => stuckMinSetting;

/** "Step 12 of 30 · Sampler (stage 2) · 3 of 9 nodes done" — '' when the pod said nothing yet. */
export function gpuProgressWords(j: Job): string {
    const parts: string[] = [];
    if (j.step != null && j.of && j.of > 0) parts.push(`Step ${j.step} of ${j.of}`);
    if (j.node) parts.push(`${j.node}${j.stage && j.stage > 1 ? ` (stage ${j.stage})` : ''}`);
    if (j.nodesTotal) parts.push(`${j.nodesDone ?? 0} of ${j.nodesTotal} nodes done`);
    return parts.join(' · ');
}

/** The stuck check: only with LIVE events (polling can't see progress — the "longer than usual" rule covers it).
 *  A loader node gets LOADING_STUCK_MIN and says what it is doing instead. */
export function gpuStuck(j: Job, now: number, stuckMin = stuckMinSetting): { kind: 'loading' | 'stuck'; minutes: number; words: string } | null {
    if (j.phase !== 'making' || !j.comfyUrl || j.watch !== 'live') return null;
    const quietMin = (now - (j.lastEventAt ?? j.phaseAt)) / 60_000;
    const where = j.node ? ` on ${j.node}` : '';
    if (isLoaderNode(j.nodeClass)) {
        if (quietMin < Math.max(stuckMin, LOADING_STUCK_MIN)) return { kind: 'loading', minutes: Math.floor(quietMin), words: j.firstRun ? LOADING_FIRST_RUN : 'Loading the model' };
    } else if (quietMin < stuckMin) return null;
    // RUN-TIME MEMORY (item 16): a run with a usual time is judged against IT — the overrun check (gpu-overrun.ts, at
    // 1.8× usual) asks the pod and says what it found; no fixed-minutes "stuck" line before or beside it.
    if (j.usual) return null;
    const m = Math.floor(quietMin);
    return { kind: 'stuck', minutes: m, words: `Seems stuck — no progress for ${m} min${where}` };
}

/** One line per job, for the top bar list and the AD: "Shot E · LTX 2.5 on your GPU · Making · 47% — Stage 1 …". */
export function jobLine(j: Job, now = Date.now()): string {
    const p = phaseLine(j, now);
    return `${j.what} · ${j.engine} · ${p.title} — ${p.sub}`;
}

export function isActive(j: Job): boolean { return j.phase !== 'failed'; }

/** A red row stays listed this long after it failed (the card keeps its own red state). */
export const FAILED_SHOWN_MS = 10 * 60_000;
/** The rows the top bar list and the AD show: everything running + failures from the last 10 min, oldest first. */
export function shownJobs(jobs: Job[], now = Date.now()): Job[] {
    return jobs.filter((j) => isActive(j) || now - j.phaseAt < FAILED_SHOWN_MS).sort((a, b) => a.startedAt - b.startedAt);
}

/** "2 making · 1 waiting" — '' when nothing runs (the top bar item hides). */
export function jobsSummary(jobs: Job[]): string {
    const making = jobs.filter((j) => j.phase === 'making' || j.phase === 'saving').length;
    const waiting = jobs.filter((j) => j.phase === 'waiting').length;
    return [making ? `${making} making` : '', waiting ? `${waiting} waiting` : ''].filter(Boolean).join(' · ');
}

/** The AD's lines (read by the state report every turn). [] when nothing runs or failed. */
export function jobLinesForAD(all: Job[], now = Date.now()): string[] {
    const jobs = shownJobs(all, now);
    if (!jobs.length) return [];
    return ['Jobs being made right now (the same list as the top bar; % only when the engine reports real steps, "usually" = the director\'s own past runs):',
        ...jobs.map((j) => `  ${jobLine(j, now)} (${j.target.kind} ${j.target.id})`)];
}

/* ─── Estimates from the Usage ledger ─── */

/** "1280x720·5s" — the size key the ledger row (recordUsageFromResponse extra.size) and the estimate share. */
export function sizeKey(o: { width?: number; height?: number; resolution?: string; seconds?: number }): string | undefined {
    const px = o.width && o.height ? `${o.width}x${o.height}` : o.resolution;
    return px && o.seconds ? `${px}·${Math.round(o.seconds)}s` : undefined;
}

export interface LedgerRun { channel: string; task: string; provider: string; model?: string; latencyMs: number; success: boolean; timestamp: number; size?: string;
    /** FIX N1 (KC9-7): a video's REAL wait (make start → take saved) when `waitKind` is 'finished' (usageStore). */
    waitMs?: number; waitKind?: 'finished' }

/** The GPU's ledger model carries the run's own measured seconds ("… · 412 s measured on the GPU") — not part of the engine. */
export function normalModel(m: string | undefined): string {
    return (m ?? '').replace(/\s*·\s*\d+(\.\d+)?\s*s measured on the GPU\s*$/i, '').trim();
}

export function median(xs: number[]): number {
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** How many of the latest matching runs count. ponytail: a fixed window; make it per-engine if engines change speed often. */
export const ESTIMATE_RUNS = 10;

/** FIX O1 (KC10-4, Klotho check 10: the make step said "usually about 6 min" a minute after the engine list said "no
 *  past runs"): THE runs a wait is read from — ONE rule for every wait (the job list / card "usually about …", the
 *  make step's started line, the AD's engine list `pastRunsWait`). A cloud video counts ONLY with its REAL wait (FIX N1:
 *  `waitKind: 'finished'`, make start → take saved, read as `waitMs`) — an older row's `latencyMs` was the server call
 *  alone. Your GPU's rows (provider comfyui) are timed end to end on this machine; pictures / sound keep their latency. */
export function waitRuns<R extends LedgerRun>(runs: readonly R[]): R[] {
    return runs.flatMap((r) => {
        if (r.channel !== 'video' || r.provider === 'comfyui') return [r];
        return r.waitKind === 'finished' && (r.waitMs ?? 0) > 0 ? [{ ...r, latencyMs: r.waitMs! }] : [];
    });
}

/** Median seconds of the user's own SUCCESSFUL past runs for this engine (+ size when given). <2 runs → null.
 *  Size given but <2 same-size runs → any-size runs, labelled `anySize`. */
export function estimateFromRuns(runs: LedgerRun[], m: EstimateMatch): { seconds: number; n: number; anySize: boolean } | null {
    const same = waitRuns(runs).filter((r) => r.success && r.latencyMs > 0 && r.channel === m.channel
        && (!m.model || normalModel(r.model) === normalModel(m.model))
        && (!m.task || r.task === m.task)
        && (!m.provider || r.provider === m.provider));
    const pick = (xs: LedgerRun[], anySize: boolean) => {
        const last = [...xs].sort((a, b) => b.timestamp - a.timestamp).slice(0, ESTIMATE_RUNS);
        return last.length >= 2 ? { seconds: median(last.map((r) => r.latencyMs)) / 1000, n: last.length, anySize } : null;
    };
    if (!m.size) return pick(same, false);
    return pick(same.filter((r) => r.size === m.size), false) ?? pick(same, true);
}

/* ─── RUN-TIME MEMORY words (owner 2026-11-15, items 16–17; the store is gpu-runs.ts) ─── */

/** A GPU the app runs that isn't rented (Settings → your own ComfyUI). */
export const OWN_GPU = 'your own GPU';
/** Overrun = running longer than this × the usual time (7½ min usual → ~13½ min) → the pod is CHECKED (gpu-overrun.ts). */
export const OVERRUN_FACTOR = 1.8;
/** "A100", "H100", "your own GPU" — the short name said in "usually ~7½ min on your A100". */
export function gpuShort(gpu: string): string {
  if (gpu === OWN_GPU) return gpu;
  return /\b([A-Z]{1,2}\d{2,4}[A-Z]?)\b/.exec(gpu.replace(/^NVIDIA\s+/, ''))?.[1] ?? gpu.replace(/^NVIDIA\s+/, '');
}

/** "~7½ min", "~45 s" — to the half minute. */
export function halfMinutes(s: number): string {
  if (s < 45) return `~${Math.max(5, Math.round(s / 5) * 5)} s`;
  const m = Math.max(1, Math.round(s / 30) / 2);
  return `~${Math.floor(m) || ''}${m % 1 ? '½' : ''} min`;
}
export const NO_USUAL = 'first run of this, no usual time yet';
/** THE words: "usually ~7½ min on your A100" · "typical on an A100: ~7½ min" · "first run of this, no usual time yet". */
export function usualWords(u: GpuUsual | null): string {
  if (!u) return NO_USUAL;
  const g = gpuShort(u.gpu);
  if (u.from === 'yours') return `usually ${halfMinutes(u.seconds)} on ${g === OWN_GPU ? g : `your ${g}`}`;
  return `typical on ${g === OWN_GPU ? g : `${/^[AEFHLMNRSX]\d/.test(g) ? 'an' : 'a'} ${g}`}: ${halfMinutes(u.seconds)}`;
}
/** The menu's Now row: "3:10 of usually ~7½ min" / "3:10 of typical ~7½ min" / "3:10 · first run of this, no usual time yet". */
export function elapsedOfUsual(ranS: number, u: GpuUsual | null): string {
  const t = `${Math.floor(ranS / 60)}:${String(Math.floor(ranS % 60)).padStart(2, '0')}`;
  return u ? `${t} of ${u.from === 'yours' ? 'usually' : 'typical'} ${halfMinutes(u.seconds)}` : `${t} · ${NO_USUAL}`;
}

