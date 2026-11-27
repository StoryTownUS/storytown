/**
 * Send to timeline — the PURE planner (plan approved by the owner, 2026-10-26; job 2 of 7).
 *
 * The gold chain on the canvas is a DRAFT of the editing order; "Send to timeline" turns it into
 * real clips. `planSendToTimeline` decides WHAT lands and WHERE, with NO store, NO DOM and NO
 * vault write — so these tests drive the real function against a real (tiny) EditorState.
 *
 * What is proven here:
 *  - each mode: 'end' / 'insert' / 'overwrite' land where the spec says;
 *  - a shot with a video lands as a VIDEO clip, a picture-only shot lands as a STILL (image);
 *  - a shot with NEITHER (or with no openable URL) is REFUSED by name (never skipped);
 *    an empty list is refused;
 *  - 'insert' pushes every later clip on EVERY track by EXACT seconds and SPLITS a spanning clip
 *    through the editor's own reducer (trims fixed, video+audio halves re-linked), never covered;
 *  - 'overwrite' splits at the block edges and drops ONLY the pieces inside — a 10 s clip
 *    overlapped by 2 s keeps its 8 s; linked sound under a sent video is covered + reported;
 *  - 'end' with a video starts after the batch audio track too (never an overlap);
 *  - asset.path is a session URL, NEVER the mediaKey; every placed asset has a rememberKeys entry;
 *  - clips are identified by shotId/clipId, NEVER by array position.
 */
import { describe, it, expect } from 'vitest'
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state'
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils'
import type { TimelineClip, Track } from '../vendor/ltx-editor/frontend/types/project-model'
import { planSendToTimeline, type SendShot } from '@/components/vpb/ltx/send-to-timeline'

function clip(id: string, type: 'video' | 'audio' | 'image', startTime: number, duration: number, trackIndex: number, extra: Partial<TimelineClip> = {}): TimelineClip {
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

const V1 = track('track-v1', 'video')
const V2 = track('track-v2', 'video', { sourcePatched: false })
const A1 = track('track-a1', 'audio')
const TRACKS = [V1, V2, A1]
const V1_INDEX = 0
const A1_INDEX = 2

const clipsOf = (s: EditorState) => s.editorModel.timelines.find(t => t.id === 'tl-1')!.clips
const byId = (s: EditorState, id: string) => clipsOf(s).find(c => c.id === id)

const videoShot = (shotId: string, label: string, seconds: number): SendShot =>
  ({ shotId, label, durationSeconds: seconds, video: { mediaKey: `mk-video-${shotId}`, url: `blob:http://localhost:3000/v-${shotId}` } })
const stillShot = (shotId: string, label: string, seconds: number): SendShot =>
  ({ shotId, label, durationSeconds: seconds, picture: { mediaKey: `mk-pic-${shotId}`, url: `blob:http://localhost:3000/p-${shotId}` } })

const okPlan = (p: ReturnType<typeof planSendToTimeline>) => {
  if (!p.ok) throw new Error(`expected ok, got refused: ${p.reason}`)
  return p
}

describe('planSendToTimeline — refusals', () => {
  it('refuses an empty list', () => {
    const res = planSendToTimeline(stateWith([], TRACKS), [], 'end', 0)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.reason).toMatch(/nothing to send/i)
  })

  it('refuses a shot with neither picture nor video, and NAMES it', () => {
    const shots: SendShot[] = [
      videoShot('shot-a', 'Shot A', 4),
      { shotId: 'shot-b', label: 'The Empty One', durationSeconds: 3 },
    ]
    const res = planSendToTimeline(stateWith([], TRACKS), shots, 'end', 0)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.reason).toBe("Shot 'The Empty One' has no picture or video yet. Nothing sent.")
  })

  it('sends NOTHING when one shot in the batch has no media (all-or-nothing)', () => {
    const shots: SendShot[] = [
      videoShot('shot-a', 'Shot A', 4),
      { shotId: 'shot-b', label: 'The Empty One', durationSeconds: 3 },
    ]
    const res = planSendToTimeline(stateWith([], TRACKS), shots, 'end', 0)
    expect(res.ok).toBe(false)   // the good shot is NOT silently sent alone
  })

  it('refuses a shot whose media has no openable URL, and NAMES it (never falls back to the key)', () => {
    const shots: SendShot[] = [
      { shotId: 's1', label: 'No Picture', durationSeconds: 3, picture: { mediaKey: 'mk-pic-s1', url: '' } },
    ]
    const res = planSendToTimeline(stateWith([], TRACKS), shots, 'end', 0)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.reason).toBe("Couldn't open the picture for 'No Picture' — nothing sent.")
  })
})

