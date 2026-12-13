// Story Town: the Muybridge editor's READ door for the AD / MCP (handoff step 1, 2026-10-18).
// The editor state lives inside the LTX editor's React context, which the AD (and the MCP live
// bridge) can't reach. While Muybridge is mounted, MuybridgeCanvasBridge registers a getter here —
// same pattern as timeline-sink.ts. When Muybridge is closed the handle is null and the action
// says so loudly ("Open Muybridge first"), never an empty "nothing on the timeline".
//
// Identity by id, never by position: every clip/track/segment is reported with its id.

import type { Segment } from '@/lib/segments';
import type { Job, KeySet } from '@/lib/capability-map';
import {
  linkPictureToSegment, isSoundLinked, inputFactsOf, unlinkShots, keepModelPick, pickAllowsJob,
  keyframesFromWires, setKeyframe, MAX_KEYFRAMES, pickShotJob,
  addSegmentVersionEntry, setCurrentSegmentVersion, type SegmentVersion,
  planShotRelink, jobFromInputs, canonicalLength, isSoundJob,
} from '@/lib/segments';
import { shotInputsOf, shotModeFor, modeName, inputWord } from '@/lib/shot-mode';
import { effectivePick, modeFollowsInputs } from './segment-provider-pick';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { useSegments } from '@/stores/segment-store';
import { registerUndoDoor } from '@/lib/undo/undo-order';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';
import { JOB_LABEL, TOOL_NAME, chosenModel, plainModelName, cantMakeReasonAt, menuRowTruth, truthContextOf } from '@/lib/capability-map';
import { rankShotModels, shotJobLabel } from '@/lib/shot-video-plan';
import { CAPABILITY_MAP, findMenuModel } from '@/lib/menu-models'; // the ONE model list (manifests + research numbers)
import { userKeySet } from '@/lib/capability-keys';
// The "Send to timeline" plan's shapes — the door's result mirrors the plan's report 1:1.
import type { CoveredClip, PlacedClip, SendMode } from './send-to-timeline';
import type { TimelineEditDoor } from './timeline-edit-door';
import { takeLabel } from './take-label';

/** The slice of the LTX editor state this reader needs (kept structural so tests need no editor). */
export interface EditorStateLike {
  editorModel: {
    timelines: Array<{
      id: string; name: string;
      tracks: Array<{ id: string; name: string; kind?: string; type?: string; muted: boolean; locked: boolean; enabled?: boolean }>;
      clips: Array<{
        id: string; assetId: string | null; type: string; trackIndex: number;
        startTime: number; duration: number; trimStart: number; trimEnd: number; speed?: number;
        importedName?: string; takeIndex?: number; muted?: boolean; enabled?: boolean;
        asset: { prompt?: string; path?: string; duration?: number; type?: string } | null;
      }>;
    }>;
    /** The LIVE assets (a new take updates these; a clip's own `asset` copy goes stale until the next save — S3-4). */
    assets?: Array<{ id: string; prompt?: string; path?: string; takes?: Array<{ path: string; width?: number; height?: number; settings?: Record<string, string> }>; activeTakeIndex?: number }>;
  };
  session: {
    transport: { currentTime: number; timelineInOutMap: Record<string, { inPoint: number | null; outPoint: number | null }> };
  };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** S3-4: the take a clip PLAYS, 1-based (= the take number the chat says) — the player's own rule
 *  (selectClipPathFromAssets): its takeIndex, else the asset's active take. undefined = a single file, no takes. */
export function shownTake(c: { takeIndex?: number }, live?: { takes?: Array<{ path: string }>; activeTakeIndex?: number } | null): { take?: number; path?: string } {
  const n = live?.takes?.length ?? 0;
  if (!n) return c.takeIndex != null ? { take: c.takeIndex + 1 } : {};
  const i = Math.max(0, Math.min(c.takeIndex ?? live!.activeTakeIndex ?? n - 1, n - 1));
  return { take: i + 1, path: live!.takes![i].path };
}

/** SHIP R-10: THE take number of a clip in a readTimeline snapshot — every reader (the AD's read-back, the chat,
 *  readTimeline) says this one number (1-based, = shownTake). A single file without takes is take 1. */
export function shownTakeOfClip(c: { take?: number }): number { return c.take ?? 1; }

function fileName(path?: string): string | undefined {
  if (!path || /^(blob:|data:)/.test(path)) return undefined;
  const clean = path.split('?')[0].replace(/^[a-z][a-z0-9+.-]*:(?!\/\/)/i, '');   // local:Name.wav → Name.wav
  return decodeURIComponent(clean.slice(clean.lastIndexOf('/') + 1)) || undefined;
}

export interface TimelineSnapshot {
  /** AD-1/Hole 3: the SHOTS, one compact line each, FIRST — the ids the AD must have to target
   *  a shot by name ("shot 3"). The rest of the snapshot (clips especially) is long and gets cut
   *  by the 6000-char studio-note cap, so this list is deliberately tiny and goes at the top. */
  shots: string[];
  /** AD-FIX K2 (MT-2): each made shot's takes from their own records (the engine each was MADE on), by shot id. */
  takeFacts?: Record<string, ShotTakeFacts>;
  timeline: { id: string; name: string } | null;
  otherTimelines: Array<{ id: string; name: string }>;
  tracks: Array<{ id: string; name: string; kind: 'video' | 'audio' | string; muted: boolean; locked: boolean }>;
  clips: Array<{
    id: string; trackId: string | null; trackName: string | null; kind: string;
    start: number; end: number; duration: number;
    name: string; assetId: string | null; assetName?: string;
    sourceIn: number; sourceOut: number | null; speed: number; take?: number; muted: boolean;
    /** rehearsal 5 G5: false = the clip is turned off (clip menu Enable / Disable) — it plays and exports nothing. */
    on: boolean;
  }>;
  segments: Array<{
      id: string; job: string; trackId: string; start: number; end: number; status: string;
      prompt: string; engine: string | null; clipId: string | null; error?: string;
      /** Lost-clip fix (t_f88a92d1): set while a take is still running (already billed) and
       *  hasn't landed. `status` stays 'generating' here too — the AD must never say this
       *  shot "failed" just because it's still being made. */
      stillBeingMade?: boolean;
      /** A KEYFRAMES shot's pictures and their times, in time order — THE ONE source
       *  (`Segment.keyframes`), so the AD reads what the Inputs list shows and the wires derived.
       *  Absent on every other kind of shot. */
      keyframes?: Array<{ at: number; key: string }>;
  }>;
  /** Storyboard pictures arranged on the canvas, in story order — for AD tools that need
   *  to know which pictures to cut the music to. Each entry is one storyboard shot with its
   *  id, label, action text, and durable picture key (or null if no picture yet). */
  pictures: Array<{ shotId: string; label: string; action: string; pictureKey: string | null }>;
  drafts: number;
  playhead: number;
  inPoint: number | null;
  outPoint: number | null;
  selectedClipIds: string[];
  length: number;
}

/* ─── AD-1 (Hole 3): the compact SHOTS list, FIRST in the read ───
   The model only receives the timeline snapshot up to STUDIO_NOTE_MAX (6 000 chars, ad-loop.ts).
   Clips are long, so the `segments` array (which carries the shot ids the AD needs to target
   "shot 3") was getting cut. This is the fix: one SHORT line per shot, serialized before
   everything else, so the ids always reach the model. Same list is built here — the ONE door the
   canvas reader already uses — never a copy inside the AD tool.

   One line per shot, in time order (1-based number, so the director can say "shot 3"):
     #2 s3-ab12  1.0–6.0 s · Text to Video · LTX 2.5 Fast · linked to music: yes · made
   Fields: number, id, start–end seconds, the card-foot type word (TOOL_NAME ?? JOB_LABEL — the
   SAME word the shot card shows), the model, whether it is still linked to its sound, and made. */
export const shotModelName = (seg: Pick<Segment, 'job' | 'duration' | 'modelPick'> & Partial<Pick<Segment, 'startFrom' | 'lastKey' | 'refKeys' | 'inputVideoKey' | 'inputAudioKey'>>): string => {
  // ONE action, TWO doors (AD-6): this is the SAME default-pick rule the card foot uses — the card's
  // `useSegmentPlan.chosen` is `chosenModel(rankModels(...), modelPick)`, spelled here with the same
  // two exported functions + the SAME display formatter (`plainModelName`). Never an AD-only copy and
  // never the string 'best available' (the live bug: the AD said "best available" while the card foot
  // showed the real model, "Audio to Video · LTX 2.5 Fast").
  const keys = userKeySet();
  const ranked = rankShotModels(CAPABILITY_MAP, seg, keys, seg.duration); // FIX O1: the Start from's engines
  const chosen = chosenModel(ranked, seg.modelPick);
  if (!chosen && seg.modelPick) { const m = findMenuModel(seg.modelPick); return `${m ? plainModelName(m) : seg.modelPick} (picked — it has no ${shotJobLabel(seg)} mode; pick another engine)`; }
  if (!chosen) return 'no model for your keys';
  return plainModelName(chosen.model);
};

/** AD-FIX K2 (MT-2): a shot's takes as their OWN records say — the engine each take was MADE on (`settings.Model`),
 *  apart from the engine the shot is set to now. */
export interface ShotTakeFacts { models: Array<string | undefined>; active: number;
  /** each take's label (take-label `takeLabel`: "Take 4 · 4420 × 1872 · Finished with …") — the words the AD names it by */
  labels?: string[] }
/** "takes: 1 made on Kling 4.0, 2 made on Kling 4.0 (showing)" — '' when the shot has no takes. Pure (tested). */
export function takeFactsWords(t?: ShotTakeFacts): string {
  if (!t?.models.length) return '';
  if (t.labels?.length) return `takes: ${t.labels.map((l, i) => `${l}${i === t.active ? ' (showing)' : ''}`).join(', ')}`;
  return `takes: ${t.models.map((m, i) => `${i + 1} made on ${m || 'an engine not recorded'}${i === t.active ? ' (showing)' : ''}`).join(', ')}`;
}

/** Pure (tested): the compact one-line-per-shot list that must survive the note cap (AD-1/Hole 3).
 *  MT-2: with `takes`, the model column reads "shot now set to X" and each take says the engine it was made on. */
export function shotLines(segments: readonly Segment[], takes?: ReadonlyMap<string, ShotTakeFacts>): string[] {
  return [...segments]
    .sort((a, b) => a.start - b.start)
    .map((s) => {
      const label = shotJobLabel(s); // FIX O1 / GUARD Q2: THE job word
      const linked = isSoundLinked(s) ? 'yes' : 'no';
      const made = s.pendingJob ? 'still being made' : s.status === 'done' ? 'made' : s.status === 'generating' ? 'making' : s.status === 'failed' ? 'failed' : 'not made';
      // H-RUN-42: the card's own name ("Shot 1A" / "Shot B"), never a list number the AD could reuse for another thing.
      const t = takeFactsWords(takes?.get(s.id));
      // rehearsal 5 G8: the clip's versions — the SAME count + number listClipVersions says (shownVersionNumber).
      const vn = shownVersionNumber(s);
      const v = vn ? ` · versions: ${vn.of}, showing version ${vn.n}` : '';
      return `${shotName(s.id, segments)} · ${s.id}  ${r3(s.start)}–${r3(s.start + s.duration)} s · ${label} · ${t ? 'shot now set to ' : ''}${shotModelName(s)} · linked to music: ${linked} · ${made}${t ? ` · ${t}` : ''}${v}`;
    });
}

/** Pure: editor state + segments → what the AD reads. Clips sorted by start, then track. */
export function buildTimelineSnapshot(
  state: EditorStateLike, segments: readonly Segment[],
  opts: { activeTimelineId: string | null; selectedClipIds?: Iterable<string>; pictures?: TimelineSnapshot['pictures'] },
): TimelineSnapshot {
  const tls = state.editorModel.timelines;
  const activeId = opts.activeTimelineId ?? tls[0]?.id ?? null;
  const tl = tls.find((t) => t.id === activeId) ?? null;
  const tracks = tl?.tracks ?? [];
  const io = (activeId && state.session.transport.timelineInOutMap[activeId]) || { inPoint: null, outPoint: null };
  const clips = (tl?.clips ?? []).map((c) => {
    const track = tracks[c.trackIndex];   // the vendor model stores the index; we REPORT the id
    const speed = c.speed ?? 1;
    // S3-4: read the LIVE asset (by id) — the clip's own copy still names take 1 after a new take landed.
    const live = c.assetId ? state.editorModel.assets?.find((a) => a.id === c.assetId) : undefined;
    const shown = shownTake(c, live);
    const asset = live ? { prompt: live.prompt ?? c.asset?.prompt, path: shown.path ?? live.path ?? c.asset?.path } : c.asset;
    return {
      id: c.id,
      trackId: track?.id ?? null,
      trackName: track?.name ?? null,
      kind: c.type,
      start: r3(c.startTime), end: r3(c.startTime + c.duration), duration: r3(c.duration),
      name: c.importedName || asset?.prompt || fileName(asset?.path) || c.type,
      assetId: c.assetId,
      assetName: fileName(asset?.path),
      sourceIn: r3(c.trimStart),
      // Source out = where in the file this clip stops. From the clip itself (in + length × speed):
      // the asset's stored duration can be the generator's nominal length, not the file's (live: 6 vs 5 s).
      sourceOut: r3(c.trimStart + c.duration * speed),
      speed,
      take: shown.take,
      muted: !!c.muted,
      on: c.enabled !== false,
    };
  }).sort((a, b) => a.start - b.start || (a.trackName ?? '').localeCompare(b.trackName ?? ''));
  const segs = segments.filter((s) => s.timelineId === activeId);
  // MT-2: each shot's takes from the clip's LIVE asset (the take record), never the shot's current engine.
  const takes = new Map<string, ShotTakeFacts>();
  for (const s of segs) {
    const c = s.clipId ? tl?.clips.find((x) => x.id === s.clipId) : undefined;
    const live = c?.assetId ? state.editorModel.assets?.find((a) => a.id === c.assetId) : undefined;
    if (!c || !live?.takes?.length) continue;
    const n = live.takes.length;
    takes.set(s.id, { models: live.takes.map((k) => k.settings?.Model), labels: live.takes.map((k, i) => takeLabel(i + 1, k)), active: Math.max(0, Math.min(c.takeIndex ?? live.activeTakeIndex ?? n - 1, n - 1)) });
  }
  return {
    shots: shotLines(segs, takes),
    takeFacts: Object.fromEntries(takes),
    timeline: tl ? { id: tl.id, name: tl.name } : null,
    otherTimelines: tls.filter((t) => t.id !== activeId).map((t) => ({ id: t.id, name: t.name })),
    tracks: tracks.map((t) => ({ id: t.id, name: t.name, kind: t.kind ?? t.type ?? 'video', muted: t.muted, locked: t.locked })),
    clips,
    segments: segs.map((s) => ({
      id: s.id, job: s.job, trackId: s.trackId, start: r3(s.start), end: r3(s.start + s.duration), status: s.status,
      prompt: s.prompt, engine: s.modelPick || null, clipId: s.clipId ?? null, ...(s.error ? { error: s.error } : {}),
      ...(s.pendingJob ? { stillBeingMade: true } : {}),
      // A keyframed shot hands the AD its picture times (the ONE source: `seg.keyframes`), so
      // "what are shot N's keyframe times?" is answered from the same list the Inputs tab shows.
      ...(s.keyframes?.length ? { keyframes: [...s.keyframes].sort((a, b) => a.at - b.at).map((k) => ({ at: r3(k.at), key: k.key })) } : {}),
    })),
    pictures: opts.pictures ?? [],
    drafts: segments.filter((s) => !s.timelineId).length,
    playhead: r3(state.session.transport.currentTime),
    inPoint: io.inPoint, outPoint: io.outPoint,
    selectedClipIds: [...(opts.selectedClipIds ?? [])],
    length: r3(clips.reduce((m, c) => Math.max(m, c.end), 0)),
  };
}

type Reader = () => TimelineSnapshot;
type Opener = () => void;
/** The card's own Make it (use-segment-runner `run`), registered while Muybridge is mounted. */
type Maker = (segmentId: string, pin?: string) => Promise<import('./use-segment-runner').SegmentRunResult>;
const g = globalThis as unknown as { __stMuybridgeHandle?: { readTimeline: Reader | null; openImportTimeline?: Opener | null; pendingImport?: PendingImport | null; makeSegment?: Maker | null } };
g.__stMuybridgeHandle ??= { readTimeline: null };

/** A timeline the AD parsed, waiting for the editor's OWN Import Timeline window to pick it up. */
export interface PendingImport { parsed: import('@/vendor/ltx-editor/frontend/lib/timeline-import').ParsedTimeline; fileName: string }

/** MuybridgeCanvasBridge registers the editor's own "open Import Timeline" action while mounted. */
export function registerImportOpener(fn: Opener | null): void { g.__stMuybridgeHandle!.openImportTimeline = fn; }
export function getImportOpener(): Opener | null { return g.__stMuybridgeHandle!.openImportTimeline ?? null; }
export function setPendingImport(p: PendingImport | null): void { g.__stMuybridgeHandle!.pendingImport = p; }
/** Read without clearing — the window's open effect can run twice in dev (React StrictMode). */
export function peekPendingImport(): PendingImport | null { return g.__stMuybridgeHandle!.pendingImport ?? null; }
/** Clear it — when the Import Timeline window closes (imported or cancelled). */
export function takePendingImport(): PendingImport | null {
  const p = g.__stMuybridgeHandle!.pendingImport ?? null;
  g.__stMuybridgeHandle!.pendingImport = null;
  return p;
}

/** MuybridgeCanvasBridge calls this while mounted; null on unmount. */
export function registerMuybridgeReader(fn: Reader | null): void {
  g.__stMuybridgeHandle!.readTimeline = fn;
}

/** AD result check (ad-landing-check): the clip on the timeline + the vault key behind its CURRENT
 *  take, read live (same liveMediaKeyFor the sound door uses). null = no such clip / Muybridge closed.
 *  Read-only. Registered by MuybridgeCanvasBridge while mounted. */
/** `savedMediaKey` = the key the saver would write (ltx-persist `durableClipKey`); null = lost on reload (H-RUN-109). */
export type ClipKeyReader = (clipId: string) => { kind: string; mediaKey: string | null; savedMediaKey?: string | null;
  /** The SHOWN take's measured size (source-size `sourceSizeOf` — what its take label says; never the asset's first
   *  take or the asked size) — said on the ask card BEFORE a run. Absent = not measured yet. */
  width?: number; height?: number; seconds?: number;
  /** LTX-8: every take with the vault key the SAVER writes (null = lost on reload) + its recorded settings. */
  takes?: SavedTake[] } | null;
export interface SavedTake { take: number; key: string | null; active: boolean; settings?: Record<string, string>;
  /** take-reuse: the shot request that made this take (take-reuse `ShotTakeRecipe`) — only shot-generation takes. */
  recipe?: Record<string, unknown>;
  /** SOURCE-SIZE TRUTH: the take's measured pixels (source-size `sourceSizeOf`); absent = not measured yet. */
  width?: number; height?: number }
export function registerClipKeyReader(fn: ClipKeyReader | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).clipKey = fn; }
export function getClipKeyReader(): ClipKeyReader | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).clipKey as ClipKeyReader) ?? null; }

