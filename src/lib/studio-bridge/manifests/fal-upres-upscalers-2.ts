/* ═══════════════════════════════════════════════════════════════
   fal-upres-upscalers-2.ts — MORE UPSCALERS (owner GO 2026-12-08, "you must be able to select which model upscales"):
   six more clip upscalers on fal for the Upscale card (grid job 'upscale-video'). Same pattern as
   fal-upres-upscalers.ts (its shared helpers are imported, not copied) + the fal Topaz door's queue/auth/errors.

   Maker docs, saved verbatim 2026-12-08 (boards/cc-jobs/prompts/upres-maker-docs/*.llms.txt):
     • Gemini Omni Flash 1.2 Upscale   https://fal.ai/models/google/gemini-omni-flash/v1.2/upscale/llms.txt
         video_url ("at most 15 seconds long") · resolution "720p"|"1080p"|"4k" (default 1080p; "Must be higher than the
         source video's resolution"). Price: "per second of upscaled output … 360p to 720p or 720p to 1080p costs about
         $0.041 per second; 360p to 1080p costs $0.0819 per second; and 720p or 1080p to 4K costs $0.1638 per second."
     • Crystal Upscaler [Video]        https://fal.ai/models/clarityai/crystal-video-upscaler/llms.txt
         video_url · scale_factor 1–200 (default 2; "must be chosen such that the upscaled video does not exceed 5K")
         · enable_safety_checker. Price: "$0.10 per megapixel per second … multiplied … using 30-FPS increments".
     • Topaz Upscale Video Generative  https://fal.ai/models/topaz/upscale/video/generative/llms.txt
         (the SAME endpoint the Refine card's fal-topaz-video-refine.ts sends — this is its Upscale-card door)
         model "Starlight Precise 2.6"|"Starlight HQ"|"Starlight Mini"|"Starlight Sharp"|"Starlight Fast 2" ·
         upscale_factor 1–4 · target_fps 16–60 · softness 1–5 (Precise 2.6 only) · H264_output. Price: "At 30 fps,
         10 seconds costs $1.20 up to 1080p or $2.60 at 4K … Starlight Fast 2 costs $0.60 up to 1080p or $1.30 at 4K".
     • ByteDance Upscaler              https://fal.ai/models/fal-ai/bytedance-upscaler/upscale/video/llms.txt
         target_resolution "1080p"|"2k"|"4k"|"6k"|"8k" · target_fps 24–120 (default 30) · enhancement_preset
         "general"|"ugc"|"short_series"|"aigc"|"old_film" · enhancement_tier "fast"|"standard"|"pro" · fidelity
         "high"|"medium". Price: "1080p $0.0072/s, 2K $0.0144/s, 4K $0.0288/s, 6K $0.0574/s, 8K $0.1148/s at a 30fps
         rate. 30-60fps … doubles … over 60fps further doubles … pro mode … 10 times".
     • Kandinsky Video SR 2.0          https://fal.ai/models/kandinsky/video-sr/v2/llms.txt
         video_url ("resampled to 24 fps and may have up to 361 frames … trimmed to 1 + 8k frames. Audio is preserved")
         · upscale_factor 2|2.25|4 · seed · enable_safety_checker. Price: "$0.00030 per megapixel of upscaled video
         (output width × height × frames)".
     • Video Upscaler (fal, RealESRGAN) https://fal.ai/models/fal-ai/video-upscaler/llms.txt
         video_url · scale 1–8 (default 2) · enable_safety_checker. Price: "$0.0008 per megapixels".

   Sizes / refusals / price: same rules as fal-upres-upscalers.ts — the card's picked size (providerOptions width/height)
   and the clip's real size (sourceWidth/sourceHeight + durationSec, fps); a size above the engine's max or a clip past
   its limits is refused in plain words BEFORE anything is sent; factor-only engines say what they really make
   (`sizeNote`). ONE price fn per engine feeds costEstimator AND responseTransformer. wireVerified false until a live run (ByteDance + Kandinsky proven 2026-12-08, proofs.ts).
   ═══════════════════════════════════════════════════════════════ */
import type { ProviderManifest, GenerationRequest, CostEstimate, CardSetting } from '../types';
import {
    TOPAZ_FAL_AUTH, TOPAZ_H26X_FORMATS, topazVideoErrorMapper, topazVideoQueue, topazSourceVideo, topazUpscalePlan,
    topazDurationSec, topazWantsH264, topazPriceSize, topazOutputFps, topazJobUsd,
} from './fal-topaz-video-door';
import { cardSettingsWire } from '../card-settings';
import { upscaledPx, factorFor, type UpscaleRound } from '../pixel-table';
import { type Opts, optsOf, short, wantOf, sourceOf, fpsOf, knownSecs, tooBigRefusal, resultOf } from './fal-upres-upscalers';

