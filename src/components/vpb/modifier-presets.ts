/**
 * modifier-presets.ts
 *
 * Phase 2 Step 1 — single source of truth for all modifier preset data + types.
 * Pure data only (no React, no components).
 *
 * Consumed by:
 *  - The old node files (temporarily, until they're replaced by the unified shell)
 *  - ModifierBodies.tsx (Steps 2–3)
 *  - MuybridgeModifierNode.tsx (Step 4+)
 *
 * HARD RULE: preserve every existing handle ID exactly so no saved wiring breaks.
 */

import type { CropPath } from '@/lib/schema';

/* ═══════════════════════════════════════════════════════════════════════════
   EMOTION PRESETS
   (moved from MuybridgeEmotionNode.tsx)
   ═══════════════════════════════════════════════════════════════════════════ */

export interface EmotionDef {
    id: string;
    name: string;
    category: 'primary' | 'complex' | 'subtle';
    prompts: [string, string, string]; // [subtle, moderate, intense]
}

export const EMOTIONS: EmotionDef[] = [
    /* — PRIMARY EMOTIONS — */
    {
        id: 'joy',
        name: 'Joy',
        category: 'primary',
        prompts: [
            // subtle
            'slight upward curl at the corners of the mouth, gentle softening around the eyes, faint crow\'s feet suggesting a suppressed smile, relaxed forehead, warm natural glow on cheeks',
            // moderate
            'genuine Duchenne smile with raised cheeks creating pronounced crow\'s feet, visible upper teeth, orbicularis oculi engagement crinkling the outer eye corners, slightly raised eyebrows, bright reflective eyes with dilated pupils, natural flush across cheekbones and nose bridge',
            // intense
            'wide radiant smile showing both rows of teeth, eyes nearly squinting shut from raised cheek muscles, deep laugh lines from nose to mouth corners, head slightly tilted back, brow lifted with forehead creases, tears of joy glistening at the lower eyelid margin, full facial flush with glowing warm skin, neck tendons slightly visible from laughter',
        ],
    },
    {
        id: 'sadness',
        name: 'Sadness',
        category: 'primary',
        prompts: [
            'subtle downturn at mouth corners, slightly lowered inner eyebrows creating a gentle furrow, distant unfocused gaze, faint redness around the nose bridge, subdued expression with minimal muscle engagement',
            'downturned mouth with visible mentalis chin dimpling, inner eyebrows drawn upward and together forming a grief triangle, lower eyelids slightly tensed with glistening moisture, reddened nose tip and inner eye corners, pallid complexion, jaw slightly slack with parted lips',
            'trembling lower lip with deep mentalis contraction, tears streaming down cheeks leaving wet reflective tracks, brow deeply furrowed with corrugator muscle engagement, eyes squeezed partially shut with overflow tears, nostrils flared from labored breathing, blotchy red patches across face, chin quivering visibly, swollen eyelids',
        ],
    },
    {
        id: 'anger',
        name: 'Anger',
        category: 'primary',
        prompts: [
            'jaw slightly clenched with visible masseter tension, eyes narrowed with lowered brow, lips pressed into a thin line, subtle flaring of nostrils, steady penetrating stare with contracted pupils',
            'deeply furrowed brow with prominent glabellar lines between eyebrows, flared nostrils with visible nostril dilation, clenched jaw creating bulging masseter muscles, lips pulled back slightly revealing clenched teeth, intense direct stare with constricted pupils, reddening across forehead and cheeks, veins slightly visible at temples',
            'bared teeth with fully retracted upper lip, extreme brow compression creating deep vertical furrows, wide nostrils flared to maximum, pronounced jaw clench with visible temporal muscle bulging, bloodshot eyes with intense focused glare, face deeply flushed crimson, prominent neck tendons and jugular vein, dilated pupils surrounded by visible sclera',
        ],
    },
    {
        id: 'fear',
        name: 'Fear',
        category: 'primary',
        prompts: [
            'slightly widened eyes with more visible sclera, raised inner eyebrows, lips parted just enough to suggest held breath, subtle tension in the neck, pallor beginning at the cheeks',
            'eyes wide open with white sclera visible above and below iris, eyebrows raised high and drawn together, mouth open with retracted lips, visible swallowing tension in the throat, drained pale complexion, perspiration beading at hairline and temples, subtle tremor in the lower lip',
            'eyes stretched maximally wide with full sclera exposure, eyebrows at maximum height creating deep horizontal forehead creases, mouth agape with drawn-back corners, pronounced tendons in neck, face ghost-white and drained of color, visible perspiration running down temples, dilated pupils dominating the iris, hair slightly displaced from distressed movement',
        ],
    },
    {
        id: 'surprise',
        name: 'Surprise',
        category: 'primary',
        prompts: [
            'slightly raised eyebrows with gentle forehead creases, eyes opened a fraction wider than neutral, lips barely parted, head tilted back almost imperceptibly',
            'eyebrows raised creating distinct horizontal forehead furrows, eyes round and wide open, mouth dropped open forming an O shape, head pulled slightly backward, nostrils slightly flared from a sharp intake of breath',
            'eyebrows at maximum elevation with deep forehead wrinkles, eyes wide with full iris exposure, jaw dropped with mouth fully open, head jerked backward, hands reflexively raising toward face, entire facial musculature engaged in shock response, brief flash of white sclera all around the iris',
        ],
    },
    {
        id: 'disgust',
        name: 'Disgust',
        category: 'primary',
        prompts: [
            'subtle wrinkling at the nose bridge, faint asymmetric curl of the upper lip, slightly averted gaze with narrowed eyes on one side, chin pulled in slightly',
            'wrinkled nose with visible bunny lines, upper lip raised unevenly exposing upper gum on one side, lowered brow over narrowed squinting eyes, chin retracted pushing lower lip forward, head turned slightly away while eyes remain partially focused',
            'deeply wrinkled nose creating pronounced nasolabial folds, upper lip fully retracted showing teeth and upper gums in a snarl, tongue partially visible pressing forward, eyes squeezed nearly shut, head sharply turned away, visible gagging tension in the throat, entire face contorted asymmetrically',
        ],
    },
    /* — COMPLEX EMOTIONS — */
    {
        id: 'contempt',
        name: 'Contempt',
        category: 'complex',
        prompts: [
            'one corner of the mouth raised in a barely perceptible asymmetric smirk, chin slightly lifted, half-lidded eyes with a measured calculating gaze, one eyebrow marginally higher than the other',
            'distinct unilateral lip raise on one side creating an obvious smirk, chin elevated with head tilted slightly back, heavy-lidded eyes looking downward at the subject, one eyebrow clearly arched higher, relaxed entitled posture in the facial muscles',
            'pronounced one-sided sneer with deep nasolabial fold on one side, head tilted back with chin jutting forward, eyes narrowed with palpable disdain, dramatic eyebrow asymmetry, nostril flare on the raised-lip side, jaw set with superiority, cold dismissive stare',
        ],
    },
    {
        id: 'determination',
        name: 'Determination',
        category: 'complex',
        prompts: [
            'jaw set with subtle masseter engagement, steady focused gaze fixed on a point ahead, lips pressed together firmly, brow slightly lowered with a hint of concentration, nostrils with gentle steady breathing',
            'clenched jaw with visible muscle definition, intense laser-focused stare with slightly narrowed eyes, brow firmly set creating a determined shelf over the eyes, lips sealed in a resolute line, controlled nostril breathing, slight forward lean of the head',
            'powerful jaw clench with pronounced masseter and temporal muscles, eyes burning with unwavering intensity under a deeply lowered brow, lips drawn tight over clenched teeth, visible tendons in the neck from postural tension, flared nostrils with measured powerful breaths, every facial muscle communicating absolute resolve and unbreakable will',
        ],
    },
    {
        id: 'tenderness',
        name: 'Tenderness',
        category: 'complex',
        prompts: [
            'soft gentle gaze with slightly lowered eyelids, faint warm smile barely curling the lip corners, relaxed forehead with no tension lines, head tilted slightly to one side, eyes with a warm liquid quality and dilated pupils',
            'warm adoring gaze with soft half-closed eyes and dilated pupils, gentle genuine smile reaching the eyes with faint crow\'s feet, head tilted with slightly parted lips, eyebrows relaxed and slightly raised in the center, a visible softening of all facial tension, warm natural flush on cheeks',
            'eyes glistening with profound affection, deep genuine smile with slightly trembling lip suggesting overwhelming emotion, head tilted forward with a nurturing posture, fully dilated pupils reflecting light, brow relaxed with tender concern, entire face radiating warmth and vulnerability, faint tears of emotional overwhelm at the corner of the eyes',
        ],
    },
    {
        id: 'grief',
        name: 'Grief',
        category: 'complex',
        prompts: [
            'empty distant stare past the viewer, subtle hollowing around the eyes from exhaustion, mouth neutral but with a heaviness pulling at the corners, pallid dull complexion, eyebrows slightly drawn with minimal energy',
            'eyes red-rimmed and swollen from crying, face gaunt with shadowed hollows beneath cheekbones, mouth twisted in restrained anguish, brow drawn up in the center creating a pain triangle, blotchy uneven skin tone, dried tear tracks visible on cheeks, thousand-yard stare',
            'face collapsed inward with complete muscular surrender to anguish, eyes raw and swollen shut from prolonged crying, mouth contorted in a silent wail, deep aging lines visible from muscular contraction, face wet with tears and possibly mucus, trembling chin with violent mentalis contractions, skin mottled red and white, hair disheveled and stuck to wet cheeks',
        ],
    },
    /* — SUBTLE EMOTIONS — */
    {
        id: 'suspicion',
        name: 'Suspicion',
        category: 'subtle',
        prompts: [
            'one eyebrow raised fractionally higher than the other, eyes slightly narrowed with a sidelong glance, lips in a neutral thin line, chin tucked with head angled slightly, subtle tension in the orbicularis oculi',
            'one eyebrow distinctly arched with the other lowered, sideways glance with narrowed analyzing eyes, mouth pulled to one side in skepticism, head tilted with chin lowered, lateral eye movement tracking without head movement, slight nostril tension',
            'deeply asymmetric brow with one dramatically raised, eyes laser-focused in a penetrating sidelong stare, mouth twisted skeptically to one side, head turned but eyes locked on target, visible tension in jaw muscles suggesting withheld words, nostrils minutely flared sensing for deception',
        ],
    },
    {
        id: 'mischief',
        name: 'Mischief',
        category: 'subtle',
        prompts: [
            'barely perceptible smirk playing at one corner of the mouth, eyes bright with a knowing glint, one eyebrow slightly raised, relaxed posture suggesting casual confidence, a spark of amusement in the gaze',
            'obvious sly grin with dimple on one side, sparkling eyes alive with mischievous intent, one eyebrow clearly cocked, head tilted with a conspiratorial angle, tongue tip touching the corner of the lip, playful crinkle at the eye corners',
            'wide devious grin showing teeth with a wolflike quality, eyes dancing with gleeful scheming intensity, dramatically raised eyebrow, head ducked forward with eyes looking up through the brow, the entire face alive with barely contained chaotic energy, dimples fully engaged, nostril flared with excited breathing',
        ],
    },
    {
        id: 'awe',
        name: 'Awe',
        category: 'subtle',
        prompts: [
            'eyes slightly wider than neutral with a soft upward gaze, lips barely parted, eyebrows gently raised, face relaxed in quiet wonder, slight forward lean of the head',
            'eyes wide and luminous reflecting light, mouth open in a soft O of wonder, eyebrows lifted creating gentle forehead lines, face tilted slightly upward, a visible catch in breathing evident from parted lips, expression of reverential amazement',
            'eyes stretched wide with an almost childlike openness reflecting brilliant light, mouth fallen open in speechless wonder, eyebrows at full elevation, head tilted fully upward, face illuminated with reflected light, entire expression conveying transcendent overwhelming beauty, tears welling from the sheer magnitude of the experience',
        ],
    },
    {
        id: 'exhaustion',
        name: 'Exhaustion',
        category: 'subtle',
        prompts: [
            'heavy-lidded drooping eyes, slightly slack jaw with parted lips, shallow breathing evident from minimal chest movement, subtle darkening under the eyes, face lacking its usual muscle tone and definition',
            'eyes half-closed with pronounced dark circles and under-eye bags, mouth hanging slightly open with slow labored breathing, pallid complexion with dull lifeless skin, brow low and unfurrowed from lack of energy, head tilting to one side as if too heavy, visible fatigue in every facial muscle',
            'eyes barely open as thin slits with deep purple-blue hollows beneath them, face gaunt and drawn with visible bone structure, grey ashen complexion with dry cracked lips, head lolling with no muscular support, every feature sagging from complete physical depletion, perspiration dried in salt lines on the temples, unfocused glassy stare',
        ],
    },
    {
        id: 'resignation',
        name: 'Resignation',
        category: 'subtle',
        prompts: [
            'downcast eyes avoiding direct contact, small exhale evident from nostril movement, corners of mouth neutral with the barest downturn, shoulders reflected in slight forward head posture, expression of quiet acceptance',
            'eyes lowered and unfocused looking at nothing, long slow exhale through barely parted lips, flat expressionless mouth with softened jaw, head bowed forward slightly, all facial tension released in surrender, brow smooth from absence of resistance or hope',
            'eyes closed or barely open with a long measured breath, face completely empty of fight or resistance, mouth slack in absolute surrender, head dropped forward with chin nearly touching chest, skin pale and washed out, a single slow tear tracking down one cheek unchecked and unwiped, the face of someone who has completely let go',
        ],
    },
    {
        id: 'serenity',
        name: 'Serenity',
        category: 'subtle',
        prompts: [
            'eyes gently closed or softly focused, barely-there smile at the lip corners, smooth unwrinkled forehead, even rhythmic breathing visible at the nostrils, face bathed in calm relaxed warmth',
            'peacefully closed eyes with relaxed smooth eyelids, serene gentle smile with no tension, forehead completely smooth and luminous, cheeks softly rounded with natural color, slow deep breathing evident from subtle chest rise, jaw fully relaxed with lips barely touching',
            'eyes closed in transcendent peace with lightly fluttering eyelashes, beatific smile radiating profound inner calm, face glowing with an ethereal luminous quality, every muscle in perfect relaxation, breath barely perceptible suggesting meditative stillness, skin smooth and radiant as if lit from within, the embodiment of absolute tranquility',
        ],
    },
];

