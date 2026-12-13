/**
 * TOOLS-AD6 — `readToolCards`: the AD reads EVERY tool card on the Muybridge canvas in one go
 * (kind, wired-from shot, engine or "not picked", settings in the card's words, state, versions).
 * Read from the canvas's own card nodes (the same `getToolCardRunDeps().getNodes()` the cards and
 * makeToolCard use) — never a copy. A pending job and the card's own red line show; no keys / urls /
 * resume tokens ever reach the reply. `find` narrows to one card; more than one match → the AD must
 * ask, naming the choices.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ deps: null as null | Record<string, unknown> }));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    get getToolCardRunDeps() { return () => h.deps; },
}));
vi.mock('@/lib/studio-bridge/browser-truth', async () => {
    const { keyFieldSet } = await import('@/lib/studio-bridge/cell-truth');
    return { browserTruthContext: () => ({ keyBag: keyFieldSet(['fal']), gpuReachable: false, today: '2026-11-08' }) };
});

import { readToolCards } from '@/lib/assistant-director/ad-tool-card-read';
import { AD_TOOLS, toolsFor } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { useSegments } from '@/stores/segment-store';
import { GRADE_EXACT_ENGINE } from '@/components/vpb/grade-card';
import { FINISH_HANDLES, MATTE_HANDLES, MERGE_HANDLES } from '@/components/vpb/muybridge-connect';

type N = { id: string; type?: string; data?: Record<string, unknown> };
type E = { source: string; target: string; targetHandle?: string | null };
const SEEDVR = { manifestId: 'fal-seedvr', modelId: 'seedvr2' };
const FLASH = { manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' };
const MATTE = { manifestId: 'fal-veed-video-matte', modelId: 'veed-video-matte' };
const SECRET_TOKEN = 'https://queue.fal.run/fal-ai/seedvr/requests/abc123?key=sk-secret';

function canvas(nodes: N[], edges: E[], facts: Record<string, { width?: number; height?: number; duration?: number }> = {}) {
    const update = vi.fn();
    h.deps = {
        getNodes: () => nodes, getEdges: () => edges, updateCardData: update, clipKeyOfNode: () => undefined,
        clipFactsOfKey: (k: string) => facts[k] ?? {},
    };
    return { update };
}

/* Seven cards — the walk-through's canvas: every kind, every state. */
function sevenCards() {
    const nodes: N[] = [
        { id: 'segment-s1', type: 'segmentNode', data: {} },
        { id: 'segment-s2', type: 'segmentNode', data: {} },
        { id: 'matte-1', type: 'matteNode', data: { engine: MATTE, resultMediaKey: 'media:matte-v1', versions: [{ id: 'matte-v-1', mediaKey: 'media:matte-v1', at: 1 }] } },
        { id: 'merge-1', type: 'mergeNode', data: { settings: { mode: 'screen', opacity: 0.7 } } },
        { id: 'grade-1', type: 'gradeNode', data: { engine: GRADE_EXACT_ENGINE, grade: { lift: 0.1 } } },
        { id: 'upscale-1', type: 'upscaleNode', data: {
            engine: SEEDVR,
            resultMediaKey: 'media:up-v2',
            versions: [{ id: 'finish-v-1', mediaKey: 'media:up-v1', at: 1 }, { id: 'finish-v-2', mediaKey: 'media:up-v2', at: 2 }],
        } },
        { id: 'upscale-2', type: 'upscaleNode', data: {
            engine: SEEDVR,
            pending: { jobId: 'job-9', resumeToken: SECRET_TOKEN, message: 'Still being made on fal.ai…' },
        } },
        { id: 'refine-1', type: 'refineNode', data: { error: 'Refine Details: the clip in is missing — wire a shot into it.' } },
        { id: 'decompress-1', type: 'decompressNode', data: {} },
    ];
    const edges: E[] = [
        { source: 'segment-s1', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn },
        { source: 'segment-s1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
        { source: 'matte-1', target: 'merge-1', targetHandle: MERGE_HANDLES.matteIn },
        { source: 'merge-1', target: 'grade-1', targetHandle: FINISH_HANDLES.clipIn },
        { source: 'segment-s2', target: 'upscale-1', targetHandle: FINISH_HANDLES.clipIn },
        { source: 'segment-s1', target: 'upscale-2', targetHandle: FINISH_HANDLES.clipIn },
    ];
    return canvas(nodes, edges, { 'media:up-v2': { width: 3840, height: 2160, duration: 4 }, 'media:matte-v1': { width: 1920, height: 1080, duration: 4 } });
}

beforeEach(() => {
    h.deps = null;
    useSegments.setState({
        segments: [
            { id: 's1', timelineId: 't1', start: 0, end: 4 },
            { id: 's2', timelineId: 't1', start: 4, end: 8 },
        ] as never,
    });
});

describe('readToolCards — registry', () => {
    it('is ONE free reading tool, registered LAST (cache order), look-only, reachable on every page', () => {
        expect(AD_TOOLS.filter((t) => t.key === 'readToolCards')).toHaveLength(1);
        expect(AD_TOOLS.at(-135)?.key).toBe('readToolCards'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); AD-DOOR-1 appended 9 canvas card tools after it ; AD-DOOR-2 +17 ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(readToolCards.reads).toBe(true);
        expect(readToolCards.classification).toBe('reversible');
        expect(readToolCards.ask).toBeUndefined();
        expect(LOOK_ONLY_TOOLS.has('readToolCards')).toBe(true);
        for (const page of ['welcome', 'storyboard', 'timeline'] as const) expect(toolsFor(page).some((t) => t.key === 'readToolCards')).toBe(true);
    });
});

describe('readToolCards — every card, one answer', () => {
    it('lists each card kind with its engine, wired-from shot and the right state', async () => {
        const { update } = sevenCards();
        const r = await readToolCards.run({});
        expect(r.ok, r.message).toBe(true);
        expect(update).not.toHaveBeenCalled(); // a read never writes the card
        const lines = r.message.split('\n').filter((l) => l.startsWith('- '));
        expect(lines).toHaveLength(7);
        const line = (id: string) => lines.find((l) => l.includes(`[card ${id}]`)) ?? '';
        expect(r.message, r.message).toMatch(/^7 tool cards on the canvas/);

        // Alpha Gen (Matte): result with size + length, 1 version, from Shot A (the shot card's own name, G-1)
        expect(line('matte-1')).toMatch(/^- Shot A's Alpha Gen \(VEED Video Background Removal, v1\) \[card matte-1\]/); // G-1: plain name first
        expect(line('matte-1')).toMatch(/from Shot A/);
        expect(line('matte-1')).toMatch(/Engine Veed/i);
        expect(line('matte-1')).toMatch(/result 1920×1080, 4\.0 s/);
        expect(line('matte-1')).toMatch(/1 version\b/);

        // Merge: no engine to pick, its settings in the card's words, nothing made
        expect(line('merge-1')).toMatch(/Mode Screen · Opacity 70%/);
        expect(line('merge-1')).toMatch(/from Shot A/);
        expect(line('merge-1')).toMatch(/nothing made yet/);

        // Grade Exact: traced back through Merge to Shot A
        expect(line('grade-1')).toMatch(/Exact/);
        expect(line('grade-1')).toMatch(/from Shot A/);

        // Upscale with a result: SeedVR2, 2 versions, showing v2, its size
        expect(line('upscale-1')).toMatch(/^- Shot B's Upscale \(SeedVR2[^)]*, v2\) \[card upscale-1\]/);
        expect(line('upscale-1')).toMatch(/Engine SeedVR2/);
        expect(line('upscale-1')).toMatch(/from Shot B/);
        expect(line('upscale-1')).toMatch(/result 3840×2160, 4\.0 s/);
        expect(line('upscale-1')).toMatch(/2 versions, showing v2/);

        // Upscale with a kept job
        expect(line('upscale-2')).toMatch(/job being made/);
        expect(line('upscale-2')).toMatch(/Still being made on fal\.ai/);

        // Refine: engine not picked + the card's own red line
        expect(line('refine-1')).toMatch(/none picked yet/);
        expect(line('refine-1')).toMatch(/error: "Refine Details: the clip in is missing — wire a shot into it\."/);
        expect(line('refine-1')).toMatch(/nothing wired in/);

        // Decompression: nothing yet
        expect(line('decompress-1')).toMatch(/nothing made yet/);
    });

    it('never leaks keys, urls or the resume token — not in the message, not in the data', async () => {
        sevenCards();
        const r = await readToolCards.run({});
        const all = r.message + JSON.stringify(r.data ?? {});
        expect(all).not.toMatch(/https?:\/\//);
        expect(all).not.toMatch(/sk-secret|resumeToken|queue\.fal\.run|job-9/);
        expect(all).not.toMatch(/media:/); // MediaKeys stay out of the director's words AND the model's data
    });

    it('result size unknown → says so plainly, never a made-up size', async () => {
        canvas([{ id: 'up', type: 'upscaleNode', data: { engine: FLASH, resultMediaKey: 'media:x', versions: [{ id: 'v', mediaKey: 'media:x', at: 1 }] } }], []);
        const r = await readToolCards.run({});
        expect(r.message).toMatch(/result \(size and length not measured\)/);
    });

    it('an empty canvas → a plain "no tool cards" answer, ok', async () => {
        canvas([{ id: 'segment-s1', type: 'segmentNode', data: {} }], []);
        const r = await readToolCards.run({});
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/no tool cards/i);
    });

    it('canvas not open → loud, plain "open it first"', async () => {
        h.deps = null;
        const r = await readToolCards.run({});
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/open/i);
        expect(r.message).not.toMatch(/undefined|null|caller|done:false/);
    });
});

describe('readToolCards — find one card by engine / kind / state', () => {
    it('"SeedVR2 Upscale" with two such cards → ask the director, naming both', async () => {
        sevenCards();
        const r = await readToolCards.run({ find: 'the SeedVR2 Upscale card' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/2 cards match/);
        expect(r.message).toMatch(/ask the director which/i);
        expect(r.message).toMatch(/upscale-1/);
        expect(r.message).toMatch(/upscale-2/);
        expect(r.message).not.toMatch(/matte-1/);
    });
    it('"SeedVR2 Upscale with a result" → exactly that card', async () => {
        sevenCards();
        const r = await readToolCards.run({ find: 'SeedVR2 upscale result' });
        expect(r.message).toMatch(/^1 card matches/);
        expect(r.message).toMatch(/upscale-1/);
        expect(r.message).not.toMatch(/upscale-2/);
    });
    it('no match → says so and lists what IS there', async () => {
        sevenCards();
        const r = await readToolCards.run({ find: 'Topaz' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/No tool card matches "Topaz"/);
        expect(r.message).toMatch(/upscale-1/);
    });
});
