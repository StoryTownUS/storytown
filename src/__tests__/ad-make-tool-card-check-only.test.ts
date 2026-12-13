/**
 * TOOLS-H10 — "check on the kept job" must NEVER start a new paid job.
 * Axon live run 2026-11-08: the AD called makeToolCard to "check" an Upscale card whose job was lost;
 * pending was false, so makeToolCard ran runFinishingCard = a NEW paid SeedVR2 job. `checkOnly:true`
 * only ever resumes a kept job; with no kept job it refuses in plain words and runs nothing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    deps: null as null | Record<string, unknown>,
    runMatteCard: vi.fn(),
    resumeMatteCard: vi.fn(),
    runMergeCard: vi.fn(),
    runGradeCard: vi.fn(),
    runFinishingCard: vi.fn(),
    resumeFinishingCard: vi.fn(),
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    getToolCardRunDeps: () => h.deps,
}));
vi.mock('@/components/vpb/ltx/matte-card-run', () => ({ runMatteCard: h.runMatteCard, resumeMatteCard: h.resumeMatteCard }));
vi.mock('@/components/vpb/ltx/merge-card-run', () => ({ runMergeCard: h.runMergeCard }));
vi.mock('@/components/vpb/ltx/grade-card-run', () => ({ runGradeCard: h.runGradeCard }));
vi.mock('@/components/vpb/ltx/finishing-card-run', () => ({
    runFinishingCard: h.runFinishingCard,
    resumeFinishingCard: h.resumeFinishingCard,
}));
vi.mock('@/lib/studio-bridge/browser-truth', async () => {
    const { keyFieldSet } = await import('@/lib/studio-bridge/cell-truth');
    return { browserTruthContext: () => ({ keyBag: keyFieldSet(['fal']), gpuReachable: false, today: '2026-11-08' }) };
});

import { makeToolCard } from '@/lib/assistant-director/ad-muybridge-tools';

type N = { id: string; type?: string; data?: Record<string, unknown> };
function canvas(nodes: N[]) {
    const update = vi.fn((id: string, patch: Record<string, unknown>) => {
        const n = nodes.find((x) => x.id === id);
        if (n) n.data = { ...(n.data ?? {}), ...patch };
    });
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData: update, clipKeyOfNode: () => undefined };
    return update;
}
const UPSCALE_ENGINE = { manifestId: 'fal-ltx-decompression', modelId: 'ltx-2-3-quality-decompression' };
const BRIA = { manifestId: 'fal-bria-video-matte', modelId: 'bria-video-matte' };

beforeEach(() => {
    h.deps = null;
    for (const f of [h.runMatteCard, h.resumeMatteCard, h.runMergeCard, h.runGradeCard, h.runFinishingCard, h.resumeFinishingCard]) f.mockReset();
});

describe('makeToolCard checkOnly — a check never starts a new paid job', () => {
    it('checkOnly + no kept job → ok:false "Nothing is being made", runFinishingCard never called', async () => {
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: UPSCALE_ENGINE } }]);
        const r = await makeToolCard.run({ cardId: 'upscale-1', checkOnly: true });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('Nothing is being made');
        expect(r.message).toMatch(/Upscale/);
        expect(r.message).toMatch(/paid run/);
        expect(r.message).toMatch(/call makeToolCard without checkOnly — the app shows the director its Go-ahead card/); // AD-CHANGE-IT failure a: never "ask in words"
        expect(h.runFinishingCard).toHaveBeenCalledTimes(0);
        expect(h.resumeFinishingCard).toHaveBeenCalledTimes(0);
    });
    it('the precheck refuses the same call BEFORE any ask card (nothing to approve)', async () => {
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: UPSCALE_ENGINE } }]);
        const refused = await makeToolCard.precheck!({ cardId: 'upscale-1', checkOnly: true });
        expect(refused).toContain('Nothing is being made');
        // a real check (kept job) and a plain make pass the precheck untouched
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: UPSCALE_ENGINE, pending: { requestId: 'x' } } }]);
        expect(await makeToolCard.precheck!({ cardId: 'upscale-1', checkOnly: true })).toBeNull();
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: UPSCALE_ENGINE } }]);
        expect(await makeToolCard.precheck!({ cardId: 'upscale-1' })).toBeNull();
    });
    it('checkOnly + kept job → resumeFinishingCard once, runFinishingCard 0 times', async () => {
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: UPSCALE_ENGINE, pending: { requestId: 'x' } } }]);
        h.resumeFinishingCard.mockResolvedValue({ ok: 'pending' });
        const r = await makeToolCard.run({ cardId: 'upscale-1', checkOnly: true });
        expect(h.resumeFinishingCard).toHaveBeenCalledTimes(1);
        expect(h.runFinishingCard).toHaveBeenCalledTimes(0);
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/still being made/);
    });
    it('no checkOnly + no kept job → runFinishingCard once (today\'s make, unchanged)', async () => {
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: UPSCALE_ENGINE } }]);
        h.runFinishingCard.mockResolvedValue({ ok: 'pending' });
        await makeToolCard.run({ cardId: 'upscale-1' });
        expect(h.runFinishingCard).toHaveBeenCalledTimes(1);
        expect(h.resumeFinishingCard).toHaveBeenCalledTimes(0);
    });
    it('Matte: checkOnly + no kept job → refused, runMatteCard never called; kept job → resumeMatteCard', async () => {
        canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: BRIA } }]);
        const r = await makeToolCard.run({ cardId: 'matte-1', checkOnly: true });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('Nothing is being made');
        expect(h.runMatteCard).toHaveBeenCalledTimes(0);
        canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: BRIA, pending: { requestId: 'x' } } }]);
        h.resumeMatteCard.mockResolvedValue({ ok: 'pending' });
        await makeToolCard.run({ cardId: 'matte-1', checkOnly: true });
        expect(h.resumeMatteCard).toHaveBeenCalledTimes(1);
        expect(h.runMatteCard).toHaveBeenCalledTimes(0);
    });
    it('Grade: checkOnly + no kept job → refused, runGradeCard never called', async () => {
        canvas([{ id: 'grade-1', type: 'gradeNode', data: {} }]);
        const r = await makeToolCard.run({ cardId: 'grade-1', checkOnly: true });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('Nothing is being made');
        expect(h.runGradeCard).toHaveBeenCalledTimes(0);
        expect(h.resumeFinishingCard).toHaveBeenCalledTimes(0);
    });
    it('Merge: checkOnly → nothing kept to check, runMergeCard never called', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        const r = await makeToolCard.run({ cardId: 'merge-1', checkOnly: true });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('Nothing is being made');
        expect(h.runMergeCard).toHaveBeenCalledTimes(0);
    });
    it('the ask never offers a paid run for a check; a plain make keeps the paid-run ask', () => {
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: UPSCALE_ENGINE } }]);
        expect(makeToolCard.ask!({ cardId: 'upscale-1' })).toMatch(/paid job/);
        expect(makeToolCard.ask!({ cardId: 'upscale-1', checkOnly: true })).not.toMatch(/paid job|It costs/);
    });
    it('description + params name checkOnly and warn a plain call STARTS A NEW PAID JOB', () => {
        expect(makeToolCard.description).toContain('checkOnly');
        expect(makeToolCard.description).toContain('STARTS A NEW PAID JOB');
        expect(makeToolCard.description).not.toMatch(/call makeToolCard again later to CHECK it/);
        expect(makeToolCard.params.find((p) => p.id === 'checkOnly')?.type).toBe('boolean');
    });
});
