/* ═══════════════════════════════════════════════════════════════
   LTX GPU tools (owner 2026-11-11: "this is the time we connect the LTX tools to our system").
   ONE table: which clip tool runs which recipe on your GPU, and whether it may run.
   A tool is READY only when its recipe is Lightricks' official graph (workflows/<recipe>/manifest.json
   `officialRecipe`), every node + model file was on the rented GPU (workflows/ltx-pod-snapshot.json) and a
   smoke render passed (workflows/<recipe>/SMOKE.md). Otherwise it is grayed with the real reason.
   Status of every tool: workflows/LTX-TOOLS-STATUS.md. Guard: src/__tests__/ltx-gpu-tools.test.ts.
   Pure data + pure helpers — imported by the clip menus, the runner (use-segment-runner) and the AD.
   ═══════════════════════════════════════════════════════════════ */
import type { ClipToolId } from './clip-tools';
import { extendFrames, ltxFramesFor, type MakerChoices } from './maker-settings';

export type GpuOutputSize = 'FullHD' | '4K' | '8K';

/** How the made file is read back after a run (HONESTY step 3), on top of "it opens, its W×H and length":
 *  size = W×H within one 32-px latent step + length · exact-size = the exact W×H (Tiled Fusion's tail scales to it) ·
 *  alpha = the ProRes 4444 master really carries an alpha plane · exr16 = the saved EXR zip holds ≥1 EXR, every frame
 *  16-bit half, the right W×H and frame count · sound = a sound stream. */
export type GpuReadBack = 'size' | 'exact-size' | 'alpha' | 'exr16' | 'sound';

export interface LtxGpuTool {
    recipe: string;
    readBack: GpuReadBack;
    /** smoke-passed + pod-checked = runs. false = grayed, `reason` says why (shown on the row + to the AD). */
    ready: boolean;
    reason?: string;
    /** How the made clip is sized: the clip's own size, 2x it, Tiled Fusion's FullHD/4K/8K ladder, or (2.3 graphs)
     *  `frame` = the exact W×H at the clip's shape (Relight ball / Dub-It two stages) and `reframe` = a new shape.
     *  `pad` = the clip's own W×H (≤ 1920×1088), padded to /32 inside the graph and cropped back (Alpha Gen, SDR to HDR);
     *  `restore` = Restore's aspect canvas + exact tail, never smaller than the clip (restoreOutputSize). */
    size: 'clip' | 'x2' | 'x4' | 'tiled' | 'fixed' | 'frame' | 'reframe' | 'pad' | 'restore';
    /** The recipe makes a SOUND (Foley): it lands as a sound clip under the video clip, not a video take. */
    output?: 'sound';
    /** The director must type words for it (New Lines = the new line); the menu asks, the AD must pass them. */
    needsWords?: string;
    /** The words the LoRA was trained on (its README), `{scene}` = the director's description of the shot. */
    promptTemplate?: string;
    /** The made file is a professional master kept next to a viewable preview: ProRes 4444 + alpha, or (SDR to HDR)
     *  the 16-bit EXR frame sequence as ONE zip take (the HLG preview is the take you see). */
    master?: 'prores-alpha' | 'exr-zip';
    /** The recipe starts from the clip's FIRST FRAME (a still), not the clip (Slow Motion is image → video). */
    fromFirstFrame?: boolean;
    /** Slow Motion's speed input (0.5 = 2× slower). */
    speed?: number;
    /** Made at the clip's own shape with this long side (/32) — width/height inputs (Cinemagraph: card best 512×704). */
    longSide?: number;
    /** The SAME row's 4K size choice (SDR to HDR: "Normal" = this, "4K" = Lightricks' Tiled Fusion SDR→HDR graph). */
    at4k?: LtxGpuTool;
    /** The recipe's role for the clip when it isn't `source_video` (Union Control: `control_video`). */
    sourceRole?: 'control_video';
    /** The recipe's stage 1 scales the clip's SHORTER side to this (Union Control / Reimagine: 544, then /64) and its
     *  stage 2 doubles it — the made size (2× the stage-1 canvas) is said before the run. */
    shortSide?: number;
    /** The recipe's working shorter side = its `workingShortSide` maker setting's default (the LoRA card's training size,
     *  maker-recipes 2026-11-14): the clip is made at this short side, not its own. Lock: maker-recipes-lock. */
    workingShort?: number;
    /** Longest clip the card allows, in frames at `fps` (the recipe resamples to `fps` first) or at the clip's own rate
     *  (no `fps`). Longer = refused before anything is sent (never a silent cut). */
    maxFrames?: number;
    fps?: number;
    /** Fixed recipe inputs sent with every run (Reimagine: structure on, motion off). */
    inputs?: Record<string, string | number>;
    /** Node ids whose `attention_strength` must equal the strength sent (the Reimagine manifest's rule). */
    attention?: Record<string, number>;
    /** Extend (LTXVExtendSampler): the made clip = the old frames (1 + 8k) + 8·ceil(extendSeconds·fps/8) new ones. */
    extend?: true;
    /** Long shot (LTXVLoopingSampler): a new long shot from the clip's first frame at its shape, `seconds` setting long. */
    long?: true;
    /** Finish in high quality (draft-finish): runs ONLY on a Draft take and carries that take's words + seed + fps
     *  (the runner reads them from the take's record). The prompt goes to the recipe's `motion_prompt` role. */
    fromDraft?: true;
}

/** Max shorter side a single-stage IC-LoRA pass takes (1920×1088 class, the LoRA READMEs). */
const MAX_SHORT = 1088;

