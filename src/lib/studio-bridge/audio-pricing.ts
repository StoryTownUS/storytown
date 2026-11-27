/* ═══════════════════════════════════════════════════════════════
   Centralized AUDIO Pricing — the ONE price table for voice / SFX / music.

   Mirrors `video-pricing.ts`: rates are the provider's own list price (no
   aggregator markup), VERIFIED against the provider's official page, and
   carry the source URL + the date read. Import this — never re-declare a
   rate in a router, manifest, or feature file (the AD budget reads THIS
   table so the price the AD shows is the price the run bills).

   Used by:
     - src/lib/ai/audio-router.ts      (the REAL billed cost on each result)
     - src/lib/assistant-director/ad-budget.ts (the PRE-RUN estimate)

   BASIS DIFFERS PER MODEL (that is the whole point of the table):
     - 'per-minute-up'  → $/minute, output length ROUNDED UP to a whole minute
                          (fal ElevenLabs Music: a 10 s cue bills as 1 minute).
     - 'per-second'     → $/second of generated audio.
     - 'per-1k-chars'   → $/1,000 input characters (TTS).
     - 'per-request'    → flat $ per generation, any length (Stable Audio 2.5).

   Import: import { audioCostUsd, AUDIO_PRICING } from '../audio-pricing';
   ═══════════════════════════════════════════════════════════════ */

import { retiredPick } from './retired-models';

export type AudioPriceBasis = 'per-minute-up' | 'per-second' | 'per-1k-chars' | 'per-request';

export interface AudioRate {
    /** The unit price, in USD, for the model's `basis`. */
    rate: number;
    /** How the request is metered — see AudioPriceBasis. */
    basis: AudioPriceBasis;
    /** Official pricing page URL (for human verification). */
    pricingUrl: string;
    /** YYYY-MM-DD when last verified against the official page. */
    verifiedDate: string;
    /** If true, rate is verified against the official pricing page. */
    verified: boolean;
    /** What one `rate` unit buys, in plain words (shown in the UI/tests). */
    note?: string;
}

/**
 * Single source of truth for audio generation pricing.
 * Keyed by a STABLE pricing id (NOT the router provider key — the router maps
 * its provider key to one of these, and so does the AD estimator, so the two
 * can never drift apart into two tables).
 *
 * ⚠ Every rate below was read off the provider's OWN page on `verifiedDate`.
 *   Do not invent a rate; an unknown model stays absent → the caller returns
 *   null and the AD ASKS ("no clear price yet") rather than guessing.
 */
