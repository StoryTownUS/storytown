/* STEP 2b — Coverage gets Write's bottom bar + Write's script right-click (cards/step2b-bottom-bar-and-script-menu.md).
   1 the bottom bar is ONE component (ScriptBottomBar) used by Write AND Coverage
   2 Coverage's top strip is gone: scene picker · Cover this scene · N of M decided · Approve all · ↶ ↷ live in the bar
   3 the script right-click is ONE component (ScriptContextMenu) with the SAME actions: "Mark as" from Coverage saves
     the same breakdown item as from Write; breakdown colours show on Coverage's script while "Breakdown on"
   4 Create Shot from Coverage's script = Write's Create Shot (one new row in the ONE shot list, next free name) */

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
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { shotListNames, scriptSegments } from '@/lib/coverage';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import { markBreakdownWords, createShotFromWords, type WordSelection } from '@/components/screenplay/script-menu-actions';
import { filmCheckLabel } from '@/components/screenplay/ScriptBottomBar';
import StatusBar from '@/components/screenplay/StatusBar';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'A marvelous array of instruments.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];

function klotho(): Project {
    const p = createProject('Klotho');
    const s = createScene('INT. KLOTHO HALL - NIGHT', 0);
    s.id = 'scene-k';
    p.scenes = [s];
    p.shotRows = [
        createShotRow('scene-k', 0, 'The conductor', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['a1'] }),
        createShotRow('scene-k', 1, 'The array', { id: 'shot-b', shotFraming: 'MS', sourceLineIds: ['a2'] }),
    ];
    return p;
}
const project = () => useProjectStore.getState().project!;
function useProject(p: Project) {
    useProjectStore.setState({ project: p });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
}
const page = () => {
    // SSR reads each store's INITIAL state — put the test's state there for the render.
    const stores = [useProjectStore, useEditorPrefsStore] as unknown as { getInitialState: () => object; getState: () => object }[];
    const saved = stores.map((s) => ({ ...s.getInitialState() }));
    stores.forEach((s) => Object.assign(s.getInitialState(), s.getState()));
    try {
        return renderToStaticMarkup(
            <CoverageWorkspace initialSceneId="scene-k" project={project()} lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} />,
        );
    } finally { stores.forEach((s, i) => Object.assign(s.getInitialState(), saved[i])); }
};
/** "baton" in a1 (the words Write and Coverage both select). */
const BATON: WordSelection = { startIdx: 1, startOffset: 25, endIdx: 1, endOffset: 31 };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const marks = () => {
    const p = project();
    return p.concepts?.find((c) => c.id === p.selectedConceptId)?.screenplayDoc?.breakdownMarks ?? [];
};

beforeEach(() => {
    useProject(klotho());
    useEditorPrefsStore.setState({ showBreakdown: false });
});

