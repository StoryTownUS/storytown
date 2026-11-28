'use client';

import React from 'react';
import posthog from 'posthog-js';
import { PostHogProvider as PHProvider } from 'posthog-js/react';

/* ═══════════════════════════════════════════════════════════════
   PostHog Analytics — initialization with graceful error handling.

   If the API key is invalid or the project is disabled, PostHog
   will silently degrade instead of flooding the console with 401s.
   ═══════════════════════════════════════════════════════════════ */

let posthogReady = false;
let _posthogErrorCount = 0;

/* open-speed (owner GO 2026-11-13): the session RECORDER walked the whole DOM of a big film at open (~1.5 s of a
   1000-clip open) — it now starts only after the app is interactive: page loaded, then RECORDER_QUIET_MS with no
   long task (>50 ms), then an idle callback (capped at RECORDER_MAX_WAIT_MS; browsers without long-task timing go
   straight to the idle callback). It never snapshots the canvas / timeline insides (`RECORDER_BLOCK`: replay shows a
   same-size placeholder; privacy + speed). Error/exception capture, pageviews and autocapture are untouched. */
// BYOK (2026-11-27): key boxes are NEVER recorded, even when "show key" turns them into plain text.
export const RECORDER_BLOCK = '.react-flow, [data-st-timeline-tracks], .provider-card__key-input, input[type="password"]';
export const RECORDER_QUIET_MS = 2_000;
export const RECORDER_MAX_WAIT_MS = 30_000;
export function startRecorderWhenIdle(start: () => void, win: Window = window): void {
    type W = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; PerformanceObserver?: typeof PerformanceObserver };
    const w = win as W;
    const idle = () => { if (w.requestIdleCallback) w.requestIdleCallback(start, { timeout: 2_000 }); else w.setTimeout(start, 0); };
    const whenQuiet = () => {
        const PO = w.PerformanceObserver;
        if (!PO?.supportedEntryTypes?.includes('longtask')) { idle(); return; }
        const t0 = w.performance.now();
        let lastLong = t0;
        const po = new PO(list => { for (const e of list.getEntries()) lastLong = Math.max(lastLong, e.startTime + e.duration); });
        po.observe({ type: 'longtask', buffered: true });
        const check = () => {
            const now = w.performance.now();
            if (now - lastLong >= RECORDER_QUIET_MS || now - t0 >= RECORDER_MAX_WAIT_MS) { po.disconnect(); idle(); }
            else w.setTimeout(check, 250);
        };
        w.setTimeout(check, RECORDER_QUIET_MS);
    };
    if (w.document.readyState === 'complete') whenQuiet(); else w.addEventListener('load', whenQuiet, { once: true });
}

if (typeof window !== 'undefined' && process.env.NEXT_PUBLIC_POSTHOG_KEY) {
    try {
        posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY, {
            api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
            person_profiles: 'identified_only',
            capture_pageview: true,
            capture_pageleave: true,
            // Dogfood mode: capture console logs + full session replays so Axon
            // can match a break to the exact action. (Was false — dev-only visibility.)
            enable_recording_console_log: true,
            // Off at init; switched on after the app is interactive (startRecorderWhenIdle below).
            disable_session_recording: true,
            session_recording: { maskAllInputs: false, blockSelector: RECORDER_BLOCK },
            respect_dnt: true,
            // Dogfood mode: autocapture clicks/inputs even in `npm run dev`
            // (was `NODE_ENV !== 'development'`, which suppressed all click capture locally).
            autocapture: true,
            loaded: (ph) => {
                if (process.env.NODE_ENV === 'development') ph.debug(false);
                posthogReady = true;
                // Same sampling / linked-flag / trigger rules as before (no override) — only later.
                startRecorderWhenIdle(() => { try { ph.startSessionRecording(); } catch (e) { console.warn('[PostHog] session recording did not start:', e); } });
            },
            // ── Auth failure detection without wrapping window.fetch ──
            // Previous implementation wrapped window.fetch globally, adding
            // overhead to every network call (blob URLs, IDB, Supabase, etc.).
            // on_request_error fires ONLY on PostHog's own failed requests.
            on_request_error: (_error) => {
                _posthogErrorCount++;
                if (_posthogErrorCount === 1) {
                    console.warn(
                        '[PostHog] Request error detected. Analytics may be degraded. Check NEXT_PUBLIC_POSTHOG_KEY.',
                    );
                }
                if (_posthogErrorCount >= 2) {
                    posthog.opt_out_capturing();
                    posthogReady = false;
                }
            },
        });
    } catch (err) {
        console.warn('[PostHog] Failed to initialize:', err);
    }
}

export function PostHogProvider({ children }: { children: React.ReactNode }) {
    return <PHProvider client={posthog}>{children}</PHProvider>;
}

// ── Helper: identify user after sign-in ──
export function identifyUser(userId: string, properties?: Record<string, unknown>) {
    if (typeof window !== 'undefined' && posthogReady) {
        try { posthog.identify(userId, properties); } catch { /* swallow */ }
    }
}

// ── Helper: reset on sign-out ──
export function resetUser() {
    if (typeof window !== 'undefined' && posthogReady) {
        try { posthog.reset(); } catch { /* swallow */ }
    }
}

// ── Helper: track custom events ──
export function trackEvent(event: string, properties?: Record<string, unknown>) {
    if (typeof window !== 'undefined' && posthogReady) {
        try { posthog.capture(event, properties); } catch { /* swallow */ }
    }
}

export { posthog };
