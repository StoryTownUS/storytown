/**
 * AD-F18 (hole #50) — "Muybridge did not open on the first call".
 *
 * HOW IT HAPPENED (reproduced in the first test below): `openSection` used to answer "Opening muybridge."
 * at once and leave the move to the chat hook (router.push AFTER the result). Muybridge is a lazy page
 * (ReviewPage loads MuybridgeCanvasBridge with next/dynamic), and its timeline door (`getSegmentAdder`)
 * only exists once that page has mounted. The AD's very next tool (addShot / makeSegment) ran one model
 * call later, found no door, and said "Muybridge is not open" — so the AD opened it again and it "worked
 * on retry". The fix: openSection moves the page itself (through the hook's registered navigator) and
 * says done only once the page is really there (Muybridge: its timeline door is up). Bounded wait; a
 * page that never comes up or breaks is a loud failure with the real reason.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { registerADNavigator, OPEN_PAGE_LIMIT_MS, sectionIsReady } from '@/lib/assistant-director/ad-page-wait';
import { registerSegmentAdder, registerMuybridgeReader, getSegmentAdder } from '@/components/vpb/ltx/muybridge-handle';
import { beginADRun, endADRun, requestADStop } from '@/lib/assistant-director/ad-stop';

type Adder = Parameters<typeof registerSegmentAdder>[0];
type Reader = Parameters<typeof registerMuybridgeReader>[0];
const fakeAdder = (() => ({ ok: true, segment: { id: 'seg-1' } })) as unknown as Adder;
const fakeReader = (() => ({ tracks: [], clips: [] })) as unknown as Reader;

/** A fake app: the path moves at once (route commit), Muybridge's doors come up `mountMs` later. */
function fakeApp(opts: { mountMs?: number; startPath?: string; failAfterMs?: number } = {}) {
    let path = opts.startPath ?? '/develop';
    let failed: string | null = null;
    const went: string[] = [];
    registerADNavigator({
        go: (href) => {
            went.push(href);
            path = href;
            if (href === '/muybridge' && opts.mountMs !== undefined) {
                setTimeout(() => { registerSegmentAdder(fakeAdder); registerMuybridgeReader(fakeReader); }, opts.mountMs);
            }
            if (opts.failAfterMs !== undefined) setTimeout(() => { failed = 'it hit an error while loading (the page shows it)'; }, opts.failAfterMs);
        },
        path: () => path,
        failed: () => failed,
    });
    return { went };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
    registerADNavigator(null);
    registerSegmentAdder(null);
    registerMuybridgeReader(null);
    endADRun();
    vi.useRealTimers();
});

describe('AD-F18 · openSection waits until the page is really there', () => {
    it('REPRO: Muybridge mounts 2.5 s after the move — open says done only after its timeline door is up', async () => {
        const app = fakeApp({ mountMs: 2500 });
        let settled = false;
        const p = executeADTool({ tool: 'openSection', args: { section: 'muybridge' } }).then((o) => { settled = true; return o; });
        await vi.advanceTimersByTimeAsync(1000);
        // The old tool had already said "Opening muybridge." here, with no door → the next tool failed.
        expect(settled).toBe(false);
        expect(getSegmentAdder()).toBeNull();
        await vi.advanceTimersByTimeAsync(2000);
        const out = await p;
        expect(app.went).toEqual(['/muybridge']);
        expect(out.status).toBe('done');
        expect(out.status === 'done' && out.result.ok).toBe(true);
        expect(out.status === 'done' && out.result.message).toMatch(/Muybridge is open/);
        // The hook must NOT move the page a second time.
        expect((out as { result: { data?: { navigateTo?: string } } }).result.data?.navigateTo).toBeUndefined();
        // …and the next Muybridge tool finds its door on the FIRST call.
        expect(getSegmentAdder()).not.toBeNull();
    });

    it('a page that never comes up fails LOUDLY after the limit, with the real reason', async () => {
        fakeApp({});   // path moves, Muybridge never mounts
        const p = executeADTool({ tool: 'openSection', args: { section: 'muybridge' } });
        await vi.advanceTimersByTimeAsync(OPEN_PAGE_LIMIT_MS + 500);
        const out = await p;
        expect(out.status).toBe('error');
        const msg = out.status === 'error' ? out.result.message : '';
        expect(msg).toMatch(/Muybridge/);
        expect(msg).toMatch(new RegExp(`${Math.round(OPEN_PAGE_LIMIT_MS / 1000)} seconds`));
        expect(msg).toMatch(/timeline/);
        expect(msg).not.toMatch(/an error occurred|try again later/i);
    });

    it('a page that breaks while opening fails at once with that reason (no waiting out the clock)', async () => {
        fakeApp({ failAfterMs: 800 });
        const p = executeADTool({ tool: 'openSection', args: { section: 'muybridge' } });
        await vi.advanceTimersByTimeAsync(1200);
        const out = await p;
        expect(out.status).toBe('error');
        expect(out.status === 'error' && out.result.message).toMatch(/Muybridge didn't open: it hit an error while loading/);
    });

    it('already open and ready → says so, does not move the page', async () => {
        const app = fakeApp({ startPath: '/muybridge' });
        registerSegmentAdder(fakeAdder); registerMuybridgeReader(fakeReader);
        const out = await executeADTool({ tool: 'openSection', args: { section: 'muybridge' } });
        expect(out.status).toBe('done');
        expect(out.status === 'done' && out.result.message).toMatch(/already open/);
        expect(app.went).toEqual([]);
    });

    it('a plain page (Story Bible) is ready when the app is on its route', async () => {
        fakeApp({});
        const p = executeADTool({ tool: 'openSection', args: { section: 'bible' } });
        await vi.advanceTimersByTimeAsync(200);
        const out = await p;
        expect(out.status).toBe('done');
        expect(out.status === 'done' && out.result.message).toMatch(/Story Bible is open/);
    });

    it('Stop ends the wait at once', async () => {
        fakeApp({});
        beginADRun();
        const p = executeADTool({ tool: 'openSection', args: { section: 'muybridge' } });
        await vi.advanceTimersByTimeAsync(300);
        requestADStop();
        await vi.advanceTimersByTimeAsync(10);
        const out = await p;
        expect(out.status).toBe('error');
        expect(out.status === 'error' && out.result.errorKind).toBe('stopped');
    });

    it('no navigator (headless / MCP child) → the old navigate intent, unchanged', async () => {
        const out = await executeADTool({ tool: 'openSection', args: { section: 'muybridge' } });
        expect(out.status).toBe('done');
        expect((out as { result: { data?: { navigateTo?: string } } }).result.data?.navigateTo).toBe('/muybridge');
    });

    it('Muybridge counts as ready only with BOTH its timeline reader and its new-shot door', () => {
        const nav = { go: () => {}, path: () => '/muybridge', failed: () => null };
        expect(sectionIsReady('muybridge', nav)).toBe(false);
        registerMuybridgeReader(fakeReader);
        expect(sectionIsReady('muybridge', nav)).toBe(false);
        registerSegmentAdder(fakeAdder);
        expect(sectionIsReady('muybridge', nav)).toBe(true);
        expect(sectionIsReady('muybridge', { ...nav, path: () => '/develop' })).toBe(false);
    });
});
