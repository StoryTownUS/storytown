/**
 * Muybridge saves each finished clip under TWO names (old output-video:… + new transition-video:…).
 * Before 2026-10-08 that uploaded the video to the cloud twice (Alejandro's storage: 115 MB + 115 MB
 * of the same clips). Guard: the bytes go up ONCE, at full size; the second name is only a tiny pointer.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const uploads: Array<{ key: string; size: number }> = [];
vi.mock('@/lib/media-cloud', () => ({
    scheduleUpload: (_u: string, key: string, blob: Blob) => { uploads.push({ key, size: blob.size }); return Promise.resolve(); },
    deleteFromCloud: () => Promise.resolve(),
}));
vi.mock('@/lib/user-storage', async (orig) => ({ ...(await orig<object>()), getUserId: () => 'user-1' }));

import * as store from '@/lib/media-store';

const P = '5fd8b167-e578-4a72-bbbb-0000000000bb';
const clip = new Blob([new Uint8Array(2_000_000).map((_, i) => (i * 7) % 251)], { type: 'video/mp4' });

describe('Muybridge clip: one cloud upload, full size', () => {
    beforeEach(async () => { uploads.length = 0; await store.purgeProjectMedia(P); });

    it('the same clip under the old and new names uploads its bytes once', async () => {
        await store.putMedia(`output-video:${P}:output-1`, clip);
        await store.putMedia(`transition-video:${P}:sc1-1a-1b:take-1`, clip);
        await new Promise((r) => setTimeout(r, 50)); // cloudUpload is fire-and-forget (dynamic import)
        const big = uploads.filter((u) => u.size > 10_000);
        expect(big).toHaveLength(1);
        expect(big[0].size).toBe(clip.size);           // full size, not shrunk
        expect(big[0].key.startsWith('cas:')).toBe(true);
        expect(uploads.filter((u) => u.size <= 10_000)).toHaveLength(2); // two tiny name pointers
    });
});
