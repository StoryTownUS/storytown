/* Coverage C14: paint lines in the margin, Esc always exits, Ctrl+Z for every change, tighter top.
   - pure: the pen (press → drag → release → size menu), the 5-size table, id-patch
   - actions: the gesture's line lands over the right script lines at the chosen size
   - undo/redo round trips: add line, size change, camera move (+ AD folds into one AD step)
   - page: no "Edit in Write", no "New line over…" bar; tabs share the top row with Simple/Advanced */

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
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    LINE_SIZES, SIMPLE_SIZES, sizeMenu, parseLineSize, parseSimpleSize, framingOfSize, framingColor,
    PEN_IDLE, penStep, penSpan, penMenuRow, penHeld, lineAtY, type PenState, type PenEvent,
} from '@/lib/coverage';
import { escapeCoverage, isEscapeKey } from '@/components/coverage/coverage-escape';
import { diffById, applyPatch } from '@/lib/undo/id-patch';
import {
    __resetCoverageUndo, undoCoverage, redoCoverage, hasCoverageUndo, handleCoverageUndoKey, coverageUndoLabels,
} from '@/lib/undo/coverage-undo';
import { __resetUndoOrder, newestAmong, ALL_UNDO_SYSTEMS, rivalsOf } from '@/lib/undo/undo-order';
import { __resetADSteps, beginADStep, endADStep, undoLastADStep, hasADStep } from '@/lib/undo/ad-step-undo';
import {
    blockScene, drawLine, moveCamera, openSceneCoverage, readSceneCoverage, resizeLine, setLineSize,
} from '@/components/coverage/coverage-actions';
import { addCoverageLine, setCoverageLineSize } from '@/lib/assistant-director/ad-coverage-tools';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The hall waits. MAESTRO raises the baton.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'a2', type: 'action', text: 'The HORNS lift.' },
    { id: 'a3', type: 'action', text: 'The HORNS blare.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. STREET - DAY' },
    { id: 'a4', type: 'action', text: 'Rain on the posters.' },
];
const IDS = ['h1', 'a1', 'c1', 'd1', 'a2', 'a3'];

function fixture(): Project {
    const p = createProject('Klotho');
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    const s2 = createScene('EXT. STREET - DAY', 1); s2.id = 'scene-2';
    p.scenes = [s1, s2];
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: IDS }),
    ];
    return p;
}

const coverage = () => readSceneCoverage('scene-1')!;
const run = (s: PenState, events: PenEvent[]) => events.reduce((st, e) => penStep(st, e).state, s);

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

describe('pure: the size table (ONE table; C15 grew it to the full scale — coverage-c15 pins all 12)', () => {
    it('Advanced shows every size, Simple 4, each its own colour; Simple is cut from the same table', () => {
        expect(sizeMenu('advanced').map((s) => s.framing)).toEqual(expect.arrayContaining(['WS', 'MS', 'MCU', 'CU', 'ECU']));
        expect(sizeMenu('simple').map((s) => s.label)).toEqual(['Wide', 'Medium', 'Close', 'Extreme Close']);
        expect(new Set(LINE_SIZES.map((s) => s.color)).size).toBe(LINE_SIZES.length);
        for (const s of SIMPLE_SIZES) expect(LINE_SIZES.find((x) => x.framing === s.framing)?.color).toBe(s.color);
        expect(framingOfSize('medium-close')).toBe('MCU');
        expect(framingColor('MCU')).not.toBe(framingColor('MS'));
    });
    it('reads sizes the way people say them', () => {
        expect(parseLineSize('close-up')).toBe('close');
        expect(parseLineSize('a close up shot')).toBe('close');
        expect(parseLineSize('Medium Close')).toBe('medium-close');
        expect(parseLineSize('MCU')).toBe('medium-close');
        expect(parseLineSize('extreme close-up')).toBe('extreme-close');
        expect(parseLineSize('banana')).toBeNull();
        expect(parseSimpleSize('Medium Close')).toBeNull();
        expect(parseSimpleSize('Wide')).toBe('wide');
    });
});

