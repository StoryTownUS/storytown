// @vitest-environment jsdom
/* OBS-3 · "Where the AD struggles" on the AD tab: totals + the tools that fail most + lines grouped by kind;
   a click opens THAT conversation (People tab's ConversationsTab) scrolled to THAT turn; a failed load says why
   (never an empty list that reads as "no problems"). */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useState } from 'react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));

import { ADStruggles, strugglesUrl } from '@/app/observability/ADStruggles';
import { ConversationsTab } from '@/app/observability/ConversationsTab';
import type { StrugglesReport } from '@/lib/observability/ad-struggles-shape';

const S1 = 'a1a1a1a1-2222-4333-8444-555555555555';
const S2 = 'a2a2a2a2-2222-4333-8444-555555555555';
const REPORT: StrugglesReport = {
    lines: [
        { kind: 'tool-failed', at: '2026-11-08T10:01:10Z', person: 'the owner (you)', project: 'The Long Night', text: 'Make a tool card failed — needs a clip first.', sessionId: S1, anchor: 'turn-5' },
        { kind: 'cant', at: '2026-11-08T10:00:05Z', person: 'Person 4821', project: 'Heist', text: 'Looks like it said it can’t: “I cannot do that.”', sessionId: S2, anchor: 'turn-2' },
        { kind: 'stopped', at: '2026-11-07T10:00:05Z', person: 'the owner (you)', project: 'no project', text: 'Ended in an error (no conversation recorded)', sessionId: null, anchor: null },
    ],
    totals: { 'tool-failed': 1, garbled: 0, cant: 1, 'asked-again': 0, stopped: 1 },
    topTools: [{ tool: 'makeToolCard', label: 'Make a tool card', failures: 1, lastReason: 'needs a clip first.', lastAt: '2026-11-08T10:01:10Z' }],
};

let struggleStatus: number;
let struggleBody: Record<string, unknown>;
const urls: string[] = [];
function fakeFetch(url: string) {
    urls.push(url);
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
    if (url.startsWith('/api/observability/ad-struggles')) return json(struggleStatus, struggleBody);
    if (url.includes('session=')) {
        const sid = /session=([^&]+)/.exec(url)![1];
        const item = (seq: number, kind: string, text: string) => ({ seq, at: '2026-11-08T10:00:00Z', kind, payload: { text, tool: 'makeToolCard', ok: false, message: text }, calls: [] });
        return json(200, { ok: true, notes: [], conversation: { sessionId: sid, who: 'You', projectId: null, projectName: 'The Long Night', startedAt: '2026-11-08T10:00:00Z',
            items: [1, 2, 3, 4, 5, 6].map((s) => item(s, s === 5 ? 'tool-step' : 'director-message', `turn ${s}`)), unmatchedCalls: [], cost: 0 } });
    }
    return json(200, { ok: true, range: '7d', sessions: [], jobs: [], people: [], notes: [] });
}

/** The AD tab → People tab hand-off, the same wiring as ObservabilityClient (openSession(id, anchor)). */
function Harness() {
    const [tab, setTab] = useState<'ad' | 'people'>('ad');
    const [session, setSession] = useState<string | null>(null);
    const [anchor, setAnchor] = useState<string | null>(null);
    const openSession = (id: string | null, at: string | null = null) => { setSession(id); setAnchor(at); setTab('people'); };
    return tab === 'ad'
        ? <ADStruggles range="7d" onOpen={(id, at) => openSession(id, at)} />
        : <ConversationsTab range="7d" sessionId={session} onOpen={(id) => { setSession(id); setAnchor(null); }} anchor={anchor} />;
}

let host: HTMLDivElement;
let root: Root;
const scrolled: string[] = [];
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
async function mount() {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(<Harness />); });
    await flush();
}

beforeEach(() => {
    struggleStatus = 200;
    struggleBody = { ok: true, range: '7d', ...REPORT, notes: [] };
    urls.length = 0;
    scrolled.length = 0;
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.id); } as Element['scrollIntoView'];
});
afterEach(() => {
    act(() => root?.unmount());
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
});

