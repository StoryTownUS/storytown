/* cov-lights — the picture words say WHAT each light is and WHERE it comes from (owner 2026-10-29:
   "if we put a lamp overhead, express the light; if we put sun coming through the window, say sun comes
   through the window in the right position so it reaches the model").
   ONE word function (dance.ts lightWords, inside shotFrameWords → shotPictureWords): the Storyboard still
   and the AD read the same text.
   - an overhead lamp is named ("a warm soft overhead lamp shines on … from above")
   - sun through the East window: the window + its side, and from where in THIS camera's frame —
     two cameras on opposite sides → frame-right vs frame-left
   - a lamp inside the lens's view is said as seen ("hangs overhead in frame"); out of view it shines from above
   - the button (Lights row window picker) and the AD (placeFloorPlanThing throughWindow) = one function
   - no coordinates, no metres in the light words */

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
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { SceneCoverage, CoverageLine } from '@/lib/coverage/model';
import type { FloorPlan, RoomLight, RoomOpening } from '@/lib/coverage/types';
import {
    lightWords, lightThroughWindow, windowFromWords, openingCompass, lightSourceOf, applyRoom, emptySceneCoverage,
} from '@/lib/coverage';
import { shotPictureWords } from '@/components/coverage/coverage-actions';
import { placeLight, placeLightThroughWindow } from '@/components/coverage/dance-actions';
import { describeShotPlacement, placeFloorPlanThing } from '@/lib/assistant-director/ad-coverage-tools';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import { HALL } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - DAY' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'He turns to the hall.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const cl = (id: string, setupId: string, from: string, shotId: string): CoverageLine =>
    ({ id, sceneId: 'scene-1', setupId, start: at(from), end: at(from), status: 'approved', shotId }) as CoverageLine;

/** The hall gets a window in its East side, level with the conductor (13.5 m down that side). */
const EAST_WINDOW: RoomOpening = { id: 'win-east', kind: 'window', side: 'East', at: 13.5, w: 1.5, name: 'window' };
const WEST_DOOR: RoomOpening = { id: 'door-west', kind: 'door', side: 'West', at: 20, w: 0.9, name: 'stage door' };

/** 1A: Wide from the back of the house, looking North at the conductor (East = frame-right).
 *  1R: the reverse from the stage, a 50 mm looking South past him (East = frame-left). */
function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, openings: [EAST_WINDOW, WEST_DOOR] },
        setups: [
            { id: 's1a', label: '', x: 20, y: 31, aim: { x: 20, y: 6 }, subjectIds: ['conductor'], lineIds: [], order: 1 },
            { id: 's1r', label: '', x: 20, y: 2, aim: { x: 20, y: 13.5 }, subjectIds: ['conductor'], lineIds: [], order: 2 },
        ],
        lines: [cl('l1', 's1a', 'a1', 'shot-a'), cl('l2', 's1r', 'a2', 'shot-r')],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    } as SceneCoverage;
}

