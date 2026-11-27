/* ═══════════════════════════════════════════════════════════════
   picture-actions — the picture editor's AI runs as plain functions (AD-T4, 2026-11-06).
   ───────────────────────────────────────────────────────────────
   ONE ACTION, TWO DOORS. Expand · Upscale · Change / Relight · Angle used to live inside
   ImageEditLightbox.tsx's button handlers. Each run (build the request, call the Studio
   Bridge, record usage, read the answer) is moved here UNCHANGED; the editor's buttons and
   the Assistant Director's picture tools (ad-picture-tools.ts) both call these functions.

   What stays with the caller: which picture, which engine (the editor's Model menu pick —
   the AD passes the same pick via pictureEngine()), and what to do with the result (the
   editor shows it as a new version; the AD saves it as a NEW Bin still via putMediaToBin).
   The returned `url` is a data:/https: answer for display or saving — NEVER a durable value.
   The source picture is turned into a data URL here (blob:/http: → data:) as a transient
   request input only.

   Client code: no node-only imports, no '@/lib/studio-bridge' index (registry/types only).
   ═══════════════════════════════════════════════════════════════ */

import { getProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { ensureDataUrl, imageUrlToDataUrlForApi } from '@/lib/image-utils';
import { useImageEngine } from '@/stores/image-engine-store';
import { pickedModelOptions } from '@/lib/picture-settings';
import { bridgeError } from '@/components/image-editor/bridge-error';
import { runBridgeJob } from '@/lib/studio-bridge/run-bridge-job';
import { getEditorProviderOptions, resolveEnginePick, type EditorProviderOption } from '@/components/image-editor-providers';
import type { Capability, GenerationRequest } from '@/lib/studio-bridge/types';
import { fitShape, trimUrlToShape } from '@/lib/shape-fit';
import { exactShapeSize, exactCropBox, isExactShape, shapeUnits, EXPAND_ALL_ROUND_MAX } from './expand-frame';
export { EXPAND_RATIOS, EXPAND_PLACES, EXPAND_ALL_ROUND_MAX, placeForRatio, shapeWords, isExactShape, exactCropBox, exactShapeSize, shapeUnits, type ExpandRatio, type ExpandPlace } from './expand-frame';

/** What every picture action returns: the new picture (display/save input, not durable) + the bridge's full answer. */
export interface PictureResult {
    url: string;
    data: Record<string, unknown>;
    /** shapes-menu: "made at 21:9 (…), trimmed to 2.39:1 (…)" when the answer was trimmed to the exact shape. */
    shapeNote?: string;
}

/** Hidden instruction the Expand tool adds before the user's text. ONE source: the request AND the
 *  editor panel's "Also sent" box both read this, so what's shown is exactly what's sent. */
export const EXPAND_INSTRUCTION = 'Extend this image naturally to fill the larger frame, continuing the scene, lighting and style seamlessly into the new area.';

export const IMAGE_FETCH_TIMEOUT_MS = 125_000;
export const IMAGE_TIMEOUT_MESSAGE = 'The image service took too long — try again or pick a different provider.';

/** The capability behind each picture action (the Studio Bridge job; also what the AD prices). */
export const PICTURE_ACTION_CAPS = {
    expand: 'outpaint',
    upscale: 'upscale',
    change: 'instruct-edit',
    relight: 'relight',
    angle: 'character-angle',
} as const satisfies Record<string, Capability>;

/** The engine the editor's Model menu has picked for a capability (same rule as the editor + storyboard),
 *  and whether it takes a mask (no verified engine at all → the legacy mask route may still run).
 *  Nothing picked for Expand → resolveEnginePick prefers the cheapest frame-capable engine (AD-F4). */
export function pictureEngine(capability: Capability): { engine?: EditorProviderOption; supportsMask: boolean; options: EditorProviderOption[] } {
    const options = getEditorProviderOptions(capability);
    const engine = resolveEnginePick(options, useImageEngine.getState().byCapability[capability] || '');
    return { engine, supportsMask: options.length === 0 ? true : !!engine?.supportsMask, options };
}

/** Send the exact model picked (Studio Bridge honors providerOptions.model) + its picture settings as sent. */
export function withEngine<T extends Record<string, unknown>>(r: T, engine: EditorProviderOption | undefined | null): T {
    if (!engine) return r;
    const po = (r.providerOptions as Record<string, unknown> | undefined) || {};
    const picked = pickedModelOptions(engine, useImageEngine.getState().promptByModel[engine.providerId]);
    if (!picked) return r;
    return { ...r, providerOptions: { ...po, ...picked } };
}

/** Bridge answer → the picture: base64 first, else a URL. Empty string = no picture came back. */
export function resultUrl(data: Record<string, unknown>): string {
    if (data.outputBase64) return ensureDataUrl(data.outputBase64 as string);
    if (data.base64) return ensureDataUrl(data.base64 as string);
    return (data.cdnUrl as string) || (data.outputUrl as string) || (data.url as string) || '';
}

// Snap arbitrary pixel dims to the nearest Gemini-supported aspect ratio, so an edit
// preserves the SOURCE's shape (no forced 16:9 that conflicts with a portrait source).
export function snapAspectRatio(w?: number, h?: number): string | undefined {
    if (!w || !h) return undefined;
    const r = w / h;
    const RATIOS: Array<[string, number]> = [
        ['1:1', 1], ['9:16', 9 / 16], ['16:9', 16 / 9], ['3:4', 3 / 4], ['4:3', 4 / 3],
        ['2:3', 2 / 3], ['3:2', 3 / 2], ['4:5', 4 / 5], ['5:4', 5 / 4], ['21:9', 21 / 9],
    ];
    let best = '1:1', bestD = Infinity;
    for (const [label, val] of RATIOS) { const d = Math.abs(val - r); if (d < bestD) { bestD = d; best = label; } }
    return best;
}

/** fetch with a finite timeout; a timeout becomes the plain sentence, never a raw DOMException. */
export async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs: number = IMAGE_FETCH_TIMEOUT_MS): Promise<Response> {
    try {
        return await fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
        if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
            throw new Error(IMAGE_TIMEOUT_MESSAGE);
        }
        throw err;
    }
}

