/* ═══════════════════════════════════════════════════════════════
   Story Town — Camera Hardware Vocabulary
   
   Structured data maps for cinema camera body, lens type,
   focal length, and aperture. Provider-aware fragment builders
   format the data differently per AI model.
   
   Hierarchy:
     Bible (project-level) → cameraBody + lensType
     ShotRow (per-shot)    → focalLength + aperture
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderDialect } from '@/lib/agents/types';

/* ─── Type IDs ─── */

export type CameraBodyId =
    | 'arri-alexa-65'
    | 'arri-alexa-mini'
    | 'red-v-raptor'
    | 'sony-venice-2'
    | 'canon-c500-ii'
    | 'blackmagic-ursa'
    | 'panasonic-varicam'
    | '16mm-film'
    | '35mm-film'
    | 'super8'
    | 'imax'
    | 'none';

export type LensTypeId =
    | 'anamorphic'
    | 'spherical-prime'
    | 'spherical-zoom'
    | 'vintage-prime'
    | 'macro'
    | 'tilt-shift'
    | 'fisheye'
    | 'none';

export type FocalLengthId =
    | '14mm'
    | '18mm'
    | '24mm'
    | '28mm'
    | '35mm'
    | '50mm'
    | '85mm'
    | '135mm'
    | '200mm'
    | 'none';

export type ApertureId =
    | 'f/1.2'
    | 'f/1.4'
    | 'f/2'
    | 'f/2.8'
    | 'f/4'
    | 'f/5.6'
    | 'f/8'
    | 'f/11'
    | 'f/16'
    | 'none';

/** Camera angle (vertical/roll perspective) — a core creative axis, not a lens detail. */
export type CameraAngleId =
    | 'eye-level'
    | 'high'
    | 'low'
    | 'dutch'
    | 'overhead'
    | 'worm'
    | 'none';

/* ─── Camera Body Map ─── */

export const CAMERA_BODY_MAP: Record<CameraBodyId, { label: string; promptFragment: string }> = {
    'arri-alexa-65':     { label: 'ARRI ALEXA 65',      promptFragment: 'ARRI ALEXA 65 large-format digital cinema camera, rich color science, natural skin tones' },
    'arri-alexa-mini':   { label: 'ARRI ALEXA Mini',     promptFragment: 'ARRI ALEXA Mini digital cinema camera, filmic color rendition, wide dynamic range' },
    'red-v-raptor':      { label: 'RED V-RAPTOR',        promptFragment: 'RED V-RAPTOR 8K cinema camera, hyper-sharp resolution, vibrant color science' },
    'sony-venice-2':     { label: 'Sony VENICE 2',       promptFragment: 'Sony VENICE 2 full-frame cinema camera, dual ISO, naturalistic color' },
    'canon-c500-ii':     { label: 'Canon C500 Mark II',  promptFragment: 'Canon C500 Mark II cinema camera, Canon color science, warm skin tones' },
    'blackmagic-ursa':   { label: 'Blackmagic URSA',     promptFragment: 'Blackmagic URSA cinema camera, Blackmagic color space, film-like latitude' },
    'panasonic-varicam': { label: 'Panasonic VariCam',   promptFragment: 'Panasonic VariCam cinema camera, dual native ISO, rich shadow detail' },
    '16mm-film':         { label: '16mm Film',           promptFragment: 'classic 16mm film camera, visible grain, organic texture, indie aesthetic' },
    '35mm-film':         { label: '35mm Film',           promptFragment: '35mm motion picture film, Kodak film stock, rich grain structure, classic cinema look' },
    'super8':            { label: 'Super 8',             promptFragment: 'Super 8mm film camera, heavy grain, soft focus, nostalgic home movie aesthetic' },
    'imax':              { label: 'IMAX',                promptFragment: 'IMAX 70mm format, extraordinary resolution, massive scale, extreme clarity' },
    'none':              { label: 'Default',             promptFragment: '' },
};

/* ─── Lens Type Map ─── */

export const LENS_TYPE_MAP: Record<LensTypeId, { label: string; promptFragment: string }> = {
    'anamorphic':       { label: 'Anamorphic',       promptFragment: 'anamorphic lens, horizontal lens flares, oval bokeh, 2.39:1 cinematic feel' },
    'spherical-prime':  { label: 'Spherical Prime',  promptFragment: 'sharp spherical prime lens, clean circular bokeh, precise focus' },
    'spherical-zoom':   { label: 'Spherical Zoom',   promptFragment: 'cinema zoom lens, versatile framing, slight zoom compression' },
    'vintage-prime':    { label: 'Vintage Prime',    promptFragment: 'vintage prime lens, soft edges, warm flaring, character and imperfection' },
    'macro':            { label: 'Macro',            promptFragment: 'macro lens, extreme close focus, revealing micro detail and texture' },
    'tilt-shift':       { label: 'Tilt-Shift',       promptFragment: 'tilt-shift lens, selective focus plane, miniature effect' },
    'fisheye':          { label: 'Fisheye',          promptFragment: 'fisheye lens, extreme barrel distortion, 180-degree field of view' },
    'none':             { label: 'Default',          promptFragment: '' },
};

