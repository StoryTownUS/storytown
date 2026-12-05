/* ─── Story Town — API Route: /api/generate-screenplay ─── */
/* Pass 2: Converts a selected concept's scene structure into a proper screenplay */
/* ALL concepts go through LLM for real dialogue — no skip path. */
/* Now also extracts a cast/location manifest from the same response (zero extra cost). */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { GeneratedConcept } from '@/lib/types';
import { ScreenplayConfig } from '@/services/api';
import { buildScreenplayPrompt, buildVisualScriptPrompt } from '@/lib/screenplayBuilder';
import { generateText, LLMError } from '@/lib/llm';
import { splitScreenplayAndManifest } from '@/lib/cast-manifest-parser';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

interface ScreenplayRequest {
    concept: GeneratedConcept;
    config: ScreenplayConfig;
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { concept, config, openaiKey } = body as ScreenplayRequest & { openaiKey?: string };

        if (!concept || !config) {
            return NextResponse.json(
                { error: 'Missing concept or config' },
                { status: 400 }
            );
        }

        const isVisual = config.sequenceMode === 'freeform';
        const modeLabel = isVisual ? 'visual script' : 'screenplay';
        console.log(`[Screenplay] Pass 2 — generating ${modeLabel} for "${concept.title}" (${concept.scenes?.length || 0} scenes)`);

        // Pick the right prompt builder based on mode
        const { systemPrompt, userPrompt } = isVisual
            ? buildVisualScriptPrompt(concept, config)
            : buildScreenplayPrompt(concept, config);

        const result = await generateText({
            task: 'screenplay',
            llmKeys: await resolveLLMKeyBag(request, llmKeysFromBody({ ...body, openaiKey })),
            brain: body.brain,
            system: systemPrompt,
            prompt: userPrompt,
            maxTokens: 16_000,  // bumped from 7500 (audit #1, highest risk): this writes the ENTIRE
                                // Pass-2 screenplay + cast manifest in ONE call on a flagship reasoning
                                // model — a full dialogue-heavy script can run 8-12k tokens alone, and a
                                // cut-off used to pass the rawText.trim() truthy check and ship as "done".
                                // Now centrally caught by generateText()'s CUT_OFF throw either way.
            temperature: 0.7,
            timeoutMs: 300_000,  // 5 min — gpt-5.4 generates slower than gpt-4o; default 120s was too short for full screenplay + manifest
            request, // MGP FINISH: enables Supabase usage recording
        });

        const rawText = result.text?.trim();

        if (!rawText) {
            return NextResponse.json(
                { error: 'No screenplay received from LLM' },
                { status: 500 }
            );
        }

        // Split screenplay from cast manifest (graceful — if no manifest, returns empty arrays)
        const { screenplay, manifest } = splitScreenplayAndManifest(rawText);

        const castCount = manifest.cast.length;
        const locCount = manifest.locations.length;
        console.log(`[Screenplay] Pass 2 complete — ${screenplay.split('\n').length} lines, ${castCount} cast, ${locCount} locations`);

        return NextResponse.json({ screenplay, cast: manifest.cast, locations: manifest.locations, _usage: result._usage, ...(result.switched ? { switched: result.switched } : {}) });
    } catch (error) {
        const ai = aiSwitchFailure(error, 'generate-screenplay');
        if (ai) return ai;
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('Screenplay generation error:', error);
        const message = error instanceof LLMError ? error.message : 'An unexpected error occurred.';
        return NextResponse.json(
            { error: message },
            { status: 500 }
        );
    }
}