export const EMOTION_CATEGORIES = {
    primary: { label: 'Primary', color: '#ff6b6b' },
    complex: { label: 'Complex', color: '#ffd93d' },
    subtle: { label: 'Subtle', color: '#6bcbff' },
} as const;

export const INTENSITY_LABELS = ['Subtle', 'Moderate', 'Intense'] as const;

/* ═══════════════════════════════════════════════════════════════════════════
   FX PRESETS
   (moved from MuybridgeFxNode.tsx)
   ═══════════════════════════════════════════════════════════════════════════ */

export interface FxPreset {
    id: string;
    name: string;
    category: 'color' | 'weather' | 'lens' | 'film' | 'light';
    prompt: string;
    params: { label: string; key: string; min: number; max: number; step: number; default: number }[];
}

export const FX_PRESETS: FxPreset[] = [
    // Color Grading
    { id: 'warm-grade', name: 'Warm Tone', category: 'color',
      prompt: 'warm color grading, golden hour tones, amber highlights, slightly desaturated shadows',
      params: [{ label: 'Warmth', key: 'warmth', min: 0, max: 100, step: 5, default: 60 }] },
    { id: 'cool-grade', name: 'Cool Tone', category: 'color',
      prompt: 'cool blue color grading, teal and cyan tones, cold clinical lighting, desaturated warm colors',
      params: [{ label: 'Coolness', key: 'coolness', min: 0, max: 100, step: 5, default: 50 }] },
    { id: 'noir', name: 'Film Noir', category: 'color',
      prompt: 'high contrast black and white, deep shadows, sharp highlights, film noir aesthetic, dramatic chiaroscuro',
      params: [{ label: 'Contrast', key: 'contrast', min: 0, max: 100, step: 5, default: 80 }] },
    { id: 'bleach-bypass', name: 'Bleach Bypass', category: 'color',
      prompt: 'bleach bypass effect, reduced saturation with high contrast, metallic sheen, gritty texture',
      params: [{ label: 'Intensity', key: 'intensity', min: 0, max: 100, step: 5, default: 50 }] },
    { id: 'teal-orange', name: 'Teal & Orange', category: 'color',
      prompt: 'Hollywood teal and orange color grading, complementary color scheme, warm skin tones against cool backgrounds',
      params: [{ label: 'Split', key: 'split', min: 0, max: 100, step: 5, default: 60 }] },

    // Weather
    { id: 'rain', name: 'Rain', category: 'weather',
      prompt: 'heavy rainfall, wet reflective surfaces, water droplets, glistening pavement, overcast gray sky',
      params: [{ label: 'Heaviness', key: 'heaviness', min: 0, max: 100, step: 5, default: 50 }] },
    { id: 'snow', name: 'Snowfall', category: 'weather',
      prompt: 'gentle snowfall, snowflakes drifting, frost-covered surfaces, cold breath visible, white winter landscape',
      params: [{ label: 'Density', key: 'density', min: 0, max: 100, step: 5, default: 40 }] },
    { id: 'fog', name: 'Fog/Mist', category: 'weather',
      prompt: 'thick atmospheric fog, volumetric mist, reduced visibility, ethereal diffused light, mysterious ambiance',
      params: [{ label: 'Thickness', key: 'thickness', min: 0, max: 100, step: 5, default: 60 }] },
    { id: 'storm', name: 'Storm', category: 'weather',
      prompt: 'dramatic thunderstorm, lightning flashes, dark ominous clouds, strong wind, violent weather',
      params: [{ label: 'Severity', key: 'severity', min: 0, max: 100, step: 5, default: 70 }] },

    // Lens Effects
    { id: 'bokeh', name: 'Bokeh', category: 'lens',
      prompt: 'shallow depth of field, beautiful bokeh circles in background, creamy out-of-focus areas, subject isolated',
      params: [{ label: 'Blur', key: 'blur', min: 0, max: 100, step: 5, default: 60 }] },
    { id: 'lens-flare', name: 'Lens Flare', category: 'lens',
      prompt: 'cinematic lens flare, anamorphic streaks, warm light hitting the lens, JJ Abrams style light artifacts',
      params: [{ label: 'Intensity', key: 'intensity', min: 0, max: 100, step: 5, default: 40 }] },
    { id: 'tilt-shift', name: 'Tilt Shift', category: 'lens',
      prompt: 'tilt-shift miniature effect, selective focus band, everything looks like a tiny model, toy-like perspective',
      params: [{ label: 'Band Width', key: 'band', min: 0, max: 100, step: 5, default: 50 }] },

    // Film Stock
    { id: 'grain-35', name: '35mm Grain', category: 'film',
      prompt: 'authentic 35mm film grain, organic noise texture, slight color shifts, photochemical process look',
      params: [{ label: 'Grain', key: 'grain', min: 0, max: 100, step: 5, default: 40 }] },
    { id: 'super8', name: 'Super 8', category: 'film',
      prompt: 'vintage Super 8mm film look, heavy grain, light leaks, scratches, warm faded colors, nostalgic home movie',
      params: [{ label: 'Wear', key: 'wear', min: 0, max: 100, step: 5, default: 60 }] },
    { id: 'vhs', name: 'VHS', category: 'film',
      prompt: 'VHS tape effect, scan lines, color bleeding, tracking distortion, retro analog video artifacts',
      params: [{ label: 'Distortion', key: 'distortion', min: 0, max: 100, step: 5, default: 50 }] },

    // Lighting
    { id: 'golden-hour', name: 'Golden Hour', category: 'light',
      prompt: 'golden hour magic hour lighting, warm amber directional sunlight, long soft shadows, glowing rim light on subjects',
      params: [{ label: 'Glow', key: 'glow', min: 0, max: 100, step: 5, default: 70 }] },
    { id: 'neon', name: 'Neon Glow', category: 'light',
      prompt: 'vibrant neon lighting, cyberpunk glow, magenta and cyan reflections, wet streets reflecting neon signs',
      params: [{ label: 'Vividness', key: 'vividness', min: 0, max: 100, step: 5, default: 60 }] },
    { id: 'candlelight', name: 'Candlelight', category: 'light',
      prompt: 'warm candlelight illumination, flickering warm light, deep shadows at edges, intimate low-key lighting',
      params: [{ label: 'Warmth', key: 'warmth', min: 0, max: 100, step: 5, default: 70 }] },
];

