// @vitest-environment jsdom
/**
 * Page-switch loader (t_0ef88423): the Muybridge horse shows ONLY when a page switch is not ready after
 * 2,000 ms, and goes away the instant the new page has drawn (its PageReadySignal), or when it fails.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import {
    PageLoader, PageLoaderHost, PageReadySignal,
    beginPageSwitch, pageSwitchFailed, getPageLoaderState, resetPageLoader,
    pageKeyOf, pageLabelOf, PAGE_LOADER_DELAY_MS, HORSE_FRAMES,
} from '@/components/ui/page-loader';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, '../..');

let host: HTMLDivElement;
let root: Root;

function mount(el: React.ReactElement) {
    act(() => { root.render(el); });
}
function shown() { return host.querySelector('[data-page-loader]') !== null; }

beforeEach(() => {
    vi.useFakeTimers();
    resetPageLoader();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => { root.unmount(); });
    host.remove();
    vi.useRealTimers();
});

/** The layout: the loader host + the signal that stands for "this page has drawn". */
function Shell({ page }: { page: string }) {
    return (<><div>page {page}</div><PageReadySignal pageKey={page} /><PageLoaderHost /></>);
}

describe('page-switch loader timing', () => {
    it('is hidden before 2,000 ms, shown after, gone the instant the page is ready', () => {
        mount(<Shell page={pageKeyOf('/develop?tab=write')} />);
        act(() => { beginPageSwitch('/bible'); });
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS - 1); });
        expect(shown()).toBe(false);
        act(() => { vi.advanceTimersByTime(1); });
        expect(shown()).toBe(true);
        expect(host.textContent).toContain('Loading Story Bible…');
        mount(<Shell page={pageKeyOf('/bible')} />);   // the new page's first render
        expect(shown()).toBe(false);
        expect(getPageLoaderState().pendingKey).toBeNull();
    });

    it('a fast switch never flashes it', () => {
        mount(<Shell page="/bible" />);
        act(() => { beginPageSwitch('/storyboard'); });
        act(() => { vi.advanceTimersByTime(400); });
        mount(<Shell page="/storyboard" />);
        act(() => { vi.advanceTimersByTime(10_000); });
        expect(shown()).toBe(false);
    });

    it('never covers an error: a failed page drops the loader', () => {
        mount(<Shell page="/bible" />);
        act(() => { beginPageSwitch('/muybridge'); });
        act(() => { vi.advanceTimersByTime(2500); });
        expect(shown()).toBe(true);
        act(() => { pageSwitchFailed(); });
        expect(shown()).toBe(false);
        act(() => { vi.advanceTimersByTime(5000); });
        expect(shown()).toBe(false);
    });

    it('a failure before 2 s means it never appears', () => {
        mount(<Shell page="/bible" />);
        act(() => { beginPageSwitch('/muybridge'); });
        act(() => { vi.advanceTimersByTime(500); pageSwitchFailed(); vi.advanceTimersByTime(5000); });
        expect(shown()).toBe(false);
    });

    it('pushing the page you are already on starts nothing', () => {
        mount(<Shell page="/bible" />);
        act(() => { beginPageSwitch('/bible'); vi.advanceTimersByTime(5000); });
        expect(shown()).toBe(false);
        expect(getPageLoaderState().pendingKey).toBeNull();
    });

    it('a second switch restarts the clock and names the new page', () => {
        mount(<Shell page="/bible" />);
        const D = PAGE_LOADER_DELAY_MS;
        act(() => { beginPageSwitch('/storyboard'); vi.advanceTimersByTime(D - 10); });
        act(() => { beginPageSwitch('/muybridge'); vi.advanceTimersByTime(D - 10); });
        expect(shown()).toBe(false);
        act(() => { vi.advanceTimersByTime(10); });
        expect(host.textContent).toContain('Loading Muybridge…');
    });
});