export const AUDIO_PRICING: Record<string, AudioRate> = {
    // ── ElevenLabs Music (via fal.ai) (VERIFIED ✅ 2026-10-23) ──
    // fal's own page: "Your request will cost $0.6 per output audio minute. The audio
    // will be rounded up to the closest minute. For instance, a generation with 30
    // seconds output will be billed as 1 minute." → a 10 s cue bills as 1 min = $0.60.
    'elevenlabs-music-fal': {
        rate: 0.6,
        basis: 'per-minute-up',
        pricingUrl: 'https://fal.ai/models/fal-ai/elevenlabs/music',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$0.60 / output audio minute (rounded UP to the closest minute)',
    },

    // ── Stable Audio 2.5 (via fal.ai) (VERIFIED ✅ 2026-10-23) ──
    // fal's own page: "Your request will cost $0.2 per audio." — FLAT per generation,
    // any length up to 190 s (e.g. a 2 s click and a 190 s bed both cost $0.20).
    'stable-audio-25-fal': {
        rate: 0.2,
        basis: 'per-request',
        pricingUrl: 'https://fal.ai/models/fal-ai/stable-audio-25/text-to-audio',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$0.20 per audio (flat per generation)',
    },

    // ── ElevenLabs Eleven v3 TTS (via fal.ai) (VERIFIED ✅ 2026-10-23) ──
    // fal's own page: "Your request will cost $0.1 per 1000 characters."
    'elevenlabs-v3-fal': {
        rate: 0.1,
        basis: 'per-1k-chars',
        pricingUrl: 'https://fal.ai/models/fal-ai/elevenlabs/tts/eleven-v3',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$0.10 / 1,000 input characters',
    },

    // ── ElevenLabs Sound Effects v2 (via fal.ai) (VERIFIED ✅ 2026-10-23) ──
    // fal's own page: "Your request will cost $0.002 per second."
    'elevenlabs-sfx-v2-fal': {
        rate: 0.002,
        basis: 'per-second',
        pricingUrl: 'https://fal.ai/models/fal-ai/elevenlabs/sound-effects/v2',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$0.002 / second of generated effect',
    },

    // ── SFX v3 (ElevenLabs, via fal.ai) (VERIFIED ✅ 2026-11-24, RETIRED-MODELS-SWAP) ──
    // fal's own page: "Your request will cost $0.002 per second."
    'elevenlabs-sfx-v3-fal': {
        rate: 0.002,
        basis: 'per-second',
        pricingUrl: 'https://fal.ai/models/fal-ai/elevenlabs/sound-effects/v3',
        verifiedDate: '2026-11-24',
        verified: true,
        note: '$0.002 / second of generated effect',
    },

    // ── CassetteAI Sound Effects (via fal.ai) (VERIFIED ✅ 2026-11-07, BRIDGE grid-price-gaps) ──
    // fal's own page (https://fal.ai/models/cassetteai/sound-effects-generator): "Your request
    // will cost $0.01 per generations." — FLAT per generation, any length up to 30 s.
    'cassette-sfx-fal': {
        rate: 0.01,
        basis: 'per-request',
        pricingUrl: 'https://fal.ai/models/cassetteai/sound-effects-generator',
        verifiedDate: '2026-11-07',
        verified: true,
        note: '$0.01 per generation (flat, up to 30 s)',
    },

    // ── ElevenLabs Eleven v4 TTS (via fal.ai) (VERIFIED ✅ 2026-11-06, BRIDGE-E2) ──
    // fal's own page (https://fal.ai/models/elevenlabs/tts/eleven-v4): "Your request
    // will cost $0.08 per 1000 character." Confirmed registered endpoint schema at
    // https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/elevenlabs/tts/eleven-v4
    // (the manifest's `fal-ai/` prefixed path — fal also serves the bare
    // `elevenlabs/tts/eleven-v4` alias, same schema, same price).
    'elevenlabs-v4-fal': {
        rate: 0.08,
        basis: 'per-1k-chars',
        pricingUrl: 'https://fal.ai/models/elevenlabs/tts/eleven-v4',
        verifiedDate: '2026-11-06',
        verified: true,
        note: '$0.08 / 1,000 input characters',
    },

    // ── MiniMax T2A speech-02-hd (direct api.minimax.chat) (VERIFIED ✅ 2026-10-23) ──
    // MiniMax official pricing overview, "Text-to-Speech (TTS)": speech-02-hd =
    // $100 / M characters (speech-02-turbo = $60 / M). fal's mirror of the same
    // model (fal-ai/minimax/speech-02-hd) also quotes $0.1 per 1000 characters.
    'minimax-speech-02-hd': {
        rate: 0.1,
        basis: 'per-1k-chars',
        pricingUrl: 'https://platform.minimax.io/docs/pricing/overview',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$100 / M characters (speech-02-hd) = $0.10 / 1,000 characters',
    },

    // ── ElevenLabs direct (api.elevenlabs.io) — TTS ── (VERIFIED ✅ 2026-11-11, SOUND-GRID)
    // https://elevenlabs.io/pricing/api, Text to Speech "Price per 1K characters": v4 $0.08,
    // v4 Turbo $0.04, v3 $0.08, v2 Multilingual $0.08, Flash / Turbo $0.04 (read 2026-11-11;
    // v3 was $0.10 on 2026-10-23). The elevenlabs manifest bills from THESE rows too.
    'elevenlabs-v3-direct': {
        rate: 0.08,
        basis: 'per-1k-chars',
        pricingUrl: 'https://elevenlabs.io/pricing/api',
        verifiedDate: '2026-11-11',
        verified: true,
        note: '$0.08 / 1,000 input characters (Eleven v3, API)',
    },
    'elevenlabs-v4-direct': {
        rate: 0.08, basis: 'per-1k-chars', pricingUrl: 'https://elevenlabs.io/pricing/api', verifiedDate: '2026-11-11', verified: true,
        note: '$0.08 / 1,000 input characters (Eleven v4, API)',
    },
    'elevenlabs-v4-turbo-direct': {
        rate: 0.04, basis: 'per-1k-chars', pricingUrl: 'https://elevenlabs.io/pricing/api', verifiedDate: '2026-11-11', verified: true,
        note: '$0.04 / 1,000 input characters (Eleven v4 Turbo, API)',
    },
    'elevenlabs-multilingual-v2-direct': {
        rate: 0.08, basis: 'per-1k-chars', pricingUrl: 'https://elevenlabs.io/pricing/api', verifiedDate: '2026-11-11', verified: true,
        note: '$0.08 / 1,000 input characters (v2 Multilingual, API)',
    },
    'elevenlabs-flash-turbo-direct': {
        rate: 0.04, basis: 'per-1k-chars', pricingUrl: 'https://elevenlabs.io/pricing/api', verifiedDate: '2026-11-11', verified: true,
        note: '$0.04 / 1,000 input characters (Flash / Turbo v2.5, API)',
    },
    // Voice Changer (speech-to-speech): "$0.12 Price per minute" (same page, 2026-11-11). The page
    // doesn't say how a part-minute bills → priced per STARTED minute (never an under-quote).
    'elevenlabs-sts-direct': {
        rate: 0.12, basis: 'per-minute-up', pricingUrl: 'https://elevenlabs.io/pricing/api', verifiedDate: '2026-11-11', verified: true,
        note: '$0.12 / started minute of audio (Voice Changer, API)',
    },

    // ── Lip-sync on a fal key (VERIFIED ✅ 2026-11-11, SOUND-GRID) ──
    // https://fal.ai/models/fal-ai/sync-lipsync/v2/llms.txt: "Your request will cost $3 per minute of video"
    // → $0.05 per second of the made video (= the audio's length; `sync_mode` default cut_off).
    'sync-lipsync-v2-fal': {
        rate: 0.05, basis: 'per-second', pricingUrl: 'https://fal.ai/models/fal-ai/sync-lipsync/v2', verifiedDate: '2026-11-11', verified: true,
        note: '$3 / minute of video = $0.05 / second',
    },
    // https://fal.ai/models/minimax/h3-max/lip-sync/image-to-video/llms.txt: "Video costs $0.05 per second at
    // 480p, $0.08 per second at 768p, $0.16 per second at 1080p, and $0.32 per second at 2K." Output = audio length.
    'minimax-h3-max-lipsync-480p': { rate: 0.05, basis: 'per-second', pricingUrl: 'https://fal.ai/models/minimax/h3-max/lip-sync/image-to-video', verifiedDate: '2026-11-11', verified: true, note: '$0.05 / second at 480p' },
    'minimax-h3-max-lipsync-768p': { rate: 0.08, basis: 'per-second', pricingUrl: 'https://fal.ai/models/minimax/h3-max/lip-sync/image-to-video', verifiedDate: '2026-11-11', verified: true, note: '$0.08 / second at 768p' },
    'minimax-h3-max-lipsync-1080p': { rate: 0.16, basis: 'per-second', pricingUrl: 'https://fal.ai/models/minimax/h3-max/lip-sync/image-to-video', verifiedDate: '2026-11-11', verified: true, note: '$0.16 / second at 1080p' },
    // Hedra Character-3: hedra.com/pricing + /develop/models + the v3 quickstart publish NO per-second rate
    // (read 2026-11-11) → absent, never $0. LivePortrait (fal) says "$0 per compute seconds" → not a real price → absent.

    // ── ElevenLabs Sound Effects v2 direct (api.elevenlabs.io) (VERIFIED ✅ 2026-10-23) ──
    // ElevenLabs sound-generation is billed per SECOND of generated audio, same rate the
    // fal mirror quotes ($0.002/s). Source: elevenlabs.io/pricing/api.
    'elevenlabs-sfx-v2-direct': {
        rate: 0.002,
        basis: 'per-second',
        pricingUrl: 'https://elevenlabs.io/pricing/api',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$0.002 / second of generated effect (ElevenLabs direct)',
    },

    // ── SFX v3 direct (api.elevenlabs.io, eleven_text_to_sound_v3) (VERIFIED ✅ 2026-11-24, RETIRED-MODELS-SWAP) ──
    // elevenlabs.io/pricing/api: "Sound Effects / Audio Generation / $0.12 / Price per minute" — one Sound Effects
    // price for every model (no per-model split) → $0.002 / second.
    'elevenlabs-sfx-v3-direct': {
        rate: 0.002,
        basis: 'per-second',
        pricingUrl: 'https://elevenlabs.io/pricing/api',
        verifiedDate: '2026-11-24',
        verified: true,
        note: '$0.002 / second of generated effect (ElevenLabs direct, $0.12 / minute)',
    },

    // ── ElevenLabs Music direct (api.elevenlabs.io) (VERIFIED ✅ 2026-10-23) ──
    // ElevenLabs Music (music_v2_5) bills per MINUTE of generated music, rounded up —
    // the same rule as the fal mirror. $0.15 / minute (ElevenLabs pricing page).
    'elevenlabs-music-direct': {
        rate: 0.15,
        basis: 'per-minute-up',
        pricingUrl: 'https://elevenlabs.io/pricing/api',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$0.15 / output music minute (rounded UP to the closest minute)',
    },

    // ── OpenAI TTS (direct, api.openai.com) (VERIFIED ✅ 2026-10-23) ──
    // platform.openai.com/docs/guides/text-to-speech: tts-1 = $15 / 1M chars,
    // tts-1-hd = $30 / 1M chars.
    'openai-tts-1': {
        rate: 0.015,
        basis: 'per-1k-chars',
        pricingUrl: 'https://platform.openai.com/docs/guides/text-to-speech',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$15 / M characters (tts-1) = $0.015 / 1,000 characters',
    },
    'openai-tts-1-hd': {
        rate: 0.03,
        basis: 'per-1k-chars',
        // GRID-GAPS re-read: developers.openai.com/api/docs/pricing "tts-1-hd | Text | $30.00 / 1M characters".
        pricingUrl: 'https://developers.openai.com/api/docs/pricing',
        verifiedDate: '2026-11-11',
        verified: true,
        note: '$30 / M characters (tts-1-hd) = $0.03 / 1,000 characters',
    },

    // ── Stability AI audio (direct, api.stability.ai) (VERIFIED ✅ 2026-10-23) ──
    // platform.stability.ai/pricing: API usage is credit-based, "1 credit = $0.01".
    // Stable Audio 2.5 (and the legacy `/v2beta/audio/generate` endpoint the router
    // calls, which is Stable Audio 2.0) bills a FLAT 20 credits per successful
    // generation → $0.20 flat, any length. The router's music/SFX paths share this.
    'stability-audio-2': {
        rate: 0.2,
        basis: 'per-request',
        pricingUrl: 'https://platform.stability.ai/pricing',
        verifiedDate: '2026-10-23',
        verified: true,
        note: '$0.20 per generation (20 credits × $0.01, flat any length)',
    },

    // ── Local GPU (ComfyUI / LTX text-to-audio) (VERIFIED ✅ 2026-10-23) ──
    // Runs on the user's OWN machine — $0, no key, no server. The AD may say "free".
    /* GRID-GAPS (2026-11-11): the maker's own doors back on the grid (manifests/sound-direct.ts). */
    // https://docs.stability.ai/pricing (platform.stability.ai/pricing redirects there): "Stable Audio 2.5: 8 credits",
    // "1 credit = $0.01" — flat per generation, any length up to 190 s.
    'stability-audio-25-direct': {
        rate: 0.08, basis: 'per-request', pricingUrl: 'https://docs.stability.ai/pricing', verifiedDate: '2026-11-11', verified: true,
        note: '$0.08 per generation (8 credits × $0.01), any length up to 190 s',
    },
    // https://platform.minimax.io/docs/guides/pricing: speech-2.8-hd $100 / M characters, speech-2.8-turbo $60 / M.
    'minimax-speech-28-hd': {
        rate: 0.1, basis: 'per-1k-chars', pricingUrl: 'https://platform.minimax.io/docs/guides/pricing', verifiedDate: '2026-11-11', verified: true,
        note: '$100 / M characters (speech-2.8-hd) = $0.10 / 1,000 characters',
    },
    'minimax-speech-28-turbo': {
        rate: 0.06, basis: 'per-1k-chars', pricingUrl: 'https://platform.minimax.io/docs/guides/pricing', verifiedDate: '2026-11-11', verified: true,
        note: '$60 / M characters (speech-2.8-turbo) = $0.06 / 1,000 characters',
    },

    'local-comfyui': {
        rate: 0,
        basis: 'per-second',
        pricingUrl: 'https://github.com/comfyanonymous/ComfyUI',
        verifiedDate: '2026-10-23',
        verified: true,
        note: 'local render on your own GPU — $0',
    },
};

