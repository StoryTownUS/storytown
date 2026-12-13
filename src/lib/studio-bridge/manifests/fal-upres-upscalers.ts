/* ═══════════════════════════════════════════════════════════════
   fal-upres-upscalers.ts — UPRES LADDER (owner 2026-12-08, "draft to 8K"): three more clip upscalers on fal for
   the Upscale card (grid job 'upscale-video'). Each is its own manifest; the fal plumbing (key from the key bag,
   error words, queue submit/poll/cancel) is the SAME shared copy the Topaz doors use (fal-topaz-video-door.ts —
   nothing Topaz-specific in it).

   Maker docs, saved verbatim 2026-12-08 (boards/cc-jobs/prompts/upres-maker-docs/*.llms.txt) and checked against
   fal's live OpenAPI (https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=<id>, same day — fields match):
     • Flux Video Upscale   https://fal.ai/models/blackforestlabs/flux-video-upscale/llms.txt
         video_url ("at most 20 seconds and 50 MB") · upscale_factor 1.5–3 (default 2) · creativity 0|1 (default 1)
         · prompt · safety_tolerance 0–4 (default 2). Output { video }.
         "Upscale videos to 1080p, 2K, or 4K". Price: "per second of output video, by resolution and mode. In precise
         mode, 1080p costs $0.084 per second, 2K costs $0.15 per second, and 4K costs $0.33 per second. Creative mode
         … $0.12, $0.21, and $0.474 per second respectively."
     • LTX 2.5 Upscale      https://fal.ai/models/lightricks/ltx-2.5/upscale/llms.txt
         video_url ("at most 200 MB … a short side of at least 480 pixels … Maximum frames: 2401 for 1080p, 601 for
         4k, 241 for 8k. Output keeps input audio in stereo") · resolution "1080p" | "4k" | "8k" (required)
         · enable_safety_checker (default true). Output { video }.
         Price: "per second of input video, based on the output resolution: $0.08 at 1080p, $0.30 at 4K, and $1.20 at 8K".
     • FlashVSR+            https://fal.ai/models/openimaginglab/flashvsr-plus/llms.txt
         video_url · upscale_factor 1–4 (default 2; "Output is capped at about 4K") · model turbo|base|v1 (default
         turbo) · temporal_compression 1|2|4 (default 4) · color_fix (default false) · preserve_audio (default true)
         · seed · video_output_type / video_quality / video_write_mode (enums below) · enable_safety_checker.
         Output { video, seed }. Price: "$0.0005 per megapixel of upscaled video (output width × height × frames)
         … Setting temporal_compression to 2 doubles the cost and 1 quadruples it."
         FlashVSR+ REPLACES fal's deprecated `fal-ai/flashvsr/upscale/video` (off-models/fal-flashvsr.ts;
         retired-models.ts row).

   Sizes: the Upscale card sends its picked size as providerOptions width/height and the clip's real size as
   sourceWidth/sourceHeight (+ durationSec, fps). A size above the engine's max, or a clip past its limits, is
   refused in plain words BEFORE anything is sent — never a smaller size sent silently. A factor-only engine says
   what it really makes (`sizeNote`). Price: ONE helper per engine feeds costEstimator AND responseTransformer.
   wireVerified: false on all three — a named pick runs today; Axon's first paid run proves each.
   ═══════════════════════════════════════════════════════════════ */
import type { ProviderManifest, GenerationRequest, GenerationResult, CostEstimate, CardSetting, VideoGenerationRequest } from '../types';
import { TOPAZ_FAL_AUTH, topazVideoErrorMapper, topazVideoQueue, topazSourceVideo, topazUpscalePlan, topazDurationSec } from './fal-topaz-video-door';
import { cardSettingsWire } from '../card-settings';

