/* ─── Timeline edit door for the AD (AD-DOOR-2, 2026-11-08) ──────────────────────────────────
   ONE action, TWO doors: every method here calls the SAME editor function the button / menu / key
   calls, through the editor's own actions (useEditorActions → setStateWithHistory), so each AD edit
   is ONE Ctrl+Z step exactly like the director's:
     split        → actions.splitClipsAtTime            (Add Edit key, useEditorKeyboard edit.addEdit)
     trim         → buildTrimGroup + computeGroupTrim    (the edge drag, useTimelineDrag) → setTimelineClips
     rippleDelete → rippleDeleteTimelineItems           (Ripple Delete key, views/editor/timeline-delete)
     setSpeed     → clipAtSpeed + actions.updateClip     (the clip menu's Speed buttons, premiere-edits)
     undo / redo  → undoTimelineEdit / actions.redo     (Ctrl+Z / Ctrl+Shift+Z)
     tracks       → actions.addTrack / renameTrack / deleteTrack / toggleTrackMute / toggleTrackLock
                    (the track header buttons + the track ruler menu)
     In / Out     → actions.setTimelineInPoint / setTimelineOutPoint / clearTimelineMarks (I / O / Clear In-Out)
     clipboard    → actions.copySelection / cutSelection / pasteSelection / duplicateClips (Ctrl+C/X/V, Duplicate)
     move         → commitClipMove + shiftLinkedShots   (the clip DRAG's mouseup, useTimelineDrag) → setTimelineClips
     switchTimeline → actions.openTimelineTab + switchActiveTimeline (a timeline TAB click / the Timelines list's open —
                    MuybridgeCanvasBridge openTimeline; F-9 2026-11-24)
     setPlayhead  → actions.setCurrentTime              (the ruler's right-click "Move playhead here" — TrackRulerMenu
                    onPlayhead → VideoEditorTimelineEditingPanel setCurrentTime; muybridge-playhead 2026-11-26)
   Built by MuybridgeCanvasBridge (inside the editor store) and registered on the Muybridge handle
   (registerTimelineEditDoor). Null = Muybridge isn't open → the AD says so, never pretends.
   No checks here: the AD tool validates ids/times against `read()` first and reads back after. */
import type { EditorState } from '@ltx-editor/views/editor/editor-state';
import type { EditorActions } from '@ltx-editor/views/editor/editor-store';
import {
  selectActiveTimeline, selectAssets, selectClipMaxDurationFromAssets, selectCanUseClipboard,
  selectActiveTimelineInPoint, selectActiveTimelineOutPoint,
} from '@ltx-editor/views/editor/editor-selectors';
import { rippleDeleteTimelineItems, type RippleDeleteReport } from '@ltx-editor/views/editor/timeline-delete';
import { undoTimelineEdit, type TimelineUndoOutcome } from '@ltx-editor/views/editor/timeline-undo';
import { clipAtSpeed } from '@ltx-editor/views/editor/premiere-edits';
import { buildTrimGroup, computeGroupTrim, commitClipMove } from '@ltx-editor/views/editor/video-editor-utils';
import { shiftLinkedShots } from '@ltx-editor/views/editor/segment-selection-bridge';

export type { RippleDeleteReport, TimelineUndoOutcome };
/** The clip menu's Speed choices — the AD's setClipSpeed validates against this SAME list. */
export { CLIP_SPEEDS } from '@ltx-editor/views/editor/premiere-edits';

