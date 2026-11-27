/* ═══════════════════════════════════════════════════════════════
   Screenplay alarm — every screenplay protection event is LOUD:
   the bell (error log) first, then a plain-English toast.
   the owner's rule: nothing fails in silence.
   ═══════════════════════════════════════════════════════════════ */

import { useErrorLogStore } from '@/stores/error-log-store';

const SOURCE = 'Screenplay';

/** Something was stopped or went wrong with the screenplay. Bell + red toast. */
export function screenplayAlarm(message: string, detail?: string): void {
    useErrorLogStore.getState().log(message, detail, SOURCE);
    console.error(`[screenplay] ${message}${detail ? ` — ${detail}` : ''}`);
    showToast('error', message, detail);
}

/** Something the writer should look at (not an error). Bell + orange toast. */
export function screenplayNotice(message: string, detail?: string): void {
    useErrorLogStore.getState().log(message, detail, 'warning');
    console.warn(`[screenplay] ${message}${detail ? ` — ${detail}` : ''}`);
    showToast('warning', message, detail);
}

function showToast(kind: 'error' | 'warning', message: string, detail?: string): void {
    // Server / test environments have no toaster; the bell entry above is already recorded.
    if (typeof window === 'undefined') return;
    void import('sonner').then(({ toast }) => {
        if (kind === 'error') toast.error(message, { description: detail, duration: 10000 });
        else toast.warning(message, { description: detail, duration: 8000 });
    });
}
