/* ─── Media + export door for the AD (AD-DOOR-3, 2026-11-08) ───────────────────────────────────
   ONE action, TWO doors: every method calls the SAME editor function the File / Edit / clip menu calls:
     openExportWindow → actions.openExportModal          (File → Export Timeline…)
     exportEditPackage → useTimelineXmlExport's handler  (File → Export FCP7 XML… = the Export window's Package =
                        edit-package.ts exportEditPackage: zip of Premiere XML + FCPXML + media, H-RUN-52)
     pickAndImport    → useEditorMediaImport's openImport (File → Import Media… / "Import media here…")
     pickAndReplace   → use-clip-ai replaceFromDisk       (clip right-click → Replace…)
     place            → actions.insertSourceEdit / overwriteSourceEdit (Edit → Insert Edit / Overwrite Edit, the
                        Source monitor holding the whole asset, no marks) at the time asked (the playhead moves there).
   pickAndImport / pickAndReplace open the browser's file picker, which only opens from the director's OWN click —
   the AD tool hands them to a button the director presses (never called straight from the AD's loop).
   Built + registered by VideoEditor (it owns openImport / replaceFromDisk / the XML export) on the Muybridge handle
   (registerMediaExportDoor); null = the editor isn't open → the AD says so.

   The Export window registers its OWN runner while it is open (registerExportRunner): its choices are the window's
   own lists, `start` sets the window's own pickers and presses its own Export button (handleExportVideo /
   handleExportPackage), and it posts its status (progress, saved file name, error) to setExportStatus. */
import type { EditorState } from '@ltx-editor/views/editor/editor-state';
import type { EditorActions } from '@ltx-editor/views/editor/editor-store';
import { selectActiveTimeline, selectAssets } from '@ltx-editor/views/editor/editor-selectors';
import { mediaRole } from '@/lib/bin-grouping';
import type { EditPackageResult } from './edit-package';
import { buildSourceRequestClips, setCurrentTime } from '@ltx-editor/views/editor/editor-actions';

/** One media item in the editor's Assets panel, by id. */
export interface MediaAssetView { id: string; name: string; kind: string; duration: number | null }
/** Where a placed asset would land: one row per new clip (a video brings its sound along). */
export interface PlaceLanding { trackId: string | null; trackName: string | null; kind: string; start: number; end: number }

