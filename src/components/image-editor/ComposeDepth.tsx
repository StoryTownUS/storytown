'use client';
/**
 * ComposeDepth.tsx — Job 46: the Depth tool (Picture group). A depth map of the picture is made ON THIS COMPUTER
 * (Depth Anything V2 Small, Apache-2.0; src/services/depth) and gives two things:
 *
 *  - Depth blur: click the picture = the focus point; Blur amount, Near falloff, Far falloff → "Apply depth blur" puts
 *    a REAL depth-of-field version of the picture AS YOU SEE IT on a NEW top layer ("Depth blur 1"…) — ONE undo step,
 *    by layer id; the layer saves like any layer (compose doc + Bin MediaKey). Nothing below is changed.
 *  - Depth → selection: "Select near" / "Select far" (split at the natural near/far line) → THE selection, through
 *    the same applySelectionShape as every selection tool (New / Add / Subtract from the selection bar mode).
 *
 * The depth map is saved in the media vault next to the picture (src/lib/depth-vault.ts: key from the picture
 * file's fingerprint) — reopened pictures reuse it (no model run), and Muybridge can find it later.
 */
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ComposeDoc } from '@/lib/compose-doc';
import type { ComposeHistory } from '@/lib/compose-history';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import { newEmptyLayerDoc } from '@/lib/compose-layer-ops';
import type { SelMask, SelMode } from '@/lib/compose-selection';
import { clientToPicture } from '@/lib/compose-brush';
import {
    DEPTH_BLUR_DEFAULTS, depthReadyLine, depthSelection, depthSplit, depthToRgba, maskShare, type DepthBlurOpts,
} from '@/lib/depth';
import { depthMapKeyForBlob, loadDepthMap, saveDepthMap } from '@/lib/depth-vault';
import { depthEngine, type DepthEngineState } from '@/services/depth/client';

type Pt = { x: number; y: number };
const IDLE: DepthEngineState = { phase: 'idle' };
const clamp100 = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

export interface DepthApi {
    depthState: DepthEngineState;
    /** What it is doing right now ("Making the depth map…"), or null. */
    depthBusy: string | null;
    /** First pick of the tool starts the model download (later picks: cached). Also = Try again. */
    prepareDepth: () => void;
    /** Focus point in picture px (null = not set yet — click the picture). */
    depthFocus: Pt | null;
    setDepthFocus: (p: Pt) => void;
    depthBlurOpts: DepthBlurOpts;
    setDepthBlurOpt: (k: keyof DepthBlurOpts, v: number) => void;
    /** Where the depth map lives in the vault once made / found (null = not yet). */
    depthMapKey: string | null;
    applyDepthBlur: () => void;
    selectByDepth: (side: 'near' | 'far') => void;
}

/** The layer's name: "Depth blur 1", "Depth blur 2"… (next free number). */
export function nextDepthBlurName(d: ComposeDoc): string {
    let n = 1;
    const names = new Set(d.layers.map(l => l.name));
    while (names.has(`Depth blur ${n}`)) n++;
    return `Depth blur ${n}`;
}

/** Full-size grey PNG of the depth map (white = near). */
async function depthPng(depth: Uint8ClampedArray, w: number, h: number): Promise<Blob> {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Depth: this browser gave no 2D canvas.');
    ctx.putImageData(new ImageData(depthToRgba(depth), w, h), 0, 0);
    return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Depth: could not make the depth-map PNG.'))), 'image/png'));
}

/** Saved depth-map PNG → 0–255 plane (red channel); null when its size is not the picture's (then it is made again). */
async function pngToDepth(png: Blob, w: number, h: number): Promise<Uint8ClampedArray | null> {
    const bmp = await createImageBitmap(png);
    try {
        if (bmp.width !== w || bmp.height !== h) return null;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('Depth: this browser gave no 2D canvas.');
        ctx.drawImage(bmp, 0, 0);
        const px = ctx.getImageData(0, 0, w, h).data;
        const out = new Uint8ClampedArray(w * h);
        for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
        return out;
    } finally { bmp.close(); }
}

