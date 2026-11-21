/* t_a47c5f86 — Writer's Room reshape (owner 2026-10-29): "The logline is twice. Writer should only be Script and
   Freeform. Beats and Treatment, the same structure, go inside the Story panel. Location References go to the Bible."
   Node env: SSR markup + pure functions. (Clicks on the compact editors: writers-room-story-tab-actions.test.tsx.) */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'fs';
import path from 'path';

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
import { useStoryStore, type StoryDocument } from '@/stores/story-store';
import NavigatorPanel from '@/components/screenplay/NavigatorPanel';
import ScreenplayToolbar from '@/components/screenplay/toolbar/ScreenplayToolbar';
import { WRITE_MODES, resolveWriteMode } from '@/hooks/screenplay/use-story-projection';
import {
    planLocationRefMigration, migrateLocationRefsToBible, normLocName, MAX_LOCATION_REFS,
} from '@/components/screenplay/location-ref-migration';
import { bibleEntitiesToProductionBibles } from '@/lib/project-bible-adapter';

const SEEDED: StoryDocument = {
    conceptId: 0,
    title: 'Klotho',
    beats: [
        { id: 'b1', text: 'Mara finds the thread.', linkedTreatmentIds: ['t1'], actLabel: 'Act 1' } as any,
        { id: 'b2', text: 'She pulls it and the town unravels.', linkedTreatmentIds: [] } as any,
    ],
    treatment: [
        { id: 't1', text: 'At dawn Mara walks the empty mill and sees a red thread.', linkedBeatIds: ['b1'] } as any,
    ],
    lastModifiedAt: 1,
};

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
    const pid = useProjectStore.getState().project!.id;
    // projectId + isHydrated → the store's own project-sync keeps this seeded doc (loadForProject is a no-op).
    useStoryStore.setState({ document: { ...structuredClone(SEEDED), projectId: pid }, isHydrated: true });
});

const nav = (tab: string, extra: Record<string, unknown> = {}) => renderToStaticMarkup(
    <NavigatorPanel {...({
        navWidth: 400, onNavWidthChange: () => {}, isLight: false, zoom: 100,
        navigatorTab: tab, onNavigatorTabChange: () => {},
        sceneGraph: [], spDoc: { lines: [] }, handleShotClick: () => {}, onClose: () => {},
        titleCard: { title: 'Klotho', writtenBy: 'A. Writer', contact: '' },
        prodSettings: { directingStyle: 'classical', format: 'film', pacing: 'moderate', genre: 'drama' },
        conceptId: 0, visionAnswers: {}, storyLogline: 'A girl pulls a thread.', storyNarrative: '', storyWorld: 'a mill town',
        generateStoryIdentity: () => {}, isGeneratingIdentity: false, analysisState: 'idle',
        ...extra,
    } as unknown as React.ComponentProps<typeof NavigatorPanel>)} />,
);

describe('Story tab: BEATS + TREATMENT (same editors), no Location References', () => {
    it('renders BEATS then TREATMENT under STORY WORLD (compact editors; seeded data: see story-tab-actions test)', () => {
        const h = nav('story');
        const world = h.indexOf('Story World');
        const beats = h.indexOf('BEATS');
        const treat = h.indexOf('TREATMENT');
        expect(world).toBeGreaterThan(-1);
        expect(beats).toBeGreaterThan(world);
        expect(treat).toBeGreaterThan(beats);
        expect(h).toContain('ws-beats--compact');
        expect(h).toContain('ws-treatment--compact');
        // compact: no duplicate title header (the Title tab owns the title)
        expect(h).not.toContain('ws-beats-header');
        expect(h).not.toContain('ws-treatment-header');
        // each section collapsible (▾)
        expect((h.match(/aria-expanded="true"/g) || []).length).toBeGreaterThanOrEqual(2);
        expect(h).toContain('▾');
    });
    it('no "Location References" in the Story tab', () => {
        const h = nav('story', { uniqueLocations: ['MILL', 'KITCHEN'] });
        expect(h).not.toContain('Location References');
        expect(h).not.toContain('spe-location-ref');
    });
    it('one "Generate from script" button, next to the LOGLINE label', () => {
        const h = nav('story');
        expect((h.match(/Generate from script/g) || []).length).toBe(1);
        const label = h.indexOf('>Logline<');
        const btn = h.indexOf('Generate from script');
        const textarea = h.indexOf('A girl pulls a thread.');
        expect(label).toBeGreaterThan(-1);
        expect(btn).toBeGreaterThan(label);
        expect(textarea).toBeGreaterThan(btn);
    });
});

