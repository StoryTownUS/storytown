/* ─── Story Town — Image Generation Types ─── */

import { CAMERA_BODY_MAP, LENS_TYPE_MAP } from '@/lib/camera-vocabulary';

// ─── Provider & Model Types ───

export interface ImageModel {
    id: string;           // e.g. 'dall-e-3', 'FLUX.1-schnell'
    name: string;         // Commercial display name (e.g. 'Nano Banana 2')
    technicalName?: string; // Technical model name (e.g. 'Gemini 3.1 Flash')
    maxResolution: string;
    supportedSizes: string[];
    supportsNegativePrompt: boolean;
    costPerImage: number | null; // null = free
}

export interface ImageProviderConfig {
    id: string;           // e.g. 'openai', 'siliconflow', 'comfyui'
    name: string;
    description: string;
    envKey: string;       // env variable name for the API key (or connection URL for local)
    models: ImageModel[];
    available: boolean;   // determined at runtime by checking env key or connection
    isLocal?: boolean;    // true for locally-hosted providers (ComfyUI)
}

export interface ImageGenConfig {
    provider: string;
    model: string;
    size: string;
    /** A1: User-selected resolution (e.g. '1K', '2K', '4K') */
    resolution?: string;
    negativePrompt?: string;
    // ComfyUI-specific
    comfyUrl?: string;       // e.g. 'http://localhost:8188' or LAN address
    comfyWorkflow?: string;  // workflow template ID
    comfyToken?: string;     // optional bearer token for a remote/public ComfyUI (t_e4209a44)
}

export interface GeneratedImage {
    url: string;
    /** Original public CDN URL (e.g. https://v3b.fal.media/...) — preserved even after
     *  the display url gets converted to a blob: URL. Used by LTX-direct and other
     *  providers that need a publicly-accessible URL for server-side fetching. */
    cdnUrl?: string;
    provider: string;
    model: string;
    promptUsed: string;
    timestamp: number;
    revisedPrompt?: string; // DALL-E returns a revised prompt
}

// ─── Visual Style Types ───

export type FilmStock =
    | 'none'
    | 'kodak-portra-400'
    | 'kodak-ektar-100'
    | 'fuji-velvia-50'
    | 'ilford-hp5'
    | 'cinestill-800t'
    | 'arri-alexa'
    | 'red-v-raptor';

export type ColorGrade =
    | 'none'
    | 'teal-orange'
    | 'warm-golden-hour'
    | 'cool-moonlight'
    | 'bleach-bypass'
    | 'cross-process'
    | 'desaturated-matte'
    | 'high-contrast-bw'
    | 'neon-noir';

export type AspectRatio =
    | '1:1'
    | '16:9'
    | '9:16'
    | '4:3'
    | '3:4'
    | '2.39:1'     // anamorphic cinema
    | '2.76:1';    // ultra panavision

export type GrainTexture =
    | 'none'
    | 'clean-digital'
    | '35mm-subtle'
    | '35mm-heavy'
    | '16mm-vintage'
    | 'super8-lo-fi';

export type EraStyle =
    | 'none'
    | 'modern-clean'
    | '2000s-digital'
    | '90s-indie'
    | '80s-neon'
    | '70s-cinema'
    | '60s-pop'
    | 'noir-classic'
    | 'anime-cel'
    | 'documentary';

export interface VisualStyle {
    filmStock: FilmStock;
    colorGrade: ColorGrade;
    aspectRatio: AspectRatio;
    grain: GrainTexture;
    era: EraStyle;
    /** Camera body — project-level DNA from the Bible (e.g. 'arri-alexa-65') */
    cameraBody?: import('@/lib/camera-vocabulary').CameraBodyId;
    /** Lens type — project-level DNA from the Bible (e.g. 'anamorphic') */
    lensType?: import('@/lib/camera-vocabulary').LensTypeId;
}

export const DEFAULT_VISUAL_STYLE: VisualStyle = {
    filmStock: 'none',
    colorGrade: 'none',
    aspectRatio: '16:9',
    grain: 'none',
    era: 'none',
};

// ─── Shot Image State ───

export type ShotImageStatus = 'idle' | 'generating' | 'generated' | 'approved' | 'rejected' | 'error';

// Framing: 0 (Master Shot) → 8 (Macro)
export type ShotFraming = number;
// Angle: 0 (Worm's Eye) → 5 (Top Down)
export type ShotAngle = number;

export interface ScaleStop {
    value: number;
    labelKey: string;   // i18n key
    prompt: string;     // injected into image prompt
    focalLength?: string; // display label for the lens/position (e.g. '85mm')
}

