'use client';
/**
 * ComposeLayers.tsx — the Local-tab "Layers" tool (Compose step 3).
 *
 * `useComposeLayers` owns the ComposeDoc (src/lib/compose-doc.ts), the per-layer pixel canvases
 * (picture + mask, at REAL picture pixels) and the undo/redo history (src/lib/compose-history.ts).
 * Brush maths come ONLY from src/lib/compose-brush.ts (the one brush engine, shared with Inpaint).
 * `ComposeLayersCanvas` sits on the stage; `ComposeLayersPanel` sits in the right panel.
 *
 * Durable: nothing is written while you paint. `flatten()` saves every layer picture + mask
 * through `putMediaToBin` (MediaKeys), saves the doc (`saveComposeDoc`), then flattens it at full
 * size with `flattenComposeDoc` and returns a data URL for the editor's commitLocal path.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    addLayer, clearCornerPin, createComposeDoc, docToLayerPoint, flattenComposeDoc, flipLayer, loadComposeDoc, moveLayerTo, pinAbout, quadCentre, removeLayer,
    renameLayer, rotateLayer, scaleLayer, setCornerPin, setMask, setOpacity, setVisible, startCornerPin, transformCorners,
    type ComposeDoc, type ComposeImage, type ComposeLayer, type Corners,
} from '@/lib/compose-doc';
import {
    clientToPicture, cloneOffset, presetSettings, strokeDabs, supportsCtxFilter,
    type BrushPresetId, type BrushSettings, type ComposeBrushTool,
} from '@/lib/compose-brush';
import {
    accumulateDab, applyStrokeRect, psBlurPx, psDab, psFromSettings, setPsNumber, stepBrushHardness, stepBrushSize,
    type PsBrushKey, type PsDab, type StrokeTarget,
} from '@/lib/compose-stroke';
import { layerAtPoint } from '@/lib/compose-pick';
import type { SelectionKey, SelMask } from '@/lib/compose-selection';
import { ComposeSelectionSettings, useComposeSelection, type SelectionApi } from './ComposeSelection';
import { useComposeSmartSelect, type SmartSelectApi } from './ComposeSmartSelect';
import { ComposeRemoveSettings, useComposeRemove, type RemoveApi } from './ComposeRemove';
import { ComposeDepthSettings, useComposeDepth, type DepthApi } from './ComposeDepth';
import { ComposeFreeTransformPanel, useComposeFreeTransform, type FreeTransformApi } from './ComposeFreeTransform';
import {
    dropIndex, duplicateLayerDoc, flattenPlan, layerCommandBlock, layerMenuItems, mergeDownPlan, newEmptyLayerDoc,
    reorderLayerDoc, stepLayerDoc, type LayerCommand,
} from '@/lib/compose-layer-ops';
import { createPortal } from 'react-dom';
import { pushStep, redoStep, startHistory, undoStep, type ComposeHistory, type ComposeStep } from '@/lib/compose-history';
import { loadImage } from '@/lib/image-local-ops';
import { imageUrlToDataUrl } from '@/lib/image-utils';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import { addPictureLayerAction, colorMatchAction, cutOutAction, cutOutSendSize, saveAndFlattenCompose } from '@/lib/compose-actions';
import { reopenComposeDoc } from '@/lib/compose-reopen';
import { getMedia } from '@/lib/media-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { pickedRemoveBackgroundOpts, removeBackground } from './remove-background';
import { applyCutOutMask, getCutOutEngine } from '@/lib/cut-out-free';
import { cutOutEngine } from '@/services/cut-out-free/client';
import { CutOutChoice, checkFreeMask } from './CutOutChoice';

/** The base picture's id in the Layers list (it is the doc's base, not an entry in doc.layers). */
export { BASE_LAYER_ID };

/** A version from the editor's versions strip, offered by "+ Add layer · Take". Identity = url. */
export interface ComposeTake { url: string; name: string }

/** Longest side sent to the background remover — lives in compose-actions (shared with the AD door). */
export { CUTOUT_SEND_PX } from '@/lib/compose-actions';

export const BRUSH_TOOLS: Array<{ id: ComposeBrushTool; label: string; hint: string }> = [
    { id: 'eraser', label: 'Eraser', hint: 'Paint to erase the selected layer.' },
    { id: 'restore', label: 'Restore', hint: 'Paint back what you erased.' },
    { id: 'blur', label: 'Blur', hint: 'Paint to blur part of the selected layer.' },
    { id: 'clone', label: 'Clone', hint: 'Alt+click the spot to copy from, then paint where it should go.' },
];

type Step = ComposeStep<ImageData>;
export type TransformMode = 'move' | 'perspective';

/** Doc with in-memory MediaKeys for every mask so flatten can find the canvases. */
export function pendingMaskKey(docId: string, layerId: string) { return `compose-mask:${docId}:${layerId}`; }
export function pendingPicKey(docId: string, layerId: string) { return `compose-pic:${docId}:${layerId}`; }

function makeCanvas(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
}
function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
    const x = c.getContext('2d');
    if (!x) throw new Error('Layers: could not get a 2D canvas context.');
    return x;
}
function canvasBlob(c: HTMLCanvasElement): Promise<Blob> {
    return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Layers: the browser could not save a canvas as PNG.'))), 'image/png'));
}

/** Step 6 — a saved layer piece (MediaKey) → its pixels at REAL size; null when the key is not in the store.
 *  Decodes straight from the Blob (createImageBitmap); the object-URL fallback is revoked right after decode. */
async function mediaKeyToPixels(key: string): Promise<ImageData | null> {
    const blob = await getMedia(key);
    if (!blob) return null;
    let src: ImageBitmap | HTMLImageElement;
    if (typeof createImageBitmap === 'function') {
        src = await createImageBitmap(blob);
    } else {
        const url = URL.createObjectURL(blob);
        try { src = await loadImage(url); } finally { URL.revokeObjectURL(url); }
    }
    try {
        const w = 'naturalWidth' in src ? src.naturalWidth : src.width;
        const h = 'naturalHeight' in src ? src.naturalHeight : src.height;
        const c = makeCanvas(w, h);
        const x = ctx2d(c);
        x.drawImage(src, 0, 0);
        return x.getImageData(0, 0, w, h);
    } finally {
        if ('close' in src) src.close();
    }
}

/** Job 40 — the selection pieces (ComposeSelection.tsx) ride on the layers api; optional so older test stubs type-check. */
export interface ComposeLayersApi extends Partial<SelectionApi>, Partial<SmartSelectApi>, Partial<FreeTransformApi>, Partial<RemoveApi>, Partial<DepthApi> {
    ready: boolean;
    doc: ComposeDoc | null;
    selectedId: string;
    setSelectedId: (id: string) => void;
    tool: ComposeBrushTool | null;
    setTool: (t: ComposeBrushTool | null) => void;
    brush: BrushSettings;
    pickPreset: (id: BrushPresetId) => void;
    /** Job 38 — one of the four Photoshop numbers (Size px, Hardness %, Opacity %, Flow %). Same on every brush. */
    setBrushNumber: (k: PsBrushKey, v: number) => void;
    /** Job 38 — `[` `]` (size) and Shift+`[` `]` (hardness), Photoshop steps. */
    stepBrush?: (k: 'size' | 'hardness', dir: 1 | -1) => void;
    /** Job 38 — Move tool option "Auto-select layer": a click on the picture picks the layer under it. */
    autoSelect?: boolean;
    setAutoSelect?: (on: boolean) => void;
    pickAt?: (e: React.PointerEvent<HTMLCanvasElement>) => void;
    canUndo: boolean;
    canRedo: boolean;
    undo: () => void;
    redo: () => void;
    toggleVisible: (id: string) => void;
    rename: (id: string, name: string) => void;
    remove: (id: string) => void;
    addFromPicture: () => void;
    /** Step 5 — ONE way in for every new picture layer: real pixels, full mask, centred + fit, ONE undo step. */
    addLayerFromImage: (src: string, name: string) => Promise<string | null>;
    /** "+ Add layer · Bin" — the REAL Bin drawer's pick mode. */
    addFromBin: () => Promise<void>;
    /** "+ Add layer · Computer" — a file from the hidden file input. */
    addFromFile: (file: File) => Promise<void>;
    /** "+ Add layer · Take" — the editor's versions strip. While `takePick` is on, a click on a version adds it. */
    takes: ComposeTake[];
    takePick: boolean;
    setTakePick: (on: boolean) => void;
    pickTake: (url: string) => void;
    /** Busy word shown in the panel ("Adding…" / "Cutting out…"), null when idle. */
    busy: string | null;
    /** Cut out the SELECTED layer → a new layer above (full res), the source hidden. Refuses the base. */
    cutOut: () => Promise<void>;
    flatten: () => Promise<{ url: string; docKey: string; width: number; height: number; layers: number }>;
    /** Step 6 — the saved doc key of THIS version while "Saved layers: Open · Start fresh" is on offer, else null. */
    savedOffer: string | null;
    /** "Open": the saved doc + every layer picture / mask by MediaKey → ONE starting undo step. Loud on anything missing. */
    openSaved: () => Promise<void>;
    /** "Start fresh": keep today's fresh doc, hide the offer. */
    startFresh: () => void;
    previewRef: React.RefObject<HTMLCanvasElement | null>;
    /** Step 4 — Move / Scale / Rotate / Flip / exact corner pin. */
    viewDoc: ComposeDoc | null;
    transformMode: TransformMode;
    setTransformMode: (m: TransformMode) => void;
    /** Live preview of a transform op (no undo step yet). Bad shapes keep the last good preview + set `pinWarning`. */
    previewOp: (op: (d: ComposeDoc) => ComposeDoc) => void;
    /** Commits the live preview (or `op`, if given) as ONE undo step. */
    commitOp: (label: string, op?: (d: ComposeDoc) => ComposeDoc) => void;
    pinWarning: string | null;
    layerSize: (id: string) => { w: number; h: number };
    /** Job 24 — a layer's picture + mask canvases (real pixels) for the Layers list thumbnail. Optional (test stubs). */
    layerCanvases?: (id: string) => { pic?: HTMLCanvasElement; mask?: HTMLCanvasElement } | undefined;
    /** Job 13 — Clone: the Alt+click source point (layer px) on `layerId`, or null until one is set. */
    cloneSource: { layerId: string; x: number; y: number } | null;
    /** Job 13 — "Match colour to the picture" on the selected layer: live preview while dragging, ONE undo step on commit. */
    previewColorMatch: (strength: number) => void;
    commitColorMatch: (strength: number) => void;
    onPointerDown: (e: React.PointerEvent<HTMLCanvasElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLCanvasElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLCanvasElement>) => void;
    // ── Job 39 — layers work as layers (optional so older test stubs still type-check) ──
    /** Runs one Photoshop layer command on `id` (default: the active layer) = ONE undo step. Blocked → a notice. */
    runLayerCommand?: (cmd: LayerCommand, id?: string) => void;
    /** Drag to reorder: `id` lands where the row `targetId` is (the base row = the bottom). */
    reorderTo?: (id: string, targetId: string) => void;
    /** Layer opacity % in Properties: live while dragging, ONE undo step on release. */
    previewLayerOpacity?: (pct: number) => void;
    commitLayerOpacity?: (pct: number) => void;
    /** Which row is being renamed (double-click, or Rename in the right-click menu). */
    renamingId?: string | null;
    setRenamingId?: (id: string | null) => void;
    /** The right-click menu (layer row AND picture) — screen point + the layer it acts on. */
    menu?: { x: number; y: number; layerId: string } | null;
    openMenu?: (x: number, y: number, layerId: string) => void;
    closeMenu?: () => void;
    /** Move + Auto-select: the layer under a screen point (for the picture's right-click). */
    layerIdAt?: (clientX: number, clientY: number, rect: DOMRect) => string;
}

