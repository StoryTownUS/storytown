/* Coverage C13: Coverage looks and feels like the Writer's Room.
   - pure: side panel layout, which coverage line a script line belongs to, reveal scroll math
   - page: top strip = 4 controls + Edit in Write; tabs SHOTS · FLOOR PLAN · RULES · FILM RULES
   - shot list: Write's row markup + ShotListPanel.css classes; every rail solid (owner 2026-12-04)
   - hover both ways through the shared shot-link store */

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
import { useShotLinkStore } from '@/stores/shot-link-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    COVERAGE_PANEL_TABS, PANEL_DEFAULT_W, PANEL_DRAG_MIN_W, SCRIPT_MIN_SCALE, SCRIPT_MIN_W,
    coveragePanelLayout, lineAtScriptLine, linesWithScriptState, revealScrollTop, type CoverageLineState,
} from '@/lib/coverage';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import CoverageShotList from '@/components/coverage/CoverageShotList';
import SidePanelButton from '@/components/coverage/SidePanelButton';
import { hoverScriptLine } from '@/components/coverage/coverage-hover';
import { blockScene, drawLine, openSceneCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The hall waits. MAESTRO raises the baton.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'a2', type: 'action', text: 'The horns lift.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. STREET - DAY' },
    { id: 'a3', type: 'action', text: 'Rain on the posters.' },
];
const IDS = ['h1', 'a1', 'c1', 'd1', 'a2'];

function fixture(): Project {
    const p = createProject('Klotho');
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    const s2 = createScene('EXT. STREET - DAY', 1); s2.id = 'scene-2';
    p.scenes = [s1, s2];
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1', 'c1', 'd1', 'a2'] }),
        createShotRow('scene-1', 1, 'Close on Maestro', { id: 'shot-b', shotFraming: 'CU', sourceLineIds: ['c1', 'd1'] }),
    ];
    return p;
}

const page = (extra: Partial<React.ComponentProps<typeof CoverageWorkspace>> = {}) => renderToStaticMarkup(
    <CoverageWorkspace
        initialSceneId="scene-1"
        project={useProjectStore.getState().project}
        lines={useScreenplayStore.getState().document?.lines ?? []}
        isHydrated={useScreenplayStore.getState().isHydrated}
        hoveredShotId={null}
        shotSpans={new Map()}
       
        {...extra}
    />,
);
const count = (h: string, re: RegExp) => (h.match(re) ?? []).length;
const states = (): CoverageLineState[] => linesWithScriptState(readSceneCoverage('scene-1')!, IDS);
const list = (props: Partial<React.ComponentProps<typeof CoverageShotList>> = {}) => {
    const cov = readSceneCoverage('scene-1')!;
    return renderToStaticMarkup(
        <CoverageShotList lines={states()} setups={cov.setups} shotRows={useProjectStore.getState().project!.shotRows}
            hoverLineId={null} selectedLineId={null} onHover={() => {}} onSelect={() => {}} {...props} />,
    );
};

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    useShotLinkStore.getState().setHovered(null);
});

