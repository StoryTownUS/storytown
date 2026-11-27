/* ═══════════════════════════════════════════════════════════════
   Story Town — Audio Router (Voice + SFX + Music)
   Provider-agnostic audio generation routing.
   Three sub-routers: Voice, SFX, Music.
   ═══════════════════════════════════════════════════════════════ */

import type { MakerChoices } from '@/lib/maker-settings';
import type { MadeWith } from '@/lib/maker-readback';
import { KeyBag, resolveKey } from './key-bag';
import { createComfyUIExecute } from './comfyui-loader';
import { pollUntilDone } from './provider-utils';
// THE ONE audio price table (src/lib/studio-bridge/audio-pricing.ts) — the SAME table the
// AD budget estimates from, so the billed cost and the pre-run estimate can never drift.
// Rates are the provider's own list price, read off its page (URL + date in that file).
import { audioCostUsd } from '@/lib/studio-bridge/audio-pricing';
// BRIDGE-E2 (2026-11-06): Eleven v4 (via fal) runs THROUGH its Studio Bridge manifest
// (manifests/fal-elevenlabs-v4.ts) via executeManifest() — never a second copy of the
// fal HTTP/queue call. Mirrors the Higgsfield pattern in perf-transfer-router.ts: the
// manifest is still `wireVerified:false`, so route() (which filters to verified
// manifests) would skip it — this direct executeManifest() call is the sanctioned way
// to reach an unverified manifest when the director/AD names it explicitly.
import { executeManifest } from '@/lib/studio-bridge/routing';
import { getProviderById } from '@/lib/studio-bridge/registry';
import type { AudioGenerationRequest as BridgeAudioRequest } from '@/lib/studio-bridge/types';
import { soundCell, soundOptions, soundJobOf, truthFromKeyBag, type SoundAmount, type SoundCell, type SoundJob, type SoundSend } from '@/lib/studio-bridge/sound-cell';


/* ─── Sound on a fal key runs THROUGH the Studio Bridge (Bridge step 4, Axon 2026-11-06) ───
   The fal engines live in manifests/fal-audio.ts; this router keeps only the ONE selection rule
   (priority + key bag, shared with the AD's pre-run estimate) and hands the job to the Bridge's
   own executor — never a second copy of the fal queue code. Loud on every failure. */
function mustGet(manifestId: string) {
    const manifest = getProviderById(manifestId);
    if (!manifest) throw new Error(`${manifestId} is not registered in the Studio Bridge.`);
    return manifest;
}
async function viaBridge(manifestId: string, sbReq: BridgeAudioRequest, apiKey: string) {
    const result = await executeManifest(mustGet(manifestId), sbReq, { FAL_KEY: apiKey });
    if (!result.outputUrl) throw new Error(`${manifestId} returned no audio`);
    return result;
}


/* ─── Exact-model rule for sound (Bridge S4 → SOUND-GRID 2026-11-11) ───
   The picked cell runs, or fails loudly naming it. The pick → cell rule (and "best available") is the
   sound decider (studio-bridge/sound-cell.ts `soundCell`); the old per-router pick + same-model-door
   swap + try-next loops are gone (runSoundCell below). */

// ════════════════════════════════════════════════════════════════
//  VOICE ROUTER
// ════════════════════════════════════════════════════════════════

export type VoiceCapability = 'text-to-speech' | 'voice-clone';

export interface VoiceRequest {
    /** A GPU cell's maker-setting choices (makerChoicesOf at the route). */
    makerSettings?: MakerChoices;
    capability: VoiceCapability;
    text: string;
    voiceId?: string;            // provider-specific voice ID
    referenceAudio?: string;     // URL — for voice cloning
    speed?: number;              // 0.5–2.0
    language?: string;           // ISO code
    /** 2026-10-18: the engine the shot picked in Properties ('fal-elevenlabs-tts' | 'fal-elevenlabs-v4' | 'openai') — honoured, not overridden */
    preferredProvider?: string;
    /** ElevenLabs stability 0–1 (low = more emotion, high = steady) */
    stability?: number;
    /** Model override (OpenAI: the manifest's own model; old 'tts-1' / 'tts-1-hd' run GPT-4o mini TTS) */
    model?: string;
    /** SOUND-GRID: the grid cell the card priced — runs exactly, else a loud refusal. */
    cellId?: string;
}

