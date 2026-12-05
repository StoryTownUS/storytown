// @vitest-environment jsdom
/**
 * Loading everywhere (owner 2026-11-29): ONE busy door (runWithLoader) shows the same horse after the same
 * PAGE_LOADER_DELAY_MS and drops it on resolve AND on reject; a wait that ends in a page switch hands the horse
 * straight to it (no gap); the small-spot LoadingLine is one orange line, transform/opacity only, reduced-motion still.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import {
    PageLoaderHost, PageWaiting, beginPageSwitch, runWithLoader, getPageLoaderState, resetPageLoader, pageLabelOf,
    PAGE_LOADER_DELAY_MS,
} from '@/components/ui/page-loader';
import { LoadingLine } from '@/components/ui/loading-line';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ROOT = path.resolve(__dirname, '../..');

let host: HTMLDivElement;
let root: Root;
const shown = () => host.querySelector('[data-page-loader]');
function deferred<T>() {
    let resolve!: (v: T) => void, reject!: (e: unknown) => void;
    const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
}

beforeEach(() => {
    vi.useFakeTimers();
    resetPageLoader();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root.render(<PageLoaderHost />); });
});
afterEach(() => {
    act(() => { root.unmount(); });
    host.remove();
    vi.useRealTimers();
});

describe('runWithLoader — the ONE busy door', () => {
    it('a fast wait never shows the horse', async () => {
        const d = deferred<string>();
        const run = runWithLoader('Opening Maya Test…', () => d.promise);
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS - 1); });
        expect(shown()).toBeNull();
        await act(async () => { d.resolve('ok'); await run; });
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS * 2); });
        expect(shown()).toBeNull();
    });

    it('shows the horse with its line after the delay, drops it on resolve', async () => {
        const d = deferred<string>();
        const run = runWithLoader('Opening Maya Test…', () => d.promise);
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS); });
        expect(shown()?.textContent).toContain('Opening Maya Test…');
        await act(async () => { d.resolve('ok'); expect(await run).toBe('ok'); });
        expect(shown()).toBeNull();
    });

    it('drops the horse on reject and hands the error back untouched (the caller stays loud)', async () => {
        const d = deferred<string>();
        const run = runWithLoader('Creating the LoRA…', () => d.promise);
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS); });
        expect(shown()).not.toBeNull();
        await act(async () => {
            d.reject(new Error('Could not load "Maya" from local storage'));
            await expect(run).rejects.toThrow('Could not load "Maya"');
        });
        expect(shown()).toBeNull();
        expect(getPageLoaderState().busyLine).toBeNull();
    });

    it('wait → page switch = one continuous horse (no gap for the page delay)', async () => {
        const d = deferred<void>();
        const run = runWithLoader('Creating the LoRA…', async () => { await d.promise; beginPageSwitch('/training?entity=e1'); });
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS); });
        expect(shown()?.textContent).toContain('Creating the LoRA…');
        await act(async () => { d.resolve(); await run; });
        expect(shown()?.textContent).toContain(`Loading ${pageLabelOf('/training')}…`);
    });

    it('nested waits (menu wraps the shared action) = one horse, dropped only when the outer one ends', async () => {
        const inner = deferred<void>(), outer = deferred<void>();
        const run = runWithLoader('Creating the LoRA…', async () => { await runWithLoader('Creating the LoRA…', () => inner.promise); await outer.promise; });
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS); });
        await act(async () => { inner.resolve(); await Promise.resolve(); });
        expect(shown()).not.toBeNull();
        await act(async () => { outer.resolve(); await run; });
        expect(shown()).toBeNull();
    });

    it("/training is named in the loader's labels", () => {
        expect(pageLabelOf('/training')).toBe('Training Studio');
    });
});

describe('PageWaiting — a page / window still reading', () => {
    it('draws the horse in place after the delay, and nothing while a switch horse already covers it', () => {
        const box = document.createElement('div');
        document.body.appendChild(box);
        const r = createRoot(box);
        act(() => { r.render(<PageWaiting label="Plan" line="Reading your plan…" />); });
        expect(box.querySelector('[data-page-loader]')).toBeNull();
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS); });
        expect(box.querySelector('.st-page-loader--inside')?.textContent).toContain('Reading your plan…');
        act(() => { beginPageSwitch('/bible'); });
        expect(box.querySelector('[data-page-loader]')).toBeNull();
        act(() => { r.unmount(); });
        box.remove();
    });
});

describe('LoadingLine — the small-spot loader', () => {
    it('one orange running line with optional words, as a status', () => {
        const html = renderToStaticMarkup(<LoadingLine text="Loading earlier messages…" />);
        expect(html).toContain('role="status"');
        expect(html).toContain('st-loading-line-fill');
        expect(html).toContain('Loading earlier messages…');
        expect(renderToStaticMarkup(<LoadingLine />)).not.toContain('st-loading-line-text');
    });
    it('animates transform only, in the app orange, still under reduced motion', () => {
        const css = fs.readFileSync(path.join(ROOT, 'src/components/ui/loading-line.css'), 'utf8');
        expect(css).toContain('var(--accent-orange');
        const frames = css.slice(css.indexOf('@keyframes st-loading-line-run'), css.indexOf('@media'));
        expect(frames).toContain('transform');
        expect(frames).not.toMatch(/box-shadow|background|width|left/);
        expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{[^}]*animation: none/);
    });
});

describe('useProjectStillLoading — never "empty" while the project is read', () => {
    it('true only while the layout is reading and no project is in the store', async () => {
        const { useProjectStillLoading, setSharedHydrationStatus } = await import('@/hooks/use-project-hydration');
        const { useProjectStore } = await import('@/stores/project-store');
        let seen: boolean | null = null;
        function Probe() { seen = useProjectStillLoading(); return null; }
        const box = document.createElement('div');
        const r = createRoot(box);
        useProjectStore.setState({ project: null } as never);
        act(() => { setSharedHydrationStatus(null); r.render(<Probe />); });
        expect(seen).toBe(false);                       // no pipeline layout: nothing is loading
        act(() => { setSharedHydrationStatus('loading'); });
        expect(seen).toBe(true);
        act(() => { setSharedHydrationStatus('empty'); });
        expect(seen).toBe(false);                       // no project to open: the real empty state
        act(() => { setSharedHydrationStatus('loading'); useProjectStore.setState({ project: { id: 'p1', name: 'A' } } as never); });
        expect(seen).toBe(false);                       // the project is there
        act(() => { r.unmount(); setSharedHydrationStatus(null); });
    });
});
