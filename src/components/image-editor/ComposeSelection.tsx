'use client';
/**
 * ComposeSelection.tsx — Job 40: THE selection for the Local tab (one mask per Compose doc, real picture pixels).
 *
 * `useComposeSelection` is called INSIDE `useComposeLayers` (it needs the layer canvases + history) and adds
 * the selection commands to its api: shapes from the Marquee / Lasso tools, Select all / Deselect / Inverse,
 * Delete, Layer via copy / cut, and Move-the-selected-pixels. Every command = ONE compose-history step
 * (the selection rides in `ComposeStep.selection`). All maths live in src/lib/compose-selection.ts.
 * `ComposeSelectionOverlay` = the stage SVG (marching ants + drawing); `ComposeSelectionSettings` = Properties.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { docToLayerPoint, renameLayer, type ComposeDoc } from '@/lib/compose-doc';
import { clientToPicture } from '@/lib/compose-brush';
import type { ComposeHistory, ComposeStep } from '@/lib/compose-history';
import { duplicateLayerDoc } from '@/lib/compose-layer-ops';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import {
    antsPath, bakeMask, closesPolygon, combineSel, ellipseSel, featherSel, growSel, invertSel, isEmptySel, marqueeBox, maskBySel,
    moveSelectedPixels, polygonSel, rectSel, selBounds, selectAllSel, selInLayer, selModeFor, shiftSel, GROW_MAX_PX,
    type LassoKind, type MarqueeShape, type SelBytes, type SelectionKey, type SelMask, type SelMode,
} from '@/lib/compose-selection';
import type { WandKind } from '@/lib/compose-wand';
import { OBJECT_DRAG_PX, readyLine } from '@/lib/object-select';
import type { ObjectEngineState, ObjectPrompt } from '@/services/object-select/client';

type Step = ComposeStep<ImageData>;
type Px = { pix?: Record<string, ImageData>; masks?: Record<string, ImageData>; selection?: SelMask | null };

export interface SelectionApi {
    selection: SelMask | null;
    selMode: SelMode; setSelMode: (m: SelMode) => void;
    feather: number; setFeather: (px: number) => void;
    marqueeShape: MarqueeShape; setMarqueeShape: (s: MarqueeShape) => void;
    lassoKind: LassoKind; setLassoKind: (k: LassoKind) => void;
    /** A shape from the Marquee / Lasso: feathered by `feather`, combined by `mode` → ONE undo step. */
    applySelectionShape: (shape: SelMask, mode: SelMode, label: string) => void;
    /** Photoshop selection keys / panel words. Returns false when it doesn't apply (so Ctrl+J falls back to Duplicate). */
    runSelectionKey: (k: SelectionKey) => boolean;
    /** Move tool with a selection: drag only the selected pixels of the active layer (ONE step on release). */
    beginMoveSelected: (e: React.PointerEvent<HTMLCanvasElement>) => void;
    moveSelectedActive: () => boolean;
    moveSelected: (e: React.PointerEvent<HTMLCanvasElement>) => void;
    endMoveSelected: (cancel?: boolean) => void;
    /** Doc-px offset of the ants while Move drags the selected pixels. */
    antsOffset: { dx: number; dy: number } | null;
    /** The selection in a layer's own pixels for the brushes (undefined = no selection). */
    selFor: (layerId: string, w: number, h: number) => Uint8ClampedArray | undefined;
    /** Job 42 — Select → Modify → Expand (px > 0) / Contract (px < 0) = ONE undo step. */
    growSelection: (px: number) => void;
    /** Job 42 — Free transform of the selection: the step that lifts the selected pixels of the active layer
     *  onto a new layer piece (a hole where they were, selection dropped). NOT committed — the caller decides. */
    floatSelectionStep: () => { step: Step; id: string } | null;
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
    const x = c.getContext('2d');
    if (!x) throw new Error('Selection: could not get a 2D canvas context.');
    return x;
}
const pixelsOf = (c: HTMLCanvasElement) => ctx2d(c).getImageData(0, 0, c.width, c.height);

