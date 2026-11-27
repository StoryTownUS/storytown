'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — BIG PROJECTS SAVE SAFELY (owner GO 2026-11-13).

   A film's growing data — the Muybridge cut (`st:ltx-project:<id>`), its earlier saves
   (`st:ltx-history:<id>`) and the shots (`st:segments:<id>` + `st:segments-saved-at:<id>`) — used to live in
   localStorage: ~5 MB per site, shared with sign-in, the Bell and every other project. One 1000-clip film is
   ~1.4 MB, so a few big films made every later save fail ("exceeded the quota").

   Now it lives in IndexedDB (database `storytown-project-data`, store `kv`, same key names). Callers stay
   synchronous: reads come from an in-memory copy, writes land in memory at once and reach IndexedDB in ONE
   debounced transaction (`FLUSH_MS`), off the interaction path. localStorage keeps only tiny prefs.

   On open, `openProjectData(id)` loads that film's keys from IndexedDB and MIGRATES any old localStorage copy:
   the newer copy wins (saved-at stamps), it is written to IndexedDB, read back and compared, and only then are
   the localStorage keys removed. Until then an old key still reads as a fallback.

   A failed write is LOUD: the Bell (plain words, the real cause) + the header's save indicator (`useSaveProblem`).
   Not user-scoped, exactly like the localStorage keys it replaces (project ids are unique; media stays scoped).
   ═══════════════════════════════════════════════════════════════ */
import { useSyncExternalStore } from 'react';
import { bell } from '@/stores/error-log-store';

const DB_NAME = 'storytown-project-data';
const STORE = 'kv';
const FLUSH_MS = 300;

/** The key families that grow with the film. Never written to localStorage again (guard: big-save-lock). */
// st:maker-choices: = a clip tool's / tool card's / the picture box's maker-setting choices (maker-choices.ts), by
// clip id / card id + recipe — saved with the film like the shots' own (maker-length-builds 7b, 2026-11-15).
// st:finish-film: = Finish the film's record per cut (which timeline is its Finished copy, which clip came from which,
// what is not finished) — saved with the film (finish-film.ts, 2026-11-23).
export const PROJECT_DATA_PREFIXES = ['st:ltx-project:', 'st:ltx-history:', 'st:segments:', 'st:segments-saved-at:', 'st:maker-choices:', 'st:finish-film:'] as const;
const keysOf = (projectId: string) => PROJECT_DATA_PREFIXES.map((p) => p + projectId);
export const isProjectDataKey = (k: string) => PROJECT_DATA_PREFIXES.some((p) => k.startsWith(p));

/** key → value; `null` = deleted this session (so an old localStorage copy never comes back); a function = a value
 *  not turned into text yet (the shots list is stringified once per flush or read, not on every commit). */
type Value = string | null | (() => string);
const mem = new Map<string, Value>();
const text = (key: string): string | null => {
    const v = mem.get(key);
    if (typeof v !== 'function') return v ?? null;
    const t = v();
    mem.set(key, t);
    return t;
};
const dirty = new Set<string>();
const opened = new Map<string, Promise<boolean>>();
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing: Promise<void> | null = null;

const ls = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

/* ─── the save indicator ─── */
let problem: string | null = null;
const watchers = new Set<() => void>();
function setProblem(next: string | null) { if (next !== problem) { problem = next; watchers.forEach((f) => f()); } }
/** Why the last project save failed, or null when saves are landing. */
export function saveProblem(): string | null { return problem; }
export function useSaveProblem(): string | null {
    return useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f); }; }, saveProblem, () => null);
}

/** Plain words for a failed write, naming the real cause. */
export function saveFailureWords(e: unknown): string {
    const name = (e as { name?: string })?.name ?? '';
    const msg = e instanceof Error ? e.message : String(e);
    if (name === 'QuotaExceededError' || /quota/i.test(msg)) {
        return 'Your film could not be saved on this computer — the browser has no more room for Story Town. Free disk space, or delete projects you no longer need, then keep working (your last save is still there).';
    }
    if (typeof indexedDB === 'undefined') return 'Your film could not be saved on this computer — this browser has no IndexedDB (a private window?). Open Story Town in a normal Chrome window.';
    return `Your film could not be saved on this computer: ${msg}`;
}

