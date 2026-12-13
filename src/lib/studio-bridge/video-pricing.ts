/* ═══════════════════════════════════════════════════════════════
   Centralized Video Pricing — rate × duration.

   All rates are $/second (direct API pricing, not aggregator markup).
   VERIFY each against the provider's official pricing page before shipping.

   Used by: manifest costEstimator + responseTransformer cost fields.
   Import: import { videoCostUsd, VIDEO_PRICING } from '../video-pricing';
   ═══════════════════════════════════════════════════════════════ */

import type { Resolution } from './types';

export interface VideoRate {
    /** Base rate in $/second at default resolution (480p or 720p). Omit when
     *  this model is priced ONLY via `tokenRule` (real per-pixel formula) — a
     *  flat $/s number next to a tokenRule would silently under/over-charge
     *  since real cost depends on the actual output pixels, not a flat tier. */
    perSecond?: number;
    /** 480p rate (if different from base) */
    perSecond480p?: number;
    /** 720p rate (if different from base) */
    perSecond720p?: number;
    /** 1080p rate */
    perSecond1080p?: number;
    /** 1440p ("2K") rate */
    perSecond1440p?: number;
    /** Optional 4K premium rate (falls back to perSecond if absent) */
    perSecond4k?: number;
    /** Dated promo/standard rate windows (owner rule, 2026-11-07: "price rules need
     *  DATED rates so the quote follows the maker's CURRENT price"). Each window's
     *  `from`/`until` are inclusive YYYY-MM-DD; `until` omitted means "still active".
     *  The FIRST window whose [from, until] contains the billing date wins; any
     *  perSecond* field a window doesn't set falls back to the base fields above.
     *  Example: fal's MiniMax H3 Max promo ends 2026-11-15, standard rate from 11-16. */
    datedRates?: Array<{
        from?: string;
        until?: string;
        perSecond?: number;
        perSecond480p?: number;
        perSecond720p?: number;
        perSecond1080p?: number;
        perSecond1440p?: number;
        perSecond4k?: number;
    }>;
    /** Real per-token formula (fal's "tokens = w*h*seconds*fps/1024" rule family).
     *  When present this is the AUTHORITATIVE price source for this model — it
     *  takes priority over perSecond*: the whole point is that a flat $/s number
     *  can't represent "4K actually costs the SAME $/token but 4K has way more
     *  tokens" (Seedance 2.0: 4K is billed at a LOWER $/1k-token rate but still
     *  costs far more per second because of the extra pixels). */
    tokenRule?: TokenPricingRule;
    /** Official pricing page URL (for human verification) */
    pricingUrl: string;
    /** YYYY-MM when last verified against the official page */
    verifiedDate: string;
    /** If true, rate is verified against official pricing page */
    verified: boolean;
}

/**
 * Real per-token video pricing (hole #55, 2026-11-07): fal's `tokens =
 * width * height * seconds * fps / 1024` formula, billed at a $/1000-token
 * rate that differs PER RESOLUTION TIER. A flat $/s rate cannot represent
 * this — 4K has 4x the pixels of 1080p but a LOWER $/1k-token rate on some
 * models, so the real price curve isn't monotonic the way perSecond* tiers
 * assume.
 */
export interface TokenPricingRule {
    /** Frames/sec used in the token formula (fal publishes 24 for Seedance). */
    fps: number;
    /** $ per 1000 tokens, keyed by resolution tier. A model missing a tier here
     *  (e.g. Seedance 2.5 has no 4k) throws in `videoCostUsd` rather than
     *  silently reusing another tier's rate. */
    ratePerKTokens: Partial<Record<Resolution, number>>;
}

/**
 * Real output pixel dimensions per resolution tier — used ONLY as the
 * fallback when a caller passes a resolution tier but not the exact
 * width/height actually sent on the wire (most manifests send a fixed
 * tier, e.g. "4k" = 3840x2160, so the tier IS the real pixels). Pass
 * explicit `pixels` to `videoCostUsd` whenever the real request used a
 * non-standard width/height (e.g. a custom aspect ratio).
 */
export const RESOLUTION_PIXELS: Record<Resolution, { width: number; height: number }> = {
    '480p': { width: 854, height: 480 },
    '720p': { width: 1280, height: 720 },
    '1080p': { width: 1920, height: 1080 },
    '1440p': { width: 2560, height: 1440 },
    '4k': { width: 3840, height: 2160 },
};

/** Higgsfield's own model pages (their per-model LIST prices live there). */
const HIGGSFIELD_MODEL_PAGES = 'https://open.higgsfield.ai/models/higgsfield';

/**
 * Single source of truth for video generation pricing.
 * Keyed by model ID (matches manifest model entries).
 *
 * ⚠ VERIFIED rates are marked `verified: true`.
 *   UNVERIFIED rates MUST display as "~$X est." in the UI.
 */
