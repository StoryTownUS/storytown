/* ═══════════════════════════════════════════════════════════════
   bible-look — the Story Bible's film look rows (Mood Board → Visual Signature)
   bible-page (owner GO 2026-11-25): the chip tables + updateStyle moved VERBATIM out of BibleStudio
   so the chips, the Start From tiles, Clear, and the AD (setLookPreset / setLookRows) are ONE door.
   ═══════════════════════════════════════════════════════════════ */
import { useProjectStore } from '@/stores/project-store';
import { DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
import type { FilmStock, ColorGrade, GrainTexture, EraStyle, VisualStyle } from '@/lib/imageTypes';
import { CAMERA_BODY_OPTIONS, LENS_TYPE_OPTIONS } from '@/lib/camera-vocabulary';

export const FILM_STOCKS: { value: FilmStock; label: string }[] = [
    { value: 'none', label: 'Default' },
    { value: 'kodak-portra-400', label: 'Portra' },
    { value: 'kodak-ektar-100', label: 'Ektar' },
    { value: 'fuji-velvia-50', label: 'Velvia' },
    { value: 'ilford-hp5', label: 'B&W' },
    { value: 'cinestill-800t', label: 'CineStill' },
    { value: 'arri-alexa', label: 'ARRI' },
    { value: 'red-v-raptor', label: 'RED' },
];
export const COLOR_GRADES: { value: ColorGrade; label: string }[] = [
    { value: 'none', label: 'None' },
    { value: 'teal-orange', label: 'Teal&Orange' },
    { value: 'warm-golden-hour', label: 'Golden' },
    { value: 'cool-moonlight', label: 'Moonlight' },
    { value: 'bleach-bypass', label: 'Bypass' },
    { value: 'desaturated-matte', label: 'Matte' },
    { value: 'high-contrast-bw', label: 'Hi-Con B&W' },
    { value: 'neon-noir', label: 'Neon Noir' },
];
export const GRAINS: { value: GrainTexture; label: string }[] = [
    { value: 'none', label: 'None' },
    { value: 'clean-digital', label: 'Digital' },
    { value: '35mm-subtle', label: '35mm' },
    { value: '35mm-heavy', label: 'Gritty' },
    { value: '16mm-vintage', label: '16mm' },
    { value: 'super8-lo-fi', label: 'Super 8' },
];
export const ERAS: { value: EraStyle; label: string }[] = [
    { value: 'none', label: 'None' },
    { value: 'modern-clean', label: 'Modern' },
    { value: '90s-indie', label: "90s" },
    { value: '80s-neon', label: '80s' },
    { value: '70s-cinema', label: '70s' },
    { value: '60s-pop', label: '60s' },
    { value: 'noir-classic', label: 'Noir' },
    { value: 'documentary', label: 'Doc' },
];

/** The Clear tile: back to no look (all six rows off). */
export const LOOK_CLEAR: Partial<VisualStyle> = { filmStock: 'none', colorGrade: 'none', grain: 'none', era: 'none', cameraBody: 'none', lensType: 'none' };

/** The six Visual Signature rows as the Mood Board shows them: row name → its chips (Camera Body / Lens Type start with "Default" = 'none'). */
export const LOOK_ROWS = {
    filmStock: { name: 'Film / Camera', chips: FILM_STOCKS as { value: string; label: string }[] },
    colorGrade: { name: 'Color Grade', chips: COLOR_GRADES as { value: string; label: string }[] },
    grain: { name: 'Grain', chips: GRAINS as { value: string; label: string }[] },
    era: { name: 'Era', chips: ERAS as { value: string; label: string }[] },
    cameraBody: { name: 'Camera Body', chips: [{ value: 'none', label: 'Default' }, ...CAMERA_BODY_OPTIONS] as { value: string; label: string }[] },
    lensType: { name: 'Lens Type', chips: [{ value: 'none', label: 'Default' }, ...LENS_TYPE_OPTIONS] as { value: string; label: string }[] },
} as const;
export type LookRow = keyof typeof LOOK_ROWS;

/** THE look write — every chip, Start From tile, Clear, and the AD's setLookPreset / setLookRows (was BibleStudio's updateStyle). */
export function setLookStyle(partial: Partial<VisualStyle>): VisualStyle {
    const st = useProjectStore.getState();
    if (!st.project) throw new Error('No project is open.');
    st.setVisualStyle({ ...(st.project.visualStyle ?? DEFAULT_VISUAL_STYLE), ...partial });
    const back = useProjectStore.getState().project?.visualStyle;
    const lost = (Object.keys(partial) as (keyof VisualStyle)[]).filter((k) => back?.[k] !== partial[k]);
    if (!back || lost.length) throw new Error(`The film look did not save (${lost.join(', ') || 'no look'}).`);
    return back;
}