/** What a caller knows about the request it is about to price. */
export interface AudioCostInput {
    /** Generated/requested audio length in seconds (music, SFX). */
    seconds?: number;
    /** Input characters (TTS). */
    characters?: number;
}

/**
 * Compute the USD cost of one audio generation.
 *
 * @param pricingId  Key into AUDIO_PRICING (e.g. 'elevenlabs-music-fal')
 * @param input      What is known about the request (seconds and/or characters)
 * @returns Cost in USD, rounded to 4 dp, or `null` when the model is not in the
 *          table or the metering basis has no quantity to bill (the AD then
 *          treats the price as UNKNOWN and asks — never a silent $0).
 */
export function audioCostUsd(pricingId: string, input: AudioCostInput): number | null {
    const entry = AUDIO_PRICING[pricingId];
    if (!entry) return null;

    switch (entry.basis) {
        case 'per-request':
            return +entry.rate.toFixed(4);

        case 'per-second': {
            const sec = Number(input.seconds);
            if (!Number.isFinite(sec) || sec <= 0) return null;
            return +(entry.rate * sec).toFixed(4);
        }

        case 'per-minute-up': {
            const sec = Number(input.seconds);
            if (!Number.isFinite(sec) || sec <= 0) return null;
            // fal rounds the OUTPUT length UP to the closest whole minute.
            const minutes = Math.max(1, Math.ceil(sec / 60));
            return +(entry.rate * minutes).toFixed(4);
        }

        case 'per-1k-chars': {
            const chars = Number(input.characters);
            if (!Number.isFinite(chars) || chars <= 0) return null;
            return +((chars / 1000) * entry.rate).toFixed(4);
        }

        default:
            return null;
    }
}

