/* ═══════════════════════════════════════════════════════════════
   Shot Picture Edit — fix ONE part of a storyboard shot picture
   ───────────────────────────────────────────────────────────────
   Owner (2026-10-30): "if it is a target section of the image it is
   not a redo, it is an edit… a different tool, and he needs to draw
   the section he wants the changes in" — the owner

   This is Part A: the library function + tests only. Part B (a later card)
   adds the AD tool and storyboard button wiring.

   Pattern: box → engine (Part F: the Image tool's edit-by-instruction engine,
   Nano Banana Pro by default; a mask model only when picked for Inpaint or no
   edit engine) → makePicture → paste back ONLY the box (soft edge) → save with
   recipe (engine that answered, exact prompt, box) → recheck. Old takes KEPT.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { MediaKey } from '@/lib/schema';
import { putMediaToBin } from '@/lib/bin-media';
import { getMedia } from '@/lib/media-store';
import { setCachedMediaUrl } from '@/lib/media-url-cache';
import { makePicture, pickedImageEngine } from '@/lib/image-make';
import { pictureCell } from '@/lib/image-tools/picture-cell';
import { maskEngine, parseBox, boxToPixels, snapRatio, type MaskBox } from '@/lib/coverage/mask-box';
import { getEditorProviderOptions } from '@/components/image-editor-providers';
import { checkShotContinuity, locateInShotPicture, checkPictureFix } from '@/lib/assistant-director/ad-continuity';
import { useImageEngine } from '@/stores/image-engine-store';
import { takeModelFromResponse, type TakeModelRecord } from '@/lib/shot-take-model';
import type { EditorProviderOption } from '@/components/image-editor-providers';

/* ═══════════════════════════════════════════════════════════════
   Set Current Take — pick which take is the active one
   ───────────────────────────────────────────────────────────────
   ONE function, TWO doors: (1) card version thumbnail click,
   (2) AD tool setShotTake. Writes the shot row's media.imageRef
   to the chosen take's ref. Identity by ref (never array position).
   Loud errors — throws with the list of takes that exist.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Sets the current take for a storyboard shot.
 * @param shotId - The shot row id (from project.shotRows)
 * @param take - Either a media ref (shot-img:...) OR a take label/letter ("B", "Take B")
 * @returns The ref that was set as current
 * @throws Plain error if shot not found or take not found (names existing takes)
 */
export function setShotCurrentTake(shotId: string, take: string): string {
    const pStore = useProjectStore.getState();
    const project = pStore.project;
    if (!project) throw new Error('No project — open or create one first.');

    const shotRow = project.shotRows.find((r) => r.id === shotId);
    if (!shotRow) throw new Error(`Shot "${shotId}" not found.`);

    const media = shotRow.media;
    if (!media?.imageVersions || media.imageVersions.length === 0) {
        throw new Error(`Shot "${shotId}" has no takes — make a picture first.`);
    }

    const targetRef = resolveShotTakeRef(media, take);

    // Write the new current take ref. A hidden take that is picked comes back (TAKES RULE).
    pStore.updateShotRow(shotId, {
        media: {
            ...media,
            imageRef: targetRef,
            ...(media.hiddenImageTakes ? { hiddenImageTakes: media.hiddenImageTakes.filter((r) => r !== targetRef) } : {}),
        },
    });

    console.log(`[shot-picture-edit] ✅ Set shot "${shotId}" current take to "${targetRef}"`);
    return targetRef;
}

/* ═══════════════════════════════════════════════════════════════
   Keep Selected — TAKES RULE (owner 2026-11-08)
   "a picture or clip that existed is NEVER thrown away — it is an older take."
   Makes one take current and HIDES every other take (media.hiddenImageTakes, by ref).
   Nothing leaves imageVersions / imageVersionMeta / the media vault. Bring one back
   with setShotCurrentTake (card "Older takes" click, AD setShotTake).
   ═══════════════════════════════════════════════════════════════ */

