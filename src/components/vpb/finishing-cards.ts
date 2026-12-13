/* ═══════════════════════════════════════════════════════════════
   finishing-cards — TOOLS-B4 (owner, 2026-11-07): the three "finishing" tool
   cards that take ONE clip in and give ONE clip out — Refine Details, Upscale,
   Decompression. ONE table says what each card is (node type, grid job, name,
   which settings rows it draws); ONE component (`MuybridgeFinishingNode.tsx`)
   draws all three on the shared `ToolCardShell`, and ONE run module
   (`ltx/finishing-card-run.ts`) runs them through `runFinishingTool`.

   Engines are NEVER listed here — the card reads `toolEngines(job, ctx)` (the
   grid). A job with no grid cell (refine / decompress today) shows
   "no engine yet" and its Make it is disabled with that reason.
   Pure: no React, no store.
   ═══════════════════════════════════════════════════════════════ */
import type { GridJob } from '@/lib/studio-bridge/grid';
import { upscaleOutputs } from '@/lib/studio-bridge/upscale-outputs';

export type FinishingKind = 'refine' | 'upscale' | 'decompress';

export interface FinishingCardSpec {
    kind: FinishingKind;
    /** React Flow node type (registered in MuybridgeNodeGraph `nodeTypes` + TOOL_CARD_TYPES). */
    nodeType: string;
    /** The grid job the Engine row reads (`toolEngines(job, ctx)`) and Make it runs. */
    job: GridJob;
    /** Card header name + the right-click Tools menu row (owner words). */
    name: string;
    /** Tools menu one-liner. */
    blurb: string;
    /** Node id prefix (identity by id). */
    idPrefix: string;
    strength: boolean;
    size: boolean;
    prompt: boolean;
}

export const FINISHING_CARDS: Readonly<Record<FinishingKind, FinishingCardSpec>> = {
    refine: {
        kind: 'refine', nodeType: 'refineNode', job: 'refine', name: 'Refine Details', idPrefix: 'refine',
        blurb: 'Bring back fine detail in a clip (grain, skin, edges) at a real size.',
        strength: true, size: true, prompt: true,
    },
    upscale: {
        kind: 'upscale', nodeType: 'upscaleNode', job: 'upscale-video', name: 'Upscale', idPrefix: 'upscale',
        blurb: 'Make a clip bigger — pick the real size you want.',
        strength: false, size: true, prompt: false,
    },
    decompress: {
        kind: 'decompress', nodeType: 'decompressNode', job: 'decompress', name: 'Decompression', idPrefix: 'decompress',
        blurb: 'Clean the blocky compression marks out of a clip.',
        strength: true, size: false, prompt: false,
    },
};

/** Menu / test order. */
export const FINISHING_KINDS: readonly FinishingKind[] = ['refine', 'upscale', 'decompress'];

export const FINISHING_NODE_TYPES: readonly string[] = FINISHING_KINDS.map(k => FINISHING_CARDS[k].nodeType);

export function finishingSpecForNodeType(nodeType: string | undefined): FinishingCardSpec | undefined {
    return FINISHING_KINDS.map(k => FINISHING_CARDS[k]).find(s => s.nodeType === nodeType);
}

/** The maker default the Strength slider is centred on (mockup `.cook`, 0 … 2 × default). */
export const FINISHING_STRENGTH_DEFAULT = 1;

export interface PixelChoice { w: number; h: number; label: string }

/** Real pixels for the project's aspect (owner: "3840 × 2160 ▾", never "4K").
 *  Three targets on the SHORT edge 2160 / 1440 / 1080; the long edge follows the ratio,
 *  rounded to an even number (video encoders need even sizes). Biggest first. */
export function finishingSizes(aspect: string | null | undefined, shorts: readonly number[] = [2160, 1440, 1080]): PixelChoice[] {
    const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec((aspect ?? '').trim());
    const rw = m ? Number(m[1]) : 16;
    const rh = m ? Number(m[2]) : 9;
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    return shorts.map(short => {
        const [w, h] = rw >= rh ? [even(short * rw / rh), short] : [short, even(short * rh / rw)];
        return { w, h, label: `${w} × ${h}` };
    });
}

/** `${w}x${h}` — the id a Size pick is stored/compared under. */
export function sizeId(p: { w: number; h: number }): string {
    return `${p.w}x${p.h}`;
}

/** rehearsal 3 G9 (2026-11-28): the Upscale card's sizes reach down to 720 on the short side — SeedVR2's smallest
 *  wire size (fal: target_resolution 720p | 1080p | 1440p | 2160p) and what Kling O3 Edit needs (sourceMinPx 720). */
/** UPRES LADDER (2026-12-08): + 4320 (7680 × 4320, 8K) — shown only for an engine whose maker allows it. */
export const UPSCALE_SHORT_EDGES: readonly number[] = [4320, 2160, 1440, 1080, 720];

/** The Upscale card's short edges for the PICKED engine: only those up to its own max (`upscaleMaxShortEdgeOf`, read
 *  from the manifest — never a hand list here). No max known → the old top, 2160. */
export function upscaleShortEdgesFor(maxShort = 2160): number[] {
    return UPSCALE_SHORT_EDGES.filter(e => e <= maxShort);
}

/** The Upscale card's default Size: the SMALLEST one bigger than the clip (an upscale costs by the output's pixels —
 *  never 4K unasked; a 1536×672 clip → 720 short side, just what "Upscale first" for Kling needs). Clip size unknown,
 *  or already as big as the biggest → the biggest (the old default). */
export function defaultUpscaleSize(sizes: readonly PixelChoice[], source?: { w?: number; h?: number }): PixelChoice {
    const short = source?.w && source?.h ? Math.min(source.w, source.h) : 0;
    if (!short) return sizes[0];
    const bigger = sizes.filter(s => Math.min(s.w, s.h) > short);
    return bigger.length ? bigger.reduce((a, b) => (Math.min(a.w, a.h) <= Math.min(b.w, b.h) ? a : b)) : sizes[0];
}

/** The Size a card SENDS when nobody picked one — the card's shown default, the run's (card button AND the AD) and the
 *  pay card's price all read THIS, so the price is for the size that runs. SOURCE-SIZE TRUTH (owner 2026-12-08): Upscale
 *  = the picked engine's SMALLEST real output from the clip's MEASURED pixels (upscale-outputs `upscaleOutputs`, the
 *  clip's own shape — never the project's); clip unmeasured or no engine = undefined (the run is refused in plain words).
 *  Others = the biggest. undefined = this card has no Size row. */
export function cardDefaultSize(kind: FinishingKind, aspect: string | null | undefined, source?: { w?: number; h?: number }, engineId?: string): (PixelChoice & { target?: string }) | undefined {
    if (!FINISHING_CARDS[kind].size) return undefined;
    if (kind === 'upscale') {
        if (!source?.w || !source.h || !engineId) return undefined;
        const r = upscaleOutputs(engineId, { w: source.w, h: source.h })[0];
        return r ? { w: r.w, h: r.h, label: r.label, ...(r.target ? { target: r.target } : {}) } : undefined;
    }
    return finishingSizes(aspect)[0];
}
