/* ═══════════════════════════════════════════════════════════════
   useMiroFish — Central hook for MiroFish swarm simulations
   
   Manages simulation lifecycle (start → poll → complete),
   agent message stream, report parsing, and suggestion actions.
   ═══════════════════════════════════════════════════════════════ */

import { useState, useCallback, useRef, useEffect } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { serializeProjectForMiroFish } from '@/lib/mirofish/seed-serializer';
import type {
    MiroFishMode,
    SimulationStatus,
    MiroFishAgentMessage,
    MiroFishReport,
    MiroFishSuggestion,
} from '@/lib/mirofish/types';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

// ─── Hook Options ────────────────────────────────────────────

interface UseMiroFishOptions {
    /** Polling interval in ms while simulation is running */
    pollInterval?: number;
    /** Default simulation rounds */
    rounds?: number;
    /** Toast notification callback */
    onToast?: (message: string, type: 'info' | 'error' | 'success') => void;
}

// ─── Hook Return ─────────────────────────────────────────────

interface UseMiroFishReturn {
    // State
    status: SimulationStatus;
    mode: MiroFishMode | null;
    simulationId: string | null;
    messages: MiroFishAgentMessage[];
    report: MiroFishReport | null;
    error: string | null;
    currentRound: number;
    totalRounds: number;

    // Actions
    startSimulation: (mode: MiroFishMode) => Promise<void>;
    stopPolling: () => void;
    acceptSuggestion: (suggestionId: string) => void;
    dismissSuggestion: (suggestionId: string) => void;
    clearSession: () => void;
}

// ─── Hook Implementation ─────────────────────────────────────

