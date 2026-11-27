/* ─── Story Town — API Route: /api/analyze-mood-board ─── */
/* Takes ALL mood board images and uses Gemini to extract a detailed
   style description — the "Visual DNA" of the project.
   This text captures the collective look of 10-20 reference images
   and is injected into every generation prompt. */

import { NextRequest, NextResponse } from 'next/server';
import { keyBagFromRequest, resolveKey } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { rateLimit } from '@/lib/rate-limit';

const STYLE_ANALYSIS_PROMPT = `You are a cinematographer and visual director analyzing reference images for a film/show.

These images define the VISUAL DNA — the signature look — of this project.

Analyze ALL images together and extract a detailed, reusable style description covering:

1. **Color Palette**: Dominant colors, secondary colors, accent colors. Be specific (e.g., "muted teal-greens with warm amber highlights" not just "blue and orange").
2. **Lighting**: Quality (hard/soft), direction, temperature (warm/cool/mixed), mood (dramatic/flat/atmospheric). Note any consistent patterns.
3. **Contrast & Exposure**: High contrast vs. lifted blacks, crushed shadows, overexposed highlights, etc.
4. **Texture & Grain**: Film grain, digital clean, noise, soft focus, sharp detail.
5. **Composition Patterns**: Recurring framing choices, symmetry, depth layers, negative space.
6. **Atmosphere & Mood**: The emotional feeling — melancholic, energetic, dreamlike, gritty, ethereal, etc.
7. **Color Grading Style**: Desaturated, cross-processed, complementary split-toning, monochromatic tendencies, etc.

FORMAT YOUR RESPONSE AS A SINGLE PARAGRAPH — a dense, painterly description that can be appended to any image generation prompt. Do NOT use headers, bullets, or numbered lists. Write it as a continuous cinematographic direction.

Example format:
"Muted teal-green shadows with warm amber skin tones, soft diffused natural lighting from large windows creating gentle gradients, lifted blacks with low contrast, subtle 35mm film grain texture, compositions favoring negative space and centered subjects with shallow depth of field, melancholic and contemplative atmosphere, desaturated earth tones with occasional pops of faded red..."

Keep it under 200 words. Be specific and visual — this text will guide AI image generation.`;

export async function POST(request: NextRequest) {
    try {
        // ── Rate limit (IP-keyed — unauthenticated) ──
        const rl = await rateLimit(request, 'analyze-mood-board');
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        const body = await request.json() as { images: string[]; providerKeys?: Record<string, string> };
        const { images } = body;

        if (!images || images.length === 0) {
            return NextResponse.json({ error: 'No images provided' }, { status: 400 });
        }

        // BYOK: user-only key resolution — no process.env fallback
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass
        const apiKey = resolveKey(keyBag, 'GOOGLE_AI_API_KEY');
        if (!apiKey) {
            return NextResponse.json(
                { error: 'Google AI API key required for mood board analysis. Add one in Settings.' },
                { status: 400 },
            );
        }

        // Build multimodal parts: all images + the analysis prompt
        const parts: any[] = [];

        for (const img of images.slice(0, 20)) {
            const match = img.match(/^data:(image\/\w+);base64,(.+)$/);
            if (match) {
                parts.push({
                    inlineData: {
                        mimeType: match[1],
                        data: match[2],
                    },
                });
            }
        }

        parts.push({ text: STYLE_ANALYSIS_PROMPT });

        console.log(`[MOOD-BOARD] Analyzing ${images.length} reference images for Visual DNA extraction...`);

        /* Keep this on the same model the rest of the app uses (llm-resolver's
           google default). It was pinned to gemini-2.0-flash, which Google has
           since retired — the API answers 404 for a model id it no longer serves,
           which reads to the user as "Look Space is broken". */
        const VISION_MODEL = 'gemini-3.6-flash'; // Google routes 3.5 Flash here (deprecations page)
        const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${VISION_MODEL}:generateContent`; // key goes in the x-goog-api-key header, never the URL

        const response = await fetch(GEMINI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: {
                    temperature: 0.3,
                    maxOutputTokens: 500,
                },
            }),
        });

        if (!response.ok) {
            const err = await response.text();
            console.error('[MOOD-BOARD] Gemini error:', err);
            /* A bare status code sends the user hunting through their own settings.
               404 here is never their key — it's a model id Google stopped serving. */
            throw new Error(
                response.status === 404
                    ? `Google no longer serves the model this app asked for (${VISION_MODEL}). This is our bug, not your key — the model id needs updating.`
                    : response.status === 403 || response.status === 401
                        ? 'Google rejected the API key. Check the Google AI key in Settings.'
                        : `Gemini API error: ${response.status}`,
            );
        }

        const data = await response.json();
        const styleDescription = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

        if (!styleDescription) {
            return NextResponse.json(
                { error: 'Failed to extract style description from images' },
                { status: 500 },
            );
        }

        console.log(`[MOOD-BOARD] Visual DNA extracted (${styleDescription.length} chars): ${styleDescription.substring(0, 100)}...`);

        return NextResponse.json({
            styleDescription,
            imageCount: images.length,
        });
    } catch (error) {
        const g = guestErrorResponse(error);
        if (g) return g;
        console.error('[MOOD-BOARD] Analysis error:', error);
        const message = error instanceof Error ? error.message : 'Mood board analysis failed';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
