/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the PICTURE tools (AD-T4, 2026-11-06)

   Owner test 2026-11-05 (Muybridge): "extend my logo picture, more black on every side" and
   the AD had no Expand. These tools give the AD the picture editor's own AI actions on ANY
   still in the Bin: Expand, Upscale, Change (edit by words) and Angle.

   ONE action, TWO doors: each tool calls the SAME function the picture editor's button calls
   (lib/image-tools/picture-actions: expandPicture / upscalePicture / changePicture /
   anglePicture), with the SAME engine the editor's Model menu has picked (pictureEngine).
   No AD-only copy of a request. What is AD-only: finding the Bin still by id, saving the
   answer as a NEW Bin still (putMediaToBin + MediaKey, never a blob: URL as the saved value;
   the original is never touched) and the reply sentence.

   Department: 'muybridge', the same as generateImage (Axon, card revision 2026-11-06).
   All four spend money → 'costly' → ask first with the price (ad-budget prices the picked
   engine for each capability). Errors carry the provider's real reason; no key → the key is named.
   Lazy imports keep this module importable headless.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import type { BinAsset, BinAssetType } from '@/lib/schema';
import type { Capability } from '@/lib/studio-bridge/types';
import type { EditorProviderOption } from '@/components/image-editor-providers';
// PURE list + placement (no picture runs): the SAME list the editor's Target aspect buttons read.
import { EXPAND_RATIOS, EXPAND_PLACES, EXPAND_ALL_ROUND_MAX, placeForRatio, shapeWords, type ExpandPlace } from '@/lib/image-tools/expand-frame';

const fail = (message: string): ADToolResult => ({ ok: false, message });

export const PICTURE_PARAMS = [
    { id: 'binId', type: 'string' as const, required: false, description: "The picture's Bin id (the [id …] from listBin). Give this OR mediaKey." },
    { id: 'mediaKey', type: 'string' as const, required: false, description: "The picture's MediaKey (from listBin), when you have no Bin id." },
];

/** storyboard-doors-1: a picture fix lands as a NEW TAKE on a Storyboard shot — the image editor's own save from a card
 *  (lib/shot-picture-edit saveShotPictureTake: old takes kept, the new one current). Resolved by THE lookup. */
export const SHOT_PARAM = {
    id: 'shot', type: 'string' as const, required: false,
    description: 'A Storyboard shot ("1A" or its id): works on that shot\'s CURRENT take (unless binId/mediaKey names another picture) ' +
        'and saves the result as a NEW take on that shot (old takes kept, the new one current) — the same as the image editor opened from the card.',
};
export const SHOT_TAKE_LINE = ' Name a Storyboard shot to save it as a new take on that shot.';

/** The Storyboard shot `shot` names (THE lookup, resolveTarget 'storyboard-shot'); null = none named. */
export async function shotOf(args: Record<string, unknown>): Promise<{ id: string; name: string } | { error: string } | null> {
    const said = String(args.shot ?? '').trim();
    if (!said) return null;
    const { resolveTarget, severalQuestion } = await import('./ad-lookup');
    const l = resolveTarget('storyboard-shot', said, { project: useProjectStore.getState().project, segments: [] });
    if (l.status === 'one') return { id: l.target.id, name: l.target.plainName };
    return { error: l.status === 'none' ? l.reason : severalQuestion(said, l.choices) };
}

/** MONEY-GRID: the engine a picture tool runs on — validated against the grid for the user's keys (picture-cell). */
export const ENGINE_PARAM = {
    id: 'engine', type: 'string' as const, required: false,
    description: 'The engine to run, by its grid id "manifest|model" (from listModels / readToolEngines, e.g. "nano-banana|gemini-3-pro-image") ' +
        'or its name ("Nano Banana 2 via OpenRouter"). Only when the director named one; omit = the picture editor\'s pick for this ' +
        'button. An engine the keys can\'t run is refused with the list of ones they can — it is never swapped.',
};

/** The words a tool's ask card / reply uses for the picture the director named. */
export function pictureWords(args: Record<string, unknown>): string {
    if (String(args.shot ?? '').trim() && !args.binId && !args.mediaKey) return `the current take of shot ${String(args.shot).trim()}`;
    const id = String(args.binId ?? '').trim();
    const key = String(args.mediaKey ?? '').trim();
    const a = (useProjectStore.getState().project?.binAssets ?? []).find((x) => (id ? x.id === id : x.mediaKey === key));
    if (a?.label) return `"${a.label}"`;
    return 'this picture';
}

/** The still the director named, from the Bin (by id, else by MediaKey), with a transient URL to read it.
 *  `measure` (AD-F2) also reads its size, so a reply can say whether the answer kept it. */
