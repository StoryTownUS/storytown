import React, { useRef, useEffect, useState, useCallback } from 'react'
import { Music } from 'lucide-react'
import { logger } from '../lib/logger'
import { waveformLayerLeftPx, waveformLayerWidthPx } from './audio-waveform-geometry'

interface AudioClipInfo {
  url: string
  name: string
  startTime: number
  duration: number
}

interface AudioWaveformProps {
  audioClips: AudioClipInfo[]
  currentTime: number
  isPlaying: boolean
}

// Global waveform cache: URL → Float32Array of peak amplitudes (one per pixel-bucket)
export const waveformCache = new Map<string, Float32Array>()
const pendingDecodes = new Set<string>()

// Convert a base64 string to an ArrayBuffer
function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString = atob(base64)
  const bytes = new Uint8Array(binaryString.length)
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  return bytes.buffer
}

// Decode audio file and extract amplitude envelope
export async function computeWaveform(url: string, buckets: number = 800): Promise<Float32Array> {
  if (waveformCache.has(url)) return waveformCache.get(url)!

  if (pendingDecodes.has(url)) {
    while (pendingDecodes.has(url)) {
      await new Promise(r => setTimeout(r, 50))
    }
    if (waveformCache.has(url)) return waveformCache.get(url)!
  }

  pendingDecodes.add(url)
  try {
    let arrayBuffer: ArrayBuffer

    if (url.startsWith('file://') && (window as any).electronAPI?.readLocalFile) {
      const { data } = await (window as any).electronAPI.readLocalFile({ filePath: url })
      arrayBuffer = base64ToArrayBuffer(data)
    } else {
      const response = await fetch(url)
      arrayBuffer = await response.arrayBuffer()
    }

    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)()
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer)
    audioCtx.close()

    const channelData = audioBuffer.getChannelData(0)
    const samplesPerBucket = Math.floor(channelData.length / buckets)
    const peaks = new Float32Array(buckets)

    for (let i = 0; i < buckets; i++) {
      let max = 0
      const start = i * samplesPerBucket
      const end = Math.min(start + samplesPerBucket, channelData.length)
      for (let j = start; j < end; j++) {
        const abs = Math.abs(channelData[j])
        if (abs > max) max = abs
      }
      peaks[i] = max
    }

    waveformCache.set(url, peaks)
    return peaks
  } finally {
    pendingDecodes.delete(url)
  }
}

