/* previs-1b-bodies lock (owner GO 2026-11-29) — LOCKS.md row "Body sizes from the Story Bible".
   1 bodyFromBible: the plain word rule ("7" → Child 1.20, "toddler", "16" → Teen, "a hulking monster" → Big, woman 40,
     "tall man" ≈ 1.85, unknown → Adult)
   2 personBody: missing / byHand false = LIVE from the words (age 7 → 12 grows it); byHand kept when the age changes;
     "Match the description" goes back to the rule; ONE Ctrl+Z each
   3 the AD's setPersonBody calls the SAME bible-actions setPersonBody (appended last); the Body row calls it too
   4 every BODY_KINDS row is on the movements' rig: its bones exist, Walk_Loop + Sitting_Idle_Loop play, it stands at
     its height with its feet on the floor (the .glb read in node); the Tab face chip sits at the person's heightM
   5 the room reads the body from the Bible; credits name the bodies */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';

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
import { createProject, type BibleEntity, type Project } from '@/lib/schema';
import { BODY_KINDS, BODY_BONES, bodyFromBible, personBody, heightRange } from '@/lib/set3d/bodies';
import { MOTION_LIBRARIES } from '@/lib/set3d/movements';
import { rigFromBytes, bodyRigHeight, type MannequinRig } from '@/lib/set3d/mannequin';
import { buildBlockingFigures, disposeFigures } from '@/lib/set3d/blocking-figures';
import type { RoomPerson } from '@/components/coverage/blocking-3d-actions';
import { setPersonBody } from '@/lib/bible-actions';
import { __resetCoverageUndo, coverageUndoLabels, undoCoverage } from '@/lib/undo/coverage-undo';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { CREDITS } from '@/lib/credits';

const GLB = 'public/motion/quaternius-ual-standard.glb';

function fixture(): Project {
    const p = createProject('Bodies');
    const now = Date.now();
    p.bibleEntities = [{ id: 'char-mia', type: 'character', name: 'Mia', description: '', age: '7', source: 'user', shotIds: [], createdAt: now, updatedAt: now } as BibleEntity];
    return p;
}
const mia = () => useProjectStore.getState().project!.bibleEntities.find((e) => e.id === 'char-mia')!;
const setAge = (age: string) => useProjectStore.getState().updateBibleEntity('char-mia', { age });

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    __resetCoverageUndo();
});

describe('1 · bodyFromBible (plain words, no AI)', () => {
    it('reads age, gender and looks words', () => {
        expect(bodyFromBible({ age: '7' })).toEqual({ kind: 'child', heightM: 1.2 });
        expect(bodyFromBible({ age: 'toddler' }).kind).toBe('toddler');
        expect(bodyFromBible({ age: '2' }).kind).toBe('toddler');
        expect(bodyFromBible({ age: '16' }).kind).toBe('teen');
        expect(bodyFromBible({ age: 'teenage' }).kind).toBe('teen');
        expect(bodyFromBible({ description: 'A hulking monster in the cellar.' }).kind).toBe('big');
        expect(bodyFromBible({ physicalDescription: 'a tiny creature with long ears' }).kind).toBe('small-creature');
        expect(bodyFromBible({ gender: 'female', age: '40' })).toEqual({ kind: 'adult-woman', heightM: 1.65 });
        expect(bodyFromBible({ gender: 'woman', age: '40' }).kind).toBe('adult-woman');
        const tall = bodyFromBible({ description: 'A tall man in a grey coat.' });
        expect(tall.kind).toBe('adult-man');
        expect(tall.heightM).toBeCloseTo(1.85, 1);
        expect(bodyFromBible({ gender: 'female', physicalDescription: 'petite' }).heightM).toBeLessThan(1.65);
        expect(bodyFromBible({ physicalDescription: 'a 9-year-old girl' }).kind).toBe('child');
        expect(bodyFromBible({ age: 'elderly', gender: 'male' }).kind).toBe('adult-man');
        expect(bodyFromBible({})).toEqual({ kind: 'adult-man', heightM: 1.75, neutral: true }); // unknown → "Adult"
        expect(bodyFromBible({ description: 'She raised her children alone.', gender: 'female' }).kind).toBe('adult-woman');
    });
    it('the table: seven kinds, the owner\'s heights, the slider ±40%', () => {
        expect(BODY_KINDS.map((k) => [k.name, k.heightM])).toEqual([
            ['Adult man', 1.75], ['Adult woman', 1.65], ['Teen', 1.55], ['Child', 1.2], ['Toddler / baby', 0.8], ['Big / monster', 2.4], ['Small creature', 0.6],
        ]);
        expect(heightRange('child')).toEqual({ min: 0.72, max: 1.68 });
    });
});

