/**
 * Persistent error log store — captures every error that surfaces
 * through appToast.error() or toast.error() so users can review what failed.
 *
 * Persists to localStorage (last 200 entries — raised from 100 in v1.88) so the Bell survives refresh.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SettingsTab } from '@/lib/settings-tabs';

/** Owner rule (2026-10-21): the Bell is THE one place for every notice — errors, warnings,
 *  info, successes, saves and loads. No separate corner pop-ups. */
export type BellKind = 'error' | 'warning' | 'info' | 'success';

export interface ErrorLogEntry {
    id: string;
    timestamp: number;
    message: string;
    detail?: string;
    source?: string;      // e.g. 'VPB', 'Bible Studio', 'Provider', etc.
    kind?: BellKind;      // missing on old entries → read from source ('warning') else error
    count?: number;       // same notice repeated back-to-back (autosaves) → one line, counted
    /** A GPU job this line is about (job-status id) — the Bell row shows "Cancel this job" while it runs (gpu-cancel.ts). */
    jobId?: string;
    /** H10/KF-17 (2026-11-17): the project open when the line was posted; APP_WIDE when none was (or the line is about
     *  the whole app). Missing = an old saved line from before → shown once under "Earlier (other projects)", never to the AD. */
    projectId?: string;
    /** KR-3: the state the line named is fixed now (bell-recheck) — shown struck through, never handed to the AD. */
    resolved?: boolean;
    /** AD-FIX L1 (owner 2026-11-17): the line's button opens Settings on this tab ("see Settings → Usage"). */
    opens?: SettingsTab;
    read: boolean;
}

/** The projectId of a line that belongs to no one project (posted with no project open, or app-wide by its source). */
export const APP_WIDE = 'app';
/** Who is open now — set by project-store (a getter, so this file never imports the project store: no cycle). */
let openProject: () => string | null | undefined = () => null;
export function setBellProjectSource(fn: () => string | null | undefined): void { openProject = fn; }
export const bellProjectNow = (): string => openProject() || APP_WIDE;

/** The Bell for ONE project (pure): this project's lines + app-wide ones; old lines with no project id = `earlier`.
 *  Other projects' lines are in neither list. */
export function bellFor(entries: readonly ErrorLogEntry[], projectId: string): { mine: ErrorLogEntry[]; earlier: ErrorLogEntry[] } {
    return {
        mine: entries.filter((e) => e.projectId === projectId || e.projectId === APP_WIDE),
        earlier: entries.filter((e) => e.projectId === undefined),
    };
}
/** What the AD may be handed: the open project's + app-wide lines, never resolved, never an old unlabeled one. */
export function bellForAD(entries: readonly ErrorLogEntry[], projectId: string = bellProjectNow()): ErrorLogEntry[] {
    return bellFor(entries, projectId).mine.filter((e) => !e.resolved);
}

export const kindOf = (e: Pick<ErrorLogEntry, 'kind' | 'source'>): BellKind =>
    e.kind ?? (e.source === 'warning' ? 'warning' : 'error');

/** A repeat of the newest line within this window folds into it instead of a new line. */
const FOLD_MS = 10 * 60_000;
/** Green / blue glow on the bell icon after a success / info notice, then it fades (owner 2026-11-14). */
export const BELL_FLASH_MS = 2_000;

/** What the bell ICON shows (owner rule 2026-11-14 — the icon is the signal, no count for everything):
 *  red = unread errors (stays, with their count) > amber = an unread warning (stays, no number) >
 *  a ~2 s green/blue flash after a success/info > nothing. Opening the Bell marks all read → clears the stay-colours. */
export interface BellLook { tone: BellKind | null; errors: number; label: string }
export function bellLook(entries: ErrorLogEntry[], flash: BellFlash | null, now = Date.now()): BellLook {
    const unread = entries.filter((e) => !e.read);
    const errors = unread.filter((e) => kindOf(e) === 'error').length;
    if (errors) return { tone: 'error', errors, label: `Notifications — ${errors} error${errors > 1 ? 's' : ''}` };
    if (unread.some((e) => kindOf(e) === 'warning')) return { tone: 'warning', errors: 0, label: 'Notifications — a warning' };
    if (flash && now - flash.at < BELL_FLASH_MS) return { tone: flash.kind, errors: 0, label: `Notifications — ${flash.kind === 'success' ? 'done' : 'a notice'}` };
    return { tone: null, errors: 0, label: 'Notifications' };
}
export interface BellFlash { kind: 'success' | 'info'; at: number }

