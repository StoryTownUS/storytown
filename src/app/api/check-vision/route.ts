/* ─── Story Town — API Route: /api/check-vision ─── */
/* Runs the Story Vision Agent to find gaps in the story vision */

import { NextRequest, NextResponse } from 'next/server';
import { storyVisionAgent } from '@/lib/agents/story-vision-agent';
import type { AgentInput } from '@/lib/agents/types';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

export async function POST(request: NextRequest) {
    try {
        const body: AgentInput = await request.json();

        if (!body.concept) {
            return NextResponse.json(
                { error: 'Missing concept in agent input' },
                { status: 400 },
            );
        }

        // BUG (BRIDGE-S1a item 6): this route only ever forwarded input.openaiKey —
        // an OpenRouter/fal/Anthropic/Google-only user always hit MISSING_KEY.
        const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody(body as unknown as Record<string, unknown>));
        const report = await storyVisionAgent.run({ ...body, llmKeys, request });

        return NextResponse.json(report);
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('Vision check error:', error);
        const message = error instanceof Error ? error.message : 'An unexpected error occurred';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
