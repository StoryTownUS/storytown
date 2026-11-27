/* ═══════════════════════════════════════════════════════════════
   soundCell — THE one answer to "which sound / lip-sync engine runs, on which provider, at what price"
   (SOUND-GRID, owner 2026-11-11: "Video and sound go through the grid." Same law as pictureCell:
   picked cell = cell run = price shown = usage ledger. Never a silent swap, never try-next.)

   (job, wanted engine words or cell id, the real amount (characters / seconds / size), the keys)
     → ONE grid cell + the exact SEND + the price OF THAT SEND.
   The AD pay card, the shot card, lookUpPrice, the browser sender AND the server route all call this
   with the same inputs, so they get the same cell and the same number. The server re-decides with its
   key bag and runs `send` exactly (audio-router `runSoundSend`, lipsync-router `routeLipsync`).
     - `want` named → exactly that cell, or a LOUD refusal listing what the keys CAN run.
     - no `want` → "best available": the first PROVEN, ready, priced cell in SOUND_WIRES order (owner:
       ElevenLabs via fal is the main voice, so it is first); none proven → the first ready PRICED cell (owner
       2026-11-11: "supported = ON" — the card names it before the run). A cell with no published price is never
       picked on its own.
     - ready = a wire exists for THIS job + the grid gate (`runGate`) allows it + the amount it bills on is known +
       a published price — OR the maker publishes none (`unpublishedBy`): then `usd` is null, the card says
       "price not published by <maker>" and the AD always asks (never $0, never silently off).
   NODE-FREE (GRID + registry only): safe in the browser, the server and tests.
   ═══════════════════════════════════════════════════════════════ */

import { GRID, type GridCell, type GridJob } from './grid';
import { runGate } from './key-access';
import { doorWord, type TruthContext } from './cell-truth';
import { cellBaseFacts } from './cell-facts';
import { soundShotCostUsd, AUDIO_SHOT_PRICING } from './audio-pricing';
import { allKeyKinds } from './key-access';
import { resolveKey, type KeyBag } from '@/lib/ai/key-bag';
import type { Capability } from './types';
import { payCardLine } from './pay-card-line';
import { RETIRED_MODELS } from './retired-models';

export type SoundJob = 'voice' | 'music' | 'sfx' | 'speech-to-speech' | 'lipsync';

export const SOUND_GRID_JOB: Record<SoundJob, GridJob> = {
    voice: 'text-to-speech', music: 'text-to-music', sfx: 'text-to-sfx', 'speech-to-speech': 'audio-to-audio', lipsync: 'lipsync',
};

/** Muybridge / router job words → the decider's job. */
export function soundJobOf(job: string | undefined): SoundJob | null {
    switch (job) {
        case 'voice': case 'text-to-speech': case 'voice-clone': return 'voice';
        case 'music': case 'text-to-music': return 'music';
        case 'sfx': case 'text-to-sfx': return 'sfx';
        case 'speech-to-speech': case 'audio-to-audio': return 'speech-to-speech';
        case 'lipsync': case 'audio-to-lipsync': case 'video-lipsync': return 'lipsync';
        default: return null;
    }
}

/** How a cell is sent. `manifestId` = the Bridge manifest that puts it on the wire (route() preferredProvider). */
interface SoundWire {
    cellId: string;
    job: SoundJob;
    manifestId: string;
    /** providerOptions.model, when the manifest carries several models. */
    model?: string;
    capability: Capability;
    /** Runs on the director's own GPU (ComfyUI): $0, sent by the router's local executor. */
    local?: boolean;
    /** Lip-sync: what the voice is put onto. */
    onto?: ReadonlyArray<'image' | 'video'>;
    /** Shortest voice the maker accepts (seconds). */
    minSeconds?: number;
    /** Longest length the maker makes in one go (seconds) — the send is clamped to it, and priced clamped. */
    maxSeconds?: number;
    /** The size settings the maker takes (lip-sync); the first is the default. */
    sizes?: readonly string[];
    /** The maker publishes no price for this cell: it runs only when NAMED, with "price not published by <maker>"
     *  on the card and the director's click (GRID-GAPS, owner 2026-11-11). Never $0. */
    unpublishedBy?: string;
    /** The maker bills on something the card can't measure first (OpenAI: tokens) — this line instead of a $. */
    priceNote?: string;
}

