/* LOCK — BIN 3D SETS (owner 2026-11-29: "It should be properly named as 3D set, 360 image… a different icon or something
   that makes it different in the Bin"). See LOCKS.md row 2026-11-29.
     A. MIGRATION: old set files (type 'bible', key bible-world:) become type 'set3d' with plain names — ONE time,
        idempotent (a 2nd pass returns the SAME object; a later rename stays).
     B. ONE CARD PER SET: grouping gives exactly one 3D set card per location, apart from its pictures; the splat +
        collider are hidden parts, listed on the card (same build).
     C. OPEN = THE SET DOOR: the Bin's open calls openLocationSetViewer (the AD's openLocationSet function).
     D. NEW BUILDS save type 'set3d'; the Bin has a "3D sets" filter; double-click / menu route to the set door. */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BinAsset, Project } from '@/lib/schema';
import { MediaKey } from '@/lib/schema';
import { isHiddenSetPart, migrateSet3dAssets, set3dDownloadName, set3dPartsOf, set3dCardLine, setPartOf } from '@/lib/bin-set3d';
import { groupBinAssets } from '@/lib/bin-grouping';

const openSpy = vi.fn();
vi.mock('@/components/coverage/set-viewer-actions', () => ({ openLocationSetViewer: (id: string) => openSpy(id) }));

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const asset = (id: string, mediaKey: string, extra: Partial<BinAsset> = {}): BinAsset =>
    ({ id, mediaKey, type: 'bible', label: `Rosie's Diner — ${id}`, entityId: 'loc1', usedOnTimeline: false, createdAt: 1, ...extra });
const setFiles = (take: string) => (['splat-500k', 'pano', 'collider'] as const)
    .map((part) => asset(`${part}-${take}`, MediaKey.bibleWorldPart('p1', 'loc1', part, take)));
const project = (binAssets: BinAsset[]) => ({
    id: 'p1', bibleEntities: [{ id: 'loc1', type: 'location', name: "Rosie's Diner" }], binAssets,
}) as unknown as Project;

describe('bin-3d-sets lock', () => {
    it('A. migration: type set3d + plain names, once, idempotent', () => {
        const pic = asset('pic', 'bible-img:p1:loc1:1');
        const p0 = project([pic, ...setFiles('t1')]);
        const p1 = migrateSet3dAssets(p0);
        const sets = p1.binAssets!.filter((a) => a.type === 'set3d');
        expect(sets.map((a) => a.label).sort()).toEqual([
            "Rosie's Diner — 3D set", "Rosie's Diner — 3D set — collision shape", "Rosie's Diner — 3D set — walk-in set",
        ]);
        expect(p1.binAssets!.find((a) => a.id === 'pic')).toBe(pic);              // a picture is untouched
        expect(migrateSet3dAssets(p1)).toBe(p1);                                  // 2nd pass: same object, no write
        const renamed = { ...p1, binAssets: p1.binAssets!.map((a) => a.id === 'pano-t1' ? { ...a, label: 'My diner set' } : a) };
        expect(migrateSet3dAssets(renamed).binAssets!.find((a) => a.id === 'pano-t1')!.label).toBe('My diner set');
        expect(migrateSet3dAssets(project([pic]))).toEqual(project([pic]));
    });

    it('B. one card per set, parts hidden, parts listed by build', () => {
        const all = migrateSet3dAssets(project([asset('pic', 'bible-img:p1:loc1:1'), ...setFiles('t1'), ...setFiles('t2')])).binAssets!;
        const shown = all.filter((a) => !isHiddenSetPart(a));
        expect(shown.every((a) => setPartOf(a.mediaKey) !== 'splat-500k' && setPartOf(a.mediaKey) !== 'collider')).toBe(true);
        const groups = groupBinAssets(shown);
        const setCards = groups.filter((g) => g.primary.type === 'set3d');
        expect(setCards).toHaveLength(1);                                         // two builds → still ONE card
        expect(setCards[0].takes.every((t) => setPartOf(t.mediaKey) === 'pano')).toBe(true);
        expect(groups.find((g) => g.primary.id === 'pic')!.takes.some((t) => t.type === 'set3d')).toBe(false);
        const parts = set3dPartsOf(all, all.find((a) => a.id === 'pano-t2')!);
        expect(parts.map((a) => a.id)).toEqual(['pano-t2', 'splat-500k-t2', 'collider-t2']);
        expect(set3dDownloadName("Rosie's Diner", 'splat-500k')).toBe("Rosie's Diner 3D set.spz");
        expect(set3dCardLine('World Labs Marble 1.1', 42 * 1024 * 1024)).toBe('360 + walk-in · World Labs Marble 1.1 · 42 MB');
    });

    it('C. open = the set door (openLocationSetViewer, the AD openLocationSet function)', async () => {
        const { openBinSet } = await import('@/components/vpb/use-bin-item-actions');
        openBinSet(migrateSet3dAssets(project(setFiles('t1'))).binAssets!.find((a) => a.id === 'pano-t1')!);
        expect(openSpy).toHaveBeenCalledWith('loc1');
        expect(src('lib/assistant-director/ad-set-viewer-tools.ts')).toContain('openLocationSetViewer');
    });

    it('D. new builds save set3d; Bin filter + double-click + menu are wired', () => {
        expect(src('components/coverage/location-set-actions.ts')).toMatch(/putMediaToBin\(blob, \{ mediaKey, type: 'set3d'/);
        const drawer = src('components/vpb/BinDrawer.tsx');
        expect(drawer).toContain("{ key: 'sets3d',      label: '3D sets',     match: a => a.type === 'set3d' }");
        expect(drawer).toMatch(/!isComposePart\(a\) && !isHiddenSetPart\(a\)/);
        expect(drawer).toMatch(/if \(asset\.type === 'set3d'\) openBinSet\(asset\)/);
        expect(drawer).toContain('onOpenSet={openBinSet}');
        expect(src('components/vpb/BinContextMenu.tsx')).toContain('Open the set');
        expect(src('components/vpb/BinAssetCard.tsx')).toContain('from the 3D set');
        expect(src('stores/project-store.ts').match(/migrateSet3dAssets\(migrateOneBible/g)).toHaveLength(3);
    });
});
