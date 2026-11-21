/* ═══════════════════════════════════════════════════════════════
   Pipeline UI Store — Ephemeral Pipeline State
   
   Slice 7.7/Commit 4b: Added isGenerating, generationError,
   storySection for ReviewPage migration.
   
   Slice 7.2: Extracted as standalone ephemeral-state store.
   
   Owns all transient pipeline UI state that does NOT need to be
   persisted or tracked by undo/redo history:
     - Generation flags (isLoading spinners)
     - Screenplay import staging
     - Directing preferences (style, vector, editorial)
     - Shot rebuild detection
     - Layout preferences
     - Preview / selection tracking
   
   These fields were cluttering the temporal middleware
   and causing unnecessary undo snapshots.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import type { EditorialSettings, StorySection } from '@/lib/types';
import type { MunicipalityProfile } from '@/lib/municipalityStore';

// GrammarWeights (shot-grammar-engine removed in v0.2 — inline stub)
type GrammarWeights = Record<string, number>;
const DEFAULT_GRAMMAR_WEIGHTS: GrammarWeights = { dynamism: 0.5, intimacy: 0.5, rhythm: 0.5 };

export type StyleVector = {
    changeSensitivity: number;
    cutAggression: number;
    subjectDistance: number;
    reactionBias: number;
};

interface PipelineUIState {
    // Global UI toggles
    showSettings: boolean;
    showOnboarding: boolean;
    showHistory: boolean;
    showBin: boolean;
    /** Non-null while the Bin is open in "pick an asset" mode (Muybridge references/audio/clip). */
    binPick: { role: 'image' | 'video' | 'audio'; multiple?: boolean } | null;

    // TRANSITIONAL: move to user-preferences-store when it exists (Slice 7.7)
    isDark: boolean;
    municipalityProfile: MunicipalityProfile | null;

    // Generation flags
    isGenerating: boolean;           // main concept generation cycle
    generationError: string | null;  // error from generation pipeline
    isGeneratingScreenplay: boolean;
    isBreakingDownShots: boolean;
    isGeneratingMore: boolean;

    // Story section tab state
    storySection: StorySection;

    // Concept preview
    previewConceptId: number | null;

    // Screenplay import staging
    pendingScreenplayText: string;

    // Directing preferences
    preferredDirectingStyle: string;
    styleVector: StyleVector | null;

    // Shot rebuild detection
    shotsNeedRebuild: boolean;

    // Phase navigation counter (forces GeneratePage remount)
    generatePhaseKey: number;

    // Editorial (post-creation, lives in Story tab)
    editorialSettings: EditorialSettings;

    // Grammar weights (legacy — may be removed)
    grammarWeights: GrammarWeights;

    // Layout
    pageAlignment: 'left' | 'center' | 'right';
}

interface PipelineUIActions {
    // Global UI toggles
    setShowSettings: (show: boolean) => void;
    setShowOnboarding: (show: boolean) => void;
    setShowHistory: (show: boolean) => void;
    setShowBin: (show: boolean) => void;
    toggleBin: () => void;
    /** Open the Bin in pick mode; resolves with the chosen assets (or [] if cancelled). */
    requestBinPick: (opts: { role: 'image' | 'video' | 'audio'; multiple?: boolean }) => Promise<Array<{ mediaKey: string; url: string; label?: string }>>;
    completeBinPick: (items: Array<{ mediaKey: string; url: string; label?: string }>) => void;
    cancelBinPick: () => void;

    // TRANSITIONAL: move to user-preferences-store
    setIsDark: (dark: boolean) => void;
    setMunicipalityProfile: (profile: MunicipalityProfile | null) => void;

    // Generation flags
    setIsGenerating: (gen: boolean) => void;
    setGenerationError: (error: string | null) => void;
    setIsGeneratingScreenplay: (gen: boolean) => void;
    setIsBreakingDownShots: (breaking: boolean) => void;
    setIsGeneratingMore: (gen: boolean) => void;

    // Story section
    setStorySection: (section: StorySection) => void;

    // Concept preview
    setPreviewConceptId: (id: number | null) => void;

    // Screenplay import staging
    setPendingScreenplayText: (text: string) => void;

    // Directing preferences
    setPreferredDirectingStyle: (style: string) => void;
    setStyleVector: (vec: StyleVector | null) => void;

    // Shot rebuild detection
    setShotsNeedRebuild: (need: boolean) => void;

    // Editorial
    setEditorialSettings: (settings: Partial<EditorialSettings>) => void;

