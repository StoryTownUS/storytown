/* ═══════════════════════════════════════════════════════════════
   MiroFish Integration Types
   
   TypeScript contract between Story Town and MiroFish sidecar.
   MiroFish is a swarm intelligence engine (Python/Flask backend)
   running as a Docker sidecar on port 5001.
   ═══════════════════════════════════════════════════════════════ */

// ─── Modes ───────────────────────────────────────────────────

export type MiroFishMode = 'writers-room' | 'film-crew';

// ─── Personas ────────────────────────────────────────────────

export interface MiroFishPersona {
    id: string;
    name: string;
    role: string;            // Badge label (e.g., "Showrunner", "Cinematographer")
    emoji: string;           // Avatar emoji for the feed
    expertise: string;       // Short description of focus area
    systemPrompt: string;    // Detailed instruction for agent behavior
}

// ─── Simulation Lifecycle ────────────────────────────────────

export type SimulationStatus =
    | 'idle'
    | 'initializing'
    | 'running'
    | 'complete'
    | 'error';

export interface MiroFishSeedPayload {
    mode: MiroFishMode;
    seedText: string;
    personas: MiroFishPersona[];
    rounds: number;          // 4-5 per user preference
    predictionPrompt: string; // What we want the agents to evaluate
}

export interface MiroFishStartResponse {
    simulationId: string;
    status: SimulationStatus;
}

export interface MiroFishStatusResponse {
    status: SimulationStatus;
    currentRound: number;
    totalRounds: number;
    messages: MiroFishAgentMessage[];
    error?: string;
}

// ─── Agent Messages ──────────────────────────────────────────

export interface MiroFishAgentMessage {
    id: string;
    agentId: string;
    agentName: string;
    role: string;
    emoji: string;
    content: string;
    round: number;
    timestamp: string;       // ISO string
    /** If the message contains an actionable suggestion */
    suggestion?: MiroFishSuggestion;
}

// ─── Suggestions & Report ────────────────────────────────────

export type SuggestionCategory =
    | 'dialogue'
    | 'structure'
    | 'character'
    | 'pacing'
    | 'plot-hole'
    | 'genre'
    | 'framing'
    | 'continuity'
    | 'sound'
    | 'art-direction'
    | 'coverage'
    | 'general';

export interface MiroFishSuggestion {
    id: string;
    agentName: string;
    agentRole: string;
    category: SuggestionCategory;
    title: string;           // e.g., "Scene 3 needs rhythmic variation"
    description: string;     // Detailed explanation
    targetSceneIndex?: number;
    targetShotIndex?: number;
    severity: 'info' | 'suggestion' | 'warning' | 'critical';
    status: 'pending' | 'accepted' | 'dismissed';
}

export interface MiroFishReport {
    mode: MiroFishMode;
    simulationId: string;
    summary: string;              // Overall analysis paragraph
    suggestions: MiroFishSuggestion[];
    consensusPoints: string[];    // Things all agents agreed on
    dissents: string[];           // Points of disagreement
    roundCount: number;
    agentCount: number;
    completedAt: string;          // ISO timestamp
}

// ─── Chat ────────────────────────────────────────────────────

export interface MiroFishChatRequest {
    simulationId: string;
    agentId: string;
    message: string;
}

export interface MiroFishChatResponse {
    reply: string;
    agentId: string;
    agentName: string;
    role: string;
}
