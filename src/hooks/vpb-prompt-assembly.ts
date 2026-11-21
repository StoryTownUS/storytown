/* ─── Story Town — VPB Prompt Assembly ─── */
/* Pure prompt-building helpers — no React, no hooks */

import { ShotFraming, ShotAngle, FRAMING_SCALE, ANGLE_SCALE } from '@/lib/imageTypes';

/** Map framing + angle to prompt prefix text */
export function buildShotPrefix(framing: ShotFraming, angle: ShotAngle): string {
    const fStop = FRAMING_SCALE[Math.max(0, Math.min(framing, FRAMING_SCALE.length - 1))];
    const aStop = ANGLE_SCALE[Math.max(0, Math.min(angle, ANGLE_SCALE.length - 1))];
    return `${fStop.prompt}, ${aStop.prompt}`;
}

/**
 * Strip any language that would cause the AI to render text/typography into the image.
 * Removes: quoted speech ('...', "..."), phrases like "text reads", "sign saying", etc.
 */
export function sanitizeVisualText(prompt: string): string {
    return prompt
        .replace(/'[^']{2,80}'/g, '')
        .replace(/"[^"]{2,80}"/g, '')
        .replace(/\b(text (reads|saying|overlay|that says|on screen)|on[- ]screen text|lower third|title card|caption reads|subtitle reads|graphic reads|text:\s*[^,.]+)/gi, '')
        .replace(/,\s*,/g, ',')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/** Appended to every image prompt — hard instruction to never render text */
export const NO_TEXT_SUFFIX = ', no text overlays, no captions, no subtitles, no typography, no words, no letters, no signs with readable text, no on-screen graphics, pure photographic image only';

/** Timeout for a single image generation fetch call (90 seconds) */
export const GENERATION_TIMEOUT_MS = 180_000; // 180s — FLUX.2 Max can take 60-90s, Google composites can take 30-60s
/** Timeout for LOCAL (ComfyUI) generation. One GPU runs jobs serially — a video
 *  job ahead in the queue can hold an image job for minutes. Waiting is free. */
export const LOCAL_GENERATION_TIMEOUT_MS = 900_000; // 15 min — matches comfyui.ts poll cap
/** How long a shot can stay in 'generating' before the watchdog resets it.
 *  Must exceed the LONGEST fetch timeout so the AbortController fires first.
 *  Previous value (45_000) was killing the loading animation mid-flight while
 *  generation was still in progress — the image would arrive silently after. */
export const STUCK_WATCHDOG_MS = LOCAL_GENERATION_TIMEOUT_MS + 30_000; // always after fetch timeout
/** How often the watchdog interval checks for stuck shots (10 seconds) */
export const WATCHDOG_INTERVAL_MS = 10_000;

/** Direction descriptions for camera orbit regeneration */
export const ORBIT_DESCRIPTIONS: Record<string, string> = {
    'front': 'The camera faces the subjects head-on. SUBJECTS: We see their faces, expressions, and the fronts of their bodies clearly. They look toward the camera. SCENE: The environment behind them is visible as the background. Lighting is frontal.',
    'front-right': 'The camera has orbited 45° to the right. SUBJECTS: Three-quarter view — right cheeks and right shoulders closer to camera, left side of face receding. SCENE: The original background now shifts to the LEFT of frame. New spatial depth and environment elements are revealed on the RIGHT. Lighting that was frontal now comes from screen-left.',
    'right': 'The camera has orbited 90° to the right. SUBJECTS: Clean profile views — noses pointing left, jawlines visible, one ear showing. SCENE: The original background is now entirely on the LEFT of frame. The RIGHT side reveals what was previously hidden beside/behind the subjects. Lighting direction has rotated — key light now comes from screen-left or behind.',
    'behind-right': 'The camera has orbited 135° to the right, now behind and to the right. SUBJECTS: We see the backs of their right shoulders, the sides of their necks, their hair from behind. SCENE: The environment the subjects are FACING is now visible in the distance ahead of them. What was the background is now BEHIND the camera. Lighting comes from the front of the subjects, backlighting them from our perspective.',
    'behind': 'The camera is now BEHIND the subjects, 180° from the original position. SUBJECTS: We see the BACKS of their heads, their shoulder blades, the backs of their shirts. They face completely AWAY from camera. SCENE: The entire environment they are looking at is now the background — street, landscape, room ahead of them. Everything that was the original background is now behind the camera. Subjects are backlit — light wrapping around their edges.',
    'behind-left': 'The camera has orbited 135° to the left, now behind and to the left. SUBJECTS: We see the backs of their left shoulders, their hair from behind, their left ears. SCENE: The environment they face is visible ahead in the distance. The original background is behind the camera. Backlighting from the subjects\' perspective.',
    'left': 'The camera has orbited 90° to the left. SUBJECTS: Clean profile views — noses pointing right, jawlines visible. SCENE: The original background is now entirely on the RIGHT of frame. The LEFT side reveals previously hidden environment. Lighting direction has rotated — key light now comes from screen-right or behind.',
    'front-left': 'The camera has orbited 45° to the left. SUBJECTS: Three-quarter view — left cheeks and left shoulders closer to camera. SCENE: The original background shifts to the RIGHT of frame. New spatial depth revealed on the LEFT. Lighting that was frontal now comes from screen-right.',
};
