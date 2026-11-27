/* Test setup for the Muybridge mount tests (`// @vitest-environment jsdom`).
   Runs for the whole suite, so it does nothing unless a DOM is present — node-env tests
   are left completely alone. jsdom needs a few browser globals that Node 22 does not hand
   it (a working localStorage, ResizeObserver, rAF) before the LTX editor modules import. */
import { vi } from 'vitest';

const hasDOM = typeof document !== 'undefined' && typeof window !== 'undefined';
if (hasDOM) {
  // Node 22 exposes a stub `localStorage` that throws without --localstorage-file; replace it
  // with a real in-memory one so the persist path can be exercised.
  if (typeof globalThis.localStorage?.setItem !== 'function' || !globalThis.localStorage.getItem('__probe__')) {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, String(v)),
      removeItem: (k: string) => void m.delete(k),
      clear: () => m.clear(),
      key: (i: number) => [...m.keys()][i] ?? null,
      get length() { return m.size; },
    });
  }

  class RO { observe() {} unobserve() {} disconnect() {} }
  vi.stubGlobal('ResizeObserver', RO);
  vi.stubGlobal('IntersectionObserver', class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
    root = null; rootMargin = ''; thresholds: number[] = [];
  });
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
    dispatchEvent() { return false; },
  }));
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

  // The vendor editor talks to an Electron preload bridge; stub the surface it pokes so
  // nothing hangs waiting on it.
  (globalThis as Record<string, unknown>).electronAPI = new Proxy({}, {
    get: () => {
      const fn = (..._args: unknown[]) => Promise.resolve(undefined);
      return new Proxy(fn, { get: () => undefined });
    },
  });
  // The editor fetches audio waveforms; jsdom has no network. Fail fast, never hang.
  vi.stubGlobal('fetch', async () => { throw new Error('test: no network'); });

  if (typeof globalThis.requestAnimationFrame !== 'function') {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  }
}
