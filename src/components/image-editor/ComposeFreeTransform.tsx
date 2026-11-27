/**
 * ComposeFreeTransform.tsx — Job 42: Photoshop Free Transform (Ctrl+T, or V/Move with "Show transform controls").
 *
 * The hook runs ONE session at a time on a layer, by id:
 *   · a selection → its pixels float onto a new layer piece (Layer-via-cut, NOT committed yet) and the
 *     handles hug the selection's bounds;
 *   · no selection → the whole active layer (never the base picture — loud notice).
 * Live drags only change the draft (no undo step). Enter → ONE undo step (float + transform together).
 * Esc → nothing changed (floated pixels put back). Undo / redo / an outside change mid-session drops it.
 * Maths = src/lib/compose-free-transform.ts (pure, tested).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { transformCorners, moveLayerTo, quadCentre, type ComposeDoc, type ComposeTransform, type Corners } from '@/lib/compose-doc';
import type { ComposeHistory, ComposeStep } from '@/lib/compose-history';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import { clientToPicture } from '@/lib/compose-brush';
import { isEmptySel, selBounds } from '@/lib/compose-selection';
import {
    FREE_IDENTITY, FREE_HANDLES, applyFreeTransform, boxFrame, dragMove, dragRotate, dragScale, freeCorners, freeFrame,
    freeHandlePoints, freeHitTest, freeNumbers, isFreeIdentity, setFreeNumbers, type FreeFrame, type FreeState,
} from '@/lib/compose-free-transform';

type Step = ComposeStep<ImageData>;

export interface FreeSession {
    id: string;
    t0: ComposeTransform;
    /** The layer's 4 display corners at the start (M is applied to these). */
    layerQuad: Corners;
    /** The handle box at the start: the layer's box, or the selection bounds for a floated piece. */
    frame: FreeFrame;
    s: FreeState;
    /** The step the session builds on: history.present, or present + the floated piece (uncommitted). */
    base: Step;
    floated: boolean;
    /** history.present when the session started — any other present = the session is dropped. */
    from: Step;
}

export interface FreeTransformApi {
    /** The live session (null = none). */
    freeTransform: FreeSession | null;
    /** Ctrl+T / the Free transform word / a handle drag: starts (or returns) the session. Null + a notice when it can't. */
    startFreeTransform: () => FreeSession | null;
    /** Live update (draft only, no undo step). Bad shapes keep the last good one + set `freeWarning`. */
    setFreeState: (s: FreeState) => void;
    /** Enter: ONE undo step. */
    applyFreeTransform: () => void;
    /** Esc: back to before Ctrl+T. */
    cancelFreeTransform: () => void;
    freeWarning: string | null;
    /** V / Move option "Show transform controls" (Photoshop): On = the 8 Free-transform handles on the active layer. */
    showHandles: boolean;
    setShowHandles: (on: boolean) => void;
}

