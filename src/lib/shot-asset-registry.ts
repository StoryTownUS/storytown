/* ─── Story Town — Shot Asset Registry ─── */
/* Collects accepted VPB assets into a structured registry for the NLE editor. */

import type { Shot } from '@/lib/types';

/** A single asset produced by the VPB pipeline */
export interface ShotAsset {
    shotId: string;
    shotIndex: number;
    shotLabel: string;
    imageUrl?: string;       // data URL from VPB image generation
    videoUrl?: string;       // data URL from VPB video generation
    duration: number;        // seconds
    accepted: boolean;
    // Future: version, upscaled, aiVideo
}

/**
 * Build a Shot Asset Registry from wizard store state.
 *
 * Reads the current shot list + VPB image/video states and returns
 * only the assets that have been generated (accepted or generated).
 */
export function buildShotAssetRegistry(
    shotList: Shot[],
    shotStates: Array<{ shotIndex: number; status: string; image?: { url: string } | null }>,
    videoStates: Array<{ shotIndex: number; status: string; videoUrl: string | null }>,
): ShotAsset[] {
    const result: ShotAsset[] = [];

    for (let i = 0; i < shotList.length; i++) {
        const shot = shotList[i];
        const imgState = shotStates[i];
        const vidState = videoStates[i];

        // Only include shots with generated or approved images
        if (!imgState?.image?.url) continue;

        result.push({
            shotId: `shot-${i}`,
            shotIndex: i,
            shotLabel: `Shot ${shot.shotNumber} — ${shot.beatLabel || shot.action || 'untitled'}`,
            imageUrl: imgState.image.url,
            videoUrl: vidState?.videoUrl || undefined,
            duration: shot.durationSeconds || 3,
            accepted: imgState.status === 'approved',
        });
    }

    return result;
}

/**
 * Convert a data URL to a File object for the editor's media system.
 */
export function dataUrlToFile(dataUrl: string, filename: string): File {
    const [header, base64] = dataUrl.split(',');
    const mimeMatch = header.match(/data:([^;]+)/);
    const mime = mimeMatch?.[1] || 'image/png';
    const ext = mime.includes('video') ? 'mp4' : mime.includes('png') ? 'png' : 'jpg';

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }

    return new File([bytes], `${filename}.${ext}`, { type: mime });
}