export async function thePicture(args: Record<string, unknown>, opts: { measure?: boolean } = {}): Promise<{ asset: BinAsset; url: string; release: () => void; width?: number; height?: number } | { error: string }> {
    const id = String(args.binId ?? '').trim();
    let key = String(args.mediaKey ?? '').trim();
    const shot = await shotOf(args);
    if (shot && 'error' in shot) return { error: shot.error };
    if (shot && !id && !key) {
        key = useProjectStore.getState().project?.shotRows.find((r) => r.id === shot.id)?.media?.imageRef ?? '';
        if (!key) return { error: `${shot.name} has no picture yet, so there is nothing to work on. Make one first (makeShotPicture), or name a Bin picture.` };
    }
    if (!id && !key) return { error: 'Say which picture: its Bin id or its MediaKey (call listBin with kind "still" to see them).' };
    const { readBinAssets, binAssetKind } = await import('@/lib/bin-store');
    const assets = readBinAssets();
    const asset = id ? assets.find((a) => a.id === id) : assets.find((a) => a.mediaKey === key);
    if (!asset) {
        return { error: `There is no picture in the Bin with ${id ? `id "${id}"` : `MediaKey "${key}"`} (it may have been deleted). Call listBin with kind "still" to find the right one.` };
    }
    const name = asset.label || asset.mediaKey;
    if (binAssetKind(asset) !== 'still') return { error: `"${name}" is a ${binAssetKind(asset)} in the Bin, not a picture. These tools work on stills.` };
    const { getMedia } = await import('@/lib/media-store');
    let blob: Blob | null;
    try {
        blob = await getMedia(asset.mediaKey);
    } catch (e) {
        return { error: `The file for "${name}" could not be read (${e instanceof Error ? e.message : String(e)}).` };
    }
    if (!blob) return { error: `The file for "${name}" is not saved on this computer (the Bin lists it, but its picture is missing), so there is nothing to work on.` };
    if (blob.type && !blob.type.startsWith('image/')) return { error: `"${name}" is saved as ${blob.type}, not a picture.` };
    const url = URL.createObjectURL(blob);
    const size = opts.measure ? await sizeOf(blob) : undefined;
    return { asset, url, release: () => URL.revokeObjectURL(url), ...(size ?? {}) };
}

/** The engine this call runs (MONEY-GRID: the ONE decider, picture-cell): the named `want` exactly, else the editor's
 *  pick — or the plain refusal (no key / not runnable, listing what the keys CAN run). `label` = "model · provider". */
export async function theEngine(capability: Capability, toolName: string, opts: { googleFallback?: boolean; want?: unknown } = {}) {
    const { pictureCell } = await import('@/lib/image-tools/picture-cell');
    const cell = pictureCell(capability, String(opts.want ?? ''), {}, toolName);
    const options = cell.options ?? [];
    if (options.length === 0 && opts.googleFallback && !String(opts.want ?? '').trim()) {
        // Expand's legacy Google mask route (no engine on offer, a Google key held) — expandPicture decides.
        const { getProviderConfig } = await import('@/lib/providerStore');
        if (getProviderConfig().googleKey?.trim()) return { engine: undefined, supportsMask: true, options, label: 'Google Gemini', cell: null } as const;
    }
    if ('error' in cell) return { error: cell.error } as const;
    return { engine: cell.engine, supportsMask: !!cell.engine.supportsMask, options, label: cell.words, cell } as const;
}

/** After a run: refuse an answer from another provider than the card named (picture-cell's check). */
async function sameCell(eng: { cell: { engine: EditorProviderOption; words: string } | null }, data: Record<string, unknown> | undefined) {
    if (!eng.cell) return;
    const { assertRanCell } = await import('@/lib/image-tools/picture-cell');
    assertRanCell(eng.cell, data);
}

/** The real reason, never a generic one: the plain line + the provider's own words when they differ. */
export function reasonOf(err: unknown): string {
    const msg = err instanceof Error ? err.message : String(err);
    const detail = (err as { detail?: unknown } | null)?.detail;
    const raw = typeof detail === 'string' ? detail.trim() : '';
    if (!raw || msg.includes(raw)) return msg.replace(/\s*Details are in the error log \(bell icon\)\.?/, '').trim() || msg;
    return `${msg.replace(/\s*Details are in the error log \(bell icon\)\.?/, '').trim()} The provider said: "${raw.slice(0, 300)}"`;
}

