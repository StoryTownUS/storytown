/* ═══════════════════════════════════════════════════════════════
   Image Recipe — "how this image was made", carried by EVERY image the editor creates.

   - Captured at generation time in the editor (ImageEditLightbox), one per version.
   - Travels to the host via onImageEdited(url, { recipe }) → ImageEditor onResult meta,
     and hosts persist it as BinAsset.lineage.recipe (params = this whole object).
   - Embedded INSIDE downloaded PNGs as a tEXt chunk (keyword "storytown-recipe"), the same
     idea ComfyUI uses: drop the PNG back into StoryTown and the recipe comes back.

   House laws: NEVER contains an API key / key bag / auth header. References are stored as
   small thumbnails (so a recipe can't balloon a PNG or the Bin), never as full-res copies.
   ═══════════════════════════════════════════════════════════════ */

export const IMAGE_RECIPE_VERSION = 1;
export const PNG_RECIPE_KEYWORD = 'storytown-recipe';

export interface ImageRecipeReference {
    /** Position label used in the prompt, e.g. "@1". */
    tag: string;
    label: string;
    /** Small JPEG thumbnail data URL (≤ ~256px). Enough to recognise + reuse as a reference. */
    thumb?: string;
}

export interface ImageRecipe {
    v: typeof IMAGE_RECIPE_VERSION;
    app: 'storytown';
    /** Editor tool label, e.g. "Generate", "Recreate", "Inpaint", "Expand". */
    tool: string;
    /** Editor mode id to restore ('describe' | 'area' | 'recreate' | 'expand' | ...). */
    mode: string;
    /** Bridge capability that ran, e.g. "text-to-image". */
    capability?: string;
    /** Provider id the user picked (or that ran), e.g. "nano-banana". */
    providerId?: string;
    /** Human model name shown in the picker, e.g. "Nano Banana 2". */
    modelName?: string;
    /** Legacy: the old film target on recipes saved before 2026-11-25 (read-only; `size` holds the real pixels). */
    resolution?: string;
    /** The TRUE output size read from the result image, e.g. "832×1248" — not the asked target.
     *  Only when the real pixels couldn't be read is this absent (recipeLine then shows the target). */
    size?: string;
    /** What the user typed in the prompt box. */
    prompt: string;
    /** What the user typed in the Avoid box. */
    negative?: string;
    /** Character/briefing details AS SENT (after the user's edits). */
    context?: { title?: string; fields: Array<{ label: string; value: string }>; edited?: string[] };
    references: ImageRecipeReference[];
    /** Tool-specific options (expand ratio, upscale scale, angle preset, ...). */
    options?: Record<string, unknown>;
    /** Exactly what the server sent to the model (bridge metadata.sent) — the honest record. */
    sent?: { prompt: string | null; negative: string | null; imageCount: number; mask: boolean; model: string | null; provider: string } | null;
    /** Which version this was made from, e.g. "v1 · Original". */
    madeFrom?: string;
    createdAt: number;
}

/** THE take recipe (owner 2026-12-11: "we always need to know who made it and the size") — the SAME record as
 *  ImageRecipe, its own field names, for every take (video, picture, sound). The ONE add-a-take gate (vendor
 *  `applyGeneratedTake` → take-label `withTakeRecipe`) requires it, so tsc catches a door that forgets it. */
export interface TakeRecipe {
    /** Who made it: the model's official name ("Kling O3 4K Edit"), or "Your footage" / "Your edit" for the director's own. */
    modelName: string;
    /** The Change it card / tool that ran ("Day to Night", "Reimagine"), when one did. */
    tool?: string;
    /** The TRUE pixels MEASURED from the saved file ("832×1248", `measuredSize`). null = the probe failed — the take
     *  still lands, with a loud note on it. `NO_PIXELS` = a sound take (nothing to measure). */
    size: string | null;
}
/** The LTX editor's own Regenerate (vendored `useRegeneration`) posts `{ model: 'fast' | 'pro' }` to LTX Desktop's local
 *  backend (its own generate / generate-image endpoints) and the answer is only `{ status, video_path }` — no model id comes back,
 *  and on the web that backend does not exist (the Electron shim's getBackend answers nothing). So the take says what was
 *  sent and that the model was not reported — never an invented product name (owner 2026-12-11). Lock take-reuse-lock. */