export const FRAMING_SCALE: ScaleStop[] = [
    { value: 0, labelKey: 'framing.masterShot', focalLength: '18mm', prompt: 'wide-angle 18mm lens, establishing master shot, full scene visible, characters small in frame, head to toe, environment dominates, deep focus' },
    { value: 1, labelKey: 'framing.wide', focalLength: '24mm', prompt: '24mm wide shot, full body head to toe visible, environment context, characters 60 percent of frame height, ground and sky visible, deep depth of field' },
    { value: 2, labelKey: 'framing.fullShot', focalLength: '35mm', prompt: '35mm lens, full body shot, head to feet framing, subject fills frame vertically, minimal background, sharp focus' },
    { value: 3, labelKey: 'framing.medium', focalLength: '50mm', prompt: '50mm lens, medium shot, waist-up framing, torso arms and head visible, natural perspective, moderate depth of field' },
    { value: 4, labelKey: 'framing.mediumCU', focalLength: '65mm', prompt: '85mm lens, medium close-up, chest and head visible, shoulders in frame, intimate conversational distance, shallow depth of field, soft bokeh background' },
    { value: 5, labelKey: 'framing.closeUp', focalLength: '85mm', prompt: '85mm portrait lens, close-up, face fills frame, expression clearly visible, forehead to chin, shallow depth of field, blurred background' },
    { value: 6, labelKey: 'framing.bigCU', focalLength: '100mm', prompt: '100mm lens, big close-up, face fills entire frame edge to edge, eyes and expression dominate, extreme shallow depth of field, no background visible' },
    { value: 7, labelKey: 'framing.extremeCU', focalLength: '135mm', prompt: '100mm macro lens, extreme close-up, single feature fills frame, abstract detail shot, only eyes or lips or hands visible, intense shallow focus' },
    { value: 8, labelKey: 'framing.macro', focalLength: 'Macro', prompt: 'macro lens, extreme magnification, microscopic texture detail, shot from inches away, pure surface detail, no recognizable body parts' },
];

export const ANGLE_SCALE: ScaleStop[] = [
    { value: 0, labelKey: 'angle.wormsEye', focalLength: '⬆ Ground', prompt: "worm's eye view, camera on ground pointing up, subject towers above, sky visible behind, extreme foreshortening, dramatic distortion" },
    { value: 1, labelKey: 'angle.low', focalLength: '⬆ Low', prompt: 'low angle, camera below eye level looking up, heroic perspective, chin and jawline prominent, sky or ceiling in background' },
    { value: 2, labelKey: 'angle.eyeLevel', focalLength: '⬌ Eye', prompt: 'eye level angle, neutral straight-on perspective, natural conversational height' },
    { value: 3, labelKey: 'angle.high', focalLength: '⬇ High', prompt: 'high angle, camera above looking down, subject appears smaller, ground visible around subject, contemplative mood' },
    { value: 4, labelKey: 'angle.birdsEye', focalLength: '⬇ Aerial', prompt: "bird's eye aerial view, 70-degree downward angle, scene layout visible from above, foreshortened subjects" },
    { value: 5, labelKey: 'angle.topDown', focalLength: '⬇ 90°', prompt: 'top-down overhead, camera directly above, 90-degree perpendicular to ground, flat layout, map-like perspective' },
];

// Legacy compat: map old string values to new numeric values
export const FRAMING_LEGACY: Record<string, number> = {
    'extreme-wide': 0,
    'wide': 1,
    'full-shot': 2,
    'medium-wide': 2,
    'medium': 3,
    'medium-close': 4,
    'close-up': 5,
    'big-close': 6,
    'extreme-close': 7,
    'extreme-cu': 7,
    'macro': 8,
};
export const ANGLE_LEGACY: Record<string, number> = {
    'worms-eye': 0,
    'low-angle': 1,
    'eye-level': 2,
    'high-angle': 3,
    'birds-eye': 4,
    'overhead': 5,
    'top-down': 5,
};

// Keep old constants for backward compat (deprecated)
export const FRAMING_OPTIONS = FRAMING_SCALE.map(s => ({ value: s.value, label: s.labelKey }));
export const ANGLE_OPTIONS = ANGLE_SCALE.map(s => ({ value: s.value, label: s.labelKey }));

export type ReferenceImageType = 'character' | 'location' | 'object';

export interface ReferenceImage {
    type: ReferenceImageType;
    label: string;        // user-visible label, e.g. "City Hall", "Scooter"
    dataUrl: string;      // base64 data URI
}

export interface BibleMatchStatus {
    matchedCharNames: string[];
    matchedLocNames: string[];
    charHasImage: boolean;
    locHasImage: boolean;
}