type Px = { w: number; h: number };
const pickOf = <T extends string | number>(list: readonly T[], v: unknown, def: T): T => (list.includes(v as T) ? (v as T) : def);
/** A clip size unknown for a price → 1280 × 720 assumed (same as FlashVSR+), said in the price words. */
const ASSUMED_SRC: Px = { w: 1280, h: 720 };
const mp = (s: Px) => (s.w * s.h) / 1_000_000;
/** A short edge → pixels in the clip's own shape (even numbers), the clip's shape unknown → 16:9. */
const atShort = (src: Px | undefined, edge: number): Px => {
    const s = src ?? { w: 16, h: 9 };
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    return s.w >= s.h ? { w: even(edge * s.w / s.h), h: edge } : { w: edge, h: even(edge * s.h / s.w) };
};
const fal = (endpoint: string) => ({ url: `https://queue.fal.run/${endpoint}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' } });

/** A factor-only engine (min–max ×): the card's pixels → the factor that FITS (clip shape kept), what it makes, the words.
 *  Copied from fluxUpscalePlan (fal-upres-upscalers.ts) with the range + top as parameters. */
export function factorPlan(o: Opts, name: string, minF: number, maxF: number, maxShort: number, maxWords: string, def = 2, round?: UpscaleRound): { factor: number; makes?: Px; note?: string; refuse?: string } {
    const want = wantOf(o), src = sourceOf(o);
    const tooBig = tooBigRefusal(name, want, maxShort, maxWords);
    if (tooBig) return { factor: def, refuse: tooBig };
    if (!want) return { factor: def, ...(src ? { makes: upscaledPx(src, def, round) } : {}) };
    if (!src) return { factor: def, refuse: `${name} scales the clip by a factor and this clip's size couldn't be read, so it can't be told to make ${want.w} × ${want.h}.` };
    const fit = Math.min(want.w / src.w, want.h / src.h);
    // `round` (measured 2026-12-08): the engine's own rounding — the promise and the factor sent follow it.
    const factor = factorFor(src, want, minF, maxF, round);
    const makes = upscaledPx(src, factor, round);
    if (makes.w === want.w && makes.h === want.h) return { factor, makes };
    const why = fit > maxF ? `${name} goes up to ×${maxF}` : fit < minF ? `${name} scales by at least ×${minF}` : `${name} keeps the clip's own shape (${src.w} × ${src.h})`;
    return { factor, makes, note: `${name} makes ${makes.w} × ${makes.h}, not ${want.w} × ${want.h} — ${why}.` };
}

/** A size-enum engine: the smallest maker size at least as big as asked (never smaller). Copied from ltxUpscalePlan. */
function enumPlan<S extends { wire: string; short: number }>(o: Opts, name: string, sizes: readonly S[], def: S, words: (s: S) => string): { size: S; makes?: Px; note?: string; refuse?: string } {
    const want = wantOf(o), src = sourceOf(o);
    const top = sizes[sizes.length - 1];
    // SOURCE-SIZE TRUTH: the Upscale row names the maker's own size (upscale-outputs `target`) — sent as picked.
    const named = sizes.find((s) => s.wire === o.upscaleTarget);
    if (named) return { size: named, makes: want ?? atShort(src, named.short) };
    if (!want) return { size: def, makes: atShort(src, def.short) };
    const size = sizes.find((s) => s.short >= short(want));
    if (!size) return { size: top, refuse: tooBigRefusal(name, want, top.short, `${words(top)} (${atShort(src, top.short).w} × ${top.short})`)! };
    const makes = atShort(src ?? want, size.short);
    const note = makes.w === want.w && makes.h === want.h ? undefined
        : `${name} makes ${sizes.map(words).join(', ')} only — this run makes ${makes.w} × ${makes.h} (the clip's shape kept), not ${want.w} × ${want.h}.`;
    return { size, makes, ...(note ? { note } : {}) };
}

const sizeText = (s?: Px) => (s ? { sizeText: `${s.w}×${s.h}` } : {});

/* ─────────────────────────────── Gemini Omni Flash 1.2 Upscale ─────────────────────────────── */
const GEM_ENDPOINT = 'google/gemini-omni-flash/v1.2/upscale';
const GEM_NAME = 'Gemini Omni Flash 1.2 Upscale';
const GEM_MAX_SEC = 15; // "Must be at most 15 seconds long."
const GEM_SIZES = [{ wire: '720p', short: 720 }, { wire: '1080p', short: 1080 }, { wire: '4k', short: 2160 }] as const;
type GemSize = (typeof GEM_SIZES)[number];
const gemWords = (s: GemSize) => (s.wire === '4k' ? '4K' : s.wire);

export function geminiUpscalePlan(o: Opts): { size: GemSize; makes?: Px; note?: string; refuse?: string } {
    const p = enumPlan(o, GEM_NAME, GEM_SIZES, GEM_SIZES[1], gemWords);
    const src = sourceOf(o);
    // "The target resolution must be higher than the source." Live 2026-12-08: 720p was refused (422) for 1472 × 624 —
    // the target's 16:9 frame must be bigger than the clip on BOTH sides (the same rule upscale-outputs lists by).
    const frame = src && src.w >= src.h ? { w: Math.round(p.size.short * 16 / 9), h: p.size.short } : { w: p.size.short, h: Math.round(p.size.short * 16 / 9) };
    if (!p.refuse && src && !(frame.w > src.w && frame.h > src.h)) {
        return { ...p, refuse: `${GEM_NAME} only makes a clip bigger than it is — this one is already ${src.w} × ${src.h}, and ${gemWords(p.size)} isn't bigger. Pick a bigger size or another engine.` };
    }
    return p;
}

/** The ONE Gemini price: $/s of OUTPUT by source → target (page, verbatim rates), whole seconds up. */
export function geminiJobUsd(req: GenerationRequest): { usd: number; words: string } {
    const o = optsOf(req);
    const { size } = geminiUpscalePlan(o);
    const src = sourceOf(o);
    // 720p target: $0.041 · 1080p: from 720p $0.041, from 360p $0.0819 (clip unknown → the higher) · 4K: $0.1638
    const rate = size.wire === '720p' ? 0.041 : size.wire === '1080p' ? (src && short(src) > 480 ? 0.041 : 0.0819) : 0.1638;
    const secs = Math.ceil(topazDurationSec(req)); // ponytail: whole seconds up — never a quote under the bill
    return { usd: +(secs * rate).toFixed(4), words: `${secs}s of output → ${gemWords(size)} $${rate}/s${src ? '' : ' (clip size unknown — the higher rate)'}` };
}

export const falGeminiOmniUpscaleManifest: ProviderManifest = {
    id: 'fal-gemini-omni-upscale',
    name: 'Gemini Omni Flash 1.2 Upscale',
    organization: 'fal.ai',
    falEndpoints: [GEM_ENDPOINT],
    description: "Gemini Omni Flash 1.2 Upscale — Google's video model makes a clip of up to 15 s bigger: 720p, 1080p or 4K (via fal.ai).",
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(217, 70%, 55%)',
    capabilities: ['video-to-video'],
    priority: 5,
    resolutions: [],
    wireVerified: false,
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'gemini-omni-flash-1.2-upscale',
        name: 'Gemini Omni Flash 1.2 Upscale',
        sourceUrl: 'https://fal.ai/models/google/gemini-omni-flash/v1.2/upscale/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'google/gemini-omni-flash/v1.2/upscale (via fal.ai)',
        costPerUnit: 0.041, // per second of output, 720p → 1080p (costEstimator = the real sizes)
        unit: 'per-second',
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale', '720p', '1080p', '4k'],
        supportedSizes: [],
        upscaleMaxShortEdge: 2160, // resolution enum tops at "4k"
        // "Must be higher than the source video's resolution" — live 2026-12-08: 720p refused (422) for a 1472 × 624 clip,
        // so a target is offered only when its 16:9 frame is bigger on BOTH sides. Pixels for a wide clip: after the first run.
        upscaleRule: { kind: 'enum', field: 'resolution', values: GEM_SIZES, biggerOnBothSides: true },
        sizeNote: (o) => { const p = geminiUpscalePlan(o); return p.refuse ?? p.note ?? null; },
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, GEM_NAME);
        const secs = knownSecs(req, o);
        if (secs && secs > GEM_MAX_SEC) throw new Error(`${GEM_NAME} takes clips up to ${GEM_MAX_SEC} s — this one is ${Math.round(secs)} s. Trim it or pick another engine.`);
        const plan = geminiUpscalePlan(o);
        if (plan.refuse) throw new Error(plan.refuse);
        return { ...fal(GEM_ENDPOINT), body: { video_url: videoUrl, resolution: plan.size.wire, _endpoint: GEM_ENDPOINT } };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-gemini-omni-upscale', 'gemini-omni-flash-1.2-upscale', GEM_NAME, raw, req, geminiJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(GEM_ENDPOINT, 'fal-gemini-omni-upscale', GEM_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words } = geminiJobUsd(req);
        return { min: usd, max: usd, unit: words, ...sizeText(geminiUpscalePlan(optsOf(req)).makes) };
    },
    errorMapper: topazVideoErrorMapper(GEM_NAME),
};

