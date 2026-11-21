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
export function finishingSizes(aspect: string | null | undefined): PixelChoice[] {
    const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec((aspect ?? '').trim());
    const rw = m ? Number(m[1]) : 16;
    const rh = m ? Number(m[2]) : 9;
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    return [2160, 1440, 1080].map(short => {
        const [w, h] = rw >= rh ? [even(short * rw / rh), short] : [short, even(short * rh / rw)];
        return { w, h, label: `${w} × ${h}` };
    });
}

/** `${w}x${h}` — the id a Size pick is stored/compared under. */
export function sizeId(p: { w: number; h: number }): string {
    return `${p.w}x${p.h}`;
}
