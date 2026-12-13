/* ═══════════════════════════════════════════════════════════════
   AD job quote — the REAL size + length + price of one paid job (True prices #55, AD side)
   ───────────────────────────────────────────────────────────────
   Owner rules this file carries:
     1. Every price the AD says for a video/picture job names the REAL pixel size and the length:
        "3840×2160, 8 s — about $12.44". Never a "4K"/"720p" label alone.
     2. Any single job over ASK_OVER_USD ($3) ASKS first, showing size, length, price and the
        cheaper size option ("1920×1080 would be about $5.44"). Under $3 it just goes.
     3. Prices come ONLY from the Bridge price door — the engine's own manifest `costEstimator`
        (which calls `videoCostUsd` in @/lib/studio-bridge/video-pricing), or `videoCostUsd`
        itself when a manifest has no estimator. This file holds NO rate. If it ever grows a
        number like `0.008`, that is a bug.

   Where the size comes from (in this order, never invented):
     a. the real-pixel table (`pixelSize`, maker docs or a measured run);
     b. for a token-priced engine (Seedance), the exact pixels the Bridge price function bills
        on (`RESOLUTION_PIXELS`, 16:9 only) — the price IS computed from those pixels, so the
        size we say and the price we say can never disagree;
     c. otherwise null → the words say "exact size shown after the first take".

   Heavy Bridge modules are imported LAZILY (the headless MCP child loads the AD; see ad-budget.ts).
   ═══════════════════════════════════════════════════════════════ */

import { cardUsd, payCardLine, pricedCardLine, type PayCardParts } from '@/lib/studio-bridge/pay-card-line';

/** Owner rule (#55): a single job above this asks first, in every approval mode. */
export const ASK_OVER_USD = 3;

/** Same words as pixel-table's SIZE_NOT_MEASURED (literal so this file never pulls the registry in). */
export const SIZE_UNKNOWN_WORDS = 'exact size shown after the first take';

/** The video size settings, smallest first (the internal wire words — never shown to the user). */
const SETTING_ORDER = ['480p', '720p', '1080p', '1440p', '4k'];

/** Jobs whose length is the source clip's/sound's, not one of the door's offered lengths. */
const LENGTH_FOLLOWS_SOURCE = new Set(['video-to-video', 'audio-to-video', 'extend-video']);

export interface JobQuote {
    /** The price in USD from the Bridge price door. */
    usd: number;
    /** "3840×2160", or null when no real size is known. */
    sizeText: string | null;
    /** The billed length in seconds (video), or null (pictures). */
    seconds: number | null;
    /** The internal size setting the price is for (e.g. '4k'); never shown. */
    setting?: string;
    /** The next smaller size the same engine offers, priced the same way (only when it is cheaper). */
    cheaper?: { sizeText: string; usd: number; setting: string } | null;
    /** Set when the engine makes (and bills) more than asked: "Higgsfield makes at least 4 s — you pay for 4 s; …". */
    lengthNote?: string;
    /** MONEY-GRID: the exact engine + provider that will run ("Nano Banana 2 · via OpenRouter") — the pay card names it. */
    engine?: string;
    /** Sound: what a voice bills on, said in place of a size ("312 characters"). */
    amount?: string;
    /** The job has no picture size (voice / music / SFX) — the line leaves the size out instead of "not measured". */
    noSize?: boolean;
    /** MONEY-GRID: a per-token TEXT run has no single price — the honest range (usd = the high end). */
    range?: { lo: number; hi: number };
    /** previs-5-true-price: the riding input video's seconds this price includes (the maker's estimator said so). */
    videoInputSeconds?: number;
}

/** H-RUN-88: the footer on every list that shows RATES (listModels, listVideoEngines, readToolEngines) — a job's price is
 *  the pay card's line, read through lookUpPrice; the AD never multiplies a rate itself or calls a price an estimate. */
