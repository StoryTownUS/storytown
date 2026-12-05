import { describe, it, expect, vi } from 'vitest';
import { isCloudConnectionError, withCloudRetry, noteCloudRecordFailure, noteCloudRecordOk, cloudRecordHealth, __resetCloudRecordHealth } from '@/lib/cloud-retry';

describe('cloud-retry contract (silent-recording-loss)', () => {
    it('tells "could not reach" from "the cloud said no"', () => {
        expect(isCloudConnectionError(new TypeError('fetch failed'))).toBe(true);
        const h2 = Object.assign(new Error('The session has been destroyed'), { code: 'ERR_HTTP2_INVALID_SESSION' });
        expect(isCloudConnectionError(new TypeError('fetch failed', { cause: h2 }))).toBe(true);
        expect(isCloudConnectionError({ name: 'AuthRetryableFetchError', message: 'fetch failed' })).toBe(true);
        expect(isCloudConnectionError({ name: 'AuthApiError', message: 'invalid JWT: token is expired' })).toBe(false);
        expect(isCloudConnectionError({ message: 'new row violates row-level security policy' })).toBe(false);
        expect(isCloudConnectionError(null)).toBe(false);
    });

    it('keeps record health per kind: failures count up, a success clears them', () => {
        __resetCloudRecordHealth();
        noteCloudRecordFailure('usage', 'fetch failed');
        noteCloudRecordFailure('usage', 'fetch failed');
        expect(cloudRecordHealth()).toEqual([expect.objectContaining({ kind: 'usage', failing: 2, lastError: 'fetch failed' })]);
        noteCloudRecordOk('usage');
        expect(cloudRecordHealth()[0].failing).toBe(0);
        __resetCloudRecordHealth();
    });

    it('retries a connection error once, then rethrows', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const ok = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce('saved');
        await expect(withCloudRetry('t', ok)).resolves.toBe('saved');
        expect(ok).toHaveBeenCalledTimes(2);
        const bad = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
        await expect(withCloudRetry('t', bad)).rejects.toThrow('fetch failed');
        expect(bad).toHaveBeenCalledTimes(2);
        const no = vi.fn().mockRejectedValue(new Error('invalid JWT'));
        await expect(withCloudRetry('t', no)).rejects.toThrow('invalid JWT');
        expect(no).toHaveBeenCalledTimes(1);
        warn.mockRestore(); err.mockRestore();
    });
});
