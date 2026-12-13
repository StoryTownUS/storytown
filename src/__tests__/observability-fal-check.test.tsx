// @vitest-environment jsdom
/* grid-locks PART 1 (owner GO 2026-12-08): the Models page shows the weekly fal check — an amber line on the drifted
   cell, "fal changes waiting: N" in the top numbers, the last check time, and a check that couldn't reach fal says so
   (never "all good"). Static render of the REAL matrix. */
import { describe, it, expect, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelsMatrix } from '@/app/observability/ModelsView';
import { buildModelMatrix } from '@/lib/observability/model-matrix';
import { GRID } from '@/lib/studio-bridge/grid';
import type { FalDriftReport } from '@/lib/studio-bridge/catalog/fal-drift';
import { FILTER_STORE_KEY } from '@/lib/observability/model-page-filter';
// models-page-filters: the page remembers filters per tab in localStorage — every test starts clean.
beforeEach(() => { globalThis.localStorage?.removeItem?.(FILTER_STORE_KEY); });

const MATRIX = buildModelMatrix(GRID);
const noop = () => {};
const report = (over: Partial<FalDriftReport> = {}): FalDriftReport => ({
    checkedAt: '2026-12-08T07:00:00.000Z', by: 'cron', ok: true, endpoints: 112, prices: [], switches: {},
    lines: [
        { endpoint: 'fal-ai/veo3.1', manifestIds: ['fal-veo31'], kind: 'new-option', words: 'fal now offers resolution 4k — not in the app' },
        { endpoint: 'fal-ai/iclight-v2', manifestIds: ['fal-iclight'], kind: 'deprecated', words: 'fal marks fal-ai/iclight-v2 deprecated (no replacement named)' },
    ],
    ...over,
});
const doc = (r: FalDriftReport | null) => {
    const d = document.createElement('div');
    d.innerHTML = renderToStaticMarkup(<ModelsMatrix data={{ grid: [], matrix: MATRIX, grades: [], gradesReady: true }} held={{}} onScore={noop} onNote={noop} onRecommend={noop} falCheck={{ report: r }} onCheckFal={noop} />);
    return d;
};

describe('Models page — weekly fal check', () => {
    it('an amber line on the drifted cell + the count + when it was checked', () => {
        const d = doc(report());
        const cell = [...d.querySelectorAll('[data-fal-drift]')].map((e) => e.textContent);
        expect(cell).toContain('fal now offers resolution 4k — not in the app');
        expect(d.querySelector('[data-fal-waiting]')!.textContent).toBe('2fal changes waiting');
        expect(d.querySelector('[data-fal-check]')!.textContent).toContain('fal checked 8 Dec 07:00 UTC (weekly) · 112 endpoints · 2 changes');
        expect(d.querySelector('[data-fal-check]')!.textContent).toContain('Check fal now');
        // a manifest no tab shows still gets its line (never dropped)
        expect(d.querySelector('[data-fal-offgrid]')!.textContent).toContain('fal-iclight (not on this tab): fal marks fal-ai/iclight-v2 deprecated');
    });

    it('could not reach fal = "couldn\'t check fal (reason)", count "—", never "all good"', () => {
        const d = doc(report({ ok: false, error: 'fal is rate-limiting the model check (try again in 40 s)', lines: [] }));
        expect(d.querySelector('[data-fal-check]')!.textContent).toContain('couldn\'t check fal (fal is rate-limiting the model check (try again in 40 s))');
        expect(d.querySelector('[data-fal-waiting]')!.textContent).toBe('—fal changes waiting');
    });

    it('never checked says so', () => {
        expect(doc(null).querySelector('[data-fal-check]')!.textContent).toContain('fal not checked yet (weekly, Mondays 07:00 UTC)');
    });
});