export const RATES_NOT_PRICES = 'These are rates, not a job\'s price: before a paid job say lookUpPrice\'s line (the pay card\'s engine · provider · real pixels · real length · price) — never multiply a rate yourself or call it an estimate.';

/** FIX S1 (KC14-2, owner prices rule): the director's words ask about money — "how much", "price", "cost", "cheapest",
 *  "cheaper", "budget", "$". Only then does an engine list carry prices, and only then may an AD reply say a "$" amount
 *  (Settings → Usage words aside). Pure (tested). */
export const COST_ASKED = /\bhow much\b|\bprices?d?\b|\bpricing\b|\bcosts?\b|\bcosting\b|\bcheap(?:est|er)?\b|\bbudgets?\b|\$/i;
export const costAsked = (words: string | undefined): boolean => !!words && COST_ASKED.test(words);

/** Marks a lookUpPrice answer that IS the pay card's line — the honesty check (ad-honesty priceNotCard) holds the reply to it. */
export const CARD_LINE_MARK = 'This is the pay card\'s own line';

/** $0.40 · $12.44 — the AD's spoken money (2 dp; a sub-cent price is not hidden as $0.00). Same as the card's. */
export const sayUsd = cardUsd;

const cardParts = (q: JobQuote): PayCardParts => ({
    engine: q.engine, seconds: q.seconds,
    ...(q.amount ? { amount: q.amount } : {}),
    ...(q.noSize ? {} : { sizeText: q.sizeText }),
    usd: q.usd, notes: q.lengthNote ? [q.lengthNote] : [],
});

/** H-RUN-95 + NO-PRICES lock: THE card line — "LTX 2.5 Fast · fal.ai · 6 s · 1280×720" (payCardLine). No price. */
export function quoteLine(q: JobQuote): string {
    return payCardLine(cardParts(q));
}

/** The card's line + the decider's price — ONLY the AD's answer to "how much?" (lookUpPrice). A text run says its range. */
export function pricedQuoteLine(q: JobQuote): string {
    if (q.range) return `${q.engine ? `${q.engine} · ` : ''}${sayUsd(q.range.lo)}–${sayUsd(q.range.hi)} (billed per word, so the exact price is known after it runs)`;
    return pricedCardLine(cardParts(q));
}

/** True when this single job must ask first (owner rule: over $3). */
export function isBigJob(usd: number | null | undefined): boolean {
    return usd != null && Number.isFinite(usd) && usd > ASK_OVER_USD;
}

/** The ask for a big job: engine, size, length and the smaller size option — no amounts (NO-PRICES lock). */
export function bigJobAsk(q: JobQuote, what?: string): string {
    const lead = what ? `${what}: ` : 'This is a big job — ';
    const cheaper = q.cheaper ? ` ${q.cheaper.sizeText} would cost less.` : '';
    const at = q.sizeText ? ` at ${q.sizeText}` : '';
    return `${lead}${quoteLine(q)}.${cheaper} Go ahead${at}?`;
}

/** The same ask when nothing about the size is known (pictures/sound with no table row). */
export function bigPriceAsk(_usd: number, what?: string): string {
    return `${what ? `${what}: ` : ''}This is a big job. Go ahead?`;
}

interface LooseManifest {
    id: string;
    name?: string;
    local?: boolean;
    models?: Array<{ id: string }>;
    costEstimator?: (req: never) => { min?: number; max?: number; sizeText?: string; videoInputSeconds?: number } | undefined;
}

export interface VideoJobInput {
    /** The Studio Bridge manifest id the job really runs on. */
    manifestId: string;
    /** The model inside it (defaults to the manifest's first). */
    modelId?: string;
    /** Length in seconds (the price door rounds up to a whole second). */
    seconds: number;
    /** Internal size setting ('720p' | '1080p' | '4k' …); absent = the engine's own default. */
    resolution?: string;
    /** Frame shape; absent = 16:9. */
    aspect?: string;
    /** The capability the engine prices (text-to-video, image-to-video, …). */
    capability?: string;
    /** A clip job's source pixels — an engine that makes the clip at its source's size prices + names these. */
    sourceWidth?: number;
    sourceHeight?: number;
    /** previs-5-true-price: a video that RIDES as the input (a shot's Movement) — its seconds; the maker bills them too. */
    sourceSeconds?: number;
    /** UPRES LADDER: the maker's own draft (providerOptions.draft — the same key the run sends). */
    draft?: boolean;
}

