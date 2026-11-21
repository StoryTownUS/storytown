/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Cost Estimation
   
   Pre-flight cost estimation and formatting utilities.
   Delegates to each manifest's costEstimator function.
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, CostEstimate } from './types';

/**
 * Estimate the cost of a generation request against a specific manifest.
 */
export function estimateCost(
    manifest: ProviderManifest,
    req: GenerationRequest,
): CostEstimate {
    return manifest.costEstimator(req);
}

/**
 * Format a cost estimate for display.
 * Uses the same precision rules as the existing formatEstCost in SettingsPanel.
 */
export function formatCost(cost: number): string {
    if (cost === 0) return 'Free';
    if (cost < 0.01) return `$${cost.toFixed(4)}`;
    return `$${cost.toFixed(2)}`;
}

/**
 * Format a CostEstimate range for display.
 * If min === max, shows a single value. Otherwise shows a range.
 */
export function formatCostEstimate(estimate: CostEstimate): string {
    if (estimate.min === estimate.max) {
        return `${formatCost(estimate.min)} ${estimate.unit}`;
    }
    return `${formatCost(estimate.min)} – ${formatCost(estimate.max)} ${estimate.unit}`;
}