export async function sizeOf(blob: Blob): Promise<{ width: number; height: number } | undefined> {
    try {
        if (typeof createImageBitmap !== 'function') return undefined;
        const bmp = await createImageBitmap(blob);
        const out = { width: bmp.width, height: bmp.height };
        bmp.close?.();
        return out;
    } catch { return undefined; } // size is a nicety in the reply; the media check reads the file itself
}

export interface SavedStill { mediaKey: string; binAssetId: string; binLabel: string; displayUrl: string; width?: number; height?: number;
    /** storyboard-doors-1: saved as a new take on this Storyboard shot (row id + its board name). */
    shot?: { id: string; name: string } }

/** Save the answer as a NEW Bin still (house law: putMediaToBin + MediaKey). The original is never touched.
 *  `shot` named → a NEW TAKE on that Storyboard shot instead, through the image editor's own save (saveShotPictureTake). */
export async function saveNewStill(url: string, src: BinAsset, o: { tool: string; type: BinAssetType; noun: string; engine: string; engineLabel: string; params: Record<string, unknown>; shot?: unknown }): Promise<SavedStill> {
    const shot = await shotOf({ shot: o.shot });
    if (shot && 'error' in shot) throw new Error(shot.error);
    if (shot) {
        const blob = await (await fetch(url)).blob();
        const { saveShotPictureTake } = await import('@/lib/shot-picture-edit');
        const mediaKey = await saveShotPictureTake(shot.id, blob, o.noun.toLowerCase(), {
            provider: o.engine || undefined,
            ...(typeof o.params.prompt === 'string' && o.params.prompt ? { prompt: o.params.prompt } : {}),
        });
        const size = await sizeOf(blob);
        const label = useProjectStore.getState().project?.shotRows.find((r) => r.id === shot.id)?.media?.imageVersionMeta?.find((m) => m.ref === mediaKey)?.label ?? 'a new take';
        return { mediaKey, binAssetId: '', binLabel: label, displayUrl: URL.createObjectURL(blob), ...(size ?? {}), shot };
    }
    const [{ putMediaToBin }, { MediaKey }] = await Promise.all([
        import('@/lib/bin-media'), import('@/lib/schema'),
    ]);
    const projectId = useProjectStore.getState().project?.id;
    if (!projectId) throw new Error('No project is open, so the new picture has nowhere to be saved.');
    const blob = await (await fetch(url)).blob();
    const takeId = `${Date.now()}-${(crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const mediaKey = MediaKey.adGenerated(projectId, takeId);
    const binLabel = `${o.noun} of ${src.label || 'picture'}`.slice(0, 80);
    // Measured ONCE here (we hold the file anyway) and kept on the asset, so listBin can say WxH without decoding.
    const size = await sizeOf(blob);
    const binAssetId = await putMediaToBin(blob, {
        mediaKey,
        type: o.type,
        label: binLabel,
        tags: ['assistant-director'],
        lineage: {
            sourceAssetId: src.id,
            modifier: o.tool,
            recipeLine: `Assistant Director → ${o.noun} (${o.engineLabel})`,
            recipe: { tool: o.tool, params: { ...o.params, ...(size ?? {}) }, engine: o.engine, sourceLabel: src.label, timestamp: Date.now() },
        },
    });
    // One file = one Bin item: identical bytes come back as the SAME item. Then nothing new was made — say so.
    if (binAssetId === src.id) throw new Error(`The picture came back unchanged from ${o.engineLabel}, so there is no new still (the Bin keeps one copy of identical pictures).`);
    return { mediaKey, binAssetId, binLabel, displayUrl: URL.createObjectURL(blob), ...(size ?? {}) };
}

/** The tool result: names the new Bin item; the media check reads `image.mediaKey` back. */
export async function landed(lead: string, saved: SavedStill, prompt: string): Promise<ADToolResult> {
    if (saved.shot) {
        return {
            ok: true,
            message: `${lead} Saved as ${saved.binLabel} on ${saved.shot.name} — it is now the shot's current take; its older takes are kept.`,
            data: { image: { url: saved.displayUrl, prompt, label: saved.binLabel }, shotId: saved.shot.id, takeRef: saved.mediaKey },
        };
    }
    const { binLanding } = await import('./ad-tools');
    return {
        ok: true,
        message: `${lead}${binLanding(saved)} The original is untouched.`,
        data: {
            image: { url: saved.displayUrl, mediaKey: saved.mediaKey, prompt, binAssetId: saved.binAssetId, label: saved.binLabel },
            binAssetId: saved.binAssetId,
        },
    };
}

const dims = (w?: number, h?: number) => (w && h ? `${w}×${h}` : '');

/** AD-F13 · which sides an Expand grew, in plain words ("added 12 px of height (6 on top, 6 at the bottom)"), from
 *  the REAL before/after sizes. The sides come from the frame that was sent; when the engine answered at its own
 *  size the split is unknown, so only the growth is named (never guessed). Pure, tested. */