/** One Studio Bridge image call. A failed answer throws the editor's plain-English BridgeError
 *  (its `.detail` keeps the provider's raw reason). */
async function postBridge(request: Record<string, unknown>, engine: EditorProviderOption | undefined | null, what: string): Promise<Record<string, unknown>> {
    const response = await fetchWithTimeout('/api/studio-bridge', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
            request: withEngine(request, engine),
            preferredProvider: engine?.providerId || undefined,
            providerKeys: getProviderConfig(),
        }),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw bridgeError(err, `${what} failed (${response.status})`);
    }
    const data = await response.json();
    // Lost-clip fix follow-up (t_2185e90a, Hole #3): the bridge's default (no-mode)
    // path can answer HTTP 200 {pending:true, ...} when its own poll loop gave up
    // before the provider finished — the job is STILL RUNNING and already billed.
    // Never read that as "no image" / a quiet success; say so loudly so the caller
    // (and the user) knows the job is alive, not lost or failed.
    if (data.pending) throw new Error(data.message);
    return data;
}

function loadImage(src: string, failMessage: string): Promise<HTMLImageElement> {
    return new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error(failMessage));
        im.src = src;
    });
}

/* ─── Expand (outpaint) ─── */

/** The larger canvas and where the original sits on it (pixels). `ratio` = the frame shape sent to the legacy route.
 *  `exact` = the director ASKED for this shape (frameFromPlace): expandPicture then trims the engine's answer
 *  to exactly that shape. frameFromSides' ratio is only the nearest snap, never enforced. */
export interface ExpandFrame { width: number; height: number; x: number; y: number; ratio: string; exact?: boolean }

/** The editor's Expand math: a target ratio + where the original is placed (fractions of the new frame).
 *  The canvas is sized so the original keeps its NATIVE resolution (no downscale), and is EXACTLY the shape
 *  (AD-F4: for 16:9 the width is a multiple of 16 and the height of 9 — the smallest such size that holds the
 *  box; grow only, so the original is never cropped). The new space is shared out like the editor's box shares
 *  it (fx = 0 → flush left; centred → centred); the few px the exact size adds on the other axis are centred. */
