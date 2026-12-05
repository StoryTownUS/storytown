'use client';

/* ═══════════════════════════════════════════════════════════════
   AD record host — the app side of the experience record
   ───────────────────────────────────────────────────────────────
   Installed once (OpenThoughtProvider) for a signed-in director.
     1. Asks /api/ad-record if THIS account is recorded (only the
        research account for now). If not: nothing is installed.
     2. Plugs the recorder's sink: events queue here and are sent in
        small batches; a failed send is retried, and if it keeps
        failing the director gets ONE loud notice (toast + bell) with
        the real reason (house law: loud errors). Events are never
        dropped silently; unsent ones survive a reload (localStorage).
     3. Watches the project for the director's own later edits to
        anything the AD made (shot descriptions, Bible cards, deletes)
        and records them linked by id (research §9.1 guard 1). Edits
        made while the AD itself is working are not counted as the
        director's.
     4. NEVER SILENT (rec-never-silent, owner GO 2026-12-01): when the
        status check can't reach the cloud (503 / network error) the
        host installs ANYWAY in "holding" mode — steps go to the local
        queue, nothing is sent — and re-asks with backoff (cap 60 s) for
        the page's life. ONE loud line per outage, ONE green Bell line
        when it's back. While on, the status is re-asked every 60 s and
        its `health` (what the server couldn't save) is said out loud.
   See docs/design/ad-recorder-and-reading.md.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import type { ProjectEvent } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { APP_VERSION } from '@/lib/version';
import { bell } from '@/stores/error-log-store';
import { isRecordedAccount } from './recorded-accounts';
import {
    setADRecordSink, setADRecordContext, recordAD, isADWorking, systemWorkActor,
    type ADRecordEvent,
} from './ad-recorder';

const QUEUE_KEY = 'storytown-ad-record-queue';
const MADE_KEY = 'storytown-ad-made-items';
const BATCH = 50;
const FLUSH_MS = 4000;
/** After this many failed sends in a row, tell the director (once per failure streak). */
const LOUD_AFTER = 3;
/** Most unsent events kept on this computer; past this the director is told, never silent. */
const QUEUE_MAX = 5000;

let installed = false;
let queue: ADRecordEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;
let failures = 0;
let warned = false;
let unsubscribe: (() => void) | null = null;
/** One install at a time (OpenThoughtProvider + research-consent can both call it): the second call awaits the first. */
let installing: Promise<boolean> | null = null;
/** Can't reach the cloud: steps are kept in the queue, NOT sent, until the status check answers again. */
let holding = false;
/** The outage line was said (once per outage). */
let outageSaid = false;
let statusTimer: ReturnType<typeof setTimeout> | null = null;
let statusFails = 0;
/** Record kinds whose "not being saved" line was said (cleared when the kind is fine again). */
const healthSaid = new Set<string>();
const STATUS_EVERY_MS = 60_000;
const OUTAGE_TITLE = "Your AD steps aren't being saved — StoryTown can't reach the cloud. They'll be kept and sent when it's back.";
/** Server record health kinds the director must hear about (the AD events are already loud through the send path). */
const HEALTH_WORDS: Record<string, string> = {
    'ad-model-calls': 'the brain calls of the AD record (the Run map)',
    usage: 'the cost records for Settings → Usage',
};

/** Shots / Bible cards the AD made, by `madeKey(projectId, id)` → which session + tool made them. KR3-11: keyed BY PROJECT —
 *  script-made ids repeat across projects ('auto-voice-over'), so a bare id borrowed another project's maker. */
let made: Record<string, { kind: 'shot' | 'bible'; sessionId: string; tool: string; at: string }> = {};
const madeKey = (projectId: string, id: string): string => `${projectId}|${id}`;
const openProjectId = (): string | null => useProjectStore.getState().project?.id ?? null;
/** Last seen state of each AD-made item, to describe what the director changed. */
const lastSeen = new Map<string, Record<string, unknown>>();

