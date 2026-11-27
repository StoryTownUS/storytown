/* ═══════════════════════════════════════════════════════════════
   AI Chat Store — Partitioned Conversation State (Pattern C)
   
   Zustand store with persist middleware. Conversation history,
   extraction state, and last-commit metadata are partitioned
   by Surface AND by Project ID.
   
   Data is nested under projectId keys so switching projects
   gives each project its own chat history.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Surface, ChatMessage } from '@/lib/ai-chat/types';
import { useProjectStore } from '@/stores/project-store';

/* ─── Per-Surface State ─── */

export interface SurfaceState {
    /** Treatment versions accumulated during conversation */
    treatments: string[];
    /** Which treatment is selected */
    selectedTreatmentIndex: number;
    /** Loose-ends tray: unplaced document pieces the user rules on.
     *  Persisted with the project bucket so the tray survives reloads
     *  (local browser for now; cloud sync is roadmap). */
    looseEnds?: Array<{ id: number; label: string; text: string }>;
    /** Open proposal cards (beatsheet / visual bible / treatment) —
     *  persisted so a reload never eats an un-ruled proposal
     *  (owner: "all that the chat appears needs to remain"). */
    openProposals?: {
        beat?: unknown;
        vb?: unknown;
        treatment?: unknown;
    };
}

/* ─── Per-Project Data Bucket ─── */

interface ProjectChatData {
    conversations: Partial<Record<Surface, ChatMessage[]>>;
    extractions: Partial<Record<Surface, unknown>>;
    lastCommits: Partial<Record<Surface, { extraction: unknown; at: number } | null>>;
    surfaceState: Partial<Record<Surface, SurfaceState>>;
    crossSurfaceSummary: string;
}

const EMPTY_BUCKET: ProjectChatData = {
    conversations: {},
    extractions: {},
    lastCommits: {},
    surfaceState: {},
    crossSurfaceSummary: '',
};

/* ─── State Shape ─── */

interface AIChatStoreState {
    /** Active project ID — drives which bucket is read/written */
    _activeProjectId: string;

    /** All project buckets, keyed by project ID */
    _buckets: Record<string, ProjectChatData>;

    // ── Convenience accessors (read from active bucket) ──
    /** Conversation history per surface (active project) */
    conversations: Partial<Record<Surface, ChatMessage[]>>;
    extractions: Partial<Record<Surface, unknown>>;
    lastCommits: Partial<Record<Surface, { extraction: unknown; at: number } | null>>;
    surfaceState: Partial<Record<Surface, SurfaceState>>;
    crossSurfaceSummary: string;

    /* ─── Actions ─── */

    /** Switch to a different project's chat data */
    switchProject: (projectId: string) => void;

    /** Get messages for a surface (returns empty array if none) */
    getMessages: (surface: Surface) => ChatMessage[];
    setMessages: (surface: Surface, messages: ChatMessage[]) => void;
    addMessage: (surface: Surface, message: ChatMessage) => void;
    updateLastAssistantMessage: (surface: Surface, content: string) => void;
    setExtraction: (surface: Surface, extraction: unknown) => void;
    getExtraction: <T>(surface: Surface) => T | null;
    setLastCommit: (surface: Surface, commit: { extraction: unknown; at: number }) => void;
    removeLastAssistantMessage: (surface: Surface) => void;
    resetSurface: (surface: Surface) => void;
    addTreatment: (surface: Surface, treatment: string) => void;
    setSelectedTreatmentIndex: (surface: Surface, index: number) => void;
    /** Loose-ends tray items for a surface (persisted per project) */
    setLooseEnds: (surface: Surface, items: Array<{ id: number; label: string; text: string }>) => void;
    /** Persist / clear an open proposal card (survives reloads) */
    setOpenProposal: (surface: Surface, kind: 'beat' | 'vb' | 'treatment', data: unknown) => void;
    resetAll: () => void;
}

/* ─── Helpers ─── */

const FALLBACK_PROJECT = '_global';

function getActiveBucket(state: AIChatStoreState): ProjectChatData {
    return state._buckets[state._activeProjectId] || EMPTY_BUCKET;
}

