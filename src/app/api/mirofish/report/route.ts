/* ═══════════════════════════════════════════════════════════════
   GET /api/mirofish/report?simulationId=xxx
   
   Fetch the final analysis report from a completed simulation.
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
        const mfRes = await fetch(`${MIROFISH_URL}/api/simulation/${simulationId}/report`);
        if (!mfRes.ok) {
            return NextResponse.json(
                { error: `MiroFish report error: ${mfRes.status}` },
                { status: mfRes.status },
            );
        }

        const data = await mfRes.json();

        return NextResponse.json({
            mode: data.mode || 'writers-room',
            simulationId,
            summary: data.summary || data.report_summary || '',
            suggestions: (data.suggestions || []).map((s: Record<string, unknown>, i: number) => ({
                id: s.id || `suggestion-${i}`,
                agentName: s.agent_name || 'Unknown',
                agentRole: s.agent_role || '',
                category: s.category || 'general',
                title: s.title || 'Suggestion',
                description: s.description || s.content || '',
                targetSceneIndex: s.scene_index ?? undefined,
                targetShotIndex: s.shot_index ?? undefined,
                severity: s.severity || 'suggestion',
                status: 'pending',
            })),
            consensusPoints: data.consensus || [],
            dissents: data.dissents || data.disagreements || [],
            roundCount: data.round_count || data.total_rounds || 0,
            agentCount: data.agent_count || 0,
            completedAt: data.completed_at || new Date().toISOString(),
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