export interface ShotImageState {
    shotIndex: number;
    /** Stable identity — matches ShotRow.id. State follows this ID, not the array position. */
    shotRowId?: string;
    status: ShotImageStatus;
    image: GeneratedImage | null;
    error: string | null;
    imageHistory: GeneratedImage[];   // all previous versions (A, B, C…)
    activeVersion: number;            // index into imageHistory, -1 = current live image
    editedPrompt?: string; // user can edit the prompt before generating
    framing: ShotFraming;
    angle: ShotAngle;
    referenceImages?: ReferenceImage[];  // user-uploaded reference photos
    orbitDirection?: string;             // camera orbit position (e.g. 'behind', 'left', 'front-right')
    bibleMatchStatus?: BibleMatchStatus; // indicates which bible entities matched this shot
}

// ─── Video Generation State ───

export type ShotVideoStatus = 'idle' | 'generating' | 'generated' | 'error';

export interface ShotVideoState {
    shotIndex: number;
    /** Stable identity — matches ShotRow.id. */
    shotRowId?: string;
    status: ShotVideoStatus;
    videoUrl: string | null;   // base64 data URI of the MP4
    error: string | null;
    durationSeconds: number;
    provider?: string;
    motionPrompt?: string;     // user-defined camera motion / action instructions
}

// ─── Platform → Aspect Ratio Mapping ───

export function platformToAspectRatio(platform: string): AspectRatio {
    switch (platform) {
        case 'vertical': return '9:16';
        case 'landscape': return '16:9';
        case 'square': return '1:1';
        case 'cinematic': return '2.39:1';
        default: return '16:9';
    }
}

// ─── Auto-detect from prompt text ───

export function detectFraming(visualPrompt: string): ShotFraming {
    const lower = visualPrompt.toLowerCase();
    if (lower.includes('macro')) return 8;
    if (lower.includes('extreme close') || lower.includes('extreme cu')) return 7;
    if (lower.includes('big close')) return 6;
    if (lower.includes('close-up') || lower.includes('close up') || lower.includes('closeup')) return 5;
    if (lower.includes('medium close')) return 4;
    if (lower.includes('wide shot') || lower.includes('wide angle') || lower.includes('establishing')) return 1;
    if (lower.includes('full shot') || lower.includes('full body')) return 2;
    if (lower.includes('master shot')) return 0;
    if (lower.includes('medium shot') || lower.includes('mid shot') || lower.includes('waist')) return 3;
    return 3; // safe default = medium
}

export function detectAngle(visualPrompt: string): ShotAngle {
    const lower = visualPrompt.toLowerCase();
    if (lower.includes('top-down') || lower.includes('top down') || lower.includes('perpendicular')) return 5;
    if (lower.includes('bird') || lower.includes('aerial')) return 4;
    if (lower.includes('overhead')) return 5;
    if (lower.includes('high angle') || lower.includes('looking down')) return 3;
    if (lower.includes('low angle') || lower.includes('looking up') || lower.includes('heroic')) return 1;
    if (lower.includes('worm')) return 0;
    return 2; // safe default = eye level
}

// ─── Visual Style → Prompt Helper ───