describe('one loader, every page switch', () => {
    const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
    it('the pipeline layout mounts the host, the ready signal, and drops the loader on an error', () => {
        const s = read('src/app/(pipeline)/layout.tsx');
        expect(s).toContain('<PageLoaderHost />');
        expect(s).toContain('<PageReadySignal pageKey={pageKey} source="route" />');
        expect(s).toContain('<ErrorBoundary onError={pageSwitchFailed}>');
        expect(s).not.toMatch(/router\.push\('\/(develop|storyboard|muybridge)'\)/);   // top nav goes through goPage
    });
    it('every nav door arms the clock before it pushes', () => {
        for (const f of [
            'src/hooks/use-navigation.ts', 'src/hooks/use-pipeline-nav.ts',
            'src/components/AppHeader.tsx', 'src/lib/assistant-director/use-assistant-director.ts',
        ]) expect(read(f), f).toMatch(/beginPageSwitch\(|goToPage\(/); // goToPage = beginPageSwitch + router.push (page-door-lock)
    });
});

describe('page keys and names (film words)', () => {
    it('maps routes to the page you see', () => {
        expect(pageLabelOf(pageKeyOf('/bible'))).toBe('Story Bible');
        expect(pageLabelOf(pageKeyOf('/coverage'))).toBe('Coverage');
        expect(pageLabelOf(pageKeyOf('/storyboard'))).toBe('Storyboard');
        expect(pageLabelOf(pageKeyOf('/muybridge'))).toBe('Muybridge');
        expect(pageLabelOf(pageKeyOf('/develop?tab=story'))).toBe('Story');
        expect(pageLabelOf(pageKeyOf('/develop'))).toBe("Writer's Room");
        // the tab matters only where it picks the page
        expect(pageKeyOf('/bible?x=1')).toBe('/bible');
        expect(pageKeyOf('/develop?tab=story')).not.toBe(pageKeyOf('/develop?tab=write'));
    });
});

describe('the horse loop', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/components/ui/page-loader.css'), 'utf8');

    it('steps through all 11 film frames in a 1.1 s loop (100 ms each, like the 1878 film)', () => {
        expect(HORSE_FRAMES).toBe(11);
        expect(css).toMatch(/steps\(11\)/);
        expect(css).toMatch(/1\.1s/);
    });

    it('holds a still frame for reduced motion', () => {
        const m = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\}\s*\}/);
        expect(m).not.toBeNull();
        expect(m![1]).toMatch(/animation:\s*none/);
    });

    it('the film strip is Muybridge\'s 1878 original: one JPEG strip, one cell per frame, small', () => {
        const buf = fs.readFileSync(path.join(ROOT, 'public/loader/horse-film.jpg'));
        expect(buf[0]).toBe(0xff); expect(buf[1]).toBe(0xd8);           // JPEG
        expect(buf.length).toBeLessThan(200 * 1024);
        const css = fs.readFileSync(path.join(ROOT, 'src/components/ui/page-loader.css'), 'utf8');
        expect(css).toContain(`steps(${HORSE_FRAMES})`);
        expect(css).toContain(`translateX(-${HORSE_FRAMES * 160}px)`);
        expect(css).toContain("url('/loader/horse-film.jpg')");
    });

    it('renders the horse and a plain "Loading <Page>…" line', () => {
        const html = renderToStaticMarkup(<PageLoader label="Storyboard" />);
        expect(html).toContain('Loading Storyboard…');
        expect(html).toContain('st-page-loader-horse');
        expect(html).toContain('role="status"');
    });
});

// ── t_bc409ffd: "ready" = the page's content is drawn, not the route commit ──────────────────────────
import {
    PAGE_READY_CAP_MS, CONTENT_READY_PAGES, firstScreenDrawn, pageRouteCommitted, useFirstScreenReady,
} from '@/components/ui/page-loader';

/** The real layout: the route signal after the page, plus (when the page says so) the page's own signal. */
function Layout({ page, contentReady }: { page: string; contentReady?: boolean }) {
    return (<>
        <div>page {page}</div>
        {contentReady && <PageReadySignal pageKey={page} />}
        <PageReadySignal pageKey={page} source="route" />
        <PageLoaderHost />
    </>);
}