export function frameFromPlace(w: number, h: number, ratio: string, place: { fx: number; fy: number; fw: number }): ExpandFrame {
    const minW = Math.max(w, Math.ceil(w / place.fw - 1e-6));
    const { width, height } = exactShapeSize(minW, h, ratio);
    const [a, b] = shapeUnits(ratio);
    const roomH = (minW * b) / a; // the frame height the box asked for, before the exact-size rounding
    const clamp = (v: number, max: number) => Math.min(Math.max(0, v), Math.max(0, max));
    const x = place.fw >= 1 ? Math.floor((width - w) / 2) : Math.round((place.fx / (1 - place.fw)) * (width - w));
    const y = roomH - h <= 1 ? Math.floor((height - h) / 2) : Math.round((place.fy / (1 - h / roomH)) * (height - h));
    return { width, height, x: clamp(x, width - w), y: clamp(y, height - h), ratio, exact: true };
}

/** One side's extra space: a number = pixels, "20%" = percent of the original's width (left/right) or height (top/bottom). */
export type ExpandSide = number | string | undefined;

function sidePx(v: ExpandSide, base: number, name: string): number {
    if (v == null || v === '') return 0;
    const s = String(v).trim();
    const m = /^(-?\d+(?:\.\d+)?)\s*(%|px)?$/i.exec(s);
    if (!m) throw new Error(`"${s}" is not a size for the ${name} side — use pixels (200) or a percent ("20%").`);
    const n = Number(m[1]);
    if (n < 0) throw new Error(`The ${name} side can't shrink (${s}) — Expand only adds space. Crop the picture to cut it.`);
    return Math.round(m[2] === '%' ? (base * n) / 100 : n);
}

/** The AD's Expand: extra space per side (px or %). The original stays at native size inside the new frame. */
export function frameFromSides(w: number, h: number, sides: { left?: ExpandSide; right?: ExpandSide; top?: ExpandSide; bottom?: ExpandSide }): ExpandFrame {
    const left = sidePx(sides.left, w, 'left'), right = sidePx(sides.right, w, 'right');
    const top = sidePx(sides.top, h, 'top'), bottom = sidePx(sides.bottom, h, 'bottom');
    if (left + right + top + bottom === 0) throw new Error('Say how much space to add on at least one side (pixels or a percent).');
    const width = w + left + right, height = h + top + bottom;
    return { width, height, x: left, y: top, ratio: snapAspectRatio(width, height) ?? '16:9' };
}

/** Hole #42 · "Add space: all round, N%" (zoom out) — ONE math for the editor's Expand and the AD's `allRound`.
 *  N% of the width goes on the left AND on the right, N% of the height on top AND at the bottom, so the margins
 *  are equal on opposite sides, the shape stays the same and the original sits dead centre at NATIVE size (its
 *  pixels are never scaled). Grow only: 0, a minus, more than EXPAND_ALL_ROUND_MAX or a non-number is refused
 *  loudly before anything is paid for. Accepts 20, "20" or "20%". */
export function frameAllRound(w: number, h: number, percent: number | string): ExpandFrame {
    const s = String(percent ?? '').trim();
    const m = /^(-?\d+(?:\.\d+)?)\s*%?$/.exec(s);
    if (!m) throw new Error(`"${s}" is not a percent for "all round" — say how much space to add on every side, e.g. 20 (%).`);
    const n = Number(m[1]);
    if (n <= 0) throw new Error(`All round needs more than 0% (${s}) — Expand only adds space. Crop the picture to cut it.`);
    if (n > EXPAND_ALL_ROUND_MAX) throw new Error(`All round goes up to ${EXPAND_ALL_ROUND_MAX}% on every side (asked ${s}) — that already makes the picture 3× as wide and tall.`);
    const mx = Math.max(1, Math.round((w * n) / 100)), my = Math.max(1, Math.round((h * n) / 100));
    const width = w + 2 * mx, height = h + 2 * my;
    return { width, height, x: mx, y: my, ratio: snapAspectRatio(width, height) ?? '16:9' };
}

