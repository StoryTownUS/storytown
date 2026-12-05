/* ═══════════════════════════════════════════════════════════════
   t_fecded87 → t_673ac818 — the shot BACKGROUND (what the lens sees behind the subject): the actions. ONE set of
   functions, TWO doors: the shot card's "Make background crop" button (CameraCard / BackgroundCropStrip) and the
   AD (makeShotBackgroundCrop / readShotBackgroundCrop in ad-coverage-tools.ts) call these same ones.

     backgroundCropContext   values in hand → the scene's location + its 3D set + the shot's lens + angle (pure)
     readShotBackgroundCrop  THE background for a shot's first / last frame + the made image if it is still current.
                             Changes nothing.
     makeShotBackgroundCrop  RENDERS the location's ready 3D set through the shot's camera (set-view.ts setCameraFor
                             → injected RenderSetView, default lib/set3d/render-set-view.ts) → putMediaToBin
                             (MediaKey.shotBackground, one key per shot + pose = the cache) → saved on the shot
                             (`from: 'set'`). Same camera / lens / set again = the saved one, nothing re-made. The view is
                             FREE; t_7cb3e3af then runs ONE image-model clean pass (cleanPlateWithImageModel = the image
                             tool's makePicture request, user's keys, usage counted) → the cleaned plate is THE
                             background, the raw kept as rawMediaKey. A failed clean keeps the raw + says so (cleanNote).

   Owner 10-31: the 4 side pictures are retired — there is NO side-picture cut any more. No set → loud
   "Build the 3D set for <location> first." (thrown; nothing saved). Every save is read back.
   The math is lib/coverage/background-crop.ts + set-view.ts (PURE).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { MediaKey, type BibleEntity, type Project } from '@/lib/schema';
import { putMediaToBin } from '@/lib/bin-media';
import type { SceneCoverage } from '@/lib/coverage/model';
import {
    CROP_IMAGE_H, CROP_IMAGE_W, cropForShot, cropPose, cropWords, currentBackgroundCrop, shortHash,
    type CropContext, type CropFrame, type ShotBackgroundCrop,
} from '@/lib/coverage/background-crop';
import { withFocus } from '@/lib/coverage/prompt-bridge';
import { sceneLocationId } from '@/lib/coverage/scene-location';
import { headHeightM, personBody } from '@/lib/set3d/bodies';
import { sharpZoneForPlan, viewSharpness, type ViewSharpness } from '@/lib/set3d/sharp-zone';
import type { SavedBackgroundCrop } from '@/lib/coverage/model';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import { setCameraFor, type RenderSetView } from '@/lib/coverage/set-view';
import { renderSetViewInBrowser } from '@/lib/set3d/render-set-view';
import { readSceneCoverage } from './coverage-actions';
import {
    aspectRatioOf, cleanedWords, cleanFailedWords, cleanPlatePrompt, cleanPlateResolution, periodOf, placeNameOf,
} from '@/lib/coverage/clean-plate';

function project(): Project {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

/** The scene's location + its 3D set + the shot's lens and angle, from values in hand (the page renders from props). */
export function backgroundCropContext(
    p: Pick<Project, 'scenes' | 'shotRows' | 'bibleEntities'>, cov: SceneCoverage, lineId: string,
): CropContext {
    const scene = p.scenes.find((s) => s.id === cov.sceneId);
    const locId = scene ? sceneLocationId(scene, p.shotRows, p.bibleEntities) : null;
    const loc: BibleEntity | undefined = locId ? p.bibleEntities.find((e) => e.id === locId) : undefined;
    const line = cov.lines.find((l) => l.id === lineId);
    const shot = line?.shotId ? p.shotRows.find((r) => r.id === line.shotId) : undefined;
    return {
        ...(loc ? { locationId: loc.id, locationName: loc.name } : {}),
        ...(loc?.set3d ? { set3d: loc.set3d } : {}),
        ...(loc?.media?.worldRef ? { worldRef: loc.media.worldRef } : {}),
        cameraAngle: shot?.cameraAngle ?? null,
        lens: shot?.focalLength ?? null,
        cameraHeightM: shot?.cameraHeightM ?? null,
        subjectHeadM: subjectHeadOf(p, cov, line?.setupId),
    };
}

