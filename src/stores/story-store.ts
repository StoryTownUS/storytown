/* ═══════════════════════════════════════════════════════════════
   Story Town — Story Store

   Central store for the StoryGraph. Owns beats + treatment data
   and exposes transformation actions.

   This replaces writing-store.ts — the key difference is that
   types now come from the Story Engine (story-graph.ts), making
   the store a consumer of the domain layer, not the owner.

   Beats (structure) → Treatment (narrative) → Script (execution)

   Persisted to localStorage per project ID (Pattern C).
   Subscribes to project-store for auto-reload on project switch.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import type { Beat, BeatExtras, TreatmentSection } from '@/story-engine/story-graph';
import { createBeat, createTreatmentSection } from '@/story-engine/story-graph';
import { beatsToMergedTreatment } from '@/story-engine/transformations/beats-to-treatment';
import { scopedKey } from '@/lib/user-storage';
import { useProjectStore } from '@/stores/project-store';

/* ─── Document Shape ─── */

export interface StoryDocument {
    conceptId: number;
    /** Project ID that owns this document (added for Pattern C) */
    projectId?: string;
    title?: string;
    /** Canonical logline — one-sentence story pitch, independent of treatment */
    logline?: string;
    beats: Beat[];
    treatment: TreatmentSection[];
    lastModifiedAt: number;
}

/* ─── Storage ─── */
const STORAGE_PREFIX = 'story-system';

/** Project-scoped storage key (Pattern C) */
function projectStorageKey(projectId: string): string {
    return scopedKey(`${STORAGE_PREFIX}:project-${projectId}`);
}

/** Legacy concept-based key (migration only) */
function legacyConceptKey(conceptId: number): string {
    return scopedKey(`${STORAGE_PREFIX}:concept-${conceptId}`);
}

/** Oldest legacy key (writing-system) */
function legacyWritingKey(conceptId: number): string {
    return scopedKey(`writing-system:concept-${conceptId}`);
}

/** Load from project-scoped key */
function loadFromStorage(projectId: string): StoryDocument | null {
    try {
        const raw = localStorage.getItem(projectStorageKey(projectId));
        if (!raw) return null;
        const parsed = JSON.parse(raw);

        // Migrate beats: add 'order' and 'linkedSceneIds' if missing
        if (parsed.beats) {
            parsed.beats = parsed.beats.map((b: any, i: number) => ({
                ...b,
                order: b.order ?? i,
                linkedSceneIds: b.linkedSceneIds ?? [],
            }));
        }

        return parsed as StoryDocument;
    } catch {
        return null;
    }
}

/** Check if any project-scoped story data already exists in localStorage */
function hasAnyProjectScopedStoryData(): boolean {
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k?.includes(`${STORAGE_PREFIX}:project-`)) return true;
        }
    } catch { /* */ }
    return false;
}

/** One-time migration: claim legacy concept-0 data for the FIRST project only */
function migrateFromLegacy(projectId: string): StoryDocument | null {
    // If any project already has scoped data, the legacy data was already claimed
    if (hasAnyProjectScopedStoryData()) return null;

    try {
        // Try concept-0 key first, then writing-system key
        let raw = localStorage.getItem(legacyConceptKey(0));
        let sourceKey = legacyConceptKey(0);
        if (!raw) {
            raw = localStorage.getItem(legacyWritingKey(0));
            sourceKey = legacyWritingKey(0);
        }
        if (!raw) return null;
        const parsed = JSON.parse(raw) as StoryDocument;
        // Stamp the project ID onto the migrated doc
        parsed.projectId = projectId;
        // Persist under the new project-scoped key
        localStorage.setItem(projectStorageKey(projectId), JSON.stringify(parsed));
        // Claim-and-clean: delete legacy keys so no other project inherits them
        try { localStorage.removeItem(legacyConceptKey(0)); } catch { /* */ }
        try { localStorage.removeItem(legacyWritingKey(0)); } catch { /* */ }
        console.log('[story-store] Migrated legacy data to project:', projectId, '(source:', sourceKey, ')');
        return parsed;
    } catch {
        return null;
    }
}

