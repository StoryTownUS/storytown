/* ═══════════════════════════════════════════════════════════════
   Story Town — Schema Adapters (Strangler Pattern)
   
   Bridge between old types (Shot, StoryScene, ProductionBibles)
   and new schema (ShotRow, Scene, BibleEntity).
   
   Usage:
     - legacyShotToShotRow(shot, sceneId)   → new ShotRow
     - legacySceneToScene(storyScene, order) → new Scene
     - legacyBibleToEntities(bibles)         → BibleEntity[]
   
   These adapters allow migrating one UI surface at a time.
   Once all consumers use the new schema, delete these adapters
   and the old types.
   ═══════════════════════════════════════════════════════════════ */

import type { Shot, StoryScene } from '@/lib/types';
import type { ProductionBibles, CharacterBible, LocationBible, ObjectBible } from '@/lib/agents/types';
import type { ShotRow, Scene, BibleEntity, ShotStatus, Movement, Framing, Composition } from '@/lib/schema';
import { createShotRow, createScene as newScene, createBibleEntity } from '@/lib/schema';

/* ─── Shot → ShotRow ─── */

/**
 * Convert a legacy Shot (67-field god object) to a clean ShotRow.
 * Drops engine transients, keeps user-facing data.
 */
export function legacyShotToShotRow(
    shot: Shot,
    sceneId: string,
    opts?: {
        sceneRevision?: number;
        characterIds?: string[];
        locationId?: string;
    },
): ShotRow {
    // Map legacy framing to parametric Framing
    const shotFraming = inferFraming(shot);
    
    return createShotRow(sceneId, shot.shotNumber, shot.action || shot.scriptText || '', {
        // Camera
        shotFraming,
        movement: shot.grammarLock?.movement as Movement | undefined,
        shotComposition: shot.grammarLock?.composition as Composition | undefined,
        grammarLock: shot.grammarLock,
        
        // Visual
        prompt: shot.visualPrompt || '',
        
        // Narrative (VPB-facing fields)
        beatLabel: shot.beatLabel,
        beatType: shot.beatType,
        scriptText: shot.scriptText,
        voiceover: shot.voiceover,
        subjectDescription: shot.subjectDescription,
        setting: shot.setting,
        emotion: shot.emotion,
        
        // Entity references
        characterIds: opts?.characterIds || [],
        locationId: opts?.locationId,
        
        // Status
        status: 'draft' as ShotStatus,
        source: 'auto',
        
        // Timing
        durationSeconds: shot.durationSeconds || 3,
        
        // Traceability
        basedOnSceneRevision: opts?.sceneRevision || 1,
        screenplaySyncStatus: 'synced',
        
        // Production extras
        sequence: shot.sequence as unknown[],
        sequenceDirection: shot.sequenceDirection,
        cinematography: shot.cinematography,
        zoneId: shot.zoneId,
        overrideZoneId: shot.overrideZoneId,
        lockZone: shot.lockZone,
        compositionMode: shot.compositionMode,
        performanceRequired: shot.performanceRequired,
        
        // Keep stable ID if it exists
        ...(shot.shotId ? { id: shot.shotId } : {}),
    });
}

/** Map legacy grammarLock.framing to parametric Framing */
function inferFraming(shot: Shot): Framing {
    const framing = shot.grammarLock?.framing?.toLowerCase() || '';
    
    if (framing.includes('wide') || framing.includes('establishing')) return 'WS';
    if (framing.includes('extreme') && framing.includes('close')) return 'ECU';
    if (framing.includes('close')) return 'CU';
    if (framing.includes('medium') && framing.includes('close')) return 'MCU';
    if (framing.includes('medium')) return 'MS';
    
    // Default based on beat type
    if (shot.beatType === 'hook' || shot.beatType === 'setup') return 'WS';
    if (shot.beatType === 'turn' || shot.beatType === 'resolution') return 'CU';
    
    return 'MCU'; // safe default
}

/* ─── StoryScene → Scene ─── */

/**
 * Convert a legacy StoryScene to a clean Scene.
 */
export function legacySceneToScene(
    storyScene: StoryScene,
    order: number,
    characterIdMap?: Map<string, string>, // legacy name → new entity ID
): Scene {
    const scene = newScene(
        `${storyScene.location} - ${storyScene.timeOfDay}`.toUpperCase(),
        order,
    );
    
    // Override with actual data
    scene.id = storyScene.id; // preserve original ID for traceability
    scene.location = storyScene.location;
    scene.timeOfDay = storyScene.timeOfDay;
    scene.dramaticPurpose = storyScene.dramaticPurpose;
    scene.emotionalTone = storyScene.emotionalTone;
    scene.color = storyScene.color;
    
    // Map character names to entity IDs if mapping provided
    if (characterIdMap) {
        scene.characterIds = storyScene.characters
            .map((name) => characterIdMap.get(name.toUpperCase()))
            .filter(Boolean) as string[];
    }
    
    return scene;
}

/* ─── ProductionBibles → BibleEntity[] ─── */