/**
 * Format an audio cost for display, marking unverified rates with a "~ est.".
 */
export function formatAudioCostDisplay(pricingId: string, cost: number): string {
    const entry = AUDIO_PRICING[pricingId];
    const prefix = entry && !entry.verified ? '~' : '';
    const suffix = entry && !entry.verified ? ' est.' : '';
    return `${prefix}$${cost.toFixed(2)}${suffix}`;
}

/* ═══════════════════════════════════════════════════════════════
   Sound SHOT → audio engine → pricing id  (the PRE-RUN resolution door)

   The AD budget must price a sound shot (voice / music / SFX) BEFORE it
   runs, exactly as it prices a video shot. A sound SHOT carries a Muybridge
   `modelPick` (`manifestId|modelId`, from the card's Model menu) — the SAME
   pick the runner honours (`use-segment-runner.runSound` → `effectivePick`),
   which is the capability-map's own row, NOT the Studio Bridge/legacy router
   provider key. So the mapping shot-pick → pricing id lives HERE, next to the
   table, in ONE place — never a second table in a feature file.

   Returns null when the pick names no engine we have a verified price for:
   the caller then leaves the price UNKNOWN and the AD asks ("no clear price
   yet") — never a guessed number.
   ═══════════════════════════════════════════════════════════════ */

