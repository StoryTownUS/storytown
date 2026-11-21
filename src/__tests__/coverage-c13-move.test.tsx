/* Coverage C13 (update 10:45): Write's shot list MOVES to Coverage.
   - ShotListPanel default props render exactly as before (Write unchanged) — snapshot taken
     BEFORE the optional props were wired into the row.
   - with rowMarks / onlySceneId / selectedShotId: Coverage's marks on Write's own rows.
   - Write's side panel has no Shots tab; "Open Coverage for this scene" → /coverage?scene=<id>.
   - the main menu's Visualize tab says the room you are in. */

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
import { useShotLinkStore } from '@/stores/shot-link-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { extractEntities } from '@/lib/entity-extractor';
import ShotListPanel from '@/components/ShotListPanel';

vi.spyOn(console, 'log').mockImplementation(() => {});

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The hall waits. MAESTRO raises the baton.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. STREET - DAY' },
    { id: 'a3', type: 'action', text: 'Rain on the posters.' },
];

function fixture(): Project {
    const p = createProject('Klotho');
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    const s2 = createScene('EXT. STREET - DAY', 1); s2.id = 'scene-2';
    p.scenes = [s1, s2];
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS' }),
        createShotRow('scene-1', 1, 'Close on Maestro', { id: 'shot-b', shotFraming: 'CU' }),
        createShotRow('scene-2', 0, 'Rain on the posters', { id: 'shot-c', shotFraming: 'MS' }),
    ];
    return p;
}

const graph = extractEntities(LINES).sceneGraph;
const panel = (extra: Partial<React.ComponentProps<typeof ShotListPanel>> = {}) => renderToStaticMarkup(
    <ShotListPanel sceneGraph={graph} screenplayLines={LINES} isOpen onToggle={() => {}} embedded isActive={false} {...extra} />,
);
const count = (h: string, re: RegExp) => (h.match(re) ?? []).length;

beforeEach(() => {
    // SSR reads a store's INITIAL state (zustand getServerSnapshot): seed it too.
    const p = fixture();
    Object.assign(useProjectStore.getInitialState(), { project: p });
    useProjectStore.setState({ project: p });
    useShotLinkStore.getState().setHovered(null);
});

describe('ShotListPanel in Write: default props unchanged', () => {
    it('renders the same markup as before this card', () => {
        expect(panel()).toMatchSnapshot();
    });
    it('no Coverage marks without the optional props', () => {
        const h = panel();
        expect(h).not.toContain('data-shot-id');
        expect(h).not.toContain('is-sized');
        expect(count(h, /class="shot-scene-group"/g)).toBe(2);
    });
});

