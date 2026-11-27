'use client';
/**
 * ComposeRemove.tsx — Job 44: the Remove tool (J). Paint over a thing — or use the current selection — and it is
 * filled from what is around it (LaMa, in the browser; src/services/remove-fill). Photoshop's Remove tool.
 *
 *  - `useComposeRemove` (called inside `useComposeLayers`): Size / Hardness, the model's load state, and the two
 *    actions. Both read the picture AS YOU SEE IT (all visible layers), send it + the hole to the worker, and put the
 *    answer on a NEW layer at the top ("Remove 1"…, see-through except the fill) — ONE undo step, by layer id. The
 *    layer's pixels save like any layer (compose doc + Bin MediaKey). The picture itself is never changed.
 *  - `ComposeRemoveOverlay`: the brush ring + the red stroke while you paint; release = fill.
 *  - `ComposeRemoveSettings`: Properties — Size, Hardness, "Remove selected", the one status line, the credit.
 */
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ComposeDoc } from '@/lib/compose-doc';
import type { ComposeHistory } from '@/lib/compose-history';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import { newEmptyLayerDoc } from '@/lib/compose-layer-ops';
import type { SelMask } from '@/lib/compose-selection';
import { clientToPicture } from '@/lib/compose-brush';
import { clampHardness, clampQuickSize } from '@/lib/compose-wand';
import { stepBrushHardness, stepBrushSize } from '@/lib/compose-stroke';
import { patchToLayer, removeReadyLine, strokeMask, type Dab } from '@/lib/remove-fill';
import { removeEngine, type RemoveEngineState } from '@/services/remove-fill/client';

type Pt = { x: number; y: number };
const IDLE: RemoveEngineState = { phase: 'idle' };
export const REMOVE_SIZE_DEFAULT = 60;
export const REMOVE_HARDNESS_DEFAULT = 100;

export interface RemoveApi {
    removeSize: number; setRemoveSize: (v: number) => void;
    removeHardness: number; setRemoveHardness: (v: number) => void;
    /** `[` `]` size, Shift+`[` `]` hardness. */
    stepRemove: (k: 'size' | 'hardness', dir: 1 | -1) => void;
    removeState: RemoveEngineState;
    /** What it is doing right now ("Filling…"), or null. */
    removeBusy: string | null;
    /** First pick of the tool starts the model download (later picks: cached, instant). Also = Try again. */
    prepareRemove: () => void;
    /** A painted stroke (doc px) → fill it. */
    removeStroke: (pts: Pt[]) => void;
    /** The current selection → fill it. */
    removeSelection: () => void;
}

/** The layer's name: "Remove 1", "Remove 2"… (next free number). */
export function nextRemoveName(d: ComposeDoc): string {
    let n = 1;
    const names = new Set(d.layers.map(l => l.name));
    while (names.has(`Remove ${n}`)) n++;
    return `Remove ${n}`;
}

