/* ═══════════════════════════════════════════════════════════════
   A scene's Story Bible LOCATION, found BY ID (moved out of location-sides.ts in t_673ac818 when the 4 side
   pictures were retired — these helpers were never about the sides).

     sceneLocationId     a scene's location id (its shots' location, else the same place name)
     plainPlaceName      "INT. CONCERT HALL - NIGHT" → "concert hall" (matching)
     locationIsOutside   EXT. → true
     isSavedPictureKey   a saved media key, never a passing web / blob / data address

   PURE: no React, no store, no network, no randomness. Same input = same answer.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity } from '@/lib/schema';
import { sceneSettingOf } from './compass';
import { foldNameChars } from '@/lib/entity-name-key';

/** A saved media key, never a passing web / blob / data address. */
export function isSavedPictureKey(key: string): boolean {
    return !!key && !/^(blob:|data:|https?:)/i.test(key);
}

/** Outside (EXT.) or inside, from the location's name. */
export function locationIsOutside(loc: Pick<BibleEntity, 'name'>): boolean {
    return sceneSettingOf(loc.name) === 'exterior';
}

/** "INT. CONCERT HALL - NIGHT" / "Concert Hall" → "concert hall" (for matching a scene to its location). */
export function plainPlaceName(name: string | null | undefined): string {
    return foldNameChars(String(name ?? ''))
        .replace(/^\s*(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\/E\.?|INT\.?|EXT\.?)\s+/i, '')
        .replace(/\s+[-–—]\s+[^-–—]*$/, '')
        .replace(/[.\s]+$/, '')
        .trim().toLowerCase();
}

/**
 * A scene's location id. First its shots' location (the one most shots name; a tie goes to the one named first
 * in the scene's shot order), else the Story Bible location with the same place name as the scene. null = none.
 */
export function sceneLocationId(
    scene: { id: string; location?: string; heading?: string },
    shotRows: readonly { sceneId: string; locationId?: string }[],
    entities: readonly Pick<BibleEntity, 'id' | 'type' | 'name'>[],
): string | null {
    const isLoc = (id: string) => entities.some((e) => e.id === id && e.type === 'location');
    const counts = new Map<string, number>();
    for (const r of shotRows) {
        if (r.sceneId !== scene.id || !r.locationId || !isLoc(r.locationId)) continue;
        counts.set(r.locationId, (counts.get(r.locationId) ?? 0) + 1);
    }
    let best: string | null = null;
    for (const [id, n] of counts) if (best === null || n > counts.get(best)!) best = id;
    if (best) return best;
    const want = plainPlaceName(scene.location) || plainPlaceName(scene.heading);
    if (!want) return null;
    return entities.find((e) => e.type === 'location' && plainPlaceName(e.name) === want)?.id ?? null;
}
