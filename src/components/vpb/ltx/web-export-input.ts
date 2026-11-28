'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — build the web export engine's input from the LTX editor's
   OWN model (Muybridge 6b). Pure, no DOM, tested — the ONE place that turns
   a `TimelineClip[]` into `WebExportClip[]`.

   Every timeline clip (video/image/audio AND text/adjustment — `web-export.ts`
   doesn't draw the latter two yet, card 6a-2 will, via `.source`) becomes one
   `WebExportClip` carrying:
     - its durable `mediaKey` (via `liveMediaKeyFor` — the SAME resolver
       `MuybridgeCanvasBridge`/the sound door use, so the export points at the
       SAME media the clip plays, never a copy);
     - its display `path` as a fallback (`selectClipPathFromAssets` — the live
       active take, matching what the desktop export sends `exportNative`);
     - the clip itself as `.source` (next card's transitions/color/text).
   ═══════════════════════════════════════════════════════════════ */

import type { Asset, TimelineClip, Track } from '@ltx-editor/types/project-model';
import { clipIsOn } from '@ltx-editor/types/project-model';
import { selectClipPathFromAssets, selectLiveAssetForClipFromAssets } from '@ltx-editor/views/editor/editor-selectors';
import { liveMediaKeyFor } from './ltx-persist';
import type { WebExportClip, WebExportInput, WebExportLetterbox, WebExportSettings, WebExportSubtitle } from './web-export';

/** The window's own editor model, already read from its selectors — nothing here reaches
 *  back into a store; `ExportModal.tsx` (vendor) hands this in from `useEditorStore`. */
export interface WebExportEditorModel {
    /** The open project's id (for `liveMediaKeyFor`'s saved-cut fallback). Empty string when
     *  there is no open project — the live maps are tried first regardless. */
    projectId: string;
    /** EVERY timeline clip, unfiltered (video/image/audio/text/adjustment) — `toWebExportInput`
     *  does its own track-enabled filtering so text/adjustment clips on a disabled track are
     *  dropped the same way visible ones are. */
    clips: TimelineClip[];
    tracks: Track[];
    assets: Asset[];
    /** Already built by the window (mirrors the desktop `subtitleData` memo: DEFAULT_SUBTITLE_STYLE
     *  + the track's style + the subtitle's own override). */
    subtitles: WebExportSubtitle[];
    /** Already built by the window (mirrors the desktop `letterbox` memo). */
    letterbox: WebExportLetterbox | null;
}

/** Pure: `model` + the window's chosen settings → the engine's `WebExportInput`. Track-disabled
 *  clips are dropped here (not left to the engine) so a passed-through text/adjustment clip
 *  obeys the same track toggle visible clips do. */
export function toWebExportInput(model: WebExportEditorModel, settings: WebExportSettings): WebExportInput {
    const { projectId, clips, tracks, assets, subtitles, letterbox } = model;

    const liveClips = clips.filter(c => clipIsOn(c, tracks)); // rehearsal 4: a switched-off clip is not drawn either

    const webClips: WebExportClip[] = liveClips.map(clip => {
        const hasMedia = clip.type === 'video' || clip.type === 'image' || clip.type === 'audio';
        // cutout-as-take: the SHOWN take's path (the clip's own `asset` copy is stale after a new take) decides the key.
        const livePath = hasMedia ? (selectClipPathFromAssets(assets, clip) || null) : null;
        const liveAsset = selectLiveAssetForClipFromAssets(assets, clip);
        return {
            id: clip.id,
            type: clip.type,
            mediaKey: hasMedia ? liveMediaKeyFor(livePath ?? clip.asset?.path, clip.assetId ?? undefined, projectId, clip.id) : null,
            path: livePath,
            startTime: clip.startTime,
            duration: clip.duration,
            trimStart: clip.trimStart,
            trimEnd: clip.trimEnd,
            speed: clip.speed || 1,
            reversed: clip.reversed || false,
            flipH: clip.flipH || false,
            flipV: clip.flipV || false,
            opacity: clip.opacity ?? 100,
            trackIndex: clip.trackIndex,
            muted: clip.muted || false,
            volume: clip.volume ?? 1,
            source: liveAsset && liveAsset !== clip.asset ? { ...clip, asset: liveAsset } : clip,
        };
    });

    return { clips: webClips, tracks, subtitles, letterbox, settings };
}
