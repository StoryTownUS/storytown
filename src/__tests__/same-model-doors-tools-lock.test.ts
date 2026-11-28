/* same-model-doors-tools lock (owner 2026-11-27: "we have a lot of keys inside fal.ai, so if one fails go to another one").
   The video EDIT tools get "same model, another door" from the ONE door table (VIDEO_SAME_MODEL_DOORS):
     - Wan 2.2 Animate Replace = ONE grid row with two doors (fal + Replicate);
     - the picked door's key missing → the same model on fal (said on the card);
     - Replicate out of credits (402) → the same model on fal, one plain line said; price = the door used;
     - both doors fail → a plain error, no other model ever tried.
   No paid calls: route() is stubbed. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls = vi.hoisted(() => ({ list: [] as string[], answer: {} as Record<string, () => unknown> }));
vi.mock('@/lib/studio-bridge/routing', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge/routing')>()),
    route: vi.fn(async (_req: unknown, _bag: unknown, opts?: { preferredProvider?: string }) => {
        const id = opts?.preferredProvider ?? '';
        calls.list.push(id);
        const a = calls.answer[id];
        if (!a) throw new Error(`no stub for ${id}`);
        return a();
    }),
}));

import { GRID } from '@/lib/studio-bridge/grid';
import { sameModelCells, VIDEO_SAME_MODEL_DOORS } from '@/lib/studio-bridge/same-model-doors';
import { runPerfTransferCell } from '@/lib/ai/perf-transfer-router';
import { videoCell } from '@/components/vpb/ltx/video-cell';
import { truthFromKeyBag } from '@/lib/studio-bridge/sound-cell';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { falWanReplaceUsd } from '@/lib/studio-bridge/manifests/fal-wan-animate-replace';

const FAL = 'fal-wan-animate-replace|fal-ai/wan/v2.2-14b/animate/replace';
const REP = 'wan-replicate|wan-2.2-animate-replace';
const BOTH = { FAL_KEY: 'fal-fake-key-123456', REPLICATE_API_TOKEN: 'r8_fake-token-1234567890' } as never;
const FAL_ONLY = { FAL_KEY: 'fal-fake-key-123456' } as never;
const ask = (cell: string) => ({ cell, drivingVideoUrl: 'https://cdn.example.com/actor.mp4', characterImageUrl: 'https://cdn.example.com/hero.png', duration: 5, resolution: '480p' });
const made = (provider: string, cost: number) => () => ({ provider, capability: 'performance-transfer', outputUrl: 'data:video/mp4;base64,AAAA', cost });

beforeEach(() => { calls.list = []; calls.answer = {}; });

describe('Wan 2.2 Animate Replace — one row, two doors', () => {
    it('the grid has ONE "Wan 2.2 Animate Replace" row with a fal door and a Replicate door', () => {
        const rows = GRID.filter((r) => r.cells.some((c) => c.menuId === FAL || c.menuId === REP));
        expect(rows.length).toBe(1);
        expect(rows[0].name).toBe('Wan 2.2 Animate Replace');
        expect(rows[0].cells.map((c) => c.menuId).sort()).toEqual([FAL, REP].sort());
        expect(rows[0].cells.every((c) => c.abilities?.includes('performance-transfer'))).toBe(true);
    });
    it('the door table lists it once; the picked door goes first', () => {
        expect(VIDEO_SAME_MODEL_DOORS['fal-wan-animate-replace']).toHaveLength(2);
        expect(sameModelCells(REP)).toEqual([REP, FAL]);
        expect(sameModelCells(FAL)).toEqual([FAL, REP]);
        expect(sameModelCells('fal-live-portrait|fal-ai/live-portrait')).toEqual([]); // no door row = no other door
    });
    it('every door the table names is a real manifest model (never invented)', () => {
        for (const doors of Object.values(VIDEO_SAME_MODEL_DOORS)) for (const d of doors) {
            const m = getProviderById(d.provider);
            expect(m, d.provider).toBeDefined();
            if (d.model && d.provider !== 'openrouter-video') expect(m!.models.some((x) => x.id === d.model), `${d.provider}|${d.model}`).toBe(true);
        }
    });
});

describe('the door that runs', () => {
    it('Replicate key missing → the card runs it on fal, said in one line', async () => {
        const c = await videoCell({ job: 'video-to-video', ability: 'performance-transfer', want: REP, seconds: 5, resolution: '480p' }, { ctx: truthFromKeyBag(FAL_ONLY), filmResolution: '480p' });
        if ('error' in c) throw new Error(c.error);
        expect(c.pick).toBe(FAL);
        expect(c.notes[0]).toBe('No Replicate key — runs Wan 2.2 Animate Replace on fal.ai instead.');
        expect(c.usd).toBeCloseTo(falWanReplaceUsd(5, '480p'), 4); // the price shown = the fal door's
    });
    it('Replicate key missing → the server run uses the fal door', async () => {
        calls.answer['fal-wan-animate-replace'] = made('fal-wan-animate-replace', 0.3);
        const r = await runPerfTransferCell(ask(REP), FAL_ONLY);
        expect(calls.list).toEqual(['fal-wan-animate-replace']);
        expect(r.cell).toBe(FAL);
        expect(r.doorLine).toMatch(/No Replicate key/);
    });
    it('Replicate 402 → the SAME model on fal, the line said, the price = fal\'s', async () => {
        calls.answer['wan-replicate'] = () => { throw new Error('wan-replicate: Replicate billing issue. Check your account at replicate.com.'); };
        calls.answer['fal-wan-animate-replace'] = made('fal-wan-animate-replace', 0.3);
        const r = await runPerfTransferCell(ask(REP), BOTH);
        expect(calls.list).toEqual(['wan-replicate', 'fal-wan-animate-replace']);
        expect(r.doorLine).toBe('Replicate is out of credits — ran Wan 2.2 Animate Replace on fal.ai instead.');
        expect(r.cell).toBe(FAL);
        expect(r.providerId).toBe('fal-wan-animate-replace');
        expect(r.cost).toBe(0.3);
    });
    it('both doors fail → a plain error, and no other model is tried', async () => {
        calls.answer['wan-replicate'] = () => { throw new Error('wan-replicate: Replicate billing issue.'); };
        calls.answer['fal-wan-animate-replace'] = () => { throw new Error('fal queue submit (fal-ai/wan/v2.2-14b/animate/replace) (HTTP 403) User is locked. Reason: Exhausted balance.'); };
        await expect(runPerfTransferCell(ask(REP), BOTH)).rejects.toThrow('Replicate is out of credits; fal.ai is out of credits. Nothing was made.');
        expect(calls.list).toEqual(['wan-replicate', 'fal-wan-animate-replace']);
    });
    it('a non-vendor failure (content check) never moves door', async () => {
        calls.answer['wan-replicate'] = () => { throw Object.assign(new Error('content blocked'), { category: 'content_filtered' }); };
        await expect(runPerfTransferCell(ask(REP), BOTH)).rejects.toThrow(/failed: content blocked/);
        expect(calls.list).toEqual(['wan-replicate']);
    });
    it('price of the fal door: seconds × 24 fps ÷ 16 × fal\'s rate (480p $0.04, 720p $0.08)', () => {
        expect(falWanReplaceUsd(5, '480p')).toBeCloseTo(0.3, 4);
        expect(falWanReplaceUsd(5, '720p')).toBeCloseTo(0.6, 4);
    });
});