export type Opts = Record<string, unknown>;
export const optsOf = (req: GenerationRequest): Opts => (req.providerOptions ?? {}) as Opts;
export const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
export const short = (s: { w: number; h: number }) => Math.min(s.w, s.h);
/** The card's picked size (width × height), when one was. */
export const wantOf = (o: Opts) => (num(o.width) && num(o.height) ? { w: num(o.width)!, h: num(o.height)! } : undefined);
/** The clip's real size, when known. */
export const sourceOf = (o: Opts) => (num(o.sourceWidth) && num(o.sourceHeight) ? { w: num(o.sourceWidth)!, h: num(o.sourceHeight)! } : undefined);
/** The clip's frame rate: request fps, else the card's facts, else 24. ponytail: 24 when the browser can't read it. */
export const fpsOf = (req: GenerationRequest, o: Opts) => num((req as VideoGenerationRequest).fps) ?? num(o.fps) ?? num(o.sourceFps) ?? 24;
/** The clip's length when the caller really knows it (no guessed default — refusals only fire on a real length). */
export const knownSecs = (req: GenerationRequest, o: Opts) => num((req as VideoGenerationRequest).duration) ?? num(o.durationSec);

/** A picked size above the engine's maker max → the plain refusal (never a smaller one sent silently). The max is a box:
 *  short side ≤ maxShort, long side ≤ maxShort × 16/9 (4K = 3840 × 2160 — a 5096 × 2160 wide clip is past it). */
export function tooBigRefusal(name: string, want: { w: number; h: number } | undefined, maxShort: number, maxWords: string): string | null {
    return want && (short(want) > maxShort || Math.max(want.w, want.h) > Math.round(maxShort * 16 / 9))
        ? `${name} makes up to ${maxWords} — ${want.w} × ${want.h} is bigger than that. Pick a smaller size or another engine.`
        : null;
}

export const resultOf = (provider: string, model: string, name: string, raw: unknown, req: GenerationRequest, usd: number): GenerationResult => {
    const url = (raw as { video?: { url?: string } })?.video?.url;
    if (!url) throw new Error(`${name} returned no video URL.`);
    return { provider, capability: req.capability, outputUrl: url, cdnUrl: url, cost: usd, metadata: { model, responseMode: 'async-queue' } };
};

/* ─────────────────────────────── Flux Video Upscale ─────────────────────────────── */
const FLUX_ENDPOINT = 'blackforestlabs/flux-video-upscale';
const FLUX_NAME = 'Flux Video Upscale';
const FLUX_MAX_SEC = 20; // "The video must be at most 20 seconds and 50 MB."
const FLUX_MIN_FACTOR = 1.5, FLUX_MAX_FACTOR = 3; // "Range: 1.5 to 3"
const FLUX_MAX_SHORT = 2160; // "Upscale videos to 1080p, 2K, or 4K" — 4K = 3840 × 2160
/** $/s of OUTPUT by size and mode (page, verbatim). 2K is read as the 1440 short side. */
const FLUX_RATES = { precise: { '1080p': 0.084, '2K': 0.15, '4K': 0.33 }, creative: { '1080p': 0.12, '2K': 0.21, '4K': 0.474 } } as const;
type FluxTier = keyof typeof FLUX_RATES.precise;
const fluxTier = (s?: { w: number; h: number }): FluxTier => (!s ? '4K' : short(s) <= 1080 ? '1080p' : short(s) <= 1440 ? '2K' : '4K');

const FLUX_CARD_SETTINGS: CardSetting[] = [
    // creativity (CreativityEnum 0 | 1, default 1): "Use 0 for a source-faithful upscale or 1 for creative detail enhancement."
    { kind: 'slider', key: 'creativity', label: 'Creative detail (0 = faithful)', sendAs: 'creativity', min: 0, max: 1, step: 1, def: 1 },
    { kind: 'text', key: 'prompt', label: 'Detail prompt', sendAs: 'prompt', placeholder: 'fine film grain, crisp' },
];

