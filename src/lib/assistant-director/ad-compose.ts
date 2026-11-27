/* ═══════════════════════════════════════════════════════════════
   Assistant Director — Compose a shot picture (Job 12)
   ───────────────────────────────────────────────────────────────
   `composeShotPicture`: layers on a storyboard shot's CURRENT take,
   by the SAME functions the Layers panel buttons call
   (src/lib/compose-actions.ts — one action, two doors). Flatten is
   saved as a NEW take (saveShotPictureTake); old takes are never
   replaced or deleted. Job 20: `brush` steps paint through THE brush
   engine (compose-brush paintBrushDab, same as the hand), and `crop` /
   `adjust` run the Local tab's cropImage / adjustImage on the result.

   Heavy libs (media-store, shot-picture-edit, remove-background, canvas)
   are imported LAZILY inside run() — a static import into the registry
   breaks the ad-tooling-phase2 mocks.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import type { ComposeImage, CreateCanvas } from '@/lib/compose-doc';
import type { AdLocate, ComposeStepsIO } from '@/lib/compose-actions';
import type { EditedTakeRecipe } from '@/lib/shot-picture-edit';

/** What the runner needs from the outside (browser canvases in the app, fakes in tests). */
export interface ComposeShotDeps<T extends ComposeImage> {
    io: Omit<ComposeStepsIO<T>, 'takeKey'>;
    toBlob: (img: T) => Promise<Blob>;
    createCanvas?: CreateCanvas;
    /** THE take saver (shot-picture-edit saveShotPictureTake). */
    saveTake: (shotId: string, blob: Blob, how: string, recipe?: EditedTakeRecipe) => Promise<string>;
    /** THE take look-up (shot-picture-edit resolveShotTakeRef). */
    resolveTake: (media: { imageVersions?: string[]; imageVersionMeta?: Array<{ ref: string; label?: string }> }, take: string) => string;
    /** `{ find }` areas → THE eye (ad-continuity locateInShotPicture). The only paid call a brush step can make. */
    locate?: (shotId: string, thing: string) => Promise<AdLocate>;
    /** Picture → PNG data URL, for the Local-tab crop / adjust functions (they take and give URLs). */
    toDataUrl?: (img: T) => string;
    /** A data URL from crop / adjust → the Blob saved as the take. */
    dataUrlToBlob?: (url: string) => Promise<Blob>;
}

/** JSON-safe copy of the steps for the take's recipe. */
function recipeSteps(steps: unknown[]): unknown[] {
    try { return JSON.parse(JSON.stringify(steps)) as unknown[]; } catch { return steps.map(s => String((s as { op?: unknown })?.op ?? '?')); }
}

/**
 * The tool's work, with its dependencies passed in. Loud: any bad step / missing picture → ok:false and
 * NOTHING saved (no Bin pieces, no doc, no take) — every step runs before the first write.
 */