export interface MediaExportDoor {
  /** The open timeline's name + clip count (null = no timeline). */
  timeline(): { name: string; clipCount: number } | null;
  openExportWindow(): void;
  /** THE Premiere / DaVinci package (the button's own function); resolves with the zip's name + where it went. */
  exportEditPackage(opts?: { fps?: number }): Promise<EditPackageResult>;
  pickAndImport(): void;
  pickAndReplace(clipId: string): Promise<void>;
  assets(): MediaAssetView[];
  /** Dry run (pure): where Insert / Overwrite would put this asset at `time`. null = no unlocked track takes it. */
  planPlace(assetId: string, time: number): PlaceLanding[] | null;
  /** Edit → Insert Edit / Overwrite Edit with the asset at `time`. Returns the new clip ids (empty = nothing landed). */
  place(assetId: string, mode: 'insert' | 'overwrite', time: number): string[];
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const nameOf = (a: { prompt?: string; path?: string; id: string }) =>
  (a.prompt?.replace(/^Imported: /, '') || a.path?.split(/[/\\]/).pop() || a.id).slice(0, 80);

type DoorActions = Pick<EditorActions, 'openExportModal' | 'setCurrentTime' | 'insertSourceEdit' | 'overwriteSourceEdit'>;
export interface MediaExportHooks {
  exportEditPackage: (opts?: { fps?: number }) => Promise<EditPackageResult>;
  openImport: () => void;
  replaceFromDisk: (clipId: string) => Promise<void>;
}

/** Pure (tested): the editor's Assets panel, by id. */
export function readMediaAssets(state: EditorState): MediaAssetView[] {
  return selectAssets(state).map((a) => ({ id: a.id, name: nameOf(a), kind: a.type, duration: typeof a.duration === 'number' ? r3(a.duration) : null }));
}

/** Pure (tested): the Source-monitor edit's own landing plan (buildSourceRequestClips) for a whole asset at `time`. */
export function planPlaceAsset(state: EditorState, assetId: string, time: number): PlaceLanding[] | null {
  const asset = selectAssets(state).find((a) => a.id === assetId);
  if (!asset) return null;
  const plan = buildSourceRequestClips(setCurrentTime(state, time), { asset, sourceIn: null, sourceOut: null, sourceTime: 0 });
  if (!plan) return null;
  const tracks = selectActiveTimeline(state)?.tracks ?? [];
  return plan.newClips.map((c) => ({
    trackId: tracks[c.trackIndex]?.id ?? null, trackName: tracks[c.trackIndex]?.name ?? null, kind: c.type,
    start: r3(c.startTime), end: r3(c.startTime + c.duration),
  }));
}

export function makeMediaExportDoor(getState: () => EditorState, actions: DoorActions, hooks: MediaExportHooks): MediaExportDoor {
  const clipIds = () => new Set((selectActiveTimeline(getState())?.clips ?? []).map((c) => c.id));
  return {
    timeline: () => {
      const tl = selectActiveTimeline(getState());
      return tl ? { name: tl.name, clipCount: tl.clips.length } : null;
    },
    openExportWindow: () => actions.openExportModal(),
    exportEditPackage: (opts) => hooks.exportEditPackage(opts),
    pickAndImport: () => hooks.openImport(),
    pickAndReplace: (clipId) => hooks.replaceFromDisk(clipId),
    assets: () => readMediaAssets(getState()),
    planPlace: (assetId, time) => planPlaceAsset(getState(), assetId, time),
    place: (assetId, mode, time) => {
      const asset = selectAssets(getState()).find((a) => a.id === assetId);
      if (!asset) return [];
      const before = clipIds();
      actions.setCurrentTime(time);
      const params = { asset, sourceIn: null, sourceOut: null, sourceTime: 0 };
      if (mode === 'insert') actions.insertSourceEdit(params); else actions.overwriteSourceEdit(params);
      return [...clipIds()].filter((id) => !before.has(id));
    },
  };
}

/** Pure (tested): what a canvas card holds, the SAME rule its tool menu uses — a picture card ('still') or a
 *  clip card ('clip', MuybridgeCardNode: has a motion video; import card: mediaType video). null = not a media card. */
export function mediaCardType(node: { type?: string; data?: Record<string, unknown> } | null | undefined): 'still' | 'clip' | null {
  if (!node) return null;
  const d = node.data ?? {};
  // A4 (live 2026-11-08): a Bin video placed on the canvas has NO mediaType in its saved data (the
  // card only works it out on screen), so it read as a picture and every video tool refused it.
  // Fall back to the durable key's kind — the SAME rule the card itself uses (bin-grouping mediaRole).
  if (node.type === 'importNode') {
    const kind = d.mediaType ?? (typeof d.mediaKey === 'string' && d.mediaKey ? mediaRole(d.mediaKey) : undefined);
    return kind === 'video' ? 'clip' : 'still';
  }
  if (node.type === 'cardNode') return ((d.motionState as { videoUrl?: string } | undefined)?.videoUrl ?? d.videoUrl) ? 'clip' : 'still';
  return null;
}

/* ── The Export window's own runner (registered by ExportModal while open) ─────────────────── */

export interface ExportChoices {
  codecs: Array<{ id: string; label: string; ext: string }>;
  resolutions: Array<{ label: string; width: number; height: number }>;
  frameRates: number[];
  /** The Quality slider per codec (ProRes has profiles instead → null). */
  quality: Record<string, { min: number; max: number; default: number } | null>;
  proresProfiles: Array<{ profile: number; name: string }>;
  proresRanges: Array<{ id: string; label: string }>;
  hasSubtitles: boolean;
  /** an In/Out pair is set (ProRes "Selected section" needs one). */
  hasSection: boolean;
  clipCount: number;
}
export interface ExportPick {
  kind: 'video' | 'package';
  codec?: string; width?: number; height?: number; fps?: number; quality?: number;
  proresProfile?: number; proresRange?: string; burnSubtitles?: boolean;
}
export interface ExportStatusView {
  status: 'idle' | 'exporting' | 'done' | 'error';
  kind: 'package' | 'video' | null;
  progress: number; step: string; error: string | null;
  /** the saved file name(s) — the browser's own download (never a blob: URL). */
  savedAs: string | null;
  at: number;
}
export interface ExportRunner {
  choices(): ExportChoices;
  /** Set the window's own pickers to `pick`, then press its own Export button for that kind. */
  start(pick: ExportPick): void;
}