/** previs-2b: the head height of the person the shot's camera is on (its first subject, bodies personBody), or null.
 *  ponytail: the FIRST subject only — a two-shot of a child and an adult aims at whoever is listed first. */
function subjectHeadOf(p: Pick<Project, 'bibleEntities'>, cov: SceneCoverage, setupId: string | undefined): number | null {
    // ponytail: the people's saved spots, not the move's first frame
    const id = withFocus(cov, null, p.bibleEntities).setups.find((s) => s.id === setupId)?.subjectIds?.[0];
    if (!id) return null;
    const e = p.bibleEntities.find((x) => x.id === id);
    return e ? headHeightM(personBody(e)) : null;
}

export interface ShotBackgroundCropView {
    crop: ShotBackgroundCrop;
    /** "3D set view (35mm)" */
    words: string;
    /** The made image, if it was made for the camera / lens / set as they are now. */
    made: SavedBackgroundCrop | null;
    /** The location's 3D set as saved (the maker needs its scale + floor + room). */
    set3d?: LocationSet3D;
    /** t_6b49b1b5: this frame's camera vs the 3D set's sharp area (only when the plan is the set's room). */
    sharp?: ViewSharpness;
    /** t_7cb3e3af: "Clean-up didn't run: <reason>. Using the raw 3D set view." when the made crop's clean pass failed. */
    cleanNote?: string;
}

/** t_6b49b1b5: 'good' | 'soft' for one frame of a shot (null = no sharp area: no ready set / plan not the set room).
 *  The subject = where the camera aims. Same rule as the auto camera placer (viewSharpness). */
export function shotSharpness(ctx: Pick<CropContext, 'set3d' | 'locationId'>, cov: SceneCoverage, lineId: string, frame: CropFrame): ViewSharpness | null {
    const zone = sharpZoneForPlan(cov.floorPlan, ctx.set3d, ctx.locationId);
    if (!zone) return null;
    const { pose } = cropPose(cov, lineId, frame);
    return viewSharpness(zone, pose, pose.aim);
}

/** The background from values in hand (shot card, Blocking diagram). `cov` = coverage AS SHOWN. */
export function backgroundCropFor(
    p: Pick<Project, 'scenes' | 'shotRows' | 'bibleEntities'>, cov: SceneCoverage, lineId: string, frame: CropFrame,
): ShotBackgroundCropView {
    const ctx = backgroundCropContext(p, cov, lineId);
    const crop = cropForShot(cov, lineId, frame, ctx);
    const sharp = shotSharpness(ctx, cov, lineId, frame); // cropForShot above already threw on a bad shot id
    const made = currentBackgroundCrop(cov, crop);
    const words = made?.cleaned ? cleanedWords(cropWords(crop)) : cropWords(crop);
    return { crop, words, made, ...(made?.cleanError ? { cleanNote: cleanFailedWords(made.cleanError) } : {}), ...(ctx.set3d ? { set3d: ctx.set3d } : {}), ...(sharp ? { sharp } : {}) };
}

function covOf(sceneId: string): SceneCoverage {
    const c = readSceneCoverage(sceneId);
    if (!c) throw new Error('This scene has no coverage yet — open it in Coverage first.');
    return c;
}

function frameArg(frame: unknown): CropFrame {
    const f = String(frame ?? 'start').trim().toLowerCase();
    if (f === 'start' || f === 'first' || f === 'first frame') return 'start';
    if (f === 'end' || f === 'last' || f === 'last frame') return 'end';
    throw new Error(`"${String(frame)}" is not a frame. Say the first frame or the last frame.`);
}