/* ─────────────────────────────── Crystal Upscaler [Video] ─────────────────────────────── */
const CRYSTAL_ENDPOINT = 'clarityai/crystal-video-upscaler';
const CRYSTAL_NAME = 'Crystal Upscaler [Video]';
const CRYSTAL_MAX_SHORT = 2880; // "does not exceed 5K resolution" — 5K = 5120 × 2880
const CRYSTAL_MAX_LONG = 5120;
/** Measured 2026-12-08 (the page says nothing on rounding): 1472 × 624 × 1.7308 came back 2546 × 1080 — each side floored
 *  to an even number (pixel-table UPSCALE ROUNDING). */
const CRYSTAL_ROUND: UpscaleRound = { floor: 2 };

export function crystalUpscalePlan(o: Opts) {
    const p = factorPlan(o, CRYSTAL_NAME, 1, 200, CRYSTAL_MAX_SHORT, '5K (5120 × 2880)', 2, CRYSTAL_ROUND);
    if (!p.refuse && p.makes && Math.max(p.makes.w, p.makes.h) > CRYSTAL_MAX_LONG) {
        return { ...p, refuse: `${CRYSTAL_NAME} makes up to 5K (5120 × 2880) — ${p.makes.w} × ${p.makes.h} is bigger than that. Pick a smaller size.` };
    }
    return p;
}