export function useComposeRemove({ historyRef, docOp, rasterize, setSelectedId, newLayerId, picKey, notify, reportError }: {
    historyRef: React.MutableRefObject<ComposeHistory<ImageData> | null>;
    docOp: (label: string, op: (d: ComposeDoc) => ComposeDoc, px?: { pix?: Record<string, ImageData>; masks?: Record<string, ImageData> }) => boolean;
    rasterize: (raster: ComposeDoc) => Promise<ImageData>;
    setSelectedId: (id: string) => void;
    newLayerId: () => string;
    picKey: (docId: string, layerId: string) => string;
    notify: (m: string) => void;
    reportError: (err: unknown, prefix: string) => void;
}): RemoveApi {
    const [removeSize, setSizeState] = useState(REMOVE_SIZE_DEFAULT);
    const [removeHardness, setHardState] = useState(REMOVE_HARDNESS_DEFAULT);
    const [removeBusy, setBusy] = useState<string | null>(null);
    const busyRef = useRef(false);
    const engine = removeEngine();
    const removeState = useSyncExternalStore(engine.subscribe, engine.getState, () => IDLE);

    const setRemoveSize = useCallback((v: number) => setSizeState(clampQuickSize(v)), []);
    const setRemoveHardness = useCallback((v: number) => setHardState(clampHardness(v)), []);
    const stepRemove = useCallback((k: 'size' | 'hardness', dir: 1 | -1) => {
        if (k === 'size') setSizeState(s => clampQuickSize(stepBrushSize(s, dir)));
        else setHardState(v => clampHardness(stepBrushHardness(v, dir)));
    }, []);
    const prepareRemove = useCallback(() => engine.prepare(), [engine]);

    /** hole (doc-size 0–255) → worker → NEW top layer, ONE step. */
    const run = useCallback((hole: Uint8ClampedArray, hardness: number, label: string) => {
        const h = historyRef.current;
        if (!h) return;
        if (busyRef.current) { notify('Remove is still working — one moment'); return; }
        const before = h.present;
        const d = before.doc;
        busyRef.current = true;
        setBusy(engine.getState().phase === 'ready' ? 'Filling…' : 'Waiting for Remove to load…');
        rasterize(d)
            .then(img => {
                if (img.width !== d.width || img.height !== d.height) throw new Error(`Remove: picture came back ${img.width}×${img.height}, expected ${d.width}×${d.height}.`);
                setBusy('Filling…');
                return engine.fill(img, hole, hardness / 100);
            })
            .then(p => {
                if (!p) { notify('Nothing to remove — paint over it first'); return; }
                const now = historyRef.current?.present;
                if (!now || now.doc !== before.doc || now.pix !== before.pix) { notify('The picture changed while filling — paint it again'); return; }
                const id = newLayerId();
                const top = d.layers.length ? d.layers[d.layers.length - 1].id : BASE_LAYER_ID;
                const pix = new ImageData(patchToLayer(p, d.width, d.height), d.width, d.height);
                const full = new ImageData(new Uint8ClampedArray(d.width * d.height * 4).fill(255), d.width, d.height);
                const ok = docOp(label, dd => newEmptyLayerDoc(dd, { id, mediaKey: picKey(dd.id, id), aboveId: top, name: nextRemoveName(dd) }),
                    { pix: { [id]: pix }, masks: { [id]: full } });
                if (ok) setSelectedId(id);
            })
            .catch(err => reportError(err, 'Remove failed'))
            .finally(() => { busyRef.current = false; setBusy(null); });
    }, [engine, historyRef, rasterize, docOp, setSelectedId, newLayerId, picKey, notify, reportError]);

    const removeStroke = useCallback((pts: Pt[]) => {
        const d = historyRef.current?.present.doc;
        if (!d || !pts.length) return;
        try { run(strokeMask(pts as Dab[], removeSize, removeHardness / 100, d.width, d.height), removeHardness, 'Remove'); }
        catch (err) { reportError(err, 'Remove failed'); }
    }, [historyRef, run, removeSize, removeHardness, reportError]);

    const removeSelection = useCallback(() => {
        const p = historyRef.current?.present;
        if (!p) return;
        const s = p.selection;
        if (!s) { notify('Nothing selected — paint over the thing, or select it first'); return; }
        if (s.w !== p.doc.width || s.h !== p.doc.height) { reportError(new Error(`Remove: the selection is ${s.w}×${s.h}, the picture ${p.doc.width}×${p.doc.height}.`), 'Remove failed'); return; }
        run(new Uint8ClampedArray(s.a), removeHardness, 'Remove selected');
    }, [historyRef, run, removeHardness, notify, reportError]);

    return { removeSize, setRemoveSize, removeHardness, setRemoveHardness, stepRemove, removeState, removeBusy, prepareRemove, removeStroke, removeSelection };
}

interface OverlayApi {
    viewDoc?: ComposeDoc | null;
    removeSize?: number;
    removeBusy?: string | null;
    prepareRemove?: () => void;
    removeStroke?: (pts: Pt[]) => void;
}