/**
 * Convert legacy ProductionBibles to flat BibleEntity array.
 * Returns a Map<legacyName, newEntityId> for cross-referencing.
 */
export function legacyBibleToEntities(
    bibles: ProductionBibles,
): { entities: BibleEntity[]; nameToId: Map<string, string> } {
    const entities: BibleEntity[] = [];
    const nameToId = new Map<string, string>();
    
    // Characters
    for (const char of bibles.characters || []) {
        const entity = characterToEntity(char);
        entities.push(entity);
        nameToId.set(char.name.toUpperCase(), entity.id);
    }
    
    // Locations
    for (const loc of bibles.locations || []) {
        const entity = locationToEntity(loc);
        entities.push(entity);
        nameToId.set(loc.name.toUpperCase(), entity.id);
    }
    
    // Objects
    for (const obj of bibles.objects || []) {
        const entity = objectToEntity(obj);
        entities.push(entity);
        nameToId.set(obj.name.toUpperCase(), entity.id);
    }
    
    return { entities, nameToId };
}

function characterToEntity(char: CharacterBible): BibleEntity {
    const desc = [
        char.appearance?.distinguishing,
        char.appearance?.hair,
        char.appearance?.clothing,
    ].filter(Boolean).join('. ');
    const entity = createBibleEntity('character', char.name, desc);
    // Preserve legacy ID if available
    if (char.id) entity.id = char.id;
    entity.imageUrl = char.imageUrl;
    entity.shotIds = char.shotIds || [];
    entity.age = char.appearance?.age;
    entity.physicalDescription = desc;
    entity.wardrobe = char.appearance?.clothing;
    return entity;
}

function locationToEntity(loc: LocationBible): BibleEntity {
    const desc = [loc.environment, loc.timeOfDay, ...(loc.keyFeatures || [])].filter(Boolean).join('. ');
    const entity = createBibleEntity('location', loc.name, desc);
    if (loc.id) entity.id = loc.id;
    entity.imageUrl = loc.imageUrl;
    entity.atmosphere = loc.weather;
    // Map angles → zones
    if (loc.angles?.length) {
        entity.zones = loc.angles.map((a) => ({
            id: a.id,
            label: a.label,
            description: a.cameraPosition || '',
            imageUrl: a.imageUrl,
            isCanonical: a.canonicalView,
        }));
    }
    return entity;
}

function objectToEntity(obj: ObjectBible): BibleEntity {
    const entity = createBibleEntity('object', obj.name, obj.description || obj.visualDetails || '');
    if (obj.id) entity.id = obj.id;
    entity.imageUrl = obj.imageUrl;
    entity.shotIds = obj.shotIds || [];
    return entity;
}

/* ─── ShotRow → Legacy Shot (for VPB/Muybridge backward compat) ─── */

/**
 * Convert a ShotRow to a full legacy Shot.
 * Used to feed VPB and Muybridge which still expect the Shot interface.
 * Once those components are refactored to read ShotRow directly, delete this.
 */
export function shotRowToLegacyShot(
    row: ShotRow,
    _characterNames?: Map<string, string>, // entity ID → display name
): Shot {
    return {
        // Identity
        shotId: row.id,
        shotNumber: row.order + 1, // ShotRow is 0-based, Shot is 1-based
        sceneId: row.sceneId,
        
        // Narrative
        beatLabel: row.beatLabel || row.action.slice(0, 40),
        beatType: row.beatType || 'body',
        scriptText: row.scriptText || row.action,
        voiceover: row.voiceover || '',
        action: row.action,
        subjectDescription: row.subjectDescription || row.action,
        setting: row.setting || '',
        emotion: row.emotion || '',
        visualPrompt: row.prompt,
        durationSeconds: row.durationSeconds,
        
        // Camera
        grammarLock: (row.grammarLock || (row.shotFraming || row.movement ? {
            framing: framingToLegacy(row.shotFraming),
            angle: 'eye-level',
            movement: row.movement,
            locked: true,
        } : undefined)) as Shot['grammarLock'],
        
        // Production extras
        sequence: row.sequence as any,
        sequenceDirection: row.sequenceDirection,
        cinematography: row.cinematography as any,
        zoneId: row.zoneId,
        overrideZoneId: row.overrideZoneId,
        lockZone: row.lockZone,
        compositionMode: row.compositionMode,
        performanceRequired: row.performanceRequired,
    };
}

/** Map parametric Framing → legacy grammarLock.framing string */
function framingToLegacy(framing?: Framing): string {
    switch (framing) {
        case 'WS': return 'wide';
        case 'MS': return 'medium';
        case 'MCU': return 'medium-close-up';
        case 'CU': return 'close-up';
        case 'ECU': return 'extreme-close-up';
        case 'EWS': return 'extreme-wide';
        case 'MST': return 'wide';
        case 'FS': return 'full';
        case 'MWS': return 'medium-wide';
        case 'BCU': case 'INS': return 'close-up';
        case 'MAC': return 'extreme-close-up';
        default: return 'medium';
    }
}

