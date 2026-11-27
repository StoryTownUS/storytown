/* ═══════════════════════════════════════════════════════════════
   AD-7 / Hole 5 (2026-10-23) — the AD can list the pictures in the Bin.

   GAP: asked to wire "any two stills from my Bin", the AD said it couldn't see the
   Bin's still inventory. The tool `listBin` must read the SAME inventory the Bin
   panel's grid renders — `listBinAssets` (@/lib/bin-store), the plain accessor over
   the identical `project.binAssets` array `useBinAssets()` reads — never an AD-only
   copy. ONE action, two doors.

   These tests hold the AD tool to that: it DELEGATES to `listBinAssets`, filters by
   kind + folder, reports each asset's MediaKey + id (target by id, never position),
   and refuses loudly (ok:false) on a bad folder name.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { BinAsset, BinFolder } from '@/lib/schema';

let ASSETS: BinAsset[] = [];
let FOLDERS: BinFolder[] = [];

// zustand's `useProjectStore(selector)` is called by the hooks only; the AD path uses
// `.getState()`. Provide a callable that exposes getState and never runs as a hook.
vi.mock('@/stores/project-store', () => {
    const store = () => ({ project: { name: 'TestFilm', binAssets: ASSETS, binFolders: FOLDERS, shotRows: [], bibleEntities: [], scenes: [] } });
    const hook = Object.assign(() => undefined, { getState: store });
    return { useProjectStore: hook };
});

// The blob reader: size comes from here. No real IDB in tests.
vi.mock('@/lib/media-store', () => ({
    getMedia: async (key: string) => (key === 'missing' ? null : new Blob([new Uint8Array(2 * 1024 * 1024)])),
}));

import { listBin } from '@/lib/assistant-director/ad-muybridge-tools';
import { binAssetKind, readBinAssets } from '@/lib/bin-store';

const asset = (over: Partial<BinAsset> & { id: string; mediaKey: string }): BinAsset => ({
    type: 'shot', usedOnTimeline: false, createdAt: 1, label: 'A shot',
    ...over,
});

describe('listBin — the AD reads the Bin through the panel’s own door', () => {
    beforeEach(() => {
        ASSETS = [
            asset({ id: 'ba-1', mediaKey: 'shot-img:proj:s1:t1', label: 'Still one' }),
            asset({ id: 'ba-2', mediaKey: 'shot-img:proj:s2:t1', label: 'Still two', folderId: 'bf-a' }),
            asset({ id: 'ba-3', mediaKey: 'shot-video:proj:s1:t1', label: 'Clip one' }),
            asset({ id: 'ba-4', mediaKey: 'shot-audio:proj:vo:t1', label: 'Voice one' }),
        ];
        FOLDERS = [{ id: 'bf-a', label: 'Coverage from 1A', type: 'manual', createdAt: 1 }];
    });

    it('reads the SAME array the Bin panel reads (never an AD-only copy)', async () => {
        const r = await listBin.run({});
        expect(r.ok).toBe(true);
        const rows = (r.data as { rows: Array<{ id: string; mediaKey: string; kind: string }> }).rows;
        // One row per asset in readBinAssets() — the panel's own source.
        expect(rows.map((x) => x.id).sort()).toEqual(readBinAssets().map((a) => a.id).sort());
        // Each row carries the durable MediaKey (what setSegmentPicture needs) and its id.
        const one = rows.find((x) => x.id === 'ba-1')!;
        expect(one.mediaKey).toBe('shot-img:proj:s1:t1');
        expect(r.message).toContain('shot-img:proj:s1:t1');
        expect(r.message).toContain('[id ba-1]');
    });

    it('kind=still returns ONLY stills — the two pictures, never the clip or the sound', async () => {
        const r = await listBin.run({ kind: 'still' });
        expect(r.ok).toBe(true);
        const rows = (r.data as { rows: Array<{ id: string; kind: string }> }).rows;
        expect(rows.map((x) => x.id).sort()).toEqual(['ba-1', 'ba-2']);
        expect(rows.every((x) => x.kind === 'still')).toBe(true);
    });

    it('bin= filters by folder LABEL (resolved to its id, not guessed)', async () => {
        const r = await listBin.run({ bin: 'Coverage from 1A' });
        expect(r.ok).toBe(true);
        const rows = (r.data as { rows: Array<{ id: string }> }).rows;
        expect(rows.map((x) => x.id)).toEqual(['ba-2']);
    });

    it('bin= filters by folder ID too', async () => {
        const r = await listBin.run({ bin: 'bf-a' });
        expect((r.data as { rows: Array<{ id: string }> }).rows.map((x) => x.id)).toEqual(['ba-2']);
    });

    it('refuses LOUDLY (ok:false) for an unknown folder — never an empty lie', async () => {
        const r = await listBin.run({ bin: 'No Such Bin' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/no Bin folder/i);
    });

    it('refuses LOUDLY (ok:false) for a bad kind', async () => {
        const r = await listBin.run({ kind: 'picture' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/kind must be/i);
    });

    it('an empty Bin says so plainly, not an error', async () => {
        ASSETS = [];
        const r = await listBin.run({});
        expect(r.ok).toBe(true);
        expect(String(r.message)).toMatch(/Bin is empty/i);
    });

    it('size comes from the stored blob; a missing blob is reported honestly, row still listed', async () => {
        ASSETS = [asset({ id: 'ba-x', mediaKey: 'missing', label: 'Gone' })];
        const r = await listBin.run({});
        const rows = (r.data as { rows: Array<{ id: string; sizeBytes: number | null }> }).rows;
        expect(rows).toHaveLength(1);
        expect(rows[0].sizeBytes).toBeNull();
        expect(r.message).toMatch(/size unknown/);
    });
});

describe('binAssetKind — the ONE classification the panel chips and the AD share', () => {
    it('classifies by key prefix when no MIME is known (shot-img vs shot-video vs shot-audio)', () => {
        expect(binAssetKind(asset({ id: 'a', mediaKey: 'shot-img:p:s:t' }))).toBe('still');
        expect(binAssetKind(asset({ id: 'b', mediaKey: 'shot-video:p:s:t' }))).toBe('video');
        expect(binAssetKind(asset({ id: 'c', mediaKey: 'shot-audio:p:vo:t' }))).toBe('audio');
    });

    it('a resolved blob MIME wins over a stale prefix (what the panel passes)', () => {
        const mimeOf = () => 'video/mp4';
        expect(binAssetKind(asset({ id: 'a', mediaKey: 'shot-img:p:s:t' }), mimeOf)).toBe('video');
    });
});
