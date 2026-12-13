// @vitest-environment jsdom
/* ad-lookup-1 LOCK (owner plan 2026-11-25, boards/operations.md "Graph = one lookup inside tool calls"): the AD's words →
   EXACTLY one target before a tool changes anything. Two Muybridge shots linked to one Storyboard shot = the choices,
   nothing changed (never the first one found); one link → runs on it; none → the plain message; "end of V1" = right after
   V1's last clip (G-11); the state report's tool cards per shot = readCanvas's count (G-34); a target that changed between
   the card and the click is looked up again and stops. No paid calls anywhere in this file. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { createProject, createScene, createShotRow } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { resolveTarget, liveWorld } from '@/lib/assistant-director/ad-lookup';
import { lookUpTargets, LOOKED_UP } from '@/lib/assistant-director/ad-target-check';
import { linkedShotTarget } from '@/lib/assistant-director/ad-muybridge-tools';
import { canvasCardRows, toolCardsByShot, readCanvas, type CanvasReadContext } from '@/lib/assistant-director/ad-canvas-read';
import { buildStateReport, toolCardsLine, readToolCardsByShot } from '@/lib/assistant-director/ad-state-report';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { findSourceSegmentId } from '@/components/vpb/ltx/finishing-card-run';
import { registerMuybridgeReader, registerSegmentAdder, registerCanvasCardDoors, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';

const seg = (id: string, row: string | undefined, start: number, trackId = 'V1'): Segment => ({
    id, timelineId: 'tl1', trackId, start, duration: 5, job: 'text-to-video', prompt: 'x', ...(row ? { shotRowId: row } : {}),
    source: {}, status: 'idle', createdAt: start,
} as unknown as Segment);
const segs = () => useSegments.getState().segments;

/** G-11's live timeline: V1's last clip ends at 10 s; the music on A1 runs to 45 s; a shot box sits on V2 at 35–40 s. */
const snap = (): TimelineSnapshot => ({
    shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [],
    tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }, { id: 'V2', name: 'V2', kind: 'video', muted: false, locked: false },
        { id: 'A1', name: 'A1', kind: 'audio', muted: false, locked: false }],
    clips: [
        { id: 'clip-1', trackId: 'V1', trackName: 'V1', kind: 'video', start: 0, end: 5 },
        { id: 'clip-2', trackId: 'V1', trackName: 'V1', kind: 'video', start: 5, end: 10 },
        { id: 'clip-m', trackId: 'A1', trackName: 'A1', kind: 'audio', start: 0, end: 45 },
    ],
    segments: segs().map((s) => ({ id: s.id, trackId: s.trackId, start: s.start, end: s.start + s.duration, job: s.job, status: s.status })),
    takeFacts: { 'seg-a': { models: ['Kling 4.0', 'Kling 4.0'], active: 1 } },
    pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 45,
} as unknown as TimelineSnapshot);

beforeEach(() => {
    const p = createProject('Lookup');
    p.id = 'proj-lookup';
    const sc = createScene('INT. HALL - NIGHT', 0); sc.id = 'sc1';
    p.scenes = [sc];
    p.shotRows = [createShotRow('sc1', 0, 'Conductor.', { id: 'sr-a' }), createShotRow('sc1', 1, 'Steps in.', { id: 'sr-b' }), createShotRow('sc1', 2, 'Orchestra.', { id: 'sr-c' })];
    useProjectStore.setState({ project: p } as never);
    useSegments.getState().setAll([seg('seg-a', 'sr-a', 0), seg('seg-b', 'sr-b', 5)]);
    registerMuybridgeReader(snap);
    registerCanvasCardDoors(null);
});