    // Grammar weights
    setGrammarWeights: (weights: GrammarWeights) => void;
    resetGrammarWeights: () => void;

    // Layout
    setPageAlignment: (alignment: 'left' | 'center' | 'right') => void;

    // Reset all ephemeral state
    resetPipelineUI: () => void;
}

export type PipelineUIStore = PipelineUIState & PipelineUIActions;

/** Pending resolver for requestBinPick — module-scoped so the store holds only data. */
let _binPickResolve: ((items: Array<{ mediaKey: string; url: string; label?: string }>) => void) | null = null;

const INITIAL_STATE: PipelineUIState = {
    showSettings: false,
    showOnboarding: false,
    showHistory: false,
    showBin: false,
    binPick: null,
    isDark: false,
    municipalityProfile: null,
    isGenerating: false,
    generationError: null,
    isGeneratingScreenplay: false,
    isBreakingDownShots: false,
    isGeneratingMore: false,
    storySection: 'script' as StorySection,
    previewConceptId: null,
    pendingScreenplayText: '',
    preferredDirectingStyle: 'classical',
    styleVector: null,
    shotsNeedRebuild: false,
    generatePhaseKey: 0,
    editorialSettings: { targetDuration: 30, directingStyle: 'classical', pacing: 'moderate' },
    grammarWeights: { ...DEFAULT_GRAMMAR_WEIGHTS },
    pageAlignment: 'center',
};

export const usePipelineUIStore = create<PipelineUIStore>()((set) => ({
    ...INITIAL_STATE,

    // ─── Global UI toggles ───
    setShowSettings: (show) => set({ showSettings: show }),
    setShowOnboarding: (show) => set({ showOnboarding: show }),
    setShowHistory: (show) => set({ showHistory: show }),
    setShowBin: (show) => set({ showBin: show }),
    toggleBin: () => set((s) => ({ showBin: !s.showBin })),

    // Bin pick-mode: the resolver lives outside the store state (a function is not
    // serializable state); the store only holds the request descriptor.
    requestBinPick: (opts) => new Promise((resolve) => {
        _binPickResolve?.([]);          // a new request supersedes any pending one
        _binPickResolve = resolve;
        set({ binPick: opts, showBin: true });
    }),
    completeBinPick: (items) => {
        const r = _binPickResolve; _binPickResolve = null;
        set({ binPick: null, showBin: false });
        r?.(items);
    },
    cancelBinPick: () => {
        const r = _binPickResolve; _binPickResolve = null;
        set({ binPick: null });
        r?.([]);
    },

    // ─── TRANSITIONAL: user-scoped state ───
    setIsDark: (dark) => set({ isDark: dark }),
    setMunicipalityProfile: (profile) => set({ municipalityProfile: profile }),

    // ─── Generation flags ───
    setIsGenerating: (gen) => set({ isGenerating: gen }),
    setGenerationError: (error) => set({ generationError: error }),
    setIsGeneratingScreenplay: (gen) => set({ isGeneratingScreenplay: gen }),
    setIsBreakingDownShots: (breaking) => set({ isBreakingDownShots: breaking }),
    setIsGeneratingMore: (gen) => set({ isGeneratingMore: gen }),

    // ─── Story section ───
    setStorySection: (section) => set({ storySection: section }),

    // ─── Concept preview ───
    setPreviewConceptId: (id) => set({ previewConceptId: id }),

    // ─── Screenplay import staging ───
    setPendingScreenplayText: (text) => set({ pendingScreenplayText: text }),

    // ─── Directing preferences ───
    setPreferredDirectingStyle: (style) => set({ preferredDirectingStyle: style }),
    setStyleVector: (vec) => set({ styleVector: vec }),

    // ─── Shot rebuild detection ───
    setShotsNeedRebuild: (need) => set({ shotsNeedRebuild: need }),

    // ─── Editorial ───
    setEditorialSettings: (settings) => set((s) => ({
        editorialSettings: { ...s.editorialSettings, ...settings },
    })),

    // ─── Grammar weights ───
    setGrammarWeights: (weights) => set({ grammarWeights: weights }),
    resetGrammarWeights: () => set({ grammarWeights: { ...DEFAULT_GRAMMAR_WEIGHTS } }),

    // ─── Layout ───
    setPageAlignment: (alignment) => set({ pageAlignment: alignment }),

    // ─── Reset ───
    resetPipelineUI: () => set({ ...INITIAL_STATE }),
}));
