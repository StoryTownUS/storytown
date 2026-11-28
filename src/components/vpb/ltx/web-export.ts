'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — web film export engine (Muybridge 6a / 6a-2).

   Renders the LTX editor timeline to an MP4 (H.264/AAC) or WebM (VP9/Opus)
   Blob, entirely in the browser, streaming frame-by-frame (never holding a
   full film in memory). ENGINE ONLY — no UI, no window. Card 6b wires the
   Export Timeline… window to `renderTimelineWeb`.

   Compositing mirrors ProgramMonitor.tsx EXACTLY — this file imports its
   pure compositing/selection functions (exported for 6a-2: getTopVisibleClipAtTime,
   getDissolveAtTime, getActiveTextClips, getActiveLetterbox, getCompositingStack,
   getClipTargetTime) rather than re-deriving the rules:
     - higher trackIndex draws on top; same-track ties go to the LATER array index
       (`getTopVisibleClipAtTime`'s arrayIndex rule); a track with `enabled === false`
       is skipped entirely.
     - when the topmost visible clip's opacity is 100, lower tracks are not drawn at
       all (`getCompositingStack`: only revealed when <100).
     - dissolve transitions crossfade the outgoing/incoming pair (`getDissolveAtTime`).
     - fade-to-black/white reduces the clip's own opacity (`getClipEffectStyles`) AND
       switches the backdrop fill color for the duration of the fade.
     - wipes are a canvas clip-rect derived from `getClipEffectStyles`'s `clipPath`
       (itself built by `getWipeClipPath`) — see `parseInsetRect`.
     - color correction is `getClipEffectStyles(...).filter` used verbatim as `ctx.filter`.
     - per clip: trimStart / speed / reversed / trimEnd decide the SOURCE time via
       `getClipTargetTime` (clamped to the decoded media's real length) once a video
       resource is open; flipH/flipV mirror the frame; picture clips hold one still.
     - text clips (`getActiveTextClips`) draw per `textStyle` (font/size/position/color/
       stroke/shadow/background). Adjustment-clip letterbox (`getActiveLetterbox`) is
       derived per-frame from the clips, not a single static value. Effects stay OFF
       (upstream hides them too: "effects are not applied during export").

   Sound: every audible sound source (audio clips + video clips' own track) is decoded
   and mixed with an OfflineAudioContext (48 kHz stereo). A track's `muted`/`solo` state
   decides audibility (soloing any track silences every non-solo track). Reversed clips
   play their decoded audio reversed. A sound that fails to decode is a LOUD Error naming
   the clip — never a silent skip; a clip with no audio stream at all is fine (silent).

   Durable media: a clip's `mediaKey` is resolved via `resolveMediaUrl` — the
   SAME resolver the rest of the bridge uses. A clip with no mediaKey falls back
   to its own `path` (an http(s) URL); anything blob:-only and already dead is
   reported as a loud Error naming the clip, never a silent skip.

   Performance: video frames are decoded FORWARD, one `CanvasSink.canvases()` async
   iterator per clip advanced as the timeline time increases (random `getCanvas(t)` seeks
   are reserved for reversed clips, which must play backwards). `poolSize: 2` keeps VRAM
   bounded. See `ClipMediaCache.getVideoCanvas`.
   ═══════════════════════════════════════════════════════════════ */

import {
    Output,
    Mp4OutputFormat,
    WebMOutputFormat,
    BufferTarget,
    UrlSource,
    Input,
    ALL_FORMATS,
    CanvasSource,
    AudioBufferSource,
    CanvasSink,
    AudioBufferSink,
    canEncodeVideo,
    canEncodeAudio,
    type InputVideoTrack,
    type WrappedCanvas,
} from 'mediabunny';
import type { CSSProperties } from 'react';
import type { Track, TimelineClip } from '@ltx-editor/types/project-model';
import { DEFAULT_COLOR_CORRECTION } from '@ltx-editor/types/project-model';
import { getClipEffectStyles, getTransitionBgColor } from '@ltx-editor/views/editor/video-editor-utils';
import {
    getTopVisibleClipAtTime,
    getDissolveAtTime,
    getActiveTextClips,
    getActiveLetterbox,
    getCompositingStack,
    getClipTargetTime,
} from '@ltx-editor/views/editor/ProgramMonitor';
import { resolveMediaUrl } from '@/lib/media-url-cache';

/* ───────────────────────── Types ───────────────────────── */

export interface WebExportLetterbox {
    ratio: number;
    color: string;
    opacity: number; // 0..1
}

export interface WebExportSubtitleStyle {
    fontSize: number;
    fontFamily: string;
    fontWeight: 'normal' | 'bold';
    color: string;
    backgroundColor: string;
    position: 'top' | 'bottom' | string;
    italic: boolean;
}

export interface WebExportSubtitle {
    text: string;
    startTime: number;
    endTime: number;
    style: WebExportSubtitleStyle;
}

/** A timeline clip the way the web export engine needs it. NOT `ExportClipData` —
 *  the desktop ffmpeg path owns that type; this is a NEW type so the two never collide.
 *  `.source` (card 6b) carries the editor's real TimelineClip — transitions, color
 *  correction, textStyle, letterbox, reversed audio etc. When `.source` is absent (a
 *  clip built outside `toWebExportInput`, e.g. older tests) a neutral stub with no
 *  transitions/color-correction is used, so behavior degrades to the pre-6a-2 engine. */
export interface WebExportClip {
    id: string;
    type: 'video' | 'image' | 'audio' | 'text' | 'adjustment';
    /** Durable media key (preferred — resolved via `resolveMediaUrl`). */
    mediaKey?: string | null;
    /** Fallback when there is no mediaKey: an http(s)/blob/data URL. */
    path?: string | null;
    startTime: number;
    duration: number;
    trimStart: number;
    trimEnd: number;
    speed: number;
    reversed: boolean;
    flipH: boolean;
    flipV: boolean;
    /** 0..100, matches the editor's own clip.opacity convention. */
    opacity: number;
    trackIndex: number;
    muted: boolean;
    /** 0..1. */
    volume: number;
    /** The editor's own clip object this was built from (card 6b `toWebExportInput`) — carries
     *  transitionIn/Out, colorCorrection, textStyle, letterbox, effects etc. */
    source?: TimelineClip;
}

export type WebExportCodec = 'h264' | 'vp9';

export interface WebExportSettings {
    codec: WebExportCodec;
    width: number;
    height: number;
    fps: number;
    /** CRF for h264 (lower = better), Mbps bitrate for vp9. */
    quality: number;
}

export interface WebExportInput {
    clips: WebExportClip[];
    tracks: Track[];
    subtitles: WebExportSubtitle[];
    /** Static fallback letterbox, used only when no adjustment clip supplies one at time t
     *  (see `activeLetterboxAt`). */
    letterbox: WebExportLetterbox | null;
    settings: WebExportSettings;
}

export interface WebExportProgressCallback {
    (progress: number, label: string): void;
}

export interface WebExportOptions {
    onProgress?: WebExportProgressCallback;
    signal?: AbortSignal;
}

/* ───────────────────────── Pure helpers (no DOM, testable) ───────────────────────── */

export interface ExportLayer {
    clip: WebExportClip;
    /** Time in the SOURCE media to decode/draw, seconds (naive — ignores decoded media
     *  length; the real clamp happens at draw time via `getClipTargetTime`). Meaningless
     *  for 'image' clips. */
    sourceTime: number;
    /** Absolute timeline time this layer is drawn at, seconds. */
    absoluteTime: number;
    /** 0..1 */
    opacity: number;
    /** `ctx.filter` string (color correction), if any. */
    filterCss?: string;
    /** Raw CSS `clip-path: inset(...)` string (wipe transitions) — see `parseInsetRect`. */
    clipPathCss?: string;
}

/** Which clips are visible at time `t`, bottom→top, each with its own SOURCE time.
 *  Mirrors ProgramMonitor's getTopVisibleClipAtTime + getCompositingStack: the topmost
 *  visible clip (by trackIndex) always draws; lower tracks are included ONLY when the
 *  top clip's opacity is below 100 (otherwise they're fully hidden — no need to decode
 *  or draw them). A disabled track (`tracks[i].enabled === false`) never contributes.
 *  A gap (nothing visible) returns []. Kept exactly as-is (6a) for back-compat —
 *  `transitionAt` below is the 6a-2 replacement used by `renderTimelineWeb` (adds
 *  transitions/color correction/wipes). */
export function layersAt(clips: WebExportClip[], tracks: Track[], t: number): ExportLayer[] {
    const mediaClips = clips.filter(c => c.type === 'video' || c.type === 'image');
    const visible = mediaClips.filter(c =>
        tracks[c.trackIndex]?.enabled !== false
        && t >= c.startTime
        && t < c.startTime + c.duration,
    );
    if (visible.length === 0) return [];

    const active = visible.reduce((best, c) => (c.trackIndex > best.trackIndex ? c : best));
    const activeOpacity = (active.opacity ?? 100) / 100;

    const layers: ExportLayer[] = [];
    if (activeOpacity < 1) {
        const below = visible
            .filter(c => c.id !== active.id && c.trackIndex < active.trackIndex)
            .sort((a, b) => a.trackIndex - b.trackIndex);
        for (const c of below) layers.push(toLayer(c, t, (c.opacity ?? 100) / 100));
    }
    layers.push(toLayer(active, t, activeOpacity));
    return layers;
}

function toLayer(clip: WebExportClip, t: number, opacity: number): ExportLayer {
    if (clip.type === 'image') {
        // A still holds for its whole duration — no meaningful source time.
        return { clip, sourceTime: 0, absoluteTime: t, opacity };
    }
    const local = t - clip.startTime;
    const speed = clip.speed || 1;
    // `clip.duration` is already the USABLE length at `speed` (editor invariant), so the
    // amount of source media it consumes is `duration * speed` — no decoded-duration needed.
    const usableSourceSpan = clip.duration * speed;
    const sourceTime = clip.reversed
        ? clip.trimStart + usableSourceSpan - local * speed
        : clip.trimStart + local * speed;
    return { clip, sourceTime, absoluteTime: t, opacity };
}

/** Builds a neutral `TimelineClip` stand-in for a `WebExportClip` with no `.source` —
 *  no transitions, no color correction, no letterbox/textStyle — so the monitor's
 *  pure functions (which all expect a real `TimelineClip`) have something to read. */
function stubTimelineClip(c: WebExportClip): TimelineClip {
    return {
        id: c.id,
        assetId: null,
        type: c.type,
        startTime: c.startTime,
        duration: c.duration,
        trimStart: c.trimStart,
        trimEnd: c.trimEnd,
        speed: c.speed,
        reversed: c.reversed,
        muted: c.muted,
        volume: (c.volume ?? 1) * 100,
        trackIndex: c.trackIndex,
        asset: null,
        flipH: c.flipH,
        flipV: c.flipV,
        transitionIn: { type: 'none', duration: 0.5 },
        transitionOut: { type: 'none', duration: 0.5 },
        colorCorrection: DEFAULT_COLOR_CORRECTION,
        opacity: c.opacity,
    };
}

function effectiveSource(c: WebExportClip): TimelineClip {
    return c.source ?? stubTimelineClip(c);
}

function clipDisplayName(clip: WebExportClip): string {
    return clip.source?.importedName || clip.id;
}

function styleOpacityOf(style: CSSProperties, fallbackRawOpacity100: number): number {
    if (typeof style.opacity === 'number') return style.opacity;
    if (typeof style.opacity === 'string') {
        const n = Number(style.opacity);
        if (Number.isFinite(n)) return n;
    }
    return (fallbackRawOpacity100 ?? 100) / 100;
}

function toEffectLayer(clip: WebExportClip, t: number, opacity: number, style?: CSSProperties): ExportLayer {
    const base = toLayer(clip, t, opacity);
    if (!style) return base;
    return {
        ...base,
        filterCss: typeof style.filter === 'string' && style.filter !== '' ? style.filter : undefined,
        clipPathCss: typeof style.clipPath === 'string' && style.clipPath !== '' ? style.clipPath : undefined,
    };
}

/** The background color to fill before drawing, when a fade-to-black/white transition
 *  is active on `source` at `timeInClip` (mirrors the window checks `getClipEffectStyles`
 *  uses for its own opacity reduction, paired with `getTransitionBgColor`). */
function activeFadeBg(source: TimelineClip, timeInClip: number): 'black' | 'white' | null {
    const tIn = source.transitionIn;
    if (tIn && tIn.duration > 0 && timeInClip < tIn.duration) {
        const bg = getTransitionBgColor(tIn.type);
        if (bg === 'black' || bg === 'white') return bg;
    }
    const tOut = source.transitionOut;
    if (tOut && tOut.duration > 0) {
        const timeFromEnd = source.duration - timeInClip;
        if (timeFromEnd < tOut.duration) {
            const bg = getTransitionBgColor(tOut.type);
            if (bg === 'black' || bg === 'white') return bg;
        }
    }
    return null;
}

export interface TransitionFrame {
    layers: ExportLayer[];
    /** Backdrop to fill before drawing `layers` — 'black' unless a fade-to-white
     *  transition is active on the top clip right now. */
    bgColor: 'black' | 'white';
}

/** The 6a-2 replacement for `layersAt`: same trackIndex/enabled/compositing rules, PLUS
 *  dissolve crossfades, fade-to-black/white backdrop switching, wipe clip-paths and color
 *  correction — all read from each clip's `.source` via `getClipEffectStyles`, and the
 *  active-clip/dissolve-pair/compositing-stack SELECTION itself delegated verbatim to
 *  ProgramMonitor's own (now-exported) `getTopVisibleClipAtTime` / `getDissolveAtTime` /
 *  `getCompositingStack` so the two never drift apart. */
export function transitionAt(clips: WebExportClip[], tracks: Track[], t: number): TransitionFrame {
    const mediaExportClips = clips.filter(c => c.type === 'video' || c.type === 'image');
    const mediaSourceClips = mediaExportClips.map(effectiveSource);
    const byId = new Map(mediaExportClips.map(c => [c.id, c] as const));

    const activeSource = getTopVisibleClipAtTime(mediaSourceClips, tracks, t);
    if (!activeSource) return { layers: [], bgColor: 'black' };
    const active = byId.get(activeSource.id);
    if (!active) return { layers: [], bgColor: 'black' };

    const layers: ExportLayer[] = [];
    const stack = getCompositingStack(mediaSourceClips, tracks, activeSource, t);
    for (const s of stack) {
        const c = byId.get(s.id);
        if (c) layers.push(toLayer(c, t, (c.opacity ?? 100) / 100));
    }

    const dissolve = getDissolveAtTime(mediaSourceClips, tracks, t);
    let bgColor: 'black' | 'white' = 'black';

    if (dissolve && (dissolve.pair.outgoing.id === activeSource.id || dissolve.pair.incoming.id === activeSource.id)) {
        const outgoing = byId.get(dissolve.pair.outgoing.id);
        const incoming = byId.get(dissolve.pair.incoming.id);
        if (outgoing && incoming) {
            const outStyle = getClipEffectStyles(effectiveSource(outgoing), t - outgoing.startTime);
            const inStyle = getClipEffectStyles(effectiveSource(incoming), t - incoming.startTime);
            const outOpacity = (1 - dissolve.progress) * styleOpacityOf(outStyle, outgoing.opacity);
            const inOpacity = dissolve.progress * styleOpacityOf(inStyle, incoming.opacity);
            layers.push(toEffectLayer(outgoing, t, outOpacity, outStyle));
            layers.push(toEffectLayer(incoming, t, inOpacity, inStyle));
        }
    } else {
        const style = getClipEffectStyles(effectiveSource(active), t - active.startTime);
        layers.push(toEffectLayer(active, t, styleOpacityOf(style, active.opacity), style));
        const bg = activeFadeBg(effectiveSource(active), t - active.startTime);
        if (bg) bgColor = bg;
    }

    return { layers, bgColor };
}

/** Active text clips at time `t`, sorted bottom→top by trackIndex — mirrors
 *  ProgramMonitor's `getActiveTextClips` (a clip with no `textStyle` never qualifies). */
export function textLayersAt(clips: WebExportClip[], tracks: Track[], t: number): WebExportClip[] {
    const textExportClips = clips.filter(c => c.type === 'text' && Boolean(effectiveSource(c).textStyle));
    const byId = new Map(textExportClips.map(c => [c.id, c] as const));
    const textSourceClips = textExportClips.map(effectiveSource);
    const active = getActiveTextClips(textSourceClips, tracks, t);
    const out: WebExportClip[] = [];
    for (const s of active) {
        const c = byId.get(s.id);
        if (c) out.push(c);
    }
    return out;
}

/** The letterbox that SHOULD be drawn at time `t`, derived from adjustment clips exactly
 *  like ProgramMonitor's `getActiveLetterbox` (higher trackIndex wins). `null` when no
 *  adjustment clip with `letterbox.enabled` covers `t` — the caller falls back to any
 *  static `WebExportInput.letterbox`. */
export function activeLetterboxAt(clips: WebExportClip[], tracks: Track[], t: number): WebExportLetterbox | null {
    const adjustmentSourceClips = clips.filter(c => c.type === 'adjustment').map(effectiveSource);
    const state = getActiveLetterbox(adjustmentSourceClips, tracks, t);
    if (!state) return null;
    return { ratio: state.ratio, color: state.color, opacity: state.opacity };
}

/** Parses a CSS `inset(top right bottom left)` string (percentages) — exactly what
 *  `getWipeClipPath` produces (via `getClipEffectStyles`'s `clipPath`) — into a canvas
 *  clip rectangle. Returns `null` for anything that isn't a 4-value inset(). */
export function parseInsetRect(
    insetCss: string | undefined,
    outW: number,
    outH: number,
): { x: number; y: number; w: number; h: number } | null {
    if (!insetCss) return null;
    const m = insetCss.match(/^inset\(([^)]+)\)$/);
    if (!m) return null;
    const parts = m[1].trim().split(/\s+/).map(tok => {
        const pct = parseFloat(tok);
        return Number.isFinite(pct) ? pct / 100 : 0;
    });
    if (parts.length !== 4) return null;
    const [top, right, bottom, left] = parts;
    const x = left * outW;
    const y = top * outH;
    const w = Math.max(0, outW - (left + right) * outW);
    const h = Math.max(0, outH - (top + bottom) * outH);
    return { x, y, w, h };
}

export interface AudioPlanEntry {
    clipId: string;
    type: 'audio' | 'video';
    /** Timeline placement, seconds. */
    start: number;
    /** Offset into the source media, seconds (= clip.trimStart). */
    offset: number;
    /** Timeline duration, seconds. */
    duration: number;
    /** 0..1 */
    volume: number;
    speed: number;
    reversed: boolean;
}

/** Every sound's start/offset/duration/volume. Muted clips are absent. Track-enabled
 *  filtering is the CALLER's job (pre-filter `clips` by `tracks[c.trackIndex]?.enabled`)
 *  — this function only knows about clips, matching the card's exact signature. Kept
 *  as-is (6a) for back-compat; `soundPlan` below additionally honors track mute/solo. */
export function audioPlan(clips: WebExportClip[]): AudioPlanEntry[] {
    return clips
        .filter(c => (c.type === 'audio' || c.type === 'video') && !c.muted)
        .map(c => ({
            clipId: c.id,
            type: c.type as 'audio' | 'video',
            start: c.startTime,
            offset: c.trimStart,
            duration: c.duration,
            volume: c.volume ?? 1,
            speed: c.speed || 1,
            reversed: !!c.reversed,
        }));
}

/** A track is audible when it isn't muted AND, if ANY track is soloed, it is one of the
 *  solo'd ones (soloing silences every non-solo track). An unknown track (index out of
 *  range) is treated as audible so a clip is never silently dropped by a data bug. */
export function trackAudible(track: Track | undefined, anySolo: boolean): boolean {
    if (!track) return true;
    if (track.muted) return false;
    if (anySolo) return !!track.solo;
    return true;
}

/** `audioPlan`, but first drops clips on a track that `trackAudible` says is silent
 *  (mute / solo rules) — the 6a-2 sound plan `renderTimelineWeb` actually uses. */
export function soundPlan(clips: WebExportClip[], tracks: Track[]): AudioPlanEntry[] {
    const anySolo = tracks.some(tr => tr.solo);
    const audible = clips.filter(c => trackAudible(tracks[c.trackIndex], anySolo));
    return audioPlan(audible);
}

/* ───────────────────────── Errors ───────────────────────── */

export class WebExportAbortedError extends Error {
    constructor() {
        super('Export cancelled.');
        this.name = 'AbortError';
    }
}

function isAborted(signal?: AbortSignal): boolean {
    return !!signal?.aborted;
}

/* ───────────────────────── Media resolution + decode caches ───────────────────────── */

async function resolveClipUrl(clip: WebExportClip): Promise<string> {
    if (clip.mediaKey) {
        const url = await resolveMediaUrl(clip.mediaKey);
        if (url) return url;
    }
    if (clip.path && !clip.path.startsWith('blob:') && !clip.path.startsWith('data:')) {
        return clip.path;
    }
    if (clip.path) return clip.path; // a live-session blob/data URL is still openable NOW
    throw new Error(`Export: clip "${clip.id}" has no media (its link may be offline) — relink it before exporting.`);
}

interface VideoClipResource {
    input: Input;
    videoTrack: InputVideoTrack | null;
    sink: CanvasSink | null;
    /** Decoded media length, seconds — 0 when unknown (computeDuration failed). Used to
     *  clamp the requested source time to the real media (never ask for a time past EOF). */
    mediaDuration: number;
    /** Forward-only async iterator state (6a-2 perf): avoids a random keyframe-seek per
     *  frame for the common forward-playing case. `null` iterator = exhausted or not yet
     *  started; `pendingCanvas` buffers a one-item lookahead past the requested time. */
    forwardIter: AsyncGenerator<WrappedCanvas, void, unknown> | null;
    lastCanvas: WrappedCanvas | null;
    pendingCanvas: WrappedCanvas | null;
}

interface ImageClipResource {
    bitmap: ImageBitmap;
}

/** Clamps a raw source time to `[0, mediaDuration]`; `mediaDuration <= 0` (unknown)
 *  disables the upper clamp. Exported standalone so the rule is unit-testable without
 *  decoding anything — the real draw path instead prefers `getClipTargetTime` (reused
 *  from ProgramMonitor) once a clip's actual decoded length is known. */
export function clampSourceTime(sourceTime: number, mediaDuration: number): number {
    if (!Number.isFinite(mediaDuration) || mediaDuration <= 0) return Math.max(0, sourceTime);
    return Math.max(0, Math.min(mediaDuration, sourceTime));
}

class ClipMediaCache {
    private video = new Map<string, Promise<VideoClipResource>>();
    private image = new Map<string, Promise<ImageClipResource>>();
    private readonly outW: number;
    private readonly outH: number;

    constructor(outW: number, outH: number) {
        this.outW = outW;
        this.outH = outH;
    }

    async getVideo(clip: WebExportClip): Promise<VideoClipResource> {
        let p = this.video.get(clip.id);
        if (!p) {
            p = (async () => {
                const url = await resolveClipUrl(clip);
                const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS });
                const videoTrack = await input.getPrimaryVideoTrack();
                const sink = videoTrack
                    ? new CanvasSink(videoTrack, { width: this.outW, height: this.outH, fit: 'contain', poolSize: 2, alpha: true }) // cutout-as-take: a see-through clip keeps its alpha (mediabunny CanvasSinkOptions.alpha) so the tracks below show
                    : null;
                const mediaDuration = videoTrack ? await videoTrack.computeDuration().catch(() => 0) : 0;
                return {
                    input, videoTrack, sink, mediaDuration,
                    forwardIter: null, lastCanvas: null, pendingCanvas: null,
                };
            })();
            this.video.set(clip.id, p);
        }
        return p;
    }

    /** Returns the canvas for `sourceTime` (already clamped by the caller). Non-reversed
     *  clips are decoded with a forward async iterator advanced as `sourceTime` grows
     *  (mediabunny `CanvasSink.canvases()`), never re-seeking from a keyframe per frame.
     *  Reversed clips (sourceTime decreases over the clip's life) fall back to random
     *  access (`getCanvas`) since there is no cheap backwards iterator. */
    async getVideoCanvas(clip: WebExportClip, sourceTime: number): Promise<WrappedCanvas | null> {
        const resource = await this.getVideo(clip);
        if (!resource.sink) return null;

        if (clip.reversed) {
            return resource.sink.getCanvas(sourceTime);
        }

        if (resource.pendingCanvas) {
            if (resource.pendingCanvas.timestamp <= sourceTime) {
                resource.lastCanvas = resource.pendingCanvas;
                resource.pendingCanvas = null;
            } else {
                return resource.lastCanvas;
            }
        }

        if (!resource.forwardIter || (resource.lastCanvas && sourceTime < resource.lastCanvas.timestamp)) {
            resource.forwardIter = resource.sink.canvases(sourceTime);
            resource.lastCanvas = null;
            resource.pendingCanvas = null;
        }

        while (resource.forwardIter) {
            const { value, done } = await resource.forwardIter.next();
            if (done) {
                resource.forwardIter = null;
                break;
            }
            if (value.timestamp <= sourceTime) {
                resource.lastCanvas = value;
            } else {
                resource.pendingCanvas = value;
                break;
            }
        }

        return resource.lastCanvas;
    }

    async getImage(clip: WebExportClip): Promise<ImageClipResource> {
        let p = this.image.get(clip.id);
        if (!p) {
            p = (async () => {
                const url = await resolveClipUrl(clip);
                const res = await fetch(url);
                if (!res.ok) throw new Error(`Export: could not load the picture for clip "${clip.id}" (${res.status}).`);
                const blob = await res.blob();
                const bitmap = await createImageBitmap(blob);
                return { bitmap };
            })();
            this.image.set(clip.id, p);
        }
        return p;
    }

    async dispose(): Promise<void> {
        for (const p of this.video.values()) {
            try {
                const { input } = await p;
                (input as unknown as Disposable)[Symbol.dispose]?.();
            } catch { /* best-effort cleanup */ }
        }
        for (const p of this.image.values()) {
            try {
                const { bitmap } = await p;
                bitmap.close();
            } catch { /* best-effort cleanup */ }
        }
        this.video.clear();
        this.image.clear();
    }
}