describe("planSendToTimeline — 'end' (default)", () => {
  it('appends after the last clip of V1 and leaves everything else alone', () => {
    const existing = clip('c-x', 'video', 0, 6, V1_INDEX)
    const other = clip('c-y', 'video', 2, 3, 2)
    const state = stateWith([existing, other], TRACKS)

    const plan = okPlan(planSendToTimeline(state, [stillShot('shot-a', 'A', 4)], 'end', 999))
    const placed = plan.placed[0]
    expect(placed.start).toBe(6)                      // right after the 0–6 clip
    expect(plan.covered).toEqual([])                  // 'end' never covers

    // the pre-existing clips are untouched (identity, not position)
    expect(byId(plan.nextState, 'c-x')!.startTime).toBe(0)
    expect(byId(plan.nextState, 'c-y')!.startTime).toBe(2)
    // the playhead (999) is IGNORED in 'end' mode
    expect(byId(plan.nextState, placed.clipId)!.startTime).toBe(6)
  })

  it('lays several shots back to back in the ORDER of the shots array', () => {
    const shots = [stillShot('s1', 'One', 2), stillShot('s2', 'Two', 3), stillShot('s3', 'Three', 4)]
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), shots, 'end', 0))
    expect(plan.placed.map(p => p.shotId)).toEqual(['s1', 's2', 's3'])
    expect(plan.placed.map(p => p.start)).toEqual([0, 2, 5])
  })

  it("with a VIDEO, starts after the audio track too when it is longer than V1 (no overlap)", () => {
    const v1 = clip('c-v1', 'video', 0, 4, V1_INDEX)     // V1 ends at 4
    const a1 = clip('c-a1', 'audio', 0, 9, A1_INDEX)     // A1 ends at 9
    const state = stateWith([v1, a1], TRACKS)

    const plan = okPlan(planSendToTimeline(state, [videoShot('s1', 'One', 3)], 'end', 0))
    expect(plan.placed[0].start).toBe(9)                 // after the FARTHER track
    expect(plan.covered).toEqual([])                     // 'end' never covers
    // the batch audio clip also starts at 9, so nothing overlaps on A1
    const audio = clipsOf(plan.nextState).find(c => c.type === 'audio' && c.startTime === 9)!
    expect(audio.startTime).toBe(9)
  })

  it('a still batch ignores the audio track (a still brings no sound)', () => {
    const v1 = clip('c-v1', 'video', 0, 4, V1_INDEX)
    const a1 = clip('c-a1', 'audio', 0, 9, A1_INDEX)
    const plan = okPlan(planSendToTimeline(stateWith([v1, a1], TRACKS), [stillShot('s1', 'One', 3)], 'end', 0))
    expect(plan.placed[0].start).toBe(4)                 // V1 only — a still has no sound
  })
})

describe('planSendToTimeline — still vs video', () => {
  it('lands a picture-only shot as an IMAGE asset lasting durationSeconds', () => {
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), [stillShot('s1', 'Still', 4.5)], 'end', 0))
    const p = plan.placed[0]
    expect(p.kind).toBe('image')
    const c = byId(plan.nextState, p.clipId)!
    expect(c.type).toBe('image')
    expect(c.duration).toBe(4.5)
    expect(c.asset!.type).toBe('image')
  })

  it('lands a shot with a video as a VIDEO clip and brings a linked audio clip', () => {
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), [videoShot('s1', 'Vid', 5)], 'end', 0))
    const p = plan.placed[0]
    expect(p.kind).toBe('video')
    const v = byId(plan.nextState, p.clipId)!
    expect(v.type).toBe('video')
    const audio = clipsOf(plan.nextState).find(c => c.type === 'audio')!
    expect(audio).toBeDefined()
    expect(audio.startTime).toBe(0)               // mirrors the picture
    expect(audio.duration).toBe(5)
    expect(v.linkedClipIds).toContain(audio.id)   // linked both ways
    expect(audio.linkedClipIds).toContain(v.id)
  })

  it('a picture-only shot lays NO audio clip', () => {
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), [stillShot('s1', 'Still', 4)], 'end', 0))
    expect(clipsOf(plan.nextState).some(c => c.type === 'audio')).toBe(false)
  })

  it('prefers the video when a shot carries BOTH', () => {
    const both: SendShot = {
      shotId: 's1', label: 'Both', durationSeconds: 4,
      video: { mediaKey: 'mk-v', url: 'blob:http://localhost:3000/v' },
      picture: { mediaKey: 'mk-p', url: 'blob:http://localhost:3000/p' },
    }
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), [both], 'end', 0))
    expect(plan.placed[0].kind).toBe('video')
  })
})