export interface VoiceResult {
    /** GPU runs: what really ran (maker-readback), for the take's record and the AD. */
    madeWith?: MadeWith;
    /** The engine's words ("Eleven v3 voice · fal"). */
    provider: string;
    /** SOUND-GRID: the grid cell that ran + its door manifest + model (what the ledger records). */
    cellId?: string;
    providerId?: string;
    model?: string;
    /** The exact send that was priced and run. */
    send?: SoundSend;
    audioUrl: string;
    durationSec: number;
    cost: number | null;
}

interface VoiceProviderDef {
    capabilities: VoiceCapability[];
    priority: number;
    apiKeyEnvVar: string;
    execute: (req: VoiceRequest, apiKey: string) => Promise<VoiceResult>;
}

const VOICE_PROVIDERS: Record<string, VoiceProviderDef> = {
    'openai-tts': {
        capabilities: ['text-to-speech'],
        priority: 1,
        apiKeyEnvVar: 'OPENAI_API_KEY',
        execute: async (req, apiKey) => {
            // Through the Bridge (manifests/openai-tts.ts) — same model, voice and speed as before.
            const r = await executeManifest(mustGet('openai-tts'), {
                type: 'audio', capability: 'text-to-speech', prompt: req.text, text: req.text,
                voiceId: req.voiceId || 'alloy', voiceSettings: { speed: req.speed || 1.0 },
            } as BridgeAudioRequest, { OPENAI_API_KEY: apiKey }); // the manifest's own model (GPT-4o mini TTS)
            const estimatedDuration = (req.text.length / 5 / 150) * 60;
            // Token-billed, no per-character rate published (manifests/openai-tts.ts) → unknown, never a guessed number.
            return { provider: 'openai-tts', audioUrl: r.outputUrl!, durationSec: Math.round(estimatedDuration), cost: null };
        },
    },
    'elevenlabs-tts': {
        capabilities: ['text-to-speech', 'voice-clone'],
        priority: 2,
        apiKeyEnvVar: 'ELEVENLABS_API_KEY',
        execute: async (req, apiKey) => {
            if (req.capability === 'voice-clone' && req.referenceAudio) {
                req = { ...req, voiceId: await cloneElevenLabsVoice(req.referenceAudio, apiKey) };
            }
            // Through the Bridge (manifests/elevenlabs.ts) — same model and voice settings as before.
            const r = await executeManifest(mustGet('elevenlabs'), {
                type: 'audio', capability: 'text-to-speech', prompt: req.text, text: req.text,
                voiceId: req.voiceId || 'pNInz6obpgDQGcFmaJgB',
                voiceSettings: { stability: 0.5, similarityBoost: 0.75 },
                providerOptions: { model: 'eleven_multilingual_v2' },
            } as BridgeAudioRequest, { ELEVENLABS_API_KEY: apiKey });
            const estimatedDuration = (req.text.length / 5 / 150) * 60;
            return { provider: 'elevenlabs-tts', audioUrl: r.outputUrl!, durationSec: Math.round(estimatedDuration), cost: (req.text.length / 1000) * 0.18 };
        },
    },
    'minimax-tts': {
        capabilities: ['text-to-speech'],
        priority: 3,
        apiKeyEnvVar: 'MINIMAX_API_KEY',
        execute: async (req, apiKey) => {
            const res = await fetch('https://api.minimax.chat/v1/t2a_v2', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: 'speech-02-hd',
                    text: req.text,
                    voice_setting: { voice_id: req.voiceId || 'female-tianmei-jingpin', speed: req.speed || 1.0 },
                    audio_setting: { format: 'mp3', sample_rate: 32000 },
                }),
            });
            if (!res.ok) { const err = await res.text(); throw new Error(`MiniMax TTS error (${res.status}): ${err.slice(0, 300)}`); }
            const data = await res.json();
            if (data.base_resp?.status_code !== 0) throw new Error(`MiniMax TTS error: ${data.base_resp?.status_msg}`);
            const audioUrl = data.data?.audio ? `data:audio/mpeg;base64,${data.data.audio}` : data.data?.audio_url || '';
            const estimatedDuration = (req.text.length / 5 / 150) * 60;
            // speech-02-hd = $100/M chars (MiniMax official pricing, 2026-10-23) — priced on the
            // characters we actually send. See src/lib/studio-bridge/audio-pricing.ts.
            return { provider: 'minimax-tts', audioUrl, durationSec: Math.round(estimatedDuration), cost: audioCostUsd('minimax-speech-02-hd', { characters: req.text.length }) };
        },
    },
    'fal-elevenlabs-tts': {
        capabilities: ['text-to-speech'],
        priority: 4,   // after direct ElevenLabs / OpenAI / MiniMax keys, before ComfyUI
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const r = await viaBridge('fal-elevenlabs-v3', {
                type: 'audio', capability: 'text-to-speech', prompt: req.text, text: req.text,
                ...(req.voiceId && { voiceId: req.voiceId }),
                ...(req.language && { providerOptions: { languageCode: req.language } }),
                ...(req.stability != null && { voiceSettings: { stability: req.stability } }),
            }, apiKey);
            // Eleven v3 on fal = $0.10 / 1,000 characters (the ONE audio price table).
            return { provider: 'ElevenLabs v3 (fal)', audioUrl: r.outputUrl, durationSec: Math.round(req.text.length / 12.5), cost: r.cost };
        },
    },
    // BRIDGE-E2 (2026-11-06): Eleven v4, routed via its Studio Bridge manifest
    // (executeManifest, never a hand-rolled fal call). Priority 5 — AFTER
    // fal-elevenlabs-tts (v3 stays the "Best available" default for a fal key
    // until the owner says otherwise); still reachable whenever the director/AD
    // names it explicitly (preferredProvider intercept below, in routeVoice).
    'fal-elevenlabs-v4': {
        capabilities: ['text-to-speech'],
        priority: 5,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const manifest = getProviderById('fal-elevenlabs-v4');
            if (!manifest) throw new Error('Eleven v4 (via fal) manifest is not registered in the Studio Bridge.');
            const sbReq: BridgeAudioRequest = {
                type: 'audio',
                capability: 'text-to-speech',
                prompt: req.text,
                text: req.text,
                ...(req.voiceId && { voiceId: req.voiceId }),
                ...(req.language && { providerOptions: { languageCode: req.language } }),
                ...(req.stability != null && { voiceSettings: { stability: Math.max(0, Math.min(1, req.stability)) } }),
            };
            const result = await executeManifest(manifest, sbReq, { FAL_KEY: apiKey });
            if (!result.outputUrl) throw new Error('Eleven v4 (via fal) returned no audio URL');
            // $0.08 / 1,000 characters (fal model page, 2026-11-06) — the ONE audio
            // price table, never a flat 0/null (a silent $0 hides sound spend from the budget).
            return { provider: 'Eleven v4 (via fal)', audioUrl: result.outputUrl, durationSec: Math.round(req.text.length / 12.5), cost: audioCostUsd('elevenlabs-v4-fal', { characters: req.text.length }) };
        },
    },
    'comfyui': {
        capabilities: ['text-to-speech', 'voice-clone'],
        priority: 10,
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: createComfyUIExecute<VoiceRequest, VoiceResult>(
            (req) => req.capability,
            voiceRecipeInputs,
            (outputUrl, _type, _req) => ({ provider: 'comfyui', audioUrl: outputUrl, durationSec: 0, cost: null }),
        ),
    },
};

