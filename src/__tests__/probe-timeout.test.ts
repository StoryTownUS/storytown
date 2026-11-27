import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { withTimeout } from '@/components/vpb/ltx/clip-ai';

describe('withTimeout', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('returns the fallback after `ms` when the promise never settles', async () => {
        const never = new Promise<string>(() => { /* never resolves — e.g. a <video> in a hidden tab */ });
        const result = withTimeout(never, 8000, 'fallback');
        vi.advanceTimersByTime(8000);
        await expect(result).resolves.toBe('fallback');
    });

    it('returns the real value when the promise settles first', async () => {
        const fast = new Promise<string>((resolve) => { setTimeout(() => resolve('real-value'), 10); });
        const result = withTimeout(fast, 8000, 'fallback');
        vi.advanceTimersByTime(10);
        await expect(result).resolves.toBe('real-value');
        // the fallback timer must be cleared — advancing well past `ms` must not change anything.
        vi.advanceTimersByTime(8000);
        await expect(result).resolves.toBe('real-value');
    });

    it('clears the timer once the promise settles (no dangling timer)', async () => {
        const clearSpy = vi.spyOn(global, 'clearTimeout');
        const fast = Promise.resolve('ok');
        await withTimeout(fast, 8000, 'fallback');
        expect(clearSpy).toHaveBeenCalled();
        clearSpy.mockRestore();
    });
});
