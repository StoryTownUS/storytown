/* What made an exported file — the IPTC digital source type in its notice and Content Credentials (Phase 4 step 5).
   ONE rule for every export button and AD tool, so no lane invents its own. It NEVER guesses: when we don't know,
   it answers `undefined`, and the credential then only says the file was opened and noticed (manifest.ts).
   - Made in the app from nothing (a shot, angle, POV, generation, transition, or anything with a recipe and no
     source) → AI ('trainedAlgorithmicMedia').
   - Changed from another Bin item → follow the chain to where it started: an AI start stays AI; an imported start
     changed by an AI tool (expand, edit, upscale, angle, POV…) → 'compositeWithTrainedAlgorithmicMedia'; an imported
     start only re-framed → unknown (a crop isn't AI, and we don't know what made the import).
   - Imported, Bible picture without a recipe, sound → unknown.
   - A film: AI if ANY clip is AI-made or AI-changed ('compositeWithTrainedAlgorithmicMedia'), else unknown.
   Identity by id, never position; a loop or missing link → unknown. */
import type { BinAsset, BinAssetType } from '@/lib/schema';
import type { DigitalSource } from './notice.ts';

const MADE_BY_AI: ReadonlySet<BinAssetType> = new Set(['shot', 'angle', 'pov', 'expand', 'gen', 'transition']);
const AI_CHANGE: ReadonlySet<BinAssetType> = new Set(['angle', 'pov', 'expand', 'edit', 'upscale', 'gen', 'shot', 'transition']);

type Find = (id: string) => BinAsset | undefined;

/** 'ai' = made by AI from nothing; 'import' = came from outside; null = can't tell. */
function origin(a: BinAsset, find: Find, seen: Set<string>): { start: 'ai' | 'import' | null; aiChanged: boolean } {
    if (seen.has(a.id) || seen.size > 64) return { start: null, aiChanged: false };
    seen.add(a.id);
    const src = a.lineage?.sourceAssetId;
    if (src) {
        const parent = find(src);
        if (!parent) return { start: null, aiChanged: false };
        const up = origin(parent, find, seen);
        return { start: up.start, aiChanged: up.aiChanged || AI_CHANGE.has(a.type) };
    }
    if (a.type === 'import') return { start: 'import', aiChanged: false };
    if (MADE_BY_AI.has(a.type) || a.lineage?.recipe) return { start: 'ai', aiChanged: false };
    return { start: null, aiChanged: false };
}

export function digitalSourceForAsset(asset: BinAsset, find: Find): DigitalSource | undefined {
    if (asset.type === 'audio') return undefined;
    const o = origin(asset, find, new Set());
    if (o.start === 'ai') return 'trainedAlgorithmicMedia';
    if (o.start === 'import' && o.aiChanged) return 'compositeWithTrainedAlgorithmicMedia';
    return undefined;
}

/** A cut film: any AI-made or AI-changed clip makes the whole film a composite with AI; otherwise unknown. */
export function digitalSourceForFilm(clipAssets: (BinAsset | undefined)[], find: Find): DigitalSource | undefined {
    return clipAssets.some(a => a && digitalSourceForAsset(a, find) !== undefined)
        ? 'compositeWithTrainedAlgorithmicMedia'
        : undefined;
}