/** LTX T2A on your GPU (workflows/video-audio-t2a): the manifest's role is `prompt` (speech = the line quoted in it) and
 *  the length is ALWAYS sent (unsent = the recipe's 5 s). No measured length before a voice exists: the runner's
 *  estimate from the words (runSoundCell `secs`), never less than 1 s. Lock: maker-transparency-lock. */
export function voiceRecipeInputs(req: Pick<VoiceRequest, 'text'> & { durationSec?: number }): Record<string, string | number> {
    return { prompt: req.text, duration: Math.max(1, req.durationSec ?? Math.round((req.text ?? '').length / 12.5)) };
}
/** Sound effects on your GPU: `prompt` + the length, always (the recipe's own default is 5 s). */
export function sfxRecipeInputs(req: { prompt: string; durationSec?: number }): Record<string, string | number> {
    return { prompt: req.prompt, duration: req.durationSec || 5 };
}

export async function routeVoice(req: VoiceRequest, keyBag?: KeyBag): Promise<VoiceResult> {
    // SOUND-GRID: the ONE decider picks the cell (the card's cellId, else an old engine word, else best available);
    // that cell runs or fails loudly — no Studio-Bridge-then-legacy fallback, no try-next.
    const r = await runSoundCell('voice', req.cellId ?? req.preferredProvider, {
        characters: (req.text ?? '').length, clone: req.capability === 'voice-clone',
    }, { text: req.text, voiceId: req.voiceId, speed: req.speed, stability: req.stability, language: req.language, referenceAudio: req.referenceAudio, makerSettings: req.makerSettings }, keyBag);
    return { provider: r.cell.words, audioUrl: r.audioUrl, durationSec: r.durationSec, cost: r.cell.usd, cellId: r.cell.cellId, providerId: r.cell.provider, model: r.cell.model, send: r.cell.send, ...(r.madeWith ? { madeWith: r.madeWith } : {}) };
}