describe('2 · live from the Bible, by hand, back to the description — one Ctrl+Z each', () => {
    it('editing the age grows the mannequin while nothing is set by hand', () => {
        expect(personBody(mia())).toMatchObject({ kind: 'child', heightM: 1.2, byHand: false });
        setAge('15');
        expect(personBody(mia()).kind).toBe('teen');
    });
    it('a hand pick stays when the age changes; Match the description returns to the rule; each is one undo step', () => {
        expect(setPersonBody('char-mia', { heightM: 1.05 })).toEqual({ kind: 'child', heightM: 1.05, byHand: true });
        expect(coverageUndoLabels().undo).toBe('Change a character\'s body');
        setAge('30');
        expect(personBody(mia())).toEqual({ kind: 'child', heightM: 1.05, byHand: true });
        // a new kind with no height = that kind's default
        expect(setPersonBody('char-mia', { kind: 'big' })).toEqual({ kind: 'big', heightM: 2.4, byHand: true });
        expect(setPersonBody('char-mia', null)).toMatchObject({ kind: 'adult-man', byHand: false });
        expect(mia().body).toBeUndefined();
        expect(coverageUndoLabels().undo).toBe('Match the body to the description');
        expect(undoCoverage().ok).toBe(true);
        expect(mia().body).toEqual({ kind: 'big', heightM: 2.4, byHand: true });
        expect(undoCoverage().ok).toBe(true);
        expect(mia().body).toEqual({ kind: 'child', heightM: 1.05, byHand: true });
        expect(undoCoverage().ok).toBe(true);
        expect(mia().body).toBeUndefined();
        expect(coverageUndoLabels().undo).toBeNull();
        expect(() => setPersonBody('char-mia', { kind: 'dragon' as never })).toThrow(/Pick one of/);
        expect(() => setPersonBody('nobody', { kind: 'child' })).toThrow(/not in the Story Bible/);
    });
    it('a height outside the kind\'s slider is kept inside it', () => {
        expect(setPersonBody('char-mia', { kind: 'child', heightM: 3 }).heightM).toBe(1.68);
    });
});

