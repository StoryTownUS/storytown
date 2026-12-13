/* previs-1-movements lock (owner GO 2026-11-29) — LOCKS.md row "Movements for previs".
   1 the catalogue holds EVERY clip of the shipped library file (read from the .glb) except the rest pose A_TPose
   2 the default Action: walks in the shot → Walk, else Stand (idle); an unknown id falls back too
   3 matchMovement: plain word match ("Deke sits at the counter" → a sit, "they swim" → swim)
   4 setShotPersonAction = ONE Ctrl+Z step; the AD's setPersonAction calls the SAME function (appended last)
   5 the mannequin stands 1.75 m (scaled from the file's own height) and plays the person's Action
   6 the credit row + the licence beside the file; the .glb loads on demand (never imported into the bundle) */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync, existsSync } from 'fs';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));

import * as THREE from 'three';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import { MOTION_LIBRARIES, MOVEMENTS, NOT_MOVEMENT_CLIPS, matchMovement, findMovement, personMovement, movementOf } from '@/lib/set3d/movements';
import { rigFromBytes } from '@/lib/set3d/mannequin';
import { buildBlockingFigures, disposeFigures } from '@/lib/set3d/blocking-figures';
import { FIGURE_HEIGHT_M, type RoomPerson } from '@/components/coverage/blocking-3d-actions';
import { setShotPersonAction, shotPersonAction } from '@/components/coverage/dance-actions';
import { __resetCoverageUndo, coverageUndoLabels, undoCoverage } from '@/lib/undo/coverage-undo';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { CREDITS } from '@/lib/credits';

const GLB = 'public/motion/quaternius-ual-standard.glb';
const glbClipNames = (): string[] => {
    const b = readFileSync(GLB);
    const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as { animations: { name: string }[] };
    return json.animations.map((a) => a.name);
};

function fixture(): Project {
    const p = createProject('Previs');
    const s = createScene('INT. DINER - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.shotRows = [createShotRow('scene-1', 0, 'Medium on Deke', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm' })];
    p.coverage = {
        'scene-1': {
            sceneId: 'scene-1',
            floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 10 }, 'interior'), actors: [] },
            setups: [{ id: 's1', label: '', x: 3, y: 8, aim: { x: 3, y: 2 }, subjectIds: [], lineIds: ['l1'], order: 1 }],
            lines: [{ id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' }],
            actorPositions: { 'char-deke': { id: 'char-deke', name: 'Deke', x: 3, y: 4, facingDeg: 90 } },
        } as SceneCoverage,
    };
    return p;
}
const cov = () => useProjectStore.getState().project!.coverage!['scene-1'];

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Previs', lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. DINER - NIGHT' }, { id: 'a', type: 'action', text: 'Deke sits at the counter.' }], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
});

describe('1 · the catalogue = every clip of the library file', () => {
    it('one entry per clip except A_TPose, stable ids, plain names, a known group', () => {
        const clips = glbClipNames().filter((c) => !NOT_MOVEMENT_CLIPS.includes(c));
        expect(glbClipNames()).toContain('A_TPose');
        expect(MOVEMENTS.map((m) => m.clip).sort()).toEqual([...clips].sort());
        expect(MOVEMENTS.find((m) => m.clip === 'A_TPose')).toBeUndefined();
        expect(new Set(MOVEMENTS.map((m) => m.id)).size).toBe(MOVEMENTS.length);
        for (const m of MOVEMENTS) {
            expect(m.id).toBe(`${m.library}:${m.clip}`);
            expect(MOTION_LIBRARIES.some((l) => l.id === m.library)).toBe(true);
            expect(m.name).not.toMatch(/_/);
            expect(m.words.length).toBeGreaterThan(0);
        }
    });
});

describe('2 · the default Action', () => {
    it('walks → Walk, else Stand (idle); a saved one wins; an unknown id falls back', () => {
        expect(personMovement(undefined, true).name).toBe('Walk');
        expect(personMovement(undefined, false).name).toBe('Stand (idle)');
        expect(personMovement('ual:Sitting_Idle_Loop', true).name).toBe('Sitting');
        expect(personMovement('gone:Old_Clip', false).name).toBe('Stand (idle)');
    });
});

describe('3 · matchMovement (word match, no AI)', () => {
    it('reads screenplay action words', () => {
        expect(matchMovement('Deke sits at the counter')?.group).toBe('sit');
        expect(matchMovement('they swim')?.name).toBe('Swim');
        expect(matchMovement('Maya sits down')?.name).toBe('Sit down');
        expect(matchMovement('He gets up and leaves')?.name).toBe('Stand up');
        expect(matchMovement('they draw pistols')?.group).toBe('weapon');
        expect(matchMovement('The silence.')).toBeNull();
        expect(findMovement('Walk — formal')?.clip).toBe('Walk_Formal_Loop');
    });
});