function loadJSON<T>(key: string, fallback: T): T {
    try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
function saveJSON(key: string, value: unknown): void {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { loud(`The AD record couldn't be kept on this computer: ${String(e)}`); }
}

/** ONE loud notice: the toast (sonner-logger turns it into the Bell line, so no second bell() here) + console.error. */
async function loud(message: string, title = 'The AD record is not being saved'): Promise<void> {
    console.error('[ad-record]', title, message);
    try {
        const { appToast } = await import('@/hooks/use-app-toast');
        appToast.error(title, message, 'ad-record');
    } catch { /* toast module missing — the console line above is the fallback */ }
}

async function authHeaders(): Promise<Record<string, string>> {
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    return (await getAuthHeaders()) as Record<string, string>;
}

function schedule(): void {
    if (timer || holding) return;
    timer = setTimeout(() => { timer = null; void flush(); }, FLUSH_MS);
}

/** Send what's queued. Exported so a page unload / test can force it. */
export async function flushADRecord(): Promise<{ sent: number; left: number }> {
    if (sending || holding || queue.length === 0) return { sent: 0, left: queue.length };
    sending = true;
    const batch = queue.slice(0, BATCH);
    try {
        let res: Response;
        try {
            res = await fetch('/api/ad-record', {
                method: 'POST',
                headers: { ...(await authHeaders()), 'Content-Type': 'application/json' },
                body: JSON.stringify({ events: batch }),
            });
        } catch (e) {
            enterHolding(errText(e)); // the browser couldn't reach StoryTown: hold, the status poll brings it back
            return { sent: 0, left: queue.length };
        }
        const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; stored?: number; offline?: boolean; detail?: string };
        if (res.status === 503 && body.offline) {
            enterHolding(body.detail ?? body.error ?? 'HTTP 503'); // the SERVER couldn't reach the cloud: hold, batch kept
            return { sent: 0, left: queue.length };
        }
        if (!res.ok || !body.ok) throw new Error(body.error || `HTTP ${res.status}`);
        queue = queue.slice(batch.length);
        saveJSON(QUEUE_KEY, queue);
        failures = 0;
        warned = false;
        if (queue.length) schedule();
        return { sent: batch.length, left: queue.length };
    } catch (e) {
        failures += 1;
        if (failures >= LOUD_AFTER && !warned) {
            warned = true;
            void loud(`${queue.length} step(s) of your AD sessions are waiting to be saved. Reason: ${e instanceof Error ? e.message : String(e)}`);
        }
        // Back off, keep everything.
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; void flush(); }, Math.min(60_000, FLUSH_MS * 2 ** failures));
        return { sent: 0, left: queue.length };
    } finally {
        sending = false;
    }
}
const flush = flushADRecord;

function sink(event: ADRecordEvent): void {
    queue.push(event);
    if (queue.length === QUEUE_MAX + 1) { // said once as the cap is crossed (not on every step past it)
        void loud(`More than ${QUEUE_MAX} AD steps are waiting to be saved — the cloud has been unreachable for a long time. Nothing has been thrown away yet; check your connection.`);
    }
    saveJSON(QUEUE_KEY, queue);
    // Remember what the AD made, so later edits by the director can be linked to it.
    if (event.kind === 'tool-step') {
        const m = event.payload.made as { shots?: string[]; bible?: string[] } | undefined;
        const tool = String(event.payload.tool ?? '');
        const pid = event.projectId;
        for (const id of pid ? m?.shots ?? [] : []) made[madeKey(pid!, id)] = { kind: 'shot', sessionId: event.sessionId, tool, at: event.at };
        for (const id of pid ? m?.bible ?? [] : []) made[madeKey(pid!, id)] = { kind: 'bible', sessionId: event.sessionId, tool, at: event.at };
        if (pid && (m?.shots?.length ?? 0) + (m?.bible?.length ?? 0) > 0) {
            saveJSON(MADE_KEY, made);
            snapshotMade();
        }
    }
    schedule();
}

