// @vitest-environment jsdom
/* AD HOLES group E (owner plan 2026-11-13, final holes before the paid step): only holes that SPEND money or CHANGE the
   film unasked, plus two read fixes. One guard per hole — each fails if the old cause comes back.
   Evidence: handoffs/ad-retest-step2-2026-11-13.md "## Re-test after fixes (round 3)". */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const look = vi.hoisted(() => ({ calls: 0 }));
vi.mock('@/lib/assistant-director/ad-continuity', () => ({
    checkBibleContinuity: async () => { look.calls++; return { ok: true, message: 'The pictures cut together.', issues: [] }; },
}));

import { getADTool } from '@/lib/assistant-director/ad-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { asCalled } from '@/lib/assistant-director/ad-types';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import { canvasCardRows, type CanvasReadContext } from '@/lib/assistant-director/ad-canvas-read';
import { chainCameraMoveOp, unchainOp, unlinkNextOp, setCameraMoveOp, cameraMoveOf, linkNextOp, type SceneCoverage } from '@/lib/coverage';
import { keepMadeFrom, type Segment } from '@/lib/segments';
import { onTimelineShotIndexes } from '@/components/vpb/muybridge-wiring';
import { sizeLine, lensSizeLine } from '@/lib/coverage/shot-size';
import { useProjectStore, markProjectHasWork } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { mediaCardType } from '@/components/vpb/ltx/media-export-door';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('H-RT-26 the paid Story Bible look goes through the ask card; the list question is free', () => {
    it('bibleStatus lookAtAll is a PAID call: the executor stops at the ask card and the look never runs', async () => {
        look.calls = 0;
        const out = await executeADTool({ tool: 'bibleStatus', args: { lookAtAll: true } }); // KR-5 (2026-11-17): only the boolean true is the paid look
        expect(out.status).toBe('needs-approval');
        expect(look.calls).toBe(0);
        if (out.status === 'needs-approval') expect(out.prompt).toMatch(/Look at every Story Bible picture together/);
    });
    it('plain bibleStatus stays free (no card) and asCalled only marks the look as costly', async () => {
        const t = getADTool('bibleStatus')!;
        expect(t.classification).toBe('reversible');
        expect(asCalled(t, {}).classification).toBe('reversible');
        expect(asCalled(t, { lookAtAll: true }).classification).toBe('costly');
        expect(asCalled(t, { lookAtAll: 'yes' }).classification).toBe('reversible'); // KR-5: a word is the free list
        const out = await executeADTool({ tool: 'bibleStatus', args: {} });
        expect(out.status).toBe('done');
    });
    it('the free answer names every card with no picture as shown / hidden (no look needed)', async () => {
        useProjectStore.setState({ project: { ...(useProjectStore.getState().project ?? {}), id: 'p-e', bibleEntities: [
            { id: 'maya', type: 'character', name: 'Maya', imageUrl: 'x' }, { id: 'car', type: 'object', name: "Maya's Car" },
        ] } as never });
        const r = await getADTool('bibleStatus')!.run({});
        expect(r.message).toMatch(/1 of 2 cards still need a picture: Maya's Car \(shown\)/);
    });
});

/* ── H-RT-23 / H-RT-24: an unlink writes ONLY the link, and puts the shot's own camera back ── */
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
function cov(): SceneCoverage {
    return {
        sceneId: 'scene-1', floorPlan: { ...HALL },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a2'), end: at('a2'), status: 'approved' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('d1'), end: at('d1'), status: 'approved' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}
const POSE = (x: number, y: number) => ({ x, y, aim: { x: 20, y: 13.5 } });
const push = (c: SceneCoverage, id: string, from = POSE(20, 25), to = POSE(20, 18)) => setCameraMoveOp(c, id, { start: from, end: to, path: 'straight' });

describe('H-RT-23 / H-RT-24 removing a camera link', () => {
    it('a shot with NO move before the link: unlink takes the move away (camera back at its setup spot), nothing else', () => {
        const base = push(cov(), 'l2');
        const linked = chainCameraMoveOp(base, 'l2', 'l1');
        expect(linked.cameraMoves!.l1.beforeLink).toBeNull();
        const { cov: c, restored } = unchainOp(linked, 'l1');
        expect(restored).toBe(true);
        expect(c.cameraMoves!.l1).toBeUndefined();
        expect(cameraMoveOf(c, 'l1')).toBeNull();
        expect(c.setups).toEqual(linked.setups);      // who a camera is on, sizes: untouched
        expect(c.cameraMoves!.l2).toEqual(base.cameraMoves!.l2);
    });
    it('a shot WITH its own move: unlink puts that exact move back (not the linked spot)', () => {
        const own = push(push(cov(), 'l2'), 'l1', POSE(13.7, 2), POSE(15, 4));
        const linked = chainCameraMoveOp(own, 'l2', 'l1');
        // an edit of the same link keeps the record
        const edited = setCameraMoveOp(linked, 'l1', { ...linked.cameraMoves!.l1, end: POSE(16, 5) });
        expect(edited.cameraMoves!.l1.beforeLink).toEqual(own.cameraMoves!.l1);
        const back = unchainOp(edited, 'l1').cov;
        expect(back.cameraMoves!.l1).toEqual(own.cameraMoves!.l1);
        expect(unlinkNextOp(edited, 'l2').cameraMoves!.l1).toEqual(own.cameraMoves!.l1);
    });
    it('a re-link (linkNextOp to another shot) keeps the ORIGINAL pre-link camera', () => {
        const IDS = ['a1', 'a2', 'd1'];
        const once = linkNextOp(push(cov(), 'l1'), 'l1', IDS).cov;
        expect(once.cameraMoves!.l2.beforeLink).toBeNull();
    });
    it('the unlink doors never re-derive the scene (no followCone) and the card\'s "Starts: —" uses the same door', () => {
        const d = src('src/components/coverage/dance-actions.ts');
        const body = (name: string) => d.slice(d.indexOf(`export function ${name}`), d.indexOf('\n}\n', d.indexOf(`export function ${name}`)));
        expect(body('unlinkShotFromNext')).not.toMatch(/followCone|followSize\(/);
        expect(body('unchainShotCameraMove')).not.toMatch(/followCone|followSize\(/);
        expect(body('unlinkShotFromNext')).toMatch(/unchainShotCameraMove\(/);
        expect(src('src/components/coverage/BlockingDiagram.tsx')).toMatch(/props\.onUnchain\(lineId\)/);
        expect(src('src/components/coverage/CoveragePage.tsx')).toMatch(/onUnchain=\{\(lineId: string\) => run\('Could not unlink the camera move', \(\) => \{ unchainShotCameraMove\(/);
    });
    it('the unlink read-back fails when the freed shot\'s camera is not its pre-link camera, and says where it stands', async () => {
        const S = 'scene-1';
        const base = push(cov(), 'l2');
        const linked = chainCameraMoveOp(base, 'l2', 'l1');
        const wrong = unchainOp({ ...linked, cameraMoves: { ...linked.cameraMoves!, l1: { ...linked.cameraMoves!.l1, beforeLink: undefined } } }, 'l1').cov;
        useProjectStore.setState({ project: { ...(useProjectStore.getState().project ?? {}), id: 'p-e', shotRows: [], scenes: [], coverage: { [S]: wrong } } as never });
        const changes = [{ key: `project.coverage{${S}}.cameraMoves{l1}`, before: JSON.stringify(linked.cameraMoves!.l1), after: JSON.stringify(wrong.cameraMoves!.l1) }];
        const r = await confirmChange('linkShotToNextShot', { shot: 'l2', unlink: true }, { ok: true, message: 'Unlinked.', data: { sceneId: S, lineId: 'l2', freed: 'l1', restored: true } }, { changes });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/not back to what it was before the link/);
    });
});

describe('H-RT-25 cutting a first-frame cable leaves the gold play-order cable', () => {
    const seg = (o: Partial<Segment>) => ({ id: 'e', clipId: 'clip-e', firstKey: 'key-3b', ...o }) as Segment;
    it('the store keeps the key the clip was made from when the first frame is cleared', () => {
        expect(keepMadeFrom(seg({}), seg({ firstKey: undefined })).madeFromKey).toBe('key-3b');
        expect(keepMadeFrom(seg({ clipId: undefined }), seg({ clipId: undefined, firstKey: undefined })).madeFromKey).toBeUndefined();
        useSegments.setState({ segments: [seg({})] });
        useSegments.getState().update('e', { firstKey: undefined });
        expect(useSegments.getState().segments[0].madeFromKey).toBe('key-3b');
    });
    it('the gold derive still counts 3B as on the timeline after the cut', () => {
        const shots = [{ shotIndex: 0, shotRowId: 'r1' }, { shotIndex: 7, shotRowId: 'r3b' }];
        const keys = new Map([['r1', 'key-1'], ['r3b', 'key-3b']]);
        const segs = [{ clipId: 'c1', firstKey: 'key-1' }, { clipId: 'clip-e', madeFromKey: 'key-3b' }];
        expect(onTimelineShotIndexes(shots, segs, keys)).toEqual([0, 7]);
    });
    it('the unlinkShot read-back FAILS when a gold play-order cable changed', async () => {
        useSegments.setState({ segments: [seg({ firstKey: undefined })] });
        const r = await confirmChange('unlinkShot', { segmentId: 'e', what: 'picture' }, { ok: true, message: 'Un-linked.', data: { segmentId: 'e' } },
            { changes: [{ key: 'canvas.edges[edge-seq-0]', before: '{}' }] });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/play order changed too: the gold cable edge-seq-0 went/);
    });
});

describe('clipCount = the real timeline clip count', () => {
    it('the shot list\'s save writes shotCount, never over the cut\'s clipCount', () => {
        useProjectStore.setState({ project: { ...(useProjectStore.getState().project ?? {}), id: 'p-clips', muybridge: { clipCount: 22 } } as never });
        markProjectHasWork('p-clips', 14, 'shots');
        expect(useProjectStore.getState().project?.muybridge).toEqual({ clipCount: 22, shotCount: 14 });
        expect(src('src/stores/segment-store.ts')).toMatch(/markProjectHasWork\(projectId, segments\.length, 'shots'\)/);
    });
});

describe('H-RT-9 a storyboard picture card is named by its shot code + card id', () => {
    const CTX: CanvasReadContext = { segments: [], shotName: () => 'Shot', bibleName: () => undefined, stillSize: () => null, mediaCardType };
    it('readCanvas lists "storyboard 3B" with the card id, and find "3B" hits it', () => {
        const rows = canvasCardRows([{ id: 'shot-7', type: 'cardNode', position: { x: 0, y: 0 }, data: { shotCode: '3B', shotLabel: 'HOOK — assess', shotRowId: 'sr-02', mediaKey: 'k', mediaType: 'image' } }], [], CTX);
        expect(rows[0].name).toBe('storyboard 3B "HOOK — assess" (card shot-7)');
        expect(rows[0].line).toMatch(/3B/);
    });
    it('sendShotsToTimeline resolves a shot code to the canvas card that carries it', () => {
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/String\(n\.data\.shotCode\)\.trim\(\)\.toUpperCase\(\) === x\.toUpperCase\(\)/);
    });
});

describe('camera card "Size:" = the SAVED size; a different lens framing is its own small line', () => {
    it('2B saved Full, lens frames Wide → "Size: Full" + "lens frames it as Wide …"', () => {
        expect(sizeLine('Wide · 7.5 m from Sal', 'FS')).toBe('Size: Full');
        expect(lensSizeLine('Wide · 7.5 m from Sal', 'FS')).toBe('lens frames it as Wide · 7.5 m from Sal');
        expect(sizeLine('Full · 4.0 m from Sal', 'FS')).toBe('Size: Full · 4.0 m from Sal');
        expect(lensSizeLine('Full · 4.0 m from Sal', 'FS')).toBeNull();
    });
});