/** Every sound / lip-sync cell the app can SEND, per job in "best available" order. A grid cell missing here
 *  has no wire for its job yet (ElevenLabs Music direct, Voice Changer, Hedra, LivePortrait) — never ready. */
export const SOUND_WIRES: readonly SoundWire[] = [
    // Voice — the owner's main voice first: ElevenLabs via fal.
    { cellId: 'fal-elevenlabs-tts|fal-ai/elevenlabs/tts/eleven-v3', job: 'voice', manifestId: 'fal-elevenlabs-v3', capability: 'text-to-speech' },
    { cellId: 'fal-elevenlabs-v4|fal-ai/elevenlabs/tts/eleven-v4', job: 'voice', manifestId: 'fal-elevenlabs-v4', capability: 'text-to-speech' },
    { cellId: 'elevenlabs|eleven_v3', job: 'voice', manifestId: 'elevenlabs', model: 'eleven_v3', capability: 'text-to-speech' },
    { cellId: 'elevenlabs|eleven_v4', job: 'voice', manifestId: 'elevenlabs', model: 'eleven_v4', capability: 'text-to-speech' },
    { cellId: 'elevenlabs|eleven_v4_turbo', job: 'voice', manifestId: 'elevenlabs', model: 'eleven_v4_turbo', capability: 'text-to-speech' },
    { cellId: 'elevenlabs|eleven_multilingual_v2', job: 'voice', manifestId: 'elevenlabs', model: 'eleven_multilingual_v2', capability: 'text-to-speech' },
    { cellId: 'elevenlabs|eleven_flash_v2_5', job: 'voice', manifestId: 'elevenlabs', model: 'eleven_flash_v2_5', capability: 'text-to-speech' },
    // MODEL-NAMES-DOCS (2026-11-24): GPT-4o mini TTS replaced the deprecated TTS-1 / TTS-1 HD cells. OpenAI bills it by
    // tokens and publishes no per-character rate → no $ before the run (named + clicked only, like Hedra).
    { cellId: 'openai-tts|gpt-4o-mini-tts', job: 'voice', manifestId: 'openai-tts', model: 'gpt-4o-mini-tts', capability: 'text-to-speech',
        priceNote: 'OpenAI bills it by tokens and publishes no per-character price' },
    // GRID-GAPS (2026-11-11): back on the grid — the maker's own keys (manifests/sound-direct.ts).
    { cellId: 'minimax-tts|speech-2.8-hd', job: 'voice', manifestId: 'minimax-tts', model: 'speech-2.8-hd', capability: 'text-to-speech' },
    { cellId: 'minimax-tts|speech-2.8-turbo', job: 'voice', manifestId: 'minimax-tts', model: 'speech-2.8-turbo', capability: 'text-to-speech' },
    // Music
    { cellId: 'fal-elevenlabs-music|fal-ai/elevenlabs/music', job: 'music', manifestId: 'fal-elevenlabs-music', capability: 'music-generation', maxSeconds: 600 },
    { cellId: 'fal-stable-audio|fal-ai/stable-audio-25/text-to-audio', job: 'music', manifestId: 'fal-stable-audio-25', capability: 'music-generation', maxSeconds: 190 },
    { cellId: 'stability-audio|stable-audio-2.5', job: 'music', manifestId: 'stability-audio', capability: 'music-generation', maxSeconds: 190 },
    // Sound effects
    // RETIRED-MODELS-SWAP (2026-11-24): SFX v3 replaced the deprecated Sound Effects v2 cells; 0.5–30 s (fal v3 schema,
    // ElevenLabs API reference). A saved v2 pick lands here and the card says so (retired-models.ts).
    { cellId: 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v3', job: 'sfx', manifestId: 'fal-elevenlabs-sfx', capability: 'sound-effects', maxSeconds: 30 },
    { cellId: 'elevenlabs|eleven_text_to_sound_v3', job: 'sfx', manifestId: 'elevenlabs', capability: 'sound-effects', maxSeconds: 30 },
    { cellId: 'fal-cassette-sfx|cassetteai/sound-effects-generator', job: 'sfx', manifestId: 'fal-cassette-sfx', capability: 'sound-effects', maxSeconds: 30 },
    { cellId: 'stability-audio|stable-audio-2.5', job: 'sfx', manifestId: 'stability-audio', capability: 'sound-effects', maxSeconds: 190 },
    { cellId: 'comfyui|ltx-2.5-t2a-v1', job: 'sfx', manifestId: 'comfyui', capability: 'sound-effects', local: true },
    // Lip-sync (manifests/lipsync.ts — through route(), never a direct maker call from the router)
    { cellId: 'lipsync-router:minimax-h3-max-lipsync|minimax/h3-max/lip-sync/image-to-video', job: 'lipsync', manifestId: 'lipsync-router:minimax-h3-max-lipsync', capability: 'lipsync', onto: ['image'], minSeconds: 5, maxSeconds: 900, sizes: ['768p', '480p', '1080p'] },
    { cellId: 'lipsync-router:sync-labs|fal-ai/sync-lipsync/v2', job: 'lipsync', manifestId: 'lipsync-router:sync-labs', capability: 'lipsync', onto: ['video'], maxSeconds: 120 },
    // Hedra's current /web-app/public API (manifests/lipsync.ts). Hedra publishes no API $ rate → named + clicked only.
    { cellId: 'lipsync-router:hedra|character-3', job: 'lipsync', manifestId: 'lipsync-router:hedra', capability: 'lipsync', onto: ['image'], sizes: ['720p', '540p'], unpublishedBy: 'Hedra' },
    { cellId: 'comfyui|ltx-2.5-lipsync-v1', job: 'lipsync', manifestId: 'comfyui', capability: 'lipsync', onto: ['image', 'video'], local: true, maxSeconds: 120 },
];

const OPENAI_TTS_CELL = 'openai-tts|gpt-4o-mini-tts';
const SOUND_RETIRED = RETIRED_MODELS.filter((r) => SOUND_WIRES.some((w) => w.cellId === r.to));
/** MODEL-NAMES-DOCS (owner 2026-11-24): a saved pick of a model its maker deprecated → the model that runs now, and the
 *  plain line the card says (never a silent swap). Source: https://developers.openai.com/api/docs/deprecations */
const TTS1_NOTE = 'TTS-1 was deprecated by OpenAI on Oct 1, 2026 (shuts down Jan 6, 2027); now using GPT-4o mini TTS';
const TTS1HD_NOTE = 'TTS-1 HD was deprecated by OpenAI on Oct 1, 2026 (shuts down Jan 6, 2027); now using GPT-4o mini TTS';
const TTS_PICKS: Record<string, string> = {
    'openai|tts-1': TTS1_NOTE, 'openai-tts|tts-1': TTS1_NOTE, 'tts-1': TTS1_NOTE,
    'TTS-1': TTS1_NOTE, 'OpenAI TTS-1': TTS1_NOTE, 'TTS-1 · OpenAI': TTS1_NOTE,   // the old menu / AD words
    'openai|tts-1-hd': TTS1HD_NOTE, 'openai-tts|tts-1-hd': TTS1HD_NOTE, 'tts-1-hd': TTS1HD_NOTE,
    'TTS-1 HD': TTS1HD_NOTE, 'OpenAI TTS-1 HD': TTS1HD_NOTE, 'TTS-1 HD · OpenAI': TTS1HD_NOTE,
};
export const DEPRECATED_PICKS: Record<string, string> = {
    ...TTS_PICKS,
    // RETIRED-MODELS-SWAP (owner GO 2026-11-24): the sound rows of the ONE retired list (retired-models.ts).
    ...Object.fromEntries(SOUND_RETIRED.flatMap((r) => [...r.from, ...r.names].map((k) => [k, r.note]))),
};

/** Older engine words (router keys, saved shot picks) → the cell they always meant. */
const OLD_NAMES: Record<string, string> = {
    'fal-elevenlabs-tts': 'fal-elevenlabs-tts|fal-ai/elevenlabs/tts/eleven-v3',
    'fal-elevenlabs-v3': 'fal-elevenlabs-tts|fal-ai/elevenlabs/tts/eleven-v3',
    'fal-elevenlabs-v4': 'fal-elevenlabs-v4|fal-ai/elevenlabs/tts/eleven-v4',
    'elevenlabs-tts': 'elevenlabs|eleven_multilingual_v2',
    openai: OPENAI_TTS_CELL, 'openai-tts': OPENAI_TTS_CELL,
    'elevenlabs-sfx': 'elevenlabs|eleven_text_to_sound_v3', 'fal-elevenlabs-sfx': 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v3',
    'fal-sfx': 'fal-cassette-sfx|cassetteai/sound-effects-generator', 'fal-cassette-sfx': 'fal-cassette-sfx|cassetteai/sound-effects-generator',
    'fal-elevenlabs-music': 'fal-elevenlabs-music|fal-ai/elevenlabs/music',
    'fal-stable-audio': 'fal-stable-audio|fal-ai/stable-audio-25/text-to-audio', 'fal-stable-audio-25': 'fal-stable-audio|fal-ai/stable-audio-25/text-to-audio',
    'sync-labs': 'lipsync-router:sync-labs|fal-ai/sync-lipsync/v2',
    'minimax-h3-max-lipsync': 'lipsync-router:minimax-h3-max-lipsync|minimax/h3-max/lip-sync/image-to-video',
    hedra: 'lipsync-router:hedra|character-3',
    'openai-tts-hd': OPENAI_TTS_CELL,
    ...Object.fromEntries(Object.keys(TTS_PICKS).map((k) => [k, OPENAI_TTS_CELL])),
    ...Object.fromEntries(SOUND_RETIRED.flatMap((r) => [...r.from, ...r.names].map((k) => [k, r.to]))),
    'minimax-tts': 'minimax-tts|speech-2.8-hd', minimax: 'minimax-tts|speech-2.8-hd',
    'stability-audio': 'stability-audio|stable-audio-2.5', 'stability-music': 'stability-audio|stable-audio-2.5',
    'suno-wrapper': 'suno|suno', suno: 'suno|suno',
};

/** What the job will really bill on — measured BEFORE the run (never an assumed 10 s). */
export interface SoundAmount {
    /** Voice: the characters sent. */
    characters?: number;
    /** Music / SFX: the length asked. Lip-sync / voice changer: the voice's REAL length. */
    seconds?: number;
    /** Lip-sync: the size setting sent ('768p' …). */
    resolution?: string;
    /** Lip-sync: put the voice onto a picture or a video. */
    onto?: 'image' | 'video';
    /** Voice: clone from a sample first (ElevenLabs on its own key only). */
    clone?: boolean;
    /** Lip-sync: the picture's / clip's real pixels (measured in the browser) — the card says the size it makes. */
    source?: { w: number; h: number };
}

/** THE exact request: what the server sends and the price is computed from. Plain JSON (it rides the body). */
export interface SoundSend {
    cellId: string;
    job: SoundJob;
    manifestId: string;
    model?: string;
    capability: Capability;
    local?: boolean;
    characters?: number;
    seconds?: number;
    resolution?: string;
    onto?: 'image' | 'video';
}

export interface SoundCell {
    cellId: string;
    /** "Eleven v3 voice · fal" — what every card names. */
    words: string;
    /** The door manifest id + the model id the ledger records. */
    provider: string;
    model: string;
    send: SoundSend;
    /** USD for THIS send (0 = your own GPU). null ONLY when the maker publishes no price (`priceNote` says so). */
    usd: number | null;
    /** "price not published by Hedra" — set when `usd` is null; the card shows it and the run needs a click. */
    priceNote?: string;
    /** "312 characters" · "8 s" · "8 s at 768p". */
    amountWords: string;
    /** H-RUN-95: lip-sync — the real pixels it makes ("768×1024"), or words when not known; absent = no picture size. */
    sizeText?: string;
    /** Said BEFORE the run: "makes 768×1024 (portrait, follows the picture), not 720p". */
    notes: string[];
    /** H-RUN-95 card line (payCardLine): "Eleven v3 voice · fal · 312 characters · $0.025",
     *  "MiniMax H3 Max Lip Sync · fal · 6.3 s · 768×1024 · $0.50" — the AD says this before the run. */
    quote: string;
}

export interface SoundOption { cellId: string; words: string; ready: boolean; reason: string; proven: boolean }

export type SoundCellAnswer = SoundCell | { error: string; options: SoundOption[] };

const norm = (s: string) => s.toLowerCase().replace(/\b(via|through|thru|on|with|using|from|direct)\b/g, ' ').replace(/[^a-z0-9]/g, '');

function gridCell(cellId: string): { cell: GridCell; rowName: string } | null {
    for (const r of GRID) for (const c of r.cells) if (c.menuId === cellId && !c.routedOnly) return { cell: c, rowName: r.name };
    return null;
}

/** "Eleven v3 voice · fal", "LTX-2.5 local text-to-audio · your computer". */
export function soundWords(cellId: string): string {
    const g = gridCell(cellId);
    if (!g) return cellId;
    return `${g.rowName} · ${g.cell.door.manifestId === 'comfyui' ? 'your computer' : doorWord(g.cell.door.doorName)}`;
}

/** Every grid cell of this job (wired or not), in SOUND_WIRES order first. */
function cellsOfJob(job: SoundJob): string[] {
    const gj = SOUND_GRID_JOB[job];
    const wired = SOUND_WIRES.filter((w) => w.job === job).map((w) => w.cellId);
    const rest: string[] = [];
    for (const r of GRID) for (const c of r.cells) if (!c.routedOnly && c.jobs.includes(gj) && !wired.includes(c.menuId)) rest.push(c.menuId);
    return [...wired, ...rest];
}

const clampSec = (w: SoundWire, s: number) => Math.round(Math.min(w.maxSeconds ?? Infinity, s) * 10) / 10;

function amountWords(send: SoundSend): string {
    if (send.characters != null) return `${send.characters} characters`;
    const s = send.seconds != null ? `${send.seconds} s` : 'length unknown';
    return send.resolution ? `${s} at ${send.resolution}` : s;
}

/** H-RUN-95: the pixels a lip-sync send makes. A size-setting engine (MiniMax, Hedra) keeps the picture's shape with
 *  the setting as its SHORT side (live 2026-11-11: 768p asked on a 3:4 picture → 768×1024); a clip engine (Sync)
 *  keeps the clip's own pixels. Unknown source → words, never a guessed W×H. */
export function lipsyncPixels(send: Pick<SoundSend, 'resolution'>, source?: { w: number; h: number }): { sizeText: string; shape?: string } {
    if (!send.resolution) return source ? { sizeText: `${source.w}×${source.h}`, shape: 'follows the clip' } : { sizeText: 'same size as the clip (exact size shown after the first take)' };
    const short = parseInt(send.resolution, 10);
    if (!source || !Number.isFinite(short)) return { sizeText: `${send.resolution} (shape follows the picture)` };
    const portrait = source.h > source.w;
    // ponytail: long side rounded to a multiple of 64 — matches the two measured MiniMax sizes (768×1024, 1344×768); re-check on a new measured run.
    const long = source.w === source.h ? short : Math.round((short * Math.max(source.w, source.h) / Math.min(source.w, source.h)) / 64) * 64;
    return { sizeText: portrait ? `${short}×${long}` : `${long}×${short}`, shape: `${source.w === source.h ? 'square' : portrait ? 'portrait' : 'landscape'}, follows the picture` };
}

/** Build the exact send for a wire + amount, or the reason it can't be sent. */
function buildSend(w: SoundWire, a: SoundAmount): SoundSend | string {
    const base: SoundSend = { cellId: w.cellId, job: w.job, manifestId: w.manifestId, capability: w.capability, ...(w.model ? { model: w.model } : {}), ...(w.local ? { local: true } : {}) };
    if (a.clone && w.manifestId !== 'elevenlabs') return 'a voice clone runs only on ElevenLabs with its own key';
    if (w.job === 'voice') {
        const n = Math.round(Number(a.characters));
        if (!Number.isFinite(n) || n <= 0) return 'there are no words to speak yet';
        return { ...base, characters: n };
    }
    const sec = Number(a.seconds);
    if (!Number.isFinite(sec) || sec <= 0) return w.job === 'lipsync' ? 'the voice\'s length could not be measured' : 'the length is unknown';
    if (w.job === 'lipsync') {
        if (!a.onto) return 'it needs a picture or a video to put the voice on';
        if (w.onto && !w.onto.includes(a.onto)) return `it puts a voice onto a ${w.onto.join(' or ')}, not a ${a.onto}`;
        if (w.minSeconds && sec < w.minSeconds) return `it needs a voice of at least ${w.minSeconds} s (this one is ${sec.toFixed(1)} s)`;
        if (w.maxSeconds && sec > w.maxSeconds) return `it handles up to ${w.maxSeconds} s of voice (this one is ${sec.toFixed(1)} s)`;
        const want = String(a.resolution ?? '').toLowerCase();
        const size = w.sizes ? (want && w.sizes.includes(want) ? want : want === '720p' && w.sizes.includes('768p') ? '768p' : w.sizes[0]) : undefined;
        return { ...base, seconds: Math.round(sec * 10) / 10, onto: a.onto, ...(size ? { resolution: size } : {}) };
    }
    return { ...base, seconds: clampSec(w, sec) };
}

/** THE price of one send — the ONE audio price table (audio-pricing.ts). GPU = $0. null = no published price. */
export function soundSendUsd(send: SoundSend): number | null {
    if (send.local) return 0;
    return soundShotCostUsd({ modelPick: send.cellId, characters: send.characters, seconds: send.seconds, resolution: send.resolution });
}

/** TruthContext from a SERVER key bag (env-var names) — presence only, never values. */
export function truthFromKeyBag(bag: KeyBag | undefined, today = new Date().toISOString().slice(0, 10)): TruthContext {
    const held = new Set<string>();
    if (bag) for (const k of allKeyKinds()) if (resolveKey(bag, k.envVar)) held.add(k.clientField);
    return { keyBag: held, gpuReachable: !!(bag && resolveKey(bag, 'COMFYUI_URL')), today };
}

/** One cell's answer for this job + amount + keys: the cell, or why it can't run. */
function judge(cellId: string, job: SoundJob, a: SoundAmount, ctx: TruthContext, saidFirst?: string): { cell?: SoundCell; option: SoundOption } {
    const words = soundWords(cellId);
    const g = gridCell(cellId);
    const no = (reason: string, proven = false) => ({ option: { cellId, words, ready: false, reason, proven } });
    if (!g) return no('it is not in the app\'s model list');
    const w = SOUND_WIRES.find((x) => x.cellId === cellId && x.job === job);
    if (!w) return no(g.cell.jobs.includes(SOUND_GRID_JOB[job]) ? 'StoryTown has no connection to it for this job yet' : 'it can\'t do this job');
    const gate = w.local ? null : runGate(g.cell.door.manifestId, g.cell.doorModelId, ctx);
    if (w.local && !ctx.gpuReachable) return no('your GPU (ComfyUI) is not answering right now');
    // H-RUN-93: no key → "needs a Hedra key" (+ the maker's price words when it publishes none), never "no price yet".
    if (gate && !gate.allowed) {
        const why = gate.truth?.status === 'needs-key' && cellBaseFacts(g.cell).keyField
            ? `needs ${/^[aeiou]/i.test(doorWord(g.cell.door.doorName)) ? 'an' : 'a'} ${doorWord(g.cell.door.doorName)} key (none in this browser — Settings → Keys)`
            : gate.reason.replace(/ Nothing was made\.$/, '').replace(/\.$/, '');
        return no(w.unpublishedBy ? `${why}; price not published by ${w.unpublishedBy}` : why, !!gate.truth?.proven);
    }
    // Proven = a real run on file for the cell (cellTruth) OR the grid row's own proof (menus' "proven").
    const proven = !!gate?.truth?.proven || g.cell.proven;
    const send = buildSend(w, a);
    if (typeof send === 'string') return no(send, proven);
    const usd = soundSendUsd(send);
    const priceNote = usd == null ? (w.priceNote ?? (w.unpublishedBy ? `price not published by ${w.unpublishedBy}` : undefined)) : undefined;
    if (usd == null && !priceNote) return no('it has no published price on file, so StoryTown won\'t run it blind', proven);
    const amt = amountWords(send);
    const notes: string[] = saidFirst ? [saidFirst] : [];
    let sizeText: string | undefined;
    if (job === 'lipsync') {
        const px = lipsyncPixels(send, a.source);
        sizeText = px.sizeText;
        const asked = String(a.resolution ?? '').toLowerCase();
        // Said when the size made is not the size asked (compared by the short side: 1280×720 IS 720p).
        const m = /^(\d+)×(\d+)$/.exec(px.sizeText);
        const madeShort = m ? Math.min(Number(m[1]), Number(m[2])) : parseInt(send.resolution ?? '', 10);
        if (asked && Number.isFinite(madeShort) && madeShort !== parseInt(asked, 10)) notes.push(`${words} makes ${px.sizeText}${px.shape ? ` (${px.shape})` : ''}, not ${asked}`);
    }
    const free = usd === 0 && !!w.local;
    const quote = payCardLine({
        engine: words, ...(send.characters != null ? { amount: amt } : { seconds: send.seconds ?? null }), ...(sizeText ? { sizeText } : {}),
        usd: free ? null : usd, priceNote: free ? 'free on your GPU' : priceNote, notes,
    });
    return {
        cell: { cellId, words, provider: g.cell.door.manifestId, model: g.cell.doorModelId, send, usd, ...(priceNote ? { priceNote } : {}), amountWords: amt, ...(sizeText ? { sizeText } : {}), notes, quote },
        option: { cellId, words, ready: true, reason: 'ready', proven },
    };
}

/** Every engine for this job with its ready answer — what the AD's engine list reads ("Ready" = runs THIS job now). */
export function soundOptions(job: SoundJob, a: SoundAmount, ctx: TruthContext): SoundOption[] {
    return cellsOfJob(job).map((id) => judge(id, job, a, ctx).option);
}

/** Cells matching the director's words: the cell id, an old engine key, the model name, "name · door", or a door alone. */
function matching(job: SoundJob, want: string): string[] {
    const raw = want.trim().replace(/^gpu:[^|]*\|/, '');
    const all = cellsOfJob(job);
    if (all.includes(raw)) return [raw];
    if (OLD_NAMES[raw]) return [OLD_NAMES[raw]];
    const n = norm(raw);
    const keys = (id: string) => {
        const g = gridCell(id);
        if (!g) return [id];
        const door = doorWord(g.cell.door.doorName);
        // The row name, the menu's own name ("Eleven v4 (via fal)") and both without a "(…)" / trailing " voice".
        const names = [...new Set([g.rowName, g.cell.menuModel?.name ?? g.rowName].flatMap((n) => [n, n.replace(/\s*\([^)]*\)\s*/g, ' ').trim(), n.replace(/\s+voice$/i, '')]))];
        return [id, g.cell.doorModelId, soundWords(id), ...names.flatMap((n) => [n, `${n} ${door}`, `${door} ${n}`, `${n} ${g.cell.door.doorName}`, `${g.cell.door.doorName} ${n}`])];
    };
    const named = all.filter((id) => keys(id).some((k) => norm(k) === n));
    if (named.length) return named;
    // A door alone ("fal", "ElevenLabs") → its cells for this job.
    return all.filter((id) => { const g = gridCell(id); return !!g && [g.cell.door.doorName, doorWord(g.cell.door.doorName), g.cell.door.manifestId].some((k) => norm(k) === n); });
}