/** The takes a shot hides from its card (only refs that are still real takes). */
export function hiddenShotTakes(media: { imageVersions?: string[]; hiddenImageTakes?: string[] } | undefined): string[] {
    const versions = media?.imageVersions ?? [];
    return (media?.hiddenImageTakes ?? []).filter((r) => versions.includes(r));
}

/**
 * Keep one take: it becomes current, every OTHER take is hidden (never deleted).
 * @returns the kept ref and the refs now hidden
 * @throws plain error if no project / shot / takes, or the take is unknown
 */
export function keepShotTake(shotId: string, take: string): { kept: string; hidden: string[] } {
    const pStore = useProjectStore.getState();
    const project = pStore.project;
    if (!project) throw new Error('No project — open or create one first.');
    const shotRow = project.shotRows.find((r) => r.id === shotId);
    if (!shotRow) throw new Error(`Shot "${shotId}" not found.`);
    const media = shotRow.media;
    if (!media?.imageVersions || media.imageVersions.length === 0) {
        throw new Error(`Shot "${shotId}" has no takes — make a picture first.`);
    }
    const kept = resolveShotTakeRef(media, take);
    const hidden = media.imageVersions.filter((r) => r !== kept);
    pStore.updateShotRow(shotId, {
        media: { ...media, imageRef: kept, hiddenImageTakes: hidden },
    });
    console.log(`[shot-picture-edit] ✅ Kept take "${kept}" on shot "${shotId}"; ${hidden.length} older take(s) hidden, none deleted`);
    return { kept, hidden };
}

/**
 * A take of a shot by ref, letter ("B") or label ("Take B", "Take C (edited)") → its ref.
 * THE one take look-up: setShotCurrentTake (AD setShotTake) and composeShotPicture both call it.
 * Throws a plain error naming the takes that exist when nothing matches.
 */
export function resolveShotTakeRef(
    media: { imageVersions?: string[]; imageVersionMeta?: Array<{ ref: string; label?: string }> },
    take: string,
): string {
    const versions = media.imageVersions ?? [];
    if (versions.length === 0) throw new Error('That shot has no takes — make a picture first.');
    // Match by ref directly, or by label/letter
    let targetRef: string | undefined;

    // Direct ref match
    if (take.includes(':')) {
        if (versions.includes(take)) {
            targetRef = take;
        }
    }

    // Match by label (e.g., "B", "Take B", "Take A (edited)")
    // Problem 1 fix: parse the take LETTER from labels like "Take C (edited)"
    if (!targetRef && media.imageVersionMeta) {
        // Parse the input: accept "B", "b", "Take B", "take b", etc.
        const inputMatch = take.match(/^(?:take\s*)?([a-z])$/i);
        const inputLetter = inputMatch ? inputMatch[1].toLowerCase() : null;
        
        for (const meta of media.imageVersionMeta) {
            const metaLabel = meta.label || '';
            // Exact full-label match first (case-insensitive)
            if (metaLabel.toLowerCase() === take.toLowerCase()) {
                targetRef = meta.ref;
                break;
            }
            // If input is just a letter, match by letter extracted from label
            if (inputLetter) {
                const labelMatch = metaLabel.match(/^take\s+([a-z])\b/i);
                if (labelMatch && labelMatch[1].toLowerCase() === inputLetter) {
                    targetRef = meta.ref;
                    break;
                }
            }
        }
    }

    if (!targetRef) {
        // Build list of available takes for the error message
        const takeLabels = media.imageVersionMeta
            ? media.imageVersionMeta.map((m) => m.label || 'unknown')
            : versions.map((_, i) => `Take ${String.fromCharCode(65 + i)}`);
        const takeList = takeLabels.join(', ');
        throw new Error(`Shot has ${takeList}; no take matching "${take}".`);
    }
    return targetRef;
}

/**
 * Finds the take ref whose looked-up URL equals the clicked URL.
 * Identity by URL, not array position - handles cases where imageHistory
 * and imageVersions have different orders or missing entries.
 * @param versions - Array of media refs (shotRow.media.imageVersions)
 * @param url - The clicked URL from state.imageHistory[versionIndex].url
 * @param lookup - Function to get URL from a ref (e.g., getCachedMediaUrl)
 * @returns The matching ref, or undefined if no match
 */
