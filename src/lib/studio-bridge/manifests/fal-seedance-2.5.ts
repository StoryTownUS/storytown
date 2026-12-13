/* ═══════════════════════════════════════════════════════════════
   fal-seedance-2.5.ts — Seedance 2.5 Studio Bridge manifest.

   Provider:  fal.ai (Seedance 2.5 by ByteDance via fal)
   Key:       FAL_KEY
   Capabilities: image-to-video, keyframed-start-end, video-conditioning, audio-to-video

   SEPARATE model from Seedance 2.0 (fal-seedance.ts) — different fal
   endpoints (bytedance/seedance-2.5/*). Both coexist. Seedance 2.5's
   headline is the up-to-30s single-pass take + native synced audio.

   Three modes:
   1. Standard I2V — endpoint: bytedance/seedance-2.5/image-to-video
      Input: image_url + prompt → animated video
      Also supports end_image_url for keyframed-start-end.

   2. Video-conditioning — endpoint: bytedance/seedance-2.5/reference-to-video
      Input: gray-box MP4 (motion) + text prompt (style) + reference image
      Output: styled video following camera path and actor blocking.

   3. Audio-to-video — endpoint: bytedance/seedance-2.5/reference-to-video
      Input: audio reference (rhythm + timing) + optional image reference (look)
      Output: 480p video synced to the audio slice; generate_audio=false.

   SPECS (fal llms.txt for image-to-video / text-to-video / reference-to-video, re-read 2026-12-08 — UPRES LADDER):
     - https://fal.ai/models/bytedance/seedance-2.5/image-to-video/llms.txt
     - https://fal.ai/models/bytedance/seedance-2.5/reference-to-video/llms.txt
     - resolution ResolutionEnum: "480p", "720p", "1080p", "4k" (default 720p).
     - draft boolean: "Generate a draft preview at 480p, overriding resolution. Returns a draft_id for completing the
       draft at 1080p or 4k within 14 days." → finished on fal-seedance-2.5-draft-complete.ts (same deployment).
     - output_format OutputFormatEnum: "mp4", "mov" (default mp4). codec auto|H264|H265 (not sent: auto).
     - Duration: 4 to 30 seconds, or 'auto'.
     - Aspect ratios: auto, 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 (I2V takes only auto).
     - First frame + optional end frame (end_image_url).
     - Native synced audio (generate_audio boolean, default true).
     - Pricing (verbatim): "$0.2205 per second … 480p, … 720p … $0.4730 …, 1080p, roughly $1.164 …, and for 4K, roughly
       $1.840 per second" — token rule $0.0214/1k (480p/720p), $0.0234/1k (1080p), $0.0094/1k (4K).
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
import { videoCostUsd } from '../video-pricing';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Resolution (shared by the wire body AND the cost functions — ONE rule) ───
// fal wire resolution: 480p|720p|1080p (Resolution union widened 2026-10-20). Default 720p.
// UPRES LADDER (2026-12-08): fal's enum is now 480p|720p|1080p|4k. A maker draft always sends 480p (fal: "Generate a
// draft preview at 480p, overriding resolution") — the price and the wire read the SAME answer.
function seedance25Res(r?: string, req?: GenerationRequest): '480p' | '720p' | '1080p' | '4k' {
    if (req && seedanceDraftAsked(req)) return '480p';
    return r === '480p' ? '480p' : r === '1080p' ? '1080p' : r === '4k' ? '4k' : '720p';
}

/** The shot asked for the maker's draft (providerOptions.draft — shotProviderOptions sets it from the shot's Draft row). */
function seedanceDraftAsked(req: GenerationRequest): boolean {
    return (req as unknown as { providerOptions?: { draft?: unknown } }).providerOptions?.draft === true;
}

/** fal output_format enum, verbatim: "mp4" | "mov". The Output pick rides as providerOptions.outputFormat. */
const SEEDANCE_FORMATS = ['mp4', 'mov'] as const;
function seedanceOutputFormat(req: GenerationRequest): 'mp4' | 'mov' | undefined {
    const v = (req as unknown as { providerOptions?: { outputFormat?: unknown } }).providerOptions?.outputFormat;
    return (SEEDANCE_FORMATS as readonly unknown[]).includes(v) ? (v as 'mp4' | 'mov') : undefined;
}