export function expandGrowthWords(fromW: number, fromH: number, toW: number, toH: number, frame?: { x: number; y: number; width: number; height: number }): string {
    const dw = toW - fromW, dh = toH - fromH;
    const split = !!frame && frame.width === toW && frame.height === toH;
    const where = (a: number, b: number, aw: string, bw: string) => {
        if (!split) return '';
        if (a > 0 && b > 0) return ` (${a} ${aw}, ${b} ${bw})`;
        return a > 0 ? ` (${aw})` : b > 0 ? ` (${bw})` : '';
    };
    const parts: string[] = [];
    if (dw > 0) parts.push(`${dw} px of width${where(frame?.x ?? 0, toW - fromW - (frame?.x ?? 0), 'on the left', 'on the right')}`);
    if (dh > 0) parts.push(`${dh} px of height${where(frame?.y ?? 0, toH - fromH - (frame?.y ?? 0), 'on top', 'at the bottom')}`);
    return parts.length ? `added ${parts.join(' and ')}` : 'no space was added (the size is the same)';
}

/* ─── expandPicture — the editor's Expand button ─── */

export const expandPictureTool: ADTool = {
    key: 'expandPicture',
    area: 'muybridge',
    label: 'Expand a picture',
    description:
        'EXPAND (outpaint) a still from the Bin: add space on any side and let the picture engine fill it, continuing ' +
        'the scene (or what the director describes, e.g. "plain black"). SAME as the picture editor\'s Expand button. ' +
        'Give EITHER a target shape (ratio, e.g. "make it 16:9": the editor\'s own Target aspect math, the app measures ' +
        'the picture) OR sizes per side: pixels (200) or a percent of the picture ("25%"); "more on every side" = the ' +
        'same on all four. OR allRound = the editor\'s Add space: all round, N% (zoom out: N% of the width on the left ' +
        'AND right, N% of the height on top AND bottom, same shape, original centred); use it for more space all round ' +
        'or zoom out. A ratio adds space on two sides only. Give only ONE of ratio, allRound, or sizes per side. ' +
        'The original keeps its full resolution inside the bigger frame; the result is saved as a NEW Bin still and the ' +
        'original is untouched. Find the picture with listBin (kind still). COSTLY: ask-first.' + SHOT_TAKE_LINE,
    classification: 'costly',
    params: [
        ...PICTURE_PARAMS,
        { id: 'ratio', type: 'enum', required: false, options: EXPAND_RATIOS, description: 'Target shape (the editor\'s Target aspect). Only grows: a tall picture gets sides added, a wide one gets top and bottom. Do not combine with left/right/top/bottom.' },
        { id: 'place', type: 'enum', required: false, options: EXPAND_PLACES, description: 'With ratio: where the original sits (center by default; left = the new space goes on the right, top = the new space goes below).' },
        { id: 'allRound', type: 'string', required: false, description: `Add space all round (zoom out), a percent from 1 to ${EXPAND_ALL_ROUND_MAX} (e.g. "20%"): the picture editor's "Add space: all round" choice. Do not combine with ratio or left/right/top/bottom.` },
        { id: 'left', type: 'string', required: false, description: 'Space to add on the left: pixels (200) or percent ("25%").' },
        { id: 'right', type: 'string', required: false, description: 'Space to add on the right: pixels or percent.' },
        { id: 'top', type: 'string', required: false, description: 'Space to add on top: pixels or percent.' },
        { id: 'bottom', type: 'string', required: false, description: 'Space to add at the bottom: pixels or percent.' },
        { id: 'prompt', type: 'string', required: false, description: 'What fills the new space, in plain words (e.g. "solid black", "more of the beach"). Omit to continue the scene.' },
        ENGINE_PARAM,
        SHOT_PARAM,
    ],
    ask: (args) => `Expand ${pictureWords(args)}${args.ratio ? ` to ${String(args.ratio)}` : args.allRound != null && String(args.allRound).trim() !== '' ? ` with ${String(args.allRound).trim().replace(/%?$/, '%')} more space all round` : ''} (a new picture with more space around it)? This uses your picture engine and spends money. The original stays as it is.`,
    run: async (args) => {
        const { expandPicture, frameFromSides, frameFromPlace, frameAllRound, expandRoute } = await import('@/lib/image-tools/picture-actions');
        const sides = { left: args.left as string | number | undefined, right: args.right as string | number | undefined, top: args.top as string | number | undefined, bottom: args.bottom as string | number | undefined };
        const given = (v: unknown) => v != null && String(v).trim() !== '';
        const ratio = given(args.ratio) ? String(args.ratio).trim() : '';
        const place = (given(args.place) ? String(args.place).trim().toLowerCase() : 'center') as ExpandPlace;
        // Hole #42: "all round" = the editor's "Add space: all round, N%" — the SAME frameAllRound math.
        const allRound = given(args.allRound) ? String(args.allRound).trim() : '';
        if (allRound) {
            if (ratio || Object.values(sides).some(given)) {
                return fail(`Give only one of: a shape (ratio), all round (allRound "${allRound}"), or sizes per side (left/right/top/bottom). Say which one the director wants and call expandPicture again with only that.`);
            }
            if (given(args.place)) return fail('place only goes with a ratio. "All round" always keeps the original in the centre.');
            try { frameAllRound(1000, 1000, allRound); } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
        } else if (ratio) {
            if (Object.values(sides).some(given)) {
                return fail(`Give either a shape (ratio "${ratio}") or sizes per side (left/right/top/bottom), not both: say which one the director wants and call expandPicture again with only that.`);
            }
            if (!(EXPAND_RATIOS as readonly string[]).includes(ratio)) return fail(`ratio must be one of ${EXPAND_RATIOS.join(', ')} (the picture editor's Expand shapes) — got "${ratio}".`);
            if (!(EXPAND_PLACES as readonly string[]).includes(place)) return fail(`place must be one of ${EXPAND_PLACES.join(', ')} — got "${String(args.place)}".`);
        } else {
            if (given(args.place)) return fail('place only goes with a ratio (where the original sits in the new shape). With sizes per side, the sizes already say where the space goes.');
            try { frameFromSides(1000, 1000, sides); } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
        }
        // The editor's own frame: frameFromPlace with the editor's starting placement (placeForRatio).
        // AD-F13: the frame sent is kept so the reply can name which sides grew.
        let sentFrame: { x: number; y: number; width: number; height: number } | undefined;
        const frameOf = (w: number, h: number) => {
            const f = frameOfInner(w, h);
            sentFrame = f;
            return f;
        };
        const frameOfInner = (w: number, h: number) => {
            if (allRound) return frameAllRound(w, h, allRound);
            if (!ratio) return frameFromSides(w, h, sides);
            const f = frameFromPlace(w, h, ratio, placeForRatio(w, h, ratio, place));
            if (f.width === w && f.height === h) throw new Error(`the picture is already ${ratio} (${w}×${h}), so there is no space to add. Nothing was spent.`);
            return f;
        };
        const eng = await theEngine('outpaint', 'Expand', { googleFallback: true, want: args.engine });
        if ('error' in eng) return fail(eng.error!);
        const pic = await thePicture(args);
        if ('error' in pic) return fail(pic.error);
        const prompt = String(args.prompt ?? '').trim();
        // expandPicture picks its run from the SAME rule (expandRoute): the picked engine when it takes a mask OR
        // expands by frame (Bria Expand), else the Google route — name what really runs.
        const viaEngine = !!eng.engine && expandRoute(eng.engine, eng.supportsMask) !== 'google';
        const runs = viaEngine ? eng.label : 'Google Gemini';
        try {
            const made = await expandPicture({
                source: pic.url,
                frame: frameOf,
                prompt,
                engine: eng.engine,
                engineSupportsMask: eng.supportsMask,
                noEngineMessage: 'Expand needs a picture engine that can fill new space: pick one in the picture editor\'s Expand model menu, or add a Google AI key in Settings → API keys.',
            });
            if (viaEngine) await sameCell(eng, made.data);
            const saved = await saveNewStill(made.url, pic.asset, { shot: args.shot, tool: 'expandPicture', type: 'expand', noun: 'Expand', engine: viaEngine ? eng.engine!.providerId : 'google', engineLabel: runs, params: allRound ? { allRound, prompt } : ratio ? { ratio, place, prompt } : { ...sides, prompt } });
            if (ratio) {
                // The REAL final size: the saved file's own size when it could be read, else what expandPicture made.
                const W = saved.width ?? made.width, H = saved.height ?? made.height;
                const trimmed = made.trimmed && made.answeredWidth && made.answeredHeight
                    ? ` (${runs} made ${made.answeredWidth}×${made.answeredHeight}; a few pixels at the edges were trimmed so it is exactly ${ratio})`
                    : '';
                const sent = !trimmed && saved.width && (saved.width !== made.width || saved.height !== made.height) ? ` (the frame sent was ${made.sentWidth ?? made.width}×${made.sentHeight ?? made.height}; ${runs} answered at its own size)` : '';
                const note = made.shapeNote ? ` ${made.shapeNote}` : '';
                const grew = expandGrowthWords(made.fromWidth, made.fromHeight, W, H, sentFrame);
                return await landed(`Expanded "${pic.asset.label || 'the picture'}": ${dims(made.fromWidth, made.fromHeight)} → ${W}×${H}, ${shapeWords(W, H, ratio)}: ${grew}${trimmed}${sent}, with ${runs}.${note}`, saved, prompt);
            }
            const round = allRound ? ` (${allRound.replace(/%?$/, '%')} more space all round)` : '';
            const W = saved.width ?? made.width, H = saved.height ?? made.height;
            const grew = expandGrowthWords(made.fromWidth, made.fromHeight, W, H, sentFrame);
            return await landed(`Expanded "${pic.asset.label || 'the picture'}": ${dims(made.fromWidth, made.fromHeight)} → ${dims(W, H)}${round}: ${grew}, with ${runs}.`, saved, prompt);
        } catch (e) {
            return fail(`Expand didn't work: ${reasonOf(e)}`);
        } finally { pic.release(); }
    },
};

