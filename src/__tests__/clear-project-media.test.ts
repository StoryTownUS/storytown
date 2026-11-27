import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import * as store from '@/lib/media-store';
import { putMediaToBin } from '@/lib/bin-media';
import { useProjectStore } from '@/stores/project-store';
import { createProject } from '@/lib/schema';
import { clearProjectMedia } from '@/lib/clear-project-media';

const P = '5fd8b167-e578-4a72-aaaa-0000000000cc';
const OTHER = '5fd8b167-e578-4a72-aaaa-0000000000dd';
const img = (s: number) => new Blob([new Uint8Array(60_000).map((_, i) => (i * s) % 251)], { type: 'image/jpeg' });

describe('clearProjectMedia', () => {
    it('removes this project\'s media + references, keeps text and other projects', async () => {
        const base = createProject('t');
        useProjectStore.setState({ project: { ...base, id: P, binAssets: [], bibleEntities: [{ id: 'nous', type: 'character', name: 'Nous', description: 'keep me', createdAt: 1, updatedAt: 1 } as never] } });
        await putMediaToBin(img(3), { mediaKey: `bible-img:${P}:nous:A`, type: 'bible' });
        await putMediaToBin(img(5), { mediaKey: `bible-img:${P}:nous:B`, type: 'bible' });
        useProjectStore.getState().updateBibleEntity('nous', { imageUrl: 'blob:x', media: { imageRef: `bible-img:${P}:nous:B`, imageVersions: [`bible-img:${P}:nous:A`] } } as never);
        await store.putMedia(`bible-img:${OTHER}:x:A`, img(9));

        const r = await clearProjectMedia();
        const p = useProjectStore.getState().project!;
        expect(r.binItems).toBe(2);
        expect(p.binAssets).toHaveLength(0);
        const nous = p.bibleEntities.find(e => e.id === 'nous')!;
        expect(nous.media?.imageRef).toBeUndefined();
        expect(nous.media?.imageVersions).toEqual([]);
        expect((nous as { description?: string }).description).toBe('keep me');
        expect((await store.listKeys()).filter(k => k.includes(P))).toHaveLength(0);
        expect(await store.getMedia(`bible-img:${OTHER}:x:A`)).not.toBeNull();
    });
});