/* ───────────────────────── Drawing ───────────────────────── */

function drawContainFit(
    ctx: OffscreenCanvasRenderingContext2D,
    source: CanvasImageSource,
    naturalW: number,
    naturalH: number,
    outW: number,
    outH: number,
): void {
    const scale = Math.min(outW / naturalW, outH / naturalH);
    const w = naturalW * scale;
    const h = naturalH * scale;
    const x = (outW - w) / 2;
    const y = (outH - h) / 2;
    ctx.drawImage(source, x, y, w, h);
}

async function drawLayer(
    ctx: OffscreenCanvasRenderingContext2D,
    cache: ClipMediaCache,
    layer: ExportLayer,
    outW: number,
    outH: number,
): Promise<void> {
    const { clip, opacity } = layer;
    if (opacity <= 0) return;

    ctx.save();
    ctx.globalAlpha = opacity;
    if (layer.filterCss) ctx.filter = layer.filterCss;
    const rect = layer.clipPathCss ? parseInsetRect(layer.clipPathCss, outW, outH) : null;
    if (rect) {
        ctx.beginPath();
        ctx.rect(rect.x, rect.y, rect.w, rect.h);
        ctx.clip();
    }
    if (clip.flipH || clip.flipV) {
        ctx.translate(clip.flipH ? outW : 0, clip.flipV ? outH : 0);
        ctx.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);
    }

    try {
        if (clip.type === 'image') {
            const { bitmap } = await cache.getImage(clip);
            drawContainFit(ctx, bitmap, bitmap.width, bitmap.height, outW, outH);
        } else {
            const resource = await cache.getVideo(clip);
            if (resource.sink) {
                // Prefer the REAL clamp (needs the decoded media's actual length) via the
                // exact function ProgramMonitor uses; fall back to the naive sourceTime
                // when the media's duration is unknown.
                const sourceTime = resource.mediaDuration > 0
                    ? getClipTargetTime(clip.source ?? stubTimelineClip(clip), resource.mediaDuration, layer.absoluteTime)
                    : clampSourceTime(layer.sourceTime, resource.mediaDuration);
                const wrapped = await cache.getVideoCanvas(clip, Math.max(0, sourceTime));
                if (wrapped) ctx.drawImage(wrapped.canvas, 0, 0, outW, outH);
            }
        }
    } finally {
        ctx.restore();
    }
}

