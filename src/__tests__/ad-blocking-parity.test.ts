/* t_6ab5a36b — the AD can do everything Blocking v2 and the camera card can (one action, two ways in).
   1 · hand-kept parity list: every Blocking / camera-card gesture has an AD tool key (and the map doc names it).
   2 · each NEW tool does the SAME edit as the diagram's shared step (state check vs the pure blocking-edits step /
       the same save), its ad-change-check read-back passes, it is ONE Ctrl+Z step, and it errors loudly on an
       unknown name. 3 · reading back: who each shot's camera sees + its lens. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { RoomLight, SceneCoverage } from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage, seesNamesIn, subjectChoices } from '@/components/coverage/coverage-actions';
import { setShotActorMove, shotStartOf, setShotCameraMove } from '@/components/coverage/dance-actions';
import { endBlockTogether } from '@/components/coverage/sequence-actions';
import { lightSwitched, lightWarmed, lightHung, lightRenamed, lightAfterDrag, faceDegOf } from '@/lib/coverage/blocking-edits';
import { AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';
import { CONFIRMS, SELF_CHECKED, confirmChange } from '@/lib/assistant-director/ad-change-check';

/* ─── 1 · the hand-kept list: Blocking / camera-card gesture → AD tool key. Keep in step with
       docs/AD-BLOCKING-PARITY.md. A new gesture without a row here, or a row whose key is gone, fails. ─── */
const PARITY: readonly (readonly [gesture: string, adKey: string])[] = [
    // camera (Blocking diagram)
    ['Drag camera body', 'moveCoverageCamera'],
    ['Drag camera aim / Alt+drag / turn keys', 'aimCoverageCamera'],
    ['Drag the move\'s ghost end', 'moveCameraDuringShot'],
    ['Path pull-down (straight/curve/circle/zigzag/turn)', 'moveCameraDuringShot'],
    ['Path "Still"', 'stopCameraMove'],
    ['Flip button', 'flipCameraMove'],
    ['"Starts" pull-down (chain from)', 'chainCameraMoves'],
    ['Link / Unlink next shot', 'linkShotToNextShot'],
    ['Block shots together', 'blockShotsTogether'],
    ['Move across shots', 'moveCameraAcrossShots'],
    ['Crop the background', 'makeShotBackgroundCrop'],
    // camera card
    ['Lens pick (film names)', 'setShotCamera'],
    ['Size / Angle / Move / Aperture / In frame', 'setShotCamera'],
    // people
    ['Drop a name onto the plan', 'placeCharacterOnFloorPlan'],
    ['Drag a person (scene spot)', 'moveCoverageCharacter'],
    ['Drag a person (this shot\'s start)', 'setCharacterStartInShot'],
    ['Turn handle / turn keys', 'turnCoverageCharacter'],
    ['Face the camera / away / someone / each other', 'faceCoverageCharacter'],
    ['Walk (menu) / drag faint copy', 'moveCharacterDuringShot'],
    ['Walk shape', 'setCharacterWalkShape'],
    ['Stays put', 'characterStaysPut'],
    ['Start where the previous shot left them', 'setCharacterStartInShot'],
    ['Take out of this shot / In this shot (nobody placed only)', 'setShotSubjects'],
    // lights
    ['+ Light', 'addLibraryLight'],
    ['Drag a light (outside: round the ring)', 'moveCoverageLight'],
    ['Drag a beam\'s aim', 'aimCoverageLight'],
    ['On / Off', 'setCoverageLight'],
    ['Warmth', 'setCoverageLight'],
    ['Hung high', 'setCoverageLight'],
    ['Rename (card)', 'setCoverageLight'],
    ['Through a window', 'placeFloorPlanThing'],
    ['Swap for another ready-made light', 'swapCoverageLight'],
    ['Duplicate (menu / Ctrl+D)', 'duplicateCoverageLight'],
    ['Remove (menu / Delete)', 'removeFloorPlanThing'],
    // room
    ['Place / move a piece', 'placeFloorPlanThing'],
    ['Remove a piece', 'removeFloorPlanThing'],
    // reading back
    ['Who each camera sees + lens', 'readCoverage'],
    ['Who each camera sees + lens', 'describeShotPlacement'],
];
const NEW_TOOLS = ['moveCoverageLight', 'aimCoverageLight', 'setCoverageLight', 'swapCoverageLight', 'duplicateCoverageLight',
    'removeFloorPlanThing', 'faceCoverageCharacter', 'setCharacterWalkShape', 'characterStaysPut', 'stopCameraMove'];

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const DESK: RoomLight = { id: 'light-desk', name: 'desk lamp', x: 20, y: 10, aimDeg: 90, preset: 'desk-lamp', kind: 'lamp' } as RoomLight;
const SUN: RoomLight = { id: 'light-sun', name: 'hard noon sun', x: 20, y: -1, aimDeg: 90, preset: 'noon-sun', kind: 'sun' } as RoomLight;

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, pieces: [{ id: 'piece-podium', name: 'podium', x: 20, y: 12 }], lights: [{ ...DESK }, { ...SUN }] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('d1'), end: at('d1'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}
function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'horns'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The baton', { id: 'shot-1', shotFraming: 'WS', sourceLineIds: ['a1'] }),
        createShotRow('scene-1', 1, 'The horns', { id: 'shot-2', shotFraming: 'MS', sourceLineIds: ['a2'] }),
        createShotRow('scene-1', 2, 'Again', { id: 'shot-3', shotFraming: 'CU', sourceLineIds: ['d1'] }),
    ];
    p.bibleEntities = [{ id: 'conductor', name: 'Conductor', type: 'character' } as never, { id: 'horns', name: 'Horn Section', type: 'character' } as never];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

