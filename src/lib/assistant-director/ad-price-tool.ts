/* ═══════════════════════════════════════════════════════════════
   Assistant Director — lookUpPrice (AD price tool)

   H-RUN-88 (owner 2026-11-11): ONE PRICE PATH. What the AD says about a paid job (engine, provider, real pixels,
   the seconds the engine really makes, price) is the PAY CARD's own answer: lookUpPrice builds the exact paid call
   (tool + args) and asks ad-budget `estimateADJobAsync` — the SAME estimate the executor's gate prices, i.e. the
   deciders pictureCell / videoCell / soundCell — and says the card's words (`quoteLine`). A decider refusal (no key,
   a name that is several engines…) is said as-is: there is NO list-price fallback any more (the old per-table
   lookups that answered "estimated" numbers for a send that would never run were removed).

   NAME_ROUTES below is only a POINTER (which kind of engine a name is, and "which one?" for a family name) — it
   carries no rate and prices nothing. The recent-spend line reads the ONE usage ledger (`@/hooks/usage-events`).
   The answer carries CARD_LINE_MARK; the honesty check (ad-honesty `priceNotCard`) holds the reply to the line.

   Read-only (`reversible`): never hits the ask-first gate. BYOK: the deciders read the user's own key bag.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { ASK_OVER_USD, CARD_LINE_MARK, isBigJob, pricedQuoteLine, sayUsd } from './ad-job-quote';

/* ─── The NAME → SOURCE index (no prices live here, only pointers) ─── */

/**
 * A maker's official name (lower-cased, punctuation-stripped) → the ONE
 * source that prices it. `kind` decided which table answers:
 *   - 'audio-shot'   → an `AUDIO_PRICING` pricing id (voice / music / SFX)
 *   - 'router-audio' → an audio-router provider key (AUDIO_PROVIDER_PRICING)
 *   - 'video'        → a `VIDEO_PRICING` model id (via a manifest costEstimator)
 *   - 'image'        → a manifest id whose `costEstimator` prices a still
 * The index is an ALIAS map: it never carries a rate.
 */
interface PriceRoute {
    kind: 'audio-shot' | 'router-audio' | 'video' | 'image';
    id: string;
    /** What the user knows this engine as (shown back in the answer). */
    display: string;
    /** What the engine bills on — so we can say "quote seconds" when it's missing. */
    basis?: 'seconds' | 'characters' | 'count';
    /**
     * For a 'video' route: the capability the manifest's costEstimator should
     * price. Defaults to 'text-to-video'; a route whose engine is a
     * video-to-video surface (Genjutsu) sets it so the estimator prices the
     * right thing. No rate lives here — only which door to knock on.
     */
    capability?: string;
    /**
     * The model INSIDE a multi-model manifest (sent as `providerOptions.model`, exactly as the run sends it).
     * Without it the estimator prices its DEFAULT model — the bug that priced Nano Banana Pro as another model.
     * Also what the Usage ledger logs (`metadata.model`), so recent spend matches THIS model only.
     */
    model?: string;
}

