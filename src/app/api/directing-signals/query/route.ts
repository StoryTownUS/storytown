/* ═══════════════════════════════════════════════════════════════
   Directing Signals Query API — Backend Access

   Protected endpoint for reading captured directing signals.
   Requires authenticated Supabase session. Uses the user's JWT
   so RLS enforces row-level access (users can only query their
   own signals).

   GET /api/directing-signals/query?project_id=xxx
   GET /api/directing-signals/query?intent=override
   GET /api/directing-signals/query?shot_id=xxx
   GET /api/directing-signals/query?limit=100
   GET /api/directing-signals/query?summary=true  (aggregated stats)
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkSignIn, cloudUnreachableResponse } from '@/lib/sign-in-check';

export async function GET(request: NextRequest) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!url || !anonKey) {
        return NextResponse.json({ error: 'Supabase not configured' }, { status: 500 });
    }

    // ── Auth: verify the Supabase session ──
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.slice(7);

    // Verify the token is real (not just "any string")
    const verifyClient = createClient(url, anonKey);
    const who = await checkSignIn(token, verifyClient);
    if ('unreachable' in who) return cloudUnreachableResponse(who.detail); // can't reach ≠ "Unauthorized"
    if ('no' in who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const user = who.user;

    // Use the user's JWT so RLS enforces ownership (never service-role key)
    const supabase = createClient(url, anonKey, {
        global: { headers: { Authorization: authHeader } },
    });

    const params = request.nextUrl.searchParams;

    // Summary mode: aggregated stats
    if (params.get('summary') === 'true') {
        const projectId = params.get('project_id');

        let query = supabase.from('directing_signals').select('*');
        if (projectId) query = query.eq('project_id', projectId);

        const { data, error } = await query;
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });

        const signals = data || [];

        const summary = {
            total: signals.length,
            byIntent: {
                accept: signals.filter(s => s.intent === 'accept').length,
                reject: signals.filter(s => s.intent === 'reject').length,
                override: signals.filter(s => s.intent === 'override').length,
                comparison: signals.filter(s => s.intent === 'comparison').length,
                defer: signals.filter(s => s.intent === 'defer').length,
            },
            avgDecisionMs: signals.length > 0
                ? Math.round(signals.reduce((sum, s) => sum + (s.timing?.decisionDurationMs || 0), 0) / signals.length)
                : 0,
            topOverrideFields: getTopFields(signals.filter(s => s.intent === 'override')),
            mostRevisedShots: getMostRevised(signals),
        };

        return NextResponse.json(summary);
    }

    // Detail mode: filtered list
    let query = supabase
        .from('directing_signals')
        .select('*')
        .order('created_at', { ascending: false });

    const projectId = params.get('project_id');
    const intent = params.get('intent');
    const shotId = params.get('shot_id');
    const limit = parseInt(params.get('limit') || '50', 10);

    if (projectId) query = query.eq('project_id', projectId);
    if (intent) query = query.eq('intent', intent);
    if (shotId) query = query.eq('shot_id', shotId);
    query = query.limit(Math.min(limit, 500));

    const { data, error } = await query;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ signals: data, count: data?.length || 0 });
}

/* ─── Helpers ─── */

function getTopFields(overrides: Record<string, unknown>[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const s of overrides) {
        const field = (s.delta as Record<string, string>)?.field;
        if (field) counts[field] = (counts[field] || 0) + 1;
    }
    return counts;
}

function getMostRevised(signals: Record<string, unknown>[]): { shotId: string; count: number }[] {
    const counts: Record<string, number> = {};
    for (const s of signals) {
        const shotId = s.shot_id as string;
        counts[shotId] = (counts[shotId] || 0) + 1;
    }
    return Object.entries(counts)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 10)
        .map(([shotId, count]) => ({ shotId, count }));
}