/* ─── The director's later edits to AD-made items ─── */

const SHOT_FIELDS = ['action', 'subjectDescription', 'prompt', 'shotFraming', 'cameraAngle', 'focalLength', 'movement', 'setting', 'emotion'] as const;
const BIBLE_FIELDS = ['name', 'description', 'physicalDescription', 'wardrobe', 'age', 'gender'] as const;

function itemState(id: string): Record<string, unknown> | null {
    const p = useProjectStore.getState().project;
    if (!p) return null;
    const info = made[madeKey(p.id, id)];
    if (!info) return null;
    if (info.kind === 'shot') {
        const s = p.shotRows?.find((r) => r.id === id);
        if (!s) return null;
        const out: Record<string, unknown> = {};
        for (const f of SHOT_FIELDS) out[f] = (s as unknown as Record<string, unknown>)[f] ?? null;
        out.picture = s.media?.imageRef ?? null;
        return out;
    }
    const e = p.bibleEntities?.find((b) => b.id === id);
    if (!e) return null;
    const out: Record<string, unknown> = {};
    for (const f of BIBLE_FIELDS) out[f] = (e as unknown as Record<string, unknown>)[f] ?? null;
    // One Story Bible: the look the writer edits is the entry's look paragraph; inner life its own field.
    out.look = e.profile?.text ?? null;
    out.innerLife = e.psychologicalProfile ?? null;
    out.picture = e.media?.imageRef ?? null;
    return out;
}

function snapshotMade(): void {
    const pid = openProjectId();
    for (const key of Object.keys(made)) {
        if (!pid || !key.startsWith(`${pid}|`)) continue;
        const id = key.slice(pid.length + 1);
        const s = itemState(id);
        if (s) lastSeen.set(id, s);
    }
}

function onProjectEvent(ev: ProjectEvent): void {
    if (ev.type === 'project_loaded') { lastSeen.clear(); snapshotMade(); return; }
    const id =
        ev.type === 'shot_updated' || ev.type === 'shot_deleted' ? ev.shotId :
        ev.type === 'bible_updated' || ev.type === 'bible_deleted' ? ev.entityId : null;
    const pid = openProjectId();
    if (!id || !pid || !made[madeKey(pid, id)]) return;
    const info = made[madeKey(pid, id)];
    const before = lastSeen.get(id) ?? null;
    // The AD's own work isn't the director's edit — just refresh what we've seen.
    if (isADWorking()) { const s = itemState(id); if (s) lastSeen.set(id, s); return; }
    // KR3-11: the app's own background work (the script read's Bible fill) is the SYSTEM, never a director-edit.
    const actor = systemWorkActor();
    if (actor) {
        const s = itemState(id);
        if (s) lastSeen.set(id, s); else lastSeen.delete(id);
        recordAD('system-edit', { actor, item: id, itemKind: info.kind, change: s ? 'edited' : 'deleted', madeBy: info });
        return;
    }
    if (ev.type === 'shot_deleted' || ev.type === 'bible_deleted') {
        recordAD('director-edit', { item: id, itemKind: info.kind, change: 'deleted', madeBy: info, before });
        lastSeen.delete(id);
        return;
    }
    const after = itemState(id);
    if (!after) return;
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    for (const [k, v] of Object.entries(after)) {
        const was = before?.[k] ?? null;
        if (JSON.stringify(was) !== JSON.stringify(v)) changed[k] = { from: was, to: v };
    }
    lastSeen.set(id, after);
    if (Object.keys(changed).length === 0) return;
    recordAD('director-edit', { item: id, itemKind: info.kind, change: 'edited', fields: changed, madeBy: info });
}

/* ─── Status: on / off / unknown (rec-never-silent) ─── */

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface HealthRow { kind: string; failing: number }
type Status = { state: 'on' | 'off' | 'unknown'; reason: string; health: HealthRow[] };

