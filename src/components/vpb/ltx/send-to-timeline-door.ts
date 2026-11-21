/**
 * Send to timeline — the DOOR (t_ef5e877f, 2026-10-26).
 *
 * `planSendToTimeline` (./send-to-timeline) is the pure planner: it decides WHAT lands and WHERE,
 * with no store, no DOM and no question. This file is the ONE function that TURNS that plan into
 * a real edit — and it is the only place the plan is ever applied:
 *
 *   shot card's right-click menu  ─┐
 *   the canvas "Send to timeline" ─┼─→ getShotTimelineSender() → the LTX bridge's body
 *   the 1st AD's tool (Axon)      ─┘        → sendShotsToTimeline(shotIds, mode, deps)
 *
 * ONE ACTION, MANY DOORS: every door calls the registered `ShotTimelineSender`
 * (`registerShotTimelineSender` in ./muybridge-handle); the bridge owns the body (it holds the
 * editor store + the segments), and this function owns the ORDER of the three visible effects:
 *
 *   1. plan   — pure, against the state as it is RIGHT NOW;
 *   2. ask    — Overwrite only, and ONLY when the plan would cover clips ("This will cover N
 *               clips (X s)", Story Town's own box: `askConfirm`, danger, a verb button);
 *   3. apply  — ONE write, so Ctrl+Z is ONE step (the bridge writes through the editor's own
 *               `loadEditorDocument`, which is a normal history-writing reducer).
 *
 * Loud, never silent (house law): every refusal is a plain sentence in `reason` — a shot with no
 * media, no open timeline, a cancelled confirm. There is no partial send: the planner refuses the
 * WHOLE batch and names the offender, and this door passes that sentence through untouched.
 *
 * Durability (house law): the plan hands back `rememberKeys` (assetId → vault MediaKey) and the
 * door records them BEFORE the write, so a save that races the write still finds the key. A clip's
 * `asset.path` stays the session display URL — a key in `path` is the bug this avoids.
 *
 * Identity is `shotId` / `clipId`, never an array position.
 */
import type { EditorState } from '@ltx-editor/views/editor/editor-state'
import {
  planSendToTimeline,
  type CoveredClip,
  type PlacedClip,
  type RememberKey,
  type SendMode,
  type SendShot,
} from './send-to-timeline'

/* The planner's shapes, re-exported: a door caller (the bridge, the menu, the AD tool) needs the
   shot it hands in and the report it gets back, and should not have to import two modules. */
export type { CoveredClip, PlacedClip, RememberKey, SendMode, SendShot }

/** Everything the door needs from its host. The bridge supplies the live ones; tests supply fakes. */
export interface SendTimelineDeps {
  /** The live editor state, read at the moment of the send (never a captured copy). */
  getState: () => EditorState
  /** The playhead, in seconds — where 'insert' / 'overwrite' act. */
  playhead: () => number
  /**
   * Resolve shot ids → what each one sends. MUST cover every requested id and MUST name any shot
   * that has no picture and no video (the planner refuses the batch on it). A missing id is
   * refused by the door rather than silently dropped (identity by id, never array position).
   */
  readShots: (shotIds: readonly string[]) => Promise<SendShot[]> | SendShot[]
  /** Apply the planned state as EXACTLY ONE undo step (the bridge writes through the editor store). */
  apply: (next: EditorState) => void
  /** Record durability pairs (asset id → vault MediaKey) so the new clips survive a reload. */
  remember: (pairs: RememberKey[]) => void
  /** Ask before an Overwrite that would cover clips. Defaults to StoryTown's own box. */
  ask?: (message: string, okLabel: string) => Promise<boolean>
}

export type SendShotsResult =
  | { ok: true; placed: PlacedClip[]; covered: CoveredClip[] }
  | { ok: false; reason: string }

/** The sentence the Overwrite confirm shows. Exported so the wording is tested, not guessed. */
export function coverWarning(covered: readonly CoveredClip[]): string {
  const seconds = Math.round(covered.reduce((sum, c) => sum + c.seconds, 0) * 100) / 100
  return `This will cover ${covered.length} clip${covered.length === 1 ? '' : 's'} (${seconds} s).`
}

