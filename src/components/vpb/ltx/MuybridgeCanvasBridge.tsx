'use client';
// Story Town: hosts the Muybridge canvas inside the LTX editor shell and registers the
// timeline sink (in a store, so the out-of-tree Bin can use it too). Rendered as
// VideoEditor's centerContent → lives inside the EditorStoreProvider.
import React, { useCallback, useEffect } from 'react';
import MuybridgePanel from '../MuybridgePanel';
import { useEditorActions, useEditorStore, useEditorGetState, useEditorHistoryGesture, useEditorStoreSetStateWithoutHistory } from '@ltx-editor/views/editor/editor-store';
import { selectTimelineListItems, selectActiveTimelineId, selectSelectedClipIds, selectAssets } from '@ltx-editor/views/editor/editor-selectors';
import { sourceSizeOf } from './source-size';
import { buildTimelineSnapshot, registerMuybridgeReader, registerClipKeyReader, registerImportOpener, registerSegmentAdder, addSegmentAt, registerClipDeleter, registerTimelineDeleter, registerTimelineEditDoor, deleteShots, registerTrackAdder, getSoundCardPlacer, registerSoundClipSender, registerSoundTimelinePlacer, registerShotAudioExporter, registerShotTimelineSender, readCanvasShotPictures, getStoryboardPictures, registerVersionTrackAboveCopier, registerShotEditUndo, registerShotTakeDoors, liftShotClip, placeShotTake, getTakeRecipeFiller, type ShotTakeEditor, type SoundCardPayload } from './muybridge-handle';
import { placeNewSound } from '@/lib/muybridge-sound';
import { registerSegmentSelection } from '@ltx-editor/views/editor/segment-selection-bridge';
import { deleteTimelineItems, pushShotUndo } from '@ltx-editor/views/editor/timeline-delete';
import { markUndoable } from '@/lib/undo/undo-order';
import { makeTimelineEditDoor } from './timeline-edit-door';
import { useClipLengthCheck } from './clip-length-check';
import { boxesInRange, placeholders, isSoundLinked, linkedShotsOf, cardsMissingForClips, isOwnFootageClip, isShotCopy, SINK_COPY_PREFIX, relinkLostCards, pickVideoTrack, restoreSegmentSnapshots, type Segment } from '@/lib/segments';
import { useToastStore } from '@/stores/toast-store';
import { selectActiveTimeline } from '@ltx-editor/views/editor/editor-selectors';
import type { Asset } from '@ltx-editor/types/project-model';
import { useTimelineSinkStore, type TimelineSinkClip } from './timeline-sink';
import { overwriteAtPlayhead } from './overwrite-at-playhead';
import { rememberAssetMediaKey, rememberPathKey, liveMediaKeyFor, durableClipKey, durableTakeKeys, pinAssetPath } from './ltx-persist';
import { MASTER_KEY, MASTER_NAME } from '@/lib/ltx-gpu-tools';
/* StoryTown's own yes/no box — NEVER window.confirm: that grey "localhost:3000 says" box FREEZES
   the whole page (shipped live). The Overwrite mode's "This will cover N clips (X s)" goes here. */
import { askConfirm } from '@/components/ui/confirm-host';
import { resolveMediaUrl, getCachedMediaUrl } from '@/lib/media-url-cache';
import type { SendShot } from './send-to-timeline-door';
import { putMedia } from '@/lib/media-store';
import { useSegmentRunner } from './use-segment-runner';
import { GpuToolWindow } from './GpuToolWindow';
import { FinishFilmPanel } from './FinishFilmPanel';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { getProjectData, setProjectData } from '@/lib/project-data-store';
import { makeFinishRecords } from './finish-film';

type MuybridgePanelProps = React.ComponentProps<typeof MuybridgePanel>;