export const VIDEO_PRICING: Record<string, VideoRate> = {
    // ── Google Gemini Omni Flash (VERIFIED ✅ 2026-10-22) ──
    // Replaced the three Veo preview ids (veo-3.1[-fast|-lite]-generate-preview),
    // which Google shut down 2026-10-22 — replacement gemini-omni-1.1-flash.
    // Pricing page (retrieved 2026-10-22): "Billing is based on total output token
    // consumption, calculated at a rate of 5,792 tokens per second of 720p video.
    // Under Standard pricing, this equates to an effective price of approximately
    // $0.10 per second." Paid tier only — no free Google video exists.
    // (No separate per-resolution rate is published; higher res = more tokens,
    // so 1080p/4K cost more in reality but the page quotes the 720p effective rate.)
    // Gemini Omni 1.2 Flash (pricing page retrieved 2026-11-06): $12.00 / 1M video output
    // tokens, 5,792 tokens per second of 720p → "approximately $0.07 per second".
    // ($0.023/s 360p, $0.104/s 1080p upsampled — per the same page.)
    'gemini-omni-1.2-flash': {
        perSecond: 0.07,
        perSecond1080p: 0.104,
        pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        verifiedDate: '2026-11',
        verified: true,
    },
    'gemini-omni-1.1-flash': {
        perSecond: 0.10,
        pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        verifiedDate: '2026-10',
        verified: true,
    },

    // ── LTX 2.3 Quality Audio-to-Video (VERIFIED ✅ 2026-11-07, BRIDGE grid-price-gaps) ──
    // fal.ai: $0.0024075/megapixel (w×h×frames), rounded up. Real billing is computed
    // directly in manifests/fal-ltx-a2v.ts's own costEstimator/responseTransformer —
    // this entry is a reference placeholder only (not read by the a2v manifest itself).
    'ltx-2.3-quality-a2v': {
        perSecond: 0.018,       // ~equivalent per-second @ 720p default (49fr/24fps≈2s; $0.108/6s≈$0.018/s)
        pricingUrl: 'https://fal.ai/models/fal-ai/ltx-2.3-quality/audio-to-video',
        verifiedDate: '2026-11-07',
        verified: true,
    },

    // ── Runway (VERIFIED ✅ 2026-07-14) ──
    // ponytail: duplicated in manifests/runway.ts MODEL_COST_PER_SEC — keep in sync;
    // fold that into videoCostUsd() if a third copy ever appears.
    'gen4_turbo': {
        perSecond: 0.05,       // 5 credits/sec × $0.01/credit
        pricingUrl: 'https://docs.dev.runwayml.com/guides/pricing/',
        verifiedDate: '2026-07',
        verified: true,
    },
    'gen4.5': {
        perSecond: 0.12,       // 12 credits/sec × $0.01/credit
        pricingUrl: 'https://docs.dev.runwayml.com/guides/pricing/',
        verifiedDate: '2026-07',
        verified: true,
    },
    // Aleph 2.0 — video EDIT model (Reimagine: keep performance, change
    // actor/set). 28 credits/sec, 56-credit ($0.56) minimum per generation
    // (floor applied in manifests/runway.ts, not here).
    'aleph2': {
        perSecond: 0.28,
        pricingUrl: 'https://docs.dev.runwayml.com/guides/pricing/',
        verifiedDate: '2026-10',
        verified: true,
    },

    // ── Kling (VERIFIED ✅) ──
    'kling-v2-6': {
        perSecond: 0.03,
        pricingUrl: 'https://klingai.com/pricing',
        verifiedDate: '2026-04',
        verified: true,
    },

    // ── Kling v2.6 Pro (via fal.ai) (VERIFIED ✅ 2026-09) ──
    // fal.ai pricing: $0.07/sec audio OFF, $0.14/sec audio ON.
    // Using the audio-ON rate (0.14) as the default estimate — the higher, safer number.
    'kling-v2.6-fal': {
        perSecond: 0.14,
        pricingUrl: 'https://fal.ai/models/fal-ai/kling-video/v2.6/pro/image-to-video',
        verifiedDate: '2026-09',
        verified: true,
    },

    // ── Kling O3 Edit (video-to-video, via fal.ai) (VERIFIED ✅ 2026-10-19) ──
    // Reimagine: source video in, source performance/motion kept, scene/actor
    // changed via prompt + optional reference images. keep_audio defaults true
    // (original audio preserved unless the caller opts out).
    'kling-o3-edit-standard': {
        perSecond: 0.126,
        pricingUrl: 'https://fal.ai/models/fal-ai/kling-video/o3/standard/video-to-video/edit',
        verifiedDate: '2026-10',
        verified: true,
    },
    'kling-o3-edit-pro': {
        perSecond: 0.168,
        pricingUrl: 'https://fal.ai/models/fal-ai/kling-video/o3/pro/video-to-video/edit',
        verifiedDate: '2026-10',
        verified: true,
    },
    'kling-o3-edit-4k': {
        perSecond: 0.42,
        pricingUrl: 'https://fal.ai/models/fal-ai/kling-video/o3/4k/video-to-video/edit',
        verifiedDate: '2026-10',
        verified: true,
    },
    // FINISH (owner GO 2026-12-08): "$0.42 regardless of whether audio is on or off" (fal llms.txt, 2026-12-08)
    'kling-o3-reference-4k': {
        perSecond: 0.42,
        pricingUrl: 'https://fal.ai/models/fal-ai/kling-video/o3/4k/video-to-video/reference/llms.txt',
        verifiedDate: '2026-12-08',
        verified: true,
    },

    // ── LTX 2.5 (VERIFIED ✅ 2026-10-12) ──
    // fal.ai: https://fal.ai/ltx-2.5 — fast $0.09/s@720p $0.13/s@1080p $0.19/s@1440p $0.30/s@4K
    'ltx-2-5-fast': {
        perSecond: 0.09,
        perSecond1080p: 0.13,
        perSecond4k: 0.30,
        pricingUrl: 'https://fal.ai/ltx-2.5',
        verifiedDate: '2026-10',
        verified: true,
    },
    // direct API (docs.ltx.io/pricing) + fal.ai pro: $0.12/s@720p $0.17/s@1080p (pro caps at 1080p)
    'ltx-2-5-pro': {
        perSecond: 0.12,
        perSecond1080p: 0.17,
        pricingUrl: 'https://docs.ltx.io/pricing',
        verifiedDate: '2026-10',
        verified: true,
    },

    // ── ByteDance Seedance (via fal.ai) (TOKEN RULE — hole #55, 2026-11-07) ──
    // fal.ai/models/bytedance/seedance-2.0/image-to-video/llms.txt "## Pricing":
    // "Your request will cost $0.014 per 1000 tokens for 480p, 720p and 1080p.
    //  Your request will cost $0.008 per 1000 tokens for 4k. The number of
    //  tokens is given by (height * width * duration * 24) / 1024."
    // Confirmed against the real bill: 4K 3840x2160 x8s = 1,555,200 tokens ×
    // $0.008/1k = $12.44 (dashboard charged $12.51 incl. fal's own rounding/fees
    // — matches, NOT the $2 the old flat perSecond:0.25 quoted). The OLD flat
    // rate is GONE — a flat $/s cannot represent this curve (4K is cheaper per
    // token but has 16x the pixels of 480p).
    'seedance-2.0': {
        tokenRule: {
            fps: 24,
            ratePerKTokens: { '480p': 0.014, '720p': 0.014, '1080p': 0.014, '4k': 0.008 },
        },
        pricingUrl: 'https://fal.ai/models/bytedance/seedance-2.0/image-to-video/llms.txt',
        verifiedDate: '2026-11-07',
        verified: true,
    },

    // ── ByteDance Seedance 2.5 (via fal.ai) (TOKEN RULE — hole #55, 2026-11-07) ──
    // fal.ai/models/bytedance/seedance-2.5/image-to-video/llms.txt "## Pricing":
    // "$0.0214 per 1000 tokens for 480p and 720p video and roughly $0.0234 per
    //  1000 tokens for 1080p." UPRES LADDER (re-read 2026-12-08): "… roughly $0.0234 per 1,000 tokens for 1080p and
    //  $0.0094 per 1,000 tokens for 4K." (4k = $1.840/s at 3840×2160 — the doc's own per-second figure.)
    'seedance-2.5': {
        tokenRule: {
            fps: 24,
            ratePerKTokens: { '480p': 0.0214, '720p': 0.0214, '1080p': 0.0234, '4k': 0.0094 },
        },
        pricingUrl: 'https://fal.ai/models/bytedance/seedance-2.5/image-to-video/llms.txt',
        verifiedDate: '2026-12-08',
        verified: true,
    },

    // ── Seedance 2.5 reference-to-video WITH a video reference (previs-5-true-price, read 2026-11-30) ──
    // https://fal.ai/models/bytedance/seedance-2.5/reference-to-video/llms.txt "## Pricing" (verbatim):
    // "(height of output video * width of output video * (input video duration + output video duration) * 24) / 1024."
    // "If any video reference is provided, the whole request is billed at $0.0128 per 1,000 tokens for 480p and 720p,
    //  $0.0140 for 1080p and $0.0058 for 4K, and you are charged for both input and output video duration."
    // The caller passes input + output seconds (fal-seedance-2.5 seedance25Usd). 4K added 2026-12-08 (same paragraph).
    'seedance-2.5-video-ref': {
        tokenRule: {
            fps: 24,
            ratePerKTokens: { '480p': 0.0128, '720p': 0.0128, '1080p': 0.0140, '4k': 0.0058 },
        },
        pricingUrl: 'https://fal.ai/models/bytedance/seedance-2.5/reference-to-video/llms.txt',
        verifiedDate: '2026-11-30',
        verified: true,
    },

    // ── Alibaba Wan 3.0 (via fal.ai) (VERIFIED ✅ 2026-09) ──
    // fal.ai: 480p $0.05/s, 720p $0.10/s, 1080p $0.20/s. 720p base.
    'wan-3.0': {
        perSecond: 0.10,
        perSecond1080p: 0.20,
        pricingUrl: 'https://fal.ai/models/alibaba/wan-3.0/image-to-video',
        verifiedDate: '2026-09',
        verified: true,
    },

    // ── Black Forest Labs Flux 3 (via fal.ai) (VERIFIED ✅ 2026-09) ──
    // fal.ai: $0.17/s @720p, $0.29/s @1080p.
    // ── UPRES LADDER (2026-12-08): the makers' own draft / finish doors ──
    // https://fal.ai/models/bytedance/seedance-2.5/draft/complete/llms.txt "## Pricing" (verbatim): "$0.0234 per 1,000
    // tokens for 1080p video and $0.0094 per 1,000 tokens for 4K video. The number of tokens is roughly given by (height
    // of output video * width of output video * (input video duration + output video duration) * 24) / 1024. If the
    // draft used a video input, the whole request is billed at $0.0140 per 1,000 tokens for 1080p and $0.0058 for 4K"
    // "Completion is billed in addition to the 480p draft, at the full 1080p or 4K rate."
    'seedance-2.5-draft-complete': {
        tokenRule: { fps: 24, ratePerKTokens: { '1080p': 0.0234, '4k': 0.0094 } },
        pricingUrl: 'https://fal.ai/models/bytedance/seedance-2.5/draft/complete/llms.txt',
        verifiedDate: '2026-12-08',
        verified: true,
    },
    'seedance-2.5-draft-complete-video-ref': {
        tokenRule: { fps: 24, ratePerKTokens: { '1080p': 0.0140, '4k': 0.0058 } },
        pricingUrl: 'https://fal.ai/models/bytedance/seedance-2.5/draft/complete/llms.txt',
        verifiedDate: '2026-12-08',
        verified: true,
    },
    // https://fal.ai/models/blackforestlabs/flux-3/image-to-video/draft/llms.txt: "$0.06 per second of generated draft
    // video (720p)" (same line on keyframes-to-video/draft).
    'flux-3-draft': {
        perSecond: 0.06,
        pricingUrl: 'https://fal.ai/models/blackforestlabs/flux-3/image-to-video/draft/llms.txt',
        verifiedDate: '2026-12-08',
        verified: true,
    },
    // https://fal.ai/models/blackforestlabs/flux-3/draft-enhance/llms.txt: "$0.29 per second of the enhanced video
    // (full-quality 1080p render). Synchronized audio is included at no extra cost."
    'flux-3-draft-enhance': {
        perSecond: 0.29,
        pricingUrl: 'https://fal.ai/models/blackforestlabs/flux-3/draft-enhance/llms.txt',
        verifiedDate: '2026-12-08',
        verified: true,
    },

    'flux-3': {
        perSecond: 0.17,
        perSecond1080p: 0.29,
        pricingUrl: 'https://fal.ai/models/blackforestlabs/flux-3/image-to-video',
        verifiedDate: '2026-09',
        verified: true,
    },

    // ── OpenRouter doors for the SAME models (VERIFIED ✅ 2026-11-06) ──
    // GET https://openrouter.ai/api/v1/videos/models (2026-11-06). Keyed by the OpenRouter
    // model id the openrouter-video manifest sends. OpenRouter's own price, not fal's.
    // Flux 3: 17¢/s at 720p AND 1080p, 28¢/s 2K (our '1440p'), 41¢/s 4K.
    'black-forest-labs/flux-3-video': {
        perSecond: 0.17,
        perSecond1080p: 0.17,
        perSecond1440p: 0.28,
        perSecond4k: 0.41,
        pricingUrl: 'https://openrouter.ai/black-forest-labs/flux-3-video',
        verifiedDate: '2026-11',
        verified: true,
    },
    // MiniMax Hailuo 3: 2K only on OpenRouter, $0.13/s (reference images $0.04 — not sent by us).
    'minimax/hailuo-3': {
        perSecond: 0.13,
        perSecond1440p: 0.13,
        pricingUrl: 'https://openrouter.ai/minimax/hailuo-3',
        verifiedDate: '2026-11',
        verified: true,
    },
    // MiniMax Hailuo 3 Max: 768p (our '720p') $0.08/s, 480p $0.05/s. No audio.
    'minimax/hailuo-3-max': {
        perSecond: 0.08,
        perSecond480p: 0.05,
        pricingUrl: 'https://openrouter.ai/minimax/hailuo-3-max',
        verifiedDate: '2026-11',
        verified: true,
    },
    // xAI Grok Imagine Video 1.5: 8¢/s 480p, 14¢/s 720p, 25¢/s 1080p, + 1¢ per input image
    // (the image fee is added in manifests/openrouter-video.ts). NOT the -lite model.
    'x-ai/grok-imagine-video-1.5': {
        perSecond: 0.14,
        perSecond480p: 0.08,
        perSecond720p: 0.14,
        perSecond1080p: 0.25,
        pricingUrl: 'https://openrouter.ai/x-ai/grok-imagine-video-1.5',
        verifiedDate: '2026-11',
        verified: true,
    },

    // ── OpenRouter-only video doors (VERIFIED ✅ 2026-11-07, BRIDGE grid-price-gaps) ──
    // Source: OpenRouter's public video-models pricing feed (2026-11-07), field `pricing_skus`.
    // These models aren't in OPENROUTER_VIDEO_SPECS yet (no size/duration validation), but
    // openRouterVideoCostUsd() no longer requires a spec to price — only this table.
    'kwaivgi/kling-v3.0-pro': {
        // duration_seconds_with_audio=0.168 (OpenRouter only sells 720p for this door).
        perSecond: 0.168,
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },
    'google/veo-3.1': {
        // duration_seconds_with_audio=0.40 (base/1080p), duration_seconds_with_audio_4k=0.60.
        perSecond: 0.40,
        perSecond1080p: 0.40,
        perSecond4k: 0.60,
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },
    'google/veo-3.1-fast': {
        // with_audio=0.12 (base/1080p), with_audio_720p=0.10, with_audio_4k=0.30.
        perSecond: 0.12,
        perSecond720p: 0.10,
        perSecond1080p: 0.12,
        perSecond4k: 0.30,
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },
    'google/veo-3.1-lite': {
        // with_audio=0.08 (base/1080p), with_audio_720p=0.05.
        perSecond: 0.08,
        perSecond720p: 0.05,
        perSecond1080p: 0.08,
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },
    'alibaba/wan-3.0': {
        // duration_seconds_480p=0.05, _720p=0.10, _1080p=0.20.
        perSecond: 0.10,
        perSecond480p: 0.05,
        perSecond720p: 0.10,
        perSecond1080p: 0.20,
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },
    'google/gemini-omni-1.2-flash': {
        // duration_seconds_with_audio=0.104256 (base/1080p), _720p=0.069504, _4k=0.208512.
        perSecond: 0.069504,
        perSecond720p: 0.069504,
        perSecond1080p: 0.104256,
        perSecond4k: 0.208512,
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },
    // Seedance 2.0/2.0-fast/2.5 on OpenRouter are token-billed (video_tokens $/token, NOT
    // $/second) — reused the same tokenRule shape as fal's own seedance-2.0/2.5 entries
    // below, fps=24 (OpenRouter doesn't publish an fps for its SKU; matches fal's assumption).
    'bytedance/seedance-2.0': {
        tokenRule: { fps: 24, ratePerKTokens: { '480p': 0.007, '720p': 0.007, '1080p': 0.0077, '4k': 0.004 } },
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },
    'bytedance/seedance-2.0-fast': {
        tokenRule: { fps: 24, ratePerKTokens: { '480p': 0.0042, '720p': 0.0042 } },
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },
    'bytedance/seedance-2.5': {
        tokenRule: { fps: 24, ratePerKTokens: { '480p': 0.0107, '720p': 0.0107 } },
        pricingUrl: 'https://openrouter.ai/models',
        verifiedDate: '2026-11-07',
        verified: true,
    },

    // ── Black Forest Labs FLUX 3 Max (via fal.ai) (VERIFIED ✅ 2026-10-21) ──
    // fal.ai flux-3-max llms.txt: PROMO $0.0425/s @720p, $0.0725/s @1080p
    // (through 2026-11-07); standard $0.17/s @720p, $0.29/s @1080p after.
    // We bill the STANDARD rate so estimates never under-state the real cost.
    'flux-3-max': {
        perSecond: 0.17,
        perSecond1080p: 0.29,
        pricingUrl: 'https://fal.ai/models/blackforestlabs/flux-3-max/text-to-video',
        verifiedDate: '2026-10',
        verified: true,
    },

    // ── Kuaishou Kling 3.0 Pro (via fal.ai) (VERIFIED ✅ 2026-10-21) ──
    // fal.ai kling-video/v3/pro: $0.112/s audio OFF, $0.168/s audio ON
    // ($0.196/s when audio + voice control). We bill the audio-ON rate as
    // the default (safer estimate; audio is on by default on the wire).
    // ── Kling 4.0 / Kling 4.0 Flash via fal (2026-11-06) ──
    // Kling 4.0: fal llms.txt "Video costs $0.157 per second at 720p and $0.235 per second at 1080p."
    'kling-v4': {
        perSecond: 0.157,
        perSecond720p: 0.157,
        perSecond1080p: 0.235,
        pricingUrl: 'https://fal.ai/models/kling/v4/text-to-video',
        verifiedDate: '2026-11',
        verified: true,
    },
    // Kling 4.0 Flash: 720p only, $0.094/s (fal pricing API, Axon catalog check 2026-11-06).
    'kling-v4-flash': {
        perSecond: 0.094,
        pricingUrl: 'https://fal.ai/models/kling/v4/flash/text-to-video',
        verifiedDate: '2026-11',
        verified: true,
    },

    'kling-v3.0-pro': {
        perSecond: 0.168,
        pricingUrl: 'https://fal.ai/models/fal-ai/kling-video/v3/pro/text-to-video',
        verifiedDate: '2026-10',
        verified: true,
    },

    // ── Higgsfield Genjutsu — motion transfer (RE-VERIFIED ✅ 2026-11-11, VIDEO-GRID) ──
    // Higgsfield's own model page (pricingUrl below), read 2026-11-11: "Standard self-serve rates in USD per video
    // second: 480p: $0.1540; 720p: $0.3446; 1080p: $0.8346." "Billed duration is the source video duration rounded
    // up to a whole second." "Total price = selected rate × billed duration in seconds." (Was $0.318 / $0.681 /
    // $1.632 from 2026-10-24 — the page has since changed.) The response transformer reads any `usd` Higgsfield
    // echoes for the ACTUAL cost. Model id matches the manifest model entry (Genjutsu motion transfer).
    'higgsfield/genjutsu/motion-transfer/v1.0': {
        perSecond: 0.154,
        perSecond720p: 0.3446,
        perSecond1080p: 0.8346,
        pricingUrl: `${HIGGSFIELD_MODEL_PAGES}/genjutsu/motion-transfer/v1.0/playground`,
        verifiedDate: '2026-11-12', // re-read: same three rates
        verified: true,
    },

    // ── MiniMax H3 Max Recast (fal.ai) — VERIFIED ✅ (t_b356ff49, 2026-11-07) ──
    // fal.ai's own model page (and llms.txt) publish the rate directly: "Your
    // request will cost $0.30 per second of output video at 768p or $0.45 per
    // second at 1080p. Reference images are included at no additional charge."
    // Default resolution is 1080P when the caller doesn't pick one. The 768p
    // tier maps to this app's '720p' resolution tag (perf-transfer-pick.ts's
    // `resolutions: ['720p','1080p']` for this engine; perf-transfer-router.ts
    // sends the wire value '768P'/'1080P'). Dated rule (owner rule 2026-11-07:
    // price rules need a DATED window so a maker rate change doesn't silently
    // go stale) — this is fal's CURRENT published rate as of the date below,
    // open-ended until a future check finds it changed.
    'minimax/h3-max/recast': {
        // fal's own default resolution is 1080P (its input schema), so an
        // unknown/unset resolution must price at the 1080p rate, not $0.
        perSecond: 0.45,
        perSecond1080p: 0.45,
        pricingUrl: 'https://fal.ai/models/minimax/h3-max/recast',
        verifiedDate: '2026-11-07',
        verified: true,
        datedRates: [
            {
                from: '2026-11-07',
                perSecond720p: 0.30,
                perSecond1080p: 0.45,
            },
        ],
    },

    // ── MiniMax Hailuo 3 (via fal.ai) (VERIFIED ✅ 2026-11-06, Axon) ──
    // fal.ai/models/minimax/h3/text-to-video/llms.txt: $0.05/s at its "480P" setting, $0.06/s "768P"
    // (real run: 1344×768), $0.13/s "2K", $0.16/s "4K". The old $0.02 was copied from the H3 Max
    // PROMO page — a different model — and under-charged ~3×.
    'minimax-h3': {
        perSecond: 0.06,
        perSecond720p: 0.06,
        perSecond1440p: 0.13,
        perSecond4k: 0.16,
        pricingUrl: 'https://fal.ai/models/minimax/h3/text-to-video',
        verifiedDate: '2026-11-06',
        verified: true,
    },

    // ── MiniMax H3 Max (via fal.ai) (REVIEW FIX ✅ 2026-11-07, see llms.txt '## Pricing') ──
    // https://fal.ai/models/minimax/h3-max/text-to-video/llms.txt '## Pricing' (fetched by
    // Axon 2026-11-07) publishes TWO successive promo windows, not one:
    //   through 2026-10-31:        480p $0.0325/s, 768p $0.052/s, 1080p $0.104/s
    //   2026-11-01 .. 2026-11-15:  480p $0.035/s,  768p $0.056/s, 1080p $0.112/s
    //   from 2026-11-16 (standard): 480p $0.05/s,  768p $0.08/s,  1080p $0.16/s
    // The prior commit (34ef0ab6) used the OLDER 2026-10 promo numbers (0.0125/0.02/0.04)
    // for the window through 2026-11-15, under-quoting today's bill by ~2.8x. "Smallest"
    // size is 720p/1344×768 — 480p (848×480) exists as a distinct, cheaper tier and must
    // not be dropped from the sizes list (owner AD-check bug, 2026-11-07).
    // Base perSecond* below = the STANDARD (post-2026-11-16) rate; `datedRates` carries
    // BOTH live promo windows (most-recent first) so the quote follows the maker's
    // CURRENT price, not a frozen "never under-state" guess.
    'minimax-h3-max': {
        perSecond: 0.08,
        perSecond480p: 0.05,
        perSecond1080p: 0.16,
        datedRates: [
            { from: '2026-11-01', until: '2026-11-15', perSecond480p: 0.035, perSecond: 0.056, perSecond1080p: 0.112 },
            { until: '2026-10-31', perSecond480p: 0.0325, perSecond: 0.052, perSecond1080p: 0.104 },
        ],
        pricingUrl: 'https://fal.ai/models/minimax/h3-max/text-to-video/llms.txt',
        verifiedDate: '2026-11-07',
        verified: true,
    },

    // ── MiniMax H3 Max Reference to Video (via fal.ai) (VERIFIED ✅ 2026-11-09) ──
    // Its OWN rate — NOT the text-to-video promo above. fal's page
    // (https://fal.ai/models/minimax/h3-max/reference-to-video/llms.txt, fetched 2026-11-09):
    // "Billing uses the requested output duration at $0.05 per second for 480p, $0.08 for 768p,
    // and $0.16 for 1080p." No promo window listed. Each request includes 4,096 reference tokens
    // (≈4 square pictures + frames); extra tokens $0.02/1k — not added here (a shot sends ≤2
    // Story Bible pictures + one start frame, which stays inside the included tokens).
    'minimax/h3-max/reference-to-video': {
        perSecond: 0.08,
        perSecond480p: 0.05,
        perSecond1080p: 0.16,
        pricingUrl: 'https://fal.ai/models/minimax/h3-max/reference-to-video/llms.txt',
        verifiedDate: '2026-11-09',
        verified: true,
    },

    // ── MiniMax H3 Max Relight (via fal.ai) (VERIFIED ✅ 2026-12-09) ──
    // Its OWN rate, fal's page (https://fal.ai/models/minimax/h3-max/relight/llms.txt, fetched 2026-12-09):
    // "Video costs $0.05 per second at 480p, $0.08 per second at 768p, $0.16 per second at 1080p, and $0.32 per second at
    // 2K. A 5-second video at 768p costs $0.40." — billed per second of output (= the source length).
    'minimax/h3-max/relight': {
        perSecond: 0.08,
        perSecond480p: 0.05,
        perSecond1080p: 0.16,
        perSecond1440p: 0.32,
        pricingUrl: 'https://fal.ai/models/minimax/h3-max/relight/llms.txt',
        verifiedDate: '2026-12-09',
        verified: true,
    },

    // ── Higgsfield Cinema Studio 4.0 — token-metered (VERIFIED ✅ 2026-11-09) ──
    // Higgsfield's own model page (pricingUrl below):
    // "Billable video tokens = ceil((input video seconds + generated video seconds) × output width ×
    // output height × 24 fps / 1024)" and "At 480p or 720p, each 1,000 video tokens cost $0.0214
    // without video input" (0.6× with video input; image/audio refs are not video input). With the
    // canonical 854×480 / 1280×720 pixels this is $0.2057/s and $0.4623/s. Rates are before any customer discount.
    // RE-READ 2026-11-12 (price-drift check, owner 2026-11-13): the page's pricing text is unchanged ($0.0214 without
    // video input, $0.01284 with). Its model list now shows "$0.1234 – $0.2774 / sec" — that is exactly the 0.6×
    // WITH-video-input rate at 480p/720p; our wire sends no video input (no caller sets providerOptions.videoUrls),
    // so $0.0214 stays. Guard: src/__tests__/engine-fixes-lock.test.ts.
    'higgsfield/cinema-studio/4.0': {
        tokenRule: { fps: 24, ratePerKTokens: { '480p': 0.0214, '720p': 0.0214 } },
        pricingUrl: `${HIGGSFIELD_MODEL_PAGES}/cinema-studio/4.0/playground`,
        verifiedDate: '2026-11-12',
        verified: true,
    },

    // ── MiniMax H3 Max Turbo (via fal.ai) (REVIEW FIX ✅ 2026-11-07, see llms.txt '## Pricing') ──
    // https://fal.ai/models/minimax/h3-max-turbo/text-to-video/llms.txt '## Pricing' (fetched
    // by Axon 2026-11-07):
    //   through 2026-10-31:        480p $0.01625/s, 768p $0.026/s, 1080p $0.052/s
    //   2026-11-01 .. 2026-11-15:  480p $0.0175/s,  768p $0.028/s, 1080p $0.056/s
    //   from 2026-11-16 (standard): 480p $0.025/s,  768p $0.04/s,  1080p $0.08/s
    // Same under-quote bug as h3-max above (prior commit used the OLDER 2026-10 promo
    // numbers 0.00625/0.01/0.02 for the window through 2026-11-15).
    'minimax-h3-max-turbo': {
        perSecond: 0.04,
        perSecond480p: 0.025,
        perSecond1080p: 0.08,
        datedRates: [
            { from: '2026-11-01', until: '2026-11-15', perSecond480p: 0.0175, perSecond: 0.028, perSecond1080p: 0.056 },
            { until: '2026-10-31', perSecond480p: 0.01625, perSecond: 0.026, perSecond1080p: 0.052 },
        ],
        pricingUrl: 'https://fal.ai/models/minimax/h3-max-turbo/text-to-video/llms.txt',
        verifiedDate: '2026-11-07',
        verified: true,
    },

    // ── Performance transfer cells (VIDEO-GRID, 2026-11-11 — read off each maker's own page that day) ──
    // Kling 3.0 Motion Control (Kling direct): kling.ai/document-api/pricing/base/video.md — "Kling 3.0 · Motion
    // Control · Per second (Total duration = Output duration) · 720P 0.9 Units ($0.126)/s · 1080P 1.2 Units ($0.168)/s".
    'kling-v3-motion': {
        perSecond: 0.126,
        perSecond1080p: 0.168,
        pricingUrl: 'https://kling.ai/document-api/pricing/base/video.md',
        verifiedDate: '2026-11-11',
        verified: true,
    },
    // LTX-2 19B video-to-video (fal): fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt — "$0.0018 per
    // megapixel of generated video (width × height × frames)". As a token rule: tokens = w·h·s·fps/1024, so
    // $/1000 tokens = 0.0018 × 1.024 = 0.0018432 at fal's default 25 fps (match_input_fps: a 30 fps source bills more).
    'ltx-2-19b': {
        tokenRule: { fps: 25, ratePerKTokens: { '720p': 0.0018432, '1080p': 0.0018432 } },
        pricingUrl: 'https://fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt',
        verifiedDate: '2026-11-11',
        verified: true,
    },
    // Wan 2.2 Animate Replace (Replicate): replicate.com/wan-video/wan-2.2-animate-replace billing tiers —
    // "target resolution 480 · $0.02 per second of output video"; "720 · $0.05 per second of output video".
    'wan-2.2-animate-replace': {
        perSecond: 0.02,
        perSecond720p: 0.05,
        pricingUrl: 'https://replicate.com/wan-video/wan-2.2-animate-replace',
        verifiedDate: '2026-11-11',
        verified: true,
    },

    // MiniMax H3 Max Recast's price lives at the 'minimax/h3-max/recast' key above
    // (t_b356ff49, with datedRates) — GRID-9cad: do NOT re-add a second 'minimax-h3-max-recast'
    // dash-key entry here; the new manifest (manifests/fal-minimax-h3-max-recast.ts) and
    // perf-transfer-router.ts both key their videoCostUsd() calls off the slash-key above.

    // ── xAI Grok Imagine 1.5 (via fal.ai) (VERIFIED ✅ 2026-09) ──
    // fal.ai: 720p $0.14/s (480p $0.08/s). 720p base.
    'grok-imagine-1.5': {
        perSecond: 0.14,
        pricingUrl: 'https://fal.ai/models/xai/grok-imagine-video/v1.5/image-to-video',
        verifiedDate: '2026-09',
        verified: true,
    },

    // ── Alibaba Happy Horse 1.1 (via fal.ai) (VERIFIED ✅ 2026-11-07 — door fault t_9c98794d) ──
    // Door fault fix: the OLD entry here priced v1.0 ($0.28/s @1080p) under the 1.1 key — the
    // manifest was actually calling the v1.0 endpoint while labeled 1.1. Real v1.1 endpoint
    // (alibaba/happy-horse/v1.1/text-to-video) prices from its own llms.txt: $0.14/s @720p,
    // $0.18/s @1080p (cheaper than 1.0's 1080p rate).
    'happy-horse-1.1': {
        perSecond: 0.14,
        perSecond1080p: 0.18,
        pricingUrl: 'https://fal.ai/models/alibaba/happy-horse/v1.1/text-to-video/llms.txt',
        verifiedDate: '2026-11-07',
        verified: true,
    },

    // ── Moonvalley Marey Realism V1.5 (via fal.ai) (VERIFIED ✅ 2026-11-29) ──
    // t2v + i2v llms.txt: "$1.50 for a 5s video or $3.00 for a 10s video" = $0.30/s, one size class.
    // (Motion / Pose Transfer = $2.00 per video — flat, in fal-marey.ts MAREY_TRANSFER_USD.)
    'marey-realism-v1.5': {
        perSecond: 0.30,
        perSecond1080p: 0.30,
        pricingUrl: 'https://fal.ai/models/moonvalley/marey/t2v/llms.txt',
        verifiedDate: '2026-11-29',
        verified: true,
    },

    // ── Alibaba Wan 2.1 (via Replicate) (VERIFIED ✅) ──
    // Replicate: ~$0.09/sec (480p), ~$0.25/sec (720p) — web search June 2026
    'wan-2.1': {
        perSecond: 0.09,         // 480p base
        perSecond720p: 0.25,     // 720p
        pricingUrl: 'https://replicate.com/wan-video/wan-2.1',
        verifiedDate: '2026-06',
        verified: true,
    },

    // ── Luma Ray 3 (VERIFIED ✅) ──
    // Luma API: per-request pricing, resolution-dependent — web search June 2026
    // T2V/I2V: $0.30/5s=0.06/s (720p), $1.20/5s=0.24/s (1080p)
    //          $0.90/10s=0.09/s (720p), $3.60/10s=0.36/s (1080p)
    // Using 5s 720p rate as default ($0.06/s)
    'ray-3.2': {
        perSecond: 0.06,         // 720p default
        perSecond1080p: 0.24,    // 1080p
        pricingUrl: 'https://lumalabs.ai/api',
        verifiedDate: '2026-06',
        verified: true,
    },
};

