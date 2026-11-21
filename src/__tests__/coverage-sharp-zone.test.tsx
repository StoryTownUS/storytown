/* t_6b49b1b5: the 3D set's sharp area (what the Main picture saw) in the Coverage page + AD.
   - shot card: a camera that rates 'soft' says one plain line (not orange, not an error); 'good' says nothing.
   - Blocking + Floor plan: the zone is a faint polygon titled "Sharpest part of the 3D set".
   - AD readFloorPlan: sharp: good|soft per camera + the zone; nothing when the plan is not the set's room.
   Fixture = coverage-set-background's (ready set, room 8 × 20, set camera at 3,15). */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
const putMediaToBin = vi.fn(async (_blob: Blob, _meta: { mediaKey: string; type: string; shotRowId?: string; tags?: string[] }) => 'bin-1');
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string; type: string }) => putMediaToBin(b, m) }));
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import * as A from '@/components/coverage/background-crop-actions';
import { BackgroundCropRow } from '@/components/coverage/BackgroundCropStrip';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import { sceneSharpZone } from '@/components/coverage/coverage-actions';
import { SOFT_VIEW_WORDS, SHARP_ZONE_TITLE } from '@/lib/set3d/sharp-zone';
import * as T from '@/lib/assistant-director/ad-coverage-tools';

const WORLD = 'bible-world:proj-c:loc-hall:splat-500k:w1';
const SET: LocationSet3D = {
    status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0,
    room: { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 },
} as LocationSet3D;

function fixture(cam: { x: number; y: number; aim: { x: number; y: number } }, roomId = 'set:loc-hall'): Project {
    const p = createProject('Sharp');
    p.id = 'proj-c';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [{ id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { worldRef: WORLD }, set3d: SET }] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Medium on the podium', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-hall' })];
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 20 }, 'interior'), actors: [], roomId },
        setups: [{ id: 's1', label: '', ...cam, subjectIds: [], lineIds: ['l1'], order: 1 }],
        lines: [{ id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' }],
        actorPositions: {},
    };
    p.coverage = { 'scene-1': cov };
    return p;
}
const setProject = (p: Project) => useProjectStore.setState({ project: p } as never);
const AT_SET_CAM = { x: 3, y: 15, aim: { x: 3, y: 9 } };      // on the set camera, looking North into the zone
const REVERSE = { x: 3, y: 4, aim: { x: 3, y: 12 } };         // far end, looking back South

beforeEach(() => {
    setProject(fixture(AT_SET_CAM));
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Sharp', lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'The conductor steps up.' }], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('shot card: one plain line when the background will be soft', () => {
    it('good → no line; soft → "Outside the 3D set\'s sharp area — background will be soft." (not orange, not an error)', () => {
        const good = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        expect(good.sharp).toBe('good');
        expect(renderToStaticMarkup(React.createElement(BackgroundCropRow, { frameName: null, view: good }))).not.toContain('data-bg-soft');
        setProject(fixture(REVERSE));
        const soft = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        expect(soft.sharp).toBe('soft');
        const html = renderToStaticMarkup(React.createElement(BackgroundCropRow, { frameName: null, view: soft }));
        expect(html).toContain(SOFT_VIEW_WORDS.replace("'", '&#x27;'));
        const line = html.slice(html.indexOf('data-bg-soft') - 60, html.indexOf('data-bg-soft'));
        expect(line).not.toMatch(/amber|orange|red|f97316/);
    });
    it('plan not the set\'s room → no rating at all', () => {
        setProject(fixture(REVERSE, 'diner'));
        expect(A.readShotBackgroundCrop('scene-1', 'l1', 'start').sharp).toBeUndefined();
        expect(sceneSharpZone('scene-1')).toBeNull();
    });
});

describe('diagrams shade the sharp area very lightly', () => {
    it('Blocking + Floor plan draw one faint polygon titled "Sharpest part of the 3D set"; none without a zone', () => {
        const cov = useProjectStore.getState().project!.coverage!['scene-1'];
        const zone = sceneSharpZone('scene-1');
        expect(zone).not.toBeNull();
        const blocking = (z: typeof zone) => renderToStaticMarkup(
            <BlockingDiagram coverage={cov} start={null} shot={null} modelGets={null} chainChoices={[]} sharpZone={z}
                fullScreen={false} onFullScreen={() => {}} onAimCamera={() => {}} onMoveCamera={() => {}} onSetMove={() => {}}
                onClearMove={() => {}} onChain={() => {}} onSetActorMove={() => {}} />);
        const plan = (z: typeof zone) => renderToStaticMarkup(
            <FloorPlanPanel coverage={cov} sharpZone={z} onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}} />);
        for (const h of [blocking(zone), plan(zone)]) {
            expect(h.match(/data-sharp-zone/g)?.length).toBe(1);
            expect(h).toContain(`<title>${SHARP_ZONE_TITLE}</title>`);
            expect(h).toMatch(/data-sharp-zone=""|fill-opacity="0.05"/);
        }
        expect(blocking(null)).not.toContain('data-sharp-zone');
        expect(plan(null)).not.toContain('data-sharp-zone');
    });
});

describe('AD floor-plan report', () => {
    it('says sharp: good|soft per camera and gives the zone', async () => {
        let r = await T.readFloorPlan.run({ scene: '1' });
        expect(r.ok, r.message).toBe(true);
        let d = r.data as { cameras: { sharp?: string }[]; sharpArea?: { setCamera: { x: number; y: number }; polygon: unknown[] } };
        expect(d.cameras[0].sharp).toBe('good');
        expect(d.sharpArea?.setCamera).toEqual({ x: 3, y: 15 });
        expect(d.sharpArea!.polygon.length).toBeGreaterThan(3);
        setProject(fixture(REVERSE));
        r = await T.readFloorPlan.run({ scene: '1' });
        d = r.data as typeof d;
        expect(d.cameras[0].sharp).toBe('soft');
    });
    it('no set room → no sharp fields', async () => {
        setProject(fixture(REVERSE, 'diner'));
        const d = (await T.readFloorPlan.run({ scene: '1' })).data as Record<string, unknown> & { cameras: Record<string, unknown>[] };
        expect(d.sharpArea).toBeUndefined();
        expect('sharp' in d.cameras[0]).toBe(false);
    });
});