export function useComposeLayers({ pictureUrl, active, reportError, notify, takes = [], cutOutImage, savedDocKey = null }: {
    pictureUrl: string | null;
    active: boolean;
    reportError: (err: unknown, fallback: string) => void;
    notify: (msg: string) => void;
    /** The editor's versions strip (url + "Take C" name). Identity by url, never position. */
    takes?: ComposeTake[];
    /** Background remover: picture data URL → cut-out url. Default = THE Remove BG call with the picked engine. */
    cutOutImage?: (imageDataUrl: string) => Promise<string>;
    /** Step 6 — the current version's recipe `options.composeDocKey` (a Compose flatten), else null. */
    savedDocKey?: string | null;
}): ComposeLayersApi {
    /** The saved doc key the person already answered (Open or Start fresh) — the offer hides for it. */
    const [savedAnswered, setSavedAnswered] = useState<string | null>(null);
    const [takePick, setTakePick] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const takesRef = useRef(takes);
    takesRef.current = takes;
    const [history, setHistory] = useState<ComposeHistory<ImageData> | null>(null);
    const [selectedId, setSelectedId] = useState(BASE_LAYER_ID);
    const [tool, setTool] = useState<ComposeBrushTool | null>(null);
    const [brush, setBrush] = useState<BrushSettings>(() => presetSettings('soft', 60));
    const srcRef = useRef<HTMLImageElement | null>(null);
    const pics = useRef(new Map<string, HTMLCanvasElement>());
    const masks = useRef(new Map<string, HTMLCanvasElement>());
    const previewRef = useRef<HTMLCanvasElement | null>(null);
    /** Job 38 — one stroke (compose-stroke): pixels at stroke start, the coverage buffer, the live result. */
    const stroke = useRef<{
        layerId: string; tool: ComposeBrushTool; last: { x: number; y: number }; carry: number; d: PsDab;
        ctx: CanvasRenderingContext2D; w: number; h: number;
        start: ImageData; out: ImageData; cov: Float32Array; target: StrokeTarget;
    } | null>(null);
    const [autoSelect, setAutoSelect] = useState(true);
    const [cloneSource, setCloneSource] = useState<{ layerId: string; x: number; y: number } | null>(null);
    /** Clone is ALIGNED: the first stroke after an Alt+click fixes the offset; later strokes keep it. */
    const cloneOff = useRef<{ dx: number; dy: number } | null>(null);
    const openedFor = useRef<string | null>(null);
    const renderQueued = useRef(false);
    const historyRef = useRef(history);
    historyRef.current = history;
    const draftRef = useRef<ComposeDoc | null>(null);
    const [draft, setDraft] = useState<ComposeDoc | null>(null);
    const [transformMode, setTransformMode] = useState<TransformMode>('move');
    const [pinWarning, setPinWarning] = useState<string | null>(null);

    const doc = history?.present.doc ?? null;

    /** Puts every canvas back to what `step` says (undo/redo/open). */
    const syncPixels = useCallback((step: Step) => {
        const src = srcRef.current;
        if (!src) return;
        const w = step.doc.width, h = step.doc.height;
        for (const id of [BASE_LAYER_ID, ...step.doc.layers.map(l => l.id)]) {
            // A layer added from a Bin picture / take / file has its OWN real size (its pixels say so);
            // a layer copied from the picture is the picture's size.
            const pd = step.pix[id];
            const pw = pd?.width ?? w, ph = pd?.height ?? h;
            let pcv = pics.current.get(id);
            if (!pcv || pcv.width !== pw || pcv.height !== ph) { pcv = makeCanvas(pw, ph); pics.current.set(id, pcv); }
            const pc = ctx2d(pcv);
            pc.clearRect(0, 0, pw, ph);
            if (pd) pc.putImageData(pd, 0, 0); else pc.drawImage(src, 0, 0, w, h);
            if (id === BASE_LAYER_ID) continue;
            let mcv = masks.current.get(id);
            if (!mcv || mcv.width !== pw || mcv.height !== ph) { mcv = makeCanvas(pw, ph); masks.current.set(id, mcv); }
            const mc = ctx2d(mcv);
            mc.clearRect(0, 0, pw, ph);
            const md = step.masks[id];
            if (md) mc.putImageData(md, 0, 0); else { mc.fillStyle = '#fff'; mc.fillRect(0, 0, pw, ph); }
        }
    }, []);

    /** Doc + key→canvas map the step-2 flatten can draw from. */
    const flattenable = useCallback((d: ComposeDoc) => {
        const byKey = new Map<string, ComposeImage>();
        byKey.set(d.baseMediaKey, pics.current.get(BASE_LAYER_ID)!);
        let out = d;
        for (const l of d.layers) {
            byKey.set(l.mediaKey, pics.current.get(l.id)!);
            const mk = l.maskMediaKey ?? pendingMaskKey(d.id, l.id);
            byKey.set(mk, masks.current.get(l.id)!);
            if (!l.maskMediaKey) out = setMask(out, l.id, mk);
        }
        const load = async (key: string) => {
            const c = byKey.get(key);
            if (!c) throw new Error(`Layers: no pixels in memory for "${key}".`);
            return c;
        };
        return { doc: out, load };
    }, []);

    const render = useCallback(() => {
        if (renderQueued.current) return;
        renderQueued.current = true;
        requestAnimationFrame(() => {
            renderQueued.current = false;
            const d = draftRef.current ?? historyRef.current?.present.doc;
            const view = previewRef.current;
            if (!d || !view) return;
            const { doc: fd, load } = flattenable(d);
            flattenComposeDoc(fd, load, (w, h) => makeCanvas(w, h)).then(out => {
                if (view.width !== d.width) view.width = d.width;
                if (view.height !== d.height) view.height = d.height;
                const v = ctx2d(view);
                v.clearRect(0, 0, d.width, d.height);
                v.drawImage(out as HTMLCanvasElement, 0, 0);
            }).catch(err => reportError(err, 'Layers preview failed'));
        });
    }, [flattenable, reportError]);

    // Open: one ComposeDoc per picture, base = the picture at its real pixel size.
    useEffect(() => {
        if (!active || !pictureUrl || openedFor.current === pictureUrl) return;
        openedFor.current = pictureUrl;
        let cancelled = false;
        loadImage(pictureUrl).then(img => {
            if (cancelled) return;
            srcRef.current = img;
            pics.current.clear(); masks.current.clear();
            const docId = `cdoc-${Date.now().toString(36)}`;
            const d = createComposeDoc(pendingPicKey(docId, BASE_LAYER_ID), img.naturalWidth, img.naturalHeight, docId);
            const step: Step = { doc: d, masks: {}, pix: {}, label: 'Open' };
            syncPixels(step);
            setHistory(startHistory(step));
            setSelectedId(BASE_LAYER_ID);
            setSavedAnswered(null); // a fresh open of a Compose version offers its saved layers again
        }).catch(err => { openedFor.current = null; reportError(err, 'Could not open the picture as layers'); });
        return () => { cancelled = true; };
    }, [active, pictureUrl, syncPixels, reportError]);

    useEffect(() => { if (active && history) render(); }, [active, history, render]);

    const commit = useCallback((next: Step) => {
        setHistory(h => (h ? pushStep(h, next) : h));
    }, []);

    const docOp = useCallback((label: string, op: (d: ComposeDoc) => ComposeDoc, px?: { pix?: Record<string, ImageData>; masks?: Record<string, ImageData>; selection?: SelMask | null }): boolean => {
        const h = historyRef.current;
        if (!h) return false;
        try {
            const nextDoc = op(h.present.doc);
            const step: Step = {
                ...h.present, doc: nextDoc, label,
                ...(px?.pix ? { pix: { ...h.present.pix, ...px.pix } } : {}),
                ...(px?.masks ? { masks: { ...h.present.masks, ...px.masks } } : {}),
                ...(px && 'selection' in px ? { selection: px.selection ?? null } : {}),
            };
            syncPixels(step);
            commit(step);
            return true;
        } catch (err) { reportError(err, `${label} failed`); return false; }
    }, [commit, syncPixels, reportError]);

    const nameOf = (d: ComposeDoc, id: string) => (id === BASE_LAYER_ID ? 'Picture' : d.layers.find(l => l.id === id)?.name ?? id);

    // ── Job 40 — THE selection (one mask per doc, in the history steps) ──
    const sel = useComposeSelection({
        historyRef, commit, docOp, syncPixels, render, pics, masks, selectedId, setSelectedId, notify, reportError,
        strokeBusy: () => !!stroke.current, picKey: pendingPicKey,
    });

    // ── Transform (step 4): live preview while dragging, ONE undo step on release ──
    const previewOp = useCallback((op: (d: ComposeDoc) => ComposeDoc) => {
        const h = historyRef.current;
        if (!h) return;
        try {
            const d = op(h.present.doc);
            draftRef.current = d;
            setDraft(d);
            setPinWarning(null);
            render();
        } catch (err) {
            // Mid-drag a crossed/flat corner shape is normal — keep the last good preview, say why in the panel.
            setPinWarning(err instanceof Error ? err.message : String(err));
        }
    }, [render]);
    const commitOp = useCallback((label: string, op?: (d: ComposeDoc) => ComposeDoc) => {
        if (op) {
            const h = historyRef.current;
            if (!h) return;
            try { draftRef.current = op(h.present.doc); } catch (err) { draftRef.current = null; setDraft(null); reportError(err, `${label} failed`); return; }
        }
        const d = draftRef.current;
        draftRef.current = null;
        setDraft(null);
        setPinWarning(null);
        if (d) docOp(label, () => d);
    }, [docOp, reportError]);
    const layerSize = useCallback((id: string) => {
        const c = pics.current.get(id);
        const d = historyRef.current?.present.doc;
        return { w: c?.width ?? d?.width ?? 1, h: c?.height ?? d?.height ?? 1 };
    }, []);

    // ── Job 42 — Free transform (Ctrl+T): draft while live, Enter = ONE undo step, Esc = nothing changed ──
    const setDraftDoc = useCallback((d: ComposeDoc | null) => {
        draftRef.current = d;
        setDraft(d);
        render();
    }, [render]);
    const free = useComposeFreeTransform({
        historyRef, history, syncPixels, render, setDraftDoc, commit, selectedId, setSelectedId, layerSize,
        floatSelectionStep: sel.floatSelectionStep, notify, reportError,
    });

    const toggleVisible = useCallback((id: string) => docOp('Show / hide', d => setVisible(d, id, !d.layers.find(l => l.id === id)?.visible)), [docOp]);
    // Job 13 — THE colour match (compose-actions colorMatchAction, same as the AD's colorMatch step).
    const previewColorMatch = useCallback((strength: number) => previewOp(d => colorMatchAction(d, selectedId, strength)), [previewOp, selectedId]);
    const commitColorMatch = useCallback((strength: number) => {
        commitOp(strength > 0 ? `Match colour ${Math.round(strength)}` : 'Colour match off', d => colorMatchAction(d, selectedId, strength));
    }, [commitOp, selectedId]);
    const rename = useCallback((id: string, name: string) => {
        const n = name.trim();
        if (!n) { reportError(new Error('A layer needs a name.'), 'Rename failed'); return; }
        docOp(`Rename to ${n}`, d => renameLayer(d, id, n));
    }, [docOp, reportError]);
    const remove = useCallback((id: string) => {
        if (id === BASE_LAYER_ID) { reportError(new Error('The picture itself can’t be deleted — it is the base.'), 'Delete failed'); return; }
        docOp('Delete layer', d => removeLayer(d, id));
        setSelectedId(s => (s === id ? BASE_LAYER_ID : s));
    }, [docOp, reportError]);
    const addFromPicture = useCallback(() => {
        const h = historyRef.current;
        if (!h) return;
        const id = `layer-${Date.now().toString(36)}`;
        docOp('New layer', d => addLayer(d, { id, mediaKey: pendingPicKey(d.id, id), name: `Layer ${d.layers.length + 1}` }));
        setSelectedId(id);
    }, [docOp]);

    // ── Job 39 — layers work as layers: each command = ONE undo step, by layer id ──
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [menu, setMenu] = useState<{ x: number; y: number; layerId: string } | null>(null);
    const newLayerId = () => `layer-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const fullMask = (w: number, h: number) => new ImageData(new Uint8ClampedArray(w * h * 4).fill(255), w, h);
    const canvasPixels = (c: HTMLCanvasElement) => ctx2d(c).getImageData(0, 0, c.width, c.height);

    /** New layer: empty + see-through, full picture size, straight above `aboveId`. */
    const newEmptyLayer = useCallback((aboveId: string) => {
        const h = historyRef.current;
        if (!h) return;
        const { width: w, height: hh } = h.present.doc;
        const id = newLayerId();
        const ok = docOp('New layer', d => newEmptyLayerDoc(d, { id, mediaKey: pendingPicKey(d.id, id), aboveId }),
            { pix: { [id]: new ImageData(w, hh) }, masks: { [id]: fullMask(w, hh) } });
        if (ok) setSelectedId(id);
    }, [docOp]);

    /** Duplicate layer (Ctrl+J): a copy of its CURRENT pixels + mask + settings, straight above. */
    const duplicate = useCallback((srcId: string) => {
        const h = historyRef.current;
        if (!h) return;
        const d = h.present.doc;
        try {
            const pc = pics.current.get(srcId);
            if (!pc) throw new Error(`Layers: no pixels in memory for “${nameOf(d, srcId)}”.`);
            const mc = srcId === BASE_LAYER_ID ? null : masks.current.get(srcId);
            if (srcId !== BASE_LAYER_ID && !mc) throw new Error(`Layers: no mask in memory for “${nameOf(d, srcId)}”.`);
            const pix = canvasPixels(pc);
            const mask = mc ? canvasPixels(mc) : fullMask(pc.width, pc.height);
            const id = newLayerId();
            const ok = docOp(`Duplicate ${nameOf(d, srcId)}`, dd => duplicateLayerDoc(dd, srcId, { id, mediaKey: pendingPicKey(dd.id, id) }),
                { pix: { [id]: pix }, masks: { [id]: mask } });
            if (ok) setSelectedId(id);
        } catch (err) { reportError(err, 'Duplicate layer failed'); }
    }, [docOp, reportError]);

    /** Draws `raster` (compose-layer-ops plan) at full picture size; `transparentKey` = a see-through base. */
    const rasterize = useCallback(async (raster: ComposeDoc, transparentKey?: string): Promise<ImageData> => {
        const { doc: fd, load } = flattenable(raster);
        const blank = transparentKey ? makeCanvas(raster.width, raster.height) : null;
        const out = await flattenComposeDoc(fd, async k => (blank && k === transparentKey ? blank : load(k)),
            (w, hh) => makeCanvas(w, hh), { matchTo: pics.current.get(BASE_LAYER_ID) });
        return ctx2d(out as HTMLCanvasElement).getImageData(0, 0, raster.width, raster.height);
    }, [flattenable]);

    // ── Job 41 — Magic wand + Quick selection (sample → doc-px mask → Job 40's applySelectionShape) ──
    const smart = useComposeSmartSelect({
        historyRef, selectedId, selMode: sel.selMode, applySelectionShape: sel.applySelectionShape, rasterize, notify, reportError,
    });

    // ── Job 44 — Remove (J): paint over a thing / the selection → LaMa fill on a NEW top layer, ONE step ──
    const rem = useComposeRemove({
        historyRef, docOp, rasterize, setSelectedId, newLayerId, picKey: pendingPicKey, notify, reportError,
    });

    // ── Job 46 — Depth: depth map of THE picture (in the browser, saved in the vault) → Depth blur layer / selection ──
    const basePixels = useCallback(() => {
        const c = pics.current.get(BASE_LAYER_ID);
        return c ? canvasPixels(c) : null;
    }, []);
    const dep = useComposeDepth({
        historyRef, docOp, rasterize, basePixels, pictureUrl, setSelectedId, newLayerId, picKey: pendingPicKey,
        selMode: sel.selMode, applySelectionShape: sel.applySelectionShape, notify, reportError,
    });

    /** Merge down (Ctrl+E): this layer drawn into the one below (or into the picture). The lower keeps its id + name. */
    const mergeDown = useCallback(async (id: string) => {
        const h = historyRef.current;
        if (!h) return;
        const d = h.present.doc;
        try {
            const transparentKey = `compose-pic:${d.id}:see-through`;
            const plan = mergeDownPlan(d, id, transparentKey);
            const merged = await rasterize(plan.raster, plan.into === BASE_LAYER_ID ? undefined : transparentKey);
            if (historyRef.current !== h) throw new Error('The layers changed while merging — try Merge down again.');
            const label = `Merge ${nameOf(d, id)} down`;
            const ok = plan.into === BASE_LAYER_ID
                ? docOp(label, () => plan.next(''), { pix: { [BASE_LAYER_ID]: merged } })
                : docOp(label, () => plan.next(pendingPicKey(d.id, plan.into)), { pix: { [plan.into]: merged }, masks: { [plan.into]: fullMask(d.width, d.height) } });
            if (ok) setSelectedId(plan.into);
        } catch (err) { reportError(err, 'Merge down failed'); }
    }, [docOp, rasterize, reportError]);

    /** Flatten image: every shown layer drawn onto the picture; hidden layers are discarded (Ctrl+Z brings them back). */
    const flattenImage = useCallback(async () => {
        const h = historyRef.current;
        if (!h) return;
        try {
            const plan = flattenPlan(h.present.doc);
            const flat = await rasterize(plan.raster);
            if (historyRef.current !== h) throw new Error('The layers changed while flattening — try Flatten again.');
            if (docOp('Flatten image', () => plan.next, { pix: { [BASE_LAYER_ID]: flat } })) {
                setSelectedId(BASE_LAYER_ID);
                if (plan.dropped) notify(`Flattened — ${plan.dropped} hidden layer${plan.dropped === 1 ? '' : 's'} discarded (Ctrl+Z to undo)`);
            }
        } catch (err) { reportError(err, 'Flatten failed'); }
    }, [docOp, rasterize, notify, reportError]);

    const reorderTo = useCallback((id: string, targetId: string) => {
        const d = historyRef.current?.present.doc;
        if (!d || id === BASE_LAYER_ID || id === targetId) return;
        try {
            const next = reorderLayerDoc(d, id, dropIndex(d, targetId));
            if (next !== d) docOp(`Move ${nameOf(d, id)}`, () => next);
        } catch (err) { reportError(err, 'Move layer failed'); }
    }, [docOp, reportError]);

    const runLayerCommand = useCallback((cmd: LayerCommand, id: string = selectedId) => {
        setMenu(null);
        const d = historyRef.current?.present.doc;
        if (!d) return;
        if (stroke.current) { notify('Finish the brush stroke first'); return; }
        const why = layerCommandBlock(d, id, cmd);
        if (why) { notify(why); return; }
        switch (cmd) {
            case 'new': newEmptyLayer(id); return;
            case 'duplicate': duplicate(id); return;
            case 'delete': remove(id); return;
            case 'toggle': toggleVisible(id); return;
            case 'rename': setSelectedId(id); setRenamingId(id); return;
            case 'forward': case 'backward': docOp(cmd === 'forward' ? `Bring ${nameOf(d, id)} forward` : `Send ${nameOf(d, id)} backward`, dd => stepLayerDoc(dd, id, cmd)); return;
            case 'mergeDown': void mergeDown(id); return;
            case 'flatten': void flattenImage(); return;
        }
    }, [selectedId, notify, newEmptyLayer, duplicate, remove, toggleVisible, docOp, mergeDown, flattenImage]);

    /** Step 5 — THE one way a picture becomes a new layer (Bin / Take / Computer all land here).
     *  Real pixel size (no downscale), full mask, centred + fit inside the base, ONE undo step, selected. */
    const addLayerFromImage = useCallback(async (src: string, name: string): Promise<string | null> => {
        if (!historyRef.current) { reportError(new Error('Layers are still opening — try again in a moment.'), 'Add layer failed'); return null; }
        let img: HTMLImageElement;
        try {
            img = await loadImage(src);
        } catch (err) {
            reportError(new Error(`Couldn’t read “${name}” as a picture (${err instanceof Error ? err.message : String(err)}).`), 'Add layer failed');
            return null;
        }
        try {
            const w = img.naturalWidth, h = img.naturalHeight;
            if (!(w > 0 && h > 0)) throw new Error(`“${name}” has no pixels (${w}×${h}).`);
            const pc = makeCanvas(w, h);
            const ctx = ctx2d(pc);
            ctx.drawImage(img, 0, 0, w, h);
            const pix = ctx.getImageData(0, 0, w, h);
            const mask = new ImageData(new Uint8ClampedArray(w * h * 4).fill(255), w, h);
            const id = `layer-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
            const ok = docOp(`Add ${name}`, d => addPictureLayerAction(d, { id, name, mediaKey: pendingPicKey(d.id, id), width: w, height: h }), { pix: { [id]: pix }, masks: { [id]: mask } });
            if (!ok) return null;
            setSelectedId(id);
            notify(`Added “${name}” — ${w}×${h}`);
            return id;
        } catch (err) {
            reportError(err, 'Add layer failed');
            return null;
        }
    }, [docOp, notify, reportError]);

    const addFromBin = useCallback(async () => {
        setTakePick(false);
        let picked: Array<{ mediaKey: string; url: string; label?: string }>;
        try {
            picked = await usePipelineUIStore.getState().requestBinPick({ role: 'image' });
        } catch (err) { reportError(err, 'Bin pick failed'); return; }
        const item = picked[0];
        if (!item) return; // closed the Bin without picking — not an error
        if (!item.url) { reportError(new Error(`The Bin picture “${item.label ?? item.mediaKey}” has no picture to read.`), 'Add layer failed'); return; }
        setBusy('Adding…');
        try { await addLayerFromImage(item.url, item.label?.trim() || 'Bin picture'); } finally { setBusy(null); }
    }, [addLayerFromImage, reportError]);

    const addFromFile = useCallback(async (file: File) => {
        setTakePick(false);
        if (!file.type.startsWith('image/')) {
            reportError(new Error(`“${file.name}” is not a picture (${file.type || 'unknown type'}).`), 'Add layer failed');
            return;
        }
        // The object URL only lives while the file loads — revoked right after, never kept.
        const url = URL.createObjectURL(file);
        setBusy('Adding…');
        try { await addLayerFromImage(url, file.name.replace(/\.[^.]+$/, '') || file.name); } finally { URL.revokeObjectURL(url); setBusy(null); }
    }, [addLayerFromImage, reportError]);

    const pickTake = useCallback((url: string) => {
        setTakePick(false);
        const t = takesRef.current.find(x => x.url === url); // by url, never position
        if (!t) { reportError(new Error('That version is not in the versions strip any more.'), 'Add layer failed'); return; }
        setBusy('Adding…');
        void addLayerFromImage(t.url, t.name).finally(() => setBusy(null));
    }, [addLayerFromImage, reportError]);

    /** Cut out: the remover's ALPHA (its picture may be smaller) scaled up to the layer's REAL size becomes
     *  the new layer's mask over the ORIGINAL full-res pixels. New layer above, source hidden, ONE undo step. */
    const cutOut = useCallback(async () => {
        const h = historyRef.current;
        if (!h) return;
        const sourceId = selectedId;
        try {
            if (sourceId === BASE_LAYER_ID) {
                throw new Error('The picture itself can’t be cut out — it is the base. Add it as a layer first (“+ New layer from picture”), then Cut out that layer.');
            }
            const layer = h.present.doc.layers.find(l => l.id === sourceId);
            if (!layer) throw new Error('Pick a layer to cut out first.');
            const pc = pics.current.get(sourceId);
            const mc = masks.current.get(sourceId);
            if (!pc || !mc) throw new Error(`Layers: no pixels in memory for “${layer.name}”.`);
            const W = pc.width, H = pc.height;
            setBusy('Cutting out…');
            if (!cutOutImage && getCutOutEngine() === 'free') {
                // Job 45 FREE: BiRefNet lite on this computer, the layer's FULL-res pixels in, the mask at W×H out.
                const keepFree = ctx2d(mc).getImageData(0, 0, W, H).data; // earlier erasing survives
                const pixData = ctx2d(pc).getImageData(0, 0, W, H);
                const { mask } = await cutOutEngine().cut(pixData);
                checkFreeMask(mask);
                const newId = `layer-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
                const cut = cutOutAction(h.present.doc, sourceId, newId, pendingPicKey(h.present.doc.id, newId),
                    { data: applyCutOutMask(pixData.data, mask), width: W, height: H }, { W, H, keep: keepFree });
                const maskData = new ImageData(cut.mask, W, H);
                const ok = docOp(`Cut out ${layer.name}`, () => cut.doc, { pix: { [newId]: pixData }, masks: { [newId]: maskData } });
                if (!ok) return;
                setSelectedId(newId);
                notify(`Cut out (free) — “${layer.name} cut out” added, “${layer.name}” hidden`);
                return;
            }
            // Paid engine: send a ≤2048 px copy (same cap as the AI tab's Rem BG); the answer is only used for its alpha.
            const sz = cutOutSendSize(W, H);
            const send = makeCanvas(sz.w, sz.h);
            ctx2d(send).drawImage(pc, 0, 0, send.width, send.height);
            const remover = cutOutImage ?? (async (dataUrl: string) => (await removeBackground(dataUrl, pickedRemoveBackgroundOpts())).url);
            const outUrl = await remover(send.toDataURL('image/png'));
            const out = await loadImage(await imageUrlToDataUrl(outUrl));
            const sw = out.naturalWidth, sh = out.naturalHeight;
            if (!(sw > 0 && sh > 0)) throw new Error('The background remover sent back an empty picture.');
            const small = makeCanvas(sw, sh);
            const sctx = ctx2d(small);
            sctx.drawImage(out, 0, 0);
            const keep = ctx2d(mc).getImageData(0, 0, W, H).data; // earlier erasing survives
            const pixData = ctx2d(pc).getImageData(0, 0, W, H); // the ORIGINAL full-res pixels
            const newId = `layer-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
            // THE Cut out (compose-actions — the AD's composeShotPicture calls the same one).
            const cut = cutOutAction(h.present.doc, sourceId, newId, pendingPicKey(h.present.doc.id, newId), sctx.getImageData(0, 0, sw, sh), { W, H, keep });
            const maskData = new ImageData(cut.mask, W, H);
            const ok = docOp(`Cut out ${layer.name}`, () => cut.doc, { pix: { [newId]: pixData }, masks: { [newId]: maskData } });
            if (!ok) return;
            setSelectedId(newId);
            notify(`Cut out — “${layer.name} cut out” added, “${layer.name}” hidden`);
        } catch (err) {
            reportError(err, 'Cut out failed');
        } finally {
            setBusy(null);
        }
    }, [selectedId, cutOutImage, docOp, notify, reportError]);

    const undo = useCallback(() => {
        const h = historyRef.current;
        if (!h || h.past.length === 0) { notify('Nothing to undo'); return; }
        const n = undoStep(h);
        syncPixels(n.present);
        setHistory(n);
        notify(`Undo — ${h.present.label}`);
    }, [syncPixels, notify]);
    const redo = useCallback(() => {
        const h = historyRef.current;
        if (!h || h.future.length === 0) { notify('Nothing to redo'); return; }
        const n = redoStep(h);
        syncPixels(n.present);
        setHistory(n);
        notify(`Redo — ${n.present.label}`);
    }, [syncPixels, notify]);

    const pickPreset = useCallback((id: BrushPresetId) => setBrush(b => presetSettings(id, b.size)), []);

    // ── Step 6: reopen the saved layers of a Compose version ──
    const savedOffer = savedDocKey && savedAnswered !== savedDocKey ? savedDocKey : null;
    const startFresh = useCallback(() => { if (savedDocKey) setSavedAnswered(savedDocKey); }, [savedDocKey]);
    const openSaved = useCallback(async () => {
        const key = savedDocKey;
        if (!key || !historyRef.current) return;
        setBusy('Opening saved layers…');
        try {
            const saved = await loadComposeDoc(key); // missing / bad JSON / bad shape → throws
            const h = await reopenComposeDoc(saved, mediaKeyToPixels); // every piece or nothing
            stroke.current = null;
            draftRef.current = null; setDraft(null); setPinWarning(null);
            pics.current.clear(); masks.current.clear();
            syncPixels(h.present);
            setHistory(h);
            setSelectedId(BASE_LAYER_ID);
            notify(`Opened saved layers — ${h.present.doc.layers.length} layer${h.present.doc.layers.length === 1 ? '' : 's'} · ${h.present.doc.width}×${h.present.doc.height}`);
        } catch (err) {
            // Loud, and stay on Start fresh — never a half-loaded doc (nothing above touched the history).
            reportError(err, 'Could not open the saved layers');
        } finally {
            setSavedAnswered(key);
            setBusy(null);
        }
    }, [savedDocKey, syncPixels, notify, reportError]);
    const setBrushNumber = useCallback((k: PsBrushKey, v: number) => {
        if (!Number.isFinite(v)) { reportError(new Error(`Brush ${k} must be a number.`), 'Brush setting'); return; }
        setBrush(b => setPsNumber(b, k, v));
    }, [reportError]);
    const stepBrush = useCallback((k: 'size' | 'hardness', dir: 1 | -1) => {
        setBrush(b => {
            const ps = psFromSettings(b);
            return k === 'size' ? setPsNumber(b, 'size', stepBrushSize(ps.size, dir)) : setPsNumber(b, 'hardness', stepBrushHardness(ps.hardness, dir));
        });
    }, []);

    /** One dab (compose-stroke): coverage builds by Flow, the layer moves toward the tool's target by Opacity × coverage. */
    const dab = (pt: { x: number; y: number }) => {
        const s = stroke.current!;
        const r = accumulateDab(s.cov, s.w, s.h, pt.x, pt.y, s.d);
        if (!r) return;
        applyStrokeRect(s.tool, r, s.w, s.h, s.cov, s.d.opacity, s.start.data, s.out.data, s.target);
        s.ctx.putImageData(s.out, 0, 0, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    };

    const toPic = (e: React.PointerEvent<HTMLCanvasElement>, layerId: string) => {
        const d = historyRef.current!.present.doc;
        const r = e.currentTarget.getBoundingClientRect();
        const p = clientToPicture(e.clientX, e.clientY, r, d.width, d.height);
        const layer = d.layers.find(l => l.id === layerId);
        if (!layer) return p;
        const { w, h } = layerSize(layerId);
        return docToLayerPoint(layer.transform, w, h, d.width, d.height, p);
    };

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const h = historyRef.current;
        if (!h || !tool || e.button !== 0) return;
        const d = h.present.doc;
        try {
            const mask = tool === 'eraser' || tool === 'restore';
            if (mask && selectedId === BASE_LAYER_ID) {
                throw new Error('The picture itself can’t be erased — add a layer (“New layer from picture”) and erase that.');
            }
            const layer = d.layers.find(l => l.id === selectedId);
            if (selectedId !== BASE_LAYER_ID && !layer) throw new Error('Pick a layer first.');
            if (layer && !layer.visible) throw new Error(`“${layer.name}” is hidden — show it before painting on it.`);
            const pt = toPic(e, selectedId);
            if (tool === 'clone' && e.altKey) {
                // Alt+click = where to copy FROM (this layer's own pixels). The next stroke fixes the offset.
                setCloneSource({ layerId: selectedId, x: pt.x, y: pt.y });
                cloneOff.current = null;
                notify(`Clone source set on ${nameOf(d, selectedId)} — now paint where it should go`);
                return;
            }
            const dp = psDab(brush);
            // Eraser / Restore paint the layer's MASK; Blur / Clone its PICTURE. Real layer pixels, its own size.
            const cv = mask ? masks.current.get(selectedId) : pics.current.get(selectedId);
            if (!cv) throw new Error(`Layers: no pixels in memory for “${nameOf(d, selectedId)}”.`);
            const ctx = ctx2d(cv);
            const w = cv.width, h = cv.height;
            const start = ctx.getImageData(0, 0, w, h);
            // Job 40 — with a selection, every brush works ONLY inside it (the selection seen from this layer's pixels).
            const target: StrokeTarget = { sel: sel.selFor(selectedId, w, h) };
            if (tool === 'clone') {
                if (!cloneSource || cloneSource.layerId !== selectedId) {
                    throw new Error(`Alt+click on the picture first to pick where Clone copies from (on ${nameOf(d, selectedId)}).`);
                }
                target.off = cloneOff.current ?? cloneOffset(cloneSource, pt);
                cloneOff.current = target.off;
                target.data = start.data; // copies from the picture as it was when the stroke began (no smearing)
            }
            if (tool === 'blur') {
                const bc = makeCanvas(w, h);
                const bx = ctx2d(bc);
                if (!supportsCtxFilter(bx)) throw new Error('This browser can’t blur inside a canvas, so the Blur brush can’t work here. Try Chrome, Edge or Firefox.');
                bx.filter = `blur(${psBlurPx(brush.size)}px)`;
                bx.drawImage(cv, 0, 0);
                target.data = bx.getImageData(0, 0, w, h).data;
            }
            const out = new ImageData(new Uint8ClampedArray(start.data), w, h);
            stroke.current = { layerId: selectedId, tool, last: pt, carry: 0, d: dp, ctx, w, h, start, out, cov: new Float32Array(w * h), target };
            e.currentTarget.setPointerCapture(e.pointerId);
            dab(pt);
            render();
        } catch (err) {
            stroke.current = null;
            reportError(err, `${tool} failed`);
        }
    };
    const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const s = stroke.current;
        if (!s) return;
        try {
            const pt = toPic(e, s.layerId);
            const { dabs, carry } = strokeDabs(s.last, pt, s.d.spacingPx, s.carry);
            for (const q of dabs) dab(q);
            s.last = pt; s.carry = carry;
            if (dabs.length) render();
        } catch (err) {
            stroke.current = null;
            reportError(err, `${s.tool} failed`);
        }
    };
    const onPointerUp = () => {
        const s = stroke.current;
        stroke.current = null;
        const h = historyRef.current;
        if (!s || !h) return;
        const d = h.present.doc;
        const label = `${BRUSH_TOOLS.find(t => t.id === s.tool)!.label} on ${nameOf(d, s.layerId)}`;
        // ONE undo step per stroke: the stroke's result (the layer's own real size) becomes the step's pixels.
        if (s.tool === 'blur' || s.tool === 'clone') commit({ ...h.present, pix: { ...h.present.pix, [s.layerId]: s.out }, label });
        else commit({ ...h.present, masks: { ...h.present.masks, [s.layerId]: s.out }, label });
    };

    /** Move + Auto-select layer: a click picks the topmost shown layer with a pixel under it (else the base). */
    const pickAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!historyRef.current || e.button !== 0) return;
        try {
            const id = layerIdAt(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
            if (id !== selectedId) setSelectedId(id);
        } catch (err) { reportError(err, 'Auto-select failed'); }
    };
    /** The topmost shown layer with a pixel under a screen point (else the base) — Move auto-select + picture menu. */
    const layerIdAt = (clientX: number, clientY: number, rect: DOMRect): string => {
        const h = historyRef.current;
        if (!h) return BASE_LAYER_ID;
        const d = h.present.doc;
        const p = clientToPicture(clientX, clientY, rect, d.width, d.height);
        const opaqueAt = (id: string, lp: { x: number; y: number }) => {
            const x = Math.floor(lp.x), y = Math.floor(lp.y);
            const pc = pics.current.get(id), mc = masks.current.get(id);
            if (!pc || x < 0 || y < 0 || x >= pc.width || y >= pc.height) return false;
            if (ctx2d(pc).getImageData(x, y, 1, 1).data[3] === 0) return false;
            return !mc || ctx2d(mc).getImageData(x, y, 1, 1).data[3] > 0;
        };
        return layerAtPoint(d, p, layerSize, opaqueAt);
    };

    // Job 39 — layer opacity % (Properties): live preview, ONE undo step on release / Enter.
    const previewLayerOpacity = useCallback((pct: number) => {
        if (selectedId === BASE_LAYER_ID) return;
        previewOp(d => setOpacity(d, selectedId, Math.max(0, Math.min(100, pct)) / 100));
    }, [previewOp, selectedId]);
    const commitLayerOpacity = useCallback((pct: number) => {
        if (selectedId === BASE_LAYER_ID) return;
        const v = Math.round(Math.max(0, Math.min(100, pct)));
        commitOp(`Opacity ${v}%`, d => setOpacity(d, selectedId, v / 100));
    }, [commitOp, selectedId]);
    const openMenu = useCallback((x: number, y: number, layerId: string) => { setSelectedId(layerId); setMenu({ x, y, layerId }); }, []);
    const closeMenu = useCallback(() => setMenu(null), []);

    const flatten = useCallback(async () => {
        const h = historyRef.current;
        if (!h) throw new Error('Layers: nothing is open.');
        // THE Flatten (compose-actions — the AD's composeShotPicture calls the same one):
        // every picture + mask → the Bin (MediaKeys), doc saved, then flattened at FULL size.
        const r = await saveAndFlattenCompose<HTMLCanvasElement>(h.present.doc, {
            pic: id => pics.current.get(id),
            mask: id => masks.current.get(id),
        }, { toBlob: canvasBlob, createCanvas: (w, hh) => makeCanvas(w, hh) });
        const out = r.canvas as HTMLCanvasElement;
        return { url: out.toDataURL('image/png'), docKey: r.docKey, width: r.width, height: r.height, layers: r.layers };
    }, []);

    const layerCanvases = useCallback((id: string) => ({ pic: pics.current.get(id), mask: masks.current.get(id) }), []);

    return {
        ready: !!history, doc, selectedId, setSelectedId, tool, setTool, brush, pickPreset, setBrushNumber, stepBrush,
        autoSelect, setAutoSelect, pickAt,
        canUndo: !!history && history.past.length > 0, canRedo: !!history && history.future.length > 0,
        undo, redo, toggleVisible, rename, remove, addFromPicture, flatten, savedOffer, openSaved, startFresh,
        addLayerFromImage, addFromBin, addFromFile, takes, takePick, setTakePick, pickTake, busy, cutOut,
        previewRef, viewDoc: draft ?? doc, transformMode, setTransformMode, previewOp, commitOp, pinWarning, layerSize,
        cloneSource, previewColorMatch, commitColorMatch, layerCanvases,
        onPointerDown, onPointerMove, onPointerUp,
        runLayerCommand, reorderTo, previewLayerOpacity, commitLayerOpacity, renamingId, setRenamingId,
        menu, openMenu, closeMenu, layerIdAt,
        ...sel,
        ...smart,
        ...free,
        ...rem,
        ...dep,
    };
}

