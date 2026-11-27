/* ═══════════════════════════════════════════════════════════════
   A1 — useFormatOptions: provider-aware aspect ratio + resolution options.
   
   Reads the active provider's manifest to determine which aspect ratios
   and resolutions are available. UI components consume this instead of
   hardcoding lists.
   ═══════════════════════════════════════════════════════════════ */

import { useMemo } from 'react';

/** Aspect ratio display metadata */
export interface AspectRatioOption {
    value: string;
    label: string;
    icon: string;   // visual preview icon
}

/** Resolution display metadata */
export interface ResolutionOption {
    value: string;
    label: string;
    costHint?: string;  // e.g. '2× cost'
}

export interface FormatOptions {
    aspectRatios: AspectRatioOption[];
    resolutions: ResolutionOption[];
    defaultAspectRatio: string;
    defaultResolution: string;
}

// ─── Static metadata for aspect ratios ───

const ASPECT_RATIO_META: Record<string, { label: string; icon: string }> = {
    '16:9':   { label: '16:9',    icon: '▬' },
    '9:16':   { label: '9:16',    icon: '▮' },
    '1:1':    { label: '1:1',     icon: '◼' },
    '4:3':    { label: '4:3',     icon: '▭' },
    '3:4':    { label: '3:4',     icon: '▯' },
    '2.39:1': { label: '2.39:1',  icon: '▬▬' },
    '2.76:1': { label: '2.76:1',  icon: '▬▬▬' },
};

const RESOLUTION_META: Record<string, { label: string; costHint?: string }> = {
    '1K':  { label: '1K' },
    '2K':  { label: '2K' },
    '4K':  { label: '4K', costHint: '2× cost' },
};

const DEFAULT_ASPECT_RATIOS = ['16:9', '9:16', '1:1'];
const DEFAULT_RESOLUTIONS = ['2K'];

/**
 * Provider-aware format options hook.
 * 
 * @param activeProviderManifest - The manifest data from the active provider
 *        (aspect ratios + resolutions). Can be partial or undefined.
 * @param projectAspectRatio - Current project-level aspect ratio
 */
export function useFormatOptions(
    manifestAspectRatios?: string[],
    manifestResolutions?: string[],
    projectAspectRatio: string = '16:9',
): FormatOptions {
    return useMemo(() => {
        const rawAspects = manifestAspectRatios && manifestAspectRatios.length > 0
            ? manifestAspectRatios
            : DEFAULT_ASPECT_RATIOS;

        const aspectRatios: AspectRatioOption[] = rawAspects.map(ar => ({
            value: ar,
            label: ASPECT_RATIO_META[ar]?.label || ar,
            icon: ASPECT_RATIO_META[ar]?.icon || '▭',
        }));

        // Resolutions — derive from manifest or use defaults
        const rawResolutions = manifestResolutions && manifestResolutions.length > 0
            ? manifestResolutions.map(r => {
                // Normalize: '720p' → '1K', '1080p' → '2K', '4k' → '4K'
                if (r === '720p') return '1K';
                if (r === '1080p') return '2K';
                if (r === '4k') return '4K';
                return r;
            })
            : DEFAULT_RESOLUTIONS;

        // Deduplicate
        const uniqueRes = [...new Set(rawResolutions)];

        const resolutions: ResolutionOption[] = uniqueRes.map(r => ({
            value: r,
            label: RESOLUTION_META[r]?.label || r,
            costHint: RESOLUTION_META[r]?.costHint,
        }));

        return {
            aspectRatios,
            resolutions,
            defaultAspectRatio: projectAspectRatio,
            defaultResolution: '2K',
        };
    }, [manifestAspectRatios, manifestResolutions, projectAspectRatio]);
}
