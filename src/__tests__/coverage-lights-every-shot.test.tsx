/**
 * Lights reach EVERY shot's picture — also a shot with no script lines (found live 2026-10-29, Klotho First sc.1:
 * 1A "no lines" got no light words though the room had a pendant, firelight and a neon sign).
 * Lights belong to the room, not to the script: an off-script shot still says the scene's lit lights, seen from its
 * setup's saved camera (the same camera the staging words use), with the same lightWords options. Walks and camera
 * moves stay script-only (never guess the order). On-script briefs are unchanged (golden). No camera = no lights.
 */
import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import type { FloorPlan, RoomLight, RoomOpening } from '@/lib/coverage/types';
import type { CoverageLine, SceneCoverage } from '@/lib/coverage/model';
import { createShotRow, type Project } from '@/lib/schema';
import { lightPreset, lightWords, roomLightWords, type CameraPose } from '@/lib/coverage';
import { coverageForShot, blockingWordsFor } from '@/lib/coverage/prompt-bridge';
import { modelGetsFor } from '@/components/coverage/dance-actions';

const WIN: RoomOpening = { id: 'win-east', kind: 'window', name: 'tall window', side: 'East', at: 4, w: 2 } as RoomOpening;
const ROOM: FloorPlan = {
    id: 'room',
    walls: [
        { id: 'n', name: 'north', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
        { id: 'e', name: 'east', a: { x: 10, y: 0 }, b: { x: 10, y: 8 } },
        { id: 's', name: 'south', a: { x: 10, y: 8 }, b: { x: 0, y: 8 } },
        { id: 'w', name: 'west', a: { x: 0, y: 8 }, b: { x: 0, y: 0 } },
    ],
    actors: [], openings: [WIN],
} as FloorPlan;
const lightOf = (preset: string, x: number, y: number, extra: Partial<RoomLight> = {}): RoomLight => {
    const p = lightPreset(preset);
    return { id: `light-${preset}`, name: p.name, preset, kind: p.kind, warmth: p.warmth, quality: p.quality, x, y, aimDeg: 90, ...(p.above ? { above: true } : {}), ...extra };
};
const AROUND = lightOf('table-lamp', 7, 2);
const DOWN = lightOf('pendant', 5, 4);
const BEAM = lightOf('desk-lamp', 8, 6, { aimDeg: 180 });
const OFF = lightOf('firelight', 9, 7, { off: true });
const SCRIPT = ['h1', 'a1', 'a2'];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...ROOM, lights: [AROUND, DOWN, BEAM, OFF] },
        setups: [
            // 1A: West of the room, looking East at Elena (50 mm)
            { id: 's1', label: '', x: 1, y: 4, aim: { x: 9, y: 4 }, lens: '50mm', subjectIds: ['elena'], lineIds: [], order: 1 },
            // 1B: from the South wall, looking North
            { id: 's2', label: '', x: 5, y: 7.5, aim: { x: 5, y: 1 }, lens: '35mm', subjectIds: ['elena'], lineIds: [], order: 2 },
            // 1C: never placed (no camera)
            { id: 's3', label: '', x: 0, y: 0, aim: { x: 0, y: -1 }, subjectIds: [], lineIds: [], order: 3 },
        ],
        lines: [
            // 1A "no lines": its line has no real script line ids
            { id: 'l1', sceneId: 'scene-1', setupId: 's1', start: at(''), end: at(''), status: 'suggested', shotId: 'shot-a' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's2', start: at('a1'), end: at('a2'), status: 'approved', shotId: 'shot-b' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's3', start: at(''), end: at(''), status: 'suggested', shotId: 'shot-c' },
        ] as CoverageLine[],
        actorPositions: { elena: { id: 'elena', name: 'Elena', x: 6, y: 4, facingDeg: 180 } },
    } as unknown as SceneCoverage;
}
const project = (): Pick<Project, 'coverage' | 'bibleEntities' | 'shotRows'> => ({
    coverage: { 'scene-1': coverage() },
    bibleEntities: [{ id: 'elena', name: 'Elena', type: 'character' }] as never,
    shotRows: [
        createShotRow('scene-1', 0, 'Wide', { id: 'shot-a', shotFraming: 'WS', focalLength: '50mm' }),
        createShotRow('scene-1', 1, 'Medium', { id: 'shot-b', shotFraming: 'MS', focalLength: '35mm', sourceLineIds: ['a1'] }),
        createShotRow('scene-1', 2, 'Close', { id: 'shot-c', shotFraming: 'CU' }),
    ],
});
const pose = (x: number, y: number, ax: number, ay: number): CameraPose => ({ x, y, aim: { x: ax, y: ay } });
const PEOPLE = [{ name: 'Elena', x: 6, y: 4 }];
const count = (hay: string, needle: string) => hay.toLowerCase().split(needle.toLowerCase()).length - 1;

