/* Shot card takes — TAKES RULE (owner 2026-11-08).
   "Keep selected" HIDES the other takes (media.hiddenImageTakes, by ref); nothing is deleted.
   This pure helper splits the card's takes (imageHistory A, B, C… then the live image) into the
   ones the version picker shows and the hidden "Older takes". Each card take is matched to its
   saved ref by URL identity (never array position). Pure — no store, no DOM. */

import type { ShotImageState } from '@/lib/imageTypes';

export interface CardTake {
    url: string;
    /** imageHistory index, or -1 for the live image (the card's activeVersion value). */
    versionIndex: number;
    /** Display index for the A/B/C label (history index; live image = history length). */
    labelIndex: number;
    /** The saved take ref (media-store key), when the card take is one. */
    ref?: string;
}

export interface CardTakeSplit {
    visible: CardTake[];
    hidden: CardTake[];
}

export function splitCardTakes(
    state: Pick<ShotImageState, 'image' | 'imageHistory'> | undefined,
    media: { imageVersions?: string[]; hiddenImageTakes?: string[] } | undefined,
    lookup: (ref: string) => string | undefined,
): CardTakeSplit {
    const visible: CardTake[] = [];
    const hidden: CardTake[] = [];
    if (!state) return { visible, hidden };
    const history = state.imageHistory || [];
    const refs = media?.imageVersions ?? [];
    const hiddenRefs = new Set((media?.hiddenImageTakes ?? []).filter((r) => refs.includes(r)));
    const takes: CardTake[] = history.map((img, i) => ({ url: img.url, versionIndex: i, labelIndex: i }));
    if (state.image) takes.push({ url: state.image.url, versionIndex: -1, labelIndex: history.length });
    for (const t of takes) {
        const ref = refs.find((r) => lookup(r) === t.url);
        const take = ref ? { ...t, ref } : t;
        (ref && hiddenRefs.has(ref) ? hidden : visible).push(take);
    }
    return { visible, hidden };
}