/* ─── Focal Length Map ─── */

export const FOCAL_LENGTH_MAP: Record<FocalLengthId, { label: string; mm: number; perspective: string }> = {
    '14mm':  { label: '14mm',  mm: 14,  perspective: 'ultra-wide perspective, dramatic spatial distortion, vast depth' },
    '18mm':  { label: '18mm',  mm: 18,  perspective: 'ultra-wide perspective, expansive space, strong depth and stretched edges' },
    '24mm':  { label: '24mm',  mm: 24,  perspective: 'wide-angle perspective, environmental storytelling, deep spatial context' },
    '28mm':  { label: '28mm',  mm: 28,  perspective: 'wide-angle perspective, room and subject together, gentle depth' },
    '35mm':  { label: '35mm',  mm: 35,  perspective: 'natural cinematic perspective, classic documentary feel' },
    '50mm':  { label: '50mm',  mm: 50,  perspective: 'human-eye perspective, neutral compression, naturalistic' },
    '85mm':  { label: '85mm',  mm: 85,  perspective: 'portrait compression, flattering perspective, subject isolation' },
    '135mm': { label: '135mm', mm: 135, perspective: 'telephoto compression, flattened depth, voyeuristic intimacy' },
    '200mm': { label: '200mm', mm: 200, perspective: 'extreme telephoto, surveillance feel, extreme background compression' },
    'none':  { label: 'Default', mm: 0, perspective: '' },
};

/* ─── Aperture Map ─── */

export const APERTURE_MAP: Record<ApertureId, { label: string; depthOfField: string }> = {
    'f/1.2': { label: 'f/1.2', depthOfField: 'paper-thin depth of field, dreamy soft background, luminous bokeh' },
    'f/1.4': { label: 'f/1.4', depthOfField: 'extremely shallow depth of field, creamy bokeh, subject isolation' },
    'f/2':   { label: 'f/2',   depthOfField: 'shallow depth of field, soft background separation' },
    'f/2.8': { label: 'f/2.8', depthOfField: 'moderate-shallow depth of field, balanced background softness' },
    'f/4':   { label: 'f/4',   depthOfField: 'moderate depth of field, some background detail visible' },
    'f/5.6': { label: 'f/5.6', depthOfField: 'balanced depth of field, foreground and background both readable' },
    'f/8':   { label: 'f/8',   depthOfField: 'deep focus, sharp throughout, photojournalistic clarity' },
    'f/11':  { label: 'f/11',  depthOfField: 'very deep focus, sharp foreground to background, Citizen Kane depth' },
    'f/16':  { label: 'f/16',  depthOfField: 'maximum depth of field, everything in razor focus, landscape clarity' },
    'none':  { label: 'Default', depthOfField: '' },
};

/* ─── Camera Angle Map (creative axis) ─── */

export const CAMERA_ANGLE_MAP: Record<CameraAngleId, { label: string; promptFragment: string }> = {
    'eye-level': { label: 'Eye-Level', promptFragment: 'eye-level camera angle, neutral and natural perspective' },
    'high':      { label: 'High',      promptFragment: 'high camera angle looking down on the subject, diminishing, vulnerable' },
    'low':       { label: 'Low',       promptFragment: 'low camera angle looking up at the subject, powerful, imposing' },
    'dutch':     { label: 'Dutch',     promptFragment: 'dutch tilt, canted horizon, tension and unease' },
    'overhead':  { label: 'Overhead',  promptFragment: "overhead bird's-eye view looking straight down, god's-eye perspective" },
    'worm':      { label: "Worm's-Eye",promptFragment: "extreme worm's-eye view from the ground looking up, monumental" },
    'none':      { label: 'Default',   promptFragment: '' },
};

/* ─── Movement Map (creative axis; mirrors schema Movement) ─── */

export type MovementId = 'static' | 'push-in' | 'pull-out' | 'pan' | 'tilt' | 'tracking' | 'dolly' | 'crane' | 'handheld' | 'whip-pan' | 'zoom';

export const MOVEMENT_MAP: Record<MovementId, { label: string; promptFragment: string }> = {
    'static':   { label: 'Static',    promptFragment: 'locked-off static camera, still and composed' },
    'push-in':  { label: 'Push-In',   promptFragment: 'slow push-in toward the subject, building intimacy/tension' },
    'pull-out': { label: 'Pull-Out',  promptFragment: 'slow pull-out away from the subject, revealing context, release' },
    'pan':      { label: 'Pan',       promptFragment: 'horizontal pan following the action' },
    'tilt':     { label: 'Tilt',      promptFragment: 'vertical tilt revealing scale or following movement' },
    'tracking': { label: 'Track',     promptFragment: 'tracking shot moving alongside the subject' },
    'dolly':    { label: 'Dolly',     promptFragment: 'smooth dolly move on a track' },
    'crane':    { label: 'Crane',     promptFragment: 'sweeping crane/jib move through space' },
    'handheld': { label: 'Handheld',  promptFragment: 'handheld camera, raw and immediate, subtle instability' },
    'whip-pan': { label: 'Whip-Pan',  promptFragment: 'fast whip-pan transition, kinetic energy' },
    'zoom':     { label: 'Zoom',      promptFragment: 'optical zoom, flattening or isolating the subject' },
};

