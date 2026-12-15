'use client';
// Story Town: a module-level store so ANY surface — canvas nodes (in the LTX tree) or the
// Bin (mounted in the pipeline layout, outside the tree) — can drop a clip on the LTX
// timeline. The bridge registers the real sink while the editor shell is mounted.
import { create } from 'zustand';

export interface TimelineSinkClip {
  videoUrl: string;                 // playable URL (video OR audio) — pathToFileUrl passes it through
  /** Media vault key behind videoUrl. videoUrl is a session blob: URL; this is what
   *  survives a reload, so the timeline can re-resolve the clip. */
  mediaKey?: string;
  label: string;
  kind?: 'video' | 'audio';         // default 'video' → V1; 'audio' → A1
  durationSeconds?: number;
  thumbnailUrl?: string;
  /** The canvas card this media comes from (its "Add to timeline" — a shot or a tool result): a COPY, never new
   *  footage, so the card heal makes no shot for it (segments `isShotCopy`). The Bin door leaves it unset. */
  fromCardId?: string;
}
/** Overwrites the clip at the playhead (V1 / A1, Premiere's "."); resolves to "Put on V1 at 00:00:04:14.", rejects loud. */
export type TimelineSink = (clip: TimelineSinkClip) => Promise<string>;

/** #34: one row of the Bin's Timelines category, mirrored out of LTX's timelines[]. */
export interface BinTimeline {
  id: string;
  name: string;
  clipCount: number;
  /** Seconds — end of the last clip. */
  duration: number;
  isActive: boolean;
}

interface TimelineSinkState {
  addToTimeline: TimelineSink | null;
  setAddToTimeline: (fn: TimelineSink | null) => void;
  /** #34: LTX's timelines[] + activeTimelineId, mirrored for the out-of-tree Bin.
   *  ponytail: same bridge as the clip sink rather than a second store — the Bin needs
   *  exactly one thing from the editor shell, and that thing is "what does LTX have open". */
  timelines: BinTimeline[];
  setTimelines: (list: BinTimeline[]) => void;
  openTimeline: ((id: string) => void) | null;
  setOpenTimeline: (fn: ((id: string) => void) | null) => void;
}
export const useTimelineSinkStore = create<TimelineSinkState>((set) => ({
  addToTimeline: null,
  setAddToTimeline: (fn) => set({ addToTimeline: fn }),
  timelines: [],
  setTimelines: (list) => set({ timelines: list }),
  openTimeline: null,
  setOpenTimeline: (fn) => set({ openTimeline: fn }),
}));

/** Reactive hook: the current sink, or null when the LTX editor shell isn't mounted. */
export function useTimelineSink(): TimelineSink | null {
  return useTimelineSinkStore((s) => s.addToTimeline);
}

/** Reactive hook: LTX's timelines, empty when the editor shell isn't mounted. */
export function useBinTimelines(): BinTimeline[] {
  return useTimelineSinkStore((s) => s.timelines);
}