// ════════════════════════════════════════════════════════════════
//  SFX ROUTER
// ════════════════════════════════════════════════════════════════

export type SfxCapability = 'text-to-sfx';

export interface SfxRequest {
    /** A GPU cell's maker-setting choices (makerChoicesOf at the route). */
    makerSettings?: MakerChoices;
    capability: SfxCapability;
    prompt: string;              // e.g. "footsteps on gravel, slow pace"
    durationSec?: number;
    /** The engine the user picked. Exact-model rule: runs THAT model (any key door), never another. */
    preferredProvider?: string;
    /** SOUND-GRID: the grid cell the card priced — runs exactly, else a loud refusal. */
    cellId?: string;
}

export interface SfxResult {
    /** GPU runs: what really ran (maker-readback), for the take's record and the AD. */
    madeWith?: MadeWith;
    /** The engine's words ("Eleven v3 voice · fal"). */
    provider: string;
    /** SOUND-GRID: the grid cell that ran + its door manifest + model (what the ledger records). */
    cellId?: string;
    providerId?: string;
    model?: string;
    /** The exact send that was priced and run. */
    send?: SoundSend;
    audioUrl: string;
    durationSec: number;
    cost: number | null;
}

interface SfxProviderDef {
    capabilities: SfxCapability[];
    priority: number;
    apiKeyEnvVar: string;
    execute: (req: SfxRequest, apiKey: string) => Promise<SfxResult>;
}

const SFX_PROVIDERS: Record<string, SfxProviderDef> = {
    'elevenlabs-sfx': {
        capabilities: ['text-to-sfx'],
        priority: 1,
        apiKeyEnvVar: 'ELEVENLABS_API_KEY',
        execute: async (req, apiKey) => {
            // Through the Bridge (manifests/elevenlabs.ts sound-effects path).
            const r = await executeManifest(mustGet('elevenlabs'), {
                type: 'audio', capability: 'sound-effects', prompt: req.prompt, duration: req.durationSec || 5,
            } as BridgeAudioRequest, { ELEVENLABS_API_KEY: apiKey });
            return { provider: 'elevenlabs-sfx', audioUrl: r.outputUrl!, durationSec: req.durationSec || 5, cost: 0.10 };
        },
    },
    'stability-audio': {
        capabilities: ['text-to-sfx'],
        priority: 2,
        apiKeyEnvVar: 'STABILITY_API_KEY',
        execute: async (req, apiKey) => {
            const res = await fetch('https://api.stability.ai/v2beta/audio/generate', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
                body: JSON.stringify({ text_prompt: req.prompt, duration: req.durationSec || 5, output_format: 'mp3' }),
            });
            if (!res.ok) { const err = await res.text(); throw new Error(`Stability Audio error (${res.status}): ${err.slice(0, 300)}`); }
            const audioBuffer = await res.arrayBuffer();
            const b64 = Buffer.from(audioBuffer).toString('base64');
            return { provider: 'stability-audio', audioUrl: `data:audio/mpeg;base64,${b64}`, durationSec: req.durationSec || 5, cost: 0.02 };
        },
    },
    'comfyui': {
        capabilities: ['text-to-sfx'],
        priority: 10,
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: createComfyUIExecute<SfxRequest, SfxResult>(
            'text-to-sfx',
            sfxRecipeInputs,
            (outputUrl, _type, req) => ({ provider: 'comfyui', audioUrl: outputUrl, durationSec: req.durationSec ?? 5, cost: null }),
        ),
    },
    'fal-elevenlabs-sfx': {
        capabilities: ['text-to-sfx'],
        priority: 3,   // better than CassetteAI on the same fal key
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const r = await viaBridge('fal-elevenlabs-sfx', {
                type: 'audio', capability: 'sound-effects', prompt: req.prompt, ...(req.durationSec && { duration: req.durationSec }),
            }, apiKey);
            const dur = req.durationSec ? Math.max(0.5, Math.min(30, req.durationSec)) : 5; // SFX v3: 0.5–30 s (manifests/fal-audio.ts)
            return { provider: 'SFX v3 (fal)', audioUrl: r.outputUrl, durationSec: dur, cost: r.cost };
        },
    },
    'fal-sfx': {
        capabilities: ['text-to-sfx'],
        priority: 4,   // after direct elevenlabs(1)/stability(2), before comfyui(10)
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            // CassetteAI SFX on fal — through the Bridge (manifests/fal-audio.ts).
            const r = await viaBridge('fal-cassette-sfx', {
                type: 'audio', capability: 'sound-effects', prompt: req.prompt, duration: req.durationSec || 5,
            }, apiKey);
            return { provider: 'fal-sfx', audioUrl: r.outputUrl, durationSec: req.durationSec || 5, cost: 0.01 };
        },
    },
};

