/* ═══════════════════════════════════════════════════════════════
   grade-card — TOOLS-B7 (owner, 2026-11-07): the GRADE tool card's table.
   One clip in / one clip out, no gold ports. Two kinds of engine on ONE row:
     • EXACT — "Exact (in your browser · free)": src/lib/compose-grade (ffmpeg.wasm),
       COLOUR (Lift/Gamma/Gain/Saturation/Temperature/Tint) + LOOK (.cube LUT + Strength).
       Its settings live in card data `grade` (never sent to a maker).
     • AI looks — `toolEngines('grade')` (TOOLS-C3 adds the cells). The card passes
       Prompt (+ Strength) through the ONE finishing path (runFinishingCard →
       runFinishingTool → route()). Those settings live in card data `settings`,
       so the shared run/resume functions work unchanged.
   Pure: no React, no store.
   ═══════════════════════════════════════════════════════════════ */
import type { GridJob } from '@/lib/studio-bridge/grid';

export const GRADE_CARD = {
    nodeType: 'gradeNode',
    job: 'grade' as GridJob,
    name: 'Grade',
    idPrefix: 'grade',
    blurb: 'Colour a clip — lift, gamma, gain, saturation, warmth, or a LUT look.',
} as const;

/** The local engine's identity (identity by id — never a maker in the grid). */
export const GRADE_EXACT_ENGINE = { manifestId: 'local-ffmpeg', modelId: 'grade-exact' } as const;
export const GRADE_EXACT_ID = `${GRADE_EXACT_ENGINE.manifestId}|${GRADE_EXACT_ENGINE.modelId}`;
export const GRADE_EXACT_LABEL = 'Exact (in your browser · free)';

/** Tip line under the engine (Exact). */
export const GRADE_TIP = 'Best results: Decompression → Grade';
/** Under an AI engine's name. */
export const GRADE_AI_NOTE = 're-creates the picture — faces and details can change';

export function isExactGradeEngine(engine: { manifestId?: string; modelId?: string } | undefined): boolean {
    // No pick yet = Exact (the always-there, free default).
    return !engine || (engine.manifestId === GRADE_EXACT_ENGINE.manifestId && engine.modelId === GRADE_EXACT_ENGINE.modelId);
}

/** TOOLS-AD5: the ONE write behind the card's Exact controls (Colour sliders, LUT pick, LUT
 *  Strength) — the card's `writeGrade` and the AD's `setToolCard` both call it, then write the
 *  returned object as card data `grade`. `undefined` removes the key (e.g. LUT "None"). */
export function gradeExactWrite(grade: Record<string, unknown> | undefined, key: string, value: unknown): Record<string, unknown> {
    const next = { ...(grade ?? {}) };
    if (value === undefined) delete next[key]; else next[key] = value;
    return next;
}

/** Bin assets that are .cube LUTs (tagged `lut` by the card, or a label ending .cube). */
export function isLutAsset(a: { label?: string; tags?: string[]; mediaKey: string }): boolean {
    return !!a.tags?.includes('lut') || /\.cube$/i.test(a.label ?? '') || a.mediaKey.startsWith('lut:');
}
