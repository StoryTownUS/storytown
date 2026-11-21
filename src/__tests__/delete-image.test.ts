import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import * as store from '@/lib/media-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject, createBibleEntity } from '@/lib/schema';

vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const img = (n: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, n, n + 1, n + 2, 0xff, 0xd9]).toString('base64')}`;

describe('deleteImage — erase one picture from where the user is looking at it', () => {
    it('removes that take from the card, the Bin item and the stored file; keeps the other take', async () => {
        const p = createProject('t');
        const ent = { ...createBibleEntity('character', 'Nous'), id: 'ent-1' };
        useProjectStore.setState({ project: { ...p, binAssets: [], bibleEntities: [ent] } });
        const { persistBibleImage } = await import('@/lib/bible-media');
        const { deleteImage } = await import('@/lib/delete-image');

        // Two takes: A (kept), then B (the one on screen, to delete)
        const urlA = img(1);
        const urlB = img(50);
        expect(await persistBibleImage('character', 'ent-1', urlA)).toBe(true);
        expect(await persistBibleImage('character', 'ent-1', urlB)).toBe(true);
        let e = useProjectStore.getState().project!.bibleEntities[0];
        const keyA = e.media!.imageVersions![0];
        const keyB = e.media!.imageRef!;
        expect(useProjectStore.getState().project!.binAssets!.length).toBe(2);

        const r = await deleteImage(urlB);
        expect(r.binItems).toBe(1);
        e = useProjectStore.getState().project!.bibleEntities[0];
        expect(e.media!.imageRef).toBe(keyA);                 // the remaining take is promoted
        expect(e.media!.imageVersions).toEqual([]);
        expect(useProjectStore.getState().project!.binAssets!.length).toBe(1);
        expect(await store.getMedia(keyB)).toBeNull();        // its file is gone
        expect(await store.getMedia(keyA)).not.toBeNull();    // the other take is untouched
    });
});
