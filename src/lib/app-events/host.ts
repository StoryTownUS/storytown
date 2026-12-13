'use client';

/* ═══════════════════════════════════════════════════════════════
   app-events host — the browser side: queue, send in batches, never silent.
   ───────────────────────────────────────────────────────────────
   Copied pattern: src/lib/assistant-director/ad-record-host.ts (queue in localStorage, status on / off / unknown,
   hold while the cloud is down, ONE loud line per outage, ONE green line when back).
     on      → events are sent in batches.
     unknown → events are kept, not sent; the status is asked again with backoff.
     off     → the server really said "not recorded": queue emptied, nothing sent, nothing said.
   The queue is one localStorage row per person + tab, so people and tabs never mix; a closed tab's
   leftovers are picked up by that person's next tab (ids make a double send harmless).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { APP_WIDE, bell, useErrorLogStore, type ErrorLogEntry } from '@/stores/error-log-store';
import { changedErrorEntries } from '@/lib/reports/auto-errors';
import { currentADTurn } from '@/lib/assistant-director/ad-recorder';
import { BATCH_MAX, QUEUE_MAX, sectionOf, setAppEventSource, type AppEvent, type AppEventFrom, type AppEventLevel, type Section } from './shape';

const PREFIX = 'storytown-app-events:';
const SESSION_KEY = 'storytown-app-session';
const FLUSH_MS = 4000;
const STATUS_EVERY_MS = 60_000;
/** After this many failed sends in a row, tell the director (once per failure streak). */
const LOUD_AFTER = 3;
const OUTAGE_TITLE = "The app record isn't being saved — StoryTown can't reach the cloud. It's kept and sent when it's back.";

let user: string | null = null;
let state: 'on' | 'off' | 'unknown' = 'off';
let queue: AppEvent[] = [];
let page: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;
let sending = false;
let failures = 0;
let statusFails = 0;
let outageSaid = false;
let failSaid = false;
let fullSaid = false;
let healthSaid = false;
let storeSaid = false;
let lost = 0;
let unsubscribe: (() => void) | null = null;
let backfilled = false;

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function loud(message: string, title = 'The app record is not being saved'): Promise<void> {
    console.error('[app-events]', title, message);
    try {
        const { appToast } = await import('@/hooks/use-app-toast');
        appToast.error(title, message, 'app-events');
    } catch (e) {
        bell(title, 'error', `${message} (${errText(e)})`, 'app-events'); // the pop-up code did not load: the Bell directly
    }
}

/** One id per tab: kept over a reload, gone when the tab closes.
 *  ponytail: "Duplicate tab" copies it, so those two tabs share one id; a BroadcastChannel check would tell them apart. */
function tabSession(): string {
    try {
        let id = sessionStorage.getItem(SESSION_KEY);
        if (!id) { id = crypto.randomUUID(); sessionStorage.setItem(SESSION_KEY, id); }
        return id;
    } catch (e) {
        if (!memSession) {
            memSession = crypto.randomUUID();
            void loud(`This tab could not keep its session id (${errText(e)}) — a reload counts as a new session.`, 'The app record: a tab without a memory');
        }
        return memSession;
    }
}
let memSession: string | null = null;
const storeKey = (): string => `${PREFIX}${user}:${tabSession()}`;

function persist(): void {
    try {
        if (queue.length) localStorage.setItem(storeKey(), JSON.stringify(queue)); else localStorage.removeItem(storeKey());
    } catch (e) {
        if (storeSaid) return;
        storeSaid = true; // once per page: a full disk fails on every event
        void loud(`The app record couldn't be kept on this computer: ${errText(e)}`);
    }
}

/** This person's leftovers (this tab's reload, closed tabs): moved into this tab's queue. */
function adopt(): AppEvent[] {
    const out: AppEvent[] = [];
    try {
        const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '');
        for (const k of keys.filter((x) => x.startsWith(`${PREFIX}${user}:`))) {
            const v = JSON.parse(localStorage.getItem(k) ?? '[]') as unknown;
            if (Array.isArray(v)) out.push(...(v as AppEvent[]));
            localStorage.removeItem(k);
        }
    } catch (e) {
        void loud(`App record rows kept on this computer could not be read: ${errText(e)}`);
    }
    return out;
}