/** The draft fact the take keeps (the finish door needs it): fal's `draft_id` + which deployment made it — a draft made
 *  on the `/us/` copy is completed on `bytedance/seedance-2.5/us/draft/complete` (its own schema, checked 2026-12-08). */
export interface SeedanceDraftFact { keeps: 'draft_id'; value: string; deployment: 'us' | 'main'; videoInputSeconds?: number }

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapSeedanceError(status: number, body?: string): MappedError {
    const bl = (body || '').toLowerCase();
    if (status === 401 || status === 403) {
        return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired.', retryable: false };
    }
    if (status === 429) {
        return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait and retry.', retryable: true };
    }
    if (status === 402 || bl.includes('insufficient') || bl.includes('credit')) {
        return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits.', retryable: false };
    }
    return {
        category: 'unknown',
        userMessage: `Seedance 2.5 error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Endpoint Resolution ───
/** previs-5-true-price: the input video's seconds when a VIDEO reference rides (the shot's video-to-video / conditioning
 *  send with `providerOptions.sourceSeconds` — the runner sends the take's length, the quote prices the same). 0 = none. */
function videoInputSeconds(req: GenerationRequest): number {
    const o = (req as unknown as { providerOptions?: { sourceSeconds?: unknown } }).providerOptions;
    const s = Number(o?.sourceSeconds);
    return (req.capability === 'video-to-video' || req.capability === 'video-conditioning') && s > 0 ? s : 0;
}

/** THE Seedance 2.5 price — the card's estimate AND the Usage record (responseTransformer). A video reference switches
 *  fal's whole request to the video-reference rate, billed on input + output seconds (video-pricing 'seedance-2.5-video-ref').
 *  ponytail: each length rounded UP to a whole second (fal says nothing of rounding — never under-states). */
function seedance25Usd(req: GenerationRequest): number {
    const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    const durationSec = (req as VideoGenerationRequest).duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
    const resolution = seedance25Res((req as VideoGenerationRequest).resolution as string | undefined, req);
    const input = videoInputSeconds(req);
    return input ? videoCostUsd('seedance-2.5-video-ref', Math.ceil(durationSec) + Math.ceil(input), resolution) : videoCostUsd('seedance-2.5', durationSec, resolution);
}

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Seedance 2.5's own settings on a Change it card — its reference endpoint
 *  (fal-schemas/bytedance__seedance-2.5__us__reference-to-video.json + llms.txt "up to 30 images, 10 videos, and 10 audio
 *  references", read 2026-12-09), maker's names verbatim. The door owns `prompt`, the clip (`video_urls[0]`), `resolution`
 *  (Size row), `draft` (Draft / Final row), `duration` (the clip's own length — the price is computed from it; fal:
 *  "Editing … coerces aspect_ratio and duration to auto"), `bitrate_mode` (owner 2026-10-20: always "high"),
 *  `return_last_frame` (StoryTown keeps the clip only) and `end_user_id`. */
const SEEDANCE_CARD_SETTINGS: CardSetting[] = [
    { kind: 'choice', key: 'task', label: 'Mode', sendAs: 'task', def: 'reference',
        choices: [{ value: 'auto', label: 'Model decides' }, { value: 'reference', label: 'Follow the clip' }, { value: 'editing', label: 'Edit the clip' }, { value: 'extension', label: 'Continue the clip' }] },
    { kind: 'media', key: 'image_urls', label: 'Pictures (@Image1…)', sendAs: 'image_urls', media: 'image', max: 30, wire: 'list' },
    { kind: 'media', key: 'video_urls', label: 'More clips (@Video2…)', sendAs: 'video_urls', media: 'video', max: 9, wire: 'list' },
    { kind: 'media', key: 'audio_urls', label: 'Sounds (@Audio1…)', sendAs: 'audio_urls', media: 'audio', max: 10, wire: 'list' },
    { kind: 'switch', key: 'generate_audio', label: 'Make sound', sendAs: 'generate_audio', def: true },
    { kind: 'choice', key: 'aspect_ratio', label: 'Shape', sendAs: 'aspect_ratio', def: 'auto',
        choices: [{ value: 'auto', label: 'Model decides' }, ...['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'].map((v) => ({ value: v, label: v }))] },
    { kind: 'choice', key: 'codec', label: 'Codec', sendAs: 'codec', def: 'auto', advanced: true,
        choices: [{ value: 'auto', label: 'Model decides' }, { value: 'H264', label: 'H.264' }, { value: 'H265', label: 'H.265' }] },
    { kind: 'choice', key: 'output_format', label: 'File type', sendAs: 'output_format', def: 'mp4', advanced: true,
        choices: [{ value: 'mp4', label: 'MP4' }, { value: 'mov', label: 'MOV' }] },
    { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'seed', integer: true, advanced: true },
];

// Determines which fal.ai endpoint to use based on request mode.
function resolveEndpoint(req: GenerationRequest): string {
    const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    const conditioningVideo = providerOptions?.conditioningVideo as string | undefined;

    // Audio-to-video: US-region deployment of reference-to-video. ByteDance's
    // model-side likeness moderation (fal docs: "sensitivity levels can vary
    // between partner APIs") false-positives on OUR OWN AI-generated fictional
    // characters — StoryTown's promise is the user's exact image goes into
    // motion, so we route a2v through the US deployment, whose moderation stack
    // differs. Rejected inputs are 422'd at validation and never billed.
    // Verified live 2026-10-20: primary deployment 422'd a fictional conductor
    // portrait as "likeness of a real person" (fal request 01a15a57, $0 charged).
    if (req.capability === 'audio-to-video') {
        return 'bytedance/seedance-2.5/us/reference-to-video';
    }

    // Video-conditioning uses the reference-to-video endpoint — and so does a shot on its reference / video mode
    // (owner GO 2026-11-14: a source video / reference pictures / sound + refs put the shot on reference-to-video).
    // Owner 2026-11-30: a Previs movement riding with the shot's first frame was 422'd on the PRIMARY deployment
    // ("likenesses of real people", image_urls[0] = our own AI-made character picture). Same fix as audio-to-video
    // above: the US deployment (same schema, same price — fal llms.txt checked 2026-11-30), different moderation stack.
    if (conditioningVideo || req.capability === 'video-conditioning' || req.capability === 'video-to-video') {
        return 'bytedance/seedance-2.5/us/reference-to-video';
    }

    // Text to Video: nothing plugged in. fal's own endpoint (https://fal.ai/models/bytedance/seedance-2.5/text-to-video:
    // prompt, resolution, duration, aspect_ratio, generate_audio, bitrate_mode — read 2026-11-14).
    if (req.capability === 'text-to-video') return 'bytedance/seedance-2.5/text-to-video';

    // Standard image-to-video or keyframed-start-end
    return 'bytedance/seedance-2.5/image-to-video';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ║  AXON-VERIFIED against official fal.ai bytedance/seedance-2.5 docs 2026-09.║
// ║  Read-only summary; changes NO wire behaviour (requestTransformer = truth).║
// ╚══════════════════════════════════════════════════════════════════════════╝
const seedance25VideoControls: VideoControlsDescriptor = {
    // fal: 'auto' or 4..30 whole seconds. 2.5's headline is the 30s single-pass take.
    durationsSec: [4, 5, 6, 8, 10, 15, 20, 25, 30, 'auto'],

    // fal enum (re-read 2026-12-08): 480p | 720p | 1080p | 4k.
    resolutions: ['480p', '720p', '1080p', '4k'] as Resolution[],

    // Full fal aspect-ratio enum (image-to-video defaults to auto = inherits input framing).
    aspectRatios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],

    // Image-to-video accepts an optional end_image_url.
    supportsLastFrame: true,

    // Director-level camera is PROMPT-only, no API param → HIDE the row.
    supportsCameraMotion: false,

    // fal generate_audio boolean, default true (native synced audio).
    audioMode: 'optional',

    // Bitrate mode: 'standard' (fal default, lower quality) | 'high' (owner's take standard).
    // Billing does NOT change with bitrate — per-second × resolution only.
    bitrateModes: ['standard', 'high'],

    // No tier switching in the requestTransformer — leave undefined so the descriptor
    // does not advertise a control the wire ignores (follow-up).
    tiers: undefined,

    constraints: [],

    notes: 'Seedance 2.5 (fal): 480p–4K (+ a 480p maker draft, finished at 1080p or 4K), up to 30s single-pass or auto, native synced audio (toggleable), start + optional end frame; camera direction via prompt. Bitrate: standard/high.',
};

/* ─── Manifest ─── */

export const FAL_SEEDANCE_2_5_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-seedance-2.5',
    name: 'Seedance 2.5 · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['bytedance/seedance-2.5/image-to-video', 'bytedance/seedance-2.5/text-to-video', 'bytedance/seedance-2.5/us/reference-to-video'],
    description: 'ByteDance Seedance 2.5 — up-to-30s single-pass I2V with motion conditioning & native synced audio.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // ── Capabilities ──
    // Standard I2V + keyframed + video-conditioning (3D blocking)
    // + text-to-video / video-to-video (owner GO 2026-11-14: the shot's mode follows its inputs on the SAME model).
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'video-conditioning', 'video-to-video', 'audio-to-video'],
    priority: 2,  // Same tier as Seedance 2.0

    // ── Resolution + Wire Verification ──
    // fal enum (re-read 2026-12-08): 480p | 720p | 1080p | 4k.
    resolutions: ['480p', '720p', '1080p', '4k'] as Resolution[],
    wireVerified: true,
    aggregator: true,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: seedance25VideoControls,

    // ── Auth ──
    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Key ${key}` },
        }),
    },

    // ── Models ──
    models: [
        {
            id: 'seedance-2.5',
            i2vShapeFromImage: true,   // i2v takes only aspect_ratio "auto" — the first frame sets the shape (fal openapi 2026-11-16)
            name: 'Seedance 2.5',
            sourceUrl: 'https://seed.bytedance.com/en/seedance2_5',
            checkedAt: '2026-11-24',
            technicalName: 'ByteDance Seedance 2.5 (via fal.ai)',
            // CHANGE-CARDS-SETTINGS (2026-12-09): the door's own list + the Change it cards fal's page names for its
            // reference endpoint ("Supports reference-guided generation, video editing, and extension"; task "editing" =
            // "modifies a reference video" — fal llms.txt bytedance/seedance-2.5/us/reference-to-video). NO 'extend-video': this
            // door has no extend wire (resolveEndpoint would send it to image-to-video) — the research row's Extend left the GRID.
            capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'video-conditioning', 'video-to-video', 'audio-to-video',
                'restyle-video', 'background-video', 'region-edit-video', 'vfx-video'],
            cardSettings: SEEDANCE_CARD_SETTINGS,
            costPerUnit: 0.2205,
            unit: 'per-second',
            supportedFeatures: ['image-to-video', 'keyframed-start-end', 'video-conditioning', 'audio-to-video', 'native-audio'],
            supportedAspectRatios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
            // UPRES LADDER (2026-12-08): the maker's own draft → finish (fal llms.txt, verbatim enum/limits above).
            draft: { resolution: '480p', keeps: 'draft_id', validDays: 14, sourceUrl: 'https://fal.ai/models/bytedance/seedance-2.5/image-to-video/llms.txt', checkedAt: '2026-12-08' },
            finish: { door: 'fal-seedance-2.5-draft-complete|seedance-2.5-draft-complete', resolutions: ['1080p', '4k'], sourceUrl: 'https://fal.ai/models/bytedance/seedance-2.5/draft/complete/llms.txt', checkedAt: '2026-12-08' },
            // GRID-OUT: output_format enum verbatim ("mp4" | "mov"); wire sizes = the resolution enum.
            outputOptions: {
                manifestId: 'fal-seedance-2.5',
                modelId: 'seedance-2.5',
                formats: ['mp4', 'mov'],
                wireSizes: ['480p', '720p', '1080p', '4k'],
                sourceUrl: 'https://fal.ai/models/bytedance/seedance-2.5/image-to-video/llms.txt',
                checkedAt: '2026-12-08',
            },
        },
    ],

    // ── Request Transformer ──
    // Three modes:
    // 1. Audio-to-video: audioBase64+audioMimeType → audio_urls, firstFrame → image_urls, reference-to-video endpoint
    // 2. Standard I2V: firstFrame → image_url, optional lastFrame → end_image_url
    // 3. Video-conditioning: providerOptions.conditioningVideo → video_urls[]
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        // A shot's reference / video mode: its source video rides as `sourceVideo` (the router's v2v field).
        const conditioningVideo = (providerOptions?.conditioningVideo as string | undefined)
            ?? (req.capability === 'video-to-video' ? vidReq.sourceVideo : undefined);
        const referenceImage = providerOptions?.referenceImage as string | undefined;
        // The shot's own reference pictures (Properties → Reference pictures), as hosted URLs / data URIs.
        const refImageUrls = Array.isArray(providerOptions?.refImageUrls) ? (providerOptions!.refImageUrls as string[]) : [];

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(4, Math.min(30, Math.round(durationSec)));
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || 'auto';
        const resolution = seedance25Res(vidReq.resolution as string | undefined, req);
        // UPRES LADDER: the maker's draft switch + mov output ride on EVERY mode (fal: all three endpoints take them).
        const ladder: Record<string, unknown> = {
            ...(seedanceDraftAsked(req) ? { draft: true } : {}),
            ...(seedanceOutputFormat(req) ? { output_format: seedanceOutputFormat(req) } : {}),
        };
        // bitrateMode: 'high' by default — owner's take standard (2026-10-20).
        // fal offers 'standard'|'high' only; no 'low' tier.
        const bitrateMode = providerOptions?.bitrateMode === 'standard' ? 'standard' : 'high';

        // ── Mode 3: Audio-to-video (reference-to-video, audio drives motion) ──
        if (req.capability === 'audio-to-video') {
            /* Loud error: reject out-of-range AUDIO (fal: 1.8–30.2 s). NEVER silently clamp —
               the user must know their segment is outside range. NOTE: the 4–30 s range is the
               VIDEO duration, not the audio's — a slice as short as 1.8 s is legal and the
               video duration below takes the 4 s floor (the beat past the music is the
               wiggle room for the cut — owner, 2026-10-20; Klotho's cuts are 3.87 s). */
            const rawDuration = vidReq.audioDurationSec ?? vidReq.duration ?? 6;
            if (rawDuration < 1.8 || rawDuration > 30.2) {
                throw new Error(
                    `Seedance 2.5 makes video from 1.8–30.2 s of sound. This audio is ${rawDuration.toFixed(1)}s — ` +
                    `split the segment into shorter chunks before you fire.`
                );
            }
            const a2vDuration = String(Math.max(4, Math.round(rawDuration)));

            // Construct the data URI from raw base64 + MIME (the caller sends them
            // separately; fall back to the pre-assembled audio/audioUrl fields).
            const audioUri = (vidReq.audioBase64 && vidReq.audioMimeType)
                ? `data:${vidReq.audioMimeType};base64,${vidReq.audioBase64}`
                : (vidReq.audio || vidReq.audioUrl);

            if (!audioUri) {
                throw new Error(
                    'Seedance 2.5 audio-to-video requires an audio clip (audioBase64+audioMimeType or audio).'
                );
            }

            const image = vidReq.firstFrame;
            const promptParts = [
                req.prompt || '',
                '[Audio1] drives the motion; sync exactly to it.',
                image ? 'Match the look of [Image1].' : '',
            ].filter(Boolean);

            const body: Record<string, unknown> = {
                prompt: promptParts.join(' '),
                audio_urls: [audioUri],
                image_urls: image ? [image] : undefined,
                resolution,
                bitrate_mode: bitrateMode,
                duration: a2vDuration,
                aspect_ratio: 'auto',
                generate_audio: false,
                seed: Math.floor(Math.random() * 2147483647),
                ...ladder,
            };

            body._endpoint = endpoint;

            return {
                url: `https://queue.fal.run/${endpoint}`,
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
            };
        }

        if (conditioningVideo || req.capability === 'video-to-video') {
            // ── Mode 2: reference-to-video (a source video, reference pictures, and/or sound) ──
            const videoUrls = conditioningVideo ? [conditioningVideo] : [];
            const imageUrls = [...(referenceImage ? [referenceImage] : []), ...refImageUrls];
            const audioUri = (vidReq.audioBase64 && vidReq.audioMimeType)
                ? `data:${vidReq.audioMimeType};base64,${vidReq.audioBase64}`
                : (vidReq.audio || vidReq.audioUrl);
            if (!videoUrls.length && !imageUrls.length && !audioUri) {
                throw new Error('Seedance 2.5 reference-to-video needs a source video, a reference picture or a sound — nothing was given, nothing was sent.');
            }

            const refDirective = [
                videoUrls.length ? 'Follow the exact camera movement and actor blocking from @Video1.' : '',
                // The shot's start picture rides as @Image1: say it IS the opening frame (not just a style hint —
                // a style hint let run 2 drift to the picture's own framing). Extra reference pictures stay style/look.
                referenceImage ? 'Start the video on exactly @Image1 — it is the opening frame; keep its framing, room and people.' : '',
                imageUrls.length > (referenceImage ? 1 : 0)
                    ? `Match the look of ${imageUrls.slice(referenceImage ? 1 : 0).map((_, i) => `@Image${i + (referenceImage ? 2 : 1)}`).join(', ')}.`
                    : '',
                audioUri ? 'Sync the motion to @Audio1.' : '',
            ].filter(Boolean).join(' ');

            const body: Record<string, unknown> = {
                prompt: `${req.prompt || ''} ${refDirective}`.trim(),
                ...(videoUrls.length ? { video_urls: videoUrls } : {}),
                ...(imageUrls.length ? { image_urls: imageUrls } : {}),
                ...(audioUri ? { audio_urls: [audioUri] } : {}),
                resolution,
                bitrate_mode: bitrateMode,
                duration: String(dur),
                aspect_ratio: aspectRatio,
                // Silent by default: the reference/3D-blocking conditioning pass wants no audio.
                generate_audio: false,
                seed: Math.floor(Math.random() * 2147483647),
                ...ladder,
            };
            // CHANGE-CARDS-SETTINGS: a Change it card run — the maker's own defaults unless the card set them (sound on),
            // the card's settings LAST; its extra pictures / clips / sounds come AFTER the door's (the clip stays @Video1).
            const card = providerOptions?.cardSettings as Record<string, unknown> | undefined;
            if (card !== undefined) {
                delete body.generate_audio;
                applyCardSettings(body, 'Seedance 2.5', SEEDANCE_CARD_SETTINGS, card);
                if (card.video_urls) body.video_urls = [...videoUrls, ...(body.video_urls as string[])];
                if (card.image_urls) body.image_urls = [...imageUrls, ...(body.image_urls as string[])];
                if (card.audio_urls) body.audio_urls = [...(audioUri ? [audioUri] : []), ...(body.audio_urls as string[])];
            }
            // The async submit reads `_endpoint` — without it a reference run went to image-to-video (fixed 2026-11-14).
            body._endpoint = endpoint;

            return {
                url: `https://queue.fal.run/${endpoint}`,
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
            };
        }

        // ── Mode 1: Standard image-to-video ──
        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            resolution,
            bitrate_mode: bitrateMode,
            duration: String(dur),
            // i2v takes only "auto" (openapi 2026-11-16: const 'auto') — the first frame sets the shape (i2vShapeFromImage).
            aspect_ratio: endpoint.endsWith('image-to-video') ? 'auto' : aspectRatio,
            // Native synced audio on by default (Seedance 2.5's signature).
            generate_audio: true,
            seed: Math.floor(Math.random() * 2147483647),
            ...ladder,
        };

        // First frame → image_url
        if (vidReq.firstFrame) {
            body.image_url = vidReq.firstFrame;
        }

        // Last frame → end_image_url (keyframed-start-end)
        if (vidReq.lastFrame && req.capability === 'keyframed-start-end') {
            body.end_image_url = vidReq.lastFrame;
            console.log(`[fal-seedance-2.5] keyframed-start-end: end_image_url set`);
        }

        // Store endpoint in body for asyncLifecycle.submit to use
        body._endpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // ── Response Transformer ──
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const result = raw as { video?: { url: string }; draft_id?: string | null };
        if (!result?.video?.url) {
            throw new Error('Seedance 2.5 returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = seedance25Res(vidReq.resolution as string | undefined, req);
        // UPRES LADDER: a draft's `draft_id` goes back with the result → the take keeps it (lib/maker-draft.ts). A draft
        // asked but answered with no id is SAID (the take can still be upscaled), never a silent "finishable".
        const input = videoInputSeconds(req);
        const makerDraft: SeedanceDraftFact | { missing: true } | undefined = seedanceDraftAsked(req)
            ? (result.draft_id
                ? { keeps: 'draft_id', value: result.draft_id, deployment: resolveEndpoint(req).includes('/us/') ? 'us' : 'main', ...(input ? { videoInputSeconds: input } : {}) }
                : { missing: true })
            : undefined;
        return {
            provider: 'fal-seedance-2.5',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: seedance25Usd(req),
            metadata: { model: 'seedance-2.5', durationSec, resolution, responseMode: 'async-queue', ...(makerDraft ? { makerDraft } : {}) },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            // Extract and clean the endpoint marker
            const endpoint = (reqBody._endpoint as string) || 'bytedance/seedance-2.5/image-to-video';
            delete reqBody._endpoint;

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: {
                    'Authorization': `Key ${key}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(reqBody),
            });

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`Seedance 2.5 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }

            const submitData = await submitRes.json() as {
                request_id: string;
                status_url?: string;
                response_url?: string;
            };

            const requestId = submitData.request_id;
            const statusUrl = submitData.status_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/status`;
            const responseUrl = submitData.response_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/response`;

            console.log(`[fal-seedance-2.5] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

            return {
                jobId: `${requestId}|${responseUrl}`,
                pollUrl: `${statusUrl}|||${responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');

            const res = await fetch(statusUrl, {
                headers: { 'Authorization': `Key ${key}` },
            });

            if (!res.ok) {
                // Transient poll blips are normal — stay not-done so the job
                // survives, but surface a persistent failure so it's observable.
                const pollBody = await res.text().catch(() => '(unreadable)');
                console.warn(`[fal-seedance-2.5] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
                return { done: false };
            }

            const data = await res.json() as {
                status: string;
                error?: unknown;
                detail?: unknown;
                response_url?: string;
            };

            if (data.status === 'FAILED') {
                const failParts: string[] = [];
                if (data.error != null) failParts.push(typeof data.error === 'string' ? data.error : JSON.stringify(data.error));
                if (data.detail != null) failParts.push(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail));
                const failDetail = failParts.join(' | ') || 'Unknown';
                throw new ProviderJobFailedError(`Seedance 2.5 generation failed: ${failDetail}`);
            }

            if (data.status === 'COMPLETED') {
                const resultUrl = data.response_url || responseUrl;

                // Fetch the result with retry (fal can transiently 4xx right after
                // COMPLETED). Surface the verbatim upstream body + the failing url.
                let resultRes: Response | null = null;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) {
                        await new Promise(r => setTimeout(r, attempt * 2000));
                    }
                    resultRes = await fetch(resultUrl, {
                        headers: { 'Authorization': `Key ${key}` },
                    });
                    if (resultRes.ok) break;
                    const errBody = await resultRes.text().catch(() => '(unreadable)');
                    lastErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                    console.warn(`[fal-seedance-2.5] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`Seedance 2.5 result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                await fetch(`https://queue.fal.run/bytedance/seedance-2.5/image-to-video/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Key ${key}` },
                });
            } catch { /* best-effort */ }
        },
    },

    // ── Cost Estimator ──
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = seedance25Res(vidReq.resolution as string | undefined, req);
        const cost = seedance25Usd(req);
        const input = videoInputSeconds(req);
        return {
            min: cost,
            max: cost,
            ...(input ? { videoInputSeconds: input } : {}),
            unit: `${seedanceDraftAsked(req) ? 'draft · ' : ''}` + (input ? `${durationSec}s + ${input}s input video @ ${resolution} — token-priced with a video reference ($0.0128/1k 480p/720p, $0.0140/1k 1080p, $0.0058/1k 4K)`
                : `${durationSec}s @ ${resolution} — token-priced (fal: w×h×s×24/1024 tokens; $0.0214/1k 480p/720p, $0.0234/1k 1080p, $0.0094/1k 4K)`),
        };
    },

    // ── Error Mapper ──
    errorMapper: mapSeedanceError,
};

export default FAL_SEEDANCE_2_5_MANIFEST;