/* ─── IndexedDB ─── */
let dbP: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('no IndexedDB in this browser'));
    return dbP ??= new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(DB_NAME, 1);
        r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE); };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
    }).catch((e) => { dbP = null; throw e; });
}
async function idbGet(keys: string[]): Promise<Array<string | undefined>> {
    const d = await db();
    return new Promise((res, rej) => {
        const tx = d.transaction(STORE, 'readonly');
        const st = tx.objectStore(STORE);
        const out: Array<string | undefined> = [];
        keys.forEach((k, i) => { const r = st.get(k); r.onsuccess = () => { out[i] = r.result as string | undefined; }; });
        tx.oncomplete = () => res(out);
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error ?? new Error('read aborted'));
    });
}
async function idbWrite(entries: Array<[string, string | null]>): Promise<void> {
    const d = await db();
    return new Promise((res, rej) => {
        const tx = d.transaction(STORE, 'readwrite');
        const st = tx.objectStore(STORE);
        for (const [k, v] of entries) { if (v === null) st.delete(k); else st.put(v, k); }
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error ?? new Error('write aborted'));
    });
}

/* ─── the synchronous face (same shape the callers had with localStorage) ─── */

/** Read a project-data key: memory, else an old not-yet-migrated localStorage copy. */
export function getProjectData(key: string): string | null {
    if (mem.has(key)) return text(key);
    return ls()?.getItem(key) ?? null;
}

/** Write (or with `null`, delete) a project-data key. Lands in memory now, in IndexedDB within FLUSH_MS.
 *  A function value is turned into text only when read or flushed (big values changed many times a second). */
export function setProjectData(key: string, value: Value): void {
    mem.set(key, value);
    dirty.add(key);
    if (!timer) timer = setTimeout(() => { timer = null; void flushProjectData(); }, FLUSH_MS);
}

/** Write every pending change to IndexedDB now. Resolves true when all landed; a failure is LOUD. */
export async function flushProjectData(): Promise<boolean> {
    if (timer) { clearTimeout(timer); timer = null; }
    while (flushing) await flushing;
    if (!dirty.size) return problem === null;
    const entries = [...dirty].map((k) => [k, text(k)] as [string, string | null]);
    dirty.clear();
    for (const [key, value] of entries) channel()?.postMessage({ key, value });   // other tabs of this film
    let ok = true;
    flushing = idbWrite(entries).then(() => {
        setProblem(null);
        // Landed in IndexedDB → an old localStorage copy of these keys is stale; free its room.
        const s = ls();
        for (const [k] of entries) { try { s?.removeItem(k); } catch { /* removing never matters */ } }
    }, (e) => {
        ok = false;
        for (const [k] of entries) if (!dirty.has(k)) dirty.add(k);   // retried on the next save
        const words = saveFailureWords(e);
        setProblem(words);
        bell(words, 'error', e instanceof Error ? `${e.name}: ${e.message}` : String(e), 'Timeline');
    }).finally(() => { flushing = null; });
    await flushing;
    return ok;
}