/** Where things happen right now. AD ids only while the AD is working on a recorded turn. */
function from(): AppEventFrom {
    const turn = useADConversationStore.getState().busy ? currentADTurn() : null;
    return { sessionId: tabSession(), adSessionId: turn?.sessionId ?? null, adTurn: turn?.turn ?? null, projectId: useProjectStore.getState().project?.id ?? null, page };
}

function note(e: Pick<AppEvent, 'kind' | 'name' | 'part' | 'level' | 'detail'> & Partial<AppEvent>): void {
    if (state === 'off') return;
    if (queue.length >= QUEUE_MAX) {
        lost += 1;
        if (!fullSaid) {
            fullSaid = true;
            void loud(`${QUEUE_MAX} events are already waiting — the cloud has been unreachable for a long time. Those are kept; new ones are not recorded until it's back.`, 'The app record is full');
        }
        return;
    }
    queue.push({ ...from(), id: crypto.randomUUID(), at: new Date().toISOString(), ...e, name: e.name.slice(0, 200) });
    persist();
    schedule();
}

/* ─── Sources ─── */

/** "page": a section was opened. */
export function notePage(s: Section, settings = false): void {
    if (!settings) page = s.page;
    note({ kind: 'page', name: s.name, part: s.part, level: 'ok', detail: {}, page: s.page });
}

/** "error": a red line in the Bell (a repeated one counts again). */
function noteError(e: ErrorLogEntry): void {
    note({
        kind: 'error', name: e.message || 'Error', part: null, level: 'error', at: new Date(e.timestamp).toISOString(),
        detail: { message: e.message.slice(0, 1000), ...(e.detail ? { more: e.detail.slice(0, 500) } : {}), ...(e.source ? { shownBy: e.source } : {}) },
        ...(e.projectId ? { projectId: e.projectId === APP_WIDE ? null : e.projectId } : {}),
    });
}

/** "action": a shot warning came or changed ('warning'), was cleared ('ok'), or the director paid with it open ('question').
 *  Called on a change only (shot-agreement-news), never per render. */