export async function runComposeShotPicture<T extends ComposeImage>(args: Record<string, unknown>, deps: ComposeShotDeps<T>): Promise<ADToolResult> {
    const shotId = String(args.shotId ?? '');
    const p = useProjectStore.getState().project;
    const row = p?.shotRows.find((r) => r.id === shotId);
    if (!row) return { ok: false, message: "That shot isn't on the storyboard." };
    const baseKey = row.media?.imageRef;
    if (!baseKey) return { ok: false, message: 'That shot has no picture to compose on — make it first with makeShotPicture.' };
    const steps = args.steps;
    if (!Array.isArray(steps) || steps.length === 0) return { ok: false, message: 'Give the steps to do (a list, e.g. [{ "op": "addLayer", "take": "B" }]). Nothing was saved.' };

    const { createComposeDoc } = await import('@/lib/compose-doc');
    const { applyComposeSteps, saveAndFlattenCompose, isPictureAdStep, planPictureSteps, runPictureSteps } = await import('@/lib/compose-actions');
    // Layer + brush steps first; crop / adjust (the Local tab's) finish the picture, so they come last.
    const cut = steps.findIndex(isPictureAdStep);
    const layerSteps = cut < 0 ? steps : steps.slice(0, cut);
    const pictureSteps = cut < 0 ? [] : steps.slice(cut);
    let applied: Awaited<ReturnType<typeof applyComposeSteps<T>>> | null = null;
    let base: T | null;
    let plans: ReturnType<typeof planPictureSteps>;
    try {
        base = await deps.io.load(baseKey);
        if (!base) throw new Error(`the shot's current picture (${baseKey}) is not in the media store`);
        // Every crop / adjust is checked BEFORE anything runs or is saved.
        plans = planPictureSteps(pictureSteps, base.width, base.height, layerSteps.length + 1);
        if (plans.length && (!deps.toDataUrl || !deps.dataUrlToBlob)) throw new Error('crop / adjust can’t run here (no canvas)');
        if (layerSteps.length) {
            const doc = createComposeDoc(baseKey, base.width, base.height);
            applied = await applyComposeSteps<T>({ doc, base }, layerSteps, {
                ...deps.io,
                takeKey: (take) => deps.resolveTake(row.media ?? {}, take),
                ...(deps.locate ? { locate: (thing: string) => deps.locate!(shotId, thing) } : {}),
            });
        }
    } catch (err) {
        return { ok: false, message: `Compose didn't run — ${err instanceof Error ? err.message : String(err)}. Nothing was saved.` };
    }

    try {
        let out: T = base!;
        let compose: { docKey: string; layerCount: number; width: number; height: number; steps: unknown[] } | undefined;
        if (applied) {
            const a = applied;
            const flat = await saveAndFlattenCompose<T>(a.doc, {
                pic: (id) => a.pics.get(id),
                mask: (id) => a.masks.get(id),
            }, { toBlob: deps.toBlob, createCanvas: deps.createCanvas });
            out = flat.canvas as unknown as T;
            compose = { docKey: flat.docKey, layerCount: flat.layers, width: flat.width, height: flat.height, steps: recipeSteps(layerSteps) };
        }
        let blob: Blob;
        let width = out.width, height = out.height;
        const done = [...(applied?.done ?? [])];
        if (plans.length) {
            // THE Local-tab functions (cropImage / adjustImage) on the whole picture.
            const r = await runPictureSteps(deps.toDataUrl!(out), plans);
            blob = await deps.dataUrlToBlob!(r.url);
            width = r.w; height = r.h;
            done.push(...r.done);
        } else {
            blob = await deps.toBlob(out);
        }
        const how = compose ? 'compose' : plans.map(p => p.op).filter((o, i, all) => all.indexOf(o) === i).join(' + ');
        const ref = await deps.saveTake(shotId, blob, how, {
            provider: compose ? 'compose' : 'local',
            ...(compose ? { compose } : {}),
            ...(plans.length ? { local: { steps: recipeSteps(pictureSteps), width, height } } : {}),
        });
        const meta = useProjectStore.getState().project?.shotRows.find((r) => r.id === shotId)?.media?.imageVersionMeta?.find((m) => m.ref === ref);
        const letter = meta?.label?.match(/^Take\s+([A-Z]+)/)?.[1] ?? null;
        const layers = compose?.layerCount ?? 0;
        return {
            ok: true,
            message: `Did ${done.length} step${done.length === 1 ? '' : 's'} (${done.join('; ')}) → saved as ${letter ? `Take ${letter}` : 'a new take'}, ${width}×${height}${compose ? `, ${layers} layer${layers === 1 ? '' : 's'}` : ''}. The old takes are kept${compose ? '; the layers can be reopened in the Layers panel' : ''}.`,
            data: { shotId, takeRef: ref, take: letter, width, height, layers, composeDocKey: compose?.docKey ?? null, cutOuts: applied?.cutOuts ?? 0, image: { mediaKey: ref } },
        };
    } catch (err) {
        return { ok: false, message: `Compose ran but saving the new take failed — ${err instanceof Error ? err.message : String(err)}. The shot's takes are unchanged.` };
    }
}

/** The browser door: canvases, the media store, THE remove-background call. */
async function browserDeps(): Promise<ComposeShotDeps<HTMLCanvasElement>> {
    const { getMedia } = await import('@/lib/media-store');
    const { saveShotPictureTake, resolveShotTakeRef } = await import('@/lib/shot-picture-edit');
    const { removeBackground, pickedRemoveBackgroundOpts } = await import('@/components/image-editor/remove-background');
    const { loadImage } = await import('@/lib/image-local-ops');
    const { imageUrlToDataUrl } = await import('@/lib/image-utils');
    const { cutOutSendSize } = await import('@/lib/compose-actions');
    const { paintBrushDab } = await import('@/lib/compose-brush');
    const { locateInShotPicture } = await import('./ad-continuity');
    const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const ctx = (c: HTMLCanvasElement) => { const x = c.getContext('2d'); if (!x) throw new Error('could not get a 2D canvas context'); return x; };
    const draw = (src: CanvasImageSource, w: number, h: number) => { const c = canvas(w, h); ctx(c).drawImage(src, 0, 0, w, h); return c; };
    return {
        io: {
            load: async (key) => {
                const blob = await getMedia(key);
                if (!blob) return null;
                const bmp = await createImageBitmap(blob);
                try { return draw(bmp, bmp.width, bmp.height); } finally { bmp.close(); }
            },
            fullMask: (w, h) => { const c = canvas(w, h); const x = ctx(c); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); return c; },
            rgba: (c) => ctx(c).getImageData(0, 0, c.width, c.height).data,
            fromRgba: (data, w, h) => { const c = canvas(w, h); ctx(c).putImageData(new ImageData(data, w, h), 0, 0); return c; },
            removeBackground: async (c) => {
                const sz = cutOutSendSize(c.width, c.height);
                const send = draw(c, sz.w, sz.h);
                const { url } = await removeBackground(send.toDataURL('image/png'), pickedRemoveBackgroundOpts());
                const out = await loadImage(await imageUrlToDataUrl(url));
                const small = draw(out, out.naturalWidth, out.naturalHeight);
                return ctx(small).getImageData(0, 0, small.width, small.height);
            },
            // THE brush engine, dab by dab (same paintBrushDab as the hand in the Layers panel). Paints COPIES:
            // the input picture is the stroke-start snapshot Blur / Clone read from (and a cut-out shares it).
            paintStroke: ({ tool, pic, mask, dabs, p, off }) => {
                const outPic = tool === 'blur' || tool === 'clone' ? draw(pic, pic.width, pic.height) : pic;
                const outMask = mask && (tool === 'eraser' || tool === 'restore') ? draw(mask, mask.width, mask.height) : mask;
                const scratch = tool === 'clone' ? canvas(1, 1) : undefined;
                const target = { pic: () => ctx(outPic), mask: () => { if (!outMask) throw new Error('this layer has no mask'); return ctx(outMask); }, srcSnap: pic, scratch, off };
                for (const d of dabs) paintBrushDab(tool, target, d, p);
                return { pic: outPic, mask: outMask };
            },
        },
        toBlob: (c) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('the browser could not save the picture as PNG'))), 'image/png')),
        createCanvas: canvas,
        saveTake: saveShotPictureTake,
        resolveTake: resolveShotTakeRef,
        locate: locateInShotPicture,
        toDataUrl: (c) => c.toDataURL('image/png'),
        dataUrlToBlob: async (url) => {
            const r = await fetch(url);
            if (!r.ok) throw new Error('could not read the cropped / adjusted picture');
            return r.blob();
        },
    };
}

