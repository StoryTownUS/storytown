/* ═══════════════════════════════════════════════════════════════
   Change-this-clip tools — ONE list for every place you can change a clip
   (timeline clip right-click AND a shot card's right-click on the canvas).
   Alejandro 2026-10-17: "finish the Muybridge redesign and the tool consolidation".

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
    // 2026-10-18: the rest of the LTX tools (Alejandro: "all the tool possibles, we need to test them all")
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
    paid: 'runs with your LTX key',
    both: 'runs with your key or on your Cloud GPU',
    card: 'adds a tool card wired to this clip — pick its engine and press Make it there',
};

export interface ClipTool {
    id: ClipToolId;
    name: string;
    /** One line, shown as the hover label. */
    what: string;
    icon: IconlyKey;
    /** Which clips it applies to. */
    on: 'video' | 'audio';
    group: 'Make it again' | 'Change it' | 'Finish' | 'Repair' | 'Sound';
    runs: ClipToolRuns;
    wired: boolean;
    /** M-TOOLS-WIRE: this tool IS a canvas tool card — every clip menu adds that card, wired to the
     *  clip, through the ONE adder (`getToolCardAdder`, muybridge-handle.ts). Same kinds as ToolCardKind. */
    card?: 'matte' | 'merge' | 'grade' | 'refine' | 'upscale' | 'decompress';
}

