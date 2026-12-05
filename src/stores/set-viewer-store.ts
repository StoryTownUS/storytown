/* set-viewer (owner go 2026-11-29) — which location's 3D set is open in the set viewer, by location id, and the
   open viewer's door (its current pose, move the camera, draw a picture at a size). The viewer (components/bible/
   SetViewer.tsx) registers the door once its files are drawn; components/coverage/set-viewer-actions.ts is the ONE
   place that opens it and takes pictures (the buttons and the AD's openLocationSet / takeSetPicture). A view, not
   the story: never saved. */
import { create } from 'zustand';
import type { SetPose } from '@/lib/set3d/set-files';

export interface SetViewerDoor {
    locationId: string;
    /** The camera right now. */
    pose: () => SetPose;
    /** Put the camera at a pose (switches 360 / Walk in to the pose's mode). */
    goTo: (pose: SetPose) => void;
    /** Draw the view at `pose` into a picture `width × height` (JPEG). Throws in plain words (blank, no 3D graphics). */
    renderPicture: (pose: SetPose, width: number, height: number) => Promise<Blob>;
}

/** blocking-3d: Shot mode — the viewer stands at THIS shot's camera (scene id + coverage line id = the shot). */
export interface SetViewerShot { sceneId: string; lineId: string }

/** previs-2-play: a request to PLAY (components/coverage/previs-play-actions): one shot, or a scene's shots in order.
 *  `n` counts requests, so asking again restarts. A view: never saved. */
export interface SetViewerPlay { sceneId: string; lineIds: string[]; n: number }

interface SetViewerState {
    /** The location whose set is open (id), or null. */
    locationId: string | null;
    door: SetViewerDoor | null;
    /** Plain words when the open set could not be drawn (a missing / broken file). */
    error: string | null;
    /** blocking-3d: the shot shown in Shot mode, or null (plain set viewer). */
    shot: SetViewerShot | null;
    open: (locationId: string) => void;
    /** blocking-3d: open (or keep open) on a location, in Shot mode for one shot. */
    openShot: (locationId: string, shot: SetViewerShot) => void;
    close: () => void;
    setDoor: (door: SetViewerDoor | null) => void;
    setError: (error: string | null) => void;
    /** previs-2-play: the latest Play request (the viewer starts it), the line the viewer is ACTUALLY playing now
     *  (set by the viewer — the AD waits for it), and plain words when it could not play. */
    play: SetViewerPlay | null;
    playing: string | null;
    playError: string | null;
    requestPlay: (p: Omit<SetViewerPlay, 'n'>) => void;
    setPlaying: (lineId: string | null, error?: string | null) => void;
}

export const useSetViewer = create<SetViewerState>((set, get) => ({
    locationId: null, door: null, error: null, shot: null, play: null, playing: null, playError: null,
    open: (locationId) => { if (get().locationId !== locationId) set({ locationId, door: null, error: null, shot: null }); else set({ shot: null }); },
    openShot: (locationId, shot) => {
        if (get().locationId !== locationId) set({ locationId, door: null, error: null, shot });
        else set({ shot });
    },
    close: () => set({ locationId: null, door: null, error: null, shot: null, play: null, playing: null, playError: null }),
    setDoor: (door) => set({ door }),
    setError: (error) => set({ error }),
    requestPlay: (p) => set({ play: { ...p, n: (get().play?.n ?? 0) + 1 }, playing: null, playError: null }),
    setPlaying: (lineId, error = null) => set({ playing: lineId, playError: error }),
}));
