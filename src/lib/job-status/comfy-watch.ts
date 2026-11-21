'use client';
/* ═══════════════════════════════════════════════════════════════
   Your GPU (ComfyUI) → the job list. READ-ONLY: it never submits, never holds the GPU
   (serial ComfyUI law — comfy-serial.ts owns the one-job-at-a-time line). Cancel lives in gpu-cancel.ts.

   - Place in line: GET <gpu>/queue every 3 s (same auth headers every GPU call sends). A job the
     browser submits (runWorkflow) knows its prompt id → its real place; before the submit it waits
     behind everything on the GPU + our own earlier GPU jobs still waiting (comfy-serial's chain).
     The same /queue answer carries each prompt's graph → node TITLES (never a raw class id), the node
     count, and what went in (the words + the input picture / clip on the pod) — `graphInfo`.
   - Real progress (GPU ACTIVITY, owner GO 2026-11-15): ComfyUI's websocket /ws sends execution_start,
     execution_cached, executing, progress, executed, execution_error / _interrupted to every socket when the
     job was submitted without a client id (ours are). A GPU with a token (the rented pod) is reached through
     the gate's /ws relay with a ONE-TIME ticket (POST /gate/ws-ticket — a websocket can't carry a header, and the
     token never goes in a websocket URL). Can't connect → `watch: 'polling'` ("progress not available — checking
     every few seconds"); never a made-up %.
   - Stuck check (gpuStuck in job-status.ts): no event and no progress change for N min → ONE amber Bell line
     "Seems stuck — …" with a Cancel this job button (the Bell row carries the job id).
   ═══════════════════════════════════════════════════════════════ */

import { useJobStatus, reportJob } from '@/stores/job-status-store';
import { comfyAuthHeaders } from '@/lib/studio-bridge/comfy-auth';
import { bell } from '@/stores/error-log-store';
import { getProviderConfig } from '@/lib/providerStore';
import { gpuStuck, setStuckMinutes, type GpuSent, type Job } from './job-status';
import { gpuTypeFor, podSettingUp, OWN_GPU } from './gpu-runs';

type QueueRow = [number, string, ...unknown[]];
export interface ComfyQueue { running: string[]; pending: string[] }
interface QueueBody { queue_running?: unknown[]; queue_pending?: unknown[] }

/** ComfyUI's /queue body → prompt ids, pending in run order. */
export function readQueue(body: QueueBody): ComfyQueue {
    const ids = (rows: unknown[] | undefined) => (rows ?? []).filter((r): r is QueueRow => Array.isArray(r) && typeof r[1] === 'string')
        .sort((a, b) => Number(a[0]) - Number(b[0])).map((r) => r[1]);
    return { running: ids(body.queue_running), pending: ids(body.queue_pending) };
}

type GraphNode = { class_type?: string; inputs?: Record<string, unknown>; _meta?: { title?: string } };
export interface GraphInfo { nodes: Record<string, { title: string; cls: string }>; total: number; sent: GpuSent }

/** The node's name for the director: its graph title (the recipe's own stage name), never the raw class id. */
const titleOf = (id: string, n: GraphNode) => n._meta?.title?.trim() || `step ${id} of the recipe`;

/** "sub/name.png [input]" (ComfyUI's input value) → the /view parts. */
function inputFile(v: string, media: 'picture' | 'clip'): NonNullable<GpuSent['file']> {
    const m = /^(.*?)(?:\s*\[(input|output|temp)\])?$/.exec(v.trim())!;
    const path = m[1], i = path.lastIndexOf('/');
    return { filename: i >= 0 ? path.slice(i + 1) : path, ...(i >= 0 ? { subfolder: path.slice(0, i) } : {}), type: m[2] ?? 'input', media };
}