describe('Mode menu: Script · Freeform only', () => {
    it('WRITE_MODES is exactly script, freeform', () => {
        expect([...WRITE_MODES]).toEqual(['script', 'freeform']);
    });
    it("a saved 'beats' / 'treatment' opens as script; freeform stays freeform", () => {
        expect(resolveWriteMode('beats')).toBe('script');
        expect(resolveWriteMode('treatment')).toBe('script');
        expect(resolveWriteMode('freeform')).toBe('freeform');
        expect(resolveWriteMode('script')).toBe('script');
        expect(resolveWriteMode(undefined)).toBe('script');
    });
    it('the open menu shows exactly Script and Freeform; a saved beats mode shows Script', () => {
        const h = renderToStaticMarkup(
            <ScreenplayToolbar {...({
                title: 'Klotho', openMenu: 'mode', onOpenMenuChange: () => {},
                writingMode: 'beats', onWritingModeChange: () => {},
                currentElement: 'action', activeElements: ['action'], showElementDropdown: false,
                onToggleElementDropdown: () => {}, onChangeElement: () => {}, elementDropdownRef: { current: null },
            } as any)} />,
        );
        const panel = h.slice(h.indexOf('spe-menu-panel'));
        const opts = [...panel.matchAll(/class="spe-menu-option[^"]*"[^>]*>([\s\S]*?)<\/button>/g)]
            .map((m) => m[1].replace(/<[^>]+>/g, '').trim());
        expect(opts.map((o) => o.toLowerCase())).toEqual([expect.stringContaining('script'), expect.stringContaining('freeform')]);
        expect(panel.toLowerCase()).not.toContain('beats');
        expect(panel.toLowerCase()).not.toContain('treatment');
        expect(h).toContain('spe-menu-option--active');
    });
});

describe('No logline bar in Write', () => {
    it('ScreenplayEditor neither imports nor renders <LoglineBar/>', () => {
        const src = readFileSync(path.resolve(__dirname, '../components/ScreenplayEditor.tsx'), 'utf8');
        expect(src).not.toMatch(/import\s+LoglineBar/);
        expect(src).not.toMatch(/<LoglineBar\b/);
        // Beats/Treatment are no longer page modes
        expect(src).not.toMatch(/writingMode === 'beats'/);
        expect(src).not.toMatch(/writingMode === 'treatment'/);
    });
});

describe('Location pictures → Bible (pure plan)', () => {
    const keyOf = (name: string, source: string, locId: string) => (source.startsWith('data:') ? `key:${locId}:${normLocName(name)}` : source);
    it('matches by name, case- and space-insensitive', () => {
        const p = planLocationRefMigration({ 'int.  KITCHEN': 'data:image/png;base64,AA' }, [{ id: 'L1', name: 'INT. Kitchen' }], keyOf);
        expect(p.updates).toEqual([{ locId: 'L1', referenceImageUrls: ['key:L1:int.kitchen'], added: [{ name: 'int.  KITCHEN', source: 'data:image/png;base64,AA', stored: 'key:L1:int.kitchen' }] }]);
        expect(p.unmatched).toEqual([]);
    });
    it('appends to existing pictures, max 5, no duplicates', () => {
        const full = ['a', 'b', 'c', 'd', 'e'];
        expect(MAX_LOCATION_REFS).toBe(5);
        const p1 = planLocationRefMigration({ MILL: 'https://x/mill.jpg' }, [{ id: 'L1', name: 'Mill', referenceImageUrls: full }], keyOf);
        expect(p1.updates).toEqual([]);
        expect(p1.overflow).toEqual(['MILL']);
        const p2 = planLocationRefMigration({ MILL: 'https://x/mill.jpg' }, [{ id: 'L1', name: 'Mill', referenceImageUrls: ['https://x/mill.jpg'] }], keyOf);
        expect(p2.updates).toEqual([]);
        expect(p2.present).toEqual(['MILL']);
        const p3 = planLocationRefMigration({ MILL: 'https://x/2.jpg' }, [{ id: 'L1', name: 'Mill', referenceImageUrl: 'https://x/1.jpg' }], keyOf);
        expect(p3.updates[0].referenceImageUrls).toEqual(['https://x/1.jpg', 'https://x/2.jpg']);
    });
    it('unmatched names are returned, never dropped', () => {
        const p = planLocationRefMigration({ MILL: 'https://x/m.jpg', ROOF: 'https://x/r.jpg' }, [{ id: 'L1', name: 'mill' }], keyOf);
        expect(p.unmatched).toEqual(['ROOF']);
        expect(p.updates.map((u) => u.locId)).toEqual(['L1']);
    });
    it('same input = same answer', () => {
        const a = planLocationRefMigration({ MILL: 'data:x', ROOF: 'y' }, [{ id: 'L1', name: 'Mill' }], keyOf);
        const b = planLocationRefMigration({ MILL: 'data:x', ROOF: 'y' }, [{ id: 'L1', name: 'Mill' }], keyOf);
        expect(a).toEqual(b);
    });
});

describe('Location pictures → Bible (apply)', () => {
    it('data:/blob: pictures go through putMedia under a MediaKey (never saved as data/blob); unmatched bell once', async () => {
        const puts: { key: string; type: string }[] = [];
        const writes: { locId: string; urls: string[] }[] = [];
        const bells: string[] = [];
        const plan = await migrateLocationRefsToBible(
            { 'Int. Mill': 'data:image/png;base64,AAAA', ROOF: 'blob:http://localhost/1', Barn: 'https://x/barn.jpg' },
            {
                projectId: 'P1',
                locations: [{ id: 'L1', name: 'INT. MILL' }, { id: 'L2', name: 'barn', referenceImageUrls: ['https://x/old.jpg'] }],
                putMedia: async (_b, meta) => { puts.push({ key: meta.mediaKey, type: meta.type }); },
                updateLocation: (locId, u) => { writes.push({ locId, urls: u.referenceImageUrls }); },
                bell: (m) => bells.push(m),
                toBlob: async () => new Blob(['x']),
            },
        );
        expect(puts.length).toBe(1);
        expect(puts[0].type).toBe('bible');
        expect(puts[0].key).toMatch(/^bible-ref:P1:L1:locref-int_mill$/);
        const mill = writes.find((w) => w.locId === 'L1')!;
        expect(mill.urls).toEqual([puts[0].key]);
        for (const w of writes) for (const u of w.urls) expect(u).not.toMatch(/^(data:|blob:)/);
        expect(writes.find((w) => w.locId === 'L2')!.urls).toEqual(['https://x/old.jpg', 'https://x/barn.jpg']);
        expect(plan.unmatched).toEqual(['ROOF']);
        expect(bells).toEqual(['1 location picture had no Bible location: ROOF']);
    });
    it('a picture that fails to save is not written to the Bible and rings loudly', async () => {
        const writes: unknown[] = [];
        const bells: string[] = [];
        const plan = await migrateLocationRefsToBible({ MILL: 'data:x' }, {
            projectId: 'P1', locations: [{ id: 'L1', name: 'Mill' }],
            putMedia: async () => { throw new Error('disk full'); },
            updateLocation: (...a) => { writes.push(a); },
            bell: (m) => bells.push(m),
            toBlob: async () => new Blob(['x']),
        });
        expect(writes).toEqual([]);
        expect(plan.updates).toEqual([]);
        expect(bells[0]).toMatch(/could not be saved to the Bible/);
    });
});

describe('Bible location Reference Photos now persist (they were dropped before)', () => {
    it('updateLocation({ referenceImageUrls }) round-trips through the project entity', async () => {
        const { updateLocation, addLocation } = await import('@/lib/bible-actions');
        addLocation({ id: 'loc-mill', name: 'MILL', angles: [], environment: 'interior', timeOfDay: 'day', keyFeatures: [], shotIds: [] } as any);
        updateLocation('loc-mill', { referenceImageUrls: ['bible-reference:P:loc-mill:a', 'bible-reference:P:loc-mill:b'] });
        const ent = useProjectStore.getState().project!.bibleEntities.find((e) => e.id === 'loc-mill')!;
        expect(ent.media?.locationRefs).toEqual(['bible-reference:P:loc-mill:a', 'bible-reference:P:loc-mill:b']);
        const loc = bibleEntitiesToProductionBibles([ent]).locations[0];
        expect(loc.referenceImageUrls).toEqual(['bible-reference:P:loc-mill:a', 'bible-reference:P:loc-mill:b']);
    });
});
