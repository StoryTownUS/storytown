/**
 * "One file, stored once" — regression guard for the 2026-10-08 duplicate-media bug.
 * The same pixels saved under any number of names must be stored ONCE, and the Bin must show
 * ONE item for it. See .hermes/dogfood/DESIGN-media-store-once.md.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import * as store from '@/lib/media-store';
import { putMediaToBin } from '@/lib/bin-media';
import { reindexOrphanMedia } from '@/lib/bin-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject } from '@/lib/schema';

const P = '5fd8b167-e578-4a72-aaaa-0000000000aa';
const make = (seed: number) => new Blob([new Uint8Array(60_000).map((_, i) => (i * seed) % 251)], { type: 'image/jpeg' });

describe('media stored once', () => {
    beforeEach(async () => {
        await store.purgeProjectMedia(P);
        useProjectStore.setState({ project: { ...createProject('t'), id: P, binAssets: [] } });
    });

    it('same image under 5 names is stored once and every name reads it back', async () => {
        const img = make(31);
        const names = [1, 2, 3, 4, 5].map(i => `bible-img:${P}:e:t${i}`);
        for (const n of names) await store.putMedia(n, img);
        expect(await store.listKeys('cas:')).toHaveLength(1);
        const back = await store.getMedia(names[3]);
        expect(back?.size).toBe(img.size);
        expect(back?.type).toBe('image/jpeg');
    });

    it('frees the file only when the last name lets go', async () => {
        const img = make(17);
        await store.putMedia(`shot-img:${P}:a`, img);
        await store.putMedia(`shot-img:${P}:b`, img);
        await store.deleteMedia(`shot-img:${P}:a`);
        expect(await store.getMedia(`shot-img:${P}:b`)).not.toBeNull();
        await store.deleteMedia(`shot-img:${P}:b`);
        expect(await store.listKeys('cas:')).toHaveLength(0);
    });

    it('the Bin shows ONE item for the same file saved three times, and no ghost items', async () => {
        const img = make(13);
        for (const t of ['A', 'B', 'C']) await putMediaToBin(img, { mediaKey: `bible-img:${P}:nous:${t}`, type: 'bible', label: t });
        expect(useProjectStore.getState().project!.binAssets).toHaveLength(1);
        await putMediaToBin(make(7), { mediaKey: `bible-img:${P}:nous:D`, type: 'bible', label: 'D' });
        expect(useProjectStore.getState().project!.binAssets).toHaveLength(2);
        expect(await reindexOrphanMedia(useProjectStore.getState().project!)).toHaveLength(0);
    });

    it('thumbnails and non-media are stored as-is (never pointers)', async () => {
        await store.putMedia(`thumb:bible-img:${P}:x`, new Blob([new Uint8Array(10)], { type: 'image/jpeg' }));
        expect((await store.getMedia(`thumb:bible-img:${P}:x`))?.size).toBe(10);
        await store.putMedia(`refs:${P}:json`, new Blob(['{}'], { type: 'application/json' }));
        expect((await store.getMedia(`refs:${P}:json`))?.type).toBe('application/json');
    });
});
