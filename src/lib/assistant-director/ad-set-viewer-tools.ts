/* ─── set-viewer (owner go 2026-11-29): the AD's doors into a location's own 3D set viewer ───
   ONE ACTION, TWO DOORS — each tool calls the SAME function the button calls (components/coverage/set-viewer-actions.ts):
     openLocationSet  = the ready line's "Open the set" (Story Bible + the Muybridge location card) → openLocationSetViewer
     takeSetPicture   = the viewer's "Take picture"                                              → takeSetPicture
   Free (no AI, no key: our own saved files). Honesty: openLocationSet waits until the viewer has DRAWN the files (or
   fails with its red line) — LOOK_ONLY (a window, the story unchanged); takeSetPicture is read back by
   ad-read-backs-coverage (Bin item + its file + the pose kept + the location's reference pictures). */
import type { ADTool, ADToolResult } from './ad-types';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const guard = (fn: (args: Record<string, unknown>) => Promise<ADToolResult>) => async (args: Record<string, unknown>) => {
    try { return await fn(args); } catch (err) { return fail(err instanceof Error ? err.message : String(err)); }
};
const actions = () => import('@/components/coverage/set-viewer-actions');
const LOCATION = { id: 'location', type: 'string', required: true, description: 'The Story Bible location: its name ("Rosie\'s Diner") or its id.' } as const;

export const openLocationSet: ADTool = {
    key: 'openLocationSet',
    area: 'bible',
    label: "Open a location's 3D set",
    description: "Open a Story Bible location's own 3D set viewer (full window) from the set's saved files — the same as \"Open the set\" on its 3D set line. "
        + 'The director can look around the 360° picture and walk in (W A S D, drag to look). Needs a built 3D set (readLocationSet3D). Free; changes nothing in the story.',
    classification: 'reversible',
    params: [LOCATION],
    run: guard(async (args) => {
        const a = await actions();
        const files = a.openLocationSetViewer(String(args.location ?? ''));
        await a.waitForSetViewer(files.locationId);
        const views = [files.panoramaKey ? '360' : '', files.splatKey ? 'Walk in' : ''].filter(Boolean).join(' and ');
        return ok(`The 3D set of ${files.name} is open (${views}).`, { locationId: files.locationId });
    }),
};

const NUM = (id: string, description: string) => ({ id, type: 'number', required: false, description } as const);

export const takeSetPicture: ADTool = {
    key: 'takeSetPicture',
    area: 'bible',
    label: "Take a picture inside a location's 3D set",
    description: "Take one picture inside a location's 3D set at the project's frame shape and keep it: Bin + the location's reference pictures (up to 5), with its camera spot, direction and lens saved. "
        + 'Same as "Take picture" in the set viewer (opens the viewer when it is closed). No position/direction given = where the viewer camera is now. '
        + 'Metres from the set camera spot (where the Main picture was taken): x = east (+) / west (−), z = south (+) / north (−), height = metres above the floor. '
        + 'facing = degrees: 0 north (the Main picture view), 90 east, 180 south, −90 west. Walking needs the walk-in file; with only the 360 the picture is from the set camera spot. Free.',
    classification: 'reversible',
    params: [
        LOCATION,
        NUM('x', 'Metres east (+) or west (−) of the set camera spot. Default 0.'),
        NUM('z', 'Metres south (+) or north (−) of the set camera spot. Default 0.'),
        NUM('height', 'Camera height in metres above the floor. Default: the set camera height.'),
        NUM('facing', 'Degrees: 0 north, 90 east, 180 south, −90 west. Default 0.'),
        NUM('tilt', 'Degrees up (+) or down (−). Default 0.'),
        NUM('lens', 'Lens in mm (18, 24, 28, 35, 50, 85, 135, 200). Default 35.'),
        { id: 'view', type: 'enum', options: ['walk', '360'], required: false, description: 'walk = inside the walk-in set (any spot); 360 = the 360° picture (set camera spot only). Default: walk when it exists.' },
    ],
    run: guard(async (args) => {
        const a = await actions();
        const { startPose, SET_DEFAULT_LENS_MM } = await import('@/lib/set3d/set-files');
        const files = a.locationSetFiles(String(args.location ?? ''));
        const asked = ['x', 'z', 'height', 'facing', 'tilt', 'lens', 'view'].some((k) => args[k] !== undefined && args[k] !== null && args[k] !== '');
        const n = (k: string, d: number) => (args[k] === undefined || args[k] === null || args[k] === '' ? d : Number(args[k]));
        const start = startPose(files);
        const pose = asked ? {
            mode: (args.view === '360' || args.view === 'walk' ? args.view : start.mode) as 'walk' | '360',
            position: [n('x', 0), n('height', start.position[1]), n('z', 0)] as [number, number, number],
            yawDeg: n('facing', 0), pitchDeg: n('tilt', 0), lensMm: n('lens', SET_DEFAULT_LENS_MM),
        } : undefined;
        const r = await a.takeSetPicture({ location: files.locationId, ...(pose ? { pose } : {}) });
        return ok(r.words, { locationId: files.locationId, mediaKey: r.mediaKey, binAssetId: r.binAssetId, pose: r.meta, onRefs: r.onRefs });
    }),
};

/* blocking-3d (owner 2026-11-29): Blocking's "See it in the room" — the SAME seeShotInRoom (blocking-3d-actions). LOOK_ONLY:
   it opens the set viewer in Shot mode (waited until drawn); the 3D edits there are the existing move / aim / lens tools. */
