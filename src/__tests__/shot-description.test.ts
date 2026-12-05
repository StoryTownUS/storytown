import { describe, it, expect } from 'vitest';
import { buildShotFacts, factsHash, factsSheet, actionsOf } from '@/lib/shot-description/facts';
import { checkShotDescription } from '@/lib/shot-description/check';
import type { PlacementParts, PlacedPerson } from '@/lib/coverage/placement-words';

const person = (id: string, name: string, third: PlacedPerson['third'], facing: PlacedPerson['facing'], looks: PlacedPerson['looks'] = null): PlacedPerson =>
    ({ id, name, layer: 'middle', subject: true, frameX: 0.5, third, facing, looks, distanceM: 5.8, text: '' });

const parts: PlacementParts = {
    setupId: 's1', label: '1F', size: 'Wide shot', lensMm: 24, distanceM: 5.8, camera: 'Wide shot, 24 mm.',
    foreground: [],
    middle: [
        person('sal', 'Sal', 'right', 'profile', 'left'),
        person('walt', 'Walt', 'left', 'toward'),
        person('maya', 'Maya', 'centre', 'away'),
    ],
    background: { people: [], sideIds: [], text: 'Behind the subject we see the North side, windows to the street.', groups: [] },
    outOfFrame: [], missing: [], unplaced: [], missingText: [],
};
const script = ['Sal works the grill. Maya stands in the doorway.', 'Walt and June share a plate of pancakes.'];

const facts = buildShotFacts({
    shotName: '1F', parts, stagingText: 'Staging: Wide. Warm hard sunlight comes through the street windows.',
    sceneActionLines: script, moment: 'You waiting on someone, hon?', allCharacterNames: ['Sal', 'Walt', 'Maya', 'June', 'Deke'],
});

describe('shot description facts (Maya #43: the screenplay actions reach the picture)', () => {
    it('carries each person their own screenplay sentences, word for word', () => {
        expect(facts.people.find((p) => p.name === 'Sal')!.actions).toEqual(['Sal works the grill.']);
        expect(facts.people.find((p) => p.name === 'Walt')!.actions).toEqual(['Walt and June share a plate of pancakes.']);
        expect(actionsOf('Deke', script)).toEqual([]);
    });
    it('orders people left → right, never by array position', () => {
        expect(facts.people.map((p) => p.name)).toEqual(['Walt', 'Maya', 'Sal']);
    });
    it('knows who is NOT in frame, and the light', () => {
        expect(facts.notInFrame).toEqual(['June', 'Deke']);
        expect(facts.light).toMatch(/sunlight/);
    });
    it('the sheet never uses measurement words for facing', () => {
        expect(factsSheet(facts)).toMatch(/back to the camera/);
        expect(factsSheet(facts)).toMatch(/Screenplay action: Sal works the grill\./);
    });
    it('the hash changes when a fact changes (description goes out of date)', () => {
        const moved = buildShotFacts({ shotName: '1F', parts: { ...parts, lensMm: 35 }, stagingText: '', sceneActionLines: script, moment: '', allCharacterNames: [] });
        expect(factsHash(moved)).not.toBe(factsHash(facts));
        expect(factsHash(facts)).toBe(factsHash(buildShotFacts({
            shotName: '1F', parts, stagingText: 'Staging: Wide. Warm hard sunlight comes through the street windows.',
            sceneActionLines: script, moment: 'You waiting on someone, hon?', allCharacterNames: ['Sal', 'Walt', 'Maya', 'June', 'Deke'],
        })));
    });
});

