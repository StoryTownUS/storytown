import { NextRequest, NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { bridgeText, bridgeTextFailure } from '@/lib/llm/bridge-text';

/** Shot description writer — the director describing ONE still frame. Facts in, one paragraph out. */
const SHOT_DESCRIPTION_SYSTEM = `You are the film's director describing ONE still frame of a scene to a painter who will paint it.
You get the shot's FACTS: the camera, every person in frame with their place, which way they face, and what the
screenplay says they are doing; the moment; what is behind them; the light.

Write ONE paragraph, present tense, 90–160 words, plain film English:
- Start with the camera in a few words — the shot size, then the lens as its own phrase, then how far the camera is
  when the facts give it: "A medium shot on a 50mm lens, camera about two metres away, of…", "A wide shot on a
  35mm lens from far back, of…". Never fuse the size and the mm into one adjective (never "a wide 24mm shot").
- Every person is caught MID-ACTION doing what the screenplay says — sitting, eating, cooking, reading, pouring —
  with natural body language that fits the place and the moment. Nobody stands posed or stares into the lens unless a fact says so.
- Say each person's place and facing the way a director would: "on the left, in the window booth", "in the middle of the floor",
  "faces us", "with her back to us", "in profile toward the counter", "half-turned away". Use each person's NAME once.
- Use every fact and keep its meaning. Never move a person to another side. Never add a person who isn't listed.
  A person with no screenplay action gets small everyday business that fits the place (never a new story event).
- Weave the light and what's behind them in briefly. Don't describe faces or clothes — the pictures show them.
- When the facts give the room in frame, keep its sides: say each door, window or piece you mention on ITS side ("the
  window is on the left"), never swapped; name every door and window listed.
- Never write "left third of the frame", "frame-left", coordinates or metres.
Output ONLY the paragraph.`;

export async function POST(req: NextRequest) {
    try {
        // ── Rate limit (IP-keyed — unauthenticated) ──
        const rl = await rateLimit(req, 'enhance-shot-prompt');
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        const body = await req.json();
        // ── Shot description (owner law 2026-10-30): the LAST step before a Storyboard picture. Same route as
        //    Enhance (one writer door), its own instruction: the app's FACTS → one paragraph a director would say.
        //    The app checks every fact afterwards in code (lib/shot-description/check.ts) — this only writes. ──
        if (body?.mode === 'shot-description') {
            const facts = String(body.facts ?? '').trim();
            if (!facts) return NextResponse.json({ error: 'No shot facts to describe.' }, { status: 400 });
            const fix = Array.isArray(body.fix) && body.fix.length
                ? `\n\nYour last paragraph lost these facts — put every one back, in natural words:\n- ${body.fix.map(String).join('\n- ')}`
                : '';
            // Step 4 (S21): THROUGH the Studio Bridge route() on the request's key bag (guest pass included; a fal-only key works).
            const { text } = await bridgeText(req, body, {
                task: 'cinematographer',
                system: SHOT_DESCRIPTION_SYSTEM,
                prompt: `${facts}${fix}\n\nThe frame, described:`,
                maxTokens: 700,
                temperature: 0.5,
                brain: body.brain,
            });
            const out = (text ?? '').trim().replace(/^["“]|["”]$/g, '');
            if (!out) return NextResponse.json({ error: 'The writer came back empty.' }, { status: 500 });
            return NextResponse.json({ description: out });
        }
        const { draft, characters, locations, sceneLocation } = body as {
            draft: string;
            characters?: { name: string; description?: string }[];
            locations?: { name: string }[];
            sceneLocation?: string;
        };

        if (!draft?.trim()) {
            return NextResponse.json({ error: 'No draft provided' }, { status: 400 });
        }

        // Build known entities context
        const charNames = (characters || []).map(c => c.name).filter(Boolean);
        const locNames = (locations || []).map(l => l.name).filter(Boolean);

        const contextLines: string[] = [];
        if (charNames.length) {
            contextLines.push(`KNOWN CHARACTERS (reference images are already attached — do NOT describe their appearance): ${charNames.join(', ')}`);
        }
        if (locNames.length) {
            contextLines.push(`KNOWN LOCATIONS (reference images are already attached — do NOT describe their look): ${locNames.join(', ')}`);
        }
        if (sceneLocation) {
            contextLines.push(`Scene location: ${sceneLocation}`);
        }

        const system = `You are an expert cinematographer and prompt engineer for AI image generation.
Transform the user's rough shot description into a vivid, photorealistic image prompt.

RULES:
- Output 60–80 words, no more
- PRESERVE the user's framing exactly (close up, medium shot, wide, etc.) — if none specified, default to "medium shot"
- Use neutral terms: "the person" / "the figure" for one character, "the group" / "the friends" for many, "the place" for locations
- DO NOT name characters or locations
- DO NOT describe character clothing or appearance (reference images handle that)

ALWAYS INCLUDE these cinematic qualities:
1. LIGHTING: Specify natural light direction (golden hour, overcast soft light, dappled sunlight, backlit, etc.)
2. CANDID BODY LANGUAGE: Describe genuine human interaction — mid-laugh, leaning into each other, caught mid-gesture — NOT stiff posing
3. ENVIRONMENTAL INTEGRATION: Characters cast shadows, feet touch the ground, ambient light wraps around them naturally
4. DEPTH: Use depth-of-field cues — sharp foreground subject, gently bokeh'd background
5. CAMERA: Include a subtle lens/camera reference (35mm, 50mm, 85mm portrait lens, etc.)
6. MOOD: One atmospheric word (warm, breezy, golden, vibrant, intimate)

Output ONLY the prompt text. No labels, no quotes, no explanations.`;

        const prompt = `Rough shot description: "${draft.trim()}"

Enhanced cinematic prompt:`;

        const { text } = await bridgeText(req, body, { task: 'enricher', system, prompt, maxTokens: 200, temperature: 0.4, brain: body.brain });

        return NextResponse.json({ enhanced: text?.trim() || draft });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        return bridgeTextFailure(err, 'enhance-shot-prompt', 'the writing model gave no reason'); // plain words + kind, never a 502
    }
}