describe('1. ONE bottom bar on both pages', () => {
    it('Write and Coverage both render ScriptBottomBar; Write no longer builds its own', () => {
        const write = src('src/components/ScreenplayEditor.tsx');
        const coverage = src('src/components/coverage/CoveragePage.tsx');
        for (const s of [write, coverage]) {
            expect(s).toMatch(/import ScriptBottomBar from '@\/components\/screenplay\/ScriptBottomBar'/);
            expect(s).toMatch(/<ScriptBottomBar\b/);
        }
        expect(write).not.toMatch(/className=\{`spe-breakdown-toggle/);   // moved into the shared bar
        expect(write).not.toMatch(/<StatusBar\b/);
    });
    it('Coverage shows the bar: Breakdown, Film Check — and NO undo/redo, Saved label or zoom (owner 2026-12-04)', () => {
        const html = page();
        const bar = html.slice(html.indexOf('data-script-bottom-bar'));
        expect(bar).toContain('Breakdown off');
        expect(bar).toContain('Film Check');
        expect(bar).toContain('1 of 1');            // scene 1 of 1
        // the app already has them: header zoom, Ctrl+Z / Ctrl+Shift+Z, automatic saving
        for (const gone of ['spe-statusbar-zoom', 'spe-statusbar-saved', 'Unsaved', 'Saved ', 'data-coverage-undo', 'data-coverage-redo', '↶', '↷', '%</span>']) expect(bar).not.toContain(gone);
        expect(src('src/components/coverage/CoveragePage.tsx')).not.toMatch(/useZoom|onZoomIn|coverageUndoDoor/);
    });
    it('Write\'s bar is unchanged: Saved label and − 100% + zoom', () => {
        const html = renderToStaticMarkup(<StatusBar pageCount={3} currentScene="INT. HALL" isDirty={false} lastSavedLabel="10:00" totalWords={12}
            zoom={100} onZoomIn={() => {}} onZoomOut={() => {}} onZoomReset={() => {}} isLight={false} />);
        expect(html).toContain('Saved 10:00');
        expect(html).toContain('spe-statusbar-zoom');
        expect(html).toContain('100%');
        expect(src('src/components/ScreenplayEditor.tsx')).toMatch(/onZoomIn/);
    });
    it('never overlaps: the scene picker shrinks first, the tools after, the right side never; the rest is cut', () => {
        const css = src('src/styles/screenplay.css');
        const rule = (sel: string) => [...css.matchAll(new RegExp(`(?:^|\\n)${sel.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join(' '); // every block for it
        expect(rule('.spe-statusbar-row .spe-statusbar')).toMatch(/min-width: 0/);
        expect(rule('.spe-statusbar-left')).toMatch(/flex: 0 1000 auto; min-width: 0; overflow: hidden/);
        expect(rule('.spe-statusbar-center')).toMatch(/flex: 0 1 auto; min-width: 0; overflow: hidden/);
        expect(rule('.spe-statusbar-right')).toMatch(/flex-shrink: 0/);
        const picker = page().match(/<button[^>]*data-coverage-scene-pick[^>]*>/)?.[0] ?? '';
        expect(picker).toMatch(/\bshrink\b/);
        expect(picker).toMatch(/min-w-\[100px\]/);
        expect(picker).toMatch(/truncate/);
    });
    it('Film Check words are one function', () => {
        expect(filmCheckLabel({ status: 'idle', hasRun: false, findings: [] } as never)).toBe('Film Check');
        expect(filmCheckLabel({ status: 'running', hasRun: false, findings: [] } as never)).toBe('Film Check…');
        expect(filmCheckLabel({ status: 'done', hasRun: true, findings: [{}, {}] } as never)).toBe('2 unshootable');
    });
});

describe('2. the top strip is gone — its tools live in the bottom bar', () => {
    it('no strip; scene picker, Cover this scene, decided count are inside the bar', () => {
        const html = page();
        expect(html).not.toContain('data-coverage-strip');
        const at = html.indexOf('data-script-bottom-bar');
        expect(at).toBeGreaterThan(0);
        const bar = html.slice(at);
        for (const k of ['data-coverage-scene-pick', 'data-coverage-cover']) expect(bar).toContain(k);
        // the script page comes before the bar (it starts right under the app header)
        expect(html.indexOf('data-coverage-script')).toBeLessThan(at);
    });
});

describe('3. script right-click = Write\'s menu, same actions', () => {
    it('ONE menu component on both pages, wired to the SAME functions', () => {
        const write = src('src/components/ScreenplayEditor.tsx');
        const coverage = src('src/components/coverage/CoveragePage.tsx');
        for (const s of [write, coverage]) {
            expect(s).toMatch(/import ScriptContextMenu from '@\/components\/screenplay\/ScriptContextMenu'/);
            expect(s).toMatch(/markBreakdownWords\(/);
            expect(s).toMatch(/createShotFromWords\(/);
        }
        expect(write).not.toMatch(/<ContextMenuContent/);
        const menu = src('src/components/screenplay/ScriptContextMenu.tsx');
        for (const w of ['Copy', 'Paste', 'Mark as', 'Story day…', 'Create Shot']) expect(menu).toContain(w);
        expect(menu).toMatch(/BREAKDOWN_CATEGORIES\.map/);
    });
    it('Mark as (Prop) on "baton" saves ONE breakdown item; Write and Coverage give the same item', () => {
        expect(markBreakdownWords(LINES, BATON, 'prop')).toBe(true);
        expect(marks()).toHaveLength(1);
        expect(marks()[0].category).toBe('prop');
        expect(marks()[0].spans).toEqual([{ lineId: 'a1', start: 25, end: 30, quote: 'baton' }]);
        // the same words again (the other page's door) = the same item, not a second one
        expect(markBreakdownWords(LINES, { ...BATON }, 'prop')).toBe(true);
        expect(marks()).toHaveLength(1);
    });
    it('Breakdown on → the mark\'s colour shows on Coverage\'s script; off → plain', () => {
        markBreakdownWords(LINES, BATON, 'prop');
        expect(page()).not.toContain('spe-bd--prop');
        useEditorPrefsStore.setState({ showBreakdown: true });
        const html = page();
        expect(html).toMatch(/<span class="spe-bd spe-bd--prop"[^>]*>baton<\/span>/);
        expect(html).toContain('Breakdown on');
    });
});

describe('scriptSegments: lit words + breakdown colours in one pass', () => {
    it('cuts at every edge, keeps the text whole, and is the same every time', () => {
        const t = 'The conductor raises the baton.';
        const segs = scriptSegments(t, [{ start: 4, end: 13 }], [{ start: 25, end: 30, category: 'prop' }, { start: 8, end: 13, category: 'cast' }]);
        expect(segs.map((s) => s.text).join('')).toBe(t);
        expect(segs).toEqual([
            { text: 'The ', lit: false, cats: [] },
            { text: 'cond', lit: true, cats: [] },
            { text: 'uctor', lit: true, cats: ['cast'] },
            { text: ' raises the ', lit: false, cats: [] },
            { text: 'baton', lit: false, cats: ['prop'] },
            { text: '.', lit: false, cats: [] },
        ]);
        expect(scriptSegments(t, [], [])).toEqual([{ text: t, lit: false, cats: [] }]);
    });
});

describe('4. Create Shot from Coverage = Write\'s Create Shot', () => {
    it('makes ONE new row in the ONE shot list with the next free name', () => {
        const before = project().shotRows.length;
        const namesBefore = shotListNames(project().scenes, project().shotRows, LINES);
        const row = createShotFromWords(LINES, BATON, 'CU');
        expect(row).toBeTruthy();
        expect(project().shotRows.length).toBe(before + 1);
        const added = project().shotRows.find((r) => r.id === row!.id)!;
        expect(added.sceneId).toBe('scene-k');
        expect(added.shotFraming).toBe('CU');
        expect(added.source).toBe('user');
        const names = shotListNames(project().scenes, project().shotRows, LINES);
        expect([...namesBefore.values()]).not.toContain(names.get(added.id));
        expect(new Set(names.values()).size).toBe(names.size);   // every name unique
    });
});
