/* ═══════════════════════════════════════════════════════════════
   Film Rule −1 (card film-rule-minus-one, 2026-10-30):
   "only what a camera can see can be in a shot." A scene heading is
   never a shot. This pins the fix in beat-extractor.ts:
     - buildEstablishingShot() builds the WIDE from the scene's own
       opening description lines, never `Establish ${sceneHeading}`.
     - isFilmableShot() drops any shot whose sourceLineIds are ONLY
       non-filmable line types (scene-heading/transition/character/
       parenthetical) or empty.
     - The old "empty sourceLineIds sorts first" special case is gone.

   Run: npx vitest run src/__tests__/film-rule-minus-one.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { buildShotListFromScreenplay } from '@/lib/beat-extractor';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });

// The Maya scene fixture from the card, as real editor lines (real ids).
// Exported for reuse by src/__tests__/engine-question-comedy.test.ts (card t_8dd0f370).
export const MAYA_SCENE: ScreenplayLine[] = [
    L('h1', 'scene-heading', 'INT. ROSIE\'S DINER - DAY'),
    L('a1', 'action', 'A 1950s diner. Red vinyl booths under big windows to the street. A long chrome counter with red-topped stools. Black-and-white checkered floor.'),
    L('a2', 'action', 'Behind the counter, SAL (50s), the cook, works the grill.'),
    L('a3', 'action', 'On a counter stool, DEKE (40s), a trucker, reads a newspaper.'),
    L('a4', 'action', 'In a red booth by the window, WALT (70s) and JUNE (70s) share a plate of pancakes.'),
    L('a5', 'action', 'MAYA (30s) stands in the middle of the diner, holding a cup of coffee. She watches the front door.'),
    L('a6', 'action', 'She lifts the cup and sips.'),
    L('c1', 'character', 'SAL'),
    L('d1', 'dialogue', 'You waiting on someone, hon?'),
    L('c2', 'character', 'MAYA'),
    L('d2', 'dialogue', 'Not anymore.'),
    L('a7', 'action', 'Maya walks from the middle of the diner to the empty booth by the window.'),
    L('a8', 'action', 'She sits and sets the cup on the table.'),
];

function allShotsFor(lines: ScreenplayLine[]) {
    const r = buildShotListFromScreenplay({ screenplayText: '', lines });
    expect(r).not.toBeNull();
    return (r!.shots ?? []).flatMap((cs) => cs.cluster.shots);
}

function allLineIdsInScene(lines: ScreenplayLine[], shots: ReturnType<typeof allShotsFor>) {
    return new Set(shots.flatMap((s) => s.sourceLineIds));
}

describe('Film Rule −1: a scene heading is never a shot', () => {
    const shots = allShotsFor(MAYA_SCENE);

    it('no shot action mentions "INT." (the heading text)', () => {
        for (const s of shots) {
            expect(s.action).not.toMatch(/\bINT\./);
        }
    });

    it('no shot carries the heading line id (h1)', () => {
        for (const s of shots) {
            expect(s.sourceLineIds).not.toContain('h1');
        }
    });

    it('the first shot is a WS built from the opening description lines, quoting them', () => {
        const first = shots[0];
        expect(first.shotType).toBe('ESTABLISHING');
        // sourceLineIds must be the opening action block (a1..a6 — everything before SAL's cue).
        expect(first.sourceLineIds).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 'a6']);
        expect(first.action).toContain('A 1950s diner.');
        expect(first.action).toContain('SAL');
        expect(first.action).not.toMatch(/^Establish /);
    });

    it('every shot carries at least one action or dialogue line (never heading/transition/character/parenthetical only)', () => {
        const typeById = new Map(MAYA_SCENE.map((l) => [l.id, l.type]));
        for (const s of shots) {
            expect(s.sourceLineIds.length).toBeGreaterThan(0);
            const hasFilmable = s.sourceLineIds.some((id) => {
                const t = typeById.get(id);
                return t === 'action' || t === 'dialogue';
            });
            expect(hasFilmable, `shot ${s.action} has no action/dialogue line`).toBe(true);
        }
    });

    it('no shot is built ONLY from the character-cue lines (c1/c2)', () => {
        for (const s of shots) {
            const onlyCues = s.sourceLineIds.length > 0 && s.sourceLineIds.every((id) => id === 'c1' || id === 'c2');
            expect(onlyCues).toBe(false);
        }
    });
});

describe('Film Rule −1: a scene with only a heading + dialogue builds no establishing shot from the heading', () => {
    const NO_ACTION_SCENE: ScreenplayLine[] = [
        L('h1', 'scene-heading', 'INT. BROOM CLOSET - NIGHT'),
        L('c1', 'character', 'VERA'),
        L('d1', 'dialogue', 'Is anybody in here?'),
    ];
    const shots = allShotsFor(NO_ACTION_SCENE);

    it('the scene\'s first beat may still carry an ESTABLISHING shotType tag (unrelated "hook beat" rule), but it is never a synthetic "Establish <heading>" placeholder — there is no action line in this scene for buildEstablishingShot to use, so it builds none, and every shot that exists quotes real dialogue', () => {
        for (const s of shots.filter((s) => s.shotType === 'ESTABLISHING')) {
            expect(s.action).not.toMatch(/^Establish /);
            expect(s.sourceLineIds.length).toBeGreaterThan(0);
            expect(s.action).toContain('Is anybody in here?');
        }
    });

    it('no shot carries the heading line id', () => {
        for (const s of shots) {
            expect(s.sourceLineIds).not.toContain('h1');
        }
    });

    it('every remaining shot still has a real action/dialogue line', () => {
        const typeById = new Map(NO_ACTION_SCENE.map((l) => [l.id, l.type]));
        for (const s of shots) {
            expect(s.sourceLineIds.some((id) => {
                const t = typeById.get(id);
                return t === 'action' || t === 'dialogue';
            })).toBe(true);
        }
    });
});

describe('Film Rule −1: a scene that opens straight into dialogue falls back to the first action line', () => {
    const LATE_ACTION_SCENE: ScreenplayLine[] = [
        L('h1', 'scene-heading', 'INT. HALLWAY - DAY'),
        L('c1', 'character', 'OWEN'),
        L('d1', 'dialogue', 'Go, go, go!'),
        L('a1', 'action', 'They sprint down the hall as alarms blare.'),
    ];
    const shots = allShotsFor(LATE_ACTION_SCENE);

    it('the establishing WIDE built by buildEstablishingShot uses the first action line, never the heading', () => {
        // Two shots can legitimately cover the same line at different sizes (the wide
        // establishes the hallway; the beat shot covers the sprint-and-shout beat) — find
        // the WIDE specifically by its single-line signature.
        const wide = shots.find((s) => s.shotType === 'ESTABLISHING' && s.sourceLineIds.length === 1);
        expect(wide).toBeDefined();
        expect(wide!.sourceLineIds).toEqual(['a1']);
        expect(wide!.action).toContain('sprint down the hall');
        expect(wide!.action).not.toMatch(/^Establish /);
    });
});