/* Another tab saved this film: keep our memory in step (what the old `storage` event did). */
const changeListeners = new Set<(key: string) => void>();
export function onProjectDataChange(fn: (key: string) => void): () => void { changeListeners.add(fn); return () => { changeListeners.delete(fn); }; }
let bc: BroadcastChannel | null | undefined;
function channel(): BroadcastChannel | null {
    if (bc !== undefined) return bc;
    bc = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('st:project-data');
    if (bc) bc.onmessage = (e: MessageEvent<{ key: string; value: string | null }>) => {
        mem.set(e.data.key, e.data.value);
        changeListeners.forEach((f) => f(e.data.key));
    };
    return bc;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    // Leaving the page: push what's pending (IndexedDB usually finishes; the cloud copy covers the rest).
    window.addEventListener('pagehide', () => { void flushProjectData(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flushProjectData(); });
}

/* ─── open + one-time migration ─── */

/** The saved-at stamp of a key's value (bigger = newer), to pick the newer of two copies. */
function stampOf(key: string, raw: string): number {
    try {
        if (key.startsWith('st:ltx-project:')) return (JSON.parse(raw) as { savedAt?: number }).savedAt ?? 0;
        return (JSON.parse(raw) as Array<{ at?: number }>)[0]?.at ?? 0;   // st:ltx-history: newest first
    } catch { return 0; }
}

/** Load a film's saved data from IndexedDB into memory and move any old localStorage copy over (verified).
 *  Await this BEFORE reading the film (LtxEditorMount does). Once per film per page; never throws.
 *  false = IndexedDB could not be READ (loud already): don't open the editor — a blank timeline would save over
 *  the cut we couldn't read. A failed MIGRATION is still true (the old localStorage copy reads as the fallback). */
export function openProjectData(projectId: string): Promise<boolean> {
    if (!projectId || typeof window === 'undefined') return Promise.resolve(true);
    let p = opened.get(projectId);
    if (!p) { p = openOnce(projectId); opened.set(projectId, p); }
    return p;
}

async function openOnce(projectId: string): Promise<boolean> {
    // No IndexedDB at all (a locked-down browser): nothing there to read — the old localStorage copy reads as the
    // fallback, and the first save says loudly that it can't be kept (saveFailureWords).
    if (typeof indexedDB === 'undefined') return true;
    const keys = keysOf(projectId);
    const s = ls();
    let stored: Array<string | undefined>;
    try { stored = await idbGet(keys); }
    catch (e) {
        opened.delete(projectId);   // try again next open
        const words = saveFailureWords(e);
        setProblem(words);
        bell(`Your film's saved timeline could not be read from this computer — reload to try again. ${words}`, 'error', String(e), 'Timeline');
        return false;
    }
    const legacy = keys.map((k) => s?.getItem(k) ?? null);
    // The shots and their clock (keys 2 + 3) travel as a pair, judged by that clock.
    const segsFromLs = legacy[2] != null && (stored[2] == null || (Number(legacy[3]) || 0) > (Number(stored[3]) || 0));
    const moved: string[] = [];
    keys.forEach((k, i) => {
        // Written in this page already (a save beat the open): memory is the newest — leave it.
        if (mem.has(k)) return;
        const fromIdb = stored[i];
        const fromLs = legacy[i];
        if (fromLs == null) { if (fromIdb != null) mem.set(k, fromIdb); return; }
        // Both copies: keep the NEWER (saved-at stamps); a tie keeps IndexedDB's.
        const lsWins = i >= 2 ? segsFromLs : fromIdb == null || stampOf(k, fromLs) > stampOf(k, fromIdb);
        mem.set(k, lsWins ? fromLs : (fromIdb ?? null));
        moved.push(k);
    });
    if (!moved.length) return true;
    // MIGRATE: write the winners, read them back, compare — only then free the localStorage keys.
    try {
        await idbWrite(moved.map((k) => [k, text(k)]));
        const back = await idbGet(moved);
        const bad = moved.filter((k, i) => (back[i] ?? null) !== text(k));
        if (bad.length) throw new Error(`read back differs for ${bad.join(', ')}`);
        for (const k of moved) s?.removeItem(k);
    } catch (e) {
        // The localStorage copy stays (still read as the fallback); next open tries again.
        opened.delete(projectId);
        for (const k of moved) mem.delete(k);
        const words = saveFailureWords(e);
        setProblem(words);
        bell(`Could not move this film's saved timeline to the computer's project storage — your old copy is kept. ${words}`, 'error', String(e), 'Timeline');
    }
    return true;
}

/** Tests only: a fresh page (memory forgotten); unless `keepDisk`, a fresh browser too (IndexedDB emptied). */
export async function __resetProjectData(keepDisk = false): Promise<void> {
    mem.clear(); dirty.clear(); opened.clear();
    if (timer) { clearTimeout(timer); timer = null; }
    setProblem(null);
    if (keepDisk || typeof indexedDB === 'undefined') return;
    const d = await db();
    await new Promise<void>((res, rej) => { const tx = d.transaction(STORE, 'readwrite'); tx.objectStore(STORE).clear(); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
