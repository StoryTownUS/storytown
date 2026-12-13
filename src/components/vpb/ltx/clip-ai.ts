'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — clip AI tools for the Muybridge editor (2026-10-16)

   LTX's clip menu shipped AI items that only work inside LTX Desktop (they open
   its "Gen Space" screen or call its local Python backend, which the web shim
   answers with nothing). This module is what those items now call instead:

   - WHAT the user's keys can do  → /api/capabilities (BYOK: the user's keys only)
   - RUN a job                     → /api/generate-video (Studio Bridge video router)
   - KEEP the result               → putMediaToBin + MediaKey (never a blob: as the durable value)

   Everything here stays in Muybridge + its timeline. Nothing is written to the
   Storyboard (the owner, 2026-10-16).
   ═══════════════════════════════════════════════════════════════ */
import { STYLE_LORA_DEFAULT_STRENGTH } from '@/lib/project-lora';
import { getProviderConfig } from '@/lib/providerStore';
import { fetchResult } from '@/lib/ai/comfyui-client';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { putMediaToBin } from '@/lib/bin-media';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { MediaKey, type BinAsset } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { rememberPathKey } from './ltx-persist';

export interface VideoProviderInfo {
    id: string; name: string; desc: string; capabilities: string[]; available: boolean;
    resolutions?: string[]; durations?: number[];
}
export interface ClipToolAvailability {
    videoProviders: VideoProviderInfo[];
    /** capability → can any of the user's keys do it */
    video: Set<string>;
    lipsync: Set<string>;
}

function providerKeys() {
    return getProviderConfig();
}

let cached: { at: number; value: ClipToolAvailability } | null = null;
let inflight: Promise<ClipToolAvailability> | null = null;
if (typeof window !== 'undefined') {
    window.addEventListener('provider-keys-changed', () => { cached = null; });
}

