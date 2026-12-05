/* ─── Story Town — API Route: /api/enrich-story ─── */
/* Takes gap answers + project context and rewrites the concept to incorporate them */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { enrichStory } from '@/lib/agents/enrich-story';
import { pipelineStart, pipelineDone, pipelineError } from '@/lib/pipeline-bus';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        if (!body.concept) {
            return NextResponse.json({ error: 'Missing concept' }, { status: 400 });
        }

        // gapAnswers is now optional — empty array triggers enrichment from concept alone
        const gapAnswers = body.gapAnswers ?? [];

        pipelineStart('enrich-story', 'Story Enricher', {
            gapAnswerCount: gapAnswers.length,
            conceptTitle: body.concept?.title,
        });

        const t0 = performance.now();
        const result = await enrichStory({
            concept: body.concept,
            gapAnswers,
            projectContext: body.projectContext,
            llmKeys: await resolveLLMKeyBag(request, llmKeysFromBody(body)),
            brain: body.brain,
            request, // MGP FINISH: enables Supabase usage recording
        });

        pipelineDone('enrich-story', 'Story Enricher', {
            output: {
                enrichedTitle: (result as Record<string, unknown>)?.title,
                shotCount: result?.shots?.length,
            },
            durationMs: Math.round(performance.now() - t0),
        });

        return NextResponse.json(result);
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        const ai = aiSwitchFailure(error, 'enrich-story');
        if (ai) return ai;
        console.error('Enrich story error:', error);
        const message = error instanceof Error ? error.message : 'An unexpected error occurred';
        pipelineError('enrich-story', 'Story Enricher', message);
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
