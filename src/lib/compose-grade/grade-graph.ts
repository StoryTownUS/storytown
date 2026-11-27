/* ═══════════════════════════════════════════════════════════════
   grade-graph — the Grade card's EXACT engine, pure half (TOOLS-B7, 2026-11-07).

   Owner rule: our clips are small 8-bit compressed files and grading them
   "cooks ugly". So the graph:
     1. converts to 16-bit planar RGB (`gbrp16le`, accurate rounding, full chroma)
        BEFORE any colour maths — every move happens in high precision;
     2. Lift / Gamma / Gain = one `lutrgb` curve (built at 16 bits);
     3. Saturation / Temperature / Tint = one 3×3 `colorchannelmixer` matrix;
     4. LOOK = `lut3d` (.cube, tetrahedral) blended over the graded picture at Strength %;
     5. goes back to 8-bit with error-diffusion DITHER (`sws_dither=ed`) so the
        extra precision becomes fine grain, not bands;
     6. encodes H.264 at CRF 10 (≤ 12 — the grade adds no visible loss). yuv420p, not
        4:4:4: ffmpeg.wasm's x264 is 8-bit only, and 4:4:4 H.264 does not play in
        Safari / most players — a result that won't play is worse than chroma at 4:2:0.

   All slider values are -100 … 100 with 0 = untouched (sliders centred on 0).
   Pure: no ffmpeg, no browser — unit-tested as strings.
   ═══════════════════════════════════════════════════════════════ */

export interface GradeSettings {
    /** Raise (+) / crush (−) the blacks. */
    lift: number;
    /** Brighten (+) / darken (−) the mids. */
    gamma: number;
    /** Brighten (+) / darken (−) the whites (overall exposure-ish). */
    gain: number;
    /** More (+) / less (−) colour; −100 = black and white. */
    saturation: number;
    /** Warmer (+) / cooler (−). */
    temperature: number;
    /** Magenta (+) / green (−). */
    tint: number;
    /** LOOK strength 0 … 100 % (only used when a LUT is set). */
    lutStrength: number;
}

export const GRADE_COLOUR_KEYS = ['lift', 'gamma', 'gain', 'saturation', 'temperature', 'tint'] as const;
export type GradeColourKey = typeof GRADE_COLOUR_KEYS[number];

export const GRADE_COLOUR_LABELS: Record<GradeColourKey, string> = {
    lift: 'Lift', gamma: 'Gamma', gain: 'Gain', saturation: 'Saturation', temperature: 'Temperature', tint: 'Tint',
};

export const DEFAULT_GRADE_SETTINGS: Readonly<GradeSettings> = {
    lift: 0, gamma: 0, gain: 0, saturation: 0, temperature: 0, tint: 0, lutStrength: 100,
};

/** High-precision working pixel format (16-bit planar RGB). */
export const GRADE_WORK_PIX_FMT = 'gbrp16le';
/** The dither used on the way back to 8 bits (error diffusion). */
export const GRADE_DITHER = 'ed';
/** H.264 quality — ≤ 12 per the owner's quality rule. */
export const GRADE_CRF = 10;

/** File names inside the ffmpeg virtual disk. */
export const GRADE_FILES = { input: 'grade_in', lut: 'grade_look.cube' } as const;

/** Above this (|value| on any slider, or a LUT stronger than this %) the card warns. */
export const GRADE_BIG_MOVE = 50;

export const GRADE_BIG_MOVE_WARNING =
    'This clip is a small compressed file — strong changes may band. Tip: run Decompression first, or use an AI look.';

