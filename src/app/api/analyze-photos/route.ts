/* ─── API Route: /api/analyze-photos ─── */
/* Accepts multiple photos, analyzes each with Vision, returns
   per-photo analysis + an overall event summary */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { generateText, LLMError } from '@/lib/llm';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

interface PhotoInput {
    id: string;
    base64: string;      // data URL or raw base64
    mimeType: string;    // image/jpeg, image/png, etc.
}

interface PhotoAnalysisResult {
    id: string;
    description: string;
    storyMoment: string;
    people: boolean;
    emotion: string;
    suggestedBeatType: string;
}

const ANALYSIS_SYSTEM = `You are a photo analyst for a video production tool. You will receive one or more event or production photos.

For EACH photo, analyze and return:
- description: A vivid 1-sentence description of what's in the photo
- storyMoment: Classify as one of: "arrival", "action", "ceremony", "result", "celebration", "detail", "environment"
- people: true/false — are people visible?
- emotion: The dominant emotion (joyful, focused, celebratory, serious, proud, hopeful, energetic, peaceful)
- suggestedBeatType: Which story beat this fits: "hook", "body", "turn", "cta"

Return ONLY valid JSON with this structure:
{
  "photos": [
    { "id": "photo_id", "description": "...", "storyMoment": "...", "people": true, "emotion": "...", "suggestedBeatType": "..." }
  ],
  "summary": "A 2-3 sentence summary of the overall event/scene depicted across all photos",
  "suggestedTopic": "Short topic (3-5 words)",
  "suggestedKeywords": ["keyword1", "keyword2", ...],
  "suggestedTone": "documentary" | "cinematic" | "corporate" | "warm-community",
  "coveredMoments": ["arrival", "action", ...],
  "missingMoments": ["ceremony", ...]
}`;

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const photos: PhotoInput[] = body.photos;
        const openaiKey: string | undefined = body.openaiKey;

        if (!photos || photos.length === 0) {
            return NextResponse.json(
                { error: 'No photos provided.' },
                { status: 400 },
            );
        }

        if (photos.length > 30) {
            return NextResponse.json(
                { error: 'Maximum 30 photos allowed.' },
                { status: 400 },
            );
        }

        console.log(`Analyzing ${photos.length} photos...`);
        const start = Date.now();

        // Build vision content array: text instruction + all images
        const userContent: unknown[] = [
            {
                type: 'text',
                text: `Analyze these ${photos.length} photos. Photo IDs: ${photos.map(p => p.id).join(', ')}. Return analysis for each photo using the specified JSON format.`,
            },
        ];

        for (const photo of photos) {
            const imageUrl = photo.base64.startsWith('data:')
                ? photo.base64
                : `data:${photo.mimeType};base64,${photo.base64}`;

            userContent.push({
                type: 'image_url',
                image_url: {
                    url: imageUrl,
                    detail: 'low',
                },
            });
        }

        // Call LLM via gateway — content array for multi-image vision
        let content: string;
        let switched: string | undefined;
        try {
            const said = await generateText({
                task: 'photo-analyzer',
                llmKeys: await resolveLLMKeyBag(request, llmKeysFromBody({ ...body, openaiKey })),
                brain: body.brain,
                system: ANALYSIS_SYSTEM,
                prompt: userContent,
                maxTokens: 4096,
                temperature: 0.5,
                jsonMode: true, // the answer is JSON — every engine asked for JSON + fences/preamble stripped (Bridge S2)
                timeoutMs: 180_000, // was generateTextSync's budget
            });
            content = said.text ?? '';
            switched = said.switched;
            console.log(`Photos analyzed in ${((Date.now() - start) / 1000).toFixed(1)}s`);
        } catch (err: unknown) {
            const ai = aiSwitchFailure(err, 'analyze-photos');
            if (ai) return ai;
            const errMsg = err instanceof LLMError ? err.message : (err instanceof Error ? err.message : String(err));
            console.error('Photo analysis failed:', errMsg.substring(0, 300));
            return NextResponse.json(
                { error: `Photo analysis failed: ${errMsg.substring(0, 200)}` },
                { status: 503 },
            );
        }

        // Parse response
        const cleaned = content
            .replace(/^```json?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();

        let result: {
            photos: PhotoAnalysisResult[];
            summary: string;
            suggestedTopic: string;
            suggestedKeywords: string[];
            suggestedTone: string;
            coveredMoments: string[];
            missingMoments: string[];
        };

        try {
            result = JSON.parse(cleaned);
        } catch {
            console.error('Failed to parse photo analysis:', cleaned.substring(0, 500));
            return NextResponse.json(
                { error: 'Failed to parse AI analysis. Please try again.' },
                { status: 500 },
            );
        }

        return NextResponse.json({ ...result, ...(switched ? { switched } : {}) });
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('Photo analysis error:', error);
        return NextResponse.json(
            { error: 'An unexpected error occurred. Please try again.' },
            { status: 500 },
        );
    }
}
