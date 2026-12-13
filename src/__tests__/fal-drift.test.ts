/** LOCK (grid-locks PART 1, owner GO 2026-12-08): the weekly fal check reports what fal changed, in plain words, and a
 *  check that couldn't reach fal says so — never "all good". Fixtures = fal's real keyless answer, 2026-12-08
 *  (src/__tests__/fixtures/fal-drift/). No live calls: fetch is mocked. */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { driftLinesFor, parseFalModelFacts, parseFalPublicPrice, priceCheck } from '@/lib/studio-bridge/catalog/fal-drift';
import { fetchFalModelsByIds } from '@/lib/studio-bridge/manifests/fal-catalog-door';
import { runFalDriftCheck } from '@/lib/observability/fal-drift-check';
import { falSentEndpoints } from '@/lib/studio-bridge/fal-endpoints';

const FIX = path.join(process.cwd(), 'src/__tests__/fixtures/fal-drift');
const find = JSON.parse(readFileSync(path.join(FIX, 'find-mode.json'), 'utf8')) as { models: Array<{ endpoint_id: string }> };
const model = (id: string) => find.models.find((m) => m.endpoint_id === id)!;
const res = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    ({ status, ok: status >= 200 && status < 300, headers: new Headers(headers), json: async () => body, text: async () => String(body) }) as unknown as Response;

describe('fal-drift: reading fal\'s answer', () => {
    it('reads status, sizes and switches from the real Veo 3.1 schema', () => {
        const f = parseFalModelFacts(model('fal-ai/veo3.1'));
        expect(f.status).toBe('active');
        expect(f.enums.resolution).toEqual(['720p', '1080p', '4k']);
        expect(f.enums.duration).toEqual(['4s', '6s', '8s']);
        expect(f.switches).toContain('generate_audio');
    });

    it('reads a retirement date + replacement (Wan replace, real answer)', () => {
        const f = parseFalModelFacts(model('fal-ai/wan/v2.2-14b/animate/replace'));
        expect(f.retiresAt?.slice(0, 10)).toBe('2027-01-04');
        expect(f.replacement).toBe('minimax/h3-max/recast');
        expect(driftLinesFor(f.endpointId, ['fal-wan-animate-replace'], f, undefined, undefined)[0].words)
            .toBe('fal is retiring fal-ai/wan/v2.2-14b/animate/replace on 2027-01-04 → minimax/h3-max/recast');
    });

    it('a shape change upstream is loud', () => {
        expect(() => parseFalModelFacts({ metadata: {} })).toThrow(/shape changed upstream/);
    });
});

describe('fal-drift: plain lines', () => {
    const veo = parseFalModelFacts(model('fal-ai/veo3.1'));
    const sent = new Map([['resolution', new Set(['720p', '1080p'])], ['duration', new Set(['8s', '5s'])]]);

    it('gone, new sizes, values fal stopped taking', () => {
        expect(driftLinesFor('x/y', ['m'], null, undefined, undefined)).toEqual([{ endpoint: 'x/y', manifestIds: ['m'], kind: 'gone', words: 'fal no longer lists x/y — a run would fail' }]);
        const words = driftLinesFor('fal-ai/veo3.1', ['fal-veo31'], veo, sent, undefined).map((l) => l.words);
        expect(words).toContain('fal now offers resolution 4k — not in the app');
        expect(words).toContain('the app sends duration 5s — fal no longer accepts it (fal takes 4s, 6s, 8s)');
    });

    it('new switches only count against the LAST check (first check makes no "new" claim)', () => {
        expect(driftLinesFor('fal-ai/veo3.1', ['fal-veo31'], veo, sent, undefined).some((l) => l.kind === 'new-switch')).toBe(false);
        const last = veo.switches.filter((s) => s !== 'auto_fix');
        expect(driftLinesFor('fal-ai/veo3.1', ['fal-veo31'], veo, sent, last).find((l) => l.kind === 'new-switch')?.words)
            .toBe('fal added the on/off setting auto_fix — not in the app');
    });
});