/** Stage overlay: the live composite at real pixels, shown `contain` over the picture.
 *  `autoPick` (Move + Auto-select layer): with no brush, a click picks the layer under the pointer. */
export function ComposeLayersCanvas({ api, autoPick = false }: { api: ComposeLayersApi; autoPick?: boolean }) {
    const moveSel = !api.tool && autoPick && !!api.selection && !!api.beginMoveSelected;
    return (
        <canvas
            ref={api.previewRef}
            className="iel-mask-canvas iel-layers-canvas"
            style={{ objectFit: 'contain', cursor: api.tool ? 'crosshair' : moveSel ? 'move' : 'default', touchAction: 'none' }}
            onPointerDown={e => {
                // Job 40 — Move with a selection drags ONLY the selected pixels of the active layer.
                if (moveSel) api.beginMoveSelected!(e);
                else if (!api.tool && autoPick && api.autoSelect && api.pickAt) api.pickAt(e);
                else api.onPointerDown(e);
            }}
            onPointerMove={e => { if (api.moveSelectedActive?.()) api.moveSelected!(e); else api.onPointerMove(e); }}
            onPointerUp={e => { if (api.moveSelectedActive?.()) api.endMoveSelected!(); else api.onPointerUp(e); }}
            onPointerCancel={e => { if (api.moveSelectedActive?.()) api.endMoveSelected!(true); else api.onPointerUp(e); }}
            onContextMenu={e => {
                // Job 39 — the layer menu, never the browser's. Move + Auto-select picks the layer under the pointer first.
                e.preventDefault(); e.stopPropagation();
                if (!api.openMenu) return;
                const id = !api.tool && autoPick && api.autoSelect && api.layerIdAt
                    ? api.layerIdAt(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect()) : api.selectedId;
                api.openMenu(e.clientX, e.clientY, id);
            }}
        />
    );
}

