import { NextRequest, NextResponse } from 'next/server';
import { resolveModel } from '@/lib/ai/model-registry';
import { resolveLLMKeyBag, guestErrorResponse, meterGuestCostLater } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

// ─── Normalise any image URL to a base64 data URL ────────────────────────────
async function toBase64(url: string, baseUrl?: string): Promise<{ mimeType: string; base64: string }> {
    // Data URL — accept any MIME type (image may be stored as text/plain)
    const dataMatch = url.match(/^data:([^;]+);base64,(.+)$/);
    if (dataMatch) {
        const storedMime = dataMatch[1];
        const base64 = dataMatch[2];
        // Coerce non-image MIME to image/jpeg (JPEG base64 starts with /9j/)
        const mimeType = storedMime.startsWith('image/') ? storedMime : 'image/jpeg';
        return { mimeType, base64 };
    }

    // Blob URLs can't be fetched server-side — ask user to re-upload
    if (url.startsWith('blob:')) {
        throw new Error('The character photo is a temporary browser URL that expired. Please re-upload the group photo to the character card, then try again.');
    }

    // Relative URL — resolve against base
    if (url.startsWith('/') && baseUrl) {
        url = new URL(url, baseUrl).href;
    }

    // HTTP/HTTPS — fetch and convert
    if (url.startsWith('http://') || url.startsWith('https://')) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Could not retrieve image (HTTP ${res.status}). Please re-upload the photo.`);
        const contentType = res.headers.get('content-type') || 'image/jpeg';
        const mimeType = contentType.split(';')[0].trim();
        const buffer = await res.arrayBuffer();
        const base64 = Buffer.from(buffer).toString('base64');
        return { mimeType, base64 };
    }

    throw new Error(`Unsupported image URL format (${url.slice(0, 30)}…). Please re-upload the group photo.`);
}

// ─── Gemini vision call (text-only output) ───────────────────────────────────
async function describeGroupWithGemini(imageUrl: string, groupName: string, apiKey: string): Promise<string> {
    const { mimeType, base64: base64Data } = await toBase64(imageUrl);


    const body = {
        contents: [{
            parts: [
                { inline_data: { mime_type: mimeType, data: base64Data } },
                { text: `Look at this group photo labeled "${groupName}". Count the people and briefly describe each one. Return ONLY a JSON array:\n[{"index":1,"description":"Teen boy, gray hoodie, dark jeans, black sneakers"},...]\nNo markdown, no explanation, just the JSON array.` },
            ],
        }],
    };

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${resolveModel('image', 'composite')}:generateContent`; // key in header, never the URL


    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(body) });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(`Gemini vision error ${res.status}: ${(err as { error?: { message?: string } }).error?.message || res.statusText}`);
    }
    const data = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.find(p => p.text)?.text ?? '[]';
    return text;
}


export async function POST(req: NextRequest) {
    try {
        const body = await req.json() as {
            imageUrl: string;
            groupName: string;
            worldContext?: string;
        } & Record<string, unknown>;
        const { imageUrl, groupName, worldContext } = body;

        if (!imageUrl) return NextResponse.json({ error: 'imageUrl required' }, { status: 400 });

        // KEY-G1d Part B: guest-pass gate before any provider call.
        // BRIDGE-S5d: the whole LLM key bag (body.llmKeys → providerKeys → legacy top-level googleKey).
        const llmKeys = await resolveLLMKeyBag(req, llmKeysFromBody(body));
        const googleKey = llmKeys.googleKey;
        if (!googleKey) {
            return NextResponse.json({ error: 'Google API key required. Add your key in Settings.' }, { status: 400 });
        }

        // ─── Normalise the image ONCE — both steps reuse this ───
        let imgMime: string;
        let imgBase64: string;
        try {
            const converted = await toBase64(imageUrl, req.url);
            imgMime = converted.mimeType;
            imgBase64 = converted.base64;
        } catch (err) {
            return NextResponse.json({ error: `Vision analysis failed: ${err instanceof Error ? err.message : String(err)}` }, { status: 502 });
        }

        // ─── Step 1: Vision — describe each person in the group ───
        let visionText = '';
        try {
            visionText = await describeGroupWithGemini(`data:${imgMime};base64,${imgBase64}`, groupName, googleKey);
            console.log('[extract-individuals] Vision response:', visionText.slice(0, 300));
        } catch (err) {
            console.error('[extract-individuals] Vision failed:', err);
            return NextResponse.json({ error: `Vision analysis failed: ${err instanceof Error ? err.message : String(err)}` }, { status: 502 });
        }

        // Parse the JSON array
        let people: { index: number; description: string }[] = [];
        try {
            const jsonMatch = visionText.match(/\[[\s\S]*\]/);
            if (jsonMatch) people = JSON.parse(jsonMatch[0]);
        } catch {
            return NextResponse.json({ error: 'Could not parse vision response. Try again.' }, { status: 422 });
        }

        if (!people.length) {
            return NextResponse.json({ error: 'No people identified in the image.' }, { status: 422 });
        }

        // ─── Step 2: Generate portrait for each person using Gemini Image ───
        const generatePortrait = async (person: typeof people[0]) => {
            const prompt = `Generate a clean isolated portrait of exactly one person matching this description: ${person.description}.
White or neutral studio background. Head-to-waist framing. Soft natural studio lighting.
Show only the person with no text, labels, callouts, or annotations of any kind.
${worldContext ? `Visual style context: ${worldContext}` : ''}`;

            const body = {
                contents: [{
                    parts: [
                        { inline_data: { mime_type: imgMime, data: imgBase64 } },
                        { text: prompt },
                    ],
                }],
                generationConfig: {
                    responseModalities: ['TEXT', 'IMAGE'],
                    imageConfig: { aspectRatio: '1:1' },
                },
            };

            const url = `https://generativelanguage.googleapis.com/v1beta/models/${resolveModel('image', 'composite')}:generateContent`; // key in header, never the URL
            try {
                const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': googleKey }, body: JSON.stringify(body) });
                if (!res.ok) return null;
                const data = await res.json() as { candidates?: { content?: { parts?: { inlineData?: { mimeType: string; data: string } }[] } }[] };
                const imgPart = data.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.mimeType?.startsWith('image/'));
                if (!imgPart?.inlineData) return null;
                return `data:${imgPart.inlineData.mimeType};base64,${imgPart.inlineData.data}`;
            } catch {
                return null;
            }
        };

        const results = await Promise.all(
            people.slice(0, 5).map(async (person) => ({
                name: `${groupName} ${person.index}`,
                description: person.description,
                imageUrl: await generatePortrait(person),
            }))
        );

        const successful = results.filter(r => r.imageUrl);
        if (!successful.length) {
            return NextResponse.json({ error: 'Image generation failed for all individuals.' }, { status: 502 });
        }

        // Gemini image generation is metered per-image on the general rate; a flat
        // conservative per-call estimate (one vision call + up to 5 portraits).
        meterGuestCostLater(llmKeys, 0.02 * successful.length);
        return NextResponse.json({ individuals: successful });
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        console.error('[extract-individuals]', err);
        return NextResponse.json({ error: String(err) }, { status: 500 });
    }
}