describe('fal-drift: public price', () => {
    it('one price per second at a named size (LTX 2.5 Fast audio-to-video, real page)', () => {
        expect(parseFalPublicPrice(readFileSync(path.join(FIX, 'ltx-fast-a2v.llms.txt'), 'utf8'))).toEqual({ usd: 0.13, unit: 'second', size: '1080p' });
    });
    it('several prices in words = not checked, never a guess (Veo 3.1, real page)', () => {
        expect(parseFalPublicPrice(readFileSync(path.join(FIX, 'veo31.llms.txt'), 'utf8'))).toEqual({ why: 'fal lists 3 prices in words (by size or sound)' });
    });
    it('> 5% apart is a line; within 5% is the same', () => {
        expect(priceCheck('e', ['m'], { usd: 0.13, unit: 'second', size: '1080p' }, { usd: 0.1, unit: 'second' }).line?.words)
            .toBe('fal\'s price changed: the app shows $0.1 → fal now says $0.13 per second at 1080p');
        expect(priceCheck('e', ['m'], { usd: 0.104, unit: 'second' }, { usd: 0.1, unit: 'second' }).check.state).toBe('same');
        expect(priceCheck('e', ['m'], { usd: 0.1, unit: 'image' }, { usd: 0.1, unit: 'second' }).check.state).toBe('not-checked');
    });
});

describe('fal catalog door: batched find mode', () => {
    it('a 404 batch is split until the gone id stands alone; the rest are found', async () => {
        const fetchImpl = vi.fn(async (url: string) => {
            const ids = [...new URL(url).searchParams.getAll('endpoint_id')];
            if (ids.includes('gone/one')) return res(404, { error: { type: 'not_found', message: 'Endpoint(s) not found' } });
            return res(200, { models: ids.map((endpoint_id) => ({ endpoint_id })), next_cursor: null, has_more: false });
        });
        const r = await fetchFalModelsByIds(['a/1', 'gone/one', 'b/2', 'c/3'], fetchImpl as unknown as typeof fetch, { batchSize: 10 });
        expect(r.gone).toEqual(['gone/one']);
        expect([...r.found.keys()].sort()).toEqual(['a/1', 'b/2', 'c/3']);
        expect(String(fetchImpl.mock.calls[0][0])).toContain('expand=openapi-3.0&limit=4&endpoint_id=a%2F1');
    });

    it('honours retry-after on 429, sends the BYOK key, and refuses a paged answer', async () => {
        const sleep = vi.fn(async () => {});
        let n = 0;
        const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => (n++ === 0 ? res(429, {}, { 'retry-after': '7' }) : res(200, { models: [{ endpoint_id: 'a/1' }], has_more: false })));
        await fetchFalModelsByIds(['a/1'], fetchImpl as unknown as typeof fetch, { falKey: 'k-123', sleep });
        expect(sleep).toHaveBeenCalledWith(7000);
        expect((fetchImpl.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBe('Key k-123');
        const paged = vi.fn(async () => res(200, { models: [{ endpoint_id: 'a/1' }], has_more: true }));
        await expect(fetchFalModelsByIds(['a/1'], paged as unknown as typeof fetch)).rejects.toThrow(/has_more/);
    });
});

describe('the weekly check', () => {
    it('asks fal about every endpoint the manifests send', () => {
        expect(falSentEndpoints().size).toBeGreaterThan(100);
    });

    it('fal down = ok:false with the plain reason, never "all good"', async () => {
        const fetchImpl = vi.fn(async () => res(503, { error: { message: 'Service Unavailable' } }));
        const r = await runFalDriftCheck({ by: 'cron', fetchImpl: fetchImpl as unknown as typeof fetch, now: () => new Date('2026-12-08T07:00:00Z') });
        expect(r.ok).toBe(false);
        expect(r.error).toBe('fal\'s model API answered 503: Service Unavailable');
        expect(r.lines).toEqual([]);
    });
});