/** Pure: a graph ComfyUI holds (API format) → titles, node count, and what went in. */
export function graphInfo(graph: Record<string, GraphNode>): GraphInfo {
    const nodes: GraphInfo['nodes'] = {};
    let words: string | undefined, file: GpuSent['file'];
    for (const [id, n] of Object.entries(graph)) {
        if (!n || typeof n !== 'object') continue;
        const cls = String(n.class_type ?? '');
        nodes[id] = { title: titleOf(id, n), cls };
        const ins = n.inputs ?? {};
        if (!/negative/i.test(nodes[id].title)) {
            for (const k of ['text', 'prompt', 'positive_prompt']) {
                const t = ins[k];
                if (typeof t === 'string' && t.trim() && (!words || (/TextEncode/i.test(cls) && t.length > words.length))) words = t.trim();
            }
        }
        if (!file && /LoadImage/i.test(cls) && typeof ins.image === 'string') file = inputFile(ins.image, 'picture');
        if (!file && /LoadVideo/i.test(cls)) {
            const v = ins.video ?? ins.file;
            if (typeof v === 'string') file = inputFile(v, 'clip');
        }
    }
    return { nodes, total: Object.keys(nodes).length, sent: { ...(words ? { words } : {}), ...(file ? { file } : {}) } };
}

/** prompt id → graph, from the /queue body (row = [number, prompt_id, graph, extra, outputs]). */
function readGraphs(body: QueueBody): Map<string, GraphInfo> {
    const out = new Map<string, GraphInfo>();
    for (const r of [...(body.queue_running ?? []), ...(body.queue_pending ?? [])]) {
        if (Array.isArray(r) && typeof r[1] === 'string' && r[2] && typeof r[2] === 'object') out.set(r[1], graphInfo(r[2] as Record<string, GraphNode>));
    }
    return out;
}

/** Pure: where a job stands on the GPU. `oursAhead` = our own earlier GPU jobs not submitted yet. */
export function comfyPlace(q: ComfyQueue, promptId: string | undefined, oursAhead: number): { phase: 'making' | 'waiting'; place?: number } | null {
    if (promptId) {
        if (q.running.includes(promptId)) return { phase: 'making' };
        const i = q.pending.indexOf(promptId);
        return i >= 0 ? { phase: 'waiting', place: q.running.length + i + 1 } : null; // gone from the queue = finishing (the runner says Saving)
    }
    return { phase: 'waiting', place: q.running.length + q.pending.length + oursAhead + 1 };
}

/** Per job, what its run said so far (by job id). */
interface Run { done: Set<string>; node?: string; progNode?: string; stage: number }
interface Watch {
    timer: ReturnType<typeof setInterval>; ws?: WebSocket; live: boolean; triedAt: number; token?: string;
    runs: Map<string, Run>; graphs: Map<string, GraphInfo>; belled: Set<string>;
}
const watches = new Map<string, Watch>();
/** Jobs the browser submits (runWorkflow reports their prompt id). Server-path GPU jobs get theirs from claimRunning. */
const placed = new Set<string>();
/** A socket that dropped is tried again at most this often (the /queue poll carries on meanwhile). */
const RETRY_MS = 30_000;

const gpuJobs = (url: string): Job[] => Object.values(useJobStatus.getState().jobs)
    .filter((j) => j.comfyUrl === url && (j.phase === 'waiting' || j.phase === 'making'));

function aheadWords(q: ComfyQueue, jobs: Job[], self: Job): string | undefined {
    const first = q.running[0];
    if (!first || first === self.promptId) return undefined;
    const other = jobs.find((j) => j.promptId === first);
    return other ? `your GPU is making ${other.what}` : 'your GPU is busy with another job';
}

