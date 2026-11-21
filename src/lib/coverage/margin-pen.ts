/* ═══════════════════════════════════════════════════════════════
   Coverage C14: the pen in the margin — a pure state machine.

     press on a script line in the margin → drag down → the line grows (whole script lines)
     → release → the size menu opens at the line's end → pick a size (the page calls drawLine)
     drag an existing line's end tick → release → the line ends there (the page calls resizeLine)
     click an existing line → the same size menu (+ Approve, Remove) at that line
     Esc / click away → back to nothing. Esc NEVER makes or removes a line.

   PURE: no React, no DOM, no store. Script lines by id, never by position.
   ═══════════════════════════════════════════════════════════════ */

export type PenState =
    | { kind: 'idle' }
    /** Pressed and dragging a NEW line: from the line pressed to the line under the pointer. */
    | { kind: 'drawing'; from: string; to: string }
    /** Released: the new line waits for its size (nothing saved yet). */
    | { kind: 'menu'; from: string; to: string }
    /** Dragging the end (or, `edge` 'start', the start) tick of an existing line: `start` = the edge that stays put. */
    | { kind: 'resizing'; lineId: string; start: string; to: string; edge?: 'start' | 'end' }
    /** An existing line was clicked: its size menu (+ Approve, Remove). */
    | { kind: 'line-menu'; lineId: string };

export type PenEvent =
    | { type: 'down'; lineId: string }
    | { type: 'move'; lineId: string | null }
    | { type: 'up' }
    | { type: 'tick'; lineId: string; start: string; end: string; edge?: 'start' | 'end' }
    | { type: 'pick-line'; lineId: string }
    | { type: 'escape' }
    | { type: 'away' }
    | { type: 'done' };

export interface PenStep {
    state: PenState;
    /** Set when a release finished a tick drag that moved: the page saves it (resizeLine; `edge` 'start' = the start tick). */
    resize?: { lineId: string; toLineId: string; edge?: 'start' };
}

export const PEN_IDLE: PenState = { kind: 'idle' };

/** One event → the next state (and, for an end-tick release, the resize to save). */
export function penStep(s: PenState, e: PenEvent): PenStep {
    switch (e.type) {
        case 'escape':
        case 'away':
        case 'done':
            return { state: PEN_IDLE };
        case 'down':
            return { state: { kind: 'drawing', from: e.lineId, to: e.lineId } };
        case 'tick':
            // the start tick: the END stays put and the start follows the pointer
            return e.edge === 'start'
                ? { state: { kind: 'resizing', lineId: e.lineId, start: e.end, to: e.start, edge: 'start' } }
                : { state: { kind: 'resizing', lineId: e.lineId, start: e.start, to: e.end } };
        case 'pick-line':
            return { state: { kind: 'line-menu', lineId: e.lineId } };
        case 'move':
            if (!e.lineId) return { state: s };
            if (s.kind === 'drawing') return { state: { ...s, to: e.lineId } };
            if (s.kind === 'resizing') return { state: { ...s, to: e.lineId } };
            return { state: s };
        case 'up':
            if (s.kind === 'drawing') return { state: { kind: 'menu', from: s.from, to: s.to } };
            if (s.kind === 'resizing') return { state: PEN_IDLE, resize: { lineId: s.lineId, toLineId: s.to, ...(s.edge === 'start' ? { edge: 'start' as const } : {}) } };
            return { state: s };
    }
}

/** Is the pointer held down right now (pointer captured, text must not select)? */
export const penHeld = (s: PenState): boolean => s.kind === 'drawing' || s.kind === 'resizing';

/** The rows the pen paints right now (drawing / waiting for a size / resizing), top → bottom. null = none. */
export function penSpan(s: PenState, scriptLineIds: readonly string[]): { from: number; to: number } | null {
    const pair = s.kind === 'drawing' || s.kind === 'menu' ? [s.from, s.to] : s.kind === 'resizing' ? [s.start, s.to] : null;
    if (!pair) return null;
    const a = scriptLineIds.indexOf(pair[0]), b = scriptLineIds.indexOf(pair[1]);
    if (a < 0 || b < 0) return null;
    return { from: Math.min(a, b), to: Math.max(a, b) };
}

/** The script line under the pointer's y (rows top → bottom, screen px). Above the first = the first;
 *  below the last = the last; in a gap = the nearer row. null = no rows. */
export function lineAtY(rows: readonly { id: string; top: number; bottom: number }[], y: number): string | null {
    if (!rows.length) return null;
    let best = rows[0], dist = Infinity;
    for (const r of rows) {
        if (y >= r.top && y < r.bottom) return r.id;
        const d = y < r.top ? r.top - y : y - r.bottom;
        if (d < dist) { dist = d; best = r; }
    }
    return best.id;
}

/** The script row the menu sits under: the END of the painted line, or the clicked line's last row. */
export function penMenuRow(
    s: PenState,
    scriptLineIds: readonly string[],
    lineSpanOf: (lineId: string) => { from: number; to: number } | null,
): number | null {
    if (s.kind === 'menu') return penSpan(s, scriptLineIds)?.to ?? null;
    if (s.kind === 'line-menu') return lineSpanOf(s.lineId)?.to ?? null;
    return null;
}
