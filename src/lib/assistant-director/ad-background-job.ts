/**
 * ad-background-job — A LONG JOB NEVER HOLDS THE AD CHAT (owner 2026-11-14: "The user has to wait for the video to
 * finish in order to keep working with the AD? That's wrong.").
 *
 * A make tool (shot / sound / GPU tool / 4K / restyle) returns as soon as the maker has ACCEPTED the job (its row is on
 * the job list = the clip shows "Making"): a plain "Started — …" result, NOT a success. The AD turn ends; the director
 * keeps talking. The run itself rides on as `ADToolResult.landing`; the executor hands it to `landLater`, which — when
 * the job LANDS or FAILS — runs the SAME landing check (ad-executor `landingVerdict` → checkLanding) and says ONE plain
 * line (no AI call, once per job) in the AD chat + the Bell, plus a hidden receipt so the AD's next answer knows it.
 * Lock: `ad-long-job-lock.test.ts`.
 */
import type { ADToolResult } from './ad-types';
import { estimateFromRuns, normalModel, waitRuns, type Job, type LedgerRun } from '@/lib/job-status/job-status';

/** The first words of a started (not landed) result. The honesty check reads it (ad-honesty `saysLanded`). */
export const STARTED_MARK = 'Started —';
export const ACCEPT_POLL_MS = 250;

/** Wait until the maker ACCEPTED the job (`accepted()` true) or the run settles — whichever comes first.
 *  A run that ends before it is accepted (a refusal, a fast pass) is returned as is. */
export async function untilAccepted<T>(run: Promise<T>, accepted: () => boolean, pollMs = ACCEPT_POLL_MS):
    Promise<{ settled: true; value: T } | { settled: false }> {
    let timer: ReturnType<typeof setInterval> | undefined;
    const acc = new Promise<{ settled: false }>((res) => { timer = setInterval(() => { if (accepted()) res({ settled: false }); }, pollMs); });
    try { return await Promise.race([run.then((value) => ({ settled: true as const, value })), acc]); } finally { clearInterval(timer); }
}

/** The job-list row a run started for `jobId` at/after `since` (not a left-over red). Missing store = undefined. */
export async function acceptedJob(jobId: string, since: number): Promise<Job | undefined> {
    const { useJobStatus } = await import('@/stores/job-status-store');
    const j = useJobStatus.getState().jobs[jobId];
    return j && j.phase !== 'failed' && j.startedAt >= since - 1000 ? j : undefined;
}

/** Wait for accept by the job list (sync read inside the poll). `jobId` = segment-jobs `shot:<id>` / `gpu:<clip>`. */
export async function untilJobAccepted<T>(run: Promise<T>, jobId: string, since: number, pollMs = ACCEPT_POLL_MS) {
    const { useJobStatus } = await import('@/stores/job-status-store');
    const ok = () => { const j = useJobStatus.getState().jobs[jobId]; return !!j && j.phase !== 'failed' && j.startedAt >= since - 1000; };
    return untilAccepted(run, ok, pollMs);
}

/** AD-FIX K2 (MT-9) + L1 (KC7-8, Klotho check 7: "usually under a minute" said, real waits 61 s and 138 s): THE wait
 *  words — the run-time memory's usual time, else `aboutS` = the median of THIS user's last runs on that engine (the
 *  Usage ledger, job-status `estimateFromRuns`, ≥2 runs), else (a cloud engine, no runs yet) "a few minutes" — never a
 *  confident "under a minute" with no data. A GPU run with no usual time yet says none ('' — never a guess). The
 *  honesty check (ad-honesty-grounded `waitCatch`) holds any other wait the AD says. */
export function waitWords(aboutS?: number, usual?: string, gpu = false): string {
    if (usual) return usual;
    if (!aboutS && gpu) return '';
    if (!aboutS) return 'the wait is usually a few minutes';
    return `the wait is usually ${aboutS >= 90 ? `about ${Math.round(aboutS / 60)} min` : aboutS >= 45 ? 'about a minute' : 'under a minute'}`;
}

/** AD-FIX M1 (KC8-3, Klotho check 8: "how long does a MiniMax H3 video take?" → an invented "2–3 minutes … or your own
 *  GPU"; the past-run wait was only said when a make STARTED): THE free wait read for one engine — the SAME median
 *  (`estimateFromRuns`) + `waitWords` over ALL this user's runs on it (the Usage ledger, every project — never the
 *  chat's action record). `modelIds` = the engine's ids (one per door). Pure (tested). */