/**
 * Price ONE video job at one size through the Bridge price door. null = no honest number
 * (no estimator and no table row, a throw such as "no 4k tier", or a paid engine saying $0).
 */
async function priceAt(manifest: LooseManifest, modelId: string | undefined, input: VideoJobInput, resolution: string | undefined): Promise<{ usd: number; sizeText?: string; videoInputSeconds?: number } | null> {
    try {
        if (typeof manifest.costEstimator === 'function') {
            const src = input.sourceWidth && input.sourceHeight
                ? { sourceWidth: input.sourceWidth, sourceHeight: input.sourceHeight, sourceSeconds: input.seconds }
                : input.sourceSeconds ? { sourceSeconds: input.sourceSeconds } : {};
            const opts = { ...(input.modelId ? { model: input.modelId } : {}), ...src, ...(input.draft ? { draft: true } : {}) };
            const est = manifest.costEstimator({
                capability: input.capability ?? 'text-to-video',
                prompt: '',
                duration: input.seconds,
                ...(resolution ? { resolution } : {}),
                // The cell's OWN model — a door's estimator prices the model it is asked about (Runway Act-Two is
                // not Gen-4 Turbo; LTX-2 19B is not LTX-2.5 Fast). VIDEO-GRID 2026-11-11. The source's pixels ride the
                // same providerOptions the run sends (changeVideo → shotProviderOptions).
                ...(Object.keys(opts).length ? { providerOptions: opts } : {}),
            } as never);
            const cost = Number(est?.min ?? est?.max);
            if (Number.isFinite(cost) && (cost > 0 || manifest.local)) return { usd: cost, ...(est?.sizeText ? { sizeText: est.sizeText } : {}), ...(est?.videoInputSeconds ? { videoInputSeconds: est.videoInputSeconds } : {}) };
        }
        const { VIDEO_PRICING, videoCostUsd } = await import('@/lib/studio-bridge/video-pricing');
        if (modelId && VIDEO_PRICING[modelId]) {
            const cost = videoCostUsd(modelId, input.seconds, resolution);
            if (Number.isFinite(cost) && cost > 0) return { usd: cost };
        }
        return null;
    } catch {
        // e.g. "seedance-2.5 has no token rate for 4k" — no honest number for that size.
        return null;
    }
}

/** The real size for one setting (see the header for the order), or null. */
async function sizeAt(manifestId: string, modelId: string | undefined, resolution: string | undefined, aspect: string | undefined): Promise<{ w: number; h: number } | null> {
    try {
        const { pixelSize } = await import('@/lib/studio-bridge/pixel-table');
        const p = pixelSize(manifestId, modelId, resolution, aspect);
        if (p) return { w: p.w, h: p.h };
    } catch { /* table unreadable → try the price door's own pixels */ }
    try {
        const { VIDEO_PRICING, RESOLUTION_PIXELS } = await import('@/lib/studio-bridge/video-pricing');
        const rate = modelId ? VIDEO_PRICING[modelId] : undefined;
        if (!rate?.tokenRule) return null;
        if ((aspect ?? '16:9') !== '16:9') return null; // the billed pixels are 16:9 — never guessed for another shape
        // A token-priced engine with no size set is billed at 720p (videoCostUsd's own default).
        const r = (resolution ?? '720p') as keyof typeof RESOLUTION_PIXELS;
        const d = RESOLUTION_PIXELS[r];
        return d ? { w: d.width, h: d.height } : null;
    } catch {
        return null;
    }
}

