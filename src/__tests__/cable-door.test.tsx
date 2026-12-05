// @vitest-environment jsdom
/* Cable door (2026-11-09) — the AD couldn't make the Job 4 cables ("I can't find one of those cards on the canvas") and left
   duplicate Sal cards behind. Proves: the ONE rule (resolveConnectionMeaning) knows the Bible + Coverage cards; the hand's
   cable rule (cableTargetRefusal / planCable) and the AD's connector are that rule; connectNodes passes `cameraId`; several
   cameras and none named → a plain question; the cut door names the cable; putBibleEntry twice → ONE card. No paid calls. */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: toast }));
vi.mock('@/hooks/use-media-url', () => ({ useMediaUrl: () => null, useThumbUrl: () => null }));
vi.mock('@/components/ImageEditor', () => ({ ImageEditor: () => null }));
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));

import { resolveConnectionMeaning, nodeKindFromType, REFERENCE_TARGET_REFUSAL, REFERENCE_SOUND_REFUSAL } from '@/components/vpb/muybridge-connect';
import { BIBLE_OUT, CABLE_IN, cableSentence, cableTargetRefusal, cameraOut, planCable } from '@/components/vpb/canvas-cables';
import { shotReferencePlan } from '@/components/vpb/ltx/segment-provider-pick';
import { cableMeaning, cutCableBetween } from '@/components/vpb/muybridge-disconnect';
import { registerCanvasConnector, registerCanvasCardDoors, getCanvasCardDoors, getCanvasConnector, type CanvasConnectResult } from '@/components/vpb/ltx/muybridge-handle';
import { connectNodes } from '@/lib/assistant-director/ad-muybridge-tools';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import MuybridgeNodeGraph from '@/components/vpb/MuybridgeNodeGraph';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';
import type { BibleEntity } from '@/lib/schema';

const ent = (id: string, type: BibleEntity['type'], name: string, extra: Partial<BibleEntity> = {}): BibleEntity =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...extra } as BibleEntity);
const SAL = ent('ch-sal', 'character', 'Sal', { media: { imageRef: 'bible-img:p1:ch-sal' } as never });
const P = { shotRows: [], scenes: [], bibleEntities: [SAL] };
const kind = (n: { type?: string; data?: Record<string, unknown> }, sound = false) => nodeKindFromType(n.type, sound, n.data);

const bibleCard = { id: 'bible-1', type: 'bibleNode', data: { kind: 'character', entityId: 'ch-sal' } };
const shotCard = { id: 'segment-s1', type: 'segmentNode', data: { segmentId: 's1' } };
const editCard = { id: 'm1', type: 'reframeNode', data: { toolKey: 'edit' } };
const covCard = { id: 'coverage-1', type: 'coverageNode', data: { sceneId: 'sc', locationId: null } };
const cams = [{ shotId: 'sr-a', name: 'Camera 1' }, { shotId: 'sr-b', name: 'Camera 2' }];
const plan = (src: typeof bibleCard, tgt: { id: string; type?: string; data?: Record<string, unknown> }, extra: Partial<Parameters<typeof planCable>[0]> = {}) =>
    planCable({ source: src, targetId: tgt.id, sourceKind: kind(src), targetKind: kind(tgt), edges: [], ...extra });