export const composeShotPicture: ADTool = {
    key: 'composeShotPicture',
    area: 'storyboard',
    label: "Compose a shot's picture in layers",
    description:
        "Layer pictures onto a storyboard shot's CURRENT take, with the same actions as the Layers panel, then save the result as a NEW take (old takes kept, never replaced). " +
        "Params: shotId, steps = a list done in order. Each step has an op: " +
        "addLayer {mediaKey (a Bin picture) OR take (another take of this shot: \"B\" / \"Take B\" / its ref), name?} · " +
        "cutOut {layer} (removes the background — PAID, uses the Remove BG engine; new layer above, source hidden) · " +
        "setTransform {layer, x?, y? (pixels from the picture centre), scale?, rotate? (degrees), flipX?, flipY?} · " +
        "cornerPin {layer, corners: 4 {x,y} picture pixels TL, TR, BR, BL} · opacity {layer, value 0-1} · blur {layer, value px} · " +
        "colorMatch {layer, strength? 0-100, default 100; 0 = off} (matches the layer's colour — mean + spread per channel — to the picture; a layer setting, free) · " +
        "hide {layer} · show {layer} · moveLayer {layer, to: up/down/top/bottom} · removeLayer {layer} · " +
        "brush {layer, tool: eraser|restore|blur|clone, preset?: hard|soft|airbrush (default soft), size? (px, default ⅓ of the area, never bigger than it), softness? 0-100, strength? 1-100, " +
        "area: a box {x, y, w, h} in picture pixels (or 0-1 when every number is ≤ 1) OR {find: \"<thing>\"} (the eye finds it; not there → stops, nothing saved), " +
        "source (clone only): a box / {find: \"plain wall\"} to copy FROM, or an offset {dx, dy} in pixels} — the same brushes as the Layers panel, painted in rows over the area; only pixels inside the area change. " +
        "Eraser / Restore work on a LAYER's mask (add the take as a layer first); Blur / Clone can paint the picture itself (layer \"picture\"). " +
        "crop {rect {x,y,w,h} OR aspect (\"16:9\", \"2.39:1\", \"1:1\", \"original\"…), turns? quarter turns} · adjust {exposure?, contrast?, highlights?, shadows?, saturation?, warmth? each -100..100} — " +
        "the Local tab's Crop / Adjust; they finish the picture so they go LAST, after every layer and brush step. " +
        "Name layers by their name or id (never by position); a new layer's id is in the answer. The base picture cannot be moved or faded — add it as a layer (take = the current take) first. " +
        "Example — paint plain wall over a fake sign: [{op:\"brush\", layer:\"picture\", tool:\"clone\", area:{find:\"the fake signs at the top\"}, source:{dx:0, dy:150}}]. " +
        "Any bad step stops everything and nothing is saved. Free (all local) unless a step is cutOut (then it asks first); a {find} uses the vision eye once.",
    classification: 'costly',
    params: [
        { id: 'shotId', type: 'string', required: true, description: 'The storyboard shot id (from readProject shotIds).' },
        { id: 'steps', type: 'object', required: true, description: 'The list of steps, in order, e.g. [{ "op": "addLayer", "take": "B", "name": "hero" }, { "op": "cutOut", "layer": "hero" }, { "op": "setTransform", "layer": "hero cut out", "x": 200, "scale": 0.6 }].' },
    ],
    ask: (args) => {
        const n = Array.isArray(args.steps) ? args.steps.length : 0;
        return `Compose ${n} step${n === 1 ? '' : 's'} on this shot's picture and save it as a new take?`;
    },
    run: async (args): Promise<ADToolResult> => {
        if (typeof window === 'undefined' || typeof document === 'undefined') return { ok: false, message: 'Composing a picture runs in the browser.' };
        return runComposeShotPicture(args, await browserDeps());
    },
};