export function useComposeSelection({ historyRef, commit, docOp, syncPixels, render, pics, masks, selectedId, setSelectedId, notify, reportError, strokeBusy, picKey }: {
    historyRef: React.MutableRefObject<ComposeHistory<ImageData> | null>;
    commit: (next: Step) => void;
    docOp: (label: string, op: (d: ComposeDoc) => ComposeDoc, px?: Px) => boolean;
    syncPixels: (step: Step) => void;
    render: () => void;
    pics: React.MutableRefObject<Map<string, HTMLCanvasElement>>;
    masks: React.MutableRefObject<Map<string, HTMLCanvasElement>>;
    selectedId: string;
    setSelectedId: (id: string) => void;
    notify: (msg: string) => void;
    reportError: (err: unknown, fallback: string) => void;
    strokeBusy: () => boolean;
    /** THE layer-picture MediaKey maker (ComposeLayers `pendingPicKey`) — passed in, never re-typed here. */
    picKey: (docId: string, layerId: string) => string;
}): SelectionApi {
    const [selMode, setSelMode] = useState<SelMode>('new');
    const [feather, setFeatherState] = useState(0);
    const [marqueeShape, setMarqueeShape] = useState<MarqueeShape>('rect');
    const [lassoKind, setLassoKind] = useState<LassoKind>('free');
    const [antsOffset, setAntsOffset] = useState<{ dx: number; dy: number } | null>(null);
    const selection = historyRef.current?.present.selection ?? null;

    const setFeather = useCallback((px: number) => {
        if (!Number.isFinite(px)) { reportError(new Error('Feather must be a number.'), 'Feather'); return; }
        setFeatherState(Math.max(0, Math.min(250, Math.round(px))));
    }, [reportError]);

    const nameOf = (d: ComposeDoc, id: string) => (id === BASE_LAYER_ID ? 'Picture' : d.layers.find(l => l.id === id)?.name ?? id);

    /** A selection-only change = ONE step (pixels + doc shared by reference). */
    const setSel = useCallback((next: SelMask | null, label: string) => {
        const h = historyRef.current;
        if (!h) return;
        if (!next && !h.present.selection) return;
        commit({ ...h.present, selection: next, label });
    }, [historyRef, commit]);

    const applySelectionShape = useCallback((shape: SelMask, mode: SelMode, label: string) => {
        const h = historyRef.current;
        if (!h) return;
        try {
            const d = h.present.doc;
            if (shape.w !== d.width || shape.h !== d.height) throw new Error(`Selection is ${shape.w}×${shape.h} but the picture is ${d.width}×${d.height}.`);
            const f = feather > 0 ? featherSel(shape, feather) : shape;
            const next = combineSel(h.present.selection ?? null, f, mode);
            const words = mode === 'add' ? ' (add)' : mode === 'subtract' ? ' (subtract)' : '';
            setSel(next, next ? `${label}${words}` : 'Deselect');
        } catch (err) { reportError(err, 'Selection failed'); }
    }, [historyRef, feather, setSel, reportError]);

    /** The active layer, its canvases and the selection in ITS pixels. Throws a plain reason. */
    const target = (h: ComposeHistory<ImageData>, sel: SelMask, what: string) => {
        const d = h.present.doc;
        const id = selectedId;
        const layer = id === BASE_LAYER_ID ? null : d.layers.find(l => l.id === id);
        if (id !== BASE_LAYER_ID && !layer) throw new Error('Pick a layer first.');
        if (layer && !layer.visible) throw new Error(`“${layer.name}” is hidden — show it before ${what}.`);
        const pc = pics.current.get(id);
        if (!pc) throw new Error(`Layers: no pixels in memory for “${nameOf(d, id)}”.`);
        const mc = layer ? masks.current.get(id) : undefined;
        if (layer && !mc) throw new Error(`Layers: no mask in memory for “${layer.name}”.`);
        const s = selInLayer(sel, layer ? layer.transform : null, pc.width, pc.height);
        return { d, id, layer, pc, mc, s, w: pc.width, h: pc.height };
    };

    const selFor = useCallback((layerId: string, w: number, h: number) => {
        const hh = historyRef.current;
        const sel = hh?.present.selection;
        if (!hh || !sel) return undefined;
        const layer = layerId === BASE_LAYER_ID ? null : hh.present.doc.layers.find(l => l.id === layerId);
        return selInLayer(sel, layer ? layer.transform : null, w, h);
    }, [historyRef]);

    const newId = () => `layer-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

    /** Layer via copy / cut (and Job 42's float): the new doc + pixels — a new layer straight above the active one. */
    const buildVia = (h: ComposeHistory<ImageData>, sel: SelMask, cut: boolean) => {
        const d = h.present.doc;
        const t = target(h, sel, cut ? 'cutting from it' : 'copying from it');
        const pic = pixelsOf(t.pc);
        const maskData = t.mc ? pixelsOf(t.mc).data : new Uint8ClampedArray(t.w * t.h * 4).fill(255);
        const id = newId();
        const name = `Layer ${d.layers.length + 1}`;
        const px: Px = {
            pix: { [id]: new ImageData(new Uint8ClampedArray(pic.data), t.w, t.h) },
            masks: { [id]: new ImageData(maskBySel(maskData, t.s, true), t.w, t.h) },
            selection: null, // Photoshop drops the selection after Layer via copy / cut
        };
        if (cut) {
            if (t.layer) px.masks![t.id] = new ImageData(maskBySel(maskData, t.s, false), t.w, t.h);
            else px.pix![t.id] = new ImageData(maskBySel(pic.data, t.s, false), t.w, t.h);
        }
        const doc = renameLayer(duplicateLayerDoc(d, t.id, { id, mediaKey: picKey(d.id, id) }), id, name);
        return { id, doc, px };
    };

    const floatSelectionStep = useCallback((): { step: Step; id: string } | null => {
        const h = historyRef.current;
        const sel = h?.present.selection;
        if (!h || !sel || isEmptySel(sel)) return null;
        const b = buildVia(h, sel, true);
        const step: Step = {
            ...h.present, doc: b.doc, label: 'Free transform',
            pix: { ...h.present.pix, ...b.px.pix }, masks: { ...h.present.masks, ...b.px.masks }, selection: null,
        };
        return { step, id: b.id };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [historyRef, selectedId]);

    const growSelection = useCallback((px: number) => {
        const h = historyRef.current;
        const sel = h?.present.selection;
        if (!h) return;
        if (!sel) { notify('Nothing selected to expand or contract'); return; }
        try {
            const n = Math.round(px);
            if (n === 0) { notify('Expand / Contract by 0 px changes nothing'); return; }
            const next = growSel(sel, n);
            if (!next) notify(`Contract ${-n} px left nothing selected`);
            setSel(next, n > 0 ? `Expand selection ${n} px` : `Contract selection ${-n} px`);
        } catch (err) { reportError(err, 'Expand / Contract failed'); }
    }, [historyRef, setSel, notify, reportError]);

    const runSelectionKey = useCallback((k: SelectionKey): boolean => {
        const h = historyRef.current;
        if (!h) return false;
        const d = h.present.doc;
        const sel = h.present.selection ?? null;
        if (strokeBusy()) { notify('Finish the brush stroke first'); return true; }
        try {
            switch (k) {
                case 'all': setSel(selectAllSel(d.width, d.height), 'Select all'); return true;
                case 'deselect': if (sel) setSel(null, 'Deselect'); return true;
                case 'invert':
                    if (!sel) { notify('Nothing selected to invert'); return true; }
                    setSel(invertSel(sel), 'Select inverse');
                    return true;
                case 'erase': {
                    if (!sel) return false;
                    const t = target(h, sel, 'deleting from it');
                    const label = `Delete selection on ${nameOf(d, t.id)}`;
                    if (t.layer) docOp(label, x => x, { masks: { [t.id]: new ImageData(maskBySel(pixelsOf(t.mc!).data, t.s, false), t.w, t.h) } });
                    else docOp(label, x => x, { pix: { [t.id]: new ImageData(maskBySel(pixelsOf(t.pc).data, t.s, false), t.w, t.h) } });
                    render();
                    return true;
                }
                case 'viaCopy': case 'viaCut': {
                    if (!sel) return false;
                    const cut = k === 'viaCut';
                    const b = buildVia(h, sel, cut);
                    const ok = docOp(cut ? 'Layer via cut' : 'Layer via copy', () => b.doc, b.px);
                    if (ok) setSelectedId(b.id);
                    return true;
                }
            }
        } catch (err) { reportError(err, 'Selection command failed'); return true; }
        return false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [historyRef, selectedId, setSel, docOp, render, notify, reportError, strokeBusy, setSelectedId]);

    // ── Move with a selection: lift the selected pixels, drag, drop = ONE step ──
    const mv = useRef<{
        id: string; isLayer: boolean; w: number; h: number; rgba: SelBytes; s: SelBytes; sel: SelMask;
        startDoc: { x: number; y: number }; startLayer: { x: number; y: number }; toLayer: (p: { x: number; y: number }) => { x: number; y: number };
        out: SelBytes | null; dl: { x: number; y: number }; dd: { x: number; y: number };
    } | null>(null);
    const docPt = (e: React.PointerEvent<HTMLCanvasElement>, d: ComposeDoc) => clientToPicture(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), d.width, d.height);

    const beginMoveSelected = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
        const h = historyRef.current;
        const sel = h?.present.selection;
        if (!h || !sel || e.button !== 0) return;
        try {
            const t = target(h, sel, 'moving its pixels');
            const rgba = bakeMask(pixelsOf(t.pc).data, t.mc ? pixelsOf(t.mc).data : null);
            const d = t.d;
            const toLayer = (p: { x: number; y: number }) => (t.layer ? docToLayerPoint(t.layer.transform, t.w, t.h, d.width, d.height, p) : p);
            const p = docPt(e, d);
            mv.current = { id: t.id, isLayer: !!t.layer, w: t.w, h: t.h, rgba, s: t.s, sel, startDoc: p, startLayer: toLayer(p), toLayer, out: null, dl: { x: 0, y: 0 }, dd: { x: 0, y: 0 } };
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch (err) { mv.current = null; reportError(err, 'Move failed'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [historyRef, selectedId, reportError]);

    const moveSelected = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
        const m = mv.current;
        const h = historyRef.current;
        if (!m || !h) return;
        try {
            const p = docPt(e, h.present.doc);
            const lp = m.toLayer(p);
            const dl = { x: Math.round(lp.x - m.startLayer.x), y: Math.round(lp.y - m.startLayer.y) };
            if (dl.x === m.dl.x && dl.y === m.dl.y) return;
            m.dl = dl;
            m.dd = { x: Math.round(p.x - m.startDoc.x), y: Math.round(p.y - m.startDoc.y) };
            m.out = moveSelectedPixels(m.rgba, m.w, m.h, m.s, dl.x, dl.y);
            // Live: the layer canvases show the moved pixels (mask fully on — the mask is baked in); history untouched.
            ctx2d(pics.current.get(m.id)!).putImageData(new ImageData(m.out, m.w, m.h), 0, 0);
            const mc = masks.current.get(m.id);
            if (mc) { const x = ctx2d(mc); x.clearRect(0, 0, m.w, m.h); x.fillStyle = '#fff'; x.fillRect(0, 0, m.w, m.h); }
            setAntsOffset({ dx: m.dd.x, dy: m.dd.y });
            render();
        } catch (err) {
            mv.current = null; setAntsOffset(null);
            syncPixels(h.present); render();
            reportError(err, 'Move failed');
        }
    }, [historyRef, pics, masks, render, syncPixels, reportError]);

    const endMoveSelected = useCallback((cancel = false) => {
        const m = mv.current;
        mv.current = null;
        setAntsOffset(null);
        const h = historyRef.current;
        if (!m || !h) return;
        if (cancel || !m.out) { syncPixels(h.present); render(); return; }
        const full = new Uint8ClampedArray(m.w * m.h * 4).fill(255);
        const step: Step = {
            ...h.present,
            pix: { ...h.present.pix, [m.id]: new ImageData(m.out, m.w, m.h) },
            ...(m.isLayer ? { masks: { ...h.present.masks, [m.id]: new ImageData(full, m.w, m.h) } } : {}),
            selection: shiftSel(m.sel, m.dd.x, m.dd.y),
            label: `Move selected pixels on ${nameOf(h.present.doc, m.id)}`,
        };
        syncPixels(step);
        commit(step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [historyRef, syncPixels, render, commit]);

    const moveSelectedActive = useCallback(() => !!mv.current, []);

    return {
        selection, selMode, setSelMode, feather, setFeather, marqueeShape, setMarqueeShape, lassoKind, setLassoKind,
        applySelectionShape, runSelectionKey, beginMoveSelected, moveSelectedActive, moveSelected, endMoveSelected, antsOffset, selFor,
        growSelection, floatSelectionStep,
    };
}

// ── Stage overlay: marching ants always; drawing only while a selection tool is picked ──

export type SelectionToolId = 'marquee' | 'lasso' | 'wand';
type Pt = { x: number; y: number };
type Keys = { shiftKey: boolean; altKey: boolean };
interface OverlayApi {
    viewDoc: ComposeDoc | null;
    selection?: SelMask | null;
    selMode?: SelMode;
    marqueeShape?: MarqueeShape;
    lassoKind?: LassoKind;
    /** Job 41 — Magic wand / Quick selection (ComposeSmartSelect.tsx). */
    wandKind?: WandKind;
    quickSize?: number;
    wandClick?: (p: Pt, keys: Keys) => void;
    quickBegin?: (p: Pt, keys: Keys) => void;
    quickMove?: (p: Pt) => void;
    quickEnd?: (cancel?: boolean) => void;
    quickPreview?: SelMask | null;
    /** Job 43 — Object selection (ComposeSmartSelect.tsx): click = point, drag = box; picking it starts the load. */
    objectSelect?: (prompt: ObjectPrompt, keys: Keys) => void;
    prepareObject?: () => void;
    objectBusy?: boolean;
    antsOffset?: { dx: number; dy: number } | null;
    applySelectionShape?: (shape: SelMask, mode: SelMode, label: string) => void;
    selectedId?: string;
    openMenu?: (x: number, y: number, layerId: string) => void;
}

type Draw =
    | { kind: 'marquee'; start: { x: number; y: number }; cur: { x: number; y: number }; mode: SelMode; shiftAtStart: boolean; shiftUp: boolean; square: boolean }
    | { kind: 'free'; pts: Array<{ x: number; y: number }>; mode: SelMode }
    /** Job 43 — Object selection: a press; moved past OBJECT_DRAG_PX on screen = a box round the object. */
    | { kind: 'object'; start: Pt; cur: Pt; client: Pt; dragged: boolean; keys: Keys };

export function ComposeSelectionOverlay({ api, tool }: { api: OverlayApi; tool: SelectionToolId | null }) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const [draw, setDraw] = useState<Draw | null>(null);
    const drawRef = useRef<Draw | null>(null);
    const [poly, setPoly] = useState<{ pts: Array<{ x: number; y: number }>; mode: SelMode; hover: { x: number; y: number } | null } | null>(null);
    const polyRef = useRef(poly);
    polyRef.current = poly;
    const [hover, setHover] = useState<Pt | null>(null);
    const quickLive = useRef(false);
    const d = api.viewDoc;
    const sel = api.selection ?? null;
    // Job 41 — a live Quick selection stroke shows what the selection WILL be.
    const shown = api.quickPreview ?? sel;
    const path = useMemo(() => antsPath(shown), [shown]);
    const apply = api.applySelectionShape;

    const k = () => {
        const r = svgRef.current?.getBoundingClientRect();
        if (!r || !d) return 1;
        const s = Math.min(r.width / d.width, r.height / d.height);
        return s > 0 ? 1 / s : 1;
    };
    const toPt = (e: { clientX: number; clientY: number }) => clientToPicture(e.clientX, e.clientY, svgRef.current!.getBoundingClientRect(), d!.width, d!.height);

    const finishPoly = useCallback((pts: Array<{ x: number; y: number }>, mode: SelMode) => {
        setPoly(null);
        if (!d || !apply) return;
        if (pts.length < 3) { if (mode === 'new') apply(rectSel(d.width, d.height, { x0: 0, y0: 0, x1: 0, y1: 0 }), 'new', 'Deselect'); return; }
        apply(polygonSel(d.width, d.height, pts), mode, 'Polygonal lasso');
    }, [d, apply]);

    // Polygonal lasso keys: Enter closes, Esc cancels, Backspace / Delete drops the last point.
    // (The editor's own key handler steps aside while `.iel-sel-poly-live` is on screen.)
    useEffect(() => {
        if (!poly) return;
        const onKey = (e: KeyboardEvent) => {
            const p = polyRef.current;
            if (!p) return;
            if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setPoly(null); }
            else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); finishPoly(p.pts, p.mode); }
            else if (e.key === 'Backspace' || e.key === 'Delete') {
                e.preventDefault(); e.stopImmediatePropagation();
                setPoly(p.pts.length > 1 ? { ...p, pts: p.pts.slice(0, -1) } : null);
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [!!poly, finishPoly]); // eslint-disable-line react-hooks/exhaustive-deps
    // Job 43 — picking Object selection (first time) starts loading the model; later picks are instant (cached).
    const objectPicked = tool === 'wand' && api.wandKind === 'object';
    const prepareObject = api.prepareObject;
    useEffect(() => { if (objectPicked) prepareObject?.(); }, [objectPicked, prepareObject]);
    // Switching tools drops a half-drawn polygon.
    useEffect(() => { if (tool !== 'lasso' || api.lassoKind !== 'poly') setPoly(null); }, [tool, api.lassoKind]);

    if (!d) return null;
    const drawing = !!tool && !!apply;
    const panelMode = api.selMode ?? 'new';

    const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
        if (!drawing || e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const p = toPt(e);
        if (tool === 'wand') {
            const keys = { shiftKey: e.shiftKey, altKey: e.altKey };
            if (api.wandKind === 'object') {
                if (!api.objectSelect) return;
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                const g: Draw = { kind: 'object', start: p, cur: p, client: { x: e.clientX, y: e.clientY }, dragged: false, keys };
                drawRef.current = g; setDraw(g);
                return;
            }
            if (api.wandKind === 'quick') {
                if (!api.quickBegin) return;
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                quickLive.current = true;
                api.quickBegin(p, keys);
            } else api.wandClick?.(p, keys);
            return;
        }
        if (tool === 'lasso' && api.lassoKind === 'poly') {
            const cur = polyRef.current;
            if (!cur) { setPoly({ pts: [p], mode: selModeFor(e, panelMode), hover: p }); return; }
            if (closesPolygon(cur.pts, p, 8 * k()) || e.detail >= 2) { finishPoly(cur.pts, cur.mode); return; }
            setPoly({ ...cur, pts: [...cur.pts, p] });
            return;
        }
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        const mode = selModeFor(e, panelMode);
        // Shift with nothing selected yet = square / circle straight away (nothing to add to).
        const shiftAtStart = e.shiftKey && !!sel;
        const g: Draw = tool === 'marquee'
            ? { kind: 'marquee', start: p, cur: p, mode: sel ? mode : selModeFor({ shiftKey: false, altKey: e.altKey }, panelMode), shiftAtStart, shiftUp: false, square: false }
            : { kind: 'free', pts: [p], mode };
        drawRef.current = g; setDraw(g);
    };
    const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
        const p = toPt(e);
        if (tool === 'wand') {
            if (api.wandKind === 'quick') setHover(p);
            if (quickLive.current) api.quickMove?.(p);
            const o = drawRef.current;
            if (o?.kind === 'object') {
                const dragged = o.dragged || Math.hypot(e.clientX - o.client.x, e.clientY - o.client.y) >= OBJECT_DRAG_PX;
                const next: Draw = { ...o, cur: p, dragged };
                drawRef.current = next; setDraw(next);
            }
            return;
        }
        const cur = polyRef.current;
        if (cur) { setPoly({ ...cur, hover: p }); return; }
        const g = drawRef.current;
        if (!g) return;
        let next: Draw;
        if (g.kind === 'marquee') {
            // Shift held from the start = Add; release + press Shift again during the drag = square / circle.
            const shiftUp = g.shiftUp || !e.shiftKey;
            next = { ...g, cur: p, shiftUp, square: e.shiftKey && (!g.shiftAtStart || shiftUp) };
        } else if (g.kind === 'free') {
            const last = g.pts[g.pts.length - 1];
            if (Math.hypot(p.x - last.x, p.y - last.y) < 1.5 * k()) return;
            next = { ...g, pts: [...g.pts, p] };
        } else return;
        drawRef.current = next; setDraw(next);
    };
    const onUp = () => {
        if (quickLive.current) { quickLive.current = false; api.quickEnd?.(); return; }
        const g = drawRef.current;
        drawRef.current = null; setDraw(null);
        if (!g || !apply) return;
        if (g.kind === 'object') {
            if (!api.objectSelect) return;
            const b = marqueeBox(g.start, g.cur, false);
            if (g.dragged && b.x1 - b.x0 >= 2 && b.y1 - b.y0 >= 2) api.objectSelect({ kind: 'box', ...b }, g.keys);
            else api.objectSelect({ kind: 'click', x: g.start.x, y: g.start.y }, g.keys);
            return;
        }
        if (g.kind === 'marquee') {
            const b = marqueeBox(g.start, g.cur, g.square);
            const tiny = b.x1 - b.x0 < 1 || b.y1 - b.y0 < 1;
            if (tiny) { if (g.mode === 'new') apply(rectSel(d.width, d.height, { x0: 0, y0: 0, x1: 0, y1: 0 }), 'new', 'Deselect'); return; }
            const shape = (api.marqueeShape ?? 'rect') === 'ellipse' ? ellipseSel(d.width, d.height, b) : rectSel(d.width, d.height, b);
            apply(shape, g.mode, (api.marqueeShape ?? 'rect') === 'ellipse' ? 'Elliptical marquee' : 'Rectangular marquee');
        } else {
            if (g.pts.length < 3) { if (g.mode === 'new') apply(rectSel(d.width, d.height, { x0: 0, y0: 0, x1: 0, y1: 0 }), 'new', 'Deselect'); return; }
            apply(polygonSel(d.width, d.height, g.pts), g.mode, 'Lasso');
        }
    };

    // Live shape while drawing (doc px).
    let live: React.ReactNode = null;
    if (draw?.kind === 'marquee') {
        const b = marqueeBox(draw.start, draw.cur, draw.square);
        live = (api.marqueeShape ?? 'rect') === 'ellipse'
            ? <ellipse cx={(b.x0 + b.x1) / 2} cy={(b.y0 + b.y1) / 2} rx={(b.x1 - b.x0) / 2} ry={(b.y1 - b.y0) / 2} />
            : <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} />;
    } else if (draw?.kind === 'object') {
        if (draw.dragged) {
            const b = marqueeBox(draw.start, draw.cur, false);
            live = <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} />;
        }
    } else if (draw?.kind === 'free') {
        live = <polyline points={draw.pts.map(q => `${q.x},${q.y}`).join(' ')} />;
    } else if (poly) {
        const pts = poly.hover ? [...poly.pts, poly.hover] : poly.pts;
        live = <polyline points={pts.map(q => `${q.x},${q.y}`).join(' ')} />;
    }
    const off = api.antsOffset;
    const quickRing = drawing && tool === 'wand' && api.wandKind === 'quick';
    return (
        <svg
            ref={svgRef}
            className={`iel-sel${drawing ? ' is-drawing' : ''}${poly ? ' iel-sel-poly-live' : ''}${quickRing ? ' is-quick' : ''}${objectPicked && api.objectBusy ? ' is-busy' : ''}`}
            viewBox={`0 0 ${d.width} ${d.height}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={() => {
                drawRef.current = null; setDraw(null);
                if (quickLive.current) { quickLive.current = false; api.quickEnd?.(true); }
            }}
            onPointerLeave={() => setHover(null)}
            onContextMenu={e => {
                // The layer menu, never the browser's (same as the picture canvas underneath).
                e.preventDefault(); e.stopPropagation();
                if (api.openMenu && api.selectedId) api.openMenu(e.clientX, e.clientY, api.selectedId);
            }}
            aria-hidden
        >
            {path && (
                <g transform={off ? `translate(${off.dx} ${off.dy})` : undefined}>
                    <path className="iel-sel-ants-bg" d={path} />
                    <path className="iel-sel-ants" d={path} />
                </g>
            )}
            {live && <g className="iel-sel-live"><g className="iel-sel-ants-bg">{live}</g><g className="iel-sel-ants">{live}</g></g>}
            {quickRing && hover && <circle className="iel-sel-brush" cx={hover.x} cy={hover.y} r={(api.quickSize ?? 30) / 2} />}
        </svg>
    );
}

