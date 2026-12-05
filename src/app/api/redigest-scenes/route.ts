/* ─── Story Town — API Route: /api/redigest-scenes ─── */
/* Extracts structured StoryScene[] from condensed screenplay text using LLM.
   Called by "Use This Version" when the user applies a condensed cut. */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { generateText, LLMError } from '@/lib/llm';
import type { StoryScene, StorySceneBeat, DialogueBlock } from '@/lib/types';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

interface RedigestRequest {
    screenplayText: string;
    title: string;
    openaiKey?: string;
}

const SYSTEM_PROMPT = `You are a screenplay analysis engine. Given a formatted screenplay, extract its structure into a JSON array of scenes.

RULES:
1. Each scene starts at a SCENE HEADING (INT./EXT.)
2. For each scene, extract:
   - id: "scene-{index}" (0-based)
   - location: the place from the scene heading
   - timeOfDay: from the scene heading (MORNING, NIGHT, etc.) or "day" as default
   - characters: ALL character names that appear or are mentioned
   - summary: 1-2 sentence description of what happens
   - dramaticPurpose: why this scene exists in the story (e.g. "inciting incident", "confrontation")
   - emotionalTone: the dominant emotion (e.g. "tense", "hopeful", "chaotic")
   - props: visible objects important to the scene
   - beats: visual moments within the scene (each with id, subject, action, emotion)
   - dialogue: spoken lines with character name and text
3. Each scene should have 2-5 beats covering its key visual moments
4. Beats should be distinct visual moments, not duplicates

OUTPUT: Return ONLY a JSON object: { "scenes": [...] }
No markdown fences, no commentary.`;

export async function POST(request: NextRequest) {
    try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const body: any = await request.json();
        const { screenplayText, title, openaiKey } = body as RedigestRequest;

        if (!screenplayText?.trim()) {
            return NextResponse.json(
                { error: 'Missing screenplay text' },
                { status: 400 },
            );
        }

        console.log(`[Redigest] Extracting scenes from "${title}" (${screenplayText.length} chars)`);

        const result = await generateText({
            task: 'redigest-scenes',
            llmKeys: await resolveLLMKeyBag(request, llmKeysFromBody(body)),
            brain: body.brain,
            system: SYSTEM_PROMPT,
            prompt: `Extract structured scenes from this screenplay:\n\n---\n${screenplayText}\n---\n\nTitle: ${title}`,
            maxTokens: 12000,  // bumped from 8000 (audit #10): needs to echo back structured
                               // JSON for every scene in a feature — could exceed 8000 on a long cut.
            temperature: 0.3, // low temp for faithful extraction
            request, // MGP FINISH: enables Supabase usage recording
        });

        const raw = result.text?.trim();
        if (!raw) {
            return NextResponse.json(
                { error: 'No response from LLM' },
                { status: 500 },
            );
        }

        // Parse JSON — strip markdown fences if present
        let parsed: { scenes: StoryScene[] };
        try {
            const cleaned = raw
                .replace(/^```json?\s*/i, '')
                .replace(/\s*```$/i, '')
                .trim();
            parsed = JSON.parse(cleaned);
        } catch {
            console.error('[Redigest] Failed to parse LLM response:', raw.substring(0, 500));
            return NextResponse.json(
                { error: 'Failed to parse scene structure from LLM response' },
                { status: 500 },
            );
        }

        if (!parsed.scenes || !Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
            return NextResponse.json(
                { error: 'LLM returned no scenes' },
                { status: 500 },
            );
        }

        // Normalize: ensure all required fields have defaults
        const scenes: StoryScene[] = parsed.scenes.map((s: any, i: number) => ({
            id: s.id || `scene-${i}`,
            location: s.location || 'Unknown',
            timeOfDay: s.timeOfDay || 'day',
            characters: Array.isArray(s.characters) ? s.characters : [],
            summary: s.summary || '',
            dramaticPurpose: s.dramaticPurpose || '',
            emotionalTone: s.emotionalTone || '',
            props: Array.isArray(s.props) ? s.props : [],
            beatRefs: Array.isArray(s.beatRefs) ? s.beatRefs : [],
            beats: Array.isArray(s.beats) ? s.beats.map((b: any, bi: number): StorySceneBeat => ({
                id: b.id || `scene-${i}-beat-${bi}`,
                subject: b.subject || '',
                action: b.action || '',
                visualFocus: b.visualFocus || '',
                emotion: b.emotion || '',
                props: Array.isArray(b.props) ? b.props : [],
            })) : [],
            dialogue: Array.isArray(s.dialogue) ? s.dialogue.map((d: any): DialogueBlock => ({
                character: d.character || '',
                text: d.text || '',
                type: d.type || 'dialogue',
            })) : [],
        }));

        console.log(`[Redigest] Extracted ${scenes.length} scenes, ${scenes.reduce((sum, s) => sum + s.beats.length, 0)} total beats`);

        return NextResponse.json({ scenes, ...(result.switched ? { switched: result.switched } : {}) });
    } catch (error) {
        const ai = aiSwitchFailure(error, 'redigest-scenes');
        if (ai) return ai;
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('[Redigest] Error:', error);
        const message = error instanceof LLMError ? error.message : 'An unexpected error occurred.';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
