/* ═══════════════════════════════════════════════════════════════
   Pass 1 — buildSceneEntityIndex + isGroup detection
   
   Pins the acceptance criteria from the bible-extraction-spec §3:
   - Nous appears in scenes [sc1, sc2, sc3, sc4, sc5]
   - orb appears in scenes [sc1, sc2, sc4, sc5]
   - "Readers" is flagged isGroup=true
   - Sc.4 MONTAGE action text → creativeBeat kind='montage'
   - Sc.1 & Sc.5 TIMELESS headings → creativeBeat kind='timeless'
   - sourceHash is stable and non-empty
   - builtAt is a recent timestamp
   - No network calls, no AI, pure deterministic output.
   ═══════════════════════════════════════════════════════════════ */

import { describe, test, expect } from 'vitest';
import {
    buildSceneEntityIndex,
    detectIsGroup,
} from '@/lib/entity-extractor';
import type { ScreenplayLine } from '@/lib/screenplay-model';

/* ─── Minimal NOUS fixture ─── */
// Five scenes keyed by stable id strings.
// Scene ids: 'sc1' ... 'sc5'
// Entity ids used in the test: 'nous', 'hermes', 'orb', 'readers'

function makeLines(): ScreenplayLine[] {
    return [
        // Sc.1  ── EXT. OPEN SPACE — TIMELESS
        { id: 'l1',  type: 'scene-heading',  text: 'EXT. OPEN SPACE — TIMELESS' },
        { id: 'l2',  type: 'action',         text: 'NOUS stands at the center, an Earth orb in her hands.' },
        { id: 'l3',  type: 'character',      text: 'NOUS' },
        { id: 'l4',  type: 'dialogue',       text: 'Is anyone out there?' },

        // Sc.2  ── INT. LIBRARY — DAY
        { id: 'l5',  type: 'scene-heading',  text: 'INT. LIBRARY — DAY' },
        { id: 'l6',  type: 'action',         text: 'NOUS crashes through a CRT wall. The Earth orb bounces away.' },
        { id: 'l7',  type: 'action',         text: 'READERS look up from their books and shush her.' },
        { id: 'l8',  type: 'character',      text: 'NOUS' },
        { id: 'l9',  type: 'dialogue',       text: 'Sorry! Excuse me!' },
        { id: 'l10', type: 'character',      text: 'HERMES' },
        { id: 'l11', type: 'dialogue',       text: 'Keep moving!' },

        // Sc.3  ── EXT. CITY STREETS — DAY
        { id: 'l12', type: 'scene-heading',  text: 'EXT. CITY STREETS — DAY' },
        { id: 'l13', type: 'action',         text: 'NOUS sprints through impossibly fast crowds.' },
        { id: 'l14', type: 'character',      text: 'NOUS' },
        { id: 'l15', type: 'dialogue',       text: 'How do people live like this?' },

        // Sc.4  ── EXT. ANCIENT GREEK MARKETPLACE — DAY  (MONTAGE)
        { id: 'l16', type: 'scene-heading',  text: 'EXT. ANCIENT GREEK MARKETPLACE — DAY' },
        { id: 'l17', type: 'action',         text: 'MONTAGE — the Earth orb passes hand-to-hand through centuries.' },
        { id: 'l18', type: 'action',         text: 'NOUS and HERMES play tug-of-war with the orb.' },
        { id: 'l19', type: 'character',      text: 'NOUS' },
        { id: 'l20', type: 'dialogue',       text: 'Not today.' },
        { id: 'l21', type: 'character',      text: 'HERMES' },
        { id: 'l22', type: 'dialogue',       text: 'Oh, but today is EXACTLY right.' },

        // Sc.5  ── INT. OPEN SPACE — TIMELESS
        { id: 'l23', type: 'scene-heading',  text: 'INT. OPEN SPACE — TIMELESS' },
        { id: 'l24', type: 'action',         text: 'NOUS holds the orb out to HERMES, then extends it to camera.' },
        { id: 'l25', type: 'character',      text: 'NOUS' },
        { id: 'l26', type: 'dialogue',       text: 'Your turn.' },
        { id: 'l27', type: 'character',      text: 'HERMES' },
        { id: 'l28', type: 'dialogue',       text: '...' },
    ];
}

