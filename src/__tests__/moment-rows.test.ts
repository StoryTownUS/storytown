/* ═══════════════════════════════════════════════════════════════
   Coverage C9: tests for momentRows pure helper.

   Tests: script order, stacking, default plays, uncovered rows.
   PURE: no React, no store, no randomness, no AI, no network.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { momentRows, uncoveredRowText, UNCOVERED_ROW_TEXT, type MomentRow } from '@/lib/coverage/moment-rows';
import type { SceneCoverage } from '@/lib/coverage/model';
import type { ShotRow } from '@/lib/schema';

/** Helper: make a ShotRow with minimal fields. */
function makeShot(id: string, order: number, sceneId: string): ShotRow {
    return {
        id,
        sceneId,
        order,
        // Other required fields with defaults
        createdAt: Date.now(),
        updatedAt: Date.now(),
        userId: 'test-user',
        prompt: '',
        negativePrompt: null,
        model: null,
        job: null,
        resolution: null,
        aspect: null,
        seed: null,
        steps: null,
        guidance: null,
        strength: null,
        controlNets: [],
        loras: [],
        frameExport: null,
        duration: null,
        durationAuto: true,
        refImages: [],
        audioKey: null,
        wired: { audioKey: null },
        metadata: null,
    };
}

/** Helper: make a CoverageLine. */
function makeCoverageLine(shotId: string | null, startLineId: string, endLineId: string): SceneCoverage['lines'][number] {
    return {
        shotId,
        start: { lineId: startLineId, sentenceIndex: 0 },
        end: { lineId: endLineId, sentenceIndex: 0 },
        placement: null,
        floorPlan: null,
        actorPositions: [],
        cameraSetups: [],
        checks: [],
    };
}

/** Helper: make a SceneCoverage. */
function makeSceneCoverage(sceneId: string, lines: SceneCoverage['lines']): SceneCoverage {
    return {
        sceneId,
        lines,
        playsBySceneLine: {},
    };
}

describe('momentRows', () => {
    it('returns rows in script order', () => {
        const scriptLineIds = ['line-1', 'line-2', 'line-3'];
        const shots = [makeShot('shot-a', 1, 'scene-1')];
        const coverage = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-a', 'line-1', 'line-3'),
        ]);

        const rows = momentRows(coverage, scriptLineIds, shots);

        expect(rows).toHaveLength(3);
        expect(rows[0].scriptLineId).toBe('line-1');
        expect(rows[1].scriptLineId).toBe('line-2');
        expect(rows[2].scriptLineId).toBe('line-3');
    });

    it('marks uncovered rows when no Coverage line covers a script line', () => {
        const scriptLineIds = ['line-1', 'line-2', 'line-3'];
        const shots = [makeShot('shot-a', 1, 'scene-1')];
        const coverage = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-a', 'line-1', 'line-1'),
            // line-2 and line-3 are uncovered
        ]);

        const rows = momentRows(coverage, scriptLineIds, shots);

        expect(rows).toHaveLength(3);
        expect(rows[0].uncovered).toBe(false);
        expect(rows[0].shotIds).toEqual(['shot-a']);
        expect(rows[1].uncovered).toBe(true);
        expect(rows[1].shotIds).toEqual([]);
        expect(rows[1].playsShotId).toBeNull();
        expect(rows[2].uncovered).toBe(true);
        expect(rows[2].shotIds).toEqual([]);
    });

    it('stacks multiple shots that span the same script line', () => {
        const scriptLineIds = ['line-1'];
        const shots = [
            makeShot('shot-a', 2, 'scene-1'),
            makeShot('shot-b', 1, 'scene-1'),
            makeShot('shot-c', 3, 'scene-1'),
        ];
        const coverage = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-a', 'line-1', 'line-1'),
            makeCoverageLine('shot-b', 'line-1', 'line-1'),
            makeCoverageLine('shot-c', 'line-1', 'line-1'),
        ]);

        const rows = momentRows(coverage, scriptLineIds, shots);

        expect(rows).toHaveLength(1);
        // Should be sorted by cut order (ShotRow.order)
        expect(rows[0].shotIds).toEqual(['shot-b', 'shot-a', 'shot-c']);
        // Default plays = first in cut order
        expect(rows[0].playsShotId).toBe('shot-b');
        expect(rows[0].uncovered).toBe(false);
    });

    it('sets default plays to first shot in cut order', () => {
        const scriptLineIds = ['line-1'];
        const shots = [
            makeShot('shot-late', 10, 'scene-1'),
            makeShot('shot-first', 1, 'scene-1'),
        ];
        const coverage = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-late', 'line-1', 'line-1'),
            makeCoverageLine('shot-first', 'line-1', 'line-1'),
        ]);

        const rows = momentRows(coverage, scriptLineIds, shots);

        expect(rows[0].playsShotId).toBe('shot-first');
    });

    it('throws when sceneCoverage is missing or has no sceneId', () => {
        expect(() => momentRows(null as any, ['line-1'], [])).toThrow('momentRows: sceneCoverage is missing or has no sceneId.');
        expect(() => momentRows({ sceneId: '' } as any, ['line-1'], [])).toThrow('momentRows: sceneCoverage is missing or has no sceneId.');
    });

    it('throws when scriptLineIds is empty', () => {
        const shots = [makeShot('shot-a', 1, 'scene-1')];
        const coverage = makeSceneCoverage('scene-1', []);
        expect(() => momentRows(coverage, [], shots)).toThrow('momentRows: scriptLineIds is empty or missing.');
    });

    it('throws when shots is missing', () => {
        const coverage = makeSceneCoverage('scene-1', []);
        expect(() => momentRows(coverage, ['line-1'], null as any)).toThrow('momentRows: shots is missing.');
    });

    it('handles Coverage lines with missing shotId (proposed lines)', () => {
        const scriptLineIds = ['line-1', 'line-2'];
        const shots = [makeShot('shot-a', 1, 'scene-1')];
        const coverage = makeSceneCoverage('scene-1', [
            {
                shotId: null, // proposed line without a shot
                start: { lineId: 'line-1', sentenceIndex: 0 },
                end: { lineId: 'line-1', sentenceIndex: 0 },
                placement: null,
                floorPlan: null,
                actorPositions: [],
                cameraSetups: [],
                checks: [],
            },
            makeCoverageLine('shot-a', 'line-2', 'line-2'),
        ]);

        const rows = momentRows(coverage, scriptLineIds, shots);

        expect(rows).toHaveLength(2);
        // line-1 is covered by a proposed line (no shot), so it's uncovered
        expect(rows[0].uncovered).toBe(true);
        expect(rows[0].shotIds).toEqual([]);
        // line-2 is covered by shot-a
        expect(rows[1].uncovered).toBe(false);
        expect(rows[1].shotIds).toEqual(['shot-a']);
    });

    it('handles Coverage lines spanning in reverse order (end before start)', () => {
        const scriptLineIds = ['line-1', 'line-2', 'line-3'];
        const shots = [makeShot('shot-a', 1, 'scene-1')];
        const coverage = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-a', 'line-3', 'line-1'), // reverse order
        ]);

        const rows = momentRows(coverage, scriptLineIds, shots);

        expect(rows).toHaveLength(3);
        expect(rows.every((r) => !r.uncovered)).toBe(true);
        expect(rows.every((r) => r.shotIds.includes('shot-a'))).toBe(true);
    });

    it('handles script lines deleted from the scene (Coverage references missing lines)', () => {
        const scriptLineIds = ['line-1', 'line-3']; // line-2 was deleted
        const shots = [makeShot('shot-a', 1, 'scene-1')];
        const coverage = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-a', 'line-1', 'line-2'), // line-2 no longer exists
        ]);

        const rows = momentRows(coverage, scriptLineIds, shots);

        expect(rows).toHaveLength(2);
        // line-1 should be covered (it still exists)
        expect(rows[0].scriptLineId).toBe('line-1');
        expect(rows[0].uncovered).toBe(false);
        expect(rows[0].shotIds).toEqual(['shot-a']);
        // line-3 should be uncovered
        expect(rows[1].scriptLineId).toBe('line-3');
        expect(rows[1].uncovered).toBe(true);
    });
});