export async function routeSfx(req: SfxRequest, keyBag?: KeyBag): Promise<SfxResult> {
    const r = await runSoundCell('sfx', req.cellId ?? req.preferredProvider, { seconds: req.durationSec ?? 5 }, { prompt: req.prompt, makerSettings: req.makerSettings }, keyBag);
    return { provider: r.cell.words, audioUrl: r.audioUrl, durationSec: r.durationSec, cost: r.cell.usd, cellId: r.cell.cellId, providerId: r.cell.provider, model: r.cell.model, send: r.cell.send, ...(r.madeWith ? { madeWith: r.madeWith } : {}) };
}

// ════════════════════════════════════════════════════════════════
//  MUSIC ROUTER (stub — providers don't have stable public APIs yet)
// ════════════════════════════════════════════════════════════════

export type MusicCapability = 'text-to-music';

export interface MusicRequest {
    /** A GPU cell's maker-setting choices (makerChoicesOf at the route). */
    makerSettings?: MakerChoices;
    capability: MusicCapability;
    prompt: string;              // e.g. "suspenseful orchestral score, slow build"
    genre?: string;
    durationSec?: number;
    instrumental?: boolean;      // no vocals
    /** The engine the user picked. Exact-model rule: runs THAT model (any key door), never another. */
    preferredProvider?: string;
    /** SOUND-GRID: the grid cell the card priced — runs exactly, else a loud refusal. */
    cellId?: string;
}

export interface MusicResult {
    /** GPU runs: what really ran (maker-readback), for the take's record and the AD. */
    madeWith?: MadeWith;
    /** The engine's words ("Eleven v3 voice · fal"). */
    provider: string;
    /** SOUND-GRID: the grid cell that ran + its door manifest + model (what the ledger records). */
    cellId?: string;
    providerId?: string;
    model?: string;
    /** The exact send that was priced and run. */
    send?: SoundSend;
    audioUrl: string;
    durationSec: number;
    cost: number | null;
}

interface MusicProviderDef {
    capabilities: MusicCapability[];
    priority: number;
    apiKeyEnvVar: string;
    execute: (req: MusicRequest, apiKey: string) => Promise<MusicResult>;
}