/* ─── upscalePicture — the editor's Upscale button ─── */

export const upscalePictureTool: ADTool = {
    key: 'upscalePicture',
    area: 'muybridge',
    label: 'Upscale a picture',
    description:
        'UPSCALE a still from the Bin 2x or 4x (bigger and sharper), optionally refining faces. SAME as the picture ' +
        'editor\'s Upscale button. The result is saved as a NEW Bin still; the original is untouched. For a VIDEO clip ' +
        'use makeIt4k instead. Find the picture with listBin (kind still). COSTLY: ask-first.' + SHOT_TAKE_LINE,
    classification: 'costly',
    params: [
        ...PICTURE_PARAMS,
        { id: 'scale', type: 'enum', required: false, options: ['2', '4'], description: 'How much bigger: 2 (default) or 4.' },
        { id: 'face', type: 'boolean', required: false, description: 'Also refine faces (the editor\'s face switch). Default off.' },
        ENGINE_PARAM,
        SHOT_PARAM,
    ],
    ask: (args) => `Upscale ${pictureWords(args)} ${String(args.scale ?? '2') === '4' ? '4' : '2'}x (a new, bigger picture)? This uses your picture engine and spends money. The original stays as it is.`,
    run: async (args) => {
        const scaleText = String(args.scale ?? '2').replace(/x$/i, '');
        if (scaleText !== '2' && scaleText !== '4') return fail(`scale must be 2 or 4 — got "${String(args.scale)}".`);
        const scale = Number(scaleText) as 2 | 4;
        const face = args.face === true;
        const eng = await theEngine('upscale', 'Upscale', { want: args.engine });
        if ('error' in eng) return fail(eng.error!);
        const pic = await thePicture(args);
        if ('error' in pic) return fail(pic.error);
        try {
            const { upscalePicture } = await import('@/lib/image-tools/picture-actions');
            const made = await upscalePicture({ source: pic.url, scale, face, engine: eng.engine });
            await sameCell(eng, made.data);
            const saved = await saveNewStill(made.url, pic.asset, { shot: args.shot, tool: 'upscalePicture', type: 'upscale', noun: `Upscale ${scale}x`, engine: eng.engine?.providerId ?? '', engineLabel: eng.label, params: { scale, face } });
            return await landed(`Upscaled "${pic.asset.label || 'the picture'}" ${scale}x${face ? ' with face refine' : ''} using ${eng.label}.`, saved, '');
        } catch (e) {
            return fail(`Upscale didn't work: ${reasonOf(e)}`);
        } finally { pic.release(); }
    },
};