export function pastRunsWait(runs: readonly LedgerRun[], modelIds: readonly string[]): { words: string; runs: LedgerRun[] } {
    const ids = new Set(modelIds.map(normalModel));
    // FIX N1 (KC9-7): ONLY rows carrying the director's real wait (make start → the finished take saved). An older row's
    // latencyMs was the server call alone — for a job that outlived the route's poll loop, just the last poll (4–15 s
    // for a 1–2 min make) — so it is never read as a wait.
    // FIX O1 (KC10-4): the SAME `waitRuns` the job list's estimate reads — one wait source.
    const mine = waitRuns(runs).filter((r) => r.channel === 'video' && r.success && ids.has(normalModel(r.model)));
    const e = estimateFromRuns(mine, { channel: 'video' });
    if (e) return { words: `${waitWords(e.seconds).replace(/^the wait is /, '')} (your last ${e.n} runs)`, runs: mine };
    if (mine.length === 1) return { words: `${waitWords(mine[0].latencyMs / 1000).replace(/^the wait is usually/, 'your one past run took')} — too few runs for a usual wait`, runs: mine };
    return { words: 'no past runs — usually a few minutes', runs: mine };
}

/** The plain started result. `what` = "Shot A", `engine` = "LTX 2.5 on your GPU", `aboutS` = the usual WAIT if known (never the clip length). */
export function startedResult(o: { what: string; engine: string; aboutS?: number; waiting?: boolean; jobId: string; data?: Record<string, unknown>;
    /** RUN-TIME MEMORY (item 16): a GPU run's usual time from real runs ("usually ~7½ min on your A100" / "typical on
     *  an A100: ~7½ min" / "first run of this, no usual time yet") — said instead of `aboutS`. */
    usual?: string;
    /** R1d: "2560×1088 · 5.0 s" — the size the run really makes (the job's `makes`), said at start. */
    makes?: string;
    /** KR4-10: the clip's length in seconds — said "a 5-second clip" (only when `makes` doesn't already say it). */
    clipS?: number;
    /** FIX P1 (KC11-4): the engine list's OWN wait words for this engine (`pastRunsWait`) — said when the job has no
     *  usual time (fewer than 2 runs), so the started line and the engine list never say two different waits. */
    pastWait?: string },
    landing: Promise<ADToolResult>): ADToolResult {
    // KR4-10 (Klotho rerun 4: "(about 5 s)" was read as the wait, the run took ~25 s): the WAIT is said as a wait, the
    // clip's LENGTH as "a 5-second clip" — never one bare "about N s" either could be.
    const gpu = /\byour GPU\b|\bGPU\b/i.test(o.engine);
    const wait = !o.aboutS && !o.usual && !gpu && o.pastWait ? o.pastWait.replace(/^no past runs — /, 'the wait is ') : waitWords(o.aboutS, o.usual, gpu);
    const about = wait ? ` (${wait})` : '';
    const clip = !o.makes && o.clipS && o.clipS > 0 ? ` — a ${+o.clipS.toFixed(1)}-second clip` : '';
    const makes = o.makes ? ` It makes ${o.makes}.` : '';
    const say = `${STARTED_MARK} ${o.what} is ${o.waiting ? 'in line' : 'making'} on ${o.engine}${clip}${about}.${makes} I'll tell you when it lands.`;
    return {
        ok: true, say,
        message: `${say} It is NOT made yet: say it STARTED — never made / done / landed / ready. The chat is free: keep helping the director; ` +
            'the app posts one line when it lands or fails (you will see it in WHAT\'S HAPPENING NOW).',
        data: { ...o.data, started: { jobId: o.jobId, what: o.what, engine: o.engine, ...(o.makes ? { makes: o.makes } : {}) } },
        landing,
    };
}

/** Plain size/length facts out of the landing check's "Checked:" words ("2592×1088, 6.0 s"). */
export function factsOf(checked: readonly string[]): string {
    for (const c of checked) { const m = /opens \(([^)]+)\)/.exec(c); if (m) return m[1]; }
    return '';
}

