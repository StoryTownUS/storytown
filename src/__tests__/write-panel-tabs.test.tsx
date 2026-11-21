/* Write's side panel (owner 2026-10-29): "The shot list is the base, where shots are made — Coverage builds on top
   of it. But we don't need it in the Writer's Room." Tabs = Title · Story · Characters & Places · Crew (One Story Bible, owner 2026-11-10: never "Bible") (Crew greyed, "Coming soon").
   Shots, Craft, Director are out of Write only — ShotListPanel lives on inside Coverage. A remembered tab of
   shots/craft/director falls back to Title. Import still makes scenes + shots with no shot list on screen.
   (The shot list still RUNS in Write, invisibly — see write-shotlist-running.test.tsx.) */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => mem.clear(),
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    get length() { return mem.size; },
};

vi.mock('@/lib/repository', () => {
    const saved = new Map<string, string>();
    return {
        getRepository: () => ({
            saveProject: async (p: any) => { saved.set(p.id, JSON.stringify(p)); },
            loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
            listProjectIds: async () => Array.from(saved.keys()),
            deleteProject: async (id: string) => { saved.delete(id); },
            saveRestorePoint: async () => {},
            listRestorePoints: async () => [],
            deleteRestorePoint: async () => {},
            loadRestorePoint: async () => null,
        }),
    };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/write' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { importScreenplayFile } from '@/lib/screenplay-import';
import NavigatorPanel, { resolveWriteNavigatorTab, WRITE_NAVIGATOR_TABS } from '@/components/screenplay/NavigatorPanel';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import fixture from './fixtures/klotho-oct25.json';

const KLOTHO = fixture.lines as ScreenplayLine[];

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
    useScreenplayStore.getState().reset?.();
});

const nav = (tab: string) => renderToStaticMarkup(
    <NavigatorPanel {...({
        navWidth: 400, onNavWidthChange: () => {}, isLight: false, zoom: 100,
        navigatorTab: tab, onNavigatorTabChange: () => {},
        sceneGraph: [], spDoc: { lines: KLOTHO.slice(0, 6) }, handleShotClick: () => {}, onClose: () => {},
        titleCard: { title: 'Klotho', writtenBy: 'A. Writer', contact: '' },
        prodSettings: { directingStyle: 'classical', format: 'film', pacing: 'moderate', genre: 'drama' },
        uniqueLocations: [], locationRefImages: {}, visionAnswers: {}, storyLogline: '', storyNarrative: '', storyWorld: '',
    } as unknown as React.ComponentProps<typeof NavigatorPanel>)} />,
);
const tabButtons = (h: string) => [...h.matchAll(/<button[^>]*class="spe-navigator-tab[^"]*"[^>]*>([^<]+)</g)].map((m) => ({ tag: m[0], label: m[1] }));

describe('Write side panel tabs: Title · Story · Characters & Places · Crew', () => {
    it('exactly Title, Story, Characters & Places, Crew — no Shots, Craft, Director', () => {
        const h = nav('titlecard');
        expect(tabButtons(h).map((t) => t.label)).toEqual(['Title', 'Story', 'Characters &amp; Places', 'Crew']);
        expect(WRITE_NAVIGATOR_TABS).toEqual(['titlecard', 'story', 'characters', 'crew']);
        expect(h).not.toContain('spe-navigator-shotlist-embed');
        expect(h).not.toContain('>Shots<');
        expect(h).not.toContain('>Craft<');
        expect(h).not.toContain('>Director<');
    });
    it('Crew is greyed: disabled, not clickable, tooltip "Coming soon"', () => {
        const crew = tabButtons(nav('titlecard')).find((t) => t.label === 'Crew')!.tag;
        expect(crew).toContain('disabled=""');
        expect(crew).toContain('spe-navigator-tab--disabled');
        expect(crew).toContain('title="Coming soon"');
        for (const t of tabButtons(nav('titlecard')).filter((t) => t.label !== 'Crew')) expect(t.tag).not.toContain('disabled');
    });
    it('a remembered tab of shots / craft / director / crew / junk → Title', () => {
        for (const old of ['shots', 'craft', 'director', 'crew', 'nope', '', undefined]) {
            expect(resolveWriteNavigatorTab(old as any)).toBe('titlecard');
        }
        expect(resolveWriteNavigatorTab('story')).toBe('story');
        expect(resolveWriteNavigatorTab('bible')).toBe('characters'); // the old saved name
        expect(resolveWriteNavigatorTab('characters')).toBe('characters');
        const h = nav('shots');
        const active = tabButtons(h).filter((t) => t.tag.includes('spe-navigator-tab--active'));
        expect(active.map((t) => t.label)).toEqual(['Title']);
        expect(h).not.toContain('spe-navigator-shotlist-embed');
        expect(h).toContain('Klotho'); // the Title card is what shows
        for (const old of ['craft', 'director']) {
            const o = nav(old);
            expect(o).not.toContain('spe-craft-select');
            expect(o).not.toContain('spe-director-section');
        }
    });
    it('tabs wear the app font (DM Sans, var(--font-sans)) like Muybridge', async () => {
        const fs = await import('node:fs');
        const css = fs.readFileSync('src/styles/screenplay.css', 'utf8');
        const rule = css.match(/\n\.spe-navigator-tab \{[^}]*\}/)![0];
        expect(rule).toMatch(/font-family:\s*var\(--font-sans\)/);
    });
});

describe('import still makes scenes + shots with no shot list mounted (2026-10-27 bug)', () => {
    it('importScreenplayFile → scenes + line-tied shot rows; ShotListPanel never rendered', async () => {
        const src = (await import('node:fs')).readFileSync('src/lib/screenplay-import.ts', 'utf8');
        expect(src).toContain('materializeScenesFromScreenplay');
        const file = new File([KLOTHO.map((l) => l.text).join('\n\n')], 'Klotho.fountain', { type: 'text/plain' });
        const res = await importScreenplayFile(file);
        expect(res.error).toBeUndefined();
        expect(res.ok).toBe(true);
        const p = useProjectStore.getState().project!;
        expect(p.scenes.length).toBeGreaterThanOrEqual(1);
        expect(p.shotRows.length).toBeGreaterThan(0);
        const ids = new Set(useScreenplayStore.getState().document!.lines.map((l) => l.id));
        for (const r of p.shotRows) expect(r.sourceLineIds!.every((id) => ids.has(id))).toBe(true);
    });
});