export function buildVisualStylePrompt(style: VisualStyle): string {
    const parts: string[] = [];

    // Always start with a photorealistic base to prevent cartoon/illustration defaults
    const hasAnyStyle = style.filmStock !== 'none' || style.colorGrade !== 'none' ||
        style.grain !== 'none' || style.era !== 'none';

    if (!hasAnyStyle) {
        parts.push(
            'photorealistic photograph, professional cinema camera, ' +
            'natural lighting, shallow depth of field, 8K resolution, ' +
            'detailed textures, realistic skin tones, cinematic composition'
        );
    }

    if (style.filmStock !== 'none') {
        const stockMap: Record<string, string> = {
            'kodak-portra-400': 'Shot on Kodak Portra 400 film, warm skin tones, soft pastel colors',
            'kodak-ektar-100': 'Shot on Kodak Ektar 100, vivid saturated colors, fine grain',
            'fuji-velvia-50': 'Shot on Fuji Velvia 50, ultra-saturated colors, deep blacks, rich contrast',
            'ilford-hp5': 'Shot on Ilford HP5 Plus black and white film, classic grain, rich tonal range',
            'cinestill-800t': 'Shot on CineStill 800T, tungsten-balanced, halation glow around highlights, cinematic',
            'arri-alexa': 'Shot on ARRI Alexa digital cinema camera, clean highlight rolloff, wide dynamic range',
            'red-v-raptor': 'Shot on RED V-RAPTOR 8K, ultra-sharp detail, digital cinema look',
        };
        parts.push(stockMap[style.filmStock] || '');
    }

    if (style.colorGrade !== 'none') {
        const gradeMap: Record<string, string> = {
            'teal-orange': 'Teal and orange color grade, cinematic blockbuster look',
            'warm-golden-hour': 'Warm golden hour color grading, amber highlights, soft shadows',
            'cool-moonlight': 'Cool blue moonlight color grade, cold shadows, muted tones',
            'bleach-bypass': 'Bleach bypass processing, desaturated, high contrast, silver retain',
            'cross-process': 'Cross-processed colors, shifted hues, unexpected color casts',
            'desaturated-matte': 'Desaturated matte finish, lifted blacks, indie film aesthetic',
            'high-contrast-bw': 'High contrast black and white, deep shadows, bright highlights',
            'neon-noir': 'Neon noir color palette, deep blacks, vibrant neon reflections',
        };
        parts.push(gradeMap[style.colorGrade] || '');
    }

    if (style.grain !== 'none') {
        const grainMap: Record<string, string> = {
            'clean-digital': 'Clean digital image, no grain, sharp and noise-free',
            '35mm-subtle': 'Subtle 35mm film grain, organic texture',
            '35mm-heavy': 'Heavy 35mm film grain, textured and gritty',
            '16mm-vintage': '16mm vintage film grain, warm and nostalgic',
            'super8-lo-fi': 'Super 8mm lo-fi footage, heavy grain, light leaks, scratches',
        };
        parts.push(grainMap[style.grain] || '');
    }

    if (style.era !== 'none') {
        const eraMap: Record<string, string> = {
            'modern-clean': 'Modern contemporary visual style, clean and polished',
            '2000s-digital': 'Early 2000s digital video aesthetic',
            '90s-indie': '1990s independent film aesthetic, natural lighting, handheld feel',
            '80s-neon': '1980s neon aesthetic, synth-wave colors, retro-futuristic',
            '70s-cinema': '1970s New Hollywood cinema style, earthy tones, gritty realism',
            '60s-pop': '1960s pop art influenced, bold colors, graphic compositions',
            'noir-classic': 'Classic film noir, dramatic shadows, venetian blind lighting, high contrast',
            'anime-cel': 'Anime cel-shaded style, clean lines, vibrant flat colors',
            'documentary': 'Documentary style, natural and observational, available light',
        };
        parts.push(eraMap[style.era] || '');
    }

    // Camera body + lens are Bible-level DNA — they must reach the prompt too (honest-controls law)
    if (style.cameraBody && style.cameraBody !== 'none') {
        parts.push(`Shot on ${CAMERA_BODY_MAP[style.cameraBody].promptFragment}`);
    }
    if (style.lensType && style.lensType !== 'none') {
        parts.push(`Shot with a ${LENS_TYPE_MAP[style.lensType].promptFragment}`);
    }

    return parts.filter(Boolean).join('. ');
}

// ─── Starter Looks ───
// A preset is nothing but the six chip rows pre-set. Applying one lights up every
// row below it — that IS the explanation of how the Film Grammar panel works.

export interface LookPreset {
    id: string;
    label: string;
    note: string;
    /** CSS gradient — the look's color signature, shown as a swatch */
    swatch: string;
    style: Omit<VisualStyle, 'aspectRatio'>;
}

export const LOOK_PRESETS: LookPreset[] = [
    {
        id: 'blockbuster',
        label: 'Modern Blockbuster',
        note: 'Teal & orange, big-screen clean',
        swatch: 'linear-gradient(90deg,#0d2b33,#1c5f6b,#c9762f,#f0b072)',
        style: { filmStock: 'arri-alexa', colorGrade: 'teal-orange', grain: 'clean-digital', era: 'modern-clean', cameraBody: 'arri-alexa-65', lensType: 'anamorphic' },
    },
    {
        id: 'golden-portrait',
        label: 'Golden Portrait',
        note: 'Warm skin, soft 35mm',
        swatch: 'linear-gradient(90deg,#3a2415,#8a5a2b,#d9a441,#f3dcb2)',
        style: { filmStock: 'kodak-portra-400', colorGrade: 'warm-golden-hour', grain: '35mm-subtle', era: 'modern-clean', cameraBody: 'arri-alexa-mini', lensType: 'spherical-prime' },
    },
    {
        id: 'neon-noir',
        label: 'Neon Noir',
        note: 'Night city, halation glow',
        swatch: 'linear-gradient(90deg,#07070f,#1b1146,#7a2ea8,#ff3d6e)',
        style: { filmStock: 'cinestill-800t', colorGrade: 'neon-noir', grain: '35mm-subtle', era: '80s-neon', cameraBody: 'arri-alexa-mini', lensType: 'anamorphic' },
    },
    {
        id: 'classic-noir',
        label: 'Classic Noir',
        note: 'Hard shadows, black & white',
        swatch: 'linear-gradient(90deg,#050505,#3a3a3a,#9a9a9a,#f2f2f2)',
        style: { filmStock: 'ilford-hp5', colorGrade: 'high-contrast-bw', grain: '35mm-heavy', era: 'noir-classic', cameraBody: '35mm-film', lensType: 'vintage-prime' },
    },
    {
        id: 'seventies',
        label: '70s New Hollywood',
        note: 'Earthy, bleached, gritty',
        swatch: 'linear-gradient(90deg,#2b1d10,#6b4a24,#a8823f,#cdb98a)',
        style: { filmStock: 'kodak-portra-400', colorGrade: 'bleach-bypass', grain: '35mm-heavy', era: '70s-cinema', cameraBody: '35mm-film', lensType: 'vintage-prime' },
    },
    {
        id: 'handheld-doc',
        label: 'Handheld Doc',
        note: '16mm, available light',
        swatch: 'linear-gradient(90deg,#1e2220,#4a524c,#8a8f84,#c3c2b4)',
        style: { filmStock: 'arri-alexa', colorGrade: 'desaturated-matte', grain: '16mm-vintage', era: 'documentary', cameraBody: '16mm-film', lensType: 'spherical-zoom' },
    },
];