export function useMiroFish(opts: UseMiroFishOptions = {}): UseMiroFishReturn {
    const { pollInterval = 2000, rounds = 5, onToast } = opts;

    // State
    const [status, setStatus] = useState<SimulationStatus>('idle');
    const [mode, setMode] = useState<MiroFishMode | null>(null);
    const [simulationId, setSimulationId] = useState<string | null>(null);
    const [messages, setMessages] = useState<MiroFishAgentMessage[]>([]);
    const [report, setReport] = useState<MiroFishReport | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [currentRound, setCurrentRound] = useState(0);
    const [totalRounds, setTotalRounds] = useState(0);

    // Refs
    const pollTimerRef = useRef<NodeJS.Timeout | null>(null);
    const simIdRef = useRef<string | null>(null);

    // ── Start a simulation ──

    const startSimulation = useCallback(async (simMode: MiroFishMode) => {
        // Reset state
        setStatus('initializing');
        setMode(simMode);
        setMessages([]);
        setReport(null);
        setError(null);
        setCurrentRound(0);

        try {
            // Read current project data from project-store (data is nested inside .project)
            const store = useProjectStore.getState();
            const project = store.project;
            const scenes = project?.scenes || [];
            const shotRows = project?.shotRows || [];
            const bibleEntities = project?.bibleEntities || [];

            // Slice 7.7: screenplay text + metadata from project-store (SSoT)
            let screenplayText = '';
            let logline = '';
            let narrative = '';
            let storyWorld = '';
            let directingStyle = '';
            let platform = '';
            try {
                // Screenplay text from the active concept in project-store
                const selectedConcept = store.selectedConcept?.();
                screenplayText = selectedConcept?.screenplay || selectedConcept?.storySummary || selectedConcept?.script || '';
                // Story metadata from the project
                logline = project?.storyVision || '';
                storyWorld = project?.storyWorld || '';
                platform = project?.platform || '';
            } catch { /* project-store not available, that's OK */ }

            // Get project metadata
            const projectTitle = project?.name || 'Untitled';

            // Serialize project data for MiroFish
            const payload = serializeProjectForMiroFish({
                mode: simMode,
                scenes,
                shotRows,
                bibleEntities,
                screenplayText,
                logline,
                narrative,
                storyWorld,
                directingStyle,
                platform,
                projectTitle,
                rounds,
            });

            console.log(`[MiroFish] Sending ${simMode} simulation: ${payload.personas.length} agents, ${rounds} rounds`);
            console.log(`[MiroFish] Seed text length: ${payload.seedText.length} chars`);

            // POST to our API bridge
            const res = await fetch('/api/mirofish/start', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify(payload),
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to start simulation');

            const newSimId = data.simulationId;
            setSimulationId(newSimId);
            simIdRef.current = newSimId;
            setTotalRounds(rounds);
            setStatus('running');

            onToast?.(`${simMode === 'writers-room' ? '🎬 Writers Room' : '🎥 Film Crew'} simulation started`, 'info');

            // Begin polling
            startPolling(newSimId);

        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to start simulation';
            setError(msg);
            setStatus('error');
            onToast?.(msg, 'error');
            console.error('[MiroFish] Start error:', err);
        }
    }, [rounds, onToast]);

    // ── Polling ──

    const startPolling = useCallback((simId: string) => {
        if (pollTimerRef.current) clearInterval(pollTimerRef.current);

        const poll = async () => {
            // Safety: don't poll if we've cleared the session
            if (simIdRef.current !== simId) return;

            try {
                const res = await fetch(`/api/mirofish/status?simulationId=${simId}`);
                const data = await res.json();
                if (!res.ok) throw new Error(data.error);

                setCurrentRound(data.currentRound || 0);
                setTotalRounds(data.totalRounds || 0);

                // Append new messages (deduplicate by id)
                if (data.messages?.length) {
                    setMessages(prev => {
                        const existingIds = new Set(prev.map((m: MiroFishAgentMessage) => m.id));
                        const newMsgs = data.messages.filter(
                            (m: MiroFishAgentMessage) => !existingIds.has(m.id)
                        );
                        return newMsgs.length > 0 ? [...prev, ...newMsgs] : prev;
                    });
                }

                // Check completion
                if (data.status === 'complete') {
                    setStatus('complete');
                    stopPolling();

                    // Fetch the final report
                    try {
                        const reportRes = await fetch(`/api/mirofish/report?simulationId=${simId}`);
                        const reportData = await reportRes.json();
                        if (reportRes.ok) setReport(reportData);
                    } catch { /* Report fetch optional */ }

                    onToast?.('Simulation complete — review suggestions', 'success');
                } else if (data.status === 'error') {
                    setStatus('error');
                    setError(data.error || 'Simulation failed');
                    stopPolling();
                }
            } catch (err) {
                console.error('[MiroFish] Poll error:', err);
            }
        };

        // Immediate first poll
        poll();
        pollTimerRef.current = setInterval(poll, pollInterval);
    }, [pollInterval, onToast]);

    const stopPolling = useCallback(() => {
        if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    }, []);

    // ── Suggestion Actions ──

    const acceptSuggestion = useCallback((suggestionId: string) => {
        setReport(prev => {
            if (!prev) return prev;
            return {
                ...prev,
                suggestions: prev.suggestions.map((s: MiroFishSuggestion) =>
                    s.id === suggestionId ? { ...s, status: 'accepted' as const } : s
                ),
            };
        });
        onToast?.('Suggestion accepted', 'success');
        // TODO: When we know the suggestion type, apply to project-store
    }, [onToast]);

    const dismissSuggestion = useCallback((suggestionId: string) => {
        setReport(prev => {
            if (!prev) return prev;
            return {
                ...prev,
                suggestions: prev.suggestions.map((s: MiroFishSuggestion) =>
                    s.id === suggestionId ? { ...s, status: 'dismissed' as const } : s
                ),
            };
        });
    }, []);

    // ── Clear Session ──

    const clearSession = useCallback(() => {
        stopPolling();
        simIdRef.current = null;
        setStatus('idle');
        setMode(null);
        setSimulationId(null);
        setMessages([]);
        setReport(null);
        setError(null);
        setCurrentRound(0);
        setTotalRounds(0);
    }, [stopPolling]);

    // ── Cleanup on unmount ──

    useEffect(() => {
        return () => {
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        };
    }, []);

    return {
        status, mode, simulationId, messages, report, error,
        currentRound, totalRounds,
        startSimulation, stopPolling, acceptSuggestion, dismissSuggestion, clearSession,
    };
}
