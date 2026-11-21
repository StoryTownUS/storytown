/* ═══════════════════════════════════════════════════════════════
   Decision Store — Captures & Persists the Creative Cognition

   IndexedDB-backed (NOT localStorage) because these events are
   high-value, keep-forever data. Every creative decision the
   user makes gets stored here.

   System rule: Nothing enters the system unless it becomes
   a DecisionEvent or CreativeIntent.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import type { DecisionEvent, CreativeIntent, DecisionEventType } from '@/lib/decision-event';
import { createDecisionEvent, createCreativeIntent } from '@/lib/decision-event';
import { extractSignals, buildConstraints } from '@/lib/signal-engine';
import type { DirectingSignal, DirectingConstraints } from '@/lib/signal-engine';
import { scopedIdbName } from '@/lib/user-storage';
import { xrayStep } from '@/lib/xray/track'; // X-Ray marker (dev-only, xray/reports/job5-tracker-spots.md)

/* ─── IDB Constants ─── */

const DB_NAME_RAW = 'storytown-decisions';
const DB_VERSION = 1;
const EVENTS_STORE = 'events';
const INTENTS_STORE = 'intents';

/* ─── IDB Helpers ─── */

function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(scopedIdbName(DB_NAME_RAW), DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(EVENTS_STORE)) {
                const eventsStore = db.createObjectStore(EVENTS_STORE, { keyPath: 'id' });
                eventsStore.createIndex('projectId', 'projectId', { unique: false });
                eventsStore.createIndex('eventType', 'eventType', { unique: false });
                eventsStore.createIndex('timestamp', 'timestamp', { unique: false });
                eventsStore.createIndex('sceneId', 'context.sceneId', { unique: false });
            }
            if (!db.objectStoreNames.contains(INTENTS_STORE)) {
                const intentsStore = db.createObjectStore(INTENTS_STORE, { keyPath: 'id' });
                intentsStore.createIndex('projectId', 'projectId', { unique: false });
                intentsStore.createIndex('active', 'active', { unique: false });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function idbPut(storeName: string, value: unknown): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

async function idbGetAll<T>(storeName: string, indexName?: string, query?: IDBValidKey): Promise<T[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const request = indexName && query !== undefined
            ? store.index(indexName).getAll(query)
            : store.getAll();
        request.onsuccess = () => { db.close(); resolve(request.result as T[]); };
        request.onerror = () => { db.close(); reject(request.error); };
    });
}

/* ─── Store Interface ─── */

interface DecisionStoreState {
    /** In-memory cache of recent events (last 200 for performance) */
    recentEvents: DecisionEvent[];
    /** Active creative intents */
    activeIntents: CreativeIntent[];
    /** Cached signals (derived from events) */
    cachedSignals: DirectingSignal[];
    /** Whether the store has been hydrated from IDB */
    hydrated: boolean;
}

interface DecisionStoreActions {
    /** Hydrate from IndexedDB on startup */
    hydrate: (projectId: string) => Promise<void>;

    /**
     * Emit a decision event. THE primary entry point.
     * Persists to IDB + updates in-memory cache + refreshes signals.
     */
    emitEvent: (
        partial: Pick<DecisionEvent, 'eventType' | 'projectId'> &
            Partial<Omit<DecisionEvent, 'id' | 'timestamp'>> &
            { userResponseType: DecisionEvent['userResponse']['type'] }
    ) => void;

    /** Store a creative intent */
    addIntent: (
        partial: Pick<CreativeIntent, 'goal' | 'projectId'> &
            Partial<Omit<CreativeIntent, 'id' | 'timestamp' | 'active'>>
    ) => void;

    /** Deactivate a creative intent */
    clearIntent: (intentId: string) => void;

    /** Get active intents for a scope */
    getActiveIntents: (projectId: string, sceneId?: string) => CreativeIntent[];

    /** Get the decision trail for a scene (chronological) */
    replayDecisions: (sceneId: string) => DecisionEvent[];

    /** Get current directing constraints */
    getConstraints: (creativeIntent?: CreativeIntent) => DirectingConstraints;

    /** Get events by type */
    getEventsByType: (type: DecisionEventType) => DecisionEvent[];
}

type DecisionStore = DecisionStoreState & DecisionStoreActions;

/* ─── Store Implementation ─── */

