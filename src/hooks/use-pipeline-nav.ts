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
import { goToPage } from '@/components/ui/page-loader';

export function usePipelineNav() {
  const router = useRouter();

  const navigateTo = useCallback((route: RouteName, tab?: string) => {
    const path = tab ? `${ROUTES[route]}?tab=${tab}` : ROUTES[route];
    goToPage(router, path);
  }, [router]);

  /** Bridge for legacy step-number consumers */
  const navigateToStep = useCallback((step: number) => {
    const mapping = STEP_TO_ROUTE[step];
    if (!mapping) return;
    const path = mapping.tab
      ? `${mapping.route}?tab=${mapping.tab}`
      : mapping.route;
    goToPage(router, path);
  }, [router]);

  return { navigateTo, navigateToStep };
}
