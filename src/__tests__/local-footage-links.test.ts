/* Edit-first (2026-10-16): footage imported from the user's own drive is LINKED, never uploaded.
   The saved cut must hold local:<id> links (never a dead blob: URL), and a reload must bring
   the clip back — or report it (needs the browser's OK / moved), never silently drop it. */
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
    vi.stubGlobal('window', globalThis);   // the saver only runs in a browser
}

// The vault: the thumbnail key resolves to a URL.
vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrls: async (keys: string[]) => new Map(keys.map((k) => [k, `vault://${k}`])),
}));

// The file-handle layer: one file is readable, one needs the user's OK again, one was deleted.
const states: Record<string, 'ready' | 'needs-permission' | 'missing'> = {};
vi.mock('@/lib/local-footage', async (orig) => {
    const real = await orig<typeof import('@/lib/local-footage')>();
    return {
        ...real,
        urlForLocal: async (id: string) => (states[id] === 'ready' ? `blob:live-${id}` : null),
        linkState: async (id: string) => states[id] ?? 'missing',
        getRecord: async (id: string) => ({ id, name: `${id}.mov` }),
    };
});

import { saveLtxProject, loadLtxProject, rememberAssetLocal, getUnresolvedFootage, rememberPathKey, rememberAssetMediaKey, pinAssetPath } from '@/components/vpb/ltx/ltx-persist';

const asset = (id: string, path: string) => ({
    id, type: 'video', path, prompt: `Imported: ${id}.mov`, resolution: '1920x1080', duration: 4, createdAt: 1,
    smallThumbnailPath: 'blob:thumb', bigThumbnailPath: 'blob:thumb',
});
const project = (assets: ReturnType<typeof asset>[]) => ({
    version: 2, id: 'p', name: 'Muybridge', createdAt: 1, updatedAt: 1, bins: {}, assets,
    timelines: [{ id: 'tl', name: 'Timeline', createdAt: 1, tracks: [], subtitles: [],
        clips: assets.map((a, i) => ({ id: `c${i}`, assetId: a.id, asset: a, type: 'video', startTime: i * 4, duration: 4, trimStart: 0, trimEnd: 0, speed: 1 })) }],
    activeTimelineId: 'tl',
}) as never;

