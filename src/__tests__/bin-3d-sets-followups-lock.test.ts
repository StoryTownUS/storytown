/* LOCK — BIN 3D SETS FOLLOW-UPS (Axon live check 2026-11-29). See LOCKS.md row 2026-11-29.
     1. CARD PICTURE = a straight slice: the set's 360 gets its OWN thumb key (`@slice`, so an old squashed thumb is never
        shown again), made by bin-set3d-thumb with the set viewer's own pieces (imported, not copied): 90° wide, North.
     2. AD listBin = ONE row per 3D set ("Rosie's Diner — 3D set · 360 + walk-in · 21 MB"), through the SAME
        listBinAssets + isHiddenSetPart + set3dBytes the Bin drawer/card use. The size = all three files.
     3. AD media drawer: double-click (and the picture's click) on a 3D set = openBinSet (= openLocationSetViewer). */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BinAsset } from '@/lib/schema';
import { MediaKey } from '@/lib/schema';

const MB = 1024 * 1024;
// A real Rosie's build: 12 MB pano + the 500k splat + a 2 MB collider ≈ 21 MB (the "42 MB" was a test example).
const SIZES: Record<string, number> = { pano: 12 * MB, 'splat-500k': 7 * MB, collider: 2 * MB };
const set = (part: 'pano' | 'splat-500k' | 'collider'): BinAsset => ({
    id: `${part}-t1`, mediaKey: MediaKey.bibleWorldPart('p1', 'loc1', part, 't1'), type: 'set3d', entityId: 'loc1',
    label: part === 'pano' ? "Rosie's Diner — 3D set" : `Rosie's Diner — 3D set — ${part}`, usedOnTimeline: false, createdAt: 1,
    width: 4096, height: 2048,
});
const ASSETS: BinAsset[] = [
    set('pano'), set('splat-500k'), set('collider'),
    { id: 'pic', mediaKey: 'shot-img:p1:s1:t1', type: 'shot', label: 'Still one', usedOnTimeline: false, createdAt: 1, width: 16, height: 9 },
];

vi.mock('@/stores/project-store', () => {
    const store = () => ({ project: { name: 'Film', binAssets: ASSETS, binFolders: [], shotRows: [], bibleEntities: [], scenes: [] } });
    return { useProjectStore: Object.assign(() => undefined, { getState: store }) };
});
vi.mock('@/lib/media-store', () => ({
    getMedia: async (key: string) => {
        const part = key.startsWith('bible-world:') ? key.split(':')[3] : null;
        return new Blob([new Uint8Array(part ? SIZES[part] : 1024)]);
    },
    onMediaWritten: () => {},
    putMedia: async () => {},
}));

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('bin-3d-sets follow-ups lock', () => {
    it('1. the set card picture: own slice key, the viewer’s own maths, 90° wide on the card shape', async () => {
        const { thumbKeyOf } = await import('@/lib/bin-set3d');
        expect(thumbKeyOf(set('pano').mediaKey)).toBe(`thumb:${set('pano').mediaKey}@slice`);
        expect(thumbKeyOf('shot-img:p1:s1:t1')).toBe('thumb:shot-img:p1:s1:t1');
        const { verticalFov } = await import('@/lib/coverage/geometry');
        const { SLICE_LENS_MM, SLICE_W, SLICE_H } = await import('@/lib/bin-set3d-thumb');
        const aspect = SLICE_W / SLICE_H;
        expect(aspect).toBeCloseTo(16 / 9, 2);                                    // .bin-asset-card__thumb aspect-ratio
        const hFov = 2 * Math.atan(Math.tan((verticalFov(SLICE_LENS_MM, aspect) * Math.PI) / 360) * aspect) * 180 / Math.PI;
        expect(hFov).toBeCloseTo(90, 5);
        const t = src('lib/bin-set3d-thumb.ts');
        for (const s of ["import('@/lib/set3d/set-scene')", "import('@/lib/set3d/set-files')", "import('@/lib/coverage/geometry')",
            'makePanoramaSphere(THREE, tex)', 'lookDir(0, 0)', 'assertSetViewNotBlank']) expect(t).toContain(s);
        expect(t).not.toMatch(/createObjectURL|SphereGeometry/);                 // imported, not copied; no blob: kept
        expect(src('lib/media-url-cache.ts')).toMatch(/if \(tKey\.endsWith\('@slice'\)\) thumbBlob = await makeSetSliceThumb\(full\)/);
        expect(src('components/vpb/BinDrawer.tsx')).toContain('getCachedMediaUrl(thumbKeyOf(a.mediaKey)) || (isSet3dFile(a) ? undefined');
    });

    it('2. listBin: ONE row per 3D set, the real total of its files, like the Bin', async () => {
        const { listBin } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await listBin.run({});
        expect(r.ok).toBe(true);
        const rows = (r.data as { rows: Array<{ id: string; sizeBytes: number; set3dLine?: string }> }).rows;
        expect(rows.map((x) => x.id).sort()).toEqual(['pano-t1', 'pic']);       // walk-in + collision = parts, no rows
        const setRow = rows.find((x) => x.id === 'pano-t1')!;
        expect(setRow.sizeBytes).toBe(21 * MB);
        expect(setRow.set3dLine).toBe('360 + walk-in · 21 MB');
        expect(r.say).toContain("Rosie's Diner — 3D set · 360 + walk-in · 21 MB");
        expect(r.message).toContain('openLocationSet, location loc1');
        expect(r.message).toContain('[id pano-t1]');
        expect(src('components/vpb/BinAssetCard.tsx')).toMatch(/import \{[^}]*set3dBytes[^}]*\} from '@\/lib\/bin-set3d'/);
        expect(src('lib/bin-store.ts')).toContain('if (isHiddenSetPart(a)) return false;');
    });

    it('3. AD media drawer: double-click and the picture click on a set open the set viewer', () => {
        const d = src('components/assistant-director/ADTakesDrawer.tsx');
        expect(d).toContain("onDoubleClick={() => { if (a.type === 'set3d') { openBinSet(a); return; }");
        expect(d).toContain("onOpen={a.type === 'set3d' ? () => openBinSet(a) : undefined}");
        expect(src('components/assistant-director/MakeBox.tsx')).toContain('if (onOpen) { onOpen(); return; }');
        expect(src('components/vpb/use-bin-item-actions.ts')).toMatch(/export function openBinSet[\s\S]{0,200}openLocationSetViewer\(asset\.entityId\)/);
    });
});
