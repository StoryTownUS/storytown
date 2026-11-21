/* ═══════════════════════════════════════════════════════════════
   Film Check — THE run (one checker, two doors).
   ───────────────────────────────────────────────────────────────
   The Writer's Room / Coverage toolbar button (via useFilmSpellCheck) AND the
   Assistant Director's `runFilmCheck` both call `runFilmCheck` here, so they
   run the SAME request (POST /api/film-spell-check with the user's BYOK key
   bag) and save to the SAME place (localStorage `storytown-filmcheck-<key>`).

   A mounted hook hears every run through `subscribeFilmCheck`, so findings the
   AD fetched show up in the panel + marks without a second run.

   React-free on purpose (the AD calls it from its executor).
   ═══════════════════════════════════════════════════════════════ */

import { fetchAI } from '@/lib/fetchAI';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import type { FilmCheckFinding } from '@/app/api/film-spell-check/route';
import { findingKey } from '@/lib/film-check-marks';
import { bell } from '@/stores/error-log-store';

/** Persisted shape (per project + version) so findings survive a reload without re-running. */
export interface PersistedFilmCheck {
    findings: FilmCheckFinding[];
    /** the exact script the findings were computed from */
    checkedText: string;
    at: number;
    /** phrases the writer chose to keep ("Leave it") — never flagged again */
    left?: string[];
    /** the script was longer than the checker's single pass (added AD-F1; older saves lack it) */
    truncated?: boolean;
}

export interface FilmCheckResult {
    findings: FilmCheckFinding[];
    truncated: boolean;
    /** Set when a NON-forced run was skipped (script unchanged / ran moments ago). Nothing was sent. */
    skipped?: 'unchanged' | 'too-soon';
}

export type FilmCheckEvent =
    | { kind: 'start'; projectKey: string }
    | { kind: 'done'; projectKey: string; findings: FilmCheckFinding[]; truncated: boolean; checkedText: string }
    | { kind: 'error'; projectKey: string; error: string };

/** Thrown when a check is already running on this script — nothing new was sent. */
export class FilmCheckBusyError extends Error {
    constructor() {
        super('Film Check is already running on this script. Wait for it to finish, then read its findings.');
        this.name = 'FilmCheckBusyError';
    }
}

/** Don't auto-run more than once per this window (a forced run bypasses it). */
export const FILM_CHECK_MIN_INTERVAL_MS = 90_000;

/** The key both doors use: `<projectId>:<conceptId>` (findings belong to ONE project's script). */
export function filmCheckProjectKey(projectId: string | number | undefined | null, conceptId: string | number | undefined | null): string | undefined {
    if (projectId === undefined || projectId === null || projectId === '') return undefined;
    return `${projectId}:${conceptId ?? 0}`;
}

export function filmCheckStorageKey(projectKey: string | number | undefined | null): string | null {
    if (projectKey === undefined || projectKey === null || projectKey === '') return null;
    return `storytown-filmcheck-${projectKey}`;
}

function storage(): Storage | null {
    try {
        const ls = (globalThis as { localStorage?: Storage }).localStorage;
        return ls && typeof ls.getItem === 'function' ? ls : null;
    } catch {
        return null; // Node's stub throws without a storage file — there is simply no storage here
    }
}

/** The saved findings for this key, or null (never run / no storage / unreadable). */
export function readSavedFilmCheck(projectKey: string | undefined): PersistedFilmCheck | null {
    const key = filmCheckStorageKey(projectKey);
    const ls = storage();
    if (!key || !ls) return null;
    try {
        const raw = ls.getItem(key);
        if (!raw) return null;
        const p = JSON.parse(raw) as PersistedFilmCheck;
        return p && Array.isArray(p.findings) ? p : null;
    } catch (e) {
        console.warn('[film-check] saved findings could not be read:', e);
        return null;
    }
}

/**
 * Save findings (and the "Leave it" list) under the same key + shape as always.
 * `checkedText` omitted = keep the saved one (Accept/Leave shorten the list, they don't re-check).
 */
export function saveFilmCheck(projectKey: string | undefined, findings: FilmCheckFinding[], opts: { checkedText?: string; left?: Iterable<string>; truncated?: boolean } = {}): void {
    const key = filmCheckStorageKey(projectKey);
    const ls = storage();
    if (!key || !ls) return;
    try {
        const prev = readSavedFilmCheck(projectKey);
        const left = opts.left ? [...opts.left] : (prev?.left ?? []);
        const truncated = opts.truncated ?? prev?.truncated;
        ls.setItem(key, JSON.stringify({
            findings,
            checkedText: opts.checkedText ?? prev?.checkedText ?? lastText.get(key) ?? '',
            at: Date.now(),
            left,
            ...(truncated !== undefined ? { truncated } : {}),
        } satisfies PersistedFilmCheck));
    } catch (e) {
        // quota / disabled storage: the findings are still on screen, they just won't survive a reload
        console.warn('[film-check] findings could not be saved:', e);
    }
}