/** Immutably update the active project's bucket */
function updateActiveBucket(
    state: AIChatStoreState,
    updater: (bucket: ProjectChatData) => Partial<ProjectChatData>,
): Partial<AIChatStoreState> {
    const pid = state._activeProjectId;
    const current = state._buckets[pid] || { ...EMPTY_BUCKET };
    const patch = updater(current);
    const updated = { ...current, ...patch };
    const newBuckets = { ...state._buckets, [pid]: updated };
    return {
        _buckets: newBuckets,
        // Mirror active bucket fields for backward-compat selectors
        conversations: updated.conversations,
        extractions: updated.extractions,
        lastCommits: updated.lastCommits,
        surfaceState: updated.surfaceState,
        crossSurfaceSummary: updated.crossSurfaceSummary,
    };
}

/* ─── Store ─── */

export const useAIChatStore = create<AIChatStoreState>()(
    persist(
        (set, get) => ({
            _activeProjectId: FALLBACK_PROJECT,
            _buckets: {},
            // Mirror fields (populated by switchProject / updateActiveBucket)
            conversations: {},
            extractions: {},
            lastCommits: {},
            surfaceState: {},
            crossSurfaceSummary: '',

            switchProject: (projectId) => {
                const pid = projectId || FALLBACK_PROJECT;
                const state = get();
                if (state._activeProjectId === pid) return;

                let bucket = state._buckets[pid] || { ...EMPTY_BUCKET };
                let buckets = state._buckets;

                // ── Orphan rescue: a conversation that started before the
                // project finished waking up lands in the fallback bucket.
                // When we switch away from the fallback to a project whose
                // bucket has no real conversation, the orphan belongs to
                // that project — carry it over instead of stranding it.
                // ("Real" = anything beyond the seeded 'initial' greeting.)
                const hasRealChat = (b: ProjectChatData | undefined) =>
                    !!b && Object.values(b.conversations || {}).some(
                        (msgs) => (msgs || []).some((m) => m.id !== 'initial'),
                    );
                if (state._activeProjectId === FALLBACK_PROJECT) {
                    const fallback = state._buckets[FALLBACK_PROJECT];
                    if (hasRealChat(fallback) && !hasRealChat(bucket)) {
                        bucket = { ...fallback };
                        buckets = { ...buckets, [FALLBACK_PROJECT]: { ...EMPTY_BUCKET } };
                        console.log('[ai-chat-store] Rescued pre-hydration conversation into project:', pid);
                    }
                }

                set({
                    _activeProjectId: pid,
                    _buckets: { ...buckets, [pid]: bucket },
                    conversations: bucket.conversations,
                    extractions: bucket.extractions,
                    lastCommits: bucket.lastCommits,
                    surfaceState: bucket.surfaceState,
                    crossSurfaceSummary: bucket.crossSurfaceSummary,
                });
                console.log('[ai-chat-store] Switched to project:', pid);
            },

            getMessages: (surface) => {
                return getActiveBucket(get()).conversations[surface] || [];
            },

            setMessages: (surface, messages) => {
                set((s) => updateActiveBucket(s, (b) => ({
                    conversations: { ...b.conversations, [surface]: messages },
                })));
            },

            addMessage: (surface, message) => {
                set((s) => updateActiveBucket(s, (b) => {
                    const existing = b.conversations[surface] || [];
                    // Idempotency: skip if message ID already exists
                    if (message.id && existing.some(m => m.id === message.id)) return {};
                    return {
                        conversations: {
                            ...b.conversations,
                            [surface]: [...existing, message],
                        },
                    };
                }));
            },

            updateLastAssistantMessage: (surface, content) => {
                set((s) => updateActiveBucket(s, (b) => {
                    const msgs = [...(b.conversations[surface] || [])];
                    for (let i = msgs.length - 1; i >= 0; i--) {
                        if (msgs[i].role === 'assistant') {
                            msgs[i] = { ...msgs[i], content };
                            break;
                        }
                    }
                    return { conversations: { ...b.conversations, [surface]: msgs } };
                }));
            },

            setExtraction: (surface, extraction) => {
                set((s) => updateActiveBucket(s, (b) => ({
                    extractions: { ...b.extractions, [surface]: extraction },
                })));
            },

            getExtraction: <T,>(surface: Surface): T | null => {
                return (getActiveBucket(get()).extractions[surface] as T) ?? null;
            },

            setLastCommit: (surface, commit) => {
                set((s) => updateActiveBucket(s, (b) => ({
                    lastCommits: { ...b.lastCommits, [surface]: commit },
                })));
            },

            removeLastAssistantMessage: (surface) => {
                set((s) => updateActiveBucket(s, (b) => {
                    const msgs = [...(b.conversations[surface] || [])];
                    for (let i = msgs.length - 1; i >= 0; i--) {
                        if (msgs[i].role === 'assistant') {
                            msgs.splice(i, 1);
                            break;
                        }
                    }
                    return { conversations: { ...b.conversations, [surface]: msgs } };
                }));
            },

            resetSurface: (surface) => {
                set((s) => updateActiveBucket(s, (b) => {
                    const conversations = { ...b.conversations };
                    const extractions = { ...b.extractions };
                    const lastCommits = { ...b.lastCommits };
                    const surfaceState = { ...b.surfaceState };
                    delete conversations[surface];
                    delete extractions[surface];
                    delete lastCommits[surface];
                    delete surfaceState[surface];
                    return { conversations, extractions, lastCommits, surfaceState };
                }));
            },

            addTreatment: (surface, treatment) => {
                set((s) => updateActiveBucket(s, (b) => {
                    const current = b.surfaceState[surface] || { treatments: [], selectedTreatmentIndex: 0 };
                    const last = current.treatments[current.treatments.length - 1];
                    if (last && treatment === last) return {};
                    const treatments = [...current.treatments, treatment];
                    return {
                        surfaceState: {
                            ...b.surfaceState,
                            [surface]: {
                                ...current,
                                treatments,
                                selectedTreatmentIndex: treatments.length - 1,
                            },
                        },
                    };
                }));
            },

            setSelectedTreatmentIndex: (surface, index) => {
                set((s) => updateActiveBucket(s, (b) => {
                    const current = b.surfaceState[surface] || { treatments: [], selectedTreatmentIndex: 0 };
                    return {
                        surfaceState: {
                            ...b.surfaceState,
                            [surface]: { ...current, selectedTreatmentIndex: index },
                        },
                    };
                }));
            },

            setLooseEnds: (surface, items) => {
                set((s) => updateActiveBucket(s, (b) => {
                    const current = b.surfaceState[surface] || { treatments: [], selectedTreatmentIndex: 0 };
                    return {
                        surfaceState: {
                            ...b.surfaceState,
                            [surface]: { ...current, looseEnds: items },
                        },
                    };
                }));
            },

            setOpenProposal: (surface, kind, data) => {
                set((s) => updateActiveBucket(s, (b) => {
                    const current = b.surfaceState[surface] || { treatments: [], selectedTreatmentIndex: 0 };
                    return {
                        surfaceState: {
                            ...b.surfaceState,
                            [surface]: {
                                ...current,
                                openProposals: { ...current.openProposals, [kind]: data },
                            },
                        },
                    };
                }));
            },

            resetAll: () => set({
                _activeProjectId: FALLBACK_PROJECT,
                _buckets: {},
                conversations: {},
                extractions: {},
                lastCommits: {},
                surfaceState: {},
                crossSurfaceSummary: '',
            }),
        }),
        {
            name: 'storytown-ai-chat',
            version: 3,
            partialize: (state) => ({
                _activeProjectId: state._activeProjectId,
                _buckets: state._buckets,
            }),
            migrate: (persisted: any, version: number) => {
                if (version < 2 && persisted) {
                    // Migrate v1 (flat) → v2 (bucketed under '_global')
                    const bucket: ProjectChatData = {
                        conversations: persisted.conversations || {},
                        extractions: persisted.extractions || {},
                        lastCommits: persisted.lastCommits || {},
                        surfaceState: persisted.surfaceState || {},
                        crossSurfaceSummary: persisted.crossSurfaceSummary || '',
                    };
                    console.log('[ai-chat-store] Migrating v1 → v2 (bucketed)');
                    persisted = {
                        _activeProjectId: FALLBACK_PROJECT,
                        _buckets: { [FALLBACK_PROJECT]: bucket },
                        ...bucket,
                    };
                    version = 2;
                }
                if (version < 3 && persisted?._buckets) {
                    // v2 → v3: Deduplicate messages by ID within each surface conversation.
                    // Fixes duplicate 'initial' greeting caused by hydration race.
                    let deduped = 0;
                    for (const pid of Object.keys(persisted._buckets)) {
                        const bucket = persisted._buckets[pid];
                        if (!bucket?.conversations) continue;
                        for (const surface of Object.keys(bucket.conversations)) {
                            const msgs = bucket.conversations[surface];
                            if (!Array.isArray(msgs)) continue;
                            const seen = new Set<string>();
                            const cleaned = msgs.filter((m: any) => {
                                if (!m.id) return true; // keep messages without IDs
                                if (seen.has(m.id)) { deduped++; return false; }
                                seen.add(m.id);
                                return true;
                            });
                            bucket.conversations[surface] = cleaned;
                        }
                    }
                    if (deduped > 0) console.log(`[ai-chat-store] v2→v3: Removed ${deduped} duplicate message(s)`);
                }
                return persisted as any;
            },
        },
    ),
);

