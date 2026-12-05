/* ═══════════════════════════════════════════════════════════════
   set-viewer (owner go 2026-11-29) — a location's own 3D set viewer: the actions. ONE function per action, TWO doors:
     openLocationSetViewer   the ready line's "Open the set" (bible/LocationSetLine) AND the AD's openLocationSet
     takeSetPicture          the viewer's "Take picture" AND the AD's takeSetPicture (a given position / direction / lens)

   The viewer reads only OUR saved files (lib/set3d/set-files.ts setFilesOf — splat, 360°, room shape): never a World
   Labs link or key. A picture is drawn by the OPEN viewer (its door in stores/set-viewer-store.ts), at the project's
   frame shape (setPictureSize), saved with putMediaToBin + MediaKey.bibleSetPicture, tagged to the location, its camera
   pose kept in the Bin item's lineage.recipe.params.pose (SetPictureMeta — the floor plan job places a camera from it),
   and added to the location's reference pictures (media.locationRefs, max 5 — a full list is SAID, the picture stays
   in the Bin). Free: no AI, no key. Loud: every failure is thrown in plain words.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useSetViewer, type SetViewerDoor } from '@/stores/set-viewer-store';
import { checkPose, setFilesOf, setPictureMeta, setPictureSize, setPoseWords, type SetFiles, type SetPictureMeta, type SetPose } from '@/lib/set3d/set-files';
import { locationIdOf } from './location-set-actions';

/** Location Reference Photos cap (schema BibleEntity.media.locationRefs: "max 5"). */
export const MAX_SET_REFS = 5;
/** How long a door waits for the viewer to draw its files. */
export const SET_VIEWER_WAIT_MS = 90_000;

function locationOf(locationId: string) {
    const loc = useProjectStore.getState().project?.bibleEntities.find((e) => e.id === locationId && e.type === 'location');
    if (!loc) throw new Error('That location is not in the Story Bible any more.');
    return loc;
}

/** The saved files of a location (by id or name). Throws when it has none. */
export function locationSetFiles(location: string): SetFiles {
    return setFilesOf(locationOf(locationIdOf(location)));
}

/** Open the set viewer on a location (by id or name). Throws in plain words when it has no set saved. */
export function openLocationSetViewer(location: string): SetFiles {
    const files = locationSetFiles(location);
    useSetViewer.getState().open(files.locationId);
    return files;
}

/** The open viewer's door once it has drawn this location's files; rejects with the viewer's red line, on close or timeout. */
export function waitForSetViewer(locationId: string, timeoutMs = SET_VIEWER_WAIT_MS): Promise<SetViewerDoor> {
    return new Promise((resolve, reject) => {
        let stop = () => {};
        const check = (s = useSetViewer.getState()) => {
            if (s.locationId !== locationId) { stop(); reject(new Error('The set viewer was closed before it finished opening.')); return; }
            if (s.error) { stop(); reject(new Error(s.error)); return; }
            if (s.door?.locationId === locationId) { stop(); resolve(s.door); }
        };
        const unsub = useSetViewer.subscribe((s) => check(s));
        const timer = setTimeout(() => { stop(); reject(new Error('The 3D set took too long to open in the viewer — nothing was taken.')); }, timeoutMs);
        stop = () => { unsub(); clearTimeout(timer); };
        check();
    });
}

export interface SetPictureResult {
    mediaKey: string;
    binAssetId: string;
    meta: SetPictureMeta;
    /** true = added to the location's reference pictures; false = the list was full (picture in the Bin only). */
    onRefs: boolean;
    words: string;
}

/** Take a picture in a location's set. No `pose` = the viewer's camera right now (the button); a pose = the camera
 *  goes there first (the AD). Opens the viewer when it isn't open on this location. */
export async function takeSetPicture(args: { location: string; pose?: SetPose }): Promise<SetPictureResult> {
    const files = locationSetFiles(args.location);
    const project = useProjectStore.getState().project;
    if (!project) throw new Error('No project open.');
    if (useSetViewer.getState().locationId !== files.locationId) useSetViewer.getState().open(files.locationId);
    const door = useSetViewer.getState().door?.locationId === files.locationId ? useSetViewer.getState().door! : await waitForSetViewer(files.locationId);
    const pose = args.pose ?? door.pose();
    checkPose(files, pose);
    if (args.pose) door.goTo(pose);
    const size = setPictureSize(project.outputAspect);
    const blob = await door.renderPicture(pose, size.width, size.height);
    if (!blob?.size) throw new Error('The set viewer gave back an empty picture — nothing was saved.');

    const meta = setPictureMeta(files, pose, size);
    const { MediaKey } = await import('@/lib/schema');
    const { putMediaToBin } = await import('@/lib/bin-media');
    const { plainPlaceName } = await import('@/lib/coverage/scene-location');
    const takeId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const mediaKey = MediaKey.bibleSetPicture(project.id, files.locationId, takeId);
    const poseWords = setPoseWords(pose);
    const binAssetId = await putMediaToBin(blob, {
        mediaKey, type: 'bible', entityId: files.locationId,
        label: `${files.name} — set picture (${poseWords})`,
        tags: [plainPlaceName(files.name), '3d-set', 'set-picture'],
        lineage: {
            modifier: 'set-viewer',
            recipeLine: `Taken inside the 3D set of ${files.name} · ${pose.mode === 'walk' ? 'Walk in' : '360'} · ${poseWords}`,
            recipe: { tool: 'set-viewer', params: { pose: meta }, engine: 'the saved 3D set files', timestamp: Date.now() },
        },
    });

    // The location's reference pictures (by id; read fresh — the Bin save may have changed the project).
    const loc = locationOf(files.locationId);
    const refs = loc.media?.locationRefs ?? [];
    const onRefs = refs.length < MAX_SET_REFS;
    if (onRefs) useProjectStore.getState().updateBibleEntity(loc.id, { media: { ...(loc.media ?? {}), locationRefs: [...refs, mediaKey] } });
    if (onRefs && !locationOf(files.locationId).media?.locationRefs?.includes(mediaKey)) {
        throw new Error(`The picture is in the Bin, but it did not land on ${files.name}'s reference pictures.`);
    }
    const words = `Took a picture in ${files.name}'s 3D set (${poseWords}, ${size.width}×${size.height}) — in the Bin`
        + (onRefs ? ` and on ${files.name}'s reference pictures.` : `. ${files.name} already has ${MAX_SET_REFS} reference pictures, so it was not added there.`);
    try {
        const { appToast } = await import('@/hooks/use-app-toast');
        appToast.success('Set picture saved', words, 'Set viewer');
    } catch (err) {
        // The picture IS saved (above); a toast that can't show is said in the console, never hides the result.
        console.warn('[set-viewer] toast could not show:', err);
    }
    return { mediaKey, binAssetId, meta, onRefs, words };
}