function drawLetterbox(
    ctx: OffscreenCanvasRenderingContext2D,
    letterbox: WebExportLetterbox,
    outW: number,
    outH: number,
): void {
    const targetH = outW / letterbox.ratio;
    ctx.save();
    ctx.globalAlpha = letterbox.opacity;
    ctx.fillStyle = letterbox.color;
    if (targetH < outH) {
        const barH = (outH - targetH) / 2;
        ctx.fillRect(0, 0, outW, barH);
        ctx.fillRect(0, outH - barH, outW, barH);
    } else {
        const targetW = outH * letterbox.ratio;
        const barW = (outW - targetW) / 2;
        ctx.fillRect(0, 0, barW, outH);
        ctx.fillRect(outW - barW, 0, barW, outH);
    }
    ctx.restore();
}

function drawSubtitle(
    ctx: OffscreenCanvasRenderingContext2D,
    subtitle: WebExportSubtitle,
    outW: number,
    outH: number,
): void {
    const style = subtitle.style;
    const fontSize = style.fontSize || 32;
    const weight = style.fontWeight === 'bold' ? 'bold ' : '';
    const italic = style.italic ? 'italic ' : '';
    ctx.save();
    ctx.font = `${italic}${weight}${fontSize}px ${style.fontFamily || 'sans-serif'}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const x = outW / 2;
    const marginFrac = 0.08;
    const y = style.position === 'top' ? outH * marginFrac : outH * (1 - marginFrac);

    const lines = subtitle.text.split('\n');
    const lineHeight = fontSize * 1.3;
    const totalH = lineHeight * lines.length;
    const startY = style.position === 'top' ? y + lineHeight / 2 : y - totalH + lineHeight / 2;

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const ly = startY + i * lineHeight;
        if (style.backgroundColor && style.backgroundColor !== 'transparent') {
            const metrics = ctx.measureText(line);
            const padX = 12;
            const padY = 6;
            ctx.fillStyle = style.backgroundColor;
            ctx.fillRect(x - metrics.width / 2 - padX, ly - fontSize / 2 - padY, metrics.width + padX * 2, fontSize + padY * 2);
        }
        ctx.fillStyle = style.color || '#FFFFFF';
        ctx.fillText(line, x, ly);
    }
    ctx.restore();
}

function drawRoundedRect(
    ctx: OffscreenCanvasRenderingContext2D,
    x: number, y: number, w: number, h: number, r: number,
): void {
    if (r <= 0 || w <= 0 || h <= 0) {
        if (w > 0 && h > 0) ctx.fillRect(x, y, w, h);
        return;
    }
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
    ctx.fill();
}

/** Draws one text clip exactly as ProgramMonitor's text overlay does — same font/size
 *  (fontSize is in the editor's "percent of frame height × 0.05" unit, i.e. a 64 "vh%"
 *  value maps to `64 * 0.0005 * outH` px), position (percent of frame, centered on the
 *  anchor), color/background/stroke/shadow/letter-spacing/line-height. */
function drawTextLayer(
    ctx: OffscreenCanvasRenderingContext2D,
    clip: WebExportClip,
    outW: number,
    outH: number,
): void {
    const ts = clip.source?.textStyle;
    if (!ts) return;

    ctx.save();
    ctx.globalAlpha = (ts.opacity ?? 100) / 100;

    const fontPx = Math.max(1, ts.fontSize * 0.0005 * outH);
    ctx.font = `${ts.fontStyle === 'italic' ? 'italic ' : ''}${ts.fontWeight} ${fontPx}px ${ts.fontFamily}`;
    ctx.textAlign = ts.textAlign === 'left' || ts.textAlign === 'right' ? ts.textAlign : 'center';
    ctx.textBaseline = 'middle';
    if (ts.letterSpacing && 'letterSpacing' in ctx) {
        (ctx as unknown as { letterSpacing: string }).letterSpacing = `${ts.letterSpacing}px`;
    }

    const anchorX = (ts.positionX / 100) * outW;
    const anchorY = (ts.positionY / 100) * outH;
    const maxWidthPx = ts.maxWidth > 0 ? (ts.maxWidth / 100) * outW : undefined;
    const lines = ts.text.split('\n');
    const lineHeightPx = fontPx * (ts.lineHeight || 1.2);
    const totalH = lineHeightPx * lines.length;
    const startY = anchorY - totalH / 2 + lineHeightPx / 2;

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const ly = startY + i * lineHeightPx;
        const metrics = ctx.measureText(line);
        const lineW = maxWidthPx !== undefined ? Math.min(metrics.width, maxWidthPx) : metrics.width;
        const boxX = ts.textAlign === 'left' ? anchorX : ts.textAlign === 'right' ? anchorX - lineW : anchorX - lineW / 2;

        if (ts.backgroundColor && ts.backgroundColor !== 'transparent') {
            const pad = ts.padding || 0;
            ctx.save();
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.fillStyle = ts.backgroundColor;
            drawRoundedRect(ctx, boxX - pad, ly - fontPx / 2 - pad, lineW + pad * 2, fontPx + pad * 2, ts.borderRadius || 0);
            ctx.restore();
        }

        if (ts.shadowBlur > 0 || ts.shadowOffsetX !== 0 || ts.shadowOffsetY !== 0) {
            ctx.shadowColor = ts.shadowColor;
            ctx.shadowBlur = ts.shadowBlur;
            ctx.shadowOffsetX = ts.shadowOffsetX;
            ctx.shadowOffsetY = ts.shadowOffsetY;
        } else {
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
        }

        if (ts.strokeWidth > 0 && ts.strokeColor !== 'transparent') {
            ctx.lineWidth = ts.strokeWidth;
            ctx.strokeStyle = ts.strokeColor;
            ctx.strokeText(line, anchorX, ly);
        }
        ctx.fillStyle = ts.color;
        ctx.fillText(line, anchorX, ly);
    }
    ctx.restore();
}

/* ───────────────────────── Audio mix ───────────────────────── */

const MIX_SAMPLE_RATE = 48000;
const MIX_CHANNELS = 2;

function reverseAudioBufferInPlace(buf: AudioBuffer): void {
    for (let ch = 0; ch < buf.numberOfChannels; ch += 1) {
        buf.getChannelData(ch).reverse();
    }
}

/** Decodes a clip's audio into one 48kHz-stereo-copy-ready AudioBuffer. A clip with NO
 *  audio stream at all returns `null` (silent — not an error). A clip that HAS an audio
 *  stream but fails to decode throws a LOUD Error naming the clip — callers must NOT
 *  swallow this into a console.error. Reversed clips get their decoded audio reversed. */
async function decodeClipAudioBuffer(clip: WebExportClip): Promise<AudioBuffer | null> {
    const url = await resolveClipUrl(clip);
    const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS });
    let audioTrack;
    try {
        audioTrack = await input.getPrimaryAudioTrack();
    } catch (err) {
        (input as unknown as Disposable)[Symbol.dispose]?.();
        throw new Error(`Export: the sound of clip "${clipDisplayName(clip)}" couldn't be read — ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!audioTrack) {
        (input as unknown as Disposable)[Symbol.dispose]?.();
        return null; // no sound track at all — a silent clip, not an error
    }

    const sink = new AudioBufferSink(audioTrack);
    const usableSourceSpan = clip.duration * (clip.speed || 1);
    const from = clip.trimStart;
    const to = clip.trimStart + usableSourceSpan;

    const chunks: AudioBuffer[] = [];
    try {
        for await (const wrapped of sink.buffers(from, to)) {
            chunks.push(wrapped.buffer);
        }
    } catch (err) {
        (input as unknown as Disposable)[Symbol.dispose]?.();
        throw new Error(`Export: the sound of clip "${clipDisplayName(clip)}" couldn't be read — ${err instanceof Error ? err.message : String(err)}`);
    }
    (input as unknown as Disposable)[Symbol.dispose]?.();
    if (chunks.length === 0) return null;

    const totalFrames = chunks.reduce((n, b) => n + b.length, 0);
    const out = new AudioBuffer({ length: totalFrames, sampleRate: chunks[0].sampleRate, numberOfChannels: MIX_CHANNELS });
    let offset = 0;
    for (const chunk of chunks) {
        for (let ch = 0; ch < MIX_CHANNELS; ch += 1) {
            const srcCh = Math.min(ch, chunk.numberOfChannels - 1);
            out.copyToChannel(chunk.getChannelData(srcCh), ch, offset);
        }
        offset += chunk.length;
    }

    if (clip.reversed) reverseAudioBufferInPlace(out);
    return out;
}

