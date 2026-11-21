// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   Muybridge 6b — isElectronShim(): web-vs-desktop detection, never by user agent.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installElectronShim, isElectronShim } from '@/components/vpb/ltx/electron-runtime-shim';

// The shared jsdom test setup (`muybridge-autosave.setup.ts`) stubs a GENERIC
// `globalThis.electronAPI` proxy for every DOM test so the vendor editor never hangs on a
// real Electron call — start each test from a clean slate so that stub can't shadow ours.
beforeEach(() => {
    delete (window as unknown as { electronAPI?: unknown }).electronAPI;
});

afterEach(() => {
    delete (window as unknown as { electronAPI?: unknown }).electronAPI;
});

describe('isElectronShim', () => {
    it('reads true once the web no-op shim is installed', () => {
        installElectronShim();
        expect(isElectronShim()).toBe(true);
    });

    it('reads false for a plain object standing in for a REAL electron preload bridge', () => {
        (window as unknown as { electronAPI?: unknown }).electronAPI = {
            showSaveDialog: async () => null,
            exportNative: async () => ({ success: true }),
        };
        expect(isElectronShim()).toBe(false);
    });

    it('onX(cb) returns a callable unsubscribe (cleanup must not crash Muybridge on unmount)', () => {
        installElectronShim();
        const api = (window as unknown as { electronAPI: { onBackendHealthStatus: (cb: () => void) => unknown } }).electronAPI;
        const unsubscribe = api.onBackendHealthStatus(() => {});
        expect(typeof unsubscribe).toBe('function');
        expect(() => (unsubscribe as () => void)()).not.toThrow();
    });

    it('reads false when nothing is installed at all', () => {
        expect(isElectronShim()).toBe(false);
    });

    it('installElectronShim is a no-op when a real electronAPI is already present', () => {
        const real = { exportNative: async () => ({ success: true }) };
        (window as unknown as { electronAPI?: unknown }).electronAPI = real;
        installElectronShim();
        expect((window as unknown as { electronAPI?: unknown }).electronAPI).toBe(real);
        expect(isElectronShim()).toBe(false);
    });
});