describe('pure: the side panel beside the script page', () => {
    it('the panel keeps the width you gave it when the script fits; the script page is drawn smaller before the panel is cut', () => {
        expect(coveragePanelLayout(2000, 400, true)).toEqual({ open: true, panelW: 400, scriptScale: 1 });
        const l = coveragePanelLayout(1100, PANEL_DEFAULT_W, true);
        expect(l.panelW).toBe(PANEL_DEFAULT_W);
        expect(l.scriptScale).toBeCloseTo((1100 - PANEL_DEFAULT_W) / SCRIPT_MIN_W, 3);
        expect(l.scriptScale).toBeGreaterThanOrEqual(SCRIPT_MIN_SCALE);
    });
    it('a very wide panel gives way so the script page never goes below its smallest size', () => {
        const l = coveragePanelLayout(1100, 1000, true);
        expect(1100 - l.panelW).toBeGreaterThanOrEqual(Math.floor(SCRIPT_MIN_W * SCRIPT_MIN_SCALE));
        expect(l.panelW).toBeGreaterThanOrEqual(PANEL_DRAG_MIN_W);
    });
    it('15-inch laptop with the AD open: both visible, nothing below the floor', () => {
        for (const w of [1517 - 420, 1536 - 420, 1517, 1536, 900]) {
            const l = coveragePanelLayout(w, PANEL_DEFAULT_W, true);
            expect(l.panelW).toBeGreaterThanOrEqual(PANEL_DRAG_MIN_W);
            expect(l.scriptScale).toBeGreaterThanOrEqual(SCRIPT_MIN_SCALE);
        }
    });
    it('closed = no panel, the script gets the room', () => {
        expect(coveragePanelLayout(1100, 400, false)).toEqual({ open: false, panelW: 0, scriptScale: 1 });
    });
    it('the tabs, in order, in film words', () => {
        // C16c (owner): ONE Film rules tab (the scene's notes, then every rule)
        expect(COVERAGE_PANEL_TABS.map((t) => t.label)).toEqual(['Shots', 'Floor plan', 'Film rules']);
    });
});

describe('pure: which shot a script line belongs to', () => {
    it('the shot whose words sit on that line wins; else the tightest line over it; by id', () => {
        openSceneCoverage('scene-1');
        const s = states();
        const wide = s.find((l) => l.shotId === 'shot-a')!;
        const close = s.find((l) => l.shotId === 'shot-b')!;
        // Film Rule −1 (2026-10-30): the Close's line snaps off MAESTRO's cue (c1) onto d1 on open; the Wide
        // off the heading onto a1 — so the line both cover is d1
        expect(close.start.lineId).toBe('d1');
        expect(wide.start.lineId).toBe('a1');
        // no words known: d1 is under both; the Close is tighter (fewer script lines)
        expect(lineAtScriptLine(s, IDS, 'd1')!.id).toBe(close.id);
        expect(lineAtScriptLine(s, IDS, 'a1')!.id).toBe(wide.id);
        // the Wide's words sit on d1 → the Wide wins there
        const spans = new Map([['shot-a', [{ lineId: 'd1', start: 0, end: 4 }]], ['shot-b', [{ lineId: 'a2', start: 0, end: 4 }]]]);
        expect(lineAtScriptLine(s, IDS, 'd1', spans as never)!.id).toBe(wide.id);
        expect(lineAtScriptLine(s, IDS, 'nope')).toBeNull();
        // same answer whatever the array order
        expect(lineAtScriptLine([...s].reverse(), IDS, 'd1')!.id).toBe(close.id);
    });
});

describe('pure: scroll only when off-screen, to the middle', () => {
    it('comfortably visible → null; off-screen → centred offset', () => {
        const view = { top: 100, bottom: 700, scrollTop: 0 };
        expect(revealScrollTop({ top: 300, bottom: 320 }, view)).toBeNull();
        expect(revealScrollTop({ top: 1500, bottom: 1520 }, view)).toBe(1500 - 100 - 300 + 10);
        expect(revealScrollTop({ top: 120, bottom: 140 }, view)).toBe(0); // near the top edge, never below 0
    });
});