/** What the user's own keys can do right now (cached ~1 min; cleared when keys change). */
export async function getClipToolAvailability(): Promise<ClipToolAvailability> {
    if (cached && Date.now() - cached.at < 60_000) return cached.value;
    if (inflight) return inflight;
    inflight = (async () => {
        const res = await fetch('/api/capabilities', {
            method: 'POST', headers: await getAuthHeaders(),
            body: JSON.stringify({ providerKeys: providerKeys() }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || `Couldn't check your keys (HTTP ${res.status}).`);
        const value: ClipToolAvailability = {
            videoProviders: (data.videoProviders ?? []) as VideoProviderInfo[],
            video: new Set<string>(data.available?.video ?? []),
            lipsync: new Set<string>(data.available?.lipsync ?? []),
        };
        cached = { at: Date.now(), value };
        return value;
    })().finally(() => { inflight = null; });
    return inflight;
}

/** Local ComfyUI renders go through Muybridge's own serial queue (one job at a time), not this
 *  path — so they're left out here rather than risk a second job on the render box. */
const LOCAL = new Set(['comfyui-ltx', 'comfyui']);

/** The model a job will use: the user's chosen video model if it can do the job, else the
 *  first of their keyed models that can. null = none of their keys can. */
export function pickVideoProvider(av: ClipToolAvailability, capability: string): VideoProviderInfo | null {
    const ok = av.videoProviders.filter(p => p.available && !LOCAL.has(p.id) && p.capabilities.includes(capability));
    const chosen = getProviderConfig().videoProvider;
    return ok.find(p => p.id === chosen) ?? ok[0] ?? null;
}

/** Restyle / Reimagine (video-to-video, t_f2fe16b9): unlike the other capabilities above, this
 *  one's only caller is Muybridge's clip menu / AD — there's no separate "Make it" queue UI it
 *  would collide with — and comfy-serial.ts already serializes the actual ComfyUI submission
 *  server-side regardless of which code path dispatches it. So the GPU (comfyui-ltx) is a safe,
 *  first-class, $0 option here, routed by the Studio Bridge to the live video-reimagine-combined
 *  recipe (ltx-reimagine-combined-v2). House law: no silent paid fallback — if the GPU is the
 *  default or the user's explicit pick and it isn't connected, say so instead of quietly billing
 *  a paid key. Only an explicit non-GPU pick in Settings uses a paid engine. */
export function pickReimagineProvider(av: ClipToolAvailability): { provider: VideoProviderInfo | null; downReason?: string } {
    const CAP = 'video-to-video';
    const gpu = av.videoProviders.find(p => p.id === 'comfyui-ltx');
    const chosen = getProviderConfig().videoProvider;
    const paidOk = av.videoProviders.filter(p => p.available && !LOCAL.has(p.id) && p.capabilities.includes(CAP));

    // Explicit pick of a non-GPU provider: honour it, no GPU override.
    if (chosen && chosen !== 'comfyui-ltx') {
        const picked = paidOk.find(p => p.id === chosen);
        if (picked) return { provider: picked };
    }
    // GPU connected and able to do this job → prefer it (default AND explicit pick land here).
    if (gpu?.available && gpu.capabilities.includes(CAP)) return { provider: gpu };
    // GPU is the default (no explicit pick) or the explicit pick, but it's listed and isn't
    // connected — never substitute a paid engine silently; the caller must surface this reason.
    if (gpu && (!chosen || chosen === 'comfyui-ltx')) {
        return {
            provider: null,
            downReason: "Your GPU (LTX · your GPU) isn't connected — connect it in Settings → Keys, or pick a paid video provider there.",
        };
    }
    return { provider: paidOk[0] ?? null };
}

/** Nearest clip length the model offers (≥ wanted when possible). */
export function fitDuration(p: VideoProviderInfo, wanted: number): number {
    const ds = [...(p.durations ?? [5])].sort((a, b) => a - b);
    return ds.find(d => d >= wanted - 0.05) ?? ds[ds.length - 1] ?? 5;
}

/* ─── Frames ─── */

/** Grab one full-resolution frame of a video (or the picture itself) as a PNG. */
export async function captureFrame(src: string, atSec: number, kind: 'video' | 'image'): Promise<Blob> {
    if (kind === 'image') {
        const r = await fetch(src);
        if (!r.ok) throw new Error('Could not read this picture.');
        return r.blob();
    }
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = src;
    // Time limits (2026-10-18): a clip that never loads or never finishes seeking used to hang "Making…"
    // forever with no error (house law: loud errors). 20 s to open, 10 s to land on the frame.
    const within = <T,>(p: Promise<T>, ms: number, msg: string) => Promise.race([
        p, new Promise<never>((_, bad) => setTimeout(() => bad(new Error(msg)), ms)),
    ]);
    // METADATA first (t_18f6aaa4): `videoWidth`/`duration` are 0 until `loadedmetadata`. Waiting on
    // `loadeddata` and then sizing the canvas from a stale `videoWidth` produced a 1×1 black PNG —
    // exactly the shipped bug. Read the real size only after the metadata is in.
    await within(new Promise<void>((ok, bad) => {
        if (v.readyState >= 1 && v.videoWidth > 0) { ok(); return; }
        v.onloadedmetadata = () => ok();
        v.onerror = () => bad(new Error('Could not open this clip to read a frame.'));
    }), 20000, 'The clip took too long to open (to read its frame). Check it plays on the timeline, then try again.');
    if (!v.videoWidth || !v.videoHeight) {
        v.removeAttribute('src'); v.load();
        throw new Error('Could not read this clip’s frame size — its video may be damaged. Check it plays on the timeline, then try again.');
    }
    // The LAST frame seeks a hair INSIDE the end (t_18f6aaa4): seeking to the exact duration lands
    // past the last decodable frame (no `seeked` ever fires → a stale/blank draw). Half a frame back
    // at 30 fps is 0.0167 s; use a frame-aware epsilon so any fps lands on a real frame.
    const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Infinity;
    const frameStep = 1 / 30;
    // `seeked` is not enough — some browsers fire it before the new frame is decodable. Wait for the
    // frame callback (or `seeked` on browsers without it) so `drawImage` never reads a blank buffer.
    await within(new Promise<void>((ok, bad) => {
        v.onseeked = () => {
            const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
            if (typeof rvfc === 'function') { rvfc.call(v, () => ok()); setTimeout(ok, 250); return; }
            ok();
        };
        v.onerror = () => bad(new Error('Could not read a frame from this clip.'));
        v.currentTime = Math.max(0, Math.min(atSec, (Number.isFinite(duration) ? duration : atSec) - frameStep));
    }), 10000, 'Couldn’t reach that frame of the clip. Check it plays on the timeline, then try again.');
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    v.removeAttribute('src'); v.load();
    if (!blob) throw new Error('Could not read a frame from this clip.');
    return blob;
}

/** Read a frame blob's REAL pixels (t_18f6aaa4): its width × height and whether every sampled
 *  pixel is one colour. The export's LOUD GUARD judges these numbers — a 1×1 or flat-colour grab
 *  is refused rather than saved behind a green success. Throws when the blob isn't an image. */
export async function inspectFrameBlob(blob: Blob): Promise<{ width: number; height: number; uniform: boolean }> {
    const url = URL.createObjectURL(blob);
    try {
        const img = await new Promise<HTMLImageElement>((ok, bad) => {
            const el = new Image();
            el.onload = () => ok(el);
            el.onerror = () => bad(new Error('The grabbed frame is not a readable picture.'));
            el.src = url;
        });
        const w = img.naturalWidth || 0;
        const h = img.naturalHeight || 0;
        if (!w || !h) return { width: w, height: h, uniform: true };
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, w, h);
        // Sample a bounded grid (a full 4K read is ~8 M pixels) — a real picture varies quickly.
        const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 4096)));
        const first = { r: data[0], g: data[1], b: data[2] };
        for (let y = 0; y < h; y += stride) {
            for (let x = 0; x < w; x += stride) {
                const i = (y * w + x) * 4;
                if (data[i] !== first.r || data[i + 1] !== first.g || data[i + 2] !== first.b) {
                    return { width: w, height: h, uniform: false };
                }
            }
        }
        return { width: w, height: h, uniform: true };
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function blobToBase64(b: Blob): Promise<string> {
    const buf = new Uint8Array(await b.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
}

/* ─── Keep results (vault) ─── */

function pid(): string {
    return useProjectStore.getState().project?.id ?? 'muybridge';
}
function takeId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Save a result in the media vault and return a playable URL that the editor's saver
 *  knows how to store (as the vault key, never as the session URL). */
/** kind 'audio' (a segment's voice / music / sound effect) uses the editor-take key family too —
 *  it's a timeline take like a video take; the blob keeps its own audio type in the vault. */
/** bin-labels (owner 2026-12-08: a Reimagine video said Type "Transition"): a take is filed by what it IS — a picture
 *  'edit', a sound 'audio', a video 'gen' — never 'transition'. `lineage` = how it was made (tool, model, words sent)
 *  so the Bin's label / Get Info can say it after the take leaves the timeline. */
export async function keepResult(blob: Blob, kind: 'video' | 'image' | 'audio', label: string, lineage?: BinAsset['lineage']): Promise<string> {
    const key = kind !== 'image'
        ? MediaKey.editTakeVideo(pid(), takeId())
        : MediaKey.editTakeImage(pid(), takeId());
    await putMediaToBin(blob, { mediaKey: key, type: kind === 'image' ? 'edit' : kind === 'audio' ? 'audio' : 'gen', label, ...(lineage ? { lineage } : {}) });
    const url = await resolveMediaUrl(key);
    if (!url) throw new Error('The result was made but could not be saved. Try again.');
    rememberPathKey(url, key);
    return url;
}

/** The maker made (and billed) a take but StoryTown couldn't download/save it. Carries the maker's
 *  result URL so the shot keeps it as "made but not saved" and can retry the SAVE — never a re-run. */
export class MadeNotSavedError extends Error {
    constructor(readonly resultUrl: string, readonly engineName: string, reason: string) {
        super(`${engineName} made this take (it was paid for) but StoryTown couldn\u2019t save it: ${reason} Press \u201cTry saving again\u201d \u2014 that downloads the same take again, it doesn\u2019t make (or charge for) a new one.`);
        this.name = 'MadeNotSavedError';
    }
}

/** Download a maker's finished result (through /api/proxy-media for http URLs) and keep it durably
 *  (keepResult → putMediaToBin + MediaKey). ONE door for the first save and "Try saving again".
 *  Any failure → MadeNotSavedError holding `raw`, so the paid take is never lost. */
export async function saveMakerResult(raw: string, kind: 'video' | 'audio', engineName: string, label: string): Promise<string> {
    try {
        const fetchUrl = raw.startsWith('http') ? `/api/proxy-media?url=${encodeURIComponent(raw)}` : raw;
        const r = await fetchResult(fetchUrl, raw); // your GPU's /view result: its address + token in a header
        if (!r.ok) {
            const why = await r.json().then((j: { error?: string }) => j?.error).catch(() => undefined);
            throw new Error(`the download failed (HTTP ${r.status}${why ? ` \u2014 ${why}` : ''}).`);
        }
        return await keepResult(await r.blob(), kind, label);
    } catch (e) {
        if (e instanceof MadeNotSavedError) throw e;
        const reason = e instanceof Error ? e.message : String(e);
        throw new MadeNotSavedError(raw, engineName, reason.endsWith('.') ? reason : `${reason}.`);
    }
}

/** A finished take (durable key, or this session's URL) as a data: URI the GPU upload accepts.
 *  Shared by the Output card's own Upscale 2x (LTX) and "Make it 4K" (use-segment-runner) —
 *  one function, no reimplementation. */
export async function loadTakeAsDataUri(src: { videoKey?: string; videoUrl?: string }): Promise<string | undefined> {
    let url = src.videoUrl;
    if (!url && src.videoKey) {
        url = (await resolveMediaUrl(src.videoKey)) || undefined;
    }
    if (!url) return undefined;
    if (url.startsWith('data:')) return url;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Upscale 2x (LTX): could not read the take (${res.status}).`);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error('Upscale 2x (LTX): could not read the take.'));
        r.readAsDataURL(blob);
    });
}

/* ─── Run: picture → moving shot ─── */

export interface AnimateResult {
    url: string;
    provider: string;
    duration: number;
    /**
     * REAL billed cost of this call in USD, read from the response's
     * `_usage.estimatedCost` (the same number Settings → Usage records).
     * null when the server did not report one — the AD then shows no price
     * rather than inventing one. NOT an estimate: this is what was billed.
     */
    costUsd?: number | null;
    /** Wall-clock the call took (ms), from `_usage.latencyMs`. null when absent. */
    latencyMs?: number | null;
    /** Your GPU: the settings that ran + the words that reached the model (maker-readback, read from the GPU's record). */
    madeWith?: import('@/lib/maker-readback').MadeWith;
    /** UPRES LADDER: a maker draft's finish fact — the runner keeps it on the take (lib/maker-draft makerDraftRows). */
    makerDraft?: import('@/lib/maker-draft').MakerDraftAnswer;
    /** FIX N1 (KC9-7): this run's Usage row — the runner stamps the director's real wait on it once the take is saved. */
    usageId?: string;
}

/** Lost-clip fix (Muybridge side, t_f88a92d1): the provider job outlived our poll loop's
 *  deadline but is already billed and still running. `/api/generate-video` returns this shape
 *  (HTTP 200, same fields as `/api/studio-bridge`'s pending response — see t_2185e90a) instead
 *  of throwing "check your dashboard". Callers must persist `pollToken` on the segment and
 *  resume by POSTing `mode:'poll'` to `/api/studio-bridge`, never retry the paid call. */
export interface AnimatePending {
    pending: true;
    jobId: string;
    pollToken: string;
    manifestId: string;
    modelId?: string;
    message: string;
}

/** Motion Track: the drawn paths placed on the first picture's real pixels (the graph's 544-short /64 canvas).
 *  Paths with no picture to draw on = a loud refusal, never a shot made without the motion the director drew. */
async function motionTracksOnFrame(frame: Blob | null, track: { paths: unknown[]; strength: number; smoothing: number }) {
    if (!track.paths.length) return null;
    if (!frame) throw new Error('Motion Track needs the first picture: the drawn paths are placed on it.');
    const { motionTracksForRecipe } = await import('@/lib/motion-track-points');
    const bmp = await createImageBitmap(frame);
    try { return motionTracksForRecipe(track as Parameters<typeof motionTracksForRecipe>[0], bmp.width, bmp.height); } finally { bmp.close(); }
}

/** Image-to-video (or text-to-video with no frame) through the user's own keys. */
export async function animate(opts: {
    frame: Blob | null; prompt: string; duration: number; provider: VideoProviderInfo; aspectRatio?: string;
    /** Shot moving from one picture to another: the last frame */
    endFrame?: Blob | null;
    /** Keyframes (KF-3): 3+ pictures pinned to a time in the shot. Each is a durable media URL,
     *  already placed by `keyframesToFrames`; the frame index is 24 fps (frame_index = round(seconds*24)). */
    keyframes?: { image_url: string; frame_index: number }[];
    /** Segments: a slice of sound — the shot is made FOR it and lasts exactly as long */
    audio?: { blob: Blob; seconds: number } | null;
    /** VIDEO REFS: Story Bible pictures (picture, then wardrobe) as data URIs read from their MediaKeys —
     *  sent only when videoReferencePlan said this engine takes them (never a blob: URL). */
    referenceImages?: Array<{ label: string; dataUrl: string; entityId: string; role: 'picture' | 'wardrobe' }>;
    /** Shot settings from Properties (2026-10-18). Each provider uses what its model supports. */
    shot?: {
        modelId?: string; cameraMotion?: string; fps?: number; resolution?: string;
        /** LTX-1: exact pixels for your GPU (videoCell's send.width/height). */
        width?: number; height?: number;
        bitrateMode?: 'standard' | 'high';
        /** UPRES LADDER: the shot's Draft row — the maker's own draft mode. */
        makerDraft?: boolean;
        generateAudio?: boolean; negativePrompt?: string; seed?: number;
        styleLora?: string; styleLoraStrength?: number;
        /** Motion Track: the drawn paths (0..1 on the first picture) — sent as pixel splines (motion-track-points). */
        motionTrack?: { paths: unknown[]; strength: number; smoothing: number };
    };
    /** Honest job progress: the maker answered with a video — download + save + read-back starts now. */
    onMade?: () => void;
    /** owner GO 2026-11-14 — a shot on its reference / video mode: the source video, its own reference pictures (data
     *  URIs read from MediaKeys) and `shotMode` so the server picks the reference mode even with no video. */
    sourceVideo?: Blob | null;
    refImages?: string[];
    shotMode?: 'video-to-video';
    /** previs-5-true-price: the riding source video's seconds — the maker bills them (Seedance 2.5 video reference). */
    sourceSeconds?: number;
    /** Your GPU: the shot's maker-setting choices for its recipe (sent as providerOptions.makerSettings). */
    makerSettings?: import('@/lib/maker-settings').MakerChoices;
}): Promise<AnimateResult | AnimatePending> {
    const { frame, prompt, provider } = opts;
    const duration = opts.audio ? opts.audio.seconds : fitDuration(provider, opts.duration);
    const tracks = opts.shot?.motionTrack ? await motionTracksOnFrame(frame, opts.shot.motionTrack) : null;
    const res = await fetch('/api/generate-video', {
        method: 'POST', headers: await getAuthHeaders(),
        body: JSON.stringify({
            ...(frame ? { imageBase64: await blobToBase64(frame), imageMimeType: frame.type || 'image/png' } : {}),
            ...(opts.endFrame ? { endFrameImage: `data:${opts.endFrame.type || 'image/png'};base64,${await blobToBase64(opts.endFrame)}` } : {}),
            // KF-3: 3+ pictures pinned to times in the shot (data URIs, already placed by the caller)
            ...(opts.keyframes && opts.keyframes.length >= 3 ? { keyframes: opts.keyframes } : {}),
            ...(opts.audio ? { audioBase64: await blobToBase64(opts.audio.blob), audioMimeType: opts.audio.blob.type || 'audio/wav', audioDurationSec: opts.audio.seconds } : {}),
            ...(opts.referenceImages?.length ? { referenceImages: opts.referenceImages } : {}),
            ...(opts.sourceVideo ? { sourceVideoBase64: await blobToBase64(opts.sourceVideo), sourceVideoMimeType: opts.sourceVideo.type || 'video/mp4' } : {}),
            ...(opts.refImages?.length ? { shotRefImages: opts.refImages } : {}),
            ...(opts.shotMode ? { shotMode: opts.shotMode } : {}),
            ...(opts.sourceVideo && opts.sourceSeconds ? { sourceSeconds: opts.sourceSeconds } : {}),
            ...(opts.makerSettings && Object.keys(opts.makerSettings).length ? { makerSettings: opts.makerSettings } : {}),
            prompt, durationSeconds: duration, aspectRatio: opts.aspectRatio ?? '16:9',
            provider: provider.id, providerKeys: providerKeys(),
            ...(opts.shot?.modelId ? { modelId: opts.shot.modelId } : {}),
            ...(opts.shot?.cameraMotion ? { cameraMotion: opts.shot.cameraMotion } : {}),
            ...(opts.shot?.fps ? { fps: opts.shot.fps } : {}),
            ...(opts.shot?.resolution ? { resolution: opts.shot.resolution } : {}),
            ...(opts.shot?.width && opts.shot?.height ? { width: opts.shot.width, height: opts.shot.height } : {}),
            ...(opts.shot?.bitrateMode ? { bitrateMode: opts.shot.bitrateMode } : {}),
            ...(opts.shot?.makerDraft ? { makerDraft: true } : {}),
            ...(typeof opts.shot?.generateAudio === 'boolean' ? { generateAudio: opts.shot.generateAudio } : {}),
            ...(opts.shot?.negativePrompt ? { negativePrompt: opts.shot.negativePrompt } : {}),
            ...(typeof opts.shot?.seed === 'number' ? { seed: opts.shot.seed } : {}),
            ...(opts.shot?.styleLora ? { styleLora: opts.shot.styleLora, styleLoraStrength: opts.shot.styleLoraStrength ?? STYLE_LORA_DEFAULT_STRENGTH } : {}),
            ...(tracks ? { motionTracks: tracks.motionTracks, motionTrackStrength: tracks.strength } : {}),
        }),
    });
    const data = await res.json().catch(() => ({}));
    // The size + length ride on the ledger row so the next estimate compares like with like (job-status sizeKey).
    const size = (await import('@/lib/job-status/job-status')).sizeKey({ width: opts.shot?.width, height: opts.shot?.height, resolution: opts.shot?.resolution, seconds: duration });
    let usageId: string | undefined;
    try { usageId = (await import('@/lib/fetchAI')).recordUsageFromResponse(data, size ? { size } : undefined); } catch { /* ledger is best-effort */ }
    // Lost-clip fix (t_f88a92d1): the job outlived our poll deadline but is still running and
    // already billed — never surface this as a failure, never retry the paid call. Persist the
    // pollToken so the caller can resume it later instead of losing an already-billed clip.
    if (res.ok && data?.pending === true) {
        if (!data.pollToken) throw new Error(`${provider.name} is still being made, but the server sent no way to check on it later — try reloading in a bit.`);
        return {
            pending: true,
            jobId: String(data.jobId ?? ''),
            pollToken: String(data.pollToken),
            manifestId: String(data.manifestId ?? ''),
            modelId: data.modelId ? String(data.modelId) : undefined,
            message: String(data.message || `${provider.name} is still being made — StoryTown will bring it in when it lands.`),
        };
    }
    if (!res.ok || !data.videoUrl) throw new Error(data.friendly || data.error || `${provider.name} didn't return a video.`);
    opts.onMade?.();
    // Made + billed from here on: a failed download/save throws MadeNotSavedError (URL kept), never a lost take.
    const url = await saveMakerResult(data.videoUrl as string, 'video', provider.name, `${provider.name} — ${prompt.slice(0, 40)}`);
    return {
        url,
        provider: (data.provider as string) || provider.id,
        duration,
        // REAL billed cost + wall-clock, straight off the response's _usage
        // (respondWithUsage attaches it). null when the server omitted it —
        // the AD must never show a made-up price.
        costUsd: readBilledCost(data),
        latencyMs: readBilledLatency(data),
        ...(data.madeWith ? { madeWith: data.madeWith } : {}),
        ...(data.makerDraft ? { makerDraft: data.makerDraft } : {}),
        ...(usageId ? { usageId } : {}),
    };
}

/* ─── _usage reads (the ONE place we pull cost/latency off a response) ───
   respondWithUsage attaches `_usage: { estimatedCost, latencyMs, ... }`.
   These two keep that read in one spot so animate/changeVideo (and any
   future caller) never hand-parse the field. Absent → null, never 0, so
   the UI can say "cost unknown" instead of "free". */

/** The billed USD from a response body's `_usage.estimatedCost`, or null. */
export function readBilledCost(data: unknown): number | null {
    const u = (data as { _usage?: { estimatedCost?: unknown } } | null)?._usage;
    const n = Number(u?.estimatedCost);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The call's wall-clock ms from a response body's `_usage.latencyMs`, or null. */
export function readBilledLatency(data: unknown): number | null {
    const u = (data as { _usage?: { latencyMs?: unknown } } | null)?._usage;
    const n = Number(u?.latencyMs);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Video to Video (Restyle / Reimagine, 2026-10-18): change a clip, keep its motion. The ONE function the
 *  clip menu and the AD both call. Goes through /api/generate-video → the Studio Bridge (Luma Modify on the
 *  user's fal key). The result is kept durably (keepResult) and returned. */
export async function changeVideo(opts: {
    source: Blob; prompt: string; how: 'restyle' | 'reimagine'; seconds: number; aspectRatio?: string; provider?: VideoProviderInfo;
    /** VIDEO-GRID: the cell's exact model — without it the door ran its own default model. */
    modelId?: string; resolution?: string;
    /** The source file's own pixels (probed) — a source-sized engine (LTX-2 19B) makes + bills exactly these. */
    sourceSize?: { w: number; h: number };
}): Promise<AnimateResult> {
    // Tested 2026-10-18 on his fal key: adhere_2 keeps the walk, pose, props and set and changes the look (= Restyle);
    // flex_2 replaces the person and the place (= Reimagine).
    const mode = opts.how === 'reimagine' ? 'flex_2' : 'adhere_2';
    if (opts.source.size > 30 * 1024 * 1024) throw new Error('This clip is too big to send for Video to Video (over 30 MB). Trim it shorter first.');
    const res = await fetch('/api/generate-video', {
        method: 'POST', headers: await getAuthHeaders(),
        body: JSON.stringify({
            sourceVideoBase64: await blobToBase64(opts.source), sourceVideoMimeType: opts.source.type || 'video/mp4',
            v2vMode: mode, prompt: opts.prompt, durationSeconds: Math.max(1, Math.round(opts.seconds)),
            aspectRatio: opts.aspectRatio ?? '16:9', provider: opts.provider?.id ?? 'fal-luma-modify', providerKeys: providerKeys(),
            ...(opts.modelId ? { modelId: opts.modelId } : {}), ...(opts.resolution ? { resolution: opts.resolution } : {}),
            // The card priced the file's exact length (not durationSeconds' whole second) and pixels — send the same.
            ...(opts.sourceSize ? { sourceWidth: opts.sourceSize.w, sourceHeight: opts.sourceSize.h, sourceSeconds: opts.seconds } : {}),
        }),
    });
    const data = await res.json().catch(() => ({}));
    try { (await import('@/lib/fetchAI')).recordUsageFromResponse(data); } catch { /* ledger is best-effort */ }
    if (!res.ok || !data.videoUrl) throw new Error(data.friendly || data.error || 'Video to Video returned no video.');
    const raw = data.videoUrl as string;
    const fetchUrl = raw.startsWith('http') ? `/api/proxy-media?url=${encodeURIComponent(raw)}` : raw;
    const blob = await fetch(fetchUrl).then(r => {
        if (!r.ok) throw new Error(`The video was made but couldn't be downloaded (HTTP ${r.status}).`);
        return r.blob();
    });
    // bin-labels: a plain name ("Reimagined with Luma Ray 2 Modify"), never the prompt; the words sent ride in the recipe.
    const tool = opts.how === 'reimagine' ? 'Reimagine' : 'Restyle';
    const providerId = (data.provider as string) || opts.provider?.id || 'fal-luma-modify';
    const url = await keepResult(blob, 'video', `${tool === 'Reimagine' ? 'Reimagined' : 'Restyled'} with ${opts.provider?.name ?? providerId}`, {
        modifier: tool, recipe: { tool, engine: providerId, params: { prompt: opts.prompt, ...(opts.modelId ? { modelId: opts.modelId } : {}), ...(opts.provider?.name ? { modelName: opts.provider.name } : {}) }, timestamp: Date.now() },
    });
    return {
        url,
        provider: (data.provider as string) || 'fal-luma-modify',
        duration: opts.seconds,
        costUsd: readBilledCost(data),
        latencyMs: readBilledLatency(data),
    };
}

/** Race `p` against a timeout: resolves with `p`'s value if it settles first, else `fallback`
 *  after `ms`. The timer is always cleared once either side settles — never left dangling. Used
 *  because Chromium never fires `<video>`/`<img>` load events in a hidden/background tab, so a
 *  bare `await` on those events can hang forever (MUYB-E4). */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), ms); });
    return Promise.race([p, timeout]).then(
        (v) => { clearTimeout(timer); return v; },
        (e) => { clearTimeout(timer); throw e; },
    );
}

