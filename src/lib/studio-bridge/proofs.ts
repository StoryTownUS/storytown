/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — the ONE proof log (BRIDGE-S10 · 10a).
   A proof = one real run of one model through one door, on the owner's
   own key, that came back with real media. This list replaces reading
   the `// PROVEN <date>` comments in the manifests (those stay as notes;
   this is the structured truth the Models tab and later the AD read).

   Rules:
   - `manifestId` is a registry id; `modelId` is a model of that manifest,
     or (for a same-model door) the model the door row names in
     VIDEO_SAME_MODEL_DOORS (video-router.ts). A test checks every pair.
   - `door` is who sold the run (the key that paid): 'fal', 'OpenRouter',
     or the maker's own name.
   - `mediaFile` is just the file name in ~/StoryTown/test-videos/ or
     test-images/ (never a path, never a URL).
   - `outsideBridge: true` = the run went through an engine that has no live
     Bridge manifest yet (Sync Lipsync v2 runs in lipsync-router.ts; its
     registry entry `sync-labs` is still a coming-soon stub). It is logged so
     the proof isn't lost; it does not make a grid cell.
   - Add a row ONLY after a real run. Never edit a date to "refresh" a proof.
   ═══════════════════════════════════════════════════════════════ */

export interface ModelProof {
    manifestId: string;
    modelId: string;
    /** Who sold the run: 'fal' | 'OpenRouter' | the maker ('Google', 'OpenAI', 'Runway', 'Luma'). */
    door: string;
    /** YYYY-MM-DD of the real run. */
    date: string;
    /** What came back, plain words. */
    result: string;
    /** The REAL size that came back, measured from the file (width×height). Owner rule: the app shows
     *  real pixel sizes only — never '720p' / '2K' / '4K' labels, which hide what a model really makes
     *  (Flux 3 "720p" is 1280×704; Grok "480p" is 848×480). */
    pixels?: string;
    /** File name only, in ~/StoryTown/test-videos/ or ~/StoryTown/test-images/. */
    mediaFile?: string;
    /** The run used an engine with no live Bridge manifest (see header). */
    outsideBridge?: boolean;
}

const D = '2026-11-06';

