/* Write hid its Shots tab (ebdaa01b); the shot pipeline must still run while writing (owner 2026-10-29: "You write a
   screenplay and shot lists get made automatically. That needs to remain."). ShotListPanel stays mounted in Write,
   active, inside an invisible wrapper — same props as when the Shots tab showed it. */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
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

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/write' }));

// Stand-in ShotListPanel: prints the props it got, so the test sees it mounted + active.
vi.mock('@/components/ShotListPanel', () => ({
    default: (p: any) => (
        <i
            data-shotlist="1"
            data-active={String(p.isActive !== false)}
            data-open={String(p.isOpen)}
            data-embedded={String(p.embedded)}
            data-lines={String(p.screenplayLines?.length ?? 0)}
        />
    ),
}));

import NavigatorPanel from '@/components/screenplay/NavigatorPanel';

const nav = (tab: string) => renderToStaticMarkup(
    <NavigatorPanel {...({
        navWidth: 400, onNavWidthChange: () => {}, isLight: false, zoom: 100,
        navigatorTab: tab, onNavigatorTabChange: () => {},
        sceneGraph: null, spDoc: { lines: [{ id: 'l1', type: 'scene-heading', text: 'INT. ROOM - DAY' }] },
        handleShotClick: () => {}, onClose: () => {},
        titleCard: { title: 'Klotho', writtenBy: 'A. Writer', contact: '' },
        prodSettings: { directingStyle: 'classical', format: 'film', pacing: 'moderate', genre: 'drama' },
        uniqueLocations: [], locationRefImages: {}, visionAnswers: {}, storyLogline: '', storyNarrative: '', storyWorld: '',
    } as unknown as React.ComponentProps<typeof NavigatorPanel>)} />,
);
const tabLabels = (h: string) => [...h.matchAll(/<button[^>]*class="spe-navigator-tab[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]);

describe('Write keeps the shot list running, invisibly (typing still makes shots)', () => {
    for (const tab of ['titlecard', 'story', 'characters', 'shots']) {
        it(`tab "${tab}": ONE ShotListPanel, active, inside a hidden wrapper; tabs unchanged`, () => {
            const h = nav(tab);
            expect(h.match(/data-shotlist="1"/g)?.length).toBe(1);
            const m = h.match(/<div([^>]*class="spe-navigator-shotlist-runner"[^>]*)>(<i [^>]*>(?:<\/i>)?)<\/div>/);
            expect(m, h.slice(0, 800)).toBeTruthy();
            const [, attrs, inner] = m!;
            expect(attrs).toContain('hidden=""');
            expect(attrs).toContain('aria-hidden="true"');
            expect(attrs).toContain('inert=""');
            expect(attrs).toMatch(/display:\s*none/);
            expect(inner).toContain('data-active="true"');
            expect(inner).toContain('data-open="true"');
            expect(inner).toContain('data-embedded="true"');
            expect(inner).toContain('data-lines="1"');
            expect(tabLabels(h)).toEqual(['Title', 'Story', 'Characters &amp; Places', 'Crew']);
            expect(h).not.toContain('spe-navigator-shotlist-embed'); // no visible shot list in Write
        });
    }
});