export const LTX_EDITOR_UNREPORTED = 'LTX — model not reported by the editor';
export function ltxEditorMaker(sentModel: string | undefined): string {
    return sentModel ? `${LTX_EDITOR_UNREPORTED} (sent "${sentModel}")` : LTX_EDITOR_UNREPORTED;
}
/** A sound take's `size` — nothing to measure. */
export const NO_PIXELS = 'no pixels (sound)';
/** "832×1248" from a probe of the saved file (clip-ai `probeMedia`), or null when it could not be read. */
export function measuredSize(p: { width?: number; height?: number } | null | undefined): string | null {
    return p?.width && p.height ? `${p.width}×${p.height}` : null;
}

/** True if a value looks like an ImageRecipe (used when reading PNGs / Bin lineage). */
export function isImageRecipe(x: unknown): x is ImageRecipe {
    const r = x as Partial<ImageRecipe> | null;
    return !!r && typeof r === 'object' && r.app === 'storytown' && typeof r.tool === 'string' && typeof r.prompt === 'string';
}

/** Defensive: strip anything key-shaped before a recipe is stored or embedded. */
export function sanitizeRecipe(r: ImageRecipe): ImageRecipe {
    const clone = JSON.parse(JSON.stringify(r)) as ImageRecipe & Record<string, unknown>;
    for (const k of Object.keys(clone)) {
        if (/key|token|secret|auth/i.test(k)) delete clone[k];
    }
    return clone;
}

/** Make a small JPEG thumbnail from any image URL (data:/blob:/http). Falls back to undefined. */
export async function makeRecipeThumb(url: string, max = 256): Promise<string | undefined> {
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.crossOrigin = 'anonymous';
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('thumb load failed'));
            el.src = url;
        });
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.72);
    } catch {
        return undefined;
    }
}

// ─── PNG tEXt chunk embed / read ───────────────────────────────

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];

let CRC_TABLE: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
    if (!CRC_TABLE) {
        CRC_TABLE = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            CRC_TABLE[n] = c >>> 0;
        }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function isPng(b: Uint8Array): boolean {
    return b.length > 8 && PNG_SIG.every((v, i) => b[i] === v);
}

/** base64 of UTF-8 JSON — tEXt is Latin-1 only, so we base64 the JSON to keep any language safe. */
function encodeRecipeText(recipe: ImageRecipe): string {
    const json = JSON.stringify(sanitizeRecipe(recipe));
    const utf8 = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < utf8.length; i += 0x8000) bin += String.fromCharCode(...utf8.subarray(i, i + 0x8000));
    return btoa(bin);
}

