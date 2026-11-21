/**
 * Sonner → Bell. Owner rule (2026-10-21): "All notifications go to the bell." No pop-up boxes.
 *
 * Every sonner call in the app (toast.error / warning / info / success / message / loading /
 * promise) is rerouted here: it writes a line in the Bell and shows NO corner pop-up.
 * Import this module once (done in components/ui/sonner.tsx) to activate it.
 *
 * Bare `toast("...")` (the callable itself) can't be patched; nobody in src uses it — use
 * `bell()` from '@/stores/error-log-store' or toast.info instead.
 */
import { toast as sonnerToast } from 'sonner';
import { useErrorLogStore, type BellKind } from '@/stores/error-log-store';

type Opts = { description?: unknown; id?: string | number } | undefined;

let _n = 0;

function toText(message: unknown, fallback: string): string {
    if (typeof message === 'string') return message;
    if (typeof message === 'number') return String(message);
    return fallback;
}

function toBell(kind: BellKind, fallback: string) {
    return (message: unknown, options?: Opts): string | number => {
        const detail = options?.description != null && typeof options.description !== 'function'
            ? String(options.description) : undefined;
        try {
            useErrorLogStore.getState().log(toText(message, fallback), detail, undefined, kind);
        } catch (e) {
            // Never silent: if the Bell itself is broken, say so in the console.
            console.warn('[sonner-logger] the Bell could not take this notice:', message, e);
        }
        return options?.id ?? `bell-${++_n}`;
    };
}

export const loggedError = toBell('error', 'Error');
export const loggedWarning = toBell('warning', 'Warning');
export const loggedInfo = toBell('info', 'Notice');
export const loggedSuccess = toBell('success', 'Done');
/** "X is working…" — goes to the Bell as an info line; the finish line follows it. */
export const loggedLoading = toBell('info', 'Working…');

type PromiseMsgs<T> = {
    loading?: string;
    success?: string | ((v: T) => string);
    error?: string | ((e: unknown) => string);
};

export function loggedPromise<T>(p: Promise<T> | (() => Promise<T>), msgs: PromiseMsgs<T>) {
    const run = typeof p === 'function' ? p() : p;
    if (msgs.loading) loggedLoading(msgs.loading);
    run.then(
        (v) => { if (msgs.success) loggedSuccess(typeof msgs.success === 'function' ? msgs.success(v) : msgs.success); },
        (e) => {
            const m = typeof msgs.error === 'function' ? msgs.error(e) : msgs.error;
            loggedError(m ?? (e instanceof Error ? e.message : String(e)));
        },
    );
    return { unwrap: () => run };
}

export const loggedToast = {
    ...sonnerToast,
    error: loggedError,
    warning: loggedWarning,
    info: loggedInfo,
    success: loggedSuccess,
    message: loggedInfo,
    loading: loggedLoading,
    promise: loggedPromise,
};

// Side-effect: patch sonner's shared toast object so EVERY `import { toast } from 'sonner'`
// in the app lands in the Bell instead of a pop-up.
if (typeof window !== 'undefined') {
    const t = sonnerToast as any;
    t.error = loggedError;
    t.warning = loggedWarning;
    t.info = loggedInfo;
    t.success = loggedSuccess;
    t.message = loggedInfo;
    t.loading = loggedLoading;
    t.promise = loggedPromise;
}