export const LTX_GPU_TOOLS: Partial<Record<ClipToolId, LtxGpuTool>> = {
    'tiled-4k': { recipe: 'ltx-tiled-fusion-4k', ready: true, readBack: 'exact-size', size: 'tiled' }, // smoke PASS 2026-11-11: 1920×1080 → 3840×2176, 1696 s; LTX-4 tail T1 → exact 3840×2160 (tail pod-checked 2026-11-12)
    // R2b (GPU smoke 2026-11-15, the AD said "Upscale 2x doesn't exist"): workflows/ltx-upscale-x2 smoke PASS 2026-11-12
    // (384×192 → 768×384 in 48 s, looked at). x4 + Refine Details ran their smokes but are not cleared yet (their reasons).
    'gpu-upscale-x2': { recipe: 'ltx-upscale-x2', ready: true, readBack: 'size', size: 'x2' },
    'gpu-upscale-x4': { recipe: 'ltx-upscale-x4', ready: false, readBack: 'size', size: 'x4',
        reason: 'its only GPU test ran on a tiny 192×96 clip and re-invented details (paint, clothes, hats) — the real 540p → 2160p check is not done yet (workflows/ltx-upscale-x4/SMOKE.md)' },
    'gpu-refine': { recipe: 'ltx-refine-details', ready: false, readBack: 'exact-size', size: 'tiled',
        promptTemplate: 'The same scene, sharper and more detailed, fine textures, clean edges. {scene}',
        reason: 'its GPU test render passed (768×384 → 1920×960 in 362 s) but nobody has looked at its frames yet — it turns on after a looked-at test (workflows/ltx-refine-details/SMOKE.md)' },
    'alpha-gen': { recipe: 'ltx-alpha-gen', ready: true, readBack: 'alpha', size: 'pad', master: 'prores-alpha', maxFrames: 145 }, // smoke PASS 2026-11-11 (2nd, alpha fixed): ProRes 4444 yuva444p12le in 53 s
    'clean-plate': {
        recipe: 'ltx-clean-plate', ready: true, readBack: 'size', size: 'clip', workingShort: 576, fps: 25, // smoke PASS 2026-11-11: 768×384 2 s in 58 s
        promptTemplate: 'An empty clean plate of the exact same location: identical background, environment, structures and lighting as the source video, with no people, no humans, no figures, and no body parts such as arms, hands or legs anywhere in the frame. Static photorealistic footage, natural light, high detail. {scene}',
    },
    'day-to-night': {
        recipe: 'ltx-day-to-night', ready: true, readBack: 'size', size: 'clip', workingShort: 448, fps: 24, maxFrames: 97, // smoke PASS 2026-11-11: 768×384 2 s in 53 s
        promptTemplate: 'A realistic nighttime scene, photorealistic moonlight, deep natural shadows. {scene} Only the lighting changes from day to night; identical composition, framing, camera movement and motion.',
    },
    restore: { recipe: 'ltx-restore', ready: true, readBack: 'exact-size', size: 'restore', // smoke PASS 2026-11-11: → 1920×960 (FullHD ladder) in 361 s; maker-recipes: qHD tiles, aspect canvas, exact tail
        promptTemplate: '{scene}. Restored archival film footage, clean, stable, natural period colours and light.' },
    colorize: { recipe: 'ltx-colorize', ready: true, readBack: 'size', size: 'clip', workingShort: 544, // smoke PASS 2026-11-11: 768×384 2 s in 53 s
        // {trigger} = the recipe's triggerPhrase setting (card: COLORIZE), filled in the graph (StringReplace) — shown + editable.
        promptTemplate: 'Reference shows {scene}, rendered in monochrome. Edited shows the same scene with natural colors restored. {trigger} {scene}, in vivid natural colors. Subject identity, framing, and background geometry are identical to the reference; only color information differs between reference and edited.' },
    deblur: { recipe: 'ltx-deblur', ready: true, readBack: 'size', size: 'clip', workingShort: 544, // smoke PASS 2026-11-11: 768×384 2 s in 53 s
        promptTemplate: 'Reference shows {scene}, heavily out of focus with soft defocused blur and no fine detail. Edited shows the same scene in sharp focus with crisp detail and clean edges. {trigger} {scene} Subject identity, framing, and background geometry are identical to the reference; only focus and sharpness differ between reference and edited.' },
    water: { recipe: 'ltx-water', ready: true, readBack: 'size', size: 'clip', workingShort: 1088, fps: 24, maxFrames: 185, // smoke PASS 2026-11-11: 768×384 2 s in 53 s
        promptTemplate: 'Reference shows the scene. Edited shows the same scene with water added. {trigger} {scene}. Subject identity, clothing, framing, and background geometry are identical to the reference; only water-related elements differ between reference and edited.' },
    // Owner 2026-11-12: Slow Motion must slow the director's ACTUAL clip. Lightricks' LoRA can't (its card), so grayed.
    // GPU test 2026-11-14 (owner: "Union Control / Reimagine can't be reached — fix it"): the shipped v2 recipes as
    // clip tools on the SAME runner (new take, read-back). Their live run on the owner's A100 is the smoke.
    'union-control': { recipe: 'ltx-union-control-v2', ready: true, readBack: 'size', size: 'clip', shortSide: 544, sourceRole: 'control_video',
        needsWords: 'the new look in words (what the shot becomes)' },
    'gpu-reimagine': { recipe: 'ltx-reimagine-combined-v2', ready: true, readBack: 'size', size: 'clip', shortSide: 544,
        needsWords: 'who or what the performer becomes',
        // maker-recipes 2026-11-14: = the official Union Control graph (the Motion-Track LoRA + its guide are gone); the
        // guide strength is the recipe's guideStrength setting at the maker default (1.0).
    },
    // maker-length-builds 2026-11-15 — BUILT FROM NODE DOCS (no official LTX example; manifest `source` says so).
    // Pod-checked (every node + file on the GPU's list); grayed until a smoke render PASSES (this table's rule).
    extend: { recipe: 'ltx-extend', ready: true, /* GPU smoke PASS 2026-11-15, see workflows/<id>/SMOKE.md */ readBack: 'size', size: 'clip', extend: true,
        needsWords: 'what happens in the new seconds' },
    'long-shot': { recipe: 'ltx-long-shot', ready: true, /* GPU smoke PASS 2026-11-15 (with opening picture), see workflows/ltx-long-shot/SMOKE.md */ readBack: 'size', size: 'clip', long: true, fromFirstFrame: true,
        needsWords: 'the prompts over time, one per part, separated by |' },
    // The docs' IC-LoRA catalog: Instant Shave = the LTX-2.5 generic V2V workflow + the (2.3) adapter card; Cross-Eyed =
    // LTX-2.3-only (2.3 V2V graph + stack). Built like the other V2V tools; grayed until smoked.
    'instant-shave': { recipe: 'ltx-instant-shave', ready: false, reason: 'not test-run on a face yet: its first GPU run (2026-11-15) passed on a shot with no person — it turns on after a run on a face is looked at', readBack: 'size', size: 'clip', workingShort: 544, fps: 25, maxFrames: 121,
        promptTemplate: '{trigger} {scene}, completely smooth and clean-shaven, bare skin, no beard, no stubble, no facial hair.' },
    'cross-eyed': { recipe: 'ltx-cross-eyed', ready: false, reason: 'not test-run on a face yet: its first GPU run (2026-11-15) passed on a shot with no person — it turns on after a run on a face is looked at', readBack: 'size', size: 'clip', workingShort: 544,
        promptTemplate: 'A close-up portrait video of {scene} with permanent severe convergent strabismus. Both eyes are continuously turned inward toward the nose throughout the shot. The subject maintains natural facial expression, head movement, lighting, and camera framing.' },
    'slow-motion': { recipe: 'ltx-slow-motion', ready: false, readBack: 'size', size: 'fixed', fromFirstFrame: true, speed: 0.5,
        reason: 'Lightricks\' Slow-Motion LoRA only makes NEW footage from one still (its model card: "Modality: image-to-video", video restyling out of scope) — it cannot slow down your clip, and Lightricks publishes no video retime recipe (checked 2026-11-12)' },
    // Lightricks' Cinemagraph LoRA on the official T2V/I2V graph its card names: built + pod-checked, smoke FAILED by eye.
    cinemagraph: { recipe: 'ltx-cinemagraph', ready: false, readBack: 'size', size: 'fixed', fromFirstFrame: true, longSide: 768,
        // CINEMAGRAPH_MOTION = the recipe's triggerPhrase setting, joined in front AFTER Prompt Enhance (it can't be rewritten away).
        promptTemplate: 'tripod locked-off static camera, zero camera movement, only {scene} moves, everything else stays perfectly still, seamless natural loop',
        reason: 'the official distilled LTX graph with the Cinemagraph LoRA moved the camera and the whole scene in both GPU smokes (2026-11-12) — not a cinemagraph; the LoRA card\'s own settings (30 steps, guidance 4, STG) need a different graph that is not built yet' },
    'layout-to-render': { recipe: 'ltx-layout-to-render', ready: false, readBack: 'size', size: 'clip',
        reason: 'the recipe passed its GPU smoke, but it needs a painted look frame and the app has no picker for it on a clip yet' },
    // LTX-2.3 tools (2026-11-12): the 2.3 encoder comfy_gemma_3_12B_it IS on the pod (the last job misread it).
    relight: { recipe: 'ltx-relight', ready: true, readBack: 'size', size: 'frame', // smoke PASS 2026-11-12: 768×384 2 s in 106 s (official ball: hard low sun from the right)
        promptTemplate: 'relight the video to match the light-direction ball. hard low-angle sunlight from the right. {scene}' },
    'dub-it': { recipe: 'ltx-dub-it', ready: true, readBack: 'sound', size: 'frame', needsWords: 'the new line the person says', // smoke PASS 2026-11-12: 768×384 2 s in 48 s
        promptTemplate: 'The person in the shot, speaking saying: "{scene}"' },
    // The 2.5 Outpaint graph (2.3 In/Outpaint IC-LoRA on the 2.5 base): smoke PASS 2026-11-12 512×384 → 704×384 in 137 s.
    // The 2.3 graph (ltx-outpaint) ran too but left coloured seam bands at both borders — not used.
    reframe: { recipe: 'ltx-outpaint-25', ready: true, readBack: 'size', size: 'reframe' },
    foley: { recipe: 'ltx-foley', ready: true, readBack: 'sound', size: 'clip', output: 'sound', // smoke PASS 2026-11-12 (2nd, STG off): 2.01 s MP3 in 116 s
        promptTemplate: '{scene}. No speech is present. No music is present.' },
    'remove-replace': { recipe: 'ltx-inpaint', ready: false, readBack: 'size', size: 'clip',
        reason: 'needs a mask painter for clips (the app paints masks on pictures only) — Reframe runs the same In/Outpaint model' },
    // SDR to HDR: smoke PASS 2026-11-12 (768×384 2 s, 380 s): HLG BT.2020 10-bit preview + 49 half-float ACEScg EXRs.
    // draft-finish 2026-11-15: LTX's stage 2 (latent x2 upscaler + 3 refine steps, distilled, CFG 1) on a Draft take =
    // workflows/ltx-upscale-2x (the Two_Stage_Distilled file minus stage 1). Pod-checked (every node + file on the GPU's
    // list); the current graph has no smoke render yet → grayed until one PASSES (this table's rule).
    'finish-hq': { recipe: 'ltx-2.5-upscale-2x', ready: true, readBack: 'size', size: 'x2', fromDraft: true },
        // smoke PASS 2026-11-15: real 960×544 5.04 s draft → 1920×1088 5.04 s, sound kept, 414 s on the A100; looked at.
    hdr: { recipe: 'ltx-sdr-to-hdr', ready: true, readBack: 'exr16', size: 'pad', master: 'exr-zip',
        // 4K: the official V2V_TiledFusion_SDR_to_HDR graph + the LTX-4 exact-size tail (T1). smoke PASS 2026-11-12:
        // 1920×1080 2 s → exact 3840×2160 HLG + 49 half-float EXRs (340 MB), 1695 s on the A100.
        at4k: { recipe: 'ltx-sdr-to-hdr-4k', ready: true, readBack: 'exr16', size: 'tiled', master: 'exr-zip' } },
};