describe('OBS-3 · Where the AD struggles', () => {
    it('shows totals, the tools that fail most, and the lines grouped by kind (same range as the tab)', async () => {
        await mount();
        expect(urls[0]).toBe(strugglesUrl('7d'));
        expect(q('[data-testid="ad-struggles"] h2')?.textContent).toBe('Where the AD struggles');
        // OBS-READ: the same 5 labels + numbers, now as summary tiles (number on top, label under) — was one run-on line.
        const tiles = [...host.querySelectorAll('[data-testid="struggle-totals"] [data-testid="struggle-total"]')].map((t) => `${t.textContent!.replace(/^\d+/, '')} ${t.querySelector('b')!.textContent}`);
        expect(tiles.join(' · ')).toBe('Tool failed 1 · Tool call garbled 0 · Said it can’t 1 · Asked again 0 · Stopped / errored 1');
        expect(q('[data-testid="struggle-top-tools"]')?.textContent).toContain('Make a tool card1needs a clip first.');
        const groups = [...host.querySelectorAll('[data-testid="struggle-group"]')].map((g) => g.getAttribute('data-kind'));
        expect(groups).toEqual(['tool-failed', 'cant', 'stopped']);
        const first = q('[data-testid="struggle-line"]')!.textContent!;
        // OBS-READ: one scannable row — who · project, WHAT (bold), the reason on its own line.
        expect(first).toContain('the owner (you) · The Long Night');
        expect(q('[data-testid="struggle-line"] .obs-ev-what')?.textContent).toBe('Make a tool card failed');
        expect(q('[data-testid="struggle-line"] .obs-ev-why')?.textContent).toBe('needs a clip first.');
        // A moment with no recorded conversation is plain text, not a dead button.
        expect(q('[data-testid="struggle-line"][data-kind="stopped"] button')).toBeNull();
    });

    it('OBS-READ: the 4 bucket tiles carry the bucket numbers; a tile click still shows just that bucket', async () => {
        struggleBody = { ...struggleBody, buckets: { real: 2, 'honest-no': 1, quality: 0, test: 0 } };
        await mount();
        const tiles = [...host.querySelectorAll('[data-testid="struggle-bucket"]')] as HTMLElement[];
        expect(tiles.map((t) => [t.dataset.bucket, t.querySelector('b')!.textContent, t.textContent!.replace(/^\d+/, '')])).toEqual([
            ['real', '2', 'Real problems'], ['honest-no', '1', 'Honest no’s'.replace('’', "'")], ['quality', '0', 'Quality catches'], ['test', '0', 'Tests'],
        ]);
        expect(tiles[0].parentElement!.className).toBe('obs-sum--bad');
        await act(async () => { tiles[1].click(); });
        expect(tiles[1].dataset.on).toBe('yes');
        expect(q('[data-testid="struggle-top-tools"]')).toBeNull(); // the real-problem tools hide when honest no's are picked
        expect(q('[data-testid="struggle-group"][data-kind="cant"]')).toBeNull();
    });

    it('click a line → that conversation opens on the People side, scrolled to that exact turn', async () => {
        await mount();
        await act(async () => { (q('[data-testid="struggle-line"][data-kind="tool-failed"] button') as HTMLElement).click(); });
        await flush();
        expect(urls.some((u) => u.includes(`session=${S1}`))).toBe(true);
        expect(q('[data-testid="conv-detail"]')).toBeTruthy();
        expect(scrolled).toEqual(['turn-5']);
        expect(q('#turn-5')?.getAttribute('data-here')).toBe('yes');
        expect(host.querySelectorAll('[data-here="yes"]')).toHaveLength(1);
    });

    it('OBS-MORE: "More" shows the whole reason the short line cut, "Less" shortens it again', async () => {
        const LONG = 'printShotPrevis has no setting "scene"; no setting "setup" Its settings are: shot. Nothing ran and nothing was set — call it again with only the shot, then the take prints.';
        struggleBody = { ok: true, range: '7d', ...REPORT, notes: [], lines: [{ ...REPORT.lines[0], text: 'Print a take failed — printShotPrevis has no setting "scene"…', full: `Print a take failed — ${LONG}` }, ...REPORT.lines.slice(1)] };
        await mount();
        const line = () => q('[data-testid="struggle-line"][data-kind="tool-failed"]')!;
        expect(line().querySelector('.obs-ev-why')!.textContent).not.toContain('then the take prints');
        await act(async () => { (line().querySelector('.obs-ev-more') as HTMLElement).click(); });
        expect(line().querySelector('.obs-ev-why')!.textContent).toBe(LONG);
        expect(line().className).toContain('obs-ev--open');
        await act(async () => { (line().querySelector('.obs-ev-more') as HTMLElement).click(); });
        expect(line().querySelector('.obs-ev-why')!.textContent).not.toContain('then the take prints');
    });

    it('the other line opens the other session at its own turn', async () => {
        await mount();
        await act(async () => { (q('[data-testid="struggle-line"][data-kind="cant"] button') as HTMLElement).click(); });
        await flush();
        expect(urls.some((u) => u.includes(`session=${S2}`))).toBe(true);
        expect(scrolled).toEqual(['turn-2']);
    });

    it('a failed load says why — never an empty list that reads as "no problems"', async () => {
        struggleStatus = 502; struggleBody = { ok: false, error: 'The StoryTown cloud refused the read of ad_metrics: boom' };
        await mount();
        expect(q('[data-testid="struggles-error"]')?.textContent).toBe('The StoryTown cloud refused the read of ad_metrics: boom');
        expect(q('[data-testid="struggles-none"]')).toBeNull();
    });

    it('nothing went wrong → says so plainly (zeros in the totals)', async () => {
        struggleBody = { ok: true, lines: [], totals: { 'tool-failed': 0, garbled: 0, cant: 0, 'asked-again': 0, stopped: 0 }, topTools: [], notes: [] };
        await mount();
        expect(q('[data-testid="struggles-none"]')?.textContent).toContain('Nothing went wrong');
    });
});