/** Ask the server. 'off' ONLY when it really said no (recording:false, or 401/403 = signed out — trap 4: an
 *  expired sign-in is "not signed in", never "can't reach"); a 5xx / network error / odd answer = 'unknown'. */
async function askStatus(): Promise<Status> {
    let res: Response;
    try {
        res = await fetch('/api/ad-record?status=1', { headers: await authHeaders(), cache: 'no-store' });
    } catch (e) {
        return { state: 'unknown', reason: errText(e), health: [] };
    }
    const body = (await res.json().catch(() => ({}))) as { recording?: boolean | null; reason?: string; error?: string; detail?: string; health?: unknown };
    const health = Array.isArray(body.health) ? (body.health as HealthRow[]) : [];
    if (res.ok && body.recording === true) return { state: 'on', reason: body.reason ?? '', health };
    if ((res.ok && body.recording === false) || res.status === 401 || res.status === 403) {
        return { state: 'off', reason: body.reason ?? body.error ?? 'not signed in', health };
    }
    return { state: 'unknown', reason: body.detail ?? body.error ?? `HTTP ${res.status}`, health };
}

/** Is the signed-in session the owner's? Reads the sign-in token's email claim on this computer — it only decides
 *  whether HELD steps are kept; the server still decides what is recorded. Never logged or shown. */
async function signedInIsOwner(): Promise<boolean> {
    const auth = (await authHeaders()).Authorization ?? '';
    try {
        const part = auth.slice(7).split('.')[1] ?? '';
        const claim = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { email?: unknown };
        return isRecordedAccount(typeof claim.email === 'string' ? claim.email : null);
    } catch {
        return false; // no readable sign-in → not the owner (the held queue follows the server's answer)
    }
}

function enterHolding(reason: string): void {
    holding = true;
    if (timer) { clearTimeout(timer); timer = null; }
    if (!outageSaid) {
        outageSaid = true;
        void loud(`${queue.length} step(s) are waiting on this computer. (${reason})`, OUTAGE_TITLE);
    }
    scheduleStatus();
}

/** The cloud answered "on" again: send everything held, then ONE green line. */
async function comeBack(): Promise<void> {
    holding = false;
    let sent = 0;
    for (let i = 0; i < 200 && queue.length; i++) {
        const r = await flushADRecord();
        sent += r.sent;
        if (!r.sent) break;
    }
    if (holding || !outageSaid) return; // went down again mid-send (still said), or there was no outage line
    outageSaid = false;
    bell(`The AD record is saved again — ${sent} kept step${sent === 1 ? ' was' : 's were'} sent.`, 'success', undefined, 'ad-record');
}

/** A server record kind failing (the brain calls, the cost rows) → ONE loud line per kind until it is fine again. */
function sayHealth(health: HealthRow[]): void {
    for (const h of health) {
        const words = HEALTH_WORDS[h.kind];
        if (!words) continue;
        if (h.failing > 0 && !healthSaid.has(h.kind)) {
            healthSaid.add(h.kind);
            void loud(`StoryTown could not save ${words} (${h.failing} time${h.failing === 1 ? '' : 's'} in a row). It keeps trying with each new one.`, `Not being saved: ${words}`);
        } else if (h.failing === 0) {
            healthSaid.delete(h.kind);
        }
    }
}

function scheduleStatus(): void {
    if (statusTimer) clearTimeout(statusTimer);
    const ms = holding ? Math.min(STATUS_EVERY_MS, FLUSH_MS * 2 ** statusFails) : STATUS_EVERY_MS;
    statusTimer = setTimeout(() => { statusTimer = null; void pollADRecordStatus(); }, ms);
}

