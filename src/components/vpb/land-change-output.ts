/* land-change-output — THE landing of a modifier card's result (owner GO 2026-12-10, take-shape-fit-2: "one action, two
   doors"). The card's own Make it AND the AD's makeToolCard (runChangeCard → picture-tool door → buildOnModifierRun) land
   every output here: fetch → (a clip that becomes a take on a shot) lib/take-fit `landChangeTake` → putMediaToBin →
   addSegmentVersion. Moved verbatim out of MuybridgeNodeGraph buildOnModifierRun so the lock drives the REAL path.
   `src` = the pixels of the clip that was SENT (live 2026-12-10: the fit read the shot's shown take while the card sent
   another → "no fit"). Loud: a failed take landing is an error naming where the clip is. */
import type { Wh } from '@/lib/shape-fit';
import type { BinAssetMeta } from '@/lib/bin-media';

export interface LandChangeDeps {
    fetchBlob(url: string): Promise<Blob>;
    /** The playable URL of the landed file (setCachedMediaUrl) — set BEFORE the take lands (its applier reads it). */
    cacheUrl(mediaKey: string, blob: Blob): string;
    putMediaToBin(blob: Blob, meta: BinAssetMeta): Promise<unknown>;
    addSegmentVersion(segmentId: string, opts: { mediaKey: string; name: string; madeBy: string; card?: string; keepShown?: boolean }): Promise<{ ok: true } | { ok: false; error: string }>;
    /** The Bin name for the result (bin-naming binSlateName) — fallback on a throw. */
    binLabel(mediaKey: string): Promise<string>;
    /** The fit line, said (toast) — `failed` = a warning. */
    say(note: string, failed: boolean): void;
    /** Tests: the fitter / shape reader (default ffmpeg.wasm / the browser's <video>). */
    fit?: (blob: Blob, made: Wh, src: Wh) => Promise<{ blob: Blob } | null>;
    readShape?: (blob: Blob) => Promise<Wh | null>;
}

export interface LandChangeArgs {
    outUrl: string; mediaKey: string; fallbackLabel: string;
    tool: { key: string; label: string; outputMedia?: string };
    /** The shot the card is wired to (the result becomes a take on it) + the SENT clip's pixels. */
    shot?: { segmentId: string; src: Wh | null; /** The model's official name (change-card-facts engineWords) — the take's maker. */ engine: string };
    bin: { shotRowId?: string; sourceAssetId?: string; recipe: NonNullable<NonNullable<BinAssetMeta['lineage']>['recipe']>; recipeLine: string };
}

export type LandChangeResult = { ok: true; blob: Blob; url: string; label: string; note: string | null } | { ok: false; error: string };

export async function landChangeOutput(a: LandChangeArgs, d: LandChangeDeps): Promise<LandChangeResult> {
    let blob = await d.fetchBlob(a.outUrl);
    let note: string | null = null;
    const take = !!a.shot && (a.tool.outputMedia ?? 'image') === 'video';
    // TAKE SHAPE FIT (owner GO 2026-12-10): a clip that becomes a take on a shot comes back in the SENT take's pixels; the
    // maker's untouched file stays in the Bin; a fit that fails lands the maker's file with a loud line.
    if (take) {
        const { landChangeTake } = await import('@/lib/take-fit');
        const landed = await landChangeTake({
            blob, src: a.shot!.src, tool: a.tool.label,
            label: a.tool.label, // the take's own name (addSegmentVersion below) → "Day to Night · maker original 1152 × 704"
            keepOriginal: async (b, l) => { await d.putMediaToBin(b, { mediaKey: `${a.mediaKey}:maker-original`, type: 'reframe', label: l, shotRowId: a.bin.shotRowId,
                lineage: { sourceAssetId: a.bin.sourceAssetId, modifier: a.tool.key, recipeLine: `${l} (the maker's untouched file)` } }); return `${a.mediaKey}:maker-original`; },
            ...(d.fit ? { fit: d.fit } : {}), ...(d.readShape ? { readShape: d.readShape } : {}),
        });
        blob = landed.blob;
        note = landed.note;
        if (note) d.say(note, landed.failed);
    }
    const url = d.cacheUrl(a.mediaKey, blob);
    let label = a.fallbackLabel;
    try { label = await d.binLabel(a.mediaKey); } catch { /* keep fallback label */ }
    await d.putMediaToBin(blob, {
        mediaKey: a.mediaKey, type: 'reframe', label, shotRowId: a.bin.shotRowId,
        lineage: { sourceAssetId: a.bin.sourceAssetId, modifier: a.tool.key, recipe: a.bin.recipe, recipeLine: a.bin.recipeLine },
    });
    // CHANGE-IT CARDS: the TAKES RULE — a clip result made from a shot is a NEW take on that shot's clip, and the shot keeps
    // SHOWING the take it showed (take-no-switch, owner 2026-12-10: the switch is the director's own action).
    if (take) {
        const v = await d.addSegmentVersion(a.shot!.segmentId, { mediaKey: a.mediaKey, name: a.tool.label, madeBy: a.shot!.engine, card: a.tool.label, keepShown: true });
        if (!v.ok) return { ok: false, error: `${a.tool.label} made the clip (it is in the Bin as "${label}"), but it could not become a take on the shot: ${v.error}` };
    }
    return { ok: true, blob, url, label, note };
}
