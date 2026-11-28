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
    // same-model-doors-tools (owner 2026-11-27): the EDIT tools too. Wan 2.2 Animate Replace (Replace Character /
    // Recast) is sold by fal and Replicate — the picked door first, the other when it has no key / no credits / is down.
    // (Checked 2026-11-27: no other edit-tool model is wired on 2+ doors for the same job. Luma Ray 3.2 edit is on
    // Luma direct as performance-transfer and on fal as video-to-video — two jobs, so no row until one door does both.)
    'fal-wan-animate-replace': [
        { provider: 'fal-wan-animate-replace', model: 'fal-ai/wan/v2.2-14b/animate/replace' },
        { provider: 'wan-replicate', model: 'wan-2.2-animate-replace' },
    ],
};

/** The door row a cell ("manifest|model") is on: its key + every door's cell id. A native door with no model named
 *  means the asked model. Pure (client + server). */
function doorRowOf(cell: string): { key: string; ids: string[] } | undefined {
    const bar = cell.indexOf('|');
    const manifestId = cell.slice(0, bar), modelId = cell.slice(bar + 1);
    for (const [key, doors] of Object.entries(VIDEO_SAME_MODEL_DOORS)) {
        if (key.includes(':')) continue;
        const ids = doors.map((d) => `${d.provider}|${d.model ?? (d.provider === manifestId ? modelId : '')}`).filter((i) => !i.endsWith('|'));
        if (ids.includes(cell)) return { key, ids };
    }
    return undefined;
}
/** The cells that sell the SAME model as this one — this cell first, then the table's order. [] = no door row. */
export function sameModelCells(cell: string): string[] {
    const row = doorRowOf(cell);
    return row ? [cell, ...row.ids.filter((i) => i !== cell)] : [];
}
/** The model's one name across its doors ("Wan 2.2 Animate Replace"), or undefined (no door row). */
export const sameModelName = (cell: string): string | undefined => {
    const key = doorRowOf(cell)?.key;
    return key ? VIDEO_ENGINE_NAMES[key] : undefined;
};

export const VIDEO_ENGINE_NAMES: Record<string, string> = {
    'fal-veo31': 'Veo 3.1', 'fal-kling-v3': 'Kling 3.0 Pro', 'fal-seedance': 'Seedance 2.0',
    'fal-seedance-2.5': 'Seedance 2.5', 'fal-wan3': 'Wan3.0', 'google-omni': 'Gemini Omni Flash',
    'google-omni:gemini-omni-1.2-flash': 'Gemini Omni Flash',
    'google-veo-fast': 'Veo 3.1 Fast', 'google-veo-lite': 'Veo 3.1 Lite',
    'kling': 'Kling 2.6 (Kling AI direct)', 'runway-gen4': 'Runway Gen-4 Turbo',
    'fal-flux3': 'FLUX 3 Video', 'fal-minimax-h3': 'MiniMax H3', 'fal-minimax-h3-max': 'MiniMax H3 Max',
    'fal-grok-video': 'Grok Imagine Video 1.5',
    'fal-wan-animate-replace': 'Wan 2.2 Animate Replace',
};
