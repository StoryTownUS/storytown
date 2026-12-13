/* ═══════════════════════════════════════════════════════════════
   upres-ladder.ts — "Draft → 8K" (owner 2026-12-08: "any model we currently have, we must offer all the
   possibilities, from draft to 8K"). THE one reader of the ladder facts the manifests declare:
     1. Draft        — ModelSpec.draft (the maker's own draft mode), else the model's smallest real size.
     2. Native sizes — the sizes the model offers (pixel-sizes `pixelOffers`), up to the maker's max.
     3. Finish natively — ModelSpec.finish (the maker's own "same take, bigger" door).
     4. Upscale      — the largest short edge any upscale-video engine's manifest allows (upscaleMaxShortEdge).
   Muybridge's size ladder, the "Finish" clip row and /observability → Models all read THIS (lock:
   upres-ladder-lock.test.ts). No hand list of models or sizes here.
   ═══════════════════════════════════════════════════════════════ */
import type { GridCell } from './grid';
import { GRID } from './grid';
import { gridCellByMenuId } from './grid';
import { pixelOffers, pixelSize, SIZE_NOT_MEASURED } from './pixel-sizes';
import { LTX_RECIPE_SIZE, gpuVideoPixels } from '@/lib/ltx-gpu-tools';
import { FINISH_RECIPE, FINISH_NAME } from '@/lib/draft-finish';
import { getProviderById } from './registry';

/** No declared max = the Upscale card's old biggest (3840 × 2160). */
export const DEFAULT_UPSCALE_SHORT_EDGE = 2160;

/** The biggest output short edge ONE upscale-video engine allows — its manifest's `upscaleMaxShortEdge` (API) or its
 *  GPU row's `maxShortEdge` (capability-map). The Upscale card's sizes stop here. */
export function upscaleMaxShortEdgeOf(cell: Pick<GridCell, 'door' | 'doorModelId' | 'menuModel'>): number {
    const spec = getProviderById(cell.door.manifestId)?.models.find(m => m.id === cell.doorModelId);
    return spec?.upscaleMaxShortEdge
        ?? cell.menuModel?.jobs.find(j => j.job === 'upscale-video')?.maxShortEdge
        ?? DEFAULT_UPSCALE_SHORT_EDGE;
}

// ─── The ladder for ONE video model ───


/** The ladder's size order (internal setting words — never shown; the user sees pixels). */
const SETTING_ORDER = ['360p', '480p', '540p', '720p', '768p', '1080p', '1440p', '4k'];
const rank = (s: string) => { const i = SETTING_ORDER.indexOf(s.toLowerCase()); return i < 0 ? 99 : i; };

/** Real pixels in the owner's words: "854 × 480" — never "480p". */
export const pxWords = (w: number, h: number) => `${w} × ${h}`;

export interface LadderSize { setting: string; text: string; w?: number; h?: number }

export interface VideoLadder {
    manifestId: string;
    modelId: string;
    /** 1. Draft: the maker's own draft mode (`maker`) or the model's smallest real size (`smallest`). */
    draft: (LadderSize & { kind: 'maker' | 'smallest'; validDays?: number }) | null;
    /** 2. Every native size the model offers, smallest first. */
    native: LadderSize[];
    maxNative: LadderSize | null;
    /** 3. Finish natively — the maker's own "same take, bigger" door (GRID menu id + its sizes). */
    finish: { door: string; name: string; sizes: LadderSize[] } | null;
    /** 4. The largest upscale any upscale-video engine reaches (short edge from its manifest), with who reaches it. */
    maxUpscale: { shortEdge: number; text: string; engines: string[] } | null;
}

const sizeOf = (manifestId: string, modelId: string, setting: string, aspect: string): LadderSize => {
    const px = pixelSize(manifestId, modelId, setting, aspect);
    return px ? { setting, text: pxWords(px.w, px.h), w: px.w, h: px.h } : { setting, text: `${setting} · ${SIZE_NOT_MEASURED}` };
};

/** A short edge → real pixels in this shape (even numbers — encoders need them). Same rule as the Upscale card. */
export function shortEdgeSize(aspect: string, short: number): { w: number; h: number } {
    const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect.trim());
    const rw = m ? Number(m[1]) : 16, rh = m ? Number(m[2]) : 9;
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    return rw >= rh ? { w: even(short * rw / rh), h: short } : { w: short, h: even(short * rh / rw) };
}

/** Every upscale-video GRID engine with its max short edge (from its manifest / GPU row). */
export function upscaleEngineMaxes(): Array<{ menuId: string; name: string; shortEdge: number }> {
    const out: Array<{ menuId: string; name: string; shortEdge: number }> = [];
    for (const row of GRID) for (const cell of row.cells) {
        if (!cell.jobs.includes('upscale-video') || cell.routedOnly) continue;
        out.push({ menuId: cell.menuId, name: `${row.name} · ${cell.door.doorName}`, shortEdge: upscaleMaxShortEdgeOf(cell) });
    }
    return out;
}