/* ─── editPicture — the editor's Change button (an edit by words) ─── */

export const editPictureTool: ADTool = {
    key: 'editPicture',
    area: 'muybridge',
    label: 'Change a picture by words',
    description:
        'CHANGE something in a still from the Bin by plain words ("make the sky stormy", "remove the cup", "turn the ' +
        'logo gold"), keeping the rest. SAME as the picture editor\'s Change button: full resolution, the picture\'s own ' +
        'shape, the Resolution setting. The result is saved as a NEW Bin still; the original is untouched. For a storyboard ' +
        'shot\'s picture use editShotPictureArea. Find the picture with listBin (kind still). COSTLY: ask-first.' + SHOT_TAKE_LINE,
    classification: 'costly',
    params: [
        ...PICTURE_PARAMS,
        { id: 'prompt', type: 'string', required: true, description: 'What to change, in plain words.' },
        ENGINE_PARAM,
        SHOT_PARAM,
    ],
    ask: (args) => `Change ${pictureWords(args)}: "${String(args.prompt ?? '').trim().slice(0, 120)}" (as a new picture)? This uses your picture engine and spends money. The original stays as it is.`,
    run: async (args) => {
        const prompt = String(args.prompt ?? '').trim();
        if (!prompt) return fail('Say what to change in the picture.');
        const eng = await theEngine('instruct-edit', 'Change', { want: args.engine });
        if ('error' in eng) return fail(eng.error!);
        const pic = await thePicture(args, { measure: true });
        if ('error' in pic) return fail(pic.error);
        try {
            const [{ changePicture }, { sourcePictureResolution }] = await Promise.all([
                import('@/lib/image-tools/picture-actions'), import('@/lib/image-tools/picture-cell'),
            ]);
            const made = await changePicture({
                source: pic.url, instruction: prompt, kind: 'change',
                aspectRatio: 'measure',
                // LTX-RUN-FIX-2: the smallest size that covers the source (a 1280×720 frame → 1K, never 4K 5504×3072)
                resolution: sourcePictureResolution(eng.engine, pic.width, pic.height),
                engine: eng.engine,
            });
            await sameCell(eng, made.data);
            const saved = await saveNewStill(made.url, pic.asset, { shot: args.shot, tool: 'editPicture', type: 'edit', noun: 'Change', engine: eng.engine?.providerId ?? '', engineLabel: eng.label, params: { prompt } });
            return await landed(`Changed "${pic.asset.label || 'the picture'}" (${prompt.slice(0, 80)}) with ${eng.label}.`, saved, prompt);
        } catch (e) {
            return fail(`The change didn't work: ${reasonOf(e)}`);
        } finally { pic.release(); }
    },
};