/** null = Muybridge isn't open (the action must say so loudly). */
export function getMuybridgeReader(): Reader | null {
  return g.__stMuybridgeHandle!.readTimeline;
}

/** bin-labels (owner 2026-12-08): where a Bin file plays on the OPEN timeline — its shot's card name, the take number
 *  (1-based, the take list's own) and that take's record — by the file's vault key (the saver's key, else the live one).
 *  Empty when Muybridge is closed: the Bin then shows no "From", never a guess. Read-only. */
export interface MediaWhere { clipId: string; shot: string | null; take: number; settings?: Record<string, string> }
export function mediaWhereMap(): Map<string, MediaWhere> {
  const out = new Map<string, MediaWhere>();
  const snap = getMuybridgeReader()?.();
  const keyOf = getClipKeyReader();
  if (!snap || !keyOf) return out;
  const segs = useSegments.getState().segments;
  for (const c of snap.clips) {
    const r = keyOf(c.id);
    if (!r) continue;
    const seg = snap.segments.find((x) => x.clipId === c.id);
    const shot = seg ? shotName(seg.id, segs) : null;
    const takes = r.takes?.length ? r.takes : [{ take: 1, key: r.savedMediaKey ?? r.mediaKey, active: true } as SavedTake];
    for (const t of takes) if (t.key && !out.has(t.key)) out.set(t.key, { clipId: c.id, shot, take: t.take, ...(t.settings ? { settings: t.settings } : {}) });
  }
  return out;
}

/** Restyle / Reimagine a clip (the clip menu's own function, registered by use-clip-ai while the editor is open). */
/** rehearsal 4: `made` = the new take's REAL pixels (probed from the file), `source` = the clip's — an engine may pick its own
 *  size (Kling O3 Edit: fal documents none; 1648×720 in → 1452×632 out), so the reply says `made`, never the source size. */
export type ClipChangeResult = { ok: true; clipId: string; take: number; engine: string; seconds: number; cell?: string; made?: { w: number; h: number }; source?: { w: number; h: number };
  /** take-shape-fit-2: the landing's fit line (lib/take-fit landChangeTake) — said as is. */ note?: string } | { ok: false; error: string };
/** rehearsal 4: the one size line for a changed clip — the real output size, and plainly when it is not the source's. */
export function madeSizeWords(r: { made?: { w: number; h: number }; source?: { w: number; h: number } }): string {
  if (!r.made) return 'its size could not be read';
  const m = `${r.made.w}×${r.made.h}`;
  return r.source && (r.source.w !== r.made.w || r.source.h !== r.made.h) ? `made at ${m} — the engine picked that size, not your clip's ${r.source.w}×${r.source.h}` : `made at ${m}`;
}
/** `engine` = the engine the director named; `cell` = the grid cell the pay card priced (the run must be it). */
type ClipChanger = (job: { kind: 'restyle' | 'reimagine'; clipId: string; prompt: string; engine?: string; cell?: string; /** SOURCE-SIZE TRUTH: run ON this take, by id (its vault key) — never a switch */ takeKey?: string }) => Promise<ClipChangeResult>;
export function registerClipChanger(fn: ClipChanger | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).changeClip = fn; }
export function getClipChanger(): ClipChanger | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).changeClip as ClipChanger) ?? null; }

/** Switch a clip's take — the SAME editor action the card's Take button and the timeline arrows call
 *  (setClipTakeIndex; its linked sound follows). Registered by use-clip-ai while the editor is open. */
/** `label` = the take's take-label words ("Take 4 · 4420 × 1872 · Finished with …") — what the AD says. */
type TakeSwitcher = (clipId: string, takeIndex: number) => { ok: true; take: number; of: number; label?: string } | { ok: false; error: string };
export function registerTakeSwitcher(fn: TakeSwitcher | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).switchTake = fn; }
export function getTakeSwitcher(): TakeSwitcher | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).switchTake as TakeSwitcher) ?? null; }

/** take-recipe (owner 2026-12-11): fills an OLD take's missing size (measured from its file) and maker (recovered from
 *  the records the app holds) ONCE, saved onto that take (by its file path) — registered by use-clip-ai; called by the
 *  clip menu's take row when it shows a take missing either. */
type TakeRecipeFiller = (assetId: string, path: string) => Promise<void>;
export function registerTakeRecipeFiller(fn: TakeRecipeFiller | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).fillTakeRecipe = fn; }
export function getTakeRecipeFiller(): TakeRecipeFiller | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).fillTakeRecipe as TakeRecipeFiller) ?? null; }

/* ─── TOOLS-A (2026-11-07): a timeline segment's clip keeps every tool result as a VERSION ───
   "Results = versions… like takes on a shot" (owner). A version rides on the clip's asset's OWN
   `takes[]` (identity: `takeIndex`) so it persists for free through ltx-persist's existing
   per-take MediaKey map — never a second parallel media store. `addSegmentVersion` is the ONE
   door every tool, the right-click menu and (later) the AD call to land a result; `setSegmentVersion`
   is the ONE door to switch which one is showing. Both update the SEGMENT (versions metadata) AND
   drive the real clip through registered doors — never one without the other, or the badge and the
   clip could disagree about what's playing. */

/** Resolves a MediaKey into a new take on a clip (and shows it) — registered by use-clip-ai while
 *  Muybridge is open. Returns the NEW take's index (0-based, same units as `TakeSwitcher`). A
 *  MediaKey that can't be resolved to bytes in this browser is a loud `ok:false`, never a black clip. */
export type SegmentVersionApplier = (clipId: string, mediaKey: string,
  /** take-recipe (owner 2026-12-11): who made it (+ the card) — the applier MEASURES the saved file for the size. */
  made: Omit<import('@/lib/image-recipe').TakeRecipe, 'size'>,
  settings?: Record<string, string>,
  /** Finish the film (2026-11-23): `ownAsset` = the result becomes the clip's OWN new asset (same in/out, same length),
   *  so another timeline that shares the old asset (the original cut the Finished timeline was copied from) is untouched. */
  opts?: { ownAsset?: boolean;
    /** cutout-as-take: the new take is see-through (a Matte cut-out) — the take carries `hasAlpha`. */
    alpha?: boolean;
    /** take-no-switch: add the take, the clip keeps showing the take it showed. */
    keepShown?: boolean }) => Promise<{ ok: true; takeIndex: number } | { ok: false; error: string }>;
export function registerSegmentVersionApplier(fn: SegmentVersionApplier | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).applySegmentVersion = fn; }
export function getSegmentVersionApplier(): SegmentVersionApplier | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).applySegmentVersion as SegmentVersionApplier) ?? null; }

/** Switches which version a clip shows, by MEDIA KEY (TOOLS-A review fix — identity by id, never
 *  array position: `takeIndex` can shift under a version when an earlier take is deleted). The
 *  implementation (use-clip-ai.ts) resolves `mediaKey` against the clip's CURRENT base path and
 *  takes[] at switch time — it is the asset's base media ("the Original") when the key matches the
 *  base, else whichever take holds it now, else a loud `ok:false`. Registered by use-clip-ai. */
export type SegmentVersionSwitcher = (clipId: string, mediaKey: string) => { ok: true } | { ok: false; error: string };
export function registerSegmentVersionSwitcher(fn: SegmentVersionSwitcher | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).switchSegmentVersion = fn; }
export function getSegmentVersionSwitcher(): SegmentVersionSwitcher | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).switchSegmentVersion as SegmentVersionSwitcher) ?? null; }

/** "Put this version on a track above": copies a version's media onto a NEW clip, same time + length,
 *  on an empty video track (adding one if none is free) — the segment's OWN clip is untouched.
 *  Registered by MuybridgeCanvasBridge while Muybridge is open (it owns tracks/addTrack). */
export type VersionTrackAboveCopier = (args: { clipId: string; mediaKey: string; name: string;
  /** matte-to-timeline: the file is see-through — `masterKey` = its ProRes 4444 + alpha master (the package's file). */
  alpha?: { masterKey: string } }) => Promise<{ ok: true; trackId: string; clipId?: string; trackName?: string } | { ok: false; error: string }>;
export function registerVersionTrackAboveCopier(fn: VersionTrackAboveCopier | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).versionTrackAbove = fn; }
export function getVersionTrackAboveCopier(): VersionTrackAboveCopier | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).versionTrackAbove as VersionTrackAboveCopier) ?? null; }

/** TOOLS-D1 (2026-11-07): THE one door for "add a Tool card (Matte/Merge) wired to a timeline
 *  clip" — one action, two doors (the timeline clip's right-click "Tools" menu AND, next card,
 *  the AD). The canvas registers the body on mount (finds the shot card by clip id, builds the
 *  node via `newMatteNode`/`newMergeNode`, wires it through `resolveMatteConnection`/
 *  `resolveMergeConnection` — see `tool-card-door.ts`'s `planToolCardForClip`); null = Muybridge
 *  isn't mounted (the caller says so loudly, never a silent no-op). */
export type ToolCardAdder = (kind: 'matte' | 'merge' | 'grade' | import('@/components/vpb/finishing-cards').FinishingKind, clipId: string) => { ok: true; cardId: string } | { ok: false; error: string };
export function registerToolCardAdder(fn: ToolCardAdder | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).addToolCard = fn; }
export function getToolCardAdder(): ToolCardAdder | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).addToolCard as ToolCardAdder) ?? null; }
/** merge-over (owner 2026-11-27): the canvas adds + wires a Merge card for a Matte card over a background shot
 *  (`planMergeOver`, tool-card-door.ts; one undo step). Called only by matte-card-run `mergeOverFromMatte`. */