/** Keys are capability-map `manifestId|modelId` (the shot's `modelPick`). */
export const AUDIO_SHOT_PRICING: Record<string, { pricingId: string; basis: 'chars' | 'seconds'; byResolution?: Record<string, string> }> = {
    // Voice (text-to-speech) — billed per input character.
    'elevenlabs|eleven_v3': { pricingId: 'elevenlabs-v3-direct', basis: 'chars' },
    'elevenlabs|eleven_v4': { pricingId: 'elevenlabs-v4-direct', basis: 'chars' },
    'elevenlabs|eleven_v4_turbo': { pricingId: 'elevenlabs-v4-turbo-direct', basis: 'chars' },
    'elevenlabs|eleven_multilingual_v2': { pricingId: 'elevenlabs-multilingual-v2-direct', basis: 'chars' },
    'elevenlabs|eleven_flash_v2_5': { pricingId: 'elevenlabs-flash-turbo-direct', basis: 'chars' },
    // RETIRED-MODELS-SWAP: 'elevenlabs|eleven_turbo_v2_5' is gone — a saved Turbo pick prices as Flash v2.5 (retiredPick below).
    'fal-elevenlabs-v4|fal-ai/elevenlabs/tts/eleven-v4': { pricingId: 'elevenlabs-v4-fal', basis: 'chars' },
    // Voice changer (speech-to-speech) — per started minute of the source audio.
    'elevenlabs|eleven_multilingual_sts_v2': { pricingId: 'elevenlabs-sts-direct', basis: 'seconds' },
    // MODEL-NAMES-DOCS (2026-11-24): the 'openai|tts-1' / 'openai-tts|tts-1(-hd)' keys are GONE on purpose — a saved TTS-1
    // pick now runs GPT-4o mini TTS (sound-cell DEPRECATED_PICKS), which OpenAI bills by tokens with no per-character
    // rate. Pricing the old pick at the old tts-1 rate would quote one model and run another → absent = the AD asks.
    'fal-elevenlabs-tts|fal-ai/elevenlabs/tts/eleven-v3': { pricingId: 'elevenlabs-v3-fal', basis: 'chars' },
    'minimax|speech-02-hd': { pricingId: 'minimax-speech-02-hd', basis: 'chars' },
    // GRID-GAPS: the grid cells on MiniMax's own key (manifests/sound-direct.ts).
    'minimax-tts|speech-2.8-hd': { pricingId: 'minimax-speech-28-hd', basis: 'chars' },
    'minimax-tts|speech-2.8-turbo': { pricingId: 'minimax-speech-28-turbo', basis: 'chars' },
    // Sound effect — billed per second of generated effect.
    // RETIRED-MODELS-SWAP (2026-11-24): sound effects run SFX v3 — a saved v2 pick is re-pointed to the v3 cell first
    // (retired-models.ts), so only the v3 cells are priced here.
    'elevenlabs|eleven_text_to_sound_v3': { pricingId: 'elevenlabs-sfx-v3-direct', basis: 'seconds' },
    'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v3': { pricingId: 'elevenlabs-sfx-v3-fal', basis: 'seconds' },
    'fal-cassette-sfx|cassetteai/sound-effects-generator': { pricingId: 'cassette-sfx-fal', basis: 'seconds' },
    // Music — ElevenLabs Music on fal bills per MINUTE (rounded up); Stable Audio is flat per request.
    'elevenlabs|music_v2_5': { pricingId: 'elevenlabs-music-direct', basis: 'seconds' },
    'fal-elevenlabs-music|fal-ai/elevenlabs/music': { pricingId: 'elevenlabs-music-fal', basis: 'seconds' },
    'fal-stable-audio|fal-ai/stable-audio-25/text-to-audio': { pricingId: 'stable-audio-25-fal', basis: 'seconds' },
    // GRID-GAPS: Stable Audio 2.5 on Stability's own key — music AND sound effects, flat per generation.
    'stability-audio|stable-audio-2.5': { pricingId: 'stability-audio-25-direct', basis: 'seconds' },
    // Local GPU (ComfyUI) — $0, always priced.
    'comfyui|ltx-2.5-t2a-v1': { pricingId: 'local-comfyui', basis: 'seconds' },
    'comfyui|ltx-2.5-lipsync-v1': { pricingId: 'local-comfyui', basis: 'seconds' },
    // Lip-sync — per second of the made video (= the voice's real length, measured before the run).
    'lipsync-router:sync-labs|fal-ai/sync-lipsync/v2': { pricingId: 'sync-lipsync-v2-fal', basis: 'seconds' },
    // MiniMax H3 Max: the rate depends on the size sent → `resolution` picks the row (default 768p, fal's default).
    'lipsync-router:minimax-h3-max-lipsync|minimax/h3-max/lip-sync/image-to-video': { pricingId: 'minimax-h3-max-lipsync-768p', basis: 'seconds', byResolution: { '480p': 'minimax-h3-max-lipsync-480p', '720p': 'minimax-h3-max-lipsync-768p', '768p': 'minimax-h3-max-lipsync-768p', '1080p': 'minimax-h3-max-lipsync-1080p' } },
};