export function AudioWaveform({ audioClips, currentTime, isPlaying }: AudioWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [waveforms, setWaveforms] = useState<Map<string, Float32Array>>(new Map())
  const animRef = useRef<number>(0)

  // Load waveform data for all clips
  useEffect(() => {
    let cancelled = false
    const loadAll = async () => {
      const newMap = new Map<string, Float32Array>()
      for (const clip of audioClips) {
        if (!clip.url) continue
        try {
          const peaks = await computeWaveform(clip.url)
          if (cancelled) return
          newMap.set(clip.url, peaks)
        } catch (e) {
          logger.warn(`Failed to decode audio waveform: ${clip.url} ${e}`)
        }
      }
      if (!cancelled) setWaveforms(newMap)
    }
    loadAll()
    return () => { cancelled = true }
  }, [audioClips.map(c => c.url).join(',')])

  // Draw waveform on canvas
  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const dpr = window.devicePixelRatio || 1
    const rect = container.getBoundingClientRect()
    const w = rect.width
    const h = rect.height

    canvas.width = w * dpr
    canvas.height = h * dpr
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)

    // Background
    ctx.fillStyle = '#0a0a0a'
    ctx.fillRect(0, 0, w, h)

    // Grid lines (subtle)
    ctx.strokeStyle = 'rgba(255,255,255,0.04)'
    ctx.lineWidth = 1
    const centerY = h / 2
    // Horizontal center line
    ctx.beginPath()
    ctx.moveTo(0, centerY)
    ctx.lineTo(w, centerY)
    ctx.stroke()
    // Quarter lines
    for (const frac of [0.25, 0.75]) {
      ctx.beginPath()
      ctx.moveTo(0, h * frac)
      ctx.lineTo(w, h * frac)
      ctx.stroke()
    }

    if (audioClips.length === 0) return

    // For simplicity, render the first (or longest) audio clip's waveform
    // filling the entire monitor width. If multiple clips, overlay them.
    const maxAmplitude = h * 0.4 // 40% of height above and below center

    for (let ci = 0; ci < audioClips.length; ci++) {
      const clip = audioClips[ci]
      const peaks = waveforms.get(clip.url)
      if (!peaks || peaks.length === 0) continue

      // Map clip's time range to screen
      const clipProgress = (currentTime - clip.startTime) / clip.duration

      // Color: emerald with some alpha for overlapping
      const alpha = audioClips.length > 1 ? 0.6 : 0.9
      const gradient = ctx.createLinearGradient(0, centerY - maxAmplitude, 0, centerY + maxAmplitude)
      gradient.addColorStop(0, `rgba(52, 211, 153, ${alpha})`)   // emerald-400
      gradient.addColorStop(0.5, `rgba(16, 185, 129, ${alpha})`) // emerald-500
      gradient.addColorStop(1, `rgba(52, 211, 153, ${alpha})`)

      // Draw filled waveform (mirrored around center)
      ctx.fillStyle = gradient
      ctx.beginPath()

      // Top half (positive)
      for (let i = 0; i < w; i++) {
        const peakIdx = Math.floor((i / w) * peaks.length)
        const amp = peaks[Math.min(peakIdx, peaks.length - 1)]
        const y = centerY - amp * maxAmplitude
        if (i === 0) ctx.moveTo(i, y)
        else ctx.lineTo(i, y)
      }

      // Bottom half (negative, traced backwards)
      for (let i = w - 1; i >= 0; i--) {
        const peakIdx = Math.floor((i / w) * peaks.length)
        const amp = peaks[Math.min(peakIdx, peaks.length - 1)]
        const y = centerY + amp * maxAmplitude
        ctx.lineTo(i, y)
      }

      ctx.closePath()
      ctx.fill()

      // Played region: brighter overlay
      if (clipProgress > 0 && clipProgress <= 1) {
        const playedX = clipProgress * w
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, 0, playedX, h)
        ctx.clip()

        const brightGradient = ctx.createLinearGradient(0, centerY - maxAmplitude, 0, centerY + maxAmplitude)
        brightGradient.addColorStop(0, 'rgba(52, 211, 153, 0.3)')
        brightGradient.addColorStop(0.5, 'rgba(16, 185, 129, 0.3)')
        brightGradient.addColorStop(1, 'rgba(52, 211, 153, 0.3)')

        ctx.fillStyle = brightGradient
        ctx.beginPath()
        for (let i = 0; i < w; i++) {
          const peakIdx = Math.floor((i / w) * peaks.length)
          const amp = peaks[Math.min(peakIdx, peaks.length - 1)]
          const y = centerY - amp * maxAmplitude
          if (i === 0) ctx.moveTo(i, y)
          else ctx.lineTo(i, y)
        }
        for (let i = w - 1; i >= 0; i--) {
          const peakIdx = Math.floor((i / w) * peaks.length)
          const amp = peaks[Math.min(peakIdx, peaks.length - 1)]
          const y = centerY + amp * maxAmplitude
          ctx.lineTo(i, y)
        }
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }

      // Playhead line
      if (clipProgress >= 0 && clipProgress <= 1) {
        const px = clipProgress * w
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(px, 4)
        ctx.lineTo(px, h - 4)
        ctx.stroke()

        // Small triangle at top
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.moveTo(px, 2)
        ctx.lineTo(px - 4, 8)
        ctx.lineTo(px + 4, 8)
        ctx.closePath()
        ctx.fill()
      }
    }

    // If no waveform data loaded yet, show loading indicator
    if (waveforms.size === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.3)'
      ctx.font = '12px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('Loading waveform...', w / 2, centerY)
    }
  }, [audioClips, currentTime, waveforms])

  // Animate during playback
  useEffect(() => {
    if (isPlaying) {
      const animate = () => {
        draw()
        animRef.current = requestAnimationFrame(animate)
      }
      animRef.current = requestAnimationFrame(animate)
      return () => cancelAnimationFrame(animRef.current)
    } else {
      draw()
    }
  }, [isPlaying, draw])

  // Redraw on resize
  useEffect(() => {
    const observer = new ResizeObserver(() => draw())
    if (containerRef.current) observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [draw])

  return (
    <div ref={containerRef} className="w-full h-full flex flex-col">
      {/* Canvas fills available space */}
      <div className="flex-1 relative min-h-0">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full"
        />
        {/* Small music icon badge */}
        <div className="absolute top-3 left-3 flex items-center gap-2 px-2 py-1 rounded bg-black/60">
          <Music className="h-3 w-3 text-emerald-400" />
          <span className="text-[10px] text-emerald-400 font-medium">Audio</span>
        </div>
      </div>
      {/* Clip names */}
      {audioClips.length > 0 && (
        <div className="flex-shrink-0 px-3 py-1.5 bg-zinc-950 border-t border-zinc-800">
          {audioClips.map((clip, i) => (
            <p key={i} className="text-[10px] text-zinc-500 truncate">
              {clip.name}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

// --- Compact inline waveform for timeline audio clips ---
// Story Town (2026-10-16): the original drew 200 points for the WHOLE file across every clip —
// ~1 point per second on long audio (flat green bars), and a trimmed clip showed the wrong sound
// (the whole file squeezed in). Now: a fixed 100 points per second of source, and the clip draws
// only its own slice [trimStart, trimStart + duration × speed], so the picture matches the sound
// exactly where an editor cuts.

const PEAKS_PER_SECOND = 100
type SourcePeaks = { peaks: Float32Array; seconds: number }
const sourcePeaksCache = new Map<string, Promise<SourcePeaks>>()

function loadSourcePeaks(url: string): Promise<SourcePeaks> {
  let p = sourcePeaksCache.get(url)
  if (!p) {
    p = (async () => {
      let arrayBuffer: ArrayBuffer
      if (url.startsWith('file://') && (window as any).electronAPI?.readLocalFile) {
        const { data } = await (window as any).electronAPI.readLocalFile({ filePath: url })
        arrayBuffer = base64ToArrayBuffer(data)
      } else {
        const response = await fetch(url)
        if (!response.ok) throw new Error(`waveform: ${response.status} ${url.slice(0, 60)}`)
        arrayBuffer = await response.arrayBuffer()
      }
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)()
      try {
        const buf = await audioCtx.decodeAudioData(arrayBuffer)
        const seconds = buf.duration
        const n = Math.max(1, Math.ceil(seconds * PEAKS_PER_SECOND))
        const per = buf.length / n
        const peaks = new Float32Array(n)
        const chans = Array.from({ length: Math.min(buf.numberOfChannels, 2) }, (_, c) => buf.getChannelData(c))
        for (let i = 0; i < n; i++) {
          const start = Math.floor(i * per)
          const end = Math.min(Math.floor((i + 1) * per), buf.length)
          let max = 0
          for (const ch of chans) for (let j = start; j < end; j++) { const v = Math.abs(ch[j]); if (v > max) max = v }
          peaks[i] = max
        }
        return { peaks, seconds }
      } finally {
        audioCtx.close()
      }
    })()
    p.catch(() => sourcePeaksCache.delete(url)) // a failed read may succeed after reconnecting
    sourcePeaksCache.set(url, p)
  }
  return p
}

interface ClipWaveformProps {
  url: string
  className?: string
  color?: string
  /** seconds into the source where the clip starts */
  trimStart?: number
  /** clip length on the timeline, seconds */
  duration?: number
  speed?: number
  reversed?: boolean
  /**
   * Timeline scale. The drawing is PINNED TO SOURCE TIME (task t_1f5d5511): the layer is
   * `sourceDuration / speed × pixelsPerSecond` wide and sits at `−trimStart / speed ×
   * pixelsPerSecond`, so trimming only reveals/hides it and zoom scales it as a whole
   * (shape correct on the same frame) — the peaks never squish/stretch.
   * Omit for a free-standing waveform that fills its box (legacy behavior).
   */
  pixelsPerSecond?: number
  /** Total source length in seconds. Falls back to the decoded duration. */
  sourceDuration?: number
}

// Browsers refuse canvases wider than ~32k px; at high zoom a long clip draws at reduced density.
const MAX_CANVAS_PX = 16384

function ClipWaveformInner({
  url,
  className = '',
  color = 'rgba(52, 211, 153, 0.7)',
  trimStart = 0,
  duration,
  speed = 1,
  reversed = false,
  pixelsPerSecond,
  sourceDuration,
}: ClipWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<SourcePeaks | null>(null)

  useEffect(() => {
    if (!url) return
    let cancelled = false
    loadSourcePeaks(url).then(p => {
      if (!cancelled) setSrc(p)
    }).catch((e) => logger.warn(`Waveform unavailable: ${e}`))
    return () => { cancelled = true }
  }, [url])

  const rate = Math.abs(speed || 1) // legacy (unpinned) slice path only

  // --- Source-time pinning (task t_1f5d5511) ---------------------------------
  // When the caller passes pixelsPerSecond, the drawing covers the WHOLE source file and
  // the clip box merely clips it (overflow:hidden on the parent). Trimming changes only
  // the box + `left`, so the sound stays fixed under the mouse; zoom scales the layer as
  // one piece, so its geometry follows the ruler on the SAME frame (no stretched frame
  // while the canvas re-rasterizes).
  // Geometry lives in audio-waveform-geometry.ts so the trim preview cannot drift from it.
  const pinned = typeof pixelsPerSecond === 'number' && pixelsPerSecond > 0
  const pps = pixelsPerSecond ?? 0
  const layerWidthPx = pinned
    ? waveformLayerWidthPx(sourceDuration ?? src?.seconds ?? duration ?? 0, speed, pps)
    : 0
  const layerLeftPx = pinned ? waveformLayerLeftPx(trimStart, speed, pps) : 0

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container || !src) return

    const rect = container.getBoundingClientRect()
    const w = rect.width
    const h = rect.height
    if (w === 0 || h === 0) return
    const dpr = window.devicePixelRatio || 1
    const scale = Math.min(dpr, MAX_CANVAS_PX / w)

    canvas.width = Math.max(1, Math.floor(w * scale))
    canvas.height = Math.floor(h * dpr)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(scale, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    // The span of SOURCE drawn across this canvas.
    // Pinned: the whole file (0 → src.seconds), so trimming never changes the picture.
    // Legacy: the clip's own slice [trimStart, trimStart + duration × speed].
    const span = pinned ? src.seconds : (duration ?? src.seconds) * rate
    const from = pinned ? 0 : Math.max(0, trimStart)
    const centerY = h / 2
    const maxAmp = h * 0.45
    const cols = Math.max(1, Math.floor(w * scale))
    const step = w / cols
    const ampAt = (col: number) => {
      // peak over the source range covered by this column (no detail lost between columns)
      let t0 = (col / cols) * span, t1 = ((col + 1) / cols) * span
      if (reversed) { const a = span - t1; t1 = span - t0; t0 = a }
      const i0 = Math.floor((from + t0) * PEAKS_PER_SECOND)
      const i1 = Math.max(i0 + 1, Math.ceil((from + t1) * PEAKS_PER_SECOND))
      let m = 0
      for (let i = i0; i < i1 && i < src.peaks.length; i++) if (src.peaks[i] > m) m = src.peaks[i]
      return m
    }
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, centerY)
    const amps = new Float32Array(cols)
    for (let c = 0; c < cols; c++) { amps[c] = ampAt(c); ctx.lineTo(c * step, centerY - amps[c] * maxAmp) }
    for (let c = cols - 1; c >= 0; c--) ctx.lineTo(c * step, centerY + amps[c] * maxAmp)
    ctx.closePath()
    ctx.fill()
  }, [src, color, trimStart, duration, speed, reversed, pinned, rate])

  useEffect(() => {
    draw()
  }, [draw])

  // The canvas re-rasterizes on a frame after the geometry changes (ResizeObserver); until
  // then the browser CSS-scales the last bitmap. That is correct-but-softer for one frame —
  // never a stretched waveform, because the geometry is the layer's, not this canvas's.
  useEffect(() => {
    const observer = new ResizeObserver(() => draw())
    if (containerRef.current) observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [draw])

  // Pinned: the OUTER node is the clip-box-sized window; the INNER node is the source-time
  // layer (its width/left are pure CSS from pixelsPerSecond → correct on the frame we paint).
  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 pointer-events-none ${pinned ? 'overflow-hidden' : ''} ${className}`}
      style={pinned ? { left: `${layerLeftPx}px`, width: `${layerWidthPx}px` } : undefined}
      data-waveform-layer={pinned ? 'source' : undefined}
    >
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
    </div>
  )
}

/**
 * Story Town (timeline feel): the clip waveform must NOT recompute while a trim/drag
 * re-renders the 3.5k-line timeline on every mousemove. The parent re-renders a lot
 * (React re-creates the clip object each tick), so a plain default `React.memo` still
 * compares fresh props — the comparator below is the point: it compares by VALUE, so a
 * new-but-identical clip object is a no-op re-render. The canvas is redrawn only when
 * `draw()`'s own deps change (`url`/`trimStart`/`duration`/`speed`/`reversed`), which is
 * exactly what the waveform picture depends on — a move or an unrelated edit never
 * touches it. `className`/`color` are included so styling still updates.
 */
export const ClipWaveform = React.memo(ClipWaveformInner, (prev, next) =>
  prev.url === next.url &&
  prev.trimStart === next.trimStart &&
  prev.duration === next.duration &&
  prev.speed === next.speed &&
  prev.reversed === next.reversed &&
  prev.pixelsPerSecond === next.pixelsPerSecond &&
  prev.sourceDuration === next.sourceDuration &&
  prev.className === next.className &&
  prev.color === next.color,
)