describe('ShotListPanel with Coverage marks (optional props)', () => {
    it('only this scene; size colour on dot + rail; dashed + "suggested" until decided; ids on rows', () => {
        const h = panel({
            onlySceneId: 'scene-1',
            rowMarks: { 'shot-a': { color: '#4a9eff', decided: true, label: '1A' }, 'shot-b': { color: '#f472b6', decided: false, label: '1B', note: 'not on the script yet' } },
            selectedShotId: 'shot-a',
        });
        expect(count(h, /class="shot-scene-group"/g)).toBe(1);
        expect(h).toContain('INT. CONCERT HALL - NIGHT');
        expect(h).not.toContain('Rain on the posters');
        expect(h).toMatch(/class="shot-timeline-item is-selected-match"[^>]*data-shot-id="shot-a"[^>]*data-status="approved"/);
        expect(h).toMatch(/data-shot-id="shot-b"[^>]*data-status="proposed"/);
        expect(h).toMatch(/shot-tl-rail is-sized is-decided" style="--shot-rail-color:#4a9eff"/);
        expect(h).toMatch(/shot-tl-rail is-sized is-suggested" style="--shot-rail-color:#f472b6"/);
        expect(count(h, />suggested</g)).toBe(1);
        expect(h).toContain('not on the script yet');
    });
    it('the hovered shot (shared store) gets is-hover-linked', () => {
        useShotLinkStore.getState().setHovered('shot-b');
        Object.assign(useShotLinkStore.getInitialState(), { hoveredShotId: 'shot-b' });
        const h = panel({ onlySceneId: 'scene-1', rowMarks: { 'shot-b': { color: '#f472b6', decided: false } } });
        expect(h).toMatch(/class="shot-timeline-item is-hover-linked"[^>]*data-shot-id="shot-b"/);
        Object.assign(useShotLinkStore.getInitialState(), { hoveredShotId: null });
    });
});

import NavigatorPanel from '@/components/screenplay/NavigatorPanel';
import { stageTabLabel } from '@/components/AppHeader';
import { coverageHrefForLine } from '@/components/coverage/coverage-links';

describe('Write\'s side panel: no Shots tab (owner 2026-10-29 — the shot list lives in Coverage, not the Writer\'s Room)', () => {
    const nav = (tab: string) => renderToStaticMarkup(
        <NavigatorPanel {...({
            navWidth: 400, onNavWidthChange: () => {}, isLight: false, zoom: 100,
            navigatorTab: tab, onNavigatorTabChange: () => {},
            sceneGraph: graph, spDoc: { lines: LINES }, handleShotClick: () => {}, onClose: () => {},
            titleCard: { title: 'Klotho', writtenBy: '', contact: '' },
            prodSettings: { directingStyle: 'classical', format: 'film', pacing: 'moderate', genre: 'drama' },
            uniqueLocations: [], locationRefImages: {}, visionAnswers: {}, storyLogline: '', storyNarrative: '', storyWorld: '',
        } as unknown as React.ComponentProps<typeof NavigatorPanel>)} />,
    );
    it('tabs = Title, Story, Characters & Places, Crew; a saved Shots tab shows Title; the shot list (same rows) is Coverage\'s', () => {
        let h: string;
        try { h = nav('shots'); } catch (err) { throw new Error(`NavigatorPanel did not render: ${(err as Error).message}`); }
        const tabs = [...h.matchAll(/class="spe-navigator-tab[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]);
        expect(tabs).toEqual(['Title', 'Story', 'Characters &amp; Places', 'Crew']);
        expect(h).not.toContain('spe-navigator-shotlist-embed');
        // Coverage's embedded shot list shows the shot rows (one truth = project.shotRows)
        const coverage = [...panel({ rowMarks: { 'shot-a': { color: '#fff', decided: true }, 'shot-b': { color: '#fff', decided: true }, 'shot-c': { color: '#fff', decided: true } } })
            .matchAll(/data-shot-id="([^"]+)"/g)].map((m) => m[1]);
        expect(new Set(coverage)).toEqual(new Set(['shot-a', 'shot-b', 'shot-c']));
    });
    it('the door goes to the scene holding the cursor line, by id', () => {
        const scenes = useProjectStore.getState().project!.scenes;
        expect(coverageHrefForLine(scenes, LINES, 'd1')).toBe('/coverage?scene=scene-1');
        expect(coverageHrefForLine(scenes, LINES, 'a3')).toBe('/coverage?scene=scene-2');
        expect(coverageHrefForLine(scenes, LINES, undefined)).toBe('/coverage?scene=scene-1');
        expect(coverageHrefForLine([], LINES, 'a3')).toBe('/coverage');
    });
});

describe('main menu: Visualize says the room you are in', () => {
    it('Coverage / Story Bible / Storyboard; elsewhere Visualize; other tabs unchanged', () => {
        expect(stageTabLabel('visualize', '/coverage')).toBe('Coverage');
        expect(stageTabLabel('visualize', '/bible')).toBe('Story Bible');
        expect(stageTabLabel('visualize', '/storyboard')).toBe('Storyboard');
        expect(stageTabLabel('visualize', '/develop')).toBe('Visualize');
        expect(stageTabLabel('visualize', '/coverage-old')).toBe('Visualize');
        expect(stageTabLabel('visualize', null)).toBe('Visualize');
        expect(stageTabLabel('write', '/coverage')).toBe('Write');
        expect(stageTabLabel('muybridge', '/muybridge')).toBe('Muybridge');
    });
});
