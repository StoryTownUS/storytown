/* ─── Story Town — API Route: /api/generate-vo ─── */
/* Pass 3: Generate voiceover narration from screenplay + scene structure. */
/* Only called for content types that benefit from narration. */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { GeneratedConcept, VOBlock } from '@/lib/types';
import { generateText } from '@/lib/llm';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

interface VORequest {
    concept: GeneratedConcept;
    contentType: string;
    language: string;
}

// Content types that should receive VO narration
const VO_CONTENT_TYPES = new Set([
    'visual-essay',
    'documentary',
    'brand',
    'educational',
    'public-safety',
    'infrastructure',
    'testimonial',
]);

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { concept, contentType, language, openaiKey } = body as VORequest & { openaiKey?: string };

        if (!concept) {
            return NextResponse.json(
                { error: 'Missing concept' },
                { status: 400 }
            );
        }

        // Guard: only generate VO for qualifying content types
        if (!VO_CONTENT_TYPES.has(contentType || '')) {
            console.log(`[VO] Skipping — content type "${contentType}" does not need narration`);
            return NextResponse.json({ voBlocks: [], skipped: true });
        }

        console.log(`[VO] Pass 3 — generating narration for "${concept.title}" (${concept.scenes?.length || 0} scenes)`);

        const sceneList = concept.scenes && concept.scenes.length > 0
            ? concept.scenes.map((s, i) => `Scene ${i + 1} (${s.id}): ${s.location} — ${s.summary}`).join('\n')
            : 'No scenes available.';

        const langDirective = language === 'es'
            ? 'Write all narration in Spanish.'
            : language === 'bilingual'
                ? 'Write narration in both English and Spanish.'
                : 'Write all narration in English.';

        const systemPrompt = `You are a voiceover writer for short-form video. You write narration that plays OVER visual scenes — not dialogue between characters.

# RULES
- Write for the EAR: short sentences, active voice, conversational rhythm
- VO carries the emotional thread — scenes SHOW the action, VO provides the human connection and meaning
- Each VO block maps to a specific scene
- Placement types: "over-action" (during scene), "over-transition" (between scenes), "cold-open" (before first scene), "closing" (after last scene)
- ${langDirective}

# OUTPUT FORMAT
Return valid JSON — an array of VO blocks:
[
  {
    "sceneRef": "scene-1",
    "text": "The narration text...",
    "placement": "over-action",
    "note": "Optional production note"
  }
]

Return ONLY the JSON array. No markdown, no commentary.`;

        const userPrompt = `Write voiceover narration for this ${contentType} video:

TITLE: ${concept.title}

STORY SUMMARY:
${concept.storySummary || concept.script}

SCREENPLAY (reference for tone):
${concept.screenplay ? concept.screenplay.slice(0, 2000) : 'Not yet available.'}

SCENES:
${sceneList}

Write compelling narration that a spokesperson or narrator would read. Every scene should have at least one VO block. The narration should complement the visuals, not describe them.`;

        const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody({ ...body, openaiKey }));
        const result = await generateText({
            task: 'vo-writer',
            llmKeys,
            brain: body.brain,
            system: systemPrompt,
            prompt: userPrompt,
            maxTokens: 6000,  // bumped from 3000 (audit #19): a feature-length VO script
                              // (every scene gets a block) can exceed 3000 easily.
            temperature: 0.6,
            jsonMode: true,
            request, // MGP FINISH: enables Supabase usage recording
        });

        const raw = result.text?.trim();
        if (!raw) {
            return NextResponse.json(
                { error: 'No VO narration received from LLM' },
                { status: 500 }
            );
        }

        // Parse the JSON array of VO blocks
        let voBlocks: VOBlock[];
        try {
            const parsed = JSON.parse(raw);
            voBlocks = Array.isArray(parsed) ? parsed : parsed.voBlocks || parsed.blocks || [];
        } catch {
            console.error('[VO] Failed to parse LLM response:', raw.slice(0, 200));
            return NextResponse.json(
                { error: 'Invalid VO response from LLM' },
                { status: 500 }
            );
        }

        console.log(`[VO] Pass 3 complete — ${voBlocks.length} VO blocks generated`);

        return NextResponse.json({ voBlocks, skipped: false, ...(result.switched ? { switched: result.switched } : {}) });
    } catch (error) {
        const ai = aiSwitchFailure(error, 'generate-vo');
        if (ai) return ai;
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('[VO] Generation error:', error);
        return NextResponse.json(
            { error: 'VO generation failed' },
            { status: 500 }
        );
    }
}
