/* ─── Story Town — API Route: /api/condense-screenplay ─── */
/* Condenses an existing screenplay to fit a target duration using LLM */

import { NextRequest, NextResponse } from 'next/server';
import { buildCondensePrompt, CondenseConfig } from '@/lib/screenplayBuilder';
import { rateLimit } from '@/lib/rate-limit';
import { guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { bridgeText, bridgeTextFailure } from '@/lib/llm/bridge-text';

interface CondenseRequest {
    screenplay: string;
    targetDurationSeconds: number;
    pacing: 'slow' | 'moderate' | 'fast';
    /** New field */
    sequenceMode?: 'narrative' | 'freeform';
    /** @deprecated — use sequenceMode */
    storyMode?: 'scene' | 'montage';
    title: string;
}

export async function POST(request: NextRequest) {
    try {
        // ── Rate limit (IP-keyed — unauthenticated) ──
        const rl = await rateLimit(request, 'condense-screenplay');
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const body: any = await request.json();
        const { screenplay, targetDurationSeconds, pacing, title } = body as CondenseRequest;
        // Map legacy storyMode → sequenceMode
        const sequenceMode: 'narrative' | 'freeform' = body.sequenceMode
            ?? (body.storyMode === 'montage' ? 'freeform' : 'narrative');

        if (!screenplay || !targetDurationSeconds) {
            return NextResponse.json(
                { error: 'Missing screenplay or targetDurationSeconds' },
                { status: 400 },
            );
        }

        const config: CondenseConfig = { targetDurationSeconds, pacing, sequenceMode, title };

        console.log(`[Condense] Condensing "${title}" to ${targetDurationSeconds}s (${pacing} pacing, ${sequenceMode} mode)`);

        const { systemPrompt, userPrompt } = buildCondensePrompt(screenplay, config);

        // leftovers-bridge (2026-11-26): through route() (bridgeText) — key bag from the body (guest pass included), the
        // director's brain or the task's tier model, one Usage row. Was generateText (the executor without route()).
        const result = await bridgeText(request, body, {
            task: 'condense-screenplay',
            brain: body.brain,
            system: systemPrompt,
            prompt: userPrompt,
            maxTokens: 12000,  // bumped from 6000 (audit #9): a full screenplay condensed is
                               // still a full screenplay — 6000 could cut a long source mid-rewrite.
                               // Centralized CUT_OFF throw now also catches any remaining cut-off loudly.
            temperature: 0.6,  // slightly lower temp for more faithful condensing
        });

        const condensed = result.text?.trim();

        if (!condensed) {
            return NextResponse.json(
                { error: 'No condensed screenplay received from LLM' },
                { status: 500 },
            );
        }

        const origLines = screenplay.split('\n').length;
        const newLines = condensed.split('\n').length;
        console.log(`[Condense] Done — ${origLines} lines → ${newLines} lines (${Math.round((1 - newLines / origLines) * 100)}% reduction)`);

        return NextResponse.json({ screenplay: condensed, _usage: result._usage, ...(result.switched ? { switched: result.switched } : {}) });
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        return bridgeTextFailure(error, 'Condense', 'An unexpected error occurred.');
    }
}
