import { describe, it, expect } from 'vitest';
import { clampZoom, stepZoom, zoomAround, wheelZoom, wheelZoomFactor, panFrom, fromCentre, FIT_VIEW, MAX_ZOOM, MIN_ZOOM, type StageView } from '@/lib/stage-view';

/** Screen point (from stage centre) of picture-layer point q under a view. */
const screenOf = (v: StageView, q: { x: number; y: number }) => ({ x: v.pan.x + v.zoom * q.x, y: v.pan.y + v.zoom * q.y });
const layerOf = (v: StageView, p: { x: number; y: number }) => ({ x: (p.x - v.pan.x) / v.zoom, y: (p.y - v.pan.y) / v.zoom });

describe('stage-view (Job 35 zoom/pan math)', () => {
  it('the buttons step through real stops incl. 175% and 400%', () => {
    let z = 1;
    const seen: number[] = [];
    for (let i = 0; i < 7; i++) { z = stepZoom(z, 1); seen.push(z); }
    expect(seen).toEqual([1.25, 1.5, 1.75, 2, 3, 4, 5]);
    expect(stepZoom(4, -1)).toBe(3);
    expect(stepZoom(1.8, -1)).toBe(1.75); // off-stop (after wheel) → nearest stop below
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });

  it('clamps and refuses NaN loudly', () => {
    expect(clampZoom(100)).toBe(MAX_ZOOM);
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(() => clampZoom(Number.NaN)).toThrow(/stage zoom/);
  });

  it('zoomAround keeps the picture point under the anchor still', () => {
    const v0: StageView = { zoom: 1.5, pan: { x: 40, y: -25 } };
    const anchor = { x: 120, y: -60 };
    const q = layerOf(v0, anchor);
    const v1 = zoomAround(v0, 4, anchor);
    expect(v1.zoom).toBe(4);
    const p = screenOf(v1, q);
    expect(p.x).toBeCloseTo(anchor.x, 9);
    expect(p.y).toBeCloseTo(anchor.y, 9);
  });

  it('zoom about the centre (buttons) scales the pan, so the middle stays the middle', () => {
    const v = zoomAround({ zoom: 2, pan: { x: 10, y: 20 } }, 4);
    expect(v.pan).toEqual({ x: 20, y: 40 });
    expect(zoomAround(FIT_VIEW, 4)).toEqual({ zoom: 4, pan: { x: 0, y: 0 } });
  });

  it('wheel: up zooms in around the cursor, down zooms out; line mode is scaled', () => {
    const cursor = { x: -200, y: 80 };
    const inV = wheelZoom(FIT_VIEW, -100, cursor);
    expect(inV.zoom).toBeGreaterThan(1);
    const q = layerOf(FIT_VIEW, cursor);
    const p = screenOf(inV, q);
    expect(p.x).toBeCloseTo(cursor.x, 9);
    expect(p.y).toBeCloseTo(cursor.y, 9);
    expect(wheelZoom(FIT_VIEW, 100, cursor).zoom).toBeLessThan(1);
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(wheelZoomFactor(-48, 0), 12);
    // Many notches never escape the limits.
    let v = FIT_VIEW;
    for (let i = 0; i < 200; i++) v = wheelZoom(v, -100, cursor);
    expect(v.zoom).toBe(MAX_ZOOM);
  });

  it('space-drag pan moves 1:1 with the hand from the drag-start pan', () => {
    expect(panFrom({ x: 30, y: -10 }, { x: 500, y: 300 }, { x: 420, y: 360 })).toEqual({ x: -50, y: 50 });
  });

  it('fromCentre measures from the middle of the stage box', () => {
    expect(fromCentre(150, 120, { left: 100, top: 100, width: 200, height: 100 })).toEqual({ x: -50, y: -30 });
  });
});
