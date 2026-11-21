/* H-RUN-85 / H-RUN-98 guard (live 2026-11-11: a SeedVR2 4K upscale finished, 3840×2160 made, no usage row ~30 min
   later). A finished finishing job is written to the usage list EXACTLY once — whichever door sees it finish (the
   run's own poll, the card's resume, a filed-result retry) — and a finished body without `_usage` still writes a
   row (from the job's own cost), never nothing. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const rows = vi.hoisted(() => ({ list: [] as Array<Record<string, unknown>> }));
vi.mock('@/lib/fetchAI', () => ({ recordUsageFromResponse: (d: Record<string, unknown>) => { if (d._usage) rows.list.push(d._usage as Record<string, unknown>); } }));
vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: (e: Record<string, unknown>) => { rows.list.push(e); }, setGpuShareWords: () => {} }));

import { recordFinishedJob } from '@/lib/studio-bridge/finishing-tool';

const store = new Map<string, string>();
beforeEach(() => {
    rows.list = [];
    store.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
    };
});

const cell = { doorModelId: 'seedvr2', door: { manifestId: 'fal-seedvr' } } as never;

describe('a finished finishing job → exactly one usage row', () => {
    it('the run sees it finish, then a resume/retry sees it again → one row', async () => {
        const done = { done: true, generationId: 'req-1', cost: 0.9953, _usage: { channel: 'video', estimatedCost: 0.9953, provider: 'fal-seedvr', model: 'seedvr2' } };
        await recordFinishedJob(done, 'req-1|fal-ai/seedvr/upscale/video', cell);
        await recordFinishedJob(done, 'req-1|fal-ai/seedvr/upscale/video', cell);
        await recordFinishedJob({ ...done, _usage: undefined }, 'other-handle', cell); // a filed-result retry, same maker id
        expect(rows.list).toHaveLength(1);
        expect(rows.list[0].estimatedCost).toBe(0.9953);
    });
    it('a finished body with no _usage (an old resume token) still writes its row from the job\'s cost', async () => {
        await recordFinishedJob({ done: true, cost: 0.5, metadata: { model: 'seedvr2' } }, 'job-9', cell);
        expect(rows.list).toEqual([expect.objectContaining({ provider: 'fal-seedvr', model: 'seedvr2', estimatedCost: 0.5, generationId: 'job-9' })]);
    });
});