/** A plain number you drag left/right, or click to type (owner panel style) — no box until you type. */
export function DragNumber({ label, value, onChange, onCommit, perPx = 0.5, suffix = '' }: {
    label: string; value: number; onChange: (v: number) => void;
    /** Given → dragging previews with onChange and the release / Enter / arrow key commits ONE step. */
    onCommit?: (v: number) => void;
    /** Units per screen pixel of drag. */
    perPx?: number;
    suffix?: string;
}) {
    const drag = useRef<{ x: number; v: number; moved: boolean; last: number } | null>(null);
    const [typing, setTyping] = useState<string | null>(null);
    const commit = onCommit ?? onChange;
    const finishTyping = () => {
        if (typing === null) return;
        const n = Number(typing.replace(/[^\d.+-]/g, ''));
        setTyping(null);
        if (typing.trim() !== '' && Number.isFinite(n)) commit(n);
    };
    return (
        <div className="iel-layers-row">
            <span>{label}</span>
            {typing !== null ? (
                <input
                    className="iel-layers-numedit"
                    autoFocus
                    aria-label={label}
                    value={typing}
                    onChange={e => setTyping(e.target.value)}
                    onBlur={finishTyping}
                    onKeyDown={e => {
                        if (e.key === 'Enter') finishTyping();
                        if (e.key === 'Escape') { e.stopPropagation(); setTyping(null); }
                    }}
                />
            ) : (
                <span
                    className="iel-layers-num"
                    role="spinbutton"
                    aria-label={label}
                    aria-valuenow={value}
                    tabIndex={0}
                    title="Drag left or right, or click to type"
                    onPointerDown={e => { drag.current = { x: e.clientX, v: value, moved: false, last: value }; e.currentTarget.setPointerCapture(e.pointerId); }}
                    onPointerMove={e => {
                        const d = drag.current;
                        if (!d) return;
                        if (Math.abs(e.clientX - d.x) > 2) d.moved = true;
                        if (!d.moved) return;
                        d.last = d.v + Math.round((e.clientX - d.x) * perPx);
                        onChange(d.last);
                    }}
                    onPointerUp={() => {
                        const d = drag.current;
                        drag.current = null;
                        if (!d) return;
                        if (!d.moved) setTyping(String(value));
                        else if (onCommit) onCommit(d.last);
                    }}
                    onKeyDown={e => {
                        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); commit(value + 1); }
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); commit(value - 1); }
                        if (e.key === 'Enter') { e.preventDefault(); setTyping(String(value)); }
                    }}
                >{value}{suffix}</span>
            )}
        </div>
    );
}