export type MergeOverAdder = (matteCardId: string, backgroundSegmentId: string) => { ok: true; cardId: string } | { ok: false; error: string };
export function registerMergeOverAdder(fn: MergeOverAdder | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).mergeOver = fn; }
export function getMergeOverAdder(): MergeOverAdder | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).mergeOver as MergeOverAdder) ?? null; }
/** A4 (2026-11-08): the same tool card, wired to a loose VIDEO card on the canvas (by its card id). */
export type CardToolCardAdder = (kind: Parameters<ToolCardAdder>[0], cardNodeId: string) => ReturnType<ToolCardAdder>;
export function registerCardToolCardAdder(fn: CardToolCardAdder | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).addToolCardToCard = fn; }
export function getCardToolCardAdder(): CardToolCardAdder | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).addToolCardToCard as CardToolCardAdder) ?? null; }

/* ─── AD-DOOR-1 (2026-11-08): the canvas's CARD doors ─────────────────────────────────────────
   ONE action, TWO doors: each entry is the SAME function the canvas's own menu / card picker /
   Bin drag runs (MuybridgeNodeGraph.tsx: handleAddPrompt…handleAddGroup, the buildOn*Change
   handlers, deleteNode, duplicateNode, handleGroupSelected, handleUngroup, placeBinAssetCard).
   Values are checked against the real preset lists in `canvas-card-door.ts` BEFORE they reach here.
   Null = Muybridge isn't mounted — the AD says so, never a pretend card. Ids only, never positions. */
/** `existing`: the card was already on the canvas (putBibleEntry: one card per entry) — nothing new placed. */
export type CanvasCardDoorResult = { ok: true; cardId: string; existing?: boolean } | { ok: false; error: string };
/** `free`: step down past any card already at the spot (New picture — never stacked on another card). */
export interface CanvasCardSpot { x?: number; y?: number; nearNodeId?: string; free?: boolean }
export interface CanvasCardDoors {
    /** The Add Node menu's item for `kind`, with the card's first values (null = the menu's defaults). */
    add: (kind: import('./canvas-card-door').CanvasCardKind, at: CanvasCardSpot, write: import('./canvas-card-door').CardWrite | null) => CanvasCardDoorResult;
    /** The card body's own picker handler (onTextChange / onEmotionChange / onFxChange / onTransitionChange / onCropChange / onLabelChange). */
    set: (cardId: string, write: import('./canvas-card-door').CardWrite) => { ok: true } | { ok: false; error: string };
    /** The card menu's Delete (the AD asks first through the tool's destroys()). */
    remove: (cardId: string) => { ok: true } | { ok: false; error: string };
    /** The card menu's Duplicate — returns the copy's id. */
    duplicate: (cardId: string) => CanvasCardDoorResult;
    /** Group selected — the cards named by id. Returns the group's id. */
    group: (cardIds: string[], label?: string) => CanvasCardDoorResult;
    /** The group's Ungroup — the cards stay, the box goes. */
    ungroup: (groupId: string) => { ok: true } | { ok: false; error: string };
    /** The Bin drag-and-drop onto the canvas, for the Bin item with this id. */
    putBinAsset: (assetId: string, at: CanvasCardSpot) => CanvasCardDoorResult;
    /** A Story Bible card (bible-canvas.ts) — holds only { kind, entityId }; entityId null = asks for a name first. */
    putBibleEntry: (kind: import('../bible-canvas').BibleCardKind, entityId: string | null, at: CanvasCardSpot) => CanvasCardDoorResult;
    /** A Coverage & Blocking card (coverage-card.ts) — holds only { sceneId, locationId }; null = the card asks for the location. */
    putCoverageCard: (data: import('../coverage-card').CoverageCardData, at: CanvasCardSpot) => CanvasCardDoorResult;
    /** previs-4-card: the Previs card of a BIRTH shot (storyboard shot row id) — one per shot; already there → that card. */
    putPrevisCard?: (shotRowId: string, at: CanvasCardSpot) => CanvasCardDoorResult;
    /** Canvas right-click "New picture": the Image tool EMPTY on Generate, landing at `at`; `refs` (MediaKeys) arrive as its References (@1, @2). */
    openNewPicture: (at?: { x: number; y: number }, refs?: Array<{ mediaKey: string; label: string }>) => void;
    /** Job 4: keep a just-placed card IN VIEW — re-checked while the canvas settles (a canvas the AD just opened restores
     *  its camera / runs its one-time tidy AFTER the card landed); a card outside the view is centred, zoom kept. */
    reveal?: (cardId: string) => void;
    /** Read one card's node back (type + data), by id. null = not on the canvas. */
    read: (cardId: string) => { id: string; type?: string; data: Record<string, unknown> } | null;
    /** EVERY card + cable on the canvas, live (the canvas's own nodes/edges, never a copy) — the AD's readCanvas. */
    list?: () => { nodes: CanvasNodeView[]; edges: CanvasEdgeView[] };
    /** Canvas right-click → Tools → Merge / Matte / Refine / Upscale / Decompression / Grade: the SAME handler
     *  (handleAddMerge / Matte / Finishing / Grade), an unwired card at the spot. Returns the new card's id. */
    addToolCardAt?: (kind: 'matte' | 'merge' | 'grade' | import('@/components/vpb/finishing-cards').FinishingKind, at: CanvasCardSpot) => CanvasCardDoorResult;
    /** Canvas right-click → Make → Shot: a draft shot card (not on the timeline yet) at the spot — the menu's addDraftShotAt. */
    addDraftShot?: (at: CanvasCardSpot) => CanvasCardDoorResult;
    /** A card's right-click "Add to timeline" (addNodeToTimeline → the timeline sink, Overwrite at the playhead on V1 / A1).
     *  Resolves with the sink's line; rejects with plain words (no clip / sound on the card, no timeline). */
    addToTimeline?: (cardId: string) => Promise<string>;
    /** leftovers-ad 3: does the card carry a clip or sound "Add to timeline" can place? (the card menu's own hasMedia test) */
    hasClipOrSound?: (cardId: string) => boolean;
}
export interface CanvasNodeView { id: string; type?: string; position: { x: number; y: number }; data: Record<string, unknown>; width?: number; height?: number }
export interface CanvasEdgeView { id: string; source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }
export function registerCanvasCardDoors(d: CanvasCardDoors | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).canvasCardDoors = d; }
export function getCanvasCardDoors(): CanvasCardDoors | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).canvasCardDoors as CanvasCardDoors) ?? null; }

/** TOOLS-D2b (2026-11-07): the canvas's graph accessors for RUNNING a tool card (Matte/Merge) —
 *  exactly the deps the card's own "Make it" button hands `runMatteCard`/`resumeMatteCard`/
 *  `runMergeCard` (matte-card-run.ts / merge-card-run.ts). The AD's `makeToolCard` tool
 *  (ad-muybridge-tools.ts) reads this through the module namespace by the EXACT name
 *  `getToolCardRunDeps` — it is structurally compatible with `MatteCardRunDeps`/`MergeCardRunDeps`
 *  so the AD hands it straight through with no copy. Same global handle slot as `addToolCard`.
 *  Registered by `MuybridgeNodeGraph` while mounted; null on unmount (the AD then says it can't
 *  run the card yet, never a fake success). */
export interface ToolCardRunDeps {
  getNodes(): Array<{ id: string; type?: string; data?: Record<string, unknown> }>;
  getEdges(): Array<{ source: string; target: string; targetHandle?: string | null }>;
  updateCardData(cardId: string, patch: Record<string, unknown>): void;
  clipKeyOfNode(nodeId: string): string | undefined;
}
export function registerToolCardRunDeps(d: ToolCardRunDeps | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).toolCardRunDeps = d; }
export function getToolCardRunDeps(): ToolCardRunDeps | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).toolCardRunDeps as ToolCardRunDeps) ?? null; }

/** The take's recipe from addSegmentVersion's opts: the model the settings name, else `madeBy`; the card as its tool. */
const madeOf = (o: { madeBy: string; card?: string; settings?: Record<string, string> }) => ({ modelName: o.settings?.Model?.trim() || o.madeBy, ...(o.card ? { tool: o.card } : {}) });

export type AddSegmentVersionResult = { ok: true; version: SegmentVersion } | { ok: true; version?: undefined; targetClipId: string } | { ok: false; error: string };
/** THE door every tool, the clip's right-click menu, and (TOOLS-D) the AD call to land a result as
 *  a new version — adds it AND makes it current (unless `keepShown`). Never push onto `seg.versions` directly. */
export async function addSegmentVersion(segmentId: string, opts: { mediaKey: string; name: string;
  /** take-recipe (owner 2026-12-11): WHO made it — the model's official name (manifest `name`), never an id. Written
   *  onto the take (its `Model` row, unless `settings.Model` already says it). */
  madeBy: string;
  /** The Change it card's shown name ("Day to Night") — the take's `Made with` row. */
  card?: string;
  /** take settings (e.g. an HDR take's EXR_KEY) */ settings?: Record<string, string>;
  /** Finish the film (2026-11-23): land the result on THIS clip of the open timeline (the shot's copy in a Finished
   *  timeline) as its own media — the shot's own clip and its versions list are not touched (the card keeps the version). */
  targetClipId?: string;
  /** cutout-as-take (owner 2026-11-27): the result is see-through — its take shows the tracks below. */
  alpha?: boolean;
  /** take-no-switch (owner 2026-12-10, TAKES RULE): add the take WITHOUT switching the shown one (clip AND badge) — a
   *  Change it result. Switching stays its own action (setSegmentVersion / the clip menu's Take N / the AD's switch). */
  keepShown?: boolean }): Promise<AddSegmentVersionResult> {
  const st = useSegments.getState();
  const seg = st.segments.find((s) => s.id === segmentId);
  if (!seg) return { ok: false, error: `There is no shot "${segmentId}".` };
  if (opts.targetClipId) {
    if (!opts.mediaKey) return { ok: false, error: 'No media to put on the clip.' };
    const apply = getSegmentVersionApplier();
    if (!apply) return { ok: false, error: 'Muybridge is not open — open it to put the result on the timeline.' };
    const r = await apply(opts.targetClipId, opts.mediaKey, madeOf(opts), opts.settings, { ownAsset: true });
    return r.ok ? { ok: true, targetClipId: opts.targetClipId } : { ok: false, error: r.error };
  }
  if (!seg.clipId) return { ok: false, error: 'This shot has no clip on the timeline yet — nothing to add a version to.' };
  if (!opts.mediaKey) return { ok: false, error: 'No media to add as a version.' };
  const applier = getSegmentVersionApplier();
  if (!applier) return { ok: false, error: 'Muybridge is not open — open it to add a version.' };
  // Snapshot what the clip REALLY shows RIGHT NOW, before swapping — the only chance to name
  // "Original" honestly (it must be the clip's own current media, not a guess at the asset's base
  // — a clip can be showing take N when the first tool ever runs on it). Only needed the first
  // time (every later call already has one in the list). No durable key yet (clip never saved) →
  // a loud refusal BEFORE touching the clip, never a version with no Original to go back to.
  const firstEver = (seg.versions?.length ?? 0) === 0;
  let original: { mediaKey: string; takeIndex: number } | null = null;
  if (firstEver) {
    const read = getClipKeyReader()?.(seg.clipId) ?? null;
    if (!read?.mediaKey) return { ok: false, error: "This clip isn't saved yet — save the project, then try again." };
    original = { mediaKey: read.mediaKey, takeIndex: -1 };
  }
  const res = await applier(seg.clipId, opts.mediaKey, madeOf(opts), opts.settings, opts.alpha || opts.keepShown ? { ...(opts.alpha ? { alpha: true } : {}), ...(opts.keepShown ? { keepShown: true } : {}) } : undefined);
  if (!res.ok) return { ok: false, error: res.error };
  const { segment, version } = addSegmentVersionEntry(seg, { mediaKey: opts.mediaKey, name: opts.name, madeBy: opts.madeBy, takeIndex: res.takeIndex, ...(opts.keepShown ? { keepShown: true } : {}) }, original);
  st.update(segmentId, segment);
  // rehearsal 5 G7: a version sent onto a switched-OFF clip plays nothing — said plainly, with its one action (every door:
  // card buttons, Bin "Send to shot…", the AD — which also says it in its reply). Never a silent send.
  const clip = getTimelineEditDoor()?.read().clips.find((c) => c.id === seg.clipId);
  if (clip && !clip.on) {
    const words = `${shotName(segmentId, useSegments.getState().segments)}'s clip is turned off — turn it on to see it?`;
    void import('sonner').then(({ toast }) => toast.warning(words, { duration: 15000, action: { label: 'Turn it on', onClick: () => getTimelineEditDoor()?.setClipsEnabled([clip.id], true) } }));
  }
  return { ok: true, version };
}

export type SetSegmentVersionResult = { ok: true; version: SegmentVersion } | { ok: false; error: string };
/** THE door to switch which version a segment's clip shows — the badge menu's click. Loud error
 *  (never a silent black clip) when the version or its media can no longer be found. */
export function setSegmentVersion(segmentId: string, versionId: string): SetSegmentVersionResult {
  const st = useSegments.getState();
  const seg = st.segments.find((s) => s.id === segmentId);
  if (!seg) return { ok: false, error: `There is no shot "${segmentId}".` };
  const version = (seg.versions ?? []).find((v) => v.id === versionId);
  if (!version) return { ok: false, error: 'That version is no longer there.' };
  if (!seg.clipId) return { ok: false, error: 'This shot has no clip on the timeline.' };
  const switcher = getSegmentVersionSwitcher();
  if (!switcher) return { ok: false, error: 'Muybridge is not open — open it to switch versions.' };
  const r = switcher(seg.clipId, version.mediaKey);
  if (!r.ok) return { ok: false, error: `Could not find that version's media — ${r.error}` };
  const next = setCurrentSegmentVersion(seg, versionId);
  if (!next) return { ok: false, error: 'That version is no longer there.' };
  st.update(segmentId, next);
  return { ok: true, version };
}

export type PutVersionAboveResult = { ok: true; trackId: string; clipId?: string; trackName?: string } | { ok: false; error: string };
/** "Put this version on a track above" (menu, plan phase A item 2) — copies the version, the
 *  segment's own clip/current version is unchanged. */
export async function putSegmentVersionOnTrackAbove(segmentId: string, versionId: string): Promise<PutVersionAboveResult> {
  const st = useSegments.getState();
  const seg = st.segments.find((s) => s.id === segmentId);
  if (!seg) return { ok: false, error: `There is no shot "${segmentId}".` };
  const version = (seg.versions ?? []).find((v) => v.id === versionId);
  if (!version) return { ok: false, error: 'That version is no longer there.' };
  if (!seg.clipId) return { ok: false, error: 'This shot has no clip on the timeline.' };
  const copier = getVersionTrackAboveCopier();
  if (!copier) return { ok: false, error: 'Muybridge is not open — open it to put a version on a track.' };
  return copier({ clipId: seg.clipId, mediaKey: version.mediaKey, name: version.name });
}