describe('pure: the pen in the margin', () => {
    it('press → drag down → the line grows over whole script lines → release opens the menu at the line end', () => {
        let s = run(PEN_IDLE, [{ type: 'down', lineId: 'a1' }]);
        expect(penHeld(s)).toBe(true);
        expect(penSpan(s, IDS)).toEqual({ from: 1, to: 1 });
        s = run(s, [{ type: 'move', lineId: 'd1' }, { type: 'move', lineId: null }, { type: 'move', lineId: 'a2' }]);
        expect(penSpan(s, IDS)).toEqual({ from: 1, to: 4 });
        s = run(s, [{ type: 'up' }]);
        expect(s).toEqual({ kind: 'menu', from: 'a1', to: 'a2' });
        expect(penHeld(s)).toBe(false);
        expect(penMenuRow(s, IDS, () => null)).toBe(4);
    });
    it('dragging UP works too (top → bottom span)', () => {
        const s = run(PEN_IDLE, [{ type: 'down', lineId: 'a2' }, { type: 'move', lineId: 'c1' }, { type: 'up' }]);
        expect(penSpan(s, IDS)).toEqual({ from: 2, to: 4 });
    });
    it('Esc / click away at any point = back to nothing, no line, no resize', () => {
        for (const mid of [
            [{ type: 'down', lineId: 'a1' }],
            [{ type: 'down', lineId: 'a1' }, { type: 'up' }],
            [{ type: 'tick', lineId: 'L', start: 'a1', end: 'd1' }, { type: 'move', lineId: 'a2' }],
            [{ type: 'pick-line', lineId: 'L' }],
        ] as PenEvent[][]) {
            for (const out of ['escape', 'away'] as const) {
                const step = penStep(run(PEN_IDLE, mid), { type: out });
                expect(step.state).toEqual(PEN_IDLE);
                expect(step.resize).toBeUndefined();
            }
        }
    });
    it('end-tick drag → release = a resize to save; the start stays', () => {
        const s = run(PEN_IDLE, [{ type: 'tick', lineId: 'L1', start: 'a1', end: 'c1' }, { type: 'move', lineId: 'a3' }]);
        expect(penSpan(s, IDS)).toEqual({ from: 1, to: 5 });
        expect(penStep(s, { type: 'up' })).toEqual({ state: PEN_IDLE, resize: { lineId: 'L1', toLineId: 'a3' } });
    });
    it('click on a line → its menu sits at that line\'s end', () => {
        const s = run(PEN_IDLE, [{ type: 'pick-line', lineId: 'L1' }]);
        expect(penMenuRow(s, IDS, (id) => (id === 'L1' ? { from: 1, to: 3 } : null))).toBe(3);
    });
});

describe('pure: id-patch (undo puts back only what the step changed)', () => {
    it('rows by id: a later change elsewhere survives the undo', () => {
        const before = { rows: [{ id: 'a', v: 1 }, { id: 'b', v: 1 }] };
        const after = { rows: [{ id: 'a', v: 2 }, { id: 'b', v: 1 }, { id: 'c', v: 1 }] };
        const ops = diffById(before, after);
        const later = { rows: [{ id: 'b', v: 9 }, { id: 'a', v: 2 }, { id: 'c', v: 1 }] };
        expect(applyPatch(later, ops, 'undo').value).toEqual({ rows: [{ id: 'b', v: 9 }, { id: 'a', v: 1 }] });
        expect(applyPatch(applyPatch(later, ops, 'undo').value, ops, 'redo').value.rows.map((r) => r.id).sort()).toEqual(['a', 'b', 'c']);
    });
    it('a removed row comes back at its place', () => {
        const before = { rows: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
        const ops = diffById(before, { rows: [{ id: 'a' }, { id: 'c' }] });
        expect(applyPatch({ rows: [{ id: 'a' }, { id: 'c' }] }, ops, 'undo').value).toEqual(before);
    });
    it('nothing changed = no ops', () => { expect(diffById({ a: [1, 2] }, { a: [1, 2] })).toEqual([]); });
});

describe('the gesture → the same drawLine → a line over the right script lines with the chosen size', () => {
    it('drag a1 → a2, release, pick Medium Close: one solid MCU line over a1..a2', () => {
        openSceneCoverage('scene-1');
        const s = run(PEN_IDLE, [{ type: 'down', lineId: 'a1' }, { type: 'move', lineId: 'a2' }, { type: 'up' }]);
        expect(s.kind).toBe('menu');
        if (s.kind !== 'menu') return;
        const { line } = drawLine({ sceneId: 'scene-1', fromLineId: s.from, toLineId: s.to, size: 'medium-close' });
        expect(line.size).toBe('MCU');
        expect(line.start.lineId).toBe('a1');
        expect(line.end.lineId).toBe('a2');
        const setup = coverage().setups.find((x) => x.id === line.setupId)!;
        expect(setup.lineIds).toEqual(['a1', 'c1', 'd1', 'a2']);
    });
    it('Esc after release makes NO line', () => {
        openSceneCoverage('scene-1');
        const n = coverage().lines.length;
        const s = run(PEN_IDLE, [{ type: 'down', lineId: 'a1' }, { type: 'move', lineId: 'a2' }, { type: 'up' }, { type: 'escape' }]);
        expect(s).toEqual(PEN_IDLE);
        expect(coverage().lines.length).toBe(n);
    });
    it('resizeLine moves only the end; setLineSize changes the size and colour', () => {
        openSceneCoverage('scene-1');
        const { line } = drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'c1', size: 'wide' });
        const longer = resizeLine('scene-1', line.id, 'a3');
        expect([longer.start.lineId, longer.end.lineId]).toEqual(['a1', 'a3']);
        expect(setLineSize('scene-1', line.id, 'close').size).toBe('CU');
        expect(() => setLineSize('scene-1', 'nope', 'close')).toThrow(/not in/);
    });
});