/** Normalise a maker's official name to the index key: lower-case, no punctuation. */
function slug(name: string): string {
    return String(name ?? '')
        .toLowerCase()
        .replace(/[®™]/g, '')
        .replace(/\(.*?\)/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/**
 * The alias index: official name → source. Built ONCE from the tables'
 * own ids and the makers' names. Deliberately hand-written (a maker's
 * marketing name is not derivable from a slug) but it carries NO rate —
 * only a pointer into the ONE table that does.
 */
const NAME_ROUTES: Record<string, PriceRoute> = {
    // ── audio: music ──
    'elevenlabs music': { kind: 'audio-shot', id: 'elevenlabs-music-fal', display: 'Eleven Music', basis: 'seconds' },
    'elevenlabs music fal': { kind: 'audio-shot', id: 'elevenlabs-music-fal', display: 'Eleven Music', basis: 'seconds' },
    'elevenlabs music direct': { kind: 'audio-shot', id: 'elevenlabs-music-direct', display: 'Eleven Music (direct)', basis: 'seconds' },
    'stable audio': { kind: 'audio-shot', id: 'stable-audio-25-fal', display: 'Stable Audio 2.5', basis: 'seconds' },
    'stable audio 25': { kind: 'audio-shot', id: 'stable-audio-25-fal', display: 'Stable Audio 2.5', basis: 'seconds' },
    'stable audio 2 5': { kind: 'audio-shot', id: 'stable-audio-25-fal', display: 'Stable Audio 2.5', basis: 'seconds' },
    'stability audio': { kind: 'audio-shot', id: 'stability-audio-2', display: 'Stable Audio (Stability AI)', basis: 'seconds' },

    // ── audio: voice / TTS ──
    'elevenlabs': { kind: 'audio-shot', id: 'elevenlabs-v3-direct', display: 'ElevenLabs Eleven v3', basis: 'characters' },
    'elevenlabs v3': { kind: 'audio-shot', id: 'elevenlabs-v3-direct', display: 'ElevenLabs Eleven v3', basis: 'characters' },
    'eleven v3': { kind: 'audio-shot', id: 'elevenlabs-v3-direct', display: 'ElevenLabs Eleven v3', basis: 'characters' },
    'elevenlabs eleven v3': { kind: 'audio-shot', id: 'elevenlabs-v3-direct', display: 'ElevenLabs Eleven v3', basis: 'characters' },
    // MODEL-NAMES-DOCS (2026-11-24): OpenAI's voice door runs GPT-4o mini TTS (TTS-1 / TTS-1 HD deprecated). It is
    // token-billed with no per-character rate → no AUDIO_PRICING id → "no clear price" (never the old tts-1 rate).
    'openai tts': { kind: 'audio-shot', id: 'openai-gpt-4o-mini-tts', display: 'GPT-4o mini TTS', basis: 'characters' },
    'gpt 4o mini tts': { kind: 'audio-shot', id: 'openai-gpt-4o-mini-tts', display: 'GPT-4o mini TTS', basis: 'characters' },
    'openai tts 1': { kind: 'audio-shot', id: 'openai-gpt-4o-mini-tts', display: 'GPT-4o mini TTS (TTS-1 is deprecated)', basis: 'characters' },
    'openai tts 1 hd': { kind: 'audio-shot', id: 'openai-gpt-4o-mini-tts', display: 'GPT-4o mini TTS (TTS-1 HD is deprecated)', basis: 'characters' },
    'minimax speech 02 hd': { kind: 'audio-shot', id: 'minimax-speech-02-hd', display: 'MiniMax speech-02-hd', basis: 'characters' },
    'minimax speech': { kind: 'audio-shot', id: 'minimax-speech-28-hd', display: 'MiniMax Speech 2.8 HD', basis: 'characters' },

    // ── Eleven v4 (via fal.ai) — BRIDGE-E2, 2026-11-06 ──
    'eleven v4': { kind: 'audio-shot', id: 'elevenlabs-v4-fal', display: 'Eleven v4 (via fal)', basis: 'characters' },
    'elevenlabs v4': { kind: 'audio-shot', id: 'elevenlabs-v4-fal', display: 'Eleven v4 (via fal)', basis: 'characters' },
    'elevenlabs eleven v4': { kind: 'audio-shot', id: 'elevenlabs-v4-fal', display: 'Eleven v4 (via fal)', basis: 'characters' },
    'eleven v4 via fal': { kind: 'audio-shot', id: 'elevenlabs-v4-fal', display: 'Eleven v4 (via fal)', basis: 'characters' },
    'eleven v4 fal': { kind: 'audio-shot', id: 'elevenlabs-v4-fal', display: 'Eleven v4 (via fal)', basis: 'characters' },

    // ── audio: sound effects ──
    // RETIRED-MODELS-SWAP (2026-11-24): Sound Effects v2 is deprecated (ElevenLabs; fal removes it Feb 1, 2027) → SFX v3.
    'elevenlabs sound effects': { kind: 'audio-shot', id: 'elevenlabs-sfx-v3-fal', display: 'SFX v3 (via fal)', basis: 'seconds' },
    'elevenlabs sfx': { kind: 'audio-shot', id: 'elevenlabs-sfx-v3-fal', display: 'SFX v3 (via fal)', basis: 'seconds' },
    'sfx v3': { kind: 'audio-shot', id: 'elevenlabs-sfx-v3-fal', display: 'SFX v3 (via fal)', basis: 'seconds' },
    'elevenlabs sound effects v2': { kind: 'audio-shot', id: 'elevenlabs-sfx-v3-fal', display: 'SFX v3 (via fal) — ElevenLabs Sound Effects v2 was deprecated by ElevenLabs; now using SFX v3', basis: 'seconds' },

    // ── audio: local GPU ($0, a real price) ──
    'comfyui': { kind: 'audio-shot', id: 'local-comfyui', display: 'ComfyUI (your GPU)', basis: 'seconds' },
    'local comfyui': { kind: 'audio-shot', id: 'local-comfyui', display: 'ComfyUI (your GPU)', basis: 'seconds' },
    'ltx text to audio': { kind: 'audio-shot', id: 'local-comfyui', display: 'LTX text-to-audio (your GPU)', basis: 'seconds' },

    // ── video (priced by the manifest's own costEstimator via VIDEO_PRICING) ──
    'flux 3 max': { kind: 'video', id: 'fal-flux-3-max', display: 'FLUX 3 Max', basis: 'seconds' },
    'flux 3': { kind: 'video', id: 'fal-flux3', display: 'FLUX 3', basis: 'seconds' },
    'kling 3 0 pro': { kind: 'video', id: 'fal-kling-v3', display: 'Kling 3.0 Pro', basis: 'seconds' },
    'kling 3': { kind: 'video', id: 'fal-kling-v3', display: 'Kling 3.0 Pro', basis: 'seconds' },
    'minimax h3 max': { kind: 'video', id: 'fal-minimax-h3-max', display: 'MiniMax H3 Max', basis: 'seconds' },
    'minimax h3 max turbo': { kind: 'video', id: 'fal-minimax-h3-max-turbo', display: 'MiniMax H3 Max Turbo', basis: 'seconds' },
    'wan 3 0': { kind: 'video', id: 'fal-wan3', display: 'Wan3.0', basis: 'seconds' },
    'wan 3': { kind: 'video', id: 'fal-wan3', display: 'Wan3.0', basis: 'seconds' },
    'gemini omni flash': { kind: 'video', id: 'google-omni', display: 'Gemini Omni Flash', basis: 'seconds' },
    'gemini omni': { kind: 'video', id: 'google-omni', display: 'Gemini Omni Flash', basis: 'seconds' },
    // Seedance (True prices #55): token-priced by real pixels × seconds in video-pricing.ts.
    // Picture-to-video is what both manifests make, so that is the surface priced.
    'seedance 2 0': { kind: 'video', id: 'fal-seedance', display: 'Seedance 2.0', basis: 'seconds', capability: 'image-to-video' },
    'seedance 2': { kind: 'video', id: 'fal-seedance', display: 'Seedance 2.0', basis: 'seconds', capability: 'image-to-video' },
    'seedance': { kind: 'video', id: 'fal-seedance', display: 'Seedance 2.0', basis: 'seconds', capability: 'image-to-video' },
    'seedance 2 5': { kind: 'video', id: 'fal-seedance-2.5', display: 'Seedance 2.5', basis: 'seconds', capability: 'image-to-video' },
    // Higgsfield Genjutsu (t_4486dac8): Higgsfield publishes NO static per-model
    // rate table — cost is per authenticated account via POST /estimate. The
    // manifest's costEstimator returns 0 with that path named, so this route
    // yields an honest "unknown (not $0)" and the AD stops saying the engine is
    // "not in the usage list". Real spend still shows once a run logs it.
    // t_979c6bae: Genjutsu now has a REAL per-second price (Higgsfield's own model
    // page — see video-pricing.ts), so a lookup answers a number, not "unknown".
    // The capability tells the estimator which surface to price (Genjutsu is
    // video-to-video; Cinema Studio/Soul 2 still publish no static rate).
    'higgsfield genjutsu': { kind: 'video', id: 'higgsfield', display: 'Higgsfield Genjutsu', basis: 'seconds', capability: 'video-to-video' },
    'genjutsu': { kind: 'video', id: 'higgsfield', display: 'Higgsfield Genjutsu', basis: 'seconds', capability: 'video-to-video' },
    'higgsfield': { kind: 'video', id: 'higgsfield', display: 'Higgsfield Genjutsu', basis: 'seconds', capability: 'video-to-video' },

    // ── images (priced by the manifest's own costEstimator) ──
    // Nano Banana is a FAMILY (2, 2.1, Pro, Pro Edit; Google direct or via fal) — each name points at its OWN
    // model. A bare "Nano Banana" has no row on purpose: findRoute lists the family and asks (never guesses).
    // Used to be 'nano banana' + 'nano banana 2' → google-nano-banana-21 (that is Nano Banana 2.1, $0.0336 at 1K),
    // and "Nano Banana Pro" substring-matched it: quoted $0.03 for a $0.134 model (live, 2026-11-09).
    'nano banana 2': { kind: 'image', id: 'nano-banana', model: 'gemini-3.1-flash-image', display: 'Nano Banana 2', basis: 'count' },
    'nano banana 2 1': { kind: 'image', id: 'google-nano-banana-21', display: 'Nano Banana 2.1', basis: 'count' },
    'nano banana pro': { kind: 'image', id: 'nano-banana', model: 'gemini-3-pro-image', display: 'Nano Banana Pro', basis: 'count' },
    'nano banana pro fal': { kind: 'image', id: 'fal-nano-banana', model: 'nano-banana-pro', display: 'Nano Banana Pro (via fal)', basis: 'count' },
    'nano banana 2 fal': { kind: 'image', id: 'fal-nano-banana', model: 'nano-banana-2', display: 'Nano Banana 2 (via fal)', basis: 'count' },
    'nano banana pro edit': { kind: 'image', id: 'fal-nano-banana', model: 'nano-banana-pro/edit', display: 'Nano Banana Pro Edit (via fal)', basis: 'count' },
    // Expand / canvas-extend (t_af9cdb30, Axon live-test 2026-11-06): the AD's model
    // list names FLUX.1 Fill as the app's Expand engine (ad-skills.ts "Extend a
    // picture" row) — it had NO NAME_ROUTES entry, so every Expand price question
    // fell through to "unknown". Routes to the fal-flux-fill manifest, whose
    // costEstimator already returns the real fal rate ($0.05/megapixel, verified
    // 2026-11-06 against https://fal.ai/models/fal-ai/flux-pro/v1/fill — "Your
    // request will cost $0.05 per megapixel"). Bria Expand is NOT yet a provider
    // in the registry (ad-skills.ts lists it under "Recommended ... not in the
    // app yet") — add its own row here the day a bria-expand manifest lands.
    // Key is the SLUG form ("FLUX.1 Fill" → "flux 1 fill") — slug() strips the dot,
    // so a literal 'flux.1 fill' key here would never match (dead entry trap).
    'flux 1 fill': { kind: 'image', id: 'fal-flux-fill', display: 'FLUX.1 Fill', basis: 'count' },
    'flux fill': { kind: 'image', id: 'fal-flux-fill', display: 'FLUX.1 Fill', basis: 'count' },
    'flux pro fill': { kind: 'image', id: 'fal-flux-fill', display: 'FLUX.1 Fill', basis: 'count' },
    'expand': { kind: 'image', id: 'fal-flux-fill', display: 'FLUX.1 Fill', basis: 'count' },
};

/** Filler words a name may carry that never change the model ("Nano Banana Pro on fal" = "nano banana pro fal"). */
const FILLER = new Set(['on', 'via', 'by', 'the', 'model', 'api']);
const nameKey = (name: string): string => slug(name).split(' ').filter((w) => !FILLER.has(w)).join(' ');
const ROUTE_KEYS = Object.keys(NAME_ROUTES).map((k) => [nameKey(k), k] as const);
const routeTarget = (r: PriceRoute): string => `${r.kind}|${r.id}|${r.model ?? ''}|${r.capability ?? ''}`;

/**
 * Look a maker's official name up in the index. Exact name first. Otherwise ONLY a SHORTER name may match
 * (word-bounded: "Kling" → Kling 3.0 Pro) — and only when every row it fits points at the SAME model; two
 * different models → `{ ambiguous }` (the caller lists them and asks). A LONGER name never falls back to a
 * shorter row: "Nano Banana Pro" must not price "Nano Banana", "Kling O3 4K" must not price "Kling O3", the
 * extra word IS the variant (Pro / Max / Fast / 2.1 / Edit). Unknown → undefined → an honest "unknown".
 */
export function findRoute(model: string): PriceRoute | { ambiguous: string[] } | undefined {
    const s = nameKey(model);
    if (!s) return undefined;
    const exact = ROUTE_KEYS.find(([k]) => k === s);
    if (exact) return NAME_ROUTES[exact[1]];
    const fits = ROUTE_KEYS.filter(([k]) => ` ${k} `.includes(` ${s} `)).map(([, raw]) => NAME_ROUTES[raw]);
    const targets = new Map(fits.map((r) => [routeTarget(r), r]));
    if (targets.size === 1) return fits[0];
    if (targets.size > 1) return { ambiguous: [...new Set([...targets.values()].map((r) => r.display))] };
    return undefined;
}

/* ─── Money formatting (ONE formatter, reused) ─── */

/** $0.60 · $1.45 — 2 dp, but never hide a sub-cent rate behind "$0.00". */
function usd(n: number): string {
    if (!Number.isFinite(n)) return '$?';
    if (n === 0) return '$0.00';
    if (n > 0 && n < 0.01) return `$${n.toFixed(4)}`;
    return `$${n.toFixed(2)}`;
}

/* ─── Usage history — the SAME ledger Settings → Usage shows ─── */

/**
 * Read the recent REAL spend for a model, from the ONE usage ledger. Matches
 * on the model name / provider (case-insensitive substring) so "ElevenLabs
 * Music" finds the events the run actually logged. Returns the last N costs
 * in USD. Throws are the caller's business — we return `{ ok:false }` loudly.
 */
async function readRecentSpend(
    needle: string,
    limit = 3,
    /** The exact model id the run logs (`PriceRoute.model`) — when given, ONLY that model's events count
     *  (a provider like `nano-banana` logs several models; their spend must not mix). */
    modelId?: string,
): Promise<{ ok: true; costs: number[] } | { ok: false; error: string }> {
    try {
        const { loadUsageEvents } = await import('@/hooks/usage-events');
        const events = await loadUsageEvents({ throwOnError: true });
        const want = slug(needle);
        const wantModel = modelId ? slug(modelId) : '';
        if (!want && !wantModel) return { ok: true, costs: [] };
        const costs = events
            .filter((e) => {
                const model = slug(e.model ?? '');
                if (wantModel) return model.includes(wantModel) || slug(e.provider ?? '') === wantModel; // a one-model manifest logs its id
                const hay = slug(`${e.model ?? ''} ${e.provider ?? ''} ${e.task ?? ''}`);
                // An event with no model name must not match everything ('' is inside every string).
                return hay.includes(want) || (!!model && want.includes(model));
            })
            .slice(0, limit)
            .map((e) => Number(e.estimatedCost) || 0);
        return { ok: true, costs };
    } catch (err) {
        // Loud: an unreadable ledger must not read as "never spent anything".
        console.warn(`[AD price] could not read the usage ledger for "${needle}"`, err);
        return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}

/** "last 3: $0.60, $0.60, $0.60" — or an honest "no spend recorded yet". */
function historyLine(costs: number[]): string {
    if (!costs.length) return 'no spend recorded for it yet';
    const shown = costs.map(usd).join(', ');
    return `last ${costs.length}: ${shown}`;
}

/* ─── The audio router's OWN pick (the "best available" door) ─── */


/** The three sound jobs the audio router knows — what "best available" resolves against. */
const SOUND_JOBS = new Set(['text-to-speech', 'text-to-music', 'text-to-sfx']);

/** A job-name → the audio job, so a user's "voice"/"music"/"sfx" still resolves. */
function audioJobFor(rawJob: string): 'text-to-speech' | 'text-to-music' | 'text-to-sfx' | undefined {
    const j = slug(rawJob);
    if (!j) return undefined;
    if (SOUND_JOBS.has(j)) return j as never;
    if (/(speech|voice|tts|narrat)/.test(j)) return 'text-to-speech';
    if (/(sfx|sound|effect|foley|noise)/.test(j)) return 'text-to-sfx';
    if (/(music|score|soundtrack|theme)/.test(j)) return 'text-to-music';
    return undefined;
}

/** A human label for a router provider key (the answer names the engine it priced). */
const ROUTER_LABEL: Record<string, string> = {
    'fal-elevenlabs-music': 'Eleven Music',
    'stability-music': 'Stable Audio (Stability AI)',
    'fal-stable-audio': 'Stable Audio 2.5',
    'fal-elevenlabs-sfx': 'SFX v3',
    'elevenlabs-sfx': 'SFX v3',
    'stability-audio': 'Stable Audio (Stability AI)',
    'openai-tts': 'GPT-4o mini TTS',
    'elevenlabs-tts': 'ElevenLabs Eleven v3',
    'minimax-tts': 'MiniMax Speech 2.8 HD',
    'fal-elevenlabs-tts': 'ElevenLabs Eleven v3',
    'fal-elevenlabs-v4': 'Eleven v4 (via fal)',
    'comfyui': 'ComfyUI (your GPU)',
};

/* ─── The tool ─── */

/** The paid tools whose pay card lookUpPrice can read (the card's own estimate: ad-budget estimateADJobAsync). */
const PRICED_TOOLS = [
    'generateImage', 'expandPicture', 'upscalePicture', 'editPicture', 'anglePicture', 'enhanceFace', 'recreatePicture',
    'makeBiblePicture', 'makeBackgroundSeatPicture', 'editShotPictureArea', 'makeShotPicture',
    'generateVideo', 'makeSegment', 'changeClip', 'perfTransfer', 'runPictureToolCard',
    'makeToolCard', // rehearsal 4: a clip tool card's run (Upscale / Matte / Grade / Refine / Decompress) — priced on its real clip
    'generateVoice', 'generateMusic', 'generateSfx', 'lipsync',
    'previewVoice', 'makeLineRead', 'makeSceneReads', // S24: a character's voice sample / line reads
] as const;

/** One paid call to price exactly as its pay card would. `example` = the quantity was not given (said in the answer). */
interface PriceCall { tool: string; args: Record<string, unknown>; example?: string; real?: boolean }

/** The size words in a `resolution` ask ("720p", "4K", "1280×720"), without any shape words around them. */
const videoSizeWord = (r: string | undefined) => r?.match(/\b(\d{3,4}\s*[x×]\s*\d{3,4}|\d{3,4}p|[248]k|uhd|fhd|qhd)\b/i)?.[0];

/** The call each job makes — the SAME tool + args the AD would then run (so the card prices the same send). */
function callFor(job: string, want: string, quantity: number | undefined, resolution: string | undefined, aspect: string | undefined): PriceCall | null {
    const n = quantity != null && Number.isFinite(quantity) && quantity > 0 ? quantity : undefined;
    const engine = want ? { engine: want } : {};
    // H-RUN-90: a video size asked rides into the SAME call the AD then makes (generateVideo / makeSegment `resolution`).
    const size = videoSizeWord(resolution);
    const sized = size ? { resolution: size } : {};
    switch (job) {
        case 'text-to-image':
            return { tool: 'generateImage', args: { ...engine, aspectRatio: aspect ?? resolution?.match(/\b\d+:\d+\b/)?.[0] ?? '16:9', quality: resolution && /4k/i.test(resolution) ? '4k' : 'hd' } };
        case 'outpaint':
            return { tool: 'expandPicture', args: engine };
        case 'text-to-video':
            return { tool: 'generateVideo', args: { ...engine, durationSeconds: n ?? 5, ...(aspect ? { aspectRatio: aspect } : {}), ...sized }, ...(n ? {} : { example: '5 s' }) };
        case 'image-to-video':
            return { tool: 'makeSegment', args: { job, ...(want ? { model: want } : {}), duration: n ?? 5, ...(aspect ? { aspect } : {}), ...sized }, ...(n ? {} : { example: '5 s' }) };
        case 'text-to-speech':
            return { tool: 'generateVoice', args: { ...engine, text: 'a'.repeat(n ?? 1000) }, ...(n ? {} : { example: '1,000 characters' }) };
        case 'text-to-music':
        case 'text-to-sfx':
            return { tool: job === 'text-to-music' ? 'generateMusic' : 'generateSfx', args: { ...engine, durationSec: n ?? 5 }, ...(n ? {} : { example: '5 s' }) };
        default:
            return null;
    }
}

/** A friendly job word → the job key callFor knows ("voice" → text-to-speech, "lip sync" → lipsync). */
function jobKey(raw: string): string | undefined {
    const j = slug(raw);
    if (!j) return undefined;
    if (/lip/.test(j)) return 'lipsync';
    const audio = audioJobFor(raw);
    if (audio) return audio;
    if (/expand|outpaint|extend/.test(j)) return 'outpaint';
    // rehearsal 4: the clip tool-card jobs — priced on the REAL clip (makeToolCard / changeClip / perfTransfer call)
    if (/upscal|matte|cut ?out|background remov|alpha|grade|refine|decompress/.test(j)) return 'tool-card';
    if (/replace|perf|animate/.test(j)) return 'replace';
    if (/^edit|restyle|change clip|clip edit/.test(j)) return 'edit';
    if (/image to video|picture to video|i2v/.test(j)) return 'image-to-video';
    if (/video|clip|shot|t2v/.test(j)) return 'text-to-video';
    if (/image|picture|still|photo|t2i/.test(j)) return 'text-to-image';
    return undefined;
}

/** The pay card's answer for one call: the line it shows + the cell/size/length/price behind it. */
export interface CardQuote {
    tool: string;
    cellId?: string;
    /** The model id the Usage ledger logs for this cell (recent spend reads THIS model only). */
    engineModel?: string;
    /** "LTX 2.5 Fast · fal.ai" — engine · provider. */
    engine?: string;
    /** Real pixels ("1280×720") / the amount ("200 characters"), or null when the decider has none. */
    size: string | null;
    /** The seconds the engine really makes (and bills), or null (pictures / voice). */
    seconds: number | null;
    usd: number | null;
    /** The size setting the card priced ('720p'), when it has one. */
    setting?: string;
    /** The card's own words: `quoteLine` of the card's quote — "LTX 2.5 Fast · fal.ai: 1280×720, 6 s — about $0.54 (…)". */
    line: string;
}

/**
 * H-RUN-88 (live 2026-11-11): the AD said "LTX 2.5 Fast · fal.ai · 720p (pixel size not measured) · 5 s · estimated
 * $0.65" while the pay card said "1280×720 · makes at least 6 s · about $0.54" (billed $0.54). Now the AD's price IS
 * the card's: the SAME estimate the executor's gate prices (ad-budget estimateADJobAsync → pictureCell / videoCell /
 * soundCell), and the SAME words (`quoteLine`). A refusal = the decider's words, never a list price.
 */
export async function payCardQuote(call: PriceCall): Promise<CardQuote | { refusal: string }> {
    const [{ estimateADJobAsync }, { getADTool }] = await Promise.all([import('./ad-budget'), import('./ad-tools')]);
    const tool = getADTool(call.tool);
    if (!tool || !(PRICED_TOOLS as readonly string[]).includes(call.tool)) {
        return { refusal: `"${call.tool}" is not a paid tool with a pay card. Paid tools: ${PRICED_TOOLS.join(', ')}.` };
    }
    const est = await estimateADJobAsync(tool, call.args);
    if (est.refusal) return { refusal: est.refusal };
    if (est.noRun) return { refusal: est.noRun };
    if (!est.engine && !est.cellId) return { refusal: `No engine your keys reach can run ${tool.label} right now, so nothing would run. Add a key in Settings → Keys (or connect your GPU), or name another engine.` };
    const q = est.quote;
    if (q) return { tool: call.tool, cellId: est.cellId, engineModel: est.engineModel, engine: q.engine ?? est.engine, size: q.sizeText, seconds: q.seconds, usd: q.usd, ...(q.setting ? { setting: q.setting } : {}), line: pricedQuoteLine(q) };
    // No money price: the card says the maker's words ("price not published by Hedra") and asks for the click.
    const line = est.mustClick
        ? `${est.engine}${est.engine?.includes(est.mustClick) ? '' : ` · ${est.mustClick}`} — it runs only on the director's click`
        : est.usd === 0 ? `${est.engine}: free (your GPU)` : `${est.engine}: no price for this send — the card asks before it runs`;
    return { tool: call.tool, cellId: est.cellId, engineModel: est.engineModel, engine: est.engine, size: null, seconds: null, usd: est.usd, line };
}

/** The arg a run takes the priced cell in (so the call the AD makes next is the one priced). */
const pinArg = (tool: string): string => (tool === 'generateImage' ? 'providerId' : tool === 'makeSegment' ? 'model' : 'engine');

export const lookUpPrice: ADTool = {
    key: 'lookUpPrice',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'project',
    label: 'Look up a price',
    description:
        'Look up what a paid job COSTS before you make it — the pay card\'s OWN answer (same engine, provider, real pixel ' +
        'size, real length the engine makes, and price), never from memory. Either name the engine + `job` (+ `quantity` ' +
        'seconds/characters, `resolution`, `aspect`), or give `tool` + `args` = the exact paid call you would make ' +
        '(needed for lip-sync, perf transfer, upscale, a picture tool card or an existing shot). Say its line EXACTLY — ' +
        'it is the price, not an estimate. With `tool` + `args` (a REAL call) the pay card goes up at once, waiting for ' +
        'the director\'s click — use that whenever the director wants it made or asks to see the card / wait for the go. Free.',
    classification: 'reversible',
    params: [
        {
            id: 'model',
            type: 'string',
            required: false,
            description:
                'The engine the director named ("LTX-2.5 Fast via fal", "Nano Banana 2 through OpenRouter", a cell id), OR ' +
                '"best available" (with `job`) for what the app would pick.',
        },
        {
            id: 'job',
            type: 'string',
            required: false,
            description:
                'The kind of job: text-to-image, text-to-video, image-to-video, text-to-speech, text-to-music, text-to-sfx, ' +
                'expand; clip tool jobs, priced on the real clip: upscale / matte / grade / refine (with args.cardId), edit, replace. REQUIRED for "best available".',
        },
        { id: 'quantity', type: 'number', required: false, description: 'Seconds of video/music/SFX, or characters of speech.' },
        { id: 'resolution', type: 'string', required: false, description: 'Size asked ("720p", "HD", "4K").' },
        { id: 'aspect', type: 'string', required: false, description: 'Frame shape ("16:9").' },
        { id: 'tool', type: 'enum', required: false, options: [...PRICED_TOOLS], description: 'The paid tool you would call (with `args`).' },
        { id: 'args', type: 'object', required: false, description: 'The exact args you would call `tool` with. With job "upscale" / "matte" / "grade" / "refine": {cardId, settings?} prices that tool card\'s run.' },
    ],
    run: async (args): Promise<ADToolResult> => {
        const model = String(args.model ?? '').trim();
        const best = /^best(\s+available)?$/i.test(model);
        const want = best ? '' : model;
        const jobRaw = args.job ? String(args.job) : '';
        const quantity = args.quantity !== undefined && args.quantity !== null && args.quantity !== '' ? Number(args.quantity) : undefined;
        const resolution = args.resolution ? String(args.resolution) : undefined;
        const aspect = args.aspect ? String(args.aspect) : undefined;

        let calls: PriceCall[];
        const givenArgs = args.args && typeof args.args === 'object' ? args.args as Record<string, unknown> : {};
        const cardJob = !args.tool && jobRaw ? jobKey(jobRaw) : undefined;
        if (args.tool) {
            calls = [{ tool: String(args.tool), args: givenArgs, real: true }];
        } else if (cardJob === 'tool-card' && typeof givenArgs.cardId === 'string') {
            // rehearsal 4: "upscale" + the card → the card's own run price (makeToolCard), the SAME as its Go-ahead card
            calls = [{ tool: 'makeToolCard', args: givenArgs }];
        } else {
            if (!model && !jobRaw) return { ok: false, message: 'Tell me the engine to price (its name), or "best available" with the kind of job — or the paid `tool` + `args` you would call.' };
            const job = jobKey(jobRaw);
            if (jobRaw && !job) return { ok: false, message: `"${jobRaw}" is not a kind of job I can price. Use text-to-image, text-to-video, image-to-video, text-to-speech, text-to-music, text-to-sfx or expand.` };
            if (job === 'tool-card' || job === 'replace' || job === 'edit') {
                const how = job === 'tool-card' ? '`tool: "makeToolCard"` and `args: {cardId}` (the card from addToolCard; add `settings` like {"height": 720} for a Size)'
                    : job === 'replace' ? '`tool: "perfTransfer"` and the `args` you would run it with' : '`tool: "changeClip"` and the `args` you would run it with';
                return { ok: false, message: `${jobRaw} is priced on the real clip (its size and length), so I price the real call: give ${how}. The pay card shows the same price.` };
            }
            if (job === 'lipsync') {
                return { ok: false, message: 'Lip-sync is billed on the voice\'s real length, so I price the real call: give `tool: "lipsync"` and the `args` you would make it with (audioRef + imageRef or videoRef, and engine if named).' };
            }
            if (best && !job) return { ok: false, message: 'For "best available" tell me the kind of job — text-to-image, text-to-video, text-to-music, text-to-speech or text-to-sfx — so I can price the engine your keys would really pick.' };
            const route = findRoute(want);
            if (route && 'ambiguous' in route) {
                return {
                    ok: true,
                    message: `"${model}" could be more than one model, and they cost different amounts: ${route.ambiguous.join(', ')}. Which one? Ask again with its full name — I won't guess a price.`,
                    data: { model, ambiguous: route.ambiguous, unknown: true },
                };
            }
            // No job: the name index says which kind of engine it is; else try every kind (video first).
            const jobs = job ? [job]
                : route?.kind === 'video' ? ['text-to-video']
                    : route?.kind === 'image' ? [route.id === 'fal-flux-fill' ? 'outpaint' : 'text-to-image']
                        : route ? (route.basis === 'characters' ? ['text-to-speech'] : ['text-to-music', 'text-to-sfx'])
                            : ['text-to-video', 'text-to-image', 'text-to-speech', 'text-to-music', 'text-to-sfx'];
            // A FLUX.1 Fill / "Expand" name is the Expand tool's engine — its door id (pictureCell matches it).
            const engineWant = route?.id === 'fal-flux-fill' ? route.id : want;
            calls = jobs.map((j) => callFor(j, engineWant, quantity, resolution, aspect)).filter((c): c is PriceCall => !!c);
        }

        const refusals: string[] = [];
        for (const call of calls) {
            const r = await payCardQuote(call);
            if ('refusal' in r) { refusals.push(r.refusal); continue; }
            return answer(r, call, resolution, model || 'best available');
        }
        // Nothing resolved: the decider's own words. Several kinds tried → the one that isn't "not that kind of engine".
        const NOT_THIS_KIND = /is not (?:a|an) (?:engine that makes|.*engine (?:in the app|your keys can run))|needs an? .*key/;
        const said = calls.length > 1 ? (refusals.find((r) => !NOT_THIS_KIND.test(r)) ?? '') : (refusals[0] ?? '');
        if (!said) {
            return {
                ok: true,
                message: `I don't have a price for "${model}" — no engine your keys can run goes by that name, so the honest answer is "unknown" (I won't invent one). Give the kind of job and I'll say exactly why, or check the engine's name as the app lists it.`,
                data: { model, unknown: true },
            };
        }
        return { ok: true, message: `Nothing would run, so there is no price to say: ${said}`, data: { model: model || 'best available', unknown: true, refusal: said } };
    },
};

/** The answer: the card's line, said exactly, + the call to make + recent real spend. */
async function answer(r: CardQuote, call: PriceCall, resolution: string | undefined, model: string): Promise<ADToolResult> {
    const history = await readRecentSpend(r.engine?.split(' · ')[0] ?? '', 3, r.engineModel);
    const hist = history.ok ? historyLine(history.costs) : `your Usage history could not be read (${history.error})`;
    const warn = call.tool === 'generateImage' && r.usd != null && history.ok ? spendMismatch(r.usd, history.costs) : null;
    const example = call.example ? ` (priced for an example ${call.example} — give me the real ${/character/.test(call.example) ? 'words' : 'length'} for that exact price)` : '';
    // A size the engine doesn't make (the call carries the asked size; the decider clamps it) — said, never hidden.
    const askedSize = resolution?.match(/\b(\d{3,4}p|[248]k)\b/i)?.[0]?.toLowerCase();
    const sizeNote = askedSize && r.setting && r.setting.toLowerCase() !== askedSize ? ` You asked ${askedSize}; this call makes ${r.size ?? r.setting}.` : '';
    const big = isBigJob(r.usd) ? ` Over ${sayUsd(ASK_OVER_USD)}, so the card asks before it runs.` : '';
    const nextArgs = r.cellId ? { ...call.args, [pinArg(call.tool)]: r.cellId } : call.args;
    // H-RUN-91: a REAL call (tool + args) → the app puts THIS call's pay card up right after this answer (ad-loop
    // quoteCardCall), waiting for the director's click. A rate question (job + quantity) has no real call to card.
    const next = call.real
        ? `The pay card for this exact call is going up now, waiting for the director's click — do NOT call ${call.tool} yourself.`
        : `To show the director the pay card (or to make it), call lookUpPrice again with tool "${call.tool}" + the REAL args (the words, the shot, the length) — that puts the card up, waiting for the click; a price said in chat is not the card.`;
    return {
        ok: true,
        message:
            `${r.line}${example}.${sizeNote}${big} ${CARD_LINE_MARK} — say this engine, provider, size, length and price exactly ` +
            `(it is the price, not an estimate; a character count is the card's, never your own count). ${next} Recent spend — ${hist}.${warn ? ` ${warn.line}` : ''}`,
        data: {
            ...(call.real ? { card: true } : {}),
            model, line: r.line, tool: call.tool, cellId: r.cellId, engine: r.engine, size: r.size, seconds: r.seconds, costUsd: r.usd,
            ...(r.usd != null && call.tool === 'generateImage' ? { price: (await import('@/lib/image-tools/picture-cell')).pictureUsd(r.usd), generateImage: nextArgs } : {}),
            call: { tool: call.tool, args: nextArgs },
            history: history.ok ? history.costs : null,
            ...(warn ? { priceMismatch: { listUsd: r.usd, recentUsd: warn.recent } } : {}),
        },
    };
}


/**
 * The price list vs what the runs REALLY cost (one Usage event = one run). More than 2x apart either way →
 * a plain warning naming both, and the HIGHER one to trust — never hidden. Only for per-run comparable jobs
 * (a picture); a seconds-billed job's runs differ in length, so their totals can't be compared to a unit.
 */
export function spendMismatch(listUsd: number, recent: readonly number[]): { line: string; recent: number } | null {
    const paid = recent.filter((c) => Number.isFinite(c) && c > 0);
    if (!paid.length || !(listUsd > 0)) return null;
    const hi = Math.max(...paid);
    const lo = Math.min(...paid);
    if (hi > 2 * listUsd) {
        return { recent: hi, line: `⚠️ Your last runs cost up to ${usd(hi)} each — the price list says ${usd(listUsd)}; trust the higher until checked.` };
    }
    if (lo * 2 < listUsd) {
        return { recent: lo, line: `⚠️ Your last runs cost ${usd(lo)} each — the price list says ${usd(listUsd)}; trust the higher (${usd(listUsd)}) until checked.` };
    }
    return null;
}
