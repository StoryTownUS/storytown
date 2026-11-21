'use client';

/**
 * usePipelineNav — Navigation hook for workspace routes.
 *
 * Provides navigateTo (by route name + optional tab) and navigateToStep
 * (legacy bridge for existing step-number consumers).
 */

import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { ROUTES, STEP_TO_ROUTE, type RouteName } from '@/lib/routes';
import { beginPageSwitch } from '@/components/ui/page-loader';

/** Every push here is a page switch: arm the page loader's 2-second clock first. */
function go(router: ReturnType<typeof useRouter>, path: string) {
  beginPageSwitch(path);
  router.push(path);
}

export function usePipelineNav() {
  const router = useRouter();

  const navigateTo = useCallback((route: RouteName, tab?: string) => {
    const path = tab ? `${ROUTES[route]}?tab=${tab}` : ROUTES[route];
    go(router, path);
  }, [router]);

  /** Bridge for legacy step-number consumers */
  const navigateToStep = useCallback((step: number) => {
    const mapping = STEP_TO_ROUTE[step];
    if (!mapping) return;
    const path = mapping.tab
      ? `${mapping.route}?tab=${mapping.tab}`
      : mapping.route;
    go(router, path);
  }, [router]);

  return { navigateTo, navigateToStep };
}
