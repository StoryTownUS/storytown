/**
 * Global imperative toast — works from any hook, component, or callback.
 *
 * Uses Sonner (already mounted in layout.tsx).
 * Prefer this over toast-store.showToast() for non-wizard contexts
 * (Bible Studio, VPB, Lightbox, etc.)
 *
 * Every error() and warning() call is automatically captured in the ErrorLog store
 * via the sonner-logger wrapper, so users can review past failures from the header panel.
 */
import { useCallback } from 'react';
import { toast } from 'sonner';
// sonner-logger is activated in sonner.tsx and patches toast.error/warning globally

export { toast };

/** Convenience wrappers with consistent defaults */
export const appToast = {
  /** Green checkmark. Same optional (message, detail, source) shape as error();
   *  source is display-only here (no ErrorLog for successes). */
  success: (message: string, detail?: string, _source?: string) =>
    toast.success(message, { description: detail, duration: 3000 }),

  /** Red X — stays longer so user can read.
   *  Logged to ErrorLog store by sonner-logger wrapper. */
  error: (message: string, detail?: string, _source?: string) => {
    // Logging handled by sonner-logger wrapper (avoids double-logging)
    return toast.error(message, {
      description: detail,
      duration: 8000,
    });
  },

  /** Orange triangle — logged to ErrorLog store by sonner-logger wrapper */
  warning: (message: string, _source?: string) => {
    // Logging handled by sonner-logger wrapper
    return toast.warning(message, { duration: 5000 });
  },

  /** Blue info */
  info: (message: string) => toast.info(message, { duration: 3000 }),

  /** Promise-based: shows loading → success/error automatically */
  promise: <T>(
    promise: Promise<T>,
    messages: { loading: string; success: string; error: string },
  ) => toast.promise(promise, messages),
};

/**
 * useToast — Guaranteed toast function for components.
 *
 * Accepts the optional `onToast` callback prop that many components use.
 * If `onToast` is defined, uses it. Otherwise, falls back to `appToast`
 * so errors are ALWAYS surfaced to the user.
 *
 * Usage:
 *   const notify = useToast(onToast);
 *   notify('Something failed', 'error');  // always works, never swallowed
 */
export function useToast(
  onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void,
) {
  return useCallback(
    (message: string, type: 'success' | 'info' | 'warning' | 'error') => {
      if (onToast) {
        onToast(message, type);
      } else {
        // Fallback to global toast — errors are NEVER silenced
        switch (type) {
          case 'error':
            appToast.error(message);
            break;
          case 'warning':
            appToast.warning(message);
            break;
          case 'success':
            appToast.success(message);
            break;
          case 'info':
            appToast.info(message);
            break;
        }
      }
    },
    [onToast],
  );
}