beforeEach(() => {
    endBlockTogether();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    openSceneCoverage('scene-1');
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const cov = () => readSceneCoverage('scene-1')!;
const lightNow = (id: string) => (cov().floorPlan.lights ?? []).find((l) => l.id === id);
const tool = (k: string) => {
    const t = AD_COVERAGE_TOOLS.find((x) => x.key === k);
    if (!t) throw new Error(`no AD tool ${k}`);
    return t;
};
/** Run the tool the way the AD does: the tool, then its read-back. */
async function ad(k: string, args: Record<string, unknown>) {
    const r = await tool(k).run({ scene: 'scene-1', ...args });
    return confirmChange(k, { scene: 'scene-1', ...args }, r);
}
const checked = (r: { ok: boolean; message: string }) => {
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toMatch(/Checked:/);
};

describe('1 · every Blocking / camera-card gesture has an AD tool (hand-kept list)', () => {
    it('each row\'s key is a real AD coverage tool', () => {
        const keys = new Set(AD_COVERAGE_TOOLS.map((t) => t.key));
        const missing = PARITY.filter(([, k]) => !keys.has(k));
        expect(missing, missing.map(([g, k]) => `${g} → ${k}`).join('; ')).toEqual([]);
    });
    it('the map doc names every key in the list', () => {
        const doc = readFileSync(join(process.cwd(), 'docs/AD-BLOCKING-PARITY.md'), 'utf8');
        for (const [, k] of PARITY) expect(doc, k).toContain(k);
        expect(doc).not.toMatch(/MISSING|filled in below/);
    });
    it('every new tool has a read-back (ad-change-check) and a short film-words description', () => {
        for (const k of NEW_TOOLS) {
            expect(k in CONFIRMS || k in SELF_CHECKED, k).toBe(true);
            const d = tool(k).description;
            expect(d.length, k).toBeLessThan(700);
            expect(d, k).not.toMatch(/lineId|setupId|actorId|presetId/);
        }
    });
    it('who is in the shot has NO picker tool: setShotSubjects says the cone decides once people are placed', () => {
        expect(tool('setShotSubjects').description).toMatch(/cone/);
        expect(AD_COVERAGE_TOOLS.some((t) => /pick who|choose who/i.test(t.label))).toBe(false);
    });
});

describe('2 · lights — the same edit as the diagram', () => {
    it('setCoverageLight off / warmth / high / name = the diagram\'s lightSwitched / lightWarmed / lightHung / lightRenamed; ONE undo', async () => {
        const before = lightNow('light-desk')!;
        checked(await ad('setCoverageLight', { light: 'the desk lamp', on: false, warmth: 'cool', high: true, name: 'reading lamp' }));
        const want = lightRenamed(lightHung(lightWarmed(lightSwitched(before, false), 'cool'), true), 'reading lamp');
        expect(lightNow('light-desk')).toEqual(want);
        undoCoverage();
        expect(lightNow('light-desk')).toEqual(before);
    });
    it('aimCoverageLight: a beam turns toward a person = the diagram\'s aim drag', async () => {
        const before = lightNow('light-desk')!;
        checked(await ad('aimCoverageLight', { light: 'desk lamp', at: 'horn section' }));
        const cond = cov().actorPositions.horns;
        expect(lightNow('light-desk')).toEqual(lightAfterDrag(before, 'lightAim', { x: cond.x, y: cond.y }, cov().floorPlan));
    });
    it('moveCoverageLight: to a place (the diagram\'s drag) and the sun to a side ("from the West")', async () => {
        checked(await ad('moveCoverageLight', { light: 'desk lamp', at: '10, 5' }));
        expect(lightNow('light-desk')).toMatchObject({ x: 10, y: 5 });
        checked(await ad('moveCoverageLight', { light: 'hard noon sun', side: 'West' }));
        const sun = lightNow('light-sun')!;
        expect(sun.x).toBeLessThan(0);   // outside, on the West
        await expect(tool('moveCoverageLight').run({ scene: 'scene-1', light: 'desk lamp', side: 'West' })).resolves.toMatchObject({ ok: false });
    });
    it('swap, duplicate, remove: one undo each; the read-back passes', async () => {
        checked(await ad('swapCoverageLight', { light: 'desk lamp', for: 'candle' }));
        expect(lightNow('light-desk')).toBeUndefined();
        const candle = (cov().floorPlan.lights ?? []).find((l) => l.preset === 'candle')!;
        expect(candle).toMatchObject({ x: 20, y: 10 });
        undoCoverage();
        expect(lightNow('light-desk')).toBeTruthy();
        expect((cov().floorPlan.lights ?? []).some((l) => l.preset === 'candle')).toBe(false);

        checked(await ad('duplicateCoverageLight', { light: 'desk lamp' }));
        expect((cov().floorPlan.lights ?? []).filter((l) => l.preset === 'desk-lamp')).toHaveLength(2);

        checked(await ad('removeFloorPlanThing', { kind: 'light', name: 'hard noon sun' }));
        expect(lightNow('light-sun')).toBeUndefined();
        checked(await ad('removeFloorPlanThing', { kind: 'piece', name: 'the podium' }));
        expect(cov().floorPlan.pieces).toEqual([]);
    });
    it('an unknown light / piece / warmth is a loud error, and nothing changes', async () => {
        const was = JSON.stringify(cov().floorPlan);
        for (const [k, args] of [
            ['moveCoverageLight', { light: 'the chandelier', at: 'the back' }],
            ['aimCoverageLight', { light: 'the chandelier', at: 'conductor' }],
            ['setCoverageLight', { light: 'the chandelier', on: false }],
            ['setCoverageLight', { light: 'desk lamp', warmth: 'purple' }],
            ['swapCoverageLight', { light: 'the chandelier', for: 'candle' }],
            ['swapCoverageLight', { light: 'desk lamp', for: 'laser cannon' }],
            ['duplicateCoverageLight', { light: 'the chandelier' }],
            ['removeFloorPlanThing', { kind: 'light', name: 'the chandelier' }],
            ['removeFloorPlanThing', { kind: 'piece', name: 'the grand piano' }],
        ] as const) {
            const r = await tool(k).run({ scene: 'scene-1', ...args });
            expect(r.ok, `${k} ${JSON.stringify(args)}`).toBe(false);
            expect(r.message.length, k).toBeGreaterThan(10);
        }
        expect(JSON.stringify(cov().floorPlan)).toBe(was);
    });
});

describe('2 · people and the camera move — the same edit as the diagram', () => {
    it('faceCoverageCharacter: faces the shot\'s camera = the diagram\'s faceDegOf; ONE undo', async () => {
        const st = shotStartOf('scene-1', 'l1');
        const me = st.actors.find((a) => a.id === 'conductor')!;
        const cam = st.cameras.find((c) => c.selected)!.start;
        checked(await ad('faceCoverageCharacter', { shot: 'l1', character: 'Conductor', toward: 'the camera' }));
        const after = shotStartOf('scene-1', 'l1').actors.find((a) => a.id === 'conductor')!;
        expect(after.start.facingDeg).toBeCloseTo(faceDegOf(me.start, 'camera', cam)!, 2);
        undoCoverage();
        expect(shotStartOf('scene-1', 'l1').actors.find((a) => a.id === 'conductor')!.start.facingDeg).toBeCloseTo(me.start.facingDeg, 3);
        checked(await ad('faceCoverageCharacter', { shot: 'l1', character: 'Conductor', toward: 'Horn Section' }));
        const r = await tool('faceCoverageCharacter').run({ scene: 'scene-1', shot: 'l1', character: 'Nobody Known', toward: 'the camera' });
        expect(r.ok).toBe(false);
    });
    it('setCharacterWalkShape / characterStaysPut = the diagram\'s setShotActorMove (path / null)', async () => {
        setShotActorMove('scene-1', 'l1', 'conductor', { x: 25, y: 13.5, facingDeg: 0 });
        checked(await ad('setCharacterWalkShape', { shot: 'l1', character: 'Conductor', shape: 'curve' }));
        expect(cov().actorMoves?.l1?.conductor).toMatchObject({ x: 25, y: 13.5, path: 'curve' });
        checked(await ad('characterStaysPut', { shot: 'l1', character: 'Conductor' }));
        expect(cov().actorMoves?.l1?.conductor).toBeUndefined();
        // no walk now: both say so plainly
        expect((await tool('setCharacterWalkShape').run({ scene: 'scene-1', shot: 'l1', character: 'Conductor', shape: 'zigzag' })).ok).toBe(false);
        expect((await tool('characterStaysPut').run({ scene: 'scene-1', shot: 'l1', character: 'Conductor' })).ok).toBe(false);
        expect((await tool('characterStaysPut').run({ scene: 'scene-1', shot: '9Z', character: 'Conductor' })).ok).toBe(false);
    });
    it('stopCameraMove = Path "Still" (clearShotCameraMove); already still = loud', async () => {
        const s = cov().setups.find((x) => x.id === 's1a')!;
        setShotCameraMove('scene-1', 'l1', { end: { x: s.x + 2, y: s.y, aim: { x: s.x + 2, y: s.y + 5 } }, path: 'straight' } as never);
        expect(cov().cameraMoves?.l1).toBeTruthy();
        checked(await ad('stopCameraMove', { shot: 'l1' }));
        expect(cov().cameraMoves?.l1).toBeUndefined();
        expect((await tool('stopCameraMove').run({ scene: 'scene-1', shot: 'l1' })).ok).toBe(false);
    });
});

describe('3 · reading back: who each shot\'s camera sees + its lens', () => {
    it('readCoverage lines carry sees (the card\'s "Sees:" function) and the lens with its angle', async () => {
        const r = await tool('readCoverage').run({ scene: 'scene-1' });
        expect(r.ok, r.message).toBe(true);
        const lines = (r.data as { lines: { id: string; sees: string[]; lens: string | null }[] }).lines;
        const kinds = new Map(subjectChoices('scene-1').map((c) => [c.id, c]));
        for (const l of lines) {
            const setupId = cov().lines.find((x) => x.id === l.id)!.setupId;
            expect(l.sees, l.id).toEqual(seesNamesIn(cov(), setupId, LINES.map((x) => x.id), kinds));
            expect(l.lens, l.id).toMatch(/mm/);
        }
    });
    it('describeShotPlacement says "Sees:" and the lens', async () => {
        const r = await tool('describeShotPlacement').run({ scene: 'scene-1', setup: '1C' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/Sees:/);
        expect(r.message).toMatch(/Lens: .*mm/);
        expect((r.data as { sees: string[] }).sees).toBeInstanceOf(Array);
    });
});
