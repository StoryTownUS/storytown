/* The /api/capabilities video catalog. Its own file (not route.ts) because Next's build only allows
   route exports (GET/POST/…) from a route file — see build-route-exports-lock.test.ts. */
import type { VideoCapability } from '@/lib/ai/video-router';

/* ── Video provider catalog (mirrors VIDEO_PROVIDERS in video-router) ──
   Exported (not just used internally) so tests can assert this list stays
   in sync with KEYFRAMED_BRIDGE_PROVIDERS in video-router.ts — an explicit
   engine pick must match on BOTH id and capability or Muybridge's "Make it"
   stops loudly instead of silently falling back. */
export const VIDEO_PROVIDER_CATALOG: Array<{
    id: string;
    name: string;
    desc: string;
    capabilities: VideoCapability[];
    envVar: string;
    resolutions: string[];  // M3.3: supported output resolutions
    durations: number[];    // #65: supported clip durations in seconds
}> = [
    // video-to-video (t_f2fe16b9): Restyle/Reimagine on the user's own GPU, routed server-side
    // (video-router.ts LEGACY_TO_BRIDGE_ID + comfyui-loader CAPABILITY_ALIASES) to the live
    // video-reimagine-combined recipe (manifest id ltx-reimagine-combined-v2) — $0, no key.
    { id: 'comfyui-ltx',    name: 'LTX-2.5 (local)',  desc: 'Your GPU — text/image→video with audio, $0. 4K needs a 24GB card.', capabilities: ['text-to-video', 'image-to-video', 'video-to-video'], envVar: 'COMFYUI_URL', resolutions: ['720p', '1080p', '4k'], durations: [3, 5, 8, 10] },
    // Google video (t_22926c81): the three Veo preview models were shut down 2026-10-22
    // (ai.google.dev/gemini-api/docs/deprecations, Veo table); replacement is the ONE GA
    // model gemini-omni-1.1-flash (manifest id google-omni — no distinct fast/lite ids).
    // No duration parameter exists: output is 3–10 s, the model decides (durations: []).
    { id: 'google-omni',    name: 'Gemini Omni Flash', desc: 'Google — cinematic, native audio, 3–10 s (model decides), 360p/720p/1080p/4K', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'], envVar: 'GOOGLE_AI_API_KEY', resolutions: ['720p', '1080p', '4k'], durations: [] },
    { id: 'ltx-direct-a2v', name: 'LTX 2.5 Fast · from sound', desc: 'LTX direct API — a shot made for a piece of sound; length = the sound (max 20 s)', capabilities: ['audio-to-video'], envVar: 'LTX_DIRECT_API_KEY', resolutions: ['720p', '1080p'], durations: [] },
    { id: 'ltx-direct',     name: 'LTX Video (direct)',desc: 'LTX direct API — camera motion, audio', capabilities: ['text-to-video', 'image-to-video', 'audio-to-video', 'keyframed-start-end'], envVar: 'LTX_DIRECT_API_KEY', resolutions: ['720p', '1080p'], durations: [3, 5, 8, 10, 15, 20] },
    { id: 'runway',         name: 'Runway Gen-4',     desc: 'Runway native — silent video, first-frame I2V (its V2V is not live-tested: off the V2V list, 2026-10-18)', capabilities: ['text-to-video', 'image-to-video'], envVar: 'RUNWAY_API_KEY', resolutions: ['720p', '1080p'], durations: [2, 4, 5, 8, 10] },
    // t_4b0747da drift fix: the manifest (manifests/fal-kling.ts) declares and BUILD a real
    // text-to-video endpoint (fal-ai/kling-video/v2.6/pro/text-to-video) — the catalog
    // omitted t2v, so an explicit t2v pick on Kling v2.6 stopped loudly. Same drift class
    // as the FLUX 3 keyframed-multi bug. Guarded now by capabilities-match-manifests.test.ts.
    { id: 'fal-kling',      name: 'Kling v2.6',        desc: 'fal.ai — Kuaishou, native audio, T2V, first/last', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 10] },
    { id: 'fal-kling-v3',   name: 'Kling 3.0 Pro',     desc: 'fal.ai — Kuaishou, 3–15s, native audio, multi-shot, first/last', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [3, 5, 8, 10, 12, 15] },
    { id: 'ltx-video',      name: 'LTX Video 2.3',    desc: 'fal.ai — open source, fast cloud I2V',   capabilities: ['text-to-video', 'image-to-video', 'extend-video', 'audio-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['480p', '720p', '1080p', '4k'], durations: [6, 8, 10] },
    { id: 'fal-ltx-a2v',    name: 'LTX 2.3 Quality · Audio', desc: 'fal.ai — megapixel-priced sound→video (secondary fallback)', capabilities: ['audio-to-video'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [] },
    { id: 'fal-seedance',    name: 'Seedance 2.0',     desc: 'fal.ai — ByteDance, cheap, first/last frames',  capabilities: ['image-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['480p', '720p'], durations: [4, 5, 8, 10, 15] },
    { id: 'fal-seedance-2.5', name: 'Seedance 2.5',    desc: 'fal.ai — ByteDance, up to 30s, native audio, first/last, sound→video (a2v)', capabilities: ['image-to-video', 'keyframed-start-end', 'audio-to-video'], envVar: 'FAL_KEY', resolutions: ['480p', '720p'], durations: [4, 5, 8, 10, 15, 20, 30] },
    { id: 'fal-wan3',       name: 'Wan 3.0',           desc: 'fal.ai — Alibaba, up to 30s/1080p, native audio, first/last', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 10, 15, 20, 30] },
    // FLUX 3 Max (owner pick 2026-10-21, first video choice): T2V + I2V(first+last)
    // + keyframes(≤10) + keyframed-multi (3+ pictures pinned to moments); 5–20s whole
    // seconds; 720p/1080p ONLY (4K errors loudly); native audio (generate_audio),
    // reasoning_level low|high.
    //
    // t_4b0747da (AD-11 LIVE BUG): this row (and fal-flux3's below) declared
    // keyframed-start-end but NOT keyframed-multi, while the manifest
    // (manifests/fal-flux-3-max.ts) and capability-map.data.ts both declare
    // keyframed-multi. resolveVideoProvider reads THIS list, so a Keyframes shot
    // (3+ pictures → capability 'keyframed-multi') stopped loudly with
    // "FLUX 3 Image-to-Video isn't available for keyframed-multi — nothing was made"
    // even though the engine can render it. The three lists MUST agree; the drift
    // guard src/__tests__/capabilities-match-manifests.test.ts now enforces it.
    { id: 'fal-flux-3-max', name: 'FLUX 3 Max',        desc: 'fal.ai — Black Forest Labs, native audio, first+last frame, keyframes; 720p/1080p', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'keyframed-multi'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 6, 7, 8, 9, 10, 12, 15, 20] },
    // Flux 3 (t_4b0747da): its manifest declares image-to-video + keyframed-multi
    // ONLY — no t2v endpoint wired, no keyframed-start-end. Catalog must match the
    // manifest exactly (adding keyframed-start-end here would itself be drift).
    { id: 'fal-flux3',      name: 'Flux 3',            desc: 'fal.ai — Black Forest Labs, native audio I2V, keyframes', capabilities: ['image-to-video', 'keyframed-multi'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 8, 10, 15, 20] },
    { id: 'fal-minimax-h3', name: 'MiniMax H3',        desc: 'fal.ai — up to 2K, native stereo audio, first/last', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 8, 10, 15] },
    { id: 'fal-minimax-h3-max', name: 'MiniMax H3 Max', desc: 'fal.ai — post-trained H3, up to 1080P/15s, first+last frame, prompt expansion, pin-a-soundtrack', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 6, 8, 10, 12, 15] },
    // t_4f84858e: the rest of the H3 Max (fal) endpoints, each linked to an existing tool.
    { id: 'fal-minimax-h3-max-turbo', name: 'MiniMax H3 Max Turbo', desc: 'fal.ai — higher-throughput H3 Max, up to 1080P/15s, first+last frame', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 6, 8, 10, 12, 15] },
    { id: 'fal-minimax-h3-max-ref', name: 'MiniMax H3 Max Reference', desc: 'fal.ai — keep subjects consistent from reference images/videos/audio', capabilities: ['image-to-video', 'keyframed-start-end'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 6, 8, 10, 12, 15] },
    { id: 'fal-minimax-h3-max-extend', name: 'MiniMax H3 Max Extend', desc: 'fal.ai — text-guided continuation of an existing clip', capabilities: ['extend-video'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 6, 8, 10, 12, 15] },
    // Catalog mirrors VIDEO_PROVIDERS in video-router; the legacy extend entry the
    // router actually dispatches is 'minimax-h3-max-extend' (below).
    { id: 'minimax-h3-max-extend', name: 'MiniMax H3 Max Extend', desc: 'fal.ai — continue a clip (video-router extend-video engine)', capabilities: ['extend-video'], envVar: 'FAL_KEY', resolutions: ['480p', '720p', '1080p'], durations: [1, 5, 8, 10, 15] },
    // AXON owner change: H3 Max 3D to Video joins the EXISTING Video-to-video tool.
    { id: 'fal-minimax-h3-max-3d', name: 'MiniMax H3 Max 3D to Video', desc: 'fal.ai — Blender render / 3D previs → photoreal video (duration follows the source)', capabilities: ['video-to-video'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [] },
    { id: 'fal-grok-video', name: 'Grok Imagine 1.5',  desc: 'fal.ai — xAI, still→video, native audio', capabilities: ['text-to-video', 'image-to-video'], envVar: 'FAL_KEY', resolutions: ['720p'], durations: [6, 8, 10, 15] },
    { id: 'fal-happyhorse', name: 'Happy Horse 1.1',   desc: 'fal.ai — Alibaba, talking-head + lip-sync, T2V + I2V', capabilities: ['text-to-video', 'image-to-video'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p'], durations: [5, 8, 10, 15] },
    { id: 'fal-luma-modify', name: 'Luma Modify',      desc: 'fal.ai — Video to Video: restyle or reimagine a clip, keeping its motion', capabilities: ['video-to-video'], envVar: 'FAL_KEY', resolutions: ['720p'], durations: [] },
    // SeedVR2 (t_1c7d465c): the free/open clip upscaler on fal — replaces the gated
    // 4K-video-upscale recipe. The manifest (manifests/fal-seedvr.ts) declares
    // video-to-video only (the fal endpoint's own category); this row must match.
    { id: 'fal-seedvr', name: 'SeedVR2 Video Upscale', desc: 'fal.ai — SeedVR2: open clip upscaler to 720p/1080p/1440p/4K ($0.001/MP, min $0.25)', capabilities: ['video-to-video'], envVar: 'FAL_KEY', resolutions: ['720p', '1080p', '1440p', '4k'], durations: [] },
    // FlashVSR (t_55a5aac4): fal's fastest-speed clip upscaler, 1-4x factor (no fixed
    // target-resolution tier — output follows source x factor). fal's OWN page marks this
    // endpoint deprecated (checked 2026-11-08) — manifest ships wireVerified:false, never
    // dispatched via route() until Axon proves or retires it.
    { id: 'fal-flashvsr', name: 'FlashVSR Video Upscale', desc: 'fal.ai — FlashVSR: fastest-speed clip upscaler, 1-4x factor ($0.0005/MP output, estimate) — fal marks this endpoint deprecated', capabilities: ['video-to-video'], envVar: 'FAL_KEY', resolutions: [], durations: [] },
    { id: 'wan-replicate',  name: 'Wan 2.1',           desc: 'Replicate — budget option',         capabilities: ['text-to-video', 'image-to-video'], envVar: 'REPLICATE_API_TOKEN', resolutions: ['720p'], durations: [3, 5, 8] },
    { id: 'openrouter-video', name: 'OpenRouter',       desc: 'Aggregator — Seedance, Veo, Kling via one key', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'], envVar: 'OPENROUTER_API_KEY', resolutions: ['720p', '1080p'], durations: [4, 5, 8, 10] },
    // Higgsfield (t_ac988d43): its manifest (manifests/higgsfield.ts) declares
    // text-to-video + image-to-video + video-to-video (Genjutsu motion transfer).
    // The catalog row must match the manifest's VIDEO capabilities exactly
    // (drift guard: capabilities-match-manifests.test.ts). Cinema Studio 4.0: 4–30s,
    // 480p/720p; Genjutsu motion transfer takes a source video + 1–8 refs.
    { id: 'higgsfield',     name: 'Higgsfield',        desc: 'Higgsfield — Cinema Studio 4.0 (video), Genjutsu (motion transfer), Soul 2 (image)', capabilities: ['text-to-video', 'image-to-video', 'video-to-video'], envVar: 'HIGGSFIELD_API_KEY', resolutions: ['480p', '720p'], durations: [4, 5, 6, 8, 10, 12, 15, 20, 25, 30] },
];
