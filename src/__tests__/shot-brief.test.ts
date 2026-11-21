import { describe, it, expect } from 'vitest';
import type { BibleEntity, ShotRow, Scene } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { buildShotBrief, extractPictureBlock, stillImageHoles } from '@/lib/shot-brief';

const L = (id: string, type: string, text: string) => ({ id, type, text }) as unknown as ScreenplayLine;
const lines = [
    L('h1', 'scene-heading', 'INT. CRT IMAGE - DAY'),
    L('a1', 'action', 'The familiar NOUS image: blue and white, flat, graphic, almost completely still.'),
    L('a2', 'action', 'Her hair shifts slightly.'),
    L('h2', 'scene-heading', 'INT. LIBRARY - DAY'),
    L('a3', 'action', 'Dust.'),
];
const scenes = [{ id: 'S1', heading: 'INT. CRT IMAGE - DAY', order: 0 }, { id: 'S2', heading: 'INT. LIBRARY - DAY', order: 1 }] as unknown as Scene[];
const rows = [
    { id: 'r0', sceneId: 'S1', order: 0, action: 'Establish INT. CRT IMAGE - DAY', characterIds: [] },
    { id: 'r1', sceneId: 'S1', order: 1, action: 'The familiar @NOUS image: blue and white, flat, graphic, almost completely still. · The camera is already moving slowly backward.', characterIds: [], shotFraming: 'WS', focalLength: '24mm', sourceLineIds: ['a1'] },
    { id: 'r2', sceneId: 'S1', order: 2, action: 'Her hair shifts slightly.', characterIds: [] },
] as unknown as ShotRow[];
const bible = [{ id: 'nous', name: 'Nous', type: 'character', profile: { text: 'A girl from an illustration.' } }] as unknown as BibleEntity[];

describe('shot brief for "Ask the AD"', () => {
    const b = buildShotBrief({ shotId: 'r1', shotRows: rows, scenes, lines, bible, directingStyle: 'french-new-wave' })!;
    it('labels the shot like the storyboard and frames the job', () => {
        expect(b.label).toBe('1B');
        expect(b.text).toMatch(/STORYBOARD SHOT 1B — Sc.1 INT. CRT IMAGE - DAY/);
        expect(b.text).toMatch(/ONE STILL IMAGE/);
        expect(b.text).toMatch(/screenplay itself is never changed/);
    });
    it('gives the AD the holes, the neighbours, the Bible and the scene', () => {
        expect(b.text).toMatch(/can't show.*familiar/);
        expect(b.text).toMatch(/moving/);
        expect(b.text).toMatch(/Shot before \(1A\): Establish/);
        expect(b.text).toMatch(/Shot after \(1C\): Her hair/);
        expect(b.text).toMatch(/Character Nous: A girl from an illustration/);
        expect(b.text).toMatch(/THE SCENE AS WRITTEN:\nINT. CRT IMAGE - DAY/);
        expect(b.text).not.toMatch(/Dust/); // only this scene
        expect(b.text).toMatch(/Wide · .*24mm · directing style french-new-wave/);
    });
    it('pulls the picture block out of a reply', () => {
        expect(extractPictureBlock('Here:\n```picture\nNous, flat blue-and-white, holds a tiny Earth.\n```\nOK?')).toBe('Nous, flat blue-and-white, holds a tiny Earth.');
        expect(extractPictureBlock('no block')).toBeNull();
        expect(stillImageHoles('She walks.')).toEqual([]);
    });
});