describe("planSendToTimeline — 'insert' ripples every later clip", () => {
  it('pushes clips at/after the playhead on ALL tracks by the exact total length', () => {
    const v1 = clip('c-v1', 'video', 4, 3, V1_INDEX)   // starts at/after playhead → moves
    const v2 = clip('c-v2', 'video', 5, 2, 1)          // on ANOTHER track → also moves
    const a1 = clip('c-a1', 'audio', 4, 3, 2)          // audio track → also moves
    const before = clip('c-before', 'video', 0, 2, V1_INDEX) // before playhead → stays
    const state = stateWith([v1, v2, a1, before], TRACKS)

    // 3s of new picture at playhead 4
    const plan = okPlan(planSendToTimeline(state, [stillShot('s1', 'One', 3)], 'insert', 4))
    const total = 3

    expect(byId(plan.nextState, 'c-v1')!.startTime).toBe(4 + total)  // 7
    expect(byId(plan.nextState, 'c-v2')!.startTime).toBe(5 + total)  // 8
    expect(byId(plan.nextState, 'c-a1')!.startTime).toBe(4 + total)  // 7
    expect(byId(plan.nextState, 'c-before')!.startTime).toBe(0)      // unchanged
    expect(plan.placed[0].start).toBe(4)
    expect(plan.covered).toEqual([])                                 // insert never covers
  })

  it('SPLITS a video+linked-audio pair spanning the playhead — halves stay linked, trims fixed, nothing lost', () => {
    const v = clip('c-v', 'video', 0, 10, V1_INDEX, { linkedClipIds: ['c-a'] })
    const a = clip('c-a', 'audio', 0, 10, A1_INDEX, { linkedClipIds: ['c-v'] })
    const state = stateWith([v, a], TRACKS)

    const plan = okPlan(planSendToTimeline(state, [stillShot('s1', 'One', 3)], 'insert', 4))
    const all = clipsOf(plan.nextState)

    // 2 video halves + 2 audio halves
    const vids = all.filter(c => c.type === 'video' && c.assetId === 'asset-c-v')
    const auds = all.filter(c => c.type === 'audio' && c.assetId === 'asset-c-a')
    expect(vids).toHaveLength(2)
    expect(auds).toHaveLength(2)

    // head keeps 0..4, its trimEnd GREW by the cut-off (10 - 4 = 6)
    const vHead = all.find(c => c.id === 'c-v')!
    expect(vHead.startTime).toBe(0)
    expect(vHead.duration).toBe(4)
    expect(vHead.trimEnd).toBe(6)
    // tail starts after the inserted block (4 + 3), is 6 long, its trimStart GREW by 4
    const vTail = vids.find(c => c.id !== 'c-v')!
    expect(vTail.startTime).toBe(4 + 3)
    expect(vTail.duration).toBe(6)
    expect(vTail.trimStart).toBe(4)

    // the halves stayed PAIRED: head↔head, tail↔tail
    const aHead = all.find(c => c.id === 'c-a')!
    const aTail = auds.find(c => c.id !== 'c-a')!
    expect(vHead.linkedClipIds).toContain(aHead.id)
    expect(aHead.linkedClipIds).toContain(vHead.id)
    expect(vTail.linkedClipIds).toContain(aTail.id)
    expect(aTail.linkedClipIds).toContain(vTail.id)

    // nothing lost: the two halves still sum to the original 10
    expect(vHead.duration + vTail.duration).toBe(10)
    expect(aHead.duration + aTail.duration).toBe(10)

    // the split pair is NOT reported as covered
    expect(plan.covered).toEqual([])
  })

  it('numbers ≠ positions: the moved clip is found by ID even when the array order changes', () => {
    const a = clip('c-a', 'video', 10, 2, V1_INDEX)
    const b = clip('c-b', 'video', 12, 2, V1_INDEX)
    const state = stateWith([a, b], TRACKS)
    const plan = okPlan(planSendToTimeline(state, [stillShot('s1', 'One', 1)], 'insert', 0))
    // both moved by 1, still identified by id regardless of their array slot
    expect(byId(plan.nextState, 'c-a')!.startTime).toBe(11)
    expect(byId(plan.nextState, 'c-b')!.startTime).toBe(13)
  })
})