/** Mixes every entry in `plan` into one AudioBuffer at 48kHz stereo, placed at its
 *  timeline position. Speed ≠ 1 is applied via `playbackRate` (this shifts pitch —
 *  there is no time-stretch here; callers should say so in their summary). A decode
 *  failure propagates LOUD (never caught-and-skipped here) — see `decodeClipAudioBuffer`. */
async function mixAudio(
    plan: AudioPlanEntry[],
    clipsById: Map<string, WebExportClip>,
    totalDuration: number,
    signal?: AbortSignal,
): Promise<AudioBuffer | null> {
    if (plan.length === 0) return null;

    const lengthFrames = Math.max(1, Math.ceil(totalDuration * MIX_SAMPLE_RATE));
    const ctx = new OfflineAudioContext(MIX_CHANNELS, lengthFrames, MIX_SAMPLE_RATE);

    let any = false;
    for (const entry of plan) {
        if (isAborted(signal)) throw new WebExportAbortedError();
        const clip = clipsById.get(entry.clipId);
        if (!clip) continue;
        const buffer = await decodeClipAudioBuffer(clip);
        if (!buffer) continue;

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = entry.speed || 1;
        const gain = ctx.createGain();
        gain.gain.value = entry.volume;
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start(Math.max(0, entry.start));
        any = true;
    }

    if (!any) return null;
    return ctx.startRendering();
}