function persistToStorage(doc: StoryDocument): void {
    const pid = doc.projectId;
    if (!pid) {
        console.warn('[story-store] Cannot persist — no projectId on document');
        return;
    }
    try {
        localStorage.setItem(projectStorageKey(pid), JSON.stringify(doc));
    } catch {
        console.warn('[story-store] Failed to persist');
    }
}

/* ─── Debounced save ─── */
let _saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSave(doc: StoryDocument): void {
    if (_saveTimer) clearTimeout(_saveTimer);
    _saveTimer = setTimeout(() => persistToStorage(doc), 800);
}

/* ─── Store State ─── */

export interface StoryStoreState {
    document: StoryDocument | null;
    isHydrated: boolean;

    // Commit feedback — flashes destination tab after Open Thought commit
    commitFlash: 'beats' | 'treatment' | null;
    flashCommitTarget: (target: 'beats' | 'treatment') => void;

    // Lifecycle — project-scoped (Pattern C)
    loadForProject: (projectId: string) => void;
    /** @deprecated Backward compat — resolves project ID from project-store, then calls loadForProject */
    loadForConcept: (conceptId: number) => void;

    // Beat actions
    addBeat: (text: string, afterIndex?: number, extras?: BeatExtras) => void;
    updateBeat: (id: string, text: string) => void;
    deleteBeat: (id: string) => void;
    reorderBeats: (fromIndex: number, toIndex: number) => void;
    setBeatActLabel: (id: string, actLabel: string | undefined) => void;

    // Treatment actions
    addTreatmentSection: (text: string, linkedBeatIds?: string[]) => void;
    updateTreatmentSection: (id: string, text: string) => void;
    deleteTreatmentSection: (id: string) => void;
    reorderTreatment: (fromIndex: number, toIndex: number) => void;

    // Transformation actions — the causal connections
    expandBeatsToTreatment: (beatIds: string[]) => void;
    convertTreatmentToScene: (sectionId: string, heading?: string) => string | null;
    /** Beat → scene: the beat's words become the scene's action line; the beat is linked to the
     *  script heading line `sceneLineId`. Returns the scene text (insertion = lib/story-steps). */
    convertBeatToScene: (beatId: string, sceneLineId: string, heading?: string) => string | null;

    // Utility
    setTitle: (title: string) => void;
    /** Set the canonical logline (one-sentence story pitch) */
    setLogline: (logline: string) => void;
    clearAll: () => void;
    /** Flush document to localStorage immediately, bypassing debounce */
    persistNow: () => void;
    getBeatById: (id: string) => Beat | undefined;
    getLinkedBeatsForSection: (sectionId: string) => Beat[];
}

/* ═══════════════════════════════════════════════════════════════ */