/** The settings this engine offers, smallest first (manifest/pixel offers, else the token tiers). */
async function offeredSettings(manifestId: string, modelId: string | undefined): Promise<string[]> {
    let settings: string[] = [];
    try {
        const { pixelOffers } = await import('@/lib/studio-bridge/pixel-sizes');
        const o = pixelOffers().find((x) => x.manifestId === manifestId && (!modelId || x.modelId === modelId));
        settings = o?.settings ?? [];
    } catch { /* registry unreadable → token tiers below */ }
    if (!settings.length && modelId) {
        try {
            const { VIDEO_PRICING } = await import('@/lib/studio-bridge/video-pricing');
            settings = Object.keys(VIDEO_PRICING[modelId]?.tokenRule?.ratePerKTokens ?? {});
        } catch { /* none */ }
    }
    return settings.filter((s) => SETTING_ORDER.includes(s)).sort((a, b) => SETTING_ORDER.indexOf(a) - SETTING_ORDER.indexOf(b));
}

/**
 * Quote one video job: the real size, the billed length, the price from the Bridge price door,
 * and the next smaller size the engine offers (priced the same way, only when cheaper).
 * null when the engine is unknown or has no honest price.
 */
export async function quoteVideoJob(asked: VideoJobInput): Promise<JobQuote | null> {
    let manifest: LooseManifest | undefined;
    try {
        const { getProviderById } = await import('@/lib/studio-bridge/registry');
        manifest = getProviderById(asked.manifestId) as unknown as LooseManifest | undefined;
    } catch {
        return null;
    }
    if (!manifest || !Number.isFinite(asked.seconds) || asked.seconds <= 0) return null;
    // LENGTH LOCK (2026-11-13): priced at the length the door REALLY makes — the nearest of its own lengths (a shot
    // is already set to one; an ask that isn't is said plainly). A clip job's length follows its source — never snapped.
    let input = asked, lengthNote = '';
    if (!LENGTH_FOLLOWS_SOURCE.has(asked.capability ?? 'text-to-video')) {
        const { doorDurations, nearestLength, snappedLengthWords } = await import('@/lib/studio-bridge/reference-images');
        const lengths = doorDurations(asked.manifestId);
        input = { ...asked, seconds: nearestLength(lengths, asked.seconds) };
        lengthNote = snappedLengthWords(manifest.name ?? asked.manifestId, lengths, asked.seconds);
    }
    const modelId = input.modelId ?? manifest.models?.[0]?.id;
    const priced = await priceAt(manifest, modelId, input, input.resolution);
    if (priced == null) return null;
    const usd = priced.usd;
    const size = await sizeAt(input.manifestId, modelId, input.resolution, input.aspect);
    const seconds = Math.ceil(input.seconds);

    let cheaper: JobQuote['cheaper'] = null;
    const current = input.resolution ?? '720p';
    // A send made at its source's size (estimator sizeText) has no smaller setting to offer.
    // A maker draft has ONE size (its draft) — no smaller setting to offer.
    const offered = priced.sizeText || input.draft ? [] : await offeredSettings(input.manifestId, modelId);
    const smaller = offered.filter((s) => SETTING_ORDER.indexOf(s) < SETTING_ORDER.indexOf(current)).reverse();
    for (const s of smaller) {
        const p = (await priceAt(manifest, modelId, input, s))?.usd;
        const z = await sizeAt(input.manifestId, modelId, s, input.aspect);
        if (p != null && p < usd && z) { cheaper = { sizeText: `${z.w}×${z.h}`, usd: p, setting: s }; break; }
    }
    return {
        usd,
        sizeText: priced.sizeText ?? (size ? `${size.w}×${size.h}` : null),
        seconds,
        ...(input.resolution ? { setting: input.resolution } : {}),
        cheaper,
        ...(lengthNote ? { lengthNote } : {}),
        ...(priced.videoInputSeconds ? { videoInputSeconds: priced.videoInputSeconds } : {}),
    };
}
