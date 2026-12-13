/* ═══════════════════════════════════════════════════════════════
   Change-this-clip tools — ONE list for every place you can change a clip
   (timeline clip right-click AND a shot card's right-click on the canvas).
   the owner 2026-10-17: "finish the Muybridge redesign and the tool consolidation".

   The bottom bar MAKES something new on an empty stretch; these CHANGE a clip you
   already have. Names are the industry's words. Each tool has its own Iconly icon.
   `wired: false` = shown in the final design but not connected yet (step 2 of the
   consolidation wires each one with a real test generation).
   ═══════════════════════════════════════════════════════════════ */
import type { IconlyKey } from '@/components/icons/iconly-component';
import { gpuToolReady, LTX_GPU_TOOLS, gpuToolMakes, gpuMakesText, type GpuOutputSize } from './ltx-gpu-tools';

export type ClipToolId =
    | 'new-take' | 'make-it-4k' | 'reimagine' | 'restyle' | 'replace-character' | 'extend' | 'retake'
    | 'reframe' | 'upscale' | 'hdr' | 'lip-sync' | 'voice-changer'
    // 2026-10-18: the rest of the LTX tools (the owner: "all the tool possibles, we need to test them all")
    | 'relight' | 'day-to-night' | 'clean-plate' | 'remove-replace' | 'water' | 'layout-to-render'
    | 'refine' | 'restore' | 'colorize' | 'deblur' | 'decompress' | 'matte'
    | 'foley' | 'dub-it'
    // M-TOOLS-WIRE (2026-11-08): the tool cards, reachable from every clip menu.
    | 'merge' | 'grade'
    // LTX GPU tools (2026-11-11): official Lightricks recipes on your GPU — table + status in ./ltx-gpu-tools.ts
    | 'tiled-4k' | 'alpha-gen' | 'slow-motion' | 'cinemagraph'
    // GPU test 2026-11-14 (owner GO): the GPU video-to-video recipes as clip tools — same runner as Day to Night.
    | 'union-control' | 'gpu-reimagine'
    // maker-length-builds 2026-11-15: long videos (node docs) + the catalog's missing IC-LoRAs.
    | 'long-shot' | 'instant-shave' | 'cross-eyed'
    // draft-finish 2026-11-15: LTX's own stage 2 on a Draft take (lib/draft-finish.ts).
    | 'finish-hq'
    // GPU smoke 2026-11-15 (R2b: the AD said "Upscale 2x doesn't exist"): LTX's own upscale / refine recipes as GPU rows.
    | 'gpu-upscale-x2' | 'gpu-upscale-x4' | 'gpu-refine';

/** Where a tool runs. 'cloud-gpu' = ComfyUI on the rented GPU (Settings → Run Locally → Cloud GPU);
 *  'paid' = a provider key (LTX's own servers etc.); 'both' = either. Shown as a small badge on the row. */
export type ClipToolRuns = 'cloud-gpu' | 'paid' | 'both' | 'card';
export const RUNS_BADGE: Record<ClipToolRuns, string> = { 'cloud-gpu': 'GPU', paid: 'Key', both: '', card: '' };
export const RUNS_HINT: Record<ClipToolRuns, string> = {
    'cloud-gpu': 'runs on your Cloud GPU (Settings → Run Locally)',
    paid: 'needs a provider key — not connected yet',
    both: 'runs with your key or on your Cloud GPU',
    card: 'adds a tool card wired to this clip on the Canvas — pick the engine on the card, nothing runs until Make it',
};

