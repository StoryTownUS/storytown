/**
 * TOOLS-AD5 — `setToolCard` sets a tool card's engine / Output / own knobs (and Grade's free Exact
 * colour controls) WITHOUT running it. One action, two doors:
 *   • the picks go through ONE shared write (`writeToolCardPicks`, ad-tool-card-picks.ts) that BOTH
 *     setToolCard and makeToolCard call (spied below — never a copy);
 *   • inside it, the engine pill's patch is `engineSwitchPatch` and the Exact rows' write is
 *     `gradeExactWrite` — the SAME functions the cards' own controls call (spied below);
 *   • nothing is ever run: no run/resume function, no job sender is called.
 * The reply is read BACK from the card (what the card now shows), never echoed from the args.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    deps: null as null | Record<string, unknown>,
    runFinishingCard: vi.fn(),
    resumeFinishingCard: vi.fn(),
    runMatteCard: vi.fn(),
    resumeMatteCard: vi.fn(),
    runMergeCard: vi.fn(),
    runGradeCard: vi.fn(),
    bin: [] as Array<{ id: string; mediaKey: string; label?: string; tags?: string[] }>,
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    get getToolCardRunDeps() { return () => h.deps; },
}));
vi.mock('@/components/vpb/ltx/finishing-card-run', () => ({ runFinishingCard: h.runFinishingCard, resumeFinishingCard: h.resumeFinishingCard }));
vi.mock('@/components/vpb/ltx/matte-card-run', () => ({ runMatteCard: h.runMatteCard, resumeMatteCard: h.resumeMatteCard }));
vi.mock('@/components/vpb/ltx/merge-card-run', () => ({ runMergeCard: h.runMergeCard }));
vi.mock('@/components/vpb/ltx/grade-card-run', () => ({ runGradeCard: h.runGradeCard }));
vi.mock('@/lib/bin-store', async (orig) => ({ ...(await orig<Record<string, unknown>>()), readBinAssets: () => h.bin }));
vi.mock('@/lib/studio-bridge/browser-truth', async () => {
    const { keyFieldSet } = await import('@/lib/studio-bridge/cell-truth');
    return { browserTruthContext: () => ({ keyBag: keyFieldSet(['fal']), gpuReachable: false, today: '2026-11-08' }) };
});
vi.mock('@/lib/studio-bridge/output-options', () => ({
    cardSettingsFor: () => [], // TOPAZ-TRIO: no engine-own settings on the mocked engines
    cardSizeNote: () => null,
    outputOptionsFor: () => ({
        manifestId: 'x', modelId: 'y',
        formats: ['x264 (.mp4)', 'prores4444 (.mov)'],
        quality: ['low', 'medium', 'high', 'maximum'],
        tiers: ['standard', 'pro'],
    }),
}));
// Spies on the shared functions — wrap the REAL ones so behaviour is unchanged.
vi.mock('@/lib/assistant-director/ad-tool-card-picks', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-tool-card-picks')>();
    return { ...real, writeToolCardPicks: vi.fn(real.writeToolCardPicks) };
});
vi.mock('@/components/vpb/tool-output', async (orig) => {
    const real = await orig<typeof import('@/components/vpb/tool-output')>();
    return { ...real, engineSwitchPatch: vi.fn(real.engineSwitchPatch) };
});
vi.mock('@/components/vpb/grade-card', async (orig) => {
    const real = await orig<typeof import('@/components/vpb/grade-card')>();
    return { ...real, gradeExactWrite: vi.fn(real.gradeExactWrite) };
});

import { setToolCard, makeToolCard } from '@/lib/assistant-director/ad-muybridge-tools';
import { writeToolCardPicks } from '@/lib/assistant-director/ad-tool-card-picks';
import { engineSwitchPatch } from '@/components/vpb/tool-output';
import { gradeExactWrite, GRADE_CARD, GRADE_EXACT_ENGINE } from '@/components/vpb/grade-card';
import { AD_TOOLS, toolsFor } from '@/lib/assistant-director/ad-tools';
import { estimateADToolCost, estimateADToolCostAsync } from '@/lib/assistant-director/ad-budget';

type N = { id: string; type?: string; data?: Record<string, unknown> };
function canvas(nodes: N[]) {
    const update = vi.fn((id: string, patch: Record<string, unknown>) => {
        const n = nodes.find((x) => x.id === id);
        if (n) n.data = { ...(n.data ?? {}), ...patch };
    });
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData: update, clipKeyOfNode: () => undefined };
    return { update, nodes };
}
const MATTE = { manifestId: 'fal-veed-video-matte', modelId: 'veed-video-matte' };
const MATTE_ID = `${MATTE.manifestId}|${MATTE.modelId}`;
const REFINE = { manifestId: 'fal-topaz-video-refine', modelId: 'topaz-upscale-video-generative' };
const GRADE_AI = { manifestId: 'fal-ltx-hdr', modelId: 'ltx-2-3-quality-hdr' };
const nothingRan = () => {
    for (const f of [h.runFinishingCard, h.resumeFinishingCard, h.runMatteCard, h.resumeMatteCard, h.runMergeCard, h.runGradeCard]) expect(f).not.toHaveBeenCalled();
};

beforeEach(() => {
    h.deps = null; h.bin = [];
    for (const f of [h.runFinishingCard, h.resumeFinishingCard, h.runMatteCard, h.resumeMatteCard, h.runMergeCard, h.runGradeCard]) f.mockReset();
    vi.mocked(writeToolCardPicks).mockClear();
    vi.mocked(engineSwitchPatch).mockClear();
    vi.mocked(gradeExactWrite).mockClear();
});

describe('setToolCard — registry', () => {
    it('is registered once, LAST (cache order), area muybridge, reversible (no ask, no cost), reachable on the timeline', () => {
        expect(AD_TOOLS.filter((t) => t.key === 'setToolCard')).toHaveLength(1);
        expect(AD_TOOLS.at(-136)?.key).toBe('setToolCard'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); TOOLS-AD6 appended readToolCards after it ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-2 +17 ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(setToolCard.area).toBe('muybridge');
        expect(setToolCard.classification).toBe('reversible');
        expect(setToolCard.ask).toBeUndefined();
        expect(toolsFor('timeline').some((t) => t.key === 'setToolCard')).toBe(true);
    });
    it('makeToolCard no longer says Exact is "by hand" only; it names setToolCard', () => {
        expect(makeToolCard.description).not.toMatch(/by hand/i);
        expect(makeToolCard.description).toMatch(/setToolCard/);
    });
});

describe('setToolCard — the proof prompt (Merge: Mode Screen, Opacity 70, Edge soften 4, X 10, Scale 90 — not run)', () => {
    it('writes the Merge settings the card stores, reads them back in the card\'s words, never runs', async () => {
        const { update, nodes } = canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        const r = await setToolCard.run({ cardId: 'merge-1', settings: { mode: 'Screen', opacity: 0.7, edgeSoften: 4, x: 10, scale: 0.9 } });
        expect(r.ok, r.message).toBe(true);
        expect(writeToolCardPicks).toHaveBeenCalledTimes(1);
        expect(update).toHaveBeenCalledTimes(1);
        expect(nodes[0].data?.settings).toEqual({ mode: 'screen', opacity: 0.7, edgeSoften: 4, edgeGrow: 0, x: 10, y: 0, scale: 0.9, despill: 'auto', despillMix: 0.5, despillExpand: 0, screenShrink: 1 });
        expect(r.message).toMatch(/Mode Screen/);
        expect(r.message).toMatch(/Opacity 70%/);
        expect(r.message).toMatch(/Edge soften 4px/);
        expect(r.message).toMatch(/Position X 10 Y 0/);
        expect(r.message).toMatch(/Scale 90%/);
        expect(r.message).toMatch(/not run, nothing charged/);
        nothingRan();
    });
    it('a Merge value out of range → plain refusal naming the range, card untouched', async () => {
        const { update } = canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        const r = await setToolCard.run({ cardId: 'merge-1', settings: { opacity: 70 } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/opacity/i);
        expect(update).not.toHaveBeenCalled();
        nothingRan();
    });
});

describe('setToolCard — engine + Output + knobs, the SAME writes as the card', () => {
    it('engine pick on a Matte card = the pill\'s engineSwitchPatch (Output picks cleared), read back with the maker name', async () => {
        const { update, nodes } = canvas([{ id: 'matte-1', type: 'matteNode', data: { settings: { outputFormat: 'prores4444 (.mov)', strength: 1.2 } } }]);
        const r = await setToolCard.run({ cardId: 'matte-1', engine: MATTE_ID });
        expect(r.ok, r.message).toBe(true);
        expect(engineSwitchPatch).toHaveBeenCalledTimes(1);
        const pill = vi.mocked(engineSwitchPatch).mock.results[0].value;
        expect(update).toHaveBeenCalledWith('matte-1', pill);
        expect(nodes[0].data?.engine).toEqual(MATTE);
        expect(nodes[0].data?.settings).toEqual({ strength: 1.2 }); // Output pick cleared, knob kept — like the pill
        expect(r.message).toMatch(/It now shows: Engine [^·]*VEED/i);
        nothingRan();
    });
    it('Output + knob on a Refine card land in ONE write; reply reads them back from the card', async () => {
        const { update, nodes } = canvas([{ id: 'refine-1', type: 'refineNode', data: { engine: REFINE } }]);
        const r = await setToolCard.run({ cardId: 'refine-1', outputFormat: 'ProRes 4444', settings: { strength: 1.4 } });
        expect(r.ok, r.message).toBe(true);
        expect(update).toHaveBeenCalledTimes(1);
        expect(nodes[0].data?.settings).toEqual(expect.objectContaining({ outputFormat: 'prores4444 (.mov)', strength: 1.4 }));
        expect(r.message).toMatch(/Output [^·]*ProRes 4444/);
        expect(r.message).toMatch(/Strength 1\.40/);
        nothingRan();
    });
    it('refuses: unknown key, engine not offered, Output the engine does not offer — card untouched', async () => {
        const { update } = canvas([{ id: 'refine-1', type: 'refineNode', data: { engine: REFINE } }]);
        const bad = [
            await setToolCard.run({ cardId: 'refine-1', settings: { sharpness: 3 } }),
            await setToolCard.run({ cardId: 'refine-1', engine: 'nope|nope' }),
            await setToolCard.run({ cardId: 'refine-1', outputFormat: 'GIF' }),
        ];
        for (const r of bad) {
            expect(r.ok).toBe(false);
            expect(r.message).not.toMatch(/an error occurred/i);
        }
        expect(bad[0].message).toMatch(/sharpness/);
        expect(bad[1].message).toMatch(/not an engine for/i);
        expect(update).not.toHaveBeenCalled();
        nothingRan();
    });
    it('unknown card / not a tool card / nothing to set → plain refusal', async () => {
        canvas([{ id: 'shot-1', type: 'segmentNode', data: {} }, { id: 'merge-1', type: 'mergeNode', data: {} }]);
        expect((await setToolCard.run({ cardId: 'gone' })).message).toMatch(/no card "gone"/);
        expect((await setToolCard.run({ cardId: 'shot-1', engine: MATTE_ID })).message).toMatch(/not a Change it, Matte, Merge, Grade or finishing/);
        const empty = await setToolCard.run({ cardId: 'merge-1' });
        expect(empty.ok).toBe(false);
        expect(empty.message).toMatch(/Nothing to set .* shows: Mode Over/);
    });
    it('a card making a kept (paid) job takes no new picks — refused, nothing written', async () => {
        const { update } = canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: MATTE, pending: { requestId: 'r1' } } }]);
        const r = await setToolCard.run({ cardId: 'matte-1', settings: { strength: 1.1 } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/already being made/);
        expect(update).not.toHaveBeenCalled();
        nothingRan();
    });
});

describe('setToolCard — Grade\'s free Exact colour controls (the SAME gradeExactWrite as the Colour/Look rows)', () => {
    it('engine "exact" + lift/saturation/LUT land in card data grade; read back; never runs', async () => {
        h.bin = [{ id: 'b1', mediaKey: 'lut:kodak', label: 'Kodak 2383.cube' }];
        const { update, nodes } = canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: { engine: GRADE_AI } }]);
        const r = await setToolCard.run({ cardId: 'g1', engine: 'exact', settings: { lift: 10, saturation: -20, lut: 'Kodak 2383.cube', lutStrength: 60 } });
        expect(r.ok, r.message).toBe(true);
        expect(update).toHaveBeenCalledTimes(1);
        expect(nodes[0].data?.engine).toEqual(GRADE_EXACT_ENGINE);
        expect(nodes[0].data?.grade).toEqual({ lift: 10, saturation: -20, lutKey: 'lut:kodak', lutStrength: 60 });
        expect(vi.mocked(gradeExactWrite).mock.calls.map((c) => c[1])).toEqual(['lift', 'saturation', 'lutKey', 'lutStrength']);
        expect(r.message).toMatch(/Engine Exact/);
        expect(r.message).toMatch(/Lift \+10/);
        expect(r.message).toMatch(/Saturation -20/);
        expect(r.message).toMatch(/LUT Kodak 2383\.cube at 60%/);
        nothingRan();
    });
    it('a slider back at 0 is stored as "untouched" (no key) — exactly what the card\'s slider writes', async () => {
        const { nodes } = canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: { engine: GRADE_EXACT_ENGINE, grade: { lift: 30, gain: 5 } } }]);
        const r = await setToolCard.run({ cardId: 'g1', settings: { lift: 0 } });
        expect(r.ok, r.message).toBe(true);
        expect(nodes[0].data?.grade).toEqual({ gain: 5 });
    });
    it('refuses out of range, an unknown control, a LUT not in the Bin, and Exact keys on an AI look', async () => {
        const { update } = canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: { engine: GRADE_EXACT_ENGINE } }]);
        const r1 = await setToolCard.run({ cardId: 'g1', settings: { gamma: 150 } });
        expect(r1.ok).toBe(false);
        expect(r1.message).toMatch(/-100 to 100/);
        const r2 = await setToolCard.run({ cardId: 'g1', settings: { contrast: 5 } });
        expect(r2.ok).toBe(false);
        expect(r2.message).toMatch(/lift, gamma, gain/);
        const r3 = await setToolCard.run({ cardId: 'g1', settings: { lut: 'Fuji.cube' } });
        expect(r3.ok).toBe(false);
        expect(r3.message).toMatch(/no LUTs/i);
        expect(update).not.toHaveBeenCalled();
        canvas([{ id: 'g2', type: GRADE_CARD.nodeType, data: { engine: GRADE_AI } }]);
        const r4 = await setToolCard.run({ cardId: 'g2', settings: { lift: 10 } });
        expect(r4.ok).toBe(false);
        expect(r4.message).toMatch(/pick engine Exact/);
        nothingRan();
    });
});

describe('makeToolCard — still takes picks, through the SAME shared write; Exact is a free run', () => {
    it('makeToolCard calls writeToolCardPicks, then the card\'s run (Matte)', async () => {
        canvas([{ id: 'matte-1', type: 'matteNode', data: {} }]);
        h.runMatteCard.mockResolvedValue({ ok: true, mediaKey: 'vault:m' });
        const r = await makeToolCard.run({ cardId: 'matte-1', engine: MATTE_ID, settings: { strength: 1.3 } });
        expect(r.ok, r.message).toBe(true);
        expect(writeToolCardPicks).toHaveBeenCalledTimes(1);
        expect(engineSwitchPatch).toHaveBeenCalledTimes(1);
        expect(h.runMatteCard).toHaveBeenCalledTimes(1);
    });
    it('Grade on Exact: writes the colour, runs runGradeCard (free), says Exact', async () => {
        const { nodes } = canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: {} }]);
        h.runGradeCard.mockResolvedValue({ ok: true, mediaKey: 'mk:g' });
        const r = await makeToolCard.run({ cardId: 'g1', engine: 'exact', settings: { gain: 15 } });
        expect(r.ok, r.message).toBe(true);
        expect(nodes[0].data?.grade).toEqual({ gain: 15 });
        expect(h.runGradeCard).toHaveBeenCalledWith('g1', h.deps);
        expect(r.message).toMatch(/Gain \+15/);
    });
    it('Exact / Merge runs are priced $0 (no money ask); an AI look is not', async () => {
        canvas([
            { id: 'g1', type: GRADE_CARD.nodeType, data: { engine: GRADE_EXACT_ENGINE } },
            { id: 'g2', type: GRADE_CARD.nodeType, data: { engine: GRADE_AI } },
            { id: 'merge-1', type: 'mergeNode', data: {} },
        ]);
        expect(await estimateADToolCostAsync(makeToolCard, { cardId: 'g1' })).toBe(0);
        expect(estimateADToolCost(makeToolCard, { cardId: 'g1' })).toBe(0);
        expect(await estimateADToolCostAsync(makeToolCard, { cardId: 'merge-1' })).toBe(0);
        expect(makeToolCard.freeCall?.({ cardId: 'g2' })).toBe(false);
        expect(makeToolCard.freeCall?.({ cardId: 'g2', engine: 'exact' })).toBe(true);
        expect(String(makeToolCard.ask?.({ cardId: 'g1' }))).toMatch(/no charge/);
    });
    it('no engine on a Grade card is still refused (never a silent Exact run)', async () => {
        canvas([{ id: 'g1', type: GRADE_CARD.nodeType, data: {} }]);
        const r = await makeToolCard.run({ cardId: 'g1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/pick a grade engine/i);
        expect(r.message).toMatch(/exact/i);
        expect(h.runGradeCard).not.toHaveBeenCalled();
    });
});