/** The ONE Crystal price: $0.10 × output megapixels × seconds × the FPS multiplier (1 up to 30 fps, 2 up to 60, 3 up to 90).
 *  Page example: 2440 × 1440, 30 fps, 4 s → $1.40544. */
export function crystalJobUsd(req: GenerationRequest): { usd: number; words: string; out?: Px } {
    const o = optsOf(req);
    const plan = crystalUpscalePlan(o);
    const out = plan.makes ?? { w: ASSUMED_SRC.w * plan.factor, h: ASSUMED_SRC.h * plan.factor };
    const secs = topazDurationSec(req);
    const mult = Math.max(1, Math.ceil(fpsOf(req, o) / 30));
    const usd = +(mp(out) * secs * mult * 0.10).toFixed(4);
    return { usd, ...(plan.makes ? { out } : {}), words: `${out.w}×${out.h} output × ${secs}s @ $0.10/MP/s${mult > 1 ? ` ×${mult} (fps)` : ''}${plan.makes ? '' : ' (clip size unknown — 1280×720 assumed)'}` };
}

export const falCrystalVideoUpscaleManifest: ProviderManifest = {
    id: 'fal-crystal-video-upscaler',
    name: 'Crystal Upscaler [Video]',
    organization: 'fal.ai',
    falEndpoints: [CRYSTAL_ENDPOINT],
    description: 'Crystal Upscaler [Video] — high-precision clip upscale that respects the original, any factor up to 5K (Clarity AI, via fal.ai).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(190, 60%, 50%)',
    capabilities: ['video-to-video'],
    priority: 5,
    resolutions: [],
    // Live paid runs 2026-12-08 through THIS wire (queue clarityai/crystal-video-upscaler, body video_url + scale_factor +
    // enable_safety_checker): Leo 1A Take 1 (1472 × 624) → 1914 × 810 (×1.3) and → 2546 × 1080 (×1.7308). Later commits
    // changed only the factor's rounding, never the endpoint or the fields (proofs.ts MODEL_PROOFS).
    wireVerified: true,
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'crystal-video-upscaler',
        name: 'Crystal Upscaler [Video]',
        sourceUrl: 'https://fal.ai/models/clarityai/crystal-video-upscaler/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'clarityai/crystal-video-upscaler (via fal.ai)',
        costPerUnit: 0.10, // per output megapixel per second (crystalJobUsd = the real size)
        unit: 'per-generation',
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale', 'precision-upscale'],
        supportedSizes: [],
        upscaleMaxShortEdge: CRYSTAL_MAX_SHORT,
        upscaleRule: { kind: 'range', field: 'scale_factor', min: 1, max: 200, round: CRYSTAL_ROUND }, // "must … not exceed 5K" = the 5120 × 2880 box
        sizeNote: (o) => { const p = crystalUpscalePlan(o); return p.refuse ?? p.note ?? null; },
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, CRYSTAL_NAME);
        const plan = crystalUpscalePlan(o);
        if (plan.refuse) throw new Error(plan.refuse);
        return { ...fal(CRYSTAL_ENDPOINT), body: { video_url: videoUrl, scale_factor: plan.factor, enable_safety_checker: true, _endpoint: CRYSTAL_ENDPOINT } };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-crystal-video-upscaler', 'crystal-video-upscaler', CRYSTAL_NAME, raw, req, crystalJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(CRYSTAL_ENDPOINT, 'fal-crystal-video-upscaler', CRYSTAL_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words, out } = crystalJobUsd(req);
        return { min: usd, max: usd, unit: words, ...sizeText(out) };
    },
    errorMapper: topazVideoErrorMapper(CRYSTAL_NAME),
};

/* ─────────────────────────────── Topaz Upscale Video Generative (Starlight) ─────────────────────────────── */
const STAR_ENDPOINT = 'topaz/upscale/video/generative';
const STAR_NAME = 'Topaz Starlight';
/** Measured 2026-12-08 (the page says nothing on rounding): 1472 × 624 × 1.7308 came back 2544 × 1078 — long side floored
 *  to a multiple of 4, the short side follows the clip's shape floored to even (pixel-table UPSCALE ROUNDING). */
const STAR_ROUND: UpscaleRound = { floor: 4, shortFollows: true };
/** The page's `model` options, verbatim (same list as fal-topaz-video-refine.ts). */
const STARLIGHT_MODELS = ['Starlight Precise 2.6', 'Starlight HQ', 'Starlight Mini', 'Starlight Sharp', 'Starlight Fast 2'] as const;
type StarModel = (typeof STARLIGHT_MODELS)[number];
/** $/s at 30 fps = the page's 10-second amounts ÷ 10: quality $1.20 ≤1080p / $2.60 4K; Fast 2 $0.60 / $1.30. */
const STAR_USD_PER_SEC = { quality: { upTo1080p: 0.12, at4k: 0.26 }, fast: { upTo1080p: 0.06, at4k: 0.13 } } as const;
const STAR_SETTINGS: CardSetting[] = [
    // softness: "from 1 (sharpest) to 5 (softest). Starlight Precise 2.6 only; leave unset for Topaz's default."
    { kind: 'slider', key: 'softness', label: 'Softness (Precise 2.6)', sendAs: 'softness', min: 1, max: 5, step: 0.5 },
];

