/**
 * "Send to timeline" — THE DOOR (t_ef5e877f, 2026-10-26).
 *
 * The planner (`planSendToTimeline`) was built with 24 passing tests and had ZERO callers: no
 * button, no menu, no AD tool imported it. This file proves the missing half — the ONE function
 * every door calls (`sendShotsToTimeline` in `ltx/send-to-timeline-door.ts`, reached at runtime
 * through `getShotTimelineSender()`):
 *
 *   - it APPLIES the plan: the shots become real clips on V1 (pictures as stills, videos as video);
 *   - it is ONE history step: one Ctrl+Z takes the WHOLE send back (no half-sent timeline);
 *   - a REFUSAL surfaces: the planner's sentence is passed through, and NOTHING is written;
 *   - an Overwrite ASKS FIRST (Story Town's own box, the "This will cover N clips (X s)" sentence)
 *     and a Cancel writes nothing — not one edit;
 *   - an Overwrite re-plans after the answer, so the write lands against the timeline as it is
 *     THEN (the user may have moved a clip while the box was up);
 *   - durability: every placed asset gets its vault MediaKey recorded BEFORE the write (house law:
 *     `asset.path` stays a session URL, the key never goes in `path`).
 *
 * The store is the REAL editor store (`createEditorStore`), so the "one step" claim is checked on
 * the real undo stack, not on a mock's call count. The write goes through the editor's own
 * `loadEditorDocument` reducer — the same one the bridge calls.
 */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const SRC = join(__dirname, '..')
import { createEditorStore } from '../vendor/ltx-editor/frontend/views/editor/editor-store'
import {
  createInitialEditorState,
  type EditorState,
} from '../vendor/ltx-editor/frontend/views/editor/editor-state'
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils'
import { loadEditorDocument, undo } from '../vendor/ltx-editor/frontend/views/editor/editor-actions'
import type { TimelineClip, Track } from '../vendor/ltx-editor/frontend/types/project-model'
import {
  sendShotsToTimeline,
  coverWarning,
  type SendTimelineDeps,
} from '@/components/vpb/ltx/send-to-timeline-door'
import type { SendShot } from '@/components/vpb/ltx/send-to-timeline'

/* ── a real (tiny) editor timeline ─────────────────────────────────────────────────────────── */

function clip(id: string, type: 'video' | 'audio' | 'image', startTime: number, duration: number, trackIndex: number): TimelineClip {
  return {
    id, assetId: `asset-${id}`, type, startTime, duration,
    trimStart: 0, trimEnd: 0, speed: 1, trackIndex,
  } as unknown as TimelineClip
}

function track(id: string, kind: 'video' | 'audio'): Track {
  return { id, name: id, muted: false, locked: false, sourcePatched: true, kind } as Track
}

const TRACKS = [track('track-v1', 'video'), track('track-a1', 'audio')]

function modelWith(clips: TimelineClip[]) {
  return {
    assets: [],
    bins: {},
    timelines: [{ id: 'tl-1', name: 'Timeline', createdAt: 0, tracks: TRACKS, clips, subtitles: [] }],
    activeTimelineId: 'tl-1',
  } as unknown as EditorState['editorModel']
}

/** A real editor store on a real (tiny) timeline. */
function newStore(clips: TimelineClip[] = [], playheadSec = 0) {
  const store = createEditorStore(createInitialEditorState(modelWith(clips), { ...DEFAULT_LAYOUT }))
  store.getState().setStateWithoutHistory((prev) => ({ ...prev, session: { ...prev.session, transport: { ...prev.session.transport, currentTime: playheadSec } } }))
  return store
}

const clipsOf = (s: EditorState) => s.editorModel.timelines.find(t => t.id === 'tl-1')!.clips

/* ── shots the way the bridge hands them in ────────────────────────────────────────────────── */

const videoShot = (shotId: string, label: string, seconds: number): SendShot =>
  ({ shotId, label, durationSeconds: seconds, video: { mediaKey: `mk-video-${shotId}`, url: `blob:http://localhost:3000/v-${shotId}` } })
const stillShot = (shotId: string, label: string, seconds: number): SendShot =>
  ({ shotId, label, durationSeconds: seconds, picture: { mediaKey: `mk-pic-${shotId}`, url: `blob:http://localhost:3000/p-${shotId}` } })