export const gpuTool = (id: ClipToolId): LtxGpuTool | undefined => LTX_GPU_TOOLS[id];

/** The recipe a size choice runs: a row with a 4K choice (SDR to HDR) runs `at4k` on '4K', itself with no size;
 *  any other size on such a row is refused (never a silent swap). Rows without one ignore the size (Tiled Fusion
 *  reads it as its own input). */
export function gpuToolSized(t: LtxGpuTool, outputSize?: GpuOutputSize): LtxGpuTool | { error: string } {
    if (!t.at4k || !outputSize) return t;
    return outputSize === '4K' ? t.at4k : { error: `it comes in two sizes only: Normal (leave the size out) or 4K — not ${outputSize}` };
}
export const gpuToolReady = (id: ClipToolId): boolean => LTX_GPU_TOOLS[id]?.ready === true;

/** LTX-7 (two "fresh" takes were byte-identical: the recipe's fixed seed ran twice). A new take on your GPU gets a
 *  NEW random seed unless the director pinned one; the seed sent is recorded on the take (Seed). */
export function takeSeed(pinned?: number): number {
    return typeof pinned === 'number' && Number.isFinite(pinned) ? Math.trunc(pinned) : Math.floor(Math.random() * 2 ** 31);
}

/** LTX-11: the take a GPU tool runs on — the one the director NAMED (1-based, the numbers checkClipTakes says),
 *  else the take THIS clip shows (`clip.takeIndex`). Never `asset.path`: that is the asset's NEWEST take
 *  (addAssetTake moves it), which is how "Relight take 4" ran on take 5. `key` = that take's vault key (`keyOf`);
 *  the runner uploads the bytes read from it, and records take + key on the result. */
export function gpuSourceTake(
    clip: { takeIndex?: number },
    asset: { path?: string; activeTakeIndex?: number; takes?: readonly { path: string }[] },
    named: number | undefined,
    keyOf: (path: string, hasTakes: boolean) => string | null,
): { take: number; path: string; key: string | null } | { error: string } {
    const takes = asset.takes?.length ? asset.takes : asset.path ? [{ path: asset.path }] : [];
    const i = named !== undefined ? named - 1 : Math.min(clip.takeIndex ?? asset.activeTakeIndex ?? 0, takes.length - 1);
    if (!Number.isInteger(i) || i < 0 || i >= takes.length || !takes[i].path) {
        return { error: named !== undefined ? `this clip has no take ${named} (it has ${takes.length})` : 'this clip has no file' };
    }
    return { take: i + 1, path: takes[i].path, key: keyOf(takes[i].path, !!asset.takes?.length) };
}

/** LTX-11 follow-up (2026-11-13): a take's ID = the vault key the saver writes for it (ltx-persist durableTakeKeys —
 *  stable across reloads, never its position). The director's "take 4" is resolved ONCE to that id (the AD's precheck,
 *  before the ask card); the runner finds the take by id at run time, so a deleted take never shifts the target. */
type TakeRow = { take: number; key: string | null };
export function takeIdForNumber(takes: readonly TakeRow[], n: number): { id: string } | { error: string } {
    const t = takes.find((x) => x.take === n);
    if (!t) return { error: `this clip has no take ${n} (it has ${takes.length})` };
    if (!t.key) return { error: `take ${n}'s saved file is lost (no vault key) — remake it or pick another take` };
    return { id: t.key };
}
export function takeNumberForId(takes: readonly TakeRow[], id: string): number | { error: string } {
    const t = takes.find((x) => x.key === id);
    return t ? t.take : { error: 'the take that was named is no longer on this clip (deleted?) — nothing was sent' };
}

const r32 = (n: number) => Math.max(256, Math.round(n / 32) * 32);

/** The Motion Track recipe (workflows/video-motion-track) — the only engine the drawn paths are sent to
 *  (src/lib/motion-track-points.ts places them). */
export const MOTION_TRACK_RECIPE = 'ltx-motion-track-v2';

/** The official IC-LoRA graphs' "scale to multiple": ComfyMathExpression a*32, a = the LoRA loader's latent downscale
 *  factor — 2 for the ref0.5 LoRAs (Union Control, Motion Track) → 64 (LTX-2.5_ICLoRA_Union_Control 5034, Motion_Track 5563). */