/** The ONE Starlight price: the per-second rate × seconds × fps/30, rounded once per job (topazJobUsd, the Topaz rule). */
export function starlightJobUsd(req: GenerationRequest): { usd: number; words: string; out?: Px } {
    const o = optsOf(req);
    const model = pickOf(STARLIGHT_MODELS, o.model, 'Starlight Precise 2.6' as StarModel);
    const plan = topazUpscalePlan(o, STAR_NAME, STAR_ROUND);
    const known = topazPriceSize(plan.makes ?? plan.want);
    const is4k = (known ?? '4k') === '4k'; // size unknown → the top price, never an under-quote
    const rate = STAR_USD_PER_SEC[model === 'Starlight Fast 2' ? 'fast' : 'quality'][is4k ? 'at4k' : 'upTo1080p'];
    const secs = topazDurationSec(req), fps = topazOutputFps(req);
    return { usd: topazJobUsd(rate, secs, fps), ...(plan.makes ? { out: plan.makes } : {}), words: `${secs}s ${model} @${is4k ? '4K' : '≤1080p'} $${rate}/s${fps > 30 ? ` @${fps}fps` : ''}${known ? '' : ' (size unknown — 4K price)'}, rounded once per job` };
}

export const falTopazStarlightUpscaleManifest: ProviderManifest = {
    id: 'fal-topaz-video-generative-upscale',
    name: 'Topaz Upscale Video Generative',
    organization: 'fal.ai',
    falEndpoints: [STAR_ENDPOINT],
    description: 'Topaz Starlight on the Upscale card — generative upscale up to 4x that rebuilds detail (Topaz Labs, via fal.ai). The Refine card sends the same endpoint (fal-topaz-video-refine).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',
    capabilities: ['video-to-video'],
    priority: 5,
    resolutions: [],
    wireVerified: true, // live paid run 2026-12-08 through THIS wire (topaz/upscale/video/generative): 1472 × 624 → 2544 × 1078 (proofs.ts); later commits changed only the factor's rounding
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'topaz-starlight-upscale',
        name: 'Topaz Upscale Video Generative (Starlight)',
        sourceUrl: 'https://fal.ai/models/topaz/upscale/video/generative/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'topaz/upscale/video/generative (via fal.ai)',
        costPerUnit: STAR_USD_PER_SEC.quality.upTo1080p, // per second up to 1080p at 30 fps (costEstimator = the real size)
        unit: 'per-second',
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale', 'generative-upscale', 'detail-reconstruction'],
        supportedSizes: [],
        upscaleMaxShortEdge: 2160, // the page prices "up to 1080p or … at 4K" — 4K is its top
        upscaleRule: { kind: 'range', field: 'upscale_factor', min: 1, max: 4, round: STAR_ROUND }, // "Factor to upscale the video by (e.g. 2.0 doubles width and height)"
        outputOptions: {
            manifestId: 'fal-topaz-video-generative-upscale',
            modelId: 'topaz-starlight-upscale',
            formats: TOPAZ_H26X_FORMATS,
            tiers: [...STARLIGHT_MODELS],
            sourceUrl: 'https://fal.ai/models/topaz/upscale/video/generative/llms.txt',
            checkedAt: '2026-12-08',
        },
        cardSettings: STAR_SETTINGS,
        sizeNote: (o) => tooBigRefusal(STAR_NAME, wantOf(o), 2160, '4K (3840 × 2160)') ?? topazUpscalePlan(o, STAR_NAME, STAR_ROUND).note ?? null,
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, STAR_NAME);
        const tooBig = tooBigRefusal(STAR_NAME, wantOf(o), 2160, '4K (3840 × 2160)');
        if (tooBig) throw new Error(tooBig);
        const plan = topazUpscalePlan(o, STAR_NAME, STAR_ROUND);
        if (plan.unknownSource) throw new Error(plan.note);
        const model = pickOf(STARLIGHT_MODELS, o.model, 'Starlight Precise 2.6' as StarModel);
        const settings = cardSettingsWire(STAR_NAME, STAR_SETTINGS, o);
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            model,
            upscale_factor: plan.factor,
            enable_safety_checker: true,
            ...(model === 'Starlight Precise 2.6' ? settings : {}),
            ...(typeof o.targetFps === 'number' ? { target_fps: Math.min(60, Math.max(16, o.targetFps)) } : {}),
            ...(topazWantsH264(o) ? { H264_output: true } : {}),
            _endpoint: STAR_ENDPOINT,
        };
        return { ...fal(STAR_ENDPOINT), body };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-topaz-video-generative-upscale', 'topaz-starlight-upscale', STAR_NAME, raw, req, starlightJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(STAR_ENDPOINT, 'fal-topaz-video-generative-upscale', STAR_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words, out } = starlightJobUsd(req);
        return { min: usd, max: usd, unit: words, ...sizeText(out) };
    },
    errorMapper: topazVideoErrorMapper(STAR_NAME),
};