/**
 * Compute video generation cost in USD.
 *
 * Duration is ROUNDED UP to the nearest whole second before multiplying: the
 * makers that publish per-second rates bill whole seconds (Higgsfield Genjutsu:
 * "input duration is rounded up to the nearest whole second"), so a 5.04 s clip
 * pays for 6 s, never 5.04 s. Rounding up here (the ONE price door) keeps every
 * per-second estimate honest and never under-states the charge.
 *
 * When the model's rate has a `tokenRule` (hole #55, 2026-11-07), price is
 * computed from the REAL output pixels instead of a flat $/s number:
 *   tokens = width * height * billedSeconds * fps / 1024
 *   cost   = (tokens / 1000) * ratePerKTokens[resolutionTier]
 * `pixels` lets a caller pass the EXACT width/height actually sent on the wire
 * (a non-standard aspect ratio); when omitted, the resolution tier's canonical
 * pixel count (`RESOLUTION_PIXELS`) is used — correct for every current
 * token-priced model since they all send a fixed tier, never a free-form size.
 * A token-priced model with no caller-given resolution defaults to '720p'
 * (matches every manifest's own wire default) — never silently 4k or 480p.
 *
 * @param modelId    Key into VIDEO_PRICING (e.g. 'gemini-omni-1.1-flash')
 * @param durationSec  Clip duration in seconds (rounded up to a whole second)
 * @param resolution   Optional resolution for tiered pricing
 * @param pixels       Optional REAL output {width,height} for token-rule models;
 *                      falls back to the resolution tier's canonical pixel count.
 * @returns Cost in USD, rounded to 4 decimal places. 0 if model not found.
 */
