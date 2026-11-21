/* ═══════════════════════════════════════════════════════════════
   deleteImage — erase ONE picture everywhere it lives, from wherever the user is looking at it.

   Alejandro, 2026-10-09: "I need to be able to delete that media right there."
   The editor only knows the image it shows (a URL), so we identify the picture by its
   CONTENT FINGERPRINT (sha256 of its bytes), the same id the Bin uses for "one file, stored once":
     · Bin items with that fingerprint                  → removed
     · Bible cards whose main image / takes show it     → that take removed (next take promoted)
     · their stored files                               → deleted (bytes go when nothing points at them)
   Identity by fingerprint/key, never by array position. Failures are LOUD (thrown).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { deleteMedia, getContentHash } from '@/lib/media-store';
import { sha256Hex } from '@/lib/media-dedupe';
import { getCachedMediaUrl, evictMediaUrl } from '@/lib/media-url-cache';

export interface DeleteImageResult { binItems: number; bibleTakes: number; files: number }

export async function deleteImage(url: string): Promise<DeleteImageResult> {
    const store = useProjectStore.getState();
    const project = store.project;
    if (!project) throw new Error('no project is open');

    const hash = await sha256Hex(await (await fetch(url)).blob());
    const keys = new Set<string>();
    let binItems = 0;
    let bibleTakes = 0;

    // A stored key "is this picture" if its fingerprint matches, or it is what the editor showed.
    const sameKey = async (key: string | undefined): Promise<boolean> => {
        if (!key) return false;
        if (getCachedMediaUrl(key) === url) return true;
        return (await getContentHash(key).catch(() => null)) === hash;
    };

    // 1 · Bin
    for (const a of project.binAssets ?? []) {
        if (a.contentHash === hash || await sameKey(a.mediaKey)) {
            keys.add(a.mediaKey);
            store.removeBinAsset(a.id);
            binItems++;
        }
    }

    // 2 · Bible cards: drop that take; if it was the main image, promote the newest remaining take.
    for (const e of project.bibleEntities) {
        const ref = e.media?.imageRef;
        const versions = e.media?.imageVersions ?? [];
        const keep: string[] = [];
        for (const v of versions) {
            if (await sameKey(v)) { keys.add(v); bibleTakes++; } else keep.push(v);
        }
        const mainGoes = await sameKey(ref) || (!ref && !!e.imageUrl && e.imageUrl === url);
        if (!mainGoes && keep.length === versions.length) continue;
        if (mainGoes && ref) { keys.add(ref); bibleTakes++; }
        const meta = (e.media?.imageVersionMeta ?? []).filter(m => keep.includes(m.ref));
        let imageRef = mainGoes ? undefined : ref;
        let imageUrl = mainGoes ? undefined : e.imageUrl;
        if (mainGoes && keep.length) {
            imageRef = keep.pop() as string;
            imageUrl = getCachedMediaUrl(imageRef);
        }
        store.updateBibleEntity(e.id, {
            imageUrl,
            media: { ...(e.media ?? {}), imageRef, imageVersions: keep, imageVersionMeta: meta.filter(m => m.ref !== imageRef) },
        });
    }

    // 3 · Stored files (ref-counted: the bytes go when the last name pointing at them goes)
    for (const k of keys) {
        await deleteMedia(k);
        evictMediaUrl(k);
    }
    return { binItems, bibleTakes, files: keys.size };
}
