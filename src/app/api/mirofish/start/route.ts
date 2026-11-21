/* ═══════════════════════════════════════════════════════════════
   POST /api/mirofish/start
   
   Start a MiroFish swarm simulation.
   Receives seed text + personas, proxies to MiroFish backend.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';

const MIROFISH_URL = process.env.MIROFISH_URL || 'http://localhost:5001';

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { mode, seedText, personas, rounds = 5, predictionPrompt } = body;

        if (!seedText || !personas || !mode) {
            return NextResponse.json(
                { error: 'Missing required fields: mode, seedText, personas' },
                { status: 400 },
            );
        }

        console.log(`[MiroFish] Starting ${mode} simulation with ${personas.length} agents, ${rounds} rounds`);

        // Proxy to MiroFish backend
        const mfRes = await fetch(`${MIROFISH_URL}/api/simulation/start`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                seed_material: seedText,
                prediction_prompt: predictionPrompt,
                agent_configs: personas.map((p: { id: string; name: string; role: string; systemPrompt: string }) => ({
                    agent_id: p.id,
                    name: p.name,
                    role: p.role,
                    system_prompt: p.systemPrompt,
                })),
                simulation_rounds: rounds,
                metadata: { mode, source: 'story-town' },
            }),
        });

        if (!mfRes.ok) {
            const errText = await mfRes.text();
            console.error(`[MiroFish] Backend error: ${mfRes.status} ${errText}`);
            return NextResponse.json(
                { error: `MiroFish backend error: ${errText}` },
                { status: mfRes.status },
            );
        }

        const data = await mfRes.json();

        return NextResponse.json({
            simulationId: data.simulation_id || data.id,
            status: 'initializing',
            mode,
            agentCount: personas.length,
            rounds,
        });
    } catch (err) {
        console.error('[MiroFish] Start failed:', err);
        const message = err instanceof Error ? err.message : 'Unknown error';

        // If MiroFish isn't running, give a helpful error
        if (message.includes('ECONNREFUSED') || message.includes('fetch failed')) {
            return NextResponse.json(
                { error: `MiroFish backend not reachable at ${MIROFISH_URL}. Is it running? Start with: docker compose -f docker-compose.mirofish.yml up -d` },
                { status: 503 },
            );
        }

        return NextResponse.json({ error: message }, { status: 500 });
    }
}
