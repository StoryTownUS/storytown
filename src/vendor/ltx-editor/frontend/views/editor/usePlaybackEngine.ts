import { useEffect, useLayoutEffect, useRef } from 'react'
import {
  selectActiveTimelineInPoint,
  selectActiveTimelineOutPoint,
  selectIsPlaying,
  selectPlayingInOut,
  selectShuttleSpeed,
  selectTotalDuration,
} from './editor-selectors'
import { useEditorActions, useEditorStore } from './editor-store'

/**
 * Playback-time callback.  Called ONCE per animation frame with the authoritative
 * time, so the things that must move at playback rate can write the DOM directly
 * (playhead `left`, timecode text, ...) without going through the store.
 *
 * House rule: the rAF callback MUST NOT call React setState / store setters — it
 * is it that would make every big consumer of the store re-render per frame.
 */
export type PlaybackTimeSink = (time: number) => void

export interface UsePlaybackEngineParams {
  playbackTimeRef: React.MutableRefObject<number>
  /** Story Town: per-frame playback time taps (playhead, timecodes). */
  timeSinks?: React.MutableRefObject<PlaybackTimeSink[]>
}

export function usePlaybackEngine(params: UsePlaybackEngineParams) {
  const {
    playbackTimeRef,
    timeSinks,
  } = params
  const { setCurrentTime, setPlayingInOut, stopShuttle } = useEditorActions()
  const isPlaying = useEditorStore(selectIsPlaying)
  const shuttleSpeed = useEditorStore(selectShuttleSpeed)
  const playingInOut = useEditorStore(selectPlayingInOut)
  const inPoint = useEditorStore(selectActiveTimelineInPoint)
  const outPoint = useEditorStore(selectActiveTimelineOutPoint)
  const totalDuration = useEditorStore(selectTotalDuration)

  const prevIsPlayingRef = useRef(isPlaying)

  // Flush transport time immediately when playback stops to avoid a one-frame
  // visual jump where paused UI reads stale currentTime before effect cleanup runs.
  useLayoutEffect(() => {
    const wasPlaying = prevIsPlayingRef.current
    prevIsPlayingRef.current = isPlaying
    if (wasPlaying && !isPlaying) {
      setCurrentTime(playbackTimeRef.current)
    }
  }, [isPlaying, playbackTimeRef, setCurrentTime])

  useEffect(() => {
    if (!isPlaying) return

    const effectiveSpeed = shuttleSpeed !== 0 ? shuttleSpeed : 1
    let lastTimestamp: number | null = null
    let animFrameId = 0

    const tick = (timestamp: number) => {
      if (lastTimestamp === null) {
        lastTimestamp = timestamp
      }

      const deltaMs = timestamp - lastTimestamp
      lastTimestamp = timestamp
      const deltaSec = (deltaMs / 1000) * effectiveSpeed

      let next = playbackTimeRef.current + deltaSec
      let stopped = false

      if (playingInOut && inPoint !== null && outPoint !== null) {
        const loopStart = Math.min(inPoint, outPoint)
        const loopEnd = Math.max(inPoint, outPoint)
        if (next >= loopEnd) next = loopStart
        else if (next <= loopStart) next = loopEnd
      } else {
        if (next >= totalDuration) {
          next = 0
          stopped = true
        } else if (next < 0) {
          next = 0
          stopped = true
        }
      }

      playbackTimeRef.current = next

      // Story Town: the DOM is moved from here, once per frame, WITHOUT touching
      // React state (playhead `left`, monitor + timeline timecodes, the monitor's
      // frames).  The store used to be written every STATE_UPDATE_INTERVAL_MS
      // instead, which re-rendered the whole 3,584-line timeline 4x/s (~25 fps,
      // 60-85 ms long tasks).  Never put a setState in this loop.
      for (const sink of timeSinks?.current ?? []) sink(next)

      if (stopped) {
        stopShuttle()
        setCurrentTime(next)
        return
      }

      animFrameId = requestAnimationFrame(tick)
    }

    animFrameId = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(animFrameId)
      // Land the exact final time in the store when playback stops (and on
      // unmount) — the sinks have no React state to flush.
      setCurrentTime(playbackTimeRef.current)
    }
  }, [
    isPlaying,
    shuttleSpeed,
    playingInOut,
    inPoint,
    outPoint,
    totalDuration,
    playbackTimeRef,
    setCurrentTime,
    stopShuttle,
    timeSinks,
  ])

  useEffect(() => {
    if (!isPlaying && playingInOut) {
      setPlayingInOut(false)
    }
  }, [isPlaying, playingInOut, setPlayingInOut])
}
