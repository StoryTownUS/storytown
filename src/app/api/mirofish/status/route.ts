/* ═══════════════════════════════════════════════════════════════
   GET /api/mirofish/status?simulationId=xxx
   
   Poll MiroFish simulation progress.
   Returns current round, agent messages, and status.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { isMirofishSimulationId, BAD_SIMULATION_ID_LINE } from '@/lib/mirofish/simulation-id';

const MIROFISH_URL = process.env.MIROFISH_URL || 'http://localhost:5001';

export async function GET(req: NextRequest) {
    const simulationId = req.nextUrl.searchParams.get('simulationId');
    if (!simulationId) {
        return NextResponse.json({ error: 'Missing simulationId' }, { status: 400 });
    }
    if (!isMirofishSimulationId(simulationId)) {
        return NextResponse.json({ error: BAD_SIMULATION_ID_LINE }, { status: 400 });
    }

    try {
        const mfRes = await fetch(`${MIROFISH_URL}/api/simulation/${simulationId}/status`);
        if (!mfRes.ok) {
            return NextResponse.json(
                { error: `MiroFish status error: ${mfRes.status}` },
                { status: mfRes.status },
            );
        }

        const data = await mfRes.json();

        return NextResponse.json({
            status: mapMiroFishStatus(data.status),
            currentRound: data.current_round ?? 0,
            totalRounds: data.total_rounds ?? 0,
            messages: (data.messages || []).map(mapAgentMessage),
            error: data.error,
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

// ─── Helpers ─────────────────────────────────────────────────

function mapMiroFishStatus(status: string): string {
    const map: Record<string, string> = {
        'pending': 'initializing',
        'preparing': 'initializing',
        'running': 'running',
        'simulating': 'running',
        'completed': 'complete',
        'done': 'complete',
        'failed': 'error',
        'error': 'error',
    };
    return map[status?.toLowerCase()] || status || 'idle';
}

function mapAgentMessage(msg: Record<string, unknown>) {
    return {
        id: msg.id || `${msg.agent_id}-${msg.round}-${Date.now()}`,
        agentId: msg.agent_id,
        agentName: msg.agent_name || msg.name,
        role: msg.role || '',
        emoji: msg.emoji || '🤖',
        content: msg.content || msg.message || '',
        round: msg.round ?? 0,
        timestamp: msg.timestamp || new Date().toISOString(),
    };
}