export function useComposeDepth({ historyRef, docOp, rasterize, basePixels, pictureUrl, setSelectedId, newLayerId, picKey, selMode, applySelectionShape, notify, reportError }: {
    historyRef: React.MutableRefObject<ComposeHistory<ImageData> | null>;
    docOp: (label: string, op: (d: ComposeDoc) => ComposeDoc, px?: { pix?: Record<string, ImageData>; masks?: Record<string, ImageData> }) => boolean;
    rasterize: (raster: ComposeDoc) => Promise<ImageData>;
    /** The opened picture's own pixels (full size) — the depth map is made from THE picture, not the edits. */
    basePixels: () => ImageData | null;
    /** The opened picture's url (its file = the depth map's identity in the vault). */
    pictureUrl: string | null;
    setSelectedId: (id: string) => void;
    newLayerId: () => string;
    picKey: (docId: string, layerId: string) => string;
    selMode: SelMode;
    applySelectionShape: (shape: SelMask, mode: SelMode, label: string) => void;
    notify: (m: string) => void;
    reportError: (err: unknown, prefix: string) => void;
}): DepthApi {
    const engine = depthEngine();
    const depthState = useSyncExternalStore(engine.subscribe, engine.getState, () => IDLE);
    const [depthBusy, setBusy] = useState<string | null>(null);
    const busyRef = useRef(false);
    const [depthFocus, setFocus] = useState<Pt | null>(null);
    const [depthBlurOpts, setOpts] = useState<DepthBlurOpts>(DEPTH_BLUR_DEFAULTS);
    const [depthMapKey, setMapKey] = useState<string | null>(null);
    /** The depth map for the picture now open: identity = its url (a new picture = a new map). */
    const mapRef = useRef<{ url: string; w: number; h: number; depth: Uint8ClampedArray; key: string } | null>(null);

    useEffect(() => { setFocus(null); setMapKey(mapRef.current?.url === pictureUrl ? mapRef.current.key : null); }, [pictureUrl]);

    const prepareDepth = useCallback(() => engine.prepare(), [engine]);
    const setDepthFocus = useCallback((p: Pt) => setFocus({ x: Math.round(p.x), y: Math.round(p.y) }), []);
    const setDepthBlurOpt = useCallback((k: keyof DepthBlurOpts, v: number) => setOpts(o => ({ ...o, [k]: clamp100(v) })), []);

    /** The picture's depth map: in memory → from the vault → made by the model (then saved in the vault). */
    const ensureDepth = useCallback(async (): Promise<{ depth: Uint8ClampedArray; w: number; h: number }> => {
        if (!pictureUrl) throw new Error('Depth: no picture is open.');
        const base = basePixels();
        if (!base) throw new Error('Depth: the picture is not loaded yet.');
        const { width: w, height: h } = base;
        const m = mapRef.current;
        if (m && m.url === pictureUrl && m.w === w && m.h === h) return m;
        setBusy('Reading the picture…');
        const res = await fetch(pictureUrl);
        if (!res.ok) throw new Error(`Depth: could not read the picture (HTTP ${res.status}).`);
        const key = await depthMapKeyForBlob(await res.blob());
        const saved = await loadDepthMap(key).catch(err => { console.warn('[depth] vault read failed, making it again:', err); return null; });
        let depth = saved ? await pngToDepth(saved, w, h) : null;
        if (!depth) {
            setBusy(engine.getState().phase === 'ready' ? 'Making the depth map…' : 'Waiting for depth to load…');
            depth = await engine.depth(base);
            if (depth.length !== w * h) throw new Error(`Depth: the map came back with ${depth.length} px, expected ${w * h}.`);
            await saveDepthMap(key, await depthPng(depth, w, h)); // loud: a failed save is an error, never silent
        }
        mapRef.current = { url: pictureUrl, w, h, depth, key };
        setMapKey(key);
        return mapRef.current;
    }, [pictureUrl, basePixels, engine]);

    const guard = (fn: () => Promise<void>, prefix: string) => {
        if (busyRef.current) { notify('Depth is still working — one moment'); return; }
        busyRef.current = true;
        fn().catch(err => reportError(err, prefix)).finally(() => { busyRef.current = false; setBusy(null); });
    };

    const applyDepthBlur = useCallback(() => {
        const focus = depthFocus;
        if (!focus) { notify('Click the picture first — that is the focus point'); return; }
        guard(async () => {
            const h = historyRef.current;
            if (!h) return;
            const before = h.present;
            const d = before.doc;
            const map = await ensureDepth();
            if (map.w !== d.width || map.h !== d.height) throw new Error(`Depth blur: the depth map is ${map.w}×${map.h}, the picture ${d.width}×${d.height}.`);
            setBusy('Reading the layers…');
            const img = await rasterize(d);
            if (img.width !== d.width || img.height !== d.height) throw new Error(`Depth blur: picture came back ${img.width}×${img.height}, expected ${d.width}×${d.height}.`);
            setBusy('Blurring by depth…');
            const out = await engine.blur(img, map.depth, focus, depthBlurOpts);
            const now = historyRef.current?.present;
            if (!now || now.doc !== before.doc || now.pix !== before.pix) { notify('The picture changed while blurring — apply it again'); return; }
            const id = newLayerId();
            const top = d.layers.length ? d.layers[d.layers.length - 1].id : BASE_LAYER_ID;
            const pix = new ImageData(new Uint8ClampedArray(out), d.width, d.height);
            const full = new ImageData(new Uint8ClampedArray(d.width * d.height * 4).fill(255), d.width, d.height);
            const ok = docOp('Depth blur', dd => newEmptyLayerDoc(dd, { id, mediaKey: picKey(dd.id, id), aboveId: top, name: nextDepthBlurName(dd) }),
                { pix: { [id]: pix }, masks: { [id]: full } });
            if (ok) setSelectedId(id);
        }, 'Depth blur failed');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depthFocus, depthBlurOpts, ensureDepth, rasterize, engine, historyRef, docOp, newLayerId, picKey, setSelectedId, notify, reportError]);

    const selectByDepth = useCallback((side: 'near' | 'far') => {
        guard(async () => {
            const d = historyRef.current?.present.doc;
            if (!d) return;
            const map = await ensureDepth();
            if (map.w !== d.width || map.h !== d.height) throw new Error(`Depth → selection: the depth map is ${map.w}×${map.h}, the picture ${d.width}×${d.height}.`);
            const a = depthSelection(map.depth, side, depthSplit(map.depth)) as Uint8ClampedArray<ArrayBuffer>;
            const share = maskShare(a);
            if (share < 0.0005 || share > 0.9995) throw new Error(`Depth → selection: the picture has no clear ${side} part (it would select ${(share * 100).toFixed(1)} %).`);
            applySelectionShape({ w: d.width, h: d.height, a }, selMode, side === 'near' ? 'Select near' : 'Select far');
        }, 'Depth → selection failed');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ensureDepth, historyRef, applySelectionShape, selMode, notify, reportError]);

    return { depthState, depthBusy, prepareDepth, depthFocus, setDepthFocus, depthBlurOpts, setDepthBlurOpt, depthMapKey, applyDepthBlur, selectByDepth };
}

