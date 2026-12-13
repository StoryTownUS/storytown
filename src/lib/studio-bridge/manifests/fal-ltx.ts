/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-ltx

   Provider: LTX Video 2.5 via fal.ai queue
   Capabilities: text-to-video, image-to-video, keyframed-start-end
   Auth: fal.ai API key (FAL_KEY)

   Endpoints (verified 2026-10-12 against https://fal.ai/ltx-2.5 and
   https://fal.ai/models/lightricks/ltx-2.5/{text,image}-to-video/{fast,pro}/api):
     - lightricks/ltx-2.5/text-to-video/fast
     - lightricks/ltx-2.5/text-to-video/pro
     - lightricks/ltx-2.5/image-to-video/fast   (also used for keyframed-start-end via end_image_url)
     - lightricks/ltx-2.5/image-to-video/pro
   No extend-video endpoint exists for LTX-2.5 on fal (fal only ever exposed
   extend for 2.3's 'fal-ai/ltx-2.3/extend-video' — fal has not shipped a 2.5
   equivalent). Studio Bridge does not claim extend-video for this manifest.

   Pricing (verified 2026-10-12, https://fal.ai/ltx-2.5):
     fast: 720p $0.09/s, 1080p $0.13/s, 1440p $0.19/s, 4K $0.30/s
     pro:  720p $0.12/s, 1080p $0.17/s (pro tops out at 1080p)

   Tiers: 'fast' (distilled, up to 4K/20s) and 'pro' (higher fidelity, max
   10s/1080p). Selected via req.providerOptions?.tier ('fast' | 'pro'),
   defaults to 'fast'.

   Uses asyncLifecycle for the fal.ai queue pattern:
     1. POST queue.fal.run/{endpoint} → { request_id, status_url, response_url }
     2. Poll status_url until status === 'COMPLETED' | 'FAILED'
     3. GET response_url → { video: { url } }
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
    Resolution,
    VideoControlsDescriptor,
    CardSetting,
} from '../types';
import { applyCardSettings } from '../card-settings';
import { validateFalKey } from '../fal-key-check';
import { ProviderJobFailedError, isFalRetiredAnswer, retiredByFalWords } from '../provider-job-failed';

// ─── Key Validation ───
// ─── Error Mapping ───
function mapFalLtxError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();
    if (isFalRetiredAnswer(status, body || '', true)) return { category: 'model_unavailable', userMessage: retiredByFalWords('This LTX model'), retryable: false };

    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage: 'fal.ai API key is invalid or expired. Check Settings.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'fal.ai rate limit reached. Wait a moment and try again.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('insufficient') || bodyLower.includes('credit') || bodyLower.includes('balance')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai.',
            retryable: false,
        };
    }
    if (status === 413 || bodyLower.includes('too large') || bodyLower.includes('payload')) {
        return {
            category: 'payload_too_large',
            userMessage: 'Image too large for fal.ai. Use a smaller image or a CDN URL.',
            retryable: false,
        };
    }
    if (bodyLower.includes('content') && (bodyLower.includes('filter') || bodyLower.includes('safety'))) {
        return {
            category: 'content_filtered',
            userMessage: 'Content filter triggered. Revise the prompt.',
            retryable: false,
        };
    }
    if (status === 422) {
        return {
            category: 'invalid_request',
            userMessage: `fal.ai rejected the request: ${(body || '').slice(0, 200)}`,
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `fal.ai LTX error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── LTX-2 19B video-to-video (restyle / reimagine via changeClip, and performance transfer) ───
// Fields per fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt (read 2026-11-11): video_url + prompt (required),
// video_size {width,height}, video_strength 0–1, preprocessor depth|canny|pose|none + ic_lora match_preprocessor
// (control signal), camera_lora 'static', match_video_length (default true → as long as the source), fps / match_input_fps.
// The source clip reaches fal as a URL: routing.ts hostClipOnFal uploads a data: clip on the user's fal key first.
// (The user's own GPU keeps its separate ComfyUI LTX path — this is only the fal door.)
const LTX_19B = 'ltx-2-19b';
const LTX_19B_ENDPOINT = 'fal-ai/ltx-2-19b/video-to-video';
// Distilled sibling (fal.ai/models/fal-ai/ltx-2-19b/distilled/video-to-video/llms.txt, read 2026-11-11): same inputs
// (video_url, prompt, video_strength 0–1, video_size, fps …), "$0.0008 per megapixel of generated video data
// (width × height × frames), rounded up". Offered as a restyle only (no perf-transfer claim).
const LTX_19B_DISTILLED = 'ltx-2-19b-distilled';
const LTX_19B_DISTILLED_ENDPOINT = 'fal-ai/ltx-2-19b/distilled/video-to-video';
// LTX-LATEST (owner 2026-12-10): fal no longer serves LTX-2 19B (live 410) — its LATEST video-to-video is LTX-2.3 22B
// (https://fal.ai/models/fal-ai/ltx-2.3-22b/video-to-video/llms.txt, title "LTX-2.3 22B", schema fal-schemas/
// fal-ai__ltx-2.3-22b__video-to-video.json read 2026-12-10). Same video-to-video door as 19B (video_url, prompt,
// video_strength, video_size, fps/match_input_fps/match_video_length/num_frames, camera_lora …) — NO preprocessor /
// ic_lora (no pose/depth/edge guide), NO image_url / end_image_url (no first / last frame), NO audio_url.
// "$0.001605 per megapixel of generated video data (width × height × frames), rounded up" (its llms.txt).
const LTX_22B = 'ltx-2-3-22b-v2v';
const LTX_22B_ENDPOINT = 'fal-ai/ltx-2.3-22b/video-to-video';
/** The 19B models stay on the grid, closed: fal retired them (live 410, Axon 2026-12-10). */
const LTX_19B_RETIRED = { retiringAt: '2026-12-10', retiringNote: 'fal no longer serves LTX-2 19B (HTTP 410) — LTX-2.3 22B is its latest video-to-video', replacedBy: `fal-ltx|${LTX_22B}` } as const;
function isLtx19b(req: GenerationRequest): boolean {
    const m = req.providerOptions?.model;
    return m === LTX_19B || m === LTX_19B_DISTILLED || m === LTX_22B || (req.capability as string) === 'performance-transfer';
}
const ltx19bEndpoint = (req: GenerationRequest) => {
    const m = req.providerOptions?.model;
    return m === LTX_19B_DISTILLED ? LTX_19B_DISTILLED_ENDPOINT : m === LTX_19B ? LTX_19B_ENDPOINT : LTX_22B_ENDPOINT;
};
/** The v2v model a request runs: a performance transfer with no model named = the latest (22B), never the retired 19B. */
const v2vModelOf = (req: GenerationRequest): string => {
    const m = req.providerOptions?.model;
    return m === LTX_19B || m === LTX_19B_DISTILLED ? m : LTX_22B;
};
/** $ per megapixel of generated video (w × h × frames), MP rounded UP — fal's own pages, read 2026-11-11:
 *  full  https://fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt — "$0.0018 per megapixel … rounded up"
 *        (its example: 121 frames at 1280×720 ≈ 112 MP → $0.2016);
 *  distilled https://fal.ai/models/fal-ai/ltx-2-19b/distilled/video-to-video/llms.txt — "$0.0008 per megapixel … rounded up". */
export const LTX_19B_USD_PER_MP: Record<string, number> = { [LTX_19B]: 0.0018, [LTX_19B_DISTILLED]: 0.0008, [LTX_22B]: 0.001605 };
/** Frames = length × 25: a send with the source's size pins fps 25 (match_input_fps false) so a 30 fps source never
 *  bills more than the card said; fal's own default fps is 25. */
const LTX_19B_FPS = 25;
const LTX_19B_MAX_FRAMES = 481; // fal: num_frames 9–481
/** How much may change (fal `video_strength` 0–1, default 1; "lower gives the model more freedom to change video
 *  content"). ponytail: two craft values, tune here — restyle keeps the shot, reimagine lets the world/person go. */
const LTX_19B_STRENGTH = { restyle: 0.6, reimagine: 0.3 } as const;
/** THE LTX-2 19B send: size, length, frames and price — wire, card (costEstimator) and ledger (result.cost) all read it.
 *  A restyle (capability video-to-video) with the source's pixels (providerOptions.sourceWidth/sourceHeight, probed by
 *  changeClip; sourceSeconds = the file's real length) is made AT the source's size; otherwise the 720p/1080p setting. */
export function ltx19bSend(req: GenerationRequest): { w: number; h: number; seconds: number; frames: number; mp: number; usd: number; fromSource: boolean } {
    const o = (req.providerOptions ?? {}) as { sourceWidth?: unknown; sourceHeight?: unknown; sourceSeconds?: unknown; model?: unknown };
    const sw = Math.round(Number(o.sourceWidth)), sh = Math.round(Number(o.sourceHeight));
    const fromSource = req.capability === 'video-to-video' && sw > 0 && sh > 0;
    // The shot's own shape (owner 2026-11-13): fal's video_size takes any {width,height} ("The size of the generated
    // video"), so a 9:16 shot is sent tall and a 1:1 square — never the landscape size.
    const long = ltx19bResolution((req as VideoGenerationRequest).resolution) === '1080p' ? 1920 : 1280;
    const short = long === 1920 ? 1080 : 720;
    const aspect = req.aspectRatio;
    const set = aspect === '9:16' ? [short, long] : aspect === '1:1' ? [short, short] : [long, short];
    const [w0, h0] = fromSource ? [sw, sh] : set;
    // LTX-FIX (live 2026-12-10: 22B sent 1280×720, made 1280×736): LTX-2.3 makes each side rounded UP to a multiple of 32
    // (Lightricks: "width and height must be divisible by 32") — send that size, so the card's promise = what comes back.
    const r32 = (n: number) => (v2vModelOf(req) === LTX_22B ? Math.ceil(n / 32) * 32 : n);
    const [w, h] = [r32(w0), r32(h0)];
    const seconds = Number(o.sourceSeconds) > 0 ? Number(o.sourceSeconds) : ((req as VideoGenerationRequest).duration || 5);
    const frames = Math.ceil(seconds * LTX_19B_FPS - 1e-9); // float noise (4.84 × 25 = 121.00000000000001) is not a frame
    const mp = Math.ceil((w * h * frames) / 1e6);
    const rate = LTX_19B_USD_PER_MP[v2vModelOf(req)];
    return { w, h, seconds, frames, mp, usd: +(mp * rate).toFixed(4), fromSource };
}
// H-RUN-90 fix (2026-11-11): fal's page documents `video_size` only as "ImageSize | Enum" (presets auto/square_hd/…/
// landscape_16_9, https://fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt + its openapi) — no 1440p/4K size is
// documented and VIDEO_PRICING['ltx-2-19b'] rates 720p/1080p only. So the model offers 720p/1080p (model.resolutions
// → videoCell clamps 1440p/4K to 1080p and SAYS so), and wire, price and result all read this one rule.
export function ltx19bResolution(r?: string): '720p' | '1080p' {
    return r === '1080p' || r === '1440p' || r === '4k' ? '1080p' : '720p';
}
/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): LTX-2 19B's own video-to-video settings — every request field of fal's
 *  schema (fal-schemas/fal-ai__ltx-2-19b__video-to-video.json + distilled, read 2026-12-09), maker's names + ranges +
 *  defaults verbatim. The door owns `prompt`, `video_url`, `video_size` (the Size row: the clip's own pixels),
 *  `sync_mode`, and `fps` / `match_input_fps` / `match_video_length` / `num_frames` (pinned so the price shown is what fal
 *  bills: frames = the clip's length × 25). `distilled` = the Distilled endpoint (no steps / guidance; speed-up "none"). */
function ltx19bSettings(distilled: boolean): CardSetting[] {
    const zeroOne = (key: string, label: string, advanced = true): CardSetting => ({ kind: 'slider', key, label, sendAs: key, min: 0, max: 1, step: 0.05, def: 1, ...(advanced ? { advanced: true as const } : {}) });
    return [
        zeroOne('video_strength', 'How much to keep', false),
        { kind: 'choice', key: 'preprocessor', label: 'Follow', sendAs: 'preprocessor', def: 'none',
            choices: [{ value: 'depth', label: 'Depth' }, { value: 'canny', label: 'Edges' }, { value: 'pose', label: 'Pose' }, { value: 'none', label: 'Nothing' }] },
        { kind: 'choice', key: 'camera_lora', label: 'Camera move', sendAs: 'camera_lora', def: 'none',
            choices: [['dolly_in', 'Dolly in'], ['dolly_out', 'Dolly out'], ['dolly_left', 'Dolly left'], ['dolly_right', 'Dolly right'], ['jib_up', 'Jib up'], ['jib_down', 'Jib down'], ['static', 'Static'], ['none', 'None']].map(([value, label]) => ({ value, label })) },
        { kind: 'switch', key: 'generate_audio', label: 'Make sound', sendAs: 'generate_audio', def: true },
        { kind: 'choice', key: 'ic_lora', label: 'Guide weights', sendAs: 'ic_lora', def: 'match_preprocessor', advanced: true,
            choices: [{ value: 'match_preprocessor', label: 'Same as Follow' }, { value: 'canny', label: 'Edges' }, { value: 'depth', label: 'Depth' }, { value: 'pose', label: 'Pose' }, { value: 'detailer', label: 'Detailer' }, { value: 'none', label: 'None' }] },
        zeroOne('ic_lora_scale', 'Guide strength'),
        zeroOne('camera_lora_scale', 'Camera move strength'),
        ...(distilled ? [] : [
            { kind: 'slider', key: 'num_inference_steps', label: 'Steps', sendAs: 'num_inference_steps', min: 8, max: 50, step: 1, def: 40, advanced: true },
            { kind: 'slider', key: 'guidance_scale', label: 'Guidance', sendAs: 'guidance_scale', min: 1, max: 10, step: 0.1, def: 3, advanced: true },
        ] as CardSetting[]),
        { kind: 'choice', key: 'acceleration', label: 'Speed-up', sendAs: 'acceleration', def: distilled ? 'none' : 'regular', advanced: true,
            choices: [{ value: 'none', label: 'None' }, { value: 'regular', label: 'Regular' }, { value: 'high', label: 'High' }, { value: 'full', label: 'Full' }] },
        { kind: 'switch', key: 'use_multiscale', label: 'Small first, then refine', sendAs: 'use_multiscale', def: true, advanced: true },
        { kind: 'switch', key: 'enable_prompt_expansion', label: 'Expand my words', sendAs: 'enable_prompt_expansion', def: true, advanced: true },
        { kind: 'text', key: 'negative_prompt', label: 'Avoid', sendAs: 'negative_prompt', placeholder: "fal's own list (blurry, out of focus, …)", advanced: true },
        { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'seed', integer: true, advanced: true },
        { kind: 'media', key: 'image_url', label: 'First frame picture', sendAs: 'image_url', media: 'image', max: 1, wire: 'one', advanced: true },
        zeroOne('image_strength', 'First frame strength'),
        { kind: 'media', key: 'end_image_url', label: 'Last frame picture', sendAs: 'end_image_url', media: 'image', max: 1, wire: 'one', advanced: true },
        zeroOne('end_image_strength', 'Last frame strength'),
        { kind: 'media', key: 'audio_url', label: 'Sound to use', sendAs: 'audio_url', media: 'audio', max: 1, wire: 'one', advanced: true },
        zeroOne('audio_strength', 'Sound strength'),
        { kind: 'choice', key: 'video_quality', label: 'File quality', sendAs: 'video_quality', def: 'high', advanced: true,
            choices: ['low', 'medium', 'high', 'maximum'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
        { kind: 'choice', key: 'video_write_mode', label: 'File write', sendAs: 'video_write_mode', def: 'balanced', advanced: true,
            choices: [{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'small', label: 'Small' }] },
        { kind: 'choice', key: 'video_output_type', label: 'File type', sendAs: 'video_output_type', def: 'X264 (.mp4)', advanced: true,
            choices: [{ value: 'X264 (.mp4)', label: 'MP4 (H.264)' }, { value: 'VP9 (.webm)', label: 'WebM (VP9)' }, { value: 'PRORES4444 (.mov)', label: 'ProRes 4444 (.mov)' }, { value: 'GIF (.gif)', label: 'GIF' }] },
        { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
    ];
}
/** GUIDE FRAMES (owner GO 2026-12-09): LTX-2 19B (+ Distilled) take a first and a last frame on video-to-video — fal's
 *  schema `image_url` "an optional URL of an image to use as the first frame of the video" (+ `image_strength`) and
 *  `end_image_url` "the URL of the image to use as the end of the video" (+ `end_image_strength`) — no frames in between.
 *  The card's strip = two fixed spots, Start and End, sent in those card settings. */
const LTX_19B_GUIDE = { kind: 'start-end', start: 'image_url', end: 'end_image_url', startStrength: 'image_strength', endStrength: 'end_image_strength' } as const;
/** LTX-2.3 22B's own settings — every request field of its schema (read 2026-12-10) the door doesn't own, maker's
 *  ranges + defaults verbatim (video_strength default 0.01 = "more freedom … to change the video content"). */
function ltx22bSettings(): CardSetting[] {
    const s = (key: string, label: string, min: number, max: number, step: number, def: number, advanced = true): CardSetting =>
        ({ kind: 'slider', key, label, sendAs: key, min, max, step, def, ...(advanced ? { advanced: true as const } : {}) });
    return [
        s('video_strength', 'How much to keep', 0, 1, 0.01, 0.01, false),
        { kind: 'choice', key: 'camera_lora', label: 'Camera move', sendAs: 'camera_lora', def: 'none',
            choices: [['dolly_in', 'Dolly in'], ['dolly_out', 'Dolly out'], ['dolly_left', 'Dolly left'], ['dolly_right', 'Dolly right'], ['jib_up', 'Jib up'], ['jib_down', 'Jib down'], ['static', 'Static'], ['none', 'None']].map(([value, label]) => ({ value, label })) },
        { kind: 'switch', key: 'generate_audio', label: 'Make sound', sendAs: 'generate_audio', def: true },
        s('camera_lora_scale', 'Camera move strength', 0, 1, 0.05, 1),
        s('audio_strength', 'How much sound to keep', 0, 1, 0.01, 0.01),
        s('num_inference_steps', 'Steps', 8, 50, 1, 40),
        s('video_cfg_scale', 'Guidance (picture)', 1, 20, 0.1, 3),
        s('audio_cfg_scale', 'Guidance (sound)', 1, 20, 0.1, 7),
        s('video_stg_scale', 'Steadiness (picture)', 0, 20, 0.1, 0),
        s('audio_stg_scale', 'Steadiness (sound)', 0, 20, 0.1, 0),
        s('video_rescaling_scale', 'Guidance balance (picture)', 0, 1, 0.05, 0.7),
        s('audio_rescaling_scale', 'Guidance balance (sound)', 0, 1, 0.05, 0.7),
        s('video_modality_scale', 'Picture vs sound (picture)', 0, 10, 0.1, 3),
        s('audio_modality_scale', 'Picture vs sound (sound)', 0, 10, 0.1, 3),
        s('distill_lora_first_pass_scale', 'Distill first pass', 0, 1, 0.05, 0.2),
        s('distill_lora_second_pass_scale', 'Distill later passes', 0, 1, 0.05, 0.5),
        s('gradient_estimation_gamma', 'Gradient estimation', 0, 10, 0.1, 2),
        { kind: 'choice', key: 'scheduler', label: 'Scheduler', sendAs: 'scheduler', def: 'ltx2', advanced: true,
            choices: [{ value: 'ltx2', label: 'LTX-2' }, { value: 'linear_quadratic', label: 'Linear quadratic' }, { value: 'beta', label: 'Beta' }] },
        { kind: 'switch', key: 'use_restart_sampling', label: 'Restart sampling', sendAs: 'use_restart_sampling', def: false, advanced: true },
        { kind: 'choice', key: 'acceleration', label: 'Speed-up', sendAs: 'acceleration', def: 'regular', advanced: true,
            choices: [{ value: 'none', label: 'None' }, { value: 'regular', label: 'Regular' }, { value: 'high', label: 'High' }, { value: 'full', label: 'Full' }] },
        { kind: 'switch', key: 'use_multiscale', label: 'Small first, then refine', sendAs: 'use_multiscale', def: true, advanced: true },
        { kind: 'switch', key: 'enable_prompt_expansion', label: 'Expand my words', sendAs: 'enable_prompt_expansion', def: true, advanced: true },
        { kind: 'text', key: 'negative_prompt', label: 'Avoid', sendAs: 'negative_prompt', placeholder: "fal's own list (news broadcast, 3d animation, …)", advanced: true },
        { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'seed', integer: true, advanced: true },
        { kind: 'choice', key: 'video_quality', label: 'File quality', sendAs: 'video_quality', def: 'high', advanced: true,
            choices: ['low', 'medium', 'high', 'maximum'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
        { kind: 'choice', key: 'video_write_mode', label: 'File write', sendAs: 'video_write_mode', def: 'balanced', advanced: true,
            choices: [{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'small', label: 'Small' }] },
        { kind: 'choice', key: 'video_output_type', label: 'File type', sendAs: 'video_output_type', def: 'X264 (.mp4)', advanced: true,
            choices: [{ value: 'X264 (.mp4)', label: 'MP4 (H.264)' }, { value: 'VP9 (.webm)', label: 'WebM (VP9)' }, { value: 'PRORES4444 (.mov)', label: 'ProRes 4444 (.mov)' }, { value: 'GIF (.gif)', label: 'GIF' }] },
        { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
    ];
}
const LTX_22B_SETTINGS = ltx22bSettings();

// ─── LTX 2.5 Shot Edit (fal: lightricks/ltx-2.5/shot-edit, title "LTX 2.5 Shot Edit", schema read 2026-12-10) ───
// "Propagate edits made to keyframe stills across the whole clip." keyframes (REQUIRED, up to 10: { image_url, time }
// "Seconds from the start of the source video. Rounded to the nearest source frame") + prompt + video_url ("at most
// 200 MB and 241 frames, with a constant 20-30 fps. Long side at most 1920 pixels, short side at most 1080") +
// effect_strength 0.5–1.5 (default 1) + enable_safety_checker. Guide Frames = the card's pinned strip, max 10.
// Price (its llms.txt): "per second of input video: $0.12 up to 720p and $0.17 above 720p, up to 1080p … determined by
// the input video's shorter side".
const SHOT_EDIT = 'ltx-2-5-shot-edit';
const SHOT_EDIT_ENDPOINT = 'lightricks/ltx-2.5/shot-edit';
const SHOT_EDIT_MAX_KEYFRAMES = 10;
const SHOT_EDIT_SETTINGS: CardSetting[] = [
    { kind: 'slider', key: 'effect_strength', label: 'How strong the edit is', sendAs: 'effect_strength', min: 0.5, max: 1.5, step: 0.05, def: 1 },
    { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
];
/** Shot Edit's bill: the input clip's seconds × the tier of its SHORT side (≤720 → $0.12/s, else $0.17/s). */
export function shotEditSend(req: GenerationRequest): { seconds: number; short: number | null; perSec: number; usd: number } {
    const o = (req.providerOptions ?? {}) as { sourceWidth?: unknown; sourceHeight?: unknown; sourceSeconds?: unknown };
    const sw = Number(o.sourceWidth), sh = Number(o.sourceHeight);
    const short = sw > 0 && sh > 0 ? Math.min(sw, sh) : null;
    const seconds = Number(o.sourceSeconds) > 0 ? Number(o.sourceSeconds) : ((req as VideoGenerationRequest).duration || 5);
    const perSec = short !== null && short <= 720 ? 0.12 : 0.17; // unknown size → the higher tier, never under-quoted
    return { seconds, short, perSec, usd: +(seconds * perSec).toFixed(4) };
}
function shotEditRequest(vid: VideoGenerationRequest) {
    if (!vid.sourceVideo) throw new Error('LTX 2.5 Shot Edit needs the source clip. Nothing was spent.');
    const o = (vid.providerOptions ?? {}) as { sourceWidth?: unknown; sourceHeight?: unknown; sourceSeconds?: unknown; cardSettings?: Record<string, unknown> };
    const sw = Number(o.sourceWidth), sh = Number(o.sourceHeight);
    if (sw > 0 && sh > 0 && (Math.max(sw, sh) > 1920 || Math.min(sw, sh) > 1080)) {
        throw new Error(`LTX 2.5 Shot Edit takes a clip up to 1920 × 1080 (the maker's limit) — this one is ${sw} × ${sh}. Nothing was sent or spent.`);
    }
    if (Number(o.sourceSeconds) > 241 / 20) throw new Error(`LTX 2.5 Shot Edit takes at most 241 frames (about ${(241 / 24).toFixed(1)} s at 24 fps) — this clip is ${Number(o.sourceSeconds).toFixed(1)} s. Trim it first. Nothing was sent or spent.`);
    const card = (o.cardSettings ?? {}) as Record<string, unknown>;
    const urls = card.keyframes, times = card.keyframe_times;
    if (!Array.isArray(urls) || !urls.length) throw new Error('LTX 2.5 Shot Edit needs at least one guide frame with its new look (pin a frame on the card\'s strip and give it a look). Nothing was sent or spent.');
    if (!Array.isArray(times) || times.length !== urls.length) throw new Error('LTX 2.5 Shot Edit: every guide frame needs its time in the clip. Nothing was sent or spent.');
    if (urls.length > SHOT_EDIT_MAX_KEYFRAMES) throw new Error(`LTX 2.5 Shot Edit takes at most ${SHOT_EDIT_MAX_KEYFRAMES} guide frames (the maker's limit) — got ${urls.length}. Nothing was sent or spent.`);
    const input: Record<string, unknown> = {
        video_url: vid.sourceVideo,
        prompt: (vid.prompt || '').slice(0, 2000),
        keyframes: urls.map((image_url, i) => ({ image_url, time: Number(times[i]) })),
    };
    applyCardSettings(input, 'LTX 2.5 Shot Edit', SHOT_EDIT_SETTINGS, card);
    input.__falEndpoint = SHOT_EDIT_ENDPOINT;
    return { url: `https://queue.fal.run/${SHOT_EDIT_ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body: input };
}

const LTX_19B_SETTINGS = ltx19bSettings(false);
const LTX_19B_DISTILLED_SETTINGS = ltx19bSettings(true);

function ltx19bRequest(vid: VideoGenerationRequest) {
    if (!vid.sourceVideo) throw new Error(`${v2vModelOf(vid) === LTX_22B ? 'LTX-2.3 22B' : 'LTX-2 19B'} video-to-video needs the source clip.`);
    const controls = vid.providerOptions?.controls as Record<string, { enabled?: boolean } | undefined> | undefined;
    const pre = controls?.pose?.enabled ? 'pose' : controls?.depth?.enabled ? 'depth' : controls?.edge?.enabled ? 'canny' : null;
    const is22b = v2vModelOf(vid) === LTX_22B;
    const who = is22b ? 'LTX-2.3 22B' : 'LTX-2 19B';
    if (is22b && pre) throw new Error(`LTX-2.3 22B Video to Video has no ${pre === 'canny' ? 'edge' : pre} guide (fal's schema has no preprocessor) — turn that guide off, or pick an engine that has it. Nothing was spent.`);
    const send = ltx19bSend(vid);
    if (send.frames > LTX_19B_MAX_FRAMES) throw new Error(`${who} makes at most ${LTX_19B_MAX_FRAMES} frames (${(LTX_19B_MAX_FRAMES / LTX_19B_FPS).toFixed(1)} s at ${LTX_19B_FPS} fps) — this clip is ${send.seconds.toFixed(1)} s. Trim it first. Nothing was sent or spent.`);
    const endpoint = ltx19bEndpoint(vid);
    // A restyle (capability video-to-video) says how much may change; the perf-transfer path keeps fal's default.
    const mode = String(vid.providerOptions?.mode ?? '');
    const input: Record<string, unknown> = {
        video_url: vid.sourceVideo,
        prompt: (vid.prompt || 'Reimagine the scene; preserve the original motion.').slice(0, 2000),
        video_size: { width: send.w, height: send.h },
        ...(send.fromSource ? { match_video_length: true, match_input_fps: false, fps: LTX_19B_FPS } : {}),
        ...(vid.capability === 'video-to-video' ? { video_strength: /^(flex|reimagine)/.test(mode) ? LTX_19B_STRENGTH.reimagine : LTX_19B_STRENGTH.restyle } : {}),
        ...(pre && !is22b ? { preprocessor: pre, ic_lora: 'match_preprocessor' } : {}),
        ...(controls?.trajectory?.enabled ? { camera_lora: 'static' } : {}),
        __falEndpoint: endpoint,
    };
    // CHANGE-CARDS-SETTINGS: a Change it card run owns How much to keep — untouched = fal's own default (1), never the
    // door's hidden craft value; the card's settings go LAST, in fal's own field names.
    const card = vid.providerOptions?.cardSettings;
    if (card !== undefined) {
        delete input.video_strength;
        applyCardSettings(input, who, is22b ? LTX_22B_SETTINGS : vid.providerOptions?.model === LTX_19B_DISTILLED ? LTX_19B_DISTILLED_SETTINGS : LTX_19B_SETTINGS, card);
    }
    return { url: `https://queue.fal.run/${endpoint}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body: input };
}

// ─── Tier Resolution ───
// LTX-2.5 reversal: 'fast' is the HIGH-END variant (up to 4K/20s); 'pro' is
// the quality-optimized mode but caps at 1080p/10s. Default: 'fast'.
type LtxTier = 'fast' | 'pro';

function resolveTier(req: GenerationRequest): LtxTier {
    const raw = (req.providerOptions?.tier as string | undefined)?.toLowerCase();
    return raw === 'pro' ? 'pro' : 'fast';
}

// ─── Helpers ───

/** Resolve the fal.ai queue endpoint based on capability + tier. */
function getFalEndpoint(capability: string, tier: LtxTier): string {
    if (capability === 'audio-to-video') {
        return `lightricks/ltx-2.5/audio-to-video/${tier}`;
    }
    // keyframed-start-end uses the image-to-video endpoint (with end_image_url)
    const base = (capability === 'image-to-video' || capability === 'keyframed-start-end')
        ? 'image-to-video'
        : 'text-to-video';
    return `lightricks/ltx-2.5/${base}/${tier}`;
}

// ─── Audio-to-video max input length ───
// Per fal.ai/models/lightricks/ltx-2.5/audio-to-video/{fast,pro}/api openapi.json
// audio_url description: "Duration must be between 2 and 20 seconds; pro models
// support a maximum of 10 seconds." Verified 2026-10-16 (kanban t_be4b265c).

// ─── Duration Mapping ───
// fast: 6,8,10,12,14,16,18,20 (long clips >10s require 720p/1080p @24-25fps — enforced upstream by fal)
// pro:  6,8,10
const FAST_DURATIONS = [6, 8, 10, 12, 14, 16, 18, 20];
const PRO_DURATIONS = [6, 8, 10];

function clampDuration(rawDuration: number, tier: LtxTier): number {
    const valid = tier === 'pro' ? PRO_DURATIONS : FAST_DURATIONS;
    for (const d of valid) {
        if (rawDuration <= d) return d;
    }
    return valid[valid.length - 1];
}

// ─── Resolution Mapping ───
// fal.ai LTX-2.5 uses named resolution strings: '720p', '1080p', '1440p', '2160p'.
// pro caps at 1080p — anything higher is clamped down (never silently sent as
// an out-of-range value the API would reject).
function formatFalLtxResolution(r: Resolution): string {
    switch (r) {
        case '4k': return '2160p';
        case '1440p': return '1440p';
        case '1080p': return '1080p';
        case '720p': return '720p';
        default: return '1080p';
    }
}

function formatFalLtxResolutionForTier(r: Resolution, tier: LtxTier): string {
    const mapped = formatFalLtxResolution(r);
    if (tier === 'pro' && (mapped === '1440p' || mapped === '2160p')) {
        return '1080p'; // pro tops out at 1080p
    }
    return mapped;
}

// ─── Video Controls Descriptor (UI-facing, DECLARATIVE) ───
// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  VIDEO CONTROLS — LTX-2.5 (fal). Verified 2026-10-12 against:              ║
// ║  https://fal.ai/ltx-2.5 , https://fal.ai/models/lightricks/ltx-2.5/*        ║
// ║  The requestTransformer below now matches this descriptor — no more wire   ║
// ║  divergence. Endpoints are lightricks/ltx-2.5/{text,image}-to-video/{tier}.║
// ╚══════════════════════════════════════════════════════════════════════════╝
const falLtxVideoControls: VideoControlsDescriptor = {
    // Top-level = union across tiers (UI should prefer per-tier values below).
    durationsSec: [6, 8, 10, 12, 14, 16, 18, 20, 'auto'],

    // Verified: Fast → 720p/1080p/1440p/4k; Pro → 720p/1080p only (union here).
    resolutions: ['720p', '1080p', '1440p', '4k'] as Resolution[],

    // Verified (fal.ai/ltx-2.5): auto / 16:9 / 9:16.
    aspectRatios: ['auto', '16:9', '9:16'],

    // Verified: union of tier fps sets (Fast [24,25,48,50], Pro [24,25,50]).
    fps: [24, 25, 48, 50],

    // Verified: last frame supported (fal end_image_url) → keyframed-start-end real.
    supportsLastFrame: true,

    // Verified: camera-motion supported and NOW wired on requestTransformer.
    supportsCameraMotion: true,
    cameraMotionValues: [
        'dolly_in', 'dolly_out', 'dolly_left', 'dolly_right',
        'jib_up', 'jib_down', 'static', 'focus_shift',
    ],

    // Verified: fal generate_audio boolean, default true → toggleable.
    audioMode: 'optional',

    // Verified (fal.ai/ltx-2.5): Fast/Pro tiers, each with its OWN matrix.
    tiers: [
        {
            id: 'fast',
            label: 'Fast',   // 2.5 reversal: Fast is the HIGH-END variant
            durationsSec: [6, 8, 10, 12, 14, 16, 18, 20, 'auto'],
            resolutions: ['720p', '1080p', '1440p', '4k'] as Resolution[],
            fps: [24, 25, 48, 50],
            // Verified: >10s requires 720p/1080p AND 24/25fps.
            constraints: [
                {
                    ifDurationSecOver: 10,
                    requiresResolutionIn: ['720p', '1080p'] as Resolution[],
                    requiresFpsIn: [24, 25],
                    hint: 'Over 10s requires 720p/1080p at 24 or 25fps',
                },
            ],
            notes: 'LTX-2.5 Fast: up to 4K/20s; long clips (>10s) limited to 720p/1080p @24-25fps.',
        },
        {
            id: 'pro',
            label: 'Pro',    // 2.5 reversal: Pro is capped lower than Fast
            durationsSec: [6, 8, 10, 'auto'],
            resolutions: ['720p', '1080p'] as Resolution[],
            fps: [24, 25, 50],
            notes: 'LTX-2.5 Pro: max 10s, 1080p max.',
        },
    ],

    notes: 'LTX-2.5 (fal): Fast=high-end (≤4K/20s), Pro=≤1080p/10s. Audio toggleable; camera-motion enum wired on the wire. NOTE: node also has LOCAL ComfyUI ($0) path with frame-based length (8n+1).',
};

// ─── The Manifest ───

export const falLtxManifest: ProviderManifest = {
    id: 'fal-ltx',
    name: 'LTX Video 2.5 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/ltx-2-19b/distilled/video-to-video', 'fal-ai/ltx-2-19b/video-to-video', 'fal-ai/ltx-2.3-22b/video-to-video', 'lightricks/ltx-2.5/image-to-video/fast', 'lightricks/ltx-2.5/shot-edit', 'lightricks/ltx-2.5/text-to-video/fast'],
    description: 'LTX-2.5 (Fast/Pro) via fal.ai queue. Uses FAL_KEY for auth. Async submit/poll lifecycle.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // Surface 1: Capabilities
    // No extend-video — fal.ai has not shipped a 2.5 extend endpoint (2.3-only).
    // audio-to-video: lightricks/ltx-2.5/audio-to-video/{fast,pro} — verified
    // 2026-10-16 against fal.ai/models/lightricks/ltx-2.5/audio-to-video/fast/api
    // openapi.json (audio_url required, image_url+prompt optional, aspect_ratio
    // enum ['auto','16:9','9:16']). Audio duration: 2-20s (clip max per fal's
    // description; pro caps at 10s). Billed per second of input audio
    // (fal.ai/ltx-2.5 FAQ: "Audio-to-video bills per second of input audio").
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 3, // Below ltx-direct (2) and google-veo (1)

    // M3.3: Resolution + Wire Verification
    resolutions: ['720p', '1080p', '1440p', '4k'] as Resolution[],
    resolutionFormat: formatFalLtxResolution,  // Shared with requestTransformer (fast-tier ceiling; pro clamps internally)
    wireVerified: true,  // Live-verified 2026-10-12 against the 2.5 endpoints
    aggregator: true,

    // Surface 1b: Video Controls Descriptor (UI-facing, declarative)
    videoControls: falLtxVideoControls,

    // Surface 2: Auth
    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Key ${key}` },
        }),
    },

    // Surface 3: Models
    // Pricing verified 2026-10-12 against https://fal.ai/ltx-2.5
    models: [
        {
            id: 'ltx-2-5-fast',
            i2vShapeFromImage: false,  // i2v takes aspect_ratio with a first frame (fal openapi 2026-11-16)
            name: 'LTX-2.5 Fast (fal.ai)',
            sourceUrl: 'https://docs.ltx.io/models/ltx-2-5',
            checkedAt: '2026-11-24',
            costPerUnit: 0.09,   // $/sec @720p; 0.13 @1080p, 0.19 @1440p, 0.30 @4K
            unit: 'per-second',
            supportedFeatures: ['image-to-video', 'text-to-video', '720p', '1080p', '1440p', '4k'],
        },
        {
            id: 'ltx-2-5-pro',
            i2vShapeFromImage: false,  // i2v takes aspect_ratio with a first frame (fal openapi 2026-11-16)
            name: 'LTX-2.5 Pro (fal.ai)',
            sourceUrl: 'https://docs.ltx.io/models/ltx-2-5',
            checkedAt: '2026-11-24',
            costPerUnit: 0.12,   // $/sec @720p; 0.17 @1080p (pro caps at 1080p)
            unit: 'per-second',
            supportedFeatures: ['image-to-video', 'text-to-video', '720p', '1080p'],
        },
        // LTX-2 19B video-to-video (performance / "Reimagine" with IC-LoRA pose·depth·canny control) — a DIFFERENT
        // endpoint than the LTX-2.5 models above. VIDEO-GRID (2026-11-11): sent by THIS manifest through route()
        // (fal-ai/ltx-2-19b/video-to-video); the perf router's old direct queue call is gone.
        {
            id: 'ltx-2-19b',
            // CHANGE-CARDS-SETTINGS: + the cards (owner list 2026-12-09; fal: "video_strength … freedom to change the video
            // content", IC-LoRA depth/canny/pose keep the shot's shapes).
            capabilities: ['video-to-video', 'performance-transfer', 'reimagine-performance', 'restyle-video', 'relight-video', 'background-video'],
            // Maker's own endpoint title (fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt — "LTX-2 19B").
            name: 'LTX-2 19B Video to Video',
            sourceUrl: 'https://huggingface.co/Lightricks/LTX-2',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/ltx-2-19b/video-to-video',
            // fal's own page (llms.txt, read 2026-11-11): "$0.0018 per megapixel of generated video (width × height ×
            // frames)" = $0.0415/s at 1280×720·25 fps. Each send is priced by ltx19bSend (MP rounded up, as fal bills).
            costPerUnit: 0.0415,
            unit: 'per-second',
            // 'restyle' (owner 2026-11-11): fal's v2v is a real restyle too (prompt + video_strength) — canRestyle reads it.
            supportedFeatures: ['video-to-video', 'performance-transfer', 'restyle'],
            resolutions: ['720p', '1080p'], // ltx19bResolution — not the door's 1440p/4K (a restyle is made at the source's size)
            cardSettings: LTX_19B_SETTINGS,
            guideFrames: LTX_19B_GUIDE,
            ownProofOnly: true, // wire new 2026-11-11, never run — the door's wireVerified never covers it
            ...LTX_19B_RETIRED,
        },
        {
            id: 'ltx-2-19b-distilled',
            capabilities: ['video-to-video', 'restyle-video', 'relight-video', 'background-video'],
            cardSettings: LTX_19B_DISTILLED_SETTINGS,
            guideFrames: LTX_19B_GUIDE,
            // Maker's own endpoint title (fal.ai/models/fal-ai/ltx-2-19b/distilled/video-to-video/llms.txt).
            name: 'LTX-2 19B Distilled Video to Video',
            sourceUrl: 'https://huggingface.co/Lightricks/LTX-2',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/ltx-2-19b/distilled/video-to-video',
            // "$0.0008 per megapixel of generated video data (width × height × frames), rounded up" (read 2026-11-11)
            // = $0.0184/s at 1280×720·25 fps. Each send is priced by ltx19bSend.
            costPerUnit: 0.0184,
            unit: 'per-second',
            supportedFeatures: ['video-to-video', 'restyle'],
            resolutions: ['720p', '1080p'],
            ownProofOnly: true, // wire new 2026-11-11, never run
            ...LTX_19B_RETIRED,
        },
        // LTX-LATEST (owner 2026-12-10): the latest LTX that does 19B's jobs on fal.
        {
            id: LTX_22B,
            capabilities: ['video-to-video', 'performance-transfer', 'reimagine-performance', 'restyle-video', 'relight-video', 'background-video'],
                        name: 'LTX-2.3 22B', // fal's own title, verbatim (api.fal.ai/v1/models display_name)
            sourceUrl: 'https://fal.ai/models/fal-ai/ltx-2.3-22b/video-to-video/llms.txt',
            checkedAt: '2026-12-10',
            technicalName: LTX_22B_ENDPOINT,
            // "$0.001605 per megapixel" = $0.0370/s at 1280×720·25 fps. Each send is priced by ltx19bSend.
            costPerUnit: 0.037,
            unit: 'per-second',
            supportedFeatures: ['video-to-video', 'performance-transfer', 'restyle'],
            resolutions: ['720p', '1080p'],
            cardSettings: LTX_22B_SETTINGS,
            // no guideFrames: its schema has no first / last frame (no image_url / end_image_url)
            ownProofOnly: true, // its own proof only — live paid run 2026-12-10 (proofs.ts)
        },
        {
            id: SHOT_EDIT,
            capabilities: ['video-to-video', 'restyle-video', 'region-edit-video'],
            name: 'LTX 2.5 Shot Edit',
            sourceUrl: 'https://fal.ai/models/lightricks/ltx-2.5/shot-edit/llms.txt',
            checkedAt: '2026-12-10',
            technicalName: SHOT_EDIT_ENDPOINT,
            costPerUnit: 0.12, // $/s of input up to 720p; $0.17/s above (shotEditSend)
            unit: 'per-second',
            supportedFeatures: ['video-to-video', 'restyle'],
            resolutions: ['720p', '1080p'],
            cardSettings: SHOT_EDIT_SETTINGS,
            guideFrames: { kind: 'pinned', min: 1, max: SHOT_EDIT_MAX_KEYFRAMES }, // fal schema: `keyframes` required (live 2026-12-10: refused with none)
            ownProofOnly: true, // its own proof only — live paid run 2026-12-10 (proofs.ts)
        },
    ],

    // Surface 4: Request Transformer
    // Transforms GenerationRequest → fal.ai queue submit payload.
    // NOTE: The requestTransformer builds the INNER `input` object.
    //       The asyncLifecycle.submit wraps it in { input: ... } for the queue API.
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        if (req.providerOptions?.model === SHOT_EDIT) return shotEditRequest(vidReq);
        if (isLtx19b(req)) return ltx19bRequest(vidReq);
        const tier = resolveTier(req);
        const endpoint = getFalEndpoint(req.capability, tier);

        // Clamp duration to the tier's valid enum.
        const rawDuration = vidReq.duration || 6;
        const clampedDuration = clampDuration(rawDuration, tier);

        const input: Record<string, unknown> = {
            prompt: req.prompt,
            duration: clampedDuration,
            resolution: formatFalLtxResolutionForTier(vidReq.resolution || '1080p', tier),
        };

        // generate_audio — toggleable, defaults true (LTX native synced audio)
        const generateAudio = req.providerOptions?.generateAudio;
        if (typeof generateAudio === 'boolean') {
            input.generate_audio = generateAudio;
        }

        // Camera motion — wired on the wire (previously descriptor-only).
        if (vidReq.cameraMotion) {
            input.camera_motion = vidReq.cameraMotion;
        }

        // Image-to-video or keyframed: pass the image URL
        if ((req.capability === 'image-to-video' || req.capability === 'keyframed-start-end') && vidReq.firstFrame) {
            input.image_url = vidReq.firstFrame;
        }

        // keyframed-start-end — fal.ai uses end_image_url (accepts data URIs)
        if (req.capability === 'keyframed-start-end' && vidReq.lastFrame) {
            input.end_image_url = vidReq.lastFrame;
            console.log(`[fal-ltx manifest] keyframed: end_image_url set`);
        }

        // Internal marker so asyncLifecycle.submit (which only receives the flat
        // input object) knows the exact tier-aware endpoint to hit. Stripped
        // before the request actually goes over the wire.
        input.__falEndpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            // This is the inner `input` object — asyncLifecycle.submit uses it directly
            body: input,
        };
    },

    // Surface 5: Response Transformer
    // Transforms fal.ai result JSON → GenerationResult
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const tier = resolveTier(req);
        const result = raw as { video?: { url: string; width?: number; height?: number } };
        if (req.providerOptions?.model === SHOT_EDIT) {
            if (!result?.video?.url) throw new Error('LTX 2.5 Shot Edit returned no video URL.');
            const s = shotEditSend(req);
            return {
                provider: 'fal-ltx', capability: req.capability, outputUrl: result.video.url, cdnUrl: result.video.url,
                cost: s.usd, metadata: { model: SHOT_EDIT, durationSec: s.seconds, responseMode: 'async-queue' },
            };
        }
        if (isLtx19b(req)) {
            if (!result?.video?.url) throw new Error('LTX-2 video-to-video returned no video URL.');
            const s = ltx19bSend(req);
            const res19 = s.fromSource ? `${s.w}×${s.h}` : ltx19bResolution(vidReq.resolution);
            return {
                provider: 'fal-ltx', capability: req.capability, outputUrl: result.video.url, cdnUrl: result.video.url,
                cost: s.usd, // the SAME number the card showed (ltx19bSend) — the usage ledger records this
                metadata: { model: v2vModelOf(req), durationSec: s.seconds, resolution: res19, responseMode: 'async-queue' },
            };
        }

        if (!result?.video?.url) {
            throw new Error('fal.ai LTX returned no video URL in result');
        }

        const resolution = formatFalLtxResolutionForTier(vidReq.resolution || '1080p', tier);
        const perSec = tier === 'pro'
            ? (resolution === '1080p' ? 0.17 : 0.12)
            : (resolution === '4k' ? 0.30 : resolution === '1440p' ? 0.19 : resolution === '1080p' ? 0.13 : 0.09);

        return {
            provider: 'fal-ltx',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url, // fal.ai returns a public CDN URL
            cost: (vidReq.duration || 6) * perSec,
            metadata: {
                durationSec: vidReq.duration || 6,
                resolution,
                tier,
                responseMode: 'async-queue',
            },
        };
    },

    // Surface 5b: Response Type — JSON (fal.ai result is always JSON)
    responseType: 'json',

    // Surface 6: Async Lifecycle
    // fal.ai uses submit → poll status → fetch result
    //
    // IMPORTANT: fal.ai's raw HTTP queue API expects the model input fields
    // DIRECTLY in the JSON body — NOT wrapped in { input: { ... } }.
    // The { input: ... } wrapping is an SDK-level convention (the JS/Python SDKs
    // do this internally). When using raw fetch, send flat JSON.
    //
    // fal.ai docs (curl example):
    //   curl -d '{"prompt": "a cat"}' https://queue.fal.run/fal-ai/flux/dev
    //   NOT: '{"input": {"prompt": "a cat"}}'
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            // reqBody is the flat input object from requestTransformer.body
            // e.g. { prompt, duration, resolution, image_url }
            // We don't know the tier/endpoint here directly, so re-derive from
            // the shape: image_url present → image-to-video; otherwise text-to-video.
            // Tier is NOT recoverable from reqBody alone, so submit() receives
            // the endpoint via a side-channel: the manifest's requestTransformer
            // already built the correct queue.fal.run URL, and executeManifest's
            // sync path uses it directly. For the async path, fal.ai's queue
            // submit must hit the SAME endpoint — reconstruct using the
            // __falEndpoint marker injected below.
            const endpoint = (reqBody.__falEndpoint as string) || (
                'image_url' in reqBody ? 'lightricks/ltx-2.5/image-to-video/fast' : 'lightricks/ltx-2.5/text-to-video/fast'
            );
            const { __falEndpoint: _marker, ...cleanBody } = reqBody;

            console.log(`[fal-ltx] Submitting to ${endpoint} — keys: [${Object.keys(cleanBody).join(', ')}]`);

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: {
                    'Authorization': `Key ${key}`,
                    'Content-Type': 'application/json',
                },
                // Flat JSON — no { input: ... } wrapper for raw HTTP queue API
                body: JSON.stringify(cleanBody),
            });

            if (!submitRes.ok) {
                const err = await submitRes.text();
                // LTX-LATEST (live 2026-12-10, LTX-2 19B → 410): a retired endpoint is the maker's final word, never "unreachable".
                if (isFalRetiredAnswer(submitRes.status, err, true)) throw new ProviderJobFailedError(`${retiredByFalWords(`This LTX model (${endpoint})`)} fal: ${err.slice(0, 200)} (HTTP ${submitRes.status})`);
                throw new Error(`fal.ai LTX submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }

            const submitData = await submitRes.json() as {
                request_id: string;
                status_url?: string;
                response_url?: string;
            };

            const requestId = submitData.request_id;
            const statusUrl = submitData.status_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/status`;
            // fal.ai response_url ends with /response (NOT just /requests/{id})
            const responseUrl = submitData.response_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/response`;

            console.log(`[fal-ltx] Submit OK — request_id=${requestId}`);
            console.log(`[fal-ltx] status_url=${statusUrl}`);
            console.log(`[fal-ltx] response_url=${responseUrl}`);

            // Encode response_url + endpoint in pollUrl/jobId so poll/cancel can use them
            // Format: "statusUrl|||responseUrl" — poll splits on "|||"
            return {
                jobId: `${requestId}|${endpoint}`,
                pollUrl: `${statusUrl}|||${responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            // pollUrl is encoded as "statusUrl|||responseUrl" by submit()
            const [statusUrl, responseUrl] = pollUrl.split('|||');

            const res = await fetch(statusUrl, {
                headers: { 'Authorization': `Key ${key}` },
            });

            if (!res.ok) {
                if (res.status === 410) throw new ProviderJobFailedError(retiredByFalWords('This LTX model'));
                // Non-ok responses during polling are transient — return not-done
                console.warn(`[fal-ltx] Poll non-ok: HTTP ${res.status}`);
                return { done: false };
            }

            const data = await res.json() as {
                status: string;
                error?: string;
                error_type?: string;
                queue_position?: number;
                response_url?: string;
            };

            console.log(`[fal-ltx] Poll: status=${data.status} queue_position=${data.queue_position ?? '?'}`);

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`fal.ai LTX generation failed: ${data.error || 'Unknown error'}`);
            }

            if (data.status === 'COMPLETED') {
                // Use the response_url from status response if available,
                // otherwise fall back to the one encoded in pollUrl
                const resultUrl = data.response_url || responseUrl;
                console.log(`[fal-ltx] Fetching result from: ${resultUrl}`);

                // Fetch the result with retry (fal.ai can transiently fail right after COMPLETED)
                let resultRes: Response | null = null;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) {
                        console.log(`[fal-ltx] Result fetch retry ${attempt + 1}/3...`);
                        await new Promise(r => setTimeout(r, attempt * 2000));
                    }
                    resultRes = await fetch(resultUrl, {
                        headers: { 'Authorization': `Key ${key}` },
                    });
                    if (resultRes.ok) break;
                    const errBody = await resultRes.text().catch(() => '(unreadable)');
                    lastErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                    console.warn(`[fal-ltx] Result fetch attempt ${attempt + 1} failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`fal.ai LTX result fetch failed: ${lastErr}`);
                }

                const result = await resultRes.json();
                return { done: true, result };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            // jobId is "requestId|endpoint" — extract both
            const [requestId, endpoint] = jobId.split('|');
            try {
                await fetch(`https://queue.fal.run/${endpoint}/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Key ${key}` },
                });
            } catch {
                // Best-effort cancel
            }
        },
    },

    // Surface 7: Cost Estimator
    // audio-to-video bills per second of INPUT audio, not output duration
    // (fal.ai/ltx-2.5 FAQ, verified 2026-10-16).
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        if (req.providerOptions?.model === SHOT_EDIT) {
            const s = shotEditSend(req);
            return { min: s.usd, max: s.usd, unit: `${s.seconds.toFixed(1)} s of input × $${s.perSec}/s (${s.short === null ? 'size unknown → above-720p tier' : s.short <= 720 ? 'up to 720p' : 'above 720p'}, fal)` };
        }
        if (isLtx19b(req)) {
            const s = ltx19bSend(req);
            const rate = LTX_19B_USD_PER_MP[v2vModelOf(req)];
            const size = `${s.w}×${s.h}`;
            return {
                min: s.usd, max: s.usd, ...(s.fromSource ? { sizeText: size } : {}),
                unit: `${size}${s.fromSource ? ' (the source clip)' : ` (${ltx19bResolution(vidReq.resolution)})`} × ${s.frames} frames (${s.seconds.toFixed(1)} s at ${LTX_19B_FPS} fps) = ${s.mp} MP × $${rate} per megapixel (fal, rounded up)`,
            };
        }
        const tier = resolveTier(req);
        const isA2V = req.capability === 'audio-to-video';
        const duration = isA2V ? (vidReq.audioDurationSec ?? 6) : (vidReq.duration || 6);
        const resolution = isA2V ? '1080p' : formatFalLtxResolutionForTier(vidReq.resolution || '1080p', tier);
        const perSec = tier === 'pro'
            ? (resolution === '1080p' ? 0.17 : 0.12)
            : (resolution === '4k' ? 0.30 : resolution === '1440p' ? 0.19 : resolution === '1080p' ? 0.13 : 0.09);

        return {
            min: duration * perSec,
            max: duration * perSec,
            unit: `${duration}s x $${perSec.toFixed(2)}/sec (${tier})`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapFalLtxError,
};
