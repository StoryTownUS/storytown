'use client';
/* ═══════════════════════════════════════════════════════════════
   DRAFT, THEN FINISH (owner GO 2026-11-15) — ONE line on a take: "Draft · 960×544 · 5.0 s  [Finish in high quality
   → 1920×1088]" / "Final · 1920×1088 · 5.0 s". Drawn on the shot card's back, the Properties "This take", and the
   Make box result card (the chat card AND the AD drawer's hover card — the drawer renders that same MakeResultCard).
   The words come from lib/draft-finish (the take's recipe + real pixels); the button opens the GPU tool window
   (maker settings at LTX's defaults) for THAT take by id → the ONE runner (runGpuTool), the same door as the AD.
   ═══════════════════════════════════════════════════════════════ */
import { takeGrade, finishButton, finishArrow, FINISH_TOOL, FINISH_NAME } from '@/lib/draft-finish';
import { comfyUrl } from '@/lib/ai/comfyui-client';
import { useCloudGpuStore } from '@/lib/cloud-gpu/cloud-gpu';
import { getClipKeyReader } from './ltx/muybridge-handle';
import { openGpuToolWindow } from './ltx/GpuToolWindow';
import { useToastStore } from '@/stores/toast-store';
import './maker-settings.css';

type Settings = Record<string, string> | null | undefined;

/** Is a GPU there to run on (a rental, or a GPU machine set up)? Never a paid engine. */
export function useHasGpu(): boolean {
    const rented = useCloudGpuStore((s) => !!s.rental);
    return rented || !!comfyUrl();
}

/** The click: THIS take by its id (vault key) → the GPU tool window → runGpuTool. Loud when the take has no id. */
export function finishThisTake(clipId: string, take: number, settings: Settings): void {
    const g = takeGrade(settings);
    const key = getClipKeyReader()?.(clipId)?.takes?.find((t) => t.take === take)?.key;
    if (!g || !key) {
        useToastStore.getState().showToast(`${FINISH_NAME}: take ${take}'s saved file can't be found (no vault key) — nothing was sent.`, 'error');
        return;
    }
    void openGpuToolWindow({ toolId: FINISH_TOOL, clipId, takeId: key, makes: `Take ${take} (${g.width}×${g.height}) ${finishArrow(g)} — a new take next to the draft; the draft is kept.` });
}

/** "Draft · 960×544 · 5.0 s" + (Draft only) the one button. Nothing when the take can't be told (no recipe recorded). */
export function DraftFinishLine({ clipId, take, settings }: { clipId?: string; take?: number; settings: Settings }) {
    const hasGpu = useHasGpu();
    const g = takeGrade(settings);
    if (!g) return null;
    const b = finishButton(g, { hasGpu });
    return (
        <div className="draft-finish nodrag" data-take-grade={g.grade}>
            <span className={`draft-finish__label is-${g.grade === 'Draft' ? 'draft' : 'final'}`}>{g.label}</span>
            {b.show && clipId && take ? (
                <button type="button" className="draft-finish__btn" data-finish-draft="" disabled={b.disabled} title={b.title}
                    onClick={(e) => { e.stopPropagation(); finishThisTake(clipId, take, settings); }}>{b.label}</button>
            ) : null}
        </div>
    );
}

export default DraftFinishLine;