function fixture(): Project {
    const p = createProject('Klotho');
    p.id = 'proj-klotho';
    const s1 = createScene('INT. KLOTHO HALL - DAY', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'horns'];
    p.scenes = [s1];
    p.bibleEntities = [
        { id: 'conductor', name: 'Conductor', type: 'character' },
        { id: 'horns', name: 'Horn section', type: 'character' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', focalLength: '24mm', movement: 'static', sourceLineIds: ['a1'] }),
        createShotRow('scene-1', 1, 'Reverse on the conductor', { id: 'shot-r', shotFraming: 'MS', focalLength: '50mm', movement: 'static', sourceLineIds: ['a2'] }),
    ];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

const cov = () => useProjectStore.getState().project!.coverage!['scene-1'];
const plan = () => cov().floorPlan as FloorPlan;
const sent = (shotId: string) => shotPictureWords(shotId)!.promptText;
/** The light sentence of a prompt (lights are said after the frame; carry-over notes may follow). */
const lightPart = (text: string) => text.split(/(?<=\.) /).find((s) => /\b(lamp|sunlight|moonlight|lights?)\b/i.test(s) && !/^Staging:/.test(s)) ?? '';
const COORDS = /\d+(\.\d+)?\s*,\s*\d|\(\s*\d|\bx\s*=|\by\s*=|\d\s*(m|metres?)\b|°/i;

const LAMP: RoomLight = { id: 'light-lamp', name: 'lamp', kind: 'lamp', x: 14, y: 13, aimDeg: 90, above: true, warmth: 'warm', quality: 'soft' };

describe('lightWords names what the light is', () => {
    it('an overhead lamp: "a warm soft overhead lamp shines on the conductor from above"', () => {
        const cam = { x: 20, y: 2, aim: { x: 20, y: 13.5 } };
        expect(lightWords(LAMP, cam, { plan: plan(), mm: 50, subject: 'the conductor' })).toBe('a warm soft overhead lamp shines on the conductor from above');
        // a name that already says overhead is not said twice; a plural name reads plural
        expect(lightWords({ ...LAMP, name: 'ceiling lights', kind: 'practical' }, cam, { plan: plan(), mm: 50 })).toBe('warm soft ceiling lights shine from above');
        // an old light with no kind / no plan still names itself (never the bare word "light" when it has a name)
        expect(lightWords({ id: 'L', name: 'stage lights', x: 20, y: 1, aimDeg: 90, warmth: 'warm' }, { x: 20, y: 31, aim: { x: 20, y: 6 } }))
            .toBe('warm stage lights shine from behind');
    });

    it('a lamp inside the lens\'s view is said as seen; out of view it shines from above', () => {
        placeLight('scene-1', LAMP);
        // 1A (24 mm Wide from the back) sees the lamp left of the conductor
        expect(lightPart(sent('shot-a'))).toBe('A warm soft lamp hangs overhead in frame.');
        // 1R (50 mm from the stage) does not: it shines from above
        expect(lightPart(sent('shot-r'))).toBe('A warm soft overhead lamp shines from above.');
        // a desk lamp (not hung high) in frame says where in the frame
        placeLight('scene-1', { ...LAMP, name: 'desk lamp', above: undefined });
        expect(lightPart(sent('shot-a'))).toBe('A warm soft desk lamp is in frame, in the left third of the frame.');
    });
});

describe('sun through the East window', () => {
    it('two cameras on opposite sides: the same window, frame-right from 1A, frame-left from the reverse', () => {
        placeLightThroughWindow('scene-1', { id: 'light-sun', name: 'light', x: 0, y: 0, aimDeg: 0, warmth: 'warm', quality: 'hard' }, 'win-east');
        const sun = plan().lights!.find((l) => l.id === 'light-sun')!;
        expect(sun).toMatchObject({ kind: 'sun', windowId: 'win-east', name: 'sunlight', aimDeg: 180 });
        expect(sun.x).toBeLessThan(40);            // just inside the East side
        expect(sun.y).toBe(13.5);
        expect(lightPart(sent('shot-a'))).toBe('Warm hard sunlight comes through the window on the East side, from frame-right.');
        expect(lightPart(sent('shot-r'))).toBe('Warm hard sunlight comes through the window on the East side, from frame-left.');
    });

    it('the compass turn moves the side name with the room (North turned → the same window is on another side)', () => {
        expect(openingCompass({ northDeg: 0 }, EAST_WINDOW)).toBe('East');
        expect(openingCompass({ northDeg: 90 }, EAST_WINDOW)).not.toBe('East');
    });

    it('a window the camera sees: the sunlight is in frame, where in the frame', () => {
        // a 24 mm from the West side looking East straight at the window
        const cam = { x: 2, y: 13.5, aim: { x: 39, y: 13.5 } };
        const sun = lightThroughWindow(plan(), { id: 's', name: 'sun', x: 0, y: 0, aimDeg: 0 }, 'win-east');
        expect(lightWords(sun, cam, { plan: plan(), mm: 24 })).toBe('sunlight comes through the window on the East side, in the centre of the frame');
    });

    it('moonlight stays moonlight; a door is not a window; a lost window says no window (loud on a bad link)', () => {
        const moon = lightThroughWindow(plan(), { id: 'm', name: 'moonlight', kind: 'moon', x: 0, y: 0, aimDeg: 0, warmth: 'cool' }, 'win-east');
        expect(moon).toMatchObject({ kind: 'moon', name: 'moonlight' });
        expect(lightWords(moon, { x: 20, y: 31, aim: { x: 20, y: 6 } }, { plan: plan() })).toBe('cool moonlight comes through the window on the East side, from frame-right');
        expect(() => lightThroughWindow(plan(), moon, 'door-west')).toThrow(/stage door is not a window/);
        expect(() => lightThroughWindow(plan(), moon, 'nope')).toThrow(/not in this room/);
        expect(() => placeLight('scene-1', { ...moon, windowId: 'nope' })).toThrow(/window that is not in this room/);
        const noWin = { ...plan(), openings: [] };
        expect(lightSourceOf(noWin, moon).window).toBeNull();
        expect(lightWords(moon, { x: 20, y: 31, aim: { x: 20, y: 6 } }, { plan: noWin })).toBe('cool moonlight from frame-right');
        // unlink: the light stays, the window goes
        expect(lightThroughWindow(plan(), moon, null).windowId).toBeUndefined();
    });

    it('a window from words: by side, by name, both; unclear or missing fails loudly', () => {
        expect(windowFromWords(plan(), 'the east window').id).toBe('win-east');
        expect(windowFromWords(plan(), 'East').id).toBe('win-east');
        expect(windowFromWords(plan(), 'window').id).toBe('win-east');
        expect(() => windowFromWords(plan(), 'the west window')).toThrow(/no window like "the west window".*the window on the East side/);
        const two = { ...plan(), openings: [EAST_WINDOW, { ...EAST_WINDOW, id: 'win-north', side: 'North' as const, at: 20 }] };
        expect(() => windowFromWords(two, 'the window')).toThrow(/Which window: the window on the (East|North) side, or the window on the (East|North) side\?/);
        expect(windowFromWords(two, 'north window').id).toBe('win-north');
        expect(() => windowFromWords({ ...plan(), openings: [WEST_DOOR] }, 'east')).toThrow(/no windows/);
    });

    it('a ready room\'s sun (old saves too) comes through its window: the kitchen\'s window over the sink, North side', () => {
        const k = applyRoom(emptySceneCoverage('scene-k'), 'kitchen');
        const sun = k.floorPlan.lights!.find((l) => /sun/.test(l.name))!;
        const win = k.floorPlan.openings!.find((o) => o.name === 'window over the sink')!;
        expect(sun).toMatchObject({ kind: 'sun', windowId: win.id });
        // an old save (no kind / windowId on the light) reads them from the ready room
        const { kind: _k, windowId: _w, ...old } = sun;
        void _k; void _w;
        expect(lightSourceOf(k.floorPlan as FloorPlan, old)).toEqual({ kind: 'sun', window: win });
        const cam = { x: 2.5, y: 3.8, aim: { x: 2.5, y: 0 } };  // from the dining-room arch, looking at the sink
        expect(lightWords(old, cam, { plan: k.floorPlan as FloorPlan, mm: 24 })).toMatch(/^warm hard sunlight comes through the window over the sink on the North side, in the/);
    });
});

describe('two doors, one text', () => {
    it('the AD ("sun comes through the east window") = the Lights row picker: the same saved light, the same words', async () => {
        const r = await placeFloorPlanThing.run({ scene: '1', kind: 'light', name: 'sunlight', lightKind: 'sun', throughWindow: 'the east window' });
        expect(r.ok).toBe(true);
        expect(r.message).toBe('Sunlight now comes through the window on the East side.');
        const byAd = plan().lights!.find((l) => l.id === 'light-sunlight')!;
        // the button path on a fresh project: the same function
        useProjectStore.setState({ project: fixture() });
        placeLightThroughWindow('scene-1', { id: 'light-sunlight', name: 'sunlight', kind: 'sun', x: 0, y: 0, aimDeg: 90 }, 'win-east');
        expect(plan().lights!.find((l) => l.id === 'light-sunlight')).toEqual(byAd);
        // a window that is not there fails loudly and changes nothing
        const before = JSON.stringify(plan().lights);
        const bad = await placeFloorPlanThing.run({ scene: '1', kind: 'light', name: 'sunlight', lightKind: 'sun', throughWindow: 'the west window' });
        expect(bad.ok).toBe(false);
        expect(JSON.stringify(plan().lights)).toBe(before);
    });

    it('the still and the AD read the identical light words; no coordinates in them', async () => {
        placeLight('scene-1', LAMP);
        placeLightThroughWindow('scene-1', { id: 'light-sun', name: 'sun / daylight', x: 0, y: 0, aimDeg: 0, warmth: 'warm', quality: 'hard' }, 'win-east');
        for (const [shotId, setup] of [['shot-a', '1A'], ['shot-r', '1B']] as const) {
            const still = sent(shotId);
            const r = await describeShotPlacement.run({ scene: 'scene-1', setup });
            expect(r.ok).toBe(true);
            expect((r.data as { modelGets: string }).modelGets).toBe(still);
            const lights = lightPart(still);
            expect(lights).toMatch(/sunlight comes through the window on the East side/);
            expect(lights).toMatch(/lamp/);
            expect(lights).not.toMatch(COORDS);
        }
    });

    it('Blocking v2: the light card has the window picker (only when the room has a window)', () => {
        placeLight('scene-1', LAMP);
        const noop = () => {};
        const draw = (c: SceneCoverage) => renderToStaticMarkup(<BlockingDiagram coverage={c} start={null} shot={null} modelGets={null} chainChoices={[]}
            fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop} onChain={noop}
            onSetActorMove={noop} onPlaceLight={noop} onLightWindow={noop} initialCard={{ x: 0, y: 0, kind: 'light', id: 'light-lamp' }} {...({} as Record<string, never>)} />);
        expect(draw(cov())).toContain('data-blocking-light-window="light-lamp"');
        const noWindow = { ...cov(), floorPlan: { ...cov().floorPlan, openings: [WEST_DOOR] } };
        expect(draw(noWindow)).toContain('data-blocking-light="light-lamp"');
        expect(draw(noWindow)).not.toContain('data-blocking-light-window');
    });
});

describe('Blocking v2 (a): on/off, menus, cards, the hint line', () => {
    const noop = () => {};
    const draw = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={null} shot={null} modelGets={null} chainChoices={[]}
        fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop} onChain={noop}
        onSetActorMove={noop} onPlaceLight={noop} onRemoveLight={noop} onLightWindow={noop} onAddLibraryLight={noop} onPlaceCharacter={noop}
        placeable={[{ id: 'ines', name: 'Inés', inScene: false }]} {...(extra as Record<string, never>)} />);

    it('an OFF light says nothing in the picture words; switched on again (old save: no field) it is back unchanged', () => {
        placeLight('scene-1', LAMP);
        const on = lightPart(sent('shot-r'));
        expect(on).toContain('lamp');
        placeLight('scene-1', { ...LAMP, off: true });
        expect(sent('shot-r')).not.toContain('lamp');
        placeLight('scene-1', LAMP);
        expect(lightPart(sent('shot-r'))).toBe(on);
    });
    it('the Lights row = plain names with a warmth dot; an off light is drawn faint', () => {
        placeLight('scene-1', { ...LAMP, off: true });
        const html = draw();
        expect(html).toContain('data-blocking-light="light-lamp"');
        expect(html).toContain('data-warmth-dot="warm"');
        expect(html).toContain('background:#fbbf24');
        expect(html).toContain('data-light-off="true"');
        expect(html).toContain('data-blocking-add-light=""');
        expect(html).not.toContain('Light name');   // the long Select / name box over the diagram is gone
    });
    it('right-click menus render in the house look: light, empty floor, "+ Light", several picked', () => {
        placeLight('scene-1', LAMP);
        const light = draw({ initialCtx: { x: 5, y: 5, kind: 'light', id: 'light-lamp' } });
        expect(light).toContain('data-blocking-ctx="light"');
        expect(light).toContain('st-menu');   // t_acff128a: Muybridge's menu;
        for (const w of ['On', 'Warmth', 'Hung high', 'Through window', 'Swap for', 'Settings…', 'Duplicate', 'Remove light']) expect(light).toContain(w);
        const floor = draw({ initialCtx: { x: 5, y: 5, kind: 'floor', at: { x: 10, y: 10 } } });
        for (const w of ['Add a light here', 'Place a character here', 'Select everything']) expect(floor).toContain(w);
        const add = draw({ initialCtx: { x: 5, y: 5, kind: 'addLight' } });
        expect(add).toContain('Natural');
        expect(add).toContain('Lamps');
        const group = draw({ initialSelected: ['light:light-lamp', 'actor:conductor'], initialCtx: { x: 5, y: 5, kind: 'group' } });
        expect(group).toContain('2 picked');
        expect(group).toContain('Take out of this shot');
    });
    it('picked things wear the orange outline; the light card ends with the words the model gets', () => {
        placeLight('scene-1', LAMP);
        const html = draw({ initialSelected: ['light:light-lamp'], initialCard: { x: 0, y: 0, kind: 'light', id: 'light-lamp' } });
        expect(html).toContain('stroke="#f97316"');
        expect(html).toContain('data-blocking-card="light:light-lamp"');
        expect(html).toContain('camera-card camera-card--menu');
        expect(html).toMatch(/Model gets: <b>[^<]+<\/b>/);
        expect(html).toContain('data-esc-open="true"');
        expect(html).toContain('data-esc-picked="true"');
    });
});
