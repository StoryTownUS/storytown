/* ═══════════════════════════════════════════════════════════════
   Merge engine — the PURE part (TOOLS-B0, 2026-11-07)

   Nuke-style Merge: Foreground over Background, optional Matte, one of 8
   modes. This file only checks settings and writes the ffmpeg filter graph
   string. No ffmpeg, no browser, no media store — unit-tested as strings.
   merge-clips.ts runs it.

   Inputs in the graph: [0:v] = foreground, [1:v] = background, [2:v] = matte.

   Graph shape (every mode):
     fg (+ matte → alphamerge, or fg's own alpha) → edge grow/shrink + soften
       on the alpha → scale → opacity            = [fgl]
     fg placed on a see-through copy of bg        = [layer]  (bg size, alpha = fg's)
     Over:   bg ⊕ layer by overlay
     others: blend(bg, layer colours) by mode, then cut back to the layer's
             alpha and laid over bg — so the mode only touches pixels under
             the foreground (and its matte), never the whole frame.
   Output length = background length (fg + matte are held on their last frame
   and the graph stops with the background, shortest=1).
   ═══════════════════════════════════════════════════════════════ */

export const MERGE_MODES = [
    'over', 'screen', 'multiply', 'overlay', 'soft-light', 'lighten', 'darken', 'color-dodge',
] as const;
export type MergeMode = typeof MERGE_MODES[number];

/** Plain names for the card (TOOLS-B). */
export const MERGE_MODE_LABELS: Record<MergeMode, string> = {
    'over': 'Over', 'screen': 'Screen', 'multiply': 'Multiply', 'overlay': 'Overlay',
    'soft-light': 'Soft light', 'lighten': 'Lighten', 'darken': 'Darken', 'color-dodge': 'Color dodge',
};

/**
 * ffmpeg `blend` mode per Merge mode + which picture goes on TOP.
 * ffmpeg's formulas are not all symmetric (blend_modes.c, A = top, B = bottom):
 *   overlay   = A<½ ? 2AB : screen      → conditioned on A  → A must be the BASE (bg)
 *   softlight = A² + 2B·A(1−A)          → A is the base     → top = bg
 *   dodge     = B / (1−A)               → A is the blend layer → top = fg
 * screen / multiply / lighten / darken are symmetric.
 */
export const BLEND_FOR_MODE: Record<Exclude<MergeMode, 'over'>, { ffmpeg: string; top: 'bg' | 'fg' }> = {
    'screen': { ffmpeg: 'screen', top: 'fg' },
    'multiply': { ffmpeg: 'multiply', top: 'fg' },
    'overlay': { ffmpeg: 'overlay', top: 'bg' },
    'soft-light': { ffmpeg: 'softlight', top: 'bg' },
    'lighten': { ffmpeg: 'lighten', top: 'fg' },
    'darken': { ffmpeg: 'darken', top: 'fg' },
    'color-dodge': { ffmpeg: 'dodge', top: 'fg' },
};

/** Largest edge grow/shrink, in pixels (each pixel = one 3×3 dilation/erosion pass). */
export const MAX_EDGE_GROW = 64;
/** Largest edge soften (blur sigma, pixels). */
export const MAX_EDGE_SOFTEN = 100;

export interface MergeSize { width: number; height: number }

/** The settings on the Merge card (everything except the three inputs). */
export interface MergeSettings {
    mode: MergeMode;
    /** 0..1 — how much of the foreground shows. */
    opacity: number;
    /** Blur on the matte edge, pixels (0 = hard). */
    edgeSoften: number;
    /** + grows the matte, − shrinks it, whole pixels. */
    edgeGrow: number;
    /** Foreground top-left in OUTPUT pixels. */
    x: number;
    y: number;
    /** Foreground scale (1 = its own size). */
    scale: number;
    /** Output size; defaults to the background's size. */
    size?: MergeSize;
}

export const DEFAULT_MERGE_SETTINGS: MergeSettings = {
    mode: 'over', opacity: 1, edgeSoften: 0, edgeGrow: 0, x: 0, y: 0, scale: 1,
};

function finite(n: unknown): n is number { return typeof n === 'number' && Number.isFinite(n); }