export function videoCostUsd(
    modelId: string,
    durationSec: number,
    resolution?: Resolution | string,
    pixels?: { width: number; height: number },
    asOf?: Date,
): number {
    const rate = VIDEO_PRICING[modelId];
    if (!rate) return 0;

    const billedSeconds = Math.ceil(durationSec);

    if (rate.tokenRule) {
        const tier = (resolution as Resolution) || '720p';
        const dims = pixels || RESOLUTION_PIXELS[tier as Resolution] || RESOLUTION_PIXELS['720p'];
        const ratePerK = rate.tokenRule.ratePerKTokens[tier as Resolution];
        if (ratePerK == null) {
            // A tier this model doesn't publish a rate for (e.g. 4k on Seedance
            // 2.5) — loud failure beats a silently wrong guessed rate.
            throw new Error(
                `videoCostUsd: '${modelId}' has no token rate for resolution '${tier}' — ` +
                `declared tiers: ${Object.keys(rate.tokenRule.ratePerKTokens).join(', ')}`,
            );
        }
        const tokens = (dims.width * dims.height * billedSeconds * rate.tokenRule.fps) / 1024;
        return +((tokens / 1000) * ratePerK).toFixed(4);
    }

    let perSec = rate.perSecond ?? 0;
    if (resolution === '4k' && rate.perSecond4k) perSec = rate.perSecond4k;
    else if (resolution === '1080p' && rate.perSecond1080p) perSec = rate.perSecond1080p;
    else if (resolution === '720p' && rate.perSecond720p) perSec = rate.perSecond720p;
    else if (resolution === '1440p' && rate.perSecond1440p) perSec = rate.perSecond1440p;
    else if (resolution === '480p' && rate.perSecond480p) perSec = rate.perSecond480p;

    // Dated rate window override (owner rule: quote the maker's CURRENT price, e.g. a
    // time-boxed promo) — a window's own per-tier field takes priority. A tier the window
    // does NOT set must keep whatever the base fields already picked above — it must NOT
    // fall through to `win.perSecond` (REVIEW FIX, 2026-11-07: that fallback used to fire
    // for EVERY unset tier, including 4k/1440p, silently replacing e.g. a 4k rate with the
    // window's 720p-tier promo rate). `win.perSecond` only ever substitutes for the BASE
    // tier — i.e. when the resolution resolved to `rate.perSecond` itself: '720p' (when the
    // window has no perSecond720p of its own) or no/unknown resolution.
    if (rate.datedRates?.length) {
        const today = (asOf ?? new Date()).toISOString().slice(0, 10);
        const win = rate.datedRates.find(w => (!w.from || today >= w.from) && (!w.until || today <= w.until));
        if (win) {
            if (resolution === '4k') { if (win.perSecond4k != null) perSec = win.perSecond4k; }
            else if (resolution === '1080p') { if (win.perSecond1080p != null) perSec = win.perSecond1080p; }
            else if (resolution === '1440p') { if (win.perSecond1440p != null) perSec = win.perSecond1440p; }
            else if (resolution === '480p') { if (win.perSecond480p != null) perSec = win.perSecond480p; }
            else if (resolution === '720p') { if (win.perSecond720p != null) perSec = win.perSecond720p; else if (win.perSecond != null) perSec = win.perSecond; }
            else if (win.perSecond != null) perSec = win.perSecond; // no/unknown resolution — the base tier
        }
    }

    return +(perSec * billedSeconds).toFixed(4);
}

/**
 * Format cost for display, with "~est." suffix for unverified rates.
 */
export function formatCostDisplay(modelId: string, cost: number): string {
    const rate = VIDEO_PRICING[modelId];
    const prefix = (rate && !rate.verified) ? '~' : '';
    const suffix = (rate && !rate.verified) ? ' est.' : '';
    return `${prefix}$${cost.toFixed(2)}${suffix}`;
}