/** What the caller knows about the shot it is about to price. */
export interface SoundShotCostInput {
    /** The shot's own `modelPick` (`manifestId|modelId`) — identity, never a position. */
    modelPick?: string;
    /** The shot's own length in seconds (music / SFX meter on this). */
    seconds?: number;
    /** The words to speak (voice meters on this — the shot's prompt length). */
    characters?: number;
    /** The size sent (lip-sync: MiniMax H3 Max bills per second BY size). */
    resolution?: string;
}

/**
 * Price a sound SHOT before it runs: resolve its `modelPick` → pricing id through
 * the ONE map above, then compute the cost with the ONE `audioCostUsd`. Returns
 * null when the pick is unknown (unknown engine → the AD ASKS) or when the shot
 * did not state the quantity the engine bills on (e.g. a voice shot with no words
 * yet) — never a silent $0 from a guess.
 */
export function soundShotCostUsd(shot: SoundShotCostInput): number | null {
    const raw = String(shot.modelPick ?? '').trim().replace(/^gpu:[^|]*\|/, '');
    if (!raw) return null;
    const pick = retiredPick(raw)?.to ?? raw; // RETIRED-MODELS-SWAP: a saved retired pick is priced as the model that runs
    const entry = AUDIO_SHOT_PRICING[pick];
    if (!entry) return null;
    const pricingId = entry.byResolution ? entry.byResolution[String(shot.resolution ?? '').toLowerCase()] ?? (shot.resolution ? null : entry.pricingId) : entry.pricingId;
    if (!pricingId) return null; // a size this engine has no published rate for → unknown, never a guess
    return audioCostUsd(pricingId, entry.basis === 'chars'
        ? { characters: shot.characters }
        : { seconds: shot.seconds });
}

