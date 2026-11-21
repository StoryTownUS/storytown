/* ═══════════════════════════════════════════════════════════════
   model-matrix-shape — the Models matrix's TYPES + tiny constants (GRID 4f).
   CLIENT-SAFE: no registry, no GRID value (type-only imports). The page
   (ModelsView.tsx) imports from here; the server builder is model-matrix.ts.
   ═══════════════════════════════════════════════════════════════ */

import type { Job } from '@/lib/capability-map';
import { bestTruth, type CellFacts, type CellTruth, type TruthContext } from '@/lib/studio-bridge/cell-truth';

export type MatrixKind = 'video' | 'pictures' | 'sound' | 'finishing';
export type MatrixKindId = MatrixKind | 'study';

/** The kind tabs, in the owner's order. 'study' = "To study" (comes with the provider lists). */
export const KINDS: { kind: MatrixKindId; label: string }[] = [
    { kind: 'video', label: 'Video' },
    { kind: 'pictures', label: 'Pictures' },
    { kind: 'sound', label: 'Sound' },
    { kind: 'finishing', label: 'Finishing' },
    { kind: 'study', label: 'To study' },
];

/** Which jobs (tools) belong to which kind, in tool-row order. */
export const KIND_JOBS: Record<MatrixKind, Job[]> = {
    video: ['text-to-video', 'image-to-video', 'first-last-frame', 'keyframes', 'extend', 'video-to-video', 'audio-to-video'],
    pictures: ['text-to-image', 'image-edit'],
    sound: ['text-to-speech', 'text-to-music', 'text-to-sfx', 'audio-to-audio', 'video-to-audio'],
    finishing: ['lipsync', 'retake', 'reframe', 'upscale-video', 'refine', 'hdr', 'grade', 'colorize', 'decompress', 'upscale-image', 'remove-background', 'video-matte', 'clean-plate'],
};

/** Plain short words for the tool row and "what it does" line. */
export const TOOL_LABEL: Record<Job, string> = {
    'text-to-video': 'Text', 'image-to-video': 'Picture', 'first-last-frame': 'First + last frame', 'keyframes': 'Keyframes',
    'extend': 'Extend', 'video-to-video': 'Edit', 'audio-to-video': 'Sound-to-video', 'retake': 'Retake',
    'reframe': 'Reframe', 'upscale-video': 'Sharpen video', 'video-to-audio': 'Sound for a video', 'lipsync': 'Lip-sync',
    'hdr': 'HDR', 'video-matte': 'Remove background', 'refine': 'Refine', 'decompress': 'De-artifact', 'clean-plate': 'Clean plate',
    'grade': 'Grade', 'colorize': 'Colorize',
    'text-to-image': 'From text', 'image-edit': 'Edit', 'upscale-image': 'Sharpen picture',
    'remove-background': 'Cut out', 'text-to-speech': 'Voice', 'text-to-music': 'Music', 'text-to-sfx': 'Sound effects',
    'audio-to-audio': 'Voice change',
};

/** The grade `tool` id stored in model_grades for a job. Where the OLD per-tool tab (BRIDGE-S10) had a
 *  tool for it, it is that tab's capability id — so grades already saved still read. Else the job id. */
const OLD_TAB_TOOL: Partial<Record<Job, string>> = {
    'first-last-frame': 'keyframed-start-end', 'keyframes': 'keyframed-multi', 'image-edit': 'instruct-edit',
    'text-to-music': 'music-generation', 'text-to-sfx': 'sound-effects',
};
export const gradeTool = (job: Job): string => OLD_TAB_TOOL[job] ?? job;

/** Per-cell grade key (model + door): "<modelKey>@<colId>". */
export const cellGradeKey = (modelKey: string, colId: string) => `${modelKey}@${colId}`;

export interface MatrixColumn {
    /** The key field that opens this door, as the browser's provider config names it ('falKey', 'comfyUrl'). */
    colId: string;
    name: string;
    keyField: string;
    /** Runs on the user's own computer (ComfyUI) — "your computer" instead of a key. */
    local: boolean;
}

