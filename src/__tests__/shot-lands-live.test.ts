/**
 * Card F (2026-10-22) — a finished shot must show + sound immediately. Two live bugs:
 *
 *  Bug 2 — the panel's "Native sound" switch only steers the GENERATION REQUEST. MiniMax H3 Max
 *  and FLUX 3 Max return sound even when it was Off, and the runner then dropped that sound from
 *  the timeline (`shot.generateAudio !== false && await fileHasSound(...)`), so the timeline lied
 *  about the shot's own file. RULE: the timeline shows what is IN the file.
 *
 *  Bug 1 — the card's video is read from the SAVED cut (`savedClipMedia`), which is written by the
 *  editor's autosave AFTER the runner links the clip. Nothing re-ran the card effect, so the card
 *  kept showing its words until a reload. `saveLtxProject` now announces every landed save
 *  (`LTX_SAVED_EVENT`); the canvas re-reads the cut on that event.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrls: async () => new Map() }));
vi.mock('@/lib/local-footage', () => ({
    LOCAL_PREFIX: 'local:', isLocalPath: (p?: string) => !!p && p.startsWith('local:'), localIdOf: () => undefined,
    urlForLocal: async () => null, linkState: async () => 'ok', getRecord: async () => null,
}));

const mem = new Map<string, string>();
// The modules under test want a real EventTarget window (dispatchEvent + addEventListener).
const bus = new EventTarget();
(globalThis as any).window = {
    dispatchEvent: (e: Event) => bus.dispatchEvent(e),
    addEventListener: (t: string, f: EventListener) => bus.addEventListener(t, f),
    removeEventListener: (t: string, f: EventListener) => bus.removeEventListener(t, f),
};
(globalThis as any).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
};

import { shouldPlaceSound } from '@/components/vpb/ltx/use-segment-runner';
import { saveLtxProject, LTX_SAVED_EVENT } from '@/components/vpb/ltx/ltx-persist';

const proj = (id: string, clips: number) => ({
    version: 2, id, name: 'Muybridge', createdAt: 1, updatedAt: 1, bins: {}, assets: [],
    timelines: [{ id: 'tl-1', name: 'Timeline', createdAt: 1, tracks: [], subtitles: [],
        clips: Array.from({ length: clips }, (_, i) => ({ id: `c${i}` })) }],
    activeTimelineId: 'tl-1',
}) as any;

describe('Bug 2 — the timeline shows what is IN the file, not what the switch said', () => {
    it('places the linked sound when the file has sound — even though the panel switch was Off', () => {
        // generateAudio:false still produced a file with an audio track (H3 Max / FLUX 3 Max).
        expect(shouldPlaceSound(true)).toBe(true);
    });

    it('places nothing when the file really has no sound', () => {
        expect(shouldPlaceSound(false)).toBe(false);
    });
});

describe('Bug 1 — a landed save is announced so the canvas re-reads the cut', () => {
    beforeEach(() => { mem.clear(); });

    it('announces the project id on a successful save', () => {
        const seen: string[] = [];
        const onSaved = (e: Event) => seen.push((e as CustomEvent<{ projectId: string }>).detail.projectId);
        (window as unknown as EventTarget).addEventListener(LTX_SAVED_EVENT, onSaved);
        try {
            expect(saveLtxProject('K', proj('K', 3))).toBe(true);
        } finally { (window as unknown as EventTarget).removeEventListener(LTX_SAVED_EVENT, onSaved); }
        expect(seen).toEqual(['K']);
    });

    it('stays silent when the save is refused (nothing landed, so nothing to re-read)', () => {
        saveLtxProject('K', proj('K', 5));
        let fired = 0;
        const onSaved = () => { fired += 1; };
        (window as unknown as EventTarget).addEventListener(LTX_SAVED_EVENT, onSaved);
        try {
            expect(saveLtxProject('K', proj('K', 0))).toBe(false);   // empty-over-full guard
            expect(saveLtxProject('K', proj('AXON', 7))).toBe(false); // identity guard
        } finally { (window as unknown as EventTarget).removeEventListener(LTX_SAVED_EVENT, onSaved); }
        expect(fired).toBe(0);
    });
});