describe('the ONE rule knows the Bible + Coverage cards', () => {
    it('kinds: bibleNode → bible, coverageNode → coverage, an Edit card → edit', () => {
        expect(kind(bibleCard)).toBe('bible');
        expect(kind(covCard)).toBe('coverage');
        expect(kind(editCard)).toBe('edit');
    });
    it('bible / coverage → shot or Edit card = a reference cable on bible-in; sound / picture refused plainly', () => {
        for (const s of ['bible', 'coverage'] as const) for (const t of ['shot', 'edit'] as const) {
            const r = resolveConnectionMeaning({ sourceKind: s, targetKind: t });
            expect(r.ok && r.meaning === 'reference' && r.targetHandle === CABLE_IN).toBe(true);
        }
        expect(resolveConnectionMeaning({ sourceKind: 'bible', targetKind: 'sound' })).toEqual({ ok: false, message: REFERENCE_SOUND_REFUSAL });
        expect(resolveConnectionMeaning({ sourceKind: 'coverage', targetKind: 'picture' })).toEqual({ ok: false, message: REFERENCE_TARGET_REFUSAL });
    });
    it('the hand\'s target rule (cableTargetRefusal) IS the shared rule', () => {
        expect(cableTargetRefusal(shotCard, false)).toBeNull();
        expect(cableTargetRefusal(editCard, false)).toBeNull();
        expect(cableTargetRefusal(shotCard, true)).toBe(REFERENCE_SOUND_REFUSAL);
        expect(cableTargetRefusal({ id: 'p', type: 'importNode' }, false)).toBe(REFERENCE_TARGET_REFUSAL);
    });
    it('the canvas: hand onConnect + isValidConnection + the AD connector all go through planCable (one writer)', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync(`${process.cwd()}/src/components/vpb/MuybridgeNodeGraph.tsx`, 'utf8');
        expect(src).toMatch(/cablePlanRef\.current = [\s\S]{0,600}return planCable\(/);
        expect(src).toMatch(/writeCableRef\.current = \(c, camera\) => \{\s*const plan = cablePlanRef\.current\(c, camera\)/);
        expect(src.match(/writeCableRef\.current\(/g)).toHaveLength(3);   // onConnect + registerCanvasConnector + the auto-placed Previs card's cable (previs-4-card)
        expect(src).not.toMatch(/cableTargetRefusal\(/);
    });
});

describe('planCable — the hand and the AD', () => {
    it('bible → shot / Edit card: bible-out; the hand\'s hub point works too; a second wire is "already"', () => {
        expect(plan(bibleCard, shotCard)).toMatchObject({ ok: true, sourceHandle: BIBLE_OUT, ref: { kind: 'bible', entityId: 'ch-sal' }, already: false });
        expect(plan(bibleCard, editCard, { sourceHandle: 'out' })).toMatchObject({ ok: true, sourceHandle: BIBLE_OUT });
        const edges = [{ source: 'bible-1', sourceHandle: BIBLE_OUT, target: 'segment-s1', targetHandle: CABLE_IN }];
        expect(plan(bibleCard, shotCard, { edges })).toMatchObject({ ok: true, already: true });
        expect(plan({ ...bibleCard, data: { kind: 'character', entityId: null } } as never, shotCard)).toMatchObject({ ok: false, message: /Name this Story Bible card first/ });
    });
    it('coverage, one camera: no cameraId needed', () => {
        expect(plan(covCard as never, shotCard, { cameras: cams.slice(0, 1) })).toMatchObject({ ok: true, sourceHandle: cameraOut('sr-a'), ref: { kind: 'camera', shotId: 'sr-a' } });
    });
    it('coverage, several cameras and none named → a plain question listing them, nothing wired', () => {
        const r = plan(covCard as never, shotCard, { cameras: cams });
        expect(r.ok).toBe(false);
        expect(!r.ok && r.message).toBe('Which camera? That card has Camera 1, Camera 2 — say which one (cameraId), nothing was wired.');
    });
    it('coverage, several cameras: named by number, name or id; an unknown one is refused with the list', () => {
        for (const camera of ['2', 'camera 2', 'Camera 2', 'sr-b']) expect(plan(covCard as never, shotCard, { cameras: cams, camera })).toMatchObject({ ok: true, sourceHandle: cameraOut('sr-b') });
        expect(plan(covCard as never, shotCard, { cameras: cams, camera: '7' })).toMatchObject({ ok: false, message: /no camera "7" — it has Camera 1, Camera 2/ });
        expect(plan(covCard as never, shotCard, { cameras: [] })).toMatchObject({ ok: false, message: /no camera yet/ });
    });
    it('coverage → a sound shot is refused (the same sentence the hand gets)', () => {
        const r = planCable({ source: covCard, targetId: 'segment-s1', sourceKind: 'coverage', targetKind: kind(shotCard, true), edges: [], cameras: cams.slice(0, 1) });
        expect(r).toEqual({ ok: false, message: REFERENCE_SOUND_REFUSAL });
    });
});

describe('the success sentence says what it means', () => {
    it('Bible → shot: "Sal now goes along with Shot 3 — <the shot card\'s own reference line>"', () => {
        const seg = { job: 'text-to-video', duration: 5 } as never;
        const msg = cableSentence({ kind: 'bible', entityId: 'ch-sal' }, 'Shot 3', seg, P as never);
        expect(msg).toBe(`Sal now goes along with Shot 3 — ${shotReferencePlan(seg, ['Sal'], 1).line}`);
    });
    it('Bible → Edit card: as an @mention', () => {
        expect(cableSentence({ kind: 'bible', entityId: 'ch-sal' }, 'the Edit card', null, P as never)).toBe('Sal now goes along with the Edit card — Sal goes in as an @mention (name + look + wardrobe).');
    });
});

describe('connectNodes passes cameraId (append-only optional)', () => {
    beforeEach(() => registerCanvasConnector(null));
    it('no cameraId → two args, as before; cameraId → { camera }', () => {
        const seen: unknown[][] = [];
        registerCanvasConnector((...a): CanvasConnectResult => { seen.push(a); return { ok: true, message: 'ok', meaning: 'reference' }; });
        connectNodes.run({ sourceNodeId: 'bible-1', targetNodeId: 'segment-s1' });
        connectNodes.run({ sourceNodeId: 'coverage-1', targetNodeId: 'segment-s1', cameraId: 'Camera 2' });
        expect(seen).toEqual([['bible-1', 'segment-s1'], ['coverage-1', 'segment-s1', { camera: 'Camera 2' }]]);
    });
});

describe('the cut door cuts these cables and names them', () => {
    it('cableMeaning = reference; cutCableBetween removes it', async () => {
        const e = { id: 'e1', source: 'bible-1', target: 'segment-s1', sourceHandle: BIBLE_OUT, targetHandle: CABLE_IN };
        expect(cableMeaning(e)).toBe('reference');
        let edges = [e];
        const r = await cutCableBetween('bible-1', 'segment-s1', {
            getEdges: () => edges, removeEdges: (ids) => { edges = edges.filter((x) => !ids.includes(x.id)); return 'cut'; }, waitGone: async () => true,
        });
        expect(r).toMatchObject({ ok: true, message: 'Cut the Story Bible / camera cable. Ctrl+Z puts it back.' });
        expect(edges).toHaveLength(0);
    });
});

describe('inside the real canvas', () => {
    let host: HTMLElement; let root: Root | null = null;
    beforeAll(() => {
        const g = globalThis as unknown as { ResizeObserver?: unknown };
        if (!g.ResizeObserver) g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    });
    beforeEach(() => {
        registerCanvasCardDoors(null); registerCanvasConnector(null);
        useProjectStore.setState({ project: { id: 'p1', name: 'Film', bibleEntities: [SAL], concepts: [], selectedConceptId: null, binAssets: [], scenes: [], shotRows: [] } as never });
        useSegments.setState({ segments: [{ id: 's1', job: 'text-to-video', start: 0, duration: 5, prompt: 'walks in', trackId: 'v1', source: { kind: 'text' } }], projectId: 'p1', openId: null, selectedIds: [], letterTop: { pic: -1, snd: -1 } } as never);
        const noop = () => {};
        const props = {
            orderedShots: [], motionStates: [], transitionStates: [], chainBreaks: new Set<number>(),
            cssAspect: '16 / 9', transferSourceIndex: null, performanceVideos: {}, generatingPerfTransfer: {},
            onUpdateMotion: noop, onGenerate: noop, onRetake: noop, onGenerateVoice: noop, onGenerateSfx: noop,
            onGenerateTalkingHead: noop, onFocus: noop, onStartTransfer: noop, onApplyTransfer: noop,
            onApplyTransferAll: noop, onDuplicate: noop, onRemove: noop, onPerformanceUpload: noop,
            onPerformanceRemove: noop, onGeneratePerfTransfer: noop, onToggleChainBreak: noop, onReorder: noop,
        } as unknown as React.ComponentProps<typeof MuybridgeNodeGraph>;
        host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
        const store = createEditorStore(createInitialEditorState({ assets: [], bins: {}, timelines: [], activeTimelineId: null } as never, { ...DEFAULT_LAYOUT }));
        act(() => { root!.render(<EditorStoreProvider store={store}><MuybridgeNodeGraph {...props} /></EditorStoreProvider>); });
    });
    afterEach(() => { act(() => { root?.unmount(); }); root = null; registerCanvasCardDoors(null); document.body.innerHTML = ''; });

    it('putBibleEntry twice → ONE card (the second returns the same id, existing)', async () => {
        const doors = getCanvasCardDoors()!;
        let a: ReturnType<typeof doors.putBibleEntry>, b: ReturnType<typeof doors.putBibleEntry>;
        await act(async () => { a = doors.putBibleEntry('character', 'ch-sal', {}); });
        await act(async () => { b = doors.putBibleEntry('character', 'ch-sal', {}); });
        expect(a!.ok && b!.ok).toBe(true);
        expect(a!.ok && b!.ok && b!.cardId).toBe(a!.ok && a!.cardId);
        expect(b!.ok && b!.existing).toBe(true);
        expect(host.querySelectorAll('.react-flow__node-bibleNode')).toHaveLength(1);
    });

    it('the AD connector finds the Bible card (no more "can\'t find one of those cards") and refuses a picture target plainly', async () => {
        const doors = getCanvasCardDoors()!;
        let a: ReturnType<typeof doors.putBibleEntry>;
        await act(async () => { a = doors.putBibleEntry('character', 'ch-sal', {}); });
        const id = a!.ok ? a!.cardId : '';
        const connect = getCanvasConnector()!;
        expect(connect(id, 'nope')).toMatchObject({ ok: false, message: /can’t find that card/ });
        expect(connect(id, id)).toMatchObject({ ok: false, message: /can't be wired into itself/ });
    });

    it('AD connectNodes bible → shot: the cable is drawn on bible-out → bible-in, said in plain words; again = "already", one cable', async () => {
        const doors = getCanvasCardDoors()!;
        let a: ReturnType<typeof doors.putBibleEntry>;
        await act(async () => { a = doors.putBibleEntry('character', 'ch-sal', {}); });
        const id = a!.ok ? a!.cardId : '';
        let r: ReturnType<typeof connectNodes.run>;
        await act(async () => { r = connectNodes.run({ sourceNodeId: id, targetNodeId: 'segment-s1' }); });
        expect(r!).toMatchObject({ ok: true, data: { meaning: 'reference' } });
        expect(String((r! as { message: string }).message)).toMatch(/^Sal now goes along with Shot A — /);
        let again: ReturnType<typeof connectNodes.run>;
        await act(async () => { again = connectNodes.run({ sourceNodeId: id, targetNodeId: 'segment-s1' }); });
        expect(String((again! as { message: string }).message)).toMatch(/^Sal already goes along with Shot A/);
        const { getCanvasEdgeReader, getCanvasDisconnector } = await import('@/components/vpb/ltx/muybridge-handle');
        expect(getCanvasEdgeReader()!(id, 'segment-s1')).toBe(true);
        // the AD's cut door takes it off again
        let cut: Awaited<ReturnType<NonNullable<ReturnType<typeof getCanvasDisconnector>>>>;
        await act(async () => { cut = await getCanvasDisconnector()!(id, 'segment-s1'); });
        expect(cut!).toMatchObject({ ok: true, meaning: 'reference' });
        expect(getCanvasEdgeReader()!(id, 'segment-s1')).toBe(false);
    });
});
