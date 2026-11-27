/**
 * A NEW TAKE brings its sound onto the timeline (task t_4c1ad90d, 2026-10-22).
 *
 * Live proof: in Klotho First, shot seg-mvjkoud9-yt186t, pressing "New take · MiniMax H3 Max"
 * produced a take whose FILE has sound and whose card plays it — but no sound clip appeared
 * under the shot. The first-take path (insertGeneratedGapAsset → createAudio) was fine; the
 * new-take path never laid one.
 *
 * The ONE door is addLinkedSoundClip(state, videoClipId): pick a sound track that is FREE over
 * the shot's stretch (never on top of the director's music; none free → a new sound track),
 * push a linked audio clip that mirrors the picture (same asset/stretch/trim/speed/takeIndex)
 * and link BOTH ways through linkedClipIds.
 *
 * These tests exercise the real reducer, with a real (tiny) EditorState.
 */
import { describe, it, expect } from 'vitest'
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state'
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils'
import { addLinkedSoundClip } from '../vendor/ltx-editor/frontend/views/editor/editor-actions'
import type { TimelineClip, Track } from '../vendor/ltx-editor/frontend/types/project-model'

function clip(id: string, type: 'video' | 'audio', startTime: number, duration: number, trackIndex: number, extra: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id, assetId: `asset-${id}`, type, startTime, duration,
    trimStart: 0, trimEnd: 0, speed: 1, trackIndex,
    ...extra,
  } as unknown as TimelineClip
}

function track(id: string, kind: 'video' | 'audio', extra: Partial<Track> = {}): Track {
  return { id, name: id, muted: false, locked: false, sourcePatched: true, kind, ...extra } as Track
}

function stateWith(clips: TimelineClip[], tracks: Track[]): EditorState {
  return createInitialEditorState({
    assets: [],
    bins: {},
    timelines: [{ id: 'tl-1', name: 'Timeline', createdAt: 0, tracks, clips, subtitles: [] }],
    activeTimelineId: 'tl-1',
  } as unknown as EditorState['editorModel'], { ...DEFAULT_LAYOUT })
}

const clipsOf = (s: EditorState) => s.editorModel.timelines.find(t => t.id === 'tl-1')!.clips
const byId = (s: EditorState, id: string) => clipsOf(s).find(c => c.id === id)

const V_TRACK = track('track-v1', 'video')
const A_FREE = track('track-a1', 'audio')                              // free sound track
const A_PATCHED = track('track-a2', 'audio', { sourcePatched: false }) // a track the patch owns — not ours
const A_LOCKED = track('track-a3', 'audio', { locked: true })

describe('addLinkedSoundClip', () => {
    it('lays a sound clip on the free sound track, at the shot\'s own stretch', () => {
        const shot = clip('c-shot', 'video', 4, 6, 0)
        const next = addLinkedSoundClip(stateWith([shot], [V_TRACK, A_FREE]), 'c-shot')

        const sound = clipsOf(next).find(c => c.type === 'audio')!
        expect(sound).toBeDefined()
        expect(sound.trackIndex).toBe(1)              // the free sound track, index preserved
        expect(sound.startTime).toBe(4)
        expect(sound.duration).toBe(6)
        expect(sound.assetId).toBe(shot.assetId)      // reads the SAME file, so the take's sound plays
    })

    it('links BOTH ways through linkedClipIds', () => {
        const next = addLinkedSoundClip(stateWith([clip('c-shot', 'video', 0, 5, 0)], [V_TRACK, A_FREE]), 'c-shot')
        const shot = byId(next, 'c-shot')!
        const sound = clipsOf(next).find(c => c.type === 'audio')!

        expect(shot.linkedClipIds).toContain(sound.id)
        expect(sound.linkedClipIds).toContain('c-shot')
    })

    it('mirrors the picture\'s takeIndex so the sound follows the take', () => {
        const shot = clip('c-shot', 'video', 0, 5, 0, { takeIndex: 3 })
        const next = addLinkedSoundClip(stateWith([shot], [V_TRACK, A_FREE]), 'c-shot')
        expect(clipsOf(next).find(c => c.type === 'audio')!.takeIndex).toBe(3)
    })

    it('never lands on top of sound already on a track over that stretch', () => {
        const shot = clip('c-shot', 'video', 0, 5, 0)
        const music = clip('c-music', 'audio', 0, 5, 1)          // the director's music, same stretch
        const a2 = track('track-a2', 'audio', { sourcePatched: true })
        const next = addLinkedSoundClip(stateWith([shot, music], [V_TRACK, A_FREE, a2]), 'c-shot')

        const sound = clipsOf(next).find(c => c.type === 'audio' && c.id !== 'c-music')!
        expect(sound.trackIndex).not.toBe(1)                      // not on the music's track…
        expect(sound.trackIndex).toBe(2)                         // …the next free one
        expect(byId(next, 'c-music')!.trackIndex).toBe(1)        // the music did not move
    })

    it('adds a new sound track when no sound track is free over the stretch', () => {
        const shot = clip('c-shot', 'video', 0, 5, 0)
        const music = clip('c-music', 'audio', 0, 5, 1)
        const next = addLinkedSoundClip(stateWith([shot, music], [V_TRACK, A_FREE]), 'c-shot')

        const tracks = next.editorModel.timelines.find(t => t.id === 'tl-1')!.tracks
        expect(tracks.length).toBe(3)                            // V1, A1(full) + a brand-new sound track
        expect(tracks[2].kind).toBe('audio')
        expect(clipsOf(next).find(c => c.type === 'audio' && c.id !== 'c-music')!.trackIndex).toBe(2)
    })

    it('skips locked and patched-off sound tracks', () => {
        const shot = clip('c-shot', 'video', 0, 5, 0)
        const next = addLinkedSoundClip(stateWith([shot], [V_TRACK, A_LOCKED, A_PATCHED, A_FREE]), 'c-shot')
        expect(clipsOf(next).find(c => c.type === 'audio')!.trackIndex).toBe(3)  // the only usable one
    })

    it('does nothing when the shot already has a linked sound clip (never doubles up)', () => {
        const shot = clip('c-shot', 'video', 0, 5, 0, { linkedClipIds: ['c-snd'] })
        const snd = clip('c-snd', 'audio', 0, 5, 1, { linkedClipIds: ['c-shot'] })
        const next = addLinkedSoundClip(stateWith([shot, snd], [V_TRACK, A_FREE]), 'c-shot')

        expect(clipsOf(next).filter(c => c.type === 'audio').length).toBe(1)
        expect(byId(next, 'c-snd')).toEqual(snd)                 // untouched
    })

    it('does nothing when the video clip is not on the timeline', () => {
        const base = stateWith([clip('c-other', 'video', 0, 5, 0)], [V_TRACK, A_FREE])
        expect(addLinkedSoundClip(base, 'c-missing')).toBe(base)
    })
})