/** Which Expand run an engine gets — ONE rule for expandPicture, the AD's result line and its price:
 *  'frame' = no-mask frame-geometry outpaint (Bria Expand class, `expandsByFrame`), 'mask' = padded canvas +
 *  mask (FLUX.1 Fill class), 'google' = the legacy Gemini mask route on the user's Google key. Manifest flags
 *  only, never a provider id. */
export function expandRoute(engine: EditorProviderOption | undefined | null, engineSupportsMask: boolean): 'frame' | 'mask' | 'google' {
    if (engine?.providerId && engine.expandsByFrame) return 'frame';
    if (engine?.providerId && engineSupportsMask) return 'mask';
    return 'google';
}

/** What expandPicture hands back. width/height = the FINAL picture (after any trim); sentWidth/sentHeight = the
 *  frame asked of the engine; answeredWidth/answeredHeight = what the engine really returned (when measured). */
export interface ExpandResult extends PictureResult {
    width: number; height: number; fromWidth: number; fromHeight: number;
    sentWidth: number; sentHeight: number;
    answeredWidth?: number; answeredHeight?: number;
    /** True when a few edge pixels were cut so the picture is exactly the asked shape. */
    trimmed: boolean;
    /** Plain words when the asked shape could NOT be made exact (the picture is kept as answered). */
    shapeNote?: string;
}

/** AD-F4: an engine answers at its own rounded size (FLUX.1 Fill: 1440×810 asked → 1440×800). Trim the answer
 *  to the biggest centred box that is EXACTLY `ratio` (same scale — a crop, never a stretch). An exact answer
 *  is returned untouched. A remote answer is fetched to a blob first so the canvas is never tainted. */
async function trimToExactShape(url: string, ratio: string): Promise<{ url: string; width: number; height: number; answeredWidth: number; answeredHeight: number; trimmed: boolean }> {
    const answered = await loadImage(url, 'the new picture could not be opened');
    const W = answered.naturalWidth, H = answered.naturalHeight;
    if (isExactShape(W, H, ratio)) return { url, width: W, height: H, answeredWidth: W, answeredHeight: H, trimmed: false };
    const box = exactCropBox(W, H, ratio);
    if (box.width <= 0 || box.height <= 0) throw new Error(`the new picture is too small (${W}×${H}) to trim to ${ratio}`);
    let img = answered;
    let objectUrl: string | null = null;
    if (!url.startsWith('data:')) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`the new picture could not be downloaded to trim it (${res.status})`);
        objectUrl = URL.createObjectURL(await res.blob());
        img = await loadImage(objectUrl, 'the new picture could not be opened');
    }
    try {
        const c = document.createElement('canvas');
        c.width = box.width; c.height = box.height;
        c.getContext('2d')!.drawImage(img, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
        return { url: c.toDataURL('image/png'), width: box.width, height: box.height, answeredWidth: W, answeredHeight: H, trimmed: true };
    } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
}

export interface ExpandPictureInput {
    /** The picture: data:, blob: or http(s) URL (converted to a data URL here — transient). */
    source: string;
    /** Where the original goes on the larger canvas, from its natural size. */
    frame: (w: number, h: number) => ExpandFrame;
    /** The director's own words for the new area (added after EXPAND_INSTRUCTION). */
    prompt?: string;
    engine: EditorProviderOption | undefined | null;
    /** The engine takes a mask (pictureEngine().supportsMask / the editor's engineSupportsMask). */
    engineSupportsMask: boolean;
    /** Said when there is no bridge engine AND no Google key (the editor says "Pick an Expand model above …"). */
    noEngineMessage?: string;
}

