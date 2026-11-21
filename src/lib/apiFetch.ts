/**
 * apiFetch — Drop-in replacement for fetch() that handles errors consistently.
 *
 * Features:
 * - Throws on non-OK responses with the server's error message
 * - Automatically surfaces errors as toasts via appToast
 * - Logs errors to the ErrorLogStore for review
 * - Returns typed JSON data
 * - Optional silent mode (no toast, just throw)
 *
 * Usage:
 *   const data = await apiFetch('/api/generate-image', {
 *     method: 'POST',
 *     body: JSON.stringify({ prompt: '...' }),
 *   });
 *
 *   // Or silent (no toast — caller handles display):
 *   const data = await apiFetch('/api/providers', { silent: true });
 */

import { appToast } from '@/hooks/use-app-toast';
import { useProjectStore } from '@/stores/project-store';

export interface ApiFetchOptions extends RequestInit {
    /** If true, don't show a toast on error — caller handles it */
    silent?: boolean;
    /** Human-readable label for the operation (used in error messages) */
    label?: string;
}

export class ApiError extends Error {
    status: number;
    detail?: string;

    constructor(message: string, status: number, detail?: string) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.detail = detail;
    }
}

/**
 * Fetch wrapper that surfaces API errors to the user.
 * Returns the parsed JSON body on success.
 * Throws ApiError on failure (after showing toast unless silent).
 */
export async function apiFetch<T = any>(
    url: string,
    options: ApiFetchOptions = {},
): Promise<T> {
    const { silent, label, ...fetchOptions } = options;

    // Default headers
    if (!fetchOptions.headers) {
        fetchOptions.headers = {};
    }
    if (fetchOptions.body && typeof fetchOptions.body === 'string') {
        (fetchOptions.headers as Record<string, string>)['Content-Type'] =
            (fetchOptions.headers as Record<string, string>)['Content-Type'] || 'application/json';
    }

    // Inject active project ID for usage tracking (zero-touch for handlers)
    try {
        const projectId = useProjectStore.getState().project?.id;
        if (projectId) {
            (fetchOptions.headers as Record<string, string>)['x-project-id'] =
                (fetchOptions.headers as Record<string, string>)['x-project-id'] || projectId;
        }
    } catch { /* non-fatal — store may not be initialized */ }

    const operationLabel = label || humanizeUrl(url);

    try {
        const res = await fetch(url, fetchOptions);

        // Try to parse JSON regardless of status
        let data: any;
        try {
            data = await res.json();
        } catch {
            // Non-JSON response
            if (!res.ok) {
                const errMsg = `${operationLabel} failed (${res.status})`;
                if (!silent) {
                    appToast.error(errMsg, res.statusText, operationLabel);
                }
                throw new ApiError(errMsg, res.status, res.statusText);
            }
            // OK response but not JSON — return an empty object
            return {} as T;
        }

        if (!res.ok) {
            // ── Rate limit: transient 429, no timing hints ──
            if (res.status === 429) {
                const errMsg = 'Slow down.';
                if (!silent) {
                    appToast.error(errMsg, undefined, operationLabel);
                }
                throw new ApiError(errMsg, 429);
            }

            const serverError = data?.error || data?.message || res.statusText || 'Unknown error';
            const errMsg = `${operationLabel}: ${serverError}`;
            if (!silent) {
                appToast.error(errMsg, undefined, operationLabel);
            }
            throw new ApiError(errMsg, res.status, serverError);
        }

        return data as T;
    } catch (err) {
        // Rethrow ApiErrors (already handled above)
        if (err instanceof ApiError) throw err;

        // Network errors (offline, CORS, DNS, etc.)
        const netMsg = err instanceof Error ? err.message : 'Network error';
        const errMsg = `${operationLabel}: ${netMsg}`;
        if (!silent) {
            appToast.error(errMsg, 'Check your internet connection', operationLabel);
        }
        throw new ApiError(errMsg, 0, netMsg);
    }
}

/**
 * Convert API URL to a human-readable label.
 * /api/generate-image → "Generate Image"
 * /api/bible-auto-roll → "Bible Auto Roll"
 */
function humanizeUrl(url: string): string {
    const path = url.replace(/^\/api\//, '').split('?')[0];
    return path
        .split(/[-/]/)
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
}
