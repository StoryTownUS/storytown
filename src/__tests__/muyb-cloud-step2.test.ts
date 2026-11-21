/* MUYB-CLOUD step 2 — the Muybridge cut + its shots travel WITH the project (project_data), not
   just this browser's localStorage.
   - `syncMuybridgeCut` (project-store.ts) merges the two independent choke points (ltx-persist.ts's
     `saveLtxProject` supplies `cut`, segment-store's `save` supplies `segments`) into ONE field.
   - `reconcileCloudMuybridgeCut` (ltx-persist.ts) pulls that cloud copy back down into this
     browser's localStorage BEFORE the editor mounts, but only when it's actually newer, and never
     lets an empty/smaller cloud copy clobber more local work (same guards as a normal save). */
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

import { saveLtxProject, reconcileCloudMuybridgeCut, listLtxVersions, type Saved } from '@/components/vpb/ltx/ltx-persist';
import { useProjectStore, syncMuybridgeCut } from '@/stores/project-store';
import { useSegments, segmentStorageKey } from '@/stores/segment-store';
import { useErrorLogStore } from '@/stores/error-log-store';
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

const segment = (id: string): Segment => ({ id, timelineId: 'tl' } as unknown as Segment);

function baseProject(overrides: Partial<Project> = {}): Project {
    return {
        version: 1, id: 'p1', name: 'Untitled', storyVision: '', scenes: [], shotRows: [],
        bibleEntities: [], currentPhase: 'develop', sequenceMode: 'narrative',
        createdAt: Date.now(), updatedAt: Date.now(), ...overrides,
    } as Project;
}