interface OverlayApi {
    viewDoc?: ComposeDoc | null;
    depthFocus?: Pt | null;
    depthBusy?: string | null;
    prepareDepth?: () => void;
    setDepthFocus?: (p: Pt) => void;
}

/** Click the picture = the focus point (a gold ring marks it). Sits over the picture like the ants. */
export function ComposeDepthOverlay({ api }: { api: OverlayApi }) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const prepare = api.prepareDepth;
    // Picking the tool (first time) starts the model download; later picks are instant (cached).
    useEffect(() => { prepare?.(); }, [prepare]);
    const d = api.viewDoc;
    if (!d) return null;
    const f = api.depthFocus;
    const r = Math.max(6, Math.min(d.width, d.height) * 0.012);
    return (
        <svg
            ref={svgRef}
            className={`iel-sel iel-depth is-drawing${api.depthBusy ? ' is-busy' : ''}`}
            viewBox={`0 0 ${d.width} ${d.height}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={e => {
                if (e.button !== 0) return;
                e.preventDefault(); e.stopPropagation();
                api.setDepthFocus?.(clientToPicture(e.clientX, e.clientY, svgRef.current!.getBoundingClientRect(), d.width, d.height));
            }}
            onContextMenu={e => { e.preventDefault(); e.stopPropagation(); }}
            aria-hidden
        >
            {f && (
                <g className="iel-depth-focus">
                    <circle cx={f.x} cy={f.y} r={r * 2} />
                    <circle cx={f.x} cy={f.y} r={r * 0.35} />
                </g>
            )}
        </svg>
    );
}

interface SettingsApi {
    depthState?: DepthEngineState;
    depthBusy?: string | null;
    prepareDepth?: () => void;
    depthFocus?: Pt | null;
    depthBlurOpts?: DepthBlurOpts;
    setDepthBlurOpt?: (k: keyof DepthBlurOpts, v: number) => void;
    depthMapKey?: string | null;
    applyDepthBlur?: () => void;
    selectByDepth?: (side: 'near' | 'far') => void;
}

/**
 * Properties for Depth: Focus point (click the picture), Blur amount, Near / Far falloff, "Apply depth blur",
 * "Select near" / "Select far", one plain status line ("Getting depth ready… 40%", "Making the depth map…", or a
 * LOUD red error with Try again) and the model credit.
 */
export function ComposeDepthSettings({ api, DragNumber }: {
    api: SettingsApi;
    DragNumber: React.ComponentType<{ label: string; value: number; onChange: (v: number) => void; suffix?: string }>;
}) {
    const s = api.depthState ?? IDLE;
    const o = api.depthBlurOpts ?? DEPTH_BLUR_DEFAULTS;
    const busy = !!api.depthBusy;
    const line = s.phase === 'idle' ? depthReadyLine(0) : s.phase === 'loading' ? depthReadyLine(s.pct) : api.depthBusy ?? null;
    const f = api.depthFocus;
    return (
        <>
            <div className="iel-layers-row"><span>Depth blur</span></div>
            <div className="iel-layers-row">
                <span>Focus point</span>
                <span className="iel-hint">{f ? `${f.x}, ${f.y} px` : 'click on the picture'}</span>
            </div>
            <DragNumber label="Blur amount" value={o.amount} onChange={v => api.setDepthBlurOpt?.('amount', v)} />
            <DragNumber label="Near falloff" value={o.near} onChange={v => api.setDepthBlurOpt?.('near', v)} />
            <DragNumber label="Far falloff" value={o.far} onChange={v => api.setDepthBlurOpt?.('far', v)} />
            <div className="iel-layers-words">
                <button
                    className="iel-layers-word"
                    disabled={!f || busy || s.phase === 'error'}
                    title={f ? 'Blur by depth round the focus point — a new layer on top (Ctrl+Z undoes)' : 'Click the picture first — that is the focus point'}
                    onClick={() => api.applyDepthBlur?.()}
                >Apply depth blur</button>
            </div>
            <div className="iel-layers-row"><span>Depth → selection</span></div>
            <div className="iel-layers-words">
                <button className="iel-layers-word" disabled={busy || s.phase === 'error'} title="Select what is near the camera" onClick={() => api.selectByDepth?.('near')}>Select near</button>
                <button className="iel-layers-word" disabled={busy || s.phase === 'error'} title="Select what is far from the camera" onClick={() => api.selectByDepth?.('far')}>Select far</button>
            </div>
            {s.phase === 'error' ? (
                <div className="iel-error" role="alert">
                    {s.error}{' '}
                    {api.prepareDepth && <button className="iel-layers-word" onClick={() => api.prepareDepth?.()}>Try again</button>}
                </div>
            ) : line ? <div className="iel-layers-row iel-object-status" role="status"><span>{line}</span></div> : null}
            {s.phase === 'ready' && s.note && <div className="iel-hint">{s.note}</div>}
            <span className="iel-hint">
                Near / Far falloff = how fast things in front of / behind the focus go soft (0 = stay sharp).
                The selection uses the New / Add / Subtract mode of the selection tools.
                {api.depthMapKey ? ' The depth map is saved with the picture.' : ''}
            </span>
            <div className="iel-hint">
                Model: Depth Anything V2 Small (Apache-2.0), runs on this computer, hosted by Story Town · <a href="/credits" target="_blank" rel="noreferrer">Credits</a>
            </div>
        </>
    );
}
