/* ═══════════════════════════════════════════════════════════════
   reports/auto-errors — automatic error reports → POST /api/report → #app-errors.
   installErrorReporter() is called ONCE from src/app/Providers.tsx. It SUBSCRIBES to
   useErrorLogStore (every uncaught error, unhandled rejection and red toast.error
   already lands there) and sends, for each NEW 'error' entry and each time an
   existing entry's count goes up:
     { kind:'error', message: scrubText(msg), stackTop: stackTop(detail), source, context }
   Nothing else — never `detail` past the stack top, never script text, pictures or keys.
   Guards: the setting (editor-prefs sendErrorReports), a loop guard (the reporter's own
   failures are never reported), and a tab-wide cap of 20 sends / minute.
   ═══════════════════════════════════════════════════════════════ */

import { useErrorLogStore, kindOf, type ErrorLogEntry } from '@/stores/error-log-store';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { REPORT_LIMITS, type ErrorReportBody } from './contract';
import { scrubText, stackTop } from './scrub';
import { postReport, reportContext } from './client';

export const AUTO_REPORT_CAP_PER_MIN = 20;
const MINUTE_MS = 60_000;
/** Marker on the reporter's own failures, so if one ever reaches the error log it is not re-sent. */
export const REPORTER_TAG = '[error-reporter]';

let unsubscribe: (() => void) | null = null;
let sendTimes: number[] = [];
let warnedOwnFailure = false;
let warnedCap = false;

/** Is this entry one the reporter itself caused? (loop guard) */
function isOwn(e: Pick<ErrorLogEntry, 'message' | 'detail' | 'source'>): boolean {
    return (
        e.source === 'error-reporter' ||
        (e.message ?? '').includes(REPORTER_TAG) ||
        (e.detail ?? '').includes(REPORTER_TAG) ||
        (e.detail ?? '').includes('reports/auto-errors')
    );
}

function underCap(now: number): boolean {
    sendTimes = sendTimes.filter((t) => now - t < MINUTE_MS);
    if (sendTimes.length >= AUTO_REPORT_CAP_PER_MIN) {
        if (!warnedCap) {
            warnedCap = true;
            console.warn(`${REPORTER_TAG} more than ${AUTO_REPORT_CAP_PER_MIN} errors in a minute — not sending the rest this minute.`);
        }
        return false;
    }
    warnedCap = false;
    sendTimes.push(now);
    return true;
}

function send(entry: ErrorLogEntry): void {
    if (!useEditorPrefsStore.getState().sendErrorReports) return;
    if (isOwn(entry)) return;
    if (!underCap(Date.now())) return;
    const st = stackTop(entry.detail, REPORT_LIMITS.stackLines);
    const body: ErrorReportBody = {
        kind: 'error',
        message: scrubText(entry.message || 'Unknown error', REPORT_LIMITS.errorMessageChars),
        context: reportContext(),
    };
    if (st) body.stackTop = st;
    if (entry.source) body.source = entry.source;
    // THE ONE ALLOWED QUIET PATH: an AUTOMATIC report runs in the background — the user didn't ask
    // for it — so a failed send is console.warn only (once per tab), never a toast and never the
    // error log (that would report itself in a loop). User-initiated reports (sendBugReport) stay loud.
    postReport(body).catch((err: unknown) => {
        if (warnedOwnFailure) return;
        warnedOwnFailure = true;
        const why = err instanceof Error ? err.message : String(err);
        console.warn(`${REPORTER_TAG} couldn't send an automatic error report: ${why}`);
    });
}

/** Diff two entry lists: entries that are new, or whose count went up. Identity by id. */
export function changedErrorEntries(next: ErrorLogEntry[], prev: ErrorLogEntry[]): ErrorLogEntry[] {
    const before = new Map(prev.map((e) => [e.id, e.count ?? 1]));
    const out: ErrorLogEntry[] = [];
    for (const e of next) {
        if (kindOf(e) !== 'error') continue;
        const was = before.get(e.id);
        if (was === undefined || (e.count ?? 1) > was) out.push(e);
    }
    return out;
}

/** Start reporting. Idempotent: a second call does nothing. Returns the stop function. */
export function installErrorReporter(): () => void {
    if (unsubscribe) return unsubscribe;
    // Only entries that arrive AFTER install — the persisted log from earlier sessions is not re-sent.
    const unsub = useErrorLogStore.subscribe((state, prevState) => {
        if (state.entries === prevState.entries) return;
        // The log loading back from localStorage is not news: persist sets hasHydrated only AFTER its set().
        // (`persist` is absent when there is no storage at all — then nothing is ever rehydrated.)
        const persistApi = (useErrorLogStore as { persist?: { hasHydrated?: () => boolean } }).persist;
        if (persistApi?.hasHydrated && !persistApi.hasHydrated()) return;
        // Oldest first, so the Discord order matches what happened.
        for (const e of changedErrorEntries(state.entries, prevState.entries).reverse()) send(e);
    });
    unsubscribe = () => {
        unsub();
        unsubscribe = null;
    };
    return unsubscribe;
}

/** Tests only: forget all state between cases. */
export function __resetErrorReporterForTests(): void {
    if (unsubscribe) unsubscribe();
    unsubscribe = null;
    sendTimes = [];
    warnedOwnFailure = false;
    warnedCap = false;
}