describe('an off-script shot still says the room\'s lights', () => {
    it('3 lights (around / down / beam) → each light sentence once; the off light says nothing', () => {
        const r = coverageForShot(project(), 'shot-a', SCRIPT)!;
        writeFileSync(`${process.env.TMPDIR ?? '/tmp'}/lights-1a-brief.txt`, r.promptText);
        const from = pose(1, 4, 9, 4);
        for (const l of [AROUND, DOWN, BEAM]) {
            const w = lightWords(l, from, { plan: coverage().floorPlan as FloorPlan, mm: 50, subject: null, people: PEOPLE });
            expect(w.length, l.id).toBeGreaterThan(5);
            expect(count(r.promptText, w), l.id).toBe(1);
        }
        expect(r.promptText).not.toMatch(/firelight|fire/i);
        // never a walk or a camera move off the script
        expect(r.promptText).not.toMatch(/walks|the camera (pushes|circles|moves)|first frame/i);
        expect(r.endFrameText).toBe('');
    });

    it('ONE function: blockingWordsFor (off-script) = roomLightWords; "Model gets:" (modelGetsFor) carries the same sentence', () => {
        const c = coverage();
        const line = c.lines.find((l) => l.id === 'l1')!;
        const room = roomLightWords(c, 'l1');
        expect(room).toMatch(/^A warm hard desk lamp beam/);   // by light id, as on-script
        expect(blockingWordsFor(c, line, SCRIPT)).toBe(room);
        expect(blockingWordsFor(c, line, null)).toBe(room);
        expect(modelGetsFor(project(), c, 'l1', SCRIPT)).toContain(room);
    });

    it('a shot with no camera at all: no light words (the honest empty)', () => {
        const c = coverage();
        expect(roomLightWords(c, 'l3')).toBe('');
        expect(blockingWordsFor(c, c.lines.find((l) => l.id === 'l3')!, SCRIPT)).toBe('');
        const r = coverageForShot(project(), 'shot-c', SCRIPT);
        expect(r?.promptText ?? '').not.toMatch(/lamp|pendant/i);
    });

    it('every light off → no light words', () => {
        const c = coverage();
        c.floorPlan.lights = c.floorPlan.lights!.map((l) => ({ ...l, off: true }));
        expect(roomLightWords(c, 'l1')).toBe('');
    });
});

describe('an on-script shot is unchanged', () => {
    it('golden brief; each light said once (no second light sentence)', () => {
        const r = coverageForShot(project(), 'shot-b', SCRIPT)!;
        writeFileSync(`${process.env.TMPDIR ?? '/tmp'}/lights-1b-brief.txt`, r.promptText);
        expect(r.promptText).toBe(GOLDEN_1B);
        const from = pose(5, 7.5, 5, 1);
        for (const l of [AROUND, DOWN, BEAM]) {
            const w = lightWords(l, from, { plan: coverage().floorPlan as FloorPlan, mm: 35, subject: null, people: PEOPLE });
            expect(count(r.promptText, w), l.id).toBe(1);
        }
    });
});

/** Captured BEFORE this change (the on-script brief must not move). */
const GOLDEN_1B = 'Staging: Medium shot of Elena from their left side, 3.6 m away, 35 mm. Elena is in the right third of the frame, '
    + 'in profile, looking toward frame-left. Behind the subject we see the North side. A warm hard desk lamp beam shines from '
    + 'frame-right; a warm soft overhead pendant lamp hangs above Elena in the centre of the frame, a pool of light falls on '
    + 'Elena; a warm soft table lamp glows in the right third of the frame, lighting everything around it.';