export const IC_REF05_MULTIPLE = 64;

/** Python's round() (half to even) — ComfyUI computes its resizes in Python. */
const pyRound = (n: number) => { const f = Math.floor(n), d = n - f; return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f; };

/** The picture an official LTX graph works on after ComfyUI core's ResizeImageMaskNode "scale shorter dimension"
 *  (`short`, rounded) then "scale to multiple" (`multiple`: floor both sides, scale up a hair, center crop) —
 *  comfy_extras/nodes_post_processing.py scale_shorter_dimension + scale_to_multiple_cover. `scaledW/H` + `x0/y0` place
 *  a 0..1 point of the source on it (Motion Track's drawn paths). Union Control / Reimagine / Motion Track: 544 / 64. */
export function shortSideCanvas(srcW: number, srcH: number, short = 544, multiple = 32) {
    const [w, h] = srcH < srcW ? [pyRound((srcW / srcH) * short), short] : srcW < srcH ? [short, pyRound((srcH / srcW) * short)] : [short, short];
    const tw = Math.floor(w / multiple) * multiple, th = Math.floor(h / multiple) * multiple;
    if (tw === w && th === h) return { width: tw, height: th, scaledW: w, scaledH: h, x0: 0, y0: 0 };
    const sw = tw / w, sh = th / h;
    const [scaledW, scaledH] = sw >= sh ? [tw, Math.max(th, Math.ceil(h * sw))] : [Math.max(tw, Math.ceil(w * sh)), th];
    return { width: tw, height: th, scaledW, scaledH, x0: Math.floor((scaledW - tw) / 2), y0: Math.floor((scaledH - th) / 2) };
}

/** The recipe inputs (by manifest role) for one run. The exact size reaches the model: `short_side` is the
 *  clip's own shorter side (/32), 2x it for the x2 upscaler, or Tiled Fusion's output ladder. */
/** Foley's clip proxy: shorter side = the Foley LoRA's training size (960×544, its HF card) — 384 was below it. */
export const FOLEY_SHORT = 544;

export function gpuToolInputs(
    t: LtxGpuTool,
    clip: { width: number; height: number },
    o: { words?: string; outputSize?: GpuOutputSize; seed?: number; seconds?: number; frames?: number } = {},
): Record<string, string | number> {
    const words = (o.words ?? '').trim();
    const inputs: Record<string, string | number> = { seed: takeSeed(o.seed) };
    if (t.promptTemplate) inputs.prompt = t.promptTemplate.replaceAll('{scene}', words || 'the scene').replace(/\s+/g, ' ').trim();
    else if (t.size === 'tiled') inputs.prompt = words; // stage 1 = the change (empty = keep the shot)
    const short = Math.min(clip.width, clip.height);
    if (t.maxFrames) { // the card's frame limit: refuse, never cut (at the recipe's own rate when it resamples first)
        const n = t.fps && o.seconds ? Math.floor(o.seconds * t.fps) : o.frames;
        if (typeof n === 'number' && n > t.maxFrames) {
            throw new Error(`this tool takes at most ${t.maxFrames} frames${t.fps ? ` (${(t.maxFrames / t.fps).toFixed(1)} s at ${t.fps} fps)` : ''} — its model card's limit; this clip has ${n}. Trim the clip first; nothing was sent.`);
        }
    }
    // A recipe with a working size (its workingShortSide setting, the card's) is made at that size; the rest at the clip's.
    if (t.size === 'clip' && !t.shortSide && !t.workingShort) inputs.short_side = Math.min(MAX_SHORT, r32(short));
    if (t.size === 'pad') { // the clip's own pixels (the graph pads to /32 and crops back) — only shrunk to fit 1920×1088
        const k = padFit(clip);
        if (t.readBack === 'alpha') { inputs.short_side = pyRound(short * k); inputs.frames = t.maxFrames ?? 145; }
    }
    if (t.size === 'restore') Object.assign(inputs, (({ width, height }) => ({ out_width: width, out_height: height }))(restoreOutputSize(clip)));
    if (t.size === 'x2') inputs.short_side = Math.min(MAX_SHORT * 2, r32(short * 2));
    if (t.size === 'x4') inputs.short_side = Math.min(MAX_SHORT * 2, r32(short * 4)); // 540p → 2160p (the x4 card's case)
    if (t.size === 'tiled') {
        inputs.output_size = o.outputSize ?? '4K';
        inputs['setting:outputSize'] = inputs.output_size; // the recipe's outputSize setting is what the graph runs
        const out = tiledOutputSize(clip, o.outputSize ?? '4K'); // LTX-4: the tail scales the /32 canvas back to these
        inputs.out_width = out.width; inputs.out_height = out.height;
    }
    if (t.size === 'frame') Object.assign(inputs, frameInputs(t.recipe, clip, o.seconds));
    if (t.size === 'reframe') Object.assign(inputs, reframeInputs(clip));
    if (t.output === 'sound') inputs.frames = frames1p8(o.seconds, 169); // official V2A graph: ≤169 frames (~7 s) at 24 fps
    if (t.output === 'sound') { // the sound reads only the movement: a small proxy, never the full 2.5K (live: 6 s at 2592×1088 = 27 min)
        const k = Math.min(1, FOLEY_SHORT / short);
        inputs.load_width = r32(clip.width * k); inputs.load_height = r32(clip.height * k);
    }
    if (t.needsWords && /saying:/i.test(words)) inputs.prompt = words; // the official form typed in full is sent as-is
    if (t.needsWords && !t.promptTemplate) inputs.prompt = words; // Union Control / Reimagine: the director's words ARE the prompt
    if (t.inputs) Object.assign(inputs, t.inputs);
    if (t.long) { // Long shot: the clip's own shape, short side ≤ 1088, /32; the director's "a | b | c" prompts
        inputs.prompt = words;
        const k = Math.min(1, MAX_SHORT / short);
        inputs.width = r32(clip.width * k); inputs.height = r32(clip.height * k);
    }
    if (t.extend) inputs.prompt = words;
    if (t.fromDraft) { inputs.prompt = words; inputs.motion_prompt = words; } // the draft's own words (ltx-upscale-2x role)
    if (t.fromFirstFrame && !t.long) { // official Speed Control flow: 960×544 base → 1920×1088; speed 0.5 = 2× slower (the smoke)
        if (!t.promptTemplate) inputs.prompt = words;
        if (t.speed) inputs.speed = t.speed;
        inputs.duration = Math.min(5, Math.max(1, Math.round(o.seconds ?? 2)));
    }
    if (t.longSide) { // the clip's own shape, long side = longSide, /32 — said back by the made file's probe
        const k = t.longSide / Math.max(clip.width, clip.height);
        inputs.width = r32(clip.width * k); inputs.height = r32(clip.height * k);
    }
    return inputs;
}

const r64 = (n: number) => Math.max(256, Math.round(n / 64) * 64);
/** Frames for a 24 fps LTX graph: 1 + 8k, at most `max`. */
const frames1p8 = (seconds = 2, max: number) => Math.min(max, Math.max(9, Math.floor((Math.round(seconds * 24) - 1) / 8) * 8 + 1));