/* ─── UI Options (for chip selectors) ─── */

export const CAMERA_ANGLE_OPTIONS = Object.entries(CAMERA_ANGLE_MAP)
    .filter(([id]) => id !== 'none')
    .map(([id, { label }]) => ({ value: id as CameraAngleId, label }));

export const MOVEMENT_OPTIONS = Object.entries(MOVEMENT_MAP)
    .map(([id, { label }]) => ({ value: id as MovementId, label }));


export const CAMERA_BODY_OPTIONS = Object.entries(CAMERA_BODY_MAP)
    .filter(([id]) => id !== 'none')
    .map(([id, { label }]) => ({ value: id as CameraBodyId, label }));

export const LENS_TYPE_OPTIONS = Object.entries(LENS_TYPE_MAP)
    .filter(([id]) => id !== 'none')
    .map(([id, { label }]) => ({ value: id as LensTypeId, label }));

export const FOCAL_LENGTH_OPTIONS = Object.entries(FOCAL_LENGTH_MAP)
    .filter(([id]) => id !== 'none')
    .map(([id, { label }]) => ({ value: id as FocalLengthId, label }));

export const APERTURE_OPTIONS = Object.entries(APERTURE_MAP)
    .filter(([id]) => id !== 'none')
    .map(([id, { label }]) => ({ value: id as ApertureId, label }));

/* ─── Provider-Aware Fragment Builders ─── */

/**
 * Build camera hardware DNA fragment (Bible-level: body + lens).
 * Different providers respond better to different phrasing.
 */
export function buildCameraHardwareFragment(
    cameraBody: CameraBodyId | undefined,
    lensType: LensTypeId | undefined,
    provider: ProviderDialect,
): string {
    const bodyData = cameraBody && cameraBody !== 'none' ? CAMERA_BODY_MAP[cameraBody] : null;
    const lensData = lensType && lensType !== 'none' ? LENS_TYPE_MAP[lensType] : null;

    if (!bodyData && !lensData) return '';

    const bodyFrag = bodyData?.promptFragment || '';
    const lensFrag = lensData?.promptFragment || '';

    switch (provider) {
        case 'openai':
            // DALL-E prefers natural language
            return [
                bodyFrag ? `The image looks like it was captured on a ${bodyFrag}` : '',
                lensFrag ? `using a ${lensFrag}` : '',
            ].filter(Boolean).join(', ');

        case 'comfyui':
            // ComfyUI benefits from weighted tokens
            return [
                bodyFrag ? `(${bodyFrag}:1.2)` : '',
                lensFrag ? `(${lensFrag}:1.1)` : '',
            ].filter(Boolean).join(', ');

        case 'kling':
        case 'ltx-video':
            // Video models — keep it brief, let motion params handle the rest
            return [bodyFrag, lensFrag].filter(Boolean).join(', ');

        default:
            // Flux, Replicate, Nano-Banana, SiliconFlow, Google — technical suffix
            return [
                bodyFrag ? `shot on a ${bodyFrag}` : '',
                lensFrag ? `with a ${lensFrag}` : '',
            ].filter(Boolean).join(', ');
    }
}

/**
 * Build per-shot optics fragment (ShotRow-level: focal + aperture).
 * Provider-aware formatting.
 */
export function buildOpticsFragment(
    focalLength: FocalLengthId | undefined,
    aperture: ApertureId | undefined,
    provider: ProviderDialect,
): string {
    const focalData = focalLength && focalLength !== 'none' ? FOCAL_LENGTH_MAP[focalLength] : null;
    const apertureData = aperture && aperture !== 'none' ? APERTURE_MAP[aperture] : null;

    if (!focalData && !apertureData) return '';

    const focalFrag = focalData?.perspective || '';
    const apertureFrag = apertureData?.depthOfField || '';

    switch (provider) {
        case 'openai':
            return [
                focalData ? `${focalData.label} focal length, ${focalFrag}` : '',
                apertureFrag,
            ].filter(Boolean).join(', ');

        case 'comfyui':
            return [
                focalData ? `(${focalData.label} lens:1.1), ${focalFrag}` : '',
                apertureData ? `(${apertureData.label}:1.1), ${apertureFrag}` : '',
            ].filter(Boolean).join(', ');

        case 'ltx-video':
            // Prose style for video models
            return [
                focalData ? `filmed at ${focalData.label} with ${focalFrag}` : '',
                apertureData ? `at ${apertureData.label} with ${apertureFrag}` : '',
            ].filter(Boolean).join(', ');

        default:
            return [
                focalData ? `${focalData.label}, ${focalFrag}` : '',
                apertureFrag,
            ].filter(Boolean).join(', ');
    }
}