/** The card's pixels → Flux's upscale_factor (1.5–3, the clip's shape kept), what it makes, and the plain words. */
export function fluxUpscalePlan(o: Opts): { factor: number; makes?: { w: number; h: number }; note?: string; refuse?: string } {
    const want = wantOf(o), src = sourceOf(o);
    const tooBig = tooBigRefusal(FLUX_NAME, want, FLUX_MAX_SHORT, '4K (3840 × 2160)');
    if (tooBig) return { factor: 2, refuse: tooBig };
    if (!want) {
        const factor = Math.min(FLUX_MAX_FACTOR, Math.max(FLUX_MIN_FACTOR, num(o.upscaleFactor) ?? 2));
        return { factor, ...(src ? { makes: { w: Math.round(src.w * factor), h: Math.round(src.h * factor) } } : {}) };
    }
    if (!src) return { factor: 2, refuse: `${FLUX_NAME} scales the clip by a factor and this clip's size couldn't be read, so it can't be told to make ${want.w} × ${want.h}.` };
    const fit = Math.min(want.w / src.w, want.h / src.h);
    const factor = +Math.min(FLUX_MAX_FACTOR, Math.max(FLUX_MIN_FACTOR, fit)).toFixed(4);
    const makes = { w: Math.round(src.w * factor), h: Math.round(src.h * factor) };
    if (short(makes) > FLUX_MAX_SHORT) {
        return { factor, makes, refuse: `${FLUX_NAME} makes at least 1.5× the clip (${makes.w} × ${makes.h} from ${src.w} × ${src.h}), past its 4K top. Pick another engine.` };
    }
    if (makes.w === want.w && makes.h === want.h) return { factor, makes };
    const why = fit > FLUX_MAX_FACTOR ? `${FLUX_NAME} goes up to ×3` : fit < FLUX_MIN_FACTOR ? `${FLUX_NAME} scales by at least ×1.5` : `${FLUX_NAME} keeps the clip's own shape (${src.w} × ${src.h})`;
    return { factor, makes, note: `${FLUX_NAME} makes ${makes.w} × ${makes.h}, not ${want.w} × ${want.h} — ${why}.` };
}

/** The ONE Flux price (pay card = ledger): $/s of output at the made size's tier and the mode, whole seconds up. */
export function fluxJobUsd(req: GenerationRequest): { usd: number; words: string } {
    const o = optsOf(req);
    const mode = o.creativity === 0 ? 'precise' : 'creative'; // maker default creativity = 1 (creative)
    const plan = fluxUpscalePlan(o);
    const tier = fluxTier(plan.makes ?? wantOf(o));
    const secs = Math.ceil(topazDurationSec(req)); // ponytail: whole seconds up — never a quote under the bill
    return { usd: +(secs * FLUX_RATES[mode][tier]).toFixed(4), words: `${secs}s ${mode} @${tier} $${FLUX_RATES[mode][tier]}/s of output${plan.makes || wantOf(o) ? '' : ' (size unknown — 4K price)'}` };
}