/** The layer the Transform handles / numbers act on — null for the base or a hidden layer. */
function transformTarget(api: ComposeLayersApi): ComposeLayer | null {
    const d = api.viewDoc;
    if (!d || api.selectedId === BASE_LAYER_ID) return null;
    return d.layers.find(l => l.id === api.selectedId) ?? null;
}

type HandleDrag =
    | { kind: 'move'; start: { x: number; y: number }; cx: number; cy: number }
    | { kind: 'scale'; r0: number; scale0: number; pin0?: Corners; centre: { x: number; y: number } }
    | { kind: 'rotate'; a0: number; rot0: number; pin0?: Corners; centre: { x: number; y: number } }
    | { kind: 'corner'; i: number; pin0: Corners; start: { x: number; y: number } };

/**
 * Stage overlay (step 4): the selected layer's outline + handles, drawn in REAL picture pixels via an
 * SVG viewBox that fits exactly like the canvas (`contain`). Drag inside = move; corner = scale
 * (ratio kept — the doc has one scale); round handle above = rotate (Shift snaps 15°);
 * Perspective mode = each corner moves on its own (exact corner pin).
 */
export function ComposeTransformHandles({ api, bare = false }: { api: ComposeLayersApi; /** Job 42 — Move with Show transform controls Off: outline only (drag inside = move). */ bare?: boolean }) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const drag = useRef<HandleDrag | null>(null);
    const [k, setK] = useState(1); // picture px per screen px
    const d = api.viewDoc;
    const layer = transformTarget(api);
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
    }, [d?.width, d?.height, !!layer, layer?.visible, api.tool]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!d || !layer || !layer.visible || api.tool) return null;

    const { w, h } = api.layerSize(layer.id);
    const c = transformCorners(layer.transform, w, h, d.width, d.height);
    const centre = quadCentre(c);
    const pinned = !!layer.transform.corners;
    const persp = api.transformMode === 'perspective';
    const id = layer.id;
    const toPt = (e: React.PointerEvent) => clientToPicture(e.clientX, e.clientY, svgRef.current!.getBoundingClientRect(), d.width, d.height);
    // Rotate handle: 28 screen px out from the top edge's middle, away from the centre.
    const top = { x: (c[0].x + c[1].x) / 2, y: (c[0].y + c[1].y) / 2 };
    const out = { x: top.x - centre.x, y: top.y - centre.y };
    const L = Math.hypot(out.x, out.y) || 1;
    const rot = { x: top.x + (out.x / L) * 28 * k, y: top.y + (out.y / L) * 28 * k };

    const begin = (e: React.PointerEvent, dragState: HandleDrag) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        drag.current = dragState;
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
    };
    const onMove = (e: React.PointerEvent) => {
        const g = drag.current;
        if (!g) return;
        const p = toPt(e);
        if (g.kind === 'move') {
            api.previewOp(doc => moveLayerTo(doc, id, g.cx + p.x - g.start.x, g.cy + p.y - g.start.y));
        } else if (g.kind === 'scale') {
            const f = Math.max(0.01, Math.hypot(p.x - g.centre.x, p.y - g.centre.y) / g.r0);
            api.previewOp(doc => (g.pin0 ? setCornerPin(doc, id, pinAbout(g.pin0, f, 0)) : scaleLayer(doc, id, Math.max(0.01, g.scale0 * f))));
        } else if (g.kind === 'rotate') {
            let deg = ((Math.atan2(p.y - g.centre.y, p.x - g.centre.x) - g.a0) * 180) / Math.PI;
            if (g.pin0) {
                if (e.shiftKey) deg = Math.round(deg / 15) * 15;
                api.previewOp(doc => setCornerPin(doc, id, pinAbout(g.pin0!, 1, deg)));
            } else {
                let r = g.rot0 + deg;
                if (e.shiftKey) r = Math.round(r / 15) * 15;
                api.previewOp(doc => rotateLayer(doc, id, r));
            }
        } else {
            const next = g.pin0.map((q, i) => (i === g.i ? { x: q.x + p.x - g.start.x, y: q.y + p.y - g.start.y } : q)) as Corners;
            api.previewOp(doc => setCornerPin(doc, id, next));
        }
    };
    const onUp = () => {
        const g = drag.current;
        drag.current = null;
        if (!g) return;
        api.commitOp(g.kind === 'move' ? 'Move' : g.kind === 'scale' ? 'Scale' : g.kind === 'rotate' ? 'Rotate' : 'Corner pin');
    };
    const hs = 6 * k; // handle half-size in picture px
    return (
        <svg
            ref={svgRef}
            className="iel-xform"
            viewBox={`0 0 ${d.width} ${d.height}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onContextMenu={e => { e.preventDefault(); e.stopPropagation(); api.openMenu?.(e.clientX, e.clientY, api.selectedId); }}
        >
            <polygon
                className="iel-xform-body"
                points={c.map(q => `${q.x},${q.y}`).join(' ')}
                onPointerDown={e => {
                    const p = toPt(e);
                    begin(e, { kind: 'move', start: p, cx: centre.x - d.width / 2, cy: centre.y - d.height / 2 });
                }}
            />
            {!persp && !bare && (
                <>
                    <line className="iel-xform-line" x1={top.x} y1={top.y} x2={rot.x} y2={rot.y} />
                    <circle
                        className="iel-xform-rot"
                        cx={rot.x} cy={rot.y} r={hs}
                        onPointerDown={e => begin(e, { kind: 'rotate', a0: Math.atan2(toPt(e).y - centre.y, toPt(e).x - centre.x), rot0: layer.transform.rotate, pin0: layer.transform.corners, centre })}
                    />
                </>
            )}
            {!(bare && !persp) && c.map((q, i) => (
                <rect
                    key={i}
                    className={`iel-xform-h${persp ? ' is-pin' : ''}`}
                    x={q.x - hs} y={q.y - hs} width={hs * 2} height={hs * 2}
                    onPointerDown={e => {
                        const p = toPt(e);
                        if (persp) {
                            const pin0 = (pinned ? layer.transform.corners! : c).map(z => ({ ...z })) as Corners;
                            begin(e, { kind: 'corner', i, pin0, start: p });
                        } else {
                            begin(e, { kind: 'scale', r0: Math.max(1e-6, Math.hypot(p.x - centre.x, p.y - centre.y)), scale0: layer.transform.scale, pin0: layer.transform.corners, centre });
                        }
                    }}
                />
            ))}
        </svg>
    );
}

/** Right panel (step 4): X, Y, Scale %, Rotate °, Flip H / V, Move · Perspective — plain words + numbers. */
export function ComposeTransformPanel({ api }: { api: ComposeLayersApi }) {
    const d = api.viewDoc;
    const layer = transformTarget(api);
    if (!d) return null;
    if (!layer) return <span className="iel-hint">Pick a layer to move, scale, turn or corner-pin it. The base picture stays put.</span>;
    const id = layer.id;
    const t = layer.transform;
    const pinned = !!t.corners;
    const { w, h } = api.layerSize(id);
    const centre = quadCentre(transformCorners(t, w, h, d.width, d.height));
    const cx = Math.round(centre.x - d.width / 2), cy = Math.round(centre.y - d.height / 2);
    const live = (op: (doc: ComposeDoc) => ComposeDoc) => api.previewOp(op);
    const done = (label: string, op: (doc: ComposeDoc) => ComposeDoc) => api.commitOp(label, op);
    const setMode = (m: TransformMode) => {
        api.setTransformMode(m);
        if (m === 'perspective' && !pinned) done('Perspective on', doc => startCornerPin(doc, id, w, h));
    };
    return (
        <>
            <label className="iel-field-lbl iel-field-lbl--sub">Transform</label>
            <div className="iel-layers-words">
                <button className={`iel-layers-word${api.transformMode === 'move' ? ' is-on' : ''}`} onClick={() => setMode('move')}>Move</button>
                <span className="iel-dim"> · </span>
                <button className={`iel-layers-word${api.transformMode === 'perspective' ? ' is-on' : ''}`} onClick={() => setMode('perspective')}>Perspective</button>
            </div>
            <DragNumber label="X" value={cx} perPx={1} onChange={v => live(doc => moveLayerTo(doc, id, v, cy))} onCommit={v => done('Move', doc => moveLayerTo(doc, id, v, cy))} />
            <DragNumber label="Y" value={cy} perPx={1} onChange={v => live(doc => moveLayerTo(doc, id, cx, v))} onCommit={v => done('Move', doc => moveLayerTo(doc, id, cx, v))} />
            {pinned ? (
                <span className="iel-hint">Corner pin is on — Scale and Rotate follow the corners. </span>
            ) : (
                <>
                    <DragNumber label="Scale" suffix="%" value={Math.round(t.scale * 100)} onChange={v => live(doc => scaleLayer(doc, id, Math.max(1, v) / 100))} onCommit={v => done('Scale', doc => scaleLayer(doc, id, Math.max(1, v) / 100))} />
                    <DragNumber label="Rotate" suffix="°" value={Math.round(t.rotate)} onChange={v => live(doc => rotateLayer(doc, id, v))} onCommit={v => done('Rotate', doc => rotateLayer(doc, id, v))} />
                </>
            )}
            <div className="iel-layers-words">
                <button className={`iel-layers-word${t.flipX ? ' is-on' : ''}`} onClick={() => done('Flip H', doc => flipLayer(doc, id, 'x'))}>Flip H</button>
                <span className="iel-dim"> · </span>
                <button className={`iel-layers-word${t.flipY ? ' is-on' : ''}`} onClick={() => done('Flip V', doc => flipLayer(doc, id, 'y'))}>Flip V</button>
                {pinned && (
                    <>
                        <span className="iel-dim"> · </span>
                        <button className="iel-layers-word" onClick={() => { api.setTransformMode('move'); done('Reset corners', doc => clearCornerPin(doc, id)); }}>Reset corners</button>
                    </>
                )}
            </div>
            {api.pinWarning && <span className="iel-hint iel-hint--warn">{api.pinWarning}</span>}
            <span className="iel-hint">
                {api.transformMode === 'perspective'
                    ? 'Drag each corner where it should land — exact corner pin. Drag inside to move it.'
                    : 'Drag inside to move, a corner to scale, the round handle to turn (Shift = 15° steps). Click a number to type it.'}
                {' '}Turn the brush off to see the handles.
            </span>
        </>
    );
}

/** Job 24 — the Local column: every tool its own button (icon + word + key) under small grey headings. */
export type LocalToolId = 'move' | 'marquee' | 'lasso' | 'wand' | 'crop' | 'adjust' | 'eraser' | 'restore' | 'blur' | 'clone' | 'remove' | 'cutout' | 'match' | 'depth';
export interface LocalToolDef { id: LocalToolId; label: string; key?: string; line: string }
export const LOCAL_TOOL_GROUPS: Array<{ heading: string; tools: LocalToolDef[] }> = [
    { heading: 'Compose', tools: [
        { id: 'move', label: 'Move', key: 'V', line: 'Move, scale, turn or corner-pin the picked layer. With a selection: drag only the selected pixels.' },
        { id: 'marquee', label: 'Marquee', key: 'M', line: 'Drag a rectangle or ellipse to select (Shift+M switches). Shift = add, Alt = subtract.' },
        { id: 'lasso', label: 'Lasso', key: 'L', line: 'Draw around what to select, or click corners with the Polygonal lasso (Shift+L switches).' },
        { id: 'wand', label: 'Magic wand', key: 'W', line: 'Click to select similar colour, paint with Quick selection, or click an object with Object selection (Shift+W switches).' },
        { id: 'crop', label: 'Crop', key: 'C', line: 'Cut the picture to a new shape, or turn it 90°.' },
        { id: 'adjust', label: 'Adjust', line: 'Exposure, contrast and colour of the picture.' },
    ] },
    { heading: 'Paint', tools: [
        { id: 'eraser', label: 'Eraser', key: 'E', line: 'Paint to erase the picked layer.' },
        { id: 'restore', label: 'Restore', key: 'Y', line: 'Paint back what you erased (like the History brush).' },
        { id: 'blur', label: 'Blur', line: 'Paint to blur part of the picked layer.' },
        { id: 'clone', label: 'Clone', key: 'S', line: 'Alt+click the spot to copy from, then paint where it should go.' },
        { id: 'remove', label: 'Remove', key: 'J', line: 'Paint over a thing (or use the selection) — it is filled from what is around it, on a new layer.' },
    ] },
    { heading: 'Picture', tools: [
        { id: 'cutout', label: 'Cut out', line: 'Remove the background of the picked layer — a new layer above.' },
        { id: 'match', label: 'Match color', line: 'Move the picked layer’s colours toward the picture’s.' },
        { id: 'depth', label: 'Depth', line: 'Depth blur (click the picture = focus point) or select near / far — from a depth map made on this computer.' },
    ] },
];
export const LOCAL_TOOLS: LocalToolDef[] = LOCAL_TOOL_GROUPS.flatMap(g => g.tools);
/** Shortcut letter (lower case) → tool. Only when the editor has focus and you are not typing. */
export const LOCAL_TOOL_KEYS: Record<string, LocalToolId> = Object.fromEntries(
    LOCAL_TOOLS.filter(t => t.key).map(t => [t.key!.toLowerCase(), t.id]),
);
export const isBrushLocalTool = (id: LocalToolId): id is ComposeBrushTool => id === 'eraser' || id === 'restore' || id === 'blur' || id === 'clone';
/** Job 40 / 41 — the selection tools (Marquee M · Lasso L · Magic wand / Quick selection W). */
export const isSelectionLocalTool = (id: LocalToolId): id is 'marquee' | 'lasso' | 'wand' => id === 'marquee' || id === 'lasso' || id === 'wand';
/** Which editor mode a Local tool runs in: Crop / Adjust keep their own; every other tool works on the layer doc. */
export const localToolEditMode = (id: LocalToolId): 'crop' | 'adjust' | 'layers' => (id === 'crop' || id === 'adjust' ? id : 'layers');
/** True when a key event should NOT be taken as a tool shortcut (typing in a field). */
export function isTypingTarget(el: EventTarget | null): boolean {
    const t = el as HTMLElement | null;
    if (!t || !t.tagName) return false;
    return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || !!t.isContentEditable;
}

/** Job 38 — Properties for EVERY brush (Eraser · Restore · Blur · Clone): Size px, Hardness %, Opacity %, Flow %.
 *  Plain numbers you drag or click to type; `[` `]` size, Shift+`[` `]` hardness (Photoshop keys). */
export function ComposeBrushSettings({ api }: { api: ComposeLayersApi }) {
    const ps = psFromSettings(api.brush);
    return (
        <>
            <DragNumber label="Size" suffix=" px" value={ps.size} onChange={v => api.setBrushNumber('size', v)} />
            <DragNumber label="Hardness" suffix="%" value={ps.hardness} onChange={v => api.setBrushNumber('hardness', v)} />
            <DragNumber label="Opacity" suffix="%" value={ps.opacity} onChange={v => api.setBrushNumber('opacity', v)} />
            <DragNumber label="Flow" suffix="%" value={ps.flow} onChange={v => api.setBrushNumber('flow', v)} />
            {api.tool === 'clone' && (
                <span className="iel-hint">
                    {api.cloneSource && api.cloneSource.layerId === api.selectedId
                        ? `Copying from ${Math.round(api.cloneSource.x)}, ${Math.round(api.cloneSource.y)} — Alt+click to pick another spot.`
                        : 'No source yet — Alt+click the spot to copy from.'}
                </span>
            )}
            <span className="iel-hint">[ ] size · Shift+[ ] hardness · Ctrl+Z undo. Opacity = most one stroke does; Flow = how fast it builds.</span>
        </>
    );
}

/** Cut out (picked layer). */
export function ComposeCutOutSettings({ api }: { api: ComposeLayersApi }) {
    return (
        <>
            <CutOutChoice disabled={!!api.busy} />
            <div className="iel-layers-words">
                <button
                    className="iel-layers-word"
                    disabled={!!api.busy}
                    title="Remove the background of the selected layer — a new layer above, the original hidden"
                    onClick={() => { void api.cutOut(); }}
                >Cut out</button>
                {api.busy && <span className="iel-dim"> · {api.busy}</span>}
            </div>
        </>
    );
}

/** Match colour (picked layer). */
export function ComposeMatchSettings({ api, emptyHint = false }: { api: ComposeLayersApi; emptyHint?: boolean }) {
    const d = api.viewDoc ?? api.doc;
    const cmLayer = d?.layers.find(l => l.id === api.selectedId) ?? null;
    if (!cmLayer) return emptyHint ? <span className="iel-hint">Pick a layer (not the base picture) to match its colour to the picture.</span> : null;
    const cm = cmLayer.colorMatch ?? 0;
    return (
        <>
            <div className="iel-layers-words">
                <button
                    className={`iel-layers-word${cm > 0 ? ' is-on' : ''}`}
                    title="Move this layer's colours (average + spread) toward the picture's — change or turn it off any time"
                    onClick={() => api.commitColorMatch(cm > 0 ? 0 : 100)}
                >Match colour to the picture</button>
                <span className="iel-dim"> · {cm > 0 ? 'on' : 'off'}</span>
            </div>
            {cm > 0 && (
                <DragNumber label="Match" value={cm} suffix="%" onChange={v => api.previewColorMatch(Math.max(0, Math.min(100, v)))} onCommit={v => api.commitColorMatch(Math.max(0, Math.min(100, v)))} />
            )}
        </>
    );
}

/** Small picture of a layer (its picture through its mask), redrawn on every history step. */
function LayerThumb({ api, id }: { api: ComposeLayersApi; id: string }) {
    const ref = useRef<HTMLCanvasElement | null>(null);
    const doc = api.doc;
    const layerCanvases = api.layerCanvases;
    useEffect(() => {
        const c = ref.current;
        const src = layerCanvases?.(id);
        if (!c || !src?.pic || !src.pic.width || !src.pic.height) return;
        const x = c.getContext('2d');
        if (!x) return;
        const k = Math.min(c.width / src.pic.width, c.height / src.pic.height);
        const w = src.pic.width * k, h = src.pic.height * k;
        const ox = (c.width - w) / 2, oy = (c.height - h) / 2;
        x.clearRect(0, 0, c.width, c.height);
        x.drawImage(src.pic, ox, oy, w, h);
        if (src.mask) {
            x.globalCompositeOperation = 'destination-in';
            x.drawImage(src.mask, ox, oy, w, h);
            x.globalCompositeOperation = 'source-over';
        }
    }, [layerCanvases, id, doc]);
    return <canvas ref={ref} className="iel-layers-thumb" width={40} height={30} aria-hidden />;
}

/** Job 39 — the eye: shown = open eye, hidden = an empty slot (Photoshop). Plain line icon, no box. */
function EyeIcon({ on }: { on: boolean }) {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {on ? (<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>) : (<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" opacity="0.25" /><path d="M3 3l18 18" opacity="0.5" /></>)}
        </svg>
    );
}

/** Job 40 — with a selection, the picture / row menu leads with the selection commands. */
const SELECTION_MENU: Array<{ k: SelectionKey; label: string; keys: string }> = [
    { k: 'viaCopy', label: 'Layer via copy', keys: 'Ctrl+J' },
    { k: 'viaCut', label: 'Layer via cut', keys: 'Ctrl+Shift+J' },
    { k: 'erase', label: 'Delete selection', keys: 'Delete' },
    { k: 'invert', label: 'Select inverse', keys: 'Shift+F7' },
    { k: 'deselect', label: 'Deselect', keys: 'Ctrl+D' },
];

/** Job 39 — the right-click layer menu (layer row AND picture). Plain words + Photoshop keys; a dimmed word
 *  says why on hover. Portalled to <body> (the stage is zoom-transformed, `fixed` would drift). Esc / outside click closes. */
export function ComposeLayerMenu({ api }: { api: ComposeLayersApi }) {
    const ref = useRef<HTMLDivElement | null>(null);
    const m = api.menu;
    const close = api.closeMenu;
    const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
    useEffect(() => {
        if (!m || !close) return;
        const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
        const onBlur = () => close();
        window.addEventListener('pointerdown', onDown, true);
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', onBlur);
        window.addEventListener('blur', onBlur);
        return () => {
            window.removeEventListener('pointerdown', onDown, true);
            window.removeEventListener('keydown', onKey, true);
            window.removeEventListener('resize', onBlur);
            window.removeEventListener('blur', onBlur);
        };
    }, [m, close]);
    useEffect(() => {
        // Keep the whole menu on screen.
        if (!m) { setPos(null); return; }
        const el = ref.current;
        const w = el?.offsetWidth ?? 200, h = el?.offsetHeight ?? 260;
        setPos({ x: Math.max(4, Math.min(m.x, window.innerWidth - w - 4)), y: Math.max(4, Math.min(m.y, window.innerHeight - h - 4)) });
        el?.querySelector<HTMLButtonElement>('button:not([aria-disabled="true"])')?.focus();
    }, [m]);
    if (!m || !api.doc || !api.runLayerCommand || typeof document === 'undefined') return null;
    const run = api.runLayerCommand;
    const items = layerMenuItems(api.doc, m.layerId);
    return createPortal(
        <div
            ref={ref}
            className="iel-lmenu st-ctx"
            role="menu"
            aria-label="Layer"
            style={{ left: (pos ?? m).x, top: (pos ?? m).y }}
            onContextMenu={e => e.preventDefault()}
            onKeyDown={e => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                e.preventDefault();
                const bs = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
                const i = bs.indexOf(document.activeElement as HTMLButtonElement);
                bs[(i + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length]?.focus();
            }}
        >
            {api.selection && api.runSelectionKey && SELECTION_MENU.map(it => (
                <button
                    key={it.k}
                    role="menuitem"
                    className="iel-lmenu-item"
                    onClick={() => { close?.(); api.runSelectionKey!(it.k); }}
                >
                    <span>{it.label}</span><span className="iel-dim">{it.keys}</span>
                </button>
            ))}
            {api.selection && api.runSelectionKey && <div className="iel-lmenu-line" role="separator" />}
            {items.map(it => (
                <React.Fragment key={it.cmd}>
                    {it.line && <div className="iel-lmenu-line" role="separator" />}
                    <button
                        role="menuitem"
                        className="iel-lmenu-item"
                        aria-disabled={it.disabled ? 'true' : undefined}
                        title={it.disabled ?? undefined}
                        onClick={() => { if (!it.disabled) run(it.cmd, m.layerId); }}
                    >
                        <span>{it.label}</span>{it.keys && <span className="iel-dim">{it.keys}</span>}
                    </button>
                </React.Fragment>
            ))}
        </div>,
        document.body,
    );
}

/** The "Layers" list (always in the Local panel): eye, thumbnail, name; click = pick, double-click = rename,
 *  drag a row to reorder, right-click = the layer menu; a word row of layer commands under it. */
export function ComposeLayerList({ api }: { api: ComposeLayersApi }) {
    const [localRenaming, setLocalRenaming] = useState<string | null>(null);
    const renaming = api.renamingId !== undefined ? api.renamingId : localRenaming;
    const setRenaming = api.setRenamingId ?? setLocalRenaming;
    const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
    const [dragId, setDragId] = useState<string | null>(null);
    const [dropId, setDropId] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement | null>(null);
    if (!api.ready || !api.doc) return <div className="iel-local"><span className="iel-hint">Opening the picture as layers…</span></div>;
    const d = api.doc;
    const rows = [...d.layers].reverse().map(l => ({ id: l.id, name: l.name, visible: l.visible, base: false }))
        .concat([{ id: BASE_LAYER_ID, name: 'Picture', visible: true, base: true }]);
    const run = api.runLayerCommand;
    const finishRename = (id: string, name: string) => {
        const text = draft?.id === id ? draft.text : name;
        setRenaming(null); setDraft(null);
        if (text.trim() !== name) api.rename(id, text);
    };
    const cmdWord = (cmd: LayerCommand, word: string, keys?: string) => {
        const why = run ? layerCommandBlock(d, api.selectedId, cmd) : 'Not available here.';
        return (
            <button
                className="iel-layers-word"
                aria-disabled={why ? 'true' : undefined}
                title={why ?? (keys ? `${word} (${keys})` : word)}
                onClick={() => { if (!why) run?.(cmd); }}
            >{word}</button>
        );
    };
    return (
        <div className="iel-local iel-layers">
            <div className="iel-lsec-h">LAYERS</div>
            {api.savedOffer && (
                <div className="iel-layers-words">
                    <span>Saved layers:</span>{' '}
                    <button className="iel-layers-word" disabled={!!api.busy} title="Open the layers this version was flattened from" onClick={() => { void api.openSaved(); }}>Open</button>
                    <span className="iel-dim"> · </span>
                    <button className="iel-layers-word" disabled={!!api.busy} title="Start from the flat picture" onClick={api.startFresh}>Start fresh</button>
                </div>
            )}
            <ul className="iel-layers-list" role="listbox" aria-label="Layers">
                {rows.map(r => (
                    <li
                        key={r.id}
                        data-layer-id={r.id}
                        role="option"
                        aria-selected={api.selectedId === r.id}
                        className={`iel-layers-item${api.selectedId === r.id ? ' is-on' : ''}${r.visible ? '' : ' is-hidden'}${dropId === r.id && dragId !== r.id ? ' is-drop' : ''}`}
                        draggable={!r.base && renaming !== r.id && !!api.reorderTo}
                        onDragStart={e => { setDragId(r.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.id); }}
                        onDragOver={e => { if (dragId) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dropId !== r.id) setDropId(r.id); } }}
                        onDragLeave={() => setDropId(x => (x === r.id ? null : x))}
                        onDrop={e => { e.preventDefault(); if (dragId) api.reorderTo?.(dragId, r.id); setDragId(null); setDropId(null); }}
                        onDragEnd={() => { setDragId(null); setDropId(null); }}
                        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); if (api.openMenu) api.openMenu(e.clientX, e.clientY, r.id); else api.setSelectedId(r.id); }}
                    >
                        {r.base
                            ? <span className="iel-layers-eye is-base" title="The base picture is always shown"><EyeIcon on /></span>
                            : <button className="iel-layers-eye" aria-label={r.visible ? `Hide ${r.name}` : `Show ${r.name}`} title={r.visible ? 'Hide layer' : 'Show layer'} onClick={() => api.toggleVisible(r.id)}><EyeIcon on={r.visible} /></button>}
                        <LayerThumb api={api} id={r.id} />
                        {renaming === r.id ? (
                            <input
                                className="iel-layers-rename"
                                autoFocus
                                value={draft?.id === r.id ? draft.text : r.name}
                                aria-label="Layer name"
                                onFocus={e => e.currentTarget.select()}
                                onChange={e => setDraft({ id: r.id, text: e.target.value })}
                                onBlur={() => finishRename(r.id, r.name)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') finishRename(r.id, r.name);
                                    if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); setDraft(null); }
                                }}
                            />
                        ) : (
                            <button className="iel-layers-name" title={r.base ? 'The base picture — click to work on it' : 'Click to work on this layer · double-click to rename · drag to reorder'} onClick={() => api.setSelectedId(r.id)} onDoubleClick={() => { if (!r.base) { setRenaming(r.id); setDraft({ id: r.id, text: r.name }); } }}>
                                {r.name}
                            </button>
                        )}
                        {r.base && <span className="iel-dim">base</span>}
                        {!r.base && (() => { const l = d.layers.find(x => x.id === r.id); return l && l.opacity < 1 ? <span className="iel-dim">{Math.round(l.opacity * 100)}%</span> : null; })()}
                    </li>
                ))}
            </ul>
            <div className="iel-layers-words iel-layers-cmds">
                {cmdWord('new', 'New', 'Ctrl+Shift+Alt+N')}
                <span className="iel-dim"> · </span>
                {cmdWord('duplicate', 'Duplicate', 'Ctrl+J')}
                <span className="iel-dim"> · </span>
                {cmdWord('delete', 'Delete')}
                <span className="iel-dim"> · </span>
                {cmdWord('mergeDown', 'Merge down', 'Ctrl+E')}
                <span className="iel-dim"> · </span>
                {cmdWord('flatten', 'Flatten')}
            </div>
            <button className="iel-layers-word" onClick={api.addFromPicture}>+ New layer from picture</button>
            <div className="iel-layers-words">
                <span>+ Add layer</span>{' '}
                <button className="iel-layers-word" disabled={!!api.busy} title="Pick a picture in the Bin" onClick={() => { void api.addFromBin(); }}>Bin</button>
                <span className="iel-dim"> · </span>
                <button className={`iel-layers-word${api.takePick ? ' is-on' : ''}`} disabled={!!api.busy} title="Pick another version from the strip below" onClick={() => api.setTakePick(!api.takePick)}>Take</button>
                <span className="iel-dim"> · </span>
                <button className="iel-layers-word" disabled={!!api.busy} title="A picture from this computer" onClick={() => fileRef.current?.click()}>Computer</button>
                <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    hidden
                    aria-label="Picture from this computer"
                    onChange={e => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void api.addFromFile(f);
                    }}
                />
            </div>
            {api.takePick && (
                <span className="iel-hint">
                    {api.takes.length ? 'Click a version in the strip below to add it as a layer. ' : 'No versions in the strip yet. '}
                    <button className="iel-layers-word" onClick={() => api.setTakePick(false)}>Cancel</button>
                </span>
            )}
            <span className="iel-hint">Not saved to the shot until Save as new version</span>
            <ComposeLayerMenu api={api} />
        </div>
    );
}

/** Job 38 — Move tool Properties: Auto-select layer (on/off, Photoshop), then the picked layer's transform numbers. */
export function ComposeMoveSettings({ api }: { api: ComposeLayersApi }) {
    const on = api.autoSelect ?? false;
    return (
        <>
            <div className="iel-layers-row">
                <span>Auto-select layer</span>
                <button
                    className={`iel-layers-word${on ? ' is-on' : ''}`}
                    aria-pressed={on}
                    disabled={!api.setAutoSelect}
                    title="On: a click on the picture picks the layer under it (see-through spots fall through)"
                    onClick={() => api.setAutoSelect?.(!on)}
                >{on ? 'On' : 'Off'}</button>
            </div>
            {api.setShowHandles && (
                <div className="iel-layers-row">
                    <span>Show transform controls</span>
                    <button
                        className={`iel-layers-word${api.showHandles ? ' is-on' : ''}`}
                        aria-pressed={!!api.showHandles}
                        title="On: the 8 Free-transform handles sit on the active layer — drag one to scale, just outside a corner to turn (Enter applies, Esc cancels)"
                        onClick={() => api.setShowHandles?.(!api.showHandles)}
                    >{api.showHandles ? 'On' : 'Off'}</button>
                </div>
            )}
            {api.startFreeTransform && (
                <div className="iel-layers-words">
                    <button
                        className="iel-layers-word"
                        title="Free transform (Ctrl+T): the selection's pixels, or the whole active layer — Enter applies, Esc cancels"
                        onClick={() => api.startFreeTransform?.()}
                    >Free transform</button>
                    <span className="iel-dim"> Ctrl+T</span>
                </div>
            )}
            <ComposeTransformPanel api={api} />
        </>
    );
}

/** Job 39 — Properties for the picked layer (not the base): its name + Opacity % (drag / type, ONE undo step). */
export function ComposeLayerProps({ api }: { api: ComposeLayersApi }) {
    const d = api.viewDoc ?? api.doc;
    const l = d?.layers.find(x => x.id === api.selectedId);
    if (!l || !api.commitLayerOpacity) return null;
    const commit = api.commitLayerOpacity;
    return (
        <>
            <div className="iel-layers-row"><span>Layer</span><span className="iel-dim">{l.name}</span></div>
            <DragNumber
                label="Layer opacity"
                suffix="%"
                value={Math.round(l.opacity * 100)}
                onChange={v => api.previewLayerOpacity?.(v)}
                onCommit={v => commit(v)}
            />
        </>
    );
}

/** The picked Local tool's settings (layer-doc tools only; Crop / Adjust settings live in the lightbox). */
export function ComposeToolSettings({ api, tool }: { api: ComposeLayersApi; tool: LocalToolId }) {
    if (!api.ready || !api.doc) return null;
    // Job 42 — while Free transform is live, Properties is ITS numbers (W % · H % · angle) whatever the tool.
    if (api.freeTransform) return <ComposeFreeTransformPanel api={api} DragNumber={DragNumber} />;
    return (
        <>
            <ComposeToolOptions api={api} tool={tool} />
            <ComposeLayerProps api={api} />
        </>
    );
}

function ComposeToolOptions({ api, tool }: { api: ComposeLayersApi; tool: LocalToolId }) {
    if (tool === 'move') return <ComposeMoveSettings api={api} />;
    if (isSelectionLocalTool(tool)) return <ComposeSelectionSettings api={api} tool={tool} DragNumber={DragNumber} />;
    if (isBrushLocalTool(tool)) return <ComposeBrushSettings api={api} />;
    if (tool === 'remove') return <ComposeRemoveSettings api={api} DragNumber={DragNumber} />;
    if (tool === 'cutout') return <ComposeCutOutSettings api={api} />;
    if (tool === 'depth') return <ComposeDepthSettings api={api} DragNumber={DragNumber} />;
    if (tool === 'match') return <ComposeMatchSettings api={api} emptyHint />;
    return null;
}

/** Every Layers section in one (kept for callers/tests that want the whole thing): list, Cut out, Match, Transform, Brush. */
export function ComposeLayersPanel({ api }: { api: ComposeLayersApi }) {
    if (!api.ready || !api.doc) return <div className="iel-local"><span className="iel-hint">Opening the picture as layers…</span></div>;
    return (
        <>
            <ComposeLayerList api={api} />
            <div className="iel-local iel-layers">
                <ComposeCutOutSettings api={api} />
                <ComposeMatchSettings api={api} />
                <ComposeTransformPanel api={api} />
                <label className="iel-field-lbl iel-field-lbl--sub">Brush</label>
                <div className="iel-layers-words">
                    {BRUSH_TOOLS.map(t => (
                        <button key={t.id} className={`iel-layers-word${api.tool === t.id ? ' is-on' : ''}`} title={t.hint} onClick={() => api.setTool(api.tool === t.id ? null : t.id)}>{t.label}</button>
                    ))}
                </div>
                <ComposeBrushSettings api={api} />
            </div>
        </>
    );
}
