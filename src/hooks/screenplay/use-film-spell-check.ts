/* ═══════════════════════════════════════════════════════════════
   useFilmSpellCheck — client hook for the AI shootability pass.
   The run lives in @/lib/film-check-run (POST /api/film-spell-check with
   the user's BYOK key bag) — the SAME run the Assistant Director calls.
   Deterministic word-squiggles are handled separately in the editor;
   this hook is ONLY the deep AI "unshootable idea" pass, triggered
   manually (toolbar button) or on save (debounced).
   Linter: it returns findings; it never edits the script.
   ═══════════════════════════════════════════════════════════════ */

import { useState, useCallback, useRef, useEffect } from 'react';
import type { FilmCheckFinding } from '@/app/api/film-spell-check/route';
import { findingKey } from '@/lib/film-check-marks';
import {
    runFilmCheck, FilmCheckBusyError, readSavedFilmCheck, saveFilmCheck, clearSavedFilmCheck,
    subscribeFilmCheck, isFilmCheckRunning,
} from '@/lib/film-check-run';

export type FilmCheckStatus = 'idle' | 'running' | 'done' | 'error';

export interface UseFilmSpellCheck {
    status: FilmCheckStatus;
    findings: FilmCheckFinding[];
    error: string | null;
    /** True when the script was longer than the checker's single-pass cap (~25 pages). */
    truncated: boolean;
    /** Ran at least once this session (so the panel can distinguish "0 found" from "not run"). */
    hasRun: boolean;
    /** Run the AI pass over the given screenplay text. */
    run: (screenplay: string, opts?: { force?: boolean }) => Promise<void>;
    /** Remove a single finding (e.g. after the user Accepts/applies its fix). */
    dismiss: (index: number) => void;
    /** "Leave it": the writer keeps these words. Removed now AND never flagged again on later checks. */
    leave: (index: number) => void;
    clear: () => void;
}

/**
 * @param projectId  keys the persisted findings (`<projectId>:<conceptId>`) so a reload restores them
 *                   instead of showing nothing (and instead of forcing a re-run). This hook also
 *                   hears runs started elsewhere for the same script (the AD) and shows them.
 */
export function useFilmSpellCheck(projectId?: string | number): UseFilmSpellCheck {
    const projectKey = projectId === undefined || projectId === null || projectId === '' ? undefined : String(projectId);
    const [status, setStatus] = useState<FilmCheckStatus>('idle');
    const [findings, setFindings] = useState<FilmCheckFinding[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [truncated, setTruncated] = useState(false);
    const [hasRun, setHasRun] = useState(false);
    // "Leave it" choices (normalized quotes), persisted with the findings.
    const leftRef = useRef<Set<string>>(new Set());

    // ── Restore persisted findings on mount / project change ──
    // So a page reload shows the last results immediately, and an unchanged
    // script won't re-fire the AI (the run reads the saved checkedText).
    useEffect(() => {
        if (!projectKey) return;
        const running = isFilmCheckRunning(projectKey);
        const p = readSavedFilmCheck(projectKey);
        if (!p) { setFindings([]); setHasRun(false); setStatus(running ? 'running' : 'idle'); leftRef.current = new Set(); return; }
        leftRef.current = new Set(Array.isArray(p.left) ? p.left : []);
        setFindings(p.findings);
        setTruncated(!!p.truncated);
        setHasRun(true);
        setStatus(running ? 'running' : 'done');
    }, [projectKey]);

    // ── Hear every run on THIS script, wherever it started (the button or the AD) ──
    useEffect(() => subscribeFilmCheck((e) => {
        if (e.projectKey !== (projectKey ?? '')) return;
        if (e.kind === 'start') { setStatus('running'); setError(null); return; }
        if (e.kind === 'done') {
            setFindings(e.findings.filter((f) => !leftRef.current.has(findingKey(f))));
            setTruncated(e.truncated);
            setStatus('done');
            setHasRun(true);
            return;
        }
        // Loud error — surface it, never swallow behind a clean state.
        setError(e.error);
        setStatus('error');
        setHasRun(true);
    }), [projectKey]);

    const run = useCallback(async (screenplay: string, opts?: { force?: boolean }) => {
        // Guard against overlapping runs (save + manual click racing, or the AD's run).
        if (isFilmCheckRunning(projectKey)) return;
        if (!screenplay || !screenplay.trim()) {
            setFindings([]);
            setStatus('done');
            setHasRun(true);
            return;
        }
        try {
            const r = await runFilmCheck(projectKey, screenplay, { force: opts?.force ?? false, left: leftRef.current });
            if (r.skipped) return; // autosave with nothing new — no AI call was made
            // (the listener above already set these; set them here too so this door never depends on it)
            setFindings(r.findings);
            setTruncated(r.truncated);
            setStatus('done');
            setHasRun(true);
        } catch (err) {
            if (err instanceof FilmCheckBusyError) return;
            // Loud error — surface it, never swallow behind a clean state.
            setError(err instanceof Error ? err.message : 'Film Spell-Check failed');
            setStatus('error');
            setHasRun(true);
        }
    }, [projectKey]);

    const clear = useCallback(() => {
        setFindings([]);
        setError(null);
        setStatus('idle');
        clearSavedFilmCheck(projectKey);
    }, [projectKey]);

    // Remove one finding (after Accept/apply) and re-persist the shorter list so
    // the accepted card doesn't reappear on reload. We keep `checkedText` as-is:
    // the script has changed, but we do NOT want an unrelated re-run just because
    // a fix was applied — the next real save will re-check.
    const dismiss = useCallback((index: number) => {
        setFindings(prev => {
            const next = prev.filter((_, i) => i !== index);
            saveFilmCheck(projectKey, next, { left: leftRef.current });
            return next;
        });
    }, [projectKey]);

    const leave = useCallback((index: number) => {
        setFindings(prev => {
            const f = prev[index];
            if (f) leftRef.current.add(findingKey(f));
            const next = prev.filter((_, i) => i !== index);
            saveFilmCheck(projectKey, next, { left: leftRef.current });
            return next;
        });
    }, [projectKey]);

    return { status, findings, error, truncated, hasRun, run, dismiss, leave, clear };
}