/** Turn the active grammar into a search phrase — seeds the reference browser
 *  so the presets and the reference library become one gesture. */
export function visualStyleToQuery(style: VisualStyle): string {
    const TERMS: Record<string, string> = {
        // color grades
        'teal-orange': 'teal orange cinematic', 'warm-golden-hour': 'golden hour',
        'cool-moonlight': 'moonlight blue night', 'bleach-bypass': 'desaturated gritty',
        'cross-process': 'surreal color', 'desaturated-matte': 'muted matte',
        'high-contrast-bw': 'black and white high contrast', 'neon-noir': 'neon noir night city',
        // eras
        'modern-clean': 'modern cinematic', '2000s-digital': 'early 2000s',
        '90s-indie': '90s film', '80s-neon': '80s neon', '70s-cinema': '1970s film',
        '60s-pop': '1960s', 'noir-classic': 'film noir', 'anime-cel': 'anime', 'documentary': 'documentary',
        // grain — every chip should move the search
        'clean-digital': 'clean digital', '35mm-subtle': '35mm film', '35mm-heavy': 'grainy 35mm film',
        '16mm-vintage': '16mm film grain', 'super8-lo-fi': 'super 8 film',
        // film stock
        'kodak-portra-400': 'kodak portra', 'kodak-ektar-100': 'kodak ektar vivid',
        'fuji-velvia-50': 'fuji velvia saturated', 'ilford-hp5': 'black and white film',
        'cinestill-800t': 'cinestill night halation', 'arri-alexa': 'digital cinema',
        'red-v-raptor': 'sharp digital cinema',
        // camera body — every pill moves the search
        'arri-alexa-65': 'arri alexa', 'arri-alexa-mini': 'arri alexa', 'sony-venice-2': 'sony venice',
        'canon-c500-ii': 'canon cinema', 'blackmagic-ursa': 'blackmagic', 'panasonic-varicam': 'panasonic cinema',
        '16mm-film': '16mm film', '35mm-film': '35mm film', 'super8': 'super 8', 'imax': 'imax 70mm',
        // lens type
        'anamorphic': 'anamorphic widescreen', 'vintage-prime': 'vintage lens',
        'macro': 'macro closeup', 'tilt-shift': 'tilt shift miniature', 'fisheye': 'fisheye',
    };
    // Every one of the six rows contributes. Dedup words, cap so the query stays searchable.
    const raw = [style.era, style.colorGrade, style.grain, style.filmStock, style.cameraBody, style.lensType]
        .map(v => (v && v !== 'none' ? TERMS[v] : ''))
        .filter(Boolean)
        .join(' ');
    const words: string[] = [];
    for (const w of raw.split(' ')) if (w && !words.includes(w)) words.push(w);
    return words.slice(0, 10).join(' ') || 'cinematic film still';
}

/** Bridge the film's color grade to a Pexels dominant-color filter — a director
 *  browses references by palette. Returns a Pexels color name or null. */
export function visualStyleToPexelsColor(style: VisualStyle): string | null {
    const MAP: Record<string, string> = {
        'teal-orange': 'turquoise', 'warm-golden-hour': 'orange', 'cool-moonlight': 'blue',
        'neon-noir': 'violet', 'high-contrast-bw': 'gray', 'bleach-bypass': 'gray',
        'desaturated-matte': 'brown',
    };
    return (style.colorGrade && style.colorGrade !== 'none' && MAP[style.colorGrade]) || null;
}