/* ═══════════════════════════════════════════════════════════════
   ROUTER PROVIDER KEY → pricing id  (the "Best available" door)

   A sound shot on "Best available" has NO `modelPick`: the engine is
   chosen at run time by `src/lib/ai/audio-router.ts` from the user's key
   bag, in the router's own priority order. So the pre-run estimate must
   price the SAME provider the router WOULD pick — never a guessed default.
   The router's selection is `bestAudioProviderFor(job, keyBag)` (ONE
   function, ONE priority list — see audio-router.ts); its return value is
   a ROUTER PROVIDER KEY (e.g. 'fal-elevenlabs-music'), which this map
   turns into the ONE `AUDIO_PRICING` id so the estimate and the bill agree.

   Keys are the router tables' provider keys. A provider we have no verified
   rate for is deliberately ABSENT → the caller leaves the price UNKNOWN and
   the AD asks, never a guessed number (suno-wrapper / CassetteAI on fal are
   third-party resellers with no single official rate).
   ═══════════════════════════════════════════════════════════════ */

/** Router provider key → AUDIO_PRICING id, plus what the engine bills on. */
export const AUDIO_PROVIDER_PRICING: Record<string, { pricingId: string; basis: 'chars' | 'seconds' }> = {
    // Voice (text-to-speech) — per input character.
    // 'openai-tts' — runs GPT-4o mini TTS (token-billed, no per-character rate) → absent → the AD asks.
    'elevenlabs-tts': { pricingId: 'elevenlabs-v3-direct', basis: 'chars' },
    'minimax-tts': { pricingId: 'minimax-speech-28-hd', basis: 'chars' },   // GRID-GAPS: the grid cell runs speech-2.8-hd
    'fal-elevenlabs-tts': { pricingId: 'elevenlabs-v3-fal', basis: 'chars' },
    'fal-elevenlabs-v4': { pricingId: 'elevenlabs-v4-fal', basis: 'chars' },
    // SFX (text-to-sfx) — per second of generated effect.
    'elevenlabs-sfx': { pricingId: 'elevenlabs-sfx-v3-direct', basis: 'seconds' },
    'stability-audio': { pricingId: 'stability-audio-25-direct', basis: 'seconds' }, // GRID-GAPS: Stable Audio 2.5, flat per request
    'fal-elevenlabs-sfx': { pricingId: 'elevenlabs-sfx-v3-fal', basis: 'seconds' },
    // 'fal-sfx' (CassetteAI on fal) — no official single rate → absent → the AD asks.
    // Music (text-to-music).
    'stability-music': { pricingId: 'stability-audio-25-direct', basis: 'seconds' }, // GRID-GAPS: Stable Audio 2.5, flat per request
    // 'suno-wrapper' — third-party Suno reseller, no single official rate → absent.
    'fal-elevenlabs-music': { pricingId: 'elevenlabs-music-fal', basis: 'seconds' },
    'fal-stable-audio': { pricingId: 'stable-audio-25-fal', basis: 'seconds' },
    // Local GPU — $0, always priced.
    'comfyui': { pricingId: 'local-comfyui', basis: 'seconds' },
};

/**
 * Price a router-selected audio provider before it runs. Feed it the provider
 * key `bestAudioProviderFor(job, keyBag)` returned (the engine the router would
 * really pick); it resolves that key through `AUDIO_PROVIDER_PRICING` and prices
 * it with the ONE `audioCostUsd`. Returns null when the provider is unknown to the
 * table or the quantity the engine bills on is not known yet (→ the AD ASKS).
 */
export function audioProviderCostUsd(providerKey: string, input: AudioCostInput): number | null {
    const key = String(providerKey ?? '').trim();
    if (!key) return null;
    const entry = AUDIO_PROVIDER_PRICING[key];
    if (!entry) return null;
    return audioCostUsd(entry.pricingId, entry.basis === 'chars'
        ? { characters: input.characters }
        : { seconds: input.seconds });
}