/**
 * The bridge's dependency bag, faked: the write is the REAL `loadEditorDocument` through the REAL
 * store (so one undo step is proven on the real stack), durability is a spy.
 */
function deps(store: ReturnType<typeof newStore>, shots: SendShot[], ask?: SendTimelineDeps['ask']) {
  const remembered: Array<{ assetId: string; mediaKey: string }> = []
  const d: SendTimelineDeps & { remembered: typeof remembered } = {
    getState: () => store.getState().state,
    playhead: () => store.getState().state.session.transport.currentTime ?? 0,
    readShots: () => shots,
    apply: (next) => store.getState().setStateWithHistory((prev) => loadEditorDocument(prev, next.editorModel)),
    remember: (pairs) => { remembered.push(...pairs) },
    remembered,
    ...(ask ? { ask } : {}),
  }
  return d
}

const undoDepth = (store: ReturnType<typeof newStore>) => store.getState().state.history.undoStack.length

/* ═══════════════════════════════════════════════════════════════════════════════════════════ */

describe('sendShotsToTimeline — the door applies the plan', () => {
  it('lands a picture-only shot as a STILL clip, on V1, and reports it by shot id', async () => {
    const store = newStore()
    const d = deps(store, [stillShot('shot-a', 'A', 4)])

    const r = await sendShotsToTimeline(['shot-a'], 'end', d)

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.placed).toHaveLength(1)
    expect(r.placed[0]).toMatchObject({ shotId: 'shot-a', kind: 'image', start: 0 })
    const landed = clipsOf(store.getState().state).find(c => c.id === r.placed[0].clipId)
    expect(landed).toBeDefined()
    expect(landed!.type).toBe('image')
    expect(landed!.duration).toBe(4)
    expect(landed!.trackIndex).toBe(0)
  })

  it('lands a made shot as a VIDEO clip and appends it after the last V1 clip', async () => {
    const store = newStore([clip('c-x', 'video', 0, 6, 0)])
    const d = deps(store, [videoShot('shot-a', 'A', 3)])

    const r = await sendShotsToTimeline(['shot-a'], 'end', d)

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.placed[0].start).toBe(6)   // after the last V1 clip — never on top of it
    const landed = clipsOf(store.getState().state).find(c => c.id === r.placed[0].clipId)
    expect(landed!.type).toBe('video')
    expect(clipsOf(store.getState().state).find(c => c.id === 'c-x')!.startTime).toBe(0)   // nothing moved
  })

  it('sends a WHOLE selection in order, back to back (identity by id, never array position)', async () => {
    const store = newStore()
    const d = deps(store, [stillShot('shot-a', 'A', 2), stillShot('shot-b', 'B', 3)])

    const r = await sendShotsToTimeline(['shot-a', 'shot-b'], 'end', d)

    expect(r.ok).toBe(true)
    if (!r.ok) return
    const a = r.placed.find(p => p.shotId === 'shot-a')!
    const b = r.placed.find(p => p.shotId === 'shot-b')!
    expect(a.start).toBe(0)
    expect(b.start).toBe(2)      // the second shot starts where the first ended
  })

  it('records the vault MediaKey for every placed asset (never a key in asset.path)', async () => {
    const store = newStore()
    const d = deps(store, [stillShot('shot-a', 'A', 4)])

    const r = await sendShotsToTimeline(['shot-a'], 'end', d)
    expect(r.ok).toBe(true)
    if (!r.ok) return

    expect(d.remembered).toEqual([{ assetId: expect.any(String), mediaKey: 'mk-pic-shot-a' }])
    const landed = clipsOf(store.getState().state).find(c => c.id === r.placed[0].clipId)!
    expect(landed.asset!.path).toBe('blob:http://localhost:3000/p-shot-a')   // a session URL
    expect(landed.asset!.path).not.toContain('mk-pic-')                      // never the durable key
  })
})

