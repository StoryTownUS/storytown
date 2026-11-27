/* Coverage STEP 7 — the shot's blocking reaches the picture model (COVERAGE-PLAN §1c).
   ONE function (prompt-bridge coveragePromptFor, via coverage-actions shotPictureWords) builds the words:
   size + who is in frame + where (thirds, fore/background) + facing + camera spot/lens + the move with its
   direction (a still = the FIRST frame) + what carried over from the shot before + the room's sides + lights.
   - golden prompts for 3 Klotho shots: static wide, push-in, arc (with direction + carried over)
   - the END frame words are kept ready for Muybridge (never sent with the still)
   - a shot with no blocking sends exactly what it sent before
   - the button (card), the render and the AD read the SAME text */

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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { SceneCoverage, CoverageLine } from '@/lib/coverage/model';
import { coverageForShot } from '@/lib/coverage/prompt-bridge';
import { modelWordsOfSetup, shotPictureWords } from '@/components/coverage/coverage-actions';
import ShotBlockingWords from '@/components/coverage/ShotBlockingWords';
import { describeShotPlacement } from '@/lib/assistant-director/ad-coverage-tools';
import { HALL } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The orchestra waits.' },
    { id: 'a2', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const cl = (id: string, setupId: string, from: string, to: string, shotId: string): CoverageLine =>
    ({ id, sceneId: 'scene-1', setupId, start: at(from), end: at(to), status: 'approved', shotId }) as CoverageLine;

/** The Klotho hall (coverage proof): 1A a static Wide from the back of the house, 1B a push-in on the
 *  conductor, 1C an arc round him that continues from 1B. The conductor faces the orchestra (back to 1A). */
function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL },
        setups: [
            { id: 's1a', label: '', x: 20, y: 31, aim: { x: 20, y: 6 }, subjectIds: ['conductor'], lineIds: [], order: 1 },
            { id: 's1b', label: '', x: 20, y: 24, aim: { x: 20, y: 13.5 }, subjectIds: ['conductor'], lineIds: [], order: 2 },
            { id: 's1c', label: '', x: 20, y: 18, aim: { x: 20, y: 13.5 }, subjectIds: ['conductor'], lineIds: [], order: 3 },
        ],
        lines: [cl('l1', 's1a', 'a1', 'a1', 'shot-a'), cl('l2', 's1b', 'a2', 'a2', 'shot-b'), cl('l3', 's1c', 'd1', 'd1', 'shot-c')],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
        cameraMoves: {
            // 1B: push in from 10.5 m to 4.5 m on the conductor
            l2: { start: { x: 20, y: 24, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'straight', term: 'push-in' },
            // 1C: continues from 1B's end and arcs a quarter round him to his right side (stage right)
            l3: { chainFrom: 'l2', end: { x: 24.5, y: 13.5, aim: { x: 20, y: 13.5 } }, path: 'circle', term: 'arc' },
        },
    };
}

