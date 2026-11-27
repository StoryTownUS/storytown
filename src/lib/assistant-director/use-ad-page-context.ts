'use client';

/* ═══════════════════════════════════════════════════════════════
   Assistant Director (AD) — Eyes: page-context sync
   ───────────────────────────────────────────────────────────────
   Wires the AD's "eyes". This hook keeps PageContext.page
   in sync with the current route using the pre-cut
   ROUTE_TO_SURFACE seam in src/lib/routes.ts, so the AD always
   knows which section the director is looking at.

   Focused shot/scene/entity are populated by the panels that own
   that selection (a later slice); this hook owns the page/surface.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { ROUTE_TO_SURFACE } from '@/lib/routes';
import { useOpenThoughtStore } from '@/stores/open-thought-store';
import type { PageContext } from '@/lib/open-thought-types';
import type { ADPage } from './ad-types';

/** Map a surface name from routes.ts to a PageContext.page value. */
function surfaceToPage(surface: string | undefined): ADPage {
    switch (surface) {
        case 'develop':
            return 'develop';
        case 'bible':
            return 'bible';
        case 'coverage':
            // v1.98 Coverage step: without this it fell to 'welcome' and the AD hid itself.
            return 'coverage';
        case 'storyboard':
            return 'storyboard';
        case 'muybridge':
            // muybridge has no dedicated PageContext page; it lives under the
            // storyboard/timeline surfaces. 'timeline' is the closest existing value.
            return 'timeline';
        case 'training':
            return 'training';
        default:
            return 'welcome';
    }
}

/**
 * Keep OpenThought/AD PageContext.page in sync with the current route.
 * Mount once, high in the tree (the AD provider). Preserves any
 * focused shot/scene/entity already set by the owning panels.
 */
export function useADPageContextSync(): void {
    const pathname = usePathname();
    const setPageContext = useOpenThoughtStore((s) => s.setPageContext);

    useEffect(() => {
        if (!pathname) return;
        // Longest-prefix match so /storyboard?tab=... and nested paths resolve.
        const match = Object.keys(ROUTE_TO_SURFACE)
            .filter((route) => pathname === route || pathname.startsWith(route + '/') || pathname.startsWith(route))
            .sort((a, b) => b.length - a.length)[0];
        const surface = match ? ROUTE_TO_SURFACE[match] : undefined;
        const page = surfaceToPage(surface);

        const current = useOpenThoughtStore.getState().pageContext;
        if (current.page === page) return; // no-op if unchanged (avoids churn)

        // Preserve focus fields; only the page/surface changes here.
        setPageContext({ ...current, page });
    }, [pathname, setPageContext]);
}