/** True when the live style sits exactly on a preset (so the card can read as active). */
export function matchesLookPreset(style: VisualStyle, preset: LookPreset): boolean {
    const s = preset.style;
    return style.filmStock === s.filmStock && style.colorGrade === s.colorGrade &&
        style.grain === s.grain && style.era === s.era &&
        (style.cameraBody || 'none') === (s.cameraBody || 'none') &&
        (style.lensType || 'none') === (s.lensType || 'none');
}

// ─── The Muybridge — Motion Phase Types ───

export type CameraMotionType =
    | 'static'
    | 'pan-left'
    | 'pan-right'
    | 'tilt-up'
    | 'tilt-down'
    | 'zoom-in'
    | 'zoom-out'
    | 'dolly-in'
    | 'dolly-out'
    | 'orbit-cw'
    | 'orbit-ccw'
    | 'crane-up'
    | 'crane-down'
    | 'tracking';

export const CAMERA_MOTION_OPTIONS: { value: CameraMotionType; label: string; icon: string }[] = [
    { value: 'static', label: 'Static', icon: '⊙' },
    { value: 'pan-left', label: 'Pan Left', icon: '←' },
    { value: 'pan-right', label: 'Pan Right', icon: '→' },
    { value: 'tilt-up', label: 'Tilt Up', icon: '↑' },
    { value: 'tilt-down', label: 'Tilt Down', icon: '↓' },
    { value: 'zoom-in', label: 'Zoom In', icon: '⊕' },
    { value: 'zoom-out', label: 'Zoom Out', icon: '⊖' },
    { value: 'dolly-in', label: 'Dolly In', icon: '⇢' },
    { value: 'dolly-out', label: 'Dolly Out', icon: '⇠' },
    { value: 'orbit-cw', label: 'Orbit CW', icon: '↻' },
    { value: 'orbit-ccw', label: 'Orbit CCW', icon: '↺' },
    { value: 'crane-up', label: 'Crane Up', icon: '⤴' },
    { value: 'crane-down', label: 'Crane Down', icon: '⤵' },
    { value: 'tracking', label: 'Tracking', icon: '⟿' },
];

export type TransitionType =
    | 'cut'
    | 'dissolve'
    | 'morph'
    | 'whip-pan'
    | 'flash'
    | 'custom';

export const TRANSITION_OPTIONS: { value: TransitionType; label: string; icon: string }[] = [
    { value: 'cut', label: 'Hard Cut', icon: '✂' },
    { value: 'dissolve', label: 'Dissolve', icon: '◐' },
    { value: 'morph', label: 'Morph Cut', icon: '⟳' },
    { value: 'whip-pan', label: 'Whip Pan', icon: '⟶' },
    { value: 'flash', label: 'Flash', icon: '⚡' },
    { value: 'custom', label: 'Custom FX', icon: '✦' },
];

// ─── Motion Config (structured object, replaces text-based motion prompts) ───

export type MotionCurve = 'linear' | 'ease-in' | 'ease-out' | 'smooth';

export const MOTION_CURVE_OPTIONS: { value: MotionCurve; label: string }[] = [
    { value: 'linear', label: 'Linear' },
    { value: 'ease-in', label: 'Ease In' },
    { value: 'ease-out', label: 'Ease Out' },
    { value: 'smooth', label: 'Smooth' },
];

export type LightingStyle = 'natural' | 'golden-hour' | 'studio' | 'overcast' | 'dramatic' | 'night';

export const LIGHTING_OPTIONS: { value: LightingStyle; label: string }[] = [
    { value: 'natural', label: 'Natural' },
    { value: 'golden-hour', label: 'Golden Hour' },
    { value: 'studio', label: 'Studio' },
    { value: 'overcast', label: 'Soft Overcast' },
    { value: 'dramatic', label: 'Dramatic' },
    { value: 'night', label: 'Night' },
];

/** @deprecated Prefer provider-specific durations from capabilities catalog (#65). */
export type ClipDuration = number;

/** @deprecated Hardcoded fallback — use provider catalog durations instead (#65). */
export const CLIP_DURATION_OPTIONS: { value: ClipDuration; label: string }[] = [
    { value: 3, label: '3s' },
    { value: 5, label: '5s' },
    { value: 8, label: '8s' },
    { value: 12, label: '12s' },
];

/** Structured motion config — sent to API instead of text prompts */
export interface MotionConfig {
    type: CameraMotionType;
    intensity: number;             // 1–10
    curve: MotionCurve;            // acceleration profile
    noise: number;                 // 0–0.1 (handheld imperfection)
}

export const DEFAULT_MOTION_CONFIG: MotionConfig = {
    type: 'static',
    intensity: 1,
    curve: 'smooth',
    noise: 0,
};

// ─── ClipPackage (per shot — output of Muybridge) ───

