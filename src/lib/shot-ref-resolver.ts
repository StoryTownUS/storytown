/* ═══════════════════════════════════════════════════════════════
   shot-ref-resolver — Eagerly resolves Bible entity images onto ShotRows.
   
   The Tower principle: ShotRow carries its own resolved references.
   Generation reads shotRow.resolvedRefs — no store hunting.
   
   Three trigger points call this:
     1. Entity image changes  (updateBibleEntity with imageUrl)
     2. Entity binding changes (updateShotRow with characterIds/locationId)
     3. Project load           (cold boot IDB hydration)
   ═══════════════════════════════════════════════════════════════ */

import type { ShotRow, BibleEntity, ResolvedEntityRef } from '@/lib/schema';
import { MediaKey } from '@/lib/schema';

/** A cached ref's picture URL: its live URL, else (a saved project never holds a blob: URL) its mediaKey from the media store. */
export async function refImageUrl(r: Pick<ResolvedEntityRef, 'imageUrl' | 'mediaKey'>): Promise<string> {
    if (r.imageUrl) return r.imageUrl;
    if (!r.mediaKey) return '';
    const { resolveMediaUrl } = await import('@/lib/media-url-cache');
    return (await resolveMediaUrl(r.mediaKey)) ?? '';
}

/**
 * Build a ResolvedEntityRef from a BibleEntity.
 * Returns null if the entity has no image at all.
 */
function entityToRef(entity: BibleEntity, projectId: string): ResolvedEntityRef | null {
    if (!entity.imageUrl) return null;
    return {
        entityId: entity.id,
        name: entity.name,
        imageUrl: entity.imageUrl,
        mediaKey: MediaKey.bibleImage(projectId, entity.id),
    };
}

/**
 * Resolve a single ShotRow's entity bindings into resolvedRefs.
 * Reads characterIds, locationId, propIds from the shot,
 * looks up each entity, and caches the result on the ShotRow.
 * 
 * Returns the new resolvedRefs (caller writes to store).
 */
export function resolveShotRefs(
    shot: ShotRow,
    entities: BibleEntity[],
    projectId: string,
): ShotRow['resolvedRefs'] {
    const entityMap = new Map(entities.map(e => [e.id, e]));

    // Characters
    const characters: ResolvedEntityRef[] = [];
    for (const charId of (shot.characterIds || [])) {
        const entity = entityMap.get(charId);
        if (entity) {
            const ref = entityToRef(entity, projectId);
            if (ref) characters.push(ref);
        }
    }

    // Location
    const locations: ResolvedEntityRef[] = [];
    if (shot.locationId) {
        const entity = entityMap.get(shot.locationId);
        if (entity) {
            const ref = entityToRef(entity, projectId);
            if (ref) locations.push(ref);
        }
    }

    // Props/Objects
    const objects: ResolvedEntityRef[] = [];
    for (const propId of (shot.propIds || [])) {
        const entity = entityMap.get(propId);
        if (entity) {
            const ref = entityToRef(entity, projectId);
            if (ref) objects.push(ref);
        }
    }

    return { characters, locations, objects };
}

/** Every "@Name…" in the text, lower-cased (the ONE @mention scanner — the Storyboard's
 *  parseAndBindMentions and Muybridge's bible-mentions both read through it). */
export function mentionNames(text: string): string[] {
    const out: string[] = [];
    const mentionPattern = /@([A-Za-z][A-Za-z0-9_ -]*)/g;
    let match: RegExpExecArray | null;
    while ((match = mentionPattern.exec(text)) !== null) out.push(match[1].trim().toLowerCase());
    return out;
}

/** Does a scanned mention (lower-case, may run on into the next words) name this entry? */
export function mentionMatchesName(mention: string, nameLC: string): boolean {
    return mention === nameLC || mention.startsWith(nameLC) || nameLC.startsWith(mention);
}

/**
 * Auto-parse @mentions from shot text (subjectDescription, beatLabel, action)
 * and bind matching entities to the ShotRow's characterIds/locationId.
 * 
 * Returns updated entity ID arrays (caller writes to store).
 */