export function useComposeFreeTransform({
    historyRef, history, syncPixels, render, setDraftDoc, commit, selectedId, setSelectedId, layerSize, floatSelectionStep, notify, reportError,
}: {
    historyRef: React.MutableRefObject<ComposeHistory<ImageData> | null>;
    history: ComposeHistory<ImageData> | null;
    syncPixels: (step: Step) => void;
    render: () => void;
    setDraftDoc: (d: ComposeDoc | null) => void;
    commit: (next: Step) => void;
    selectedId: string;
    setSelectedId: (id: string) => void;
    layerSize: (id: string) => { w: number; h: number };
    floatSelectionStep: () => { step: Step; id: string } | null;
    notify: (msg: string) => void;
    reportError: (err: unknown, fallback: string) => void;
}): FreeTransformApi {
    const [session, setSession] = useState<FreeSession | null>(null);
    const ref = useRef<FreeSession | null>(null);
    const [warning, setWarning] = useState<string | null>(null);
    const [showHandles, setShowHandles] = useState(true);

    const set = (s: FreeSession | null) => { ref.current = s; setSession(s); };

    const drop = useCallback((resync: boolean) => {
        const ses = ref.current;
        set(null);
        setWarning(null);
        setDraftDoc(null);
        const h = historyRef.current;
        if (resync && ses?.floated && h) syncPixels(h.present);
        render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [historyRef, setDraftDoc, syncPixels, render]);

    // Undo / redo / any other committed change while transforming = the session is gone (its pixels already re-synced).
    useEffect(() => {
        const ses = ref.current;
        if (ses && history?.present !== ses.from) {
            drop(false);
            notify('Free transform cancelled — the layers changed');
        }
    }, [history, drop, notify]);

    const startFreeTransform = useCallback((): FreeSession | null => {
        if (ref.current) return ref.current;
        const h = historyRef.current;
        if (!h) return null;
        try {
            const sel = h.present.selection;
            let base = h.present, id = selectedId, floated = false;
            let frame: FreeFrame | null = null;
            if (sel && !isEmptySel(sel)) {
                const b = selBounds(sel);
                const fl = floatSelectionStep();
                if (!fl || !b) { notify('Nothing selected to transform'); return null; }
                base = fl.step; id = fl.id; floated = true;
                frame = boxFrame(b);
                syncPixels(base); // the piece + the hole exist in the canvases now; history still says before Ctrl+T
            } else if (id === BASE_LAYER_ID) {
                notify('The base picture stays put — select part of it first (M / L / W), or Ctrl+J it to a layer, then Free transform');
                return null;
            }
            const layer = base.doc.layers.find(l => l.id === id);
            if (!layer) { notify(`Free transform: layer "${id}" is not in the picture`); return null; }
            if (!layer.visible) { notify(`"${layer.name}" is hidden — show it to transform it`); return null; }
            const pd = base.pix[id];
            const sz = pd ? { w: pd.width, h: pd.height } : layerSize(id);
            const layerQuad = transformCorners(layer.transform, sz.w, sz.h, base.doc.width, base.doc.height);
            const ses: FreeSession = {
                id, t0: { ...layer.transform }, layerQuad, frame: frame ?? freeFrame(layerQuad),
                s: FREE_IDENTITY, base, floated, from: h.present,
            };
            set(ses);
            setWarning(null);
            if (id !== selectedId) setSelectedId(id);
            setDraftDoc(base.doc);
            return ses;
        } catch (err) {
            reportError(err, 'Free transform failed');
            const hh = historyRef.current;
            if (hh) syncPixels(hh.present);
            return null;
        }
    }, [historyRef, selectedId, setSelectedId, floatSelectionStep, syncPixels, setDraftDoc, layerSize, notify, reportError]);

    const setFreeState = useCallback((s: FreeState) => {
        const ses = ref.current;
        if (!ses) return;
        try {
            const d = applyFreeTransform(ses.base.doc, ses.id, ses.t0, ses.layerQuad, ses.frame, s);
            set({ ...ses, s });
            setWarning(null);
            setDraftDoc(d);
        } catch (err) {
            // Mid-drag a crossed / flat shape is normal — keep the last good one, say why in the panel.
            setWarning(err instanceof Error ? err.message : String(err));
        }
    }, [setDraftDoc]);

    const applyFree = useCallback(() => {
        const ses = ref.current;
        if (!ses) return;
        if (isFreeIdentity(ses.s)) { drop(true); return; } // nothing moved = nothing to undo (Photoshop)
        try {
            const doc = applyFreeTransform(ses.base.doc, ses.id, ses.t0, ses.layerQuad, ses.frame, ses.s);
            const step: Step = { ...ses.base, doc, label: ses.floated ? 'Free transform selection' : 'Free transform' };
            set(null);
            setWarning(null);
            setDraftDoc(null);
            syncPixels(step);
            commit(step);
        } catch (err) { reportError(err, 'Free transform failed'); }
    }, [drop, setDraftDoc, syncPixels, commit, reportError]);

    const cancelFree = useCallback(() => { if (ref.current) drop(true); }, [drop]);

    return {
        freeTransform: session, startFreeTransform, setFreeState, applyFreeTransform: applyFree, cancelFreeTransform: cancelFree,
        freeWarning: warning, showHandles, setShowHandles,
    };
}

// ── Stage overlay ──

interface OverlayApi extends Partial<FreeTransformApi> {
    viewDoc: ComposeDoc | null;
    selectedId: string;
    tool: unknown;
    selection?: unknown;
    layerSize: (id: string) => { w: number; h: number };
    previewOp: (op: (d: ComposeDoc) => ComposeDoc) => void;
    commitOp: (label: string, op?: (d: ComposeDoc) => ComposeDoc) => void;
    openMenu?: (x: number, y: number, layerId: string) => void;
}

type Drag =
    | { kind: 'scale'; handle: number; start: { x: number; y: number }; s0: FreeState }
    | { kind: 'rotate'; start: { x: number; y: number }; s0: FreeState }
    | { kind: 'move'; start: { x: number; y: number }; s0: FreeState }
    | { kind: 'plainMove'; start: { x: number; y: number }; cx: number; cy: number };

/** Resize cursor for a handle pointing `deg` from the centre (screen angle). */
function resizeCursor(deg: number): string {
    const a = ((Math.round(deg / 45) % 4) + 4) % 4; // 0 = →, 1 = ↘, 2 = ↓, 3 = ↙
    return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][a];
}