describe('3 · two doors, one function', () => {
    it('the AD tool (appended last) and the Body row call bible-actions setPersonBody', async () => {
        const t = AD_TOOLS[AD_TOOLS.length - 13]; // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom)
        expect(t.key).toBe('setPersonBody');
        expect(readFileSync('src/lib/assistant-director/ad-bible-doors.ts', 'utf8')).toMatch(/bibleActions\.setPersonBody\(e\.id,/);
        expect(readFileSync('src/components/bible/BodyRow.tsx', 'utf8')).toMatch(/setPersonBody\(personId, want\)/);
        for (const f of ['src/components/bible/BibleStudio.tsx', 'src/components/bible/SetViewer.tsx']) expect(readFileSync(f, 'utf8')).toMatch(/<BodyRow personId=/);
        const r = await t.run({ character: 'Mia', body: 'Child', heightM: 1.3 }, {} as never);
        expect(r.ok, JSON.stringify(r)).toBe(true);
        expect(mia().body).toEqual({ kind: 'child', heightM: 1.3, byHand: true });
        const back = await t.run({ character: 'Mia', body: 'match' }, {} as never);
        expect(back.ok).toBe(true);
        expect(mia().body).toBeUndefined();
        const no = await t.run({ character: 'Mia', body: 'dragon' }, {} as never);
        expect(no.ok).toBe(false);
        expect(String(no.message)).toMatch(/Pick one of/);
    });
});

describe('4 · every body plays every movement on the shared rig', () => {
    let rig: MannequinRig;
    beforeEach(async () => {
        const b = readFileSync(GLB);
        rig ??= await rigFromBytes(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, MOTION_LIBRARIES[0]);
    });
    it('the bones exist, Walk + Sitting play, height = heightM, feet on the floor, the chip at the head', () => {
        const names = new Set<string>();
        rig.scene.traverse((o) => names.add(o.name));
        for (const b of [BODY_BONES.hips, BODY_BONES.spine, BODY_BONES.head, ...BODY_BONES.thighs, ...BODY_BONES.shoulders, ...BODY_BONES.upperArms]) {
            expect(names.has(THREE.PropertyBinding.sanitizeNodeName(b)), b).toBe(true);
        }
        for (const k of BODY_KINDS) {
            expect(MOTION_LIBRARIES.some((l) => l.id === k.mesh)).toBe(true);
            for (const action of ['ual:Walk_Loop', 'ual:Sitting_Idle_Loop']) {
                const p: RoomPerson = { id: 'p', name: 'P', heightM: k.heightM, body: k.id, colour: '#E69F00', at: { x: 0, z: 0 }, yawDeg: 0, action };
                const built = buildBlockingFigures(THREE, { people: [p], cameras: [], labels: false }, new Map([['ual', rig]]));
                const fig = built.group.children.find((c) => c.userData.kind === 'person')!;
                expect(fig.userData).toMatchObject({ movement: action, body: k.id });
                expect(built.mixers.length).toBe(1);
                built.mixers[0].update(0.4);
                const body = fig.getObjectByName('body')!;
                expect(body.scale.x * bodyRigHeight(THREE, rig, k.id)).toBeCloseTo(k.heightM, 3);
                expect(built.tags[0].at[1]).toBe(k.heightM); // the Tab face chip sits at the real head height
                if (action === 'ual:Walk_Loop') {
                    // skinned, posed, scaled: the body stands about its height, feet near the floor
                    fig.updateMatrixWorld(true);
                    const box = new THREE.Box3();
                    fig.traverse((m) => { const s = m as THREE.SkinnedMesh; if (s.isSkinnedMesh && s.name !== 'outline') { s.computeBoundingBox(); box.union(s.boundingBox!.clone().applyMatrix4(s.matrixWorld)); } });
                    expect(Math.abs(box.min.y), `${k.id} feet`).toBeLessThan(0.08 * k.heightM);
                    expect(box.max.y / k.heightM, `${k.id} height`).toBeGreaterThan(0.9);
                    expect(box.max.y / k.heightM, `${k.id} height`).toBeLessThan(1.1);
                }
                disposeFigures(built.group);
            }
        }
    });
    it('a child has a bigger head and shorter legs for its body than the adult', () => {
        const adult = bodyRigHeight(THREE, rig, 'adult-man'), child = bodyRigHeight(THREE, rig, 'child');
        expect(adult).toBeCloseTo(rig.heightM, 6);
        expect(child).toBeLessThan(adult); // shorter legs on the same rig, before the height scale
    });
});

describe('5 · the room reads the Bible; credits', () => {
    it('roomFigures takes each person\'s body from personBody; the room redraws on a body change', () => {
        const src = readFileSync('src/components/coverage/blocking-3d-actions.ts', 'utf8');
        expect(src).toMatch(/personBody\(project\(\)\.bibleEntities\.find\(\(e\) => e\.id === id\)\)/);
        expect(readFileSync('src/components/bible/SetViewer.tsx', 'utf8')).toMatch(/bodiesKey\(/);
    });
    it('the Quaternius credit names the bodies', () => {
        expect(CREDITS.some((c) => c.by === 'Quaternius' && /movements for previs/i.test(c.usedFor) && /bod(y|ies)/i.test(c.usedFor))).toBe(true);
    });
});