/** Throws a plain sentence for the first bad setting. */
export function validateMergeSettings(s: MergeSettings): void {
    if (!(MERGE_MODES as readonly string[]).includes(s.mode)) {
        throw new Error(`Merge: "${String(s.mode)}" is not a Merge mode. Use one of: ${MERGE_MODES.map(m => MERGE_MODE_LABELS[m]).join(', ')}.`);
    }
    if (!finite(s.opacity) || s.opacity < 0 || s.opacity > 1) throw new Error(`Merge: opacity must be between 0 and 1 (got ${s.opacity}).`);
    if (!finite(s.edgeSoften) || s.edgeSoften < 0 || s.edgeSoften > MAX_EDGE_SOFTEN) throw new Error(`Merge: edge soften must be 0 to ${MAX_EDGE_SOFTEN} pixels (got ${s.edgeSoften}).`);
    if (!finite(s.edgeGrow) || !Number.isInteger(s.edgeGrow) || Math.abs(s.edgeGrow) > MAX_EDGE_GROW) throw new Error(`Merge: edge grow/shrink must be a whole number from −${MAX_EDGE_GROW} to ${MAX_EDGE_GROW} pixels (got ${s.edgeGrow}).`);
    if (!finite(s.x) || !finite(s.y)) throw new Error('Merge: the foreground position must be numbers.');
    if (!finite(s.scale) || s.scale <= 0 || s.scale > 16) throw new Error(`Merge: scale must be above 0 and at most 16 (got ${s.scale}).`);
    if (s.size) assertSize(s.size, 'output size');
}

function assertSize(z: MergeSize, what: string): void {
    if (!finite(z.width) || !finite(z.height) || !Number.isInteger(z.width) || !Number.isInteger(z.height) || z.width < 2 || z.height < 2) {
        throw new Error(`Merge: ${what} must be whole pixels, at least 2×2 (got ${z?.width}×${z?.height}).`);
    }
}

/** Loud, plain error when the matte is not the foreground's size (the matte cuts the foreground pixel for pixel). */
export function assertMatteMatches(foreground: MergeSize, matte: MergeSize): void {
    if (foreground.width !== matte.width || foreground.height !== matte.height) {
        throw new Error(
            `Merge: the matte is ${matte.width}×${matte.height} but the foreground is ${foreground.width}×${foreground.height}. ` +
            'A matte must be exactly the same size as its foreground — use the matte made from this foreground.',
        );
    }
}

/** Output size: the asked size, else the background's; video output is rounded DOWN to even pixels (H.264 needs it). */
export function mergeOutputSize(background: MergeSize, size: MergeSize | undefined, video: boolean): MergeSize {
    const z = size ?? background;
    if (!video) return { width: z.width, height: z.height };
    return { width: z.width - (z.width % 2), height: z.height - (z.height % 2) };
}

/** Number literal for a filter arg — no exponent, trimmed trailing zeros. */
function num(n: number): string {
    const s = (Math.round(n * 10000) / 10000).toFixed(4);
    return s.replace(/\.?0+$/, '') || '0';
}

export interface MergeGraphInput {
    settings: MergeSettings;
    /** A matte input [2:v] is present. */
    hasMatte: boolean;
    /** Background size (sets the output size unless settings.size). */
    background: MergeSize;
    /** Output is a video (true) or a single picture (false). */
    video: boolean;
}

/**
 * Build the -filter_complex string. Final label is [out].
 * Pure: same input → same string.
 */
