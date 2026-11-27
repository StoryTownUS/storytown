/* ═══════════════════════════════════════════════════════════════
   Coverage C13: the Writer's Room shell (PURE).

   Coverage now looks like Write: the script page on the left, ONE tabbed side panel on the
   right (Shots · Floor plan · Rules · Film Rules) that folds away from the header button and
   is resized from its drag edge, like Write's.

     coveragePanelLayout  how wide the panel is and how large the script page is drawn
     lineAtScriptLine     which coverage line a script line belongs to (hover script → shot)
     revealScrollTop      scroll only when off-screen, to the middle (Write's rule)

   Same input = same answer. No React, no DOM.
   ═══════════════════════════════════════════════════════════════ */

import type { CoverageLineState } from './model';
import { SCRIPT_MIN_SCALE, SCRIPT_MIN_W } from './layout';

export type CoveragePanelTab = 'shots' | 'plan' | 'rules' | 'film-rules';

/** The side panel's tabs, in order, in film words (the strip shows them in caps, like Write's). */
export const COVERAGE_PANEL_TABS: readonly { id: CoveragePanelTab; label: string; title: string }[] = [
    { id: 'shots', label: 'Shots', title: 'Shot list — one row per line on the script' },
    { id: 'plan', label: 'Floor plan', title: 'Floor plan — cameras, characters and the room' },
    { id: 'rules', label: 'Film rules', title: 'Film rules — this scene\'s rule notes, then what each rule says and how to break it' },
];

/** The panel's width when it first opens (fits a 15-inch laptop beside the AD). */
export const PANEL_DEFAULT_W = 360;
/** Drag limits — the same as Write's side panel. */
export const PANEL_DRAG_MIN_W = 220;
export const PANEL_DRAG_MAX_W = 1000;

export interface CoveragePanelLayout {
    open: boolean;
    /** Panel width in px (0 when folded away). */
    panelW: number;
    /** The script page's drawing scale (1 = full size, never below SCRIPT_MIN_SCALE). */
    scriptScale: number;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** The panel keeps the width you gave it; when the room is short the script page is drawn
 *  smaller first, and only then does the panel give way (never below the drag minimum).
 *  C16b: the Blocking split passes a bigger panel floor (the diagram's 360 px) and lets the script page
 *  give way further (`minScriptScale`), so opening the AD never pushes the diagram off screen. */
export function coveragePanelLayout(
    availableW: number, wantW: number, open: boolean,
    opts: { minPanelW?: number; minScriptScale?: number } = {},
): CoveragePanelLayout {
    const minScale = opts.minScriptScale ?? SCRIPT_MIN_SCALE;
    const minPanel = Math.max(PANEL_DRAG_MIN_W, opts.minPanelW ?? PANEL_DRAG_MIN_W);
    const W = Number.isFinite(availableW) ? Math.max(0, availableW) : Infinity;
    const scale = (scriptW: number) => (!Number.isFinite(scriptW) || scriptW >= SCRIPT_MIN_W ? 1 : round3(Math.max(minScale, scriptW / SCRIPT_MIN_W)));
    if (!open) return { open: false, panelW: 0, scriptScale: scale(W) };
    const want = Math.min(PANEL_DRAG_MAX_W, Math.max(minPanel, Math.round(wantW)));
    const room = Number.isFinite(W) ? Math.floor(W - SCRIPT_MIN_W * minScale) : Infinity;
    const panelW = Math.max(minPanel, Math.min(want, room));
    return { open: true, panelW, scriptScale: scale(W - panelW) };
}

/* ─── C16b: the Blocking split inside the panel ─── */

/** The diagram is never narrower than this (house rule: the plan stays readable). */
export const BLOCKING_DIAGRAM_MIN_W = 360;
/** The shot list's text column is never narrower than this. */
export const BLOCKING_TEXT_MIN_W = 180;
/** What a shot list row spends before its text: the label column (setup, size · in frame), the time line, padding. */
export const SHOT_ROW_CHROME_W = 150;
/** The panel width the Blocking switch asks for (side by side fits from here). */
export const BLOCKING_SPLIT_W = 760;
/** With Blocking on the script page may be drawn this small (it gives way before the diagram does). */
export const BLOCKING_SCRIPT_MIN_SCALE = 0.6;

export interface BlockingSplitLayout {
    /** 'side' = shot list | diagram; 'stacked' = diagram on top, the shot list under it (both full width). */
    mode: 'side' | 'stacked';
    listW: number;
    diagramW: number;
    /** The shot list's text column. */
    textW: number;
}

/** Side by side when both fit (list text ≥ 180, diagram ≥ 360); else stacked, each the panel's full width. */
export function blockingSplitLayout(panelW: number): BlockingSplitLayout {
    const W = Math.max(0, Math.floor(panelW));
    const listMin = BLOCKING_TEXT_MIN_W + SHOT_ROW_CHROME_W;
    if (W >= listMin + BLOCKING_DIAGRAM_MIN_W) {
        const listW = Math.max(listMin, Math.min(Math.round(W * 0.42), W - BLOCKING_DIAGRAM_MIN_W));
        return { mode: 'side', listW, diagramW: W - listW, textW: listW - SHOT_ROW_CHROME_W };
    }
    return { mode: 'stacked', listW: W, diagramW: W, textW: W - SHOT_ROW_CHROME_W };
}

/** Which coverage line a script line belongs to, for "hover the script → light its shot".
 *  1. a line whose shot's words sit on that script line (the shared shot ↔ script link);
 *  2. else the tightest line drawn over it (fewest script lines);
 *  ties → by line id. Lines not on the script are never picked. */
export function lineAtScriptLine(
    lines: CoverageLineState[],
    scriptLineIds: string[],
    scriptLineId: string,
    shotSpans?: Map<string, { lineId: string }[] | null>,
): CoverageLineState | null {
    const row = scriptLineIds.indexOf(scriptLineId);
    if (row < 0) return null;
    const over = lines.filter((l) => {
        if (l.unplaced) return false;
        const a = scriptLineIds.indexOf(l.start.lineId), b = scriptLineIds.indexOf(l.end.lineId);
        if (a < 0 || b < 0) return false;
        return row >= Math.min(a, b) && row <= Math.max(a, b);
    });
    const byId = (a: CoverageLineState, b: CoverageLineState) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const withWords = over.filter((l) => !!l.shotId && (shotSpans?.get(l.shotId) ?? []).some((s) => s.lineId === scriptLineId));
    if (withWords.length) return [...withWords].sort(byId)[0];
    const len = (l: CoverageLineState) => Math.abs(scriptLineIds.indexOf(l.end.lineId) - scriptLineIds.indexOf(l.start.lineId));
    return [...over].sort((a, b) => len(a) - len(b) || byId(a, b))[0] ?? null;
}

/** Where to scroll a container so an element sits in the middle — or null when it is already
 *  comfortably visible (Write's rule: never move the page under the reader). Rects are in the
 *  same (viewport) coordinates; `view.scrollTop` is the container's scroll now. */
export function revealScrollTop(
    el: { top: number; bottom: number },
    view: { top: number; bottom: number; scrollTop: number },
    margin = 60,
): number | null {
    if (el.top > view.top + margin && el.bottom < view.bottom - margin) return null;
    const offset = el.top - view.top + view.scrollTop;
    const h = view.bottom - view.top;
    return Math.max(0, Math.round(offset - h / 2 + (el.bottom - el.top) / 2));
}
