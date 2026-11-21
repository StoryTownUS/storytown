/**
 * compose-reopen.ts — Compose step 6 (PURE: no React, no canvas, no fetch).
 *
 * - `composeRecipePatch` — what a flattened version's recipe says: tool "Compose", N layers, W×H and the
 *   saved doc's key in `options.composeDocKey` (the recipe rides the picture's Bin lineage, so the key
 *   survives closing the editor). `recipeLine` then reads `Compose · N layers · W×H`.
 * - `savedComposeDocKey` — reads that key back from a recipe (null when the version has none).
 * - `reopenComposeDoc(doc, load)` — THE "saved doc + key→pixels → first undo step" function. The Layers
 *   panel's "Saved layers: Open" and the AD door (step 7) both call it. Loads the base, every layer picture
 *   and every mask by MediaKey; ANY missing / wrong-size piece throws one loud error naming the layer(s) —
 *   never a half-loaded doc.
 */
import { validateComposeDoc, COMPOSE_DOC_KEY_PREFIX, type ComposeDoc } from './compose-doc';
import { startHistory, type ComposeHistory, type ComposeStep } from './compose-history';
import { BASE_LAYER_ID } from './compose-add-layer';
import type { ImageRecipe } from './image-recipe';

/** The recipe facts of a Compose flatten. Replaces the AI panel's model / prompt / references (none were sent). */
export function composeRecipePatch(o: { docKey: string; layers: number; width: number; height: number }): Partial<ImageRecipe> {
    if (!o.docKey.startsWith(COMPOSE_DOC_KEY_PREFIX)) throw new Error(`Compose: "${o.docKey}" is not a compose document key.`);
    return {
        tool: 'Compose',
        mode: 'layers',
        capability: undefined,
        providerId: undefined,
        modelName: undefined,
        resolution: undefined,
        size: `${o.width}×${o.height}`,
        prompt: '',
        negative: undefined,
        context: undefined,
        references: [],
        sent: null,
        options: { composeDocKey: o.docKey, layerCount: o.layers, width: o.width, height: o.height },
    };
}

/** The saved Compose doc key on a version's recipe, or null. */
export function savedComposeDocKey(r: Pick<ImageRecipe, 'options'> | null | undefined): string | null {
    const k = r?.options?.composeDocKey;
    return typeof k === 'string' && k.startsWith(COMPOSE_DOC_KEY_PREFIX) ? k : null;
}

/** Pixels the loader hands back (ImageData in the app; anything with a size in tests). */
export interface SizedPixels { width: number; height: number }

/** MediaKey → pixels at their REAL size; null / undefined (or a throw) = missing. */
export type LoadPixels<P extends SizedPixels> = (mediaKey: string) => Promise<P | null | undefined>;

/**
 * Saved doc + loader → a history whose ONE starting step is that doc (Ctrl+Z can't go below it).
 * Layers keep their ids, names, order, transforms, opacity, blur and visible (the doc is used as saved).
 * Every piece is loaded before anything is returned; any missing piece → one error naming every missing layer.
 */
export async function reopenComposeDoc<P extends SizedPixels>(raw: unknown, load: LoadPixels<P>): Promise<ComposeHistory<P>> {
    validateComposeDoc(raw);
    const doc: ComposeDoc = raw;
    const missing: string[] = [];
    const get = async (key: string, what: string): Promise<P | null> => {
        try {
            const p = await load(key);
            if (p && p.width > 0 && p.height > 0) return p;
            missing.push(`${what} (${key})`);
        } catch (e) {
            missing.push(`${what} (${key}: ${e instanceof Error ? e.message : String(e)})`);
        }
        return null;
    };

    const pix: Record<string, P> = {};
    const masks: Record<string, P> = {};
    const base = await get(doc.baseMediaKey, 'the base picture');
    if (base) {
        if (base.width !== doc.width || base.height !== doc.height) {
            missing.push(`the base picture is ${base.width}×${base.height}, the saved document says ${doc.width}×${doc.height}`);
        } else pix[BASE_LAYER_ID] = base;
    }
    for (const l of doc.layers) {
        const p = await get(l.mediaKey, `“${l.name}” picture`);
        if (p) pix[l.id] = p;
        if (l.maskMediaKey) {
            const m = await get(l.maskMediaKey, `“${l.name}” mask`);
            if (m && p && (m.width !== p.width || m.height !== p.height)) {
                missing.push(`“${l.name}” mask is ${m.width}×${m.height} but its picture is ${p.width}×${p.height}`);
            } else if (m) masks[l.id] = m;
        }
    }
    if (missing.length) {
        throw new Error(`Saved layers could not be opened — missing or broken: ${missing.join('; ')}. Nothing was loaded; you are on a fresh start.`);
    }
    const step: ComposeStep<P> = { doc, pix, masks, label: 'Open saved layers' };
    return startHistory(step);
}