/** What the AD sees of the open timeline, by id (seconds, rounded to 1/1000). */
export interface TimelineEditView {
  clips: Array<{
    id: string; trackId: string | null; trackName: string | null; kind: string;
    start: number; end: number; duration: number; speed: number;
    /** the track is locked → the app won't change this clip. */
    locked: boolean;
    /** the longest this clip may run at its speed (its source's length); null = no limit (pictures, text). */
    maxDuration: number | null;
    linkedClipIds: string[];
    /** rehearsal 4: the clip's Bin asset id (a "put above" copy is `version-<clipId>-…`) and whether it is switched on. */
    assetId: string | null;
    on: boolean;
  }>;
  tracks: Array<{ id: string; name: string; kind: string; locked: boolean; muted: boolean; subtitle: boolean }>;
  inPoint: number | null; outPoint: number | null; playhead: number;
  canUndo: boolean; canRedo: boolean;
  /** what Paste would put down, relative to the paste time (empty = nothing copied). */
  clipboard: Array<{ trackId: string | null; offset: number; duration: number }>;
  /** F-9: the OPEN timeline and every timeline of the film, by id (the tabs / the Timelines list). */
  timeline: { id: string; name: string } | null;
  timelines: Array<{ id: string; name: string }>;
}

export interface TimelineEditDoor {
  read(): TimelineEditView;
  split(clipIds: string[], time: number): void;
  trim(clipId: string, edge: 'start' | 'end', bySeconds: number): void;
  rippleDelete(clipIds: string[]): RippleDeleteReport;
  setSpeed(clipId: string, speed: number): void;
  undo(): TimelineUndoOutcome;
  redo(): void;
  addTrack(kind: 'video' | 'audio'): string | null;
  renameTrack(trackId: string, name: string): void;
  deleteTrack(trackId: string): void;
  toggleTrackMute(trackId: string): void;
  toggleTrackLock(trackId: string): void;
  setIn(time: number | null): void;
  setOut(time: number | null): void;
  clearInOut(): void;
  copy(clipIds: string[]): void;
  cut(clipIds: string[]): void;
  paste(time: number): void;
  duplicate(clipIds: string[]): void;
  /** Move a clip (+ its linked pieces, by the same time) so it starts at `start`; `trackId` = the clip's new track. */
  move(clipId: string, start: number, trackId?: string): void;
  /** F-9: open this timeline (by id) — the SAME as clicking its tab. */
  switchTimeline(timelineId: string): void;
  /** The ruler's "Move playhead here" (seconds; the editor keeps it ≥ 0). */
  setPlayhead(time: number): void;
  /** rehearsal 4: the clip menu's Enable / Disable for several clips at once — ONE Ctrl+Z step. Never deletes. */
  setClipsEnabled(clipIds: string[], on: boolean): void;
  /** bin-labels: the Bin's Get Info "From" — select this clip (like clicking it) and put the playhead at its start. */
  selectClip(clipId: string): boolean;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

type DoorActions = Pick<EditorActions,
  'splitClipsAtTime' | 'setTimelineClips' | 'clearClipSelection' | 'updateClip' | 'undo' | 'redo' |
  'addTrack' | 'renameTrack' | 'deleteTrack' | 'toggleTrackMute' | 'toggleTrackLock' |
  'setTimelineInPoint' | 'setTimelineOutPoint' | 'clearTimelineMarks' |
  'setSelectedClipIds' | 'copySelection' | 'cutSelection' | 'pasteSelection' | 'duplicateClips' |
  'openTimelineTab' | 'switchActiveTimeline' | 'setCurrentTime'>;

/** Pure (tested): the AD's view of an editor state. */
export function readTimelineEdit(state: EditorState): TimelineEditView {
  const tl = selectActiveTimeline(state);
  const tracks = tl?.tracks ?? [];
  const assets = selectAssets(state);
  const clips = (tl?.clips ?? []).map((c) => {
    const t = tracks[c.trackIndex]; // the vendor model stores the index; we REPORT the id
    const max = selectClipMaxDurationFromAssets(assets, c);
    return {
      id: c.id, trackId: t?.id ?? null, trackName: t?.name ?? null, kind: c.type,
      start: r3(c.startTime), end: r3(c.startTime + c.duration), duration: r3(c.duration), speed: c.speed ?? 1,
      locked: !!t?.locked, maxDuration: Number.isFinite(max) ? r3(max) : null,
      linkedClipIds: [...(c.linkedClipIds ?? [])],
      assetId: c.assetId ?? null, on: c.enabled !== false,
    };
  });
  const cb = state.session.clipboard;
  const cbClips = selectCanUseClipboard(state) && cb?.kind === 'clips' ? cb.clips : [];
  const earliest = cbClips.reduce((m, c) => Math.min(m, c.startTime), Infinity);
  return {
    clips,
    tracks: tracks.map((t) => ({ id: t.id, name: t.name, kind: t.kind ?? 'video', locked: !!t.locked, muted: !!t.muted, subtitle: t.type === 'subtitle' })),
    inPoint: selectActiveTimelineInPoint(state), outPoint: selectActiveTimelineOutPoint(state),
    playhead: r3(state.session.transport.currentTime ?? 0),
    canUndo: state.history.undoStack.length > 0, canRedo: state.history.redoStack.length > 0,
    clipboard: cbClips.map((c) => ({ trackId: tracks[c.trackIndex]?.id ?? null, offset: r3(c.startTime - earliest), duration: r3(c.duration) })),
    timeline: tl ? { id: tl.id, name: tl.name } : null,
    timelines: state.editorModel.timelines.map((t) => ({ id: t.id, name: t.name })),
  };
}

/** H-RUN-45: the editor's history GESTURE (editor-store begin/endHistoryGesture). While one is open (a drag, a lasso
 *  — or one left open by a lost mouseup / an Esc-cancelled lasso), every write folds into its ONE step and a second
 *  begin keeps the OLD start snapshot. An AD edit landing then was swallowed into that step with whatever else moved
 *  (live: one Ctrl+Z took back a duplicate + its split, and Redo also flew another clip V4→V1 — it was in the same
 *  step). So every door edit first CLOSES any open gesture: what came before is its own step, the AD's edit is its
 *  own step (ONE Ctrl+Z = one AD step). Absent = no gesture to close (headless). */
export interface DoorHistoryGesture { end(): void }

export function makeTimelineEditDoor(getState: () => EditorState, actions: DoorActions, gesture?: DoorHistoryGesture): TimelineEditDoor {
  const clipsNow = () => selectActiveTimeline(getState())?.clips ?? [];
  const tracksNow = () => selectActiveTimeline(getState())?.tracks ?? [];
  const select = (ids: string[]) => actions.setSelectedClipIds(new Set(ids));
  const door: TimelineEditDoor = {
    read: () => readTimelineEdit(getState()),
    split: (ids, time) => actions.splitClipsAtTime(ids, time),
    trim: (clipId, edge, by) => {
      // The edge drag's own math: the grabbed clip + its linked pieces trim together (resolveTrimSelection's
      // plain grab), locked tracks skipped, clamped to the source + half a second (computeGroupTrim).
      const clips = clipsNow(), tracks = tracksNow();
      const clip = clips.find((c) => c.id === clipId);
      if (!clip) return;
      const selected = new Set([clip.id, ...(clip.linkedClipIds ?? [])]);
      // buildTrimGroup answers undefined for a lone clip (the drag then runs its single-clip path, which
      // computeGroupTrim mirrors exactly for a one-member group) → the lone clip is the group.
      const group = buildTrimGroup({ clips, selected, clipId, tool: 'select', isTrackLocked: (ti) => !!tracks[ti]?.locked })
        ?? (tracks[clip.trackIndex]?.locked ? [] : [{ id: clip.id, startTime: clip.startTime, duration: clip.duration, trimStart: clip.trimStart, speed: clip.speed, trackIndex: clip.trackIndex }]);
      if (!group.length) return;
      const assets = selectAssets(getState());
      const res = computeGroupTrim({
        clips, group, primaryId: clipId, edge: edge === 'start' ? 'left' : 'right', deltaTime: by,
        getMaxClipDuration: (c) => selectClipMaxDurationFromAssets(assets, c),
      });
      actions.setTimelineClips(res.clips);
    },
    rippleDelete: (ids) => rippleDeleteTimelineItems(getState, actions, ids),
    setClipsEnabled: (ids, on) => {
      const set = new Set(ids);
      actions.setTimelineClips(clipsNow().map((c) => (set.has(c.id) ? { ...c, enabled: on ? undefined : false } : c)));
    },
    setSpeed: (clipId, speed) => {
      const clip = clipsNow().find((c) => c.id === clipId);
      if (!clip) return;
      const max = selectClipMaxDurationFromAssets(selectAssets(getState()), { ...clip, speed });
      actions.updateClip(clipId, clipAtSpeed(clip, speed, max));
    },
    undo: () => undoTimelineEdit(getState, actions),
    redo: () => actions.redo(),
    addTrack: (kind) => {
      const before = new Set(tracksNow().map((t) => t.id));
      actions.addTrack(kind);
      return tracksNow().find((t) => !before.has(t.id))?.id ?? null;
    },
    renameTrack: (id, name) => actions.renameTrack(id, name.trim()),
    deleteTrack: (id) => actions.deleteTrack(id),
    toggleTrackMute: (id) => actions.toggleTrackMute(id),
    toggleTrackLock: (id) => actions.toggleTrackLock(id),
    setIn: (t) => actions.setTimelineInPoint(t),
    setOut: (t) => actions.setTimelineOutPoint(t),
    clearInOut: () => actions.clearTimelineMarks(),
    // Copy / Cut work on the SELECTION (like Ctrl+C / Ctrl+X): select exactly the named clips first.
    copy: (ids) => { select(ids); actions.copySelection(); },
    cut: (ids) => { select(ids); actions.cutSelection(); },
    paste: (time) => actions.pasteSelection(time),
    duplicate: (ids) => actions.duplicateClips(ids),
    move: (clipId, start, trackId) => {
      // The drag's plain grab: the clip + its linked pieces (transitively, by id) move by ONE time delta,
      // never before 0; only the grabbed clip changes track. Then the drag's own commit (overlap rule).
      const clips = clipsNow(), tracks = tracksNow();
      const clip = clips.find((c) => c.id === clipId);
      if (!clip) return;
      const group = new Set([clip.id]);
      for (const queue = [clip.id]; queue.length;) {
        const id = queue.pop();
        for (const l of clips.find((c) => c.id === id)?.linkedClipIds ?? []) {
          if (!group.has(l) && clips.some((c) => c.id === l)) { group.add(l); queue.push(l); }
        }
      }
      let dt = start - clip.startTime;
      for (const c of clips) if (group.has(c.id) && c.startTime + dt < 0) dt = -c.startTime;
      const ti = trackId ? tracks.findIndex((t) => t.id === trackId) : -1;
      const targets: Record<string, { startTime: number; trackIndex: number }> = {};
      for (const c of clips) {
        if (group.has(c.id)) targets[c.id] = { startTime: c.startTime + dt, trackIndex: c.id === clip.id && ti >= 0 && !tracks[ti]?.locked ? ti : c.trackIndex };
      }
      actions.setTimelineClips(commitClipMove(clips, targets, group));
      shiftLinkedShots(group, () => dt);
    },
    switchTimeline: (id) => { actions.openTimelineTab(id); actions.switchActiveTimeline(id); },
    setPlayhead: (t) => actions.setCurrentTime(t),
    selectClip: (clipId) => {
      const c = clipsNow().find((x) => x.id === clipId);
      if (!c) return false;
      select([clipId]);
      actions.setCurrentTime(c.startTime);
      return true;
    },
  };
  if (!gesture) return door;
  // Every method but read() changes the editor (or its history) → close an open gesture first.
  const out = { ...door } as Record<string, (...a: unknown[]) => unknown>;
  for (const [k, fn] of Object.entries(door) as Array<[string, (...a: unknown[]) => unknown]>) {
    if (k !== 'read') out[k] = (...a) => { gesture.end(); return fn(...a); };
  }
  return out as unknown as TimelineEditDoor;
}