export const seeShotInRoom: ADTool = {
    key: 'seeShotInRoom',
    area: 'coverage',
    label: 'See a shot inside the 3D set',
    description: 'Open the location\'s 3D set viewer standing at one shot\'s camera (its spot, aim, lens and height from the Blocking) — the same as Blocking\'s "See it in the room". '
        + 'The director sees what the shot will look like, with the people placed as stand-ins. Needs a ready 3D set and the floor plan read from it (readRoom). Free; changes nothing.',
    classification: 'reversible',
    params: [{ id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("1C") or its id.' }],
    run: guard(async (args) => {
        const { seeShotInRoom: open } = await import('@/components/coverage/blocking-3d-actions');
        const out = open(String(args.shot ?? ''));
        await (await actions()).waitForSetViewer(out.locationId);
        return ok(out.words, { sceneId: out.sceneId, lineId: out.lineId, locationId: out.locationId });
    }),
};

/* previs-2-play (owner GO 2026-11-30): ▶ Play / "Play the scene" in the room's Shot mode — the SAME playShotInRoom /
   playSceneInRoom (components/coverage/previs-play-actions). LOOK_ONLY: a view (nothing saved); each resolves only once the
   viewer is ACTUALLY playing (store `playing`), else fails with the viewer's plain words. */
export const playShotInRoom: ADTool = {
    key: 'playShotInRoom',
    area: 'coverage',
    label: 'Play a shot in the 3D set',
    description: 'Play one shot inside the location\'s 3D set, the same as ▶ Play in the room: the camera makes its Blocking move (start → end) and every person walks their drawn path doing their Action, over the shot\'s length (no length set = 5 s). '
        + 'Opens the room at the shot when it is closed. Needs what seeShotInRoom needs. Free; changes nothing.',
    classification: 'reversible',
    params: [{ id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("1C") or its id.' }],
    run: guard(async (args) => {
        const { playShotInRoom: play } = await import('@/components/coverage/previs-play-actions');
        const out = await play(String(args.shot ?? ''));
        return ok(out.words, { sceneId: out.sceneId, lineId: out.lineId, locationId: out.locationId });
    }),
};
export const playSceneInRoom: ADTool = {
    key: 'playSceneInRoom',
    area: 'coverage',
    label: 'Play a whole scene in the 3D set',
    description: 'Play every shot of a scene that has a camera, in shot-list order, one after another, inside the location\'s 3D set — the same as "Play the scene" in the room. Free; changes nothing.',
    classification: 'reversible',
    params: [{ id: 'scene', type: 'string', required: true, description: 'The scene: its number in the screenplay, its heading, or its id.' }],
    run: guard(async (args) => {
        const [{ sceneIdOf }, { playSceneInRoom: play }] = await Promise.all([import('./ad-coverage-tools'), import('@/components/coverage/previs-play-actions')]);
        const out = await play(await sceneIdOf(args.scene));
        return ok(out.words, { sceneId: out.sceneId, lineIds: out.lineIds, locationId: out.locationId });
    }),
};
export const AD_PREVIS_PLAY_TOOLS: ADTool[] = [playShotInRoom, playSceneInRoom];

/* previs-2b (owner GO 2026-11-30): the room's camera keyframes — "Set start" (1) / "Set end" (2) / "Clear end" — the SAME
   setRoomCameraKey (components/coverage/blocking-3d-actions: the room's view now → putCameraHere / setCameraEndHere /
   clearCameraEnd). Read back by ad-change-check (the saved camera start / move end / no move). */
export const setShotCameraInRoom: ADTool = {
    key: 'setShotCameraInRoom',
    area: 'coverage',
    label: 'Set the shot camera\'s start / end from the 3D room',
    description: 'In the open 3D room (Shot mode), where the director stands and looks NOW becomes the shot camera\'s START ("put the camera here", "start here" — its spot, aim, lens and height) or the END of its move ("end the move here", "the camera moves to here" — Play and Blocking then run start → end). '
        + '"clear-end" = a still shot again (the camera stays at its start). The same as the room\'s Set start (1) / Set end (2) / Clear end. Needs the room open on that shot (seeShotInRoom first); a linked move refuses. Free and reversible (Ctrl+Z, one step).',
    classification: 'reversible',
    params: [
        { id: 'which', type: 'string', required: true, description: '"start", "end" or "clear-end".' },
        { id: 'shot', type: 'string', required: false, description: 'The shot the room shows ("1C") — checked, never switched.' },
    ],
    run: guard(async (args) => {
        const { setRoomCameraKey } = await import('@/components/coverage/blocking-3d-actions');
        const which = String(args.which ?? '').trim().toLowerCase().replace(/\s+/g, '-');
        const key = which === 'start' || which === 'end' || which === 'clear-end' ? which : which === 'clear' ? 'clear-end' : null;
        if (!key) return fail(`"${String(args.which ?? '')}" is not a camera keyframe — say start, end or clear-end.`);
        const out = setRoomCameraKey(key, args.shot ? String(args.shot) : undefined);
        return ok(out.words, { sceneId: out.sceneId, lineId: out.lineId, which: key, ...(out.at ? { at: out.at } : {}) });
    }),
};

/** In registry order (appended LAST in AD_TOOLS so the cached tool prefix stays byte-identical). */
export const AD_SET_VIEWER_TOOLS: ADTool[] = [openLocationSet, takeSetPicture, seeShotInRoom];
