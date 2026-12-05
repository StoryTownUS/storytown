/* STEP 2 — Coverage screen clean-up (cards/step2-screen-cleanup.md, items 6–11; COVERAGE-PLAN.md §1b).
   6  an old margin-only line that DUPLICATES a shot joins it (same lines as a shot with no margin line → that
      shot; fully inside a shot's lines → that shot) — no new row; STEP 1 data (an untouched 1T row) settles too;
      Ctrl+Z of the next change never brings the duplicate back
   7  delete works: row ×, Delete key, menu, AD — one function; Ctrl+Z brings it back; Esc never deletes
   8  the row's right-click menu: Size ▸, In frame ▸, Move ▸, Link to next shot, Show on script, Duplicate,
      Delete — each the same action as its button / AD door; the browser menu never shows on a row
   9  no "not on the script yet" line above the script, no floating badge; a shot with no line says "no lines"
      inside its own row
   10 the side of a row = only its name (+ "suggested"): no "WIDE · SINGLE", no "✎ Shot" */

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
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { applyMarginJoins, marginJoins, staleMarginRows, isUntouchedCoverageRow, type SceneCoverage } from '@/lib/coverage';
import { __resetCoverageUndo, undoCoverage, redoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage, drawLine } from '@/components/coverage/coverage-actions';
import { deleteShot as deleteShotAction, duplicateShot as duplicateShotAction } from '@/components/coverage/shot-row-actions';
import { shotRowMenuItems } from '@/components/coverage/ShotRowMenu';
import { deleteShot as adDeleteShot, duplicateShot as adDuplicateShot } from '@/lib/assistant-director/ad-coverage-tools';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'A marvelous array of instruments.' },
    { id: 'a3', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const IDS = LINES.map((l) => l.id);
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const NONE = { lineId: '', sentenceIndex: 0 };

/** Klotho after the directing engine: 1A = the "Establish" shot, 1B on a1, 1C on a2–a3. Coverage: 1A's
 *  placeholder (not on the script), plus the two OLD margin-only lines — "T" on a1–a3 (= 1A) and "U" on a2
 *  (inside 1C).
 *  2026-10-30 (Film Rule −1, t_a57584dd): 1A used to have NO line ids and cover the heading by a fallback, with
 *  T on the heading. That fallback is gone (a heading is never a shot); the engine now gives the establishing
 *  shot real lines (a1–a3), and T is the old line on those same lines. */
function klotho(): Project {
    const p = createProject('Klotho');
    const s = createScene('INT. KLOTHO HALL - NIGHT', 0);
    s.id = 'scene-k';
    p.scenes = [s];
    p.shotRows = [
        createShotRow('scene-k', 2, 'The horns and the array', { id: 'shot-c', shotFraming: 'MS', sourceLineIds: ['a2', 'a3'] }),
        createShotRow('scene-k', 0, 'Establish INT. KLOTHO HALL - NIGHT', { id: 'shot-a', shotFraming: 'WS', shotFunction: 'establishing', sourceLineIds: ['a1', 'a2', 'a3'] } as never),
        createShotRow('scene-k', 1, 'The conductor', { id: 'shot-b', shotFraming: 'MCU', sourceLineIds: ['a1'] }),
    ];
    p.coverage = { 'scene-k': {
        sceneId: 'scene-k',
        floorPlan: { id: 'plan-k', walls: [], actors: [] },
        actorPositions: {},
        setups: [
            { id: 'setup-shot-a', label: '', x: 0, y: 0, aim: { x: 0, y: 1 }, subjectIds: [], lineIds: [], order: 0 },
            { id: 'setup-shot-b', label: '', x: 0, y: 0, aim: { x: 0, y: 1 }, subjectIds: [], lineIds: ['a1'], order: 1 },
            { id: 'setup-t', label: '', x: 3, y: 4, aim: { x: 0, y: 1 }, subjectIds: [], lineIds: ['a1', 'a2', 'a3'], order: 2 },
            { id: 'setup-u', label: '', x: 5, y: 6, aim: { x: 0, y: 1 }, subjectIds: [], lineIds: ['a2'], order: 3 },
        ],
        lines: [
            { id: 'line-a', sceneId: 'scene-k', setupId: 'setup-shot-a', size: 'WS', start: NONE, end: NONE, status: 'approved', shotId: 'shot-a' },
            { id: 'line-b', sceneId: 'scene-k', setupId: 'setup-shot-b', size: 'MCU', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-b' },
            { id: 'line-t', sceneId: 'scene-k', setupId: 'setup-t', size: 'WS', start: at('a1'), end: at('a3'), status: 'proposed' },
            { id: 'line-u', sceneId: 'scene-k', setupId: 'setup-u', size: 'CU', start: at('a2'), end: at('a2'), status: 'proposed' },
        ],
        cameraMoves: { 'line-t': { start: { x: 3, y: 4, aim: { x: 0, y: 1 } }, end: { x: 4, y: 4, aim: { x: 0, y: 1 } }, path: 'straight' } },
    } as SceneCoverage };
    return p;
}

const project = () => useProjectStore.getState().project!;
const cov = () => readSceneCoverage('scene-k')!;
const lineOf = (id: string) => cov().lines.find((l) => l.id === id);
const sceneRows = () => project().shotRows.filter((r) => r.sceneId === 'scene-k').sort((a, b) => a.order - b.order);
const page = () => {
    const init = useProjectStore.getInitialState();
    const was = init.project;
    Object.assign(init, { project: project() });
    try {
        return renderToStaticMarkup(
            <CoverageWorkspace initialSceneId="scene-k" project={project()} lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} />,
        );
    } finally { Object.assign(init, { project: was }); }
};

/** Open a project AND its screenplay (opening a new project resets the screenplay store). */
function useProject(p: Project) {
    useProjectStore.setState({ project: p });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
}

beforeEach(() => {
    useProject(klotho());
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

describe('6. a margin line that duplicates a shot JOINS it — no new row', () => {
    it('pure: T (same lines as 1A, the heading shot) → 1A; U (inside 1C) → 1C; 1A\'s placeholder goes', () => {
        const c = klotho().coverage!['scene-k'];
        const joins = marginJoins(c, klotho().shotRows, IDS);
        expect(joins).toEqual([
            { lineId: 'line-t', shotId: 'shot-a', kind: 'same', dropLineIds: ['line-a'] },
            { lineId: 'line-u', shotId: 'shot-c', kind: 'inside', dropLineIds: [] },
        ]);
        const after = applyMarginJoins(c, joins);
        expect(after.lines.map((l) => [l.id, l.shotId])).toEqual([['line-b', 'shot-b'], ['line-t', 'shot-a'], ['line-u', 'shot-c']]);
        expect(after.setups.map((s) => s.id)).not.toContain('setup-shot-a');      // left holding no line
        expect(after.cameraMoves?.['line-t']).toBeDefined();                       // the joined line keeps its move
        // no script lines = no guessing
        expect(marginJoins(c, klotho().shotRows, null)).toEqual([]);
        // Film Rule −1: an old line on the heading only never joins an establishing shot with no lines
        // (no heading fallback — that join put 1A's line on the heading, Maya 1F)
        const bare = klotho().shotRows.map((r) => (r.id === 'shot-a' ? { ...r, sourceLineIds: [] } : r));
        const onHeading = { ...c, lines: c.lines.map((l) => (l.id === 'line-t' ? { ...l, start: at('h1'), end: at('h1') } : l)) };
        expect(marginJoins(onHeading, bare, IDS).map((j) => j.lineId)).toEqual(['line-u']);
    });
    it('on open: the list reads 1A 1B 1C (no 1T / 1U), 1A is on the script, nothing renamed or reordered', () => {
        openSceneCoverage('scene-k');
        expect(sceneRows().map((r) => r.id)).toEqual(['shot-a', 'shot-b', 'shot-c']);
        expect(lineOf('line-t')?.shotId).toBe('shot-a');
        expect(lineOf('line-u')?.shotId).toBe('shot-c');
        expect(lineOf('line-a')).toBeUndefined();
        const html = page();
        expect(html).not.toMatch(/>1D</);
        expect(html).not.toContain('not on the script yet');
    });
    it('a fresh line drawn INSIDE a shot is a NEW shot (joins happen only for old margin-only lines on open)', () => {
        openSceneCoverage('scene-k');
        const before = sceneRows().length;
        drawLine({ sceneId: 'scene-k', fromLineId: 'a3', toLineId: 'a3', size: 'CU' });
        expect(sceneRows().length).toBe(before + 1);
    });
    it('the open-time join is not an undo step: Ctrl+Z of the next change never brings 1T back', () => {
        drawLine({ sceneId: 'scene-k', fromLineId: 'd1', toLineId: 'd1', size: 'MS' });   // opens the scene inside the step
        expect(sceneRows().length).toBe(4);
        const r = undoCoverage();
        expect(r.ok).toBe(true);
        expect(sceneRows().map((x) => x.id)).toEqual(['shot-a', 'shot-b', 'shot-c']);
        expect(lineOf('line-t')?.shotId).toBe('shot-a');
        expect(lineOf('line-u')?.shotId).toBe('shot-c');
    });
    it('STEP 1 data: an untouched row made for T ("1D") is dropped and T joins 1A; a touched row stays', () => {
        const p = klotho();
        const made = createShotRow('scene-k', 3, 'Wide', { id: 'shot-t', shotFraming: 'WS', sourceLineIds: ['a1', 'a2', 'a3'], source: 'user' });
        made.createdAt = made.updatedAt = Date.UTC(2026, 9, 20);   // STEP 1 data = made before STEP 1b (H-RUN-23)
        p.shotRows.push(made);
        p.coverage!['scene-k'].lines.find((l) => l.id === 'line-t')!.shotId = 'shot-t';
        expect(isUntouchedCoverageRow(made, 'Wide')).toBe(true);
        const stale = staleMarginRows(p.coverage!['scene-k'], p.shotRows, IDS, (r) => isUntouchedCoverageRow(r, 'Wide'));
        expect(stale.dropRowIds).toEqual(['shot-t']);
        useProject(p);
        openSceneCoverage('scene-k');
        expect(sceneRows().map((r) => r.id)).toEqual(['shot-a', 'shot-b', 'shot-c']);
        expect(lineOf('line-t')?.shotId).toBe('shot-a');

        // touched (the director gave it a prompt) → never dropped
        const q = klotho();
        q.shotRows.push({ ...made, prompt: 'my words' });
        q.coverage!['scene-k'].lines.find((l) => l.id === 'line-t')!.shotId = 'shot-t';
        useProject(q);
        openSceneCoverage('scene-k');
        expect(sceneRows().map((r) => r.id)).toContain('shot-t');
    });
});

describe('7. delete works — one function for ×, Delete key, menu and AD; Ctrl+Z brings it back', () => {
    it('deleteShot takes the row AND its margin line (so opening Coverage does not bring it back); undo restores both', () => {
        openSceneCoverage('scene-k');
        deleteShotAction('shot-c', { keepMedia: true });
        expect(sceneRows().map((r) => r.id)).toEqual(['shot-a', 'shot-b']);
        expect(lineOf('line-u')).toBeUndefined();
        openSceneCoverage('scene-k');
        expect(sceneRows().map((r) => r.id)).toEqual(['shot-a', 'shot-b']);   // not resurrected
        expect(undoCoverage().ok).toBe(true);
        expect(sceneRows().map((r) => r.id)).toEqual(['shot-a', 'shot-b', 'shot-c']);
        expect(lineOf('line-u')?.shotId).toBe('shot-c');
        expect(redoCoverage().ok).toBe(true);
        expect(sceneRows().map((r) => r.id)).toEqual(['shot-a', 'shot-b']);
    });
    it('the AD door calls the same delete (asks first) and is undoable', async () => {
        openSceneCoverage('scene-k');
        expect(adDeleteShot.destroys?.({ shot: '1B' })).toMatch(/Delete shot 1B/);
        const r = await adDeleteShot.run({ shot: '1B' });
        expect(r.ok).toBe(true);
        expect(sceneRows().map((x) => x.id)).toEqual(['shot-a', 'shot-c']);
        expect(lineOf('line-b')).toBeUndefined();
        undoCoverage();
        expect(sceneRows().map((x) => x.id)).toEqual(['shot-a', 'shot-b', 'shot-c']);
    });
    it('the row: × and the Delete key both call the list\'s delete; Esc never deletes', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/ShotListPanel.tsx'), 'utf8');
        expect(src).toMatch(/data-shot-delete=\{shot\.id\}/);
        expect(src).toMatch(/e\.key !== 'Delete'[^\n]*\n\s*e\.preventDefault\(\);\n\s*onDelete\(shot\.id\)/);
        expect(src).not.toMatch(/Escape'[^\n]*onDelete/);
        // the list's delete is THE deleteShot (no second path)
        expect(src).toMatch(/const handleDeleteShot = useCallback\(\(id: string\) => \{[\s\S]{0,300}deleteShot\(id/);
    });
});

describe('8. the right-click menu on a shot row — same actions as the buttons and the AD', () => {
    it('items in order (t_d80c22d5: Lens first; t_0f8c7b74: In frame always), Lens/Size/Move open their choices', () => {
        openSceneCoverage('scene-k');
        const items = shotRowMenuItems(sceneRows()[1], { showOnScript: () => {} });
        expect(items.map((i) => i.label)).toEqual(['Lens ▸', 'Size ▸', 'In frame ▸', 'Move ▸', 'Link to next shot', 'Show on script', 'Duplicate', 'Delete']);
        expect(items.find((i) => i.id === 'size')!.choices?.find((c) => c.on)?.value).toBe('MCU');
        expect(items.map((i) => i.id).slice(0, 4)).toEqual(['lens', 'size', 'inFrame', 'move']);
        expect(items.find((i) => i.id === 'delete')?.danger).toBe(true);
    });
    it('Size ▸ = setShotCamera (the camera card\'s pull-down): writes the shot row; one Ctrl+Z', () => {
        openSceneCoverage('scene-k');
        const items = shotRowMenuItems(sceneRows()[1], { showOnScript: () => {} });
        items.find((i) => i.id === 'size')!.run('CU');
        expect(sceneRows()[1].shotFraming).toBe('CU');
        undoCoverage();
        expect(sceneRows()[1].shotFraming).toBe('MCU');
    });
    it('Duplicate = duplicateShot (the AD door): a copy right after it, undoable', async () => {
        openSceneCoverage('scene-k');
        const items = shotRowMenuItems(sceneRows()[1], { showOnScript: () => {} });
        items.find((i) => i.id === 'duplicate')!.run();
        const rows = sceneRows();
        expect(rows.length).toBe(4);
        expect(rows[2].action).toBe('The conductor');
        expect(rows[2].sourceLineIds).toEqual(['a1']);
        expect(rows.map((r) => r.id).slice(0, 2)).toEqual(['shot-a', 'shot-b']);
        undoCoverage();
        expect(sceneRows().map((r) => r.id)).toEqual(['shot-a', 'shot-b', 'shot-c']);
        const r = await adDuplicateShot.run({ shot: '1C' });
        expect(r.ok).toBe(true);
        expect(sceneRows().length).toBe(4);
        expect(duplicateShotAction).toBeTypeOf('function');
    });
    it('Delete uses the list\'s own door when given (the row ×), else deleteShot; Show on script = the row click', () => {
        openSceneCoverage('scene-k');
        const seen: string[] = [];
        let shown = 0;
        const items = shotRowMenuItems(sceneRows()[2], { showOnScript: () => { shown++; }, remove: (id) => seen.push(id) });
        items.find((i) => i.id === 'delete')!.run();
        items.find((i) => i.id === 'showOnScript')!.run();
        expect(seen).toEqual(['shot-c']);
        expect(shown).toBe(1);
        const plain = shotRowMenuItems(sceneRows()[2], { showOnScript: () => {} });
        plain.find((i) => i.id === 'delete')!.run();
        expect(sceneRows().map((r) => r.id)).toEqual(['shot-a', 'shot-b']);
    });
    it('Link to next shot needs a margin line — says so in plain words', () => {
        const p = klotho();
        p.coverage!['scene-k'].lines = p.coverage!['scene-k'].lines.filter((l) => l.id !== 'line-b');
        useProject(p);
        const items = shotRowMenuItems(p.shotRows.find((r) => r.id === 'shot-b')!, { showOnScript: () => {} });
        expect(() => items.find((i) => i.id === 'linkNext')!.run()).toThrow(/no line on the script yet/);
    });
    it('every shot row stops the browser menu and opens the app menu (the app\'s menu rows, .st-menu)', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/ShotListPanel.tsx'), 'utf8');
        expect(src).toMatch(/onContextMenu=\{\(e\) => \{ e\.preventDefault\(\);[^\n]*setMenuAt/);
        const menu = readFileSync(join(process.cwd(), 'src/components/coverage/ShotRowMenu.tsx'), 'utf8');
        expect(menu).toMatch(/from '@\/components\/vpb\/ltx\/menu-rows'/);
        expect(menu).toMatch(/className="st-menu /);
        const st = readFileSync(join(process.cwd(), 'src/components/vpb/ltx/StoryTownMenuItems.tsx'), 'utf8');
        expect(st).toMatch(/from '\.\/menu-rows'/);   // one copy of the rows
    });
});

describe('9–10. the page: no floating "not on the script yet"; side = name only', () => {
    it('no "not on the script yet" anywhere; a shot with no line says "no lines" inside its row', () => {
        const p = klotho();
        p.coverage!['scene-k'].lines = p.coverage!['scene-k'].lines.filter((l) => l.id === 'line-b');
        useProject(p);
        const html = page();
        expect(html).not.toContain('not on the script yet');
        expect(html).not.toContain('shot-tl-oos');
        const rowA = html.slice(html.indexOf('data-shot-row="shot-a"'), html.indexOf('data-shot-row="shot-b"'));
        expect(rowA).toContain('no lines');
        expect(rowA).toContain('shot-tl-note');
        const rowB = html.slice(html.indexOf('data-shot-row="shot-b"'), html.indexOf('data-shot-row="shot-c"'));
        expect(rowB).not.toContain('no lines');
    });
    it('no "WIDE · SINGLE" side text, no ✎, no "Shot" placeholder — just the name', () => {
        const p = klotho();
        p.shotRows.push(createShotRow('scene-k', 3, 'Shot', { id: 'shot-d', source: 'user', sourceLineIds: ['d1'] }));
        p.coverage!['scene-k'].lines.push({ id: 'line-d', sceneId: 'scene-k', setupId: 'setup-u', start: at('d1'), end: at('d1'), status: 'proposed', shotId: 'shot-d' } as never);
        useProject(p);
        const html = page();
        // on the row itself (hover titles aside): no "Wide · single" side words
        const shown = html.replace(/ title="[^"]*"/g, '');
        expect(shown).not.toMatch(/Wide · single|Medium · single|Medium Close-Up · single/i);
        expect(html).not.toContain('✎');
        expect(html).not.toMatch(/>Shot</);
        expect(html).not.toContain('data-shot-on');
        const rowD = html.slice(html.indexOf('data-shot-row="shot-d"'));
        expect(rowD).toContain('Again.');      // its own script words instead of "Shot"
        expect(rowD).not.toContain('suggested'); // owner 2026-12-04: an old 'proposed' line is just a shot
    });
});

describe('1–3, 11. the panel: rows hold their own card, soft edge, fits 1536 × 864 with the AD open', () => {
    const css = () => readFileSync(join(process.cwd(), 'src/components/ShotListPanel.css'), 'utf8');
    it('1/11: the opened settings stay INSIDE the row under its text (same width), clipped; notes are in the row, never absolute', () => {
        const c = css();
        expect(c).toMatch(/\.shot-timeline-item\[data-shot-id\] > \.shot-tl-camera-slot \{ grid-column: 3 \/ -1;/);
        expect(c).toMatch(/\.shot-tl-camera-slot \{[^}]*overflow: hidden/);
        expect(c).toMatch(/\.shot-tl-note \{ display: block;/);
        expect(c).not.toMatch(/\.shot-tl-note \{[^}]*position: absolute/);
        // labels and pull-downs in one tidy column
        expect(c).toMatch(/\.shot-tl-camera-slot \.camera-card-row \{ display: grid; grid-template-columns: 64px minmax\(0, 1fr\)/);
        // the open row is lit; another shot's tag moves the card (the card ignores only its OWN trigger)
        expect(c).toMatch(/\.shot-timeline-item\.is-camera-open \{/);
        const card = readFileSync(join(process.cwd(), 'src/components/coverage/CameraCard.tsx'), 'utf8');
        expect(card).toContain('[data-camera-card-trigger="${CSS.escape(shot.id)}"]');
    });
    it('2: the edge beside the diagram is the soft panel-line colour', () => {
        const h = renderToStaticMarkup(<CoverageWorkspace initialSceneId="scene-k" project={project()} lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} initialBlocking />);
        const box = h.match(/<div class="[^"]*"[^>]*data-coverage-blocking-diagram=""/)?.[0] ?? '';
        expect(box).toContain('border-border/40');
        expect(box).not.toMatch(/border-color:\s*(#fff|white)/i);
    });
    it('3: AD open at 1536 × 864 — diagram ≥ 360 px and shot text ≥ 180 px', async () => {
        const L = await import('@/lib/coverage');
        for (const row of [1536 - 420, 1536 - 520]) {
            const lay = L.coveragePanelLayout(row, L.BLOCKING_SPLIT_W, true, { minPanelW: L.BLOCKING_DIAGRAM_MIN_W, minScriptScale: L.BLOCKING_SCRIPT_MIN_SCALE });
            const split = L.blockingSplitLayout(lay.panelW);
            expect(split.diagramW, `${row}`).toBeGreaterThanOrEqual(360);
            expect(split.textW, `${row}`).toBeGreaterThanOrEqual(180);
        }
    });
});