/** Exact W×H for the 2.3 `frame` graphs. Relight: the clip's shape, shorter side ≤ 704 (the official 1280×704),
 *  the light ball at its training geometry (143 px + 22 px margin at 1280 wide, top-right), ≤121 frames.
 *  Dub-It: the clip's shape /64 (stage 1 = half, /32), shorter side ≤ 1088 (the official 1920×1088). */
function frameInputs(recipe: string, clip: { width: number; height: number }, seconds?: number): Record<string, number> {
    const short = Math.min(clip.width, clip.height);
    if (recipe === 'ltx-relight') {
        const k = Math.min(1, 704 / short), w = r32(clip.width * k), h = r32(clip.height * k);
        const ball = Math.round((143 * Math.max(w, h)) / 1280), m = Math.round((22 * Math.max(w, h)) / 1280);
        const frames = frames1p8(seconds, 121);
        return { width: w, height: h, short_side: Math.min(w, h), ball, ball_h: ball, ball_x: w - ball - m, ball_y: m,
            frames, seconds: Math.round((frames / 24) * 100) / 100 };
    }
    const k = Math.min(1, 1088 / short), w = r64(clip.width * k), h = r64(clip.height * k);
    return { width: w, height: h, width1: w / 2, height1: h / 2, latent_w: w / 2, latent_h: h / 2 };
}

/** Reframe (2.5 Outpaint) to 16:9: the clip kept whole inside a 16:9 frame, the new area painted in. A clip
 *  already 16:9 or wider goes 2.39:1. maker-recipes 2026-11-14 (it shrank clips): the SHORT side is capped at 1088
 *  (the official 1920×1088 class; capping the long side at 1920 shrank a 1920×1080 clip to 800 px tall for 2.39), the
 *  frame is rounded UP to /64 so the clip always fits unscaled, and the clip's exact short side goes to the recipe's
 *  workingShortSide setting (the graph's own resize; a role there is overwritten by the setting). 1920×1080 → 2624×1088. */
export function reframeInputs(clip: { width: number; height: number }): Record<string, number> {
    const ratio = clip.width / clip.height < 16 / 9 - 0.01 ? 16 / 9 : 2.39;
    let tw = Math.max(clip.width, clip.height * ratio), th = tw / ratio;
    const k = Math.min(1, 1088 / th);
    const ceil64 = (n: number) => Math.max(64, Math.ceil(n / 64 - 1e-9) * 64);
    tw = ceil64(tw * k); th = ceil64(th * k);
    const short = Math.round(Math.min(clip.width, clip.height) * k);
    return { width: tw, height: th, short_side: short, 'setting:workingShortSide': short };
}

/** Alpha Gen keeps the clip's own pixels within the docs' 1920×1088 source cap — the scale that fits it (1 = untouched). */
const padFit = (clip: { width: number; height: number }) =>
    Math.min(1, 1920 / Math.max(clip.width, clip.height), 1088 / Math.min(clip.width, clip.height));

/** Restore (Tiled Fusion Upscale + the Restore IC-LoRA, card: qHD 960×544 tiles): the graph renders an aspect canvas
 *  in the 1920×1088 box (FullHD; 4:3 → 1440×1088, 16:9 → 1920×1088, /32 nearest) and its lanczos tail `T1` scales to
 *  the exact size sent — the clip's shape at the box, never smaller than the clip (maker-recipes 2026-11-14: a 1920
 *  long-edge ladder shrank big clips, 4:3 went to 1280×960). Even sides (H.264). */
export function restoreOutputSize(clip: { width: number; height: number }, size: GpuOutputSize = 'FullHD'): { width: number; height: number } {
    const k = size === '8K' ? 4 : size === '4K' ? 2 : 1;
    const s = Math.max(1, Math.min((1920 * k) / Math.max(clip.width, clip.height), (1088 * k) / Math.min(clip.width, clip.height)));
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    return { width: even(clip.width * s), height: even(clip.height * s) };
}

/** A sound track with nothing on it from `start` to `end` (Foley lands there, under its clip) — never on top of a
 *  sound already there. Index into `tracks`, or -1 (the runner says so loudly). */
export function freeSoundTrack(tracks: readonly { kind?: string; type?: string }[],
    clips: readonly { trackIndex: number; startTime: number; duration: number }[], start: number, end: number): number {
    return tracks.findIndex((t, i) => (t.kind ?? t.type) === 'audio'
        && !clips.some((c) => c.trackIndex === i && c.startTime < end - 1e-3 && c.startTime + c.duration > start + 1e-3));
}

/** What Tiled Fusion delivers for a source. LTXVGetTilingSizes renders a /32 canvas (FullHD long side, latent x2 /
 *  x4) — 1920×1080 → 3840×2176, measured on the A100 — and the recipe's tail (lanczos ImageScale `T1`, LTX-4) scales
 *  the decoded frames back to the source's exact shape: 1920×1080 → 3840×2160 (4K) / 7680×4320 (8K). Even sides
 *  (H.264). Used by the run (out_width/out_height), the menu toast and the AD to say the real W×H before the run. */
export function tiledOutputSize(clip: { width: number; height: number }, size: GpuOutputSize): { width: number; height: number } {
    const long = 1920 * (size === '8K' ? 4 : size === '4K' ? 2 : 1);
    const s = long / Math.max(clip.width, clip.height);
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    return { width: even(clip.width * s), height: even(clip.height * s) };
}

/* ── LTX-1 (owner law: the exact asked size reaches the model; real pixels, never "720p") ──
   An LTX shot on your GPU is made at the asked W×H, snapped only to the model's multiple of 32 (nearest; a tie goes
   down: 720 → 704, 1080 → 1088, 2160 → 2144). A recipe that makes N× its base (two-stage = 2×) snaps to 32·N so its
   stage 1 (made / N, computed INSIDE the graph like Lightricks' templates — maker-recipes 2026-11-14) is /32. The
   card + the AD say the made W×H before the run (videoCell). Docs: the T2V / I2V templates are two-stage. */
export const GPU_SIZE_SCALE: Record<string, number> = {
    'ltx-2.5-two-stage-hires-v1': 2, 'ltx-2.5-text-image-to-video-v2': 2, 'ltx-2.5-i2v-single-stage-distilled': 2, 'ltx-2.5-lipsync-v1': 2,
};
/** LTX's OWN size per your-GPU text/picture-to-video recipe = the FINAL W×H its official file makes (GPU smoke
 *  2026-11-15 item 20: a 2.39:1 project made 2560×1088). The size list shows it FIRST (the unset row) and videoCell sends
 *  it when the shot has no size of its own; the project-shape size is the second row, "fit to project <ratio>".
 *  Read from the vendored files (vendor/ltx-official/, pairs in src/lib/maker-official-map.ts):
 *  - two-stage: 2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json node 5514:3059 EmptyLTXVLatentVideo width 960 height 544
 *    (stage 1) → latent x2 upscale → 1920×1088;
 *  - templates: comfy-templates/video_ltx2_5_t2v.json (405:372 Width 1280, 405:360 Height 720) and video_ltx2_5_i2v.json
 *    (398:372 / 398:360, same) → stage 1 = a/2 = 640×360 → EmptyLTXVLatentVideo floors to /32 (640×352) → x2 = 1280×704;
 *  - drafts: 2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json node 5514:3059 width 960 height 544, one pass = 960×544. */