/* ─── A shot's FIRST take off / back on the timeline (owner 2026-11-13: "remove means remove — you leave the
   take on the bin, but you remove it from the timeline") ───────────────────────────────────────────────
   Lift = the editor's own deleteClips on the shot's clip + its linked sound (ONE undo step). deleteClips drops
   CLIPS only: the asset (the Bin item, its takes, its vault key) is untouched. The shot stays, as the placeholder
   the reconciler already knows (clipId cleared, lostClipId + takeAssetId remembered) — its box shows again.
   Place = the runner's own insertGeneratedGapAsset with the SAME asset (by id; never a copy) at the shot's range.
   Registered by MuybridgeCanvasBridge; null = Muybridge isn't open. Identity by id only. */
export interface ShotTakeEditor {
  getState: () => import('@ltx-editor/views/editor/editor-state').EditorState;
  deleteClips: (ids: string[]) => void;
  insertGeneratedGapAsset: (p: import('@ltx-editor/views/editor/editor-actions').InsertGeneratedGapAssetParams) => void;
}
export type ShotTakeMove = { ok: true; clipId: string } | { ok: false; error: string };
const activeTl = (ed: ShotTakeEditor) => { const m = ed.getState().editorModel; return m.timelines.find(t => t.id === m.activeTimelineId) ?? null; };

export function liftShotClip(shotId: string, ed: ShotTakeEditor): ShotTakeMove {
  const store = useSegments.getState();
  const seg = store.segments.find(s => s.id === shotId);
  if (!seg) return { ok: false, error: 'That shot is no longer in the film.' };
  const tl = activeTl(ed);
  const clip = seg.clipId ? tl?.clips.find(c => c.id === seg.clipId) : undefined;
  if (!tl || !clip) return { ok: false, error: 'This shot has no clip on the open timeline.' };
  if (tl.tracks[clip.trackIndex]?.locked) return { ok: false, error: 'The shot\'s track is locked — unlock it, then try again.' };
  ed.deleteClips([clip.id, ...(clip.linkedClipIds ?? [])]);
  store.update(shotId, { clipId: undefined, lostClipId: clip.id, takeAssetId: clip.assetId ?? undefined, status: 'empty' });
  return { ok: true, clipId: clip.id };
}

export function placeShotTake(shotId: string, withSound: boolean, ed: ShotTakeEditor): ShotTakeMove {
  const store = useSegments.getState();
  const seg = store.segments.find(s => s.id === shotId);
  if (!seg) return { ok: false, error: 'That shot is no longer in the film.' };
  const tl = activeTl(ed);
  if (!tl) return { ok: false, error: 'No timeline is open.' };
  if (seg.clipId && tl.clips.some(c => c.id === seg.clipId)) return { ok: false, error: 'This shot already has a clip on the timeline.' };
  const asset = seg.takeAssetId ? ed.getState().editorModel.assets.find(a => a.id === seg.takeAssetId) : undefined;
  if (!asset) return { ok: false, error: 'This shot\'s take is no longer in the Bin — there is nothing to put back.' };
  const trackIndex = tl.tracks.findIndex(t => t.id === seg.trackId);
  if (trackIndex < 0) return { ok: false, error: 'The track this shot was on is gone.' };
  const end = seg.start + seg.duration;
  if (tl.clips.some(c => c.trackIndex === trackIndex && c.startTime < end - 1e-3 && c.startTime + c.duration > seg.start + 1e-3)) {
    return { ok: false, error: 'Something else is on the timeline at this shot\'s spot now — move it first.' };
  }
  const before = new Set(tl.clips.map(c => c.id));
  ed.insertGeneratedGapAsset({ gap: { trackIndex, startTime: seg.start, endTime: end }, asset, createAudio: withSound });
  const clip = activeTl(ed)?.clips.find(c => !before.has(c.id) && c.assetId === asset.id && c.type !== 'audio');
  if (!clip) return { ok: false, error: 'The take could not be placed on the timeline.' };
  store.update(shotId, { clipId: clip.id, lostClipId: undefined, status: 'done' });
  return { ok: true, clipId: clip.id };
}

export interface ShotTakeDoors { lift: (shotId: string) => ShotTakeMove; place: (shotId: string, withSound: boolean) => ShotTakeMove }
export function registerShotTakeDoors(d: ShotTakeDoors | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).shotTakeDoors = d; }
export function getShotTakeDoors(): ShotTakeDoors | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).shotTakeDoors as ShotTakeDoors) ?? null; }

export function registerSegmentMaker(fn: Maker | null): void { g.__stMuybridgeHandle!.makeSegment = fn; }
export function getSegmentMaker(): Maker | null { return g.__stMuybridgeHandle!.makeSegment ?? null; }

/* ─── "Create shots" — ONE function, two doors (right-click menu + the AD) ───
   Cutting a sound clip into pieces (lock the source track, insert a NEW muted audio track under
   it, place the piece clips, and make one audio-to-video shot per piece) is ONE editor action.
   The right-click menu calls it via EditorMenusContext; the AD calls the SAME function through
   this handle (registered by VideoEditor while Muybridge is mounted). The planner
   (planSoundPieces) and the shots (segmentFromSound) are shared — never a copy. */
export type CreateShotsMode = 'every' | 'even' | 'markers';
export type CreateShotsResult = { ok: true; createdSegmentIds: string[] } | { ok: false; error: string };
type ShotsMaker = (clipId: string, mode: CreateShotsMode, opts?: { seconds?: number; count?: number }) => CreateShotsResult;
export function registerCreateShots(fn: ShotsMaker | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).createShots = fn; }
/** null = Muybridge isn't open (the AD tool must say so loudly). */
export function getCreateShots(): ShotsMaker | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).createShots as ShotsMaker) ?? null; }

/** "Make it 4K" (the owner, 2026-10-18): a finished LTX take re-rendered through the box's own
 *  Upscale 2x (LTX) workflow (advanced.upscaleFrom), as a NEW take on the same shot. ONE function,
 *  registered here while Muybridge is mounted (use-segment-runner), called from the take's
 *  Properties button, its right-click menu, AND the AD's tool — one action, two (three) doors.
 *  Hidden entirely on non-LTX takes; NOT the generic image/video Upscale tool (stays separate). */
/** UPRES LADDER (2026-12-08): this IS the ONE "Finish" (maker draft finish → LTX re-render → Upscale card), `target` = the
 *  picked real size (use-segment-runner FinishTarget). */
type Upscaler = (segmentId: string, target?: import('./use-segment-runner').FinishTarget) => Promise<import('./use-segment-runner').SegmentRunResult>;
export function registerUpscaleMaker(fn: Upscaler | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).upscaleSegment = fn; }
export function getUpscaleMaker(): Upscaler | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).upscaleSegment as Upscaler) ?? null; }

/* ─── "New shot here" — ONE function for the bottom bar, the timeline and the AD (handoff step 3) ─── */
import { segmentFromRange, soundClipFor, resolveShotDeletion, unlinkPictureFromSegment, inheritedModelPick, DERIVED_VIDEO_JOBS, shownVersionNumber, type Segment as Seg } from '@/lib/segments';

export interface NewSegmentArgs {
  timelineId: string;
  tracks: ReadonlyArray<{ id: string; kind?: string; type?: string; name?: string }>;
  clips: Parameters<typeof segmentFromRange>[0]['clips'];
  start: number; duration?: number; trackIndex?: number; job?: Job; prompt?: string;
  /** The sound clip an audio-to-video segment is made from (by id). Absent = auto-detect by largest overlap. */
  soundClipId?: string;
  /** The shot's PICTURE as a durable MediaKey, wired on the segment BEFORE it is ever made (seg.firstKey —
   *  the runner reads it as the job's look reference / first frame). Absent = unchanged, audio-only is valid. */
  firstKey?: string;
  /** The shot's model (`manifestId|modelId`). Explicit wins. Absent = the pick of the most recently added
   *  shot of the SAME job on this timeline when it is still usable (allows the job, wired, proven, its key /
   *  GPU address set — `inheritablePick`), else the ranked default. Owner hole #51. */
  modelPick?: string;
}
/** May a new shot inherit this pick? It must name a menu row (exact id / alias) that is wired, not unproven,
 *  and reachable on the user's keys — the GPU counts as reachable when its address is set (a live ping is
 *  async; the run itself still stops loudly if the box is off). */
export function inheritablePick(pick: string, keys: ReadonlySet<string> = userKeySet()): boolean {
  const m = findMenuModel(pick);
  // GRID-HONEST: usable = cellTruth's answer (key in this browser, GPU answering, wired, not closed) — the menus'
  // own rule; an unproven row is still never inherited (a new shot never silently lands on an untested engine).
  return !!m && m.proven !== false && menuRowTruth(m, truthContextOf(keys as KeySet)).usable;
}
/** SHIP R-4/R-5: the sound an a2v shot at [start, start+duration) would be made from, read off the OPEN timeline
 *  (the reader's snapshot + the shot store) through the SAME `soundClipFor` segmentFromRange uses. null = Muybridge
 *  isn't open (the tool says so). Used by the AD's precheck (before any pay card) and the card's length. */
export function soundClipOnOpenTimeline(start: number, duration: number, soundClipId?: string): ReturnType<typeof soundClipFor> | null {
  const snap = getMuybridgeReader()?.();
  if (!snap?.timeline) return null;
  const clips = snap.clips.map((c) => ({ id: c.id, trackIndex: snap.tracks.findIndex((t) => t.id === c.trackId), startTime: c.start,
    duration: c.duration, type: c.kind, kind: c.kind, assetId: c.assetId, trimStart: c.sourceIn, speed: c.speed }));
  return soundClipFor({ clips, segments: useSegments.getState().segments, timelineId: snap.timeline.id, start, duration, soundClipId });
}
/** Adds the segment to the store (same as the bar's drop / "New shot here"). Returns it or the real reason. */
export function addSegmentAt(a: NewSegmentArgs): { ok: true; segment: Seg } | { ok: false; error: string } {
  const st = useSegments.getState();
  const r = segmentFromRange({ timelineId: a.timelineId, tracks: a.tracks as Parameters<typeof segmentFromRange>[0]['tracks'],
    clips: a.clips, segments: st.segments, start: Math.max(0, a.start), duration: a.duration, trackIndex: a.trackIndex, job: a.job, soundClipId: a.soundClipId });
  if (!r.ok) return r;
  // The model: explicit wins; else the last same-job shot's pick (if still usable); else none = the ranked default.
  // Read BEFORE the add, so the new shot never inherits from itself.
  const modelPick = a.modelPick || inheritedModelPick(st.segments, a.timelineId, r.segment.job, (p) => inheritablePick(p));
  // firstKey rides along at creation exactly like prompt (t_1e667329): the picture is on the segment
  // before the first make ever fires, so an audio-to-video shot is never made picture-less.
  const seg = { ...r.segment, ...(a.prompt ? { prompt: a.prompt } : {}), ...(a.firstKey ? { firstKey: a.firstKey } : {}),
    ...(modelPick ? { modelPick } : {}) };
  st.add(seg);
  return { ok: true, segment: seg };
}

/** Muybridge's "new shot here" bound to the OPEN timeline (registered by MuybridgeCanvasBridge). */
export type SegmentAdder = (a: { start: number; duration?: number; trackId?: string; job?: Job; prompt?: string; modelPick?: string; soundClipId?: string; firstKey?: string })
  => { ok: true; segment: Seg } | { ok: false; error: string };
export function registerSegmentAdder(fn: SegmentAdder | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).addSegment = fn; }
export function getSegmentAdder(): SegmentAdder | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).addSegment as SegmentAdder) ?? null; }

/* ─── GOLD = the timeline (t_40cabfd0) — the AD's TIMELINE-ORDER door. ───
   The gold cables drawn on the canvas ARE the timeline's order (same data, both
   doors). Drawing one on the canvas calls `onSequenceChange`; asking the AD in
   chat must run the SAME function, or the AD and the canvas could disagree about
   what the cut is. So the canvas registers ONE setter here while Muybridge is
   mounted (it owns `orderedShots`, the single source of truth) and the AD calls
   `setTimelineOrder(request)`. The request vocabulary and the actual move live in
   `muybridge-wiring.ts` (`applyTimelineRequest` + the pure helpers) — this module
   never re-implements the reorder. Returns the app's own words so the AD's reply
   is never a guess. null = Muybridge isn't open (callers must say so LOUDLY). */
import type { TimelineOrderRequest, TimelineOrderResult } from '@/components/vpb/muybridge-wiring';
export interface ShotRefLike { shotIndex: number }
type TimelineOrderSetter = (req: TimelineOrderRequest) => TimelineOrderResult<ShotRefLike>;
export function registerTimelineOrderSetter(fn: TimelineOrderSetter | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).setTimelineOrder = fn;
}
/** The play order the gold cables draw = the STORYBOARD shots in play order (never the time-placed
 *  shots readTimeline lists — live mix-up 2026-10-25). Identity: shotRowId, else the card id `shot-<n>`. */
export interface PlayOrderShot { shotIndex: number; shotRowId?: string; shotLabel: string }
export type PlayOrderReader = () => PlayOrderShot[];
export function registerPlayOrderReader(fn: PlayOrderReader | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).readPlayOrder = fn;
}
export function getPlayOrderReader(): PlayOrderReader | null {
    return ((g.__stMuybridgeHandle as Record<string, unknown>).readPlayOrder as PlayOrderReader) ?? null;
}
/** The ONE timeline-order door; null = Muybridge isn't open. */
export function getTimelineOrderSetter(): TimelineOrderSetter | null {
    return ((g.__stMuybridgeHandle as Record<string, unknown>).setTimelineOrder as TimelineOrderSetter) ?? null;
}

/* ─── ADD, NEVER OVERRIDE (owner directive, 2026-10-23) — the AD's NEW-TRACK door ───
   THE RULE: anything the AD MAKES on its own (music, voice, SFX, a picture, a video) lands on a
   NEW track of the right kind — never on a track that holds the director's own clips. The AD
   going the extra mile is GOOD; overwriting what the director already cut is not.
   ONE ACTION, TWO DOORS: the editor's OWN add-track action is `actions.addTrack(kind)` (the SAME
   reducer the timeline's "+ V / + A" buttons call). The bridge registers a wrapper here while
   Muybridge is mounted; the AD tools call `getTrackAdder()`. Never an AD-only copy of the editor's
   track model, and never a hand-rolled track object.
   Track ids ARE the editor's own (`makeId('track')`), read back after the add — the new track is
   found by diffing the timeline's tracks before/after, so it is right even if the editor appends
   tracks in a different order later. */
