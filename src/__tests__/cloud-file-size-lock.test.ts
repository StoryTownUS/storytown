/* LOCK (owner 2026-11-13): a file over the cloud's per-file limit is NOT uploaded and NOT queued for retry —
 * it stays on this computer, the Bell says so ONCE, console.warn (never console.error). The server's own
 * "exceeded the maximum allowed size" is treated the same. Real upload errors stay loud and queued. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CLOUD_FILE_LIMIT_BYTES, tooBigWords, cloudFileName, isTooBigServerError } from '@/lib/plan-limits';

const upload = vi.fn();
vi.mock('@/lib/supabase', () => ({
    getSupabase: () => ({
        rpc: async () => ({ data: { used: 0, limit: null }, error: null }),
        storage: { from: () => ({ upload }) },
    }),
}));
const bell = vi.fn();
vi.mock('@/stores/error-log-store', () => ({ bell: (...a: unknown[]) => bell(...a) }));

const bigBlob = (type = 'application/zip') => ({ size: CLOUD_FILE_LIMIT_BYTES + 1, type }) as unknown as Blob;

async function pendingKeys(): Promise<string[]> {
    const { scopedIdbName } = await import('@/lib/user-storage');
    return new Promise((resolve) => {
        const r = indexedDB.open(scopedIdbName('storytown-upload-queue'), 1);
        r.onupgradeneeded = () => r.result.createObjectStore('pending', { keyPath: 'key' });
        r.onsuccess = () => {
            const q = r.result.transaction('pending').objectStore('pending').getAllKeys();
            q.onsuccess = () => { r.result.close(); resolve(q.result as string[]); };
        };
    });
}

describe('cloud per-file limit', () => {
    beforeEach(() => { upload.mockReset(); bell.mockReset(); });

    it('the words name the file, its size and the limit, and say it stays here', () => {
        expect(tooBigWords(cloudFileName('finishing:grade:ltx-2-3-quality-hdr:1:exr'), 120 * 1024 ** 2, 50 * 1024 ** 2))
            .toBe('The HDR EXR frames (zip) is too big for cloud backup (120 MB, limit 50 MB) — it stays on this computer.');
        expect(isTooBigServerError({ message: 'The object exceeded the maximum allowed size', statusCode: '413' })).toBe(true);
        expect(isTooBigServerError({ message: 'new row violates row-level security policy', statusCode: '403' })).toBe(false);
    });

    it('over the limit: never sent, never queued, one bell, no console.error', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { scheduleUpload } = await import('@/lib/media-cloud');
        await scheduleUpload('u1', 'finishing:grade:ltx-2-3-quality-hdr:9:exr', bigBlob());
        await scheduleUpload('u1', 'finishing:grade:ltx-2-3-quality-hdr:9:exr', bigBlob());
        expect(upload).not.toHaveBeenCalled();
        expect(await pendingKeys()).not.toContain('finishing:grade:ltx-2-3-quality-hdr:9:exr');
        expect(bell).toHaveBeenCalledTimes(1);
        expect(bell.mock.calls[0][0]).toMatch(/too big for cloud backup .* it stays on this computer\.$/);
        expect(err).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledTimes(1);
        err.mockRestore(); warn.mockRestore();
    });

    it("the server's size refusal is treated the same (limit lowered on the dashboard)", async () => {
        upload.mockResolvedValue({ error: { message: 'The object exceeded the maximum allowed size', statusCode: '413', status: 400 } });
        const { scheduleUpload } = await import('@/lib/media-cloud');
        await scheduleUpload('u1', 'cas:p:abc', { size: 1024, type: 'video/mp4' } as unknown as Blob);
        expect(upload).toHaveBeenCalledTimes(1);
        expect(await pendingKeys()).not.toContain('cas:p:abc');
        expect(bell).toHaveBeenCalledTimes(1);
        expect(bell.mock.calls[0][0]).toBe('A video file is too big for cloud backup (1 MB) — it stays on this computer.');
    });

    it('a real upload error stays loud and queued for retry', async () => {
        upload.mockResolvedValue({ error: { message: 'Internal Server Error', statusCode: '500', status: 500 } });
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { scheduleUpload } = await import('@/lib/media-cloud');
        await scheduleUpload('u1', 'cas:p:flaky', { size: 1024, type: 'image/png' } as unknown as Blob);
        expect(err).toHaveBeenCalled();
        expect(await pendingKeys()).toContain('cas:p:flaky');
        expect(bell).not.toHaveBeenCalled();
        err.mockRestore();
    });
});
