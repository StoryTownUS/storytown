/* "Put in timeline" (drawer-6, owner 2026-11-15) = Premiere's OVERWRITE edit ("." key) at the playhead (the red line),
   on the target track (V1 video / A1 sound — the first unlocked track of that kind). It covers what is under it from the
   playhead for its length: clips partly under it are trimmed, a clip it lands inside is split around it, nothing ripples
   or moves. That is the editor's own insertAssetsToTimeline with a startTime (its resolveOverlaps = the overwrite), ONE
   setStateWithHistory = ONE Ctrl+Z. Every sink door (Bin "Add to timeline", the AD drawer, the Make box, a canvas
   card's "Add to timeline") lands here through MuybridgeCanvasBridge's sink. Read back by the new asset's id; nothing
   landed → throws (loud). */
import type { EditorState } from '@ltx-editor/views/editor/editor-state';
import type { EditorActions } from '@ltx-editor/views/editor/editor-store';
import type { Asset } from '@ltx-editor/types/project-model';
import { selectActiveTimeline, selectCurrentTime } from '@ltx-editor/views/editor/editor-selectors';
import { formatTime } from '@ltx-editor/views/editor/video-editor-utils';

/** Overwrite `asset` at the playhead on V1 (video) / A1 (sound). Returns "Put on V1 at 00:00:04:14." */
export function overwriteAtPlayhead(getState: () => EditorState, actions: Pick<EditorActions, 'insertAssetsToTimeline'>, asset: Asset): string {
    const kind = asset.type === 'audio' ? 'audio' : 'video';
    const tl = selectActiveTimeline(getState());
    if (!tl) throw new Error('No timeline is open — open one in Muybridge, then try again. Nothing was added.');
    const trackIndex = tl.tracks.findIndex((t) => t.kind === kind && !t.locked);
    if (trackIndex < 0) throw new Error(`Every ${kind === 'audio' ? 'sound' : 'video'} track is locked or missing — unlock one, then try again. Nothing was added.`);
    const at = selectCurrentTime(getState());
    actions.insertAssetsToTimeline({ assets: [asset], trackIndex, startTime: at });
    const placed = selectActiveTimeline(getState())?.clips.find((c) => c.assetId === asset.id && c.trackIndex === trackIndex);
    if (!placed) throw new Error(`It was not put on ${tl.tracks[trackIndex].name} — the editor refused the clip. Nothing was added.`);
    return `Put on ${tl.tracks[trackIndex].name} at ${formatTime(placed.startTime)}.`;
}