describe('linked footage survives a reload', () => {
    beforeEach(async () => { await __resetProjectData(); localStorage.clear(); for (const k of Object.keys(states)) delete states[k]; });

    it('saves a local: link and the preview key — never a blob: URL', () => {
        rememberAssetLocal('a1', 'lf-1', 'footage-thumb:p:lf-1');
        saveLtxProject('proj-1', project([asset('a1', 'blob:session-only')]));
        const raw = getProjectData('st:ltx-project:proj-1')!;
        expect(raw).toContain('"path":"local:lf-1"');
        expect(raw).not.toContain('blob:');
        expect(JSON.parse(raw).thumbKeys).toEqual({ a1: 'footage-thumb:p:lf-1' });
    });

    it('on reload: a readable file plays again, on the Bin AND on the timeline clip', async () => {
        rememberAssetLocal('a1', 'lf-1', 'footage-thumb:p:lf-1');
        saveLtxProject('proj-2', project([asset('a1', 'blob:x')]));
        states['lf-1'] = 'ready';
        const p = (await loadLtxProject('proj-2'))!;
        expect(p.assets[0].path).toBe('blob:live-lf-1');
        expect(p.assets[0].smallThumbnailPath).toBe('vault://footage-thumb:p:lf-1');
        expect(p.timelines[0].clips[0].asset!.path).toBe('blob:live-lf-1');
        expect(getUnresolvedFootage()).toEqual([]);
    });

    it('on reload: files needing the OK again, or moved, are REPORTED by name — not dropped', async () => {
        rememberAssetLocal('a1', 'lf-ok', null);
        rememberAssetLocal('a2', 'lf-gone', null);
        saveLtxProject('proj-3', project([asset('a1', 'blob:x'), asset('a2', 'blob:y')]));
        states['lf-ok'] = 'needs-permission';
        states['lf-gone'] = 'missing';
        const p = (await loadLtxProject('proj-3'))!;
        expect(p.assets.map((a) => a.path)).toEqual(['local:lf-ok', 'local:lf-gone']); // kept, not lost
        const u = getUnresolvedFootage();
        expect(u.map((x) => [x.localId, x.state, x.name])).toEqual([
            ['lf-ok', 'needs-permission', 'lf-ok.mov'],
            ['lf-gone', 'missing', 'lf-gone.mov'],
        ]);
    });

    it('vault clips (made in StoryTown) still save and reload exactly as before', async () => {
        const { rememberAssetMediaKey } = await import('@/components/vpb/ltx/ltx-persist');
        rememberAssetMediaKey('g1', 'transition-video:p:x');
        saveLtxProject('proj-4', project([asset('g1', 'blob:gen')]));
        const raw = getProjectData('st:ltx-project:proj-4')!;
        expect(raw).not.toContain('local:');
        const p = (await loadLtxProject('proj-4'))!;
        expect(p.assets[0].path).toBe('vault://transition-video:p:x');
    });

    it('takes made in the editor (Animate / New take / Edit picture) survive a reload; no blob: is saved', async () => {
        // a vault clip with an original + a new AI take
        rememberAssetMediaKey('g2', 'transition-video:p:orig');
        pinAssetPath('g2', 'blob:orig-session');
        rememberPathKey('blob:take2-session', 'edit-take-video:p:t2');
        const a = { ...asset('g2', 'blob:take2-session'), activeTakeIndex: 1,
            takes: [{ path: 'blob:orig-session', createdAt: 1 }, { path: 'blob:take2-session', createdAt: 2 }] };
        saveLtxProject('proj-5', project([a as never]));
        const raw = getProjectData('st:ltx-project:proj-5')!;
        expect(raw).not.toContain('blob:');
        const saved = JSON.parse(raw);
        expect(saved.takeKeys.g2).toEqual({ 0: 'transition-video:p:orig', 1: 'edit-take-video:p:t2' });
        const p = (await loadLtxProject('proj-5'))!;
        expect(p.assets[0].takes!.map(t => t.path)).toEqual(['vault://transition-video:p:orig', 'vault://edit-take-video:p:t2']);
        expect(p.assets[0].path).toBe('vault://edit-take-video:p:t2');        // the active take plays
    });

    it('a linked file from the computer keeps its link in take 0 when an AI take is added', async () => {
        rememberAssetLocal('l3', 'lf-3', null);
        rememberPathKey('blob:ai-take', 'edit-take-video:p:t9');
        const a = { ...asset('l3', 'blob:ai-take'), activeTakeIndex: 1,
            takes: [{ path: 'blob:file-session', createdAt: 1 }, { path: 'blob:ai-take', createdAt: 2 }] };
        saveLtxProject('proj-6', project([a as never]));
        const raw = getProjectData('st:ltx-project:proj-6')!;
        expect(raw).not.toContain('blob:');
        expect(JSON.parse(raw).project.assets[0].takes[0].path).toBe('local:lf-3');
        states['lf-3'] = 'ready';
        const p = (await loadLtxProject('proj-6'))!;
        expect(p.assets[0].takes!.map(t => t.path)).toEqual(['blob:live-lf-3', 'vault://edit-take-video:p:t9']);
        expect(p.assets[0].path).toBe('vault://edit-take-video:p:t9');
    });

    it('a module reload that forgets the links never makes the next autosave wipe a good saved cut', () => {
        rememberAssetLocal('r1', 'lf-r1', 'footage-thumb:p:lf-r1');
        rememberAssetMediaKey('r2', 'transition-video:p:r2');
        saveLtxProject('proj-7', project([asset('r1', 'blob:a'), asset('r2', 'blob:b')]));
        // simulate the bug: every in-memory table emptied (what a hot reload did)
        const g = (globalThis as unknown as { __stLtxPersist: Record<string, Map<string, string>> }).__stLtxPersist;
        Object.values(g).forEach((m) => m.clear());
        // the editor still holds session URLs and autosaves
        saveLtxProject('proj-7', project([asset('r1', 'blob:a2'), asset('r2', 'blob:b2')]));
        const saved = JSON.parse(getProjectData('st:ltx-project:proj-7')!);
        expect(JSON.stringify(saved.project)).not.toContain('blob:');
        expect(saved.project.assets[0].path).toBe('local:lf-r1');
        expect(saved.localIds).toEqual({ r1: 'lf-r1' });
        expect(saved.mediaKeys).toEqual({ r2: 'transition-video:p:r2' });
        expect(saved.thumbKeys).toEqual({ r1: 'footage-thumb:p:lf-r1' });
    });
});
