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

export const PAGE_LOADER_DELAY_MS = 150; // owner: show the horse right away (only instant switches skip it)
export const HORSE_FRAMES = 11;
/** Safety cap: a switch nobody ends is dropped after this long (console.warn; no error invented). */
export const PAGE_READY_CAP_MS = 15_000;
/** Pages that say "ready" themselves, when their first screen of pictures is drawn. */
export const CONTENT_READY_PAGES: ReadonlySet<string> = new Set(['/storyboard', '/muybridge']);
export function readsContentReady(key: string): boolean { return CONTENT_READY_PAGES.has(key); }

export interface PageLoaderState {
    /** The page we are switching to (its page key), or null when no switch is in flight. */
    pendingKey: string | null;
    /** The page we are on (last page that drew). */
    currentKey: string | null;
    /** True only after the switch has been pending for PAGE_LOADER_DELAY_MS. */
    visible: boolean;
    /** Film word for the page we are going to ("Story Bible", "Storyboard", …). */
    label: string;
}

const INITIAL: PageLoaderState = { pendingKey: null, currentKey: null, visible: false, label: '' };
let state: PageLoaderState = INITIAL;
let timer: ReturnType<typeof setTimeout> | null = null;
let capTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<PageLoaderState>) {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
}
function clearTimer() {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    if (capTimer !== null) { clearTimeout(capTimer); capTimer = null; }
}

/** One page = pathname, plus the tab only where the tab picks the page (/develop). */
export function pageKeyOf(href: string): string {
    const u = new URL(href, 'http://storytown.local');
    if (u.pathname === '/develop') {
        const tab = u.searchParams.get('tab');
        if (tab === 'story' || tab === 'concepts') return '/develop?tab=story';
        if (tab === 'console') return '/develop?tab=console';
        return '/develop?tab=write';
    }
    return u.pathname;
}

const LABELS: Record<string, string> = {
    '/develop?tab=write': "Writer's Room",
    '/develop?tab=story': 'Story',
    '/develop?tab=console': 'Story',
    '/bible': 'Story Bible',
    '/coverage': 'Coverage',
    '/storyboard': 'Storyboard',
    '/muybridge': 'Muybridge',
};
export function pageLabelOf(key: string): string {
    return LABELS[key] ?? 'page';
}

/** A page switch starts: arm the 2-second clock. Same page → nothing. */
export function beginPageSwitch(href: string): void {
    const key = pageKeyOf(href);
    if (key === state.currentKey) return;
    clearTimer();
    set({ pendingKey: key, visible: false, label: pageLabelOf(key) });
    timer = setTimeout(() => {
        timer = null;
        if (state.pendingKey === key) set({ visible: true });
    }, PAGE_LOADER_DELAY_MS);
    capTimer = setTimeout(() => {
        capTimer = null;
        if (state.pendingKey === null) return;
        console.warn(`[page-loader] ${state.label} never said it was ready after ${PAGE_READY_CAP_MS / 1000} s; hiding the loader.`);
        clearTimer();
        set({ currentKey: state.pendingKey, pendingKey: null, visible: false });
    }, PAGE_READY_CAP_MS);
}

/**
 * The route for `key` committed (the layout's signal). Ends the switch for pages that draw at once;
 * a CONTENT_READY_PAGES page keeps it open until its own <PageReadySignal /> (or the cap).
 */
export function pageRouteCommitted(key: string): void {
    if (!readsContentReady(key)) { pageSwitchReady(key); return; }
    // Nothing in flight, or the page's own signal already ended it in this same commit: nothing to do.
    if (state.pendingKey === null) return;
    // A redirect landed on a content page: keep the clocks running, name the page we actually got.
    if (state.pendingKey !== key) set({ pendingKey: key, label: pageLabelOf(key) });
}

/** The page `key` has drawn. Any pending switch is over (even a redirect elsewhere). */
export function pageSwitchReady(key: string): void {
    clearTimer();
    if (state.pendingKey === null && !state.visible) {
        if (state.currentKey !== key) state = { ...state, currentKey: key };   // nobody to tell
        return;
    }
    set({ currentKey: key, pendingKey: null, visible: false });
}

/** The page threw: drop the loader so the error is what you see. */
export function pageSwitchFailed(): void {
    clearTimer();
    if (state.pendingKey === null && !state.visible) return;
    set({ pendingKey: null, visible: false });
}

export function getPageLoaderState(): PageLoaderState { return state; }

/** Tests only: back to a clean slate (no page, no clock). */
export function resetPageLoader(): void {
    clearTimer();
    state = INITIAL;
}

function subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
}
const serverSnapshot = () => INITIAL;

/** The look: horse loop + one muted line ("Loading <label>…", or `line` as given, e.g. "Signing you in…").
 *  `full` = the whole window on the dark page colour (sign-in / first load, where there is no top bar). Pure; the host decides when. */
export function PageLoader({ label, line, full }: { label: string; line?: string; full?: boolean }) {
    return (
        <div className={full ? 'st-page-loader st-page-loader--full' : 'st-page-loader'} role="status" aria-live="polite" data-page-loader="">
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
    if (!s.visible || s.pendingKey === null) return null;
    return <PageLoader label={s.label} />;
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
