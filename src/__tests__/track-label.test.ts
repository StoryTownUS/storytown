import { describe, expect, it } from 'vitest'
import type { Track } from '../vendor/ltx-editor/frontend/types/project-model'
import { trackLabel } from '../vendor/ltx-editor/frontend/views/editor/track-label'

function track(partial: Partial<Track> & { name: string; id?: string }): Track {
  const { id, ...rest } = partial
  return { id: id ?? partial.name, muted: false, locked: false, ...rest } as Track
}

describe('trackLabel', () => {
  it('shows Storyline for the first video track named V1', () => {
    const tracks = [track({ name: 'V1', kind: 'video' }), track({ name: 'V2', kind: 'video' })]
    expect(trackLabel(tracks[0], tracks)).toBe('Storyline')
  })

  it('keeps V2 as V2', () => {
    const tracks = [track({ name: 'V1', kind: 'video' }), track({ name: 'V2', kind: 'video' })]
    expect(trackLabel(tracks[1], tracks)).toBe('V2')
  })

  it('keeps A1 as A1', () => {
    const tracks = [track({ name: 'V1', kind: 'video' }), track({ name: 'A1', kind: 'audio' })]
    expect(trackLabel(tracks[1], tracks)).toBe('A1')
  })

  it('an audio track listed first still gives the first VIDEO track Storyline', () => {
    const tracks = [
      track({ name: 'A1', kind: 'audio' }),
      track({ name: 'V1', kind: 'video' }),
      track({ name: 'V2', kind: 'video' }),
    ]
    expect(trackLabel(tracks[0], tracks)).toBe('A1')
    expect(trackLabel(tracks[1], tracks)).toBe('Storyline')
    expect(trackLabel(tracks[2], tracks)).toBe('V2')
  })

  it('a user-renamed first video track keeps its name', () => {
    const tracks = [track({ name: 'Hero cam', kind: 'video' }), track({ name: 'V2', kind: 'video' })]
    expect(trackLabel(tracks[0], tracks)).toBe('Hero cam')
  })

  it('never mutates the stored track name', () => {
    const first = track({ name: 'V1', kind: 'video' })
    const tracks = [first, track({ name: 'V2', kind: 'video' })]
    trackLabel(first, tracks)
    expect(first.name).toBe('V1')
    expect(tracks[0].name).toBe('V1')
  })
})
