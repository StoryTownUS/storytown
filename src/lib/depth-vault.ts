/**
 * depth-vault.ts — Job 46: the depth map's home in the media vault, NEXT TO the picture it belongs to.
 *
 * Key = `depth-map:sha256:<the picture file's fingerprint>` — the same fingerprint media-store keeps for every stored
 * picture (store-once), so it follows the FILE, not one name of it: every MediaKey that points at the same picture
 * finds the same depth map. Stored as a grey PNG (white = near), full picture size, with putMedia (IDB + cloud).
 * The key carries no project id on purpose → the Bin never adopts it as a "recovered image".
 *
 * For Muybridge later (separate card): `findDepthMapFor(pictureMediaKey)` → the depth map's key or null.
 */
import { fingerprintOf, getMedia, putMedia } from './media-store';
import { sha256Hex } from './media-dedupe';
import { depthMapKey } from './depth';

/** The depth map's key for a picture FILE fingerprint (sha-256 hex). */
export const depthMapKeyForHash = (sha256: string): string => depthMapKey(`sha256:${sha256}`);

/** The depth map's key for a picture blob (what the editor has open). */
export async function depthMapKeyForBlob(picture: Blob): Promise<string> {
    return depthMapKeyForHash(await sha256Hex(picture));
}

/** A stored picture's MediaKey → its depth map's key if one was saved, else null. Never throws for "not there". */
export async function findDepthMapFor(pictureMediaKey: string): Promise<string | null> {
    const h = await fingerprintOf(pictureMediaKey);
    if (!h) return null;
    const key = depthMapKeyForHash(h);
    return (await getMedia(key).catch(() => null)) ? key : null;
}

/** The saved depth-map PNG for `key`, or null. */
export async function loadDepthMap(key: string): Promise<Blob | null> {
    return getMedia(key);
}

/** Save (overwrite) the depth-map PNG. Loud: a failed write throws. */
export async function saveDepthMap(key: string, png: Blob): Promise<void> {
    if (png.type !== 'image/png') throw new Error(`Depth map must be a PNG (got ${png.type || 'no type'}).`);
    await putMedia(key, png);
}
