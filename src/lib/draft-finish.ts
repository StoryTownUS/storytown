/* ═══════════════════════════════════════════════════════════════
   DRAFT, THEN FINISH (owner GO 2026-11-15) — LTX's own two-pass method, nothing invented
   (docs.ltx.io/open-source-model/usage-guides/two-stage-generation): stage 1 = a low-res pass on the distilled model,
   stage 2 = a 2× latent spatial upscale + a few refine steps (distilled, CFG 1).

   - Every LTX take says "Draft" or "Final" + its real pixels, read from the take's OWN record: the recipe that ran
     (`RECIPE_RAN`, written by madeWithRows from the GPU's history) + the probed file size (`Resolution`). No recipe
     row (an old take, a cloud engine) = no label — never a guess.
   - "Finish in high quality" = the clip tool `finish-hq` → recipe `ltx-2.5-upscale-2x` (workflows/ltx-upscale-2x =
     stage 2 of LTX's own Two_Stage_Distilled file, run on a finished take). ONE runner (use-segment-runner
     runGpuTool) for the button and the AD; it refuses anything but a Draft take and carries the draft's words + seed.
   Pure — the take card, the shot card, the AD drawer card and the AD read-backs all call these.
   Lock: src/__tests__/draft-finish-lock.test.tsx.
   ═══════════════════════════════════════════════════════════════ */
import { GPU_SIZE_SCALE, LTX_GPU_TOOLS, gpuToolMakes } from './ltx-gpu-tools';
import { RECIPE_RAN, LENGTH_RAN, takeWordsOf } from './maker-readback';

/** The clip tool + recipe that finish a draft (LTX stage 2 on a finished take). */
export const FINISH_TOOL = 'finish-hq' as const;
export const FINISH_RECIPE = 'ltx-2.5-upscale-2x';
export const FINISH_NAME = 'Finish in high quality';

/** Single-stage drafts (one distilled pass — the official Single_Stage file; workflows/*-draft). */
export const DRAFT_RECIPES: ReadonlySet<string> = new Set(['ltx-2.5-text-image-to-video-v2-draft', 'ltx-2.5-i2v-single-stage-distilled-draft']);
/** Two-stage outputs (the graphs that make 2× their base inside) + a finished draft. */
const isFinal = (recipe: string) => recipe === FINISH_RECIPE || GPU_SIZE_SCALE[recipe] === 2;

export interface TakeGrade { grade: 'Draft' | 'Final'; width: number; height: number; seconds?: number; label: string }

/** The take's probed W×H (+ length) from its OWN record, or null ("(asked)" = never read → null). */
export function takeSize(settings: Record<string, string> | null | undefined): { width: number; height: number; seconds?: number } | null {
    const px = settings?.Resolution?.trim().match(/^(\d+)×(\d+)$/);
    if (!px) return null;
    const actual = settings?.[LENGTH_RAN]?.match(/actual: ([\d.]+) s/)?.[1] ?? settings?.Length?.match(/^([\d.]+) s$/)?.[1];
    const seconds = actual ? Number(actual) : undefined;
    return { width: Number(px[1]), height: Number(px[2]), ...(seconds ? { seconds } : {}) };
}

/** "Draft · 960×544 · 5.0 s" / "Final · 1920×1088 · 5.0 s" from the take's record, or null when it can't be told. */
export function takeGrade(settings: Record<string, string> | null | undefined): TakeGrade | null {
    const recipe = settings?.[RECIPE_RAN]?.trim();
    if (!recipe) return null;
    const grade = DRAFT_RECIPES.has(recipe) ? 'Draft' : isFinal(recipe) ? 'Final' : null;
    const s = takeSize(settings);
    if (!grade || !s) return null;
    const { width, height, seconds } = s;
    return { grade, width, height, ...(seconds ? { seconds } : {}), label: `${grade} · ${width}×${height}${seconds ? ` · ${seconds.toFixed(1)} s` : ''}` };
}

/** The W×H the finish makes from a draft — the runner's own numbers (gpuToolMakes, 2× at /32): 960×544 → 1920×1088. */
export function finishSize(g: { width: number; height: number }): { width: number; height: number } {
    const m = gpuToolMakes(LTX_GPU_TOOLS[FINISH_TOOL]!, { width: g.width, height: g.height });
    return { width: m.width, height: m.height };
}
export const finishArrow = (g: { width: number; height: number }) => { const s = finishSize(g); return `→ ${s.width}×${s.height}`; };

/** The AD's take read-back line for a draft (empty for anything else). */
export function draftLine(g: TakeGrade | null): string {
    if (g?.grade !== 'Draft') return '';
    return `This is a draft (${g.width}×${g.height}). When you like it, I can finish it in high quality (${finishArrow(g)}).`;
}

/** What the finish run carries from the draft's read-back: the words StoryTown sent to it (before the GPU's own
 *  Prompt Enhance — the enhancer runs again at its maker default), its seed, its frame rate. */
export function finishCarry(settings: Record<string, string> | null | undefined): { words: string; seed?: number; fps?: number } {
    const w = takeWordsOf(settings);
    const words = (w.app ?? w.typed ?? w.sent ?? settings?.Prompt ?? '').trim();
    const seed = Number(settings?.Seed);
    const fps = Number(settings?.['Frame rate']?.match(/^([\d.]+) fps$/)?.[1]);
    return { words, ...(Number.isFinite(seed) && settings?.Seed ? { seed: Math.trunc(seed) } : {}), ...(fps > 0 ? { fps } : {}) };
}

/** Refused before anything is sent (the runner + the AD's precheck say exactly this). null = it may run. */
export function finishRefusal(g: TakeGrade | null, o: { hasGpu: boolean }): string | null {
    if (!g) return `${FINISH_NAME} runs only on an LTX Draft take — this take has no recorded LTX recipe and size.`;
    if (g.grade !== 'Draft') return `${FINISH_NAME} runs only on a Draft take — this one is already Final (${g.width}×${g.height}).`;
    if (!o.hasGpu) return `${FINISH_NAME} needs your cloud GPU — rent one in Settings → Run Locally. It never runs on a paid engine.`;
    return null;
}

/** The ONE button's face. `show` = only on a Draft LTX take. */
export function finishButton(g: TakeGrade | null, o: { hasGpu: boolean }): { show: false } | { show: true; disabled: boolean; label: string; title: string } {
    if (g?.grade !== 'Draft') return { show: false };
    const t = LTX_GPU_TOOLS[FINISH_TOOL]!;
    if (!o.hasGpu) return { show: true, disabled: true, label: 'Needs your cloud GPU', title: `${FINISH_NAME} runs on your cloud GPU only (Settings → Run Locally) — never on a paid engine.` };
    if (!t.ready) return { show: true, disabled: true, label: `${FINISH_NAME} ${finishArrow(g)}`, title: `Not available yet: ${t.reason}` };
    return { show: true, disabled: false, label: `${FINISH_NAME} ${finishArrow(g)}`, title: 'LTX\'s own second pass: a 2× latent upscale + 3 refine steps on this take — same shot, sharper. A new take next to the draft; the draft is kept.' };
}
