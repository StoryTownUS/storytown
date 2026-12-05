/* ═══════════════════════════════════════════════════════════════
   /api/analyze-location-image
   Vision LLM call — analyzes a single uploaded location image and
   returns spatial metadata for the Zone Library system.
   ═══════════════════════════════════════════════════════════════ */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { generateText, LLMError } from '@/lib/llm';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

const SYSTEM_PROMPT = `You are a location scout and cinematographer analyzing a reference photo for a film production.
Your job is to extract structured spatial metadata from the image so the system can automatically route shots to the correct background.

Return ONLY valid JSON with this exact structure:
{
  "suggestedLabel": "Short zone label (e.g. 'Bike Path', 'Fountain Plaza', 'Park Entrance')",
  "spatialKeywords": ["keyword1", "keyword2", "keyword3", "keyword4"],
  "framingType": "wide",
  "cameraPosition": "Short description (e.g. 'wide establishing', 'eye-level tracking', 'entrance POV')",
  "cameraVector": {
    "direction": "N",
    "height": "eye"
  },
  "productionNotes": "One sentence a DP would write describing best use of this angle"
}

framingType must be one of: "wide", "medium", "detail", "exterior"
cameraVector.direction must be one of: "N", "S", "E", "W", "NE", "NW", "SE", "SW"
cameraVector.height must be one of: "low", "eye", "high"

Rules for spatialKeywords (4-8 total):
- Action verbs a cinematographer might use (e.g. "riding", "walking", "crossing")
- Spatial nouns visible in the image (e.g. "path", "fountain", "bench", "grass")
- Framing hints (e.g. "wide open", "narrow", "linear", "enclosed")`;

export interface LocationZoneAnalysis {
    suggestedLabel: string;
    spatialKeywords: string[];
    framingType: 'wide' | 'medium' | 'detail' | 'exterior';
    cameraPosition: string;
    cameraVector: {
        direction: 'N' | 'S' | 'E' | 'W' | 'NE' | 'NW' | 'SE' | 'SW';
        height: 'low' | 'eye' | 'high';
    };
    productionNotes: string;
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { imageBase64, locationName, openaiKey } = body;

        if (!imageBase64 || typeof imageBase64 !== 'string') {
            return NextResponse.json({ error: 'imageBase64 is required' }, { status: 400 });
        }

        // Normalize to data URL
        const imageUrl = imageBase64.startsWith('data:')
            ? imageBase64
            : `data:image/jpeg;base64,${imageBase64}`;

        const contextHint = locationName
            ? `Analyze this location reference image for "${locationName}" and return the JSON metadata.`
            : 'Analyze this location reference image and return the JSON metadata.';

        // Vision content array — same pattern as /api/analyze-photos
        const userContent: unknown[] = [
            { type: 'image_url', image_url: { url: imageUrl, detail: 'low' } },
            { type: 'text', text: contextHint },
        ];

        let content: string;
        let switched: string | undefined;
        try {
            const said = await generateText({
                task: 'photo-analyzer',
                llmKeys: await resolveLLMKeyBag(request, llmKeysFromBody({ ...body, openaiKey })),
                brain: body.brain,
                system: SYSTEM_PROMPT,
                prompt: userContent,
                maxTokens: 512,
                temperature: 0.4,
                jsonMode: true, // the answer is JSON — every engine asked for JSON + fences/preamble stripped (Bridge S2)
                timeoutMs: 180_000, // was generateTextSync's budget
            });
            content = said.text ?? '';
            switched = said.switched;
        } catch (err: unknown) {
            const ai = aiSwitchFailure(err, 'analyze-location-image');
            if (ai) return ai;
            const msg = err instanceof LLMError ? err.message : (err instanceof Error ? err.message : String(err));
            console.error('[analyze-location-image] LLM error:', msg);
            return NextResponse.json({ error: `Analysis failed: ${msg.slice(0, 200)}` }, { status: 503 });
        }

        const cleaned = content
            .replace(/^```json?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();

        const raw = JSON.parse(cleaned) as Partial<LocationZoneAnalysis>;

        // Validate and fill defaults
        const result: LocationZoneAnalysis = {
            suggestedLabel: raw.suggestedLabel || 'Zone',
            spatialKeywords: Array.isArray(raw.spatialKeywords) ? raw.spatialKeywords : [],
            framingType: (['wide', 'medium', 'detail', 'exterior'] as const).includes(raw.framingType as never)
                ? (raw.framingType as LocationZoneAnalysis['framingType'])
                : 'wide',
            cameraPosition: raw.cameraPosition || 'unspecified',
            cameraVector: raw.cameraVector || { direction: 'N', height: 'eye' },
            productionNotes: raw.productionNotes || '',
        };

        return NextResponse.json({ ...result, ...(switched ? { switched } : {}) });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        console.error('[analyze-location-image] Error:', err);
        const message = err instanceof Error ? err.message : 'Analysis failed';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
