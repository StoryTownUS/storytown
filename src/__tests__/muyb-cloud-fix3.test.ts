/* MUYB-CLOUD fix 3 — shots get their OWN save-time clock (`segmentsSavedAt`), independent of the
   LTX cut's `savedAt`. `reconcileCloudMuybridgeCut` (ltx-persist.ts) only lets a cloud copy of the
   shots replace the local ones when local shots are missing/empty, OR the cloud's own
   `segmentsSavedAt` is strictly newer than this browser's own shots-save clock
   (`localSegmentsSavedAt`, stamped by segment-store's `save` path). The old `segs.length >=
   localCount` rule is gone — a cloud copy with FEWER shots than local never wins, and one with an
   EQUAL OR GREATER count no longer wins just by count: it must actually be newer. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getProjectData, __resetProjectData } from '@/lib/project-data-store';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
    vi.stubGlobal('window', globalThis);
}

const repo = vi.hoisted(() => ({ saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));
vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrls: async (keys: string[]) => new Map(keys.map((k) => [k, `vault://${k}`])) }));

import { reconcileCloudMuybridgeCut, type Saved } from '@/components/vpb/ltx/ltx-persist';
import { useProjectStore } from '@/stores/project-store';
import { useSegments, segmentStorageKey } from '@/stores/segment-store';
import type { Project } from '@/lib/schema';
import type { Segment } from '@/lib/segments';

const ltxProject = (id: string, nClips: number) => ({
    version: 2, id, name: 'Muybridge', createdAt: 1, updatedAt: 1, bins: {}, assets: [],
    timelines: [{
        id: 'tl', name: 'Timeline', createdAt: 1, tracks: [], subtitles: [],
        clips: Array.from({ length: nClips }, (_, i) => ({
            id: `c${i}`, assetId: `a${i}`, type: 'video', startTime: i * 4, duration: 4, trimStart: 0, trimEnd: 0, speed: 1,
        })),
    }],
    activeTimelineId: 'tl',
}) as never;

const cloudCut = (nClips: number, savedAt: number): Saved => ({ project: ltxProject('p1', nClips), mediaKeys: {}, savedAt });

const segment = (id: string): Segment => ({ id, timelineId: 'tl' } as unknown as Segment);

function readLocalSegs(): string[] {
    try { return (JSON.parse(getProjectData(segmentStorageKey('p1')) || '[]') as Segment[]).map((s) => s.id); }
    catch { return []; }
}

describe('MUYB-CLOUD fix 3 · shots have their own save-time clock', () => {
    beforeEach(async () => {
        await __resetProjectData();
        localStorage.clear();
        repo.saveProject.mockClear();
        useProjectStore.getState().newProject('Muybridge Only');
        useProjectStore.setState((s) => ({ project: s.project ? { ...s.project, id: 'p1' } : s.project }));
        useSegments.setState({ projectId: '', segments: [], openId: null, selectedIds: [] });
    });

    it('equal count + local newer → local kept', () => {
        useSegments.getState().useProject('p1');
        useSegments.getState().setAll([segment('local-1'), segment('local-2')]);

        reconcileCloudMuybridgeCut('p1', {
            savedAt: 1,
            cut: cloudCut(0, 1),
            segments: [segment('cloud-1'), segment('cloud-2')],
            segmentsSavedAt: 1, // older than the local save that setAll just stamped
        });

        expect(readLocalSegs()).toEqual(['local-1', 'local-2']);
    });

    it('local empty → cloud restored', () => {
        reconcileCloudMuybridgeCut('p1', {
            savedAt: 1,
            cut: cloudCut(0, 1),
            segments: [segment('cloud-1'), segment('cloud-2')],
            segmentsSavedAt: Date.now() + 100_000,
        });

        expect(readLocalSegs()).toEqual(['cloud-1', 'cloud-2']);
    });

    it('cloud newer + same count → cloud restored', () => {
        useSegments.getState().useProject('p1');
        useSegments.getState().setAll([segment('local-1'), segment('local-2')]);

        reconcileCloudMuybridgeCut('p1', {
            savedAt: 1,
            cut: cloudCut(0, 1),
            segments: [segment('cloud-1'), segment('cloud-2')],
            segmentsSavedAt: Date.now() + 100_000, // strictly newer than the local save clock
        });

        expect(readLocalSegs()).toEqual(['cloud-1', 'cloud-2']);
    });

    it('fewer cloud shots → local kept (never fewer-over-more stays), even if the cloud clock is newer', () => {
        useSegments.getState().useProject('p1');
        useSegments.getState().setAll([segment('local-1'), segment('local-2'), segment('local-3')]);

        reconcileCloudMuybridgeCut('p1', {
            savedAt: 1,
            cut: cloudCut(0, 1),
            segments: [segment('cloud-1')],
            segmentsSavedAt: Date.now() + 100_000,
        });

        expect(readLocalSegs()).toEqual(['local-1', 'local-2', 'local-3']);
    });
});