describe('MUYB-CLOUD step 2 · the cut round-trips through project_data', () => {
    beforeEach(async () => {
        await __resetProjectData();
        localStorage.clear();
        repo.saveProject.mockClear();
        useProjectStore.getState().newProject('Muybridge Only');
        useProjectStore.setState((s) => ({ project: s.project ? { ...s.project, id: 'p1' } : s.project }));
        useSegments.setState({ projectId: '', segments: [], openId: null, selectedIds: [] });
    });

    it('saveLtxProject writes project.muybridgeCut.cut; segment save merges in .segments without losing the cut', () => {
        saveLtxProject('p1', ltxProject('p1', 2));
        let cut = useProjectStore.getState().project?.muybridgeCut;
        expect(cut?.cut).toBeTruthy();
        expect((cut?.segments ?? []).length).toBe(0);

        useSegments.getState().useProject('p1');
        useSegments.getState().setAll([segment('s1')]);

        cut = useProjectStore.getState().project?.muybridgeCut;
        expect(cut?.cut).toBeTruthy(); // the cut half survived the segments-only write
        expect(cut?.segments?.map((s) => s.id)).toEqual(['s1']);
    });

    it('an older cloud cut never overwrites a newer local one', () => {
        saveLtxProject('p1', ltxProject('p1', 3));
        const localRaw = getProjectData('st:ltx-project:p1')!;

        reconcileCloudMuybridgeCut('p1', {
            savedAt: 1, // older than what saveLtxProject just stamped
            cut: { project: ltxProject('p1', 1), mediaKeys: {}, savedAt: 1 } as Saved,
            segments: [],
        });

        expect(getProjectData('st:ltx-project:p1')).toBe(localRaw); // untouched
    });

    it('a newer cloud cut restores into localStorage before the editor reads it', () => {
        saveLtxProject('p1', ltxProject('p1', 1));
        const cloudSaved: Saved = { project: ltxProject('p1', 5), mediaKeys: {}, savedAt: Date.now() + 100_000 };

        reconcileCloudMuybridgeCut('p1', { savedAt: cloudSaved.savedAt!, cut: cloudSaved, segments: ['s1', 's2'].map(segment) });

        const restored = JSON.parse(getProjectData('st:ltx-project:p1')!) as Saved;
        expect(restored.project.timelines[0].clips.length).toBe(5);
        const restoredSegs = JSON.parse(getProjectData(segmentStorageKey('p1'))!) as Segment[];
        expect(restoredSegs.map((s) => s.id)).toEqual(['s1', 's2']);
    });

    it('an empty cloud cut never overwrites local clips', () => {
        saveLtxProject('p1', ltxProject('p1', 4));
        const localRaw = getProjectData('st:ltx-project:p1')!;
        const cloudSaved: Saved = { project: ltxProject('p1', 0), mediaKeys: {}, savedAt: Date.now() + 100_000 };

        reconcileCloudMuybridgeCut('p1', { savedAt: cloudSaved.savedAt!, cut: cloudSaved, segments: [] });

        expect(getProjectData('st:ltx-project:p1')).toBe(localRaw); // GUARD 2 refused it
    });

    it('syncMuybridgeCut is a no-op for a project that is not the one currently open', () => {
        const before = useProjectStore.getState().project;
        syncMuybridgeCut('some-other-project', { cut: { project: ltxProject('x', 1), mediaKeys: {} } });
        expect(useProjectStore.getState().project).toBe(before);
    });

    /* REVIEW FIX (2026-11-07): `syncMuybridgeCut` used to stamp `savedAt: Date.now()` a few ms
       AFTER `saveLtxProject` stamped the local `Saved.savedAt` — two different clocks a few ms
       apart meant the cloud copy looked "newer" than the identical local copy on EVERY reopen,
       so `reconcileCloudMuybridgeCut` restored it every time: a false "Timeline restored from the
       cloud" success toast, plus a duplicate `keepVersion` push into the history ring. Fixed by
       making `savedAt` the cut blob's OWN clock — same clock on both sides, so a reopen with the
       identical cut is now a true no-op. */
    it('REVIEW FIX: reopening with the cut\'s own savedAt is a true no-op — no restore, no duplicate history entry, no false toast', () => {
        saveLtxProject('p1', ltxProject('p1', 2));
        const localRaw = getProjectData('st:ltx-project:p1')!;
        const histBefore = listLtxVersions('p1').length;
        useErrorLogStore.setState({ entries: [], unreadCount: 0 });

        // This is exactly what a reopen hands reconcileCloudMuybridgeCut: the SAME muybridgeCut
        // syncMuybridgeCut just wrote (cut's own savedAt, no second Date.now() stamp).
        const cut = useProjectStore.getState().project?.muybridgeCut;
        expect(cut?.savedAt).toBeTruthy();

        reconcileCloudMuybridgeCut('p1', cut!);

        expect(getProjectData('st:ltx-project:p1')).toBe(localRaw); // untouched — no restore ran
        expect(listLtxVersions('p1').length).toBe(histBefore); // no duplicate pushed into the history ring
        const bellMessages = useErrorLogStore.getState().entries.map((e) => e.message);
        expect(bellMessages.some((m) => m.includes('restored from the cloud'))).toBe(false); // no false toast
    });

    it('REVIEW FIX: a segments-only save never bumps the cut\'s own savedAt clock', () => {
        saveLtxProject('p1', ltxProject('p1', 2));
        const cutSavedAtBefore = useProjectStore.getState().project?.muybridgeCut?.savedAt;
        expect(cutSavedAtBefore).toBeTruthy();

        useSegments.getState().useProject('p1');
        useSegments.getState().setAll([segment('s1')]); // segment-store's own `save` → syncMuybridgeCut({ segments })

        const after = useProjectStore.getState().project?.muybridgeCut;
        expect(after?.savedAt).toBe(cutSavedAtBefore); // the cut's clock did not move — only the cut's own save moves it
        expect(after?.segments?.map((s) => s.id)).toEqual(['s1']);
    });

    it('REVIEW FIX: a cloud copy saved 1000ms later with more clips still restores', () => {
        saveLtxProject('p1', ltxProject('p1', 2));
        const localSavedAt = useProjectStore.getState().project?.muybridgeCut?.savedAt as number;
        const cloudSaved: Saved = { project: ltxProject('p1', 5), mediaKeys: {}, savedAt: localSavedAt + 1000 };

        reconcileCloudMuybridgeCut('p1', { savedAt: cloudSaved.savedAt!, cut: cloudSaved, segments: [] });

        const restored = JSON.parse(getProjectData('st:ltx-project:p1')!) as Saved;
        expect(restored.project.timelines[0].clips.length).toBe(5);
    });

    /* FIX 2 (2026-11-07): "other computer" — only st:segments:<pid> went missing, the local cut
       (st:ltx-project:<pid>) is still the SAME one the cloud has (cloud.savedAt is NOT newer).
       The old code bailed out of the whole function on that one `cloud.savedAt > local` gate
       before ever looking at the shots half — so the cloud copy never brought the shots back. */
    it('FIX 2: local cut present+current but local segments missing — shots still restore from the cloud', () => {
        saveLtxProject('p1', ltxProject('p1', 2));
        const cut = useProjectStore.getState().project?.muybridgeCut;
        expect(cut?.savedAt).toBeTruthy();

        // "another computer": the browser's st:segments:<pid> is gone, st:ltx-project:<pid> stays.
        expect(getProjectData(segmentStorageKey('p1'))).toBeNull();

        reconcileCloudMuybridgeCut('p1', { savedAt: cut!.savedAt, cut: cut!.cut, segments: ['s1', 's2'].map(segment) });

        const restoredSegs = JSON.parse(getProjectData(segmentStorageKey('p1'))!) as Segment[];
        expect(restoredSegs.map((s) => s.id)).toEqual(['s1', 's2']);
    });

    it('FIX 2: local cut present+current but local segments missing — the cut itself is left untouched', () => {
        saveLtxProject('p1', ltxProject('p1', 2));
        const cut = useProjectStore.getState().project?.muybridgeCut;
        const localRaw = getProjectData('st:ltx-project:p1')!;

        reconcileCloudMuybridgeCut('p1', { savedAt: cut!.savedAt, cut: cut!.cut, segments: ['s1'].map(segment) });

        expect(getProjectData('st:ltx-project:p1')).toBe(localRaw); // cut part unchanged — not newer, so not restored
    });

    it('FIX 2: a project saved with Muybridge shots before clipCount tracking existed becomes real on reopen', () => {
        // Simulate an OLD saved project: a muybridgeCut with real clips, but project.muybridge was
        // never written (saved before MUYB-CLOUD step 1).
        useProjectStore.setState((s) => ({
            project: s.project ? { ...s.project, muybridge: undefined, muybridgeCut: undefined } : s.project,
        }));
        expect(useProjectStore.getState().project?.muybridge?.clipCount ?? 0).toBe(0);

        const cloudSaved: Saved = { project: ltxProject('p1', 3), mediaKeys: {}, savedAt: Date.now() - 50_000 };
        reconcileCloudMuybridgeCut('p1', { savedAt: cloudSaved.savedAt!, cut: cloudSaved, segments: [] });

        expect(useProjectStore.getState().project?.muybridge?.clipCount).toBe(3); // promoted → isRealProject now true
    });
});