/* ─────────────────────────────── ByteDance Upscaler ─────────────────────────────── */
const BD_ENDPOINT = 'fal-ai/bytedance-upscaler/upscale/video';
const BD_NAME = 'ByteDance Upscaler';
/** target_resolution enum (verbatim) → short side + $/s at 30 fps (page). The page gives no pixels for 6K:
 *  ponytail: 6K read as 6144 × 3456 (16:9); the card's sizes never pick it today (1080/1440/2160/4320). */
const BD_SIZES = [
    { wire: '1080p', short: 1080, usd: 0.0072 }, { wire: '2k', short: 1440, usd: 0.0144 }, { wire: '4k', short: 2160, usd: 0.0288 },
    { wire: '6k', short: 3456, usd: 0.0574 }, { wire: '8k', short: 4320, usd: 0.1148 },
] as const;
type BdSize = (typeof BD_SIZES)[number];
const bdWords = (s: BdSize) => (s.wire === '1080p' ? '1080p' : s.wire.toUpperCase());
const BD_TIERS = ['fast', 'standard', 'pro'] as const;
const BD_PRESETS = ['general', 'ugc', 'short_series', 'aigc', 'old_film'] as const;
const BD_FIDELITY = ['high', 'medium'] as const;
/** The clip's own frame rate, inside the maker's 24–120 range — sent as target_fps so the motion isn't re-timed. */
const bdFps = (req: GenerationRequest, o: Opts) => Math.min(120, Math.max(24, Math.round(fpsOf(req, o))));

export function bytedanceUpscalePlan(o: Opts) {
    return enumPlan(o, BD_NAME, BD_SIZES, BD_SIZES[0], bdWords);
}

/** The ONE ByteDance price: $/s at the size × 2 above 30 fps (to 60) × 4 above 60 × 10 on pro, whole seconds up. */
export function bytedanceJobUsd(req: GenerationRequest): { usd: number; words: string } {
    const o = optsOf(req);
    const { size } = bytedanceUpscalePlan(o);
    const fps = bdFps(req, o);
    const fpsMult = fps <= 30 ? 1 : fps <= 60 ? 2 : 4;
    const tier = pickOf(BD_TIERS, o.enhancementTier, 'standard');
    const tierMult = tier === 'pro' ? 10 : 1;
    const secs = Math.ceil(topazDurationSec(req)); // ponytail: whole seconds up — never a quote under the bill
    return { usd: +(secs * size.usd * fpsMult * tierMult).toFixed(4), words: `${secs}s @${bdWords(size)} $${size.usd}/s${fpsMult > 1 ? ` ×${fpsMult} (${fps} fps)` : ''}${tierMult > 1 ? ' ×10 (pro)' : ''}` };
}

export const falBytedanceUpscalerManifest: ProviderManifest = {
    id: 'fal-bytedance-upscaler',
    name: 'ByteDance Upscaler',
    organization: 'fal.ai',
    falEndpoints: [BD_ENDPOINT],
    description: "ByteDance's video upscaler — 1080p, 2K, 4K, 6K or 8K, fast / standard / pro tiers (via fal.ai).",
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(205, 70%, 48%)',
    capabilities: ['video-to-video'],
    priority: 5,
    resolutions: [],
    wireVerified: true, // live paid run 2026-12-08: 1472×624 → 2542×1080 (proofs.ts)
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'bytedance-upscaler',
        name: 'ByteDance Upscaler',
        sourceUrl: 'https://fal.ai/models/fal-ai/bytedance-upscaler/upscale/video/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'fal-ai/bytedance-upscaler/upscale/video (via fal.ai)',
        costPerUnit: BD_SIZES[0].usd, // per second at 1080p, 30 fps, standard (costEstimator = the real size)
        unit: 'per-second',
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale', '1080p', '2k', '4k', '6k', '8k'],
        supportedSizes: [],
        upscaleMaxShortEdge: 4320, // target_resolution enum tops at "8k"
        upscaleRule: { kind: 'enum', field: 'target_resolution', values: BD_SIZES }, // the page gives no pixels per size → after the first run
        sizeNote: (o) => { const p = bytedanceUpscalePlan(o); return p.refuse ?? p.note ?? null; },
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, BD_NAME);
        const plan = bytedanceUpscalePlan(o);
        if (plan.refuse) throw new Error(plan.refuse);
        return {
            ...fal(BD_ENDPOINT), body: {
                video_url: videoUrl,
                target_resolution: plan.size.wire,
                target_fps: bdFps(req, o),
                enhancement_preset: pickOf(BD_PRESETS, o.enhancementPreset, 'general'),
                enhancement_tier: pickOf(BD_TIERS, o.enhancementTier, 'standard'),
                fidelity: pickOf(BD_FIDELITY, o.fidelity, 'high'),
                _endpoint: BD_ENDPOINT,
            },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-bytedance-upscaler', 'bytedance-upscaler', BD_NAME, raw, req, bytedanceJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(BD_ENDPOINT, 'fal-bytedance-upscaler', BD_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words } = bytedanceJobUsd(req);
        return { min: usd, max: usd, unit: words, ...sizeText(bytedanceUpscalePlan(optsOf(req)).makes) };
    },
    errorMapper: topazVideoErrorMapper(BD_NAME),
};

