// Runtime no-op for LTX-Desktop's Electron bridge so the vendored editor runs on web.
// Native features (file dialogs, disk I/O, FCPXML export) become inert; timeline/monitors work.

/** Internal marker read off the shim Proxy's `get` trap (never off a real preload object —
 *  a real `window.electronAPI` from Electron's contextBridge has no such property, and asking
 *  for an unknown symbol on it is harmless: it just returns undefined). */
// Symbol.for (global registry): if two bundles each carry this module, both must agree on the marker —
// a plain Symbol() made isElectronShim() answer false on the web (live 2026-11-08: FCP7 export did nothing).
const SHIM_MARKER = Symbol.for('storytown.electronShim');

export function installElectronShim(): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { electronAPI?: unknown };
  if (w.electronAPI) return;
  const noop = () => {};
  w.electronAPI = new Proxy({}, {
    get: (_t, prop: string | symbol) => {
      if (prop === SHIM_MARKER) return true;
      // `onX(cb)` subscribes and RETURNS an unsubscribe function. Returning `noop` itself made
      // `onX(cb)` return undefined, so the vendored editor's cleanup (`unsubscribe()`) crashed
      // Muybridge on unmount ("unsubscribe is not a function").
      if (typeof prop === 'string' && prop.startsWith('on')) return () => noop;
      return (..._args: unknown[]) => Promise.resolve(undefined);
    },
  });
}

/** Is `window.electronAPI` our web no-op shim (true) or a real Electron preload bridge
 *  (false)? Card 6b: the export window must never guess web-vs-desktop from the user agent —
 *  this is the ONE reliable test, because only the shim answers `SHIM_MARKER`. No
 *  `window.electronAPI` at all (SSR, a test with nothing installed) also reads as "not the
 *  shim" (false) — callers treat that the same as desktop-shaped (native calls simply no-op
 *  as `undefined`), matching today's behaviour before this helper existed. */
export function isElectronShim(): boolean {
  if (typeof window === 'undefined') return false;
  const api = (window as unknown as { electronAPI?: unknown }).electronAPI;
  if (!api) return false;
  try {
    return (api as Record<PropertyKey, unknown>)[SHIM_MARKER] === true;
  } catch {
    return false;
  }
}