/* ───────────────────────── Capability checks ───────────────────────── */

async function ensureAacEncoderAvailable(): Promise<void> {
    if (await canEncodeAudio('aac')) return;
    const mod = await import('@mediabunny/aac-encoder');
    mod.registerAacEncoder();
    if (!(await canEncodeAudio('aac'))) {
        throw new Error('This browser cannot encode AAC audio, even with the fallback encoder — try Chrome.');
    }
}

/* ───────────────────────── Main entry point ───────────────────────── */

/** ONE program frame at timeline time `t` — every visible track drawn the way the monitor shows it (the export's
 *  own per-frame drawing, shared by renderTimelineWeb and renderTimelineFrame). */
async function drawProgramFrame(
    ctx: OffscreenCanvasRenderingContext2D, mediaCache: ClipMediaCache,
    input: Pick<WebExportInput, 'clips' | 'tracks' | 'subtitles' | 'letterbox'>, t: number, width: number, height: number,
): Promise<void> {
    const { clips: liveClips, tracks, subtitles, letterbox } = input;
    const { layers, bgColor } = transitionAt(liveClips, tracks, t);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = bgColor === 'white' ? '#ffffff' : '#000000';
    ctx.fillRect(0, 0, width, height);

    for (const layer of layers) {
        await drawLayer(ctx, mediaCache, layer, width, height);
    }

    const computedLetterbox = activeLetterboxAt(liveClips, tracks, t) ?? letterbox;
    if (computedLetterbox) drawLetterbox(ctx, computedLetterbox, width, height);

    for (const textClip of textLayersAt(liveClips, tracks, t)) {
        drawTextLayer(ctx, textClip, width, height);
    }

    for (const subtitle of subtitles) {
        if (t >= subtitle.startTime && t < subtitle.endTime) drawSubtitle(ctx, subtitle, width, height);
    }
}

