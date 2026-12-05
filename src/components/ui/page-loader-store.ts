/**
 * page-loader-store — the page loader's state and doors, with no React and no CSS, so plain-Node code (the AD's
 * MCP server, lib/project-open, lib/project-lora) can import it. The look + host live in page-loader.tsx,
 * which re-exports all of this. See that file's header for how a switch starts / ends.
 */

export const PAGE_LOADER_DELAY_MS = 150; // owner: show the horse right away (only instant switches skip it)
export const HORSE_FRAMES = 11;
/** Safety cap: a switch nobody ends is dropped after this long (console.warn; no error invented). */
export const PAGE_READY_CAP_MS = 15_000;
/** Pages that say "ready" themselves, when their first screen of pictures is drawn. */
export const CONTENT_READY_PAGES: ReadonlySet<string> = new Set(['/storyboard', '/muybridge', '/training']);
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
    /** A wait inside a window (runWithLoader) has been running PAGE_LOADER_DELAY_MS: its plain line. null = none. */
    busyLine: string | null;
}

const INITIAL: PageLoaderState = { pendingKey: null, currentKey: null, visible: false, label: '', busyLine: null };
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
    '/training': 'Training Studio',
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

/** THE page-go door (owner 2026-11-29): every click that moves to an app page comes through here, so a slow
 *  switch shows the horse. A <Link> that must stay a link (middle-click) calls beginPageSwitch in its onClick. */
export function goToPage(router: { push: (href: string) => void }, href: string): void {
    beginPageSwitch(href);
    router.push(href);
}

// ── A wait inside a window (open a project, create a LoRA): the same horse, same delay ───────────────
let busyDepth = 0;          // waits running now (a shared action inside another one = nested)
let busyTimer: ReturnType<typeof setTimeout> | null = null;
let busyNextLine = '';

/**
 * ONE busy door (owner 2026-11-29): run `work`; if it is still running after PAGE_LOADER_DELAY_MS the horse
 * shows with `line` ("Opening Maya Test…"), and drops the moment it settles. A reject drops it too and is
 * re-thrown untouched (the caller's loud error shows). Put it INSIDE the shared action so every door (menu,
 * AD tool) gets it. Nested waits = one horse (the newest line). A page switch started during the wait takes
 * the horse over with no gap (one continuous horse, never a flash of the old page).
 */
export async function runWithLoader<T>(line: string, work: () => Promise<T>): Promise<T> {
    busyDepth++;
    busyNextLine = line;
    if (state.busyLine !== null) set({ busyLine: line });
    else if (busyTimer === null) {
        busyTimer = setTimeout(() => {
            busyTimer = null;
            if (busyDepth > 0) set({ busyLine: busyNextLine });
        }, PAGE_LOADER_DELAY_MS);
    }
    try {
        return await work();
    } finally {
        busyDepth = Math.max(0, busyDepth - 1);
        if (busyDepth === 0) {
            if (busyTimer !== null) { clearTimeout(busyTimer); busyTimer = null; }
            if (state.busyLine !== null) {
                if (state.pendingKey !== null) {
                    // Back-to-back (create → page switch): the page's horse shows now, not after its own delay.
                    if (timer !== null) { clearTimeout(timer); timer = null; }
                    set({ busyLine: null, visible: true });
                } else set({ busyLine: null });
            }
        }
    }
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
    if (busyTimer !== null) { clearTimeout(busyTimer); busyTimer = null; }
    busyDepth = 0;
    state = INITIAL;
}

export function subscribePageLoader(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
}
export const pageLoaderServerSnapshot = (): PageLoaderState => INITIAL;

