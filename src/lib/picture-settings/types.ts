/* ═══════════════════════════════════════════════════════════════
   Picture settings — the SHARED SHAPE for per-model picture settings
   ───────────────────────────────────────────────────────────────
   Owner rule (2026-10-22): every setting that changes what a picture model
   is fed, or how strongly it follows the prompt, is VISIBLE in the image
   tool AND settable by the AD, and always SENT explicitly — no hidden
   maker default.

   A `PictureSpec` is ONE model's settings, filled from the MAKER's API
   page (ranges, options and defaults come from there and only there).
   Each model is its own spec file in this folder; `index.ts` lists them
   (one import line per model). Read by: the image tool's settings rows,
   the AD's setPictureSettings, and the model's bridge manifest.
   ═══════════════════════════════════════════════════════════════ */

/** Panel-only extras on any field. Never change what is SENT (the manifest gates the wire). */
export interface PictureFieldShow {
    /** Short plain hint (max ~8 words) drawn under the setting in the image tool. */
    hint?: string;
    /** Draw the row ONLY when the picked model id is one of these (one provider, many models —
     *  e.g. Thinking level is Nano Banana 2 only). Missing = every model. See `showWhen`. */
    onlyModels?: string[];
}

export type PictureField = PictureFieldShow & (
    | { kind: 'slider'; key: string; label: string; sendAs: string; min: number; max: number; step: number; def: number }
    | { kind: 'onoff';  key: string; label: string; sendAs: string; def: boolean }
    | { kind: 'choice'; key: string; label: string; sendAs: string; options: { value: string; label: string }[]; def: string }
    | { kind: 'text';   key: string; label: string; sendAs: string; def: string }
    // read-only maker fact for DEVELOPERS — never sent, and the image tool NEVER draws it (Job 25)
    | { kind: 'info';   key: string; label: string; text: string }
);

/** Is this field's row drawn for the picked model? `info` never is; `onlyModels` limits the rest.
 *  Unknown model id (nothing picked yet) → shown. Panel-only: the wire is the manifest's job. */
export function showWhen(field: PictureField, modelId: string | undefined): boolean {
    if (field.kind === 'info') return false;
    if (!field.onlyModels || !modelId) return true;
    return field.onlyModels.includes(modelId);
}

export interface PictureSpec {
    /** Studio-Bridge provider id (the key of PICTURE_SPECS). */
    providerId: string;
    fields: PictureField[];
    /** The maker's API page the numbers come from. */
    source: string;
}

/** One person's choices for one model, keyed by the field's `key`. */
export type PictureValues = Record<string, number | boolean | string>;
