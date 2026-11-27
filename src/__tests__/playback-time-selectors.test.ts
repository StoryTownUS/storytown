import { describe, expect, it } from 'vitest'
import {
  selectCurrentTime,
  selectCurrentTimeFreezeWhilePlaying,
  selectIsPlaying,
} from '../vendor/ltx-editor/frontend/views/editor/editor-selectors'
import type { EditorModel } from '../vendor/ltx-editor/frontend/views/editor/editor-state'
import { createInitialEditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state'
import { setCurrentTime } from '../vendor/ltx-editor/frontend/views/editor/editor-actions'
import { createDefaultTimeline } from '../vendor/ltx-editor/frontend/types/project-model'

function stateAt(time: number, isPlaying: boolean) {
  const timeline = createDefaultTimeline('Perf test')
  const editorModel: EditorModel = {
    assets: [],
    bins: {},
    timelines: [timeline],
    activeTimelineId: timeline.id,
  }
  const base = createInitialEditorState(editorModel)
  const withTime = setCurrentTime(base, time)
  return {
    ...withTime,
    session: {
      ...withTime.session,
      transport: { ...withTime.session.transport, isPlaying },
    },
  }
}

describe('playback-time selectors', () => {
  it('returns the live time when paused', () => {
    expect(selectCurrentTimeFreezeWhilePlaying(stateAt(1.5, false))).toBe(1.5)
    expect(selectCurrentTimeFreezeWhilePlaying(stateAt(2.25, false))).toBe(2.25)
  })

  it('matches selectCurrentTime exactly while paused (no visual change)', () => {
    const paused = stateAt(4.125, false)
    expect(selectCurrentTimeFreezeWhilePlaying(paused)).toBe(selectCurrentTime(paused))
  })

  it('is stable while playing, so zustand skips the render', () => {
    // The store time is no longer written 4x/s during playback (usePlaybackEngine
    // keeps it at the play-start value), so this selector — the one the 3,584-line
    // timeline panel subscribes to — returns the SAME number across updates.
    const playing = stateAt(3, true)
    const a = selectCurrentTimeFreezeWhilePlaying(playing)
    const b = selectCurrentTimeFreezeWhilePlaying({
      ...playing,
      session: { ...playing.session, transport: { ...playing.session.transport, currentTime: 3 } },
    })
    expect(a).toBe(b)
    expect(selectIsPlaying(playing)).toBe(true)
  })
})