describe('shot description checker (code, not the AI)', () => {
    const good = 'A wide 24mm shot of the diner in hard morning sun. On the left, in the window booth, Walt faces us over a plate of pancakes, fork raised. '
        + 'In the middle of the checkered floor Maya stands with her back to us, watching the counter. '
        + 'On the right, Sal works the grill in profile, glancing left toward her.';
    it('passes a natural paragraph that keeps every fact', () => {
        expect(checkShotDescription(good, facts)).toEqual({ ok: true, missing: [] });
    });
    it('names a lost action', () => {
        const r = checkShotDescription(good.replace('works the grill', 'stands'), facts);
        expect(r.ok).toBe(false);
        expect(r.missing.join(' ')).toMatch(/Sal's action/);
    });
    it('names a lost facing and a lost lens', () => {
        const r = checkShotDescription(good.replace('with her back to us', 'quietly').replace('24mm ', ''), facts);
        expect(r.missing.join(' ')).toMatch(/which way Maya faces/);
        expect(r.missing.join(' ')).toMatch(/24mm lens/);
    });
    it('a person moved to the wrong side is caught', () => {
        const r = checkShotDescription(good.replace('On the right, Sal', 'Behind the counter, Sal'), facts);
        expect(r.missing.join(' ')).toMatch(/Sal's place in the frame \(right\)/);
    });
    it('someone not in frame brought in is caught', () => {
        const r = checkShotDescription(`${good} Deke sips coffee at the counter.`, facts);
        expect(r.missing.join(' ')).toMatch(/Deke is not in this frame/);
    });
});

// Owner 2026-10-31: keep the sense of distance, never exact numbers ("6.26 metres"); the lens stays.
describe('distance in words, never exact measurements', () => {
    const good = 'A wide 24mm shot of the diner in hard morning sun. On the left, in the window booth, Walt faces us over a plate of pancakes, fork raised. '
        + 'In the middle of the checkered floor Maya stands with her back to us, watching the counter. '
        + 'On the right, Sal works the grill in profile, glancing left toward her.';
    it('the facts sheet gives the writer words, not metres', async () => {
        const { distanceWords } = await import('@/lib/shot-description/facts');
        const sheet = factsSheet(facts);
        expect(sheet).not.toMatch(/\d\s?m\b/);
        expect(sheet).toContain(distanceWords(5.8));
        expect(distanceWords(0.8)).toMatch(/close/);
        expect(distanceWords(9)).toMatch(/far back/);
    });
    it.each(['about 6.26 metres away', 'from 2.4 m back', 'eight feet', 'some 3 meters off'])('rejects "%s"', (bit) => {
        const r = checkShotDescription(good.replace('24mm ', `24mm ${bit} `), facts);
        if (/\d/.test(bit)) expect(r.ok).toBe(false);
        if (/\d/.test(bit)) expect(r.missing.join(' ')).toMatch(/no exact measurements/);
    });
    it('the lens in mm is fine, and so is "middle ground"', () => {
        const r = checkShotDescription(good.replace('24mm ', '24 mm middle ground '), facts);
        expect(r.missing.join(' ')).not.toMatch(/measurements/);
    });
});

// Prompt Composer 4b: never drop a cast member; the check flags anyone missing
describe('castNotPlaced — cast members with no blocking spot', () => {
    const good = 'A wide 24mm shot of the diner in hard morning sun. On the left, in the window booth, Walt faces us over a plate of pancakes, fork raised. '
        + 'In the middle of the checkered floor Maya stands with her back to us, watching the counter. '
        + 'On the right, Sal works the grill in profile, glancing left toward her.';
    const partsWithCast: PlacementParts = {
        setupId: 's1', label: '1F', size: 'Wide shot', lensMm: 24, distanceM: 5.8, camera: 'Wide shot, 24 mm.',
        foreground: [],
        middle: [
            person('walt', 'Walt', 'left', 'toward'),
            person('maya', 'Maya', 'centre', 'away'),
        ],
        background: { people: [], sideIds: [], text: 'Behind the subject we see the North side, windows to the street.', groups: [] },
        outOfFrame: [], missing: [], unplaced: [], missingText: [],
    };
    // Sal is in the shot cast but NOT placed in blocking
    const factsWithCastNotPlaced = buildShotFacts({
        shotName: '1F', parts: partsWithCast, stagingText: 'Staging: Wide. Warm hard sunlight comes through the street windows.',
        sceneActionLines: script, moment: 'You waiting on someone, hon?',
        allCharacterNames: ['Sal', 'Walt', 'Maya', 'June', 'Deke'],
        shotCastNames: [{ id: 'sal', name: 'Sal' }, { id: 'walt', name: 'Walt' }, { id: 'maya', name: 'Maya' }],
    });
    it('castNotPlaced lists Sal when he is in the cast but not in blocking', () => {
        expect(factsWithCastNotPlaced.castNotPlaced).toEqual(['Sal']);
    });
    it('shot plan Step 9: no place is no refusal; he is named (his face is sent) with no side, and never "not in this frame"', () => {
        expect(checkShotDescription(good, factsWithCastNotPlaced)).toEqual({ ok: true, missing: [] });
        expect(checkShotDescription(good.replace(/On the right, Sal works.*$/, ''), factsWithCastNotPlaced).missing).toEqual(['Sal is not named']);
        expect(factsSheet(factsWithCastNotPlaced)).toContain('- Sal: no blocking yet: place them where the action puts them.');
        expect(factsSheet(factsWithCastNotPlaced)).toMatch(/NOT in this frame \(never mention\): June, Deke\./);
    });
    it('passes when all cast members are placed', () => {
        const r = checkShotDescription(good, facts);
        expect(r.ok).toBe(true);
        expect(r.missing).toEqual([]);
    });
    it('identity: two cast with same name but different ids — only the unplaced id is reported', () => {
        const partsTwoSal: PlacementParts = {
            setupId: 's1', label: '1F', size: 'Wide shot', lensMm: 24, distanceM: 5.8, camera: 'Wide shot, 24 mm.',
            foreground: [],
            middle: [
                person('sal-1', 'Sal', 'right', 'profile', 'left'), // Sal #1 is placed
                person('walt', 'Walt', 'left', 'toward'),
                person('maya', 'Maya', 'centre', 'away'),
            ],
            background: { people: [], sideIds: [], text: 'Behind the subject we see the North side, windows to the street.', groups: [] },
            outOfFrame: [], missing: [], unplaced: [], missingText: [],
        };
        const factsTwoSal = buildShotFacts({
            shotName: '1F', parts: partsTwoSal, stagingText: '', sceneActionLines: script, moment: '',
            allCharacterNames: ['Sal', 'Walt', 'Maya'],
            shotCastNames: [
                { id: 'sal-1', name: 'Sal' }, // placed
                { id: 'sal-2', name: 'Sal' }, // NOT placed — different id, same name
            ],
        });
        expect(factsTwoSal.castNotPlaced).toEqual(['Sal']); // sal-2 is missing
        expect(checkShotDescription(good, factsTwoSal).ok).toBe(true);
    });
    it('a paragraph that names nobody and says "they cook" for a one-person frame (Sal) — miss "Sal is not named"', () => {
        const onePersonFacts = buildShotFacts({
            shotName: '1F',
            parts: {
                setupId: 's1', label: '1F', size: 'Close-up', lensMm: 50, distanceM: 1.2, camera: 'Close-up, 50 mm.',
                foreground: [person('sal', 'Sal', 'centre', 'toward')],
                middle: [],
                background: { people: [], sideIds: [], text: '', groups: [] },
                outOfFrame: [], missing: [], unplaced: [], missingText: [],
            },
            stagingText: '', sceneActionLines: ['Sal works the grill.'], moment: '', allCharacterNames: ['Sal'],
        });
        const vagueText = 'They cook, facing the camera.';
        const r = checkShotDescription(vagueText, onePersonFacts);
        expect(r.ok).toBe(false);
        expect(r.missing.join(' ')).toMatch(/Sal is not named/);
    });
});

// t_a78cd834: shotCast must get the project or the cast falls back to script names (false 'no place in Coverage')
describe('shotCast with project: named-only characters are NOT in castNotPlaced', () => {
    const ent = (id: string, name: string) =>
        ({ id, name, type: 'character' } as import('@/lib/schema').BibleEntity);
    const ENTITIES = [ent('maya', 'Maya'), ent('sal', 'Sal')];
    const LINES = [
        { id: 'a1', type: 'action', text: 'Maya stands in the doorway.' },
        { id: 'c1', type: 'character', text: 'SAL' },
        { id: 'd1', type: 'dialogue', text: 'Coffee, Maya?' },
    ] as unknown as import('@/lib/screenplay-model').ScreenplayLine[];
    const actor = (id: string, name: string, x: number, y: number, facingDeg: number) => ({ id, name, x, y, facingDeg });
    const setup = (id: string, x: number, y: number, aim: { x: number; y: number }) =>
        ({ id, label: '', x, y, aim, subjectIds: [], lineIds: [], order: 1 } as import('@/lib/coverage').CameraSetup);
    const OVER_SAL = setup('set-1c', 7.5, 8.0, { x: 7, y: 4.5 }); // 85mm behind Sal, looking at Maya: Maya in frame, Sal NOT
    const coverageWith = (cam: import('@/lib/coverage').CameraSetup) => ({
        sceneId: 'sc1',
        floorPlan: { id: 'fp', walls: [], actors: [] },
        setups: [cam],
        lines: [{ id: 'cl-1c', sceneId: 'sc1', setupId: cam.id, status: 'approved', shotId: 'shot-1c', start: { lineId: 'a1', sentenceIndex: 0 }, end: { lineId: 'd1', sentenceIndex: 0 } }],
        actorPositions: { maya: actor('maya', 'Maya', 7, 4.5, 337), sal: actor('sal', 'Sal', 7, 7.15, 270) },
    } as import('@/lib/coverage').SceneCoverage);
    const row = (extra: Partial<import('@/lib/schema').ShotRow> = {}) =>
        ({ id: 'shot-1c', sceneId: 'sc1', order: 3, action: '', sourceLineIds: ['a1', 'c1', 'd1'], focalLength: '85mm', ...extra } as unknown as import('@/lib/schema').ShotRow);
    const projectOf = (cov: import('@/lib/coverage').SceneCoverage | null, shot: import('@/lib/schema').ShotRow) =>
        ({ coverage: cov ? { sc1: cov } : undefined, scenes: [{ id: 'sc1', heading: "INT. ROSIE'S DINER - DAY", characterIds: ['maya', 'sal'] }], shotRows: [shot] } as Pick<import('@/lib/schema').Project, 'coverage' | 'scenes' | 'shotRows'>);

    it('a character named in the line but NOT seen by the camera is NOT in castNotPlaced', async () => {
        const { shotCast } = await import('@/lib/shot-bible-context');
        const shot = row();
        const p = projectOf(coverageWith(OVER_SAL), shot);
        // Maya is named in "Coffee, Maya?" but the camera sees only Maya (Sal is beside the lens)
        const cast = shotCast(shot, LINES, ENTITIES, p);
        // With the project, the camera decides: Maya is in frame, Sal is NOT (even though Sal is named)
        expect(cast.byCamera).toBe(true);
        expect(cast.inFrame).toContain('maya');
        expect(cast.inFrame).not.toContain('sal');
        expect(cast.all).not.toContain('sal'); // Sal is named but NOT in the cast

        // Build facts: Maya is placed in blocking, Sal is NOT in the cast at all
        const parts: import('@/lib/coverage/placement-words').PlacementParts = {
            setupId: 'set-1c', label: '1C', size: 'Medium', lensMm: 85, distanceM: 3.2,
            camera: 'Medium, 85 mm.',
            foreground: [],
            middle: [{ id: 'maya', name: 'Maya', layer: 'middle', subject: true, frameX: 0.5, third: 'centre', facing: 'toward', looks: null, distanceM: 3.2, text: '' }],
            background: { people: [], sideIds: [], text: '', groups: [] },
            outOfFrame: [], missing: [], unplaced: [], missingText: [],
        };
        const facts = buildShotFacts({
            shotName: '1C', parts, stagingText: '', sceneActionLines: LINES.map(l => l.text), moment: '',
            allCharacterNames: ['Maya', 'Sal'],
            shotCastNames: cast.inFrame.map(id => ({ id, name: ENTITIES.find(e => e.id === id)!.name })),
        });
        // Maya is in the cast AND placed → castNotPlaced is empty
        expect(facts.castNotPlaced).toEqual([]);
        // Sal is NOT in the cast (camera decided), so he is NOT in castNotPlaced either
        expect(facts.castNotPlaced).not.toContain('Sal');
    });
});