/* ─── anglePicture — the editor's Angle button ─── */

const ANGLE_IDS = ['front', 'front34', 'left34', 'right', 'left', 'back', 'low', 'high'] as const;

export const anglePictureTool: ADTool = {
    key: 'anglePicture',
    area: 'muybridge',
    label: 'See a picture from a new angle',
    description:
        'Turn the subject of a still from the Bin to a NEW CAMERA ANGLE (front, 3/4 right, 3/4 left, right / left ' +
        'profile, behind, low hero, high). SAME as the picture editor\'s Angle button and its looks. The result is saved ' +
        'as a NEW Bin still; the original is untouched. Find the picture with listBin (kind still). COSTLY: ask-first.' + SHOT_TAKE_LINE,
    classification: 'costly',
    params: [
        ...PICTURE_PARAMS,
        { id: 'angle', type: 'enum', required: true, options: ANGLE_IDS, description: 'front · front34 (3/4 right) · left34 (3/4 left) · right / left (profile) · back (behind) · low (hero) · high.' },
        ENGINE_PARAM,
        SHOT_PARAM,
    ],
    ask: (args) => `See ${pictureWords(args)} from a new angle (as a new picture)? This uses your picture engine and spends money. The original stays as it is.`,
    run: async (args) => {
        const { anglePicture, ANGLE_PRESETS } = await import('@/lib/image-tools/picture-actions');
        const preset = ANGLE_PRESETS.find((p) => p.id === String(args.angle ?? ''));
        if (!preset) return fail(`angle must be one of ${ANGLE_PRESETS.map((p) => p.id).join(', ')} — got "${String(args.angle ?? '')}".`);
        const eng = await theEngine('character-angle', 'Angle', { want: args.engine });
        if ('error' in eng) return fail(eng.error!);
        const pic = await thePicture(args);
        if ('error' in pic) return fail(pic.error);
        try {
            const made = await anglePicture({ source: pic.url, angle: { h: preset.h, v: preset.v, zoom: preset.zoom }, engine: eng.engine });
            await sameCell(eng, made.data);
            const saved = await saveNewStill(made.url, pic.asset, { shot: args.shot, tool: 'anglePicture', type: 'angle', noun: `Angle ${preset.label}`, engine: eng.engine?.providerId ?? '', engineLabel: eng.label, params: { angle: preset.id } });
            return await landed(`Made a ${preset.label} angle of "${pic.asset.label || 'the picture'}" with ${eng.label}.`, saved, '');
        } catch (e) {
            return fail(`The new angle didn't work: ${reasonOf(e)}`);
        } finally { pic.release(); }
    },
};

/* ─── enhanceFace — the editor's Face tab (its Model menu: Face Enhancement, CodeFormer, …) ─── */

/**
 * The face model this call will run (MONEY-GRID: picture-cell, the one decider over the Face tab's OWN list).
 * No `engine` → the tab's pick (as the editor). A named model → THAT model, never another; not runnable → the
 * plain reason + what the keys can run. Exported: ad-budget prices the SAME engine the tool runs.
 */
