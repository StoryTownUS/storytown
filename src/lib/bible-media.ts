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
import { addVersion, setActiveVersion } from '@/lib/bible-versions';

export interface PersistBibleImageMeta {
    /** The editor's recipe for this image (how it was made). */
    recipe?: unknown;
    /** True when the user PICKED an existing version — re-point only, never save a copy. */
    isSelection?: boolean;
    /** BIBLE CARD VERSIONS: what made it, shown on the version ("Generate", "Redo"…). Else the recipe's tool. */
    tool?: string;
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
                // BIBLE CARD VERSIONS: picking = going back to that version (addVersion only re-points a known key).
                pStore.updateBibleEntity(entityId, { imageUrl: newImageUrl, media: { ...(entity.media ?? {}), ...addVersion(entity, picked, Date.now()) } });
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
                pStore.updateBibleEntity(entityId, { imageUrl: newImageUrl, media: { ...(entity.media ?? {}), ...addVersion(entity, r, Date.now()) } });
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

        // ── 3. Update entity — imageRef points to the new versioned key = the card's next VERSION (bible-versions) ──
        pStore.updateBibleEntity(entityId, {
            imageUrl: blobUrl,
            media: {
                ...(entity.media ?? {}),
                ...addVersion(entity, newVersionKey, Date.now(), meta?.tool ?? recipe?.tool),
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

/** BIBLE CARD VERSIONS (owner 2026-11-26) — "go back": version `v` becomes the card's picture again. ONE action, two
 *  doors: the card's versions strip click AND the AD's setBiblePictureVersion. Nothing is deleted. Reads the project
 *  back by id; a picture that won't load changes nothing (loud). */
export async function setBibleCardVersion(entityId: string, v: number): Promise<{ ok: boolean; message: string; name?: string }> {
    const st = useProjectStore.getState();
    const e = st.project?.bibleEntities.find((x) => x.id === entityId);
    if (!e) return { ok: false, message: 'That Story Bible entry is not in this project.' };
    const r = setActiveVersion(e, v);
    if ('error' in r) return { ok: false, message: `${r.error} Nothing was changed.`, name: e.name };
    if (e.media?.imageRef === r.imageRef) return { ok: true, message: `${e.name}'s card picture is already v${v}.`, name: e.name };
    const { resolveMediaUrl } = await import('@/lib/media-url-cache');
    const url = await resolveMediaUrl(r.imageRef);
    if (!url) return { ok: false, message: `v${v} of ${e.name}'s picture didn't load (missing in this browser and the cloud). Nothing was changed.`, name: e.name };
    st.updateBibleEntity(entityId, { imageUrl: url, media: { ...(e.media ?? {}), ...r } });
    const back = useProjectStore.getState().project?.bibleEntities.find((x) => x.id === entityId)?.media?.imageRef;
    if (back !== r.imageRef) return { ok: false, message: `Tried to put v${v} back on ${e.name}, but the card still holds another picture.`, name: e.name };
    return { ok: true, message: `${e.name}'s card picture is v${v} again.`, name: e.name };
}