describe('Ctrl+Z / Ctrl+Shift+Z: every Coverage change is one step', () => {
    const key = (over: Partial<KeyboardEventInit> & { key: string }) => {
        const e = { ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: null, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn(), ...over };
        return e as unknown as KeyboardEvent;
    };

    it('add a line → undo → gone → redo → back (same id)', () => {
        openSceneCoverage('scene-1');
        const n = coverage().lines.length;
        expect(hasCoverageUndo()).toBe(false); // the automatic first open is not a step
        const { line } = drawLine({ sceneId: 'scene-1', fromLineId: 'a2', toLineId: 'a3', size: 'close' });
        expect(newestAmong(ALL_UNDO_SYSTEMS)).toBe('coverage');
        expect(coverageUndoLabels().undo).toBe('Add a line');
        expect(undoCoverage().ok).toBe(true);
        expect(coverage().lines.length).toBe(n);
        expect(coverage().setups.some((s) => s.id === line.setupId)).toBe(false);
        expect(redoCoverage().ok).toBe(true);
        expect(coverage().lines.find((l) => l.id === line.id)?.size).toBe('CU');
    });

    it('a size change → undo → old size → redo → new size', () => {
        openSceneCoverage('scene-1');
        const { line } = drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a2', size: 'wide' });
        setLineSize('scene-1', line.id, 'extreme-close');
        undoCoverage();
        expect(coverage().lines.find((l) => l.id === line.id)?.size).toBe('WS');
        redoCoverage();
        expect(coverage().lines.find((l) => l.id === line.id)?.size).toBe('ECU');
        undoCoverage(); undoCoverage();
        expect(coverage().lines.some((l) => l.id === line.id)).toBe(false);
    });

    it('a camera move → Ctrl+Z puts it back → Ctrl+Shift+Z moves it again (the keys)', () => {
        openSceneCoverage('scene-1');
        blockScene('scene-1'); // automatic: not a step
        expect(hasCoverageUndo()).toBe(false);
        const cam = coverage().setups[0];
        const was = { x: cam.x, y: cam.y };
        moveCamera('scene-1', cam.id, { x: was.x + 0.5, y: was.y });
        const notes: string[] = [];
        expect(handleCoverageUndoKey(key({ key: 'z' }), (r) => notes.push(r.message))).toBe(true);
        expect(coverage().setups.find((s) => s.id === cam.id)).toMatchObject(was);
        expect(handleCoverageUndoKey(key({ key: 'Z', shiftKey: true }), (r) => notes.push(r.message))).toBe(true);
        expect(coverage().setups.find((s) => s.id === cam.id)!.x).toBeCloseTo(was.x + 0.5);
        expect(notes).toEqual(['Undid "Move a camera" in Coverage.', 'Redid "Move a camera" in Coverage.']);
    });

    it('the keys stay away from typing places and from a newer step of another system', () => {
        openSceneCoverage('scene-1');
        drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a1', size: 'wide' });
        expect(handleCoverageUndoKey(key({ key: 'z', target: { tagName: 'INPUT' } as never }), () => {})).toBe(false);
        expect(rivalsOf('coverage')).not.toContain('coverage');
        expect(handleCoverageUndoKey(key({ key: 'a' }), () => {})).toBe(false);
    });

    it('an AD move folds into ONE AD step (no second coverage step)', async () => {
        openSceneCoverage('scene-1');
        beginADStep('Add a line');
        const r = await addCoverageLine.run({ scene: 'scene-1', fromLineId: 'a2', toLineId: 'a3', size: 'close-up' });
        endADStep();
        expect(r.ok).toBe(true);
        expect(hasCoverageUndo()).toBe(false);
        expect(hasADStep()).toBe(true);
        expect(newestAmong(ALL_UNDO_SYSTEMS)).toBe('ad');
        const added = coverage().lines.filter((l) => l.start.lineId === 'a2' && l.size === 'CU');
        expect(added.length).toBe(1);
        expect(undoLastADStep().ok).toBe(true);
        expect(coverage().lines.filter((l) => l.start.lineId === 'a2' && l.size === 'CU').length).toBe(0);
    });

    it('the AD changes a size through the same setLineSize (and the hand undo works on it)', async () => {
        openSceneCoverage('scene-1');
        const { line, setupLabel } = drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a2', size: 'wide' });
        const r = await setCoverageLineSize.run({ scene: 'scene-1', line: setupLabel, size: 'Medium Close' });
        expect(r.ok).toBe(true);
        expect(coverage().lines.find((l) => l.id === line.id)?.size).toBe('MCU');
        undoCoverage();
        expect(coverage().lines.find((l) => l.id === line.id)?.size).toBe('WS');
    });
});

