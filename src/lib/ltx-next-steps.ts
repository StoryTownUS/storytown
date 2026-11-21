/* ═══════════════════════════════════════════════════════════════
   "LTX tools ▾" — the next steps for ONE take (owner GO 2026-11-15, item 18). Pure: the rows the button's menu shows,
   in order — Finish in high quality (Draft takes only) · 4K · HDR · Extend · Long shot, then every other READY GPU
   clip tool in the clip menu's order (CLIP_TOOLS). Each row says what it makes BEFORE the run with the runner's own
   size function (gpuToolMakes at LTX defaults, from the take's probed size); unknown size = no result, never a guess.
   UI: components/vpb/ltx/LtxToolsButton.tsx. Lock: __tests__/ltx-tools-button-lock.test.tsx.
   ═══════════════════════════════════════════════════════════════ */
import { CLIP_TOOLS, type ClipToolId } from './clip-tools';
import { LTX_GPU_TOOLS, gpuToolInputs, gpuToolMakes, gpuMakesText } from './ltx-gpu-tools';
import { takeGrade, takeSize, finishCarry, FINISH_TOOL } from './draft-finish';

export const NEXT_STEPS: readonly ClipToolId[] = [FINISH_TOOL, 'tiled-4k', 'hdr', 'extend', 'long-shot'];

export interface NextStepRow { toolId: ClipToolId; label: string; result?: string; disabled: boolean; reason?: string; /** in the first group (before the separator) */ next: boolean }

type Settings = Record<string, string> | null | undefined;

/** `settings` = the take's own record (its probed Resolution / Length / Frame rate); width/height/seconds = the
 *  clip's recorded size, used only when the take's record has none. */
export function ltxNextSteps(take: { settings?: Settings; width?: number; height?: number; seconds?: number }): NextStepRow[] {
    const draft = takeGrade(take.settings)?.grade === 'Draft';
    const size = takeSize(take.settings) ?? (take.width && take.height ? { width: take.width, height: take.height, seconds: take.seconds } : null);
    const fps = finishCarry(take.settings).fps;
    const frames = size?.seconds && fps ? Math.round(size.seconds * fps) : undefined;
    const first = NEXT_STEPS.filter((id) => id !== FINISH_TOOL || draft);
    const rest = CLIP_TOOLS.map((c) => c.id).filter((id) => LTX_GPU_TOOLS[id]?.ready && !NEXT_STEPS.includes(id));
    return [...first, ...rest].map((toolId) => {
        const t = LTX_GPU_TOOLS[toolId]!;
        const label = (CLIP_TOOLS.find((c) => c.id === toolId)?.name ?? toolId).replace(/\s*\(your GPU\)\s*$/i, '');
        const row: NextStepRow = { toolId, label, disabled: !t.ready, ...(t.ready ? {} : { reason: t.reason ?? 'not tested on the GPU yet' }), next: first.includes(toolId) };
        if (!size) return row;
        try {
            gpuToolInputs(t, size, { seconds: size.seconds, frames }); // the runner's own up-front refusals (a card's frame limit)
            row.result = gpuMakesText(gpuToolMakes(t, { ...size, ...(frames ? { frames } : {}) })).replace(/^makes /, '→ ');
        } catch (e) { // the run itself would refuse — said now, before the click
            return { ...row, disabled: true, reason: e instanceof Error ? e.message : String(e) };
        }
        return row;
    });
}