/* ─────────────────────────────── Kandinsky Video SR 2.0 ─────────────────────────────── */
const KAN_ENDPOINT = 'kandinsky/video-sr/v2';
const KAN_NAME = 'Kandinsky Video SR 2.0';
const KAN_FACTORS = [2, 2.25, 4] as const; // UpscaleFactorEnum
const KAN_MAX_FRAMES = 361; // "may have up to 361 frames (15 s at 24 fps) after resampling"
/** The page names no output cap. ponytail: 2160 (4K) is what the card offers it until a real run shows more. */
const KAN_MAX_SHORT = 2160;
/** Frames after the maker's resample to 24 fps + trim to 1 + 8k. */
const kanFrames = (secs: number) => { const n = Math.round(secs * 24); return n < 1 ? 1 : 1 + 8 * Math.floor((n - 1) / 8); };

export function kandinskyUpscalePlan(o: Opts): { factor: (typeof KAN_FACTORS)[number]; makes?: Px; note?: string; refuse?: string } {
    const want = wantOf(o), src = sourceOf(o);
    const tooBig = tooBigRefusal(KAN_NAME, want, KAN_MAX_SHORT, '4K (3840 × 2160)');
    if (tooBig) return { factor: 2, refuse: tooBig };
    if (!want) return { factor: 2, ...(src ? { makes: { w: Math.round(src.w * 2), h: Math.round(src.h * 2) } } : {}) };
    if (!src) return { factor: 2, refuse: `${KAN_NAME} scales the clip by 2, 2.25 or 4 and this clip's size couldn't be read, so it can't be told to make ${want.w} × ${want.h}.` };
    const fit = Math.min(want.w / src.w, want.h / src.h);
    const factor = KAN_FACTORS.find((f) => f >= fit - 1e-6) ?? 4;
    const makes = { w: Math.round(src.w * factor), h: Math.round(src.h * factor) };
    if (makes.w === want.w && makes.h === want.h) return { factor, makes };
    return { factor, makes, note: `${KAN_NAME} makes ${makes.w} × ${makes.h}, not ${want.w} × ${want.h} — it scales by 2, 2.25 or 4 only (×${factor} here), the clip's shape kept.` };
}

/** The ONE Kandinsky price: $0.00030 × output W × H × frames (24 fps, 1 + 8k) / 1e6. Page: 1920×1080 × 121 → about $0.075. */
export function kandinskyJobUsd(req: GenerationRequest): { usd: number; words: string; out?: Px } {
    const o = optsOf(req);
    const plan = kandinskyUpscalePlan(o);
    const out = plan.makes ?? { w: ASSUMED_SRC.w * plan.factor, h: ASSUMED_SRC.h * plan.factor };
    const frames = Math.min(KAN_MAX_FRAMES, kanFrames(topazDurationSec(req)));
    return { usd: +(mp(out) * frames * 0.0003).toFixed(4), ...(plan.makes ? { out } : {}), words: `${frames} frames × ${out.w}×${out.h} output @ $0.0003/MP${plan.makes ? '' : ' (clip size unknown — 1280×720 assumed)'}` };
}

export const falKandinskyVideoSrManifest: ProviderManifest = {
    id: 'fal-kandinsky-video-sr',
    name: 'Kandinsky Video SR 2.0',
    organization: 'fal.ai',
    falEndpoints: [KAN_ENDPOINT],
    description: 'Kandinsky Video SR 2.0 — video super-resolution on Kandinsky 6.0, ×2 / ×2.25 / ×4, keeps the sound, up to 15 s (via fal.ai).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(12, 70%, 52%)',
    capabilities: ['video-to-video'],
    priority: 5,
    resolutions: [],
    wireVerified: true, // live paid run 2026-12-08: 1472×624 → 2944×1248, 114 s (proofs.ts)
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'kandinsky-video-sr-2',
        name: 'Kandinsky Video SR 2.0',
        sourceUrl: 'https://fal.ai/models/kandinsky/video-sr/v2/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'kandinsky/video-sr/v2 (via fal.ai)',
        costPerUnit: 0.0003,
        unit: 'per-generation', // priced per request by output megapixels × frames (kandinskyJobUsd)
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale', 'detail-reconstruction', 'keeps-audio'],
        supportedSizes: [],
        upscaleMaxShortEdge: KAN_MAX_SHORT,
        upscaleRule: { kind: 'factors', field: 'upscale_factor', factors: KAN_FACTORS }, // "Total upscale factor applied to the input resolution. One of 2, 2.25 or 4."
        sizeNote: (o) => { const p = kandinskyUpscalePlan(o); return p.refuse ?? p.note ?? null; },
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, KAN_NAME);
        const secs = knownSecs(req, o);
        if (secs && Math.round(secs * 24) > KAN_MAX_FRAMES) throw new Error(`${KAN_NAME} takes clips up to 15 s (361 frames at 24 fps) — this one is ${Math.round(secs)} s. Trim it or pick another engine.`);
        const plan = kandinskyUpscalePlan(o);
        if (plan.refuse) throw new Error(plan.refuse);
        return {
            ...fal(KAN_ENDPOINT), body: {
                video_url: videoUrl, upscale_factor: plan.factor, enable_safety_checker: true,
                ...(typeof o.seed === 'number' ? { seed: Math.floor(o.seed) } : {}), _endpoint: KAN_ENDPOINT,
            },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-kandinsky-video-sr', 'kandinsky-video-sr-2', KAN_NAME, raw, req, kandinskyJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(KAN_ENDPOINT, 'fal-kandinsky-video-sr', KAN_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words, out } = kandinskyJobUsd(req);
        return { min: usd, max: usd, unit: words, ...sizeText(out) };
    },
    errorMapper: topazVideoErrorMapper(KAN_NAME),
};