export const LTX_RECIPE_SIZE: Record<string, { width: number; height: number }> = {
    'ltx-2.5-two-stage-hires-v1': { width: 1920, height: 1088 },
    'ltx-2.5-text-image-to-video-v2': { width: 1280, height: 704 },
    'ltx-2.5-i2v-single-stage-distilled': { width: 1280, height: 704 },
    'ltx-2.5-text-image-to-video-v2-draft': { width: 960, height: 544 },
    'ltx-2.5-i2v-single-stage-distilled-draft': { width: 960, height: 544 },
};
const snapTo = (n: number, m: number) => Math.max(m, Math.ceil(n / m - 0.5) * m);
const PRESET_SHORT: Record<string, number> = { '480p': 480, '720p': 720, '1080p': 1080, '1440p': 1440, '4k': 2160 };

/** Asked size words ("1280×704", "1280x720", or a stored setting "720p"/"4k") + shape → the W×H the GPU recipe
 *  makes, or null when the words are no size. */
export function gpuVideoPixels(words: string | undefined, aspect = '16:9', recipe?: string): { width: number; height: number } | null {
    const px = askedVideoPixels(words, aspect);
    if (!px) return null;
    const m = 32 * (recipe ? GPU_SIZE_SCALE[recipe] ?? 1 : 1);
    return { width: snapTo(px.width, m), height: snapTo(px.height, m) };
}
/** Asked size words → the raw W×H asked (no snapping), or null. Shared by gpuVideoPixels and DFR (dfr-engine dfrSize). */
export function askedVideoPixels(words: string | undefined, aspect = '16:9'): { width: number; height: number } | null {
    const w = String(words ?? '').trim().toLowerCase().replace(/\s+/g, '');
    const px = w.match(/^(\d{2,5})[x×*:](\d{2,5})$/);
    let width: number, height: number;
    if (px) { width = Number(px[1]); height = Number(px[2]); }
    else {
        const short = PRESET_SHORT[w];
        if (!short) return null;
        const [a, b] = aspect.split(':').map(Number);
        const r = a > 0 && b > 0 ? a / b : 16 / 9;
        [width, height] = r >= 1 ? [Math.round(short * r), short] : [short, Math.round(short / r)];
    }
    return { width, height };
}

/** The made W×H → what the recipe's width/height inputs get: the made size itself — every two-stage graph halves it
 *  for stage 1 inside (ComfyMathExpression a/2, as the official templates do). Halving here too made ¼ the area. */
export function gpuWireSize(_recipe: string | undefined, width: number, height: number): { width: number; height: number } {
    return { width, height };
}

/** Take-settings keys that hold a professional master next to the playable take (edit-package reads them). */
export const MASTER_KEY = 'Professional file key';
export const MASTER_NAME = 'Professional file';
/** merge-over (owner 2026-11-27): a merged take's recipe (JSON MergeRecipe, merge-card-run.ts) — the export rebuilds
 *  the shot from its masters. A take with MASTER_KEY or this key shows its PREVIEW in the app ("Preview" tag). */
export const MERGE_RECIPE_KEY = 'Merge masters';
export const isPreviewTake = (s: Record<string, string> | undefined | null): boolean => !!(s?.[MASTER_KEY] || s?.[MERGE_RECIPE_KEY]);
/** SDR to HDR: the vault key of the take's 16-bit EXR frame zip (application/zip). Kept apart from MASTER_KEY — the
 *  edit package unzips it into a frames folder, it never stands in for the playable clip. */
export const EXR_KEY = 'EXR frames key';

/** LTX-13 (2026-11-13): which of the GPU's outputs is the viewable take and which the ProRes master — ONE rule for every
 *  GPU tool run (menu row and AD = runGpuTool). The ProRes master is required only for `prores-alpha`; SDR to HDR
 *  (`exr-zip`) returns NO .mov — its master is the EXR folder fetched by name, and its HLG BT.2020 mp4 is the take.
 *  (afb88581 widened `master` to 'exr-zip' but the old "any master needs a .mov" line stayed → HDR always failed.) */
export function gpuOutputFiles(t: Pick<LtxGpuTool, 'master'>, outs: ReadonlyArray<{ type: string; url: string }>, base = 'http://x/'):
    { preview: string; master?: string } | { error: string } {
    const isMov = (u: string) => { try { return /\.mov$/i.test(new URL(u, base).searchParams.get('filename') ?? ''); } catch { return false; } };
    const preview = outs.find((o) => o.type === 'video' && !isMov(o.url))?.url;
    const master = outs.find((o) => isMov(o.url))?.url;
    if (!preview) return { error: 'the GPU finished but returned no video' };
    if (t.master === 'prores-alpha' && !master) return { error: 'the GPU returned no ProRes 4444 master — nothing was saved' };
    return { preview, ...(t.master === 'prores-alpha' && master ? { master } : {}) };
}

/* ── What a GPU tool makes, said BEFORE the click (HONESTY: "the card says the real W×H and length before the
   click"), and the read-back of the SAVED file after it (a mismatch = a typed loud failure, never "done"). ── */

export interface GpuMakes { width: number; height: number; seconds?: number; exact: boolean; /** SDR to HDR: EXR frames. */ frames?: number }

export type UnionControlType = 'depth' | 'canny' | 'pose';
const even = (n: number) => (n % 2 ? n + 1 : n);

/** Union Control / Reimagine stage 1, as Lightricks' graph makes it (LTX-2.5_ICLoRA_Union_Control_Distilled.json): the
 *  latent takes the CONTROL picture's size (5029 GetImageSize ← 5028). The clip at shorter side 544 (5026) goes through
 *  the annotator — depth = VideoDepthAnything max_res 960 (long side capped at 960, even sides), canny / pose = the
 *  controlnet_aux annotators at resolution 512 (shorter side 512) — then "scale to multiple" a*32 = 64 (5028, cover crop).
 *  Stage 2 doubles it. 2592×1088: depth 960×384 → 1920×768; canny/pose 1216×512 → 2432×1024. */
export function unionStage1(srcW: number, srcH: number, control: UnionControlType = 'depth', short = 544): { width: number; height: number } {
    const a = shortSideCanvas(srcW, srcH, short, 1);
    let w = a.width, h = a.height;
    if (control === 'depth') {
        const m = Math.max(w, h);
        if (m > 960) { const k = 960 / m; w = even(pyRound(w * k)); h = even(pyRound(h * k)); }
    } else {
        const k = 512 / Math.min(w, h); w = pyRound(w * k); h = pyRound(h * k);
    }
    const c = shortSideCanvas(w, h, Math.min(w, h), IC_REF05_MULTIPLE);
    return { width: c.width, height: c.height };
}

/** The W×H (+ length) a tool makes from this clip — the SAME numbers its inputs send (gpuToolInputs):
 *  clip-size tools = the clip's shape at its short side /32 (≤ 1088); Tiled Fusion = exactly tiledOutputSize;
 *  Restore = the FullHD ladder (768×384 → 1920×960); Slow Motion = the official graph's fixed 1920×1088;
 *  a longSide recipe = width/height inputs. `exact` = the graph scales to these exact pixels (only Tiled Fusion);
 *  otherwise the latent may land one 32-px step off. */
