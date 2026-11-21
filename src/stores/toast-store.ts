/* ═══════════════════════════════════════════════════════════════
   Toast Store — Standalone UI feedback (Slice 7.1)

   Pure UI concern: no persistence, no project lifecycle coupling.
   Extracted as standalone store to eliminate the kitchen-sink pattern.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';

export type ToastType = 'success' | 'info' | 'warning' | 'error';

interface ToastState {
    toastMessage: string | null;
    toastType: ToastType;
}

interface ToastActions {
    showToast: (message: string, type?: ToastType) => void;
    dismissToast: () => void;
}

export type ToastStore = ToastState & ToastActions;

export const useToastStore = create<ToastStore>()((set) => ({
    toastMessage: null,
    toastType: 'success',

    showToast: (message, type = 'success') => {
        // Owner rule 2026-10-21: EVERY notice goes to the Bell, and only there — no corner pop-up.
        try {
            const { useErrorLogStore } = require('@/stores/error-log-store');
            useErrorLogStore.getState().log(message, undefined, undefined, type);
        } catch (e) {
            // The Bell itself is missing: fall back to the old pop-up so the notice is never lost.
            console.warn('[toast-store] the Bell could not take this notice:', message, e);
            set({ toastMessage: message, toastType: type });
        }
    },

    dismissToast: () => set({ toastMessage: null }),
}));