const MUSIC_PROVIDERS: Record<string, MusicProviderDef> = {
    'stability-music': {
        capabilities: ['text-to-music'],
        priority: 1,
        apiKeyEnvVar: 'STABILITY_API_KEY',
        execute: async (req, apiKey) => {
            const res = await fetch('https://api.stability.ai/v2beta/audio/generate', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
                body: JSON.stringify({
                    text_prompt: `${req.genre ? req.genre + ' ' : ''}${req.prompt}${req.instrumental ? ', instrumental, no vocals' : ''}`,
                    duration: req.durationSec || 30,
                    output_format: 'mp3',
                }),
            });
            if (!res.ok) { const err = await res.text(); throw new Error(`Stability Music error (${res.status}): ${err.slice(0, 300)}`); }
            const audioBuffer = await res.arrayBuffer();
            const b64 = Buffer.from(audioBuffer).toString('base64');
            return { provider: 'stability-music', audioUrl: `data:audio/mpeg;base64,${b64}`, durationSec: req.durationSec || 30, cost: 0.05 };
        },
    },
    'suno-wrapper': {
        capabilities: ['text-to-music'],
        priority: 2,
        apiKeyEnvVar: 'SUNO_API_KEY',
        execute: async (req, apiKey) => {
            const res = await fetch('https://api.aimlapi.com/v2/generate/audio/suno-ai/clip', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ gpt_description_prompt: req.prompt, make_instrumental: req.instrumental ?? true }),
            });
            if (!res.ok) { const err = await res.text(); throw new Error(`Suno wrapper error (${res.status}): ${err.slice(0, 300)}`); }
            const data = await res.json();
            const jobId = data.id || data.clip_ids?.[0];
            if (!jobId) throw new Error('Suno wrapper returned no job ID');

            interface SunoResult { status: string; audio_url?: string; error?: string }
            const result = await pollUntilDone<SunoResult>(
                `https://api.aimlapi.com/v2/generate/audio/suno-ai/clip/${jobId}`,
                { Authorization: `Bearer ${apiKey}` },
                (d) => d.status === 'completed' || d.status === 'failed',
                (d) => d.audio_url,
                { intervalMs: 5000, maxAttempts: 60 },
            );
            if (result.status !== 'completed') throw new Error(`Suno failed: ${result.error}`);
            if (!result.audio_url) throw new Error('Suno returned no audio URL');
            return { provider: 'suno-wrapper', audioUrl: result.audio_url, durationSec: req.durationSec || 30, cost: 0.03 };
        },
    },
    'fal-elevenlabs-music': {
        capabilities: ['text-to-music'],
        priority: 3,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const secs = Math.max(3, Math.min(600, req.durationSec || 30));
            const r = await viaBridge('fal-elevenlabs-music', {
                type: 'audio', capability: 'music-generation', prompt: req.prompt, duration: req.durationSec || 30,
                providerOptions: { genre: req.genre, instrumental: req.instrumental ?? true },
            }, apiKey);
            // $0.60 per output minute, rounded UP (the ONE audio price table).
            return { provider: 'ElevenLabs Music (fal)', audioUrl: r.outputUrl, durationSec: secs, cost: r.cost };
        },
    },
    'fal-stable-audio': {
        capabilities: ['text-to-music'],
        priority: 4,   // cheaper fallback on the same fal key
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const secs = Math.max(1, Math.min(190, Math.round(req.durationSec || 30)));
            const r = await viaBridge('fal-stable-audio-25', {
                type: 'audio', capability: 'music-generation', prompt: req.prompt, duration: req.durationSec || 30,
                providerOptions: { genre: req.genre, instrumental: req.instrumental ?? true },
            }, apiKey);
            // $0.20 flat per generation (the ONE audio price table).
            return { provider: 'Stable Audio 2.5 (fal)', audioUrl: r.outputUrl, durationSec: secs, cost: r.cost };
        },
    },
    'comfyui': {
        capabilities: ['text-to-music'],
        priority: 10,
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: createComfyUIExecute<MusicRequest, MusicResult>(
            'text-to-music',
            (req) => ({ prompt: req.prompt, ...(req.genre && { genre: req.genre }), duration: req.durationSec || 30 }), // always sent
            (outputUrl, _type, req) => ({ provider: 'comfyui', audioUrl: outputUrl, durationSec: req.durationSec ?? 30, cost: null }),
        ),
    },
};

export async function routeMusic(req: MusicRequest, keyBag?: KeyBag): Promise<MusicResult> {
    const r = await runSoundCell('music', req.cellId ?? req.preferredProvider, { seconds: req.durationSec ?? 30 },
        { prompt: req.prompt, genre: req.genre, instrumental: req.instrumental, makerSettings: req.makerSettings }, keyBag);
    return { provider: r.cell.words, audioUrl: r.audioUrl, durationSec: r.durationSec, cost: r.cell.usd, cellId: r.cell.cellId, providerId: r.cell.provider, model: r.cell.model, send: r.cell.send, ...(r.madeWith ? { madeWith: r.madeWith } : {}) };
}