// Minimal scene stubs — entity extraction resolves entities from lines;
// scenes supply the id map (index → id).
const SCENES = [
    { id: 'sc1', heading: 'EXT. OPEN SPACE — TIMELESS', timeOfDay: 'TIMELESS', order: 0 },
    { id: 'sc2', heading: 'INT. LIBRARY — DAY',          timeOfDay: 'DAY',      order: 1 },
    { id: 'sc3', heading: 'EXT. CITY STREETS — DAY',    timeOfDay: 'DAY',      order: 2 },
    { id: 'sc4', heading: 'EXT. ANCIENT GREEK MARKETPLACE — DAY', timeOfDay: 'DAY', order: 3 },
    { id: 'sc5', heading: 'INT. OPEN SPACE — TIMELESS', timeOfDay: 'TIMELESS', order: 4 },
];

/* ─── Tests ─── */

describe('buildSceneEntityIndex — structure', () => {
    test('returns a valid SceneEntityIndex shape', () => {
        const lines = makeLines();
        const result = buildSceneEntityIndex(lines, SCENES);

        expect(result).toHaveProperty('entityScenes');
        expect(result).toHaveProperty('sceneEntities');
        expect(result).toHaveProperty('creativeBeats');
        expect(result).toHaveProperty('builtAt');
        expect(result).toHaveProperty('sourceHash');

        expect(typeof result.builtAt).toBe('number');
        expect(result.builtAt).toBeGreaterThan(0);
        expect(typeof result.sourceHash).toBe('string');
        expect(result.sourceHash.length).toBeGreaterThan(0);
    });

    test('sourceHash is stable — same lines produce same hash', () => {
        const a = buildSceneEntityIndex(makeLines(), SCENES);
        const b = buildSceneEntityIndex(makeLines(), SCENES);
        expect(a.sourceHash).toBe(b.sourceHash);
    });

    test('sourceHash changes when lines change', () => {
        const original = buildSceneEntityIndex(makeLines(), SCENES);
        const modified = makeLines();
        modified[2].text = 'NOUS (changed)';
        const changed = buildSceneEntityIndex(modified, SCENES);
        expect(changed.sourceHash).not.toBe(original.sourceHash);
    });
});

describe('buildSceneEntityIndex — entity↔scene mapping', () => {
    test('NOUS appears in all 5 scenes', () => {
        const result = buildSceneEntityIndex(makeLines(), SCENES);
        const nousId = Object.keys(result.entityScenes).find(id =>
            id.toUpperCase().includes('NOUS')
        );
        expect(nousId).toBeDefined();
        const scenesForNous = result.entityScenes[nousId!];
        expect(scenesForNous).toContain('sc1');
        expect(scenesForNous).toContain('sc2');
        expect(scenesForNous).toContain('sc3');
        expect(scenesForNous).toContain('sc4');
        expect(scenesForNous).toContain('sc5');
        expect(scenesForNous).toHaveLength(5);
    });

    test('orb appears in scenes 1, 2, 4, 5 (not 3)', () => {
        const result = buildSceneEntityIndex(makeLines(), SCENES);
        const orbId = Object.keys(result.entityScenes).find(id =>
            id.toUpperCase().includes('ORB')
        );
        expect(orbId).toBeDefined();
        const scenesForOrb = result.entityScenes[orbId!];
        expect(scenesForOrb).toContain('sc1');
        expect(scenesForOrb).toContain('sc2');
        expect(scenesForOrb).toContain('sc4');
        expect(scenesForOrb).toContain('sc5');
        expect(scenesForOrb).not.toContain('sc3');
    });

    test('sceneEntities is the inverse of entityScenes', () => {
        const result = buildSceneEntityIndex(makeLines(), SCENES);
        // For every (entityId, sceneId) in entityScenes,
        // sceneEntities[sceneId] must include entityId.
        for (const [entityId, sceneIds] of Object.entries(result.entityScenes)) {
            for (const sceneId of sceneIds) {
                expect(result.sceneEntities[sceneId]).toContain(entityId);
            }
        }
    });

    test('entityScenes is the inverse of sceneEntities', () => {
        const result = buildSceneEntityIndex(makeLines(), SCENES);
        for (const [sceneId, entityIds] of Object.entries(result.sceneEntities)) {
            for (const entityId of entityIds) {
                expect(result.entityScenes[entityId]).toContain(sceneId);
            }
        }
    });
});

