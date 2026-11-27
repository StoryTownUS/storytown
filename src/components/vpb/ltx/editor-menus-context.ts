'use client';
/* Story Town — shares the clip tools (use-clip-ai) with every right-click menu in the editor,
   without threading props through LTX's components. Absent (null) outside Story Town hosting. */
import { createContext, useContext } from 'react';
import type { ClipAiApi } from './use-clip-ai';
import type { CreateShotsResult } from './muybridge-handle';

export interface EditorMenusApi extends ClipAiApi {
    /** Muybridge hosting extras (null when the editor runs stand-alone) */
    importMedia: () => void;
    toggleMonitor: () => void;
    toggleFullscreen: () => void;
    fitTimeline: () => void;
    currentTime: () => number;
    /** Segments: make a shot for this sound clip (In/Out stretch inside it, else the whole clip) */
    segmentFromSound: (clipId: string) => void;
    /** Create shots (2026-10-20): cut a sound clip into pieces, lock track, new muted track, A2V shots.
     *  Returns the ids of the shots it made, or the reason it refused (so the AD door reports the
     *  exact error instead of a silent no-op). The menu ignores the return value. */
    createShots: (clipId: string, mode: 'every' | 'even' | 'markers', opts?: { seconds?: number; count?: number }) => CreateShotsResult;
    /** True when the timeline has an In/Out marker pair overlapping this clip — greys "At my markers" otherwise. */
    hasMarkersFor: (clipId: string) => boolean;
}

export const EditorMenusContext = createContext<EditorMenusApi | null>(null);
export const useEditorMenus = () => useContext(EditorMenusContext);