export const useStoryStore = create<StoryStoreState>((set, get) => ({
    document: null,
    isHydrated: false,
    commitFlash: null,

    flashCommitTarget(target) {
        set({ commitFlash: target });
        setTimeout(() => set({ commitFlash: null }), 2000);
    },

    /* ─── Load (project-scoped) ─── */
    loadForProject(projectId) {
        // Skip if already loaded for this project
        const current = get().document;
        if (current?.projectId === projectId && get().isHydrated) return;

        // 1. Try project-scoped key
        const saved = loadFromStorage(projectId);
        if (saved) {
            saved.projectId = projectId; // ensure it's stamped
            set({ document: saved, isHydrated: true });
            console.log('[story-store] Loaded for project:', projectId);
            return;
        }

        // 2. Try legacy migration (concept-0 → this project)
        const migrated = migrateFromLegacy(projectId);
        if (migrated) {
            set({ document: migrated, isHydrated: true });
            return;
        }

        // 3. Create empty document
        const doc: StoryDocument = {
            conceptId: 0,
            projectId,
            beats: [],
            treatment: [],
            lastModifiedAt: Date.now(),
        };
        persistToStorage(doc);
        set({ document: doc, isHydrated: true });
    },

    /** @deprecated Backward compat shim — resolves project ID from project-store */
    loadForConcept(_conceptId) {
        const projectId = useProjectStore.getState().project?.id;
        if (projectId) {
            get().loadForProject(projectId);
        } else {
            console.warn('[story-store] loadForConcept called with no active project — skipping');
        }
    },

    /* ─── Beat: Add ─── */
    addBeat(text, afterIndex, extras) {
        const { document } = get();
        if (!document) return;

        const order = afterIndex !== undefined
            ? afterIndex + 1
            : document.beats.length;
        const beat = createBeat(text, order, undefined, extras);

        const beats = [...document.beats];
        if (afterIndex !== undefined && afterIndex >= 0) {
            beats.splice(afterIndex + 1, 0, beat);
        } else {
            beats.push(beat);
        }

        // Re-number order
        beats.forEach((b, i) => { b.order = i; });

        const updated = { ...document, beats, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ─── Beat: Update ─── */
    updateBeat(id, text) {
        const { document } = get();
        if (!document) return;

        const beats = document.beats.map(b =>
            b.id === id ? { ...b, text } : b
        );
        const updated = { ...document, beats, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ─── Beat: Delete ─── */
    deleteBeat(id) {
        const { document } = get();
        if (!document) return;

        const beats = document.beats.filter(b => b.id !== id);
        // Re-number order
        beats.forEach((b, i) => { b.order = i; });
        // Clean up linkedBeatIds in treatment sections
        const treatment = document.treatment.map(s => ({
            ...s,
            linkedBeatIds: s.linkedBeatIds.filter(bid => bid !== id),
        }));
        const updated = { ...document, beats, treatment, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ─── Beat: Reorder ─── */
    reorderBeats(fromIndex, toIndex) {
        const { document } = get();
        if (!document) return;

        const beats = [...document.beats];
        const [moved] = beats.splice(fromIndex, 1);
        beats.splice(toIndex, 0, moved);
        // Re-number order
        beats.forEach((b, i) => { b.order = i; });

        const updated = { ...document, beats, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ─── Beat: Act Label ─── */
    setBeatActLabel(id, actLabel) {
        const { document } = get();
        if (!document) return;

        const beats = document.beats.map(b =>
            b.id === id ? { ...b, actLabel } : b
        );
        const updated = { ...document, beats, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ─── Treatment: Add ─── */
    addTreatmentSection(text, linkedBeatIds) {
        const { document } = get();
        if (!document) return;

        const section = createTreatmentSection(text, linkedBeatIds);
        const treatment = [...document.treatment, section];
        const updated = { ...document, treatment, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ─── Treatment: Update ─── */
    updateTreatmentSection(id, text) {
        const { document } = get();
        if (!document) return;

        const treatment = document.treatment.map(s =>
            s.id === id ? { ...s, text } : s
        );
        const updated = { ...document, treatment, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ─── Treatment: Delete ─── */
    deleteTreatmentSection(id) {
        const { document } = get();
        if (!document) return;

        const treatment = document.treatment.filter(s => s.id !== id);
        // Clean up linkedTreatmentIds on beats
        const beats = document.beats.map(b => ({
            ...b,
            linkedTreatmentIds: b.linkedTreatmentIds.filter(tid => tid !== id),
        }));
        const updated = { ...document, beats, treatment, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    reorderTreatment(fromIndex, toIndex) {
        const { document } = get();
        if (!document) return;
        const treatment = [...document.treatment];
        const [moved] = treatment.splice(fromIndex, 1);
        treatment.splice(toIndex, 0, moved);
        const updated = { ...document, treatment, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ═══════════════════════════════════════════════════════════
       Transformation: Beats → Treatment
       Uses the story-engine transformation layer.
       ═══════════════════════════════════════════════════════════ */
    expandBeatsToTreatment(beatIds) {
        const { document } = get();
        if (!document || beatIds.length === 0) return;

        const selectedBeats = document.beats.filter(b => beatIds.includes(b.id));
        const section = beatsToMergedTreatment(selectedBeats);

        // Update beats to track this treatment section
        const beats = document.beats.map(b =>
            beatIds.includes(b.id)
                ? { ...b, linkedTreatmentIds: [...b.linkedTreatmentIds, section.id] }
                : b
        );

        const treatment = [...document.treatment, section];
        const updated = { ...document, beats, treatment, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
    },

    /* ═══════════════════════════════════════════════════════════
       Transformation: Treatment → Scene
       Returns formatted text; actual Slate insertion is caller's job.
       ═══════════════════════════════════════════════════════════ */
    convertTreatmentToScene(sectionId, heading = 'INT. [LOCATION] - DAY') {
        const { document } = get();
        if (!document) return null;

        const section = document.treatment.find(s => s.id === sectionId);
        if (!section) return null;

        // H-RUN-16: the heading comes from story-steps sceneHeadingFor (a known place), the placeholder only when none.
        const sceneText = `${heading}\n\n${section.text}`;

        // Mark the treatment section as linked to a scene
        const treatment = document.treatment.map(s =>
            s.id === sectionId ? { ...s, linkedSceneHeading: heading } : s
        );
        const updated = { ...document, treatment, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });

        return sceneText;
    },

    /* Transformation: Beat → Scene (mirrors convertTreatmentToScene). */
    convertBeatToScene(beatId, sceneLineId, heading = 'INT. [LOCATION] - DAY') {
        const { document } = get();
        if (!document) return null;
        const beat = document.beats.find(b => b.id === beatId);
        if (!beat) return null;

        const sceneText = `${heading}\n\n${beat.text}`;
        const beats = document.beats.map(b =>
            b.id === beatId ? { ...b, linkedSceneIds: [...(b.linkedSceneIds ?? []), sceneLineId] } : b
        );
        const updated = { ...document, beats, lastModifiedAt: Date.now() };
        scheduleSave(updated);
        set({ document: updated });
        return sceneText;
    },

    /* ─── Utility ─── */
    setTitle(title) {
        const { document } = get();
        if (!document) return;
        const updated = { ...document, title: title.trim() || undefined, lastModifiedAt: Date.now() };
        set({ document: updated });
        scheduleSave(updated);
    },

    setLogline(logline) {
        const { document } = get();
        if (!document) return;
        const updated = { ...document, logline: logline.trim() || undefined, lastModifiedAt: Date.now() };
        set({ document: updated });
        scheduleSave(updated);
    },

    clearAll() {
        const { document } = get();
        if (!document) return;
        const updated: StoryDocument = {
            ...document,
            beats: [],
            treatment: [],
            lastModifiedAt: Date.now(),
        };
        set({ document: updated });
        persistToStorage(updated);
    },

    persistNow() {
        if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = null; }
        const { document } = get();
        if (document) persistToStorage(document);
    },

    getBeatById(id) {
        return get().document?.beats.find(b => b.id === id);
    },

    getLinkedBeatsForSection(sectionId) {
        const { document } = get();
        if (!document) return [];
        const section = document.treatment.find(s => s.id === sectionId);
        if (!section) return [];
        return document.beats.filter(b => section.linkedBeatIds.includes(b.id));
    },
}));

/* ─── Backward Compatibility ─── */
/** @deprecated Use useStoryStore instead */
export const useWritingStore = useStoryStore;

/* ═══════════════════════════════════════════════════════════════
   Auto-derivation: projectStore → storyStore (Pattern C)
   
   When the active project changes, auto-reload story data for
   the new project. This ensures treatment/beats are always
   scoped to the correct project.
   ═══════════════════════════════════════════════════════════════ */

let _projectStoreUnsub: (() => void) | null = null;

function initProjectStoreSubscription() {
    if (_projectStoreUnsub) return; // already subscribed
    _projectStoreUnsub = useProjectStore.subscribe((state, prevState) => {
        const newId = state.project?.id;
        const oldId = prevState.project?.id;
        // Only react to project ID changes (not every project-store mutation)
        if (newId && newId !== oldId) {
            console.log('[story-store] Project changed:', oldId, '→', newId);
            useStoryStore.getState().loadForProject(newId);
        }
    });
    // Initial sync: if project already loaded before this module initialized
    const currentId = useProjectStore.getState().project?.id;
    if (currentId) {
        useStoryStore.getState().loadForProject(currentId);
    }
}

// Initialize subscription immediately when module loads
initProjectStoreSubscription();