export function parseAndBindMentions(
    shot: ShotRow,
    entities: BibleEntity[],
): { characterIds: string[]; locationId?: string; propIds?: string[] } {
    const text = [shot.subjectDescription, shot.beatLabel, shot.action]
        .filter(Boolean)
        .join(' ');

    const mentionedNames = new Set(mentionNames(text));

    const characterIds = new Set(shot.characterIds || []);
    let locationId = shot.locationId;
    const propIds = new Set(shot.propIds || []);

    for (const entity of entities) {
        const nameLC = entity.name.toLowerCase();
        // Check if any @mention matches this entity
        const mentioned = [...mentionedNames].some(m => mentionMatchesName(m, nameLC));
        if (!mentioned) continue;

        switch (entity.type) {
            case 'character':
                characterIds.add(entity.id);
                break;
            case 'location':
                locationId = entity.id;
                break;
            case 'object':
                propIds.add(entity.id);
                break;
        }
    }

    return {
        characterIds: [...characterIds],
        locationId,
        propIds: propIds.size > 0 ? [...propIds] : undefined,
    };
}

/**
 * Full pipeline: parse @mentions → bind entities → resolve refs.
 * Called at generation time as the safety net.
 * Returns both the updated bindings and the resolved refs.
 */
export function parseBindAndResolve(
    shot: ShotRow,
    entities: BibleEntity[],
    projectId: string,
): { bindings: ReturnType<typeof parseAndBindMentions>; resolvedRefs: ShotRow['resolvedRefs'] } {
    const bindings = parseAndBindMentions(shot, entities);

    // Build a temporary shot with the new bindings for resolution
    const boundShot: ShotRow = {
        ...shot,
        characterIds: bindings.characterIds,
        locationId: bindings.locationId,
        propIds: bindings.propIds,
    };

    const resolvedRefs = resolveShotRefs(boundShot, entities, projectId);
    return { bindings, resolvedRefs };
}

/**
 * Resolve all ShotRows in a project. Called on cold boot.
 * For entities with mediaKeys but no valid imageUrl (blob revoked),
 * attempts to re-create from media-store.
 */
export async function resolveAllShotRefs(
    shotRows: ShotRow[],
    entities: BibleEntity[],
    projectId: string,
): Promise<Map<string, ShotRow['resolvedRefs']>> {
    // First: ensure all entities have their imageUrls populated from media-store
    // (blob: URLs from previous sessions are dead after refresh)
    await rehydrateEntityImages(entities, projectId);

    const results = new Map<string, ShotRow['resolvedRefs']>();

    for (const shot of shotRows) {
        // Auto-parse @mentions and resolve
        const { resolvedRefs } = parseBindAndResolve(shot, entities, projectId);
        results.set(shot.id, resolvedRefs);
    }

    const totalRefs = [...results.values()].reduce(
        (sum, r) => sum + (r?.characters.length || 0) + (r?.locations.length || 0) + (r?.objects.length || 0),
        0,
    );
    console.log(`[shot-ref-resolver] Resolved ${totalRefs} refs across ${results.size} shots`);

    return results;
}

/**
 * Re-hydrate entity imageUrls from media-store (IndexedDB).
 * Called on cold boot when blob: URLs from a previous session are dead.
 */
async function rehydrateEntityImages(
    entities: BibleEntity[],
    projectId: string,
): Promise<void> {
    try {
        const { getMedia } = await import('@/lib/media-store');
        const { getCachedMediaUrl, setCachedMediaUrl } = await import('@/lib/media-url-cache');

        let restored = 0;
        for (const entity of entities) {
            // Skip if already has a valid non-blob URL (http/data)
            if (entity.imageUrl && !entity.imageUrl.startsWith('blob:')) continue;
            // ponytail: a stored blob: URL is always stale (blob URLs die with their page),
            // so re-resolve from media-store. The HEAD probe that used to be here errored on
            // every entity — blob: URLs don't answer HEAD — and fell through regardless.

            const mediaKey = MediaKey.bibleImage(projectId, entity.id);

            // Check URL cache first
            const cached = getCachedMediaUrl(mediaKey);
            if (cached) {
                entity.imageUrl = cached;
                restored++;
                continue;
            }

            // Load from IndexedDB
            try {
                const blob = await getMedia(mediaKey);
                if (blob) {
                    const url = URL.createObjectURL(blob);
                    setCachedMediaUrl(mediaKey, url);
                    entity.imageUrl = url;
                    restored++;
                }
            } catch { /* non-critical */ }
        }

        if (restored > 0) {
            console.log(`[shot-ref-resolver] Re-hydrated ${restored} entity images from media-store`);
        }
    } catch {
        console.warn('[shot-ref-resolver] media-store not available for rehydration');
    }
}
