'use client';

import { useEffect } from 'react';
import { I18nProvider } from '@/lib/i18n';
import { AuthProvider } from '@/lib/auth';
import { useErrorLogStore } from '@/stores/error-log-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { syncPersonaDirectingStyle } from '@/lib/assistant-director/ad-persona-presets';
import { installApiAuthFetch } from '@/lib/api-auth-fetch';
import { installErrorReporter } from '@/lib/reports/auto-errors';
import AppEventsHost from '@/lib/app-events/AppEventsHost';
import ProGiftNotice from '@/components/ProGiftNotice';
import PersonalAccountGate from '@/components/personal-account/PersonalAccountGate';

// Before any component fetches: every call to our own /api/* carries the login token (server gate needs it).
if (typeof window !== 'undefined') installApiAuthFetch();

export default function Providers({ children }: { children: React.ReactNode }) {
    // Global error capture — the Error Log is meant to hold EVERY error (owner). Anything
    // that throws uncaught, or a promise that rejects unhandled, lands here. Surfaced
    // errors additionally route through appToast.error() (which also logs). Together this
    // makes the panel the single place to review failures.
    useEffect(() => {
        const onError = (e: ErrorEvent) => {
            // Skip resource-load errors (img/script failing to load) — only real JS errors.
            if (e.target && e.target !== window) return;
            const msg = e.message || (e.error instanceof Error ? e.error.message : 'Uncaught error');
            useErrorLogStore.getState().log(msg, e.error instanceof Error ? e.error.stack : undefined, 'Uncaught');
        };
        const onRejection = (e: PromiseRejectionEvent) => {
            const r = e.reason;
            const msg = r instanceof Error ? r.message : (typeof r === 'string' ? r : 'Unhandled promise rejection');
            useErrorLogStore.getState().log(msg, r instanceof Error ? r.stack : undefined, 'Unhandled promise');
        };
        window.addEventListener('error', onError, true);
        window.addEventListener('unhandledrejection', onRejection);
        return () => {
            window.removeEventListener('error', onError, true);
            window.removeEventListener('unhandledrejection', onRejection);
        };
    }, []);

    // REPORTS-B1: automatic error reports → Discord (idempotent; reads the error log above; obeys the setting).
    useEffect(() => { installErrorReporter(); }, []);

    // t_0d499d29: the AD picked in Settings directs. pipeline-ui-store's directing style is not persisted
    // (a reload = 'classical'), so once the AD settings have rehydrated, the picked AD's style is set
    // through the shot list's own setter. Project loads re-apply it themselves (see activePersonaDirectingStyle).
    useEffect(() => {
        if (useADSettingsStore.persist.hasHydrated()) syncPersonaDirectingStyle();
        return useADSettingsStore.persist.onFinishHydration(() => { syncPersonaDirectingStyle(); });
    }, []);

    // Project rule: all media must be exported through our download path (unique,
    // project-related names for NLE sync) — so block the browser's right-click "save
    // image/video as…" on <img>/<video>. Text fields keep their native menu (spellcheck).
    useEffect(() => {
        const onCtx = (e: MouseEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === 'IMG' || t.tagName === 'VIDEO')) e.preventDefault();
        };
        document.addEventListener('contextmenu', onCtx);
        return () => document.removeEventListener('contextmenu', onCtx);
    }, []);

    return (
        <I18nProvider>
            <AuthProvider>
                {/* Personal copy only: the one free Story Town sign-in at first launch (never again after). */}
                <PersonalAccountGate>{children}</PersonalAccountGate>
                {/* GIVE PRO: the one-time "Storytown gave you Pro" notice (once per gift, after sign-in). */}
                <ProGiftNotice />
                {/* app-events: what the app does, for recorded accounts only (the server decides who). Draws nothing. */}
                <AppEventsHost />
            </AuthProvider>
        </I18nProvider>
    );
}
