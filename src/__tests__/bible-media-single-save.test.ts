import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import * as store from '@/lib/media-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject } from '@/lib/schema';
import { persistBibleImage } from '@/lib/bible-media';

vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

const P = '5fd8b167-e578-4a72-aaaa-0000000000ee';
const dataUrl = (seed: number) => {
    const bytes = new Uint8Array(60_000).map((_, i) => (i * seed) % 251);
    return `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;
};

describe('persistBibleImage (the ONE Bible image save)', () => {
    it('versions takes, stores identical pictures once, and picking a version never copies it', async () => {
        useProjectStore.setState({ project: { ...createProject('t'), id: P, binAssets: [], bibleEntities: [{ id: 'nous', type: 'character', name: 'Nous', createdAt: 1, updatedAt: 1 } as never] } });
        const ent = () => useProjectStore.getState().project!.bibleEntities.find(e => e.id === 'nous')!;

        expect(await persistBibleImage('character', 'nous', dataUrl(3))).toBe(true);
        const first = ent().media!.imageRef!;
        expect(await persistBibleImage('character', 'nous', dataUrl(5))).toBe(true);
        expect(ent().media!.imageVersions).toEqual([first]);

        // same picture saved again → new take name, but still ONE stored file and ONE Bin item for it
        expect(await persistBibleImage('character', 'nous', dataUrl(5))).toBe(true);
        expect(await store.listKeys('cas:')).toHaveLength(2);
        expect(useProjectStore.getState().project!.binAssets).toHaveLength(2);

        // picking the first version: re-point only — no new key, no new Bin item
        const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
        setCachedMediaUrl(first, 'blob:first');
        const keysBefore = (await store.listKeys()).length;
        expect(await persistBibleImage('character', 'nous', 'blob:first', { isSelection: true })).toBe(true);
        expect(ent().media!.imageRef).toBe(first);
        expect((await store.listKeys()).length).toBe(keysBefore);
        expect(useProjectStore.getState().project!.binAssets).toHaveLength(2);
    });

    it('the same picture saved over and over never grows the versions strip (Nous had 19 identical takes)', async () => {
        useProjectStore.setState({ project: { ...createProject('t'), id: P, binAssets: [], bibleEntities: [{ id: 'nous2', type: 'character', name: 'Nous', createdAt: 1, updatedAt: 1 } as never] } });
        const ent = () => useProjectStore.getState().project!.bibleEntities.find(e => e.id === 'nous2')!;
        await persistBibleImage('character', 'nous2', dataUrl(3));
        await persistBibleImage('character', 'nous2', dataUrl(5));
        for (let i = 0; i < 5; i++) await persistBibleImage('character', 'nous2', dataUrl(5)); // current pic again
        expect(ent().media!.imageVersions).toHaveLength(1);
        const cur = ent().media!.imageRef;
        await persistBibleImage('character', 'nous2', dataUrl(3)); // an earlier pic, url not cached → swap, not add
        expect(ent().media!.imageVersions).toEqual([cur]);
    });

    it('fails loudly (returns false) for an unknown card instead of dropping the image', async () => {
        expect(await persistBibleImage('character', 'nope', dataUrl(9))).toBe(false);
    });
});
