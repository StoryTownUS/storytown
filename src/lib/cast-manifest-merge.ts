/* ─── Story Town — Cast Manifest → Bible Merge ─── */
/* Takes parsed CastEntry/LocationEntry from the screenplay LLM response
   and merges them into existing Bible characters/locations.
   RULE: Never overwrite user-written fields — only fill empty ones. */

import type { CastEntry, LocationEntry } from '@/lib/cast-manifest-parser';
import { useBibleStore } from '@/stores/bible-store';
import { entityNameKey } from '@/lib/entity-name-key';

/**
 * Merge cast manifest data into the bible store.
 * Only fills fields that are currently empty/default.
 * Call this after screenplay generation returns cast data.
 */
export function mergeCastManifestIntoBible(
    cast: CastEntry[],
    locations: LocationEntry[],
): { mergedChars: number; mergedLocs: number } {
    const store = useBibleStore.getState();
    const bibles = store.productionBibles;
    if (!bibles) return { mergedChars: 0, mergedLocs: 0 };

    let mergedChars = 0;
    let mergedLocs = 0;

    // ── Merge characters ──
    for (const entry of cast) {
        const want = entityNameKey('character', entry.name);   // ONE NAME RULE
        const match = bibles.characters.find((c) => entityNameKey('character', c.name) === want);
        if (!match) continue;

        const updates: Record<string, any> = {};
        const appearanceUpdates: Record<string, string> = {};
        let changed = false;

        // Only fill empty fields
        if (isEmpty(match.appearance?.raceOrSpecies) && entry.kind) {
            appearanceUpdates.raceOrSpecies = entry.kind;
            changed = true;
        }
        if (isEmpty(match.appearance?.gender) && entry.gender) {
            appearanceUpdates.gender = entry.gender;
            changed = true;
        }
        if (isEmpty(match.appearance?.age) && entry.age) {
            appearanceUpdates.age = entry.age;
            changed = true;
        }
        if (isEmpty(match.appearance?.hair) && entry.hair) {
            appearanceUpdates.hair = entry.hair;
            changed = true;
        }
        if (isEmpty(match.appearance?.distinguishing) && entry.distinguishing) {
            appearanceUpdates.distinguishing = entry.distinguishing;
            changed = true;
        }
        if (isEmpty(match.appearance?.clothing) && entry.clothing) {
            appearanceUpdates.clothing = entry.clothing;
            changed = true;
        }
        if (isEmpty(match.personality) && entry.traits) {
            updates.personality = entry.traits;
            changed = true;
        }
        if (isEmpty(match.psychologicalProfile) && entry.profile) {
            updates.psychologicalProfile = entry.profile;
            changed = true;
        }

        if (changed) {
            if (Object.keys(appearanceUpdates).length > 0) {
                updates.appearance = { ...match.appearance, ...appearanceUpdates };
            }
            store.updateCharacterBible(match.id, updates);
            mergedChars++;
        }
    }

    // ── Merge locations ──
    for (const entry of locations) {
        const match = bibles.locations.find(
            (l) => entityNameKey('location', l.name) === entityNameKey('location', entry.name)
        );
        if (!match) continue;

        const updates: Record<string, any> = {};
        let changed = false;

        if (isEmpty(match.timeOfDay) && entry.time) {
            updates.timeOfDay = entry.time;
            changed = true;
        }
        if (isEmpty(match.weather) && entry.weather) {
            updates.weather = entry.weather;
            changed = true;
        }
        if ((!match.keyFeatures || match.keyFeatures.length === 0) && entry.features) {
            updates.keyFeatures = entry.features.split(',').map((f: string) => f.trim()).filter(Boolean);
            changed = true;
        }
        if (isEmpty(match.extras) && entry.extras) {
            updates.extras = entry.extras;
            changed = true;
        }

        if (changed) {
            store.updateLocationBible(match.id, updates);
            mergedLocs++;
        }
    }

    if (mergedChars > 0 || mergedLocs > 0) {
        console.log(`[Cast Manifest] Merged: ${mergedChars} characters, ${mergedLocs} locations`);
    }

    return { mergedChars, mergedLocs };
}

/** Check if a string field is empty/default */
function isEmpty(val: string | undefined | null): boolean {
    if (!val) return true;
    const v = val.trim().toLowerCase();
    return v === '' || v === 'unspecified' || v === 'unknown';
}
