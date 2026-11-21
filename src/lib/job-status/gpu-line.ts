/* ═══════════════════════════════════════════════════════════════
   "On your GPU" — THE line of your GPU (owner GO 2026-11-14, after the live A100 test).

   ONE list, two doors: the GPU clock menu (CloudGpuClock) and the AD (cloudGpuStatus) read
   readGpuLine() → the same items and the same words (gpuLineWords). Nothing else builds it.

   Sources, all READ-ONLY (serial ComfyUI law — comfy-serial.ts owns the line; this never submits):
   - the app's own job list (job-status-store): what each job is FOR, in app words, by id;
     its jobs not on the pod yet = held app-side by comfy-serial (browser or server chain);
   - the pod's GET /queue (running + pending, by prompt id);
   - the pod's GET /history/<prompt id> for a failed run → the REAL reason (node + exception).
   Same auth headers every GPU call sends (comfyAuthHeaders); the token is never printed or logged.
   GPU ACTIVITY (owner GO 2026-11-15): the job's REAL progress from the pod's websocket (comfy-watch) rides on each
   item — "Step 12 of 30 · Sampler (stage 2) · 3 of 9 nodes done", the stuck / loading words, what was sent.
   Websocket down → "progress not available — checking every few seconds". Never a made-up %.
   ═══════════════════════════════════════════════════════════════ */

import { useJobStatus, type GpuDone } from '@/stores/job-status-store';
import { comfyAuthHeaders } from '@/lib/studio-bridge/comfy-auth';
import { comfyFailureReason } from '@/lib/ai/comfyui-run';
import { comfyUrl, comfyToken } from '@/lib/ai/comfyui-client';
import { fetchComfyQueue, type ComfyQueue } from './comfy-watch';
import { ordinal, gpuProgressWords, gpuStuck, elapsedOfUsual, usualWords, OVERRUN_FACTOR, POLLING_WORDS, type GpuSent, type Job } from './job-status';
import { podSettingUp, SETTING_UP_WORDS, type GpuUsual } from './gpu-runs';

/** Running longer than this × the usual time = overrun: the pod is checked (gpu-overrun.ts) — item 17, was 3×. */
export const SLOW_FACTOR = OVERRUN_FACTOR;

export interface GpuNow {
    /** Job id (app job) or `gpu-prompt:<prompt id>` (a job started elsewhere — not from this window). */
    id: string;
    what: string;
    promptId?: string;
    /** When it began running (its phase start), else when it was asked for. */
    startedAt?: number;
    minutes?: number;
    /** Usual minutes (rounded) — kept for older readers; `usual` is the real thing. */
    usualMin?: number;
    /** RUN-TIME MEMORY: the usual time of THIS run (own ≥2 runs, else the benchmark); null = "first run of this". */
    usual?: GpuUsual | null;
    /** Seconds it has run (since it began making). */
    ranS?: number;
    /** The overrun check's words ("still working — step 41 of 60, moving"). */
    overrun?: { verdict: string; words: string };
    slow: boolean;
    /** The GPU finished; the app is downloading / saving / checking it. */
    saving: boolean;
    /** The pod's own progress words (gpuProgressWords), '' / absent when it said nothing yet. */
    progress?: string;
    /** "Seems stuck — no progress for 5 min on Sampler" / "Loading the model (…)" (gpuStuck). */
    stuck?: { kind: 'loading' | 'stuck'; words: string };
    watch?: Job['watch'];
    sent?: GpuSent;
}
export interface GpuWaiting { id: string; what: string; place: number; where: 'app' | 'gpu'; promptId?: string; sent?: GpuSent }
export interface GpuLine { now: GpuNow | null; waiting: GpuWaiting[]; done: GpuDone[]; queueRead: boolean }

/** Item 14 (owner 2026-11-15): a prompt no job of this window owns — said in plain words (the old wording named an "app tab"). */
export const FOREIGN_WHAT = 'a job started elsewhere (not from this window)';
const foreignWhat = FOREIGN_WHAT;
const byStart = (a: Job, b: Job) => a.startedAt - b.startedAt;

