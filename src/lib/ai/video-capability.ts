/* The /api/generate-video body → the bridge CAPABILITY (moved out of the route so it is testable; a route file may
   export only Next's own names). owner GO 2026-11-14: a shot on its reference / video mode says so (`shotMode:
   'video-to-video'`) — sound + reference pictures without a source video still go to the reference mode, never to
   audio-to-video (which would drop the pictures). */
import type { VideoCapability } from './video-router';

export function capabilityOfBody(b: {
    sourceVideoBase64?: string; audioBase64?: string; extendVideoUrl?: string; shotMode?: string;
}, has: { keyframes: number; mid: boolean; end: boolean; image: boolean }): VideoCapability {
    if (b.sourceVideoBase64 || b.shotMode === 'video-to-video') return 'video-to-video';
    if (b.audioBase64) return 'audio-to-video';
    if (b.extendVideoUrl) return 'extend-video';
    if (has.keyframes >= 3) return 'keyframed-multi';
    if (has.mid && has.image) return 'keyframed-multi';
    if (has.end && has.image) return 'keyframed-start-end';
    if (has.image) return 'image-to-video';
    return 'text-to-video';
}