export const FX_CATEGORY_LABELS: Record<string, { label: string; color: string }> = {
    color: { label: 'COLOR GRADE', color: 'rgba(255,140,0,0.8)' },
    weather: { label: 'WEATHER', color: 'rgba(100,180,255,0.8)' },
    lens: { label: 'LENS', color: 'rgba(180,120,255,0.8)' },
    film: { label: 'FILM STOCK', color: 'rgba(200,180,140,0.8)' },
    light: { label: 'LIGHTING', color: 'rgba(255,220,80,0.8)' },
};

/* ═══════════════════════════════════════════════════════════════════════════
   TRANSITION PRESETS
   (moved from MuybridgeTransitionNode.tsx)
   ═══════════════════════════════════════════════════════════════════════════ */

export interface TransitionPreset {
    id: string;
    name: string;
    prompt: string;
    defaultDuration: number;
}

export const TRANSITION_PRESETS: TransitionPreset[] = [
    { id: 'cut', name: 'Hard Cut', prompt: 'hard cut, instant transition, no blending', defaultDuration: 0 },
    { id: 'dissolve', name: 'Dissolve', prompt: 'smooth cross-dissolve transition, gradual opacity blend between scenes, cinematic fade', defaultDuration: 1.5 },
    { id: 'fade-black', name: 'Fade to Black', prompt: 'fade to black transition, scene darkens to pure black before next scene appears', defaultDuration: 2 },
    { id: 'fade-white', name: 'Fade to White', prompt: 'fade to white transition, bright flash whiteout between scenes, ethereal', defaultDuration: 2 },
    { id: 'wipe-left', name: 'Wipe Left', prompt: 'horizontal wipe transition from right to left, one scene pushes the other offscreen', defaultDuration: 1 },
    { id: 'wipe-right', name: 'Wipe Right', prompt: 'horizontal wipe transition from left to right, Star Wars style scene wipe', defaultDuration: 1 },
    { id: 'iris', name: 'Iris', prompt: 'iris wipe transition, circular reveal opening or closing, vintage cinema effect', defaultDuration: 1.5 },
    { id: 'j-cut', name: 'J-Cut', prompt: 'J-cut transition, audio from next scene begins before the visual cut, building anticipation', defaultDuration: 0.5 },
    { id: 'l-cut', name: 'L-Cut', prompt: 'L-cut transition, audio from previous scene continues over the visual cut to next scene', defaultDuration: 0.5 },
    { id: 'match-cut', name: 'Match Cut', prompt: 'match cut transition, graphics or movement in outgoing shot matches incoming shot, smooth visual continuity', defaultDuration: 0 },
    { id: 'smash', name: 'Smash Cut', prompt: 'smash cut, sudden jarring transition for shock value, contrast between scenes emphasized', defaultDuration: 0 },
    { id: 'morph', name: 'Morph', prompt: 'morphing transition, outgoing image seamlessly transforms into incoming image through warping', defaultDuration: 2 },
];