export interface ClipTool {
    id: ClipToolId;
    name: string;
    /** One line, shown as the hover label. */
    what: string;
    icon: IconlyKey;
    /** Which clips it applies to. */
    on: 'video' | 'audio';
    group: 'Make it again' | 'Change it' | 'Finishing tools' | 'Repair' | 'Sound';
    runs: ClipToolRuns;
    wired: boolean;
    /** M-TOOLS-WIRE: this tool IS a canvas tool card — every clip menu adds that card, wired to the
     *  clip, through the ONE adder (`getToolCardAdder`, muybridge-handle.ts). Same kinds as ToolCardKind. */
    card?: 'matte' | 'merge' | 'grade' | 'refine' | 'upscale' | 'decompress';
    /** FINISH vs UPSCALE (owner 2026-12-08, "no duplication — ONE row per job"): this GPU recipe is an ENGINE inside
     *  another tool (its card / its Finish list), never its own menu row. The id still runs (saved data, the AD's
     *  runGpuTool) — `clipToolEngine(id)` says which tool + engine it is now. */
    engineOf?: ClipToolId;
    /** CHANGE-IT CARDS (owner GO 2026-12-08, "all of them"): this row lands the EXISTING Canvas modifier card
     *  (tool-manifest key) wired to the clip's shot — engine + words picked on the card, nothing runs until Make it.
     *  A your-GPU recipe with the same `modifier` is an ENGINE inside that card (`cardGpuEngines`), never its own row. */
    modifier?: ChangeCardKey;
    /** The words the card opens with (Day to Night on the Relight card). */
    preset?: string;
    /** LTX-LATEST (owner 2026-12-10): the cloud engine (`manifestId|modelId`) the card opens with — the maker's own model
     *  for this exact job (LTX 2.3 Quality Day to Night…). A ready your-GPU recipe for the row still wins. Never run by itself. */
    engine?: string;
}

/** The Canvas modifier cards a "Change it" row can land (keys of tool-manifest TOOL_BY_KEY — never a new card type). */
export type ChangeCardKey = 'performance-reimagine' | 'restyle' | 'replace-char' | 'relight' | 'replace-bg-video' | 'edit-video' | 'vfx';

