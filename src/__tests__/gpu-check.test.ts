import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { 
    checkGraphicsAcceleration, 
    isGpuWarningDismissed, 
    dismissGpuWarning,
    copySettingsUrlToClipboard,
    CHROME_SETTINGS_URL 
} from '@/lib/gpu-check';

// Mock localStorage
const localStorageMock = {
    store: {} as Record<string, string>,
    getItem: vi.fn((key: string) => this.store[key] || null),
    setItem: vi.fn((key: string, value: string) => { this.store[key] = value; }),
    removeItem: vi.fn((key: string) => { delete this.store[key]; }),
    clear: vi.fn(() => { this.store = {}; })
};

describe('gpu-check: graphics acceleration detection', () => {
    beforeEach(() => {
        localStorageMock.clear();
        vi.stubGlobal('localStorage', localStorageMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    describe('query param override (dev testing)', () => {
        beforeEach(() => {
            // Mock window and location.search
            const mockLocation = { search: '' };
            Object.defineProperty(global, 'window', {
                value: { location: mockLocation },
                writable: true,
                configurable: true
            });
        });

        afterEach(() => {
            vi.unstubAllGlobals();
        });

        it('returns off when ?gpucheck=off', () => {
            // @ts-ignore
            window.location.search = '?gpucheck=off';
            const result = checkGraphicsAcceleration();
            expect(result.isOff).toBe(true);
            expect(result.reason).toBe('query-override');
        });

        it('returns on when ?gpucheck=on', () => {
            // @ts-ignore
            window.location.search = '?gpucheck=on';
            const result = checkGraphicsAcceleration();
            expect(result.isOff).toBe(false);
            expect(result.reason).toBeNull();
        });

        it('ignores invalid gpucheck values', () => {
            // @ts-ignore
            window.location.search = '?gpucheck=invalid';
            // Should proceed to normal detection
            // In test environment without WebGL, detection returns safe defaults (isOff: false)
            const result = checkGraphicsAcceleration();
            // The invalid param is ignored, so normal detection runs
            // In test env without WebGL context, this returns isOff: false (safe default)
            expect(result.isOff).toBe(false);
        });
    });

    describe('force override for testing', () => {
        it('returns off when forceOverride="off"', () => {
            const result = checkGraphicsAcceleration('off');
            expect(result.isOff).toBe(true);
            expect(result.reason).toBe('query-override');
        });

        it('returns on when forceOverride="on"', () => {
            const result = checkGraphicsAcceleration('on');
            expect(result.isOff).toBe(false);
            expect(result.reason).toBeNull();
        });
    });

    describe('SSR safety', () => {
        it('returns safe defaults when window is undefined', () => {
            // Temporarily hide window
            const originalWindow = global.window;
            // @ts-ignore
            delete global.window;
            
            const result = checkGraphicsAcceleration();
            expect(result.isOff).toBe(false);
            expect(result.reason).toBeNull();
            
            // Restore
            global.window = originalWindow;
        });
    });
});

describe('gpu-check: warning dismissal', () => {
    beforeEach(() => {
        localStorageMock.clear();
        vi.stubGlobal('localStorage', localStorageMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('returns false when not dismissed', () => {
        expect(isGpuWarningDismissed()).toBe(false);
    });

    it('returns true when dismissed within 7 days', () => {
        const now = Date.now();
        localStorageMock.setItem('storytown-gpu-warning-dismissed', now.toString());
        expect(isGpuWarningDismissed()).toBe(true);
    });

    it('returns false when dismissed more than 7 days ago', () => {
        const sevenDaysAgo = Date.now() - (8 * 24 * 60 * 60 * 1000);
        localStorageMock.setItem('storytown-gpu-warning-dismissed', sevenDaysAgo.toString());
        expect(isGpuWarningDismissed()).toBe(false);
        // Should have been cleared
        expect(localStorageMock.removeItem).toHaveBeenCalledWith('storytown-gpu-warning-dismissed');
    });

    it('returns false when dismissed value is not a number', () => {
        localStorageMock.setItem('storytown-gpu-warning-dismissed', 'not-a-number');
        expect(isGpuWarningDismissed()).toBe(false);
    });

    it('dismissGpuWarning stores current timestamp', () => {
        dismissGpuWarning();
        expect(localStorageMock.setItem).toHaveBeenCalledWith(
            'storytown-gpu-warning-dismissed',
            expect.any(String)
        );
    });
});

describe('gpu-check: clipboard operations', () => {
    it('copies to clipboard successfully when API available', async () => {
        const mockWriteText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText: mockWriteText } });

        const result = await copySettingsUrlToClipboard();
        
        expect(result.success).toBe(true);
        expect(result.fallbackUrl).toBeUndefined();
        expect(mockWriteText).toHaveBeenCalledWith(CHROME_SETTINGS_URL);
    });

    it('returns fallback URL when clipboard API unavailable', async () => {
        vi.stubGlobal('navigator', { clipboard: undefined });

        const result = await copySettingsUrlToClipboard();
        
        expect(result.success).toBe(false);
        expect(result.fallbackUrl).toBe(CHROME_SETTINGS_URL);
    });

    it('returns fallback URL when clipboard write fails', async () => {
        const mockWriteText = vi.fn().mockRejectedValue(new Error('Clipboard access denied'));
        vi.stubGlobal('navigator', { clipboard: { writeText: mockWriteText } });

        const result = await copySettingsUrlToClipboard();
        
        expect(result.success).toBe(false);
        expect(result.fallbackUrl).toBe(CHROME_SETTINGS_URL);
    });

    it('exports CHROME_SETTINGS_URL constant', () => {
        expect(CHROME_SETTINGS_URL).toBe('chrome://settings/system');
    });
});
