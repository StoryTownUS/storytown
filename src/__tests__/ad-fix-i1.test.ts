// @vitest-environment jsdom
/* AD-FIX I1 (Klotho rerun 5, 2026-11-17) — the video card tells the truth about the first frame, and "cheapest" sets the
   engine. No paid calls: requests are BUILT (manifest requestTransformer), never sent.
     KR5-1  (now locked by video-j2-two-tools.test.tsx — VIDEO-J2 made First frame / Ingredients two tools) ONE truth for "start from": a shot that starts from its first frame goes to the engine's IMAGE-TO-VIDEO
            endpoint with that picture as the first frame; references ride only when that same endpoint takes them,
            else they are on the card's Skips line ("<engine> takes a first frame or references, not both"). An engine
            with no real first-frame mode is a plain stop ("<engine> can't start from a picture — it makes the shot from
            references"). Verified on fal's queue OpenAPI 2026-11-17: kling/v4/image-to-video = start_image_url,
            end_image_url, middle_image_urls (no references); kling/v4/reference-to-video = image_urls (+ an optional
            start_image_url that did NOT open the video in rerun 5); kling/v4/flash/image-to-video = start_image_url only.
     KR5-4  makeSegment `sort` (or "on the cheapest engine" in the director's words) → the #1 of the SAME ranking
            listVideoEngines says, set as the engine before the card — never the shot's old engine. */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-17' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { listVideoEngines, sortPrecheck, sortAskedIn, makeSegment } from '@/lib/assistant-director/ad-muybridge-tools';
import { videoAskFor } from '@/lib/assistant-director/ad-budget';
import { videoCell } from '@/components/vpb/ltx/video-cell';

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-17T12:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

/* KR5-1's per-engine "start from" lock was REPLACED by VIDEO-J2 (owner 2026-11-17, two locked tools — First frame |
   Ingredients): src/__tests__/video-j2-two-tools.test.tsx (every engine × each mode → the built request). */

describe('KR5-4 — "on the cheapest engine" sets the engine the list ranks first', () => {
    const SEG = { id: 'seg-1a', timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'image-to-video', source: {}, prompt: 'The conductor bows.',
        modelPick: 'fal-minimax-h3-max|minimax-h3-max', firstKey: 'shot-img:1a', status: 'draft', createdAt: 0, updatedAt: 0 };
    const seed = () => {
        useProjectStore.setState({ project: { id: 'p1', name: 'Klotho', scenes: [], shotRows: [], bibleEntities: [] } } as never);
        useSegments.setState({ projectId: 'p1', segments: [SEG as never] });
    };
    it('the director\'s words name the sort', () => {
        expect(sortAskedIn("Make shot 1A's 5 second video on the cheapest engine.")).toBe('cheapest');
        expect(sortAskedIn("Make shot 1B's video on the best engine.")).toBe('best');
        expect(sortAskedIn('Make shot 1B with Kling 4.0.')).toBeUndefined();
        expect(makeSegment.params.find((p) => p.id === 'sort')?.options).toEqual(['cheapest', 'best']);
    });
    it('a shot on MiniMax H3 Max + "cheapest" → the card\'s engine = listVideoEngines\' #1 (never MiniMax H3 Max)', async () => {
        seed();
        const list = await listVideoEngines.run({ segmentId: 'seg-1a', sort: 'cheapest' });
        const top = (list.data as { ranked: Array<{ id: string }> }).ranked[0].id;
        expect(top).not.toBe('fal-minimax-h3-max|minimax-h3-max');
        const args: Record<string, unknown> = { segmentId: 'seg-1a' };
        expect(await sortPrecheck(args, "Make shot 1A's 5 second video on the cheapest engine.")).toBeNull();
        expect(args.engine).toBe(top);
        expect(args.sortPicked).toMatch(/\w/);
        // the pay card prices THESE args → the same engine
        const ask = await videoAskFor({ key: 'makeSegment' }, args);
        if ('error' in ask) throw new Error(ask.error);
        const cell = await videoCell(ask);
        if ('error' in cell) throw new Error(cell.error);
        expect(cell.pick).toBe(top);
    });
    it('an engine the director named wins; a bad sort is refused; sort=best picks the best list\'s #1', async () => {
        seed();
        const named: Record<string, unknown> = { segmentId: 'seg-1a', engine: 'Kling 4.0' };
        expect(await sortPrecheck(named, 'make it on the cheapest engine with Kling 4.0')).toBeNull();
        expect(named.engine).toBe('Kling 4.0');
        expect(await sortPrecheck({ segmentId: 'seg-1a', sort: 'fastest' })).toMatch(/sort must be "cheapest" or "best"/);
        const best = await listVideoEngines.run({ segmentId: 'seg-1a', sort: 'best' });
        const args: Record<string, unknown> = { segmentId: 'seg-1a', sort: 'best' };
        expect(await sortPrecheck(args, '')).toBeNull();
        expect(args.engine).toBe((best.data as { ranked: Array<{ id: string }> }).ranked[0].id);
    });
});