export function findTakeRefByUrl(
    versions: string[],
    url: string,
    lookup: (ref: string) => string | undefined
): string | undefined {
    for (const ref of versions) {
        const refUrl = lookup(ref);
        if (refUrl === url) {
            return ref;
        }
        // Also accept cdnUrl equality if present (future-proofing)
        // This would require access to imageVersionMeta for cdnUrl field
    }
    return undefined;
}

/* ─── Helper: blob → data URL (pure, no DOM) ─────────────────── */
async function blobToDataUrl(blob: Blob): Promise<string> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${blob.type || 'image/jpeg'};base64,${btoa(bin)}`;
}

/* ─── Helper: mask rect from box (pure maths, testable) ──────── */
export function maskRect(box: MaskBox, w: number, h: number): { x: number; y: number; w: number; h: number } {
    return boxToPixels(box, w, h);
}

/* ─── Save a new take (versioned, old kept) ──────────────────── */
/** What made an edited take — saved on its imageVersionMeta like every other take's recipe (t_489e743b). */
export interface EditedTakeRecipe extends TakeModelRecord {
    /** Provider id that ANSWERED (from the bridge response), else the one we asked. */
    provider?: string;
    /** The exact prompt sent to the picture model. */
    prompt?: string;
    box?: MaskBox;
    editPath?: FixEnginePath;
    /** Compose takes (Job 12): the saved layers doc key + size + the steps that made it. */
    compose?: { docKey: string; layerCount: number; width: number; height: number; steps?: unknown[] };
    /** Local Crop / Adjust steps (Job 20, AD composeShotPicture) + the size they left. */
    local?: { steps: unknown[]; width: number; height: number };
}

export async function saveShotPictureTake(shotId: string, blob: Blob, how: 'edited' | string, recipe?: EditedTakeRecipe): Promise<string> {
    const pStore = useProjectStore.getState();
    const project = pStore.project;
    if (!project) throw new Error('No project — open or create one first.');

    const shotRow = project.shotRows.find((r) => r.id === shotId);
    if (!shotRow) throw new Error(`Shot "${shotId}" not found.`);

    const takeId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const mediaKey = MediaKey.shotImageVersion(project.id, shotId, takeId);

    const existingVersions = shotRow.media?.imageVersions ?? [];
    const takeNum = existingVersions.length + 1;
    const label = `Take ${String.fromCharCode(64 + takeNum)} (${how})`;

    // Compose takes (Job 12): the take carries the same Compose recipe a Layers-panel flatten does
    // (composeRecipePatch → options.composeDocKey) on its Bin lineage, so the editor can reopen the layers.
    let lineage: Parameters<typeof putMediaToBin>[1]['lineage'];
    if (recipe?.compose) {
        const { composeRecipePatch } = await import('@/lib/compose-reopen');
        const { IMAGE_RECIPE_VERSION, recipeLine, sanitizeRecipe } = await import('@/lib/image-recipe');
        const c = recipe.compose;
        const full = sanitizeRecipe({
            v: IMAGE_RECIPE_VERSION, app: 'storytown', createdAt: Date.now(),
            ...composeRecipePatch({ docKey: c.docKey, layers: c.layerCount, width: c.width, height: c.height }),
        } as import('@/lib/image-recipe').ImageRecipe);
        lineage = { recipe: { tool: full.tool, params: full as unknown as Record<string, unknown>, engine: 'local', timestamp: full.createdAt }, recipeLine: recipeLine(full) };
    }

    await putMediaToBin(blob, {
        mediaKey,
        type: 'shot',
        label,
        shotRowId: shotId,
        ...(lineage ? { lineage } : {}),
    });

    setCachedMediaUrl(mediaKey, await blobToDataUrl(blob));

    pStore.updateShotRow(shotId, {
        media: {
            imageRef: mediaKey,
            imageVersions: [...existingVersions, mediaKey],
            imageVersionMeta: [
                ...(shotRow.media?.imageVersionMeta ?? []),
                {
                    ref: mediaKey,
                    generatedAt: Date.now(),
                    provider: recipe?.provider || 'edited',
                    label,
                    ...(recipe?.prompt ? { prompt: recipe.prompt } : {}),
                    ...(recipe?.modelAsked ? { modelAsked: recipe.modelAsked } : {}),
                    ...(recipe?.modelAnswered ? { modelAnswered: recipe.modelAnswered } : {}),
                    ...(recipe?.modelWarning ? { modelWarning: recipe.modelWarning } : {}),
                    ...(recipe?.box ? { box: { left: recipe.box.left, top: recipe.box.top, right: recipe.box.right, bottom: recipe.box.bottom } } : {}),
                    ...(recipe?.editPath ? { editPath: recipe.editPath } : {}),
                    ...(recipe?.compose ? { compose: recipe.compose } : {}),
                    ...(recipe?.local ? { local: recipe.local } : {}),
                    // BIBLE CARD VERSIONS: an edit is made FROM the current take — it keeps the Bible picture versions that take used.
                    ...(() => { const ev = shotRow.media?.imageVersionMeta?.find(m => m.ref === shotRow.media?.imageRef)?.entityVersions; return ev ? { entityVersions: ev } : {}; })(),
                    // shot plan Step 9: … and what that take was made from
                    ...(() => { const mf = shotRow.media?.imageVersionMeta?.find(m => m.ref === shotRow.media?.imageRef)?.madeFrom; return mf ? { madeFrom: mf } : {}; })(),
                },
            ],
        },
    });

    console.log(`[shot-picture-edit] ✅ Saved take ${label} → ${mediaKey}`);
    return mediaKey;
}

/* ─── Helper: draw result at FULL size clipped to the box ────── */
/**
 * Draws the result bitmap at its FULL size, clipped to the box rectangle.
 * This preserves the correct perspective - never squeeze/scale into the box.
 * Owner rule: "Inpaint result of a different size: draw it FULL size clipped to the box, never squeezed into the box."
 */
export function drawResultInBox(
    ctx: CanvasRenderingContext2D,
    result: ImageBitmap | HTMLImageElement,
    rect: { x: number; y: number; w: number; h: number },
    w: number,
    h: number
): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    ctx.drawImage(result, 0, 0, w, h);
    ctx.restore();
}

/**
 * Creates a feathered mask for soft-edge compositing.
 * Returns an offscreen canvas with a white rectangle blurred to create a soft edge.
 * Blur is ≈ 2% of the shorter side, min 12 px.
 */
export function featherRect(
    rect: { x: number; y: number; w: number; h: number },
    w: number,
    h: number
): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Couldn\'t create feather mask canvas.');

    // Calculate blur radius: 2% of shorter side, min 12 px
    const shorterSide = Math.min(w, h);
    const blurRadius = Math.max(12, Math.round(shorterSide * 0.02));

    // Fill with white rectangle
    ctx.fillStyle = 'white';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Apply blur to create soft edge
    ctx.filter = `blur(${blurRadius}px)`;
    // Redraw to apply blur (draw image of itself)
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = w;
    tempCanvas.height = h;
    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) throw new Error('Couldn\'t create temp canvas for blur.');
    tempCtx.filter = `blur(${blurRadius}px)`;
    tempCtx.drawImage(canvas, 0, 0);

    return tempCanvas;
}

/* ─── Which engine fixes one part (t_489e743b, Part F) ───────── */
/** 'instruct-edit' = an instruction editor (Nano Banana Pro by default) gets the WHOLE original + words naming
 *  the change; 'inpaint' = a mask/fill model (FLUX Fill) paints the box from words. Either way only the box is
 *  pasted back. */
export type FixEnginePath = 'instruct-edit' | 'inpaint';

export interface FixEngineChoice {
    path: FixEnginePath;
    engine: EditorProviderOption;
    /** Plain line for the result: which engine made it and why (never a silent switch). */
    note: string;
}

/**
 * Pick the engine for "fix one part".
 *  1. The user explicitly picked a MASK model for Inpaint in the Image tool → that mask model.
 *  2. Else the Image tool's picked "Change" (instruct-edit) engine — Nano Banana Pro is the default there.
 *  3. Else (no edit engine on offer) a mask model, and the note says so.
 * Throws when neither exists.
 */
export function chooseFixEngine(want?: string): FixEngineChoice {
    // MONEY-GRID: a NAMED engine runs exactly (an edit-by-instruction engine, else a mask engine), or a loud
    // refusal listing what the keys can run — never the picked one in its place (live: fal Pro asked, Google Pro ran).
    if (want?.trim()) {
        const edit = pictureCell('instruct-edit', want, {}, 'Edit part of a picture');
        if (!('error' in edit)) return { path: 'instruct-edit', engine: edit.engine, note: `Made with ${edit.words} (edit by instruction, as asked), pasted back only inside the box.` };
        const fill = pictureCell('inpaint', want, {}, 'Edit part of a picture');
        if (!('error' in fill) && fill.engine.supportsMask) return { path: 'inpaint', engine: fill.engine, note: `Made with ${fill.words} (mask fill, as asked), pasted back only inside the box.` };
        throw new Error(edit.error);
    }
    const storedInpaint = useImageEngine.getState().byCapability['inpaint'] || '';
    const inpaintPick = pickedImageEngine('inpaint');
    if (storedInpaint && inpaintPick?.supportsMask) {
        return { path: 'inpaint', engine: inpaintPick, note: `Made with ${inpaintPick.modelName} (the mask model you picked for Inpaint), pasted back only inside the box.` };
    }
    const editEngine = pickedImageEngine('instruct-edit');
    if (editEngine) {
        return { path: 'instruct-edit', engine: editEngine, note: `Made with ${editEngine.modelName} (edit by instruction), pasted back only inside the box.` };
    }
    const mask = maskEngine(getEditorProviderOptions('inpaint'), inpaintPick);
    if (mask && mask.supportsMask) {
        return { path: 'inpaint', engine: mask, note: `Made with ${mask.modelName} (mask fill — no edit-by-instruction model is available with your keys), pasted back only inside the box.` };
    }
    throw new Error('Editing part of a picture needs a picture-edit model (e.g. Nano Banana Pro) or a model that takes a painted area — add a key or pick one in the Image tool.');
}

/** The instruction an instruction editor gets: NAME the change (unlike fill models), say what shows there, keep the rest. */
export function fixInstruction(fix: string, after?: string): string {
    const f = fix.trim().replace(/[.;\s]+$/, '');
    const a = after?.trim().replace(/[.;\s]+$/, '');
    return `${f.charAt(0).toUpperCase()}${f.slice(1)}${a ? `; show ${a} there` : ''}; keep everything else in the picture identical.`;
}

/* ─── Edit a section of the shot picture ─────────────────────── */
export interface EditShotPictureResult {
    pictureKey: string;
    box: MaskBox;
    continuity?: string;
    fixDone?: boolean;
    fixNote?: string;
    /** Which engine made it (path + provider/model that answered) and the plain line saying so. */
    engine?: { path: FixEnginePath; providerId: string; modelId: string; modelName: string; modelAnswered?: string; note: string };
}

export async function editShotPictureArea(args: {
    shotId: string;
    fix: string;
    box?: unknown;
    after?: string;
    /** MONEY-GRID: the engine the director named (grid cell id or name); empty = the Image tool's pick. */
    engine?: string;
}): Promise<EditShotPictureResult> {
    // (a) Validate the fix
    if (!args.fix || !args.fix.trim()) {
        throw new Error('Say what to change in that part of the picture.');
    }

    const pStore = useProjectStore.getState();
    const project = pStore.project;
    if (!project) throw new Error('No project — open or create one first.');

    // (b) Find the shot row BY ID (never by position)
    const shotRow = project.shotRows.find((r) => r.id === args.shotId);
    if (!shotRow) throw new Error(`Shot "${args.shotId}" not found.`);
    if (!shotRow.media?.imageRef) {
        throw new Error('That shot has no picture to edit — make it first.');
    }

    // (c) Parse or locate the box — and verify the thing exists before spending
    let box = parseBox(args.box);
    let locateNote: string | undefined;
    if (!box) {
        // Need to locate the object first — this also checks if it exists
        // Throws loudly when the check didn't run (missing key / HTTP) — never reads as "not there"
        const found = await locateInShotPicture(args.shotId, args.fix);
        if (found.box === null) {
            // Object not found — stop before spending on an edit; say what IS there
            throw new Error(`I don't see ${args.fix} in the shot — where should I look? I see: ${found.seen}`);
        }
        box = found.box;
        locateNote = found.note; // e.g. "the stools are at the right, not bottom-left"
    }

    // (d) Pick the engine: the Image tool's edit-by-instruction engine (Nano Banana Pro default), or the mask
    //     model only when the user picked one for Inpaint / no edit engine exists. Never a silent switch.
    const choice = chooseFixEngine(args.engine);
    const engine = choice.engine;

    // (e) Read the original picture — keep its key: the fix check compares BEFORE vs AFTER
    const beforeRef = shotRow.media.imageRef;
    const originalBlob = await getMedia(beforeRef);
    if (!originalBlob) throw new Error('Couldn\'t read the shot picture.');

    const originalDataUrl = await blobToDataUrl(originalBlob);
    const originalImg = await createImageBitmap(originalBlob);
    const w = originalImg.width;
    const h = originalImg.height;
    originalImg.close();

    // (f) Call makePicture.
    //  · instruct-edit: the ORIGINAL picture + an instruction that NAMES the change (instruction editors need the
    //    name); no mask — the box paste-back below is what keeps everything outside the box untouched.
    //  · inpaint: end-state words only (`after` when given, else `fix`) — fill models draw what they're told.
    const { x, y, w: bw, h: bh } = boxToPixels(box, w, h);
    const sentPrompt = choice.path === 'instruct-edit'
        ? fixInstruction(args.fix, args.after)
        : ((args.after && args.after.trim()) ? args.after : args.fix) + ' Change only this part; keep everything else exactly the same.';
    let maskDataUrl: string | undefined;
    if (choice.path === 'inpaint') {
        // Mask: white = edit, black = keep
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Couldn\'t create a canvas for the mask.');
        ctx.fillStyle = 'black';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'white';
        ctx.fillRect(x, y, bw, bh);
        maskDataUrl = canvas.toDataURL('image/png');
    }

    let resultUrl: string;
    let takeModel: TakeModelRecord;
    let answeredProvider: string;
    try {
        const result = await makePicture({
            capability: choice.path,
            engine,
            ...(maskDataUrl ? { mask: maskDataUrl } : {}),
            image: originalDataUrl,
            aspectRatio: snapRatio(w, h),
            prompt: sentPrompt,
        });
        resultUrl = result.url;
        // Which model ANSWERED comes from the response (job 6); asked = what makePicture put in providerOptions.
        takeModel = takeModelFromResponse(result.data, engine.modelId !== engine.providerId ? engine.modelId : undefined);
        const respProvider = (result.data as { provider?: unknown } | undefined)?.provider;
        answeredProvider = typeof respProvider === 'string' && respProvider ? respProvider : engine.providerId;
        if (answeredProvider !== engine.providerId) throw new Error(`the picture came back from "${answeredProvider}", not ${engine.modelName} as picked, so it was not used (that provider may still have charged — see Settings → Usage)`);
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'unknown error';
        throw new Error(`The edit of ${shotRow.beatLabel || args.shotId} (${engine.modelName}) failed: ${msg}`);
    }

    // (g) Download and composite ALWAYS with feathered mask
    const resultBlob = await fetch(resultUrl).then((r) => r.blob());
    const resultImg = await createImageBitmap(resultBlob);
    resultImg.close();

    // ALWAYS composite: draw original full size, scale result to w×h, draw through feathered mask
    let finalBlob: Blob;
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = w;
    finalCanvas.height = h;
    const fctx = finalCanvas.getContext('2d');
    if (!fctx) throw new Error('Couldn\'t composite the final picture.');

    // Draw original full size
    const origBmp = await createImageBitmap(originalBlob);
    fctx.drawImage(origBmp, 0, 0);
    origBmp.close();

    // Scale result to w×h
    const scaledCanvas = document.createElement('canvas');
    scaledCanvas.width = w;
    scaledCanvas.height = h;
    const sctx = scaledCanvas.getContext('2d');
    if (!sctx) throw new Error('Couldn\'t scale the result.');
    const resultBmp = await createImageBitmap(resultBlob);
    sctx.drawImage(resultBmp, 0, 0, w, h);
    resultBmp.close();

    // Create feathered mask (blur ≈ 2% of shorter side, min 12 px)
    const shorterSide = Math.min(w, h);
    const blurRadius = Math.max(12, Math.round(shorterSide * 0.02));

    // Create mask canvas with white rect on transparent
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w;
    maskCanvas.height = h;
    const mctx = maskCanvas.getContext('2d');
    if (!mctx) throw new Error('Couldn\'t create mask canvas.');
    mctx.fillStyle = 'white';
    mctx.fillRect(x, y, bw, bh);

    // Apply blur to create soft edge
    const blurredMask = document.createElement('canvas');
    blurredMask.width = w;
    blurredMask.height = h;
    const bctx = blurredMask.getContext('2d');
    if (!bctx) throw new Error('Couldn\'t create blur canvas.');
    bctx.filter = `blur(${blurRadius}px)`;
    bctx.drawImage(maskCanvas, 0, 0);

    // Clip the scaled result to the feathered mask
    const resultClipped = document.createElement('canvas');
    resultClipped.width = w;
    resultClipped.height = h;
    const rctx = resultClipped.getContext('2d');
    if (!rctx) throw new Error('Couldn\'t create clipped result canvas.');
    rctx.drawImage(scaledCanvas, 0, 0);
    rctx.globalCompositeOperation = 'destination-in';
    rctx.drawImage(blurredMask, 0, 0);

    // Draw the clipped result over the original
    fctx.globalCompositeOperation = 'source-over';
    fctx.drawImage(resultClipped, 0, 0);

    finalBlob = await new Promise<Blob>((resolve) => {
        finalCanvas.toBlob((b) => resolve(b!), 'image/png');
    });

    // (h) Save as a new take — with its recipe: engine that answered, the exact prompt, the box
    const pictureKey = await saveShotPictureTake(args.shotId, finalBlob, 'edited', {
        provider: answeredProvider,
        prompt: sentPrompt,
        ...takeModel,
        box,
        editPath: choice.path,
    });

    // (i) Check continuity (not a blocker, just report)
    const continuityResult = await checkShotContinuity(args.shotId, { auto: true });
    const continuity = continuityResult.message;

    // (j) Check if the fix actually took AND detect collateral changes
    const fixCheck = await checkPictureFix(args.shotId, args.fix, beforeRef);
    const fixDone = fixCheck.ok && fixCheck.issues.length === 0;
    // Check for collateral changes in the issues
    const hasCollateral = fixCheck.issues.some(i => 
        i.what.toLowerCase().includes('also changed') || 
        i.what.toLowerCase().includes('not asked for') ||
        i.what.toLowerCase().includes('collateral')
    );
    const checkNote = fixDone 
        ? 'Change verified' 
        : (hasCollateral 
            ? fixCheck.issues[0]?.what || 'Collateral changes detected'
            : fixCheck.issues[0]?.what || 'The change was not detected');
    // Found somewhere other than the user said → the AD says where it really was (t_8897179e)
    const fixNote = !locateNote ? checkNote
        : (fixDone && !hasCollateral ? `Note: ${locateNote}.` : `${checkNote} (Note: ${locateNote})`);

    const engineInfo = {
        path: choice.path,
        providerId: answeredProvider,
        modelId: engine.modelId,
        modelName: engine.modelName,
        ...(takeModel.modelAnswered ? { modelAnswered: takeModel.modelAnswered } : {}),
        note: takeModel.modelWarning ? `${choice.note} ${takeModel.modelWarning}` : choice.note,
    };

    return { pictureKey, box, continuity, fixDone: fixDone && !hasCollateral, fixNote, engine: engineInfo };
}