/** Brush ring + the red stroke while painting (doc px); release = fill. Sits over the picture like the ants. */
export function ComposeRemoveOverlay({ api }: { api: OverlayApi }) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const [pts, setPts] = useState<Pt[] | null>(null);
    const ptsRef = useRef<Pt[] | null>(null);
    const [hover, setHover] = useState<Pt | null>(null);
    const prepare = api.prepareRemove;
    // Picking the tool (first time) starts the model download; later picks are instant (cached).
    useEffect(() => { prepare?.(); }, [prepare]);
    const d = api.viewDoc;
    if (!d) return null;
    const size = api.removeSize ?? REMOVE_SIZE_DEFAULT;
    const busy = !!api.removeBusy;
    const toPt = (e: { clientX: number; clientY: number }) => clientToPicture(e.clientX, e.clientY, svgRef.current!.getBoundingClientRect(), d.width, d.height);
    const end = (cancel: boolean) => {
        const p = ptsRef.current;
        ptsRef.current = null; setPts(null);
        if (!cancel && p && api.removeStroke) api.removeStroke(p);
    };
    return (
        <svg
            ref={svgRef}
            className={`iel-sel iel-remove is-drawing${busy ? ' is-busy' : ''}`}
            viewBox={`0 0 ${d.width} ${d.height}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={e => {
                if (e.button !== 0 || busy) return;
                e.preventDefault(); e.stopPropagation();
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                const p = [toPt(e)];
                ptsRef.current = p; setPts(p);
            }}
            onPointerMove={e => {
                const p = toPt(e);
                setHover(p);
                const cur = ptsRef.current;
                if (!cur) return;
                const last = cur[cur.length - 1];
                if (Math.hypot(p.x - last.x, p.y - last.y) < Math.max(1, size / 8)) return;
                const next = [...cur, p];
                ptsRef.current = next; setPts(next);
            }}
            onPointerUp={() => end(false)}
            onPointerCancel={() => end(true)}
            onPointerLeave={() => setHover(null)}
            onContextMenu={e => { e.preventDefault(); e.stopPropagation(); }}
            aria-hidden
        >
            {pts && (
                pts.length === 1
                    ? <circle className="iel-remove-paint" cx={pts[0].x} cy={pts[0].y} r={size / 2} />
                    : <polyline className="iel-remove-paint" points={pts.map(q => `${q.x},${q.y}`).join(' ')} strokeWidth={size} />
            )}
            {hover && !busy && <circle className="iel-sel-brush" cx={hover.x} cy={hover.y} r={size / 2} />}
        </svg>
    );
}

interface SettingsApi {
    removeSize?: number; setRemoveSize?: (v: number) => void;
    removeHardness?: number; setRemoveHardness?: (v: number) => void;
    removeState?: RemoveEngineState;
    removeBusy?: string | null;
    prepareRemove?: () => void;
    removeSelection?: () => void;
    selection?: SelMask | null;
}

/**
 * Properties for Remove: Size, Hardness (drag the number or click to type), "Remove selected", one plain status line
 * ("Getting remove ready… 40%", "Filling…", or a LOUD red error with Try again), and the model credit.
 */
export function ComposeRemoveSettings({ api, DragNumber }: {
    api: SettingsApi;
    DragNumber: React.ComponentType<{ label: string; value: number; onChange: (v: number) => void; suffix?: string }>;
}) {
    const s = api.removeState ?? IDLE;
    const line = s.phase === 'idle' ? removeReadyLine(0) : s.phase === 'loading' ? removeReadyLine(s.pct) : s.phase === 'ready' ? api.removeBusy ?? null : null;
    return (
        <>
            <DragNumber label="Size" suffix=" px" value={api.removeSize ?? REMOVE_SIZE_DEFAULT} onChange={v => api.setRemoveSize?.(v)} />
            <DragNumber label="Hardness" suffix="%" value={api.removeHardness ?? REMOVE_HARDNESS_DEFAULT} onChange={v => api.setRemoveHardness?.(v)} />
            <div className="iel-layers-words">
                <button
                    className="iel-layers-word"
                    disabled={!api.selection || !!api.removeBusy || s.phase === 'error'}
                    title={api.selection ? 'Fill what is selected from what is around it — a new layer on top' : 'Select something first (M, L or W)'}
                    onClick={() => api.removeSelection?.()}
                >Remove selected</button>
            </div>
            {s.phase === 'error' ? (
                <div className="iel-error" role="alert">
                    {s.error}{' '}
                    {api.prepareRemove && <button className="iel-layers-word" onClick={() => api.prepareRemove?.()}>Try again</button>}
                </div>
            ) : line ? <div className="iel-layers-row iel-object-status" role="status"><span>{line}</span></div> : null}
            {s.phase === 'ready' && s.note && <div className="iel-hint">{s.note}</div>}
            <span className="iel-hint">
                Paint over the thing to remove — let go and it is filled from what is around it, on a new layer (Ctrl+Z undoes).
                Paint a little past its edges. [ ] size · Shift+[ ] hardness (softer = softer blend).
            </span>
            <div className="iel-hint">
                Model: LaMa (Apache-2.0), runs on this computer, hosted by Story Town · <a href="/credits" target="_blank" rel="noreferrer">Credits</a>
            </div>
        </>
    );
}