export function buildMergeFilterGraph(input: MergeGraphInput): string {
    const { settings: s, hasMatte, background, video } = input;
    validateMergeSettings(s);
    assertSize(background, 'background size');
    const out = mergeOutputSize(background, s.size, video);
    const W = out.width, H = out.height;
    const parts: string[] = [];

    // Hold fg + matte on their last frame so the background alone sets the length.
    const hold = video ? ',tpad=stop=-1:stop_mode=clone' : '';

    // ── Background at output size ──
    const bgScale = (W !== background.width || H !== background.height) ? `,scale=${W}:${H}` : '';
    parts.push(`[1:v]format=rgba${bgScale},setsar=1[bg]`);

    // ── Foreground alpha: the matte, else the foreground's own alpha ──
    const edgeOps: string[] = [];
    if (s.edgeGrow > 0) edgeOps.push(...Array(s.edgeGrow).fill('dilation'));
    if (s.edgeGrow < 0) edgeOps.push(...Array(-s.edgeGrow).fill('erosion'));
    if (s.edgeSoften > 0) edgeOps.push(`gblur=sigma=${num(s.edgeSoften)}`);
    const edge = edgeOps.length ? ',' + edgeOps.join(',') : '';

    if (hasMatte) {
        parts.push(`[0:v]format=rgba${hold}[fgc]`);
        parts.push(`[2:v]format=gray${hold}${edge}[mat]`);
        parts.push(`[fgc][mat]alphamerge[fga]`);
    } else if (edge) {
        parts.push(`[0:v]format=rgba${hold},split[fgc][fgs]`);
        parts.push(`[fgs]alphaextract${edge}[mat]`);
        parts.push(`[fgc][mat]alphamerge[fga]`);
    } else {
        parts.push(`[0:v]format=rgba${hold}[fga]`);
    }

    // ── Scale + opacity ──
    const fgOps: string[] = [];
    if (s.scale !== 1) fgOps.push(`scale=w='max(1,trunc(iw*${num(s.scale)}))':h='max(1,trunc(ih*${num(s.scale)}))'`);
    if (s.opacity !== 1) fgOps.push(`colorchannelmixer=aa=${num(s.opacity)}`);
    parts.push(`[fga]${fgOps.length ? fgOps.join(',') : 'null'}[fgl]`);

    const pos = `x=${num(Math.round(s.x))}:y=${num(Math.round(s.y))}`;

    if (s.mode === 'over') {
        parts.push(`[bg][fgl]overlay=${pos}:shortest=1:format=auto${video ? ',format=yuv420p' : ''}[out]`);
        return parts.join(';');
    }

    // ── Blend modes: place fg on a see-through bg-size layer, blend colours, cut back by alpha ──
    const b = BLEND_FOR_MODE[s.mode];
    parts.push(`[bg]split=3[bgk][bgm][bgc]`);
    parts.push(`[bgc]colorchannelmixer=aa=0[clr]`);
    parts.push(`[clr][fgl]overlay=${pos}:shortest=1:format=auto[layer]`);
    parts.push(`[layer]split[lc][la]`);
    parts.push(`[lc]format=gbrp[lrgb]`);
    parts.push(`[la]alphaextract[lalpha]`);
    parts.push(`[bgm]format=gbrp[brgb]`);
    const [top, bottom] = b.top === 'fg' ? ['[lrgb]', '[brgb]'] : ['[brgb]', '[lrgb]'];
    parts.push(`${top}${bottom}blend=all_mode=${b.ffmpeg}:shortest=1[mix]`);
    parts.push(`[mix][lalpha]alphamerge[mixa]`);
    parts.push(`[bgk][mixa]overlay=0:0:shortest=1:format=auto${video ? ',format=yuv420p' : ''}[out]`);
    return parts.join(';');
}

/** File names inside the ffmpeg virtual disk. */
export const MERGE_FILES = { fg: 'merge_fg', bg: 'merge_bg', matte: 'merge_matte' } as const;

export interface MergeArgsInput extends MergeGraphInput {
    /** Each input is a still picture (looped) or a video. */
    fgStill: boolean;
    matteStill: boolean;
    fgExt: string; bgExt: string; matteExt: string;
    outName: string;
}

/** Full ffmpeg argument list (pure). */
export function buildMergeArgs(a: MergeArgsInput): string[] {
    const args: string[] = [];
    // A still fg/matte under a video bg loops; the graph ends with the bg (shortest=1).
    if (a.fgStill && a.video) args.push('-loop', '1');
    args.push('-i', `${MERGE_FILES.fg}.${a.fgExt}`);
    args.push('-i', `${MERGE_FILES.bg}.${a.bgExt}`);
    if (a.hasMatte) {
        if (a.matteStill && a.video) args.push('-loop', '1');
        args.push('-i', `${MERGE_FILES.matte}.${a.matteExt}`);
    }
    args.push('-filter_complex', buildMergeFilterGraph(a), '-map', '[out]');
    if (a.video) {
        // Keep the background's sound, if it has any.
        args.push('-map', '1:a?', '-c:a', 'aac', '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-movflags', '+faststart');
    } else {
        args.push('-frames:v', '1');
    }
    args.push('-y', a.outName);
    return args;
}