describe('4 · one door, one undo step, two doors', () => {
    it('setShotPersonAction saves one Action and Ctrl+Z puts the automatic one back', () => {
        expect(shotPersonAction('scene-1', 'l1', 'char-deke').name).toBe('Stand (idle)');
        expect(setShotPersonAction('scene-1', 'l1', 'char-deke', 'ual:Sitting_Idle_Loop').name).toBe('Sitting');
        expect(cov().actorActions).toEqual({ l1: { 'char-deke': 'ual:Sitting_Idle_Loop' } });
        expect(coverageUndoLabels().undo).toBe('Change what a character does in a shot');
        expect(undoCoverage().ok).toBe(true);
        expect(cov().actorActions?.l1?.['char-deke']).toBeUndefined();
        expect(coverageUndoLabels().undo).toBeNull(); // ONE step: nothing left to undo
        expect(() => setShotPersonAction('scene-1', 'l1', 'char-deke', 'ual:Nope')).toThrow(/not a movement/);
    });
    it('the AD tool calls the same function (appended last), matches words and asks when none fits', async () => {
        const t = AD_TOOLS[AD_TOOLS.length - 14]; // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom)
        expect(t.key).toBe('setPersonAction');
        expect(readFileSync('src/lib/assistant-director/ad-coverage-tools.ts', 'utf8')).toMatch(/d\.setShotPersonAction\(sceneId, lineId, actorId/);
        for (const f of ['src/components/coverage/ActionPick.tsx']) expect(readFileSync(f, 'utf8')).toMatch(/setShotPersonAction\(sceneId, lineId, personId, id\)/);
        const r = await t.run({ scene: '1', shot: 'shot-a', character: 'Deke', action: 'sits at the counter' }, {} as never);
        expect(r.ok, JSON.stringify(r)).toBe(true);
        expect(movementOf(cov().actorActions?.l1?.['char-deke'])?.group).toBe('sit');
        const no = await t.run({ scene: '1', shot: 'shot-a', character: 'Deke', action: 'contemplates the void' }, {} as never);
        expect(no.ok).toBe(false);
        expect(String(no.message)).toMatch(/Ask the director/);
    });
});

describe('5 · the mannequin', () => {
    it('stands 1.75 m and plays the Action; capsules when there is no rig', async () => {
        const b = readFileSync(GLB);
        const rig = await rigFromBytes(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, MOTION_LIBRARIES[0]);
        expect(FIGURE_HEIGHT_M).toBe(1.75);
        const p: RoomPerson = { id: 'char-deke', name: 'Deke', heightM: FIGURE_HEIGHT_M, body: 'adult-man', colour: '#E69F00', at: { x: 0, z: 0 }, yawDeg: 0, action: 'ual:Idle_Loop' };
        const built = buildBlockingFigures(THREE, { people: [p], cameras: [], labels: false }, new Map([['ual', rig]]));
        const fig = built.group.children.find((c) => c.userData.kind === 'person')!;
        const body = fig.getObjectByName('body')!;
        expect(body.scale.x * rig.heightM).toBeCloseTo(1.75, 3);
        expect(built.mixers.length).toBe(1);
        expect(fig.userData.movement).toBe('ual:Idle_Loop');
        disposeFigures(built.group);
        const plain = buildBlockingFigures(THREE, { people: [p], cameras: [], labels: false }, null);
        expect(plain.mixers.length).toBe(0);
        expect(plain.group.children.find((c) => c.userData.kind === 'person')!.getObjectByName('head')).toBeTruthy();
    });
});

describe('6 · credit + on-demand load', () => {
    it('credits Quaternius CC0, keeps the licence beside the file, never imports the .glb', () => {
        expect(CREDITS.some((c) => c.by === 'Quaternius' && c.licence.startsWith('CC0') && /movements for previs/i.test(c.usedFor))).toBe(true);
        expect(existsSync('public/motion/quaternius-ual-standard-LICENSE.txt')).toBe(true);
        expect(readFileSync('public/motion/quaternius-ual-standard-LICENSE.txt', 'utf8')).toMatch(/CC0/);
        // the room fetches it by URL when Shot mode opens — no static import of the file anywhere
        expect(readFileSync('src/lib/set3d/mannequin.ts', 'utf8')).toMatch(/fetch\(lib\.url\)/);
        expect(readFileSync('src/components/bible/SetViewer.tsx', 'utf8')).toMatch(/loadMannequinRigs\(\)/);
    });
});