export async function faceEngineFor(args: Record<string, unknown>): Promise<
    { engine: EditorProviderOption | undefined; label: string; named: boolean; options: EditorProviderOption[]; cell: { engine: EditorProviderOption; words: string } | null } | { error: string }
> {
    const eng = await theEngine('image-edit', 'Face', { want: args.engine });
    if ('error' in eng) return { error: eng.error! };
    return { engine: eng.engine, label: eng.label, named: !!String(args.engine ?? '').trim(), options: eng.options, cell: eng.cell };
}

/** The size, honestly: "kept 1440×800" or "came back 1392×752 (smaller than the 1440×800 original)". */
export function faceSizeLine(from: { width?: number; height?: number }, to: { width?: number; height?: number }): string {
    const f = from.width && from.height ? `${from.width}×${from.height}` : '';
    const t = to.width && to.height ? `${to.width}×${to.height}` : '';
    if (!t) return 'its size could not be read';
    if (!f) return `came back ${t} (the original's size could not be read)`;
    if (f === t) return `kept ${f}`;
    const a = from.width! * from.height!, b = to.width! * to.height!;
    const way = b < a ? 'smaller than' : b > a ? 'bigger than' : 'a different shape from';
    return `came back ${t} (${way} the ${f} original)`;
}

export const enhanceFaceTool: ADTool = {
    key: 'enhanceFace',
    area: 'muybridge',
    label: 'Retouch a face',
    description:
        'RETOUCH / REPAIR the face in a still from the Bin: the same person, cleaner and sharper. SAME as the picture ' +
        'editor\'s Face tool. engine = the face model BY NAME from that tool\'s own Model menu (e.g. "CodeFormer", ' +
        '"Face Enhancement"); when the director names a model, pass it here, never run another one. No engine = the ' +
        'model picked in the editor. Some models change the size: the reply says the model that ran and the real size. ' +
        'Use this for "clean up / fix / retouch the face"; upscalePicture is only for a BIGGER picture. The result is ' +
        'saved as a NEW Bin still; the original is untouched. Find the picture with listBin (kind still). COSTLY: ask-first.' + SHOT_TAKE_LINE,
    classification: 'costly',
    params: [
        ...PICTURE_PARAMS,
        { id: 'engine', type: 'string', required: false, description: 'The face model by name, from the Face tool\'s Model menu (e.g. "CodeFormer"). Only when the director named one; leave it out to use the editor\'s pick.' },
        SHOT_PARAM,
    ],
    precheck: async (args) => {
        if (!String(args.engine ?? '').trim()) return null; // the editor's pick: the run itself says when there is none
        const f = await faceEngineFor(args);
        return 'error' in f ? f.error : null;
    },
    ask: (args) => {
        const named = String(args.engine ?? '').trim();
        return `Retouch the face in ${pictureWords(args)} with ${named || 'the Face tool\'s model'} (same person, as a new picture)? This uses your picture engine and spends money. The original stays as it is.`;
    },
    run: async (args) => {
        const eng = await faceEngineFor(args);
        if ('error' in eng) return fail(eng.error);
        const pic = await thePicture(args, { measure: true });
        if ('error' in pic) return fail(pic.error);
        try {
            const { facePicture } = await import('@/lib/image-tools/picture-actions');
            const made = await facePicture({ source: pic.url, engine: eng.engine });
            await sameCell(eng, made.data);
            const saved = await saveNewStill(made.url, pic.asset, { shot: args.shot, tool: 'enhanceFace', type: 'edit', noun: 'Face', engine: eng.engine?.providerId ?? '', engineLabel: eng.label, params: { engine: eng.label } });
            const long = Math.max(pic.width ?? 0, pic.height ?? 0);
            const sent = long > 1536 ? ' (the Face tool sends at most 1536 px on the long side, like the editor)' : '';
            return await landed(`Retouched the face in "${pic.asset.label || 'the picture'}" with ${eng.label}: ${faceSizeLine(pic, saved)}${sent}.`, saved, '');
        } catch (e) {
            return fail(`The face retouch with ${eng.label} didn't work: ${reasonOf(e)}`);
        } finally { pic.release(); }
    },
};

/** Registry order (append-only — the provider cache keys on it). */
export const AD_PICTURE_TOOLS: readonly ADTool[] = [expandPictureTool, upscalePictureTool, editPictureTool, anglePictureTool];
/** AD-T4b: appended at the END of AD_TOOLS (after openSkill) so no shipped tool moves. */
export const AD_FACE_TOOLS: readonly ADTool[] = [enhanceFaceTool];