interface ErrorLogState {
    entries: ErrorLogEntry[];
    unreadCount: number;
    isOpen: boolean;
    /** The last success/info notice (not saved): the icon glows its colour for BELL_FLASH_MS. */
    flash: BellFlash | null;

    /** Add an error to the log */
    log: (message: string, detail?: string, source?: string, kind?: BellKind, jobId?: string, opens?: SettingsTab) => void;
    /** KR-3: these lines' state is fixed now (bell-recheck). */
    markResolved: (ids: readonly string[]) => void;
    /** Mark all as read */
    markAllRead: () => void;
    /** Clear all entries */
    clearAll: () => void;
    /** Toggle panel visibility */
    setOpen: (open: boolean) => void;
}

export const useErrorLogStore = create<ErrorLogState>()(
    persist(
        (set, get) => ({
            entries: [],
            unreadCount: 0,
            isOpen: false,
            flash: null,

            log: (message, detail, source, kind, jobId, opens) => {
                const k: BellKind = kind ?? (source === 'warning' ? 'warning' : 'error');
                const now = Date.now();
                if (k === 'success' || k === 'info') set({ flash: { kind: k, at: now } });
                const projectId = bellProjectNow();
                const top = get().entries[0];
                if (top && top.message === message && top.projectId === projectId && kindOf(top) === k && now - top.timestamp < FOLD_MS) {
                    // Same notice again: one line, newest time, counted — and unread again (a repeated error re-lights red).
                    set((s) => ({
                        entries: [{ ...top, timestamp: now, detail: detail ?? top.detail, count: (top.count ?? 1) + 1, read: false, resolved: false }, ...s.entries.slice(1)],
                        unreadCount: s.unreadCount + (top.read ? 1 : 0),
                    }));
                    return;
                }
                const entry: ErrorLogEntry = {
                    id: `err-${now}-${Math.random().toString(36).slice(2, 6)}`,
                    timestamp: now,
                    message,
                    detail,
                    source: source === 'warning' ? undefined : source,
                    kind: k,
                    ...(jobId ? { jobId } : {}),
                    ...(opens ? { opens } : {}),
                    projectId,
                    read: false,
                };
                set((s) => ({
                    entries: [entry, ...s.entries].slice(0, 200), // keep last 200
                    unreadCount: s.unreadCount + 1,
                }));
            },

            markResolved: (ids) => {
                if (!ids.length) return;
                const set1 = new Set(ids);
                set((s) => ({ entries: s.entries.map((e) => (set1.has(e.id) ? { ...e, resolved: true } : e)) }));
            },

            markAllRead: () =>
                set((s) => ({
                    entries: s.entries.map((e) => ({ ...e, read: true })),
                    unreadCount: 0,
                })),

            clearAll: () => set({ entries: [], unreadCount: 0 }),

            setOpen: (open) => {
                set({ isOpen: open });
                // Auto-mark as read when opening
                if (open) get().markAllRead();
            },
        }),
        {
            name: 'st:error-log',
            partialize: (state) => ({
                entries: state.entries,
                unreadCount: state.unreadCount,
            }),
        },
    ),
);

/** One call for any notice from anywhere (plain code, no React needed). */
export function bell(message: string, kind: BellKind = 'info', detail?: string, source?: string, jobId?: string, opens?: SettingsTab): void {
    useErrorLogStore.getState().log(message, detail, source, kind, jobId, opens);
}

/* ONE FEED, TWO READERS (owner 2026-11-14): every NEW red in the Bell is also said ONCE in the AD's chat — the same
   words, an app line (no AI call). A red that only repeats (folds into its line) is not new. Expected GPU auto-stops
   (amber) are posted by cloud-gpu `announceGpuEnd` through `sayInADChat`. The AD's state report reads this store too
   (ad-state-report `happeningNowLines`). */
export function newReds(prev: readonly ErrorLogEntry[], next: readonly ErrorLogEntry[], since: number): ErrorLogEntry[] {
    const had = new Set(prev.map((e) => e.id));
    return next.filter((e) => !had.has(e.id) && kindOf(e) === 'error' && e.timestamp >= since);
}
export function sayInADChat(line: string): void {
    void import('@/stores/ad-conversation-store')
        .then(({ useADConversationStore }) => useADConversationStore.getState().addTurn({ role: 'assistant', content: '', step: line, appLine: true }))
        .catch((e) => console.error('[bell] could not post the line in the AD chat:', line, e));
}
if (typeof window !== 'undefined') {
    const since = Date.now(); // reds kept from an earlier session are not new
    useErrorLogStore.subscribe((s, p) => {
        if (s.entries !== p.entries) for (const e of newReds(p.entries, s.entries, since).reverse()) sayInADChat(e.message);
    });
}
