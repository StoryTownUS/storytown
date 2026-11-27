/* SHIP R-3 (owner 2026-11-13, money door): Retake on a take card (the AD chat's and the Make box's — ONE card,
   MakeResultCard) spends money, so it goes through the SAME ask card as every other paid run BEFORE anything is
   sent: the decider's own line (video: videoCell → videoCellLine; picture: pictureCell → payCardLine) = engine ·
   provider · length · W×H. The price itself stays off the card (NO-PRICES lock, 2026-11-11) — the decider prices it,
   Settings → Usage records it. A pick the decider would now run differently, or refuses, stops here: $0, no card.
   Lives outside the Make box files on purpose (the box's NO-PRICES scan bans the card-line builders there). */
import type { RetakeSpec } from '@/lib/make-box/make-run';

export type RetakeAsk = { ok: true; line: string } | { ok: false; line: string };

/** The ask card's words for this retake, from the deciders — or the plain refusal (nothing spent). */
export async function retakeAskLine(again: RetakeSpec): Promise<RetakeAsk> {
    if (again.mode === 'picture') {
        const [{ pictureCellOf, pictureRowsNow }, { payCardLine }] = await Promise.all([import('@/lib/make-box/make-fill'), import('@/lib/studio-bridge/pay-card-line')]);
        const { cell, pixels } = pictureCellOf({ prompt: again.args.prompt, refs: [], ratio: again.args.aspectRatio, quality: again.args.quality, providerId: again.args.providerId }, pictureRowsNow().defaultId);
        if ('error' in cell) return { ok: false, line: cell.error };
        return { ok: true, line: payCardLine({ engine: cell.words, sizeText: pixels, usd: cell.usd }) };
    }
    const [{ useSegments }, { useProjectStore }, { useOutputAspect }, { mentionNames, videoAskOf }, { videoCell, videoCellLine }] = await Promise.all([
        import('@/stores/segment-store'), import('@/stores/project-store'), import('@/stores/output-aspect-store'),
        import('@/lib/make-box/make-fill'), import('@/components/vpb/ltx/video-cell')]);
    const seg = useSegments.getState().segments.find((s) => s.id === again.shotId);
    if (!seg) return { ok: false, line: 'That shot is no longer in the film. Nothing was spent.' };
    const names = mentionNames(seg, false, useProjectStore.getState().project?.bibleEntities ?? []);
    const c = await videoCell({ ...videoAskOf(seg, names, useOutputAspect.getState().aspect), want: again.pin || seg.modelPick });
    if ('error' in c) return { ok: false, line: c.error };
    // Picked = run: the runner stops on the same mismatch, but say it before any card.
    if (again.pin && c.pick !== again.pin) return { ok: false, line: `This take was made with ${again.pin}, but a retake would now run ${c.words} (${c.pick}). Nothing was spent — pick the engine on the shot, then make it.` };
    return { ok: true, line: videoCellLine(c) };
}

/** Retake's door: the ask card first; true only when the director pressed Go ahead. A refusal is said by `onRefused`. */
export async function askRetake(again: RetakeSpec, onRefused: (line: string) => void): Promise<boolean> {
    const a = await retakeAskLine(again);
    if (!a.ok) { onRefused(a.line); return false; }
    const { askConfirm } = await import('@/components/ui/confirm-host');
    return askConfirm({ title: 'Make another take? This spends money on your key.', message: a.line, okLabel: 'Go ahead', cancelLabel: 'Not now' });
}