describe('content pages say ready themselves', () => {
    it('Storyboard and Muybridge opt in; Coverage and Write do not', () => {
        expect(CONTENT_READY_PAGES.has('/storyboard')).toBe(true);
        expect(CONTENT_READY_PAGES.has('/muybridge')).toBe(true);
        expect(CONTENT_READY_PAGES.has('/coverage')).toBe(false);
        expect(CONTENT_READY_PAGES.has(pageKeyOf('/develop'))).toBe(false);
    });

    it('the route commit alone does NOT end a Storyboard switch; its own signal does', () => {
        mount(<Layout page="/bible" />);
        act(() => { beginPageSwitch('/storyboard'); vi.advanceTimersByTime(500); });
        mount(<Layout page="/storyboard" />);                     // route committed, pictures not drawn yet
        expect(getPageLoaderState().pendingKey).toBe('/storyboard');
        act(() => { vi.advanceTimersByTime(1500); });
        expect(shown()).toBe(true);                               // the horse covers the slow pictures
        expect(host.textContent).toContain('Loading Storyboard…');
        mount(<Layout page="/storyboard" contentReady />);       // first screen drawn
        expect(shown()).toBe(false);
        expect(getPageLoaderState()).toMatchObject({ pendingKey: null, currentKey: '/storyboard' });
    });

    it('a content page that draws fast never flashes it', () => {
        mount(<Layout page="/bible" />);
        act(() => { beginPageSwitch('/muybridge'); });
        mount(<Layout page="/muybridge" />);
        act(() => { vi.advanceTimersByTime(900); });
        mount(<Layout page="/muybridge" contentReady />);
        act(() => { vi.advanceTimersByTime(20_000); });
        expect(shown()).toBe(false);
    });

    it('content ready in the same commit as the route: the route signal does not reopen it', () => {
        mount(<Layout page="/bible" />);
        act(() => { beginPageSwitch('/storyboard'); });
        mount(<Layout page="/storyboard" contentReady />);
        expect(getPageLoaderState().pendingKey).toBeNull();
        act(() => { vi.advanceTimersByTime(20_000); });
        expect(shown()).toBe(false);
    });

    it('the route commit still ends the switch at once for Coverage', () => {
        mount(<Layout page="/storyboard" contentReady />);
        act(() => { beginPageSwitch('/coverage'); vi.advanceTimersByTime(300); });
        mount(<Layout page="/coverage" />);
        expect(getPageLoaderState().pendingKey).toBeNull();
        act(() => { vi.advanceTimersByTime(5000); });
        expect(shown()).toBe(false);
    });

    it('a redirect onto a content page names the page you actually got', () => {
        act(() => { beginPageSwitch('/bible'); });
        act(() => { pageRouteCommitted('/muybridge'); });
        expect(getPageLoaderState()).toMatchObject({ pendingKey: '/muybridge', label: 'Muybridge' });
    });

    it('15 s safety cap: a page that never signals drops the loader, with a console warning, no error', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        mount(<Layout page="/bible" />);
        act(() => { beginPageSwitch('/storyboard'); });
        mount(<Layout page="/storyboard" />);
        act(() => { vi.advanceTimersByTime(PAGE_READY_CAP_MS - 1); });
        expect(shown()).toBe(true);
        expect(warn).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(1); });
        expect(shown()).toBe(false);
        expect(getPageLoaderState().pendingKey).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0][0])).toContain('Storyboard');
        warn.mockRestore();
    });

    it('the cap is per switch: a ready page cancels it', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        mount(<Layout page="/bible" />);
        act(() => { beginPageSwitch('/coverage'); });
        mount(<Layout page="/coverage" />);
        act(() => { vi.advanceTimersByTime(PAGE_READY_CAP_MS * 2); });
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
    });

    it('an error still drops it while a content page is loading', () => {
        mount(<Layout page="/bible" />);
        act(() => { beginPageSwitch('/muybridge'); });
        mount(<Layout page="/muybridge" />);
        act(() => { vi.advanceTimersByTime(3000); });
        expect(shown()).toBe(true);
        act(() => { pageSwitchFailed(); });
        expect(shown()).toBe(false);
    });
});