describe('THE lookup — Storyboard ↔ Muybridge shots', () => {
    it('two shots linked to one Storyboard shot → the choices by plain name; the tool asks, nothing changed', async () => {
        useSegments.getState().setAll([seg('seg-a', 'sr-a', 0), seg('seg-b', 'sr-b', 5), seg('seg-a2', 'sr-a', 35, 'V2')]);
        const found = resolveTarget('muybridge-shot', '1A', await liveWorld());
        expect(found.status).toBe('several');
        if (found.status === 'several') expect(found.choices.map((c) => c.id).sort()).toEqual(['seg-a', 'seg-a2']);
        // linkedShotTarget (makeSegment / setSegmentPicture / setVideoEngine / setStartFrom precheck) no longer takes the first one
        const args: Record<string, unknown> = { segmentId: '1A' };
        expect(linkedShotTarget(args, { byPicture: false })).toMatch(/^Ask the director: .*fits 2 — .*Which one\? Nothing was changed\./);
        expect(args.segmentId).toBe('1A');
        const before = JSON.stringify(segs());
        const out = await executeADTool({ tool: 'setVideoEngine', args: { segmentId: '1A', engine: 'best' } });
        expect(out.status).toBe('needs-approval'); // ad-approval-loop-2: the choice card
        if (out.status === 'needs-approval') {
            expect(out.prompt).not.toMatch(/seg-a/); // plain names only (ids ride as the buttons' values)
            expect(out.choices?.map((c) => c.value).sort()).toEqual(['seg-a', 'seg-a2']);
        }
        expect(out.lookup).toEqual([{ param: 'segmentId', status: 'several', choices: 2 }]);
        expect(JSON.stringify(segs())).toBe(before);
    });

    it('one link → the tool gets THAT shot (args rewritten by id); the record says its plain name', async () => {
        const looked = lookUpTargets('setVideoEngine', { segmentId: '1A', engine: 'best' });
        expect(looked.stop).toBeUndefined();
        expect(looked.args.segmentId).toBe('seg-a');
        expect(looked.names).toEqual([shotName('seg-a', segs())]);
        const out = await executeADTool({ tool: 'setVideoEngine', args: { segmentId: '1A', engine: 'best' } });
        expect(out.lookup).toEqual([{ param: 'segmentId', status: 'one', target: shotName('seg-a', segs()) }]);
    });

    it('no link → today\'s plain message, wrong-target, nothing changed', async () => {
        const out = await executeADTool({ tool: 'setVideoEngine', args: { segmentId: '1C', engine: 'best' } });
        expect(out.status).toBe('error');
        if (out.status === 'error') {
            expect(out.result.errorKind).toBe('wrong-target');
            expect(out.result.message).toMatch(/Storyboard Shot 1C isn't on the Muybridge board yet — send it first \(sendShotsToTimeline "1C"\)/);
        }
    });

    it('a take: "Shot 1A take 2" → that shot\'s take 2; take 3 → none with the real count', async () => {
        const w = await liveWorld();
        const two = resolveTarget('take', '1A take 2', w);
        expect(two).toMatchObject({ status: 'one', target: { id: 'seg-a', take: 2 } });
        const three = resolveTarget('take', '1A take 3', w);
        expect(three.status === 'none' && three.reason).toMatch(/has 2 takes — there is no take 3/);
    });
});

describe('G-11 — "add a shot at the end of V1" lands right after V1\'s last clip', () => {
    it('end of V1 = 10 s on V1 (never the music\'s 45 s or the V2 box\'s 40 s); after Shot 1B = its end on its track', async () => {
        useSegments.getState().setAll([seg('seg-a', 'sr-a', 0), seg('seg-b', 'sr-b', 5), seg('seg-v2', undefined, 35, 'V2')]);
        const w = await liveWorld();
        expect(resolveTarget('track-position', 'end of V1', w)).toMatchObject({ status: 'one', target: { trackId: 'V1', start: 10 } });
        expect(resolveTarget('track-position', 'after Shot 1B', w)).toMatchObject({ status: 'one', target: { trackId: 'V1', start: 10 } });
        expect(resolveTarget('track-position', 'end of V9', w).status).toBe('none');
    });
    it('addShot at "end of V1" → the SAME adder the bottom bar uses gets start 10 on V1', async () => {
        useSegments.getState().setAll([]);
        const placed: Array<{ start: number; trackId?: string }> = [];
        registerSegmentAdder((a) => {
            placed.push({ start: a.start, trackId: a.trackId });
            const s = seg('seg-new', undefined, a.start, a.trackId ?? 'V1');
            useSegments.getState().setAll([...segs(), s]);
            return { ok: true, segment: s } as never;
        });
        const out = await executeADTool({ tool: 'addShot', args: { at: 'end of V1' } }, { fromModel: true });
        expect(placed).toEqual([{ start: 10, trackId: 'V1' }]);
        expect(out.lookup).toEqual([{ param: 'at', status: 'one', target: 'the end of V1 (10 s)' }]);
        registerSegmentAdder(null as never);
    });
});

describe('G-34 — the state report and readCanvas give the SAME tool-card count per shot', () => {
    it('4 tool cards wired (two chains) from Shot 1A → 4 in both', async () => {
        const nodes = [
            { id: 'segment-seg-a', type: 'segmentNode', data: {}, position: { x: 0, y: 0 } },
            { id: 'segment-seg-b', type: 'segmentNode', data: {}, position: { x: 0, y: 200 } },
            { id: 'up-1', type: 'upscaleNode', data: {}, position: { x: 300, y: 0 } },
            { id: 'ref-1', type: 'refineNode', data: {}, position: { x: 600, y: 0 } },
            { id: 'up-2', type: 'upscaleNode', data: {}, position: { x: 300, y: 100 } },
            { id: 'ref-2', type: 'refineNode', data: {}, position: { x: 600, y: 100 } },
        ];
        const e = (source: string, target: string) => ({ id: `${source}>${target}`, source, target, sourceHandle: 'out', targetHandle: 'finish-clip-in' });
        const edges = [e('segment-seg-a', 'up-1'), e('up-1', 'ref-1'), e('segment-seg-a', 'up-2'), e('up-2', 'ref-2')];
        registerCanvasCardDoors({ list: () => ({ nodes, edges }) } as never);
        const ctx: CanvasReadContext = {
            segments: segs(), mediaCardType: () => null, bibleName: () => undefined, stillSize: () => null,
            shotName: (id) => shotName(id, segs()),
            sourceShotOf: (n, ed, id) => findSourceSegmentId([...n] as never, [...ed] as never, id),
        };
        const by = Object.fromEntries(toolCardsByShot(canvasCardRows(nodes as never, edges as never, ctx)));
        expect(by).toEqual({ 'seg-a': 4 });
        const read = await readCanvas.run({}, {} as never);
        expect((read.data as { toolCardsByShot: Record<string, number> }).toolCardsByShot).toEqual(by);
        const pairs = await readToolCardsByShot(snap().segments);
        expect(pairs).toEqual([[shotName('seg-a', segs()), 4], [shotName('seg-b', segs()), 0]]);
        expect(pairs![0][0]).toBe('Shot 1A');
        const line = toolCardsLine(pairs);
        expect(line).toContain('Shot 1A 4');
        const report = buildStateReport({ projectName: 'Lookup', path: '/muybridge', timeline: snap(), toolCardsByShot: pairs, openShotId: null,
            selectedShotIds: [], scenes: 1, storyboardShots: 3, storyboardShotsWithPicture: 0, askedAboutShot: null });
        expect(report).toContain(line);
        // canvas not read → the report never says 0
        expect(toolCardsLine(null)).toMatch(/not read/);
    });
});

describe('the card and the click — approval applies to the resolved target, looked up again on the click', () => {
    it('a target that changed while the card was open → looked up again, stops, nothing run', async () => {
        const card = await executeADTool({ tool: 'deleteFromTimeline', args: { shotIds: '1A' } });
        expect(card.status).toBe('needs-approval');
        if (card.status !== 'needs-approval') return;
        expect(card.args.shotIds).toBe('seg-a');
        expect(card.args[LOOKED_UP]).toEqual({ shotIds: '1A' });
        expect(card.prompt).toMatch(/Shot 1A/);
        // while the card is open, the director re-links: 1A is now another shot on the board
        useSegments.getState().setAll([seg('seg-a', 'sr-b', 0), seg('seg-z', 'sr-a', 20)]);
        const click = await executeADTool({ tool: 'deleteFromTimeline', args: card.args }, { approved: true });
        expect(click.status).toBe('error');
        if (click.status === 'error') {
            expect(click.result.errorKind).toBe('wrong-target');
            expect(click.result.message).toMatch(/changed while the card was open/);
        }
        expect(segs().map((s) => s.id)).toEqual(['seg-a', 'seg-z']);
    });
});