export function gpuToolMakes(t: LtxGpuTool, clip: { width: number; height: number; seconds?: number; frames?: number },
    o: { outputSize?: GpuOutputSize; controlType?: UnionControlType; choices?: MakerChoices } = {}): GpuMakes {
    if (t.long) { // the long shot's own length setting (default 20 s) at its fps setting (default 24), 8n+1
        const sec = typeof o.choices?.seconds === 'number' ? o.choices.seconds : 20, fps = typeof o.choices?.fps === 'number' ? o.choices.fps : 24;
        const i = gpuToolInputs(t, clip);
        return { width: Number(i.width), height: Number(i.height), exact: false, seconds: ltxFramesFor(sec, fps) / fps };
    }
    if (t.extend) { // /32 floor of the clip (scale to multiple 32), old frames (1 + 8k) + the new ones at the clip's fps
        const fps = clip.frames && clip.seconds ? clip.frames / clip.seconds : 24;
        const add = typeof o.choices?.extendSeconds === 'number' ? o.choices.extendSeconds : 3.33;
        const ov = typeof o.choices?.frameOverlap === 'number' ? o.choices.frameOverlap : 16;
        const f = extendFrames(clip.frames ?? Math.round((clip.seconds ?? 0) * fps), add, fps, ov);
        return { width: Math.floor(clip.width / 32) * 32, height: Math.floor(clip.height / 32) * 32, exact: false, seconds: f.total / fps };
    }
    // SDR to HDR (pad): the official freeze-pad ×7 + trim keeps EVERY frame; the 4K Tiled Fusion graph makes 8k+1.
    if (t.readBack === 'exr16' && clip.frames) return { ...gpuToolMakes({ ...t, readBack: 'size' }, clip, o), frames: t.size === 'pad' ? clip.frames : ltxFrames(clip.frames) };
    const seconds = t.fromFirstFrame ? Math.min(5, Math.max(1, Math.round(clip.seconds ?? 2))) : clip.seconds;
    const out = (width: number, height: number, exact = false): GpuMakes => ({ width, height, exact, ...(seconds ? { seconds } : {}) });
    if (t.size === 'tiled') { const s = tiledOutputSize(clip, o.outputSize ?? '4K'); return out(s.width, s.height, true); }
    if (t.output === 'sound') return { width: 0, height: 0, exact: false, seconds: Number(gpuToolInputs(t, clip, { seconds: clip.seconds }).frames) / 24 }; // Foley: a sound, no picture
    if (t.longSide || t.size === 'frame' || t.size === 'reframe') {
        const i = gpuToolInputs(t, clip, { seconds: clip.seconds });
        return { ...out(Number(i.width), Number(i.height)), ...(typeof i.seconds === 'number' ? { seconds: i.seconds } : {}) }; // Relight: ≤121 frames
    }
    if (t.fromFirstFrame) return out(1920, 1088);
    if (t.size === 'restore') { const s = restoreOutputSize(clip); return out(s.width, s.height, true); }
    if (t.size === 'pad') { // Alpha Gen: the docs' 1920×1088 source cap; SDR to HDR: the clip's own pixels, no cap
        const k = t.readBack === 'alpha' ? padFit(clip) : 1;
        return out(pyRound(clip.width * k), pyRound(clip.height * k), t.readBack !== 'alpha');
    }
    if (t.size === 'fixed') { const s = tiledOutputSize(clip, 'FullHD'); return out(s.width, s.height); }
    if (t.workingShort) { // the card's working size (the recipe's workingShortSide setting): the clip's shape at that short side
        const k = t.workingShort / Math.min(clip.width, clip.height);
        const w = r32(clip.width * k), h = r32(clip.height * k);
        return out(w, h);
    }
    if (t.shortSide) { // Union Control / Reimagine: stage 2 = 2× stage 1 (live 2026-11-14: 1280×512 came out = stage 1 only)
        const c = unionStage1(clip.width, clip.height, o.controlType ?? 'depth', t.shortSide);
        return out(c.width * 2, c.height * 2);
    }
    const k = t.size === 'x4' ? 4 : t.size === 'x2' ? 2 : 1;
    const short = Math.min(MAX_SHORT * Math.min(k, 2), r32(Math.min(clip.width, clip.height) * k));
    const long = r32(Math.max(clip.width, clip.height) * short / Math.min(clip.width, clip.height));
    return clip.width >= clip.height ? out(long, short) : out(short, long);
}

/** "makes 3840×2160 · 2.0 s" — the words a row / the AD says before the run. */
export function gpuMakesText(m: GpuMakes): string {
    if (!m.width) return `makes ≈${(m.seconds ?? 0).toFixed(1)} s of sound`;
    return `makes ${m.exact ? '' : '≈'}${m.width}×${m.height}${m.seconds ? ` · ${m.seconds.toFixed(1)} s` : ''}${m.frames ? ` · ${m.frames} EXR frames (16-bit) + an HDR preview` : ''}`;
}

/** Frames an LTX graph makes from a clip of n frames: the latent holds 1 + 8k, so 50 → 49 (the HDR card: "8k+1"). */
export const ltxFrames = (n: number) => Math.max(1, 1 + 8 * Math.floor((Math.max(1, Math.round(n)) - 1) / 8));

/* Container facts read from the saved file's bytes (no decoder needed — a browser cannot play ProRes or EXR). */
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
function findAscii(b: Uint8Array, word: string, from = 0): number {
    const c = [...word].map((x) => x.charCodeAt(0));
    outer: for (let i = from; i <= b.length - c.length; i++) {
        for (let j = 0; j < c.length; j++) if (b[i + j] !== c[j]) continue outer;
        return i;
    }
    return -1;
}
/** A QuickTime/MP4 file has a track of this handler kind ('soun' = a sound stream, 'vide' = picture). */
export function mp4HasTrack(b: Uint8Array, handler: 'soun' | 'vide'): boolean {
    for (let i = findAscii(b, 'hdlr'); i >= 0; i = findAscii(b, 'hdlr', i + 4)) if (ascii(b, i + 12, 4) === handler) return true;
    return false;
}
/** The saved file carries sound: an MP4/MOV sound track, or a plain sound file (MP3 / WAV / OGG / FLAC — Foley's MP3). */
export function hasSoundStream(b: Uint8Array): boolean {
    const head = ascii(b, 0, 4);
    return mp4HasTrack(b, 'soun') || head.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)
        || (head === 'RIFF' && ascii(b, 8, 4) === 'WAVE') || head === 'OggS' || head === 'fLaC';
}
/** A ProRes 4444 sample entry (ap4h / ap4x) whose depth is 32 = it carries an alpha plane (measured on the smoke's
 *  ltx-alpha_00002.mov: ap4h, depth 32, yuva444p12le). 4444 without alpha says depth 24. */
/** merge-over (owner 2026-11-27): any ProRes 4444 (ap4h / ap4x sample entry) — ffmpeg.wasm must never decode one. */
export function isProRes4444(b: Uint8Array): boolean {
    for (let i = findAscii(b, 'stsd'); i >= 0; i = findAscii(b, 'stsd', i + 4)) {
        const fmt = ascii(b, i + 16, 4);
        if (fmt === 'ap4h' || fmt === 'ap4x') return true;
    }
    return false;
}
export function proresHasAlpha(b: Uint8Array): boolean {
    for (let i = findAscii(b, 'stsd'); i >= 0; i = findAscii(b, 'stsd', i + 4)) {
        const e = i + 12; // stsd: 'stsd' + version/flags(4) + count(4), then the entry: size(4) + format(4)
        const fmt = ascii(b, e + 4, 4);
        if ((fmt === 'ap4h' || fmt === 'ap4x') && ((b[e + 82] << 8) | b[e + 83]) === 32) return true;
    }
    return false;
}
/** An OpenEXR header (magic 76 2f 31 01): channel names, every channel HALF (pixel type 1 = 16-bit), W×H from the
 *  dataWindow. null = not an EXR / a broken header. Attributes: name\0 type\0 size(int32 LE) value …, then \0. */
