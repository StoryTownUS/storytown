/* ═══════════════════════════════════════════════════════════════
   Card t_8dd0f370: fix the broken shot question + Classical comedy timing.

   1. dramaticQuestion must never address a non-character ("@SCENE") or a
      scene heading. beat.subject falls back to the literal string 'SCENE'
      in finalizeBeat() when no real actor drives the beat (beat-extractor.ts
      ~L804) — that must never get templated into "What does @SCENE want?".
   2. 'classical-comedy' extends 'classical' (never a new style from scratch):
      same shot count or more on a dialogue scene, higher reactionBias.

   Run: npx vitest run src/__tests__/engine-question-comedy.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    buildShotListFromScreenplay,
    resolveStyleVector,
    DIRECTING_STYLE_IDS,
} from '@/lib/beat-extractor';
import { MAYA_SCENE } from './film-rule-minus-one.test';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });

function allShotsFor(lines: ScreenplayLine[], directorStyle?: string) {
    const r = buildShotListFromScreenplay({ screenplayText: '', lines, directorStyle });
    expect(r).not.toBeNull();
    return (r!.shots ?? []).flatMap((cs) => cs.cluster.shots);
}

describe('fixed dramaticQuestion: never "@SCENE", never a heading', () => {
    const shots = allShotsFor(MAYA_SCENE);

    it('no shot\'s dramaticQuestion contains "@SCENE"', () => {
        for (const s of shots) {
            expect(s.dramaticQuestion).not.toContain('@SCENE');
        }
    });

    it('no shot\'s dramaticQuestion contains "INT." or "EXT." (the heading)', () => {
        for (const s of shots) {
            expect(s.dramaticQuestion).not.toMatch(/\bINT\./);
            expect(s.dramaticQuestion).not.toMatch(/\bEXT\./);
        }
    });

    it('a subject-less beat falls back to "What changes here?", never a templated @SCENE question', () => {
        // A scene with only action lines (no character ever speaks or is named) —
        // finalizeBeat's actorCounts map is empty for every unit, so beat.subject
        // stays the 'SCENE' fallback for the whole scene.
        const NO_CHARACTER_SCENE: ScreenplayLine[] = [
            L('h1', 'scene-heading', 'EXT. HIGHWAY - NIGHT'),
            L('a1', 'action', 'Rain hammers the empty road. Headlights sweep across wet asphalt.'),
            L('a2', 'action', 'A gust of wind bends the roadside grass flat.'),
        ];
        const noCharShots = allShotsFor(NO_CHARACTER_SCENE);
        expect(noCharShots.length).toBeGreaterThan(0);
        for (const s of noCharShots) {
            expect(s.dramaticQuestion).not.toContain('@SCENE');
            // The establishing WIDE legitimately says "Where are we?" (L1525) — that's
            // a different, deliberate fallback, not the bug. Only non-establishing,
            // non-turn beats with no real subject must hit the new "What changes here?".
            if (s.shotType !== 'ESTABLISHING' && !s.dramaticQuestion.includes(' vs ')) {
                expect(s.dramaticQuestion).toBe('What changes here?');
            }
        }
    });
});

describe('classical-comedy: extends classical, does not invent a new style', () => {
    it('is listed in DIRECTING_STYLE_IDS', () => {
        expect(DIRECTING_STYLE_IDS).toContain('classical-comedy');
        expect(DIRECTING_STYLE_IDS).toContain('classical');
    });

    it('resolves to a StyleVector with a higher reactionBias than classical', () => {
        const classical = resolveStyleVector('classical');
        const comedy = resolveStyleVector('classical-comedy');
        expect(comedy.reactionBias).toBeGreaterThan(classical.reactionBias);
        // cutAggression nudges up too (quick back-and-forth), but same change-
        // sensitivity / subject-distance — it's a timing tweak, not a new grammar.
        expect(comedy.cutAggression).toBeGreaterThan(classical.cutAggression);
        expect(comedy.changeSensitivity).toBe(classical.changeSensitivity);
        expect(comedy.subjectDistance).toBe(classical.subjectDistance);
    });

    it('gives the same shot count or more than classical on a dialogue scene', () => {
        const classicalShots = allShotsFor(MAYA_SCENE, 'classical');
        const comedyShots = allShotsFor(MAYA_SCENE, 'classical-comedy');
        expect(comedyShots.length).toBeGreaterThanOrEqual(classicalShots.length);
    });

    it('is a real shape returned by resolveStyleVector (reactionBias/cutAggression actually differ)', () => {
        expect(resolveStyleVector('classical-comedy')).not.toEqual(resolveStyleVector('classical'));
    });

    it('unknown style ids still fall back to classical (resolveStyleVector safety net)', () => {
        expect(resolveStyleVector('not-a-real-style')).toEqual(resolveStyleVector('classical'));
    });
});