/** THE ladder of one video model ("draft to 8K"). Muybridge's size list / Finish row and /observability read this. */
export function videoLadder(manifestId: string, modelId: string, aspect = '16:9'): VideoLadder {
    const spec = getProviderById(manifestId)?.models.find(m => m.id === modelId);
    const offer = pixelOffers().find(o => o.manifestId === manifestId && o.modelId === modelId);
    const shape = offer && !offer.aspects.includes(aspect) ? (offer.aspects.includes('16:9') ? '16:9' : offer.aspects[0] ?? aspect) : aspect;
    // Your GPU's recipes are discovered at run time (no ModelSpec here) — their GRID row's job sizes are the list.
    const gpuSizes = gridCellByMenuId(`${manifestId}|${modelId}`)?.menuModel?.jobs.find(j => MAKING_JOBS.has(j.job))?.resolutions ?? undefined;
    const settings = [...new Set((spec?.resolutions ?? offer?.settings ?? gpuSizes ?? []).map(s => s.toLowerCase() === '2160p' ? '4k' : s.toLowerCase()))]
        .filter(s => s !== 'auto' && s !== 'custom').sort((a, b) => rank(a) - rank(b));
    let native = settings.map(s => sizeOf(manifestId, modelId, s, shape));
    // Your GPU (LTX recipes): no size list in the GRID — the SAME rows Muybridge's size picker offers (SegmentSettings
    // `resolutionChoices` isGpu: the recipe's own size + 720p / 1080p snapped by `gpuVideoPixels`), real pixels.
    if (!native.length && manifestId === 'comfyui') {
        const own = LTX_RECIPE_SIZE[modelId];
        const px = [...(own ? [{ setting: '', ...own }] : []), ...['720p', '1080p'].map(r => ({ setting: r, ...gpuVideoPixels(r, shape, modelId) }))]
            .filter((p): p is { setting: string; width: number; height: number } => !!p.width && !!p.height);
        native = [...new Map(px.map(p => [`${p.width}x${p.height}`, { setting: p.setting || `${p.width}×${p.height}`, text: pxWords(p.width, p.height), w: p.width, h: p.height }])).values()]
            .sort((a, b) => a.w * a.h - b.w * b.h);
    }
    const draft = spec?.draft
        ? { ...sizeOf(manifestId, modelId, spec.draft.resolution, shape), kind: 'maker' as const, ...(spec.draft.validDays ? { validDays: spec.draft.validDays } : {}) }
        : native[0] ? { ...native[0], kind: 'smallest' as const } : null;
    let finish: VideoLadder['finish'] = null;
    if (spec?.finish) {
        const [fm, fmodel] = spec.finish.door.split('|');
        const fSpec = getProviderById(fm)?.models.find(m => m.id === fmodel);
        // Same take, bigger: the finish makes THIS model's own pixels at that setting.
        finish = { door: spec.finish.door, name: fSpec?.name ?? spec.finish.door, sizes: spec.finish.resolutions.map(r => sizeOf(manifestId, modelId, r, shape)) };
    } else if (manifestId === 'comfyui') {
        // LTX on your GPU: its own second pass (draft-finish.ts FINISH_RECIPE — a 2× latent upscale of THAT take, the
        // existing "Make it 4K" re-render). Its size follows the take, so no fixed pixels.
        finish = { door: `comfyui|${FINISH_RECIPE}`, name: `${FINISH_NAME} (LTX on your GPU)`, sizes: [{ setting: '2x', text: "2 × the take's own size" }] };
    }
    const maxes = upscaleEngineMaxes();
    const top = maxes.reduce((m, e) => Math.max(m, e.shortEdge), 0);
    const topPx = top ? shortEdgeSize(shape, top) : null;
    return {
        manifestId, modelId, draft, native, maxNative: native[native.length - 1] ?? null, finish,
        maxUpscale: topPx ? { shortEdge: top, text: pxWords(topPx.w, topPx.h), engines: maxes.filter(e => e.shortEdge === top).map(e => e.name) } : null,
    };
}

/** The GRID's video-MAKING models (one per menu id) — the models every ladder row is for. */
export const MAKING_JOBS: ReadonlySet<string> = new Set(['text-to-video', 'image-to-video', 'first-last-frame', 'keyframes', 'audio-to-video']);
export function videoLadderModels(): Array<{ menuId: string; manifestId: string; modelId: string; name: string }> {
    const seen = new Set<string>();
    const out: Array<{ menuId: string; manifestId: string; modelId: string; name: string }> = [];
    for (const row of GRID) for (const cell of row.cells) {
        if (cell.routedOnly || seen.has(cell.menuId) || !cell.jobs.some(j => MAKING_JOBS.has(j))) continue;
        seen.add(cell.menuId);
        out.push({ menuId: cell.menuId, manifestId: cell.door.manifestId, modelId: cell.doorModelId, name: row.name });
    }
    return out;
}

/** One line of ladder facts for a page / the AD: "Draft 854 × 480 (maker draft) · max 3840 × 2160 · finish natively to
 *  3840 × 2160 · upscale to 7680 × 4320". */
export function ladderWords(l: VideoLadder): string {
    const parts = [
        l.draft ? `Draft ${l.draft.text}${l.draft.kind === 'maker' ? ' (maker draft)' : ' (smallest size)'}` : 'Draft: no size on file',
        l.maxNative ? `max native ${l.maxNative.text}` : 'max native: not on file',
        l.finish ? `finish natively to ${l.finish.sizes.map(s => s.text).join(' or ')}` : 'finish natively: no',
        l.maxUpscale ? `upscale to ${l.maxUpscale.text}` : 'upscale: no engine',
    ];
    return parts.join(' · ');
}
