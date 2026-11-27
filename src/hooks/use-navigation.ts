/**
 * useNavigation — Centralized pipeline navigation hook (Slice 7.4)
 *
 * Single replacement for all `wizard-store.setCurrentStep(N)` calls.
 * Maps step numbers to route+tab URLs via STEP_TO_ROUTE.
 *
 * URL-only: no shadow-write to wizard-store.
 * StepSync mirrors the URL → wizard-store for backward compat.
 *
 * Slice 7.6 deletes StepSync + currentStep entirely, making this
 * the sole navigation path.
 */

'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { STEP_TO_ROUTE, STEP_MAP } from '@/lib/routes';
import type { StepDestination } from '@/lib/routes';
import { beginPageSwitch } from '@/components/ui/page-loader';

export function useNavigation() {
    const router = useRouter();

    /**
     * Navigate to a pipeline step by number.
     * URL-only — StepSync mirrors to wizard-store.
     */
    const navigateToStep = useCallback((step: number) => {
        const target = STEP_TO_ROUTE[step];
        if (!target) {
            console.warn(`[useNavigation] No route for step ${step}`);
            return;
        }
        const url = target.tab ? `${target.route}?tab=${target.tab}` : target.route;
        beginPageSwitch(url);   // page-switch loader: horse only if the page isn't drawn in 2 s
        router.push(url);
    }, [router]);

    /**
     * Navigate to a named destination (semantic routing).
     * e.g. navigateTo('story-bible') → /bible
     */
    const navigateTo = useCallback((dest: StepDestination) => {
        const step = STEP_MAP[dest];
        if (step !== undefined) {
            navigateToStep(step);
        } else {
            console.warn(`[useNavigation] Unknown destination: '${dest}'`);
        }
    }, [navigateToStep]);

    return { navigateToStep, navigateTo };
}