export interface ExrHeader { width: number; height: number; channels: string[]; half: boolean }
export function exrHeader(b: Uint8Array): ExrHeader | null {
    if (!(b[0] === 0x76 && b[1] === 0x2f && b[2] === 0x31 && b[3] === 0x01)) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const str = (i: number) => { let j = i; while (j < b.length && b[j] !== 0) j++; return [ascii(b, i, j - i), j + 1] as const; };
    let i = 8, width = 0, height = 0, half = true;
    const channels: string[] = [];
    while (i < b.length && b[i] !== 0) {
        const [name, t] = str(i); const [type, v] = str(t);
        if (v + 4 > b.length) return null;
        const size = dv.getInt32(v, true), at = v + 4;
        if (size < 0 || at + size > b.length) return null;
        if (name === 'channels' && type === 'chlist') {
            for (let c = at; c < at + size && b[c] !== 0;) { // name\0 + pixelType(4) + pLinear/reserved(4) + x/ySampling(8)
                const [ch, after] = str(c);
                channels.push(ch);
                if (dv.getInt32(after, true) !== 1) half = false;
                c = after + 16;
            }
        }
        if (name === 'dataWindow' && type === 'box2i') {
            width = dv.getInt32(at + 8, true) - dv.getInt32(at, true) + 1;
            height = dv.getInt32(at + 12, true) - dv.getInt32(at + 4, true) + 1;
        }
        i = at + size;
    }
    return channels.length && width > 0 && height > 0 ? { width, height, channels, half } : null;
}
/** An OpenEXR file whose channels are all HALF floats (16-bit). */
export const isHalfFloatExr = (b: Uint8Array): boolean => exrHeader(b)?.half === true;

/** What the saved EXR zip really holds (every .exr's header read): the frame count, the W×H all frames share
 *  (null = they differ / one is broken), all half? JSZip is loaded only here (not in the menus' bundle). */
export interface ExrZipFacts { frames: number; width: number | null; height: number | null; half: boolean; channels: string[]; broken: string[] }
export async function exrZipFacts(zip: Uint8Array): Promise<ExrZipFacts> {
    const JSZip = (await import('jszip')).default;
    const z = await JSZip.loadAsync(zip);
    const names = Object.keys(z.files).filter((n) => !z.files[n].dir && /\.exr$/i.test(n)).sort();
    const f: ExrZipFacts = { frames: names.length, width: null, height: null, half: names.length > 0, channels: [], broken: [] };
    let first = true;
    for (const n of names) {
        const h = exrHeader(await z.files[n].async('uint8array'));
        if (!h) { f.broken.push(n); f.half = false; continue; }
        if (first) { f.width = h.width; f.height = h.height; f.channels = h.channels; first = false; }
        else if (h.width !== f.width || h.height !== f.height) { f.width = null; f.height = null; }
        if (!h.half) f.half = false;
    }
    return f;
}

/** The EXR zip against the promise: ≥1 EXR, every frame 16-bit half, the W×H (exact = the preview's measured size;
 *  else within one 32-px latent step), the frame count. Empty = right. */
export function exrZipProblems(f: ExrZipFacts | null, want: { width: number; height: number; frames?: number; exact?: boolean }): string[] {
    if (!f) return ['the saved EXR zip could not be opened'];
    if (!f.frames) return ['the saved EXR zip holds no EXR frame'];
    const p: string[] = [];
    if (f.broken.length) p.push(`${f.broken.length} EXR frame(s) in the zip do not open (${f.broken[0]})`);
    if (!f.half) p.push('the EXR frames are not all 16-bit half float');
    if (f.width == null || f.height == null) p.push('the EXR frames are not all one size');
    else if (want.exact ? f.width !== want.width || f.height !== want.height
        : Math.abs(f.width - want.width) > 32 || Math.abs(f.height - want.height) > 32) p.push(`the EXR frames are ${f.width}×${f.height}, not ${want.width}×${want.height}`);
    if (want.frames && f.frames !== want.frames) p.push(`the EXR zip holds ${f.frames} frames, not the clip's ${want.frames}`);
    return p;
}

/** LTX-10: Alpha Matte's take is the matte itself (white = kept, black = clear; the master's alpha = the same picture).
 *  Share of lit pixels in its brightest sampled frame (ad-media-probe `litShare`): below EMPTY = no one was found
 *  (fully transparent); above FULL = nothing was cut out (fully opaque). */
export const MATTE_EMPTY = 0.001, MATTE_FULL = 0.999;

/** The read-back of what a run SAVED: real W×H + length (probe of the saved file) and the per-kind container fact.
 *  Empty = it is what was promised. Each line is a plain-words problem; any problem = the run FAILED (loud, typed).
 *  `matte` (alpha tools) = the saved matte preview's probe; missing = it could not be looked at = a problem too. */
export function gpuReadBackProblems(t: LtxGpuTool, want: GpuMakes,
    got: { width?: number; height?: number; seconds?: number },
    bytes: { preview?: Uint8Array | null; master?: Uint8Array | null; exr?: ExrZipFacts | null; matte?: { litShare?: number } | null } = {}): string[] {
    const p: string[] = [];
    if (t.output === 'sound') { if (!got.seconds) p.push('the saved sound\'s length could not be read (it may not open)'); }
    else if (!got.width || !got.height) p.push('the saved file\'s size could not be read (it may not open)');
    else if (want.exact ? got.width !== want.width || got.height !== want.height
        : Math.abs(got.width - want.width) > 32 || Math.abs(got.height - want.height) > 32) {
        p.push(`it came out ${got.width}×${got.height}, not the ${want.width}×${want.height} it should make`);
    }
    if (typeof want.seconds === 'number' && typeof got.seconds === 'number' && Math.abs(want.seconds - got.seconds) > 0.5) {
        p.push(`it is ${got.seconds.toFixed(1)} s long, not ${want.seconds.toFixed(1)} s`);
    }
    if (t.readBack === 'alpha' && !(bytes.master && proresHasAlpha(bytes.master))) p.push('the saved ProRes 4444 master has no alpha plane');
    if (t.readBack === 'exr16') p.push(...exrZipProblems(bytes.exr ?? null, { width: got.width ?? want.width, height: got.height ?? want.height, frames: want.frames, exact: !!got.width }));
    if (t.readBack === 'alpha') {
        const lit = bytes.matte?.litShare;
        if (typeof lit !== 'number') p.push('the saved matte could not be looked at, so it is not known whether it found anyone');
        else if (lit < MATTE_EMPTY) p.push('the matte found no one — it is fully transparent');
        else if (lit > MATTE_FULL) p.push('the matte found no one — it is fully opaque (nothing was cut out)');
    }
    if (t.readBack === 'sound' && !(bytes.preview && hasSoundStream(bytes.preview))) p.push(`the saved ${t.output === 'sound' ? 'sound' : 'clip'} has no sound stream`);
    return p;
}