/** Complete output package for one shot — video + audio + metadata */
export interface ClipPackage {
    // Identity (deterministic, survives reorder)
    id: string;                    // e.g. "scene01_shot03_v2"
    shotId: string;                // stable UUID from Shot
    sceneId: string;               // which scene
    version: number;               // A=1, B=2, C=3...

    // Media assets
    videoUrl: string;
    audioDialogueUrl?: string;     // TTS dialogue track
    audioAmbienceUrl?: string;     // ambient/SFX track

    // Timing
    duration: number;              // user-chosen: 3 | 5 | 8 | 12
    handleHead: number;            // extra seconds at start (default 1) for safe NLE trimming
    handleTail: number;            // extra seconds at end (default 1)
    fps: number;                   // default 24
    timecodeStart: string;         // SMPTE: "01:00:00:00"

    // Motion
    motion: MotionConfig;

    // Metadata (feeds NLE export: markers, notes, XML)
    metadata: {
        beat: string;              // Rising, Turn, Resolution, CTA
        lens: string;              // "50mm"
        angle: string;             // "Eye Level"
        framing: string;           // "Medium"
        lighting: LightingStyle;
        seed?: number;             // for reproducible generations
        prompt: string;            // full prompt sent to model
        provider: string;          // "veo", "ltx", "comfyui"
        dialogue?: string;         // spoken dialogue text
        actorNotes?: string;       // direction notes
    };
}

// ─── Timeline (NLE state) ───

export interface TimelineClip {
    clipPackageId: string;         // reference to ClipPackage.id
    inPoint: number;               // trim start (seconds from clip start, into handle)
    outPoint: number;              // trim end
    startOnTimeline: number;       // absolute position in sequence (seconds)
    dialogueGain: number;          // 0–100 (default 100)
    ambienceGain: number;          // 0–100 (default 40)
    fadeIn: number;                // audio fade in (seconds, default 0)
    fadeOut: number;               // audio fade out (seconds, default 0)
}

export interface TimelineTransition {
    afterClipIndex: number;        // insert after this TimelineClip
    type: 'cut' | 'dissolve';      // start simple
    duration: number;              // seconds (0 for cut)
}

export interface Timeline {
    clips: TimelineClip[];
    transitions: TimelineTransition[];
    masterGain: number;            // 0–100 (default 100)
    fps: number;                   // 24
    startTimecode: string;         // "01:00:00:00"
}

export const DEFAULT_TIMELINE: Timeline = {
    clips: [],
    transitions: [],
    masterGain: 100,
    fps: 24,
    startTimecode: '01:00:00:00',
};

// ─── Scene Grouping ───

/** A scene groups related shots. Scene-level settings cascade to all shots. */
export interface Scene {
    id: string;                    // stable UUID
    label: string;                 // "Crosswalk", "Safety Office"
    shotIds: string[];             // ordered list of shot UUIDs
    // Scene-level cascading overrides
    lighting?: LightingStyle;      // applied to all shots in scene
    location?: string;             // feeds SFX auto-prompt: "exterior park"
    musicCue?: string;             // scene-level music reference
    lensFamily?: string[];         // enforced lens set: ["24mm","35mm","50mm"]
}

// ─── Muybridge State (per-shot motion state) ───

/** Per-shot motion state in The Muybridge */
export interface MuybridgeClip {
    videoUrl: string;
    /** #58: Durable IDB key — survives reload. videoUrl is session-scoped. */
    mediaKey?: string;
    directorNote?: string;     // what the user asked for in the retake
    timestamp: number;
}

/** End-frame control mode for keyframe-driven video generation */
export type EndFrameMode = 'none' | 'upload' | 'generate' | 'mirror';