function decodeRecipeText(text: string): ImageRecipe | null {
    try {
        const bin = atob(text);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const parsed = JSON.parse(new TextDecoder().decode(bytes));
        return isImageRecipe(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

/** Convert any image Blob to PNG (so every downloaded StoryTown image can carry its recipe). */
export async function blobToPng(blob: Blob): Promise<Blob> {
    if (blob.type === 'image/png') return blob;
    const url = URL.createObjectURL(blob);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Could not read the image to convert it to PNG'));
            el.src = url;
        });
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d')!.drawImage(img, 0, 0);
        return await new Promise<Blob>((resolve, reject) =>
            c.toBlob(b => (b ? resolve(b) : reject(new Error('PNG conversion failed'))), 'image/png'));
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** Return a NEW PNG blob with the recipe stored in a tEXt chunk right after IHDR.
 *  Any previous storytown-recipe chunk is replaced. Throws if the blob isn't a PNG. */
export async function embedRecipeInPng(png: Blob, recipe: ImageRecipe): Promise<Blob> {
    const src = new Uint8Array(await png.arrayBuffer());
    if (!isPng(src)) throw new Error('embedRecipeInPng: not a PNG');

    const keyword = new TextEncoder().encode(PNG_RECIPE_KEYWORD);
    const text = new TextEncoder().encode(encodeRecipeText(recipe)); // base64 → pure ASCII
    const data = new Uint8Array(keyword.length + 1 + text.length);
    data.set(keyword, 0); data[keyword.length] = 0; data.set(text, keyword.length + 1);
    const type = new TextEncoder().encode('tEXt');
    const chunk = new Uint8Array(12 + data.length);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, data.length);
    chunk.set(type, 4); chunk.set(data, 8);
    const crcInput = new Uint8Array(4 + data.length); crcInput.set(type, 0); crcInput.set(data, 4);
    dv.setUint32(8 + data.length, crc32(crcInput));

    const parts: Uint8Array[] = [src.subarray(0, 8)];
    let off = 8; let inserted = false;
    while (off + 12 <= src.length) {
        const len = new DataView(src.buffer, src.byteOffset + off).getUint32(0);
        const t = String.fromCharCode(...src.subarray(off + 4, off + 8));
        const end = off + 12 + len;
        const isOldRecipe = t === 'tEXt' && (() => {
            const body = src.subarray(off + 8, off + 8 + len);
            const nul = body.indexOf(0);
            return nul > 0 && new TextDecoder().decode(body.subarray(0, nul)) === PNG_RECIPE_KEYWORD;
        })();
        if (!isOldRecipe) parts.push(src.subarray(off, end));
        if (t === 'IHDR' && !inserted) { parts.push(chunk); inserted = true; }
        off = end;
        if (t === 'IEND') break;
    }
    return new Blob(parts as BlobPart[], { type: 'image/png' });
}

/** Read a StoryTown recipe from a PNG (File/Blob). Returns null when there isn't one. */
export async function readRecipeFromPng(file: Blob): Promise<ImageRecipe | null> {
    const b = new Uint8Array(await file.arrayBuffer());
    if (!isPng(b)) return null;
    let off = 8;
    while (off + 12 <= b.length) {
        const len = new DataView(b.buffer, b.byteOffset + off).getUint32(0);
        const t = String.fromCharCode(...b.subarray(off + 4, off + 8));
        if (t === 'tEXt') {
            const body = b.subarray(off + 8, off + 8 + len);
            const nul = body.indexOf(0);
            if (nul > 0 && new TextDecoder().decode(body.subarray(0, nul)) === PNG_RECIPE_KEYWORD) {
                return decodeRecipeText(new TextDecoder('latin1').decode(body.subarray(nul + 1)));
            }
        }
        if (t === 'IEND') break;
        off += 12 + len;
    }
    return null;
}

/**
 * The TRUE output size for a recipe, as text. When the result image's real
 * pixels are known, that's the answer, e.g. "832×1248" (a "4K" target often
 * comes back smaller — the recipe must not lie). Only when the pixels
 * couldn't be read does it fall back to the asked target with "(asked)",
 * e.g. "4K (asked)".
 */
export function recipeSizeText(w?: number | null, h?: number | null, asked?: string | null): string | undefined {
    if (w && h && w > 0 && h > 0) return `${Math.round(w)}×${Math.round(h)}`;
    return asked ? `${asked} (asked)` : undefined;
}

/**
 * Read an image's real width×height by decoding it (naturalWidth/naturalHeight).
 * Null when it can't be loaded/decoded — callers fall back to "(asked)".
 */
export async function readImageSize(url: string): Promise<{ w: number; h: number } | null> {
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.crossOrigin = 'anonymous';
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('could not decode the image to read its size'));
            el.src = url;
        });
        return img.naturalWidth > 0 && img.naturalHeight > 0 ? { w: img.naturalWidth, h: img.naturalHeight } : null;
    } catch {
        return null;
    }
}

/** One readable line for tooltips / Bin info, e.g. "Recreate · Nano Banana 2 · 832×1248 · 1 ref".
 *  Shows the TRUE size when it was recorded; the asked target is only the fallback. */
export function recipeLine(r: ImageRecipe): string {
    // Compose flatten (local, no model): "Compose · N layers · W×H" — see compose-reopen.ts composeRecipePatch.
    const n = r.options?.layerCount;
    if (r.tool === 'Compose' && typeof n === 'number') return [r.tool, `${n} layer${n === 1 ? '' : 's'}`, r.size].filter(Boolean).join(' · ');
    const bits = [r.tool, r.modelName || r.providerId, r.size || r.resolution?.toUpperCase()].filter(Boolean) as string[];
    if (r.references.length) bits.push(`${r.references.length} ref${r.references.length > 1 ? 's' : ''}`);
    return bits.join(' · ');
}