// ── Properties for the Marquee / Lasso tools: shape · mode · Feather px · commands (plain words + numbers) ──

interface SettingsApi extends OverlayApi {
    setSelMode?: (m: SelMode) => void;
    feather?: number;
    setFeather?: (px: number) => void;
    setMarqueeShape?: (s: MarqueeShape) => void;
    setLassoKind?: (k: LassoKind) => void;
    runSelectionKey?: (k: SelectionKey) => boolean;
    setWandKind?: (k: WandKind) => void;
    tolerance?: number; setTolerance?: (v: number) => void;
    contiguous?: boolean; setContiguous?: (on: boolean) => void;
    sampleAll?: boolean; setSampleAll?: (on: boolean) => void;
    quickHardness?: number; setQuickSize?: (v: number) => void; setQuickHardness?: (v: number) => void;
    /** Job 42 — Select → Modify → Expand / Contract; Free transform of the selected pixels (Ctrl+T). */
    growSelection?: (px: number) => void;
    startFreeTransform?: () => void;
    /** Job 43 — Object selection load state (ComposeSmartSelect.tsx). */
    objectState?: ObjectEngineState;
}

/**
 * Job 43 — the one plain line under Object selection: "Getting object selection ready… 40%" while the model loads,
 * "Reading the picture…" / "Selecting…" while it works, a LOUD error with Try again, nothing when it is simply ready.
 */