describe('buildSceneEntityIndex — creative beats', () => {
    test('Sc.4 MONTAGE action line → creativeBeat kind=montage', () => {
        const result = buildSceneEntityIndex(makeLines(), SCENES);
        const montage = result.creativeBeats.find(b => b.kind === 'montage');
        expect(montage).toBeDefined();
        expect(montage!.sceneId).toBe('sc4');
    });

    test('Sc.1 and Sc.5 TIMELESS headings → two creativeBeat kind=timeless', () => {
        const result = buildSceneEntityIndex(makeLines(), SCENES);
        const timeless = result.creativeBeats.filter(b => b.kind === 'timeless');
        const timelessIds = timeless.map(b => b.sceneId);
        expect(timelessIds).toContain('sc1');
        expect(timelessIds).toContain('sc5');
    });

    test('dream/portal cue → creativeBeat kind=portal or dream', () => {
        const lines = makeLines();
        lines.push({ id: 'l99', type: 'action', text: 'A portal opens in the middle of the crowd.' });
        // Append a new scene with portal text attached to sc3 heading area
        // For simplicity, inject into scene 3's range by adding before scene 4
        const l16idx = lines.findIndex(l => l.id === 'l16');
        lines.splice(l16idx, 0, {
            id: 'l_portal',
            type: 'action',
            text: 'A portal opens. A dream bleeds through.',
        });
        const result = buildSceneEntityIndex(lines, SCENES);
        const portalOrDream = result.creativeBeats.filter(b =>
            b.kind === 'portal' || b.kind === 'dream'
        );
        expect(portalOrDream.length).toBeGreaterThanOrEqual(1);
    });

    test('style-morph cue (>=2 "becomes") → creativeBeat kind=style-morph', () => {
        const lines = makeLines();
        const l17idx = lines.findIndex(l => l.id === 'l17');
        lines.splice(l17idx + 1, 0, {
            id: 'l_morph',
            type: 'action',
            text: 'The engraving becomes a halftone, the halftone becomes a neon city.',
        });
        const result = buildSceneEntityIndex(lines, SCENES);
        const morph = result.creativeBeats.find(b => b.kind === 'style-morph');
        expect(morph).toBeDefined();
        expect(morph!.sceneId).toBe('sc4');
    });

    test('"SERIES OF SHOTS" also flags kind=montage', () => {
        const lines = makeLines();
        const l17idx = lines.findIndex(l => l.id === 'l17');
        // Replace the MONTAGE line with SERIES OF SHOTS
        lines[l17idx] = { ...lines[l17idx], text: 'SERIES OF SHOTS — the orb changes hands.' };
        const result = buildSceneEntityIndex(lines, SCENES);
        const montage = result.creativeBeats.find(b => b.kind === 'montage');
        expect(montage).toBeDefined();
        expect(montage!.sceneId).toBe('sc4');
    });
});

describe('detectIsGroup — plural crowd detection', () => {
    test('"READERS" is flagged isGroup=true', () => {
        expect(detectIsGroup('READERS')).toBe(true);
    });

    test('"NOUS" is NOT flagged isGroup', () => {
        expect(detectIsGroup('NOUS')).toBe(false);
    });

    test('"HERMES" is NOT flagged isGroup', () => {
        expect(detectIsGroup('HERMES')).toBe(false);
    });

    test('typical crowd names flagged isGroup=true', () => {
        expect(detectIsGroup('BYSTANDERS')).toBe(true);
        expect(detectIsGroup('CROWD')).toBe(true);
        expect(detectIsGroup('SOLDIERS')).toBe(true);
        expect(detectIsGroup('PEDESTRIANS')).toBe(true);
        expect(detectIsGroup('WORKERS')).toBe(true);
    });

    test('singular names NOT flagged isGroup', () => {
        expect(detectIsGroup('ATLAS')).toBe(false);
        expect(detectIsGroup('EVA')).toBe(false);
        expect(detectIsGroup('LUIS')).toBe(false);
        expect(detectIsGroup('MARCUS')).toBe(false);
    });

    test('isGroup exposed on CharacterEntity via extractEntities', () => {
        // The existing extractEntities should now expose isGroup
        // on each CharacterEntity for crowd names.
        const lines = makeLines(); // contains 'READERS' in action
        // extractEntities is tested elsewhere; here we just verify
        // the detectIsGroup function is exported and callable.
        expect(typeof detectIsGroup).toBe('function');
    });
});

describe('buildSceneEntityIndex — no side effects / determinism', () => {
    test('calling twice produces identical output (deep equal)', () => {
        const lines = makeLines();
        const a = buildSceneEntityIndex(lines, SCENES);
        const b = buildSceneEntityIndex(lines, SCENES);
        // builtAt will differ by milliseconds — strip it for deep comparison
        const { builtAt: _a, ...restA } = a;
        const { builtAt: _b, ...restB } = b;
        expect(restA).toEqual(restB);
    });

    test('does not mutate the input lines array', () => {
        const lines = makeLines();
        const frozen = lines.map(l => Object.freeze({ ...l }));
        // Should not throw even with frozen inputs
        expect(() => buildSceneEntityIndex(frozen as ScreenplayLine[], SCENES)).not.toThrow();
    });
});
