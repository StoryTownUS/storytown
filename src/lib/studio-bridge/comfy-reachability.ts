/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — ComfyUI live reachability cache

   t_ca7f78df: local (ComfyUI) models must never be offered as silently
   "usable" when the render PC is off — the house law is "tools stay
   visible, say what's missing; never hidden". So local options always
   appear in getEditorProviderOptions(), but each one now carries a
   `reachable` flag the menu/AD can show ("not reachable now — start
   the PC").

   getEditorProviderOptions() is a SYNCHRONOUS function (it's called from
   render paths, e.g. useMemo), so it can't await a live probe per call.
   Instead this module keeps a small debounced cache: every call to
   kickoffComfyReachabilityProbe() fires (at most once per TTL) a real
   browser → box fetch via comfyReachableAt() (src/lib/ai/comfyui-client.ts
   — the SAME probe SettingsPanel's "Test connection" uses, because only
   the browser is on the user's tailnet). The result lands in the cache for
   the NEXT call to read synchronously.

   Default-safe: until the first probe resolves, the cache reports
   UNREACHABLE (never optimistically "on") — the whole point of this file
   is to stop claiming a box is up when we don't know that it is.
   ═══════════════════════════════════════════════════════════════ */

import { comfyReachableAt } from '@/lib/ai/comfyui-client';
import { parseComfyKey } from '@/lib/studio-bridge/comfy-auth';

const PROBE_TTL_MS = 10_000;

let cachedReachable = false;
let cachedUrl: string | undefined;
let lastProbeAt = 0;
let inFlight: Promise<void> | null = null;

/** Synchronous read of the last known reachability for the given ComfyUI key-bag value
 *  (base URL, or "baseUrl#x-storytown-token=..." when a token is set). Returns false
 *  (not reachable) for a key we've never successfully probed — including the very
 *  first call of a session, before any probe has landed. */
export function getCachedComfyReachable(key: string | undefined): boolean {
    if (!key) return false;
    const { baseUrl } = parseComfyKey(key);
    return cachedReachable && cachedUrl === baseUrl;
}

/** Fire a real reachability probe (debounced, at most once per PROBE_TTL_MS
 *  per URL) and cache the result for the next getCachedComfyReachable() read.
 *  Fire-and-forget on purpose: callers stay synchronous; the menu re-renders
 *  truthfully on the NEXT lookup once the probe lands (same pattern as
 *  comfyui.ts's kickoffComfyUISync for capability discovery). `key` is the
 *  raw key-bag value — may carry a "#x-storytown-token=..." suffix, which is
 *  parsed out here so the probe (and its Authorization header) are correct. */
export function kickoffComfyReachabilityProbe(key: string | undefined): void {
    // No `typeof window === 'undefined'` guard: unlike comfyui.ts's capability discovery
    // (an fs read, server-only), comfyReachableAt() is a plain fetch() and this cache is
    // consulted from getEditorProviderOptions(), which the AD tool (listPictureModels)
    // also calls server-side. A probe fired from the server hits the SAME address the
    // browser would — it just can't reach a tailnet-only box, which correctly reports
    // unreachable (never a false "reachable").
    if (!key) return;
    const { baseUrl, token } = parseComfyKey(key);
    if (!baseUrl) return;
    const now = Date.now();
    if (inFlight) return;
    if (baseUrl === cachedUrl && now - lastProbeAt < PROBE_TTL_MS) return;
    inFlight = comfyReachableAt(baseUrl, undefined, token)
        .then((ok) => {
            cachedReachable = ok;
            cachedUrl = baseUrl;
            lastProbeAt = Date.now();
        })
        .catch(() => {
            cachedReachable = false;
            cachedUrl = baseUrl;
            lastProbeAt = Date.now();
        })
        .finally(() => { inFlight = null; });
}

/** GRID-HONEST: ask the GPU NOW and wait for the answer (the same comfyReachableAt probe), caching it for
 *  getCachedComfyReachable(). The Models page uses this so "GPU connected" means "answered just now".
 *  No key (no ComfyUI address in this browser) → false. A failed probe → false (never a false "connected"). */
export async function probeComfyReachableNow(key: string | undefined): Promise<boolean> {
    if (!key) return false;
    const { baseUrl, token } = parseComfyKey(key);
    if (!baseUrl) return false;
    let ok = false;
    try { ok = await comfyReachableAt(baseUrl, undefined, token); } catch { ok = false; /* unreachable is the honest answer */ }
    cachedReachable = ok;
    cachedUrl = baseUrl;
    lastProbeAt = Date.now();
    return ok;
}

/** KR-8 (Klotho 2026-11-17, owner: "never wait on the GPU"): the GPU answer a PRICE / run gate reads. A probe answered
 *  within PROBE_TTL_MS → that answer, no new probe; else ONE shared probe (every caller in that window waits on the same
 *  one), and nobody waits more than SOON_MS for it — past that the last known answer (default: not reachable) is used
 *  and the probe lands in the cache for the next read. "Read the whole scene" sat ~4 min: one 8 s probe per line. */
export const SOON_MS = 2_000;
let soonProbe: Promise<boolean> | null = null;
export async function probeComfyReachableSoon(key: string | undefined, waitMs = SOON_MS): Promise<boolean> {
    if (!key) return false;
    const { baseUrl, token } = parseComfyKey(key);
    if (!baseUrl) return false;
    if (baseUrl === cachedUrl && Date.now() - lastProbeAt < PROBE_TTL_MS) return cachedReachable;
    soonProbe ??= comfyReachableAt(baseUrl, undefined, token).catch(() => false).then((ok) => {
        cachedReachable = ok; cachedUrl = baseUrl; lastProbeAt = Date.now();
        return ok;
    }).finally(() => { soonProbe = null; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>((done) => { timer = setTimeout(() => done(getCachedComfyReachable(key)), waitMs); });
    try { return await Promise.race([soonProbe, late]); } finally { clearTimeout(timer); }
}

/** Test-only: reset the module-level cache between test cases. */
export function _resetComfyReachabilityCacheForTests(): void {
    cachedReachable = false;
    cachedUrl = undefined;
    lastProbeAt = 0;
    inFlight = null;
    soonProbe = null;
}