/** StoryTown's own yes/no box — never window.confirm (that grey box FREEZES the whole page). */
async function defaultAsk(message: string, okLabel: string): Promise<boolean> {
  const { askConfirm } = await import('@/components/ui/confirm-host')
  return askConfirm({ message, okLabel, danger: true })
}

/**
 * Send shots to the timeline. The ONE function behind every door.
 *
 * Returns `{ ok:true, placed, covered }` — `placed` names each new clip by shot id (the read-back
 * a caller needs to report what landed) and `covered` names every clip the Overwrite mode dropped.
 * Every refusal is `{ ok:false, reason }` in plain words.
 *
 * TRAP (t_ef5e877f): the plan is computed TWICE when an Overwrite asks a question. The first plan
 * exists only to name what would be covered; the question is awaited, and the timeline can move
 * while it waits (the user may drag a clip). The write therefore uses a SECOND plan taken after
 * the answer, against the state as it is THEN. Writing the first plan would land clips against a
 * stale timeline (and could silently drop a clip the user had just moved). Never cache the plan
 * across an `await`.
 */
export async function sendShotsToTimeline(
  shotIds: readonly string[],
  mode: SendMode,
  deps: SendTimelineDeps,
): Promise<SendShotsResult> {
  const ids = [...new Set(shotIds.filter((id) => !!id))]
  if (ids.length === 0) return { ok: false, reason: 'Nothing to send — pick a shot first.' }

  let shots: SendShot[]
  try {
    shots = await deps.readShots(ids)
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'Those shots could not be read.' }
  }
  // Identity by id: every requested shot must arrive, or the send is refused by NAME.
  const got = new Set(shots.map((s) => s.shotId))
  const missing = ids.find((id) => !got.has(id))
  // H9 (Klotho 2026-11-17): "no longer" was wrong for a shot that never was there.
  if (missing) return { ok: false, reason: `Shot "${missing}" isn't on the Muybridge canvas — nothing sent.` }

  const first = planSendToTimeline(deps.getState(), shots, mode, deps.playhead())
  if (!first.ok) return { ok: false, reason: first.reason }

  // Overwrite only: say what it would cover, then wait for an explicit yes. Nothing reaches the
  // timeline before the answer, and a cancel leaves the cut untouched.
  let covered: CoveredClip[] = first.covered
  if (mode === 'overwrite' && first.covered.length > 0) {
    const ask = deps.ask ?? defaultAsk
    const yes = await ask(coverWarning(first.covered), 'Cover')
    if (!yes) return { ok: false, reason: 'Nothing was sent — you cancelled.' }
    // The answer was awaited: re-plan against the timeline as it stands NOW (see the TRAP above).
    const second = planSendToTimeline(deps.getState(), shots, mode, deps.playhead())
    if (!second.ok) return { ok: false, reason: second.reason }
    covered = second.covered
    // ONE commit: durability first, then the single history-writing write.
    deps.remember(second.rememberKeys)
    deps.apply(second.nextState)
    return { ok: true, placed: second.placed, covered }
  }

  deps.remember(first.rememberKeys)
  deps.apply(first.nextState)
  return { ok: true, placed: first.placed, covered }
}

/**
 * H-RT-9 (2026-11-13): a storyboard card on the canvas, asked by its card id ("shot-7") or its storyboard row id →
 * the picture it sends + its storyboard name. `pictures` = the canvas's live list (getStoryboardPictures — only
 * cards with a saved picture). null = no such card with a picture (the door then refuses by name). Pure.
 */
export function storyboardCardToSend(
  id: string,
  pictures: readonly { id: string; key: string; rowId?: string }[],
  rows: readonly { id: string; beatLabel?: string; action?: string }[],
): { key: string; label: string; cardId: string } | null {
  // H-RT-9 round 2: the SAVED canvas id "shotrow-<row id>" (what canvasWiring stores) names the same card.
  const rowId = id.startsWith('shotrow-') ? id.slice('shotrow-'.length) : id
  const pic = pictures.find((p) => p.id === id) ?? pictures.find((p) => !!p.rowId && p.rowId === rowId)
  if (!pic?.key) return null
  const row = pic.rowId ? rows.find((r) => r.id === pic.rowId) : undefined
  return { key: pic.key, label: row?.beatLabel || row?.action?.trim().slice(0, 48) || `Storyboard ${pic.id}`, cardId: pic.id }
}