/** Re-ask the status (every 60 s while on; with backoff while holding). Exported for tests. */
export async function pollADRecordStatus(): Promise<void> {
    const st = await askStatus();
    if (!installed) return; // uninstalled meanwhile
    sayHealth(st.health);
    // Cost rows the server is holding (text / AD-brain calls send no x-usage-waiting header): collect them here too,
    // so they reach Settings → Usage over this browser's own connection without the Usage panel being opened.
    if (st.health.some((h) => h.kind === 'usage' && h.failing > 0)) {
        void import('@/lib/usage-outbox').then((m) => m.pullWaitingUsage()).catch((e: unknown) => {
            void loud(`Waiting cost records could not be collected: ${errText(e)}`, 'Not being saved: the cost records for Settings → Usage');
        });
    }
    if (st.state === 'unknown') {
        statusFails += 1;
        if (!holding) enterHolding(st.reason);
    } else if (st.state === 'on') {
        statusFails = 0;
        if (holding) await comeBack();
    } else if (holding && !(await signedInIsOwner())) {
        // Supabase really said NO (signed out, or the research switch is off) for an account that is not the owner:
        // this person never consented to these held steps being kept, so throwing them away is CORRECT, not a loss
        // (owner decision 2026-12-01). The owner's held steps are always kept until the cloud says yes.
        console.error(`[ad-record] not recording this account (${st.reason}) — ${queue.length} held step(s) not kept.`);
        queue = [];
        saveJSON(QUEUE_KEY, queue);
        uninstallADRecordHost();
        return;
    } else {
        statusFails = 0;
    }
    scheduleStatus();
}

/* ─── Install ─── */

/**
 * Turn the record on for this signed-in director, if their account is recorded — or HOLD (record locally, keep
 * re-asking) when the server can't say. Safe to call more than once (one install, one flush loop).
 * Returns whether steps are being recorded (sent or held).
 */
export function installADRecordHost(): Promise<boolean> {
    if (installed) return Promise.resolve(true);
    if (typeof window === 'undefined') return Promise.resolve(false);
    installing ??= (async () => {
        const st = await askStatus();
        if (st.state === 'off' || installed) return installed;
        installed = true;
        setUp();
        sayHealth(st.health);
        if (st.state === 'unknown') enterHolding(st.reason);
        else scheduleStatus();
        if (queue.length) schedule();
        return true;
    })().finally(() => { installing = null; });
    return installing;
}

function setUp(): void {
    queue = loadJSON<ADRecordEvent[]>(QUEUE_KEY, []);
    made = loadJSON(MADE_KEY, {});
    setADRecordContext({
        projectId: () => useProjectStore.getState().project?.id ?? null,
        itemIds: () => {
            const p = useProjectStore.getState().project;
            return {
                shots: (p?.shotRows ?? []).map((r) => r.id),
                bible: (p?.bibleEntities ?? []).map((e) => e.id),
            };
        },
        sessionFacts: () => {
            // Persona + app version at the start of each session (identity of the condition).
            const s = useADSettingsStore.getState();
            return {
                persona: { name: s.name, presentation: s.presentation, notesChars: s.personalityNotes.length, notesHead: s.personalityNotes.slice(0, 80) },
                appVersion: APP_VERSION,
            };
        },
    });
    setADRecordSink(sink);
    snapshotMade();
    unsubscribe = useProjectStore.getState().subscribe(onProjectEvent);
    window.addEventListener('pagehide', () => { void flush(); });
}

/** Test helper. */
export async function flushADRecordHostForTest(): Promise<void> {
    if (timer) { clearTimeout(timer); timer = null; }
    for (let i = 0; i < 20 && queue.length; i++) {
        const { sent } = await flushADRecord();
        if (timer) { clearTimeout(timer); timer = null; }
        if (!sent) break;
    }
}

/** Test helper. */
export function uninstallADRecordHost(): void {
    setADRecordSink(null);
    setADRecordContext(null);
    unsubscribe?.();
    unsubscribe = null;
    installed = false;
    queue = [];
    made = {};
    lastSeen.clear();
    failures = 0;
    warned = false;
    if (timer) clearTimeout(timer);
    timer = null;
    holding = false;
    outageSaid = false;
    healthSaid.clear();
    statusFails = 0;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = null;
}
