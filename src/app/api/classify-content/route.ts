/* ════════════════════════════════════════════════════════════════
   /api/classify-content — Auto Commit Classification

   Takes a message text and returns structured sections classified
   as beat, treatment, character, or location.

   Used by the "Commit" button's Auto Commit flow:
   Click → classify → preview overlay → user confirms.
   
   Multi-provider: routes to OpenAI, Google Gemini, or Anthropic Claude.
   ════════════════════════════════════════════════════════════════ */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { generateText } from '@/lib/llm';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

const CLASSIFY_PROMPT = `You are a content classifier for a filmmaking tool.

Given a message from a creative brainstorming session, split it into logical sections and classify each one.

Classification types:
- "beat": A story beat — a plot point, event, action, decision, or consequence. Something that HAPPENS in the story.
- "treatment": Narrative description — prose that describes how a scene unfolds, mood, pacing, visual storytelling.
- "character": Character description — personality traits, backstory, motivations, relationships, behavioral details.
- "location": Location or setting description — where something takes place, atmosphere, visual details of a place.

Rules:
- Each section must be a DIRECT QUOTE from the original text — do not paraphrase or modify.
- Sections should be meaningful chunks (at least one sentence), not individual words.
- Skip meta-commentary, greetings, or conversational filler.
- A single paragraph can only be one type. Do not split mid-paragraph.
- Not everything needs to be classified — skip anything that doesn't clearly fit a type.

Respond with ONLY valid JSON — no markdown, no code fences:
{
  "sections": [
    { "text": "exact text from message", "type": "beat" },
    { "text": "exact text from message", "type": "character" }
  ]
}`;

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { content, openaiKey } = body;

        if (!content || typeof content !== 'string') {
            return NextResponse.json({ error: 'Missing content' }, { status: 400 });
        }

        // ── Multi-provider key bag ──
        const rawLlmKeys: LLMKeyBag = {
            openaiKey: openaiKey || body.llmKeys?.openaiKey,
            googleKey: body.googleKey || body.llmKeys?.googleKey,
            anthropicKey: body.anthropicKey || body.llmKeys?.anthropicKey,
            openrouterKey: body.openrouterKey || body.llmKeys?.openrouterKey,
            falKey: body.falKey || body.llmKeys?.falKey,
        };
        const llmKeys = await resolveLLMKeyBag(req, rawLlmKeys);

        const result = await generateText({
            task: 'open-thought',
            llmKeys,
            brain: body.brain,
            system: CLASSIFY_PROMPT,
            prompt: content,
            maxTokens: 2048,
            temperature: 0.2, // Low temp for classification accuracy
            jsonMode: true,
            request: req, // MGP FINISH: enables Supabase usage recording
        });

        const raw = result.text;

        if (!raw) {
            return NextResponse.json({ error: 'Empty LLM response' }, { status: 500 });
        }

        // Parse the JSON response
        const parsed = JSON.parse(raw);
        const sections = Array.isArray(parsed.sections) ? parsed.sections : [];

        // Validate each section has text and valid type
        const validTypes = ['beat', 'treatment', 'character', 'location'];
        const validated = sections.filter(
            (s: { text?: string; type?: string }) =>
                typeof s.text === 'string' &&
                s.text.length > 0 &&
                typeof s.type === 'string' &&
                validTypes.includes(s.type)
        );

        return NextResponse.json({ sections: validated, ...(result.switched ? { switched: result.switched } : {}) });
    } catch (err: unknown) {
        const ai = aiSwitchFailure(err, 'classify-content');
        if (ai) return ai;
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