/**
 * The Free-transform box + 8 handles, drawn in REAL picture pixels (SVG viewBox fit like the canvas).
 * Live session: the whole stage is the transform (outside the box = turn). Idle (Move + Show transform
 * controls, no session): a handle or just outside a corner starts the session; inside = a plain move.
 */
export function ComposeFreeTransformHandles({ api, idle }: { api: OverlayApi; idle: boolean }) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const drag = useRef<Drag | null>(null);
    const [k, setK] = useState(1);
    const [cursor, setCursor] = useState('default');
    const d = api.viewDoc;
    const ses = api.freeTransform ?? null;
    const live = !!ses;
    const idleLayer = !live && idle && d && api.selectedId !== BASE_LAYER_ID && !api.tool && !api.selection
        ? d.layers.find(l => l.id === api.selectedId && l.visible) ?? null : null;
    const shown = live || !!idleLayer;
    useEffect(() => {
        const el = svgRef.current;
        if (!el || !d) return;
        const measure = () => {
            const r = el.getBoundingClientRect();
            const s = Math.min(r.width / d.width, r.height / d.height);
            if (s > 0) setK(1 / s);
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [d?.width, d?.height, shown]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!d || !shown) return null;

    let c: Corners;
    if (ses) c = freeCorners(ses.frame, ses.s);
    else {
        const { w, h } = api.layerSize(idleLayer!.id);
        c = transformCorners(idleLayer!.transform, w, h, d.width, d.height);
    }
    const centre = quadCentre(c);
    const hp = freeHandlePoints(c);
    const hs = 5 * k;
    const grab = 9 * k; // handle grab radius
    const rotRing = 24 * k; // idle: this close outside a corner = turn
    const toPt = (e: React.PointerEvent) => clientToPicture(e.clientX, e.clientY, svgRef.current!.getBoundingClientRect(), d.width, d.height);
    const hit = (p: { x: number; y: number }) => {
        const r = freeHitTest(c, p, grab);
        if (!live && r.kind === 'rotate' && !c.some(q => Math.hypot(q.x - p.x, q.y - p.y) <= rotRing)) return null;
        return r;
    };
    const cursorFor = (r: ReturnType<typeof hit>) => {
        if (!r) return 'default';
        if (r.kind === 'move') return 'move';
        if (r.kind === 'rotate') return 'var(--iel-rotate-cursor, crosshair)';
        const q = hp[r.handle];
        return resizeCursor((Math.atan2(q.y - centre.y, q.x - centre.x) * 180) / Math.PI);
    };

    const onDown = (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        const p = toPt(e);
        const r = hit(p);
        if (!r) return; // idle + far outside: let the stage have it
        e.stopPropagation();
        e.preventDefault();
        if (!live && r.kind === 'move' && idleLayer) {
            const cx = centre.x - d.width / 2, cy = centre.y - d.height / 2;
            drag.current = { kind: 'plainMove', start: p, cx, cy };
        } else {
            const cur = ses ?? api.startFreeTransform?.() ?? null;
            if (!cur) return;
            drag.current = r.kind === 'scale' ? { kind: 'scale', handle: r.handle, start: p, s0: cur.s } : { kind: r.kind, start: p, s0: cur.s };
        }
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
    };
    const onMove = (e: React.PointerEvent) => {
        const g = drag.current;
        const p = toPt(e);
        if (!g) { setCursor(cursorFor(hit(p))); return; }
        if (g.kind === 'plainMove') {
            const id = api.selectedId;
            api.previewOp(doc => moveLayerTo(doc, id, g.cx + p.x - g.start.x, g.cy + p.y - g.start.y));
            return;
        }
        const cur = api.freeTransform;
        if (!cur || !api.setFreeState) return;
        const s = g.kind === 'scale' ? dragScale(cur.frame, g.s0, g.handle, p, { keep: e.shiftKey, fromCentre: e.altKey })
            : g.kind === 'rotate' ? dragRotate(cur.frame, g.s0, g.start, p, e.shiftKey)
                : dragMove(g.s0, g.start, p);
        api.setFreeState(s);
    };
    const onUp = () => {
        const g = drag.current;
        drag.current = null;
        if (g?.kind === 'plainMove') api.commitOp('Move');
    };
    return (
        <svg
            ref={svgRef}
            className={`iel-free${live ? ' is-live' : ''}`}
            style={{ cursor }}
            viewBox={`0 0 ${d.width} ${d.height}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onContextMenu={e => { e.preventDefault(); e.stopPropagation(); if (!live) api.openMenu?.(e.clientX, e.clientY, api.selectedId); }}
        >
            {/* idle: only the box, the handles and a ring round each corner catch the pointer */}
            {!live && c.map((q, i) => <circle key={`r${i}`} className="iel-free-ring" cx={q.x} cy={q.y} r={rotRing} />)}
            <polygon className="iel-free-box" points={c.map(q => `${q.x},${q.y}`).join(' ')} />
            {hp.map((q, i) => (
                <rect
                    key={i}
                    className={`iel-free-h${FREE_HANDLES[i].corner ? '' : ' is-edge'}`}
                    x={q.x - hs} y={q.y - hs} width={hs * 2} height={hs * 2}
                />
            ))}
            {live && <circle className="iel-free-pivot" cx={centre.x} cy={centre.y} r={hs * 0.8} />}
        </svg>
    );
}

// ── Properties ──

type DragNumberT = React.ComponentType<{ label: string; value: number; onChange: (v: number) => void; onCommit?: (v: number) => void; suffix?: string; perPx?: number }>;

/** Properties while Free transform is live: W % · H % · Angle ° (plain numbers) + Apply · Cancel. */
export function ComposeFreeTransformPanel({ api, DragNumber }: { api: Partial<FreeTransformApi>; DragNumber: DragNumberT }) {
    const ses = api.freeTransform;
    if (!ses || !api.setFreeState) return null;
    const n = freeNumbers(ses.s);
    const put = (patch: { w?: number; h?: number; angle?: number }) => {
        try { api.setFreeState!(setFreeNumbers(ses.s, patch)); } catch { /* a non-number: keep the last one */ }
    };
    return (
        <>
            <label className="iel-field-lbl iel-field-lbl--sub">Free transform{ses.floated ? ' · selection' : ''}</label>
            <DragNumber label="W" suffix="%" value={n.w} onChange={v => put({ w: v })} />
            <DragNumber label="H" suffix="%" value={n.h} onChange={v => put({ h: v })} />
            <DragNumber label="Angle" suffix="°" value={n.angle} onChange={v => put({ angle: v })} />
            <div className="iel-layers-words">
                <button className="iel-layers-word" title="Apply (Enter) — one undo step" onClick={() => api.applyFreeTransform?.()}>Apply</button>
                <span className="iel-dim"> · </span>
                <button className="iel-layers-word" title="Cancel (Esc) — back to before" onClick={() => api.cancelFreeTransform?.()}>Cancel</button>
            </div>
            {api.freeWarning && <span className="iel-hint iel-hint--warn">{api.freeWarning}</span>}
            <span className="iel-hint">
                Drag a handle to scale (Shift = keep shape, Alt = from the centre), outside the box to turn (Shift = 15° steps),
                inside to move. Enter applies (one undo step) · Esc cancels.
            </span>
        </>
    );
}