describe('Esc always gets out, never deletes', () => {
    it('Esc ends the pen, drops the selected line and clears the stuck text selection — the project is untouched', () => {
        openSceneCoverage('scene-1');
        drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a2', size: 'wide' });
        const before = JSON.stringify(useProjectStore.getState().project);
        const calls: string[] = [];
        escapeCoverage({
            endPen: () => calls.push('pen'), clearSelection: () => calls.push('selected'),
            textSelection: { removeAllRanges: () => calls.push('text') },
        });
        expect(calls).toEqual(['pen', 'selected', 'text']);
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);
        expect(isEscapeKey({ key: 'Escape', ctrlKey: false, metaKey: false, altKey: false })).toBe(true);
        expect(isEscapeKey({ key: 'Escape', ctrlKey: true, metaKey: false, altKey: false })).toBe(false);
    });
    it('the pointer y picks a whole script line (above the first = first, below the last = last, a gap = nearer)', () => {
        const rows = [{ id: 'a', top: 0, bottom: 20 }, { id: 'b', top: 30, bottom: 50 }];
        expect(lineAtY(rows, 10)).toBe('a');
        expect(lineAtY(rows, -50)).toBe('a');
        expect(lineAtY(rows, 27)).toBe('b');
        expect(lineAtY(rows, 999)).toBe('b');
        expect(lineAtY([], 5)).toBeNull();
    });
});

describe('page: tighter top, the pen lane, Esc', () => {
    const page = () => renderToStaticMarkup(
        <CoverageWorkspace
            initialSceneId="scene-1"
            project={useProjectStore.getState().project}
            lines={LINES}
            isHydrated
            hoveredShotId={null}
            shotSpans={new Map()}
        />,
    );
    it('no "Edit in Write", no "New line over…" bar; the tabs share the top row with Simple/Advanced and the undo arrows', () => {
        openSceneCoverage('scene-1');
        const h = page();
        expect(h).not.toContain('Edit in Write');
        expect(h).not.toContain('New line over');
        expect(h).toMatch(/data-coverage-tabs-row[^>]*>[\s\S]*Shots/);
        expect(h).not.toContain("data-coverage-advanced-switch");   // t_0f8c7b74: no Simple/Advanced
        expect(h).not.toContain('data-coverage-undo');   // owner 2026-12-04: Ctrl+Z / Ctrl+Shift+Z only, no arrows
        expect(h).not.toContain('data-coverage-redo');
    });
    it('the margin is a drawing lane that never selects text', () => {
        openSceneCoverage('scene-1');
        const h = page();
        expect(h).toContain('data-coverage-pen-lane');
        expect(h).toMatch(/data-coverage-pen-lane[^>]*style="[^"]*user-select:none/);
        expect(h).toMatch(/data-coverage-pen-lane[^>]*style="[^"]*touch-action:none/);
    });
});