/* ═══════════════════════════════════════════════════════════════════════════
   REFRAME / CROP PRESETS
   (moved from MuybridgeReframeNode.tsx)
   ═══════════════════════════════════════════════════════════════════════════ */

export const ASPECT_PRESETS: { label: string; icon: string; ratio: number; value: string }[] = [
    { label: 'Free',   icon: '⊡',   ratio: 0,          value: 'free' },
    { label: '16:9',   icon: '▬',   ratio: 16 / 9,    value: '16:9' },
    { label: '9:16',   icon: '▮',   ratio: 9 / 16,    value: '9:16' },
    { label: '1:1',    icon: '◼',   ratio: 1,          value: '1:1' },
    { label: '4:3',    icon: '▭',   ratio: 4 / 3,      value: '4:3' },
    { label: '3:4',    icon: '▯',   ratio: 3 / 4,      value: '3:4' },
    { label: '2.39:1', icon: '▬▬',  ratio: 2.39,       value: '2.39:1' },
];

/**
 * Compute a centered, maximal crop rect for a given aspect ratio
 * within an arbitrary source image (not limited to 1:1 square masters).
 *
 * `sourceAspect` = naturalWidth / naturalHeight of the connected image.
 * All output values are normalized 0–1 relative to the source dimensions.
 */
