/* ═══════════════════════════════════════════════════════════════
   use-bible-view — Read-only derived view of Bible entities.
   
   Replaces all useBibleStore(s => s.productionBibles) reads.
   Derives the legacy ProductionBibles shape from project-store
   in real-time via the adapter. No sync bridge. No couriers.
   
   Usage:
     const bibles = useBibleView();
     const chars = useBibleCharacters();
     const locs  = useBibleLocations();
     const objs  = useBibleObjects();
   ═══════════════════════════════════════════════════════════════ */

import { useMemo } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { bibleEntitiesToProductionBibles } from '@/lib/project-bible-adapter';
import type { ProductionBibles, CharacterBible, LocationBible, ObjectBible } from '@/lib/agents/types';
import type { BibleEntity } from '@/lib/schema';

// Stable empty array references to prevent infinite re-renders
const EMPTY_ENTITIES: BibleEntity[] = [];
const EMPTY_CHARS: CharacterBible[] = [];
const EMPTY_LOCS: LocationBible[] = [];
const EMPTY_OBJS: ObjectBible[] = [];

/**
 * Full ProductionBibles derived from project-store.
 * Re-computes only when bibleEntities changes.
 */
export function useBibleView(): ProductionBibles | null {
    const entities = useProjectStore(s => s.project?.bibleEntities ?? EMPTY_ENTITIES);
    return useMemo(() => {
        if (entities.length === 0) return null;
        return bibleEntitiesToProductionBibles(entities);
    }, [entities]);
}

/**
 * Characters only — avoids recomputing locations/objects when only chars are needed.
 */
export function useBibleCharacters(): CharacterBible[] {
    const entities = useProjectStore(s => s.project?.bibleEntities ?? EMPTY_ENTITIES);
    return useMemo(() => {
        const chars = entities.filter(e => e.type === 'character');
        if (chars.length === 0) return EMPTY_CHARS;
        return bibleEntitiesToProductionBibles(chars).characters;
    }, [entities]);
}

/**
 * Locations only.
 */
export function useBibleLocations(): LocationBible[] {
    const entities = useProjectStore(s => s.project?.bibleEntities ?? EMPTY_ENTITIES);
    return useMemo(() => {
        const locs = entities.filter(e => e.type === 'location');
        if (locs.length === 0) return EMPTY_LOCS;
        return bibleEntitiesToProductionBibles(locs).locations;
    }, [entities]);
}

/**
 * Objects only.
 */
export function useBibleObjects(): ObjectBible[] {
    const entities = useProjectStore(s => s.project?.bibleEntities ?? EMPTY_ENTITIES);
    return useMemo(() => {
        const objs = entities.filter(e => e.type === 'object');
        if (objs.length === 0) return EMPTY_OBJS;
        return bibleEntitiesToProductionBibles(objs).objects;
    }, [entities]);
}