export const useDecisionStore = create<DecisionStore>((set, get) => ({
    // ── State ──
    recentEvents: [],
    activeIntents: [],
    cachedSignals: [],
    hydrated: false,

    // ── Hydrate ──
    hydrate: async (projectId: string) => {
        try {
            const events = await idbGetAll<DecisionEvent>(EVENTS_STORE, 'projectId', projectId);
            const intents = await idbGetAll<CreativeIntent>(INTENTS_STORE, 'projectId', projectId);

            // Keep last 200 events in memory
            const recent = events
                .sort((a, b) => a.timestamp - b.timestamp)
                .slice(-200);

            const active = intents.filter(i => i.active);
            const signals = extractSignals(recent);

            set({
                recentEvents: recent,
                activeIntents: active,
                cachedSignals: signals,
                hydrated: true,
            });

            console.log(`[decision-store] Hydrated: ${recent.length} events, ${active.length} intents, ${signals.length} signals`);
        } catch (err) {
            console.warn('[decision-store] Hydration failed:', err);
            set({ hydrated: true }); // Continue anyway
        }
    },

    // ── Emit Event ──
    emitEvent: (partial) => {
        const event = createDecisionEvent(partial);
        xrayStep('decisions', 'Decision recorded', { type: event.eventType });

        // Persist to IDB (fire-and-forget)
        idbPut(EVENTS_STORE, event).catch(err =>
            console.warn('[decision-store] IDB write failed:', err)
        );

        // Update in-memory cache
        set(state => {
            const updated = [...state.recentEvents, event].slice(-200);
            const signals = extractSignals(updated);
            return {
                recentEvents: updated,
                cachedSignals: signals,
            };
        });

        console.log(`[decision-store] Event: ${event.eventType} (${event.userResponse.type})`);
    },

    // ── Add Intent ──
    addIntent: (partial) => {
        const intent = createCreativeIntent(partial);

        // Persist
        idbPut(INTENTS_STORE, intent).catch(err =>
            console.warn('[decision-store] IDB intent write failed:', err)
        );

        set(state => ({
            activeIntents: [...state.activeIntents, intent],
        }));

        // Also emit a decision event for the intent itself
        const intentSource = intent.source === 'director_note' ? 'manual' as const
            : intent.source === 'voice' ? 'manual' as const
            : 'open_thought' as const;
        get().emitEvent({
            eventType: 'intent_set',
            projectId: intent.projectId,
            userResponseType: 'accept',
            intent: {
                source: intentSource,
                text: intent.goal,
            },
            context: {
                sceneId: intent.sceneId,
                phase: 'write',
                pageContext: 'open_thought',
            },
        });

        console.log(`[decision-store] Intent set: "${intent.goal}"`);
    },

    // ── Clear Intent ──
    clearIntent: (intentId: string) => {
        set(state => ({
            activeIntents: state.activeIntents.map(i =>
                i.id === intentId ? { ...i, active: false } : i
            ),
        }));

        // Update IDB
        const intent = get().activeIntents.find(i => i.id === intentId);
        if (intent) {
            idbPut(INTENTS_STORE, { ...intent, active: false }).catch(() => {});
        }
    },

    // ── Get Active Intents ──
    getActiveIntents: (projectId, sceneId) => {
        return get().activeIntents.filter(i =>
            i.active &&
            i.projectId === projectId &&
            (i.global || !sceneId || i.sceneId === sceneId)
        );
    },

    // ── Replay Decisions ──
    replayDecisions: (sceneId) => {
        return get().recentEvents
            .filter(e => e.context.sceneId === sceneId)
            .sort((a, b) => a.timestamp - b.timestamp);
    },

    // ── Get Constraints ──
    getConstraints: (creativeIntent) => {
        return buildConstraints(get().cachedSignals, creativeIntent);
    },

    // ── Get Events by Type ──
    getEventsByType: (type) => {
        return get().recentEvents.filter(e => e.eventType === type);
    },
}));

/* ─── Selectors ─── */

/** Get the current confidence level of the directing signals */
export function useSignalConfidence(): 'low' | 'medium' | 'high' {
    return useDecisionStore(s => {
        const total = s.cachedSignals.reduce((sum, sig) => sum + sig.sampleSize, 0);
        return total < 5 ? 'low' : total < 20 ? 'medium' : 'high';
    });
}

/** Get the count of decision events */
export function useEventCount(): number {
    return useDecisionStore(s => s.recentEvents.length);
}