export function ObjectSelectStatus({ state, busy, retry }: { state?: ObjectEngineState; busy: boolean; retry?: () => void }) {
    const s = state ?? { phase: 'idle' as const };
    if (s.phase === 'error') {
        return (
            <div className="iel-error" role="alert">
                {s.error}{' '}
                {retry && <button className="iel-layers-word" onClick={() => retry()}>Try again</button>}
            </div>
        );
    }
    const line = s.phase === 'idle' ? readyLine(0)
        : s.phase === 'loading' ? readyLine(s.pct)
            : s.reading ? 'Reading the picture… (once per picture)'
                : busy ? 'Selecting…' : null;
    return (
        <>
            {line && <div className="iel-layers-row iel-object-status" role="status"><span>{line}</span></div>}
            {s.phase === 'ready' && s.note && <div className="iel-hint">{s.note}</div>}
            <div className="iel-hint">
                Model: SAM 2.1 by Meta (Apache-2.0), hosted by Story Town · <a href="/credits" target="_blank" rel="noreferrer">Credits</a>
            </div>
        </>
    );
}

export function ComposeSelectionSettings({ api, tool, DragNumber }: {
    api: SettingsApi; tool: SelectionToolId;
    /** The panel's plain drag-number (passed in so this file doesn't import ComposeLayers back). */
    DragNumber: React.ComponentType<{ label: string; value: number; onChange: (v: number) => void; suffix?: string; perPx?: number }>;
}) {
    const [growBy, setGrowBy] = useState(4);
    if (!api.setSelMode || !api.runSelectionKey) return null;
    const run = api.runSelectionKey;
    const mode = api.selMode ?? 'new';
    const sel = api.selection ?? null;
    const b = selBounds(sel);
    const word = (on: boolean, label: string, title: string, onClick: () => void, disabled?: string) => (
        <button
            className={`iel-layers-word${on ? ' is-on' : ''}`}
            aria-pressed={on}
            aria-disabled={disabled ? 'true' : undefined}
            title={disabled ?? title}
            onClick={() => { if (!disabled) onClick(); }}
        >{label}</button>
    );
    const dot = <span className="iel-dim"> · </span>;
    const noSel = sel ? undefined : 'Nothing selected';
    return (
        <>
            <div className="iel-layers-words">
                {tool === 'wand' ? (
                    <>
                        {word(api.wandKind === 'magic' || !api.wandKind, 'Magic wand', 'Magic wand — click to select similar colour (W · Shift+W switches)', () => api.setWandKind?.('magic'))}
                        {dot}
                        {word(api.wandKind === 'quick', 'Quick selection', 'Quick selection — paint over it, the selection grows to the edges (W · Shift+W switches)', () => api.setWandKind?.('quick'))}
                        {dot}
                        {word(api.wandKind === 'object', 'Object selection', 'Object selection — click an object (or drag a box round it) and it becomes the selection. Runs on this computer (W · Shift+W switches)', () => api.setWandKind?.('object'))}
                    </>
                ) : tool === 'marquee' ? (
                    <>
                        {word(api.marqueeShape !== 'ellipse', 'Rectangle', 'Rectangular marquee (M · Shift+M switches)', () => api.setMarqueeShape?.('rect'))}
                        {dot}
                        {word(api.marqueeShape === 'ellipse', 'Ellipse', 'Elliptical marquee (M · Shift+M switches)', () => api.setMarqueeShape?.('ellipse'))}
                    </>
                ) : (
                    <>
                        {word(api.lassoKind !== 'poly', 'Lasso', 'Lasso — drag around it (L · Shift+L switches)', () => api.setLassoKind?.('free'))}
                        {dot}
                        {word(api.lassoKind === 'poly', 'Polygonal', 'Polygonal lasso — click corners, click the first point / double-click / Enter to close (L · Shift+L switches)', () => api.setLassoKind?.('poly'))}
                    </>
                )}
            </div>
            {tool === 'wand' && (api.wandKind === 'magic' || !api.wandKind) && (
                <>
                    <DragNumber label="Tolerance" value={api.tolerance ?? 32} perPx={0.5} onChange={v => api.setTolerance?.(v)} />
                    <div className="iel-layers-row">
                        <span>Contiguous</span>
                        <span>
                            {word(api.contiguous !== false, 'On', 'Only the connected patch of that colour', () => api.setContiguous?.(true))}
                            {dot}
                            {word(api.contiguous === false, 'Off', 'That colour everywhere in the picture', () => api.setContiguous?.(false))}
                        </span>
                    </div>
                    <div className="iel-layers-row">
                        <span>Sample all layers</span>
                        <span>
                            {word(!!api.sampleAll, 'On', 'Pick colour from everything you see', () => api.setSampleAll?.(true))}
                            {dot}
                            {word(!api.sampleAll, 'Off', 'Pick colour from the active layer only', () => api.setSampleAll?.(false))}
                        </span>
                    </div>
                </>
            )}
            {tool === 'wand' && api.wandKind === 'quick' && (
                <>
                    <DragNumber label="Size" suffix=" px" value={api.quickSize ?? 30} onChange={v => api.setQuickSize?.(v)} />
                    <DragNumber label="Hardness" suffix="%" value={api.quickHardness ?? 100} onChange={v => api.setQuickHardness?.(v)} />
                </>
            )}
            {tool === 'wand' && api.wandKind === 'object' && <ObjectSelectStatus state={api.objectState} busy={!!api.objectBusy} retry={api.prepareObject} />}
            <div className="iel-layers-row">
                <span>Mode</span>
                <span>
                    {word(mode === 'new', 'New', 'A new selection replaces the old one', () => api.setSelMode!('new'))}
                    {dot}
                    {word(mode === 'add', 'Add', 'Add to the selection (or hold Shift as you start)', () => api.setSelMode!('add'))}
                    {dot}
                    {word(mode === 'subtract', 'Subtract', 'Take away from the selection (or hold Alt as you start)', () => api.setSelMode!('subtract'))}
                </span>
            </div>
            <DragNumber label="Feather" suffix=" px" value={api.feather ?? 0} perPx={0.25} onChange={v => api.setFeather?.(v)} />
            <div className="iel-layers-row"><span>Selection</span><span className="iel-dim">{b ? `${b.x1 - b.x0}×${b.y1 - b.y0}` : 'none'}</span></div>
            <div className="iel-layers-words">
                {word(false, 'All', 'Select all (Ctrl+A)', () => run('all'))}
                {dot}
                {word(false, 'Deselect', 'Deselect (Ctrl+D)', () => run('deselect'), noSel)}
                {dot}
                {word(false, 'Inverse', 'Select inverse (Ctrl+Shift+I · Shift+F7)', () => run('invert'), noSel)}
            </div>
            <div className="iel-layers-words">
                {word(false, 'Delete', 'Erase the selection on the active layer (Delete)', () => run('erase'), noSel)}
                {dot}
                {word(false, 'Layer via copy', 'Copy the selection to a new layer (Ctrl+J)', () => run('viaCopy'), noSel)}
                {dot}
                {word(false, 'Layer via cut', 'Cut the selection to a new layer (Ctrl+Shift+J)', () => run('viaCut'), noSel)}
            </div>
            {api.growSelection && (
                <>
                    <DragNumber label="Expand / Contract by" suffix=" px" value={growBy} perPx={0.25} onChange={v => setGrowBy(Math.max(1, Math.min(GROW_MAX_PX, Math.round(v))))} />
                    <div className="iel-layers-words">
                        {word(false, 'Expand', `Grow the selection by ${growBy} px all round (Select → Modify → Expand)`, () => api.growSelection!(growBy), noSel)}
                        {dot}
                        {word(false, 'Contract', `Shrink the selection by ${growBy} px all round (Select → Modify → Contract)`, () => api.growSelection!(-growBy), noSel)}
                        {api.startFreeTransform && (
                            <>
                                {dot}
                                {word(false, 'Free transform', 'Lift the selected pixels onto their own piece and scale / turn / move them (Ctrl+T) — Enter applies, Esc cancels', () => api.startFreeTransform!(), noSel)}
                            </>
                        )}
                    </div>
                </>
            )}
            <span className="iel-hint">
                {tool === 'wand' && api.wandKind === 'quick'
                    ? 'Paint over it — the selection grows to the edges and adds with each stroke. Alt = subtract. [ ] = size.'
                    : tool === 'wand' && api.wandKind === 'object'
                        ? 'Click = the whole object under the pointer. For a smaller part (a cup in a hand) drag a box round it. Shift = add · Alt = subtract. The picture stays on this computer.'
                    : tool === 'wand'
                        ? 'Click a colour. Tolerance 0–255: higher takes more. Shift = add · Alt = subtract.'
                        : 'Shift = add · Alt = subtract · Shift-drag = square / circle.'}
                {' '}Feather softens the next selection. Brushes and Move work only inside it. Expand / Contract give hard edges.
            </span>
        </>
    );
}

export { isEmptySel };
