/**
 * TOOLS-H2 — the AD can add, set and run the Grade card (same function as the card's own
 * button). One action, two doors: addToolCard = the SAME `planToolCardForClip('grade', …)`
 * placement the canvas Tools menu would use (tool-card-door.ts); makeToolCard = the card's own
 * run door (`runGradeCard` fresh / `resumeFinishingCard(GRADE_CARD, …)` to check a pending job).
 * The AD may only pick an AI-look engine (a `toolEngines('grade', ctx, {medium:'video'})` id) —
 * never the free Exact colour tool, and never a picture-only colour-correction cell (fal Color
 * Correction — real GRID cell, job 'grade', pictures-only).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const VIDEO_ENGINE = { manifestId: 'fal-ltx-hdr', modelId: 'ltx-2-3-quality-hdr' };
const PICTURE_ENGINE = { manifestId: 'fal-color-correction', modelId: 'fal-post-processing-color-correction' };
const videoId = `${VIDEO_ENGINE.manifestId}|${VIDEO_ENGINE.modelId}`;
const pictureId = `${PICTURE_ENGINE.manifestId}|${PICTURE_ENGINE.modelId}`;

const h = vi.hoisted(() => ({
    adder: null as null | ((kind: string, clipId: string) => unknown),
    deps: null as null | Record<string, unknown>,
    noDoor: false,
    runGradeCard: vi.fn(),
    resumeFinishingCard: vi.fn(),
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    getToolCardAdder: () => h.adder,
    get getToolCardRunDeps() { return h.noDoor ? undefined : () => h.deps; },
}));
vi.mock('@/components/vpb/ltx/grade-card-run', () => ({ runGradeCard: h.runGradeCard }));
vi.mock('@/components/vpb/ltx/finishing-card-run', () => ({ resumeFinishingCard: h.resumeFinishingCard, runFinishingCard: vi.fn() }));

// Real GRID (same pattern as ad-tool-cards.test.ts) — the browser's key bag holds a fal key,
// which is enough to make BOTH real job-'grade' cells usable: the video-medium LTX HDR grade
// and the pictures-only fal Color Correction (CapabilityCategory-filtered OUT by {medium:'video'}).
const keys = vi.hoisted(() => ({ names: ['fal'] as string[] }));
vi.mock('@/lib/studio-bridge/browser-truth', async () => {
    const { keyFieldSet } = await import('@/lib/studio-bridge/cell-truth');
    return { browserTruthContext: () => ({ keyBag: keyFieldSet(keys.names), gpuReachable: false, today: '2026-11-07' }) };
});

import { addToolCard, makeToolCard, TOOL_CARD_KINDS } from '@/lib/assistant-director/ad-muybridge-tools';
import { GRADE_CARD } from '@/components/vpb/grade-card';

type N = { id: string; type?: string; data?: Record<string, unknown> };
function canvas(nodes: N[]) {
    const update = vi.fn((id: string, patch: Record<string, unknown>) => {
        const n = nodes.find((x) => x.id === id);
        if (n) n.data = { ...(n.data ?? {}), ...patch };
    });
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData: update, clipKeyOfNode: () => undefined };
    return update;
}

beforeEach(() => {
    h.adder = null; h.deps = null; h.noDoor = false;
    h.runGradeCard.mockReset(); h.resumeFinishingCard.mockReset();
});

describe('TOOL_CARD_KINDS / kindOfNode — grade is a real door, not a hand-list gap', () => {
    it('TOOL_CARD_KINDS includes grade', () => {
        expect(TOOL_CARD_KINDS).toContain('grade');
    });
    it('a gradeNode is recognised by makeToolCard (not rejected as "not a Matte/Merge/finishing tool card")', async () => {
        canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: { engine: VIDEO_ENGINE } }]);
        h.runGradeCard.mockResolvedValue({ ok: true, mediaKey: 'mk:grade:1' });
        const r = await makeToolCard.run({ cardId: 'g1' });
        expect(r.ok).toBe(true);
        expect(h.runGradeCard).toHaveBeenCalledWith('g1', h.deps);
    });
});

describe('addToolCard kind "grade" — same placement door, no AD-only copy', () => {
    it('calls the registered adder with kind "grade" + clipId', async () => {
        const adder = vi.fn(() => ({ ok: true as const, cardId: 'grade-1' }));
        h.adder = adder;
        const r = await addToolCard.run({ kind: 'grade', clipId: 'clip-9' });
        expect(adder).toHaveBeenCalledWith('grade', 'clip-9');
        expect(r.ok).toBe(true);
    });
});

describe('makeToolCard — engine pick must be a video-medium Grade engine', () => {
    it('a real job-"grade" cell OUTSIDE the video-medium filter → loud refusal (fal Color Correction, pictures-only)', async () => {
        canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: {} }]);
        const r = await makeToolCard.run({ cardId: 'g1', engine: pictureId });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/not a Grade engine/i);
        expect(h.runGradeCard).not.toHaveBeenCalled();
    });
    it('an unknown id entirely → loud refusal', async () => {
        canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: {} }]);
        const r = await makeToolCard.run({ cardId: 'g1', engine: 'nope|nope' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/not a Grade engine/i);
    });
    it('no engine picked yet (card default = Exact) → refused, never silently runs Exact', async () => {
        canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: {} }]);
        const r = await makeToolCard.run({ cardId: 'g1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/pick a grade engine/i);
        expect(r.message).toMatch(/exact/i);
        expect(h.runGradeCard).not.toHaveBeenCalled();
    });
    it('a valid video-medium engine id → picked onto the card, then run fresh', async () => {
        const update = canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: {} }]);
        h.runGradeCard.mockResolvedValue({ ok: true, mediaKey: 'mk:grade:2' });
        const r = await makeToolCard.run({ cardId: 'g1', engine: videoId });
        expect(r.ok).toBe(true);
        expect(update).toHaveBeenCalledWith('g1', expect.objectContaining({ engine: VIDEO_ENGINE }));
        expect(h.runGradeCard).toHaveBeenCalledWith('g1', h.deps);
    });
});

describe('makeToolCard — Grade settings rows == what the card itself draws', () => {
    it('accepts strength and prompt (the card\'s AI-engine knobs), writes them before the run', async () => {
        const update = canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: { engine: VIDEO_ENGINE } }]);
        h.runGradeCard.mockResolvedValue({ ok: true, mediaKey: 'mk:grade:3' });
        const r = await makeToolCard.run({ cardId: 'g1', settings: { strength: 0.8, prompt: 'warmer, golden hour' } });
        expect(r.ok).toBe(true);
        expect(update).toHaveBeenCalledWith('g1', expect.objectContaining({ settings: { strength: 0.8, prompt: 'warmer, golden hour' } }));
    });
    it('refuses an unknown settings key, naming the real ones (strength, prompt)', async () => {
        canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: { engine: VIDEO_ENGINE } }]);
        const r = await makeToolCard.run({ cardId: 'g1', settings: { lift: 1.2 } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/strength/);
        expect(r.message).toMatch(/prompt/);
        expect(h.runGradeCard).not.toHaveBeenCalled();
    });
    it('a pending job refuses new settings/output, pointing at check-it-again instead', async () => {
        canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: { engine: VIDEO_ENGINE, pending: true } }]);
        const r = await makeToolCard.run({ cardId: 'g1', settings: { strength: 0.5 } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/already being made/i);
        expect(h.resumeFinishingCard).not.toHaveBeenCalled();
    });
    it('pending, no new args → resumes through resumeFinishingCard(GRADE_CARD, …)', async () => {
        canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: { engine: VIDEO_ENGINE, pending: true } }]);
        h.resumeFinishingCard.mockResolvedValue({ ok: true, mediaKey: 'mk:grade:4' });
        const r = await makeToolCard.run({ cardId: 'g1' });
        expect(r.ok).toBe(true);
        expect(h.resumeFinishingCard).toHaveBeenCalledWith(GRADE_CARD, 'g1', h.deps);
    });
});