/** Expand — the editor's Expand button and the AD's expandPicture. Bridge outpaint when the picked
 *  engine takes a mask, bridge FRAME-GEOMETRY outpaint when it needs no mask (e.g. Bria Expand —
 *  `engine.expandsByFrame`, set by the manifest, never a provider-id check), else the legacy Google
 *  (Gemini) mask route. All three paths metered; none silent. An ASKED shape (frame.exact) comes back
 *  exactly that shape (AD-F4: the engine's rounded answer is trimmed a few px, never stretched). */
export async function expandPicture(input: ExpandPictureInput): Promise<ExpandResult> {
    const dataUri = await imageUrlToDataUrlForApi(input.source);
    const img = await loadImage(dataUri, 'Could not load image to expand.');
    const w = img.naturalWidth, h = img.naturalHeight;
    const f = input.frame(w, h);

    // BRIDGE hole #43: refuse BEFORE paying when the picked engine has a declared hard cap
    // (ModelSpec.maxDimension) narrower than the canvas this Expand needs — sending it anyway
    // means the engine silently downsizes and the picture comes back smaller than the original.
    const cap = input.engine?.maxDimension;
    if (cap && (f.width > cap || f.height > cap)) {
        throw new Error(
            `${input.engine?.modelName ?? 'This model'} caps images at ${cap}px per side, but this `
            + `Expand needs ${f.width}×${f.height} (from a ${w}×${h} original) — sending it would come `
            + `back SMALLER than the original, never shrunk silently. Pick Bria Expand Image (fal.ai, exact `
            + `shapes, no size cap) for this Expand, or run the app's Upscale on the result afterward.`,
        );
    }

    const words = (input.prompt ?? '').trim();
    const route = expandRoute(input.engine, input.engineSupportsMask);
    const useFrameOutpaint = route === 'frame';
    const useBridgeMaskOutpaint = route === 'mask';
    let data: Record<string, unknown>;
    if (useFrameOutpaint) {
        // No-mask outpaint (Bria Expand class): the ORIGINAL image goes as-is; the frame
        // geometry (canvas size + where the original sits) is sent via providerOptions and
        // mapped to the maker's own fields inside that manifest's requestTransformer.
        data = await postBridge({
            type: 'image',
            capability: 'outpaint',
            prompt: `${EXPAND_INSTRUCTION} ${words}`.trim(),
            image: dataUri,
            providerOptions: { frame: { width: f.width, height: f.height, x: f.x, y: f.y }, sourceWidth: w, sourceHeight: h },
        }, input.engine, 'Expand');
    } else {
        // Base: original drawn onto the larger canvas (new area left empty for the model)
        const base = document.createElement('canvas');
        base.width = f.width; base.height = f.height;
        base.getContext('2d')!.drawImage(img, f.x, f.y, w, h);
        const baseDataUrl = base.toDataURL('image/png');

        // Mask: WHITE = fill (the new border), BLACK = keep (the original region)
        const mask = document.createElement('canvas');
        mask.width = f.width; mask.height = f.height;
        const mctx = mask.getContext('2d')!;
        mctx.fillStyle = '#ffffff'; mctx.fillRect(0, 0, f.width, f.height);
        mctx.fillStyle = '#000000'; mctx.fillRect(f.x, f.y, w, h);
        const maskBase64 = mask.toDataURL('image/png').split(',')[1];

        if (useBridgeMaskOutpaint) {
            data = await postBridge({
                type: 'image',
                capability: 'outpaint',
                prompt: `${EXPAND_INSTRUCTION} ${words}`.trim(),
                image: baseDataUrl,
                mask: `data:image/png;base64,${maskBase64}`,
            }, input.engine, 'Expand');
        } else {
            const { googleKey } = getProviderConfig();
            if (!googleKey || googleKey.trim().length === 0) {
                throw new Error(input.noEngineMessage ?? 'Pick an Expand model above, or add your Google AI key in Settings to expand (outpaint).');
            }
            const response = await fetchWithTimeout('/api/generate-image', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    shotPrompt: `Outpaint: ${EXPAND_INSTRUCTION} ${words}`.trim(),
                    existingImage: baseDataUrl,
                    mask: maskBase64,
                    stage: 'storyboard-edit',
                    config: { provider: 'nano-banana', model: 'gemini-3.1-flash-image-preview', size: f.ratio },
                    userApiKey: googleKey,
                }),
            });
            if (!response.ok) {
                const err = await response.json().catch(() => ({}));
                throw bridgeError(err, `Expand failed (${response.status})`);
            }
            data = await response.json();
        }
    }
    recordUsageFromResponse(data);
    const answeredUrl = resultUrl(data);
    if (!answeredUrl) throw new Error('Expand returned no image data');
    const out: ExpandResult = { url: answeredUrl, data, width: f.width, height: f.height, fromWidth: w, fromHeight: h, sentWidth: f.width, sentHeight: f.height, trimmed: false };
    if (!f.exact) return out;
    try {
        const t = await trimToExactShape(answeredUrl, f.ratio);
        return { ...out, url: t.url, width: t.width, height: t.height, answeredWidth: t.answeredWidth, answeredHeight: t.answeredHeight, trimmed: t.trimmed };
    } catch (e) {
        // The engine was paid and the picture came back: keep it as answered and SAY the shape is not exact.
        const why = e instanceof Error ? e.message : String(e);
        console.warn('[expandPicture] could not trim to the asked shape:', why);
        return { ...out, shapeNote: `The new picture could not be trimmed to exactly ${f.ratio} (${why}), so it is kept at the size the picture engine made.` };
    }
}