const listReady = (opts: SoundOption[]) => opts.filter((o) => o.ready).map((o) => o.words).join(', ');

/**
 * THE decider. `want` = the cell id / engine words the director, the AD or the shot's pick named; empty = best
 * available. Returns the cell + its exact send + its price, or the plain refusal (nothing is spent).
 */
export function soundCell(job: SoundJob, want: string | undefined, a: SoundAmount, ctx: TruthContext): SoundCellAnswer {
    const w = String(want ?? '').trim();
    const options = soundOptions(job, a, ctx);
    const can = listReady(options);
    const canLine = can ? ` Your keys can run: ${can}.` : ' Nothing your keys reach can run it right now.';
    if (w && w !== 'best' && w !== 'best available') {
        // H-RUN-93: LivePortrait copies a driving VIDEO's face onto a portrait — it never takes a voice.
        if (job === 'lipsync' && /live\s*-?\s*portrait/i.test(w)) {
            return { error: `LivePortrait is not lip-sync — it copies the face of a driving video onto a portrait (performance transfer: perfTransfer), it never takes a voice.${canLine} Nothing was spent.`, options };
        }
        const hits = matching(job, w);
        if (hits.length > 1) {
            const ready = hits.map((id) => judge(id, job, a, ctx)).filter((j) => j.cell);
            if (ready.length === 1) return ready[0].cell!;
            return { error: `"${w}" is ${hits.length} engines: ${hits.map(soundWords).join(', ')}. Say which one. Nothing was spent.`, options };
        }
        if (!hits.length) return { error: `"${w}" is not a ${job === 'lipsync' ? 'lip-sync' : job} engine in the app.${canLine} Nothing was spent.`, options };
        // A deprecated pick runs its replacement and the card SAYS so first (DEPRECATED_PICKS).
        const j = judge(hits[0], job, a, ctx, DEPRECATED_PICKS[w.replace(/^gpu:[^|]*\|/, '')]);
        if (j.cell) return j.cell;
        return { error: `${j.option.words} can't run: ${j.option.reason}.${canLine} StoryTown won't swap in another engine. Nothing was spent.`, options };
    }
    // Best available: proven first; then any ready PRICED cell (owner 2026-11-11: supported = ON — the card names it
    // before the run). A cell whose maker publishes no price is never picked on its own.
    const judged = cellsOfJob(job).map((id) => judge(id, job, a, ctx)).filter((j) => j.cell && j.cell.usd != null);
    const best = judged.find((j) => j.option.proven) ?? judged[0];
    if (best) return best.cell!;
    const why = options.slice(0, 6).map((o) => `${o.words} (${o.ready ? 'its maker publishes no price — name it to run it after the card' : o.reason})`).join('; ');
    return { error: `No ${job === 'lipsync' ? 'lip-sync' : job} engine your keys reach can run this now: ${why || 'none in the app'}. Nothing was spent.`, options };
}

/** After a run: the answer must come from the decided cell. Anything else is a swap → loud. */
export function assertRanSoundCell(cell: Pick<SoundCell, 'cellId' | 'words'>, data: Record<string, unknown> | undefined): void {
    const ran = typeof data?.cellId === 'string' ? data.cellId : '';
    if (ran !== cell.cellId) {
        throw new Error(`The sound came back from ${ran ? soundWords(ran) : 'an unnamed engine'}, not ${cell.words} as shown on the card, so it was not kept. That provider may still have charged for it — check Settings → Usage.`);
    }
}

/** For the grid price (cell-price.ts): the cell's price for an EXAMPLE send (1,000 characters / 8 s). */
export function soundExampleUsd(cellId: string, gridJob: GridJob): number | null {
    if (!AUDIO_SHOT_PRICING[cellId.replace(/^gpu:[^|]*\|/, '')]) return null;
    const voice = gridJob === 'text-to-speech';
    return soundShotCostUsd({ modelPick: cellId, ...(voice ? { characters: 1000 } : { seconds: 8 }) });
}
