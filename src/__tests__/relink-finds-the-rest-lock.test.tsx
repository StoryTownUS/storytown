// @vitest-environment jsdom
/* relink-finds-the-rest LOCK (owner 2026-12-15, Premiere-style): "if the user selects one file and the app finds it
   automatically it should search for the rest of the files and relink on its own."
   Chrome needs a fresh click for a folder, so after a single Relink with others still offline the Import window offers
   "Find the rest" — the folder picker opens in the picked file's folder (startIn = its handle) and every other offline
   file found by name relinks at once. Loud result; identity by media ref id, never row position.
   Real local-footage.ts (fake IndexedDB); only the browser's pickers are stubbed. No network, no paid call. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ParsedMediaRef } from '@/vendor/ltx-editor/frontend/lib/timeline-import';

vi.mock('@/vendor/ltx-editor/frontend/views/editor/editor-store', () => ({
    useEditorStore: () => true,
    useEditorActions: () => ({ closeImportTimelineModal: vi.fn(), importParsedTimeline: vi.fn() }),
    useEditorGetState: () => () => ({}),
}));

import { ImportTimelineModal } from '@/vendor/ltx-editor/frontend/components/ImportTimelineModal';
import { setPendingImport } from '@/components/vpb/ltx/muybridge-handle';

const ref = (id: string, name: string): ParsedMediaRef => ({ id, name, path: `/old/drive/${name}`, duration: 5, type: 'video' });
// Methods on the prototype: the handle is stored in IndexedDB, so it must be structured-cloneable (own props only).
class FakeFile { kind = 'file'; constructor(public name: string) {} async getFile() { return new File(['x'], this.name, { type: 'video/mp4' }); } }
class FakeDir { kind = 'directory'; name = 'shoot'; constructor(private names: string[]) {} async *values() { for (const n of this.names) yield new FakeFile(n); } }
const fileHandle = (name: string) => new FakeFile(name);
const dirHandle = (names: string[]) => new FakeDir(names);
const fresh = (msg = 'Must be handling a user gesture') => Object.assign(new Error(msg), { name: 'SecurityError' });

let root: Root; let host: HTMLDivElement;
const w = window as unknown as { showOpenFilePicker?: unknown; showDirectoryPicker?: unknown };

async function open(refs: ParsedMediaRef[]) {
    setPendingImport({ fileName: 't.xml', parsed: { name: 't', fps: 24, duration: 10, videoTrackCount: 1, audioTrackCount: 0, mediaRefs: refs, clips: [], format: 'fcp7xml' } });
    await act(async () => { root.render(<ImportTimelineModal projectId="p1" />); });
}
const rowOf = (name: string) => [...host.querySelectorAll('div')].find(d => d.className.includes('px-3 py-2') && d.textContent?.includes(name))!;
const relinkRow = async (name: string) => {
    const btn = [...rowOf(name).querySelectorAll('button')].find(b => b.textContent?.includes('Relink'))!;
    await act(async () => { btn.click(); });
    // settled = an offer, a result note or a loud line shows, or no other file was offline — never a fixed sleep (flaked under load)
    await vi.waitFor(async () => {
        await act(async () => {});
        const othersOffline = [...host.querySelectorAll('button')].some(b => b.textContent?.trim() === 'Relink');
        expect(!!offer() || !!note() || /Couldn't/.test(host.textContent ?? '') || (isLinked(name) && !othersOffline)).toBe(true);
    });
};
const findRest = async () => {
    const btn = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Find the rest'))!;
    await act(async () => { btn.click(); });
    await vi.waitFor(async () => { await act(async () => {}); expect(note() ?? host.textContent?.match(/Couldn't search/)?.[0]).toBeTruthy(); });
};
const offer = () => host.querySelector('[data-testid="find-rest-offer"]')?.textContent ?? null;
const note = () => host.querySelector('[data-testid="find-rest-note"]')?.textContent ?? null;
const isLinked = (name: string) => !rowOf(name).textContent?.includes('Relink');

beforeEach(() => {
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => { act(() => root.unmount()); host.remove(); delete w.showOpenFilePicker; delete w.showDirectoryPicker; setPendingImport(null); });

describe('relink one file → the app finds the rest', () => {
    it('(1) single relink with others offline → the offer, with the right count (browser wanted a fresh click)', async () => {
        w.showOpenFilePicker = vi.fn(async () => [fileHandle('interview_02.mp4')]);
        w.showDirectoryPicker = vi.fn(async () => { throw fresh(); });
        await open([ref('m1', 'interview_01.mp4'), ref('m2', 'interview_02.mp4'), ref('m3', 'broll.mp4')]);
        await relinkRow('interview_02.mp4');
        expect(w.showDirectoryPicker).toHaveBeenCalledTimes(1);   // tried directly first
        expect(offer()).toContain('Found interview_02.mp4. Look for the other 2 in the same folder?');
        expect(offer()).toContain('Find the rest');
    });

    it('(2) Find the rest, folder holds 2 of 2 → all relinked, offer gone, opens in the picked file\'s folder', async () => {
        const picked = fileHandle('interview_02.mp4');
        w.showOpenFilePicker = vi.fn(async () => [picked]);
        const dir = vi.fn().mockRejectedValueOnce(fresh()).mockResolvedValue(dirHandle(['interview_01.mp4', 'BROLL.mp4', 'other.mov']));
        w.showDirectoryPicker = dir;
        await open([ref('m1', 'interview_01.mp4'), ref('m2', 'interview_02.mp4'), ref('m3', 'broll.mp4')]);
        await relinkRow('interview_02.mp4');
        await findRest();
        expect(dir.mock.calls[1][0]).toMatchObject({ startIn: picked });
        expect(offer()).toBeNull();
        expect(note()).toBe('Relinked 2 more — 0 still offline.');
        for (const n of ['interview_01.mp4', 'interview_02.mp4', 'broll.mp4']) expect(isLinked(n)).toBe(true);
    });

    it('(3) folder holds 1 of 2 → loud "1 still offline: <name>"', async () => {
        w.showOpenFilePicker = vi.fn(async () => [fileHandle('interview_02.mp4')]);
        w.showDirectoryPicker = vi.fn().mockRejectedValueOnce(fresh()).mockResolvedValue(dirHandle(['interview_01.mp4']));
        await open([ref('m1', 'interview_01.mp4'), ref('m2', 'interview_02.mp4'), ref('m3', 'broll.mp4')]);
        await relinkRow('interview_02.mp4');
        await findRest();
        expect(note()).toBe('Relinked 1 more — 1 still offline: broll.mp4');
        expect(isLinked('broll.mp4')).toBe(false);
    });

    it('(4) no others offline → no offer, no folder picker', async () => {
        w.showOpenFilePicker = vi.fn(async () => [fileHandle('solo.mp4')]);
        w.showDirectoryPicker = vi.fn();
        await open([ref('m1', 'solo.mp4')]);
        await relinkRow('solo.mp4');
        expect(w.showDirectoryPicker).not.toHaveBeenCalled();
        expect(offer()).toBeNull();
        expect(isLinked('solo.mp4')).toBe(true);
    });

    it('(5) identity by media ref id, not row position — and the browser allowing it skips the offer', async () => {
        // The relinked row is the LAST one; the found file belongs to the MIDDLE row. No offer: picker allowed directly.
        w.showOpenFilePicker = vi.fn(async () => [fileHandle('c.mp4')]);
        w.showDirectoryPicker = vi.fn(async () => dirHandle(['b.mp4']));
        await open([ref('zz', 'a.mp4'), ref('aa', 'b.mp4'), ref('mm', 'c.mp4')]);
        await relinkRow('c.mp4');
        expect(offer()).toBeNull();
        expect(note()).toBe('Relinked 1 more — 1 still offline: a.mp4');
        expect(isLinked('a.mp4')).toBe(false);
        expect(isLinked('b.mp4')).toBe(true);
        expect(isLinked('c.mp4')).toBe(true);
    });

    it('a folder error that is not "needs a click" is loud, never an offer', async () => {
        w.showOpenFilePicker = vi.fn(async () => [fileHandle('a.mp4')]);
        w.showDirectoryPicker = vi.fn(async () => { throw Object.assign(new Error('disk gone'), { name: 'NotFoundError' }); });
        await open([ref('1', 'a.mp4'), ref('2', 'b.mp4')]);
        await relinkRow('a.mp4');
        expect(offer()).toBeNull();
        expect(host.textContent).toContain("Couldn't search that folder: disk gone");
    });
});
