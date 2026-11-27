/* ═══════════════════════════════════════════════════════════════
   Coverage C11: the page's 15-inch layout decision (PURE).

   The floor plan is NEVER hidden because the window is narrow (the owner's 15-inch laptop is
   1517 px wide with the AD panel open). By width:
     1. room for script + plan + shots   → three columns
     2. less                             → the shot list folds into a tab: ONE side column,
                                            "Plan | Shots", beside the script
     3. even less                        → that column narrows (down to PANEL_MIN_W) and the
                                            script page is drawn a little smaller (never below
                                            SCRIPT_MIN_SCALE) so it stays readable, no sideways scroll
   Same width = same answer. No React, no DOM.
   ═══════════════════════════════════════════════════════════════ */

/** The script page (816) + its padding. Below this the page is drawn smaller (scale). */
export const SCRIPT_MIN_W = 864;
/** Full width of the floor plan column. */
export const PLAN_W = 320;
/** Full width of the shot list column. */
export const SHOTS_W = 260;
/** The side column never gets narrower than this (the plan stays usable). */
export const PANEL_MIN_W = 260;
/** The script page is never drawn smaller than this (12pt Courier stays readable at ~9pt). */
export const SCRIPT_MIN_SCALE = 0.75;

export type CoverageTab = 'plan' | 'shots';

export interface CoverageLayout {
    /** 'columns' = each open panel in its own column; 'tabs' = plan + shots share one column (Plan | Shots). */
    mode: 'columns' | 'tabs';
    plan: boolean;
    shots: boolean;
    /** Width of the plan column (columns mode) or of the shared tab column (tabs mode); 0 = none. */
    planW: number;
    shotsW: number;
    /** The script page's drawing scale (1 = full size). */
    scriptScale: number;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

function scaleFor(scriptW: number): number {
    if (!Number.isFinite(scriptW) || scriptW >= SCRIPT_MIN_W) return 1;
    return round3(Math.max(SCRIPT_MIN_SCALE, scriptW / SCRIPT_MIN_W));
}

/** One side column of up to `full` px: full when it fits beside a full-size script, else narrower (never below PANEL_MIN_W). */
function sideW(availableW: number, full: number): number {
    if (!Number.isFinite(availableW)) return full;
    return Math.max(PANEL_MIN_W, Math.min(full, Math.floor(availableW - SCRIPT_MIN_W)));
}

/** What sits beside the script at this width. Whatever the user opened is always shown. */
export function coverageLayout(availableW: number, want: { plan: boolean; shots: boolean }): CoverageLayout {
    const W = Number.isFinite(availableW) ? Math.max(0, availableW) : Infinity;
    if (want.plan && want.shots) {
        if (W >= SCRIPT_MIN_W + PLAN_W + SHOTS_W) {
            return { mode: 'columns', plan: true, shots: true, planW: PLAN_W, shotsW: SHOTS_W, scriptScale: 1 };
        }
        // the shot list folds first: into a tab beside the plan
        const w = sideW(W, PLAN_W);
        return { mode: 'tabs', plan: true, shots: true, planW: w, shotsW: w, scriptScale: scaleFor(W - w) };
    }
    if (want.plan) {
        const w = sideW(W, PLAN_W);
        return { mode: 'columns', plan: true, shots: false, planW: w, shotsW: 0, scriptScale: scaleFor(W - w) };
    }
    if (want.shots) {
        const w = sideW(W, SHOTS_W);
        return { mode: 'columns', plan: false, shots: true, planW: 0, shotsW: w, scriptScale: scaleFor(W - w) };
    }
    return { mode: 'columns', plan: false, shots: false, planW: 0, shotsW: 0, scriptScale: scaleFor(W) };
}