/* ─── Upscale ─── */

export interface UpscalePictureInput {
    source: string;
    scale: number;
    /** Face refine (the editor's "face" switch). */
    face?: boolean;
    engine: EditorProviderOption | undefined | null;
}

/** Upscale — one-click 2×/4× through the metered Studio Bridge (any upscaler key). */
export async function upscalePicture(input: UpscalePictureInput): Promise<PictureResult> {
    const image = await imageUrlToDataUrlForApi(input.source);
    const data = await postBridge({
        type: 'image',
        capability: 'upscale',
        prompt: '',
        image,
        providerOptions: { scale: input.scale, face: !!input.face },
    }, input.engine, 'Upscale');
    recordUsageFromResponse(data);
    const url = resultUrl(data);
    if (!url) throw new Error('Upscale returned no image data');
    return { url, data };
}

/* ─── Face ─── */

export interface FacePictureInput {
    source: string;
    /** The editor's Model-menu pick for the Face job (capability 'image-edit' — Face Enhancement). */
    engine: EditorProviderOption | undefined | null;
}

/** Face / skin detail — natural face retouch, no upscale (the editor's Face tab, moved here unchanged:
 *  the source capped at 1536px, no prompt, the picked model + its picture settings as sent). */
export async function facePicture(input: FacePictureInput): Promise<PictureResult> {
    const image = await imageUrlToDataUrlForApi(input.source, 1536);
    const data = await postBridge({ type: 'image', capability: 'image-edit', prompt: '', image }, input.engine, 'Face detail');
    recordUsageFromResponse(data);
    const url = resultUrl(data);
    if (!url) throw new Error('Face detail returned no image data');
    return { url, data };
}

/* ─── Angle ─── */

/** The editor's Angle looks: presets map to horizontal/vertical degrees; a filmmaker picks a look, not raw math. */
export const ANGLE_PRESETS: ReadonlyArray<{ id: string; label: string; h: number; v: number; zoom: number }> = [
    { id: 'front', label: 'Front', h: 0, v: 0, zoom: 5 },
    { id: 'front34', label: '3/4 Right', h: 45, v: 0, zoom: 5 },
    { id: 'left34', label: '3/4 Left', h: 315, v: 0, zoom: 5 },
    { id: 'right', label: 'Right Profile', h: 90, v: 0, zoom: 5 },
    { id: 'left', label: 'Left Profile', h: 270, v: 0, zoom: 5 },
    { id: 'back', label: 'Behind', h: 180, v: 0, zoom: 6 },
    { id: 'low', label: 'Low / Hero', h: 0, v: -30, zoom: 4 },
    { id: 'high', label: 'High', h: 0, v: 60, zoom: 4 },
];