export interface MatrixSize {
    modelId: string;
    /** The door's setting word ('720p' / '1K' …) — WIRE + SORT ONLY, never rendered (owner rule: real pixels). */
    size: string | null;
    /** What the page shows: real pixels from pixel-table `sizeText` ('1280×704'), or 'exact size shown after the first take'.
     *  null = the door names no sizes and no pixels are known. */
    label: string | null;
    /** Price per second (video) / per picture / per run, through the Bridge price door. null = no honest number. */
    perUnit: number | null;
    /** The 8 s example (video) — or one picture / one run. */
    example: number | null;
    unit: 's' | 'picture' | 'run';
    /** True = the door's LISTED price for the model (no exact per-size estimate yet). */
    listed?: boolean;
}

export interface MatrixCell {
    colId: string;
    manifestId: string;
    modelIds: string[];
    /** The kind's jobs this door does for this model. */
    jobs: Job[];
    /** The row's jobs this door can NOT do ("no First + last frame"). */
    cantDo: Job[];
    /** Settings this door does not pass on (grid `except`; empty until bridgedev fills it). */
    except: string[];
    /** One fact set per door model in this column (GRID-HONEST): proof on file, wired, GPU, key field,
     *  closing date and THE Bridge price for this kind's job (cell-price `cellFacts`). The page words them with
     *  `cellTruth(facts, { keyBag, gpuReachable, today })` — the SAME call the AD, the menus and the run gate
     *  make. No status and no price label is decided on the server. */
    facts: CellFacts[];
    /** The real pixels (pixel-table `sizeText`) each fact's price is quoted at, parallel to `facts`. */
    priceSizeLabels: (string | null)[];
    sizes: MatrixSize[];
    lastProof: { date: string; pixels: string | null; result: string } | null;
    /** Maker-announced closing date (YYYY-MM-DD). */
    closesOn: string | null;
    /** Reached only through the same-model door table (not its own menu pick yet). */
    routedOnly: boolean;
    local: boolean;
    /** AISDK-2: 'aisdk' when every GridCell behind this column sends via the Vercel AI SDK
     *  sender right now, 'native' when none do, 'mixed' when some do and some don't (today:
     *  never — one modelId is one sender fact; kept for when a column folds >1 doorModelId). */
    sender: 'aisdk' | 'native' | 'mixed';
}

export interface MatrixRow {
    rowId: string;
    /** Identity slug of the name — the old tab's grade key. */
    modelKey: string;
    name: string;
    /** The company that MADE the model (studio-bridge/model-maker `makerOf`), never the door that sells it. */
    maker: string;
    jobs: Job[];
    /** colId → cell; a missing colId = the door doesn't sell it ("—"). */
    cells: Record<string, MatrixCell>;
    /** Every door is the director's GPU (ComfyUI): the row sits in GPU_GROUP at the bottom, never with API makers. */
    gpu: boolean;
    /** Superseded inside its maker (folded into "Older (n)"). */
    older: boolean;
}

export interface MatrixKindView {
    kind: MatrixKind;
    label: string;
    tools: { job: Job; label: string; gradeTool: string }[];
    columns: MatrixColumn[];
    rows: MatrixRow[];
}

export interface ModelMatrix {
    kinds: MatrixKindView[];
    /** "To study" count — null until the provider lists arrive. */
    toStudy: number | null;
}

/** GRID-HONEST: the words of one page cell = cellTruth of its best door model (usable first, then proven),
 *  asked with THIS browser's key bag and the live GPU answer. The page shows exactly this; the lock test
 *  compares it with listModels, the menus and the run gate. */
export function matrixCellTruth(cell: MatrixCell, ctx: TruthContext): CellTruth {
    const t = bestTruth(cell.facts, ctx);
    if (!t) throw new Error(`Models page: cell ${cell.colId} (${cell.modelIds.join(', ')}) has no door facts — the grid builder lost them.`);
    return t;
}
