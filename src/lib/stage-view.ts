/**
 * Image-tool stage view math (Job 35) — zoom + pan, pure.
 *
 * The stage draws the picture layer with `transform: translate(pan.x, pan.y) scale(zoom)` and
 * `transform-origin: center`. All points here are in SCREEN px measured from the stage CENTRE.
 * A screen point p shows picture-layer point q where  p = pan + zoom·q.
 *
 * ONE door: the − / % / + buttons, the mouse wheel and Space+drag all go through these
 * functions (any AD tool that drives the stage view must too).
 */

export interface StageView { zoom: number; pan: { x: number; y: number } }

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 16;
/** The − / + button stops (Photoshop-like): 175% and 400% are real stops. */
export const ZOOM_STOPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 1.75, 2, 3, 4, 5, 6, 8, 12, 16] as const;

export const FIT_VIEW: StageView = { zoom: 1, pan: { x: 0, y: 0 } };

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) throw new Error(`stage zoom must be a number, got ${z}`);
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

/** Next button stop above (dir=+1) or below (dir=-1) the current zoom. */
export function stepZoom(z: number, dir: 1 | -1): number {
  const eps = 1e-6;
  if (dir > 0) return ZOOM_STOPS.find(s => s > z + eps) ?? MAX_ZOOM;
  for (let i = ZOOM_STOPS.length - 1; i >= 0; i--) if (ZOOM_STOPS[i] < z - eps) return ZOOM_STOPS[i];
  return MIN_ZOOM;
}

/** Zoom to `nextZoom` keeping the picture point under `anchor` (screen px from stage centre) still. */
export function zoomAround(view: StageView, nextZoom: number, anchor: { x: number; y: number } = { x: 0, y: 0 }): StageView {
  const z = clampZoom(nextZoom);
  const r = z / view.zoom;
  return {
    zoom: z,
    pan: { x: anchor.x - (anchor.x - view.pan.x) * r, y: anchor.y - (anchor.y - view.pan.y) * r },
  };
}

/** Mouse-wheel zoom factor: smooth, ~10% per notch (deltaY ≈ 100). Up (negative delta) zooms in. */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-px * 0.001);
}

/** Wheel event → new view, zooming around the cursor. `cursor` = screen px from stage centre. */
export function wheelZoom(view: StageView, deltaY: number, cursor: { x: number; y: number }, deltaMode = 0): StageView {
  return zoomAround(view, view.zoom * wheelZoomFactor(deltaY, deltaMode), cursor);
}

/** Drag-pan: the pan at drag start plus how far the pointer moved (1:1 with the hand). */
export function panFrom(start: { x: number; y: number }, from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number } {
  return { x: start.x + (to.x - from.x), y: start.y + (to.y - from.y) };
}

/** Client point → screen px from the centre of a box (the stage's bounding rect). */
export function fromCentre(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }): { x: number; y: number } {
  return { x: clientX - (box.left + box.width / 2), y: clientY - (box.top + box.height / 2) };
}
