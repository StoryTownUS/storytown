'use client';

/* ═══════════════════════════════════════════════════════════════
   set-viewer (owner go 2026-11-29) — a location's own 3D set viewer, inside StoryTown. Full window, from OUR saved
   files only (lib/set3d/set-files.ts — never a World Labs link or key):

     360       the 360° picture on a sphere, drag to look around, from the set camera spot, starting FORWARD (North =
               the Main picture). Works with only media.panoramaRef saved.
     Walk in   the splat: W/A/S/D + drag to look, E/Q up/down, Shift faster (Spark's own SparkControls, MIT —
               https://github.com/sparkjsdev/spark — the controls World Labs' own Spark viewer uses), Back to start.
               No collisions yet (the room shape is saved; walls can be walked through).
     Lens      Blocking / Coverage's lens list (SET_LENSES = lib/coverage/lens LENS_CHOICES); the view keeps the lens's
               full-frame horizontal angle (geometry.verticalFov). Camera height in metres.
     Take picture   components/coverage/set-viewer-actions.ts takeSetPicture — the SAME function as the AD's takeSetPicture.

   Shot mode (blocking-3d, owner 2026-11-29 "one room, three views"): opened by Blocking's "See it in the room" /
               the AD's seeShotInRoom (components/coverage/blocking-3d-actions.ts). Stands at the shot's camera (the SAME
               camera as its background), draws the shot's people + the other cameras (lib/set3d/blocking-figures.ts),
               and every edit here calls the page's own Blocking actions (drag a person = moveActor / setShotActorStart,
               Alt = their walk end, right-drag / R = turn, "Put the camera here", lens = the shot's lens, "Use as this
               shot's background" = makeShotBackgroundCrop). Nothing is saved on open.

   Mounted ONCE (SetViewerHost in the pipeline layout); opened by stores/set-viewer-store (openLocationSetViewer).
   While the files load: the horse (it is a window). A missing / broken file = a red line saying which.
   ═══════════════════════════════════════════════════════════════ */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProjectStore } from '@/stores/project-store';
import { useSetViewer } from '@/stores/set-viewer-store';
import { HorseLoading } from '@/components/ui/HorseLoading';
import { useThumbUrl } from '@/hooks/use-media-url';
import { resolveThumbUrl } from '@/lib/media-url-cache';
import { appToast } from '@/hooks/use-app-toast';
import { verticalFov } from '@/lib/coverage/geometry';
import {
    SET_LENSES, SET_DEFAULT_LENS_MM, compassWord, lookDir, setFilesOf, startPose, yawPitchOf, type SetPose, type SetViewMode,
} from '@/lib/set3d/set-files';
import { takeSetPicture } from '@/components/coverage/set-viewer-actions';
import {
    addRoomCameraKey, faceStepInRoom, moveFigureInRoom, putCameraHere, roomFigures, roomShotName, roomShotsOf, setRoomCameraKey, setShotLensInRoom, shotInRoomPose, turnFigureInRoom,
    useRoomViewAsBackground, walkStepInRoom, type RoomCameraKey,
} from '@/components/coverage/blocking-3d-actions';
import { addPersonStep, changePersonStep, moveCameraKey, movePersonStep, personStepsInShot, removeCameraKey, removePersonStep, shotStepLanes } from '@/components/coverage/step-actions';
import { movementOf } from '@/lib/set3d/movements';
import StepLanes from './StepLanes';
import { setWalkShape, staysPut } from '@/components/coverage/blocking-actions';
import { WALK_SHAPES, type WalkShape } from '@/lib/coverage/move-direction';
import { cameraMoveOf } from '@/lib/coverage/dance';
import { horizontalFov } from '@/lib/coverage/geometry';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DirectBox } from '@/components/coverage/ActionPick';
import { blockingHiddenLayers } from '@/components/coverage/blocking-layer-actions';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { buildBlockingFigures, buildShotCameraKeys, disposeFigures, figureUnder, hideNearCameras, makeOccluder, poseMannequin, rotationOfYaw, tagScreenSpot, type FigureTag } from '@/lib/set3d/blocking-figures';
import { lensKind } from '@/lib/coverage/lens';
import { isTypingTarget } from '@/lib/undo/undo-order';
import {
    PANO_OPEN_LENS_MM, SOFT_SIDE_WORDS, facingAwayFromMain, readHeaderBottom, readKeysShown, saveKeysShown, stepLens,
} from './set-viewer-ui';
import { ROOM_DRAW_CAP_MS, ROOM_LOADING_WORDS, faceKeyOfPerson, roomFailedWords, roomReady } from './set-viewer-ui';
import { drawScheduler, idleTicker, roomCanBeSeen } from './set-viewer-ui';
import './set-viewer.css';
import { disposeMannequinRigs, loadMannequinRigs, MOVEMENTS_DID_NOT_LOAD_WORDS, type MannequinRigs } from '@/lib/set3d/mannequin';
import ActionPick from '@/components/coverage/ActionPick';
import BodyRow from './BodyRow';
import { bodiesKey } from '@/lib/set3d/bodies';
import { previsStatusOf, printShotPrevis } from '@/components/coverage/previs-print-actions';
import { previsFrameAt, previsLengthOf, type PrevisContext, type PrevisFrame } from '@/lib/set3d/previs';
import type { SceneCoverage } from '@/lib/coverage/model';
import { playSceneInRoom, playShotInRoom, previsContextOf, previsLengthWords } from '@/components/coverage/previs-play-actions';
import { setPrevisLength, stepsPastLengthOf } from '@/components/coverage/shot-length-actions';
import PlayBar from './PlayBar';

/** Frames drawn at the picture size before it is read (Spark sorts splats over a few frames). */
const PICTURE_FRAMES = 12;

/** A key held right now → its keycap lights up (e.code → the cap's name). */
const CAP_OF: Record<string, string> = {
    KeyW: 'W', KeyA: 'A', KeyS: 'S', KeyD: 'D', KeyE: 'E', KeyQ: 'Q', ShiftLeft: 'Shift', ShiftRight: 'Shift',
    BracketLeft: '[', BracketRight: ']', Escape: 'Esc', Space: 'Space', Home: 'Home',
};
/** previs-2b: the keys that walk the view (Spark's FpsMovement: W A S D E Q + arrows / PageUp / PageDown). */
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown']);
/** previs-2b: a Camera-view gesture ends this long after the view last moved (no press, no move key held) → ONE commit. */
const GESTURE_END_MS = 180;
/** previs-2b: Shot mode's two ways to move — you ARE the shot camera, or you roam and watch it. */
type ShotView = 'camera' | 'free';
/** previs-2b: the room's floor-click directions (after "Walk to…" / "Face…" in the directing box). */
/** previs-2c-steps: `atS` = the scrubbed second the pick becomes a step at (0 = step 1, as before 2c). */
type FloorAsk = { kind: 'walk' | 'face'; id: string; name: string; atS: number };

/** Something open ABOVE the viewer (a menu, a pick list, an ask) owns Esc first. */
const somethingAbove = () => !!document.querySelector('[role="menu"], [role="listbox"], [role="alertdialog"], [data-radix-popper-content-wrapper], .stw-backdrop');

const faceKeyOf = (id: string) => faceKeyOfPerson(useProjectStore.getState().project?.bibleEntities ?? [], id);

/** The colour key's small round face (thumb read by MediaKey through the vault; nothing saved), else nothing. */
function LegendFace({ mediaKey }: { mediaKey?: string }) {
    const url = useThumbUrl(mediaKey);
    return url ? <img className="set-viewer__face" src={url} alt="" data-set-face="" /> : null;
}

/** One mount: the open location's viewer, or nothing. */
export function SetViewerHost() {
    const locationId = useSetViewer((s) => s.locationId);
    if (!locationId || typeof document === 'undefined') return null;
    return createPortal(<SetViewer key={locationId} locationId={locationId} />, document.body);
}

interface Live {
    pose: () => SetPose;
    goTo: (pose: SetPose) => void;
    setLens: (mm: number) => void;
    setMode: (mode: SetViewMode) => void;
    render: (pose: SetPose, w: number, h: number) => Promise<Blob>;
    /** previs-2-play: put the camera at a point looking at a point with a lens (Play drives the view with it). */
    drive: (pos: readonly [number, number, number], look: readonly [number, number, number], lensMm: number) => void;
    /** previs-2b: render on demand — something changed, draw (set-viewer-ui drawScheduler). */
    poke: (frames?: number) => void;
    /** blocking-3d: the live three.js pieces Shot mode draws into. */
    three: { THREE: typeof import('three'); scene: import('three').Scene; camera: import('three').PerspectiveCamera; canvas: HTMLCanvasElement };
}

/** previs-2-play: one Play run — a shot, or a scene's shots in order (`queue`, by line id). A view: never saved. */
interface PlaySession {
    sceneId: string; queue: string[]; idx: number;
    /** Seconds into the shot now playing. */
    t: number;
    playing: boolean;
    /** The store was told this shot is playing (the AD waits for it). */
    told: boolean;
    /** Put the viewer camera on the shot camera once (scrub / Home while paused). */
    snap: boolean;
}

/** Plain-word error toast for a Shot-mode edit (loud, never a silent catch). */
function runEdit(what: string, fn: () => void) {
    try { fn(); } catch (err) { appToast.error(what, err instanceof Error ? err.message : String(err), 'Set viewer'); }
}