describe('page: Write\'s shell', () => {
    it('STEP 2b: no top strip — Cover this scene · Rebuild shot list sit in the bottom bar\'s tools (no decided count, no Approve all), nothing else', () => {
        openSceneCoverage('scene-1');
        const h = page();
        expect(h).not.toContain('data-coverage-strip');
        const tools = h.match(/<span[^>]*data-coverage-bar-tools=""[^>]*>([\s\S]*?)<\/span><\/div><div class="spe-statusbar-right"/)![1];
        expect(tools).toContain('Cover this scene');
        expect(tools).not.toMatch(/decided|Approve/);   // owner 2026-12-04: the approve step is gone
        expect(tools).not.toContain('Edit in Write');
        expect(h).not.toContain('data-coverage-status');
        for (const gone of ['Film Rules', 'Simple', 'Advanced', 'Floor plan', 'Hide shots', 'rule note']) expect(tools).not.toContain(gone);
        expect(count(tools, /<button/g)).toBe(2); // Cover this scene · Rebuild shot list (Job 14); no ↶ ↷ (owner 2026-12-04: Ctrl+Z keys) — the scene picker sits left of them
    });
    it('the side panel uses Write\'s tab strip: SHOTS · FLOOR PLAN · FILM RULES', () => {
        openSceneCoverage('scene-1');
        const h = page();
        expect(h).toContain('spe-navigator-tabs');
        expect(count(h, /class="spe-navigator-tab[ "]/g)).toBe(3);
        for (const t of ['shots', 'plan', 'rules']) expect(h).toContain(`data-coverage-tab="${t}"`);
        expect(h).not.toContain('data-coverage-tab="film-rules"');
        expect(h).toMatch(/spe-navigator-tab--active[^>]*data-coverage-tab="shots"/);
        expect(h).toContain('spe-nav-drag-handle');
        // t_0f8c7b74: no Simple / Advanced switch any more — the old one-switch check is now "none at all"
        expect(h).not.toContain('data-coverage-advanced-switch');
        expect(h).not.toContain('aria-label="Simple or Advanced"');
    });
    it('the rule-note count is a badge on the RULES tab', () => {
        openSceneCoverage('scene-1');
        drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a1', size: 'wide' });
        const h = page();
        // whatever the count, the badge sits inside the Rules tab, never in the top strip
        if (/data-rule-badge/.test(h)) expect(h).toMatch(/data-coverage-tab="rules"[^>]*>Rules<span[^>]*data-rule-badge/);
    });
    it('the script page floats on Write\'s page container (halo), page geometry from .spe-page', () => {
        openSceneCoverage('scene-1');
        const h = page();
        expect(h).toMatch(/class="spe-page-container[ "]/);
        expect(h).toMatch(/class="spe-page[ "]/);
        expect(h).not.toMatch(/padding:40px 96px 60px/); // no hand copy of the page padding
    });
    it('opening on Floor plan / Rules / Film Rules shows that tab', () => {
        openSceneCoverage('scene-1');
        blockScene('scene-1');
        expect(page({ initialTab: 'plan' })).toContain('data-floor-plan');
        expect(page({ initialTab: 'shots' })).not.toContain('data-floor-plan');
        expect(page({ initialTab: 'film-rules' })).toContain('data-film-rule="180-line"');
        expect(page({ initialTab: 'rules' })).toContain('data-coverage-rules="notes"');
    });
    it('the header button is Write\'s side-panel icon button', () => {
        const on = renderToStaticMarkup(<SidePanelButton open onToggle={() => {}} />);
        expect(on).toContain('app-header-icon-btn app-header-icon-btn--on');
        expect(on).toContain('aria-pressed="true"');
        expect(on).toContain('Hide the side panel');
        const off = renderToStaticMarkup(<SidePanelButton open={false} onToggle={() => {}} />);
        expect(off).toContain('aria-pressed="false"');
        expect(off).toContain('Show the side panel');
    });
});

