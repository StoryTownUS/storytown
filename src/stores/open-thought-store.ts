/* ═══════════════════════════════════════════════════════════════
   Open Thought — Page Context store (slimmed)

   This store now owns ONE thing: the AD's "eyes" — the PageContext
   (which page/surface the director is on, plus any focused shot/scene/
   entity). It is read by use-ad-page-context,
   use-assistant-director.

   The old sessions / messages / isOpen / streaming / commits state is
   GONE. The Assistant Director's one shared thread lives in
   `ad-conversation-store` (a superset: same transcript + inline media +
   streaming). The heavy OpenThoughtPanel power renderer is archived at
   `_archive/OpenThoughtPanel.tsx`; this file must NOT grow that state back.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import type { PageContext } from '@/lib/open-thought-types';

interface OpenThoughtStore {
    /** Where the director is and what they have focused (the AD's context). */
    pageContext: PageContext;
    setPageContext: (ctx: PageContext) => void;
}

export const useOpenThoughtStore = create<OpenThoughtStore>((set) => ({
    pageContext: { page: 'welcome' },
    setPageContext: (ctx) => set({ pageContext: ctx }),
}));
