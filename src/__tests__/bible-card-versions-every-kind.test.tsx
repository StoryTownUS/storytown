// @vitest-environment jsdom
/* BIBLE CARD VERSIONS fix round 1 (owner 2026-11-26, coat-versions-2) — live: Leo's (a CHARACTER) open card showed NO
   versions strip and NO "Used in N shots" line: the strip was mounted inside renderLooksStrip, which only locations and
   props call. Rule: ONE strip per open card, under the main picture, for every kind. Plus the AD's words: a shot made
   before versions were recorded is UNKNOWN — never "on v1", never "older". No paid calls. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useProjectStore } from '@/stores/project-store';
import type { Project } from '@/lib/schema';
import { versionsReport } from '@/lib/bible-versions';

vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/bible', useSearchParams: () => new URLSearchParams() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pv = [{ v: 1, mediaKey: 'k1', madeAt: 1 }, { v: 2, mediaKey: 'k2', madeAt: 2 }];
const ent = (id: string, type: string, name: string) => ({ id, type, name, description: '', shotIds: [], media: { imageRef: 'k2', imageVersions: ['k1'], pictureVersions: pv } });
function fixture(): Project {
    return {
        id: 'p1', name: 'Leo test', binAssets: [],
        scenes: [{ id: 's1', heading: 'INT. DINER', location: 'Diner', timeOfDay: 'NIGHT', characterIds: ['leo'], order: 0 }],
        bibleEntities: [ent('leo', 'character', 'Leo'), ent('diner', 'location', 'Diner'), ent('coat', 'object', 'Coat')],
        // Four shots made before versions were recorded (no entityVersions on their take) — the live Leo case.
        shotRows: ['a', 'b', 'c', 'd'].map((x, i) => ({ id: `r${x}`, sceneId: 's1', order: i, characterIds: ['leo'], locationId: 'diner', propIds: ['coat'],
            media: { imageRef: `t${x}`, imageVersionMeta: [{ ref: `t${x}`, generatedAt: i }] } })),
    } as unknown as Project;
}
beforeEach(() => { document.body.innerHTML = ''; useProjectStore.setState({ project: fixture() }); });

describe('the open card shows ONE versions strip for every kind', () => {
    const cards = {
        character: { characters: [{ id: 'leo', name: 'Leo', imageUrl: 'blob:k2', looks: [] }], locations: [], objects: [] },
        location: { characters: [], locations: [{ id: 'diner', name: 'Diner', imageUrl: 'blob:k2', looks: [], zones: [] }], objects: [] },
        object: { characters: [], locations: [], objects: [{ id: 'coat', name: 'Coat', imageUrl: 'blob:k2', looks: [] }] },
    } as const;
    const ids = { character: 'leo', location: 'diner', object: 'coat' } as const;
    for (const type of ['character', 'location', 'object'] as const) {
        it(`${type}: exactly one "Used in" line`, async () => {
            const { BibleDetailPanel } = await import('@/components/bible/BibleStudio');
            const noop = () => {};
            const host = document.createElement('div'); document.body.appendChild(host);
            const root = createRoot(host);
            await act(async () => {
                root.render(React.createElement(BibleDetailPanel as React.ComponentType<Record<string, unknown>>, {
                    selectedCard: { id: ids[type], type }, ...cards[type],
                    updateCharacterBible: noop, updateLocationBible: noop, updateObjectBible: noop,
                    removeCharacterBible: noop, removeLocationBible: noop, removeObjectBible: noop,
                    addLocationZone: noop, updateLocationZone: noop, removeLocationZone: noop, setCanonicalZone: noop, generateOneImage: noop,
                    scenes: [], generatingCards: new Set(), sceneLabelMap: new Map(), onClose: noop, onOpenLightbox: noop, providerConfig: {},
                }));
            });
            const lines = [...document.body.querySelectorAll('.bdp-usedin')];
            expect(lines).toHaveLength(1);
            expect(lines[0].textContent).toMatch(/Used in 4 shots/);
            expect(document.body.querySelectorAll('.bdp-versions')).toHaveLength(1);
            await act(async () => root.unmount());
            document.body.innerHTML = '';
        }, 60_000); // the whole card mounts (first import is slow under the full suite)
    }
});

describe('versionsReport — true sentence first: a not-recorded shot\'s version is UNKNOWN', () => {
    it('four not-recorded shots: says "not known", never "on v1" / "older" for them, no remake offer', () => {
        const t = versionsReport(useProjectStore.getState().project!, 'leo');
        expect(t).toMatch(/4 made before versions were recorded \(.+\) — which picture they used is not known/);
        expect(t).toMatch(/No shot is known to use an older picture/);
        expect(t).not.toMatch(/on an older one/);
        expect(t).not.toMatch(/\bon v1\b/);
        expect(t).not.toMatch(/0 on this version/);
        expect(t).toMatch(/never say they use v1 or an older picture/i);
        expect(t).toMatch(/only as the director's explicit choice/i);
    });
    it('a recorded older shot still reads as older, with its version', () => {
        const p = fixture();
        (p.shotRows[0].media!.imageVersionMeta![0] as { entityVersions?: unknown }).entityVersions = [{ entityId: 'leo', slot: 'main', version: 1, mediaKey: 'k1' }];
        const t = versionsReport(p, 'leo');
        expect(t).toMatch(/1 on an older one \(.+ on v1\)/);
        expect(t).toMatch(/3 made before versions were recorded/);
        expect(t).toMatch(/You may offer to remake the older shots/);
    });
});