function fixture(): Project {
    const p = createProject('Klotho');
    p.id = 'proj-klotho';
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'horns'];
    p.scenes = [s1];
    p.bibleEntities = [
        { id: 'conductor', name: 'Conductor', type: 'character' },
        { id: 'horns', name: 'Horn section', type: 'character' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', focalLength: '24mm', movement: 'static', sourceLineIds: ['a1'] }),
        createShotRow('scene-1', 1, 'Push in on the conductor', { id: 'shot-b', shotFraming: 'MS', focalLength: '50mm', movement: 'push-in', sourceLineIds: ['a2'] }),
        createShotRow('scene-1', 2, 'Arc round the conductor', { id: 'shot-c', shotFraming: 'MCU', focalLength: '50mm', movement: 'dolly', sourceLineIds: ['d1'] }),
        // a shot with NO coverage at all
        createShotRow('scene-1', 3, 'The baton', { id: 'shot-x', shotFraming: 'INS', sourceLineIds: ['d1'] }),
    ];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

function load(p: Project = fixture()) {
    useProjectStore.setState({ project: p });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
}
beforeEach(() => load());

const sent = (shotId: string) => shotPictureWords(shotId)!.promptText;
const COORDS = /\d+(\.\d+)?\s*,\s*\d|\(\s*\d|\bx\s*=|\by\s*=|metres? from/i;

describe('golden prompts — three Klotho shots', () => {
    it('1A static Wide: who is where + facing + camera, no move, nothing carried (first shot), no end frame', () => {
        const r = shotPictureWords('shot-a')!;
        expect(r.promptText).toBe(GOLDEN.a);
        expect(r.endFrameText).toBe('');
        expect(r.promptText).not.toMatch(/first frame|continues from|same spots/i);
    });

    it('1B push-in: the still is the FIRST frame, the move says its way, carried over from 1A', () => {
        const r = shotPictureWords('shot-b')!;
        expect(r.promptText).toBe(GOLDEN.b);
        expect(r.promptText).toContain('This is the first frame, before the camera pushes in toward the conductor.');
        expect(r.promptText).toContain('Same spots as 1A.');
        // the end frame (Muybridge, later) is kept ready — NOT sent with the still
        expect(r.endFrameText).toBe(GOLDEN.bEnd);
        expect(r.endFrameText).toContain('This is the last frame, after the camera pushes in toward the conductor.');
        expect(r.promptText).not.toContain('last frame');
    });

    it('1C arc: the camera starts where 1B ended (continues from 1B) and arcs a named way round him', () => {
        const r = shotPictureWords('shot-c')!;
        expect(r.promptText).toBe(GOLDEN.c);
        expect(r.promptText).toMatch(/This is the first frame, before the camera arcs (counter-)?clockwise around the conductor\./);
        expect(r.promptText).toContain('Continues from 1B.');
        expect(r.promptText).toContain('Same spots as 1B.');
        expect(r.endFrameText).toBe(GOLDEN.cEnd);
    });

    it('the still is staged from the START of the move (1C starts at 1B\'s end, not at its own setup spot)', () => {
        // 1B ends 4.5 m from him, straight behind: the 1C still says so (its saved setup spot is not used)
        expect(sent('shot-c')).toContain('4.5 m away');
        // the end frame is from his side
        expect(shotPictureWords('shot-c')!.endFrameText).toMatch(/from his (left|right) side/);
    });

    it('words from the model dictionary only: frame thirds, facing, no compass, no coordinates', () => {
        for (const id of ['shot-a', 'shot-b', 'shot-c']) {
            const r = shotPictureWords(id)!;
            for (const t of [r.promptText, r.endFrameText]) {
                // (the room's sides keep their own names — "the North side" — those are the room words already sent)
                expect(t).not.toMatch(COORDS);
                expect(t).not.toMatch(/\bbeat\b|undefined|NaN|\[object/i);
            }
        }
    });

    it('a walk during the shot: the still says where they start, the end frame where they end up', () => {
        const p = fixture();
        p.coverage!['scene-1'].actorMoves = { l2: { conductor: { x: 23, y: 13.5, facingDeg: -90 } } };
        load(p);
        const r = shotPictureWords('shot-b')!;
        expect(r.promptText).toMatch(/The conductor then (walks|moves)/);
        expect(r.endFrameText).toMatch(/The conductor has (walked|moved)/);
        // and the next shot carries it: 1C starts where 1B left him (still the "same spots as 1B")
        expect(sent('shot-c')).toContain('Same spots as 1B.');
    });

    it('a hand start that disagrees with the shot before is said, never silent', () => {
        const p = fixture();
        p.coverage!['scene-1'].actorStarts = { l3: { conductor: { x: 21, y: 13.5, facingDeg: 180 } } };
        load(p);
        expect(sent('shot-c')).toContain('Same spots as 1B, except Conductor, who has moved.');
    });

    it('same input → same words', () => {
        expect(shotPictureWords('shot-c')).toEqual(shotPictureWords('shot-c'));
    });
});

describe('a shot with no blocking sends exactly what it sent before', () => {
    it('no coverage line → null (the render appends nothing)', () => {
        expect(shotPictureWords('shot-x')).toBeNull();
        expect(coverageForShot(useProjectStore.getState().project!, 'shot-x', LINES.map((l) => l.id))).toBeNull();
    });
    it('a camera with no spot and no one placed → nothing reaches the model (as before)', () => {
        const p = fixture();
        const c = p.coverage!['scene-1'];
        c.setups = c.setups.map((s) => ({ ...s, x: 0, y: 0, aim: { x: 0, y: -1 } }));
        c.cameraMoves = {};
        c.actorPositions = {};
        load(p);
        expect(sent('shot-a')).toBe('');
    });
    it('no script line ids → the staging alone, from the saved spots (no move, nothing carried)', () => {
        const p = useProjectStore.getState().project!;
        const r = coverageForShot(p, 'shot-a')!;
        expect(r.promptText.startsWith('Staging: ')).toBe(true);
        expect(r.promptText).not.toMatch(/first frame|same spots|continues/i);
        expect(r.endFrameText).toBe('');
    });
});

describe('two doors, one text: card = render = AD', () => {
    it('the card shows exactly the words that are sent', () => {
        const html = renderToStaticMarkup(<ShotBlockingWords shotId="shot-b" />);
        const text = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
        expect(text).toContain(sent('shot-b'));
        expect(text).toMatch(/Blocking/);
    });
    it('the card shows nothing for a shot with no blocking (the Storyboard looks as before)', () => {
        expect(renderToStaticMarkup(<ShotBlockingWords shotId="shot-x" />)).toBe('');
    });
    it('the AD reads the same words (modelGets) and the end frame', async () => {
        expect(modelWordsOfSetup('scene-1', 's1c')).toEqual([
            { shotId: 'shot-c', shot: '1C', modelGets: sent('shot-c'), notSent: '', endFrame: shotPictureWords('shot-c')!.endFrameText },
        ]);
        const r = await describeShotPlacement.run({ scene: 'scene-1', setup: '1B' });
        expect(r.ok).toBe(true);
        expect((r.data as { modelGets: string }).modelGets).toBe(sent('shot-b'));
        expect((r.data as { endFrame: string }).endFrame).toBe(shotPictureWords('shot-b')!.endFrameText);
    });
    it('the render (button AND AD make-picture) appends shotPictureWords — one function', () => {
        const gen = readFileSync(join(__dirname, '..', 'hooks/use-vpb-generation.ts'), 'utf8');
        expect(gen).toMatch(/shotPictureWords\(shotId\)/);
        expect(gen).not.toMatch(/coverageForShot\(/);
        // the AD's makeShotPicture fires the same generator as the card's button
        const vpb = readFileSync(join(__dirname, '..', 'components/VisualPromptBuilder.tsx'), 'utf8');
        expect(vpb).toMatch(/storytown:make-shot-picture[\s\S]{0,40}|vpb\.generateShotImage\(idx\)/);
        const card = readFileSync(join(__dirname, '..', 'components/vpb/VpbShotCard.tsx'), 'utf8');
        expect(card).toMatch(/<ShotBlockingWords shotId=/);
    });
});

/* Goldens — read each one as a filmmaker before changing it (STEP 7). The hall: 1A Wide from the back of the
   house; 1B pushes in on the conductor; 1C carries on from 1B's end and arcs round to his right side.
   (The staging's size word is the Simple size — "Medium" for a Medium close-up; the compiled prompt above it
   names the exact size.) */
const GOLDEN = {
    a: 'Staging: Wide shot of Conductor from behind, 18 m away, 24 mm. Conductor is in the centre of the frame, with his back to the camera. ' +
        'Further back, Horn section is in the left third of the frame, facing the camera. Behind the subject we see the North side.',
    b: 'Staging: Medium shot of Conductor from behind, 11 m away, 50 mm. Conductor is in the centre of the frame, with his back to the camera. ' +
        'Further back, Horn section is in the left third of the frame, facing the camera. Behind the subject we see the North side. ' +
        'This is the first frame, before the camera pushes in toward the conductor. Same spots as 1A.',
    bEnd: 'Staging: Medium shot of Conductor from behind, 4.5 m away, 50 mm. Conductor is in the centre of the frame, with his back to the camera. ' +
        'Behind the subject we see the North side. This is the last frame, after the camera pushes in toward the conductor.',
    c: 'Staging: Medium shot of Conductor from behind, 4.5 m away, 50 mm. Conductor is in the centre of the frame, with his back to the camera. ' +
        'Behind the subject we see the North side. This is the first frame, before the camera arcs counter-clockwise around the conductor. ' +
        'Continues from 1B. Same spots as 1B.',
    cEnd: 'Staging: Medium shot of Conductor from his right side, 4.5 m away, 50 mm. Conductor is in the centre of the frame, in profile, looking toward frame-right. ' +
        'Behind the subject we see the West side. This is the last frame, after the camera arcs counter-clockwise around the conductor.',
};