export interface NewTrack { trackId: string; trackName: string; kind: 'video' | 'audio' }
export type TrackAdder = (kind: 'video' | 'audio') => { ok: true } & NewTrack | { ok: false; error: string };
export function registerTrackAdder(fn: TrackAdder | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).addTrack = fn; }
/** The editor's own add-track door; null = Muybridge isn't open (callers must say so LOUDLY). */
export function getTrackAdder(): TrackAdder | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).addTrack as TrackAdder) ?? null; }

/** Pure (tested): the ids of tracks that hold the DIRECTOR's clips — any clip at all, on that track.
 *  "Anything the AD makes lands on a NEW track" (never on a track in this set). Identity by track id,
 *  resolved from the clip's own `trackIndex` against the same track array — never by array position. */
export function tracksHoldingClips(
    tracks: ReadonlyArray<{ id: string }>,
    clips: ReadonlyArray<{ trackIndex: number }>,
): Set<string> {
    const held = new Set<string>();
    for (const c of clips) {
        const t = tracks[c.trackIndex];
        if (t) held.add(t.id);
    }
    return held;
}

/* ─── One shot, two places (2026-10-18, the owner: "if I delete it, it needs to delete both") ───
   A shot = its card on the canvas + its box/clip on the timeline. Deleting it from ANY door
   (card, timeline box menu, Properties) removes the card, the box AND the clip it made. */
type ClipDeleter = (clipIds: string[]) => void;
export function registerClipDeleter(fn: ClipDeleter | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).deleteClips = fn; }
/* ─── Timeline delete door for the AD (2026-10-25) — the SAME function the Delete key calls
   (`deleteTimelineItems`, views/editor/timeline-delete.ts), registered by MuybridgeCanvasBridge.
   Null = Muybridge isn't open → the AD must say so, never pretend. Deleting leaves the gap. */
export interface TimelineDeleteAsk { clipIds: string[]; shotIds: string[]; keepLinks?: boolean }
export interface TimelineDeleteResult { removedShotIds: string[]; deletedClipIds: string[]; lockedClipIds: string[] }
type TimelineDeleter = (ask: TimelineDeleteAsk) => TimelineDeleteResult;
export function registerTimelineDeleter(fn: TimelineDeleter | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).deleteTimeline = fn; }
export function getTimelineDeleter(): TimelineDeleter | null {
  return ((g.__stMuybridgeHandle as Record<string, unknown>).deleteTimeline as TimelineDeleter | undefined) ?? null;
}
/* ─── Gap close door for the AD (2026-10-25) — the SAME closeGap the timeline's own gap Delete runs
   (VideoEditorTimelineEditingPanel), registered by that panel. Gaps have no id: named by track + times. */
export interface GapAsk { trackId: string; start: number; end: number }
type GapCloser = (gap: GapAsk) => { ok: true } | { ok: false; reason: string };
export function registerGapCloser(fn: GapCloser | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).closeGap = fn; }
export function getGapCloser(): GapCloser | null {
  return ((g.__stMuybridgeHandle as Record<string, unknown>).closeGap as GapCloser | undefined) ?? null;
}
/* ─── Timeline edit door for the AD (AD-DOOR-2, 2026-11-08) — split / trim / ripple / speed / undo /
   tracks / In-Out / clipboard, each the SAME editor function the key or menu calls (timeline-edit-door.ts).
   Registered by MuybridgeCanvasBridge; null = Muybridge isn't open → the AD must say so, never pretend. */
export function registerTimelineEditDoor(door: TimelineEditDoor | null): void {
  (g.__stMuybridgeHandle as Record<string, unknown>).editTimeline = door;
  // One AD request = one undo: the timeline's own Ctrl+Z (undoTimelineEdit, gesture closed first) is its undo door.
  registerUndoDoor('timeline', door ? () => { door.undo(); } : null);
}
export function getTimelineEditDoor(): TimelineEditDoor | null {
  return ((g.__stMuybridgeHandle as Record<string, unknown>).editTimeline as TimelineEditDoor | undefined) ?? null;
}
/* ─── Media + export doors for the AD (AD-DOOR-3, 2026-11-08) — media-export-door.ts.
   registerMediaExportDoor: VideoEditor (File → Export / FCP7 XML / Import Media, clip Replace…, Edit → Insert/Overwrite).
   registerExportRunner: the Export window while it is OPEN (its own pickers + Export buttons); null when closed.
   setExportStatus: the Export window posts every status change here, so the AD reads progress / the saved file
   even after the window closes. Null door = not open → the AD says so, never pretends. */
export function registerMediaExportDoor(door: import('./media-export-door').MediaExportDoor | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).mediaExport = door; }
export function getMediaExportDoor(): import('./media-export-door').MediaExportDoor | null {
  return ((g.__stMuybridgeHandle as Record<string, unknown>).mediaExport as import('./media-export-door').MediaExportDoor | undefined) ?? null;
}
export function registerExportRunner(r: import('./media-export-door').ExportRunner | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).exportRunner = r; }
export function getExportRunner(): import('./media-export-door').ExportRunner | null {
  return ((g.__stMuybridgeHandle as Record<string, unknown>).exportRunner as import('./media-export-door').ExportRunner | undefined) ?? null;
}
export function setExportStatus(s: import('./media-export-door').ExportStatusView | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).exportStatus = s; }
export function getExportStatus(): import('./media-export-door').ExportStatusView | null {
  return ((g.__stMuybridgeHandle as Record<string, unknown>).exportStatus as import('./media-export-door').ExportStatusView | undefined) ?? null;
}
/** AD-DOOR-3: the canvas's picture/clip tool cards — `addToolCard` = the card's + menu pick (handleAddModifierFromCard,
 *  same key gate as the menu), `run` = the tool card's own Run (buildOnModifierRun) with the values given.
 *  Registered by MuybridgeNodeGraph; null = canvas closed. */
export interface PictureToolDoor {
  addToolCard(cardId: string, toolKey: string): { ok: true; cardId: string; reused: boolean } | { ok: false; error: string };
  run(cardId: string, params: Record<string, unknown>): Promise<{ ok: boolean; error?: string; needsKey?: { provider: string; url: string }; /** TAKE SHAPE FIT: the fit line (fitted / couldn't fit) */ note?: string }>;
  /** Write the card's settings (the card body's own onToolParamsChange). */
  setParams(cardId: string, params: Record<string, unknown>): void;
  read(cardId: string): { id: string; type?: string; data: Record<string, unknown> } | null;
}
export function registerPictureToolDoor(d: PictureToolDoor | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).pictureToolDoor = d; }
export function getPictureToolDoor(): PictureToolDoor | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).pictureToolDoor as PictureToolDoor) ?? null; }
export function removeShot(segmentId: string): void {
  const st = useSegments.getState();
  const seg = st.segments.find((s) => s.id === segmentId);
  if (!seg) return;
  const del = (g.__stMuybridgeHandle as Record<string, unknown>).deleteClips as ClipDeleter | undefined;
  if (seg.clipId && del) del([seg.clipId]);
  if (st.openId === segmentId) st.open(null);
  st.remove(segmentId);
}
/* ─── Delete a GROUP of shot boxes (t_134bc6b6, 2026-10-21) ───
   The owner: "I deleted the audio, but the video overlay is still there. I cannot select
   them all and delete." The dashed boxes are segments, not clips, so clip Delete never
   saw them. This is the same ONE door as removeShot(), for a whole selection at once:
   canvas card + box + the clip it made, per id. A box on a LOCKED track is skipped, and so
   is a box that is still MAKING (deleting a shot mid-render would lose the take) — the
   caller gets the reasons back and toasts them LOUDLY, never a silent skip. */
export interface ShotDeleteResult { deleted: number; locked: number; generating: number; }

export function deleteShots(
    ids: readonly string[],
    opts: { isTrackLocked?: (trackId: string) => boolean } = {},
): ShotDeleteResult {
    const { toDelete, locked, generating } = resolveShotDeletion(useSegments.getState().segments, ids, opts);
    for (const id of toDelete) removeShot(id);
    // The selection must not keep ids that no longer exist (identity by id, always).
    if (toDelete.length) {
        const st = useSegments.getState();
        st.select(st.selectedIds.filter((id) => !toDelete.includes(id)), 'replace');
    }
    return { deleted: toDelete.length, locked: locked.length, generating: generating.length };
}

/* ─── Storyboard pictures, in STORY order (t_cfaee312, 2026-10-21 — Picture link part A) ───
   \"Create shots\" gives piece 1 storyboard picture 1, piece 2 picture 2… in story order (owner
   rule). The canvas builds its cards from `orderedShots`; it registers that SAME list here as
   [{id:'shot-N', key}] while Muybridge is mounted, so the pairing NEVER reads a second copy of
   the order. A shot with no saved picture key (media.imageRef) is SKIPPED and counted — the
   caller pairs pieces against this list, by id only. null = Muybridge isn't open (say so loudly). */
/** `rowId` = the storyboard shot row id (H-RT-9: the send door finds a storyboard card by either id). */
export interface StoryboardPicture { id: string; key: string; rowId?: string }
export interface StoryboardPictures { pictures: StoryboardPicture[]; skipped: number }
type PictureReader = () => StoryboardPictures;
export function registerStoryboardPictures(fn: PictureReader | null): void {
  (g.__stMuybridgeHandle as Record<string, unknown>).storyboardPictures = fn;
}
/** The storyboard pictures in story order (leftovers included); `skipped` = shots with no key.
 *  null = Muybridge isn't open. */
export function getStoryboardPictures(): StoryboardPictures | null {
  const fn = (g.__stMuybridgeHandle as Record<string, unknown>).storyboardPictures as PictureReader | undefined;
  return fn ? fn() : null;
}

/* ─── Wire a picture onto a shot (AD-4 / Hole 2, 2026-10-23) ───
   ONE action, TWO doors: the shot's Properties "First picture"/"Last picture" slots and the AD
   tool both end up HERE — the AD never builds its own copy of the wiring rules. The picture
   goes on through the store and the shot's JOB re-derives from what is plugged in, through the
   SAME pure `jobFromInputs` the canvas wiring pass and the unlink door use: 1 picture →
   image-to-video, first+last → first-last-frame, 3+ → keyframes (Card KF-3). A shot still
   linked to its music keeps audio-to-video — the sound wins, exactly as on the canvas.
   Returns null when the shot is gone or the run is FULL (so the caller refuses loudly); the
   written job otherwise, `job: undefined` when the shot's job isn't one of the five DERIVED
   video jobs (left alone), or `{ refused }` when the picture was already on the shot (no write). */
export type SetShotPictureResult = {
    segmentId: string;
    job?: Job;
    slot?: 'first' | 'last' | 'keyframe';
    /** 'dup' = it already holds that picture; 'full' = 10 pictures is the most; 'no-port' = the
     *  card has no such port (AD-9: an Audio-to-Video card renders no 'last'/'more' while linked
     *  to music); 'dropped' = the wire did not survive the canvas VERIFY (BUG B, never silent). */
    refused?: 'dup' | 'full' | 'no-port' | 'dropped';
};

/* ─── The canvas's OWN wire door (AD-5, 2026-10-23) ───
   The canvas is the ONE truth about what is plugged into a shot: `MuybridgeNodeGraph`'s wiring
   pass rebuilds `seg.keyframes` from the WIRED pictures. A picture written straight onto the
   segment with no picture node and no edge behind it is wiped on the next pass — the AD said
   "Keyframes" and the card went back to "First & Last Frame" (live bug, Axon test).
   So wiring must happen the way a USER does it: a picture node + an edge into the shot card.
   `MuybridgeNodeGraph` registers that here while mounted; `setShotPicture` calls it and the
   pass derives the keyframes list and the job itself. Null = the canvas isn't mounted. */
export interface CanvasPictureWire { nodeId: string; edgeId: string }
/** AD-9 BUG B: `null` = the wire did NOT stick (no card for that shot, or the canvas VERIFIED and
 *  rolled the wire back). The door turns that into a loud refusal — never a silent success. */
export type CanvasPictureWirer = (segmentId: string, key: string, slot: 'first' | 'last' | 'keyframe') => CanvasPictureWire | null;
export function registerCanvasPictureWirer(fn: CanvasPictureWirer | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).wirePictureOnCanvas = fn;
}
/** The canvas's wire door; null when Muybridge isn't mounted (callers must say so LOUDLY). */
export function getCanvasPictureWirer(): CanvasPictureWirer | null {
    return ((g.__stMuybridgeHandle as Record<string, unknown>).wirePictureOnCanvas as CanvasPictureWirer) ?? null;
}

/* ─── The canvas's OWN picture READER (AD-8, 2026-10-23) ───
   THE CANVAS IS THE ONE TRUTH about what is plugged into a shot — so the wires, not the shot's
   panel slots, say which frame slots are TAKEN. `seg.firstKey`/`seg.lastKey` are only the
   panel's own slots; on a shot whose pictures came off the canvas (a picture node + an edge)
   they stay EMPTY forever — nothing copies a wire back into them. Reading them made 'add a
   picture' (slot:'keyframe') fall into 'last' on a music-linked shot and REPLACE the picture
   already wired there (live bug, Axon test on main d1bb69a).
   `MuybridgeNodeGraph` reads the SAME wires for the wiring pass (edges into the shot card's
   'first' / 'last' / 'more' ports, resolved to MediaKeys). Null = Muybridge isn't mounted. */