/** Video size + length, read from the file itself. Hidden-tab-safe (MUYB-E4): Chromium defers
 *  media loading when the tab is backgrounded, so `loadedmetadata`/`decode()` may never fire —
 *  every wait here is time-boxed via `withTimeout` so this never hangs the caller forever. */
export async function probeMedia(url: string, kind: 'video' | 'image'): Promise<{ width?: number; height?: number; duration?: number }> {
    if (kind === 'image') {
        const img = new Image(); img.src = url;
        await withTimeout(img.decode().catch(() => undefined), 8000, undefined);
        return { width: img.naturalWidth || undefined, height: img.naturalHeight || undefined };
    }
    const v = document.createElement('video'); v.preload = 'metadata'; v.src = url;
    await withTimeout(new Promise<void>((ok) => { v.onloadedmetadata = () => ok(); v.onerror = () => ok(); }), 8000, undefined);
    return { width: v.videoWidth || undefined, height: v.videoHeight || undefined, duration: Number.isFinite(v.duration) ? v.duration : undefined };
}

/* ─── Segments: cut a slice of sound to a WAV (in the browser) ─── */

/** Decode `src` and return [fromSec, fromSec + seconds) as a 16-bit PCM WAV (stereo kept). */
export async function sliceAudioToWav(src: string, fromSec: number, seconds: number): Promise<Blob> {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Couldn't read the sound file (HTTP ${res.status}). Reconnect the footage and try again.`);
    const ctx = new AudioContext();
    try {
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        const rate = buf.sampleRate;
        const start = Math.max(0, Math.floor(fromSec * rate));
        const end = Math.min(buf.length, Math.floor((fromSec + seconds) * rate));
        if (end - start < rate * 0.5) throw new Error('That piece of sound is too short (or past the end of the file).');
        const ch = Math.min(2, buf.numberOfChannels);
        const frames = end - start;
        const out = new DataView(new ArrayBuffer(44 + frames * ch * 2));
        const w = (o: number, t: string) => { for (let i = 0; i < t.length; i++) out.setUint8(o + i, t.charCodeAt(i)); };
        w(0, 'RIFF'); out.setUint32(4, 36 + frames * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
        out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, rate, true);
        out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
        w(36, 'data'); out.setUint32(40, frames * ch * 2, true);
        const data = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
        let o = 44;
        for (let i = start; i < end; i++) for (let c = 0; c < ch; c++) {
            const v = Math.max(-1, Math.min(1, data[c][i]));
            out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2;
        }
        return new Blob([out.buffer], { type: 'audio/wav' });
    } finally {
        void ctx.close();
    }
}