describe('first screen drawn (pure)', () => {
    const view = { width: 1536, height: 864 };
    const box = (top: number, complete: boolean) => ({ top, bottom: top + 100, left: 10, right: 210, complete });

    it('no pictures in view = drawn', () => {
        expect(firstScreenDrawn([], view)).toBe(true);
        expect(firstScreenDrawn([box(2000, false)], view)).toBe(true);   // below the fold: not waited for
    });
    it('waits for a picture in view that is still loading', () => {
        expect(firstScreenDrawn([box(0, true), box(120, false)], view)).toBe(false);
        expect(firstScreenDrawn([box(0, true), box(120, true)], view)).toBe(true);
    });
    it('only the first 8 in view count (not all 59)', () => {
        const imgs = [...Array.from({ length: 8 }, (_, i) => box(i * 50, true)), box(500, false), box(600, false)];
        expect(firstScreenDrawn(imgs, view)).toBe(true);
        expect(firstScreenDrawn(imgs, view, 9)).toBe(false);
    });
    it('zero-size (hidden) pictures are not waited for', () => {
        expect(firstScreenDrawn([{ top: 0, bottom: 0, left: 0, right: 0, complete: false }], view)).toBe(true);
    });
});

describe('wiring: the content pages signal from their own first screen', () => {
    const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
    it('ReviewPage renders the Storyboard and Muybridge signals behind useFirstScreenReady', () => {
        const s = read('src/components/pipeline/ReviewPage.tsx');
        expect(s).toContain('{storyboardFirstScreen && <PageReadySignal pageKey="/storyboard" />}');
        expect(s).toContain('muybridgeFirstScreen && <PageReadySignal pageKey="/muybridge" />');
        expect(s).toContain("useFirstScreenReady(storyboardPaneRef, storyboardDataReady)");
        expect(s).toContain("'.react-flow__node'");
        expect(s).toContain('<ErrorBoundary section="Storyboard" onError={pageSwitchFailed}>');
        expect(s).toContain('<ErrorBoundary section="Muybridge" onError={pageSwitchFailed}>');
    });
});

describe('the gallop runs on the compositor', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/components/ui/page-loader.css'), 'utf8');
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');   // code only, not comments
    it('frames move with transform: translateX of a strip inside an overflow:hidden window', () => {
        const kf = rules.match(/@keyframes st-page-loader-gallop\s*\{([\s\S]*?\})\s*\}/);
        expect(kf).not.toBeNull();
        expect(kf![1]).toMatch(/transform:\s*translateX\(0\)/);
        expect(kf![1]).toMatch(/transform:\s*translateX\(-1760px\)/);
        expect(rules).toMatch(/\.st-page-loader-horse\s*\{[^}]*overflow:\s*hidden/);
        expect(rules).toMatch(/\.st-page-loader-strip\s*\{[^}]*steps\(11\)/);
    });
    it('never animates background-position (main thread)', () => {
        expect(rules).not.toMatch(/background-position/);
    });
    it('the horse markup is a window holding the strip', () => {
        const html = renderToStaticMarkup(<PageLoader label="Muybridge" />);
        expect(html).toMatch(/st-page-loader-horse[^>]*><div class="st-page-loader-strip"><\/div><\/div>/);
    });
});

describe('useFirstScreenReady (the page-side door)', () => {
    function Probe({ gate, sel, withNode }: { gate: boolean; sel?: string; withNode?: boolean }) {
        const ref = React.useRef<HTMLDivElement>(null);
        const ready = useFirstScreenReady(ref, gate, sel);
        return (<div ref={ref}>{withNode && <div className="react-flow__node" />}<span data-ready={String(ready)} /></div>);
    }
    const readyNow = () => host.querySelector('[data-ready]')!.getAttribute('data-ready');

    it('stays not-ready while the data gate is closed; settles after it opens', () => {
        mount(<Probe gate={false} />);
        act(() => { vi.advanceTimersByTime(5000); });
        expect(readyNow()).toBe('false');
        mount(<Probe gate />);
        act(() => { vi.advanceTimersByTime(1000); });
        expect(readyNow()).toBe('true');
    });
    it('waits for the graph cards to be placed when asked to', () => {
        mount(<Probe gate sel=".react-flow__node" />);
        act(() => { vi.advanceTimersByTime(3000); });
        expect(readyNow()).toBe('false');
        mount(<Probe gate sel=".react-flow__node" withNode />);
        act(() => { vi.advanceTimersByTime(1000); });
        expect(readyNow()).toBe('true');
    });
});