export const falFluxVideoUpscaleManifest: ProviderManifest = {
    id: 'fal-flux-video-upscale',
    name: 'Flux Video Upscale',
    organization: 'fal.ai',
    falEndpoints: ['blackforestlabs/flux-video-upscale'],
    description: 'FLUX-powered clip upscaler to 1080p / 2K / 4K, precise or creative detail (Black Forest Labs, via fal.ai).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(30, 70%, 50%)',
    // Same as fal-bria-video-upscale.ts: the job 'upscale-video' is a MODEL ability tag; the wire capability is video-to-video.
    capabilities: ['video-to-video'],
    priority: 4,
    resolutions: [],
    wireVerified: false, // Axon's first paid run proves it — a named pick runs today
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'flux-video-upscale',
        name: 'Flux Video Upscale',
        sourceUrl: 'https://fal.ai/models/blackforestlabs/flux-video-upscale/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'blackforestlabs/flux-video-upscale (via fal.ai)',
        costPerUnit: FLUX_RATES.creative['1080p'], // per second of output, the maker default mode at 1080p (costEstimator = the real size)
        unit: 'per-second',
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale', 'creative-upscale'],
        supportedSizes: [],
        upscaleMaxShortEdge: FLUX_MAX_SHORT, // page: "Upscale videos to 1080p, 2K, or 4K"
        upscaleRule: { kind: 'range', field: 'upscale_factor', min: FLUX_MIN_FACTOR, max: FLUX_MAX_FACTOR }, // "The source aspect ratio is preserved."
        cardSettings: FLUX_CARD_SETTINGS,
        sizeNote: (o) => { const p = fluxUpscalePlan(o); return p.refuse ?? p.note ?? null; },
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, FLUX_NAME);
        const secs = knownSecs(req, o);
        if (secs && secs > FLUX_MAX_SEC) {
            throw new Error(`${FLUX_NAME} takes clips up to ${FLUX_MAX_SEC} s — this one is ${Math.round(secs)} s. Trim it or pick another engine.`);
        }
        const plan = fluxUpscalePlan(o);
        if (plan.refuse) throw new Error(plan.refuse);
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            upscale_factor: plan.factor,
            ...cardSettingsWire(FLUX_NAME, FLUX_CARD_SETTINGS, o),
            _endpoint: FLUX_ENDPOINT,
        };
        return { url: `https://queue.fal.run/${FLUX_ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-flux-video-upscale', 'flux-video-upscale', FLUX_NAME, raw, req, fluxJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(FLUX_ENDPOINT, 'fal-flux-video-upscale', FLUX_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words } = fluxJobUsd(req);
        const made = fluxUpscalePlan(optsOf(req)).makes;
        return { min: usd, max: usd, unit: words, ...(made ? { sizeText: `${made.w}×${made.h}` } : {}) };
    },
    errorMapper: topazVideoErrorMapper(FLUX_NAME),
};

/* ─────────────────────────────── LTX 2.5 Upscale ─────────────────────────────── */
const LTX_ENDPOINT = 'lightricks/ltx-2.5/upscale';
const LTX_NAME = 'LTX 2.5 Upscale';
/** The `resolution` enum (verbatim) → its short side, its $/s of INPUT, its frame cap (all from the page). */
const LTX_SIZES = [
    { wire: '1080p', short: 1080, usdPerSec: 0.08, maxFrames: 2401 },
    { wire: '4k', short: 2160, usdPerSec: 0.30, maxFrames: 601 },
    { wire: '8k', short: 4320, usdPerSec: 1.20, maxFrames: 241 },
] as const;
type LtxSize = (typeof LTX_SIZES)[number];
const LTX_MIN_SOURCE_SHORT = 480; // "a short side of at least 480 pixels"

/** The card's pixels → the maker's size: the smallest of 1080p / 4k / 8k at least as big as asked (never smaller).
 *  No size asked → 4k (the card's old biggest). Above 8K → a plain refusal. */
export function ltxUpscalePlan(o: Opts): { size: LtxSize; note?: string; refuse?: string } {
    const want = wantOf(o);
    const fallback = LTX_SIZES[1];
    // SOURCE-SIZE TRUTH: the Upscale row names the maker's own size (upscale-outputs `target`) — sent as picked.
    const named = LTX_SIZES.find((s) => s.wire === o.upscaleTarget);
    if (named) return { size: named };
    if (!want) return { size: fallback };
    const size = LTX_SIZES.find((s) => s.short >= short(want));
    if (!size) return { size: LTX_SIZES[2], refuse: tooBigRefusal(LTX_NAME, want, 4320, '8K (7680 × 4320)')! };
    const note = size.short === short(want) ? undefined
        : `${LTX_NAME} makes 1080p, 4K or 8K only — this run makes its ${size.wire === '4k' ? '4K' : size.wire === '8k' ? '8K' : '1080p'} size (short side ${size.short}, the clip's shape kept), not ${want.w} × ${want.h}.`;
    return { size, ...(note ? { note } : {}) };
}

/** The ONE LTX price (pay card = ledger): $/s of INPUT at the output size, whole seconds up. */
export function ltxJobUsd(req: GenerationRequest): { usd: number; words: string } {
    const { size } = ltxUpscalePlan(optsOf(req));
    const secs = Math.ceil(topazDurationSec(req)); // ponytail: whole seconds up — never a quote under the bill
    return { usd: +(secs * size.usdPerSec).toFixed(4), words: `${secs}s of input @${size.wire} $${size.usdPerSec}/s` };
}

export const falLtx25UpscaleManifest: ProviderManifest = {
    id: 'fal-ltx-25-upscale',
    name: 'LTX 2.5 Upscale',
    organization: 'fal.ai',
    falEndpoints: ['lightricks/ltx-2.5/upscale'],
    description: 'LTX 2.5 Upscale — clip to 1080p / 4K / 8K, keeps the sound (Lightricks, via fal.ai).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(265, 60%, 55%)',
    capabilities: ['video-to-video'],
    priority: 4,
    resolutions: [],
    wireVerified: false, // Axon's first paid run proves it — a named pick runs today
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'ltx-2.5-upscale',
        name: 'LTX 2.5 Upscale',
        sourceUrl: 'https://fal.ai/models/lightricks/ltx-2.5/upscale/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'lightricks/ltx-2.5/upscale (via fal.ai)',
        costPerUnit: LTX_SIZES[0].usdPerSec, // per second of input at 1080p (costEstimator = the real size)
        unit: 'per-second',
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale', '1080p', '4k', '8k', 'keeps-audio'],
        supportedSizes: [],
        upscaleMaxShortEdge: 4320, // page: "increases the resolution … to 1080p, 4K, or 8K"; resolution enum "8k"
        // "It preserves the source aspect ratio" — the page gives no pixels for a non-16:9 clip → rows confirmed after the first run.
        upscaleRule: { kind: 'enum', field: 'resolution', values: LTX_SIZES },
        sizeNote: (o) => { const p = ltxUpscalePlan(o); return p.refuse ?? p.note ?? null; },
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, LTX_NAME);
        const plan = ltxUpscalePlan(o);
        if (plan.refuse) throw new Error(plan.refuse);
        const src = sourceOf(o);
        if (src && short(src) < LTX_MIN_SOURCE_SHORT) {
            throw new Error(`${LTX_NAME} needs a clip at least ${LTX_MIN_SOURCE_SHORT} px on its short side — this one is ${short(src)} px. Pick another engine.`);
        }
        const secs = knownSecs(req, o);
        const frames = secs ? Math.round(secs * fpsOf(req, o)) : 0;
        if (frames > plan.size.maxFrames) {
            throw new Error(`${LTX_NAME} at ${plan.size.wire === '1080p' ? '1080p' : plan.size.wire.toUpperCase()} takes up to ${plan.size.maxFrames} frames — this clip is about ${frames}. Trim it, pick a smaller size, or pick another engine.`);
        }
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            resolution: plan.size.wire,
            enable_safety_checker: true,
            _endpoint: LTX_ENDPOINT,
        };
        return { url: `https://queue.fal.run/${LTX_ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-ltx-25-upscale', 'ltx-2.5-upscale', LTX_NAME, raw, req, ltxJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(LTX_ENDPOINT, 'fal-ltx-25-upscale', LTX_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words } = ltxJobUsd(req);
        return { min: usd, max: usd, unit: words };
    },
    errorMapper: topazVideoErrorMapper(LTX_NAME),
};

/* ─────────────────────────────── FlashVSR+ ─────────────────────────────── */
const FLASH_ENDPOINT = 'openimaginglab/flashvsr-plus';
const FLASH_NAME = 'FlashVSR+';
const FLASH_USD_PER_MP = 0.0005;
const FLASH_MAX_SHORT = 2160; // "Output is capped at about 4K"
/** The page's enums, verbatim. */
const FLASH_FORMATS = ['X264 (.mp4)', 'VP9 (.webm)', 'PRORES4444 (.mov)', 'GIF (.gif)'] as const;
const FLASH_QUALITY = ['low', 'medium', 'high', 'maximum'] as const;
const FLASH_WRITE = ['fast', 'balanced', 'small'] as const;
const FLASH_MODELS = ['turbo', 'base', 'v1'] as const;
const FLASH_TEMPORAL = [1, 2, 4] as const;
const pickOf = <T extends string | number>(list: readonly T[], v: unknown, def: T): T => (list.includes(v as T) ? (v as T) : def);

/** The ONE FlashVSR+ price (pay card = ledger): $0.0005 × output W × H × frames / 1e6, ×2 at temporal_compression 2,
 *  ×4 at 1. Output = the clip × factor (topazUpscalePlan — same 1–4 range); no clip size → a 1280 × 720 clip assumed. */
export function flashvsrPlusJobUsd(req: GenerationRequest): { usd: number; words: string; out?: { w: number; h: number } } {
    const o = optsOf(req);
    const plan = topazUpscalePlan(o, FLASH_NAME);
    const out = plan.makes ?? { w: Math.round(1280 * plan.factor), h: Math.round(720 * plan.factor) };
    const frames = Math.max(1, Math.round(topazDurationSec(req) * fpsOf(req, o)));
    const tc = pickOf(FLASH_TEMPORAL, o.temporalCompression, 4);
    const mult = tc === 1 ? 4 : tc === 2 ? 2 : 1;
    const usd = +((out.w * out.h * frames) / 1_000_000 * FLASH_USD_PER_MP * mult).toFixed(4);
    return { usd, ...(plan.makes ? { out } : {}), words: `${frames} frames × ${out.w}×${out.h} output @ $${FLASH_USD_PER_MP}/MP${mult > 1 ? ` ×${mult} (temporal_compression ${tc})` : ''}${plan.makes ? '' : ' (clip size unknown — 1280×720 assumed)'}` };
}

export const falFlashvsrPlusManifest: ProviderManifest = {
    id: 'fal-flashvsr-plus',
    name: 'FlashVSR+',
    organization: 'fal.ai',
    falEndpoints: ['openimaginglab/flashvsr-plus'],
    description: 'FlashVSR+ — fast one-step clip upscaler, 1–4×, up to about 4K, keeps the sound (OpenImagingLab, via fal.ai).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(200, 60%, 45%)',
    capabilities: ['video-to-video'],
    priority: 5, // upscaler among the video providers — explicit picks only, behind SeedVR2
    resolutions: [],
    wireVerified: false, // Axon's first paid run proves it — a named pick runs today
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'flashvsr-plus',
        name: 'FlashVSR+',
        sourceUrl: 'https://fal.ai/models/openimaginglab/flashvsr-plus/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'openimaginglab/flashvsr-plus (via fal.ai)',
        costPerUnit: FLASH_USD_PER_MP,
        unit: 'per-generation', // priced per request by output megapixels (flashvsrPlusJobUsd)
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale', 'detail-reconstruction', 'keeps-audio'],
        supportedSizes: [],
        upscaleMaxShortEdge: FLASH_MAX_SHORT, // page: "Output reaches about 4K"; upscale_factor: "Output is capped at about 4K"
        upscaleRule: { kind: 'range', field: 'upscale_factor', min: 1, max: 4 },
        outputOptions: {
            manifestId: 'fal-flashvsr-plus',
            modelId: 'flashvsr-plus',
            formats: [...FLASH_FORMATS],
            quality: [...FLASH_QUALITY],
            writeMode: [...FLASH_WRITE],
            sourceUrl: 'https://fal.ai/models/openimaginglab/flashvsr-plus/llms.txt',
            checkedAt: '2026-12-08',
        },
        sizeNote: (o) => tooBigRefusal(FLASH_NAME, wantOf(o), FLASH_MAX_SHORT, 'about 4K (3840 × 2160)') ?? topazUpscalePlan(o, FLASH_NAME).note ?? null,
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, FLASH_NAME);
        const tooBig = tooBigRefusal(FLASH_NAME, wantOf(o), FLASH_MAX_SHORT, 'about 4K (3840 × 2160)');
        if (tooBig) throw new Error(tooBig);
        const plan = topazUpscalePlan(o, FLASH_NAME);
        if (plan.unknownSource) throw new Error(plan.note);
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            upscale_factor: plan.factor,
            model: pickOf(FLASH_MODELS, o.model, 'turbo'),
            temporal_compression: pickOf(FLASH_TEMPORAL, o.temporalCompression, 4),
            color_fix: o.colorFix === true,
            preserve_audio: o.preserveAudio !== false,
            video_output_type: pickOf(FLASH_FORMATS, o.outputFormat, 'X264 (.mp4)'),
            video_quality: pickOf(FLASH_QUALITY, o.outputQuality, 'high'),
            video_write_mode: pickOf(FLASH_WRITE, o.outputWriteMode, 'balanced'),
            enable_safety_checker: o.enableSafetyChecker !== false,
            ...(typeof o.seed === 'number' ? { seed: Math.floor(o.seed) } : {}),
            _endpoint: FLASH_ENDPOINT,
        };
        return { url: `https://queue.fal.run/${FLASH_ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-flashvsr-plus', 'flashvsr-plus', FLASH_NAME, raw, req, flashvsrPlusJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(FLASH_ENDPOINT, 'fal-flashvsr-plus', FLASH_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words, out } = flashvsrPlusJobUsd(req);
        return { min: usd, max: usd, unit: words, ...(out ? { sizeText: `${out.w}×${out.h}` } : {}) };
    },
    errorMapper: topazVideoErrorMapper(FLASH_NAME),
};