export interface MuybridgeState {
    shotIndex: number;
    cameraMotion: CameraMotionType;
    motionIntensity: number;    // 1–10 (subtle → dramatic)
    actorNotes: string;         // e.g. "she turns toward camera"
    dialogue: string;           // text for TTS
    voiceId: string;            // selected voice for dialogue
    duration: ClipDuration;     // clip duration in seconds — driven by provider catalog (#65)
    videoUrl: string | null;
    status: 'idle' | 'generating' | 'done' | 'error';
    generationStartedAt?: number;  // Date.now() when generation began — feeds elapsed timer
    errorMessage?: string;
    // Retake version history
    clipHistory: MuybridgeClip[];    // all previous clips (A, B, C…)
    activeClip: number;              // index into clipHistory (-1 = live/none)
    retakeNote: string;              // director's note for the next retake
    // Audio
    audioUrl: string | null;         // generated TTS audio
    sfxUrl: string | null;           // generated SFX/ambient audio
    sfxPrompt: string;               // editable ambient description
    sfxVolume: number;               // background volume 0–100 (default 40)
    // ── New Phase 0+ fields ──
    motionCurve: MotionCurve;        // acceleration profile (linear, ease-in, ease-out, smooth)
    cameraNoise: number;             // 0–0.1, handheld imperfection
    lighting: LightingStyle;         // golden-hour, studio, dramatic, etc.
    seed?: number;                   // for reproducible generations
    enableHandles: boolean;          // generate +1s head/tail for safe trimming
    // End Frame control (Phase 6)
    endFrameMode: EndFrameMode;      // none = single-image, upload/generate/mirror
    endFrameUrl: string | null;      // uploaded or generated end-frame image
    endFramePrompt: string;          // text prompt for AI-generated end frame
    // Talking Head (Phase 7)
    talkingHeadUrl: string | null;    // lip-synced video URL
    talkingHeadStatus: 'idle' | 'generating' | 'done' | 'error';
    /** GRID-GAPS: the lip-sync engine the director picked (a sound-cell id); absent = best available. */
    lipsyncEngine?: string;
    /** The last talking head's words record (maker-readback madeWithRows): on your GPU, the settings + words that ran. */
    talkingHeadWords?: Record<string, string>;
    // ClipPackage reference (populated after generation)
    clipPackage?: ClipPackage;
    // Router tracking — which provider generated this clip
    lastVideoProvider?: string;
    // Bypass — skip this shot in "Generate All" without removing from storyboard
    bypassed: boolean;
}

/** Transition clip state between two shots */
export interface TransitionState {
    fromIndex: number;
    toIndex: number;
    type: TransitionType;
    customPrompt: string;       // description for custom FX transitions
    duration: number;           // transition clip duration in seconds (0.5–8)
    videoUrl: string | null;
    status: 'idle' | 'generating' | 'done' | 'error';
    errorMessage?: string;
}

export const DEFAULT_MUYBRIDGE_STATE: Omit<MuybridgeState, 'shotIndex'> = {
    cameraMotion: 'static',
    motionIntensity: 1,
    actorNotes: '',
    dialogue: '',
    voiceId: '',
    duration: 5,
    videoUrl: null,
    status: 'idle',
    clipHistory: [],
    activeClip: -1,
    retakeNote: '',
    audioUrl: null,
    sfxUrl: null,
    sfxPrompt: '',
    sfxVolume: 40,
    // New defaults
    motionCurve: 'smooth',
    cameraNoise: 0,
    lighting: 'natural',
    enableHandles: true,
    // End Frame defaults
    endFrameMode: 'none',
    endFrameUrl: null,
    endFramePrompt: '',
    // Talking Head defaults
    talkingHeadUrl: null,
    talkingHeadStatus: 'idle',
    // Bypass default
    bypassed: false,
};

export const DEFAULT_TRANSITION_STATE: Omit<TransitionState, 'fromIndex' | 'toIndex'> = {
    type: 'cut',
    customPrompt: '',
    duration: 1,
    videoUrl: null,
    status: 'idle',
};

// ─── Constants ───

/** Default frame rate for all clip generation and timeline */
export const DEFAULT_FPS = 24;

/** Default starting timecode (SMPTE) */
export const DEFAULT_START_TIMECODE = '01:00:00:00';

/** Default handle duration (seconds) for head and tail */
export const DEFAULT_HANDLE_DURATION = 1;

/** Beat type → suggested clip duration mapping */
export const BEAT_DURATION_SUGGESTIONS: Record<string, { min: number; max: number; default: ClipDuration }> = {
    'hook': { min: 3, max: 5, default: 3 },
    'setup': { min: 3, max: 8, default: 5 },
    'rising': { min: 5, max: 8, default: 5 },
    'body': { min: 3, max: 8, default: 5 },
    'turn': { min: 3, max: 5, default: 3 },
    'falling': { min: 3, max: 5, default: 5 },
    'resolution': { min: 3, max: 8, default: 5 },
    'cta': { min: 3, max: 5, default: 3 },
    'disclaimer': { min: 3, max: 5, default: 3 },
};

// ─── Voice Generation ───

export type VoiceId = 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer';

export const VOICE_PRESETS: { value: VoiceId; label: string; description: string }[] = [
    { value: 'nova', label: 'Nova', description: 'Warm, natural female' },
    { value: 'alloy', label: 'Alloy', description: 'Neutral, balanced' },
    { value: 'echo', label: 'Echo', description: 'Smooth male' },
    { value: 'fable', label: 'Fable', description: 'British, narrative' },
    { value: 'onyx', label: 'Onyx', description: 'Deep, authoritative' },
    { value: 'shimmer', label: 'Shimmer', description: 'Light, expressive' },
];

export const DEFAULT_VOICE_SPEED = 1.0;
