'use client';
/**
 * ComposeSmartSelect.tsx — Job 41: Magic wand + Quick selection (W · Shift+W switches), local pixel maths.
 *
 * `useComposeSmartSelect` is called inside `useComposeLayers` after `rasterize` exists. It reads ONE doc-size
 * sample (all visible layers with "Sample all layers", else the active layer drawn alone), runs the pure maths in
 * src/lib/compose-wand.ts and hands the doc-px mask to Job 40's `applySelectionShape` — so Feather, New / Add /
 * Subtract and ONE undo step per click / stroke come for free.
 *
 * Job 43 — Object selection (third W kind): `objectSelect` sends the picture as you see it to the in-browser SAM 2.1
 * worker (src/services/object-select) and hands the object's mask to the same `applySelectionShape`.
 */
import React, { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { ComposeDoc } from '@/lib/compose-doc';
import type { ComposeHistory } from '@/lib/compose-history';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import { combineSel, selModeFor, type SelMask, type SelMode } from '@/lib/compose-selection';
import {
    clampHardness, clampQuickSize, clampTolerance, dabsBetween, magicWandSel, quickModeFor, quickSelectDab,
    QUICK_HARDNESS_DEFAULT, QUICK_SIZE_DEFAULT, WAND_TOLERANCE_DEFAULT, type WandKind,
} from '@/lib/compose-wand';
import { stepBrushHardness, stepBrushSize } from '@/lib/compose-stroke';
import { pictureKey } from '@/lib/object-select';
import { objectSelectEngine, type ObjectEngineState, type ObjectPrompt } from '@/services/object-select/client';

type Pt = { x: number; y: number };
type Keys = { shiftKey: boolean; altKey: boolean };
const IDLE: ObjectEngineState = { phase: 'idle' };

export interface SmartSelectApi {
    wandKind: WandKind; setWandKind: (k: WandKind) => void;
    tolerance: number; setTolerance: (v: number) => void;
    contiguous: boolean; setContiguous: (on: boolean) => void;
    sampleAll: boolean; setSampleAll: (on: boolean) => void;
    quickSize: number; setQuickSize: (v: number) => void;
    quickHardness: number; setQuickHardness: (v: number) => void;
    stepQuick: (k: 'size' | 'hardness', dir: 1 | -1) => void;
    /** Magic wand click at a doc pixel → ONE step. */
    wandClick: (p: Pt, keys: Keys) => void;
    /** Quick selection stroke (doc px). End = ONE step; cancel = nothing. */
    quickBegin: (p: Pt, keys: Keys) => void;
    quickMove: (p: Pt) => void;
    quickEnd: (cancel?: boolean) => void;
    /** While a Quick selection stroke is live: what the selection WILL be (for the ants), else null. */
    quickPreview: SelMask | null;
    /** Job 43 — Object selection (W group, in-browser SAM 2.1): load state for the Properties line. */
    objectState: ObjectEngineState;
    /** True while a click / box is being worked out (one at a time). */
    objectBusy: boolean;
    /** First pick of Object selection → start loading the model (no-op once loading / ready; retry after an error). */
    prepareObject: () => void;
    /** Click (point) or drag (box) in doc px → that object becomes the selection: ONE step (Shift add · Alt subtract). */
    objectSelect: (prompt: ObjectPrompt, keys: Keys) => void;
}

export function useComposeSmartSelect({ historyRef, selectedId, selMode, applySelectionShape, rasterize, notify, reportError }: {
    historyRef: React.MutableRefObject<ComposeHistory<ImageData> | null>;
    selectedId: string;
    selMode: SelMode;
    applySelectionShape: (shape: SelMask, mode: SelMode, label: string) => void;
    /** ComposeLayers `rasterize`: a doc drawn at full picture size; `transparentKey` = see-through base. */
    rasterize: (raster: ComposeDoc, transparentKey?: string) => Promise<ImageData>;
    notify: (msg: string) => void;
    reportError: (err: unknown, fallback: string) => void;
}): SmartSelectApi {
    const [wandKind, setWandKind] = useState<WandKind>('magic');
    const [tolerance, setTolState] = useState(WAND_TOLERANCE_DEFAULT);
    const [contiguous, setContiguous] = useState(true);
    const [sampleAll, setSampleAll] = useState(false);
    const [quickSize, setSizeState] = useState(QUICK_SIZE_DEFAULT);
    const [quickHardness, setHardState] = useState(QUICK_HARDNESS_DEFAULT);
    const [quickPreview, setQuickPreview] = useState<SelMask | null>(null);

    const setTolerance = useCallback((v: number) => setTolState(clampTolerance(v)), []);
    const setQuickSize = useCallback((v: number) => setSizeState(clampQuickSize(v)), []);
    const setQuickHardness = useCallback((v: number) => setHardState(clampHardness(v)), []);
    /** `[` `]` size, Shift+`[` `]` hardness — the same Photoshop steps as the paint brushes. */
    const stepQuick = useCallback((k: 'size' | 'hardness', dir: 1 | -1) => {
        if (k === 'size') setSizeState(s => clampQuickSize(stepBrushSize(s, dir)));
        else setHardState(v => clampHardness(stepBrushHardness(v, dir)));
    }, []);

    // One sample per (history step, active layer, Sample all) — a stroke or repeated clicks reuse it.
    const cache = useRef<{ key: unknown; id: string; all: boolean; data: Promise<ImageData> } | null>(null);
    const sample = useCallback((): Promise<ImageData> => {
        const h = historyRef.current;
        if (!h) return Promise.reject(new Error('Layers are not open.'));
        const present = h.present;
        const c = cache.current;
        if (c && c.key === present && c.id === selectedId && c.all === sampleAll) return c.data;
        const d = present.doc;
        let data: Promise<ImageData>;
        if (sampleAll) data = rasterize(d);
        else if (selectedId === BASE_LAYER_ID) data = rasterize({ ...d, layers: [] });
        else {
            const layer = d.layers.find(l => l.id === selectedId);
            if (!layer) return Promise.reject(new Error('Pick a layer first.'));
            // The active layer alone, at doc size, over a see-through base (its transform + mask applied).
            data = rasterize({ ...d, layers: [{ ...layer, visible: true, opacity: 1 }] }, d.baseMediaKey);
        }
        data = data.then(img => {
            if (img.width !== d.width || img.height !== d.height) throw new Error(`Smart selection: sample came back ${img.width}×${img.height}, expected ${d.width}×${d.height}.`);
            return img;
        });
        data.catch(() => { if (cache.current?.data === data) cache.current = null; });
        cache.current = { key: present, id: selectedId, all: sampleAll, data };
        return data;
    }, [historyRef, selectedId, sampleAll, rasterize]);

    const wandClick = useCallback((p: Pt, keys: Keys) => {
        const h = historyRef.current;
        if (!h) return;
        const before = h.present;
        const mode = selModeFor(keys, selMode);
        sample().then(img => {
            if (historyRef.current?.present !== before) { notify('The picture changed — click again'); return; }
            const m = magicWandSel(img.data, img.width, img.height, p, { tolerance, contiguous });
            if (!m) return;
            applySelectionShape(m, mode, 'Magic wand');
        }).catch(err => reportError(err, 'Magic wand failed'));
    }, [historyRef, selMode, sample, tolerance, contiguous, applySelectionShape, notify, reportError]);

    // ── Quick selection stroke ──
    const qs = useRef<{
        mode: SelMode; base: SelMask | null; before: unknown; pts: Pt[]; done: number; last: Pt | null;
        img: ImageData | null; mask: SelMask | null; ending: boolean; cancelled: boolean;
    } | null>(null);
    const raf = useRef(0);

    const paint = useCallback(() => {
        const s = qs.current;
        if (!s || !s.img) return;
        const { data, width: w, height: hh } = s.img;
        s.mask ??= { w, h: hh, a: new Uint8ClampedArray(w * hh) };
        for (; s.done < s.pts.length; s.done++) {
            const p = s.pts[s.done];
            const centres = s.last ? dabsBetween(s.last, p, quickSize) : [p];
            for (const c of centres) quickSelectDab(data, w, hh, c, quickSize, quickHardness, s.mask.a);
            s.last = p;
        }
        if (!raf.current) {
            raf.current = requestAnimationFrame(() => {
                raf.current = 0;
                const t = qs.current;
                if (!t?.mask) return;
                try { setQuickPreview(combineSel(t.base, t.mask, t.mode) ?? { w: t.mask.w, h: t.mask.h, a: new Uint8ClampedArray(t.mask.a.length) }); }
                catch (err) { reportError(err, 'Quick selection failed'); }
            });
        }
    }, [quickSize, quickHardness, reportError]);

    const finish = useCallback(() => {
        const s = qs.current;
        qs.current = null;
        if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0; }
        setQuickPreview(null);
        if (!s || s.cancelled || !s.mask) return;
        if (historyRef.current?.present !== s.before) { notify('The picture changed during the stroke — paint again'); return; }
        applySelectionShape(s.mask, s.mode, 'Quick selection');
    }, [historyRef, applySelectionShape, notify]);

    const quickBegin = useCallback((p: Pt, keys: Keys) => {
        const h = historyRef.current;
        if (!h) return;
        const base = h.present.selection ?? null;
        const s: NonNullable<typeof qs.current> = { mode: quickModeFor(keys, selMode, !!base), base, before: h.present as unknown, pts: [p], done: 0, last: null, img: null, mask: null, ending: false, cancelled: false };
        qs.current = s;
        sample().then(img => {
            if (qs.current !== s) return;
            s.img = img;
            paint();
            if (s.ending) finish();
        }).catch(err => {
            if (qs.current === s) { qs.current = null; setQuickPreview(null); }
            reportError(err, 'Quick selection failed');
        });
    }, [historyRef, selMode, sample, paint, finish, reportError]);

    const quickMove = useCallback((p: Pt) => {
        const s = qs.current;
        if (!s || s.ending) return;
        s.pts.push(p);
        if (s.img) { try { paint(); } catch (err) { qs.current = null; setQuickPreview(null); reportError(err, 'Quick selection failed'); } }
    }, [paint, reportError]);

    const quickEnd = useCallback((cancel = false) => {
        const s = qs.current;
        if (!s) return;
        if (cancel) { s.cancelled = true; finish(); return; }
        s.ending = true;
        if (s.img) { try { paint(); } catch (err) { s.cancelled = true; reportError(err, 'Quick selection failed'); } finish(); }
        // else: the sample is still loading — `quickBegin` finishes the stroke when it lands.
    }, [paint, finish, reportError]);

    // ── Job 43 — Object selection: the picture as you see it → SAM 2.1 in a worker → doc-px mask → ONE step ──
    const engine = objectSelectEngine();
    const objectState = useSyncExternalStore(engine.subscribe, engine.getState, () => IDLE);
    const [objectBusy, setObjectBusy] = useState(false);
    const busyRef = useRef(false);
    // One composite per picture (doc + pixels + masks) — selection-only steps keep these, so clicks reuse it.
    const objSample = useRef<{ doc: unknown; pix: unknown; masks: unknown; data: Promise<{ img: ImageData; key: string }> } | null>(null);
    const prepareObject = useCallback(() => engine.prepare(), [engine]);
    const objectSelect = useCallback((prompt: ObjectPrompt, keys: Keys) => {
        const h = historyRef.current;
        if (!h) return;
        if (busyRef.current) { notify('Object selection is still working — one moment'); return; }
        const before = h.present;
        const mode = selModeFor(keys, selMode);
        const c = objSample.current;
        let data: Promise<{ img: ImageData; key: string }>;
        if (c && c.doc === before.doc && c.pix === before.pix && c.masks === before.masks) data = c.data;
        else {
            const d = before.doc;
            data = rasterize(d).then(img => {
                if (img.width !== d.width || img.height !== d.height) throw new Error(`Object selection: picture came back ${img.width}×${img.height}, expected ${d.width}×${d.height}.`);
                return { img, key: pictureKey(img.data, img.width, img.height) };
            });
            data.catch(() => { if (objSample.current?.data === data) objSample.current = null; });
            objSample.current = { doc: before.doc, pix: before.pix, masks: before.masks, data };
        }
        busyRef.current = true; setObjectBusy(true);
        data.then(({ img, key }) => engine.select(img, key, prompt))
            .then(r => {
                const now = historyRef.current?.present;
                if (!now || now.doc !== before.doc || now.pix !== before.pix) { notify('The picture changed — click the object again'); return; }
                if (r.area === 0) { notify('No object found there — click on it, or drag a box round it'); return; }
                applySelectionShape({ w: r.w, h: r.h, a: r.mask }, mode, 'Object selection');
            })
            .catch(err => reportError(err, 'Object selection failed'))
            .finally(() => { busyRef.current = false; setObjectBusy(false); });
    }, [engine, historyRef, selMode, rasterize, applySelectionShape, notify, reportError]);

    return {
        wandKind, setWandKind, tolerance, setTolerance, contiguous, setContiguous, sampleAll, setSampleAll,
        quickSize, setQuickSize, quickHardness, setQuickHardness, stepQuick, wandClick, quickBegin, quickMove, quickEnd, quickPreview,
        objectState, objectBusy, prepareObject, objectSelect,
    };
}