export function clearSavedFilmCheck(projectKey: string | undefined): void {
    const key = filmCheckStorageKey(projectKey);
    const ls = storage();
    if (!key || !ls) return;
    try { ls.removeItem(key); } catch (e) { console.warn('[film-check] saved findings could not be cleared:', e); }
}

/* ─── tiny subscribe / notify ─── */
const listeners = new Set<(e: FilmCheckEvent) => void>();
export function subscribeFilmCheck(fn: (e: FilmCheckEvent) => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}
function notify(e: FilmCheckEvent): void {
    for (const fn of [...listeners]) {
        try { fn(e); } catch (err) { console.error('[film-check] a listener failed:', err); }
    }
}

/* ─── run state, per script key ─── */
const inFlight = new Set<string>();
const lastText = new Map<string, string>();
const lastRunAt = new Map<string, number>();
const slot = (projectKey: string | undefined) => filmCheckStorageKey(projectKey) ?? '(no project)';

export function isFilmCheckRunning(projectKey: string | undefined): boolean {
    return inFlight.has(slot(projectKey));
}

/** Tests only: forget run state between cases. */
export function _resetFilmCheckRunState(): void {
    inFlight.clear(); lastText.clear(); lastRunAt.clear(); listeners.clear();
}

/**
 * Run Film Check over `scriptText` (the screenplay printout) for this project's script.
 * Same request + same save as the toolbar button always made. Throws the REAL error
 * (the route's own message, or `HTTP <status>`); throws `FilmCheckBusyError` when a
 * check is already running for this key. `force: false` (autosave) skips an unchanged
 * script or a run within 90 s and returns `skipped`.
 * `left` = extra "Leave it" phrases held in memory (a hook with no project to save to).
 */
export async function runFilmCheck(
    projectKey: string | undefined,
    scriptText: string,
    opts: { force?: boolean; left?: Iterable<string> } = {},
): Promise<FilmCheckResult> {
    const s = slot(projectKey);
    if (inFlight.has(s)) throw new FilmCheckBusyError();
    const saved = readSavedFilmCheck(projectKey);
    if (!opts.force) {
        // An autosave with no real edits must NOT fire the AI; nor many tiny saves in a row.
        const prevText = lastText.get(s) ?? saved?.checkedText ?? null;
        if (scriptText === prevText) return { findings: saved?.findings ?? [], truncated: !!saved?.truncated, skipped: 'unchanged' };
        if (Date.now() - (lastRunAt.get(s) ?? 0) < FILM_CHECK_MIN_INTERVAL_MS) {
            return { findings: saved?.findings ?? [], truncated: !!saved?.truncated, skipped: 'too-soon' };
        }
    }
    inFlight.add(s);
    lastRunAt.set(s, Date.now());
    lastText.set(s, scriptText);
    const pk = projectKey ?? '';
    notify({ kind: 'start', projectKey: pk });
    try {
        const res = await fetchAI('/api/film-spell-check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                screenplay: scriptText,
                llmKeys: getLLMKeyBag(),
                brain: getSelectedBrain(),
            }),
        });
        if (!res.ok) {
            const b = await res.json().catch(() => ({}));
            throw new Error(b?.error || `HTTP ${res.status}`);
        }
        const data = await res.json();
        // MONEY-GRID: fetchAI already wrote this run's _usage to the ledger — a second write counted it twice.
        // words the writer chose to keep ("Leave it") are never raised again
        const left = new Set<string>([...(saved?.left ?? []), ...(opts.left ?? [])]);
        const findings = (Array.isArray(data.findings) ? data.findings as FilmCheckFinding[] : [])
            .filter((f) => !left.has(findingKey(f)));
        const truncated = !!data.truncated;
        saveFilmCheck(projectKey, findings, { checkedText: scriptText, left, truncated });
        notify({ kind: 'done', projectKey: pk, findings, truncated, checkedText: scriptText });
        return { findings, truncated };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        notify({ kind: 'error', projectKey: pk, error: message || 'Film Spell-Check failed' });
        // Step 4 (S2): the reason in plain words in the Bell (the panel shows it too; a closed panel showed nothing).
        bell(`Film Check could not run: ${message || 'the writing model gave no reason'}.`, 'error', undefined, 'film-check');
        throw err instanceof Error ? err : new Error(message);
    } finally {
        inFlight.delete(s);
    }
}