export interface AnglePictureInput {
    source: string;
    angle: { h: number; v: number; zoom: number };
    engine: EditorProviderOption | undefined | null;
}

/** Angle — rotate the subject to a new camera angle (character-angle, e.g. Qwen Multi-Angle). 1536px copy, like the editor. */
export async function anglePicture(input: AnglePictureInput): Promise<PictureResult> {
    const image = await imageUrlToDataUrlForApi(input.source, 1536);
    const data = await postBridge({
        type: 'image',
        capability: 'character-angle',
        prompt: '',
        image,
        providerOptions: { horizontal_angle: input.angle.h, vertical_angle: input.angle.v, zoom: input.angle.zoom },
    }, input.engine, 'Angle');
    recordUsageFromResponse(data);
    const url = resultUrl(data);
    if (!url) throw new Error('Angle returned no image data');
    return { url, data };
}

/* ─── Change / Relight (instruction edits) ─── */

export interface ChangePictureInput {
    source: string;
    /** What to change, in the director's words. */
    instruction: string;
    kind?: 'change' | 'relight';
    /** The frame shape to keep. 'measure' = read it from the source picture (the AD); a value or undefined = as given (the editor). */
    aspectRatio?: string | 'measure';
    resolution?: '1K' | '2K' | '4K';
    engine: EditorProviderOption | undefined | null;
    onProgress?: () => void;
}

/** Change / Relight — "change X in this picture" through runBridgeJob (a slow model is queued and checked on). */
export async function changePicture(input: ChangePictureInput): Promise<PictureResult> {
    const instruction = input.instruction.trim();
    if (!instruction) throw new Error('Say what to change in the picture.');
    const kind = input.kind ?? 'change';
    // Full picture (same as Inpaint), not a 1536px copy — a 3533px source came back 1376px (the owner, v1.22).
    const source = await imageUrlToDataUrlForApi(input.source);
    let aspectRatio = input.aspectRatio === 'measure' ? undefined : input.aspectRatio;
    if (input.aspectRatio === 'measure') {
        const img = await loadImage(source, 'Could not load the picture to change.');
        aspectRatio = snapAspectRatio(img.naturalWidth, img.naturalHeight);
    }
    const data = await runBridgeJob({
        request: withEngine({
            type: 'image', capability: kind === 'relight' ? 'relight' : 'instruct-edit',
            prompt: instruction, image: source,
            // keep the source's shape and honor the Resolution picker, like every other edit tool
            aspectRatio,
            resolution: input.resolution,
        }, input.engine) as GenerationRequest,
        preferredProvider: input.engine?.providerId || undefined,
        providerKeys: getProviderConfig() as unknown as Record<string, string | undefined>,
    }, { onProgress: input.onProgress });
    // runBridgeJob() itself can return { pending: true, ... } (client-side deadline,
    // or the server's own default-path pending — run-bridge-job.ts MAP.md §runBridgeJob):
    // that is NOT a failed change, it's a job still running, already billed. Never read
    // it as "returned no image" — throw the server's own "still being made" message.
    if (data.pending) throw new Error(data.message as string);
    recordUsageFromResponse(data);
    const url = resultUrl(data);
    if (!url) throw new Error(`${kind === 'relight' ? 'Relight' : 'Change'} returned no image`);
    return { url, data };
}

/* ─── Recreate (AD-DOOR-3) ─── */

export interface RecreatePictureInput {
    source: string;
    /** How to redo the picture, in the director's words. */
    instruction: string;
    negative?: string;
    /** Extra pictures the model may borrow from (@ref1, @ref2 …), already loaded as data/blob/http URLs. */
    references?: ReadonlyArray<{ label: string; dataUrl: string }>;
    aspectRatio?: string;
    engine: EditorProviderOption | undefined | null;
    /** The editor's picked provider id (defaults to the engine's). */
    preferredProvider?: string;
}

/** Recreate — redo THIS picture from itself (+ any references) and an instruction, no mask (character-composite).
 *  Moved unchanged from the picture editor's Recreate button; the AD's recreatePicture calls it too. */