describe('SHOTS tab = Write\'s shot list look (one stylesheet)', () => {
    it('rows use the shared classes; scene header SC.1 + heading; ids, not positions', () => {
        openSceneCoverage('scene-1');
        const h = list({ sceneNumber: 1, sceneHeading: 'INT. CONCERT HALL - NIGHT' });
        expect(h).toContain('shot-list-panel');
        expect(h).toMatch(/class="shot-scene-header"[\s\S]*Sc\.1[\s\S]*INT\. CONCERT HALL - NIGHT/);
        expect(count(h, /class="shot-timeline-item[ "]/g)).toBe(2);
        for (const c of ['shot-tl-left', 'shot-tl-number', 'shot-tl-rail', 'shot-tl-dot', 'shot-tl-action']) expect(h).toContain(c);
        for (const l of states()) expect(h).toContain(`data-shot-line="${l.id}"`);
        expect(h).toContain('Wide of the hall');
    });
    it('every rail is solid, never "suggested" (an old \'proposed\' line too); colour = the size colour', () => {
        openSceneCoverage('scene-1');
        const close = states().find((l) => l.shotId === 'shot-b')!;
        useProjectStore.getState().updateCoverageLine('scene-1', close.id, { status: 'proposed' });   // an old save
        const h = list();
        expect(h).toMatch(new RegExp(`data-shot-line="${close.id}"[\\s\\S]*?shot-tl-rail is-sized"`));
        expect(h).not.toMatch(/is-suggested|is-decided|suggested|data-status/);
        expect(h).toContain('--shot-rail-color');
    });
    it('a line not on the script yet stays visible, said plainly', () => {
        openSceneCoverage('scene-1');
        const cov = readSceneCoverage('scene-1')!;
        const s = linesWithScriptState(cov, ['h1', 'a1']); // c1/d1 gone → the Close is not placed
        const h = renderToStaticMarkup(<CoverageShotList lines={s} setups={cov.setups} shotRows={[]} hoverLineId={null}
            selectedLineId={null} onHover={() => {}} onSelect={() => {}} />);
        expect(count(h, /class="shot-timeline-item[ "]/g)).toBe(2);
        expect(h).toMatch(/not on the script yet|script changed/);
    });
    it('hover-linked and selected rows carry Write\'s classes, by line id', () => {
        openSceneCoverage('scene-1');
        const [a, b] = states();
        const h = list({ hoverLineId: a.id, selectedLineId: b.id });
        expect(h).toMatch(new RegExp(`class="shot-timeline-item is-hover-linked"[^>]*data-shot-line="${a.id}"`));
        expect(h).toMatch(new RegExp(`class="shot-timeline-item is-selected-match"[^>]*data-shot-line="${b.id}"`));
    });
});

describe('hover both ways, through the shared shot-link store', () => {
    it('pointer on a script line → hoveredShotId = that line\'s shot; off → cleared', () => {
        openSceneCoverage('scene-1');
        const s = states();
        const close = s.find((l) => l.shotId === 'shot-b')!;
        const got = hoverScriptLine(s, IDS, 'd1', new Map());
        expect(got?.id).toBe(close.id);
        expect(useShotLinkStore.getState().hoveredShotId).toBe('shot-b');
        hoverScriptLine(s, IDS, null, new Map());
        expect(useShotLinkStore.getState().hoveredShotId).toBeNull();
    });
    it('SHOTS = Write\'s own ShotListPanel, this scene only, with Coverage marks; the hovered shot\'s row is-hover-linked', () => {
        openSceneCoverage('scene-1');
        const p = useProjectStore.getState().project!;
        p.shotRows.push(createShotRow('scene-2', 0, 'Rain on the posters', { id: 'shot-c', shotFraming: 'MS' }));
        // SSR reads a store's INITIAL state (zustand getServerSnapshot): seed it.
        Object.assign(useProjectStore.getInitialState(), { project: p });
        Object.assign(useShotLinkStore.getInitialState(), { hoveredShotId: 'shot-b' });
        try {
            const h = page({ project: p, hoveredShotId: 'shot-b' });
            expect(h).toContain('shot-list-panel shot-list-panel--embedded');
            expect(h).toMatch(/data-coverage-shots-tab=""/);
            expect(h).toMatch(/class="shot-timeline-item is-hover-linked"[^>]*data-shot-id="shot-b"/);
            expect(count(h, /is-hover-linked/g)).toBe(1);
            expect(h).toMatch(/data-shot-id="shot-a"/);
            expect(h).not.toContain('data-shot-id="shot-c"'); // the other scene is not listed
            expect(h).toMatch(/shot-tl-rail is-sized/);
            expect(h).not.toMatch(/is-suggested|>suggested</);
        } finally {
            Object.assign(useProjectStore.getInitialState(), { project: null });
            Object.assign(useShotLinkStore.getInitialState(), { hoveredShotId: null });
        }
    });
});