export function noteShotAgreement(a: { projectId: string; shotName: string; check: 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6'; words: string; level: Exclude<AppEventLevel, 'error'> }): void {
    note({
        kind: 'action', name: `Shot ${a.shotName}: ${a.words}`, part: sectionOf('/storyboard').part, level: a.level,
        projectId: a.projectId, detail: { check: a.check, shot: a.shotName, words: a.words.slice(0, 1000) },
    });
}

/** "action": an XML / FCPXML timeline was imported (owner 2026-12-08, recording holes) — ONE line per import: how many
 *  clips, how many of its files were linked, how many can't play in the browser (file type). Words = counts + the format,
 *  never file paths. No `check` in detail, so the reader counts it apart from shot warnings. */
export function noteTimelineImport(a: { format: string; clips: number; files: number; linked: number; cantPlay: number }): void {
    note({
        kind: 'action', name: `Timeline imported (${a.format}): ${a.clips} clips, ${a.linked} of ${a.files} files linked, ${a.cantPlay} can't play in the browser`,
        part: sectionOf('/muybridge').part, level: a.cantPlay || a.linked < a.files ? 'warning' : 'ok',
        detail: { import: a.format, clips: a.clips, files: a.files, linked: a.linked, cantPlay: a.cantPlay },
    });
}

/** "action": the one-time take file repair (take-file-repair, owner GO 2026-12-11) changed or flagged takes on load —
 *  ONE line per project, counts only (each take's old → new key + evidence is in the saved cut's `takeFileRepair`). */
export function noteTakeFileRepair(a: { changed: number; flagged: number }): void {
    note({
        kind: 'action', name: `Take file repair: ${a.changed} take${a.changed === 1 ? '' : 's'} pointed back at their own file, ${a.flagged} marked "file may be wrong — check"`,
        part: sectionOf('/muybridge').part, level: a.flagged ? 'warning' : 'ok', detail: { repair: 'take-files', changed: a.changed, flagged: a.flagged },
    });
}

/* ─── Sending ─── */

async function authHeaders(): Promise<Record<string, string>> {
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    return (await getAuthHeaders()) as Record<string, string>;
}

/** The answer's JSON; an unreadable answer carries its reason as `error` (never ok, never a "no"). */
async function readJson(res: Response): Promise<unknown> {
    try { return await res.json(); } catch (e) { return { error: `HTTP ${res.status}: unreadable answer (${errText(e)})` }; }
}

function schedule(ms = FLUSH_MS): void {
    if (timer || state !== 'on') return;
    timer = setTimeout(() => { timer = null; void flushAppEvents(); }, ms);
}

/** Send one batch. Exported for tests. */
export async function flushAppEvents(): Promise<number> {
    if (sending || state !== 'on' || !queue.length || !user) return 0;
    sending = true;
    const me = user;
    // A page opened before its project had loaded: the project is known now and this is still the same page.
    const last = queue.filter((e) => e.kind === 'page' && e.page === page).at(-1);
    if (last && !last.projectId) last.projectId = from().projectId;
    const batch = queue.slice(0, BATCH_MAX);
    try {
        let res: Response;
        try {
            res = await fetch('/api/app-events', { method: 'POST', headers: { ...(await authHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify({ user: me, events: batch }) });
        } catch (e) {
            if (user === me) enterHolding(errText(e));
            return 0;
        }
        const body = (await readJson(res)) as { ok?: boolean; recording?: boolean; error?: string; offline?: boolean; detail?: string; refused?: string[] };
        if (user !== me) return 0; // signed out / changed meanwhile: their rows stay in their own localStorage
        if (res.status === 503 && body.offline) { enterHolding(body.detail ?? body.error ?? 'HTTP 503'); return 0; }
        if (!res.ok || !body.ok) throw new Error(body.error || `HTTP ${res.status}`);
        if (body.recording === false) { turnOff(); return 0; }
        const sent = new Set(batch.map((e) => e.id));
        queue = queue.filter((e) => !sent.has(e.id));
        persist();
        failures = 0;
        failSaid = false;
        if (body.refused?.length) void loud(`${body.refused.length} event(s) could not be recorded: ${body.refused[0]}`);
        if (queue.length) schedule();
        return batch.length;
    } catch (e) {
        if (user !== me) return 0;
        failures += 1;
        if (failures >= LOUD_AFTER && !failSaid) {
            failSaid = true;
            void loud(`${queue.length} event(s) are waiting to be saved. Reason: ${errText(e)}`);
        }
        schedule(Math.min(60_000, FLUSH_MS * 2 ** failures)); // back off, keep everything
        return 0;
    } finally {
        sending = false;
    }
}

/* ─── Status: on / off / unknown ─── */

type Status = { state: 'on' | 'off' | 'unknown' | 'signed-out'; reason: string; failing: number; why: string };
async function askStatus(): Promise<Status> {
    let res: Response;
    try { res = await fetch('/api/app-events', { headers: await authHeaders(), cache: 'no-store' }); } catch (e) {
        return { state: 'unknown', reason: errText(e), failing: 0, why: '' };
    }
    const body = (await readJson(res)) as { recording?: boolean | null; error?: string; detail?: string; health?: { failing: number; lastError: string | null }[] };
    const h = body.health?.[0];
    const base = { failing: h?.failing ?? 0, why: h?.lastError ?? '' };
    if (res.ok && typeof body.recording === 'boolean') return { state: body.recording ? 'on' : 'off', reason: '', ...base };
    // An expired sign-in is not an outage and not a "no": keep everything and ask again.
    if (res.status === 401 || res.status === 403) return { state: 'signed-out', reason: body.error ?? '', ...base };
    return { state: 'unknown', reason: body.detail ?? body.error ?? `HTTP ${res.status}`, ...base };
}

function enterHolding(reason: string): void {
    state = 'unknown';
    if (timer) { clearTimeout(timer); timer = null; }
    if (!outageSaid) {
        outageSaid = true;
        void loud(`${queue.length} event(s) are waiting on this computer. (${reason})`, OUTAGE_TITLE);
    }
    scheduleStatus();
}

/** A real "not recorded": nothing of theirs is kept or sent, and nothing is said (it is not a fault). */
function turnOff(): void {
    state = 'off';
    queue = [];
    persist();
    stopTimers();
    setAppEventSource(null);
}

async function comeBack(): Promise<void> {
    state = 'on';
    let sent = 0;
    while (queue.length) {
        const n = await flushAppEvents();
        sent += n;
        if (!n) break;
    }
    if (state !== 'on' || queue.length) return; // down again, or still waiting (that path says it)
    if (lost) void loud(`${lost} event(s) were not recorded while the waiting list was full.`);
    lost = 0;
    fullSaid = false;
    if (!outageSaid) return;
    outageSaid = false;
    bell(`The app record is saved again — ${sent} kept event${sent === 1 ? ' was' : 's were'} sent.`, 'success', undefined, 'app-events');
}

/** Ask the status (every 60 s while on, with backoff while unknown). Exported for tests. */
export async function pollAppEventsStatus(): Promise<void> {
    const me = user;
    const st = await askStatus();
    if (!me || user !== me) return;
    if (st.state === 'off') { turnOff(); return; }
    if (st.state === 'on') {
        statusFails = 0;
        if (st.failing > 0 && !healthSaid) {
            healthSaid = true;
            void loud(`StoryTown could not save the app record of your AI calls (${st.why}). They wait on the server and are tried again every minute.`);
        } else if (st.failing === 0) healthSaid = false;
        if (state !== 'on' || fullSaid || (outageSaid && !failures)) await comeBack();
    } else {
        statusFails += 1;
        if (st.state === 'unknown') { enterHolding(st.reason); return; }
        if (statusFails >= LOUD_AFTER && !failSaid) {
            failSaid = true;
            void loud(`${queue.length} event(s) are waiting: ${st.reason || 'your sign-in could not be checked — sign in again.'}`);
        }
    }
    if (user === me && (state as string) !== 'off') scheduleStatus();
}

function scheduleStatus(): void {
    if (statusTimer) clearTimeout(statusTimer);
    const ms = state === 'on' ? STATUS_EVERY_MS : Math.min(STATUS_EVERY_MS, FLUSH_MS * 2 ** statusFails);
    statusTimer = setTimeout(() => { statusTimer = null; void pollAppEventsStatus(); }, ms);
}

function stopTimers(): void {
    if (timer) clearTimeout(timer);
    if (statusTimer) clearTimeout(statusTimer);
    timer = statusTimer = null;
}

/* ─── Install ─── */

/** Start for this signed-in person. Holds until the server says who is recorded. Safe to call twice. */
export function installAppEvents(userId: string): Promise<void> {
    if (user === userId) return Promise.resolve();
    uninstallAppEvents();
    user = userId;
    state = 'unknown';
    queue = adopt();
    persist();
    setAppEventSource(() => (state === 'off' ? null : from()));
    unsubscribe = useErrorLogStore.subscribe((s, p) => {
        if (s.entries !== p.entries) for (const e of changedErrorEntries(s.entries, p.entries).reverse()) noteError(e);
    });
    // Red lines from this page load that came before the sign-in was known (first sign-in of the page only).
    if (!backfilled) for (const e of changedErrorEntries(useErrorLogStore.getState().entries, []).filter((x) => x.timestamp >= performance.timeOrigin).reverse()) noteError(e);
    backfilled = true;
    return pollAppEventsStatus();
}

/** Signed out (or a test ends): stop. What waits stays in that person's localStorage row. */
export function uninstallAppEvents(): void {
    unsubscribe?.();
    unsubscribe = null;
    stopTimers();
    setAppEventSource(null);
    user = null;
    state = 'off';
    queue = [];
    failures = statusFails = lost = 0;
    outageSaid = failSaid = fullSaid = healthSaid = storeSaid = false;
}