export interface CanvasShotPictures {
    /** the key wired into the 'first' port, if any (the panel slot when it came from the panel) */
    first?: string;
    /** the key wired into the 'last' port — INCLUDING on a music-linked shot, where the panel slot is empty */
    last?: string;
    /** the keys wired into the 'more' port, in wire order (the extra pictures of a run) */
    more: string[];
    /** every picture wired into the shot (first + last + more), in wire order */
    keys: string[];
    /** how many pictures are wired in (≤ MAX_KEYFRAMES in practice; never a duplicate key) */
    count: number;
    /** wires that resolve to the SAME picture already counted (the canvas would wire a duplicate) */
    dups: number;
    /** H-RUN-39: the canvas card the FIRST picture's cable comes from (Unlink picture cuts that cable). */
    firstNodeId?: string;
}
export type CanvasPictureReader = (segmentId: string) => CanvasShotPictures | null;
export function registerCanvasPictureReader(fn: CanvasPictureReader | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).readShotPictures = fn;
}
/** What is wired into a shot, from the canvas. null = Muybridge isn't mounted, or no such card. */
export function readCanvasShotPictures(segmentId: string): CanvasShotPictures | null {
    const fn = (g.__stMuybridgeHandle as Record<string, unknown>).readShotPictures as CanvasPictureReader | undefined;
    if (!fn) return null;
    try { return fn(segmentId); } catch { return null; }   // never let a reader failure look like "nothing wired"
}
/** Clear the canvas door pair (the tests' reset — one place, so no test can half-reset the handle). */
export function resetCanvasPictureDoor(): void {
    const h = g.__stMuybridgeHandle as Record<string, unknown>;
    h.wirePictureOnCanvas = null;
    h.readShotPictures = null;
}

/* ─── Connect two cards by ID (t_f326192d, 2026-10-25) ───
   ONE action, TWO DOORS: the AD's `connectNodes` tool and the canvas's own onConnect land on
   the SAME rule — `resolveConnectionMeaning` in `components/vpb/muybridge-connect.ts`. The
   meaning of a cable is read from WHAT is connected (a picture card, a shot, a sound clip, a
   prompt card), never from which dot was hit. This door takes the two NODE ids (the canvas's
   own ids, e.g. `segment-<segmentId>` or a picture node id) and asks the CANVAS to make the
   same edge a user's hand would make. Null = Muybridge isn't mounted (callers say so LOUDLY). */
export interface CanvasConnectResult {
    ok: boolean;
    /** the plain sentence for a refusal (or a short note when it landed) */
    message: string;
    /** the meaning the rule read: 'picture' | 'sound' | 'timeline' | 'prompt' | 'reference' (Story Bible / camera) */
    meaning?: string;
    /** LTX-14: the drawn cable's id (or the one already there) — the change check reads THAT cable back. */
    edgeId?: string;
}
/** `camera`: a Coverage & Blocking source's camera (shot id, name or number) — needed only when the card has several. */
export type CanvasConnector = (sourceNodeId: string, targetNodeId: string, opts?: { camera?: string }) => CanvasConnectResult;
export function registerCanvasConnector(fn: CanvasConnector | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).connectNodesOnCanvas = fn;
}
/** The canvas's connect door; null when Muybridge isn't mounted. */
/** Read-only: is there a cable from card A into card B on the canvas right now? (the change check reads
 *  connectNodes back through this). null = Muybridge isn't mounted. */
/** LTX-14: given `edgeId`, THAT cable (by id) must run source → target. Reads the canvas's live edges (React Flow's
 *  own list), never a copy that only catches up on the next render. */
export type CanvasEdgeReader = (sourceNodeId: string, targetNodeId: string, edgeId?: string) => boolean;
export function registerCanvasEdgeReader(fn: CanvasEdgeReader | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).hasEdge = fn;
}
export function getCanvasEdgeReader(): CanvasEdgeReader | null {
    return ((g.__stMuybridgeHandle as Record<string, unknown>).hasEdge as CanvasEdgeReader) ?? null;
}

/** Read-only: where every card sits on the canvas right now (the change check reads `arrangeCanvas`
 *  back through this). One entry per node, by NODE id — never an array position. */
export type CanvasPositions = { id: string; x: number; y: number }[];
export type CanvasPositionsReader = () => CanvasPositions;
export function registerCanvasPositionsReader(fn: CanvasPositionsReader | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).readPositions = fn;
}
/** null = Muybridge isn't mounted (the caller says so, never a guessed position). */
export function readCanvasPositions(): CanvasPositions | null {
    const fn = (g.__stMuybridgeHandle as Record<string, unknown>).readPositions as CanvasPositionsReader | undefined;
    return fn ? fn() : null;
}
export function getCanvasConnector(): CanvasConnector | null {
    return ((g.__stMuybridgeHandle as Record<string, unknown>).connectNodesOnCanvas as CanvasConnector) ?? null;
}

/* ─── CUT a cable between two cards (t_3cfafcfc, 2026-10-26) ─────────────────────────────────
   ONE action, TWO DOORS: the user's Shift/Alt-click on a cable and the AD's `disconnectNodes`
   tool must run the SAME removal path. Before this door only the user's hand could cut a cable
   (`handleEdgesChange([{type:'remove', id}])` in MuybridgeNodeGraph) — the AD had `connectNodes`
   and no way to un-cable.

   THIS DOOR IS THE SAME CODE, NOT A COPY: the canvas registers a function that finds the edge(s)
   between the two node ids and hands them to the VERY SAME `handleEdgesChange` the Shift-click
   uses. So a gold cut still ASKS first ("Take shot B off the timeline?" — Cancel = nothing cut),
   a green sound cut still un-links the shot (`unlinkShots` + `keepModelPick`), and every cut is
   ONE Ctrl+Z (the shared path takes the snapshot).

   It RESOLVES ONLY AFTER THE CUT APPLIED: the body re-reads the edge list and answers `ok:true`
   only when no cable remains between the two cards — a removal that didn't stick is `ok:false`,
   never a green lie. Null = Muybridge isn't mounted (callers say so LOUDLY). */
export interface CanvasDisconnectResult {
    ok: boolean;
    /** the plain sentence for the caller/AD (what was cut, or why nothing was) */
    message: string;
    /** the meaning of the cable that was cut: 'picture' | 'sound' | 'timeline' | 'prompt' | the handle pair */
    meaning?: string;
    /** H-RT-20: the cut cable id(s) — read back by id from the canvas's live edges (`getCanvasEdgeReader`). */
    edgeIds?: string[];
}
export type CanvasDisconnector = (sourceNodeId: string, targetNodeId: string) => Promise<CanvasDisconnectResult>;
export function registerCanvasDisconnector(fn: CanvasDisconnector | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).disconnectNodesOnCanvas = fn;
}
/** The canvas's cut door; null when Muybridge isn't mounted (the AD tool says so LOUDLY). */
export function getCanvasDisconnector(): CanvasDisconnector | null {
    return ((g.__stMuybridgeHandle as Record<string, unknown>).disconnectNodesOnCanvas as CanvasDisconnector) ?? null;
}

export function setShotPicture(
    segmentId: string,
    slot: 'first' | 'last' | 'keyframe',
    key: string,
    atSeconds?: number,
): SetShotPictureResult | null {
    const st = useSegments.getState();
    const seg = st.segments.find((s) => s.id === segmentId);
    if (!seg) return null;
    // AD-5: the canvas is the ONE truth. A picture written straight onto the segment is wiped by
    // the wiring pass (it rebuilds `keyframes` from the WIRED pictures), so wiring must go through
    // the canvas's OWN door — a picture node + an edge, exactly what a user's hand does. No canvas
    // mounted = no truth to write to: refuse LOUDLY rather than write a picture that won't survive.
    const wire = getCanvasPictureWirer();
    if (!wire) {
        throw new Error('Muybridge is not open, so a picture can\'t be wired onto the canvas. Open Muybridge first (openSection muybridge), then ask again.');
    }
    // AD-8: occupancy comes from the CANVAS WIRES, never from `seg.firstKey`/`seg.lastKey` alone.
    // A music-linked shot keeps audio-to-video, so its pictures only ever live on the wires —
    // the panel slots stay empty, and reading them made 'add a picture' land in 'last' and
    // REPLACE the picture already wired there (live bug). The canvas's own reader answers what is
    // really plugged in (edges into 'first' / 'last' / 'more'); the segment's own fields are the
    // fallback ONLY when no card/wire exists for this shot (a picture the panel wrote, or a shot
    // whose card isn't on the canvas yet) — and always excluding keys already wired.
    // AD-9 BUG B — the CARD'S OWN PORTS decide what can be wired, and a music-linked shot's card
    // renders only the 'first' picture port (SegmentCard: `{!sound && <>first/last/more…</>}`).
    // 'last' / 'keyframe' therefore have NOWHERE to land while the music is linked — refuse here,
    // in the door, so every caller (the AD tool, the Properties panel) gets the same plain answer
    // instead of a wire that gets dropped. Never invent a port on an Audio-to-Video card.
    if (isSoundLinked(seg) && slot !== 'first') {
        return { segmentId, refused: 'no-port', slot };
    }
    const wired = getCanvasPictureWirer() ? readCanvasShotPictures(segmentId) : null;
    const wiredKeys = wired?.keys ?? [];
    const wiredHeld = new Set(wiredKeys);
    const fallback = (seg.keyframes?.length
        ? seg.keyframes.map((k) => k.key)
        : [seg.firstKey, seg.lastKey]).filter((k): k is string => !!k);
    const base = [...new Set([...wiredKeys, ...fallback.filter((k) => !wiredHeld.has(k))])];
    const held = new Set(base);
    let landed: 'first' | 'last' | 'keyframe' = slot === 'keyframe' ? 'keyframe' : slot;
    if (slot === 'keyframe') {
        // ONE action, 'keyframe' = "add a picture" (exactly like wiring one more picture on the
        // canvas), so it ALWAYS does something: it fills the first EMPTY frame slot rather than
        // writing a one-picture keyframes list that the job gate then drops as a silent no-op.
        // AD-8: a frame slot is occupied when a PICTURE is wired into it — the wires, not the
        // panel slots. An occupied 'last' is NEVER replaced by 'add a picture'.
        const hasFirst = wired ? !!wired.first : !!seg.firstKey;
        const hasLast = wired ? !!wired.last : !!seg.lastKey;
        if (!hasFirst) landed = 'first';
        else if (!hasLast) landed = 'last';
    }
    if (held.has(key) && landed !== 'keyframe') {
        // Already on that slot — wiring a picture it already has changes nothing. Refuse loudly
        // instead of reporting a bogus "it's the first frame now".
        return { segmentId, refused: 'dup', slot: landed };
    }
    // A picture already on the run stays exactly where it is — no wire, and say so (never a
    // silent no-op), unless an explicit atSeconds asks to MOVE it.
    if (landed === 'keyframe' && held.has(key) && atSeconds == null) {
        return { segmentId, refused: 'dup', slot: 'keyframe' };
    }
    // The canvas keeps at most MAX_KEYFRAMES pictures on a shot; a full run refuses loudly rather
    // than quietly dropping the picture (which is what `keyframesFromWires`' slice does).
    // AD-8: the count is what is WIRED (deduped by key) — a shot with 10 wires is full even when
    // its panel slots are empty (a music-linked shot's case).
    if (landed === 'keyframe' && !held.has(key) && base.length >= MAX_KEYFRAMES) {
        return { segmentId, refused: 'full', slot: 'keyframe' };
    }
    // AD-5: the WRITE is the canvas's own wire, never a bare segment field. The pass that follows
    // rebuilds `keyframes` from exactly these wires and re-derives the job through the shared
    // `jobFromInputs` (Card KF-1/KF-3a) — so the shot's kind and its pictures are two consequences
    // of ONE graph, and the card can never disagree with what the AD just said.
    const placed = wire(segmentId, key, landed);
    if (!placed) return null;
    // AD-9 BUG B: VERIFY the wire landed — read it back through the SAME canvas reader. A wire the
    // canvas dropped (a port the card doesn't render, a prune) must be a refusal, never a silent
    // "it's the last frame now". The canvas's own wirer verifies too; this is the door's own
    // second pair of eyes, so a stale/throwing reader can't turn a dropped wire into a success.
    const back = readCanvasShotPictures(segmentId);
    if (back) {
        const stuck = landed === 'first' ? back.first === key
            : landed === 'last' ? back.last === key
            : back.more.includes(key);
        if (!stuck) return { segmentId, refused: 'dropped', slot: landed };
    }
    // KF-4: an optional moment for the picture just placed — the keyframes list is derived by the
    // canvas from the wires, so the moment is applied to the list it will hold (never invented here).
    if (landed === 'keyframe' && atSeconds != null) {
        const wireKeys = [...new Set([...base, key])];
        st.update(segmentId, { keyframes: setKeyframe(keyframesFromWires(wireKeys, undefined, seg.duration), key, atSeconds, seg.duration) });
    }
    const now = useSegments.getState().segments.find((s) => s.id === segmentId);
    return { segmentId, job: now?.job !== seg.job ? now?.job : undefined, slot: landed };
}

/* ─── Unlink a shot from its SOUND (AD-2 / Hole 1, 2026-10-23) ───
   ONE action, ONE door: the shot box's right-click "Unlink from sound" and the AD both call
   THIS. It wraps the pure `unlinkShots` + `keepModelPick` recipe (the store's segment helpers),
   never a copy — the same facts the canvas pass uses (`inputFactsOf` over the canvas wires), so
   the shot's job re-derives from what is still plugged in (a2v → keyframes / first-last-frame /
   i2v / t2v) and a pick the new job can't use is dropped.
   Returns the shot's NEW job (so a caller can say the new type out loud) or null when there was
   nothing to unlink (the shot is gone, or it was not linked to sound) — never a silent success. */
export function unlinkShotFromSound(segmentId: string): { segmentId: string; job: string } | null {
    const st = useSegments.getState();
    const seg = st.segments.find((s) => s.id === segmentId);
    if (!seg || !isSoundLinked(seg)) return null;
    const wiredById = useSegmentWired.getState().byId;
    const facts = new Map([[seg.id, inputFactsOf(seg, wiredById[seg.id])]]);
    const next = unlinkShots([seg], Date.now(), facts)[0];
    if (!next) return null;
    const patch = modeFollowsInputs(seg, { soundUnlinked: true }, facts.get(seg.id), { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength });
    st.update(seg.id, { ...next, ...patch });
    return { segmentId: seg.id, job: patch.job ?? next.job };
}

/* ─── Unlink picture (t_1e3e9718, 2026-10-21 — Picture link part B) ───
   ONE action, TWO doors (the shot box's right-click menu, and this handle for anyone else):
   the picture stops DRIVING the shot — firstKey + pictureId are cleared. The shot itself, its
   card and its clip are untouched (unlike Delete shot). Returns the shot id when a picture was
   really unlinked, null when there was nothing to unlink (so a caller can toast honestly). */
