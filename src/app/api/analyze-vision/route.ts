/* ─── API Route: /api/analyze-vision ─── */
/* Takes a story vision sentence and suggests all settings */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { generateText } from '@/lib/llm';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

const SYSTEM_PROMPT = `You are a video production assistant. Given a short story vision or creative brief for a video, analyze it and suggest the best production settings.

Return ONLY valid JSON with this exact structure:
{
  "suggestedTopic": "short topic summary (3-5 words)",
  "visualTone": "documentary" | "cinematic" | "corporate" | "warm-community",
  "timeOfDay": "morning" | "midday" | "golden-hour" | "evening" | "night" | "mixed",
  "keywords": ["keyword1", "keyword2", ...],
  "antiKeywords": ["avoid1", "avoid2", ...],
  "suggestedDuration": 30 | 60 | 90,
  "suggestedLanguage": "en" | "es" | "bilingual",
  "suggestedPlatform": "vertical" | "landscape"
}

Rules:
- Choose visualTone based on content type: safety/regulatory → documentary, emotional/human → warm-community, formal announcements → corporate, dramatic storytelling → cinematic
- Choose timeOfDay based on the mood: hopeful/new → morning, energetic → midday, warm/emotional → golden-hour, serious → evening, urgent → night
- Keywords should be visual/cinematic terms that help image generation
- Anti-keywords should prevent common AI image mistakes for this type of content
- Duration: quick announcements → 30s, standard stories → 60s, detailed explainers → 90s
- Language: detect from the vision text, default English
- Platform: social media default → vertical, formal presentations → landscape`;

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { vision, locationContext, openaiKey } = body;

        if (!vision || typeof vision !== 'string' || vision.trim().length < 5) {
            return NextResponse.json(
                { error: 'Please write at least a short vision/goal for your video.' },
                { status: 400 },
            );
        }

        const userPrompt = locationContext
            ? `Story Vision: "${vision}"\n\nLocation context: ${locationContext}`
            : `Story Vision: "${vision}"`;

        console.log('Analyzing vision...');
        const start = Date.now();
        const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody({ ...body, openaiKey })); // KEY-G1 guest pass; whole bag (Bridge S2)
        const said = await generateText({
            task: 'vision-analyzer',
            llmKeys,
            brain: body.brain,
            system: SYSTEM_PROMPT,
            prompt: userPrompt,
            maxTokens: 1024,
            temperature: 0.6,
                jsonMode: true, // the answer is JSON — every engine asked for JSON + fences/preamble stripped (Bridge S2)
                timeoutMs: 180_000, // was generateTextSync's budget
                request, // USAGE-BRAIN: the Settings → Usage row
            });
        const content = said.text ?? '';
        console.log(`Vision analyzed in ${((Date.now() - start) / 1000).toFixed(1)}s`);

        const cleaned = content
            .replace(/^```json?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
        const suggestions = JSON.parse(cleaned);

        return NextResponse.json({ ...suggestions, ...(said.switched ? { switched: said.switched } : {}) });
    } catch (error) {
        const ai = aiSwitchFailure(error, 'analyze-vision');
        if (ai) return ai;
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('Vision analysis error:', error);
        return NextResponse.json(
            { error: 'Failed to analyze vision. Please try again.' },
            { status: 500 },
        );
    }
}