/* ─────────────────────────────── Video Upscaler (fal, RealESRGAN) ─────────────────────────────── */
const VU_ENDPOINT = 'fal-ai/video-upscaler';
const VU_NAME = 'Video Upscaler';
/** The page names no output cap (scale 1–8). ponytail: 2160 (4K) until a real run shows an 8K clip plays. */
const VU_MAX_SHORT = 2160;

export function videoUpscalerPlan(o: Opts) {
    return factorPlan(o, VU_NAME, 1, 8, VU_MAX_SHORT, '4K (3840 × 2160)');
}

/** The ONE Video Upscaler price: "$0.0008 per megapixels" — read as output W × H × frames (same rule as FlashVSR+ /
 *  Kandinsky on fal; the page doesn't say which pixels). */
export function videoUpscalerJobUsd(req: GenerationRequest): { usd: number; words: string; out?: Px } {
    const o = optsOf(req);
    const plan = videoUpscalerPlan(o);
    const out = plan.makes ?? { w: ASSUMED_SRC.w * plan.factor, h: ASSUMED_SRC.h * plan.factor };
    const frames = Math.max(1, Math.round(topazDurationSec(req) * fpsOf(req, o)));
    return { usd: +(mp(out) * frames * 0.0008).toFixed(4), ...(plan.makes ? { out } : {}), words: `${frames} frames × ${out.w}×${out.h} output @ $0.0008/MP${plan.makes ? '' : ' (clip size unknown — 1280×720 assumed)'}` };
}

export const falVideoUpscalerManifest: ProviderManifest = {
    id: 'fal-video-upscaler',
    name: 'Video Upscaler',
    organization: 'fal.ai',
    falEndpoints: [VU_ENDPOINT],
    description: "fal's Video Upscaler — RealESRGAN on each frame, ×1 to ×8 (via fal.ai).",
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(160, 45%, 45%)',
    capabilities: ['video-to-video'],
    priority: 5,
    resolutions: [],
    wireVerified: false,
    // RETIRED BY THE MAKER (live paid proof run 2026-12-08, Leo 1A Take 1): fal answered the result poll with HTTP 410
    // {"detail":"This endpoint is deprecated and no longer available."}. The date has passed → cellTruth 'closed': gone from
    // every engine list (toolEngines / rankModels drop closed), a named pick is refused before anything is sent (routing),
    // the Models page shows it closed with these words. Kept registered so history (saved cards, the grid) still reads it.
    retiringAt: '2026-12-08',
    retiringNote: 'fal: "This endpoint is deprecated and no longer available." (HTTP 410, 2026-12-08)',
    aggregator: true,
    auth: TOPAZ_FAL_AUTH,
    models: [{
        id: 'video-upscaler',
        name: 'Video Upscaler',
        sourceUrl: 'https://fal.ai/models/fal-ai/video-upscaler/llms.txt',
        checkedAt: '2026-12-08',
        technicalName: 'fal-ai/video-upscaler (via fal.ai)',
        costPerUnit: 0.0008,
        unit: 'per-generation', // priced per request by megapixels (videoUpscalerJobUsd)
        capabilities: ['upscale-video'],
        supportedFeatures: ['video-upscale'],
        supportedSizes: [],
        upscaleMaxShortEdge: VU_MAX_SHORT,
        upscaleRule: { kind: 'range', field: 'scale', min: 1, max: 8 },
        sizeNote: (o) => { const p = videoUpscalerPlan(o); return p.refuse ?? p.note ?? null; },
    }],
    requestTransformer: (req: GenerationRequest) => {
        const o = optsOf(req);
        const videoUrl = topazSourceVideo(req, VU_NAME);
        const plan = videoUpscalerPlan(o);
        if (plan.refuse) throw new Error(plan.refuse);
        return { ...fal(VU_ENDPOINT), body: { video_url: videoUrl, scale: plan.factor, enable_safety_checker: true, _endpoint: VU_ENDPOINT } };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest) => resultOf('fal-video-upscaler', 'video-upscaler', VU_NAME, raw, req, videoUpscalerJobUsd(req).usd),
    responseType: 'json',
    asyncLifecycle: topazVideoQueue(VU_ENDPOINT, 'fal-video-upscaler', VU_NAME),
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words, out } = videoUpscalerJobUsd(req);
        return { min: usd, max: usd, unit: words, ...sizeText(out) };
    },
    errorMapper: topazVideoErrorMapper(VU_NAME),
};
