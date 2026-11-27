/* ═══════════════════════════════════════════════════════════════
   project-bible-adapter — BibleEntity[] ↔ ProductionBibles
   
   Reverse adapter: converts project-store BibleEntity[] back into
   the legacy ProductionBibles shape that BibleStudio, image-router,
   and agents consume.
   
   Direction: project-store.bibleEntities → ProductionBibles
   (reverse of what useBibleSync does)
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity } from '@/lib/schema';
import type {
    ProductionBibles,
    CharacterBible,
    LocationBible,
    ObjectBible,
    LocationAngle,
} from '@/lib/agents/types';

/**
 * Convert project-store BibleEntity[] into legacy ProductionBibles.
 * Used by BibleStudio to read from project-store instead of bible-store.
 */
export function bibleEntitiesToProductionBibles(
    entities: BibleEntity[],
    sourceConceptId: number = 0,
): ProductionBibles {
    const characters: CharacterBible[] = [];
    const locations: LocationBible[] = [];
    const objects: ObjectBible[] = [];

    for (const entity of entities) {
        switch (entity.type) {
            case 'character':
                characters.push(entityToCharacterBible(entity));
                break;
            case 'location':
                locations.push(entityToLocationBible(entity));
                break;
            case 'object':
                objects.push(entityToObjectBible(entity));
                break;
        }
    }

    return {
        characters,
        locations,
        objects,
        worldContext: {
            era: 'contemporary',
            region: 'unspecified',
            architecturalStyle: 'unspecified',
            colorPalette: 'natural tones',
            atmosphere: 'unspecified',
            season: 'unspecified',
        },
        extractedAt: Date.now(),
        sourceConceptId,
    };
}

/* ─── Entity → CharacterBible ─── */

function entityToCharacterBible(entity: BibleEntity): CharacterBible {
    // Parse physical description back into appearance fields.
    // Guard against non-string data (older/ingested shapes).
    const physDesc = typeof entity.physicalDescription === 'string' ? entity.physicalDescription : '';
    const parts = physDesc.split('; ');
    const hair = parts[0] || '';
    const distinguishing = parts[1] || '';

    return {
        id: entity.id,
        name: entity.name,
        imageUrl: entity.imageUrl,
        imageVariants: [],
        // the card's tier (unset = principal here; the Bible view shows the script's guess via castTierOf)
        role: entity.castTier === 'background' ? 'extra' : entity.castTier ?? 'principal',
        appearance: {
            raceOrSpecies: '',
            gender: entity.gender || 'Unspecified',
            hair,
            clothing: entity.wardrobe || '',
            age: entity.age || '',
            distinguishing,
        },
        personality: entity.description || '',
        psychologicalProfile: entity.psychologicalProfile,
        ...(entity.profile?.text?.trim() ? { profileText: entity.profile.text.trim() } : {}),
        firstAppearanceShotId: entity.shotIds?.[0] || '',
        shotIds: entity.shotIds || [],
        looks: entity.looks?.map(l => ({ id: l.id, name: l.name, imageUrl: l.imageUrl, imageRef: l.imageRef, description: l.description, sceneId: l.sceneId, wardrobe: l.wardrobe, makeup: l.makeup, hair: l.hair, emotional: l.emotional })),
    };
}

/* ─── Entity → LocationBible ─── */

function entityToLocationBible(entity: BibleEntity): LocationBible {
    // Parse atmosphere back into timeOfDay + weather
    const atmosphereStr = typeof entity.atmosphere === 'string' ? entity.atmosphere : '';
    const atmosphereParts = atmosphereStr.split(', ');
    const timeOfDay = atmosphereParts[0] || 'unspecified';
    const weather = atmosphereParts[1] || undefined;

    // Map zones back to LocationAngle[]
    const angles: LocationAngle[] = (entity.zones || []).map((z) => ({
        id: z.id,
        label: z.label,
        imageUrl: z.imageUrl,
        imageVariants: [],
        cameraPosition: z.description || '',
        framingType: 'wide' as const,
        spatialKeywords: [],
        canonicalView: z.isCanonical,
    }));

    // Parse description back into keyFeatures (was stored as comma-separated string).
    // Guard: `description` is not guaranteed to be a string (older/ingested data may
    // store an object or array) — only split when it's actually a string.
    const descriptionStr = typeof entity.description === 'string' ? entity.description : '';
    const keyFeatures = descriptionStr
        ? descriptionStr.split(',').map(s => s.trim()).filter(Boolean)
        : [];

    return {
        id: entity.id,
        name: entity.name,
        imageUrl: entity.imageUrl,
        imageVariants: [],
        angles,
        // ONLY the real kind word. The full description used to land here too, so the location card printed it
        // three times (header line, "Type" chip, the text) and old prompt paths repeated it. Owner 2026-10-30.
        environment: (['interior', 'exterior'].includes(descriptionStr.trim().toLowerCase()) ? descriptionStr.trim().toLowerCase() : 'mixed') as 'interior' | 'exterior' | 'mixed',
        timeOfDay,
        keyFeatures,
        weather,
        ...(entity.extras !== undefined ? { extras: entity.extras } : {}),
        shotIds: entity.shotIds || [],
        looks: entity.looks?.map(l => ({ id: l.id, name: l.name, imageUrl: l.imageUrl, imageRef: l.imageRef, description: l.description, sceneId: l.sceneId, wardrobe: l.wardrobe, makeup: l.makeup, hair: l.hair, emotional: l.emotional })),
        // Reference Photos (MediaKeys) — saved by bible-actions.updateLocation({ referenceImageUrls }).
        ...(entity.media?.locationRefs?.length
            ? { referenceImageUrls: [...entity.media.locationRefs], referenceImageUrl: entity.media.locationRefs[0] }
            : {}),
    };
}

/* ─── Entity → ObjectBible ─── */

function entityToObjectBible(entity: BibleEntity): ObjectBible {
    return {
        id: entity.id,
        name: entity.name,
        imageUrl: entity.imageUrl,
        imageVariants: [],
        description: entity.description || '',
        significance: entity.significance ?? '',
        visualDetails: entity.visualDetails ?? '',
        ...(entity.currentState !== undefined ? { currentState: entity.currentState } : {}),
        // The prop reference photo: a MediaKey (bible-actions.updateObject → media.referenceRef).
        ...(entity.media?.referenceRef ? { referenceImageUrl: entity.media.referenceRef } : {}),
        shotIds: entity.shotIds || [],
        looks: entity.looks?.map(l => ({ id: l.id, name: l.name, imageUrl: l.imageUrl, imageRef: l.imageRef, description: l.description, sceneId: l.sceneId, wardrobe: l.wardrobe, makeup: l.makeup, hair: l.hair, emotional: l.emotional })),
    };
}
