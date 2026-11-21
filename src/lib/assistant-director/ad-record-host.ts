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
   See docs/design/ad-recorder-and-reading.md.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import type { ProjectEvent } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { APP_VERSION } from '@/lib/version';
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

async function loud(message: string): Promise<void> {
    console.error('[ad-record]', message);
    try {
        const { appToast } = await import('@/hooks/use-app-toast');
        appToast.error('The AD record is not being saved', message, 'ad-record');
    } catch { /* toast module missing — the console line above is the fallback */ }
}

async function authHeaders(): Promise<Record<string, string>> {
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    return (await getAuthHeaders()) as Record<string, string>;
}

function schedule(): void {
    if (timer) return;
    timer = setTimeout(() => { timer = null; void flush(); }, FLUSH_MS);
}

/** Send what's queued. Exported so a page unload / test can force it. */
export async function flushADRecord(): Promise<{ sent: number; left: number }> {
    if (sending || queue.length === 0) return { sent: 0, left: queue.length };
    sending = true;
    const batch = queue.slice(0, BATCH);
    try {
        const res = await fetch('/api/ad-record', {
            method: 'POST',
            headers: { ...(await authHeaders()), 'Content-Type': 'application/json' },
            body: JSON.stringify({ events: batch }),
        });
        const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; stored?: number };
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
    if (queue.length > QUEUE_MAX) {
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

/* ─── Install ─── */

/**
 * Turn the record on for this signed-in director, if their account is recorded.
 * Safe to call more than once. Returns whether recording is on.
 */
export async function installADRecordHost(): Promise<boolean> {
    if (installed) return true;
    if (typeof window === 'undefined') return false;
    let on: boolean;
    try {
        const res = await fetch('/api/ad-record?status=1', { headers: await authHeaders() });
        const body = (await res.json().catch(() => ({}))) as { recording?: boolean };
        on = body.recording === true;
    } catch (e) {
        console.warn('[ad-record] could not check whether this account is recorded — not recording', e);
        return false;
    }
    if (!on || installed) return false;
    installed = true;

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
    if (queue.length) schedule();
    return true;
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
}
