import { create } from 'zustand';
import type { ProductionBibles, CharacterBible, LocationBible, LocationAngle, ObjectBible } from '@/lib/agents/types';
import type { VisualStyle } from '@/lib/imageTypes';
import { DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
import { normalizeCharacterName } from '@/lib/screenplay-utils';
import { entityNameKey } from '@/lib/entity-name-key';
import { useProjectStore } from '@/stores/project-store';
import { recordBibleDelete } from '@/lib/undo/bible-undo';
import { bibleEntitiesToProductionBibles } from '@/lib/project-bible-adapter';

// ─── Archived storyboard images (preserved on rebuild) ───

export interface ArchivedShotImage {
    shotLabel: string;       // "Shot 1 — Action Beat"
    imageUrl: string;        // data URI or blob URL
    beatType: string;        // "action-beat", "arrival", etc.
    archivedAt: number;      // Date.now()
    batchId: string;         // groups images from the same rebuild
}

// ─── Ghost name filter — prevents pronouns from becoming characters ───

const GHOST_NAMES = new Set([
    'he', 'she', 'they', 'it', 'him', 'her', 'them',
    'the man', 'the woman', 'the boy', 'the girl',
    'man', 'woman', 'boy', 'girl',
    'narrator', 'voice', 'v.o.',
]);

// ─── Sanitize characters: filter ghosts, normalize names, deduplicate ───

function sanitizeCharacters(characters: CharacterBible[]): CharacterBible[] {
    const seen = new Map<string, CharacterBible>();
    for (const char of characters) {
        // Filter out ghost names (pronouns, generic descriptors)
        if (GHOST_NAMES.has(char.name.toLowerCase().trim())) continue;

        const clean = normalizeCharacterName(char.name) || char.name;
        const key = entityNameKey('character', clean);   // ONE NAME RULE
        if (!seen.has(key)) {
            seen.set(key, { ...char, name: clean });
        } else {
            // Merge: keep the one with an image, combine shotIds
            const existing = seen.get(key)!;
            if (!existing.imageUrl && char.imageUrl) {
                seen.set(key, { ...char, name: clean, shotIds: [...new Set([...(existing.shotIds || []), ...(char.shotIds || [])])] });
            } else {
                existing.shotIds = [...new Set([...(existing.shotIds || []), ...(char.shotIds || [])])];
            }
        }
    }
    return Array.from(seen.values());
}

// ─── State ───

interface BibleState {
    productionBibles: ProductionBibles | null;
    isExtractingBibles: boolean;
    visualStyle: VisualStyle;
    archivedShots: ArchivedShotImage[];
    /** Global flag: true when any Bible input/textarea has focus.
     *  Canvas keyboard systems and Slate editor should yield when true. */
    isInputFocused: boolean;
}

interface BibleActions {
    setProductionBibles: (bibles: ProductionBibles | null) => void;
    setIsExtractingBibles: (extracting: boolean) => void;
    setVisualStyle: (style: VisualStyle) => void;
    setIsInputFocused: (focused: boolean) => void;
    addCharacterBible: (char: CharacterBible) => void;
    addLocationBible: (loc: LocationBible) => void;
    addObjectBible: (obj: ObjectBible) => void;
    removeCharacterBible: (charId: string) => void;
    removeLocationBible: (locId: string) => void;
    removeObjectBible: (objId: string) => void;
    updateCharacterBible: (charId: string, updates: Partial<CharacterBible>) => void;
    updateLocationBible: (locId: string, updates: Partial<LocationBible>) => void;
    updateObjectBible: (objId: string, updates: Partial<ObjectBible>) => void;
    // Zone CRUD — location visual zone library
    addLocationZone: (locId: string, zone: LocationAngle) => void;
    updateLocationZone: (locId: string, zoneId: string, updates: Partial<LocationAngle>) => void;
    removeLocationZone: (locId: string, zoneId: string) => void;
    setCanonicalZone: (locId: string, zoneId: string) => void;
    archiveStoryboardImages: (images: ArchivedShotImage[]) => void;
    clearArchivedShots: () => void;
    reorderEntity: (type: 'character' | 'location' | 'object', id: string, direction: 'up' | 'down') => void;
    resetBibles: () => void;
    /** Hydrate from project-store bibleEntities (called by subscription) */
    _hydrateFromProjectStore: () => void;
}

export type BibleStore = BibleState & BibleActions;

// ─── Default Bible Scaffold ───

const emptyBibles = (sourceConceptId: number): ProductionBibles => ({
    characters: [],
    locations: [],
    objects: [],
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
});

// ─── Store ───

export const useBibleStore = create<BibleStore>()((set, get) => ({
    productionBibles: null,
    isExtractingBibles: false,
    visualStyle: { ...DEFAULT_VISUAL_STYLE },
    archivedShots: [],
    isInputFocused: false,

    setProductionBibles: (bibles) => set({
        productionBibles: bibles ? {
            ...bibles,
            characters: sanitizeCharacters(bibles.characters || []),
        } : null,
    }),
    setIsExtractingBibles: (extracting) => set({ isExtractingBibles: extracting }),
    setVisualStyle: (style) => set({ visualStyle: style }),
    setIsInputFocused: (focused) => set({ isInputFocused: focused }),

    addCharacterBible: (char) => {
        // Write-through to projectStore (source of truth)
        const pStore = useProjectStore.getState();
        if (pStore.project) {
            const existing = pStore.project.bibleEntities.find(e => e.id === char.id);
            if (!existing) {
                pStore.addBibleEntity('character', char.name, char.personality || '', {
                    id: char.id,
                    imageUrl: char.imageUrl,
                    shotIds: char.shotIds || [],
                    age: char.appearance?.age,
                    gender: char.appearance?.gender,
                    physicalDescription: [char.appearance?.hair, char.appearance?.distinguishing].filter(Boolean).join('; '),
                    wardrobe: char.appearance?.clothing,
                    psychologicalProfile: char.psychologicalProfile,
                });
            }
        }
        set((state) => ({
            productionBibles: {
                ...(state.productionBibles || emptyBibles(0)),
                characters: [...(state.productionBibles?.characters || []), char],
            },
        }));
    },

    addLocationBible: (loc) => {
        const pStore = useProjectStore.getState();
        if (pStore.project) {
            const existing = pStore.project.bibleEntities.find(e => e.id === loc.id);
            if (!existing) {
                pStore.addBibleEntity('location', loc.name, loc.environment || '', {
                    id: loc.id,
                    imageUrl: loc.imageUrl,
                    shotIds: loc.shotIds || [],
                    atmosphere: loc.weather ? `${loc.timeOfDay}, ${loc.weather}` : loc.timeOfDay,
                });
            }
        }
        set((state) => ({
            productionBibles: {
                ...(state.productionBibles || emptyBibles(0)),
                locations: [...(state.productionBibles?.locations || []), loc],
            },
        }));
    },

    addObjectBible: (obj) => {
        const pStore = useProjectStore.getState();
        if (pStore.project) {
            const existing = pStore.project.bibleEntities.find(e => e.id === obj.id);
            if (!existing) {
                pStore.addBibleEntity('object', obj.name, obj.description, {
                    id: obj.id,
                    imageUrl: obj.imageUrl,
                    shotIds: obj.shotIds || [],
                });
            }
        }
        set((state) => ({
            productionBibles: {
                ...(state.productionBibles || emptyBibles(0)),
                objects: [...(state.productionBibles?.objects || []), obj],
            },
        }));
    },

    removeCharacterBible: (charId) => {
        recordBibleDelete(charId); // one Ctrl+Z brings it back (no-op inside an AD step)
        useProjectStore.getState().deleteBibleEntity(charId);
        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    characters: state.productionBibles.characters.filter((c) => c.id !== charId),
                },
            };
        });
    },

    removeLocationBible: (locId) => {
        recordBibleDelete(locId); // one Ctrl+Z brings it back (no-op inside an AD step)
        useProjectStore.getState().deleteBibleEntity(locId);
        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    locations: state.productionBibles.locations.filter((l) => l.id !== locId),
                },
            };
        });
    },

    removeObjectBible: (objId) => {
        recordBibleDelete(objId); // one Ctrl+Z brings it back (no-op inside an AD step)
        useProjectStore.getState().deleteBibleEntity(objId);
        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    objects: (state.productionBibles.objects || []).filter((o) => o.id !== objId),
                },
            };
        });
    },

    updateCharacterBible: (charId, updates) => {
        // Write-through: update projectStore entity
        const pStore = useProjectStore.getState();
        const updatePayload: Record<string, any> = {};
        if (updates.name !== undefined) updatePayload.name = updates.name;
        if (updates.personality !== undefined) updatePayload.description = updates.personality;
        if (updates.imageUrl !== undefined) updatePayload.imageUrl = updates.imageUrl;
        if (updates.psychologicalProfile !== undefined) updatePayload.psychologicalProfile = updates.psychologicalProfile;
        if (updates.appearance) {
            if (updates.appearance.gender !== undefined) updatePayload.gender = updates.appearance.gender;
            if (updates.appearance.age !== undefined) updatePayload.age = updates.appearance.age;
            if (updates.appearance.clothing !== undefined) updatePayload.wardrobe = updates.appearance.clothing;
            const physParts = [updates.appearance.hair, updates.appearance.distinguishing].filter(Boolean);
            if (physParts.length > 0) updatePayload.physicalDescription = physParts.join('; ');
        }
        if (updates.shotIds !== undefined) updatePayload.shotIds = updates.shotIds;
        // Looks live on the schema BibleEntity — persist them through the write-through,
        // otherwise the projectStore→bibleStore rehydrate cycle drops them (only "Main" survives).
        if (updates.looks !== undefined) updatePayload.looks = updates.looks;
        if (Object.keys(updatePayload).length > 0) pStore.updateBibleEntity(charId, updatePayload);

        // ── Emit character_edit DecisionEvent ──
        try {
            const { useDecisionStore } = require('@/stores/decision-store');
            const projectId = pStore.project?.id;
            if (projectId) {
                useDecisionStore.getState().emitEvent({
                    eventType: 'character_edit' as const,
                    projectId,
                    userResponseType: 'modify' as const,
                    context: { characterId: charId, phase: 'design' as const, pageContext: 'bible' },
                    intent: { source: 'manual' as const, text: updates.name || charId },
                });
            }
        } catch { /* non-critical */ }

        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    characters: state.productionBibles.characters.map((c) =>
                        c.id === charId ? { ...c, ...updates } : c
                    ),
                },
            };
        });
    },

    updateLocationBible: (locId, updates) => {
        const pStore = useProjectStore.getState();
        const updatePayload: Record<string, any> = {};
        if (updates.name !== undefined) updatePayload.name = updates.name;
        if (updates.imageUrl !== undefined) updatePayload.imageUrl = updates.imageUrl;
        if (updates.timeOfDay !== undefined || updates.weather !== undefined) {
            const loc = get().productionBibles?.locations.find(l => l.id === locId);
            const tod = updates.timeOfDay ?? loc?.timeOfDay ?? '';
            const w = updates.weather ?? loc?.weather;
            updatePayload.atmosphere = w ? `${tod}, ${w}` : tod;
        }
        if (updates.keyFeatures !== undefined) updatePayload.description = updates.keyFeatures.join(', ');
        if (updates.extras !== undefined) updatePayload.extras = updates.extras; // same field as bible-actions.updateLocation
        if (updates.shotIds !== undefined) updatePayload.shotIds = updates.shotIds;
        if (updates.referenceImageUrls !== undefined) {
            const ent = pStore.project?.bibleEntities.find((e) => e.id === locId);
            updatePayload.media = { ...(ent?.media ?? {}), locationRefs: updates.referenceImageUrls.slice(0, 5) };
        }
        // Persist looks (location state-changes) durably — see updateCharacterBible note.
        if (updates.looks !== undefined) updatePayload.looks = updates.looks;
        if (updates.angles !== undefined) {
            updatePayload.zones = updates.angles.map(a => ({
                id: a.id, label: a.label, description: a.cameraPosition,
                imageUrl: a.imageUrl, isCanonical: a.canonicalView,
            }));
        }
        if (Object.keys(updatePayload).length > 0) pStore.updateBibleEntity(locId, updatePayload);

        // ── Emit location_edit DecisionEvent ──
        try {
            const { useDecisionStore } = require('@/stores/decision-store');
            const projectId = pStore.project?.id;
            if (projectId) {
                useDecisionStore.getState().emitEvent({
                    eventType: 'location_edit' as const,
                    projectId,
                    userResponseType: 'modify' as const,
                    context: { locationId: locId, phase: 'design' as const, pageContext: 'bible' },
                    intent: { source: 'manual' as const, text: updates.name || locId },
                });
            }
        } catch { /* non-critical */ }

        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    locations: state.productionBibles.locations.map((l) =>
                        l.id === locId ? { ...l, ...updates } : l
                    ),
                },
            };
        });
    },

    updateObjectBible: (objId, updates) => {
        const pStore = useProjectStore.getState();
        const updatePayload: Record<string, any> = {};
        if (updates.name !== undefined) updatePayload.name = updates.name;
        if (updates.description !== undefined) updatePayload.description = updates.description;
        if (updates.imageUrl !== undefined) updatePayload.imageUrl = updates.imageUrl;
        if (updates.shotIds !== undefined) updatePayload.shotIds = updates.shotIds;
        // Same fields as bible-actions.updateObject (bible-durable-fix 2026-11-26 — VisualBiblePanel's boxes vanished too).
        if (updates.visualDetails !== undefined) updatePayload.visualDetails = updates.visualDetails;
        if (updates.significance !== undefined) updatePayload.significance = updates.significance;
        if (updates.currentState !== undefined) updatePayload.currentState = updates.currentState;
        if (Object.keys(updatePayload).length > 0) pStore.updateBibleEntity(objId, updatePayload);

        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    objects: (state.productionBibles.objects || []).map((o) =>
                        o.id === objId ? { ...o, ...updates } : o
                    ),
                },
            };
        });
    },

    archiveStoryboardImages: (images) =>
        set((state) => ({
            archivedShots: [...state.archivedShots, ...images],
        })),

    clearArchivedShots: () => set({ archivedShots: [] }),

    reorderEntity: (type, id, direction) => {
        set((state) => {
            if (!state.productionBibles) return state;
            const pb = state.productionBibles;
            const move = <T extends { id: string }>(arr: T[]): T[] => {
                const fromIdx = arr.findIndex(e => e.id === id);
                if (fromIdx < 0) return arr;
                const toIdx = direction === 'up' ? fromIdx - 1 : fromIdx + 1;
                if (toIdx < 0 || toIdx >= arr.length) return arr;
                const copy = [...arr];
                const [item] = copy.splice(fromIdx, 1);
                copy.splice(toIdx, 0, item);
                return copy;
            };
            if (type === 'character') return { productionBibles: { ...pb, characters: move(pb.characters) } };
            if (type === 'location') return { productionBibles: { ...pb, locations: move(pb.locations) } };
            return { productionBibles: { ...pb, objects: move(pb.objects || []) } };
        });
    },

    resetBibles: () => set({ productionBibles: null, isExtractingBibles: false, archivedShots: [] }),

    /** Hydrate productionBibles from projectStore bibleEntities */
    _hydrateFromProjectStore: () => {
        const pStore = useProjectStore.getState();
        const entities = pStore.project?.bibleEntities;
        if (!entities || entities.length === 0) return;
        const bibles = bibleEntitiesToProductionBibles(entities);
        // Only update if content actually changed (avoid infinite loops)
        const current = get().productionBibles;
        if (current && 
            current.characters.length === bibles.characters.length &&
            current.locations.length === bibles.locations.length &&
            (current.objects || []).length === (bibles.objects || []).length) {
            // Quick check: compare IDs AND imageUrl presence for a lightweight diff
            const curCharSig = current.characters.map(c => `${c.id}:${!!c.imageUrl}`).join(',');
            const newCharSig = bibles.characters.map(c => `${c.id}:${!!c.imageUrl}`).join(',');
            const curLocSig = current.locations.map(l => `${l.id}:${!!l.imageUrl}`).join(',');
            const newLocSig = bibles.locations.map(l => `${l.id}:${!!l.imageUrl}`).join(',');
            if (curCharSig === newCharSig && curLocSig === newLocSig) return;
        }
        set({ productionBibles: { ...bibles, characters: sanitizeCharacters(bibles.characters) } });
        console.log('[bible-store] ↑ Hydrated from projectStore:', { chars: bibles.characters.length, locs: bibles.locations.length });
    },

    // ─── Zone CRUD (write-through to projectStore) ───

    addLocationZone: (locId, zone) => {
        useProjectStore.getState().addLocationZone(locId, {
            label: zone.label,
            description: zone.cameraPosition || '',
            imageUrl: zone.imageUrl,
            isCanonical: zone.canonicalView,
        });
        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    locations: state.productionBibles.locations.map((l) =>
                        l.id === locId
                            ? { ...l, angles: [...(l.angles || []), zone] }
                            : l
                    ),
                },
            };
        });
    },

    updateLocationZone: (locId, zoneId, updates) => {
        useProjectStore.getState().updateLocationZone(locId, zoneId, updates);
        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    locations: state.productionBibles.locations.map((l) =>
                        l.id === locId
                            ? {
                                  ...l,
                                  angles: (l.angles || []).map((a) =>
                                      a.id === zoneId ? { ...a, ...updates } : a
                                  ),
                              }
                            : l
                    ),
                },
            };
        });
    },

    removeLocationZone: (locId, zoneId) => {
        useProjectStore.getState().removeLocationZone(locId, zoneId);
        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    locations: state.productionBibles.locations.map((l) =>
                        l.id === locId
                            ? { ...l, angles: (l.angles || []).filter((a) => a.id !== zoneId) }
                            : l
                    ),
                },
            };
        });
    },

    setCanonicalZone: (locId, zoneId) => {
        // Project store doesn't have a direct setCanonicalZone — update via zones
        const pStore = useProjectStore.getState();
        const entity = pStore.project?.bibleEntities.find(e => e.id === locId);
        if (entity?.zones) {
            const updatedZones = entity.zones.map(z => ({ ...z, isCanonical: z.id === zoneId }));
            pStore.updateBibleEntity(locId, { zones: updatedZones });
        }
        set((state) => {
            if (!state.productionBibles) return state;
            return {
                productionBibles: {
                    ...state.productionBibles,
                    locations: state.productionBibles.locations.map((l) =>
                        l.id === locId
                            ? {
                                  ...l,
                                  angles: (l.angles || []).map((a) => ({
                                      ...a,
                                      canonicalView: a.id === zoneId,
                                  })),
                              }
                            : l
                    ),
                },
            };
        });
    },
}));

/* ═══════════════════════════════════════════════════════════════
   Auto-derivation: projectStore → bibleStore
   
   When projectStore.bibleEntities changes, auto-hydrate bibleStore.
   This replaces the old useBibleSync hook — no manual syncing needed.
   ═══════════════════════════════════════════════════════════════ */

let _projectStoreUnsubscribe: (() => void) | null = null;

function initProjectStoreSubscription() {
    if (_projectStoreUnsubscribe) return; // already subscribed
    _projectStoreUnsubscribe = useProjectStore.subscribe((state, prevState) => {
        // Only react to bibleEntities changes
        if (state.project?.bibleEntities !== prevState.project?.bibleEntities) {
            // Debounce to avoid rapid-fire during bulk operations
            if (_hydrateTimer) clearTimeout(_hydrateTimer);
            _hydrateTimer = setTimeout(() => {
                useBibleStore.getState()._hydrateFromProjectStore();
            }, 100);
        }
    });
}

let _hydrateTimer: ReturnType<typeof setTimeout> | null = null;

// Initialize subscription immediately when module loads
initProjectStoreSubscription();