export async function recreatePicture(input: RecreatePictureInput): Promise<PictureResult> {
    const instruction = input.instruction.trim();
    if (!instruction) throw new Error('Say how to redo the picture.');
    const references = input.references ?? [];
    const sourceDataUri = await imageUrlToDataUrlForApi(input.source, 1536);
    // Downscale ALL references to prevent stack overflow — raw 4K data URLs
    // can be 30MB+ each; JSON.stringify chokes on payloads that large.
    // 1536px is plenty for Gemini compositing and keeps the total payload under 2MB.
    const refDataUris = await Promise.all(references.map(r => imageUrlToDataUrlForApi(r.dataUrl, 1536)));
    const allReferenceImages = [
        { type: 'source', label: '@base', dataUrl: sourceDataUri },
        ...refDataUris.map((dataUrl, i) => ({ type: 'reference', label: `@ref${i + 1}`, dataUrl })),
    ];
    // Build an explicit role-assignment prompt with @ handles.
    // The model receives: @base (the image being edited), @ref1, @ref2, etc.
    const refCount = references.length;
    const refList = references.map((r, i) => `@ref${i + 1} ("${r.label}")`).join(', ');
    const boundPrompt = refCount > 0
        ? `You are receiving ${refCount + 1} images. @base is the image to edit — preserve its framing, lighting, and composition. ${refList} ${refCount === 1 ? 'is a visual reference' : 'are visual references'} — use ${refCount === 1 ? 'it' : 'them'} for style, character, or content guidance. Instruction: ${instruction}`
        : instruction;
    const negative = (input.negative ?? '').trim();
    // leftovers-bridge (2026-11-26): no shape asked → the source's own shape (changePicture's 'measure'); the size =
    // defaultPictureResolution(engine) — the director's Picture size pick, else the engine's TOP size (the same answer
    // Generate / Change send). Was: no shape, no size → the maker's default (1K on Nano Banana).
    let wantShape = input.aspectRatio;
    if (!wantShape) {
        const img = await loadImage(sourceDataUri, 'Could not load the picture to recreate.');
        wantShape = snapAspectRatio(img.naturalWidth, img.naturalHeight);
    }
    // Imported at call time: picture-cell imports pictureEngine from THIS file — a static import here makes a load-time
    // cycle that binds picture-cell to this module before callers' mocks/initialisation (broke ad-picture-tools tests).
    const resolution = input.engine ? (await import('./picture-cell')).defaultPictureResolution(input.engine) : undefined;
    // shapes-menu (owner 2026-11-25): the exact shape — the engine's own, else its nearest then trimmed (lib/shape-fit);
    // nothing close enough → refused BEFORE the paid call.
    const fit = wantShape && input.engine ? fitShape(input.engine, wantShape) : null;
    if (fit && 'error' in fit) throw new Error(fit.error);
    const aspectRatio = fit ? fit.request : wantShape;
    const response = await fetchWithTimeout('/api/studio-bridge', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
            request: withEngine({
                type: 'image',
                capability: 'character-composite',
                prompt: boundPrompt + (negative ? `. Avoid: ${negative}` : ''),
                allReferenceImages,
                ...(aspectRatio ? { aspectRatio } : {}),
                ...(resolution ? { resolution } : {}),
            }, input.engine),
            preferredProvider: input.preferredProvider || input.engine?.providerId || undefined,
            providerKeys: getProviderConfig(),
        }),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw bridgeError(err, `Recreate failed (${response.status})`);
    }
    const data = await response.json();
    recordUsageFromResponse(data);
    // Lost-clip fix follow-up (t_2185e90a, Hole #3): HTTP 200 {pending:true, ...} means
    // the job is still running and already billed — never a quiet "returned no image".
    if (data.pending) throw new Error(data.message);
    const url = data.outputBase64 ? ensureDataUrl(data.outputBase64) : (data.cdnUrl || data.outputUrl || data.url || '');
    if (!url) throw new Error('Recreate returned no image data');
    if (fit?.trim) {
        const t = await trimUrlToShape(url, fit.request, fit.target);
        return { url: t.url, data, shapeNote: t.note };
    }
    return { url, data };
}