/* ═══════════════════════════════════════════════════════════════
   runSoundCell — run EXACTLY the cell the sound decider (studio-bridge/sound-cell.ts) answers.
   Server side re-asks the decider with the request's own key bag + amount, so the cell, the send and
   the price are the ones the card showed. Paid cells go through route() with that cell's manifest as
   preferredProvider (route never swaps); the answer must come back from that manifest. Your-GPU cells
   run on the ComfyUI executor ($0). A failure names the cell and why — never another engine.
   ═══════════════════════════════════════════════════════════════ */
export interface SoundRunInput {
    text?: string; prompt?: string; voiceId?: string; speed?: number; stability?: number; language?: string;
    referenceAudio?: string; genre?: string; instrumental?: boolean;
    /** A GPU cell's maker-setting choices (the shot's, maker-choices) — run as `setting:<key>`; read back on `madeWith`. */
    makerSettings?: MakerChoices;
}

/** ElevenLabs instant voice clone (its own key) → the new voice id. Loud on failure. */
async function cloneElevenLabsVoice(referenceAudio: string, key: string): Promise<string> {
    const form = new FormData();
    form.append('name', 'StoryTown Clone');
    form.append('files', await fetch(referenceAudio).then((r) => r.blob()), 'reference.mp3');
    const res = await fetch('https://api.elevenlabs.io/v1/voices/add', { method: 'POST', headers: { 'xi-api-key': key }, body: form });
    if (!res.ok) throw new Error(`ElevenLabs could not clone the voice (HTTP ${res.status})`);
    const id = (await res.json() as { voice_id?: string }).voice_id;
    if (!id) throw new Error('ElevenLabs returned no voice id for the clone');
    return id;
}

export async function runSoundCell(job: SoundJob, want: string | undefined, amount: SoundAmount, input: SoundRunInput, keyBag?: KeyBag): Promise<{ cell: SoundCell; audioUrl: string; durationSec: number; madeWith?: MadeWith }> {
    const cell = soundCell(job, want, amount, truthFromKeyBag(keyBag));
    if ('error' in cell) throw new Error(cell.error);
    const send = cell.send;
    const resolve = (envVar: string) => (keyBag ? resolveKey(keyBag, envVar) : undefined);
    const secs = send.seconds ?? Math.round((send.characters ?? 0) / 12.5);
    try {
        if (send.local) {
            const table = job === 'voice' ? VOICE_PROVIDERS : job === 'music' ? MUSIC_PROVIDERS : SFX_PROVIDERS;
            const local = (table as Record<string, { execute: (r: never, k: string) => Promise<{ audioUrl: string; madeWith?: MadeWith }> }>).comfyui;
            // The cell's own recipe (`comfyui|<recipe>`) runs exactly, with the shot's maker choices; madeWith = the read-back.
            const out = await local.execute({ capability: job === 'voice' ? 'text-to-speech' : job === 'music' ? 'text-to-music' : 'text-to-sfx', text: input.text, prompt: input.prompt, durationSec: send.seconds ?? (job === 'voice' ? Math.max(1, secs) : undefined), voiceId: input.voiceId,
                recipeId: cell.cellId.split('|')[1], makerSettings: input.makerSettings } as never, resolve('COMFYUI_URL') ?? '');
            return { cell, audioUrl: out.audioUrl, durationSec: secs, ...(out.madeWith ? { madeWith: out.madeWith } : {}) };
        }
        let voiceId = input.voiceId;
        if (amount.clone) {
            // Voice clone: ElevenLabs on its own key (the decider only answers an ElevenLabs cell). Instant clones
            // carry no per-clone API price on elevenlabs.io/pricing/api — the run bills the characters spoken.
            const key = resolve('ELEVENLABS_API_KEY');
            if (!key) throw new Error('a voice clone needs your ElevenLabs key');
            if (!input.referenceAudio) throw new Error('a voice clone needs a voice sample');
            voiceId = await cloneElevenLabsVoice(input.referenceAudio, key);
        }
        if (!keyBag) throw new Error('no key bag was sent');
        const { route } = await import('../studio-bridge/routing');
        const opts: Record<string, unknown> = {
            ...(send.model ? { model: send.model } : {}),
            ...(input.language ? { languageCode: input.language } : {}),
            ...(input.genre ? { genre: input.genre } : {}),
            ...(job === 'music' ? { instrumental: input.instrumental ?? true } : {}),
        };
        const voiceSettings = input.speed != null || input.stability != null
            ? { ...(input.speed != null ? { speed: input.speed } : {}), ...(input.stability != null ? { stability: Math.max(0, Math.min(1, input.stability)) } : {}) }
            : undefined;
        const r = await route({
            type: 'audio', capability: send.capability as BridgeAudioRequest['capability'],
            prompt: job === 'voice' ? input.text ?? '' : input.prompt ?? '',
            ...(job === 'voice' ? { text: input.text ?? '' } : { duration: send.seconds }),
            ...(voiceId ? { voiceId } : {}), ...(voiceSettings ? { voiceSettings } : {}),
            ...(Object.keys(opts).length ? { providerOptions: opts } : {}),
        } as BridgeAudioRequest, keyBag, { preferredProvider: send.manifestId });
        if (r.provider !== send.manifestId) throw new Error(`the answer came from "${r.provider}", not ${cell.words} — not kept`);
        if (!r.outputUrl) throw new Error('it returned no audio');
        return { cell, audioUrl: r.outputUrl, durationSec: secs };
    } catch (err) {
        throw new Error(`${cell.words} failed: ${(err instanceof Error ? err.message : String(err)).replace(/[.\s]+$/, '')}. StoryTown won't try another engine.`);
    }
}