describe('sendShotsToTimeline — ONE history step (one Ctrl+Z)', () => {
  it('pushes exactly ONE undo step for a two-shot send, and undo takes it ALL back', async () => {
    const store = newStore([clip('c-x', 'video', 0, 6, 0)])
    const before = clipsOf(store.getState().state).length
    expect(undoDepth(store)).toBe(0)

    const r = await sendShotsToTimeline(['shot-a', 'shot-b'], 'end', deps(store, [stillShot('shot-a', 'A', 2), stillShot('shot-b', 'B', 2)]))
    expect(r.ok).toBe(true)

    expect(undoDepth(store)).toBe(1)                                    // ONE step, not one per clip
    expect(clipsOf(store.getState().state)).toHaveLength(before + 2)

    // One Ctrl+Z restores the cut exactly.
    store.getState().setStateWithoutHistory((prev) => undo(prev))
    expect(clipsOf(store.getState().state)).toHaveLength(before)
    expect(clipsOf(store.getState().state).every(c => c.id === 'c-x')).toBe(true)
  })

  it('pushes NO step when the send is refused (a refusal never costs an undo)', async () => {
    const store = newStore()
    const r = await sendShotsToTimeline(['shot-a'], 'end', deps(store, [{ shotId: 'shot-a', label: 'Empty', durationSeconds: 3 }]))
    expect(r.ok).toBe(false)
    expect(undoDepth(store)).toBe(0)
    expect(clipsOf(store.getState().state)).toHaveLength(0)
  })
})

describe('sendShotsToTimeline — refusals surface, loudly', () => {
  it('passes the planner’s sentence through for a shot with no picture or video', async () => {
    const store = newStore()
    const r = await sendShotsToTimeline(
      ['shot-good', 'shot-empty'],
      'end',
      deps(store, [videoShot('shot-good', 'Good One', 3), { shotId: 'shot-empty', label: 'The Empty One', durationSeconds: 3 }]),
    )
    expect(r).toEqual({ ok: false, reason: "Shot 'The Empty One' has no picture or video yet. Nothing sent." })
    expect(clipsOf(store.getState().state)).toHaveLength(0)   // all-or-nothing: the good shot is NOT sent alone
  })

  it('refuses an empty selection in plain words', async () => {
    const store = newStore()
    const r = await sendShotsToTimeline([], 'end', deps(store, []))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/nothing to send/i)
  })

  it('refuses a shot id that no longer exists (never a silent drop)', async () => {
    const store = newStore()
    const r = await sendShotsToTimeline(['shot-gone'], 'end', deps(store, []))   // the reader returns nothing for it
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/shot-gone/)
    expect(undoDepth(store)).toBe(0)
  })

  it('refuses an unreadable shot in the reader’s own words (never a crash, never a silent pass)', async () => {
    const store = newStore()
    const d = deps(store, [])
    d.readShots = () => { throw new Error('Shot "shot-a" is no longer on the canvas — nothing sent.') }
    const r = await sendShotsToTimeline(['shot-a'], 'end', d)
    expect(r).toEqual({ ok: false, reason: 'Shot "shot-a" is no longer on the canvas — nothing sent.' })
  })
})

