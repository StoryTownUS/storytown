/* ═══════════════════════════════════════════════════════════════
   model-maker — the MAKER a GRID row belongs to (GRID-HONEST item 5, mockup v3):
   the Models page and the AD group by the company that MADE the model
   (ByteDance, Google, Kling, MiniMax, Runway, LTX, Black Forest Labs …),
   never by the door that sells it (fal.ai, OpenRouter, Replicate, ComfyUI).
   GPU (ComfyUI) rows are their own group at the bottom: GPU_GROUP.

   GRID's `maker` is still the door's org (grid.ts header: "refining this is
   left to a later card"). NEED (bridgedev, grid.ts — see studio-bridge/MAP.md):
   a real `maker` field on each GridRow; then this table goes away.
   Pure + client-safe.
   ═══════════════════════════════════════════════════════════════ */

/** Name pattern → maker. First match wins. Only makers we are sure of; anything else keeps GRID's label. */
const MAKER_BY_NAME: [RegExp, string][] = [
    [/\bseedance|\bseedream|\bseedvr/i, 'ByteDance'],
    [/\bveo\b|\bgemini\b|nano banana/i, 'Google'],
    [/\bkling\b/i, 'Kling'],
    [/\bminimax\b|\bhailuo\b/i, 'MiniMax'],
    [/\bgen-4|\baleph\b|\bact-two\b/i, 'Runway'],
    [/^ltx\b/i, 'LTX'],
    [/\bflux\b/i, 'Black Forest Labs'],
    [/\bray ?\d|\bluma\b/i, 'Luma'],
    [/\bhiggsfield\b/i, 'Higgsfield'],
    [/\bgpt[- ]image\b|^tts-1\b|^gpt-4o mini tts\b/i, 'OpenAI'],
    [/\beleven|^flash v2\.5$|^multilingual v2$/i, 'ElevenLabs'],
    [/\bgrok\b/i, 'xAI'],
    [/^wan ?\d|\bqwen\b/i, 'Alibaba'], // 'Wan3.0' / 'Wan2.1' rows too (maker-guides 2026-12-10)
    [/\btopaz\b/i, 'Topaz Labs'],
    [/\bstable audio\b/i, 'Stability AI'],
    [/\bsync lipsync\b/i, 'Sync Labs'],
    [/\bhedra\b/i, 'Hedra'],
    [/\brecraft\b/i, 'Recraft'],
    [/\bbria\b/i, 'Bria'],
    [/\bakool\b/i, 'Akool'],
    [/\bworld labs\b|\bmarble\b/i, 'World Labs'],
];

/** Door org names that are NOT makers — a row only these name goes to "Other makers". */
const DOOR_ONLY = new Set(['fal.ai', 'OpenRouter', 'Replicate', 'ComfyUI']);
export const OTHER_MAKERS = 'Other makers';

/** Group order (mockup v3): these first, the rest A→Z, "Other makers" last; the GPU group always after. */
const MAKER_ORDER = ['ByteDance', 'Google', 'Kling', 'MiniMax', 'Runway', 'LTX', 'Black Forest Labs', 'Luma', 'Higgsfield'];
export function makerRank(maker: string): [number, string] {
    const i = MAKER_ORDER.indexOf(maker);
    return [i >= 0 ? i : maker === OTHER_MAKERS ? 900 : 100, maker];
}
export function compareMakers(a: string, b: string): number {
    const [ra, na] = makerRank(a), [rb, nb] = makerRank(b);
    return ra - rb || na.localeCompare(nb);
}

/** The maker of a GRID row, from its name; else GRID's label when that is a real maker; else "Other makers". */
export function makerOf(name: string, gridMaker: string): string {
    for (const [re, maker] of MAKER_BY_NAME) if (re.test(name)) return maker;
    return DOOR_ONLY.has(gridMaker) ? OTHER_MAKERS : gridMaker;
}

/** Every maker a free text names ("make it with kling, then veo"), table order. `^`/`$` anchors become word edges
 *  so a name mid-sentence counts. Used by the AD's maker prompt-guide hint (assistant-director/ad-maker-guides). */
export function makersNamedIn(text: string): string[] {
    const found = MAKER_BY_NAME
        .filter(([re]) => new RegExp(re.source.replace(/\^/g, '\\b').replace(/\$/g, '\\b'), re.flags).test(text))
        .map(([, maker]) => maker);
    return [...new Set(found)];
}
