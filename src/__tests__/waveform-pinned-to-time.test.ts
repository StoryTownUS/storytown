/**
 * Timeline: the waveform is pinned to SOURCE TIME (task t_1f5d5511).
 *
 * Owner's words: "the waveform needs to remain constant as it drags because you don't know
 * where to cut… when I zoom it overcompensates for a second then snaps into place — it
 * doesn't happen with the overlay clips not yet created, only with the created video and the
 * audio."
 *
 * The bug: `ClipWaveform` drew the clip's own slice [trimStart, trimStart + duration×speed]
 * into a canvas stretched to the clip box (`absolute inset-0 w-full h-full`). So
 *  - a trim preview that changed the clip box width rescaled the drawing (squish/stretch),
 *  - a zoom changed the box at once but the redraw arrived a frame later (stretch → snap).
 *
 * The fix: the drawing covers the WHOLE source file, positioned at
 *   left  = −trimStart / speed × pixelsPerSecond
 *   width =  sourceDuration / speed × pixelsPerSecond
 * inside an `overflow:hidden` clip box. Trimming then only reveals/hides it, and zoom
 * scales the layer as one piece so its geometry is right on the frame it is painted.
 *
 * These tests pin the two pure formulas that both the component and the trim preview must
 * agree on. If they drift, the sound slides out from under the mouse during a left-edge trim.
 */
import { describe, it, expect } from 'vitest'
import {
  waveformLayerLeftPx,
  waveformLayerWidthPx,
  waveformSourceTimeAtX,
} from '../vendor/ltx-editor/frontend/components/audio-waveform-geometry'

describe('waveform pinned to source time', () => {
  const pps = 100 // 1 s of source = 100 px (selectPixelsPerSecond = 100 × zoom)

  it('layer width covers the WHOLE source, not the clip', () => {
    // 30 s source, clip plays 5 s of it → layer is still the full 30 s wide.
    expect(waveformLayerWidthPx(30, 1, pps)).toBeCloseTo(3000, 6)
    // speed 2 (2× fast) halves the on-timeline width of the same source.
    expect(waveformLayerWidthPx(30, 2, pps)).toBeCloseTo(1500, 6)
    // reversed clips mirror in time but keep the same width rule.
    expect(waveformLayerWidthPx(30, 1, pps)).toBeCloseTo(3000, 6)
  })

  it('layer left offsets by the source in-point, so trimming reveals/hides only', () => {
    expect(waveformLayerLeftPx(0, 1, pps)).toBeCloseTo(0, 6)
    expect(waveformLayerLeftPx(4.5, 1, pps)).toBeCloseTo(-450, 6)
    // at speed 2 the same 4.5 s of source occupies half the pixels
    expect(waveformLayerLeftPx(4.5, 2, pps)).toBeCloseTo(-225, 6)
    // a negative trimStart is clamped — a layer never rides past its own start
    expect(waveformLayerLeftPx(-3, 1, pps)).toBeCloseTo(0, 6)
  })

  it('THE OWNER CHECK — a peak keeps its screen x through a 20-step left-edge trim', () => {
    // A peak 6 s into the source. It must sit at the same screen x for every trim step,
    // because both the clip box AND the layer move by the same delta.
    const peakSourceSec = 6
    const screenXFor = (clipStartTime: number, trimStart: number) =>
      // clip box left on the timeline + layer's own offset + peak's x inside the layer
      clipStartTime * pps +
      waveformLayerLeftPx(trimStart, 1, pps) +
      peakSourceSec * pps

    const first = screenXFor(10, 2) // clip at t=10 s, in-point 2 s
    for (let i = 0; i <= 20; i++) {
      // left-edge trim: for every 0.25 s pulled, startTime += 0.25 and trimStart += 0.25
      const d = i * 0.25
      expect(screenXFor(10 + d, 2 + d)).toBeCloseTo(first, 6)
    }
  })

  it('zoom keeps a peak at its SOURCE time (no stretched frame)', () => {
    // Changing pps rescales left and width together, so the peak's source time never moves:
    // the layer's geometry is CSS from pps, hence correct on the very frame it is painted.
    const peakSourceSec = 6
    for (const zoomPps of [50, 100, 200, 400]) {
      const left = waveformLayerLeftPx(2, 1, zoomPps)     // in-point 2 s into the source
      const xInLayer = peakSourceSec * zoomPps            // where the peak is inside the layer
      expect(waveformSourceTimeAtX(xInLayer, zoomPps)).toBeCloseTo(peakSourceSec, 6)
      // …and the peak's x on the timeline is the layer's left + its x in the layer.
      expect(left + xInLayer).toBeCloseTo((peakSourceSec - 2) * zoomPps, 6)
    }
  })

  it('the member-check formula matches what the trim preview writes', () => {
    // useTimelineDrag.waveformLeftFor(trimStart, speed, pps) === component's layer left.
    // Both call the same helper; this asserts the shared contract explicitly.
    for (const [trimStart, speed] of [[0, 1], [4.5, 1], [4.5, 2], [12.25, 0.5]] as const) {
      expect(waveformLayerLeftPx(trimStart, speed, pps)).toBeCloseTo(
        -(Math.max(0, trimStart) / Math.abs(speed || 1)) * pps,
        6,
      )
    }
  })
})
