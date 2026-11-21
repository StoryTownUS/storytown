/* ═══════════════════════════════════════════════════════════════
   Assistant Director — open a page and WAIT until it is there (AD-F18, hole #50)
   ───────────────────────────────────────────────────────────────
   `openSection` used to say "Opening muybridge." at once and leave the move to the chat hook.
   Muybridge is a lazy page: its timeline doors (muybridge-handle getSegmentAdder /
   getMuybridgeReader) only exist after it mounts, so the AD's next tool found "Muybridge is not
   open" and the AD had to open it twice. Now the tool moves the page itself (through the
   navigator the chat hook registers — the SAME beginPageSwitch + router.push every nav door uses)
   and says done only when the page is really there. Bounded; a page that never comes up or
   breaks while loading is a loud failure with the real reason.

   React-free on purpose (headless MCP graph): the hook hands in the router + page-loader reads.
   No navigator (headless, tests, MCP child) → the old `navigateTo` intent.
   ═══════════════════════════════════════════════════════════════ */

import { ROUTES, type RouteName } from '@/lib/routes';
import { getMuybridgeReader, getSegmentAdder } from '@/components/vpb/ltx/muybridge-handle';
import { waitStoppable } from './ad-wait';

export interface ADNavigator {
    /** Move the app to this route (the hook: beginPageSwitch + router.push). */
    go: (href: string) => void;
    /** The path the app is on now (window.location.pathname). */
    path: () => string;
    /** A real reason when the move to `href` broke (the page threw / the app went elsewhere), else null. */
    failed?: (href: string) => string | null;
}

let navigator: ADNavigator | null = null;
/** The chat hook registers this while mounted; null on unmount. */
export function registerADNavigator(nav: ADNavigator | null): void { navigator = nav; }
export function getADNavigator(): ADNavigator | null { return navigator; }

/** Long enough for a cold dev compile of the Muybridge chunk; never a spinner forever. */
export const OPEN_PAGE_LIMIT_MS = 30_000;
const POLL_MS = 100;

/** Film words for each section (what the director reads). */
export const SECTION_NAMES: Record<RouteName, string> = {
    develop: "The Writer's Room",
    bible: 'The Story Bible',
    coverage: 'Coverage',
    storyboard: 'The Storyboard',
    muybridge: 'Muybridge',
};

/** What "really there" means beyond the route, per section. Muybridge = the doors its tools use. */
const PAGE_READY: Partial<Record<RouteName, () => boolean>> = {
    muybridge: () => !!getMuybridgeReader() && !!getSegmentAdder(),
};

export function sectionIsReady(section: RouteName, nav: ADNavigator): boolean {
    if (nav.path() !== ROUTES[section]) return false;
    const extra = PAGE_READY[section];
    return extra ? extra() : true;
}

export type OpenOutcome =
    | { kind: 'already' }
    | { kind: 'opened'; ms: number }
    | { kind: 'failed'; reason: string }
    | { kind: 'timeout' }
    | { kind: 'stopped' };

/** Move to `section` and wait (bounded, stoppable) until it is really there. */
export async function openSectionAndWait(
    section: RouteName,
    nav: ADNavigator,
    opts: { signal?: AbortSignal; limitMs?: number } = {},
): Promise<OpenOutcome> {
    if (sectionIsReady(section, nav)) return { kind: 'already' };
    const href = ROUTES[section];
    const started = Date.now();
    nav.go(href);
    let timer: ReturnType<typeof setInterval> | undefined;
    const ready = new Promise<OpenOutcome>((resolve) => {
        const check = () => {
            if (sectionIsReady(section, nav)) return resolve({ kind: 'opened', ms: Date.now() - started });
            const reason = nav.failed?.(href);
            if (reason) resolve({ kind: 'failed', reason });
        };
        timer = setInterval(check, POLL_MS);
    });
    try {
        const w = await waitStoppable(ready, { signal: opts.signal, limitMs: opts.limitMs ?? OPEN_PAGE_LIMIT_MS });
        if (w.kind === 'done') return w.value;
        if (w.kind === 'stopped') return { kind: 'stopped' };
        return { kind: 'timeout' };
    } finally {
        if (timer !== undefined) clearInterval(timer);
    }
}

/** The loud line for a page that did not come up in time — with what was and wasn't there. */
export function notOpenedLine(section: RouteName, nav: ADNavigator, limitMs: number = OPEN_PAGE_LIMIT_MS): string {
    const name = SECTION_NAMES[section];
    const secs = Math.round(limitMs / 1000);
    const onRoute = nav.path() === ROUTES[section];
    const what = section === 'muybridge'
        ? (onRoute ? 'the page moved there but its timeline never came up' : 'the app never reached the page')
        : 'the app never reached the page';
    return `${name} didn't open within ${secs} seconds: ${what}. Nothing else was changed. Look at the screen (an error or a sign-in box can hold it), then open it again.`;
}
