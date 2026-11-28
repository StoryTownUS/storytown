/* ═══════════════════════════════════════════════════════════════
   POST /api/mirofish/chat
   
   Chat with a specific agent from a completed simulation.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { isMirofishSimulationId, BAD_SIMULATION_ID_LINE } from '@/lib/mirofish/simulation-id';

const MIROFISH_URL = process.env.MIROFISH_URL || 'http://localhost:5001';

export async function POST(req: NextRequest) {
    try {
        const { simulationId, agentId, message } = await req.json();

        if (!simulationId || !agentId || !message) {
            return NextResponse.json(
                { error: 'Missing required fields: simulationId, agentId, message' },
                { status: 400 },
            );
        }
        if (!isMirofishSimulationId(simulationId)) {
            return NextResponse.json({ error: BAD_SIMULATION_ID_LINE }, { status: 400 });
        }

        const mfRes = await fetch(`${MIROFISH_URL}/api/simulation/${simulationId}/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                agent_id: agentId,
                message,
            }),
        });

        if (!mfRes.ok) {
            const errText = await mfRes.text();
            return NextResponse.json(
                { error: `MiroFish chat error: ${errText}` },
                { status: mfRes.status },
            );
        }

        const data = await mfRes.json();

        return NextResponse.json({
            reply: data.reply || data.response || data.content || '',
            agentId: data.agent_id || agentId,
            agentName: data.agent_name || data.name || 'Agent',
            role: data.role || '',
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