/* ═══════════════════════════════════════════════════════════════
   Auto-derivation: projectStore → aiChatStore (Pattern C)
   ═══════════════════════════════════════════════════════════════ */

let _chatProjectUnsub: (() => void) | null = null;

function initChatProjectSubscription() {
    if (_chatProjectUnsub) return;
    _chatProjectUnsub = useProjectStore.subscribe((state, prevState) => {
        const newId = state.project?.id;
        const oldId = prevState.project?.id;
        if (newId && newId !== oldId) {
            useAIChatStore.getState().switchProject(newId);
        }
    });
    // Also sync on init if project already loaded
    const currentId = useProjectStore.getState().project?.id;
    if (currentId) {
        useAIChatStore.getState().switchProject(currentId);
    }
}

initChatProjectSubscription();

/* ── Re-derive mirror fields after persist rehydration ──
   partialize saves only _buckets + _activeProjectId; the mirror fields
   (conversations, extractions, …) start empty on a fresh page load, so
   a correctly-restored conversation would stay INVISIBLE until the
   first write (owner-reported: refresh on production lost the chat).
   Derive them from the active bucket once, at module init. */
{
    const s = useAIChatStore.getState();
    let bucket = s._buckets[s._activeProjectId];

    // One-time recovery for conversations already stranded in the
    // fallback bucket by the pre-fix race: if the active project has no
    // real conversation but the fallback does, adopt it.
    const hasReal = (b?: ProjectChatData) =>
        !!b && Object.values(b.conversations || {}).some(
            (msgs) => (msgs || []).some((m) => m.id !== 'initial'),
        );
    if (s._activeProjectId !== FALLBACK_PROJECT && !hasReal(bucket) && hasReal(s._buckets[FALLBACK_PROJECT])) {
        bucket = { ...s._buckets[FALLBACK_PROJECT] };
        useAIChatStore.setState({
            _buckets: {
                ...s._buckets,
                [s._activeProjectId]: bucket,
                [FALLBACK_PROJECT]: { ...EMPTY_BUCKET },
            },
        });
        console.log('[ai-chat-store] Recovered stranded fallback conversation into:', s._activeProjectId);
    }

    if (bucket && Object.keys(s.conversations).length === 0) {
        useAIChatStore.setState({
            conversations: bucket.conversations,
            extractions: bucket.extractions,
            lastCommits: bucket.lastCommits,
            surfaceState: bucket.surfaceState,
            crossSurfaceSummary: bucket.crossSurfaceSummary,
        });
        console.log('[ai-chat-store] Rehydrated mirrors from bucket:', s._activeProjectId);
    }
}
