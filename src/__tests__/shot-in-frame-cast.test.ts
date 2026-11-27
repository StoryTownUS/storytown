/* t_f7da2c22 (Maya #44) — each shot shows who is IN FRAME (plain names, from the camera math) and the picture
   gets exactly those faces. Owner 2026-10-30: "it's important to see who's in the frame, plain names".
   The camera only CHOOSES who is visible; names in the script lines are only a fallback with no camera yet.
   Maya plan positions (14×9 m room): Maya (7,4.5) 337 · Sal (7,7.15) 270 · Deke (7.1,5.5) 90 ·
   Walt (4.5,0.65) 90 · June (4.5,1.35) 270. PURE: no stores, no browser. */

import { describe, it, expect } from 'vitest';
import type { BibleEntity, Project, Scene, ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { Actor, CameraSetup, SceneCoverage } from '@/lib/coverage';
import { shotInFrame, FRAME_EDGE } from '@/lib/coverage/prompt-bridge';
import { frameX } from '@/lib/coverage/geometry';
import { shotCast, shotFrameNames, shotBibleContext, shotReferenceKeys } from '@/lib/shot-bible-context';

const ent = (id: string, name: string): BibleEntity =>
    ({ id, name, type: 'character', imageUrl: `data:image/png;base64,${id}` } as unknown as BibleEntity);
// Bible order: Maya, Sal, Walt, June, Deke
const ENTITIES = [ent('maya', 'Maya'), ent('sal', 'Sal'), ent('walt', 'Walt'), ent('june', 'June'), ent('deke', 'Deke')];

const HEADING = "INT. ROSIE'S DINER - DAY";
const LINES = [
    { id: 'h1', type: 'scene-heading', text: HEADING },
    { id: 'a1', type: 'action', text: 'Maya watches the door.' },
    { id: 'c1', type: 'character', text: 'SAL' },
    { id: 'd1', type: 'dialogue', text: 'Coffee, Maya?' },
] as unknown as ScreenplayLine[];

const SCENES = [{ id: 'sc1', heading: HEADING, characterIds: ['maya', 'sal'] }] as unknown as Scene[];

const actor = (id: string, name: string, x: number, y: number, facingDeg: number): Actor => ({ id, name, x, y, facingDeg });
const MAYA_PLAN: Record<string, Actor> = {
    maya: actor('maya', 'Maya', 7, 4.5, 337),
    sal: actor('sal', 'Sal', 7, 7.15, 270),
    deke: actor('deke', 'Deke', 7.1, 5.5, 90),
    walt: actor('walt', 'Walt', 4.5, 0.65, 90),
    june: actor('june', 'June', 4.5, 1.35, 270),
};

const setup = (id: string, x: number, y: number, aim: { x: number; y: number }): CameraSetup =>
    ({ id, label: '', x, y, aim, subjectIds: [], lineIds: [], order: 1 });

function coverageWith(cam: CameraSetup, actors: Record<string, Actor> = MAYA_PLAN): SceneCoverage {
    return {
        sceneId: 'sc1',
        floorPlan: { id: 'fp', walls: [], actors: [] },
        setups: [cam],
        lines: [{
            id: 'cl-1c', sceneId: 'sc1', setupId: cam.id, status: 'approved', shotId: 'shot-1c',
            start: { lineId: 'a1', sentenceIndex: 0 }, end: { lineId: 'd1', sentenceIndex: 0 },
        }],
        actorPositions: actors,
    };
}

const row = (extra: Partial<ShotRow> = {}): ShotRow =>
    ({ id: 'shot-1c', sceneId: 'sc1', order: 3, action: '', sourceLineIds: ['a1', 'c1', 'd1'], focalLength: '85mm', ...extra } as unknown as ShotRow);

const projectOf = (cov: SceneCoverage | null, shot: ShotRow) =>
    ({ coverage: cov ? { sc1: cov } : undefined, scenes: SCENES, shotRows: [shot] } as Pick<Project, 'coverage' | 'scenes' | 'shotRows'>);

/** 85mm behind Sal, past his right, looking at Maya: Sal is beside the lens (outside the cone), Maya is in it. */
const OVER_SAL = setup('set-1c', 7.5, 8.0, { x: 7, y: 4.5 });

describe('in frame = the camera, not the names in the lines', () => {
    it('a camera looking at Maya over Sal\'s shoulder: Maya in frame, Sal NOT; faces sent exclude Sal', () => {
        const shot = row();
        const p = projectOf(coverageWith(OVER_SAL), shot);
        const seen = shotInFrame(p, shot.id, LINES);
        expect(seen).not.toBeNull();
        expect(seen!.ids).toContain('maya');
        expect(seen!.ids).not.toContain('sal');

        const cast = shotCast(shot, LINES, ENTITIES, p);
        expect(cast.byCamera).toBe(true);
        expect(cast.inFrame).toContain('maya');
        expect(cast.inFrame).not.toContain('sal');
        expect(cast.all).not.toContain('sal'); // the script names Sal, but the camera decides
        expect(cast.offFrame).toContain('sal');

        // the faces the picture sends = the in-frame cast only
        const ctx = shotBibleContext(shot, {}, ENTITIES, cast.all, 'p1');
        const faceIds = new Set(shotReferenceKeys(ctx).map((k) => k.entityId));
        expect(faceIds.has('maya')).toBe(true);
        expect(faceIds.has('sal')).toBe(false);

        // plain names, Bible order; off frame = the scene's cast (Bible tags + everyone placed) minus in frame
        const words = shotFrameNames(cast, ENTITIES);
        expect(words.inFrame.startsWith('In frame: Maya')).toBe(true);
        expect(words.offFrame).toMatch(/^Off frame: .*Sal/);
        expect(words.offFrame).toContain('Walt'); // placed in Blocking but not tagged on the scene: still in the scene
    });

    it('a camera with no setup yet falls back to the names in its lines, flagged as from the script', () => {
        const shot = row();
        const cast = shotCast(shot, LINES, ENTITIES, projectOf(null, shot));
        expect(cast.byCamera).toBe(false);
        expect(cast.fromScript).toEqual(expect.arrayContaining(['maya', 'sal']));
        expect(cast.inFrame).toEqual(['maya', 'sal']);
        expect(shotFrameNames(cast, ENTITIES).inFrame).toBe('In frame (from the script): Maya, Sal');
        // a margin line whose camera is not placed yet = no camera either
        const unplaced = setup('set-1c', 0, 0, { x: 0, y: -1 }); // a seeded setup with no spot (hasSpot false)
        expect(shotInFrame(projectOf(coverageWith(unplaced), shot), shot.id, LINES)).toBeNull();
        expect(shotCast(shot, LINES, ENTITIES, projectOf(coverageWith(unplaced), shot)).byCamera).toBe(false);
    });

    it('an excluded id stays out even when it is in frame', () => {
        const shot = row({ castExcludeIds: ['maya'] });
        const p = projectOf(coverageWith(OVER_SAL), shot);
        expect(shotInFrame(p, shot.id, LINES)!.ids).toContain('maya');
        const cast = shotCast(shot, LINES, ENTITIES, p);
        expect(cast.inFrame).not.toContain('maya');
        expect(cast.all).not.toContain('maya');
        expect(cast.offFrame).toContain('maya');
    });

    it('hand links still count (the user decides)', () => {
        const shot = row({ characterIds: ['sal'] });
        const cast = shotCast(shot, LINES, ENTITIES, projectOf(coverageWith(OVER_SAL), shot));
        expect(cast.all).toContain('sal');
        expect(cast.inFrame).toContain('sal');
    });

    it('a camera that sees nobody says "In frame: nobody" — never silently empty', () => {
        const shot = row();
        const wall = setup('set-1c', 13, 8.5, { x: 13.5, y: 8.9 }); // a corner, looking into it
        const cast = shotCast(shot, LINES, ENTITIES, projectOf(coverageWith(wall), shot));
        expect(cast.byCamera).toBe(true);
        expect(cast.inFrame).toEqual([]);
        expect(shotFrameNames(cast, ENTITIES).inFrame).toBe('In frame: nobody');
    });

    it('someone at the side of the frame is "(edge)"', () => {
        const shot = row({ focalLength: '50mm' });
        // 50mm: half the frame ≈ 19.8°. 4 m ahead, 18° off to the left ≈ 1.3 m → near the frame's left side.
        const cam = setup('set-1c', 7, 8.5, { x: 7, y: 0.5 });
        const side = 4 * Math.tan((18 * Math.PI) / 180);
        const actors = { maya: actor('maya', 'Maya', 7, 4.5, 90), deke: actor('deke', 'Deke', 7 - side, 4.5, 90) };
        const seen = shotInFrame(projectOf(coverageWith(cam, actors), shot), shot.id, LINES)!;
        expect(frameX({ ...cam, lens: '50mm' }, actors.deke)!).toBeLessThan(FRAME_EDGE);
        expect(seen.ids).toEqual(['maya', 'deke']);
        expect(seen.edge).toEqual(['deke']);
        const cast = shotCast(shot, LINES, ENTITIES, projectOf(coverageWith(cam, actors), shot));
        expect(shotFrameNames(cast, ENTITIES).inFrame).toBe('In frame: Maya, Deke (edge)');
    });
});