export const CLIP_TOOLS: readonly ClipTool[] = [
    { id: 'new-take', name: 'New Take', what: 'Same first frame, new movement — a new take of this shot', icon: 'newTake', on: 'video', group: 'Make it again', runs: 'both', wired: true },
    { id: 'slow-motion', name: 'Slow Motion (your GPU)', what: 'LTX speed control: NEW footage from one still, moving slower — not your clip slowed down', icon: 'newTake', on: 'video', group: 'Make it again', runs: 'cloud-gpu', wired: gpuToolReady('slow-motion') },
    { id: 'cinemagraph', name: 'Cinemagraph (your GPU)', what: 'A living picture from this shot\'s first frame — only what you name moves (water, a neon sign), the rest stays frozen', icon: 'newTake', on: 'video', group: 'Make it again', runs: 'cloud-gpu', wired: gpuToolReady('cinemagraph') },
    { id: 'retake', name: 'Retake a Part', what: 'Re-generate only a stretch of this shot, keep the rest', icon: 'retake', on: 'video', group: 'Make it again', runs: 'paid', wired: false },
    { id: 'extend', name: 'Extend (your GPU)', what: 'Continue this shot — N more seconds after its last frame, same shot and look; the words may change each time (LTX Extend, built from the node docs)', icon: 'extend', on: 'video', group: 'Make it again', runs: 'cloud-gpu', wired: gpuToolReady('extend') },
    { id: 'long-shot', name: 'Long Shot (your GPU)', what: 'One long shot from this shot\'s first frame, past a single run\'s length — several prompts over time ("part 1 | part 2 | …"), no sound (LTX looping sampler, built from the node docs)', icon: 'extend', on: 'video', group: 'Make it again', runs: 'cloud-gpu', wired: gpuToolReady('long-shot') },

    { id: 'reimagine', name: 'Reimagine', what: 'Keep the performance and movement, change the character or the world', icon: 'reimagine', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'performance-reimagine' },
    { id: 'restyle', name: 'Restyle', what: 'Same shot and motion, a new look (Video to Video)', icon: 'restyleVideo', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'restyle' },
    { id: 'replace-character', name: 'Replace Character', what: 'Swap a person in the shot for one of your characters', icon: 'replaceChar', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'replace-char' },
    { id: 'union-control', name: 'Union Control (your GPU)', what: 'Keep this clip\'s shapes and movement (its depth, edges or pose), make a new look from your words — LTX Union Control', icon: 'restyleVideo', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('union-control'), modifier: 'restyle', engineOf: 'restyle' },
    { id: 'gpu-reimagine', name: 'Reimagine (your GPU)', what: 'Keep the performance and movement, change who or what is in it, from your words — LTX Reimagine', icon: 'reimagine', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('gpu-reimagine'), modifier: 'restyle', engineOf: 'restyle' },
    { id: 'relight', name: 'Relight', what: 'Relight an outdoor shot: a hard, low sun from the right (LTX-2.3 Relight)', icon: 'relightVideo', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'relight' },
    { id: 'day-to-night', name: 'Day to Night', what: 'Turn a day shot into night', icon: 'dayToNight', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'relight', engine: 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night', preset: 'Turn this day shot into night — same shot and movement, moonlight and practical lights.' },
    { id: 'remove-replace', name: 'Remove or Replace', what: 'Paint over something — it disappears, or becomes what you describe', icon: 'inpaintVideo', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'replace-bg-video' },
    { id: 'clean-plate', name: 'Clean Plate', what: 'Remove the people and moving things, keep the empty set', icon: 'cleanPlate', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'edit-video', engine: 'fal-ltx-quality-effects|ltx-2-3-quality-clean-plate', preset: 'Remove the people and everything that moves — keep the empty set.' },
    { id: 'water', name: 'Water', what: 'Add or fix water — waves, splashes, rain on surfaces', icon: 'water', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'vfx', engine: 'fal-ltx-quality-effects|ltx-2-3-quality-water-simulation', preset: 'Add water — waves, splashes, rain on the surfaces.' },
    { id: 'instant-shave', name: 'Instant Shave (your GPU)', what: 'Remove a beard, mustache or stubble — same person, expression and movement (LTX Instant Shave, clips up to 121 frames at 25 fps)', icon: 'restyleVideo', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('instant-shave'), modifier: 'edit-video', engineOf: 'clean-plate' },
    { id: 'cross-eyed', name: 'Cross-Eyed (your GPU)', what: 'A close-up portrait with crossed eyes — same expression and head movement (LTX-2.3 Cross-Eyed)', icon: 'restyleVideo', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('cross-eyed'), modifier: 'edit-video', engineOf: 'clean-plate' },
    { id: 'layout-to-render', name: 'Layout to Render', what: 'Grey 3D previs + one painted frame → the finished shot', icon: 'layout', on: 'video', group: 'Change it', runs: 'card', wired: true, modifier: 'restyle', engine: 'fal-ltx-quality-effects|ltx-2-3-quality-render-to-real' },

    // FINISHING TOOLS (owner GO 2026-12-08, pick B): Finish…, Upscale…, then the rest — ONE row per job (8 rows, was 13).
    // Finish… keeps the id 'make-it-4k' (saved data / the AD read it): the SAME model re-makes the take bigger; the row
    // shows only when that take's model has a finish (finish-choices `finishMenu`). Upscale… = another model, any clip.
    { id: 'make-it-4k', name: 'Finish…', what: 'Same take, re-made bigger by the model that made it — a new take; the draft stays', icon: 'upscale', on: 'video', group: 'Finishing tools', runs: 'both', wired: true },
    { id: 'upscale', name: 'Upscale…', what: 'Another model makes this clip bigger — works on any clip; pick the engine and size, an Upscale card is added', icon: 'upscale', on: 'video', group: 'Finishing tools', runs: 'card', wired: true, card: 'upscale' },
    { id: 'refine', name: 'Refine Details', what: 'Rebuild sharpness, texture and grain on soft or AI footage', icon: 'refine', on: 'video', group: 'Finishing tools', runs: 'card', wired: true, card: 'refine' },
    { id: 'hdr', name: 'SDR to HDR', what: 'Turn this shot into HDR you can grade', icon: 'hdr', on: 'video', group: 'Finishing tools', runs: 'both', wired: gpuToolReady('hdr') },
    { id: 'reframe', name: 'Reframe', what: 'Widen to 16:9 (2.39:1 if already wide) — the AI paints the missing edges (LTX Outpaint)', icon: 'reframeVideo', on: 'video', group: 'Finishing tools', runs: 'cloud-gpu', wired: gpuToolReady('reframe') },
    { id: 'matte', name: 'Matte', what: 'Cut out the main subject — no green screen (beta)', icon: 'matte', on: 'video', group: 'Finishing tools', runs: 'card', wired: true, card: 'matte' },
    { id: 'merge', name: 'Merge', what: 'Layer this clip over a background, using a Matte cut-out — free, on this computer', icon: 'merge', on: 'video', group: 'Finishing tools', runs: 'card', wired: true, card: 'merge' },
    { id: 'grade', name: 'Grade', what: 'Colour: a look in words, or exact lift / gamma / gain / LUT (free)', icon: 'colorGrade', on: 'video', group: 'Finishing tools', runs: 'card', wired: true, card: 'grade' },
    // Engines, not rows (engineOf): your-GPU recipes that live INSIDE a tool above. Same ids — old saved data and the
    // AD's runGpuTool still run them. Tiled Fusion = Upscale engine + an LTX take's Finish at 3840 × 2160 / 7680 × 4320.
    { id: 'tiled-4k', name: '4K / 8K (your GPU)', what: 'Re-renders this shot at real 4K with LTX Tiled Fusion — a 1080p shot comes out exactly 3840 × 2160 (8K: 7680 × 4320), same shot, more detail (~30 min on an A100)', icon: 'upscale', on: 'video', group: 'Finishing tools', runs: 'cloud-gpu', wired: gpuToolReady('tiled-4k'), engineOf: 'upscale' },
    { id: 'finish-hq', name: 'Finish in high quality', what: 'Draft takes only: LTX\'s own second pass — a 2× latent upscale + 3 refine steps on that take, same words and seed. A new take next to the draft; the draft is kept', icon: 'upscale', on: 'video', group: 'Finishing tools', runs: 'cloud-gpu', wired: gpuToolReady('finish-hq'), engineOf: 'make-it-4k' },
    { id: 'gpu-upscale-x2', name: 'Upscale 2x (your GPU)', what: 'Twice the size, same shot — LTX-2.5 Pixel Upscaler x2 (any clip, its sound kept)', icon: 'upscale', on: 'video', group: 'Finishing tools', runs: 'cloud-gpu', wired: gpuToolReady('gpu-upscale-x2'), engineOf: 'upscale' },
    { id: 'gpu-upscale-x4', name: 'Upscale 4x (your GPU)', what: 'Four times the size (540p → 2160p) — LTX-2.3 Pixel Upscaler x4', icon: 'upscale', on: 'video', group: 'Finishing tools', runs: 'cloud-gpu', wired: gpuToolReady('gpu-upscale-x4'), engineOf: 'upscale' },
    { id: 'gpu-refine', name: 'Refine Details (your GPU)', what: 'Sharper, finer detail at 4K, same shot — LTX Tiled Fusion with the Refine Details LoRA', icon: 'refine', on: 'video', group: 'Finishing tools', runs: 'cloud-gpu', wired: gpuToolReady('gpu-refine'), engineOf: 'refine' },
    { id: 'alpha-gen', name: 'Alpha Matte (your GPU)', what: 'A transparent cut-out of the subject — hair, smoke, glass — kept as ProRes 4444 with alpha (clips up to 145 frames, its model card)', icon: 'matte', on: 'video', group: 'Finishing tools', runs: 'cloud-gpu', wired: gpuToolReady('alpha-gen'), engineOf: 'matte' },

    { id: 'restore', name: 'Restore', what: 'Clean up old or damaged footage', icon: 'restore', on: 'video', group: 'Repair', runs: 'cloud-gpu', wired: gpuToolReady('restore') },
    { id: 'colorize', name: 'Colorize', what: 'Black-and-white footage into color', icon: 'colorize', on: 'video', group: 'Repair', runs: 'cloud-gpu', wired: gpuToolReady('colorize') },
    { id: 'deblur', name: 'Deblur', what: 'Fix soft or blurry footage', icon: 'deblur', on: 'video', group: 'Repair', runs: 'cloud-gpu', wired: gpuToolReady('deblur') },
    { id: 'decompress', name: 'Fix Compression', what: 'Remove blocky compression artifacts', icon: 'decompress', on: 'video', group: 'Repair', runs: 'card', wired: true, card: 'decompress' },

    { id: 'lip-sync', name: 'Lip-Sync', what: 'Match the mouth to a voice track', icon: 'lipSync', on: 'video', group: 'Sound', runs: 'cloud-gpu', wired: false },
    { id: 'dub-it', name: 'New Lines', what: 'Type new dialogue — same voice, lips re-synced, any language (beta)', icon: 'dubIt', on: 'video', group: 'Sound', runs: 'cloud-gpu', wired: gpuToolReady('dub-it') },
    { id: 'foley', name: 'Sound Effects', what: 'Sound effects made from what happens in the shot (foley, up to ~7 s) — a sound clip under the shot', icon: 'foley', on: 'video', group: 'Sound', runs: 'cloud-gpu', wired: gpuToolReady('foley') },
    { id: 'voice-changer', name: 'Voice Changer', what: 'Same performance, a different voice', icon: 'voiceChange', on: 'audio', group: 'Sound', runs: 'paid', wired: false },
];

export const CLIP_TOOL_GROUPS: ClipTool['group'][] = ['Make it again', 'Change it', 'Finishing tools', 'Repair', 'Sound'];

/** The rows every clip menu shows (timeline clip, shot card, Properties Tools tab): CLIP_TOOLS minus the engines that
 *  live inside another tool (`engineOf`). Lock: finish-upscale-rows-lock.test.ts. */
export const CLIP_MENU_TOOLS: readonly ClipTool[] = CLIP_TOOLS.filter(t => !t.engineOf);

/** CHANGE-IT CARDS: the your-GPU recipes that are ENGINES inside a Canvas modifier card — read from the rows above (the
 *  row's `modifier`) + the ONE GPU table (LTX_GPU_TOOLS), never a hand list. `engine` = `comfyui|<recipe>` (the same id a
 *  GRID cell of that recipe carries, so the card can skip a recipe the GRID already lists). */
export interface CardGpuEngine { toolId: ClipToolId; name: string; engine: string; ready: boolean; reason?: string }
export function cardGpuEngines(card: ChangeCardKey): CardGpuEngine[] {
    return CLIP_TOOLS.filter((t) => t.modifier === card && LTX_GPU_TOOLS[t.id]).map((t) => {
        const g = LTX_GPU_TOOLS[t.id]!;
        return { toolId: t.id, name: `LTX ${t.name.replace(/\s*\(your GPU\)\s*$/i, '')} (your GPU)`, engine: `comfyui|${g.recipe}`, ready: g.ready, ...(g.ready ? {} : { reason: g.reason ?? 'not tested on the GPU yet' }) };
    });
}

/** The your-GPU clip tool a card's picked engine (`comfyui|<recipe>`) runs — null = not a GPU recipe engine. */
export function gpuToolOfEngine(engine: string | undefined | null): ClipToolId | null {
    const m = /^comfyui\|(.+)$/.exec(engine ?? '');
    if (!m) return null;
    return (Object.keys(LTX_GPU_TOOLS) as ClipToolId[]).find((id) => LTX_GPU_TOOLS[id]!.recipe === m[1] && CLIP_TOOLS.some((t) => t.id === id && t.modifier)) ?? null;
}

/** An old row id that is now an ENGINE inside a tool → that tool + its engine (`manifestId|modelId` on your GPU, the
 *  recipe id from LTX_GPU_TOOLS — never a hand-typed id). null = the id is its own row. Saved data / AD calls read this. */
export function clipToolEngine(id: ClipToolId): { tool: ClipToolId; engine: string } | null {
    const t = CLIP_TOOLS.find(c => c.id === id);
    const recipe = LTX_GPU_TOOLS[id]?.recipe;
    return t?.engineOf && recipe ? { tool: t.engineOf, engine: `comfyui|${recipe}` } : null;
}

/* ── LTX-6 (the AD listed only the old engine grid): the AD's "what can my GPU / this clip do" answers read THIS —
   every tool in the ONE table (ltx-gpu-tools LTX_GPU_TOOLS), named as its menu row, ready = usable, the rest grayed
   with the table's own reason. Never a second list. Pure (headless-safe: listModels' catalog uses it). ── */
export interface GpuToolRow { id: ClipToolId; name: string; ready: boolean; reason?: string; makes?: string;
    /** The same row's 4K size choice (SDR to HDR · 4K): runGpuTool outputSize=4K. */
    at4k?: { ready: boolean; reason?: string; makes?: string } }

export function gpuToolRows(clip?: { width: number; height: number; seconds?: number }, outputSize?: GpuOutputSize): GpuToolRow[] {
    return (Object.keys(LTX_GPU_TOOLS) as ClipToolId[]).map((id) => {
        const t = LTX_GPU_TOOLS[id]!;
        const name = CLIP_TOOLS.find((c) => c.id === id)?.name ?? id;
        const k = t.at4k;
        return { id, name, ready: t.ready, ...(t.ready ? {} : { reason: t.reason }),
            ...(clip?.width && clip.height ? { makes: gpuMakesText(gpuToolMakes(t, clip, { outputSize })) } : {}),
            ...(k ? { at4k: { ready: k.ready, ...(k.ready ? {} : { reason: k.reason }),
                ...(clip?.width && clip.height ? { makes: gpuMakesText(gpuToolMakes(k, clip, { outputSize: '4K' })) } : {}) } } : {}) };
    });
}

/** R2e (GPU smoke 2026-11-15: "Instant Shave" ran Sound Effects; Restore / Colorize / Relight got no call): the plain
 *  words for every GPU clip tool → its id — the menu row's name (minus "(your GPU)") and the words people say for it.
 *  runGpuTool's `tool` param maps them (ad-executor repairArgs `optionNames`). Lock: gpu-smoke-fixes-lock. */
const GPU_TOOL_WORDS: Partial<Record<ClipToolId, readonly string[]>> = {
    'tiled-4k': ['4K', '8K', 'Tiled Fusion', 'Make it 4K on my GPU'], 'alpha-gen': ['Alpha', 'Alpha Gen', 'Matte on my GPU'],
    foley: ['Sound effects', 'Foley', 'SFX'], 'dub-it': ['Dub it', 'Dub', 'New line'], hdr: ['HDR'], reframe: ['Outpaint'],
    'gpu-reimagine': ['Reimagine'], 'union-control': ['Union'], 'instant-shave': ['Shave'], colorize: ['Colourise', 'Colorise', 'Colourize'],
};
export function gpuToolNames(): Record<string, ClipToolId> {
    const out: Record<string, ClipToolId> = {};
    for (const id of Object.keys(LTX_GPU_TOOLS) as ClipToolId[]) {
        const row = CLIP_TOOLS.find((c) => c.id === id)?.name;
        for (const w of [...(row ? [row, row.replace(/\s*\(your GPU\)\s*$/i, '')] : []), ...(GPU_TOOL_WORDS[id] ?? [])]) out[w] = id;
    }
    return out;
}

/** One line for the shelves (listModels / listVideoEngines): every GPU clip tool by name, ready or not yet. */
export function gpuToolsLine(): string {
    const rows = gpuToolRows();
    const ready = rows.filter((r) => r.ready).map((r) => r.name.replace(' (your GPU)', ''));
    const not = rows.filter((r) => !r.ready).map((r) => r.name.replace(' (your GPU)', ''));
    return `Clip tools on your GPU (runGpuTool, a new take): ready — ${ready.join(', ')}; not yet — ${not.join(', ')} (listGpuTools: why, and the size each makes)`;
}

/** The compact video shelf's one pointer (it sits at its 4,500-char fold): how many GPU clip tools, where to read them. */
export function gpuToolsCount(): string {
    const rows = gpuToolRows();
    const ready = rows.filter((r) => r.ready).length;
    return `GPU clip tools: ${ready} ready, ${rows.length - ready} not yet (listGpuTools)`;
}