describe('uncoveredRowText', () => {
    it('returns the constant text', () => {
        expect(uncoveredRowText()).toBe('No shot covers this');
        expect(UNCOVERED_ROW_TEXT).toBe('No shot covers this');
    });
});

describe('MomentView render behavior (data-level)', () => {
    it('ignores an old saved Plays pick (retired 2026-11-25): every moment plays its first shot', () => {
        const scriptLineIds = ['line-1', 'line-2', 'line-3'];
        const shots = [
            makeShot('shot-a', 1, 'scene-1'), // wide master
            makeShot('shot-b', 2, 'scene-1'), // medium on actor
        ];
        // Coverage: line-1 covered by shot-a, line-2 covered by both shots, line-3 covered by shot-a
        const coverage = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-a', 'line-1', 'line-1'),
            makeCoverageLine('shot-b', 'line-2', 'line-2'),
            makeCoverageLine('shot-a', 'line-3', 'line-3'),
        ]);
        // Simulate a pick: line-2 should play shot-b instead of default shot-b (first in cut order)
        // Actually, shot-b is already first for line-2 since it's the only shot covering line-2
        // Let's test with a line covered by both shots
        const coverage2 = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-a', 'line-1', 'line-1'),
            makeCoverageLine('shot-a', 'line-2', 'line-2'), // line-2 covered by shot-a
            makeCoverageLine('shot-b', 'line-2', 'line-2'), // and shot-b (both cover line-2)
            makeCoverageLine('shot-a', 'line-3', 'line-3'),
        ]);
        // Simulate a pick: line-2 should play shot-b instead of default shot-a
        coverage2.playsBySceneLine = { 'line-2': 'shot-b' };

        const rows = momentRows(coverage2, scriptLineIds, shots);

        expect(rows).toHaveLength(3);
        // line-1: default plays (first in cut order)
        expect(rows[0].playsShotId).toBe('shot-a');
        // line-2: the old pick is ignored — first in cut order
        expect(rows[1].playsShotId).toBe('shot-a');
        // line-3: default plays
        expect(rows[2].playsShotId).toBe('shot-a');
    });

    it('uncovered row has no shotIds and null playsShotId', () => {
        const scriptLineIds = ['line-1', 'line-2'];
        const shots = [makeShot('shot-a', 1, 'scene-1')]; // wide master
        const coverage = makeSceneCoverage('scene-1', [
            makeCoverageLine('shot-a', 'line-1', 'line-1'),
            // line-2 is uncovered
        ]);

        const rows = momentRows(coverage, scriptLineIds, shots);

        expect(rows[1].uncovered).toBe(true);
        expect(rows[1].shotIds).toEqual([]);
        expect(rows[1].playsShotId).toBeNull();
    });
});