export default function MuybridgeCanvasBridge(props: MuybridgePanelProps) {
  const actions = useEditorActions();
  useSegmentRunner();
  const setAddToTimeline = useTimelineSinkStore((s) => s.setAddToTimeline);
  const getStateForSink = useEditorGetState();

  const addToTimeline = useCallback(async (clip: TimelineSinkClip) => {
    const isAudio = clip.kind === 'audio';
    // imported-clips-are-shots: a card's / shot's own media placed again is a COPY (`mb-copy-`, no new shot); the
    // director's own file from the Bin stays `mb-` → the card heal makes its shot. By the media's key, never position.
    const model = getStateForSink().editorModel;
    const copy = isShotCopy(clip, useSegments.getState().segments,
      (id) => [durableClipKey(model, id), ...durableTakeKeys(model, id).map((t) => t.key)]);
    const asset: Asset = {
      id: `${copy ? SINK_COPY_PREFIX : 'mb-'}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: isAudio ? 'audio' : 'video',
      path: clip.videoUrl,
      smallThumbnailPath: clip.thumbnailUrl,
      bigThumbnailPath: clip.thumbnailUrl,
      prompt: clip.label,
      resolution: '',
      duration: clip.durationSeconds ?? 5,
      createdAt: Date.now(),
    };
    // Remember the vault key so the cut survives a reload — asset.path is a session blob:.
    //
    // Some sources (an Output node holding a freshly rendered videoUrl) have no vault key
    // yet: the media exists only as a blob: URL, which dies with the page. Persisting that
    // is how a clip came back after navigating away as a block with no picture. So put the
    // bytes in the vault now and keep THAT key. Durability rule: nothing saved holds a blob:.
    let mediaKey = clip.mediaKey;
    if (!mediaKey && /^(blob:|data:)/.test(clip.videoUrl)) {
      try {
        const blob = await (await fetch(clip.videoUrl)).blob();
        mediaKey = `timeline-${isAudio ? 'audio' : 'video'}:${asset.id}`;
        await putMedia(mediaKey, blob);
      } catch (e) {
        // Loud (H-RUN-109): a clip with no vault key is lost on reload — never placed silently (the caller shows it).
        throw new Error(`Couldn’t save this ${isAudio ? 'sound' : 'clip'} — it was not placed (${e instanceof Error ? e.message : String(e)}). Try again.`);
      }
    }
    rememberAssetMediaKey(asset.id, mediaKey);
    // drawer-6: Premiere's Overwrite at the playhead on V1 / A1 (one function, one Ctrl+Z).
    return overwriteAtPlayhead(getStateForSink, actions, asset);
  }, [actions, getStateForSink]);

  useEffect(() => {
    setAddToTimeline(addToTimeline);
    return () => setAddToTimeline(null);
  }, [addToTimeline, setAddToTimeline]);

  // #34: mirror LTX's timelines[] / activeTimelineId out to the Bin, which mounts in the
  // pipeline layout and can't reach the editor store. The Bin is the one bin, so the
  // timeline list belongs there rather than in LTX's own (hidden) Assets panel.
  const timelineItems = useEditorStore(selectTimelineListItems);
  const setTimelines = useTimelineSinkStore((s) => s.setTimelines);
  const setOpenTimeline = useTimelineSinkStore((s) => s.setOpenTimeline);

  useEffect(() => {
    setTimelines(timelineItems.map(t => ({
      id: t.timeline.id,
      name: t.timeline.name,
      clipCount: t.clipCount,
      duration: t.duration,
      isActive: t.isActive,
    })));
  }, [timelineItems, setTimelines]);

  const openTimeline = useCallback((id: string) => {
    actions.openTimelineTab(id);
    actions.switchActiveTimeline(id);
  }, [actions]);

  useEffect(() => {
    setOpenTimeline(openTimeline);
    return () => { setOpenTimeline(null); setTimelines([]); };
  }, [openTimeline, setOpenTimeline, setTimelines]);

  const getState = useEditorGetState();
  const historyGesture = useEditorHistoryGesture(); // H-RUN-45: the AD's edit door closes an open gesture first
  useClipLengthCheck(); // LENGTH = FILE: measure unknown take lengths once + repair over-long clips once (owner 2026-11-13)

  /**
   * A made video on the timeline ALWAYS keeps its canvas card (owner: "If they're in the timeline,
   * they should be on the canvas."). A clip placed by a shot whose segment never picked up its
   * clipId — or lost it — had NO card and nothing re-created one; deleting a card deletes the clip,
   * but a clip left behind kept no card. This puts the card back, by clip id (never array position),
   * and is idempotent: a clip that already has a card is left alone. Logged LOUD — a heal is a bug
   * that already happened, so it must be visible in the console, not silent (house law).
   */
  /** clip-move: a card that lost its clip is RE-POINTED (never a second card): the clip came back with
   *  its own id (cut + paste = a move, Ctrl+Z of a cut), or it is the ONE clip of the card's take with no
   *  card (relinkLostCards). LOUD, like the heal below. Never creates or deletes anything. */
  const relinkCards = useCallback((byTake: boolean) => {
    const tl = selectActiveTimeline(getState());
    if (!tl) return 0;
    const store = useSegments.getState();
    const relinks = relinkLostCards(tl.clips, store.segments, tl.id, { byTake });
    for (const r of relinks) store.update(r.segmentId, { clipId: r.clipId, lostClipId: undefined, status: 'done' });
    if (relinks.length) console.warn(`[muybridge] card-heal: re-pointed ${relinks.length} canvas card${relinks.length === 1 ? '' : 's'} at ${relinks.length === 1 ? 'its' : 'their'} clip again (instead of making new cards) — ${relinks.map(r => `${r.segmentId} → ${r.clipId}`).join(', ')} on "${tl.name}"`);
    return relinks.length;
  }, [getState]);

  /** `ownOnly` (imported-clips-are-shots, owner 2026-12-15) = only the director's OWN footage (XML import, dropped file,
   *  Bin video) gets its shot — the run on every clip-id change. A Finished timeline (Finish the film's copy) is not healed
   *  for own footage: its clips are copies of the cut's shots (finish-film `linkCopiedClips`). */
  /* imported-clips-are-shots (owner: "Take 1: the imported file, recorded as 'Your footage' with its real measured size"):
     a new own-footage shot's file becomes its Take 1 NOW — the SAME take-1 record vendor `addAssetTake` builds when a
     second take lands (path, thumbs, length; NOT the asset's width/height — an XML's declared size is not a measurement; no history step), its path pinned like the version applier does
     (`pinAssetPath`, so the saver keeps its vault key / drive link). Size + maker: THE take filler (use-clip-ai: probes the
     file, "Your footage"), called here and again by the take row (useShotTakes) if it wasn't registered yet. */
  const setNoHistory = useEditorStoreSetStateWithoutHistory();
  const takeOneForOwnFootage = useCallback((assetIds: string[]) => {
    const ids = new Set(assetIds);
    if (!ids.size) return;
    const filled: Array<{ id: string; path: string }> = [];
    const withTake = (a: Asset): Asset => {
      if (!ids.has(a.id) || a.takes?.length || !a.path) return a;
      pinAssetPath(a.id, a.path);
      if (!filled.some((f) => f.id === a.id)) filled.push({ id: a.id, path: a.path });
      return { ...a, takes: [{ path: a.path, bigThumbnailPath: a.bigThumbnailPath, smallThumbnailPath: a.smallThumbnailPath,
        ...(a.duration ? { duration: a.duration } : {}), createdAt: a.createdAt }], activeTakeIndex: 0 };
    };
    setNoHistory((st) => ({ ...st, editorModel: { ...st.editorModel,
      assets: st.editorModel.assets.map(withTake),
      timelines: st.editorModel.timelines.map((t) => ({ ...t, clips: t.clips.map((c) => (c.asset && ids.has(c.asset.id) ? { ...c, asset: withTake(c.asset) } : c)) })) } }));
    for (const f of filled) void getTakeRecipeFiller()?.(f.id, f.path);
  }, [setNoHistory]);

  const healCards = useCallback((ownOnly = false) => {
    const tl = selectActiveTimeline(getState());
    if (!tl) return 0;
    relinkCards(!ownOnly);
    const finished = !!makeFinishRecords(useProjectStore.getState().project?.id ?? 'muybridge', { get: getProjectData, set: setProjectData }).sourceOf(tl.id);
    const clips = finished ? tl.clips.filter((c) => !isOwnFootageClip(c)) : tl.clips;
    const missing = cardsMissingForClips(clips, useSegments.getState().segments, { timelineId: tl.id, tracks: tl.tracks, ownOnly });
    if (!missing.length) return 0;
    useSegments.getState().add(...missing);
    takeOneForOwnFootage(missing.flatMap((m) => clips.find((c) => c.id === m.clipId && isOwnFootageClip(c))?.assetId ?? []));
    console.warn(`[muybridge] card-heal: made ${missing.length} shot card${missing.length === 1 ? '' : 's'} for video clip${missing.length === 1 ? '' : 's'} that had none (your footage → its own shot; a made video → its card back) — clip${missing.length === 1 ? '' : 's'} ${missing.map(s => s.clipId).join(', ')} on "${tl.name}"`);
    return missing.length;
  }, [getState, relinkCards, takeOneForOwnFootage]);

  // On project load: the timeline may already hold made videos (imported project, or a reload after
  // the clip landed) whose cards are gone — and an old project's imported footage gets its shots here (the load pass:
  // idempotent by clip id). One pass, right after mount, before the user notices.
  useEffect(() => { healCards(); }, [healCards]);
  // clip-move: whenever the timeline's clip ids change (a paste, an undo, a cut), a card whose clip came
  // back BY ITS OWN ID is re-pointed at once. Then the director's OWN footage (an XML import, a dropped file, a Bin video)
  // gets its shot — never a made clip here (a just-made shot's clip lands a moment before its card's clipId does).
  const clipIdsKey = useEditorStore((st) => (selectActiveTimeline(st)?.clips ?? []).map((c) => c.id).join(','));
  useEffect(() => { healCards(true); }, [clipIdsKey, healCards]);

  // AD/MCP read door (handoff step 1): register a live reader while Muybridge is mounted.
  // Reads the CURRENT state at call time (getState), so it always matches what's on screen.
  useEffect(() => {
    registerMuybridgeReader(() => {
      const st = getState();
      const project = useProjectStore.getState().project;
      const pictures = (project?.shotRows ?? []).map((row, i) => ({
        shotId: row.id,
        label: row.beatLabel || row.action?.slice(0, 48) || `Shot ${i + 1}`,
        action: row.action ?? '',
        pictureKey: row.media?.imageRef ?? null,
      }));
      return buildTimelineSnapshot(st, useSegments.getState().segments, {
        activeTimelineId: selectActiveTimelineId(st), selectedClipIds: selectSelectedClipIds(st),
        pictures,
      });
    });
    registerImportOpener(() => actions.openImportTimelineModal());
    // clip-relink: a shot-only edit (no editor step) parks the shots' JSON on the timeline's shot-undo stack and
    // marks a 'timeline' step, so ONE Ctrl+Z (keyboard or the AD's undoEdit) puts every shot back.
    registerShotEditUndo((snaps) => {
      pushShotUndo(snaps, getState().history.undoStack.length, false, true);
      markUndoable('timeline');
    });
    registerClipKeyReader((clipId) => {
      const clip = selectActiveTimeline(getState())?.clips.find((c) => c.id === clipId);
      if (!clip) return null;
      const projectId = useProjectStore.getState().project?.id ?? '';
      // TOOLS-A review fix: what the clip REALLY shows right now — its CURRENT take's media when
      // `takeIndex` is set, never the asset's base path regardless of what's on screen (that bug
      // made "Original" disagree with the clip the first time a tool ran on a showing-a-take clip).
      const asset = clip.assetId ? selectAssets(getState()).find((a) => a.id === clip.assetId) : undefined;
      const takePath = clip.takeIndex !== undefined && asset?.takes?.length
        ? asset.takes[Math.max(0, Math.min(clip.takeIndex, asset.takes.length - 1))]?.path
        : undefined;
      const path = takePath ?? clip.asset?.path;
      const model = getState().editorModel;
      // SOURCE-SIZE TRUTH: the size of the take the clip SHOWS (its measured pixels), never asset.width (the first take).
      const shown = asset?.takes?.length ? asset.takes[Math.max(0, Math.min(clip.takeIndex ?? asset.activeTakeIndex ?? 0, asset.takes.length - 1))] : asset;
      const px = sourceSizeOf(shown);
      return { kind: clip.type, mediaKey: liveMediaKeyFor(path, clip.assetId ?? undefined, projectId, clip.id),
        savedMediaKey: model ? durableClipKey(model, clip.id) : null,
        ...(px ? { width: px.w, height: px.h } : {}), seconds: asset?.duration,
        takes: model ? durableTakeKeys(model, clip.id) : [] };
    });
    registerSegmentAdder(({ start, duration, trackId, job, prompt, modelPick, soundClipId, firstKey }) => {
      const tl = selectActiveTimeline(getState());
      if (!tl) return { ok: false, error: 'Muybridge has no open timeline.' };
      let trackIndex: number | undefined;
      if (trackId) {
        trackIndex = tl.tracks.findIndex(t => t.id === trackId || t.name === trackId);
        if (trackIndex < 0) return { ok: false, error: `There is no track "${trackId}" on this timeline.` };
      }
      // modelPick goes INTO addSegmentAt: explicit wins there, else the shared inherit rule (hole #51).
      const r = addSegmentAt({ timelineId: tl.id, tracks: tl.tracks, clips: tl.clips, start, duration, trackIndex, job, prompt, soundClipId, firstKey, modelPick });
      if (r.ok && trackIndex != null && r.segment.trackId !== tl.tracks[trackIndex].id) {
        useSegments.getState().remove(r.segment.id);
        return { ok: false, error: `${tl.tracks[trackIndex].name} is busy there (or is the wrong kind of track for this job).` };
      }
      return r;
    });
    /* ADD, NEVER OVERRIDE (owner directive, 2026-10-23): anything the AD MAKES on its own lands on
       a NEW track. This registers the editor's OWN add-track action (`actions.addTrack` — the SAME
       reducer the timeline's "+ V / + A" buttons call; one action, two doors) and reads the new
       track back out of the timeline, so the AD never guesses a track id and never re-implements
       the editor's track model. Before/after diff, not "the last track" — the editor may insert
       in another order later. Muybridge closed → the AD tool says so loudly. */
    registerTrackAdder((kind) => {
      const tl0 = selectActiveTimeline(getState());
      if (!tl0) return { ok: false, error: 'Muybridge has no open timeline.' };
      const before = new Set(tl0.tracks.map((t) => t.id));
      actions.addTrack(kind);
      const tl1 = selectActiveTimeline(getState());
      const added = (tl1?.tracks ?? []).find((t) => !before.has(t.id));
      if (!added) return { ok: false, error: `Couldn't add a new ${kind === 'audio' ? 'sound' : 'video'} track to this timeline.` };
      return { ok: true, trackId: added.id, trackName: added.name, kind };
    });
    /* TOOLS-A (2026-11-07): "Put this version on a track above" (badge menu) — copies a version's
       media onto a NEW clip at the SAME time/length, on an empty video track (adding one via the
       SAME `actions.addTrack` the button above uses if none is free). The segment's own clip is
       untouched. Reuses `pickVideoTrack` (the exact rule "New shot here" uses) so "empty" means
       the same thing everywhere. NOTE: a newly added track lands at the END of `tracks[]`
       (`addTrack`'s own behaviour) — visually that is not always literally "above"; Axon's live
       check should confirm the owner is fine with "a free video track" over "the next one up". */
    // matte-to-timeline (owner 2026-11-27): the copy lands ABOVE the source clip (a free video track over it, else a
    // NEW track inserted right above it — `addTrackAt`), so a see-through cut-out sits over the scene. `alpha` = the
    // file is see-through: the asset says so (the monitor draws the tracks under it) and its ProRes 4444 master rides
    // on its take as the Professional file (the edit package ships THAT file).
    registerVersionTrackAboveCopier(async ({ clipId, mediaKey, name, alpha }) => {
      const tl0 = selectActiveTimeline(getState());
      if (!tl0) return { ok: false, error: 'Muybridge has no open timeline.' };
      const clip = tl0.clips.find((c) => c.id === clipId);
      if (!clip) return { ok: false, error: 'That clip is no longer on the timeline.' };
      const url = await resolveMediaUrl(mediaKey);
      if (!url) return { ok: false, error: "That version's media isn't in this browser yet — reopen the project to fetch it, then try again." };
      historyGesture.begin(); // one Ctrl+Z: the new track + the Bin entry + the clip
      try {
      let spot = pickVideoTrack(tl0.tracks, tl0.clips, useSegments.getState().segments, clip.startTime, clip.duration, clip.trackIndex);
      if (!spot) {
        const before = new Set(tl0.tracks.map((t) => t.id));
        actions.addTrackAt('video', clip.trackIndex + 1);
        const tl1 = selectActiveTimeline(getState());
        const added = (tl1?.tracks ?? []).find((t) => !before.has(t.id));
        if (!added) return { ok: false, error: 'Could not add a new video track for this version.' };
        spot = { trackIndex: tl1!.tracks.findIndex((t) => t.id === added.id), trackId: added.id };
      }
      const asset: Asset = {
        id: `version-${clipId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        type: clip.type === 'image' ? 'image' : 'video',
        path: url, prompt: name, resolution: '', duration: clip.duration, createdAt: Date.now(),
        ...(alpha ? { hasAlpha: true, takes: [{ path: url, createdAt: Date.now(), settings: { [MASTER_KEY]: alpha.masterKey, [MASTER_NAME]: 'ProRes 4444 with alpha (see-through)' } }], activeTakeIndex: 0 } : {}),
      } as Asset;
      rememberAssetMediaKey(asset.id, mediaKey);
      if (alpha) { rememberPathKey(url, mediaKey); actions.addAssetToEditor(asset); } // the cut-out is in the editor's media too
      actions.insertAssetsToTimeline({ assets: [asset], trackIndex: spot.trackIndex, startTime: clip.startTime });
      const tl2 = selectActiveTimeline(getState());
      const placed = (tl2?.clips ?? []).find((c) => c.assetId === asset.id && c.type !== 'audio');
      if (!placed) return { ok: false, error: 'Could not place that version on the new track.' };
      return { ok: true, trackId: spot.trackId, clipId: placed.id, trackName: tl2!.tracks[placed.trackIndex]?.name ?? '' };
      } finally { historyGesture.end(); }
    });
    /* ── SOUND ON THE CANVAS (owner spec: sound-cards.md, 2026-10-25) ─────────────────────────
       (1) `sendSoundClip` — the timeline clip menu's "Send to Canvas": resolve THIS clip (or the
           razor-cut piece) to its durable vault key + its exact in/out, and place a green sound
           card on the canvas through the canvas's own placer door. SAME media (no copy), and the
           card remembers the clip BY ID. Loud refusal when the media has no durable key yet.
       (2) `soundToTimeline` — the card menu's action: bring a card back to the timeline.
           'add-new-track' (DEFAULT): the same start, a NEW audio track below (layer + mix).
           'replace': only on a deliberate click — the old version is kept (its Bin asset stays)
           and Ctrl+Z undoes it (the editor records every store write as one undo step).
       ONE action, two+ doors: the card menu calls (2), the clip menu calls (1), and the AD calls
       the SAME two — never an AD-only copy. */
    registerSoundClipSender((clipId) => {
      const tl = selectActiveTimeline(getState());
      const clip = tl?.clips.find((c) => c.id === clipId);
      if (!tl || !clip) return { ok: false, error: 'That sound clip is no longer on the timeline.' };
      if (clip.type !== 'audio') return { ok: false, error: 'Only sound clips go to the canvas as sound cards.' };
      const placer = getSoundCardPlacer();
      if (!placer) return { ok: false, error: 'Muybridge isn’t open, so there’s no canvas to send this to. Open it first.' };
      const projectId = useProjectStore.getState().project?.id ?? '';
      const mediaKey = liveMediaKeyFor(clip.asset?.path, clip.assetId ?? undefined, projectId, clip.id);
      if (!mediaKey) return { ok: false, error: 'That sound has no durable copy yet — save it to the Bin, then send it to the canvas.' };
      const nodeId = placer({
        label: clip.importedName || clip.asset?.prompt || 'Sound',
        mediaKey,
        audioUrl: clip.asset?.path ?? null,
        duration: clip.duration,
        sourceIn: clip.trimStart ?? 0,
        sourceOut: (clip.trimStart ?? 0) + clip.duration * (clip.speed ?? 1),
        sourceClipId: clip.id,
        sourceTrackId: tl.tracks[clip.trackIndex]?.id ?? null,
        sourceStart: clip.startTime,
      }, { x: 240 + Math.random() * 120, y: 240 + Math.random() * 80 });
      if (!nodeId) return { ok: false, error: 'The sound card couldn’t be placed on the canvas.' };
      return { ok: true, nodeId };
    });

    registerSoundTimelinePlacer((payload: SoundCardPayload, action) => {
      const tl0 = selectActiveTimeline(getState());
      if (!tl0) return { ok: false, error: 'Muybridge has no open timeline.' };
      // The new version's start: the card's remembered spot, else the playhead.
      const start = Math.max(0, payload.sourceStart ?? getState().session.transport.currentTime ?? 0);
      const duration = Math.max(0.05, payload.duration || 1);
      const asset: Asset = {
        id: `mb-snd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        type: 'audio',
        path: payload.audioUrl || '',           // session URL; the KEY below is the durable truth
        prompt: payload.label,
        resolution: '',
        duration,
        createdAt: Date.now(),
      };
      // Durable: remember the vault key so the placed clip survives a reload (never a blob: only).
      rememberAssetMediaKey(asset.id, payload.mediaKey);
      // Where land: a NEW audio track for 'add-new-track' (and for a card with no source clip);
      // 'replace' clears the old piece first, then lands on its old track (or a new audio track).
      let trackIndex: number;
      if (action !== 'replace') {
        const before = new Set(tl0.tracks.map((t) => t.id));
        actions.addTrack('audio');
        const tl1 = selectActiveTimeline(getState());
        const added = (tl1?.tracks ?? []).find((t) => !before.has(t.id));
        if (!added) return { ok: false, error: 'Couldn’t add a new sound track to this timeline.' };
        trackIndex = tl1!.tracks.findIndex((t) => t.id === added.id);
      } else {
        // REPLACE only (a deliberate click): the old clip goes, its media stays in the Bin.
        const oldIdx = payload.sourceClipId ? tl0.clips.find((c) => c.id === payload.sourceClipId)?.trackIndex : undefined;
        if (payload.sourceClipId && tl0.clips.some((c) => c.id === payload.sourceClipId)) {
          actions.deleteClips([payload.sourceClipId]);
        }
        trackIndex = oldIdx != null ? oldIdx : Math.max(0, tl0.tracks.length - 1);
      }
      // Warn (loudly, before placing) when the piece would run into a neighbouring clip on that track.
      const neighbours = tl0.clips
        .filter((c) => c.type === 'audio' && c.id !== payload.sourceClipId)
        .map((c) => ({ id: c.id, start: c.startTime, end: c.startTime + c.duration }));
      const plan = placeNewSound({ start, duration, existing: neighbours });
      actions.insertAssetsToTimeline({ assets: [asset], trackIndex, startTime: start });
      const tl2 = selectActiveTimeline(getState());
      const placed = (tl2?.clips ?? []).find((c) => c.assetId === asset.id);
      if (!placed) return { ok: false, error: 'The sound couldn’t be placed on the timeline.' };
      return { ok: true, clipId: placed.id, ...(plan.warning ? { warning: plan.warning } : {}) };
    });

    /* (3) "Export audio" on a shot card: the shot's own linked SOUND is put in the Bin as a durable
       asset (putMediaToBin + a MediaKey — house law, never a blob:) and a green sound card is placed
       beside the video. The card then points at the SAME media and can be wired into another shot.
       Refuses LOUDLY when the shot has no sound linked, or its media has no durable copy yet. */
    registerShotAudioExporter(async (segmentId) => {
      const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
      if (!seg) return { ok: false, error: `There is no shot "${segmentId}".` };
      if (!isSoundLinked(seg)) return { ok: false, error: 'This shot has no sound linked — link a music piece first.' };
      const clipId = seg.source?.clipId;
      const tl = selectActiveTimeline(getState());
      const clip = tl?.clips.find((c) => c.id === clipId);
      const placer = getSoundCardPlacer();
      if (!placer) return { ok: false, error: 'Muybridge isn’t open, so there’s no canvas to place the sound on.' };
      const projectId = useProjectStore.getState().project?.id ?? '';
      const mediaKey = clip ? liveMediaKeyFor(clip.asset?.path, clip.assetId ?? undefined, projectId, clip.id) : null;
      if (!mediaKey) return { ok: false, error: 'That sound has no durable copy yet — save it to the Bin, then export it.' };
      // Read the bytes and FILE THEM as a NEW durable Bin asset (a real export, not a pointer).
      let audioUrl = clip?.asset?.path ?? null;
      try {
        if (!audioUrl) {
          const { resolveMediaUrl } = await import('@/lib/media-url-cache');
          audioUrl = await resolveMediaUrl(mediaKey);
        }
        if (audioUrl) {
          const blob = await (await fetch(audioUrl)).blob();
          const { putMediaToBin } = await import('@/lib/bin-media');
          await putMediaToBin(blob, {
            mediaKey: `sound-export:${projectId}:${seg.id}:${Date.now()}`,
            type: 'audio',
            label: `${clip?.importedName || clip?.asset?.prompt || 'Sound'} (from shot)`,
          });
        }
      } catch (e) {
        // The card can still point at the SAME key (no copy) — but say the Bin copy didn't land.
        console.warn('[muybridge] Export audio: could not file a Bin copy; placing a card on the existing media.', e);
      }
      const duration = clip?.duration ?? seg.duration;
      const sourceIn = clip?.trimStart ?? seg.source?.sourceIn ?? 0;
      const nodeId = placer({
        label: clip?.importedName || clip?.asset?.prompt || `${seg.prompt || 'Shot'} sound`,
        mediaKey,
        audioUrl,
        duration,
        sourceIn,
        sourceOut: sourceIn + duration * (clip?.speed ?? 1),
        sourceClipId: clip?.id ?? null,
        sourceTrackId: clip ? tl?.tracks[clip.trackIndex]?.id ?? null : null,
        sourceStart: clip?.startTime ?? seg.start,
      }, { x: 260, y: 260 });
      if (!nodeId) return { ok: false, error: 'The sound card couldn’t be placed on the canvas.' };
      return { ok: true, nodeId };
    });

    /* ── SEND TO TIMELINE (t_ef5e877f, 2026-10-26) ────────────────────────────────────────────
       The gold chain on the canvas is a DRAFT of the editing order; this is the ONE body that
       turns it into real clips. Every door (the shot card's right-click menu, the canvas toolbar's
       selection button, the 1st AD's tool) asks THIS function through `getShotTimelineSender()` —
       never a copy. The order of effects (`plan` → `ask` → `apply`) lives in
       `sendShotsToTimeline` (./send-to-timeline-door); this body only supplies the live facts:

         - WHICH segments were asked for (identity by id, never array position);
         - each shot's media: its VIDEO (the timeline clip's durable key + its session URL) else its
           PICTURE (the picture wired into the shot on the canvas — a durable MediaKey, AD-8: the
           WIRES are the truth about what a card holds, never seg.firstKey);
         - the write: `actions.loadEditorDocument(model)` — a normal history-writing reducer, so the
           whole send is ONE undo step (one Ctrl+Z) — and `rememberAssetMediaKey` for durability.

       Loud, never silent: an unresolvable video/picture leaves the shot with NO media, and the
       planner refuses the WHOLE batch naming it. A reject is `{ok:false, reason}` — a toast, never
       a green success over nothing. */
    registerShotTimelineSender(async (shotIds, mode) => {
      const { sendShotsToTimeline, storyboardCardToSend } = await import('./send-to-timeline-door');
      const projectId = useProjectStore.getState().project?.id ?? '';
      const tl = selectActiveTimeline(getState());

      /** Resolve one shot id to what it sends (video first, else its wired picture). */
      const sendShotFor = async (id: string): Promise<SendShot> => {
        const seg = useSegments.getState().segments.find((s) => s.id === id);
        if (!seg) {
          // H-RT-9 (2026-11-13): a STORYBOARD card on the canvas (its card id "shot-7", or its storyboard row id) sends
          // its saved picture — read from the live canvas list (getStoryboardPictures), never refused as "not there".
          const card = storyboardCardToSend(id, getStoryboardPictures()?.pictures ?? [], useProjectStore.getState().project?.shotRows ?? []);
          if (!card) throw new Error(`Shot "${id}" isn't on the Muybridge canvas — nothing sent.`); // H9: never "no longer" (it may never have been)
          const url = getCachedMediaUrl(card.key) ?? (await resolveMediaUrl(card.key)) ?? undefined;
          return url ? { shotId: id, label: card.label, durationSeconds: 5, picture: { mediaKey: card.key, url } } : { shotId: id, label: card.label, durationSeconds: 5 };
        }
        const label = seg.prompt?.trim() || `Shot ${id}`;
        const durationSeconds = seg.duration > 0 ? seg.duration : 5;
        // VIDEO: the clip the shot was made from (by clip id), pointed at the SAME media.
        if (seg.clipId) {
          const clip = tl?.clips.find((c) => c.id === seg.clipId);
          const mediaKey = liveMediaKeyFor(clip?.asset?.path, clip?.assetId ?? undefined, projectId, seg.clipId);
          if (mediaKey) {
            const path = clip?.asset?.path;
            const url = (path && !/^(blob:|data:)/.test(path) ? getCachedMediaUrl(mediaKey) : undefined)
              ?? (path && path.startsWith('blob:') ? path : undefined)
              ?? (await resolveMediaUrl(mediaKey)) ?? undefined;
            if (url) return { shotId: id, label, durationSeconds, video: { mediaKey, url } };
          }
        }
        // PICTURE: the picture wired into the shot on the canvas (a durable MediaKey).
        const wired = readCanvasShotPictures(id);
        const picKey = wired?.first ?? wired?.keys?.[0];
        if (picKey) {
          const url = getCachedMediaUrl(picKey) ?? (await resolveMediaUrl(picKey)) ?? undefined;
          if (url) return { shotId: id, label, durationSeconds, picture: { mediaKey: picKey, url } };
        }
        // No media (or no openable URL) — return it with NEITHER; the planner names it and refuses.
        return { shotId: id, label, durationSeconds };
      };

      return sendShotsToTimeline(shotIds, mode, {
        getState,
        playhead: () => getState().session.transport.currentTime ?? 0,
        readShots: (ids) => Promise.all(ids.map(sendShotFor)),
        // ONE write ⇒ ONE history step. `loadEditorDocument` is the editor's own reducer (the plan
        // built a whole `editorModel`), so Ctrl+Z takes the whole send back in one press.
        apply: (next) => actions.loadEditorDocument(next.editorModel),
        remember: (pairs) => { for (const p of pairs) rememberAssetMediaKey(p.assetId, p.mediaKey); },
        ask: (message, okLabel) => askConfirm({ message, okLabel, danger: true }),
      });
    });

    // A shot's clip goes with its own linked sound clip (the sound it was made with), never other clips.
    registerTimelineDeleter((ask) => deleteTimelineItems(getState, actions, ask));
    // AD-DOOR-2: the AD's timeline editing (split / trim / ripple / speed / undo / tracks / In-Out / clipboard) —
    // every method is the editor's own action, so each AD edit is one Ctrl+Z step (timeline-edit-door.ts).
    registerTimelineEditDoor(makeTimelineEditDoor(getState, actions, historyGesture));
    // A shot's first take off / back on the timeline (owner 2026-11-13) — clips only, the Bin keeps the take.
    const takeEd: ShotTakeEditor = { getState, deleteClips: (ids) => actions.deleteClips(ids), insertGeneratedGapAsset: (p) => actions.insertGeneratedGapAsset(p) };
    registerShotTakeDoors({ lift: (id) => liftShotClip(id, takeEd), place: (id, snd) => placeShotTake(id, snd, takeEd) });
    registerClipDeleter((ids) => {
      const clips = selectActiveTimeline(getState())?.clips ?? [];
      const all = new Set(ids);
      for (const c of clips) if (all.has(c.id)) for (const l of c.linkedClipIds ?? []) all.add(l);
      actions.deleteClips([...all]);
    });
    /**
     * Every shot box with the ROW BAND it is drawn in, in the timeline's own coordinates.
     * Display order is the editor's (video rows top-down, then the divider, then audio) —
     * it comes from the DOM the editor already rendered (track header → row index), so the
     * marquee can never disagree with what the user sees. Returns null when the container
     * isn't on screen yet (before first paint there is nothing to hit).
     */
    const boxesWithRows = (): Array<{ id: string; trackId: string; start: number; end: number; top: number; bottom: number }> | null => {
      const tl = selectActiveTimeline(getState());
      if (!tl) return null;
      const container = document.querySelector('[data-timeline-track-container]') as HTMLElement | null;
      const host = container ?? document;
      const containerRect = container?.getBoundingClientRect();
      const scrollTop = container?.scrollTop ?? 0;
      const rowOf = (trackId: string): { top: number; bottom: number } | null => {
        const els = Array.from(host.querySelectorAll<HTMLElement>('[data-track-id]'));
        const el = els.find((e) => e.dataset.trackId === trackId);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (!containerRect) return { top: r.top, bottom: r.bottom };
        return { top: r.top - containerRect.top + scrollTop, bottom: r.bottom - containerRect.top + scrollTop };
      };
      return placeholders(useSegments.getState().segments, tl.id)
        .map((s) => {
          // No DOM row (the editor has no [data-track-id]) → still a box: Ctrl+A and Delete must
          // see it. The marquee computes rows itself from the clip geometry (useTimelineDrag).
          const row = rowOf(s.trackId) ?? { top: 4, bottom: -4 };
          return { id: s.id, trackId: s.trackId, start: s.start, end: s.start + s.duration, top: row.top + 4, bottom: row.bottom - 4 };
        })
        .filter((b): b is NonNullable<typeof b> => b !== null);
    };

    // Shot boxes are segments, not clips (t_134bc6b6): the editor needs a door to their
    // selection + deletion, and this bridge is the only place that sees both sides.
    // Geometry is the SAME the clips use (row top/height), so a marquee takes a box
    // only when it visibly covers it.
    registerSegmentSelection({
      selectedIds: () => useSegments.getState().selectedIds,
      select: (ids) => useSegments.getState().select(ids, 'replace'),
      // Shot undo (t_67a9f769): the editor reads a shot's JSON before deleting it and puts it
      // back on Ctrl+Z — segments are outside the editor's own undo history.
      snapshots: () => useSegments.getState().segments,
      snapshotOf: (id) => useSegments.getState().segments.find((s) => s.id === id) ?? null,
      // clip-relink: a live shot with the same id goes back to its saved JSON too (a relink changes one
      // shot AND drops another — one Ctrl+Z puts both back). A deleted shot is added back, as before.
      restore: (snaps) => {
        const st = useSegments.getState();
        const back = (snaps as unknown as Segment[]).filter((s) => !!s?.id);
        if (back.length) st.setAll(restoreSegmentSnapshots(st.segments, back));
        return back.length;
      },
      // Delete follows the link (t_67a9f769): the same rule as the clip menu.
      linkedShotIdsOf: (clipId) => linkedShotsOf(clipId, useSegments.getState().segments).map((s) => s.id),
      shiftShots: (ids, dt) => {
        const st = useSegments.getState();
        for (const id of ids) {
          const seg = st.segments.find((s) => s.id === id);
          if (seg) st.update(id, { start: Math.max(0, Math.round((seg.start + dt) * 100) / 100) });
        }
      },
      linkedSoundClipIdOf: (segmentId) => {
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        return seg && isSoundLinked(seg) ? (seg.source.clipId ?? null) : null;
      },
      boxes: () => {
        const rows = boxesWithRows();
        return rows ? rows.map(({ id, trackId, start, end, top, bottom }) => ({ id, trackId, start, end, topPx: top, bottomPx: bottom })) : [];
      },
      lockedTrackIds: () => (selectActiveTimeline(getState())?.tracks ?? []).filter((t) => t.locked).map((t) => t.id),
      hits: (start, end, top, bottom) => {
        const st = getState();
        const tl = selectActiveTimeline(st);
        if (!tl) return [];
        const rows = boxesWithRows();
        const byTrack = new Map((rows ?? []).map((r) => [r.trackId, { top: r.top, bottom: r.bottom }]));
        return boxesInRange(
          useSegments.getState().segments, tl.id, start, end, top, bottom,
          (trackId) => byTrack.get(trackId) ?? null,
        );
      },
      deleteSelected: (ids) => {
        const r = deleteShots(ids, { isTrackLocked: (trackId) => !!selectActiveTimeline(getState())?.tracks.find((t) => t.id === trackId)?.locked });
        if (r.deleted) useToastStore.getState().showToast(`Deleted ${r.deleted} shot${r.deleted === 1 ? '' : 's'}.`, 'success');
        if (r.generating) useToastStore.getState().showToast(`${r.generating} shot${r.generating === 1 ? ' is' : 's are'} still making — not deleted.`, 'warning');
        healCards();
        return r;
      },
      isTrackLocked: (trackId) => !!selectActiveTimeline(getState())?.tracks.find((t) => t.id === trackId)?.locked,
    });
    return () => { registerMuybridgeReader(null); registerImportOpener(null); registerShotEditUndo(null); registerSegmentAdder(null); registerClipDeleter(null); registerShotTakeDoors(null); registerTimelineDeleter(null); registerTimelineEditDoor(null); registerSegmentSelection(null); registerTrackAdder(null); registerSoundClipSender(null); registerSoundTimelinePlacer(null); registerShotAudioExporter(null); registerShotTimelineSender(null); registerClipKeyReader(null); registerVersionTrackAboveCopier(null); };
  }, [getState, actions, historyGesture]);

  // Edit-first (#95): the horse screen needs to know whether the editor's OWN timeline
  // has any clips, since that's media too, not just storyboard pictures.
  const timelineHasClips = timelineItems.some(t => t.clipCount > 0);
  const hasSegments = useSegments(s => s.segments.length > 0);

  return (
    <>
      {/* A segment is media-to-be: once one exists the canvas shows (its card is a node there) */}
      <MuybridgePanel {...props} timelineHasClips={timelineHasClips || hasSegments} />
      {/* The GPU clip tool window (maker settings + Prompt), next to the runner it feeds. */}
      <GpuToolWindow />
      {/* Sequence → Finish the Film… (and the AD's finishFilm): the ONE batch door + its panel. */}
      <FinishFilmPanel />
    </>
  );
}