export function unlinkPictureOfShot(segmentId: string): string | null {
    const st = useSegments.getState();
    const seg = st.segments.find((s) => s.id === segmentId);
    if (!seg) return null;
    const next = unlinkPictureFromSegment(seg);
    if (!next) return null;
    // H-RT-20 (owner 2026-11-13): Unlink takes ONLY the picture off — the shot's kind stays what it was (pinned, so the
    // canvas's wire pass can't re-derive Image to Video → Text to Video and drop its engine / change its length).
    // H-RT-20: `update` MERGES a patch — a key deleted from `next` was simply kept (the slot never cleared, so the
    // canvas kept drawing an auto cable for it: "still linked"). The cleared slots are written as undefined.
    // owner GO 2026-11-14 supersedes H-RT-20's KIND pin: removing an input goes back — the mode re-derives on the SAME
    // model (`modeFollowsInputs`: engine kept, pinned when on Best available); the take keeps its own made-with record.
    const cleared = { ...next, firstKey: undefined, pictureId: undefined };
    st.update(segmentId, { ...cleared, ...modeFollowsInputs(seg, { firstKey: undefined }, undefined, { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength }) });
    return segmentId;
}

/* ─── Link a picture to a shot (t_a173c42f, 2026-10-21 — Picture link part C) ───
   ONE action, ONE door (the canvas drop and the AD both call this): drag a storyboard picture onto
   a shot box and it becomes that shot's FIRST FRAME, replacing whatever picture it had. The shot,
   its clip and every other field are untouched. Returns the shot id when a picture was really
   linked, null when the shot is gone or the picture has no key (so a caller can toast honestly). */
export function linkPictureToShot(segmentId: string, pictureId: string): string | null {
    const st = useSegments.getState();
    const seg = st.segments.find((s) => s.id === segmentId);
    if (!seg) return null;
    const pic = getStoryboardPictures()?.pictures.find((p) => p.id === pictureId);
    if (!pic || !pic.key) return null;
    let next: Segment;
    try {
        next = linkPictureToSegment(seg, pic);
    } catch {
        // A blob: key can't drive a shot (house law) — null so the caller says why, loudly.
        return null;
    }
    st.update(segmentId, next);
    return segmentId;
}

/* ─── Export a shot's frame as a PICTURE (owner t_2f9dcdbe, 2026-10-25) ───
   THE CHAIN IS GONE. To build on the frame of a clip you EXPORT that frame: it is saved to the
   Bin at FULL resolution (putMediaToBin + a MediaKey — house law, never a blob: URL) and a
   picture card is placed NEXT TO the video on the canvas, ready to wire into the next shot.
   ONE ACTION, TWO DOORS: the shot card's right-click menu ("Export first frame" / "Export last
   frame") and the AD's `exportShotFrame` tool both land HERE — the drawing, the Bin write and
   the card placement live in ONE function (the canvas registers it while mounted, because only
   the canvas can place a node). `which` is 'first' | 'last'.
   Returns `{ key, nodeId, width, height }` on success — the REAL pixel size of the saved picture,
   so the AD can state it ("1920x1080") instead of a happy guess. null when Muybridge isn't mounted
   or the shot has no clip video yet — callers say so LOUDLY (never a silent no-op). A grab that is
   NOT a picture (1×1 / one flat colour, t_18f6aaa4) THROWS `FrameExportRefused` with the reason,
   so a silent failure can never wear a green success. */
export type FrameExportResult = { key: string; nodeId: string; width: number; height: number };
export type CanvasFrameExporter = (segmentId: string, which: import('@/components/vpb/muybridge-frame-export').FrameExportSide) => Promise<FrameExportResult | null>;
/** Re-exported so both doors (the card menu and the AD tool) read the SAME refusal sentence. */
export { FrameExportRefused } from '@/components/vpb/muybridge-frame-export';
export function registerCanvasFrameExporter(fn: CanvasFrameExporter | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).exportShotFrame = fn;
}
/** The canvas's frame-export door; null when Muybridge isn't mounted (callers must say so LOUDLY). */
export function getCanvasFrameExporter(): CanvasFrameExporter | null {
    return ((g.__stMuybridgeHandle as Record<string, unknown>).exportShotFrame as CanvasFrameExporter) ?? null;
}
/* ─── Arrange preference (owner t_77f9784f, 2026-10-25; one layout since 2026-11-13) ───
   Only the ▲/▼ direction is remembered PER PROJECT (localStorage — a UI preference, not canvas
   wiring). Both the canvas and the AD read the SAME rule here. The old preset key
   (`muybridge-arrange-orientation`, Timeline/Grid/Stack/Fan) is never read — a saved one is ignored. */
const ARRANGE_DIRECTION_KEY = 'muybridge-arrange-direction';
function arrangeScope(): string {
    try {
        const id = useProjectStore.getState().project?.id;
        return id ? `:${id}` : '';
    } catch { return ''; }
}
/** true = a shot's inputs sit ABOVE it (the default ▲), false = below (▼). */
export function readArrangeInputsAbove(): boolean {
    try {
        const v = localStorage.getItem(ARRANGE_DIRECTION_KEY + arrangeScope())
            ?? localStorage.getItem(ARRANGE_DIRECTION_KEY);
        if (v === 'below') return false;
        if (v === 'above') return true;
    } catch { /* private mode / quota — fall through to the default */ }
    return true;
}
/** Remember the direction, per project. Fires a window event so the canvas's ▲/▼ glyph follows. */
export function writeArrangeInputsAbove(above: boolean): void {
    try {
        localStorage.setItem(ARRANGE_DIRECTION_KEY + arrangeScope(), above ? 'above' : 'below');
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('muybridge:arrange-changed'));
    } catch { /* non-fatal: the choice just won't stick */ }
}
/* ─── Arrange the canvas (owner t_77f9784f, 2026-10-25; ONE layout = the storyboard wall, 2026-11-13) ───
   ONE ACTION, TWO DOORS: the Arrange button and the AD's `arrangeCanvas` tool both land
   HERE. The layout engine (`planWall`) is pure, but turning a plan into real node positions
   is the CANVAS's job (it owns `nodes`/`setNodes`, the measured sizes and the zoom-to-fit), so
   the canvas registers its own arranger while mounted. `null` when it isn't — the door then
   refuses LOUDLY, never a silent no-op. Returns the direction actually applied so the
   AD can say what it did. No preset: the only choice is the direction. */
export type ArrangedInfo = { inputsAbove: boolean };
export type CanvasArranger = (inputsAbove: boolean) => ArrangedInfo;
export function registerCanvasArranger(fn: CanvasArranger | null): void {
    (g.__stMuybridgeHandle as Record<string, unknown>).arrangeCanvas = fn;
}
/** The canvas's arrange door; null when Muybridge isn't mounted. */
export function getCanvasArranger(): CanvasArranger | null {
    return ((g.__stMuybridgeHandle as Record<string, unknown>).arrangeCanvas as CanvasArranger) ?? null;
}
/** The ONE door for arranging the canvas — the button AND the AD tool call this. Throws
 *  LOUDLY when Muybridge isn't open. Returns the direction actually applied. */
export function arrangeCanvasNow(inputsAbove: boolean): ArrangedInfo {
    const fn = getCanvasArranger();
    if (!fn) throw new Error('Muybridge isn’t open — open the canvas and try again.');
    return fn(inputsAbove);
}

/** The ONE door for exporting a shot's frame as a picture card — used by the card's right-click
 *  menu AND the AD's `exportShotFrame` tool (one action, two doors). Throws LOUDLY when Muybridge
 *  isn't open; returns null when the shot has no clip video to read a frame from. */
export async function exportShotFrame(segmentId: string, which: import('@/components/vpb/muybridge-frame-export').FrameExportSide): Promise<FrameExportResult | null> {
    const fn = getCanvasFrameExporter();
    if (!fn) throw new Error('Muybridge isn’t open — open the shot on the canvas and try again.');
    return fn(segmentId, which);
}

/** The delete-a-group-of-boxes door, on the global handle so a panel OR a menu can call it
 *  without importing the canvas (`getShotDeleter()`); falls back to `deleteShots` directly. */
export type ShotDeleter = (ids: readonly string[], opts?: { isTrackLocked?: (trackId: string) => boolean }) => ShotDeleteResult;
export function registerShotDeleter(fn: ShotDeleter | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).deleteShots = fn; }
export function getShotDeleter(): ShotDeleter { return ((g.__stMuybridgeHandle as Record<string, unknown>).deleteShots as ShotDeleter | undefined) ?? deleteShots; }

/* ─── SOUND ON THE CANVAS (owner spec: sound-cards.md, 2026-10-25) ──────────────────────────
   A green SOUND CARD holds a piece of sound and can be wired into a shot. It arrives from the
   Bin, an import, an AD-made sound, "Export audio" on a video card — and, the interesting one,
   a TIMELINE clip's "Send to Canvas". ALL of them go through ONE door: the canvas registers a
   placer (`registerSoundCardPlacer`) while mounted and everyone else calls it with a payload.

   The timeline side needs the editor's own state (clip → media key), which the canvas can't
   reach, so `MuybridgeCanvasBridge` ALSO registers `registerSoundClipSender` — a function that
   takes a clip id and does resolution + placement. The clip menu and the AD tool both call it.

   Identity: the card remembers its source clip BY ID; the media is the SAME key (no copy). */
export interface SoundCardPayload {
    label: string;
    mediaKey: string;
    audioUrl?: string | null;
    duration: number;
    sourceIn?: number;
    sourceOut?: number;
    sourceClipId?: string | null;
    sourceTrackId?: string | null;
    sourceStart?: number | null;
}
/** Places a green sound card on the canvas near the clicked flow position. Returns the node id,
 *  or null when the canvas isn't mounted (callers say so LOUDLY). */
export type SoundCardPlacer = (payload: SoundCardPayload, flow: { x: number; y: number }) => string | null;
export function registerSoundCardPlacer(fn: SoundCardPlacer | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).placeSoundCard = fn; }
export function getSoundCardPlacer(): SoundCardPlacer | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).placeSoundCard as SoundCardPlacer) ?? null; }

/** Timeline-side: "Send to Canvas" for an audio clip (or a razor-cut piece). Resolves the clip's
 *  media key + in/out, builds the card and places it. Returns the node id, or the loud reason. */
export type SoundClipSender = (clipId: string) => { ok: true; nodeId: string } | { ok: false; error: string };
export function registerSoundClipSender(fn: SoundClipSender | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).sendSoundClip = fn; }
/** null = Muybridge isn't open (the menu/AD must say so loudly). */
export function getSoundClipSender(): SoundClipSender | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).sendSoundClip as SoundClipSender) ?? null; }

/** The card-menu action (registered by the canvas): bring this card back to the timeline.
 *  `action` is ALWAYS explicit — 'add-new-track' is the default the UI marks; 'replace' only
 *  fires on a deliberate click. Never an auto-replace. */
export type SoundCardMenuHandler = (nodeId: string, action: 'add-new-track' | 'replace' | 'add') => void;
export function registerSoundCardMenuHandler(fn: SoundCardMenuHandler | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).soundCardMenu = fn; }
export function getSoundCardMenuHandler(): SoundCardMenuHandler | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).soundCardMenu as SoundCardMenuHandler) ?? null; }

/** "Export audio" on a shot card (spec: sound-cards.md): the shot's linked SOUND is saved to the
 *  Bin as a durable asset (putMediaToBin + MediaKey) and a green sound card is placed beside the
 *  video. Registered by the LTX bridge (it holds the editor's clip state). Returns the new card's
 *  node id, or the loud reason (no sound linked / no durable copy). */
export type ShotAudioExporter = (segmentId: string) => Promise<{ ok: true; nodeId: string } | { ok: false; error: string }>;
export function registerShotAudioExporter(fn: ShotAudioExporter | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).exportShotAudio = fn; }
export function getShotAudioExporter(): ShotAudioExporter | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).exportShotAudio as ShotAudioExporter) ?? null; }

/** Read a SOUND CARD's payload from the canvas, by node id — registered by the canvas (which owns
 *  the graph). Null = no such card (or the canvas isn't mounted) → the caller says so loudly. */
export type SoundCardReader = (nodeId: string) => SoundCardPayload | null;
export function registerSoundCardReader(fn: SoundCardReader | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).readSoundCard = fn; }
export function readSoundCard(nodeId: string): SoundCardPayload | null {
    const fn = (g.__stMuybridgeHandle as Record<string, unknown>).readSoundCard as SoundCardReader | undefined;
    if (!fn) return null;
    try { return fn(nodeId); } catch { return null; }
}

/** Bring a SOUND CARD back to the timeline (the card menu's action) — registered by the LTX
 *  bridge, which holds the editor state. `action` is explicit: 'add-new-track' (DEFAULT: same
 *  start, a NEW audio track) or 'replace' (only on a deliberate click; the old version is kept).
 *  Returns the placed clip's id, or the loud reason it could not be placed. */
export type SoundTimelinePlacer = (
    payload: SoundCardPayload,
    action: 'add-new-track' | 'replace' | 'add',
) => { ok: true; clipId: string; warning?: string } | { ok: false; error: string };
export function registerSoundTimelinePlacer(fn: SoundTimelinePlacer | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).soundToTimeline = fn; }
/** null = the editor shell isn't mounted (the card menu must say so loudly). */
export function getSoundTimelinePlacer(): SoundTimelinePlacer | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).soundToTimeline as SoundTimelinePlacer) ?? null; }

/* ─── SEND TO TIMELINE (t_ef5e877f, 2026-10-26) ────────────────────────────────────────────
   The gold chain on the canvas is a DRAFT of the editing order; "Send to timeline" turns it into
   real clips. The planner (`planSendToTimeline` in ./send-to-timeline) decides WHAT lands and
   WHERE; the body lives in `MuybridgeCanvasBridge` (it holds the editor store and the segments)
   and is reached through THIS door, so every caller runs the SAME code:

     - the shot card's right-click menu ("Send to timeline", mode 'end'),
     - the canvas toolbar's selection button ("Send to timeline", mode 'end'),
     - the 1st AD's tool (Axon) — same function, modes 'end' | 'insert' | 'overwrite'.

   `getShotTimelineSender()` is null when Muybridge isn't mounted → the caller says so LOUDLY.
   The registered body is `sendShotsToTimeline(shotIds, mode, deps)` in ./send-to-timeline-door.

   TRAP (t_ef5e877f): `planSendToTimeline` shipped with 24 green tests and ZERO callers — "Send to
   timeline" did nothing in the whole app for a cycle because nothing imported the planner. If you
   build The Next Door, register it HERE and add it to the wire test
   (`src/__tests__/send-to-timeline-door.test.ts` reads the components and fails if a door loses
   its handler). A pure function with no caller is not a feature. */
export type ShotTimelineSendResult =
    | { ok: true; placed: PlacedClip[]; covered: CoveredClip[] }
    | { ok: false; reason: string };
