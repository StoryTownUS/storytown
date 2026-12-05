'use client';

/**
 * PageLoader — the page-switch loading loop (t_0ef88423).
 *
 * The Muybridge horse (public/loader/horse-film.jpg: Muybridge 1878 original, 11 frames, orange, scripts/make-horse-film-sprite.py)
 * gallops over the page area with a muted "Loading <Page>…" line — but ONLY when a page switch is
 * still not ready after PAGE_LOADER_DELAY_MS (150 ms, owner). Fast switches never flash it.
 *
 *  - start:  beginPageSwitch(href) — called by every nav door (top nav, Visualize rooms, in-page
 *            step buttons via useNavigation/usePipelineNav, the AD's navigateTo), right before router.push.
 *            Browser back/forward starts it too (popstate, in <PageLoaderHost />).
 *  - ready:  t_bc409ffd: "ready" = the page's CONTENT is on screen, not the route commit.
 *            The pipeline layout renders <PageReadySignal pageKey=… source="route" /> right after {children};
 *            that ends the switch only for pages that draw at once (Write, Story, Bible, Coverage).
 *            Pages listed in CONTENT_READY_PAGES (Storyboard, Muybridge) render their own
 *            <PageReadySignal pageKey=… /> once their first screen is there (useFirstScreenReady).
 *  - cap:    a page that never signals drops the loader after PAGE_READY_CAP_MS (console.warn, no error).
 *  - error:  pageSwitchFailed() — the layout's ErrorBoundary calls it, so the error shows, not the horse.
 *
 * One module store (no zustand needed): the state is tiny and only the host reads it.
 */

import React, { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import './page-loader.css';

// The state + doors live in the plain .ts store (importable from plain Node: the AD's MCP server); re-exported here.
import {
    PAGE_LOADER_DELAY_MS, beginPageSwitch, pageRouteCommitted, pageSwitchReady, getPageLoaderState,
    subscribePageLoader as subscribe, pageLoaderServerSnapshot as serverSnapshot,
} from './page-loader-store';
export * from './page-loader-store';

/** The look: horse loop + one muted line ("Loading <label>…", or `line` as given, e.g. "Signing you in…").
 *  `full` = the whole window on the dark page colour (sign-in / first load, where there is no top bar).
 *  `inside` = drawn in place of a window's content (e.g. a Settings tab still reading), never over the whole app. Pure; the host decides when. */
export function PageLoader({ label, line, full, inside }: { label: string; line?: string; full?: boolean; inside?: boolean }) {
    const cls = full ? 'st-page-loader st-page-loader--full' : inside ? 'st-page-loader st-page-loader--inside' : 'st-page-loader';
    return (
        <div className={cls} role="status" aria-live="polite" data-page-loader="">
            <div className="st-page-loader-horse" aria-hidden="true"><div className="st-page-loader-strip" /></div>
            <div className="st-page-loader-label">{line ?? `Loading ${label}…`}</div>
        </div>
    );
}

/** Mount once (pipeline layout). Shows <PageLoader /> only while a slow switch is pending. */
export function PageLoaderHost() {
    const s = useSyncExternalStore(subscribe, getPageLoaderState, serverSnapshot);
    useEffect(() => {
        const onPop = () => beginPageSwitch(window.location.pathname + window.location.search);
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, []);
    if (s.busyLine !== null) return <PageLoader label="" line={s.busyLine} />;
    if (!s.visible || s.pendingKey === null) return null;
    return <PageLoader label={s.label} />;
}

/**
 * A page or window whose content is still being read (no switch in flight: a fresh load, a Settings tab):
 * the same horse, drawn in place of the content, after the same PAGE_LOADER_DELAY_MS. While a page switch is
 * pending the host's horse already covers it, so this draws nothing (never two horses).
 */
export function PageWaiting({ label, line }: { label: string; line?: string }) {
    const s = useSyncExternalStore(subscribe, getPageLoaderState, serverSnapshot);
    const [late, setLate] = useState(false);
    useEffect(() => {
        const t = setTimeout(() => setLate(true), PAGE_LOADER_DELAY_MS);
        return () => clearTimeout(t);
    }, []);
    if (!late || s.pendingKey !== null || s.busyLine !== null) return null;
    return <PageLoader inside label={label} line={line} />;
}

// Layout effect: runs inside the commit that drew the page, before any timer task can fire.
const useCommitEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Says "this page has drawn".
 *  - source="route" (the pipeline layout): the route committed; ends the switch unless the page reads
 *    content-ready (see CONTENT_READY_PAGES).
 *  - default ("content"): rendered BY the page once its first screen is there; always ends the switch.
 */
export function PageReadySignal({ pageKey, source = 'content' }: { pageKey: string; source?: 'route' | 'content' }) {
    useCommitEffect(() => {
        if (source === 'route') pageRouteCommitted(pageKey);
        else pageSwitchReady(pageKey);
    }, [pageKey, source]);
    return null;
}

// ── First screen ready: the pictures in view are drawn ───────────────────────────────────────────────

export interface ImgProbe {
    top: number; bottom: number; left: number; right: number;
    /** img.complete (loaded OR failed: a broken picture must not hold the page forever). */
    complete: boolean;
}
export const FIRST_SCREEN_MAX_PICTURES = 8;

/**
 * Pure: is the first screen drawn? Takes the pictures in view (DOM order), the first `max` of them,
 * and says ready when all of those are complete. No pictures in view = ready.
 */
export function firstScreenDrawn(
    imgs: readonly ImgProbe[],
    view: { width: number; height: number },
    max: number = FIRST_SCREEN_MAX_PICTURES,
): boolean {
    const inView = imgs.filter((r) =>
        r.right > r.left && r.bottom > r.top &&
        r.bottom > 0 && r.right > 0 && r.top < view.height && r.left < view.width);
    return inView.slice(0, max).every((r) => r.complete);
}

const FIRST_SCREEN_POLL_MS = 120;
const FIRST_SCREEN_STABLE_POLLS = 3;   // same pictures, all drawn, 3 polls in a row (~1/3 s): layout settled

/**
 * True once `gateOpen` (the page's data is there) AND the pictures in view inside `ref` are drawn,
 * held steady for a few polls (so a graph's tidy/fit that moves new cards into view is waited for).
 * `needSelector`: also wait until the container holds at least one such element (e.g. graph nodes).
 * Stays true once true (the page mounts its <PageReadySignal /> once).
 */
export function useFirstScreenReady(
    ref: React.RefObject<HTMLElement | null>,
    gateOpen: boolean,
    needSelector?: string,
): boolean {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        if (!gateOpen || ready) return;
        let stable = 0;
        let lastSig = '';
        const id = setInterval(() => {
            const el = ref.current;
            if (!el) return;
            if (needSelector && !el.querySelector(needSelector)) { stable = 0; return; }
            const imgs = Array.from(el.querySelectorAll('img'));
            const probes = imgs.map((img) => {
                const r = img.getBoundingClientRect();
                return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, complete: img.complete };
            });
            if (!firstScreenDrawn(probes, { width: window.innerWidth, height: window.innerHeight })) { stable = 0; return; }
            const sig = imgs.map((i) => i.currentSrc || i.src).join('|');
            stable = sig === lastSig ? stable + 1 : 1;
            lastSig = sig;
            if (stable >= FIRST_SCREEN_STABLE_POLLS) { clearInterval(id); setReady(true); }
        }, FIRST_SCREEN_POLL_MS);
        return () => clearInterval(id);
    }, [ref, gateOpen, ready, needSelector]);
    return ready;
}
