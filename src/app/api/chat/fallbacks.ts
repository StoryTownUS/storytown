/* Its own file (not route.ts) because Next's build only allows route exports from a route file —
   see build-route-exports-lock.test.ts. */
// ── Fallback model map (per-provider) ──
// Google free-tier keys can't call newer/preview models.
// The shared tier-fallback helper retries once with the free model.
// gemini-2.5-flash is NOT dead: Google's deprecations page lists it with "No shutdown
// date announced" (footer 2026-10-09 UTC). Exported so no-dead-model-fallbacks.test.ts
// can assert every fallback id is alive.
export const PROVIDER_FALLBACKS: Record<string, string> = {
    google: 'gemini-2.5-flash',
};