/** THE background of one shot's first / last frame. Changes nothing. */
export function readShotBackgroundCrop(sceneId: string, lineId: string, frame: unknown = 'start'): ShotBackgroundCropView {
    return backgroundCropFor(project(), covOf(sceneId), lineId, frameArg(frame));
}

/** t_e80f0915: `fresh` = remake — skip the same-pose reuse, render again and replace the stored cut (same key).
 *  t_7cb3e3af: `cleanPlate` = the clean-pass call (default: the image tool's own Studio Bridge request). */
export interface MakeBackgroundOptions { fresh?: boolean; cleanPlate?: CleanPlateCall }

/** t_7cb3e3af: what the clean pass is asked for (the raw view is the ONLY image). */
export interface CleanPlateRequest {
    prompt: string;
    image: Blob;
    /** The raw view's own shape ("3:2"). */
    aspectRatio: string;
    /** The raw view's size — the cleaned plate must never come back smaller. */
    width: number;
    height: number;
}
export type CleanPlateCall = (req: CleanPlateRequest) => Promise<Blob>;

/** Only 3D set views are cleaned (their words say "3D set"); any other crop is left as it is. */
export function shouldCleanPlate(words: string): boolean {
    return /\b3D set\b/.test(String(words ?? ''));
}

async function blobToDataUrl(blob: Blob): Promise<string> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${blob.type || 'image/png'};base64,${btoa(bin)}`;
}

/**
 * THE clean pass: the image tool's own request (lib/image-make `makePicture` → /api/studio-bridge, the picked image
 * engine = the Storyboard's, the user's keys, usage counted) with the raw view as the only image, the raw view's
 * shape and the LARGEST size the picked model offers (never smaller than the raw view). Throws in plain words.
 */
export async function cleanPlateWithImageModel(req: CleanPlateRequest): Promise<Blob> {
    const { makePicture, pickedImageEngine } = await import('@/lib/image-make');
    const engine = pickedImageEngine('text-to-image');
    const resolution = cleanPlateResolution(engine?.maxRes, req.width, req.height);
    const { url, data } = await makePicture({
        capability: 'text-to-image', prompt: req.prompt, engine,
        references: [{ type: 'reference', label: 'the 3D set view', dataUrl: await blobToDataUrl(req.image) }],
        aspectRatio: req.aspectRatio, resolution,
    });
    const sent = (data.metadata as { sent?: { imageCount?: number; provider?: string } } | undefined)?.sent;
    if (sent && (sent.imageCount ?? 0) < 1) throw new Error(`${sent.provider || 'the picked picture model'} did not take the 3D set view — pick a model that takes a picture (e.g. Nano Banana)`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`the cleaned picture could not be downloaded (${res.status})`);
    const blob = await res.blob();
    if (!blob.size) throw new Error('the picture model sent back an empty picture');
    // In the browser, check the size: a plate smaller than the raw view is refused (loud), never used.
    if (typeof createImageBitmap === 'function') {
        const bmp = await createImageBitmap(blob);
        const { width, height } = bmp; bmp.close?.();
        if (width < req.width || height < req.height) throw new Error(`the cleaned picture came back smaller (${width} × ${height}) than the 3D set view (${req.width} × ${req.height})`);
    }
    return blob;
}

/** The clean-plate words for the location: its Bible name (sign words) + a period only if its Bible text says one. */
function cleanPromptFor(locationId: string): string {
    const loc = project().bibleEntities.find((e) => e.id === locationId);
    const name = placeNameOf(loc?.name ?? '');
    const period = loc ? periodOf([loc.description, loc.architecturalStyle, loc.atmosphere]) : null;
    return cleanPlatePrompt({ placeName: name, ...(period ? { period } : {}) });
}

/**
 * Make (or reuse) the background for one shot's first / last frame: the location's 3D set seen through the shot's
 * camera → one picture in the Bin → saved on the shot. Throws in plain words (nothing saved) when there is no set,
 * it is still building, or the scene's plan is not the set's room, or the render came out blank. FREE — no model is
 * called for the view itself. `{ fresh: true }` (remake / redo) renders again even when a cut exists for this pose.
 * t_7cb3e3af: a 3D set view then gets ONE clean pass (cleanPlateWithImageModel — the image tool's request, costly):
 * the cleaned plate becomes `mediaKey`, the raw stays as `rawMediaKey`. A failed clean keeps the raw + `cleanNote`.
 */
export async function makeShotBackgroundCrop(
    sceneId: string, lineId: string, frame: unknown = 'start', renderSet: RenderSetView = renderSetViewInBrowser,
    opts: MakeBackgroundOptions = {},
): Promise<ShotBackgroundCropView & { reused: boolean }> {
    const f = frameArg(frame);
    const view = readShotBackgroundCrop(sceneId, lineId, f);
    if (view.made && !opts.fresh) return { ...view, reused: true };
    if (view.crop.missing.length) throw new Error(view.crop.missing.join(' '));
    if (!view.set3d || !view.crop.worldRef || !view.crop.locationId) throw new Error('The 3D set is missing its file — build the 3D set again in the Story Bible.');
    const camera = setCameraFor(view.crop, covOf(sceneId).floorPlan, view.set3d, view.crop.locationId);
    const blob = await renderSet({ worldRef: view.crop.worldRef, set: view.set3d, camera, width: CROP_IMAGE_W, height: CROP_IMAGE_H });
    const p = project();
    const mediaKey = MediaKey.shotBackground(p.id, sceneId, lineId, f, shortHash(view.crop.poseKey));
    const line = covOf(sceneId).lines.find((l) => l.id === lineId);
    const frameWord = f === 'start' ? 'first' : 'last';
    await putMediaToBin(blob, {
        mediaKey, type: 'shot', label: `Background — ${view.words}, ${frameWord} frame`,
        ...(line?.shotId ? { shotRowId: line.shotId } : {}), tags: ['background', 'set'],
    });
    // t_7cb3e3af: ONE clean pass on the raw set view → the cleaned plate is THE background; the raw is kept.
    // A failure keeps the raw view and says so (saved on the crop → the card, the toast, the AD). Never silent.
    let saved: SavedBackgroundCrop = { poseKey: view.crop.poseKey, mediaKey, words: view.words, from: 'set' };
    if (shouldCleanPlate(view.words)) {
        const clean = opts.cleanPlate ?? cleanPlateWithImageModel;
        try {
            const cleanedBlob = await clean({
                prompt: cleanPromptFor(view.crop.locationId), image: blob,
                aspectRatio: aspectRatioOf(CROP_IMAGE_W, CROP_IMAGE_H), width: CROP_IMAGE_W, height: CROP_IMAGE_H,
            });
            const cleanKey = MediaKey.shotBackground(p.id, sceneId, lineId, f, `${shortHash(view.crop.poseKey)}-clean`);
            const words = cleanedWords(view.words);
            await putMediaToBin(cleanedBlob, {
                mediaKey: cleanKey, type: 'shot', label: `Background — ${words}, ${frameWord} frame`,
                ...(line?.shotId ? { shotRowId: line.shotId } : {}), tags: ['background', 'set', 'cleaned'],
            });
            saved = { ...saved, mediaKey: cleanKey, rawMediaKey: mediaKey, words, cleaned: true };
        } catch (err) {
            const reason = err instanceof Error ? err.message : String(err);
            console.warn('[Coverage] clean plate failed:', reason);
            saved = { ...saved, rawMediaKey: mediaKey, cleanError: reason };
        }
    }
    useProjectStore.getState().setCoverageBackgroundCrop(sceneId, lineId, f, saved);
    const after = readShotBackgroundCrop(sceneId, lineId, f);
    if (after.made?.mediaKey !== saved.mediaKey) throw new Error('The background was saved to the Bin but did not land on its shot.');
    return { ...after, reused: false };
}