export function computeDefaultCrop(
    targetAspect: string,
    sourceAspect: number = 1,
): Pick<CropPath, 'x' | 'y' | 'w' | 'h'> {
    const preset = ASPECT_PRESETS.find(p => p.value === targetAspect);
    const targetRatio = preset?.ratio ?? 0;

    // Freeform (ratio=0): centered ~80% box, unconstrained
    if (targetRatio === 0) {
        return { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
    }

    // We need the crop rect in normalized source-image space.
    // If target is wider than source → constrained by width (w=1, h<1).
    // If target is taller than source → constrained by height (h=1, w<1).
    const cropRatioInSource = targetRatio / sourceAspect;

    let w: number, h: number;
    if (cropRatioInSource >= 1) {
        // Target is wider (relative to source) → fill width
        w = 1;
        h = 1 / cropRatioInSource;
    } else {
        // Target is taller (relative to source) → fill height
        h = 1;
        w = cropRatioInSource;
    }
    w = Math.min(w, 1);
    h = Math.min(h, 1);

    return {
        x: (1 - w) / 2,
        y: (1 - h) / 2,
        w,
        h,
    };
}

/* ═══════════════════════════════════════════════════════════════════════════
   NODE DATA INTERFACES (re-exported for MuybridgeNodeGraph.tsx)
   ═══════════════════════════════════════════════════════════════════════════ */

export interface EmotionNodeData {
    emotionId: string;
    intensity: number; // 0 = subtle, 1 = moderate, 2 = intense
    onEmotionChange?: (nodeId: string, emotionId: string, intensity: number) => void;
    [key: string]: unknown;
}

export interface FxNodeData {
    presetId: string;
    params: Record<string, number>;
    onFxChange?: (nodeId: string, presetId: string, params: Record<string, number>) => void;
    [key: string]: unknown;
}

export interface TransitionNodeData {
    transitionId: string;
    duration: number;
    onTransitionChange?: (nodeId: string, transitionId: string, duration: number) => void;
    [key: string]: unknown;
}

export interface ReframeNodeData {
    /** Source image URL (resolved from connected shot via edge) */
    sourceImageUrl?: string;
    /** The crop configuration */
    crop: CropPath;
    /** Callback to persist crop rect to node data (preview only — no Bin write) */
    onCropChange?: (nodeId: string, crop: CropPath) => void;
    /** Callback to commit the crop to the Bin (explicit Run) */
    onCropRun?: (nodeId: string, crop: CropPath, croppedDataUrl: string) => void;
    /** Callback to delete this node */
    onDelete?: (nodeId: string) => void;
    [key: string]: unknown;
}

export interface PromptNodeData {
    text: string;
    label: string;
    /** "@Sal" picks → Story Bible entries by id (lib/bible-mentions); MuybridgeNodeGraph directionOf resolves them. */
    mentions?: import('@/lib/bible-mentions').MentionLink[];
    onTextChange?: (nodeId: string, text: string, mentions?: import('@/lib/bible-mentions').MentionLink[]) => void;
    [key: string]: unknown;
}
