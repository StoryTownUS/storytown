/* 100% VIEW (owner GO 2026-12-08): the zoom that shows a picture at its REAL pixels — 1 file pixel = 1 screen (device)
   pixel. ONE rule for the main viewer (ProgramMonitor) and the Bin's quick-look viewer. Pure. */

/** The zoom in % (of the FITTED size) that draws `file` 1:1. `box` = the area it is fitted into (CSS px), contain-fit. */
export function realPixelZoom(file: { w: number; h: number }, box: { w: number; h: number }, dpr = 1): number | null {
    if (!(file.w > 0 && file.h > 0 && box.w > 0 && box.h > 0)) return null;
    const fittedW = Math.min(box.w, box.h * (file.w / file.h));
    return (file.w / (fittedW * (dpr > 0 ? dpr : 1))) * 100;
}

/** "4420 × 1872 · 100%" — the words beside the 100% button. */
export const realPixelWords = (file: { w: number; h: number }) => `${file.w} × ${file.h} · 100%`;