/** cutout-as-take (owner 2026-11-27): the COMPOSITE program frame at `t` as a JPEG — the AD's lookAtTimelineFrame eye.
 *  Same drawing as the export (drawProgramFrame), one frame, nothing encoded. Loud on anything wrong. */
export async function renderTimelineFrame(input: WebExportInput, t: number): Promise<Blob> {
    const { width, height } = input.settings;
    const clips = input.clips.filter(c => input.tracks[c.trackIndex]?.enabled !== false);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create a 2D drawing surface for the frame.');
    const mediaCache = new ClipMediaCache(width, height);
    try {
        await drawProgramFrame(ctx, mediaCache, { ...input, clips }, t, width, height);
        return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    } finally {
        await mediaCache.dispose();
    }
}

export async function renderTimelineWeb(input: WebExportInput, opts: WebExportOptions = {}): Promise<Blob> {
    const { onProgress, signal } = opts;
    const { clips, tracks, subtitles, letterbox, settings } = input;
    const { codec, width, height, fps, quality } = settings;

    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
        throw new Error('Export: width and height must be positive integers.');
    }

    const videoCodec = codec === 'vp9' ? 'vp9' : 'avc';
    const canVideo = await canEncodeVideo(videoCodec, { width, height });
    if (!canVideo) {
        throw new Error(
            `This browser can't make ${codec === 'h264' ? 'H.264' : 'VP9'} at ${width}×${height} — try a lower resolution or Chrome.`,
        );
    }

    const audioCodec = codec === 'vp9' ? 'opus' : 'aac';
    if (audioCodec === 'aac') {
        await ensureAacEncoderAvailable();
    } else if (!(await canEncodeAudio('opus'))) {
        throw new Error("This browser can't make Opus audio — try Chrome.");
    }

    // Only clips on enabled tracks ever contribute — matches ProgramMonitor.
    const liveClips = clips.filter(c => tracks[c.trackIndex]?.enabled !== false);
    const clipsById = new Map(liveClips.map(c => [c.id, c] as const));
    const totalDuration = liveClips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
    const frameCount = Math.max(1, Math.ceil(totalDuration * fps));

    const outputFormat = codec === 'vp9' ? new WebMOutputFormat() : new Mp4OutputFormat();
    const output = new Output({ format: outputFormat, target: new BufferTarget() });

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Export: could not create a 2D drawing surface.');

    const bitrateForQuality = codec === 'vp9'
        ? Math.max(1, quality) * 1_000_000
        : crfToApproxBitrate(quality, width, height);

    const videoSource = new CanvasSource(canvas, { codec: videoCodec, bitrate: bitrateForQuality });
    output.addVideoTrack(videoSource, { frameRate: fps });

    const plan = soundPlan(liveClips, tracks);
    let audioSource: AudioBufferSource | null = null;
    if (plan.length > 0) {
        audioSource = new AudioBufferSource({ codec: audioCodec, bitrate: audioCodec === 'opus' ? 128_000 : 192_000 });
        output.addAudioTrack(audioSource);
    }

    const mediaCache = new ClipMediaCache(width, height);
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

    try {
        await output.start();

        if (audioSource) {
            onProgress?.(0, 'Mixing sound…');
            const mixed = await mixAudio(plan, clipsById, totalDuration, signal);
            if (mixed) await audioSource.add(mixed);
            audioSource.close();
        }

        for (let i = 0; i < frameCount; i += 1) {
            if (isAborted(signal)) {
                await output.cancel();
                throw new WebExportAbortedError();
            }

            const t = i / fps;
            await drawProgramFrame(ctx, mediaCache, { clips: liveClips, tracks, subtitles, letterbox }, t, width, height);
            await videoSource.add(t, 1 / fps);
            const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const elapsedS = ((nowMs - startedAt) / 1000).toFixed(1);
            onProgress?.((i + 1) / frameCount, `Rendering frame ${i + 1} of ${frameCount} (${elapsedS}s elapsed)…`);
        }

        videoSource.close();
        await output.finalize();
        onProgress?.(1, 'Export complete');

        const buffer = output.target.buffer;
        if (!buffer) throw new Error('Export: the browser produced no output file.');
        return new Blob([buffer], { type: codec === 'vp9' ? 'video/webm' : 'video/mp4' });
    } catch (err) {
        if (err instanceof WebExportAbortedError) throw err;
        throw err;
    } finally {
        await mediaCache.dispose();
    }
}

/** CRF (15..28, lower = better) → an approximate target bitrate for CanvasSource's
 *  `bitrate` option (mediabunny's VideoEncoder path wants a number, not a CRF). This is a
 *  rough mapping, not a real CRF passthrough — WebCodecs' AVC encoder has no CRF knob. */
function crfToApproxBitrate(crf: number, width: number, height: number): number {
    const pixels = width * height;
    const basePerPixel = 0.12; // bits/pixel at CRF ~18
    const crfFactor = Math.pow(1.12, 18 - crf);
    const bitsPerSecond = pixels * basePerPixel * crfFactor * 30; // normalized to a 30fps baseline
    return Math.round(Math.min(60_000_000, Math.max(1_000_000, bitsPerSecond)));
}