// ════════════════════════════════════════════════════════════════
//  THE ONE PROVIDER-SELECTION RULE  (ONE ACTION, TWO DOORS)
//
//  A sound shot on "Best available" has no `modelPick`: the engine is
//  chosen HERE, at run time, from the user's key bag by priority. The AD's
//  pre-run ESTIMATE must price the SAME engine — so it calls
//  `bestAudioProviderFor(job, keyBag)` (this function) and prices its result
//  via `audioProviderCostUsd` (@/lib/studio-bridge/audio-pricing). The three
//  routers below call it too, so the priority list lives ONCE — never a
//  second copy that could drift and make the AD quote a different engine
//  than the run bills.
// ════════════════════════════════════════════════════════════════

/** The three sound jobs — one per sub-router. */
export type AudioJob = 'text-to-speech' | 'text-to-music' | 'text-to-sfx';

/** Every cell the director's keys can run for `job` now — the decider's ready list (AD honesty:
 *  "what can you do right now" reads this). Cell ids ("manifest|model"), best-available order. */
export function audioProvidersFor(job: AudioJob, keyBag?: KeyBag): string[] {
    const sj = soundJobOf(job);
    if (!sj) return [];
    return soundOptions(sj, { characters: 1000, seconds: 8 }, truthFromKeyBag(keyBag)).filter((o) => o.ready).map((o) => o.cellId);
}

/** The cell "best available" runs for `job` with these keys (the decider's own answer), or null. */
export function bestAudioProviderFor(job: AudioJob, keyBag?: KeyBag): string | null {
    const sj = soundJobOf(job);
    if (!sj) return null;
    const c = soundCell(sj, undefined, { characters: 1000, seconds: 8 }, truthFromKeyBag(keyBag));
    return 'error' in c ? null : c.cellId;
}

// ════════════════════════════════════════════════════════════════
//  UNIFIED AUDIO CAPABILITIES HELPER
// ════════════════════════════════════════════════════════════════

export function getAvailableAudioCapabilities(keyBag?: KeyBag): {
    voice: VoiceCapability[];
    sfx: SfxCapability[];
    music: MusicCapability[];
} {
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;

    const voice = new Set<VoiceCapability>();
    const sfx = new Set<SfxCapability>();
    const music = new Set<MusicCapability>();

    for (const p of Object.values(VOICE_PROVIDERS)) {
        if (resolve(p.apiKeyEnvVar)?.length) {
            p.capabilities.forEach(c => voice.add(c));
        }
    }
    for (const p of Object.values(SFX_PROVIDERS)) {
        if (resolve(p.apiKeyEnvVar)?.length) {
            p.capabilities.forEach(c => sfx.add(c));
        }
    }
    for (const p of Object.values(MUSIC_PROVIDERS)) {
        if (resolve(p.apiKeyEnvVar)?.length) {
            p.capabilities.forEach(c => music.add(c));
        }
    }

    return {
        voice: Array.from(voice),
        sfx: Array.from(sfx),
        music: Array.from(music),
    };
}