async function fetchQueueBody(url: string, token: string | undefined): Promise<QueueBody> {
    const r = await fetch(`${url}/queue`, { headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`your GPU did not answer its queue (HTTP ${r.status})`);
    return r.json();
}
/** GET <gpu>/queue (read-only, same auth headers every GPU call sends; the token never printed). Throws in plain words. */
export async function fetchComfyQueue(url: string, token: string | undefined): Promise<ComfyQueue> {
    return readQueue(await fetchQueueBody(url, token));
}

/** Pure: a prompt running on the GPU that no listed job owns → the oldest job the SERVER sends (no prompt id here —
 *  shots via /api/generate-video) claims it. ponytail: a job another tab/app sent can be mis-claimed (single user);
 *  a client id on the server submit (studio-bridge manifests/comfyui.ts) would make it exact. */
export function claimRunning(q: ComfyQueue, jobs: Job[], browserSent: (id: string) => boolean): { jobId: string; promptId: string } | null {
    const known = new Set(jobs.map((j) => j.promptId).filter(Boolean));
    const foreign = q.running.find((p) => !known.has(p));
    if (!foreign) return null;
    const c = jobs.filter((j) => !j.promptId && !browserSent(j.id)).sort((a, b) => a.startedAt - b.startedAt)[0];
    return c ? { jobId: c.id, promptId: foreign } : null;
}

/** "Seems stuck" → ONE amber Bell line per stuck spell, with the job id (the Bell row's Cancel this job). */
function stuckBell(w: Watch, now: number): void {
    for (const j of Object.values(useJobStatus.getState().jobs)) {
        if (!w.belled.has(j.id) && j.comfyUrl && gpuStuck(j, now)?.kind === 'stuck') {
            w.belled.add(j.id);
            const st = gpuStuck(j, now)!;
            bell(`Seems stuck — no progress for ${st.minutes} min on ${j.kind === 'gpu-tool' ? j.what : `${j.engine} · ${j.what}`}`, 'warning',
                'Nothing came from your GPU in that time. It may still finish — or cancel this job and try again.', 'Your GPU', j.id);
        } else if (w.belled.has(j.id) && !(j.comfyUrl && gpuStuck(j, now)?.kind === 'stuck')) w.belled.delete(j.id); // it moved again
    }
}

async function tick(url: string): Promise<void> {
    const w = watches.get(url);
    let jobs = gpuJobs(url);
    for (const id of placed) if (!useJobStatus.getState().jobs[id]) placed.delete(id);
    if (!w) return;
    if (!jobs.length) { stop(url); return; }
    if (podSettingUp(url)) return; // a pod still setting up: no queue / socket / overrun reads (they'd only time out)
    setStuckMinutes(getProviderConfig().gpuStuckMin); // the director's setting (Settings → Cloud GPU), read each tick
    if (!w.ws && Date.now() - w.triedAt > RETRY_MS) void openSocket(url, w);
    let body: QueueBody;
    try { body = await fetchQueueBody(url, w.token); }
    catch { stuckBell(w, Date.now()); overrunCheck(url, w); return; } // the runner's own poll reports a dead GPU loudly; this only adds a place (never a second error door)
    const q = readQueue(body);
    for (const [p, g] of readGraphs(body)) w.graphs.set(p, g);
    const claim = claimRunning(q, jobs, (id) => placed.has(id));
    if (claim) { reportJob(claim.jobId, { promptId: claim.promptId }); jobs = gpuJobs(url); }
    for (const j of jobs) {
        // Not sent yet (the app holds it in comfy-serial's line, browser or server): behind every earlier one not sent yet.
        const oursAhead = j.promptId ? 0 : jobs.filter((o) => o.id !== j.id && !o.promptId && o.startedAt < j.startedAt).length;
        const p = comfyPlace(q, j.promptId, oursAhead);
        const g = j.promptId ? w.graphs.get(j.promptId) : undefined;
        const seen = g ? { sent: g.sent, nodesTotal: g.total, ...(j.nodeId && g.nodes[j.nodeId] ? { node: g.nodes[j.nodeId].title } : {}) } : {};
        if (!p) { if (g) reportJob(j.id, seen); continue; }
        reportJob(j.id, p.phase === 'making' ? { phase: 'making', place: undefined, ahead: undefined, ...seen }
            : { phase: 'waiting', place: p.place, ahead: aheadWords(q, jobs, j), ...seen });
    }
    stuckBell(w, Date.now());
    overrunCheck(url, w);
}

/** OVERRUN CHECK (item 17): a job past 1.8× its usual time → ask the pod what is really happening (read-only, gpu-overrun). */
function overrunCheck(url: string, w: Watch): void {
    void import('./gpu-overrun').then((m) => m.checkOverruns(url, w.token, gpuTypeFor(url) !== OWN_GPU ? url : undefined))
        .catch((e) => console.warn('[job-status] the overrun check could not run', e));
}

type WsMsg = { type?: string; data?: { value?: number; max?: number; prompt_id?: string; node?: string | null; nodes?: string[] | Record<string, { state?: string }> } };
const EVENTS = new Set(['progress', 'progress_state', 'executing', 'execution_start', 'execution_cached', 'executed', 'execution_error', 'execution_interrupted']);
/** P2 (GPU smoke 2026-11-15: "Step 3 of 3 · 0 of 76 nodes done" after 4 min). ComfyUI sends executing / executed /
 *  execution_cached ONLY to the client id that submitted the prompt (none given = never sent; `progress` is broadcast,
 *  so the steps moved and the node count stayed 0). The browser now submits with THIS page's watch id (comfyui-run
 *  `setComfyClientId`) and the socket opens with it; `progress_state` (every node's state, broadcast for a prompt
 *  with no client id — the server-sent shots) counts the finished ones too. */
export const WATCH_CLIENT_ID = `storytown-watch-${Math.random().toString(36).slice(2, 10)}`;

function onSocket(url: string, raw: unknown): void {
    if (typeof raw !== 'string') return; // binary = preview frames
    let m: WsMsg;
    try { m = JSON.parse(raw); } catch { return; }
    const d = m.data ?? {};
    if (!m.type || !EVENTS.has(m.type)) return;
    const jobs = gpuJobs(url);
    let job = d.prompt_id ? jobs.find((j) => j.promptId === d.prompt_id) : undefined;
    // A GPU job the SERVER submitted (shots through /api/generate-video) has no prompt id here: the oldest
    // unclaimed one on this GPU claims it (the same rule as the /queue tick — claimRunning).
    if (!job && d.prompt_id) {
        const c = claimRunning({ running: [d.prompt_id], pending: [] }, jobs, (id) => placed.has(id));
        job = c ? jobs.find((j) => j.id === c.jobId) : undefined;
        if (job) reportJob(job.id, { promptId: d.prompt_id });
    }
    if (!job) return;
    const w = watches.get(url);
    const run: Run = w?.runs.get(job.id) ?? { done: new Set(), stage: 0 };
    w?.runs.set(job.id, run);
    const g = job.promptId ? w?.graphs.get(job.promptId) : undefined;
    const making = { phase: 'making' as const, place: undefined, ahead: undefined, lastEventAt: Date.now(), watch: 'live' as const,
        ...(g ? { nodesTotal: g.total, sent: g.sent } : {}) };
    switch (m.type) {
        case 'execution_start': reportJob(job.id, { ...making, nodesDone: 0 }); return;
        case 'execution_cached': for (const n of Array.isArray(d.nodes) ? d.nodes : []) run.done.add(String(n)); reportJob(job.id, { ...making, nodesDone: run.done.size }); return;
        case 'progress_state': {
            for (const [id, n] of Object.entries(d.nodes && !Array.isArray(d.nodes) ? d.nodes : {})) if (n?.state === 'finished') run.done.add(id);
            reportJob(job.id, { ...making, nodesDone: run.done.size });
            return;
        }
        case 'executed': if (d.node) run.done.add(String(d.node)); reportJob(job.id, { ...making, nodesDone: run.done.size }); return;
        case 'execution_error': case 'execution_interrupted': reportJob(job.id, { lastEventAt: Date.now() }); return; // the runner says the failure
        case 'executing': {
            if (run.node) run.done.add(run.node); // the node before this one finished
            if (d.node == null) { run.node = undefined; reportJob(job.id, { ...making, nodesDone: run.done.size, node: undefined, nodeId: undefined, nodeClass: undefined }); return; }
            run.node = String(d.node);
            const n = g?.nodes[run.node];
            reportJob(job.id, { ...making, nodesDone: run.done.size, nodeId: run.node, node: n?.title ?? `step ${run.node} of the recipe`, nodeClass: n?.cls,
                step: undefined, of: undefined });
            return;
        }
        default: { // progress
            if (typeof d.value !== 'number' || typeof d.max !== 'number' || d.max <= 0) return;
            const node = String(d.node ?? '');
            run.stage = run.stage === 0 ? 1 : run.progNode !== node ? run.stage + 1 : run.stage;
            run.progNode = node;
            reportJob(job.id, { ...making, step: d.value, of: d.max, ...(run.stage > 1 ? { stage: run.stage } : {}) });
        }
    }
}

function setLive(url: string, live: boolean): void {
    const w = watches.get(url);
    if (w) w.live = live;
    for (const j of gpuJobs(url)) reportJob(j.id, { watch: live ? 'live' : 'polling' });
}

/** The socket address. A GPU with a token (the pod gate): a ONE-TIME ticket first — never the token in the URL. */
async function socketUrl(url: string, token: string | undefined): Promise<string> {
    const base = `${url.replace(/^http/, 'ws')}/ws?clientId=${WATCH_CLIENT_ID}`;
    if (!token) return base;
    const r = await fetch(`${url}/gate/ws-ticket`, { method: 'POST', headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(r.status === 404 ? 'this GPU’s gate has no live-progress door (an older pod setup)' : `the GPU’s gate refused a live-progress ticket (HTTP ${r.status})`);
    const { ticket } = await r.json() as { ticket?: string };
    if (!ticket) throw new Error('the GPU’s gate gave no live-progress ticket');
    return `${base}&ticket=${encodeURIComponent(ticket)}`;
}

async function openSocket(url: string, w: Watch): Promise<void> {
    w.triedAt = Date.now();
    const down = (why: string) => { if (w.live || gpuJobs(url).some((j) => j.watch !== 'polling')) console.warn(`[job-status] your GPU’s live progress is not reachable (${why}) — checking every few seconds`); setLive(url, false); };
    if (typeof WebSocket === 'undefined') return down('no websocket here');
    if (typeof window !== 'undefined' && window.location.protocol === 'https:' && url.startsWith('http://')) return down('an http GPU from an https page');
    let addr: string;
    try { addr = await socketUrl(url, w.token); } catch (e) { return down((e as Error).message); }
    if (watches.get(url) !== w) return; // stopped meanwhile
    try {
        const ws = new WebSocket(addr);
        ws.onopen = () => setLive(url, true);
        ws.onmessage = (e) => onSocket(url, e.data);
        ws.onerror = () => down('the connection failed');
        ws.onclose = () => { if (w.ws === ws) { w.ws = undefined; down('the connection closed'); } };
        w.ws = ws;
    } catch (e) { down((e as Error).message); }
}

function stop(url: string): void {
    const w = watches.get(url);
    if (!w) return;
    clearInterval(w.timer);
    const ws = w.ws;
    w.ws = undefined;
    try { ws?.close(); } catch { /* closing a dead socket */ }
    watches.delete(url);
}

/** Start watching `jobId` on the GPU at `url`. `browserSubmit` = the browser submits it (runWorkflow) and will
 *  report its prompt id → real place in line; false = the server submits (place via claimRunning, steps when the socket is open). */
export function watchComfyJob(jobId: string, url: string, token: string | undefined, browserSubmit: boolean): void {
    const st = useJobStatus.getState();
    let w = watches.get(url);
    reportJob(jobId, { comfyUrl: url, firstRun: !st.gpuDone.some((d) => d.comfyUrl === url && d.ok), ...(w ? { watch: w.live ? 'live' : 'polling' } : {}) });
    if (browserSubmit) placed.add(jobId);
    if (!w) {
        w = { timer: setInterval(() => { void tick(url); }, 3000), token, live: false, triedAt: 0, runs: new Map(), graphs: new Map(), belled: new Set() };
        watches.set(url, w);
        if (!podSettingUp(url)) void openSocket(url, w); // setting up: the first tick after ready opens it
    }
    void tick(url);
}

/** Test hook: forget every watch. */
export function _resetComfyWatch(): void { for (const u of [...watches.keys()]) stop(u); placed.clear(); }

/** Exposed for tests. */
export const _onSocket = onSocket;
export const _tick = tick;
