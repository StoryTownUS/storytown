/**
 * Klotho First (2026-10-21): a blank timeline saved over a full cut and there was no earlier copy.
 * These pin the three fixes in ltx-persist: identity guard, empty-over-full guard, earlier saves.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getProjectData, __resetProjectData } from '@/lib/project-data-store';

vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrls: async () => new Map() }));
vi.mock('@/lib/local-footage', () => ({
    LOCAL_PREFIX: 'local:', isLocalPath: (p?: string) => !!p && p.startsWith('local:'), localIdOf: () => undefined,
    urlForLocal: async () => null, linkState: async () => 'ok', getRecord: async () => null,
}));

const mem = new Map<string, string>();
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
};

import { saveLtxProject, listLtxVersions, restoreLtxVersion, reportOfflineFootage, getUnresolvedFootage } from '@/components/vpb/ltx/ltx-persist';
import { useErrorLogStore, kindOf } from '@/stores/error-log-store';

const proj = (id: string, clips: number) => ({
    version: 2, id, name: 'Muybridge', createdAt: 1, updatedAt: 1, bins: {}, assets: [],
    timelines: [{ id: 'tl-1', name: 'Timeline', createdAt: 1, tracks: [], subtitles: [],
        clips: Array.from({ length: clips }, (_, i) => ({ id: `c${i}` })) }],
    activeTimelineId: 'tl-1',
}) as any;
const stored = (pid: string) => JSON.parse(getProjectData(`st:ltx-project:${pid}`)!).project.timelines[0].clips.length;
const alarms = () => useErrorLogStore.getState().entries.filter(e => kindOf(e) !== 'success' && kindOf(e) !== 'info');

describe('timeline saves can never wipe a cut', () => {
    beforeEach(async () => { await __resetProjectData(); mem.clear(); useErrorLogStore.getState().clearAll(); });

    it('refuses an empty timeline over one with clips, and rings the Bell', () => {
        expect(saveLtxProject('K', proj('K', 5))).toBe(true);
        expect(saveLtxProject('K', proj('K', 0))).toBe(false);
        expect(stored('K')).toBe(5);
        expect(alarms()[0]?.message).toMatch(/Kept your saved timeline \(5 clips\)/);
    });

    it("refuses another project's timeline saved under this project's name", () => {
        saveLtxProject('K', proj('K', 5));
        expect(saveLtxProject('K', proj('AXON', 7))).toBe(false);
        expect(stored('K')).toBe(5);
        expect(kindOf(alarms()[0])).toBe('error');
    });

    it('keeps the cut it replaces as an earlier save, and can put it back', () => {
        saveLtxProject('K', proj('K', 5));
        saveLtxProject('K', proj('K', 2));        // clips went away → earlier save kept
        const v = listLtxVersions('K');
        expect(v[0].clips).toBe(5);
        expect(restoreLtxVersion('K', v[0].at)).toBe(true);
        expect(stored('K')).toBe(5);
        expect(listLtxVersions('K')[0].clips).toBe(2);   // the restore itself can be undone
    });

    /* Owner (2026-10-21): "the last three versions should be enough… with enough time in between".
       These pin the spacing rules — three kept, an hour apart, and nothing lost on a restore. */
    it('keeps exactly 3 earlier saves — a fourth an hour later pushes the oldest out', () => {
        const t0 = Date.now();
        for (let h = 0; h < 5; h++) {
            vi.setSystemTime(t0 + h * 61 * 60_000);
            saveLtxProject('K', proj('K', 5 + h));
        }
        const v = listLtxVersions('K');
        expect(v).toHaveLength(3);
        // each of the first four replaced the last, so each was kept; the fifth pushed 5 out.
        expect(v.map(x => x.clips)).toEqual([8, 7, 6]);
        expect(v[0].at - v[1].at).toBeGreaterThanOrEqual(60 * 60_000);
        expect(stored('K')).toBe(9);     // the live save holds the newest cut
    });

    it('two saves 10 minutes apart make one earlier save, not two', () => {
        const t0 = Date.now();
        vi.setSystemTime(t0);
        saveLtxProject('K', proj('K', 1));
        saveLtxProject('K', proj('K', 2));               // the cut being replaced → earlier save #1
        vi.setSystemTime(t0 + 10 * 60_000);
        saveLtxProject('K', proj('K', 3));               // only 10 min later → no new earlier save
        expect(listLtxVersions('K')).toHaveLength(1);
        vi.setSystemTime(t0 + 65 * 60_000);
        saveLtxProject('K', proj('K', 4));               // an hour on → now it keeps one
        expect(listLtxVersions('K')).toHaveLength(2);
    });

    it('a save replaces the previous cut, so the list is points in time and never grows on its own', () => {
        const t0 = Date.now();
        saveLtxProject('K', proj('K', 1));
        for (let h = 1; h <= 4; h++) {
            vi.setSystemTime(t0 + h * 61 * 60_000);
            saveLtxProject('K', proj('K', 1 + h));
        }
        const v = listLtxVersions('K');
        expect(v).toHaveLength(3);
        expect(v.map(x => x.clips)).toEqual([4, 3, 2]);   // three points in time, an hour apart
        expect(stored('K')).toBe(5);                      // the live save holds the newest cut
    });

    it('a routine save does NOT ring the Bell (owner 2026-11-14 — the save indicator covers saving)', () => {
        saveLtxProject('K', proj('K', 1));
        saveLtxProject('K', proj('K', 2));
        expect(useErrorLogStore.getState().entries.filter(e => e.message === 'Timeline saved')).toHaveLength(0);
    });

    it('a clip whose file the browser cannot open is named offline — bar + Bell, never silent', () => {
        const a = (id: string, type: string, path: string) => ({ id, type, path, prompt: 'Imported: x' }) as any;
        const out = reportOfflineFootage([
            a('1', 'audio', '/home/x/StoryTown/temp-soundtrack.wav'),       // XML import, file not found
            a('2', 'audio', 'C:\\Users\\x\\drum.wav'),
            a('3', 'video', 'blob:http://localhost/abc'),                   // plays
            a('4', 'audio', 'local:lf-1'),                                  // a link: the reconnect flow owns it
        ]);
        expect(out.map(o => o.name)).toEqual(['temp-soundtrack.wav', 'drum.wav']);
        expect(getUnresolvedFootage().every(o => o.state === 'offline')).toBe(true);
        expect(alarms()[0]?.message).toMatch(/2 files are offline/);
    });
});
