// @vitest-environment jsdom
/* obs-honest-counts — the pages SHOW the neutral number: AD tab "Asked you to approve: N" next to (never inside)
   "Real problems"; Run map "Asked you to approve: N" over the turns, and "Failed only" leaves out a turn whose only
   flag is a question. fetch is a stub: no network, no real data. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { ReactElement } from 'react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));
vi.mock('@/vendor/langfuse/trace-graph-view/components/TraceGraphView', () => ({ TraceGraphView: () => null }));

import { StrugglesView } from '@/app/observability/ADStruggles';
import { RunMapView } from '@/app/observability/RunMapView';
import type { RunTurnLine } from '@/lib/observability/run-map';

let host: HTMLDivElement;
let root: Root;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function mount(el: ReactElement) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(el); });
    await flush();
}
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

describe('obs-honest-counts · the neutral number on the pages', () => {
    it('AD tab: "Asked you to approve" is its own number, Real problems stays 0', async () => {
        await mount(<StrugglesView state={{ loading: false, error: null, notes: [], report: {
            lines: [], totals: { 'tool-failed': 0, garbled: 0, cant: 0, 'asked-again': 0, stopped: 0 },
            buckets: { real: 0, 'honest-no': 0, quality: 0, test: 0 }, topTools: [], asked: 94 } }} />);
        expect(q('[data-testid="struggle-asked"]')?.textContent).toBe('94Asked you to approve');
        expect(q('[data-bucket="real"] b')?.textContent).toBe('0');
    });
    it('Run map: the count is shown, and "Failed only" leaves out a question-only turn', async () => {
        const now = Date.now();
        const turns: RunTurnLine[] = [
            { sessionId: 's1', turn: 1, at: new Date(now - 3_600_000).toISOString(), words: 'Make shot 1C', level: 'question', ended: true, asked: 1 },
            { sessionId: 's2', turn: 2, at: new Date(now - 7_200_000).toISOString(), words: 'Paint the sky', level: 'error', ended: true, asked: 2 },
        ];
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            const body = new URL(url, 'http://x').searchParams.get('session')
                ? { ok: true, sessionId: 's1', turn: 1, turnId: 't', code: { repo: null, sha: null, note: null }, steps: [] }
                : { ok: true, turns, note: null };
            return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }));
        await mount(<RunMapView days={7} />);
        expect(q('[data-testid="rm-asked"]')?.textContent).toBe('Asked you to approve: 3 (questions, not failures)');
        // "Where it broke" lists only the error turn, never the question one.
        expect(q('[data-testid="rm-broke"]')?.textContent).not.toContain('Make shot 1C');
        const chip = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Failed only')!;
        await act(async () => { chip.click(); });
        await flush();
        const shown = [...host.querySelectorAll('[data-testid="rm-turn"]')].map((b) => b.textContent);
        expect(shown).toEqual([expect.stringContaining('Paint the sky')]);
    });
});
