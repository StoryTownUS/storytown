/* ═══════════════════════════════════════════════════════════════
   CANVAS COMMANDS — Types, parser, and execution guard
   ═══════════════════════════════════════════════════════════════
   The AI outputs canvas-intent + canvas-commands blocks.
   This module defines the schema, parses responses, and
   enforces execution order (build → connect → configure → run).
   ═══════════════════════════════════════════════════════════════ */

// ── Intent ──

export interface CanvasIntent {
    goal: string;
    strategy: string;
    reasoning: string;
}

// ── Commands ──

export interface CanvasCommand {
    action: 'addModel' | 'addInput' | 'addOutput' | 'connect' | 'setParam' | 'replaceNode' | 'clear' | 'run';
    nodeId?: string;             // MANDATORY for add* actions
    modelId?: string;            // for addModel / replaceNode
    position?: { x: number; y: number };
    // connect
    source?: string;
    target?: string;
    sourceHandle?: string;
    targetHandle?: string;
    // setParam
    key?: string;
    value?: any;
    // replaceNode
    oldNodeId?: string;
    newModelId?: string;
}

// ── Execution Order Guard ──
// Sort commands so build comes first, then connect, then configure, then run.
// This makes the system resilient to slightly messy AI output.

const PHASE_ORDER: Record<string, number> = {
    clear: -1,
    addInput: 0,
    addModel: 0,
    addOutput: 0,
    connect: 1,
    replaceNode: 1,
    setParam: 2,
    run: 3,
};

export function sortCommandsByPhase(commands: CanvasCommand[]): CanvasCommand[] {
    return [...commands].sort((a, b) => {
        const phaseA = PHASE_ORDER[a.action] ?? 2;
        const phaseB = PHASE_ORDER[b.action] ?? 2;
        return phaseA - phaseB;
    });
}

// ── Response Parser ──
// Extracts canvas-intent and canvas-commands blocks from AI markdown response.

export interface ParsedAgentResponse {
    /** The full text response with command blocks removed */
    text: string;
    /** Parsed intent block (if found) */
    intent: CanvasIntent | null;
    /** Parsed + sorted commands (if found) */
    commands: CanvasCommand[];
    /** Whether any actionable blocks were found */
    hasActions: boolean;
}

export function parseAgentResponse(response: string): ParsedAgentResponse {
    let text = response;
    let intent: CanvasIntent | null = null;
    let commands: CanvasCommand[] = [];

    // Extract canvas-intent block
    const intentMatch = response.match(/```canvas-intent\s*\n([\s\S]*?)\n```/);
    if (intentMatch) {
        try {
            intent = JSON.parse(intentMatch[1]);
            text = text.replace(intentMatch[0], '').trim();
        } catch {
            // Malformed intent — skip
        }
    }

    // Extract canvas-commands block
    const commandsMatch = response.match(/```canvas-commands\s*\n([\s\S]*?)\n```/);
    if (commandsMatch) {
        try {
            const parsed = JSON.parse(commandsMatch[1]);
            if (Array.isArray(parsed)) {
                commands = sortCommandsByPhase(parsed);
            }
            text = text.replace(commandsMatch[0], '').trim();
        } catch {
            // Malformed commands — skip
        }
    }

    return {
        text,
        intent,
        commands,
        hasActions: commands.length > 0,
    };
}
