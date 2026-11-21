/* How the Story Bible is VIEWED (owner 2026-10-30): which cast tiers are hidden. A view, not the story —
   it never changes a card. One door: the Bible's arrange menu → Show AND the AD's showCastTiers both call
   setHiddenTiers. Kept across reloads (long-format films get big: filtering keeps them manageable).
   t_3611f197: which card is OPEN (its page), by entity id. One door: double-click on a card AND the AD's
   openBibleCard both call openCard. NOT kept across reloads (partialize saves hiddenTiers only). */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { CAST_TIERS, type CastTier } from '@/lib/background-cast';

export type BibleCardType = 'character' | 'location' | 'object';

interface BibleViewState {
    hiddenTiers: CastTier[];
    setHiddenTiers: (t: readonly CastTier[]) => void;
    toggleTier: (t: CastTier) => void;
    /** The Bible card whose page is open (entity id), or null. */
    openCardId: string | null;
    openCard: (id: string | null) => void;
    /** The card whose PICTURE TOOL (the image workstation) should open, by entity id — the card menu's "Image editor"
     *  and the "Make its picture" door (bible-actions makeItsPicture) set it; the open card's panel opens it, then clears. */
    pictureToolId: string | null;
    openPictureTool: (id: string | null) => void;
}

/** What is kept across reloads: the hidden tiers only (an open card is never re-opened by a reload). */
export const savedBibleView = (s: BibleViewState): { hiddenTiers: CastTier[] } => ({ hiddenTiers: s.hiddenTiers });

export const useBibleViewStore = create<BibleViewState>()(persist((set, get) => ({
    hiddenTiers: [],
    setHiddenTiers: (t) => set({ hiddenTiers: CAST_TIERS.filter((x) => t.includes(x)) }),
    toggleTier: (t) => {
        const h = get().hiddenTiers;
        get().setHiddenTiers(h.includes(t) ? h.filter((x) => x !== t) : [...h, t]);
    },
    openCardId: null,
    openCard: (id) => set({ openCardId: id || null }),
    pictureToolId: null,
    // Opening the picture tool opens its card too (one call, by id); null = the request was handled.
    openPictureTool: (id) => set(id ? { openCardId: id, pictureToolId: id } : { pictureToolId: null }),
}), { name: 'storytown-bible-view', partialize: savedBibleView }));

/** The open card's id → which list holds it (by id, never position). null = in no list. */
export function openCardOf(
    id: string | null,
    lists: { characters: readonly { id: string }[]; locations: readonly { id: string }[]; objects: readonly { id: string }[] },
): { id: string; type: BibleCardType } | null {
    if (!id) return null;
    if (lists.characters.some((c) => c.id === id)) return { id, type: 'character' };
    if (lists.locations.some((l) => l.id === id)) return { id, type: 'location' };
    if (lists.objects.some((o) => o.id === id)) return { id, type: 'object' };
    return null;
}