/** Merge user values over the defaults (missing / non-number → default). */
export function gradeSettingsFrom(raw: Record<string, unknown> | undefined): GradeSettings {
    const out = { ...DEFAULT_GRADE_SETTINGS } as GradeSettings;
    for (const k of [...GRADE_COLOUR_KEYS, 'lutStrength'] as const) {
        const v = raw?.[k];
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
}

/** Loud errors — a plain sentence naming the bad value. */
export function validateGradeSettings(s: GradeSettings): void {
    for (const k of GRADE_COLOUR_KEYS) {
        const v = s[k];
        if (typeof v !== 'number' || !Number.isFinite(v) || v < -100 || v > 100) {
            throw new Error(`Grade: ${GRADE_COLOUR_LABELS[k]} must be a number from -100 to 100 (got ${String(v)}).`);
        }
    }
    if (typeof s.lutStrength !== 'number' || !Number.isFinite(s.lutStrength) || s.lutStrength < 0 || s.lutStrength > 100) {
        throw new Error(`Grade: LUT strength must be 0 to 100 % (got ${String(s.lutStrength)}).`);
    }
}

/** True when nothing would change the picture (all 0 and no LUT). */
export function isNeutralGrade(s: GradeSettings, hasLut: boolean): boolean {
    return GRADE_COLOUR_KEYS.every(k => s[k] === 0) && (!hasLut || s.lutStrength === 0);
}

/** The honest-warning test: a big move on an 8-bit source (our clips are). */
export function isBigGradeMove(s: GradeSettings, hasLut: boolean, source8bit = true): boolean {
    if (!source8bit) return false;
    if (GRADE_COLOUR_KEYS.some(k => Math.abs(s[k]) > GRADE_BIG_MOVE)) return true;
    return hasLut && s.lutStrength > GRADE_BIG_MOVE;
}

/** ffmpeg expression numbers: fixed, short, no exponent. */
function n(v: number): string {
    const r = Math.round(v * 1e6) / 1e6;
    return Object.is(r, -0) ? '0' : String(r);
}

/** Lift / gamma / gain → the per-channel curve (lutrgb expression, `val`/`maxval` at 16 bits).
 *  x = val/maxval; y = clip((x + L·(1−x)) · G, 0, 1) ^ (1/γ).
 *  lift ±100 → L ±0.25 · gain ±100 → G 0 … 2 · gamma ±100 → γ 0.5 … 2. */
export function gradeCurveExpr(s: Pick<GradeSettings, 'lift' | 'gamma' | 'gain'>): string | null {
    if (s.lift === 0 && s.gamma === 0 && s.gain === 0) return null;
    const L = s.lift / 100 * 0.25;
    const G = 1 + s.gain / 100;
    const invGamma = 1 / Math.pow(2, s.gamma / 100);
    return `clip(pow(clip((val/maxval+${n(L)}*(1-val/maxval))*${n(G)},0,1),${n(invGamma)})*maxval,0,maxval)`;
}

/** Saturation + temperature + tint → one 3×3 RGB matrix (row-major: rr rg rb / gr gg gb / br bg bb).
 *  Saturation mixes toward Rec.709 luma; temperature scales R up / B down; tint scales G down. */
export function gradeMatrix(s: Pick<GradeSettings, 'saturation' | 'temperature' | 'tint'>): number[] | null {
    if (s.saturation === 0 && s.temperature === 0 && s.tint === 0) return null;
    const f = 1 + s.saturation / 100; // 0 … 2
    const [lr, lg, lb] = [0.2126, 0.7152, 0.0722];
    const sat = [
        lr + f * (1 - lr), lg - f * lg, lb - f * lb,
        lr - f * lr, lg + f * (1 - lg), lb - f * lb,
        lr - f * lr, lg - f * lg, lb + f * (1 - lb),
    ];
    const t = s.temperature / 100 * 0.15;
    const m = s.tint / 100 * 0.1;
    const wb = [1 + t, 1 - m, 1 - t]; // per-output-channel gains
    return sat.map((v, i) => v * wb[Math.floor(i / 3)]);
}

const MIX_NAMES = ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'];

export interface GradeGraphInput {
    settings: GradeSettings;
    /** A .cube LUT is written to the virtual disk as GRADE_FILES.lut. */
    hasLut: boolean;
}

/** The -filter_complex string; input `[0:v]`, final label `[out]`. */
export function buildGradeFilterGraph(a: GradeGraphInput): string {
    const s = a.settings;
    const hp = `scale=flags=accurate_rnd+full_chroma_int,format=${GRADE_WORK_PIX_FMT}`;
    const chain: string[] = [hp];
    const curve = gradeCurveExpr(s);
    if (curve) chain.push(`lutrgb=r='${curve}':g='${curve}':b='${curve}'`);
    const mx = gradeMatrix(s);
    if (mx) chain.push(`colorchannelmixer=${mx.map((v, i) => `${MIX_NAMES[i]}=${n(v)}`).join(':')}`);
    const back = `scale=flags=accurate_rnd+full_chroma_int:sws_dither=${GRADE_DITHER},format=yuv420p`;
    const useLut = a.hasLut && s.lutStrength > 0;
    if (!useLut) return `[0:v]${chain.join(',')},${back}[out]`;
    const lut = `lut3d=file=${GRADE_FILES.lut}:interp=tetrahedral`;
    if (s.lutStrength >= 100) return `[0:v]${chain.join(',')},${lut},${back}[out]`;
    return `[0:v]${chain.join(',')},split[ga][gb];[gb]${lut}[gl];`
        + `[ga][gl]blend=all_mode=normal:all_opacity=${n(s.lutStrength / 100)},${back}[out]`;
}

export interface GradeArgsInput extends GradeGraphInput {
    inExt: string;
    outName: string;
}

/** Full ffmpeg argument list (pure). Sound is kept (re-encoded to AAC so any source fits an mp4). */
export function buildGradeArgs(a: GradeArgsInput): string[] {
    return [
        '-i', `${GRADE_FILES.input}.${a.inExt}`,
        '-filter_complex', buildGradeFilterGraph(a),
        '-map', '[out]', '-map', '0:a?',
        '-c:a', 'aac', '-b:a', '192k',
        '-c:v', 'libx264', '-crf', String(GRADE_CRF), '-preset', 'medium', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        '-y', a.outName,
    ];
}
