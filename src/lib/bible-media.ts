/* ═══════════════════════════════════════════════════════════════
   bible-media — the ONE place a Bible entity image is saved.

   #70 (Disease #1, ephemeral-as-durable): a generated Bible image must land in the media
   vault under the MediaKey grammar — NEVER survive only as a document-lifetime blob: URL.

   Single source (2026-10-08): BibleStudio used to carry its own copy of this logic, and the two
   drifted (one learned "picking a version is not a new image", the other didn't). Every Bible
   image write — BibleStudio (generate / batch / image editor) and VisualBiblePanel (auto-roll,
   re-roll) — goes through persistBibleImage below. Do not add a second copy.

   Storage is content-addressed underneath (media-store), so the same picture is stored once even
   when it is saved again; this helper only manages which take is the main image.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { putMediaToBin } from '@/lib/bin-media';
import { setCachedMediaUrl, getCachedMediaUrl } from '@/lib/media-url-cache';
import { MediaKey } from '@/lib/schema';
import { isImageRecipe, recipeLine } from '@/lib/image-recipe';
import { appToast } from '@/hooks/use-app-toast';

export interface PersistBibleImageMeta {
    /** The editor's recipe for this image (how it was made). */
    recipe?: unknown;
    /** True when the user PICKED an existing version — re-point only, never save a copy. */
    isSelection?: boolean;
}

/** Returns true when the image was durably saved (or re-pointed) and the entity updated.
 *  Returns false on ANY failure, and shows a loud error (#70B: never a silent blank card). */
export async function persistBibleImage(
    entityType: string,
    entityId: string,
    newImageUrl: string,
    meta?: PersistBibleImageMeta,
): Promise<boolean> {
    try {
        const pStore = useProjectStore.getState();
        const projectId = pStore.project?.id;
        if (!projectId) throw new Error('no project is open');

        const entity = pStore.project?.bibleEntities.find(e => e.id === entityId);
        // #70 §4 identity-by-id: if the id doesn't resolve, surface it — don't swallow.
        if (!entity) throw new Error(`no Bible card with id "${entityId}" (${entityType})`);

        // ── 0. "Pick this version" on an EXISTING take: just re-point the main image. ──
        if (meta?.isSelection) {
            const all = [...(entity.media?.imageVersions ?? []), ...(entity.media?.imageRef ? [entity.media.imageRef] : [])];
            const picked = all.find(r => getCachedMediaUrl(r) === newImageUrl);
            if (picked) {
                if (picked === entity.media?.imageRef) return true;
                const versions = (entity.media?.imageVersions ?? []).filter(r => r !== picked);
                if (entity.media?.imageRef) versions.push(entity.media.imageRef);
                pStore.updateBibleEntity(entityId, {
                    imageUrl: newImageUrl,
                    media: { ...(entity.media ?? {}), imageRef: picked, imageVersions: versions },
                });
                return true;
            }
            // Not a known take (a fresh result picked before its save finished) → save it below.
        }

        // ── 0b. Same picture already on this card? Re-point, never add a version. ──
        // (dogfood 2026-10-09: picking an earlier take whose cached url had changed fell through to a
        // fresh save — same bytes, new key, +1 "version" each time; Nous reached 19 identical takes.)
        const blob = await fetch(newImageUrl).then(r => r.blob());
        {
            const { sha256Hex } = await import('@/lib/media-dedupe');
            const { fingerprintOf: getContentHash } = await import('@/lib/media-store');
            const newHash = await sha256Hex(blob);
            const curRef = entity.media?.imageRef;
            if (curRef && (await getContentHash(curRef)) === newHash) return true;
            for (const r of entity.media?.imageVersions ?? []) {
                if ((await getContentHash(r)) !== newHash) continue;
                const versions = (entity.media?.imageVersions ?? []).filter(v => v !== r);
                if (curRef) versions.push(curRef);
                pStore.updateBibleEntity(entityId, { imageUrl: newImageUrl, media: { ...(entity.media ?? {}), imageRef: r, imageVersions: versions } });
                return true;
            }
        }

        // ── 1. Push the CURRENT imageRef into version history (no blob copy) ──
        const prevVersions = entity.media?.imageVersions ?? [];
        const prevMeta = entity.media?.imageVersionMeta ?? [];
        let updatedVersions = prevVersions;
        let updatedMeta = prevMeta;
        if (entity.media?.imageRef) {
            updatedVersions = [...prevVersions, entity.media.imageRef];
            updatedMeta = [...prevMeta, {
                ref: entity.media.imageRef,
                generatedAt: entity.updatedAt || Date.now(),
                provider: undefined,
                label: `Take ${String.fromCharCode(65 + prevVersions.length)}`, // A, B, C…
            }];
        }

        // ── 2. Save the NEW image under its own versioned key ──
        // timestamp + UUID suffix prevents collisions during batch generation.
        const takeId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        const newVersionKey = MediaKey.bibleImageVersion(projectId, entityId, takeId);
        const recipe = isImageRecipe(meta?.recipe) ? meta?.recipe : undefined;
        await putMediaToBin(blob, {
            mediaKey: newVersionKey,
            type: 'bible',
            label: `${entity.name || entityType} — Take ${String.fromCharCode(65 + updatedVersions.length)}`,
            entityId,
            tags: [entity.name?.trim().toLowerCase(), 'main'].filter(Boolean) as string[],
            ...(recipe ? { lineage: { recipe: { tool: recipe.tool, params: recipe as unknown as Record<string, unknown>, engine: recipe.providerId || 'unknown', timestamp: recipe.createdAt }, recipeLine: recipeLine(recipe) } } : {}),
        });
        const blobUrl = URL.createObjectURL(blob);
        setCachedMediaUrl(newVersionKey, blobUrl);

        // ── 3. Update entity — imageRef points to the new versioned key ──
        pStore.updateBibleEntity(entityId, {
            imageUrl: blobUrl,
            media: {
                ...(entity.media ?? {}),
                imageRef: newVersionKey,
                imageVersions: updatedVersions,
                imageVersionMeta: updatedMeta,
            },
        });
        return true;
    } catch (e) {
        appToast.error("Couldn't save this image to the Bin", e instanceof Error ? e.message : String(e), 'Bible');
        return false;
    }
}
