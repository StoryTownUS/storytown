/* ═══════════════════════════════════════════════════════════════
   Coverage moment helpers (data only). The Storyboard no longer regroups cards by moment
   (storyboard-one-board.test.ts); these helpers still serve Coverage and the AD's Plays pick.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { momentRows, momentLineWords, uncoveredRowText } from '@/lib/coverage/moment-rows';
import { emptySceneCoverage, type CoverageLine, type SceneCoverage } from '@/lib/coverage/model';
import type { Framing, ShotRow } from '@/lib/schema';

const SCENE = 'scene-1';

const shot = (id: string, order: number, prompt: string) =>
    ({ id, sceneId: SCENE, order, prompt }) as unknown as ShotRow;

const line = (id: string, shotId: string, from: string, to: string): CoverageLine => ({
    id,
    sceneId: SCENE,
    setupId: `setup-${id}`,
    size: 'wide' as Framing,
    start: { lineId: from, sentenceIndex: 0 },
    end: { lineId: to, sentenceIndex: 0 },
    status: 'approved',
    shotId,
});

// The screenplay's own lines (ids are opaque — the director must never see them).
const screenplay = [
    { id: 'ln-8f3a01', type: 'character', text: 'VIOLA (CONT\'D)' },
    { id: 'ln-8f3a02', type: 'dialogue', text: 'I can hear the strings from here.' },
    { id: 'ln-8f3a03', type: 'action', text: 'The hall goes quiet.' },
];

function computeRows(playsBySceneLine: Record<string, string | null> = {}) {
    const coverage: SceneCoverage = {
        ...emptySceneCoverage(SCENE),
        lines: [line('cl-1', 'shot-a', 'ln-8f3a01', 'ln-8f3a02'), line('cl-2', 'shot-b', 'ln-8f3a02', 'ln-8f3a02')],
        playsBySceneLine,
    };
    const scriptLineIds = screenplay.map((l) => l.id);
    const allShots: ShotRow[] = [
        shot('shot-a', 1, 'Wide on the hall'),
        shot('shot-b', 2, 'Close on Viola'),
    ];
    return momentRows(coverage, scriptLineIds, allShots);
}

describe('momentRows helper (C17)', () => {
    it('returns one row per script line', () => {
        const rows = computeRows();
        expect(rows.length).toBe(3); // 3 script lines
    });

    it('marks the first shot as plays by default for each line', () => {
        const rows = computeRows();
        // Line 2 (ln-8f3a02) has 2 shots; shot-a should play by default
        const line2Row = rows.find((r) => r.scriptLineId === 'ln-8f3a02');
        expect(line2Row).toBeDefined();
        expect(line2Row!.playsShotId).toBe('shot-a');
    });

    it('ignores an old saved pick (Plays retired 2026-11-25): the first shot plays', () => {
        const rows = computeRows({ 'ln-8f3a02': 'shot-b' });
        const line2Row = rows.find((r) => r.scriptLineId === 'ln-8f3a02');
        expect(line2Row).toBeDefined();
        expect(line2Row!.playsShotId).toBe('shot-a');
    });

    it('marks uncovered lines with uncovered flag', () => {
        const rows = computeRows();
        // Line 3 (ln-8f3a03) has no coverage
        const line3Row = rows.find((r) => r.scriptLineId === 'ln-8f3a03');
        expect(line3Row).toBeDefined();
        expect(line3Row!.uncovered).toBe(true);
        expect(line3Row!.shotIds.length).toBe(0);
    });

    it('populates shotIds for covered lines', () => {
        const rows = computeRows();
        // Line 2 (ln-8f3a02) has 2 shots
        const line2Row = rows.find((r) => r.scriptLineId === 'ln-8f3a02');
        expect(line2Row).toBeDefined();
        expect(line2Row!.uncovered).toBe(false);
        expect(line2Row!.shotIds).toEqual(['shot-a', 'shot-b']);
    });
});

describe('momentLineWords helper', () => {
    it('shows the script WORDS (speaker + line), never the line id in the text', () => {
        const words = momentLineWords(screenplay);
        const texts = words.map((w) => w.text);
        expect(texts).toContain('VIOLA: I can hear the strings from here.');
        expect(texts).toContain('The hall goes quiet.');
        // The text should not contain the raw line ids
        const allText = texts.join(' ');
        expect(allText).not.toContain('ln-8f3a');
    });
});

describe('uncoveredRowText', () => {
    it('returns the uncovered row message', () => {
        expect(uncoveredRowText()).toBe('No shot covers this');
    });
});