describe("sendShotsToTimeline — Overwrite ASKS before it covers anything", () => {
  /** A 4 s still landing at the playhead, over a 10 s clip that sits at 3 s..13 s. */
  const scene = () => newStore([clip('c-long', 'video', 3, 10, 0)], 4)

  it('writes the “This will cover 1 clip (4 s)” sentence and waits for the answer', async () => {
    const store = scene()
    const ask = vi.fn(async () => false)
    const r = await sendShotsToTimeline(['shot-a'], 'overwrite', deps(store, [stillShot('shot-a', 'A', 4)], ask))

    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0][0]).toBe('This will cover 1 clip (4 s).')
    expect(ask.mock.calls[0][1]).toBe('Cover')          // a VERB button, and dangerously styled upstream
    expect(r).toEqual({ ok: false, reason: 'Nothing was sent — you cancelled.' })
    expect(undoDepth(store)).toBe(0)                    // Cancel = not ONE edit
    expect(clipsOf(store.getState().state)).toHaveLength(1)
  })

  it('covers only the piece inside the block on an explicit yes (the rest of the clip survives)', async () => {
    const store = scene()
    const r = await sendShotsToTimeline(['shot-a'], 'overwrite', deps(store, [stillShot('shot-a', 'A', 4)], async () => true))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    // The covered piece is the SPLIT piece (a NEW clip id — the editor's own splitter names it),
    // so identity is asserted through what it is: 4 s, on V1. Never the old whole-clip id.
    expect(r.covered).toHaveLength(1)
    expect(r.covered[0]).toMatchObject({ seconds: 4, trackIndex: 0 })
    expect(r.covered[0].clipId).not.toBe('c-long')

    const remaining = clipsOf(store.getState().state)
    // The old clip was split at 4 s and 8 s: the 3..4 s head and the 8..13 s tail stay.
    const oldSeconds = remaining
      .filter(c => c.id !== r.placed[0].clipId)
      .reduce((n, c) => n + c.duration, 0)
    expect(oldSeconds).toBeCloseTo(6, 6)     // 1 s head + 5 s tail — a 4 s cover, never a 10 s loss
    expect(remaining.every(c => c.assetId === 'asset-c-long' || c.id === r.placed[0].clipId)).toBe(true)
  })

  it('does NOT ask when the Overwrite would cover nothing', async () => {
    const store = newStore([], 0)
    const ask = vi.fn(async () => true)
    const r = await sendShotsToTimeline(['shot-a'], 'overwrite', deps(store, [stillShot('shot-a', 'A', 4)], ask))
    expect(ask).not.toHaveBeenCalled()
    expect(r.ok).toBe(true)
  })

  it('re-plans AFTER the answer, so the write lands against the timeline as it is THEN', async () => {
    const store = scene()
    // The user drags the long clip away while the box is up (4 s → 40 s) — nothing is under the
    // block any more, so the send must NOT report a cover it did not do.
    const ask = vi.fn(async () => {
      store.getState().setStateWithoutHistory((prev) => ({
        ...prev,
        editorModel: {
          ...prev.editorModel,
          timelines: prev.editorModel.timelines.map(tl => tl.id === 'tl-1'
            ? { ...tl, clips: tl.clips.map(c => c.id === 'c-long' ? { ...c, startTime: 40 } : c) }
            : tl),
        },
      }))
      return true
    })

    const r = await sendShotsToTimeline(['shot-a'], 'overwrite', deps(store, [stillShot('shot-a', 'A', 4)], ask))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.covered).toHaveLength(0)                          // nothing was covered — the clip had moved
    const long = clipsOf(store.getState().state).find(c => c.id === 'c-long')!
    expect(long.startTime).toBe(40)
    expect(long.duration).toBe(10)                             // untouched, never split on a stale plan
  })
})

/* ── the doors are WIRED (the bug this card fixes was a built-but-unconnected planner) ─────── */

describe('send-to-timeline — ONE ACTION, THREE DOORS (no door may silently lose its wire)', () => {
  const read = (p: string) => readFileSync(join(SRC, p), 'utf8')

  it('the shot card menu exposes “Send to timeline” through a door', () => {
    const menu = read('components/vpb/GraphContextMenu.tsx')
    expect(menu).toContain('onSendToTimeline')
    expect(menu).toContain('Send to timeline')
  })

  it('the canvas keeps BOTH canvas doors on the same door: menu handler + selection button', () => {
    const graph = read('components/vpb/MuybridgeNodeGraph.tsx')
    expect(graph).toContain('getShotTimelineSender');        // the ONE door (never a local copy)
    expect(graph).toContain('handleSendToTimeline');         // the card menu
    expect(graph).toContain('handleSendSelectionToTimeline');// the toolbar selection button
    expect(graph).toContain("'send-to-timeline'");           // the toolbar button's command
  })

  it('the LTX bridge owns the ONE body, and it applies through the editor store', () => {
    const bridge = read('components/vpb/ltx/MuybridgeCanvasBridge.tsx')
    expect(bridge).toContain('registerShotTimelineSender');
    expect(bridge).toContain('sendShotsToTimeline');
    expect(bridge).toContain('loadEditorDocument');          // ONE write ⇒ ONE undo step
  })

  it('the handle registers the door (so the AD can call the SAME function)', () => {
    const handle = read('components/vpb/ltx/muybridge-handle.ts')
    expect(handle).toContain('registerShotTimelineSender');
    expect(handle).toContain('getShotTimelineSender');
    expect(handle).toContain('ShotTimelineSender');
  })
})

describe('coverWarning — the sentence the user reads', () => {
  it('names the count and the exact seconds, singular and plural', () => {
    expect(coverWarning([{ clipId: 'a', seconds: 4, trackIndex: 0 }])).toBe('This will cover 1 clip (4 s).')
    expect(coverWarning([
      { clipId: 'a', seconds: 2.5, trackIndex: 0 },
      { clipId: 'b', seconds: 1.25, trackIndex: 1 },
    ])).toBe('This will cover 2 clips (3.75 s).')
  })
})
