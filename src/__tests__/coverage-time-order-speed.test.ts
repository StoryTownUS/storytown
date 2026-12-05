/* Speed card (t_9e393d67): timeSpan / timeOrder used scriptLineIds.indexOf inside sort comparators (270–400 ms
   of a live profile). They now look lines up in a Map built once per call. Same answers: checked against the old
   code (copied below) and against outputs recorded from the old code (coverage-time-order-golden.json). */

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
    timeSpan, timeOrder, shotStartState, shotsBetween, linkedTakes, blockTogetherState, continuityNotes, nextShotOf,
    type SceneCoverage, type CoverageLine,
} from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

/* ── the old code, word for word ── */
function oldTimeSpan(line: Pick<CoverageLine, 'start' | 'end'>, scriptLineIds: readonly string[]): [number, number] | null {
    const a = scriptLineIds.indexOf(line.start.lineId), b = scriptLineIds.indexOf(line.end.lineId);
    if (a < 0 || b < 0) return null;
    return [Math.min(a, b), Math.max(a, b)];
}
function oldTimeOrder(cov: SceneCoverage, scriptLineIds: readonly string[]): string[] {
    const key = (l: CoverageLine) => oldTimeSpan(l, scriptLineIds);
    return [...cov.lines].sort((a, b) => {
        const ka = key(a), kb = key(b);
        if (!ka || !kb) return ka ? -1 : kb ? 1 : a.id < b.id ? -1 : 1;
        return ka[0] - kb[0] || a.start.sentenceIndex - b.start.sentenceIndex || ka[1] - kb[1] || (a.id < b.id ? -1 : 1);
    }).map((l) => l.id);
}

/* ── a fixed, messy fixture: ties, reversed spans, sentences, lines off the script ── */
const IDS = Array.from({ length: 40 }, (_, i) => `ln${i}`);
const SETUPS = [SETUP_1A, SETUP_1B, SETUP_1C];
function makeCov(): SceneCoverage {
    const lines: CoverageLine[] = [];
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let i = 0; i < 60; i++) {
        const a = rnd(44), b = rnd(44);                        // 40..43 = not on the script
        lines.push({
            id: `x${String(rnd(1000)).padStart(3, '0')}_${i}`, sceneId: 'scene-1', setupId: SETUPS[i % 3].id,
            size: (['WS', 'MS', 'CU'] as const)[i % 3],
            start: { lineId: `ln${a}`, sentenceIndex: rnd(3) }, end: { lineId: `ln${b}`, sentenceIndex: rnd(3) },
            status: 'approved',
        });
    }
    return {
        sceneId: 'scene-1', floorPlan: { ...HALL }, setups: SETUPS.map((s) => ({ ...s })), lines,
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
        actorMoves: { [lines[3].id]: { conductor: { x: 25, y: 20, facingDeg: 0 } } },
        actorStarts: { [lines[9].id]: { conductor: { x: 10, y: 10, facingDeg: 90 } } },
        links: { [lines[1].id]: lines[2].id, [lines[2].id]: lines[5].id },
    } as SceneCoverage;
}

function outputs() {
    const cov = makeCov();
    const ids = cov.lines.map((l) => l.id);
    const onScript = timeOrder(cov, IDS).filter((id) => timeSpan(cov.lines.find((l) => l.id === id)!, IDS));
    return {
        timeOrder: timeOrder(cov, IDS),
        timeSpan: cov.lines.map((l) => timeSpan(l, IDS)),
        shotStartState: ids.map((id) => shotStartState(cov, id, IDS)),
        shotsBetween: shotsBetween(cov, onScript[2], onScript[30], IDS),
        linkedTakes: linkedTakes(cov, IDS),
        nextShotOf: ids.map((id) => nextShotOf(cov, id, IDS)),
        continuityNotes: continuityNotes(cov, IDS),
        blockTogether: blockTogetherState(cov, [onScript[5], onScript[4], onScript[6]], IDS),
    };
}

describe('timeSpan / timeOrder: a Map lookup, same answers as before', () => {
    it('timeSpan = the old indexOf version, for every line', () => {
        const cov = makeCov();
        for (const l of cov.lines) expect(timeSpan(l, IDS)).toEqual(oldTimeSpan(l, IDS));
    });
    it('timeOrder = the old comparator, on a messy fixture (and on an empty script)', () => {
        const cov = makeCov();
        expect(timeOrder(cov, IDS)).toEqual(oldTimeOrder(cov, IDS));
        expect(timeOrder(cov, [])).toEqual(oldTimeOrder(cov, []));
        expect(timeOrder(cov, IDS.slice(5, 20))).toEqual(oldTimeOrder(cov, IDS.slice(5, 20)));
    });
    it('everything built on time order gives the outputs recorded from the old code', () => {
        const golden = join(__dirname, 'coverage-time-order-golden.json');
        expect(existsSync(golden)).toBe(true);                    // recorded once, on the old code (02f24831)
        // shot-agrees-words added `offSet` (who is not in the room): nobody here, so it must be empty everywhere
        expect(JSON.parse(JSON.stringify(outputs(), (k, v) => (k === 'offSet' && Array.isArray(v) && !v.length ? undefined : v)))).toEqual(JSON.parse(readFileSync(golden, 'utf8')));
    });
});