export const MODEL_PROOFS: readonly ModelProof[] = [
    // ── Video ──
    { manifestId: 'fal-veo31', modelId: 'veo-3.1', door: 'fal', date: D, result: '1280×720 · 4s video with audio, 44s', pixels: '1280×720', mediaFile: '1-Veo-3.1-fal.mp4' },
    { manifestId: 'openrouter-video', modelId: 'google/veo-3.1-lite', door: 'OpenRouter', date: D, result: '1280×720 · 4s video, 37s', pixels: '1280×720', mediaFile: '2-Veo-3.1-Lite-OpenRouter.mp4' },
    { manifestId: 'openrouter-video', modelId: 'alibaba/wan-3.0', door: 'OpenRouter', date: D, result: '854×480 · 4s video, 121s', pixels: '854×480', mediaFile: '3-Wan-3.0-OpenRouter.mp4' },
    { manifestId: 'openrouter-video', modelId: 'minimax/hailuo-3', door: 'OpenRouter', date: D, result: '2560×1440 · 5s video with sound, 175s', pixels: '2560×1440', mediaFile: '17-MiniMax-Hailuo-3-OpenRouter.mp4' },
    { manifestId: 'openrouter-video', modelId: 'minimax/hailuo-3-max', door: 'OpenRouter', date: D, result: '832×480 · 5s video, 17s', pixels: '832×480', mediaFile: '18-MiniMax-Hailuo-3-Max-OpenRouter.mp4' },
    { manifestId: 'openrouter-video', modelId: 'black-forest-labs/flux-3-video', door: 'OpenRouter', date: D, result: '1280×704 · 5s video, 79s', pixels: '1280×704', mediaFile: '19-Flux-3-OpenRouter.mp4' },
    { manifestId: 'openrouter-video', modelId: 'x-ai/grok-imagine-video-1.5', door: 'OpenRouter', date: D, result: '848×480 · 2s video, 40s', pixels: '848×480', mediaFile: '20-Grok-Imagine-Video-1.5-OpenRouter.mp4' },
    { manifestId: 'google-omni', modelId: 'gemini-omni-1.2-flash', door: 'Google', date: D, result: '1280×720 · 10s video with audio, 48s', pixels: '1280×720', mediaFile: '8-Gemini-Omni-1.2-Google.mp4' },
    { manifestId: 'fal-kling-v4', modelId: 'kling-v4', door: 'fal', date: D, result: '1280×720 · 3s video with sound, 136s', pixels: '1280×720', mediaFile: '7-Kling-4-fal.mp4' },
    { manifestId: 'fal-kling-v4-flash', modelId: 'kling-v4-flash', door: 'fal', date: D, result: '1280×720 · 3s video with sound, 68s', pixels: '1280×720', mediaFile: '6-Kling-4-Flash-fal.mp4' },
    { manifestId: 'luma-ray-video', modelId: 'ray-3.2', door: 'Luma', date: D, result: '1280×720 · 5s video, 47s', pixels: '1280×720', mediaFile: '9-Luma-Ray-3.2-Luma.mp4' },
    { manifestId: 'fal-kling-v3', modelId: 'kling-v3.0-pro', door: 'fal', date: D, result: '1920×1080 · 3s video with sound, 142s', pixels: '1920×1080', mediaFile: '13-Kling-3.0-Pro-fal.mp4' },
    { manifestId: 'runway', modelId: 'gen4.5', door: 'Runway', date: D, result: '1280×720 · 4s video, 77s', pixels: '1280×720', mediaFile: '11-Runway-Gen-4.5-Runway.mp4' },
    { manifestId: 'runway', modelId: 'aleph2', door: 'Runway', date: D, result: '1920×1080 · edit of a 2s clip, 57s', pixels: '1920×1080', mediaFile: '12-Runway-Aleph-2.0-edit-Runway.mp4' },
    { manifestId: 'fal-minimax-h3', modelId: 'minimax-h3', door: 'fal', date: D, result: '1344×768 · 5s video', pixels: '1344×768', mediaFile: '10-MiniMax-Hailuo-3-fal.mp4' },
    { manifestId: 'fal-seedance-2.5', modelId: 'seedance-2.5', door: 'fal', date: D, result: '794×530 · 4s video from a picture', pixels: '794×530', mediaFile: '14-Seedance-2.5-from-picture-fal.mp4' },
    { manifestId: 'fal-flux3', modelId: 'flux-3', door: 'fal', date: D, result: '1280×704 · 5s video from a picture', pixels: '1280×704', mediaFile: '15-Flux-3-from-picture-fal.mp4' },
    { manifestId: 'fal-grok-video', modelId: 'grok-imagine-1.5', door: 'fal', date: D, result: '1280×720 · 6s video', pixels: '1280×720', mediaFile: '16-Grok-Imagine-Video-1.5-fal.mp4' },
    // ── Upscale ──
    // SeedVR2 (t_1c7d465c, Axon 2026-10-26): the live run that flipped fal-seedvr wireVerified:true — a 153-frame 1080p
    // clip upscaled to 4K on the owner key. No measured pixels / file name were logged with it, so none are written here.
    { manifestId: 'fal-seedvr', modelId: 'seedvr2', door: 'fal', date: '2026-10-26', result: '153-frame 1080p clip upscaled to 4K' },
    // Live paid proof runs 2026-12-08 (owner, Leo 1A Take 1 — a 1472 × 624, 5.04 s take, asked 2548 × 1080 at factor 1.7308).
    // The made sizes set the engines' rounding (pixel-table UPSCALE ROUNDING). No file name was logged with them.
    { manifestId: 'fal-crystal-video-upscaler', modelId: 'crystal-video-upscaler', door: 'fal', date: '2026-12-08', result: '1472×624 take upscaled to 2546×1080, 38s (an earlier run at ×1.3 made 1914×810)', pixels: '2546×1080' },
    { manifestId: 'fal-topaz-video-generative-upscale', modelId: 'topaz-starlight-upscale', door: 'fal', date: '2026-12-08', result: '1472×624 take upscaled to 2544×1078', pixels: '2544×1078' },
    { manifestId: 'fal-bytedance-upscaler', modelId: 'bytedance-upscaler', door: 'fal', date: '2026-12-08', result: 'Upscale: 1472×624 take upscaled to 2542×1080 (the card had promised ~1920×814)', pixels: '2542×1080' },
    { manifestId: 'fal-kandinsky-video-sr', modelId: 'kandinsky-video-sr-2', door: 'fal', date: '2026-12-08', result: 'Upscale: 1472×624 take upscaled ×2 to 2944×1248, 114s', pixels: '2944×1248' },
    // ── Change it (live paid runs 2026-12-08..10, owner: "make sure all this test are noted in the grid model so I know
    //    what have worked"). pixels = what the MODEL made; "landed" = the take after the shot fit (lib/take-fit). ──
    { manifestId: 'runway', modelId: 'aleph2', door: 'Runway', date: '2026-12-08', result: 'Restyle (Change it): 1472×624 take → 2024×858 watercolour look, 87s', pixels: '2024×858' },
    { manifestId: 'fal-kling-o3-edit', modelId: 'kling-o3-edit-standard', door: 'fal', date: '2026-12-10', result: 'Restyle, Relight and Edit Video (Change it), each from a 1280×720 test take → 1280×720, ~2.2 min each', pixels: '1280×720' },
    { manifestId: 'fal-seedance-2.5', modelId: 'seedance-2.5', door: 'fal', date: '2026-12-10', result: 'Replace Background (Change it, video-to-video): 1280×720 take → 854×480; again from Take 1 1472×624: made 992×432 → landed 992×420 (fitted to the shot, never stretched up), 2.3 min', pixels: '854×480' },
    { manifestId: 'fal-ltx', modelId: 'ltx-2-3-22b-v2v', door: 'fal', date: '2026-12-10', result: 'Reimagine (Change it, video-to-video): made 1280×736; again from Take 1 1472×624 → landed 1472×624 (cropped to the shot), 3.1 min', pixels: '1280×736' },
    { manifestId: 'fal-ltx', modelId: 'ltx-2-5-shot-edit', door: 'fal', date: '2026-12-10', result: 'Shot Edit (Change it): 1280×720 take with one guide frame → 1152×704, 5.0s', pixels: '1152×704' },
    { manifestId: 'fal-ltx-quality-effects', modelId: 'ltx-2-3-quality-day-to-night', door: 'fal', date: '2026-12-10', result: 'Day to Night (Change it): 1280×720 take → 1152×704; again from Take 1 1472×624: made 1472×640 → landed 1472×624 (cropped to the shot)', pixels: '1152×704' },
    { manifestId: 'fal-wan-animate-replace', modelId: 'fal-ai/wan/v2.2-14b/animate/replace', door: 'fal', date: '2026-12-10', result: 'Replace Character (Change it): made 832×480, 2.9 min — landed reported 784×480: shape not kept, under check', pixels: '832×480' },
    // ── Pictures ──
    // RETIRED-MODELS-SWAP (2026-11-24): the gpt-image-2 run (1536×1024, 77s, 6-GPT-Image-2-OpenAI.png) left with the model —
    // a saved pick runs GPT-Image-2.6 Sunburst, whose own run is below. A proof is for the model that runs, never carried over.
    { manifestId: 'openai', modelId: 'gpt-image-2.5-flare', door: 'OpenAI', date: D, result: '1536×1024 · picture', pixels: '1536×1024', mediaFile: '3-GPT-Image-2.5-Flare-OpenAI.png' },
    { manifestId: 'openai', modelId: 'gpt-image-2.5-sunburst', door: 'OpenAI', date: D, result: '1536×1024 · picture', pixels: '1536×1024', mediaFile: '4-GPT-Image-2.5-Sunburst-OpenAI.png' },
    { manifestId: 'openai', modelId: 'gpt-image-2.6-flare', door: 'OpenAI', date: D, result: '1536×1024 · picture', pixels: '1536×1024', mediaFile: '1-GPT-Image-2.6-Flare-OpenAI.png' },
    { manifestId: 'openai', modelId: 'gpt-image-2.6-sunburst', door: 'OpenAI', date: D, result: '1536×1024 · picture', pixels: '1536×1024', mediaFile: '2-GPT-Image-2.6-Sunburst-OpenAI.png' },
    { manifestId: 'google-nano-banana-21', modelId: 'gemini-nano-banana-2.1', door: 'Google', date: D, result: '1376×768 · picture, 19s', pixels: '1376×768', mediaFile: '5-Nano-Banana-2.1-Google.jpg' },
    { manifestId: 'openrouter-image', modelId: 'google/gemini-3.1-flash-image', door: 'OpenRouter', date: D, result: 'real picture, 14s' },
    // ── Sound ──
    { manifestId: 'fal-elevenlabs-v4', modelId: 'eleven-v4', door: 'fal', date: D, result: 'real speech, 5s' },
    { manifestId: 'fal-elevenlabs-v3', modelId: 'eleven-v3', door: 'fal', date: D, result: 'real speech' },
    // RETIRED-MODELS-SWAP: the fal Sound Effects v2 run left with the model — SFX v3 (fal-ai/elevenlabs/sound-effects/v3) has no run yet.
    { manifestId: 'fal-stable-audio-25', modelId: 'stable-audio-25', door: 'fal', date: D, result: 'real music' },
    { manifestId: 'fal-elevenlabs-music', modelId: 'music', door: 'fal', date: D, result: 'real music' },
    { manifestId: 'fal-cassette-sfx', modelId: 'sound-effects-generator', door: 'fal', date: D, result: 'real sound effect' },
    // ── Lip-sync (outside the Bridge: lipsync-router.ts, fal-ai/sync-lipsync/v2) ──
    { manifestId: 'sync-labs', modelId: 'sync-lipsync-v2', door: 'fal', date: D, result: '854×480 · lip-synced video', pixels: '854×480', mediaFile: '5-Lipsync-Sync-v2-fal.mp4', outsideBridge: true },
];

/** Every proof of one model on one manifest (newest first). */
export function proofsFor(manifestId: string, modelId: string): ModelProof[] {
    return MODEL_PROOFS.filter((p) => p.manifestId === manifestId && p.modelId === modelId)
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date));
}