describe("planSendToTimeline — 'overwrite' splits, then drops only what is inside", () => {
  it('a 10 s clip overlapped by 2 s keeps its other 8 s (seconds reported = exactly what is gone)', () => {
    const span = clip('c-span', 'video', 0, 10, V1_INDEX)   // 0..10
    const state = stateWith([span], TRACKS)

    // a 2 s still at 8 → covers 8..10 → 8 s of the clip must SURVIVE
    const plan = okPlan(planSendToTimeline(state, [stillShot('s1', 'One', 2)], 'overwrite', 8))

    // the reported cover is exactly the 2 s that left
    expect(plan.covered).toHaveLength(1)
    expect(plan.covered[0].seconds).toBe(2)
    expect(plan.covered[0].trackIndex).toBe(V1_INDEX)

    // the 8 s survivor is still there (same id, trimmed by the drop)
    const survivor = byId(plan.nextState, 'c-span')!
    expect(survivor).toBeDefined()
    expect(survivor.startTime).toBe(0)
    expect(survivor.duration).toBe(8)
  })

  it('drops a fully-covered clip and keeps an untouched one', () => {
    const c1 = clip('c-1', 'video', 4, 2, V1_INDEX)    // 4..6  fully inside 4..9
    const far = clip('c-far', 'video', 20, 2, V1_INDEX) // untouched
    const state = stateWith([c1, far], TRACKS)

    const plan = okPlan(planSendToTimeline(state, [stillShot('s1', 'One', 5)], 'overwrite', 4))
    expect(plan.covered.map(c => c.clipId)).toEqual(['c-1'])
    expect(plan.covered[0].seconds).toBe(2)
    expect(byId(plan.nextState, 'c-1')).toBeUndefined()   // fully covered → gone
    expect(byId(plan.nextState, 'c-far')).toBeDefined()
  })

  it('covers the linked sound under a sent video and reports it (with its track)', () => {
    // an audio clip on the batch audio track (A1) sits under where the sent video lands
    const a = clip('c-a', 'audio', 4, 6, A1_INDEX)        // 4..10
    const state = stateWith([a], TRACKS)

    // a 5 s VIDEO at 4 → its sound covers A1 4..9; the piece 4..9 is dropped (1 s survives at 9..10)
    const plan = okPlan(planSendToTimeline(state, [videoShot('s1', 'One', 5)], 'overwrite', 4))
    const reported = plan.covered.find(c => c.clipId === 'c-a')
    expect(reported).toBeDefined()
    expect(reported!.trackIndex).toBe(A1_INDEX)
    expect(reported!.seconds).toBe(5)                     // exactly 4..9

    // A1 keeps its 1 s tail (9..10) — never a whole-clip delete for a partial overlap
    const tail = clipsOf(plan.nextState).find(c => c.type === 'audio' && c.assetId === 'asset-c-a')!
    expect(tail.startTime).toBe(9)
    expect(tail.duration).toBe(1)
  })

  it('does NOT ask — it just reports (the caller shows the confirmation)', () => {
    const res = planSendToTimeline(stateWith([clip('c-1', 'video', 0, 3, V1_INDEX)], TRACKS),
      [stillShot('s1', 'One', 2)], 'overwrite', 0)
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.covered).toHaveLength(1)
  })

  it('reports nothing when the block lands on empty track space', () => {
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), [stillShot('s1', 'One', 3)], 'overwrite', 7))
    expect(plan.covered).toEqual([])
    expect(plan.placed[0].start).toBe(7)
  })
})

describe('planSendToTimeline — invariants', () => {
  it('registers each new asset on the editor model (so the clip can play its media)', () => {
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), [stillShot('s1', 'One', 3)], 'end', 0))
    const assetId = byId(plan.nextState, plan.placed[0].clipId)!.assetId!
    expect(plan.nextState.editorModel.assets.some(a => a.id === assetId)).toBe(true)
  })

  it('asset.path is the session URL — NEVER the mediaKey', () => {
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), [stillShot('s1', 'One', 3)], 'end', 0))
    const path = byId(plan.nextState, plan.placed[0].clipId)!.asset!.path
    expect(path).toBe('blob:http://localhost:3000/p-s1')
    expect(path).not.toBe('mk-pic-s1')
    expect(path).not.toMatch(/^mk-/)
  })

  it('rememberKeys has one entry per placed asset (the durability record the caller must keep)', () => {
    const shots = [stillShot('s1', 'One', 3), videoShot('s2', 'Two', 4)]
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), shots, 'end', 0))

    const placedAssetIds = plan.placed.map(p => byId(plan.nextState, p.clipId)!.assetId!)
    for (const assetId of placedAssetIds) {
      expect(plan.rememberKeys.some(r => r.assetId === assetId)).toBe(true)
    }
    // each rememberKey pairs the asset with its shot's durable key
    expect(plan.rememberKeys.find(r => r.mediaKey === 'mk-pic-s1')).toBeDefined()
    expect(plan.rememberKeys.find(r => r.mediaKey === 'mk-video-s2')).toBeDefined()
  })

  it('placed order equals the shots array order, even when the shots are out of time order', () => {
    const shots = [stillShot('s-late', 'Late', 2), stillShot('s-early', 'Early', 2)]
    const plan = okPlan(planSendToTimeline(stateWith([], TRACKS), shots, 'end', 0))
    expect(plan.placed.map(p => p.shotId)).toEqual(['s-late', 's-early'])
  })
})
