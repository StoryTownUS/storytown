/**
 * Shared mute state for Bin Quick Look video playback.
 * One mute setting for all videos in the preview session.
 */
let isMuted = true; // Default muted to avoid sudden audio

export function getGlobalMute(): boolean {
    return isMuted;
}

export function setGlobalMute(muted: boolean): void {
    isMuted = muted;
}