function SetViewer({ locationId }: { locationId: string }) {
    const loc = useProjectStore((s) => s.project?.bibleEntities.find((e) => e.id === locationId));
    const close = useSetViewer((s) => s.close);
    const shot = useSetViewer((s) => s.shot);
    const shotRef = useRef(shot);
    shotRef.current = shot;
    const [shotError, setShotError] = useState<string | null>(null);
    const [bgBusy, setBgBusy] = useState(false);
    const tagsRef = useRef<HTMLDivElement>(null);
    const pickedRef = useRef<string | null>(null);
    // previs-1-movements: the picked person's card (Action row) + the shared mannequin rigs (loaded on demand)
    const [picked, setPicked] = useState<string | null>(null);
    const [rigs, setRigs] = useState<MannequinRigs | null>(null);
    const [motionError, setMotionError] = useState<string | null>(null);
    // blocking-3d-fix: names are an extra (Tab / hover), the legend lives in the guide card; the collider hides figures
    const [names, setNames] = useState(false);
    const namesRef = useRef(false);
    namesRef.current = names;
    const hoverRef = useRef<string | null>(null);
    const flashRef = useRef<string | null>(null);
    const [legend, setLegend] = useState<{ id: string; name: string; colour: string; face?: string }[]>([]);
    const [occluder, setOccluder] = useState<boolean | null>(null);
    const mountRef = useRef<HTMLDivElement>(null);
    const liveRef = useRef<Live | null>(null);
    const [loading, setLoading] = useState(true);
    // set-viewer-loading: the horse stays until the room's first frame is DRAWN (per mode), or says loudly why not
    const [drawn, setDrawn] = useState<ReadonlySet<SetViewMode>>(new Set());
    const [failed, setFailed] = useState<string | null>(null);
    const [sub, setSub] = useState<string | undefined>(undefined);
    const [tries, setTries] = useState(0);
    const [problems, setProblems] = useState<string[]>([]);
    const [have, setHave] = useState<{ pano: boolean; splat: boolean }>({ pano: false, splat: false });
    const [mode, setModeState] = useState<SetViewMode>('360');
    const [lens, setLensState] = useState(SET_DEFAULT_LENS_MM);
    const [readout, setReadout] = useState({ height: 0, yaw: 0 });
    const [saving, setSaving] = useState(false);
    const [top, setTop] = useState(0);
    const [keysShown, setKeysShown] = useState(true);
    const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
    const lensRef = useRef(lens);
    // previs-2-play: Play — the run (a ref: the frame loop reads it), the viewer camera handed to the shot while playing,
    // the bar's readout (~10 a second), and why this shot can't play
    const playRef = useRef<PlaySession | null>(null);
    /** previs-2c-steps: the scrubbed second of THIS shot (0 when nothing is scrubbed) — where a directing pick becomes a step. */
    const directAtRef = useRef(() => {
        const run = playRef.current, sh = shotRef.current;
        return run && sh && run.queue[run.idx] === sh.lineId ? run.t : 0;
    });
    const driveRef = useRef(false);
    const [playView, setPlayView] = useState<{ t: number; lengthS: number; lengthWords: string; playing: boolean; sceneWords?: string } | null>(null);
    const [playBlock, setPlayBlock] = useState<string | null>(null);
    // previs-3-print: the picked printed take of this shot + the quiet "Blocking changed" hint (null = never printed)
    const [previsTake, setPrevisTake] = useState<{ words: string; changed: string | null } | null>(null);
    // previs-2b: Camera view (you ARE the shot camera; a gesture = one commit) / Free view (roam, never writes)
    const [view, setView] = useState<ShotView>('camera');
    const viewRef = useRef<ShotView>('camera');
    viewRef.current = view;
    const downKeysRef = useRef(new Set<string>());
    const cameraGestureRef = useRef<((p: SetPose) => void) | null>(null);
    // previs-2b: the directing box (right-click a person) + a floor click it waits for (Walk to… / Face…)
    // previs-2c-steps: `atS` = the scrubbed second a pick becomes a step at; `stepId` = the step the box changes (a lane
    // block, or the walk just added → its shape); `block` = opened on a lane block (Remove + change, not add)
    const [direct, setDirect] = useState<{ id: string; x: number; y: number; shape?: boolean; atS: number; stepId?: string; block?: boolean } | null>(null);
    const [floorAsk, setFloorAsk] = useState<FloorAsk | null>(null);
    const floorAskRef = useRef<FloorAsk | null>(null);
    floorAskRef.current = floorAsk;
    const ready = roomReady({ loading, failed, drawn, mode });
    const name = loc?.name ?? 'This location';

    // Under the Story Town header, measured live (never a guessed 38px).
    useLayoutEffect(() => {
        const measure = () => setTop(readHeaderBottom());
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, []);
    useEffect(() => { setKeysShown(readKeysShown()); }, []);

    const pickLens = useCallback((mm: number) => {
        lensRef.current = mm; setLensState(mm); liveRef.current?.setLens(mm);
        // blocking-3d: in Shot mode the lens IS the shot's lens (setShotCamera — one Ctrl+Z step); previs-2b: Camera view only
        // (Free view never writes — Set start / Set end take its lens)
        const sh = shotRef.current;
        if (sh && viewRef.current === 'camera') runEdit('The shot\'s lens did not change.', () => setShotLensInRoom(sh.sceneId, sh.lineId, mm));
    }, []);

    // Esc closes (capture, top layer only, never while typing); [ ] step the lens; held keys light their keycaps.
    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return;
            downKeysRef.current.add(e.code);
            const cap = CAP_OF[e.code];
            if (cap) setHeld((h) => (h.has(cap) ? h : new Set(h).add(cap)));
            // previs-2-play: Space = play / pause, Home = back to the start; any other key while playing pauses (the key still works)
            if (shotRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && (e.code === 'Space' || e.code === 'Home') && !somethingAbove()) {
                e.preventDefault(); e.stopPropagation();
                const k = playKeysRef.current;
                if (e.code === 'Home') k.scrubTo(0);
                else if (playRef.current?.playing) k.pausePlay();
                else k.playOrResume();
                return;
            }
            if (playRef.current?.playing) playKeysRef.current.pausePlay();
            // previs-2b: C = Camera view, V = Free view, 1 = Set start, 2 = Set end (Shot mode, no modifier, nothing open above)
            const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
            if (shotRef.current && plain && !e.repeat && ['KeyC', 'KeyV', 'Digit1', 'Digit2', 'KeyK'].includes(e.code) && !somethingAbove()) {
                e.preventDefault(); e.stopPropagation();
                const k = shotKeysRef.current;
                if (e.code === 'KeyK') k.addKey(); // previs-2c-steps: a middle camera key at the scrubbed second
                else if (e.code === 'KeyC') k.pickView('camera');
                else if (e.code === 'KeyV') k.pickView('free');
                else k.setKey(e.code === 'Digit1' ? 'start' : 'end');
                return;
            }
            if (e.key === 'Escape' && floorAskRef.current) { // Esc first cancels a waiting floor click
                e.preventDefault(); e.stopPropagation(); setFloorAsk(null);
                return;
            }
            if (e.key === 'Escape') {
                if (e.defaultPrevented || somethingAbove()) return;
                e.preventDefault(); e.stopPropagation(); close();
            } else if (e.code === 'KeyR' && shotRef.current && pickedRef.current && !e.ctrlKey && !e.metaKey && !e.altKey) {
                // blocking-3d: R / Shift+R = turn the picked person ±15° (Blocking's key)
                e.preventDefault();
                const sh = shotRef.current, id = pickedRef.current;
                const p = roomFigures(sh.sceneId, sh.lineId).people.find((x) => x.id === id);
                if (p) runEdit('The character did not turn.', () => { turnFigureInRoom(sh.sceneId, sh.lineId, id, p.yawDeg + (e.shiftKey ? -15 : 15)); });
            } else if (e.key === 'Tab' && shotRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && !somethingAbove()) {
                // blocking-3d-fix: Tab = show / hide the names of the people and cameras
                e.preventDefault();
                setNames((v) => !v);
            } else if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                pickLens(stepLens(lensRef.current, e.code === 'BracketLeft' ? -1 : 1));
            }
        };
        const up = (e: KeyboardEvent) => {
            downKeysRef.current.delete(e.code);
            const cap = CAP_OF[e.code];
            if (cap) setHeld((h) => { if (!h.has(cap)) return h; const n = new Set(h); n.delete(cap); return n; });
        };
        const clear = () => { setHeld(new Set()); downKeysRef.current.clear(); };
        window.addEventListener('keydown', down, true);
        window.addEventListener('keyup', up, true);
        window.addEventListener('blur', clear);
        return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); window.removeEventListener('blur', clear); };
    }, [close, pickLens]);

    useEffect(() => {
        let disposed = false;
        let cleanup: (() => void) | null = null;
        const store = useSetViewer.getState();
        const fail = (words: string) => { if (!disposed) { setProblems((p) => [...p, words]); } };
        (async () => {
            const entity = useProjectStore.getState().project?.bibleEntities.find((e) => e.id === locationId);
            if (!entity) throw new Error('That location is not in the Story Bible any more.');
            const files = setFilesOf(entity);
            const { getMedia } = await import('@/lib/media-store');
            const read = async (key: string | undefined, what: string) => {
                if (!key) return null;
                const b = await getMedia(key).catch(() => null);
                if (!b?.size) fail(`The ${what} file of ${entity.name} is not in the Bin — press Rebuild under its Main picture (it costs credits).`);
                return b?.size ? b : null;
            };
            const [panoBlob, splatBlob] = await Promise.all([read(files.panoramaKey, '360° picture'), read(files.splatKey, 'walk-in (splat)')]);
            if (disposed) return;
            const mb = (b: Blob | null) => (b ? (b.size / 1e6).toFixed(1) : null);
            const sizes = [mb(splatBlob) && `${mb(splatBlob)} MB room file`, mb(panoBlob) && `${mb(panoBlob)} MB 360° picture`].filter(Boolean);
            if (sizes.length) setSub(`${sizes.join(' · ')} read — drawing it`); // real sizes only (the Bin read gives no bytes-so-far)
            if (!files.panoramaKey) fail(`${entity.name}'s set has no 360° picture saved — only Walk in.`);
            if (!files.splatKey) fail(`${entity.name}'s set has no walk-in (splat) file saved — only the 360 view.`);

            const THREE = await import('three');
            const { SparkControls } = await import('@sparkjsdev/spark');
            const { addSpark, makeSplat, makePanoramaSphere } = await import('@/lib/set3d/set-scene');
            const { startRenderer, samplePixels, pictureIsBlank, assertSetViewNotBlank, NO_WEBGL_WORDS, SET_VIEW_NEAR_M, SET_VIEW_FAR_M } = await import('@/lib/set3d/render-set-view');
            const el = mountRef.current;
            if (disposed || !el) return;

            const renderer = startRenderer(() => new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }));
            renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
            const viewW = () => el.clientWidth || 960, viewH = () => el.clientHeight || 540;
            renderer.setSize(viewW(), viewH());
            el.appendChild(renderer.domElement);
            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(verticalFov(SET_DEFAULT_LENS_MM, viewW() / viewH()), viewW() / viewH(), SET_VIEW_NEAR_M, SET_VIEW_FAR_M);
            camera.rotation.order = 'YXZ';
            let lensMm = SET_DEFAULT_LENS_MM;
            let curMode: SetViewMode = '360';
            const start = startPose(files);
            const fit = (w: number, h: number) => { camera.aspect = w / h; camera.fov = verticalFov(lensMm, w / h); camera.updateProjectionMatrix(); };

            let pano: import('three').Mesh | null = null;
            if (panoBlob) {
                try {
                    // three.js ImageBitmapLoader's way: flip at decode, texture.flipY off.
                    const bmp = await createImageBitmap(panoBlob, { imageOrientation: 'flipY' });
                    const tex = new THREE.Texture(bmp);
                    tex.flipY = false;
                    // Sharper 360: mipmaps + the GPU's best anisotropy (makePanoramaSphere sets sRGB).
                    tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
                    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
                    tex.needsUpdate = true;
                    pano = makePanoramaSphere(THREE, tex);
                    pano.position.set(...start.position);
                    scene.add(pano);
                } catch (err) { fail(`The 360° picture of ${entity.name} could not be opened (${err instanceof Error ? err.message : String(err)}).`); }
            }
            let splat: import('@sparkjsdev/spark').SplatMesh | null = null;
            if (splatBlob) {
                let mesh: import('@sparkjsdev/spark').SplatMesh | null = null;
                try {
                    await addSpark(renderer, scene);
                    mesh = await makeSplat({ fileBytes: new Uint8Array(await splatBlob.arrayBuffer()) }, files);
                    scene.add(mesh);
                    await mesh.initialized;
                    splat = mesh;
                } catch (err) {
                    if (mesh) { scene.remove(mesh); mesh.dispose(); }
                    fail(`The walk-in (splat) file of ${entity.name} could not be opened (${err instanceof Error ? err.message : String(err)}).`);
                }
            }
            // blocking-3d-fix: the room shape (collider) as an invisible depth-only wall, so a counter or wall in front of a
            // stand-in hides it. Loud when it can't load: the guide says the stand-ins show through walls.
            if (splat && files.roomShapeKey) {
                try {
                    const glb = await getMedia(files.roomShapeKey);
                    if (!glb?.size) throw new Error('not in the Bin');
                    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
                    const gltf = await new GLTFLoader().parseAsync(await glb.arrayBuffer(), '');
                    scene.add(makeOccluder(THREE, gltf.scene, files));
                    if (!disposed) setOccluder(true);
                } catch (err) {
                    if (!disposed) setOccluder(false);
                    console.warn('[set-viewer] room shape not loaded — stand-ins show through walls:', err);
                }
            } else if (!disposed) setOccluder(false);
            if (disposed) { renderer.dispose(); return; }
            if (!pano && !splat) throw new Error(`Nothing of ${entity.name}'s 3D set could be drawn.`);

            const controls = new SparkControls({ canvas: renderer.domElement });
            // the room's first frame: sampled every 10 frames until it is not blank (figures are not in
            // the scene yet — they wait for `ready`); nothing after ROOM_DRAW_CAP_MS = the loud failure, never an endless horse
            const seen = new Set<SetViewMode>();
            let modeSince = performance.now(), frame = 0;
            const applyMode = (m: SetViewMode) => {
                const was = curMode;
                curMode = m === 'walk' && splat ? 'walk' : pano ? '360' : 'walk';
                if (curMode !== was) modeSince = performance.now();
                if (pano) pano.visible = curMode === '360';
                if (splat) splat.visible = curMode === 'walk';
                if (curMode === '360') camera.position.set(...start.position);
                setModeState(curMode);
            };
            const pose = (): SetPose => {
                const d = camera.getWorldDirection(new THREE.Vector3());
                const yp = yawPitchOf([d.x, d.y, d.z]);
                return { mode: curMode, position: [camera.position.x, camera.position.y, camera.position.z], yawDeg: yp.yawDeg, pitchDeg: yp.pitchDeg, lensMm };
            };
            const place = (p: SetPose) => {
                camera.position.set(...(p.mode === '360' ? start.position : p.position));
                const [dx, dy, dz] = lookDir(p.yawDeg, p.pitchDeg);
                camera.lookAt(camera.position.x + dx, camera.position.y + dy, camera.position.z + dz);
            };
            let capturing = false;
            let lastReadout = '';
            const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || (a as HTMLElement).isContentEditable); };
            // previs-2b: render on demand — draw only while something changes (set-viewer-ui drawScheduler); a Camera-view
            // gesture (look / walk, then let go) = ONE commit through cameraGestureRef (putCameraHere). Dev: data-set-draws = draws / s.
            const sched = drawScheduler();
            let pressed = false, gesture = false, lastMove = 0, draws = 0, drawsSince = performance.now();
            const press = () => { pressed = true; };
            const release = () => { pressed = false; };
            renderer.domElement.addEventListener('pointerdown', press);
            window.addEventListener('pointerup', release);
            const moveKeyHeld = () => [...downKeysRef.current].some((k) => MOVE_KEYS.has(k));
            renderer.setAnimationLoop(() => {
                if (capturing) return;
                const now = performance.now();
                if (process.env.NODE_ENV !== 'production' && now - drawsSince >= 1000) {
                    el.dataset.setDraws = String(Math.round((draws * 1000) / (now - drawsSince))); draws = 0; drawsSince = now;
                }
                // previs-2-play: while Play drives the view, look / W A S D wait (any drag or key pauses and hands back)
                controls.fpsMovement.enable = curMode === 'walk' && !typing() && !driveRef.current;
                if (!driveRef.current && controls.update(camera)) { sched.poke(); gesture = true; lastMove = now; }
                if (curMode === '360') camera.position.set(...start.position);
                if (gesture && !pressed && !moveKeyHeld() && now - lastMove > GESTURE_END_MS) { gesture = false; cameraGestureRef.current?.(pose()); }
                const loading = !seen.has(curMode);
                if (loading) sched.poke(1);
                if (!sched.take(roomCanBeSeen())) return;
                renderer.render(scene, camera);
                draws++;
                if (loading && ++frame % 10 === 0) {
                    if (!pictureIsBlank(samplePixels(renderer.domElement))) { seen.add(curMode); setDrawn(new Set(seen)); }
                    else if (performance.now() - modeSince > ROOM_DRAW_CAP_MS) { seen.add(curMode); setFailed(roomFailedWords(`nothing of ${entity.name}'s room was drawn after ${ROOM_DRAW_CAP_MS / 60000} minutes`)); }
                }
                const p = pose(), r = `${p.position[1].toFixed(2)}|${Math.round(p.yawDeg)}`;
                if (r !== lastReadout) { lastReadout = r; setReadout({ height: p.position[1], yaw: p.yawDeg }); }
            });
            const ro = new ResizeObserver(() => { if (!capturing) { renderer.setSize(viewW(), viewH()); fit(viewW(), viewH()); sched.poke(); } });
            ro.observe(el);

            const render = async (p: SetPose, w: number, h: number): Promise<Blob> => {
                capturing = true;
                const keepLens = lensMm;
                try {
                    applyMode(p.mode); place(p);
                    lensMm = p.lensMm;
                    renderer.setPixelRatio(1); renderer.setSize(w, h, false); fit(w, h);
                    for (let i = 0; i < PICTURE_FRAMES; i++) { renderer.render(scene, camera); await new Promise((r) => requestAnimationFrame(() => r(null))); }
                    renderer.render(scene, camera);
                    if (renderer.getContext().isContextLost()) throw new Error(NO_WEBGL_WORDS);
                    assertSetViewNotBlank(samplePixels(renderer.domElement));
                    const blob = await new Promise<Blob>((res, rej) => renderer.domElement.toBlob((b) => (b ? res(b) : rej(new Error('The set view could not be turned into a picture.'))), 'image/jpeg', 0.92));
                    return blob;
                } finally {
                    lensMm = keepLens;
                    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
                    renderer.setSize(viewW(), viewH()); fit(viewW(), viewH());
                    capturing = false;
                }
            };
            const drive = (pos: readonly [number, number, number], look: readonly [number, number, number], mm: number) => {
                sched.poke();
                camera.position.set(pos[0], pos[1], pos[2]);
                camera.lookAt(look[0], look[1], look[2]);
                if (mm !== lensMm) { lensMm = mm; lensRef.current = mm; setLensState(mm); fit(viewW(), viewH()); }
            };
            liveRef.current = {
                pose, render, drive, three: { THREE, scene, camera, canvas: renderer.domElement }, poke: sched.poke,
                goTo: (p) => { sched.poke(); gesture = false; applyMode(p.mode); lensMm = p.lensMm; lensRef.current = p.lensMm; setLensState(p.lensMm); fit(viewW(), viewH()); place(p); },
                setLens: (mm) => { sched.poke(); lensMm = mm; fit(viewW(), viewH()); },
                setMode: (m) => { sched.poke(); applyMode(m); },
            };
            applyMode(splat && !pano ? 'walk' : '360');
            // The 360 opens on a wide lens so the panorama is not stretched; Take picture uses whatever lens is picked.
            if (curMode === '360') { lensMm = PANO_OPEN_LENS_MM; lensRef.current = lensMm; setLensState(lensMm); fit(viewW(), viewH()); }
            place(start);
            setHave({ pano: !!pano, splat: !!splat });
            setLoading(false);
            store.setDoor({ locationId, pose, goTo: (p) => liveRef.current?.goTo(p), renderPicture: render });

            cleanup = () => {
                ro.disconnect();
                renderer.domElement.removeEventListener('pointerdown', press);
                window.removeEventListener('pointerup', release);
                renderer.setAnimationLoop(null);
                splat?.dispose();
                if (pano) { (pano.material as import('three').MeshBasicMaterial).map?.dispose(); pano.geometry.dispose(); }
                renderer.dispose();
                try { el.removeChild(renderer.domElement); } catch { /* already gone */ }
            };
        })().catch((err: unknown) => {
            if (disposed) return;
            const words = err instanceof Error ? err.message : String(err);
            setLoading(false);
            setFailed(roomFailedWords(words));
            useSetViewer.getState().setError(words);
            appToast.error('The 3D set did not open.', words, 'Set viewer');
        });
        return () => { disposed = true; liveRef.current = null; if (useSetViewer.getState().door?.locationId === locationId) useSetViewer.getState().setDoor(null); cleanup?.(); };
    }, [locationId, tries]);

    // ── blocking-3d: Shot mode ──
    const groupRef = useRef<import('three').Group | null>(null);
    const rebuildRef = useRef<(() => void) | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const shotKey = shot ? `${shot.sceneId}|${shot.lineId}` : '';

    // Stand at the shot's camera (the SAME camera as its background). A view only: nothing is saved.
    useEffect(() => {
        const sh = shotRef.current;
        if (!sh || loading || !liveRef.current) return;
        try { liveRef.current.goTo(shotInRoomPose(sh.sceneId, sh.lineId)); setShotError(null); } catch (err) { setShotError(err instanceof Error ? err.message : String(err)); }
    }, [shotKey, loading]);

    // previs-1-movements: the mannequin + its movements, ONE shared load when Shot mode opens; freed when the room closes.
    // A failed load = the old capsules + a loud plain line (never silent).
    useEffect(() => {
        if (!shotKey || !ready || rigs || motionError) return;
        let gone = false;
        loadMannequinRigs().then((r) => { if (!gone) setRigs(r); }).catch((err: unknown) => {
            if (gone) return;
            setMotionError(MOVEMENTS_DID_NOT_LOAD_WORDS);
            appToast.error(MOVEMENTS_DID_NOT_LOAD_WORDS, err instanceof Error ? err.message : String(err), 'Set viewer');
        });
        return () => { gone = true; };
    }, [shotKey, ready, rigs, motionError]);
    useEffect(() => () => disposeMannequinRigs(), []);

    // The shot's people + the other cameras, redrawn on every coverage change and on the Blocking "Show:" row.
    useEffect(() => {
        const live = liveRef.current, sh = shotRef.current, tagsEl = tagsRef.current;
        if (!sh || !ready || !live) return;
        const { THREE, scene, camera, canvas } = live.three;
        let tags: FigureTag[] = [];
        let labels = true;
        let tagEls: HTMLDivElement[] = [];
        let mixers: import('three').AnimationMixer[] = [];
        // previs-2-play: this shot's Play inputs (read once per redraw) + each person's figure and mixer, by id
        let previs: { cov: SceneCoverage; ctx: PrevisContext; lengthWords: string } | null = null;
        let previsBlock: string | null = null;
        let personObj = new Map<string, import('three').Object3D>();
        let mixerOf = new Map<string, import('three').AnimationMixer>();
        let last = performance.now();
        // previs-2b: this shot's START / END cameras (drawn in Free view only); idle loops tick at ≤ IDLE_ANIM_FPS
        let keysObj: import('three').Object3D | null = null;
        const idle = idleTicker();
        const rebuild = () => {
            if (groupRef.current) disposeFigures(groupRef.current);
            groupRef.current = null; tags = []; mixers = []; personObj = new Map(); mixerOf = new Map(); keysObj = null;
            live.poke();
            try {
                const p = previsContextOf(sh.sceneId, sh.lineId);
                previs = { ...p, lengthWords: previsLengthWords(p.ctx) };
                previsBlock = null;
                const run = playRef.current;
                if (!run || run.queue[run.idx] !== sh.lineId) setPlayView({ t: 0, lengthS: previsLengthOf(p.ctx).seconds, lengthWords: previs.lengthWords, playing: false });
            } catch (err) { previs = null; previsBlock = err instanceof Error ? err.message : String(err); setPlayView(null); }
            setPlayBlock(previsBlock);
            try { // previs-3-print: the bar's quiet "Previs take 2 · Blocking changed" (reads only)
                const st = previsStatusOf(sh.sceneId, sh.lineId);
                setPrevisTake(st ? { words: `Previs take ${st.take.n}${st.changed ? ' · Blocking changed' : ''}`, changed: st.changed } : null);
            } catch (err) { setPrevisTake(null); console.warn('[set-viewer] previs take status not read:', err); }
            try {
                const figs = roomFigures(sh.sceneId, sh.lineId, blockingHiddenLayers());
                const built = buildBlockingFigures(THREE, figs, rigs);
                mixers = built.mixers;
                for (const c of built.group.children) if (c.userData.kind === 'person') personObj.set(c.userData.id, c);
                for (const m of mixers) { const g = (m.getRoot() as import('three').Object3D).parent; if (g?.userData.kind === 'person') mixerOf.set(g.userData.id, m); }
                labels = figs.labels;
                setLegend(figs.people.map((p) => ({ id: p.id, name: p.name, colour: p.colour, face: faceKeyOf(p.id) })));
                built.group.name = 'blocking-3d';
                if (previs) { // previs-2b: Free view draws the shot camera's keyframes — the SAME camera Play runs (previsFrameAt)
                    const cam = (t: number) => { const c = previsFrameAt(previs!.cov, sh.lineId, t, previs!.ctx).camera; return { pos: c.pos, aim: c.aim, vFovDeg: c.vFovDeg, hFovDeg: horizontalFov(c.lensMm) }; };
                    const hasEnd = !!cameraMoveOf(previs.cov, sh.lineId);
                    keysObj = buildShotCameraKeys(THREE, {
                        lineId: sh.lineId, name: roomShotName(sh.sceneId, sh.lineId), start: cam(0),
                        end: hasEnd ? cam(previsLengthOf(previs.ctx).seconds) : null, aspect: (canvas.clientWidth || 3) / (canvas.clientHeight || 2),
                    });
                    keysObj.visible = viewRef.current === 'free';
                    built.group.add(keysObj);
                }
                scene.add(built.group);
                groupRef.current = built.group; tags = built.tags;
                setShotError(null);
            } catch (err) { setShotError(err instanceof Error ? err.message : String(err)); }
            tagEls = tags.map((t) => {
                const d = document.createElement('div');
                d.className = `set-viewer__tag${t.faint ? ' is-faint' : ''}${t.kind === 'camera' ? ' is-camera' : ''}`;
                if (t.colour) d.style.setProperty('--tag-c', t.colour);
                d.textContent = t.text;
                // Tab shows faces: the Bible person's picked picture (thumb by MediaKey, display only — never in Take picture)
                const face = t.kind !== 'camera' ? faceKeyOf(t.id) : undefined;
                if (face) void resolveThumbUrl(face).then((url) => {
                    if (!url || !d.isConnected) return;
                    const img = document.createElement('img');
                    img.className = 'set-viewer__face'; img.src = url; img.alt = ''; img.dataset.setFace = '';
                    d.prepend(img);
                });
                return d;
            });
            tagsEl?.replaceChildren(...tagEls);
        };
        rebuildRef.current = rebuild;
        let raf = 0;
        let lastBar = '';
        // previs-2-play: everyone where previsFrameAt says (the SAME function Print will call), their clip at its time
        const applyFrame = (f: PrevisFrame) => {
            for (const p of f.people) {
                const o = personObj.get(p.id);
                if (o) { o.position.set(p.pos.x, 0, p.pos.z); o.rotation.y = rotationOfYaw(p.facing); }
                const mx = mixerOf.get(p.id);
                if (o && mx) poseMannequin(o, mx, p, p.fade); // previs-2c-steps: the step's clip (+ the one before fading out)
                for (const t of tags) if (t.kind === 'person' && t.id === p.id) t.at = [p.pos.x, t.at[1], p.pos.z];
            }
        };
        const playStep = (dt: number): boolean => {
            const s = playRef.current;
            if (!s || s.queue[s.idx] !== sh.lineId) return false;
            if (!previs) { // can't play this shot: stop loudly (never a silent green)
                const why = previsBlock ?? 'This shot can\'t be played in the room.';
                playRef.current = null; driveRef.current = false;
                useSetViewer.getState().setPlaying(null, why);
                if (s.playing) appToast.error('The shot did not play.', why, 'Set viewer');
                return false;
            }
            const len = previsLengthOf(previs.ctx).seconds;
            if (s.playing) s.t = Math.min(len, s.t + dt);
            let f: PrevisFrame;
            try { f = previsFrameAt(previs.cov, sh.lineId, s.t, previs.ctx); } catch (err) {
                const why = err instanceof Error ? err.message : String(err);
                playRef.current = null; driveRef.current = false;
                useSetViewer.getState().setPlaying(null, why);
                appToast.error('The shot did not play.', why, 'Set viewer');
                return false;
            }
            applyFrame(f);
            if (s.playing || s.snap) { live.drive(f.camera.pos, f.camera.aim, f.camera.lensMm); s.snap = false; } // drive pokes the draw
            if (s.playing && !s.told) { s.told = true; useSetViewer.getState().setPlaying(sh.lineId); }
            if (s.playing && s.t >= len) {
                if (s.idx < s.queue.length - 1) { // the scene: cut to the next shot
                    s.idx++; s.t = 0; s.told = false;
                    useSetViewer.getState().openShot(locationId, { sceneId: s.sceneId, lineId: s.queue[s.idx] });
                } else { // the end: stop on the last frame
                    s.playing = false; driveRef.current = false;
                    useSetViewer.getState().setPlaying(null);
                }
            }
            const bar = `${s.t.toFixed(1)}|${s.playing}|${s.idx}|${len}`;
            if (bar !== lastBar) {
                lastBar = bar;
                setPlayView({ t: s.t, lengthS: len, lengthWords: previs.lengthWords, playing: s.playing, ...(s.queue.length > 1 ? { sceneWords: `shot ${s.idx + 1} of ${s.queue.length}` } : {}) });
            }
            return true;
        };
        const place = () => {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            const now = performance.now();
            const dt = Math.min(0.1, (now - last) / 1000);
            last = now;
            if (!playStep(dt)) { // no Play run: each person's Action, in place — at most IDLE_ANIM_FPS draws a second (previs-2b)
                const step = idle(dt);
                if (step && mixers.length) { for (const m of mixers) m.update(step); live.poke(1); }
            }
            if (keysObj && keysObj.visible !== (viewRef.current === 'free')) { keysObj.visible = viewRef.current === 'free'; live.poke(); }
            hideNearCameras(THREE, groupRef.current, camera); // a camera you stand next to = only its floor cone
            tags.forEach((t, i) => {
                const el = tagEls[i];
                if (!el) return;
                // names: Tab (and the Show: row's labels) · hover · a legend flash — never by default
                const wanted = (labels && namesRef.current) || hoverRef.current === `${t.kind}|${t.id}` || (t.kind !== 'camera' && flashRef.current === t.id);
                const spot = wanted ? tagScreenSpot(THREE, camera, t.at, w, h) : null; // same camera as the render, top of the body
                el.style.display = spot ? '' : 'none';
                if (spot) el.style.transform = `translate(${spot.x}px, ${spot.y}px) translate(-50%, -100%) translateY(-6px)`;
            });
            raf = requestAnimationFrame(place);
        };
        // previs-1b-bodies: + a person's body (hand-set, or their age / looks words changed) → redraw. Kept here, never
        // read off `prev`: updateBibleEntity edits the entry IN PLACE, so prev's entries already hold the new words.
        let bodies = bodiesKey(useProjectStore.getState().project?.bibleEntities);
        const un1 = useProjectStore.subscribe((s, prev) => {
            const nowBodies = s.project?.bibleEntities !== prev.project?.bibleEntities ? bodiesKey(s.project?.bibleEntities) : bodies;
            if (s.project?.coverage !== prev.project?.coverage || s.project?.shotRows !== prev.project?.shotRows || nowBodies !== bodies) {
                bodies = nowBodies;
                // previs-2-play: an edit pauses Play; previs-2c-steps: the scrub KEEPS its second (scrub → direct → see it there)
                const run = playRef.current;
                if (run) { run.playing = false; run.snap = false; driveRef.current = false; useSetViewer.getState().setPlaying(null); lastBar = ''; }
                rebuild();
            }
        });
        const un2 = useEditorPrefsStore.subscribe((s, prev) => { if (s.blockingHidden !== prev.blockingHidden) rebuild(); });
        rebuild();
        place();
        return () => {
            un1(); un2(); cancelAnimationFrame(raf); rebuildRef.current = null;
            if (groupRef.current) disposeFigures(groupRef.current);
            groupRef.current = null; tagsEl?.replaceChildren();
            for (const m of mixers) m.stopAllAction();
        };
    }, [shotKey, ready, rigs]);

    // previs-2-play: a Play request (▶, Space, "Play the scene", the AD) → a run from the start of its first shot.
    const playReq = useSetViewer((s) => s.play);
    useEffect(() => {
        if (!playReq) return;
        playRef.current = { sceneId: playReq.sceneId, queue: playReq.lineIds, idx: 0, t: 0, playing: true, told: false, snap: true };
        driveRef.current = true;
    }, [playReq]);
    useEffect(() => () => { driveRef.current = false; }, []);

    /** Pause: the frame stays, the camera is yours again. */
    const pausePlay = useCallback(() => {
        const run = playRef.current;
        if (!run?.playing) return;
        run.playing = false; driveRef.current = false;
        useSetViewer.getState().setPlaying(null);
    }, []);
    /** ▶ / Space: a paused run goes on; none, or one that reached its end, starts again (the SAME door as the AD). */
    const playOrResume = useCallback(() => {
        const sh = shotRef.current, run = playRef.current;
        if (!sh) return;
        const lineNow = run?.queue[run.idx];
        const len = playView?.lengthS ?? 0;
        if (run && !run.playing && lineNow === sh.lineId && !(run.t >= len && run.idx >= run.queue.length - 1)) {
            run.playing = true; run.told = false; driveRef.current = true;
            return;
        }
        const again = run && run.queue.length > 1 ? playSceneInRoom(run.sceneId) : (() => {
            const row = roomShotsOf(sh.sceneId).find((x) => x.lineId === sh.lineId);
            if (!row) return Promise.reject(new Error('This shot is not in the shot list, so it can\'t be played.'));
            return playShotInRoom(row.shotId);
        })();
        again.catch((err: unknown) => appToast.error('The shot did not play.', err instanceof Error ? err.message : String(err), 'Set viewer'));
    }, [playView?.lengthS]);
    /** Scrub / Home: paused at `tS`, the view on the shot camera at that moment. */
    const scrubTo = useCallback((tS: number) => {
        const sh = shotRef.current;
        if (!sh) return;
        const run = playRef.current;
        if (run && run.queue[run.idx] === sh.lineId) { run.t = tS; run.snap = true; if (run.playing) { run.playing = false; useSetViewer.getState().setPlaying(null); } }
        else playRef.current = { sceneId: sh.sceneId, queue: [sh.lineId], idx: 0, t: tS, playing: false, told: false, snap: true };
        driveRef.current = false;
    }, []);
    const playScene = useCallback(() => {
        const sh = shotRef.current;
        if (sh) playSceneInRoom(sh.sceneId).catch((err: unknown) => appToast.error('The scene did not play.', err instanceof Error ? err.message : String(err), 'Set viewer'));
    }, []);
    // previs-3-print: Print = THE printShotPrevis (the AD's door too); the job chip shows its progress, a failure is loud
    const printShot = useCallback(() => {
        const sh = shotRef.current;
        const shotId = sh ? roomShotsOf(sh.sceneId).find((x) => x.lineId === sh.lineId)?.shotId : undefined;
        if (!shotId) { appToast.error('The previs did not print.', 'This shot has no storyboard shot yet — a previs is saved on its storyboard shot.', 'Previs'); return; }
        try {
            const r = printShotPrevis(shotId);
            appToast.info(r.words); // started / in line — not a success: the green one comes when the take is saved
            r.done.catch(() => { /* printShotPrevis already turned the chip red and said why (toast) */ });
        } catch (err) { appToast.error('The previs did not print.', err instanceof Error ? err.message : String(err), 'Previs'); }
    }, []);
    const playKeysRef = useRef({ playOrResume, pausePlay, scrubTo });
    playKeysRef.current = { playOrResume, pausePlay, scrubTo };

    // The legend's click: flash that person (blink their stand-in + show their name) for a moment.
    const flash = useCallback((id: string) => {
        const g = groupRef.current;
        if (!g) return;
        const objs = g.children.filter((c) => c.userData.kind === 'person' && c.userData.id === id);
        flashRef.current = id;
        let n = 0;
        const t = window.setInterval(() => {
            n++;
            objs.forEach((o) => { o.visible = n % 2 === 0; });
            liveRef.current?.poke(2);
            if (n >= 6) { window.clearInterval(t); objs.forEach((o) => { o.visible = true; }); if (flashRef.current === id) flashRef.current = null; }
        }, 180);
    }, []);

    // Drag a person on the floor = the Blocking drag (Alt / the faint end copy = their walk end); right-drag = turn.
    // Capture phase on the stage: a press on a person never reaches Spark's look-around.
    useEffect(() => {
        const el = mountRef.current, live = liveRef.current;
        if (!shotKey || !ready || !el || !live) return;
        const { THREE, camera, canvas } = live.three;
        const ray = new THREE.Raycaster();
        const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // the set's floor = y 0 after the §6 load
        const hit = new THREE.Vector3();
        const aim = (e: PointerEvent) => {
            const r = canvas.getBoundingClientRect();
            ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        };
        const floorAt = (e: PointerEvent) => { aim(e); return ray.ray.intersectPlane(floor, hit) ? { x: hit.x, z: hit.z } : null; };
        type Drag = { id: string; end: boolean; turn: boolean; obj: import('three').Object3D; x0: number; y0: number; moved: boolean; at: { x: number; z: number } | null; yaw: number | null };
        let drag: Drag | null = null;
        // hover = that figure's name (people and cameras)
        const hover = (e: PointerEvent) => {
            const g = groupRef.current;
            if (drag || !g) return;
            aim(e);
            const f = figureUnder(ray.intersectObjects(g.children, true));
            hoverRef.current = f ? `${f.kind}|${f.id}` : null;
        };
        const move = (e: PointerEvent) => {
            if (!drag) return;
            if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 3) drag.moved = true;
            const p = floorAt(e);
            if (!p || !drag.moved) return;
            if (drag.turn) {
                drag.yaw = yawPitchOf([p.x - drag.obj.position.x, 0, p.z - drag.obj.position.z]).yawDeg;
                drag.obj.rotation.y = rotationOfYaw(drag.yaw);
            } else { drag.obj.position.set(p.x, 0, p.z); drag.at = p; }
            live.poke();
        };
        const up = (e: PointerEvent) => {
            window.removeEventListener('pointermove', move);
            const d = drag, sh = shotRef.current;
            drag = null;
            // previs-2b: a right-CLICK (no drag) on a person = the directing box at the cursor; right-drag still turns
            if (d && d.turn && !d.moved && !d.end) { setDirect({ id: d.id, x: e.clientX, y: e.clientY, atS: directAtRef.current() }); return; }
            if (!d || !d.moved || !sh) return;
            if (d.turn && d.yaw !== null) runEdit('The character did not turn.', () => { turnFigureInRoom(sh.sceneId, sh.lineId, d.id, d.yaw!); });
            else if (d.at) runEdit(d.end ? 'The walk did not save.' : 'The character did not move.', () => { moveFigureInRoom(sh.sceneId, sh.lineId, d.id, d.at!, { end: d.end }); });
            rebuildRef.current?.(); // a refused edit snaps the figure back
        };
        const down = (e: PointerEvent) => {
            if (playRef.current?.playing) playKeysRef.current.pausePlay(); // previs-2-play: a drag hands the camera back
            const g = groupRef.current;
            if (!g || (e.target as HTMLElement | null)?.closest?.('[data-set-person-card]')) return; // the person card is not the floor
            // previs-2b: "Walk to…" / "Face…" wait for a floor click (Esc cancels)
            const ask = floorAskRef.current, sh0 = shotRef.current;
            if (ask && sh0 && e.button === 0) {
                e.stopPropagation(); e.preventDefault();
                const p = floorAt(e);
                if (!p) { appToast.error('That is not the floor.', 'Click the floor of the room (Esc cancels).', 'Set viewer'); return; }
                setFloorAsk(null);
                if (ask.kind === 'walk') {
                    // previs-2c-steps: at a scrubbed second = a walk STEP from where they are then; at 0 s = today's walk end
                    let stepId: string | null = null;
                    runEdit('The walk did not save.', () => { stepId = walkStepInRoom(sh0.sceneId, sh0.lineId, ask.id, ask.atS, p); });
                    if (stepId) setDirect({ id: ask.id, x: e.clientX, y: e.clientY, shape: true, atS: ask.atS, stepId }); // second step: the walk's shape
                } else {
                    const o = groupRef.current?.children.find((c) => c.userData.kind === 'person' && c.userData.id === ask.id); // where they stand NOW (the scrubbed frame)
                    if (o) runEdit('The character did not turn.', () => { faceStepInRoom(sh0.sceneId, sh0.lineId, ask.id, ask.atS, yawPitchOf([p.x - o.position.x, 0, p.z - o.position.z]).yawDeg); });
                }
                return;
            }
            aim(e);
            const f = figureUnder(ray.intersectObjects(g.children, true));
            if (!f || f.kind === 'camera') { pickedRef.current = null; setPicked(null); return; }
            e.stopPropagation(); e.preventDefault();
            pickedRef.current = f.id; setPicked(f.id);
            const obj = g.children.find((c) => c.userData.kind === f.kind && c.userData.id === f.id);
            if (!obj) return;
            drag = { id: f.id, end: f.kind === 'personEnd' || e.altKey, turn: e.button === 2, obj, x0: e.clientX, y0: e.clientY, moved: false, at: null, yaw: null };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up, { once: true });
        };
        const noMenu = (e: MouseEvent) => e.preventDefault();
        el.addEventListener('pointerdown', down, true);
        el.addEventListener('contextmenu', noMenu, true);
        el.addEventListener('pointermove', hover);
        return () => {
            hoverRef.current = null;
            el.removeEventListener('pointerdown', down, true); el.removeEventListener('contextmenu', noMenu, true); el.removeEventListener('pointermove', hover);
            window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        };
    }, [shotKey, ready]);

    const shots = (() => { if (!shot) return []; try { return roomShotsOf(shot.sceneId); } catch { return []; } })();
    const shotCov = useProjectStore((st) => (shot ? st.project?.coverage?.[shot.sceneId] : undefined));
    const hasEnd = (() => { if (!shot || !shotCov) return false; try { return !!cameraMoveOf(shotCov, shot.lineId); } catch { return false; } })();
    // previs-2c-steps: the lanes (each person's steps + the camera keys), read on every coverage / shot length change.
    // A shot that can't be read shows no lanes — the play bar already says why (playBlock).
    const shotRowsNow = useProjectStore((st) => st.project?.shotRows);
    const lanes = useMemo(() => {
        if (!shot || !shotCov || !shotRowsNow || playBlock) return null;
        try { return shotStepLanes(shot.sceneId, shot.lineId); } catch { return null; }
    }, [shot, shotCov, shotRowsNow, playBlock]);
    // shot-lengths: steps that start at / after the previs end — said loudly on the play bar (never silently clipped)
    const stepWarnings = useMemo(() => {
        if (!shot || !lanes) return [];
        try { return stepsPastLengthOf(shot.sceneId, shot.lineId); }
        catch (e) { return [`Couldn't check the steps against the length: ${e instanceof Error ? e.message : String(e)}`]; } // loud, never a silent "no warnings"
    }, [shot, lanes]);
    const setLength = (seconds: number) => {
        const shotId = shot && shotCov?.lines.find((l) => l.id === shot.lineId)?.shotId;
        runEdit('The previs length did not change.', () => {
            if (!shotId) throw new Error('This shot has no storyboard shot yet — its length lives there.');
            setPrevisLength(shotId, seconds);
        });
    };
    const at = shot ? shots.findIndex((x) => x.lineId === shot.lineId) : -1;
    const goShot = (lineId: string | undefined) => {
        if (!shot || !lineId) return;
        // previs-2-play: ‹ › stop playing first
        if (playRef.current) { playRef.current = null; driveRef.current = false; useSetViewer.getState().setPlaying(null); }
        useSetViewer.getState().openShot(locationId, { sceneId: shot.sceneId, lineId });
    };
    const backToShot = () => {
        const sh = shotRef.current;
        if (sh && liveRef.current) runEdit('Could not stand at the shot\'s camera.', () => { liveRef.current!.goTo(shotInRoomPose(sh.sceneId, sh.lineId)); });
    };
    // ── previs-2b: two ways to move + camera keyframes ──
    /** C / V and the two bar buttons. Camera view = stand at the shot camera again. */
    const pickView = useCallback((v: ShotView) => {
        setView(v); viewRef.current = v;
        if (v === 'camera') backToShot();
        liveRef.current?.poke();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps -- backToShot reads refs only
    /** 1 / 2 / Clear end — the SAME door as the AD's setShotCameraInRoom (setRoomCameraKey: the room's view now). In
     *  Camera view you stay the START camera afterwards (a Set end there snaps back to the start). */
    const setKey = useCallback((which: RoomCameraKey) => {
        const what = which === 'start' ? 'The camera start did not save.' : which === 'end' ? 'The camera end did not save.' : 'The camera end did not clear.';
        runEdit(what, () => {
            const r = setRoomCameraKey(which);
            appToast.success(which === 'start' ? 'Camera start set' : which === 'end' ? 'Camera end set' : 'Still shot again', r.words, 'Set viewer');
        });
        if (viewRef.current === 'camera') backToShot();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps -- backToShot reads refs only
    /** previs-2c-steps: K / "Add camera key" — the SAME door as the AD's addCameraKey (addRoomCameraKey: the room's view
     *  now → a middle key at the scrubbed second). */
    const addKey = useCallback(() => {
        runEdit('The camera key did not save.', () => {
            const r = addRoomCameraKey(directAtRef.current());
            appToast.success('Camera key added', r.words, 'Set viewer');
        });
        if (viewRef.current === 'camera') backToShot();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps -- backToShot reads refs only
    const shotKeysRef = useRef({ pickView, setKey, addKey });
    shotKeysRef.current = { pickView, setKey, addKey };
    /** Camera view: a look / walk gesture just ended → the shot camera goes there (putCameraHere: spot + aim + lens + height,
     *  ONE Ctrl+Z step), then the view snaps onto the SAVED camera (what you see = the shot). A refusal = loud + back. */
    cameraGestureRef.current = (p: SetPose) => {
        const sh = shotRef.current, live = liveRef.current;
        if (!sh || !live || viewRef.current !== 'camera' || playRef.current?.playing || p.mode !== 'walk') return;
        let was: SetPose | null = null;
        try { was = shotInRoomPose(sh.sceneId, sh.lineId); } catch { /* no shot camera: putCameraHere says why below */ }
        if (was && Math.hypot(was.position[0] - p.position[0], was.position[1] - p.position[1], was.position[2] - p.position[2]) < 0.01
            && Math.abs(((p.yawDeg - was.yawDeg + 540) % 360) - 180) < 0.5 && was.lensMm === p.lensMm) return; // nothing moved
        runEdit('The camera did not move.', () => { putCameraHere(sh.sceneId, sh.lineId, p); });
        try { live.goTo(shotInRoomPose(sh.sceneId, sh.lineId)); } catch (err) { setShotError(err instanceof Error ? err.message : String(err)); }
    };
    /** The directing box's command rows in the room (Blocking's 2D box gets its own person-menu rows). */
    const roomCommands = [
        { id: 'walk-to', label: 'Walk to…', keywords: ['walk to', 'go to', 'cross to', 'move to', 'end spot'] },
        { id: 'stays-put', label: 'Stays put', keywords: ['stay', 'stays', 'still', 'no walk', 'stop walking'] },
        { id: 'face', label: 'Face…', keywords: ['face', 'turn', 'look at', 'facing'] },
        { id: 'body', label: 'Body…', keywords: ['body', 'height', 'size', 'child', 'tall', 'short'] },
    ];
    const onDirect = (personId: string, cmd: string, atS: number, stepId?: string) => {
        const sh = shotRef.current;
        const name = legend.find((p) => p.id === personId)?.name ?? 'They';
        if (!sh) return;
        if (cmd === 'walk-to') setFloorAsk({ kind: 'walk', id: personId, name, atS });
        else if (cmd === 'face') setFloorAsk({ kind: 'face', id: personId, name, atS });
        else if (cmd === 'stays-put') runEdit(`${name} did not stay put.`, () => { staysPut(sh.sceneId, sh.lineId, personId); });
        else if (cmd === 'body') { pickedRef.current = personId; setPicked(personId); }
        else if (cmd === 'remove-step' && stepId) runEdit('The step was not removed.', () => { removePersonStep(sh.sceneId, sh.lineId, personId, stepId); });
        else if (WALK_SHAPES.some((w) => w.id === cmd)) runEdit('The walk shape did not change.', () => {
            const step = stepId ? personStepsInShot(sh.sceneId, sh.lineId, personId).steps.find((s) => s.id === stepId) : undefined;
            // previs-2c-steps: a walk STEP's own shape; step 1 / no list = today's walk shape door
            if (step?.walkTo && step.atS > 0) changePersonStep(sh.sceneId, sh.lineId, personId, step.id, { walkTo: step.walkTo, walkShape: cmd as WalkShape });
            else setWalkShape(sh.sceneId, sh.lineId, personId, cmd as WalkShape);
        });
    };
    /** previs-2c-steps: a movement picked in the box — on a lane block = change that step; else a step at the scrubbed
     *  second (addPersonStep: at 0 s it changes step 1 = today's Action). ONE Ctrl+Z each. */
    const onDirectMovement = (d: { id: string; atS: number; stepId?: string; block?: boolean }, movementId: string) => {
        const sh = shotRef.current;
        if (!sh) return;
        runEdit('The step did not save.', () => {
            if (d.block && d.stepId) changePersonStep(sh.sceneId, sh.lineId, d.id, d.stepId, { movementId });
            else addPersonStep(sh.sceneId, sh.lineId, d.id, d.atS, { movementId });
        });
    };
    const useAsBackground = () => {
        const sh = shotRef.current;
        if (!sh || bgBusy) return;
        setBgBusy(true);
        useRoomViewAsBackground(sh.sceneId, sh.lineId)
            .then((r) => appToast.success(r.reused ? 'This background was already made' : 'Background made', `${roomShotName(sh.sceneId, sh.lineId)}: ${r.words}`, 'Set viewer'))
            .catch((err: unknown) => appToast.error('The background was not made.', err instanceof Error ? err.message : String(err), 'Set viewer'))
            .finally(() => setBgBusy(false));
    };

    const retry = () => {
        setProblems([]); setFailed(null); setDrawn(new Set()); setSub(undefined); setHave({ pano: false, splat: false });
        setLoading(true); useSetViewer.getState().setError(null); setTries((n) => n + 1);
    };
    const pickMode = (m: SetViewMode) => liveRef.current?.setMode(m);
    const toggleKeys = () => setKeysShown((v) => { saveKeysShown(!v); return !v; });
    const backToStart = () => {
        const entity = useProjectStore.getState().project?.bibleEntities.find((e) => e.id === locationId);
        if (entity && liveRef.current) liveRef.current.goTo({ ...startPose(setFilesOf(entity), lens), mode });
    };
    const take = useCallback(() => {
        if (saving) return;
        setSaving(true);
        takeSetPicture({ location: locationId }).catch((err: unknown) => {
            appToast.error('The set picture was not saved.', err instanceof Error ? err.message : String(err), 'Set viewer');
        }).finally(() => setSaving(false));
    }, [locationId, saving]);

    const cap = (k: string, wide = false) => <kbd className={`set-viewer__cap${wide ? ' set-viewer__cap--wide' : ''}${held.has(k) ? ' is-held' : ''}`}>{k}</kbd>;
    const soft = ready && facingAwayFromMain(readout.yaw);
    return (
        <div ref={rootRef} className="set-viewer" role="dialog" aria-label={`3D set of ${name}`} data-set-viewer={locationId} style={{ top }}>
            <div className="set-viewer__bar">
                <span className="set-viewer__name"><span className="set-viewer__dot" aria-hidden="true" />{name}</span>
                <div className="set-viewer__tabs" role="tablist" aria-label="View">
                    <button type="button" role="tab" aria-selected={mode === '360'} className={`set-viewer__tab${mode === '360' ? ' is-on' : ''}`} disabled={!have.pano} onClick={() => pickMode('360')} data-set-mode="360">360</button>
                    <button type="button" role="tab" aria-selected={mode === 'walk'} className={`set-viewer__tab${mode === 'walk' ? ' is-on' : ''}`} disabled={!have.splat} onClick={() => pickMode('walk')} data-set-mode="walk">Walk in</button>
                </div>
                {shot && (
                    <span className="set-viewer__shot" data-set-shot={shot.lineId}>
                        <button type="button" className="set-viewer__quiet" onClick={() => goShot(shots[at - 1]?.lineId)} disabled={at <= 0} aria-label="Previous shot" title="Previous shot" data-set-shot-prev="">‹</button>
                        <span className="set-viewer__read" data-set-shot-words="">{shots[at]?.name ?? 'This shot'} · {lens}mm · from the Blocking</span>
                        <button type="button" className="set-viewer__quiet" onClick={() => goShot(shots[at + 1]?.lineId)} disabled={at < 0 || at >= shots.length - 1} aria-label="Next shot" title="Next shot" data-set-shot-next="">›</button>
                        {ready && (
                            <PlayBar t={playView?.t ?? 0} lengthS={playView?.lengthS ?? 5} lengthWords={playView?.lengthWords ?? ''} playing={!!playView?.playing}
                                sceneWords={playView?.sceneWords} blocked={playBlock} onPlay={playOrResume} onPause={pausePlay} onScrub={scrubTo} onPlayScene={playScene}
                                onPrint={printShot} previsWords={previsTake?.words} previsHint={previsTake?.changed ?? undefined}
                                onLength={playBlock ? undefined : setLength} warnings={stepWarnings} />
                        )}
                    </span>
                )}
                <span className="set-viewer__grow" />
                <div className="set-viewer__lenses" role="radiogroup" aria-label="Lens" data-set-lenses="">
                    <span className="set-viewer__label">Lens</span>
                    {SET_LENSES.map((l) => (
                        <button key={l.id} type="button" role="radio" aria-checked={lens === l.mm} title={`${l.mm}mm ${lensKind(l.mm)}`}
                            className={`set-viewer__lens${lens === l.mm ? ' is-on' : ''}`} onClick={() => pickLens(l.mm)} data-set-lens={l.mm}>{l.mm}</button>
                    ))}
                    <span className="set-viewer__label">mm</span>
                </div>
                <span className="set-viewer__read" data-set-height="">{readout.height.toFixed(2)} m</span>
                <span className="set-viewer__read">{compassWord(readout.yaw)}</span>
                <span className="set-viewer__grow" />
                <button type="button" className={`set-viewer__quiet${keysShown ? ' is-on' : ''}`} onClick={toggleKeys} aria-pressed={keysShown} title="How to move" aria-label="How to move" data-set-keys-toggle="">?</button>
                {shot ? (
                    <>
                        {/* previs-2b: two ways to move — no third thing (ui/toggle-group) */}
                        <ToggleGroup type="single" size="sm" value={view} onValueChange={(v) => { if (v) pickView(v as ShotView); }} aria-label="How you move" data-set-view={view}>
                            <ToggleGroupItem value="camera" disabled={!ready} title="You ARE the shot's camera: move / look / [ ] and let go = the shot changes (one Ctrl+Z each)" data-set-view-camera="">🎥 Camera view <kbd className="set-viewer__cap">C</kbd></ToggleGroupItem>
                            <ToggleGroupItem value="free" disabled={!ready} title="Walk around without moving the shot's camera — it shows as the slate camera and its frame" data-set-view-free="">👁 Free view <kbd className="set-viewer__cap">V</kbd></ToggleGroupItem>
                        </ToggleGroup>
                        <button type="button" className="set-viewer__quiet" onClick={() => setKey('start')} disabled={!ready} data-set-put-camera="" data-set-key-start=""
                            title="Where you stand + where you look + the lens + the height become this shot's camera START (one Ctrl+Z)">Set start <kbd className="set-viewer__cap">1</kbd></button>
                        <button type="button" className="set-viewer__quiet" onClick={() => setKey('end')} disabled={!ready} data-set-key-end=""
                            title="Where you stand + where you look become where the camera MOVES TO during the shot (one Ctrl+Z)">Set end <kbd className="set-viewer__cap">2</kbd></button>
                        <button type="button" className="set-viewer__quiet" onClick={addKey} disabled={!ready} data-set-key-add=""
                            title="Where you stand + look become a camera key at the scrubbed second — the move passes through it (one Ctrl+Z)">Add camera key <kbd className="set-viewer__cap">K</kbd></button>
                        {hasEnd && <button type="button" className="set-viewer__quiet" onClick={() => setKey('clear-end')} disabled={!ready} data-set-key-clear=""
                            title="A still shot again — the camera stays at its start (one Ctrl+Z)">Clear end</button>}
                        <button type="button" className="set-viewer__quiet" onClick={backToShot} disabled={!ready} data-set-back-to-shot="">Back to the shot</button>
                        <button type="button" className="set-viewer__quiet" onClick={useAsBackground} disabled={!ready || bgBusy} data-set-use-background=""
                            title="Make this shot's background from its camera (the same as Coverage's Make background view)">{bgBusy ? 'Making…' : 'Use as this shot\'s background'}</button>
                    </>
                ) : <button type="button" className="set-viewer__quiet" onClick={backToStart} disabled={!ready}>Back to start</button>}
                <button type="button" className="st-btn set-viewer__take" onClick={take} disabled={!ready || saving || (!have.pano && !have.splat)} data-set-take="">{saving ? 'Saving…' : 'Take picture'}</button>
                <button type="button" className="set-viewer__x" onClick={close} title="Close (Esc)" aria-label="Close">✕</button>
            </div>
            {shot && ready && lanes && (
                <StepLanes lengthS={lanes.lengthS} t={playView?.t ?? 0} names={names} cameraKeys={lanes.cameraKeys}
                    people={lanes.people.map((l) => ({
                        id: l.id, name: l.name, colour: legend.find((x) => x.id === l.id)?.colour ?? '#94a3b8',
                        steps: l.steps.map((st) => ({ id: st.id, atS: st.atS, label: `${movementOf(st.movementId)?.name ?? 'Step'}${st.walkTo ? ' →' : ''}`, fast: l.fast.includes(st.id) })),
                    }))}
                    onScrub={scrubTo}
                    onMoveStep={(pid, sid, t) => runEdit('The step did not move.', () => { movePersonStep(shot.sceneId, shot.lineId, pid, sid, t); })}
                    onStepMenu={(pid, sid, at) => {
                        const st = lanes.people.find((l) => l.id === pid)?.steps.find((x) => x.id === sid);
                        if (st) setDirect({ id: pid, x: at.x, y: at.y, atS: st.atS, stepId: sid, block: true });
                    }}
                    onMoveKey={(kid, t) => runEdit('The camera key did not move.', () => { moveCameraKey(shot.sceneId, shot.lineId, kid, t); })}
                    onRemoveKey={(kid) => runEdit('The camera key was not removed.', () => { removeCameraKey(shot.sceneId, shot.lineId, kid); })} />
            )}
            {shotError && <div className="set-viewer__problems" role="alert" data-set-shot-error="">{shotError}</div>}
            {shot && motionError && <div className="set-viewer__problems" role="alert" data-set-motion-error="">{motionError}</div>}
            {problems.length > 0 && (
                <div className="set-viewer__problems" role="alert">
                    {problems.map((p) => <div key={p}>{p}</div>)}
                </div>
            )}
            <div className="set-viewer__stage" ref={mountRef}>
                <div className="set-viewer__tags" ref={tagsRef} aria-hidden="true" />
                {shot && ready && picked && legend.some((p) => p.id === picked) && (
                    <div className="set-viewer__person" data-set-person-card={picked}>
                        <span className="set-viewer__legend-dot" style={{ background: legend.find((p) => p.id === picked)!.colour }} aria-hidden="true" />
                        <span className="set-viewer__person-name">{legend.find((p) => p.id === picked)!.name}</span>
                        <span className="set-viewer__label">Action</span>
                        <ActionPick sceneId={shot.sceneId} lineId={shot.lineId} personId={picked} />
                        <span className="set-viewer__label">Body</span>
                        <BodyRow personId={picked} />
                    </div>
                )}
                {shot && ready && floorAsk && (
                    <div className="set-viewer__ask" role="status" data-set-floor-ask={floorAsk.kind}>
                        {floorAsk.kind === 'walk' ? `Click the floor where ${floorAsk.name} walks to` : `Click the floor where ${floorAsk.name} looks`} · Esc cancels
                    </div>
                )}
                {shot && ready && direct && (
                    <DirectBox sceneId={shot.sceneId} lineId={shot.lineId} personId={direct.id} at={{ x: direct.x, y: direct.y }}
                        commands={direct.shape ? WALK_SHAPES.map((w) => ({ id: w.id, label: w.label, group: 'walk shape' }))
                            : direct.block ? (direct.atS > 0 ? [{ id: 'remove-step', label: 'Remove', group: 'this step', keywords: ['remove', 'delete'] }] : []) : roomCommands}
                        movements={!direct.shape} placeholder={direct.shape ? 'Walk shape… (straight, curve, zigzag)' : direct.block ? 'Change this step… (sit, walk, eat)' : undefined}
                        nowId={direct.block && direct.stepId ? personStepsInShot(shot.sceneId, shot.lineId, direct.id).steps.find((x) => x.id === direct.stepId)?.movementId : undefined}
                        onMovement={(mid) => onDirectMovement(direct, mid)}
                        onCommand={(cmd) => onDirect(direct.id, cmd, direct.atS, direct.stepId)} onClose={() => setDirect(null)} />
                )}
                {!ready && <div className="set-viewer__wait" data-set-wait=""><HorseLoading line={ROOM_LOADING_WORDS} sub={failed ? undefined : sub} error={failed} onRetry={retry} /></div>}
                {keysShown && ready && (
                    <div className="set-viewer__guide" data-set-guide={mode}>
                        {mode === 'walk' ? (
                            <>
                                <div className="set-viewer__row"><span className="set-viewer__wasd">{cap('W')}<span>{cap('A')}{cap('S')}{cap('D')}</span></span><span>move</span></div>
                                <div className="set-viewer__row">{cap('E')}{cap('Q')}<span>up / down</span></div>
                                <div className="set-viewer__row">{cap('Shift', true)}<span>faster</span></div>
                                <div className="set-viewer__row"><kbd className="set-viewer__cap set-viewer__cap--wide">Drag</kbd><span>look</span></div>
                                <div className="set-viewer__row">{cap('[')}{cap(']')}<span>lens</span></div>
                                <div className="set-viewer__row">{cap('Esc', true)}<span>close</span></div>
                                {shot && <div className="set-viewer__row" data-set-key-views="">{cap('C')}{cap('V')}<span>{view === 'camera' ? 'you are the camera · V = free view' : 'free view · C = be the camera'}</span></div>}
                                {shot && <div className="set-viewer__row" data-set-key-keys="">{cap('1')}{cap('2')}<span>camera start / end here</span></div>}
                                {shot && <div className="set-viewer__row"><kbd className="set-viewer__cap set-viewer__cap--wide">Drag a person</kbd><span>move · R = turn</span></div>}
                                {shot && <div className="set-viewer__row" data-set-key-direct=""><kbd className="set-viewer__cap set-viewer__cap--wide">Right-click a person</kbd><span>direct them</span></div>}
                                {shot && <div className="set-viewer__row">{cap('Tab', true)}<span>{names ? 'hide names' : 'show names'}</span></div>}
                                {shot && <div className="set-viewer__row" data-set-key-play="">{cap('Space', true)}<span>play / pause</span></div>}
                                {shot && <div className="set-viewer__row" data-set-key-home="">{cap('Home', true)}<span>back to the start</span></div>}
                                {shot && (
                                    <div className="set-viewer__legend" data-set-legend="">
                                        {legend.map((p) => (
                                            <button key={p.id} type="button" className="set-viewer__legend-row" onClick={() => flash(p.id)} title={`Show ${p.name} in the room`} data-set-legend-person={p.id}>
                                                <span className="set-viewer__legend-dot" style={{ background: p.colour }} aria-hidden="true" /><LegendFace mediaKey={p.face} />{p.name}
                                            </button>
                                        ))}
                                        <span className="set-viewer__legend-row is-camera" data-set-legend-camera=""><span aria-hidden="true">▣</span>camera</span>
                                    </div>
                                )}
                                <div className="set-viewer__note">Walls are not solid yet.</div>
                                {shot && occluder === false && <div className="set-viewer__note" data-set-occluder="off">The room shape did not load — stand-ins show through walls.</div>}
                            </>
                        ) : (
                            <div className="set-viewer__row"><span>Drag to look around</span><span className="set-viewer__sep">·</span>{cap('[')}{cap(']')}<span>lens</span></div>
                        )}
                        {soft && <div className="set-viewer__note" data-set-soft="">{SOFT_SIDE_WORDS}</div>}
                    </div>
                )}
            </div>
        </div>
    );
}
