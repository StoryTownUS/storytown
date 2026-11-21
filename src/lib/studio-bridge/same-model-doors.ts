/* ═══════════════════════════════════════════════════════════════
   Same-model doors — the plain data behind VIDEO_SAME_MODEL_DOORS, split out of
   src/lib/ai/video-router.ts (BRIDGE GRID 4c review fix, t_784b9eab, 2026-11-07) so
   studio-bridge/grid.ts can fold these doors into GRID without pulling in video-router.ts
   (a large, node-dependent file — key resolution, fetch calls, etc). This file imports
   NOTHING from the router or from '@/lib/studio-bridge' (the index barrel) — plain data
   + two tiny types only.

   video-router.ts imports everything below and RE-EXPORTS it verbatim — this is still the
   ONE table; nothing here is a copy maintained separately. Existing importers of
   VIDEO_SAME_MODEL_DOORS / VIDEO_ENGINE_NAMES / VideoDoor from '@/lib/ai/video-router' keep
   working unchanged.

   ─── Exact-model rule for video (Bridge S5, owner 2026-11-06) ─────────────────────────────────
   A PICKED engine runs exactly that model. Only the key DOOR may change — to another door that
   sells the SAME model (fal ↔ OpenRouter). No key reaches it, or it fails → a loud error naming
   the model; never a quiet run of a different one. "Best available" (no pick) still chooses by
   priority. Only truly identical models are listed (same maker model + tier).
   ═══════════════════════════════════════════════════════════════ */
export const OR_FRAMES_CAPS = ['text-to-video', 'image-to-video', 'keyframed-start-end'];
export const GROK_CAPS = ['text-to-video', 'image-to-video'];   // no end frame on either door
/** A door may serve only some abilities of the model (`caps`); absent = all the engine does. */
export type VideoDoor = { provider: string; model?: string; caps?: string[] };
export const VIDEO_SAME_MODEL_DOORS: Record<string, VideoDoor[]> = {
    'fal-veo31':        [{ provider: 'fal-veo31' },        { provider: 'openrouter-video', model: 'google/veo-3.1' }],              // Veo 3.1 (Standard)
    'fal-kling-v3':     [{ provider: 'fal-kling-v3' },     { provider: 'openrouter-video', model: 'kwaivgi/kling-v3.0-pro' }],      // fal v3/pro = Kling 3.0 Pro
    'fal-seedance':     [{ provider: 'fal-seedance' },     { provider: 'openrouter-video', model: 'bytedance/seedance-2.0' }],
    'fal-seedance-2.5': [{ provider: 'fal-seedance-2.5' }, { provider: 'openrouter-video', model: 'bytedance/seedance-2.5' }],
    'fal-wan3':         [{ provider: 'fal-wan3' },         { provider: 'openrouter-video', model: 'alibaba/wan-3.0' }],
    // Omni = 1.2 only (owner: 1.1 retires 2026-12-03). Google key, else 1.2 on OpenRouter.
    'google-omni':      [{ provider: 'google-omni' },      { provider: 'openrouter-video', model: 'google/gemini-omni-1.2-flash' }],
    // BRIDGE-S5b: model-specific rows are keyed '<bridgeId>:<picked modelId>' and win over the bridge-id row.
    'google-omni:gemini-omni-1.2-flash': [
        { provider: 'google-omni', model: 'gemini-omni-1.2-flash' },
        { provider: 'openrouter-video', model: 'google/gemini-omni-1.2-flash' },
    ],
    // Veo 3.1 Fast / Lite: Google's own key no longer sells Veo; OpenRouter sells these exact tiers.
    'google-veo-fast':  [{ provider: 'openrouter-video', model: 'google/veo-3.1-fast' }],
    'google-veo-lite':  [{ provider: 'openrouter-video', model: 'google/veo-3.1-lite' }],
    // OR-DOORS (2026-11-06): fal first, else the SAME model on OpenRouter. OpenRouter's limits
    // (resolution / length / end frame) are checked loudly in manifests/openrouter-video.ts.
    // Flux 3's several-keyframes endpoint is fal-only — OpenRouter sells first/last frame only.
    // (FLUX 3 Max is a different model; OpenRouter doesn't list it → no door row.)
    'fal-flux3':          [{ provider: 'fal-flux3' },          { provider: 'openrouter-video', model: 'black-forest-labs/flux-3-video', caps: OR_FRAMES_CAPS }],
    'fal-minimax-h3':     [{ provider: 'fal-minimax-h3' },     { provider: 'openrouter-video', model: 'minimax/hailuo-3', caps: OR_FRAMES_CAPS }],
    'fal-minimax-h3-max': [{ provider: 'fal-minimax-h3-max' }, { provider: 'openrouter-video', model: 'minimax/hailuo-3-max', caps: OR_FRAMES_CAPS }],
    // Grok Imagine Video 1.5 — never x-ai/grok-imagine-video-1.5-lite (a different model). First frame only.
    'fal-grok-video':     [{ provider: 'fal-grok-video', caps: GROK_CAPS }, { provider: 'openrouter-video', model: 'x-ai/grok-imagine-video-1.5', caps: GROK_CAPS }],
};
export const VIDEO_ENGINE_NAMES: Record<string, string> = {
    'fal-veo31': 'Veo 3.1', 'fal-kling-v3': 'Kling 3.0 Pro', 'fal-seedance': 'Seedance 2.0',
    'fal-seedance-2.5': 'Seedance 2.5', 'fal-wan3': 'Wan 3.0', 'google-omni': 'Gemini Omni Flash',
    'google-omni:gemini-omni-1.2-flash': 'Gemini Omni 1.2 Flash',
    'google-veo-fast': 'Veo 3.1 Fast', 'google-veo-lite': 'Veo 3.1 Lite',
    'kling': 'Kling v2.6 (Kling AI direct)', 'runway-gen4': 'Runway Gen-4 Turbo',
    'fal-flux3': 'Flux 3', 'fal-minimax-h3': 'MiniMax Hailuo 3', 'fal-minimax-h3-max': 'MiniMax Hailuo 3 Max',
    'fal-grok-video': 'Grok Imagine Video 1.5',
};