/** AD-FIX K2 (MT-11, live: "Shot 1B landed — …" AND "New take of the segment (…)" = 2 Bell lines per video): THE one Bell
 *  line of a finished video, plain words — "Shot 1B video made (MiniMax H3 Max · fal.ai)." — posted by the runner for
 *  every door (card, AD, Make box). Pure (tested). */
export function videoMadeLine(shot: string, engine: string): string {
    return `${shot} video made${engine ? ` (${engine})` : ''}.`;
}
/** Tools whose finished video already has its runner's Bell line (`videoMadeLine`) — landLater says it in chat only. */
export const RUNNER_BELLS: ReadonlySet<string> = new Set(['makeSegment']);

/** THE landed / failed line (pure). */
export function landedLine(what: string, engine: string, ok: boolean, facts: string, why?: string): string {
    return ok ? `${what} landed — ${facts ? `${facts}, ` : ''}${engine}.` : `${what} failed: ${why ?? 'the engine gave no reason'}`;
}

/** Jobs already announced (once per job — one landing promise = one job). */
const said = new WeakSet<Promise<ADToolResult>>();

export interface LandSinks {
    /** The visible app line in the AD chat (error-log-store sayInADChat). */
    chat: (line: string) => void;
    /** The Bell (error-log-store bell). A red is posted to the chat BY the Bell (newReds) — chat is not called again. */
    bell: (line: string, kind: 'success' | 'warning' | 'error') => void;
    /** The hidden receipt the AD's next answer reads ("[studio] makeSegment done: …"). */
    receipt: (toolKey: string, r: ADToolResult) => void;
}

async function liveSinks(): Promise<LandSinks> {
    const [{ bell, sayInADChat }, { useADConversationStore }, { studioNote }, { DIRECT_RUN_MARK }] = await Promise.all([
        import('@/stores/error-log-store'), import('@/stores/ad-conversation-store'), import('./ad-loop'), import('./ad-honesty')]);
    return {
        chat: sayInADChat,
        bell: (line, kind) => bell(line, kind, undefined, 'AD'),
        receipt: (toolKey, r) => useADConversationStore.getState().addTurn({ role: 'user', hidden: true, content: studioNote(toolKey, r) + DIRECT_RUN_MARK }),
    };
}

/**
 * The job ended: check it (the executor's landing check, injected) and say ONE line. Never throws (loud in the console).
 * `check` returns the checked result + the plain facts ("6.0 s, 2592×1088").
 */
export async function landLater(toolKey: string, started: ADToolResult, landing: Promise<ADToolResult>,
    check: (r: ADToolResult) => Promise<{ result: ADToolResult; facts: string; warnings: string[] }>, sinks?: LandSinks): Promise<string | null> {
    if (said.has(landing)) return null;
    const s = (started.data as { started?: { jobId: string; what: string; engine: string } } | undefined)?.started;
    const what = s?.what ?? 'The job', engine = s?.engine ?? 'the engine';
    let r: ADToolResult;
    try { r = await landing; } catch (e) { r = { ok: false, message: e instanceof Error ? e.message : String(e) }; }
    let facts = '', warnings: string[] = [];
    if (r.ok) {
        try { ({ result: r, facts, warnings } = await check(r)); } catch (e) { r = { ok: false, message: `the result check could not run (${e instanceof Error ? e.message : String(e)})` }; }
    }
    if (said.has(landing)) return null;
    said.add(landing);
    const why = r.ok ? undefined : (r.say ?? r.message).replace(/\s*Do NOT tell the director[\s\S]*$/, '');
    const line = landedLine(what, engine, r.ok, facts, why) + (r.ok && warnings.length ? ` Check this: ${warnings.join('; ')}.` : '');
    try {
        const out = sinks ?? await liveSinks();
        out.receipt(toolKey, r.ok ? { ...r, message: `${line} ${r.message}` } : { ...r, message: line });
        // MT-11: one Bell line per finished video — the runner's; a success with a warning still rings (it's news).
        if (r.ok) { out.chat(line); if (!RUNNER_BELLS.has(toolKey) || warnings.length) out.bell(line, warnings.length ? 'warning' : 'success'); } else out.bell(line, 'error');
    } catch (e) { console.error('[AD] the job ended but its line could not be posted:', line, e); }
    return line;
}