export const CLIP_TOOLS: readonly ClipTool[] = [
    { id: 'new-take', name: 'New Take', what: 'Same first frame, new movement — a new take of this shot', icon: 'newTake', on: 'video', group: 'Make it again', runs: 'both', wired: true },
    // Alejandro 2026-10-18 FINAL: NOT the generic 'upscale' tool below — LTX's own 2-step finish.
    // Hidden entirely off this list (ClipToolRows' `hide` prop) unless this take is finished —
    // LTX (local GPU) re-renders in 4K; any other engine adds an Upscale card instead (M-4K).
    { id: 'make-it-4k', name: 'Make it 4K', what: 'Happy with this take? Re-renders it (LTX) or adds an Upscale card at 3840 × 2160 (any other engine).', icon: 'upscale', on: 'video', group: 'Make it again', runs: 'both', wired: true },
    { id: 'slow-motion', name: 'Slow Motion (your GPU)', what: 'LTX speed control: NEW footage from one still, moving slower — not your clip slowed down', icon: 'newTake', on: 'video', group: 'Make it again', runs: 'cloud-gpu', wired: gpuToolReady('slow-motion') },
    { id: 'cinemagraph', name: 'Cinemagraph (your GPU)', what: 'A living picture from this shot\'s first frame — only what you name moves (water, a neon sign), the rest stays frozen', icon: 'newTake', on: 'video', group: 'Make it again', runs: 'cloud-gpu', wired: gpuToolReady('cinemagraph') },
    { id: 'retake', name: 'Retake a Part', what: 'Re-generate only a stretch of this shot, keep the rest', icon: 'retake', on: 'video', group: 'Make it again', runs: 'paid', wired: false },
    { id: 'extend', name: 'Extend (your GPU)', what: 'Continue this shot — N more seconds after its last frame, same shot and look; the words may change each time (LTX Extend, built from the node docs)', icon: 'extend', on: 'video', group: 'Make it again', runs: 'cloud-gpu', wired: gpuToolReady('extend') },
    { id: 'long-shot', name: 'Long Shot (your GPU)', what: 'One long shot from this shot\'s first frame, past a single run\'s length — several prompts over time ("part 1 | part 2 | …"), no sound (LTX looping sampler, built from the node docs)', icon: 'extend', on: 'video', group: 'Make it again', runs: 'cloud-gpu', wired: gpuToolReady('long-shot') },

    { id: 'reimagine', name: 'Reimagine', what: 'Keep the performance and movement, change the character or the world', icon: 'reimagine', on: 'video', group: 'Change it', runs: 'paid', wired: true },
    { id: 'restyle', name: 'Restyle', what: 'Same shot and motion, a new look (Video to Video)', icon: 'restyleVideo', on: 'video', group: 'Change it', runs: 'paid', wired: true },
    { id: 'replace-character', name: 'Replace Character', what: 'Swap a person in the shot for one of your characters', icon: 'replaceChar', on: 'video', group: 'Change it', runs: 'paid', wired: false },
    { id: 'union-control', name: 'Union Control (your GPU)', what: 'Keep this clip\'s shapes and movement (its depth, edges or pose), make a new look from your words — LTX Union Control', icon: 'restyleVideo', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('union-control') },
    { id: 'gpu-reimagine', name: 'Reimagine (your GPU)', what: 'Keep the performance and movement, change who or what is in it, from your words — LTX Reimagine', icon: 'reimagine', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('gpu-reimagine') },
    { id: 'relight', name: 'Relight', what: 'Relight an outdoor shot: a hard, low sun from the right (LTX-2.3 Relight)', icon: 'relightVideo', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('relight') },
    { id: 'day-to-night', name: 'Day to Night', what: 'Turn a day shot into night', icon: 'dayToNight', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('day-to-night') },
    { id: 'remove-replace', name: 'Remove or Replace', what: 'Paint over something — it disappears, or becomes what you describe', icon: 'inpaintVideo', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('remove-replace') },
    { id: 'clean-plate', name: 'Clean Plate', what: 'Remove the people and moving things, keep the empty set', icon: 'cleanPlate', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('clean-plate') },
    { id: 'water', name: 'Water', what: 'Add or fix water — waves, splashes, rain on surfaces', icon: 'water', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('water') },
    { id: 'instant-shave', name: 'Instant Shave (your GPU)', what: 'Remove a beard, mustache or stubble — same person, expression and movement (LTX Instant Shave, clips up to 121 frames at 25 fps)', icon: 'restyleVideo', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('instant-shave') },
    { id: 'cross-eyed', name: 'Cross-Eyed (your GPU)', what: 'A close-up portrait with crossed eyes — same expression and head movement (LTX-2.3 Cross-Eyed)', icon: 'restyleVideo', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('cross-eyed') },
    { id: 'layout-to-render', name: 'Layout to Render', what: 'Grey 3D previs + one painted frame → the finished shot', icon: 'layout', on: 'video', group: 'Change it', runs: 'cloud-gpu', wired: gpuToolReady('layout-to-render') },

    // "Make it 4K / 8K" on your GPU (owner 2026-11-11): LTX-2.5 Tiled Fusion — exact 3840×2160 / 7680×4320 out (LTX-4 tail scales the /32 canvas back).
    { id: 'tiled-4k', name: '4K / 8K (your GPU)', what: 'Re-renders this shot at real 4K with LTX Tiled Fusion — a 1080p shot comes out exactly 3840 × 2160 (8K: 7680 × 4320), same shot, more detail (~30 min on an A100)', icon: 'upscale', on: 'video', group: 'Finish', runs: 'cloud-gpu', wired: gpuToolReady('tiled-4k') },
    { id: 'finish-hq', name: 'Finish in high quality', what: 'Draft takes only: LTX\'s own second pass — a 2× latent upscale + 3 refine steps on that take, same words and seed. A new take next to the draft; the draft is kept', icon: 'upscale', on: 'video', group: 'Finish', runs: 'cloud-gpu', wired: gpuToolReady('finish-hq') },
    // R2b (GPU smoke 2026-11-15): LTX's pixel upscalers + Refine Details on your GPU — the same runner as 4K / 8K.
    { id: 'gpu-upscale-x2', name: 'Upscale 2x (your GPU)', what: 'Twice the size, same shot — LTX-2.5 Pixel Upscaler x2 (any clip, its sound kept)', icon: 'upscale', on: 'video', group: 'Finish', runs: 'cloud-gpu', wired: gpuToolReady('gpu-upscale-x2') },
    { id: 'gpu-upscale-x4', name: 'Upscale 4x (your GPU)', what: 'Four times the size (540p → 2160p) — LTX-2.3 Pixel Upscaler x4', icon: 'upscale', on: 'video', group: 'Finish', runs: 'cloud-gpu', wired: gpuToolReady('gpu-upscale-x4') },
    { id: 'gpu-refine', name: 'Refine Details (your GPU)', what: 'Sharper, finer detail at 4K, same shot — LTX Tiled Fusion with the Refine Details LoRA', icon: 'refine', on: 'video', group: 'Finish', runs: 'cloud-gpu', wired: gpuToolReady('gpu-refine') },
    { id: 'alpha-gen', name: 'Alpha Matte (your GPU)', what: 'A transparent cut-out of the subject — hair, smoke, glass — kept as ProRes 4444 with alpha (clips up to 145 frames, its model card)', icon: 'matte', on: 'video', group: 'Finish', runs: 'cloud-gpu', wired: gpuToolReady('alpha-gen') },
    { id: 'reframe', name: 'Reframe', what: 'Widen to 16:9 (2.39:1 if already wide) — the AI paints the missing edges (LTX Outpaint)', icon: 'reframeVideo', on: 'video', group: 'Finish', runs: 'cloud-gpu', wired: gpuToolReady('reframe') },
    { id: 'upscale', name: 'Upscale', what: 'Sharper, higher resolution', icon: 'upscale', on: 'video', group: 'Finish', runs: 'card', wired: true, card: 'upscale' },
    { id: 'hdr', name: 'SDR to HDR', what: 'Turn this shot into HDR you can grade', icon: 'hdr', on: 'video', group: 'Finish', runs: 'both', wired: gpuToolReady('hdr') },
    { id: 'refine', name: 'Refine Details', what: 'Rebuild sharpness, texture and grain on soft or AI footage', icon: 'refine', on: 'video', group: 'Finish', runs: 'card', wired: true, card: 'refine' },
    { id: 'matte', name: 'Matte', what: 'Cut out the main subject — no green screen (beta)', icon: 'matte', on: 'video', group: 'Finish', runs: 'card', wired: true, card: 'matte' },
    { id: 'merge', name: 'Merge', what: 'Layer this clip over a background, using a Matte cut-out — free, on this computer', icon: 'merge', on: 'video', group: 'Finish', runs: 'card', wired: true, card: 'merge' },
    { id: 'grade', name: 'Grade', what: 'Colour: a look in words, or exact lift / gamma / gain / LUT (free)', icon: 'colorGrade', on: 'video', group: 'Finish', runs: 'card', wired: true, card: 'grade' },

    { id: 'restore', name: 'Restore', what: 'Clean up old or damaged footage', icon: 'restore', on: 'video', group: 'Repair', runs: 'cloud-gpu', wired: gpuToolReady('restore') },
    { id: 'colorize', name: 'Colorize', what: 'Black-and-white footage into color', icon: 'colorize', on: 'video', group: 'Repair', runs: 'cloud-gpu', wired: gpuToolReady('colorize') },
    { id: 'deblur', name: 'Deblur', what: 'Fix soft or blurry footage', icon: 'deblur', on: 'video', group: 'Repair', runs: 'cloud-gpu', wired: gpuToolReady('deblur') },
    { id: 'decompress', name: 'Fix Compression', what: 'Remove blocky compression artifacts', icon: 'decompress', on: 'video', group: 'Repair', runs: 'card', wired: true, card: 'decompress' },

    { id: 'lip-sync', name: 'Lip-Sync', what: 'Match the mouth to a voice track', icon: 'lipSync', on: 'video', group: 'Sound', runs: 'cloud-gpu', wired: false },
    { id: 'dub-it', name: 'New Lines', what: 'Type new dialogue — same voice, lips re-synced, any language (beta)', icon: 'dubIt', on: 'video', group: 'Sound', runs: 'cloud-gpu', wired: gpuToolReady('dub-it') },
    { id: 'foley', name: 'Sound Effects', what: 'Sound effects made from what happens in the shot (foley, up to ~7 s) — a sound clip under the shot', icon: 'foley', on: 'video', group: 'Sound', runs: 'cloud-gpu', wired: gpuToolReady('foley') },
    { id: 'voice-changer', name: 'Voice Changer', what: 'Same performance, a different voice', icon: 'voiceChange', on: 'audio', group: 'Sound', runs: 'paid', wired: false },
];

export const CLIP_TOOL_GROUPS: ClipTool['group'][] = ['Make it again', 'Change it', 'Finish', 'Repair', 'Sound'];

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