/** Pure: the app's GPU jobs (one GPU) + the pod's queue (null = unreadable) + ended runs → the line. Identity by id. */
export function buildGpuLine(i: { jobs: Job[]; queue: ComfyQueue | null; done: GpuDone[]; now: number }): GpuLine {
    const live = i.jobs.filter((j) => j.comfyUrl && (j.phase === 'waiting' || j.phase === 'making' || j.phase === 'saving')).sort(byStart);
    const byPrompt = new Map(live.filter((j) => j.promptId).map((j) => [j.promptId!, j]));
    const q = i.queue;
    const nowItem = (j: Job): GpuNow => {
        const since = j.phase === 'waiting' ? j.startedAt : (j.ranAt ?? j.phaseAt);
        const ranS = (i.now - since) / 1000;
        return { id: j.id, what: j.what, ...(j.promptId ? { promptId: j.promptId } : {}), startedAt: since, minutes: Math.floor(ranS / 60), ranS,
            ...(j.estimateS ? { usualMin: Math.max(1, Math.round(j.estimateS / 60)) } : {}),
            ...(j.usual !== undefined ? { usual: j.usual } : {}), ...(j.overrun ? { overrun: { verdict: j.overrun.verdict, words: j.overrun.words } } : {}),
            slow: !!j.estimateS && ranS > SLOW_FACTOR * j.estimateS, saving: j.phase === 'saving',
            ...(gpuProgressWords(j) ? { progress: gpuProgressWords(j) } : {}), ...(j.watch ? { watch: j.watch } : {}), ...(j.sent ? { sent: j.sent } : {}),
            ...(() => { const st = gpuStuck(j, i.now); return st ? { stuck: { kind: st.kind, words: st.words } } : {}; })() };
    };
    let now: GpuNow | null = null;
    const runningId = q?.running[0];
    if (runningId) now = byPrompt.has(runningId) ? nowItem(byPrompt.get(runningId)!) : { id: `gpu-prompt:${runningId}`, what: foreignWhat, promptId: runningId, slow: false, saving: false };
    else {
        // Nothing on the pod (or its queue unreadable): the app's own making job, else one being saved.
        const j = live.find((x) => x.phase === 'making' && (!q || !x.promptId || !q.pending.includes(x.promptId))) ?? live.find((x) => x.phase === 'saving');
        if (j) now = nowItem(j);
    }
    const rows: Omit<GpuWaiting, 'place'>[] = [];
    if (q) {
        for (const p of q.pending) {
            const j = byPrompt.get(p);
            rows.push(j ? { id: j.id, what: j.what, where: 'gpu', promptId: p, ...(j.sent ? { sent: j.sent } : {}) } : { id: `gpu-prompt:${p}`, what: foreignWhat, where: 'gpu', promptId: p });
        }
        // Not on the pod yet: held app-side (comfy-serial), in the order they were asked for.
        for (const j of live) if (!j.promptId && j.id !== now?.id && j.phase !== 'saving') rows.push({ id: j.id, what: j.what, where: 'app' });
    } else {
        for (const j of live) if (j.id !== now?.id && j.phase !== 'saving') rows.push({ id: j.id, what: j.what, where: j.promptId ? 'gpu' : 'app', ...(j.promptId ? { promptId: j.promptId } : {}) });
    }
    const first = now ? 2 : 1; // the running one is 1st in line
    return { now, waiting: rows.map((r, n) => ({ ...r, place: first + n })), done: [...i.done].sort((a, b) => b.endedAt - a.endedAt).slice(0, 10), queueRead: !!q };
}