/** Send these shots to the timeline, as ONE undo step. Never partial: a refusal names the shot. */
export type ShotTimelineSender = (shotIds: readonly string[], mode: SendMode) => Promise<ShotTimelineSendResult>;
export function registerShotTimelineSender(fn: ShotTimelineSender | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).sendShotsToTimeline = fn; }
/** null = Muybridge isn't mounted (the menu / the AD must say so loudly). */
export function getShotTimelineSender(): ShotTimelineSender | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).sendShotsToTimeline as ShotTimelineSender) ?? null; }

/** Bring a shot's card into view on the canvas (switches the centre view to Canvas). Same event everywhere. */
export function showShotOnCanvas(segmentId: string): void {
  // remembered for a canvas that isn't mounted yet (jump from Preview): it takes it when it mounts
  (g.__stMuybridgeHandle as Record<string, unknown>).pendingFocus = segmentId;
  useSegments.getState().open(segmentId);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('storytown:open-segment', { detail: segmentId }));
}

/* ─── LAND A CARD AND SHOW IT (owner 2026-12-08: "the card lands behind the preview and the user thinks nothing
   happened") — the ONE door every card row (Change it, Upscale…, Refine, Matte, Merge, Grade, Fix Compression) and the AD
   call after a card is added: the centre view switches to the Canvas (the SAME view store the bottom-left Canvas|Preview
   icons use — the preview monitor is hidden by it), then the canvas selects the card, frames it and flashes it
   (MuybridgeNodeGraph `storytown:focus-card`). A canvas not mounted yet takes it when it mounts (pendingCardFocus). ── */
export function landCardAndShow(cardId: string): void {
  (g.__stMuybridgeHandle as Record<string, unknown>).pendingCardFocus = cardId;
  if (typeof window === 'undefined') return;   // the headless AD server has no view to switch
  // lazy: the view store is browser-only ('use client' + next/navigation); this module also loads in plain node
  void import('@/stores/muybridge-view-store').then((m) => {
    m.useMuybridgeView.getState().setView('canvas');
    window.dispatchEvent(new CustomEvent('storytown:focus-card', { detail: cardId }));
  }).catch((e) => console.error('[muybridge] could not switch to the Canvas to show the new card', e));
}
export function takePendingCardFocus(): string | null {
  const h = g.__stMuybridgeHandle as Record<string, unknown>;
  const id = (h.pendingCardFocus as string | undefined) ?? null;
  h.pendingCardFocus = null;
  return id;
}

/* ─── CHANGE-IT CARDS (owner GO 2026-12-08): a timeline clip's "Change it" row → the EXISTING Canvas modifier card
   (tool-manifest key: performance-reimagine / restyle / replace-char / relight / replace-bg-video / edit-video / vfx),
   wired to the clip's shot card BY ID. The canvas registers its card + dial handler (the SAME one the card's own + menu and
   the AD's addToolCard use). `init` = the words / engine the card opens with. reused = that card was already wired. ── */
export type ModifierCardForClip = (toolKey: import('@/lib/clip-tools').ChangeCardKey, clipId: string,
    init?: { prompt?: string; preferredProvider?: string; /** take-reuse: written onto the card found or made (toolParams, sourceTake) */ data?: Record<string, unknown> }) => { ok: true; cardId: string; reused: boolean } | { ok: false; error: string };
export function registerModifierCardForClip(fn: ModifierCardForClip | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).modifierCardForClip = fn; }
export function getModifierCardForClip(): ModifierCardForClip | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).modifierCardForClip as ModifierCardForClip) ?? null; }

/** The canvas takes a jump that was asked for while it wasn't mounted (once). */
export function takePendingFocus(): string | null {
  const h = g.__stMuybridgeHandle as Record<string, unknown>;
  const id = (h.pendingFocus as string | undefined) ?? null;
  h.pendingFocus = null;
  return id;
}

/* ─── Pick a shot's KIND (t_4213c193) ──────────────────────────────────────────────────────
   The AD hole: the AD had no way to change an existing shot's kind, while the card's job menu
   (Text to Video / Image to Video / First & Last Frame / Audio to Video / Keyframes to Video /
   sound jobs) could. ONE action, THREE doors — the shot card's job menu, the Properties
   panel's job menu and the AD's `setShotFormat` tool all call THIS, so the pick means one
   thing everywhere: `{ job, jobPicked: true }` (t_3c7f5513 — a picked job wins over wiring).

   The decision itself is the pure `pickShotJob` in `@/lib/segments`; this door supplies the
   two live facts it needs (the capability map, the greyed-row reason) and makes the ONE store
   write. It refuses LOUDLY: a job the shot's own model can't make returns
   `{ ok:false, reason }` with the SAME sentence the card's greyed rows use
   (`cantMakeReasonAt`), never a silent write. */
export function pickShotJobFor(segmentId: string, job: Job): PickShotJobResult {
    const st = useSegments.getState();
    const seg = st.segments.find((s) => s.id === segmentId);
    if (!seg) return { ok: false, reason: `There is no shot "${segmentId}".` };
    // ONE pick lookup (exact id or old alias, `gpu:` prefix stripped) — the same as the run's.
    const entryOf = (pick: string) => findMenuModel(pick);
    const res = pickShotJob(seg, job, pickAllowsJob, (j) => {
        // The card's greyed row for a model that can't make a job says `cantMakeReasonAt` — the
        // SAME map-derived sentence, so the AD never contradicts the card about one model.
        const entry = seg.modelPick ? entryOf(seg.modelPick) : undefined;
        return entry ? cantMakeReasonAt(entry, j, seg.duration) : 'can’t make this kind of shot';
    });
    if (!res.ok) return { ok: false, reason: res.reason };
    st.update(segmentId, res.patch);
    const now = useSegments.getState().segments.find((s) => s.id === segmentId);
    return { ok: true, job: now?.job ?? job, label: TOOL_NAME[now?.job ?? job] ?? JOB_LABEL[now?.job ?? job] };
}
/** What a job pick did: the shot's job + the card-foot word, or the loud reason it was refused. */
export type PickShotJobResult = { ok: true; job: Job; label: string } | { ok: false; reason: string };

/* ─── Give this shot its clip back (clip-relink, 2026-11-10) ─────────────────────────────────────────
   ONE action, TWO doors: the empty shot card's right-click "Give this shot a clip…" (GraphContextMenu) and
   the AD's `relinkShotClip` both call THIS — never an AD-only copy. The plan is the pure `planShotRelink`
   (segments.ts): the shot takes the video clip (clipId, done, takeAssetId), and the card that held it is
   dropped ONLY when it is an adopted orphan (no words, no model pick, no versions) — the CLIP STAYS. A card
   with its own work is refused loudly. ONE store write, ONE Ctrl+Z (the shot-undo stack, registered by the
   bridge), and the decision goes in the authorship record (`muybridge.shot_relinked`, shot + clip ids). */
type ShotEditUndo = (snaps: Segment[]) => void;
export function registerShotEditUndo(fn: ShotEditUndo | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).shotEditUndo = fn; }
function getShotEditUndo(): ShotEditUndo | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).shotEditUndo as ShotEditUndo) ?? null; }

export type RelinkShotResult = { ok: true; shotId: string; clipId: string; droppedId: string | null } | { ok: false; error: string };

export function relinkShotClip(shotId: string, clipId: string): RelinkShotResult {
  const read = getMuybridgeReader();
  if (!read) return { ok: false, error: 'Open Muybridge first — the shot and its clip live on the timeline there.' };
  const snap = read();
  if (!snap.timeline) return { ok: false, error: 'There is no open timeline.' };
  const st = useSegments.getState();
  const plan = planShotRelink(st.segments, snap.clips.map((c) => ({
    id: c.id, type: c.kind, trackId: c.trackId, startTime: c.start, duration: c.duration, assetId: c.assetId,
  })), { shotId, clipId, timelineId: snap.timeline.id, nameOf: (id) => shotName(id, st.segments) });
  if (!plan.ok) return plan;
  const before = st.segments.filter((s) => s.id === shotId || s.id === plan.dropId);
  st.setAll(st.segments.filter((s) => s.id !== plan.dropId).map((s) => (s.id === shotId ? plan.shot : s)));
  if (plan.dropId && st.openId === plan.dropId) st.open(null);
  // Read back (house law: never a green state behind a failed write).
  const now = useSegments.getState().segments.find((s) => s.id === shotId);
  if (now?.clipId !== clipId) return { ok: false, error: 'The shot did not take the clip — nothing was changed.' };
  getShotEditUndo()?.(before);
  // Lazy: the authorship keeper is browser-only and this module also loads in the headless AD server (plain node).
  const pid = useSegments.getState().projectId || null;
  void import('@/lib/authorship/app/muybridge-steps').then((m) => m.recordShotRelinked(pid, shotId, clipId))
    .catch((e) => console.error('[muybridge] relink: could not add the step to the authorship record', e));
  return { ok: true, shotId, clipId, droppedId: plan.dropId };
}

/** LTX GPU tools (2026-11-11): ONE runner (use-segment-runner `runGpuTool`) for every clip menu door AND the AD's
 *  runGpuTool tool — one action, two doors. null = Muybridge isn't open (the AD says so loudly). */
export type GpuToolRun = (toolId: import('@/lib/clip-tools').ClipToolId, clipId: string,
    opts?: { words?: string; outputSize?: import('@/lib/ltx-gpu-tools').GpuOutputSize; take?: number; /** LTX-11: the take by ID (its vault key) */ takeId?: string; /** R2d: this run's own job-list id (segment-jobs gpuId) */ jobId?: string }) => Promise<import('./use-segment-runner').GpuToolResult>;
export function registerGpuToolRunner(fn: GpuToolRun | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).gpuTool = fn; }
export function getGpuToolRunner(): GpuToolRun | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).gpuTool as GpuToolRun) ?? null; }

/* ─── GIVE A SHOT AN INPUT (owner GO 2026-11-14: "if the user adds a picture/video/audio, the card should just change") ───
   ONE action, every door: the Properties input slots (start / end frame, reference pictures, Audio, Source video) and
   the AD's `setShotInput` call THIS. The input is written, the mode re-derives from what is plugged in ON THE SAME MODEL
   (`modeFollowsInputs` → lib/shot-mode), the shot is READ BACK, and the step is ONE Ctrl+Z (the shot-undo stack).
   The answer carries the new mode + every input the mode doesn't use and why ("<Model> can't take sound" + the models
   that can) — the AD can only say what really happened. `key` undefined = remove the input. */
export type ShotInputName = import('@/lib/shot-mode').ShotInput;
const INPUT_FIELD: Record<ShotInputName, 'firstKey' | 'lastKey' | 'refKeys' | 'inputAudioKey' | 'inputVideoKey'> = {
  first: 'firstKey', last: 'lastKey', refs: 'refKeys', audio: 'inputAudioKey', video: 'inputVideoKey',
};
export type SetShotInputResult =
  | { ok: true; segmentId: string; job: Job; mode: string; model: string | null; unused: import('@/lib/shot-mode').ShotMode['unused']; cantTake: import('@/lib/shot-mode').ShotMode['cantTake'] }
  | { ok: false; reason: string };

/** The shot's mode right now, as the card / panel / AD say it (the SAME decider the write used). */
export function shotModeNow(segmentId: string): Extract<SetShotInputResult, { ok: true }> | null {
  const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
  if (!seg) return null;
  const wired = useSegmentWired.getState().byId[segmentId];
  const pick = seg.modelPick || effectivePick(seg);
  const model = findMenuModel(pick);
  const inputs = shotInputsOf(seg, inputFactsOf(seg, wired));
  const mode = shotModeFor(model, inputs, CAPABILITY_MAP);
  return { ok: true, segmentId, job: seg.job, mode: modeName(seg.job, model?.jobs.find((j) => j.job === seg.job)),
    model: model ? plainModelName(model) : null, unused: mode.unused, cantTake: mode.cantTake };
}

export function setShotInput(segmentId: string, input: ShotInputName, value: string | readonly string[] | undefined): SetShotInputResult {
  const st = useSegments.getState();
  const seg = st.segments.find((s) => s.id === segmentId);
  if (!seg) return { ok: false, reason: `There is no shot "${segmentId}".` };
  if (isSoundJob(seg.job)) return { ok: false, reason: `${shotName(segmentId, st.segments)} is a sound shot — it takes no ${inputWord(input)}.` };
  const keys = value === undefined ? [] : typeof value === 'string' ? [value] : [...value];
  if (keys.some((k) => !k || /^(blob:|data:)/.test(k))) return { ok: false, reason: 'That media has no saved copy yet (only a durable media key can be given to a shot) — nothing was changed.' };
  const field = INPUT_FIELD[input];
  const fieldPatch: Partial<Segment> = { [field]: input === 'refs' ? (keys.length ? keys : undefined) : keys[0] };
  const next = { ...seg, ...fieldPatch };
  const wired = useSegmentWired.getState().byId[segmentId];
  const patch = modeFollowsInputs(seg, fieldPatch, inputFactsOf(next, wired), { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength });
  st.update(segmentId, patch);
  // Read back (house law): the input really sits on the shot, and the mode is the one derived.
  const now = useSegments.getState().segments.find((s) => s.id === segmentId);
  const got = now?.[field];
  const want = fieldPatch[field];
  if (!now || JSON.stringify(got ?? null) !== JSON.stringify(want ?? null) || (patch.job && now.job !== patch.job)) {
    return { ok: false, reason: `The ${inputWord(input)} did not stick on ${shotName(segmentId, st.segments)} — nothing was changed.` };
  }
  getShotEditUndo()?.([seg]);
  return shotModeNow(segmentId)!;
}

/** AD-CHANGE-IT: the Guide Frames strip's "+ Add" (GuideFramesTimeline `grabAt` — seek the ⤢ window's monitor to `at`, grab
 *  THAT source frame to the Bin, pin it). Registered by the strip while its ⤢ window is open; the AD's setToolCard
 *  `grabFrameAt` calls it — never a second grabber. null = not registered (the AD says so plainly). */
export type GuideFrameGrab = (cardId: string, at: number | 'start' | 'end') => Promise<{ ok: true } | { ok: false; error: string }>;
export function registerGuideFrameGrab(fn: GuideFrameGrab | null): void { (g.__stMuybridgeHandle as Record<string, unknown>).guideFrameGrab = fn; }
export function getGuideFrameGrab(): GuideFrameGrab | null { return ((g.__stMuybridgeHandle as Record<string, unknown>).guideFrameGrab as GuideFrameGrab) ?? null; }