const ago = (ms: number) => { const m = Math.round(ms / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`; };

/** The Now row's time on the right: "3:10 of usually ~7½ min" (run-time memory) / "27 min" (no run record). */
export function nowTime(n: GpuNow): string {
    if (n.minutes === undefined || n.saving) return '';
    return n.usual !== undefined && n.ranS !== undefined ? elapsedOfUsual(n.ranS, n.usual) : `running ${n.minutes} min${n.usualMin ? ` (usually ~${n.usualMin} min)` : ''}`;
}
/** What is happening on it, without the time: progress, stuck / loading words, or the overrun check's verdict. */
export function nowDetail(n: GpuNow): string {
    if (n.minutes === undefined) return 'running';
    if (n.saving) return 'the GPU finished; saving and checking it';
    if (n.slow) return n.overrun ? `longer than usual — checked: ${n.overrun.words}` : `longer than usual (over ${SLOW_FACTOR}×) — checking your GPU…`;
    return n.stuck ? n.stuck.words : n.progress && n.watch === 'live' ? n.progress : n.watch === 'polling' ? POLLING_WORDS : '';
}
/** "Sound Effects on Shot B — 3:10 of usually ~7½ min · Step 12 of 30 · …" (the AD's words + Show all). */
export function nowWords(n: GpuNow): string {
    const t = nowTime(n), d = nowDetail(n);
    return `${n.what} — ${[t, d].filter(Boolean).join(' · ') || 'running'}`;
}
/** For the AD: the usual time said once, plainly ("usually ~7½ min on your A100" / "typical on an A100: …"). */
export const nowUsualWords = (n: GpuNow) => (n.usual !== undefined ? usualWords(n.usual) : '');
export const waitingWords = (w: GpuWaiting) => `${ordinal(w.place)} · ${w.what} — ${w.where === 'gpu' ? 'queued on the GPU' : 'held by the app until the GPU is free'}`;
export const doneWords = (d: GpuDone, now: number) => `${d.ok ? 'Landed' : 'Failed'} · ${d.what} · ${ago(now - d.endedAt)}${d.ok ? '' : ` — ${d.reason ?? 'no reason was recorded'}`}`;

/** THE words (the AD's answer and the clock's "Show all"). One GPU runs ONE job at a time. */
export function gpuLineWords(l: GpuLine, now: number, note?: string): string[] {
    return [
        `On your GPU (one job at a time; ${l.queueRead ? 'the pod’s own queue + the app’s line' : 'the app’s own list only'}):`,
        `Now: ${l.now ? `${nowWords(l.now)}${nowUsualWords(l.now) ? ` (${nowUsualWords(l.now)})` : ''}` : 'nothing running'}`,
        l.waiting.length ? `Waiting (${l.waiting.length}): ${l.waiting.map(waitingWords).join('; ')}` : 'Waiting: nothing',
        l.done.length ? `Done recently: ${l.done.map((d) => doneWords(d, now)).join('; ')}` : 'Done recently: nothing yet this session',
        ...(note ? [note] : []),
        l.now?.watch === 'live' ? 'Progress is the GPU’s own (ComfyUI’s live events): steps, the node running, nodes done. No other %.'
            : `No % here: ${l.now?.watch === 'polling' ? POLLING_WORDS : 'the GPU sent no live progress yet'} — time + "usually" only (from your own past runs).`,
    ];
}

/** Failure reasons already read from the pod, by prompt id (a /history entry never changes once failed). */
const reasons = new Map<string, string>();

/** A failed row whose prompt id the pod still has → the pod's own reason (node + exception), not the app's summary. */
async function withRealReasons(done: GpuDone[], url: string, token: string | undefined): Promise<GpuDone[]> {
    return Promise.all(done.map(async (d) => {
        if (d.ok || !d.promptId) return d;
        if (!reasons.has(d.promptId)) {
            try {
                const r = await fetch(`${url}/history/${encodeURIComponent(d.promptId)}`, { headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(8000) });
                const why = r.ok ? comfyFailureReason(((await r.json()) as Record<string, Parameters<typeof comfyFailureReason>[0]>)[d.promptId]) : null;
                if (why) reasons.set(d.promptId, why);
            } catch (e) { console.warn('[gpu-line] could not read the GPU’s history for a failed run — showing the app’s reason', (e as Error).message); }
        }
        const why = reasons.get(d.promptId);
        return why && !d.reason?.includes(why) ? { ...d, reason: `${d.reason ? `${d.reason} — ` : ''}the GPU says ${why}` } : d;
    }));
}

/** READ the line now: the app's list + the pod asked live. null = no GPU set. Never submits. */
export async function readGpuLine(now = Date.now()): Promise<{ line: GpuLine; words: string[]; note?: string } | null> {
    const url = comfyUrl();
    if (!url) return null;
    const token = comfyToken();
    let queue: ComfyQueue | null = null;
    let note: string | undefined;
    if (podSettingUp(url)) note = SETTING_UP_WORDS; // setting up: never ask (a timeout there is no error)
    else try { queue = await fetchComfyQueue(url, token); }
    catch (e) { note = `Could not ask your GPU its own queue (${e instanceof Error && e.name !== 'TypeError' ? e.message : 'not reachable'}) — this is the app’s own list only.`; }
    const st = useJobStatus.getState();
    const done = await withRealReasons(st.gpuDone.filter((d) => d.comfyUrl === url), url, token);
    const line = buildGpuLine({ jobs: Object.values(st.jobs).filter((j) => j.comfyUrl === url), queue, done, now });
    return { line, words: gpuLineWords(line, now, note), ...(note ? { note } : {}) };
}
